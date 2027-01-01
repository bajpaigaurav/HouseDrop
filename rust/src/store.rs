use crate::auth::{generate_pin, generate_secret, has_session_secret, sanitize_text_name};
use crate::config::{Config, MAX_AUTO_DELETE_MINUTES};
use chrono::SecondsFormat;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug)]
pub struct RoomError {
    pub code: &'static str,
    pub message: String,
}

impl RoomError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

pub type RoomResult<T> = Result<T, RoomError>;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRecord {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime: String,
    pub uploaded_at: String,
    #[serde(default = "default_uploader")]
    pub uploader: String,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub downloads: u64,
    #[serde(default)]
    pub last_downloaded_at: Option<String>,
}

fn default_uploader() -> String {
    "Guest device".into()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextRecord {
    pub id: String,
    pub name: String,
    pub text: String,
    pub bytes: u64,
    pub created_at: String,
    #[serde(default = "default_author")]
    pub author: String,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub pinned: bool,
}

fn default_author() -> String {
    "Guest device".into()
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsSnapshot {
    pub auto_delete_minutes: u64,
    pub max_file_bytes: u64,
    pub max_storage_bytes: u64,
    pub max_text_bytes: usize,
    pub max_texts: usize,
    pub collect_only: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSnapshot {
    pub used_bytes: u64,
    pub limit_bytes: u64,
    pub file_count: usize,
    pub max_file_bytes: u64,
}

#[derive(Clone, Debug, Default)]
struct SettingsOverrides {
    auto_delete_minutes: Option<u64>,
    max_file_bytes: Option<u64>,
    max_storage_bytes: Option<u64>,
    max_text_bytes: Option<usize>,
    max_texts: Option<usize>,
    collect_only: Option<bool>,
}

#[derive(Clone, Debug)]
struct TrashEntry {
    file: FileRecord,
    path: PathBuf,
    delete_at_ms: i64,
}

struct Inner {
    files: Vec<FileRecord>,
    texts: Vec<TextRecord>,
    reserved_bytes: u64,
    max_file_bytes: u64,
    max_storage_bytes: u64,
    max_text_bytes: usize,
    max_texts: usize,
    auto_delete_minutes: u64,
    collect_only: bool,
    pin: String,
    secret: String,
    overrides: SettingsOverrides,
    trash: HashMap<String, TrashEntry>,
}

#[derive(Debug)]
pub struct Removed {
    pub files: Vec<FileRecord>,
    pub texts: Vec<TextRecord>,
}

#[derive(Serialize, Deserialize, Default)]
struct StateFile {
    #[serde(default)]
    files: Vec<FileRecord>,
    #[serde(default)]
    texts: Vec<TextRecord>,
}

pub struct Store {
    inner: Mutex<Inner>,
    pub data_dir: PathBuf,
    files_dir: PathBuf,
    trash_dir: PathBuf,
    pub settings_path: PathBuf,
    state_path: PathBuf,
    undo_window_ms: u64,
}

impl Store {
    pub fn new(cfg: &Config) -> Result<Self, String> {
        let data_dir = cfg.data_dir.clone();
        let files_dir = data_dir.join("files");
        let trash_dir = data_dir.join("trash");
        let tmp_dir = data_dir.join("tmp");
        fs::create_dir_all(&data_dir).map_err(|e| format!("create data dir: {e}"))?;
        let _ = fs::remove_dir_all(&tmp_dir);
        let _ = fs::remove_dir_all(&trash_dir);
        fs::create_dir_all(&files_dir).map_err(|e| format!("create files dir: {e}"))?;
        fs::create_dir_all(&tmp_dir).map_err(|e| format!("create tmp dir: {e}"))?;
        fs::create_dir_all(&trash_dir).map_err(|e| format!("create trash dir: {e}"))?;
        let settings_path = data_dir.join("settings.json");
        let state_path = data_dir.join("state.json");

        let stored = read_json(&settings_path).unwrap_or(Value::Null);
        let stored_pin = stored.get("pin").and_then(Value::as_str)
            .filter(|value| valid_pin(value))
            .map(str::to_string);
        let stored_secret = stored.get("sessionSecret").and_then(Value::as_str)
            .filter(|value| has_session_secret(value))
            .map(str::to_string);
        let pin = stored_pin
            .or_else(|| cfg.pin.clone())
            .unwrap_or_else(generate_pin);
        let secret = stored_secret
            .or_else(|| cfg.session_secret.clone())
            .unwrap_or_else(generate_secret);

        let overrides = load_overrides(&stored);
        let max_file_bytes = overrides.max_file_bytes.unwrap_or(cfg.max_file_bytes);
        let max_storage_bytes = overrides.max_storage_bytes.unwrap_or(cfg.max_storage_bytes);
        let max_text_bytes = overrides.max_text_bytes.unwrap_or(cfg.max_text_bytes);
        let max_texts = overrides.max_texts.unwrap_or(cfg.max_texts);
        let auto_delete_minutes = overrides.auto_delete_minutes.unwrap_or(cfg.auto_delete_minutes);
        let collect_only = overrides.collect_only.unwrap_or(false);

        let state = read_json::<StateFile>(&state_path).unwrap_or_default();
        let mut files = Vec::new();
        for file in state.files {
            if !valid_uuid(&file.id) {
                continue;
            }
            let path = files_dir.join(&file.id);
            if path.exists() {
                files.push(file);
            }
        }
        let mut texts = Vec::new();
        for note in state.texts {
            if !valid_uuid(&note.id) || note.text.trim().is_empty() {
                continue;
            }
            texts.push(note);
        }

        let store = Self {
            inner: Mutex::new(Inner {
                files,
                texts,
                reserved_bytes: 0,
                max_file_bytes,
                max_storage_bytes,
                max_text_bytes,
                max_texts,
                auto_delete_minutes,
                collect_only,
                pin,
                secret,
                overrides,
                trash: HashMap::new(),
            }),
            data_dir,
            files_dir,
            trash_dir,
            settings_path,
            state_path,
            undo_window_ms: cfg.undo_window_ms,
        };
        store.write_settings().map_err(|e| format!("write settings: {e}"))?;
        store.persist_state().map_err(|e| format!("write state: {e}"))?;
        Ok(store)
    }

    pub fn settings_snapshot(&self) -> SettingsSnapshot {
        let inner = self.inner.lock().expect("store lock");
        SettingsSnapshot {
            auto_delete_minutes: inner.auto_delete_minutes,
            max_file_bytes: inner.max_file_bytes,
            max_storage_bytes: inner.max_storage_bytes,
            max_text_bytes: inner.max_text_bytes,
            max_texts: inner.max_texts,
            collect_only: inner.collect_only,
        }
    }

    pub fn collect_only(&self) -> bool {
        self.inner.lock().expect("store lock").collect_only
    }

    pub fn storage_snapshot(&self) -> StorageSnapshot {
        let inner = self.inner.lock().expect("store lock");
        let used_bytes = inner.files.iter().map(|file| file.size).sum();
        StorageSnapshot {
            used_bytes,
            limit_bytes: inner.max_storage_bytes,
            file_count: inner.files.len(),
            max_file_bytes: inner.max_file_bytes,
        }
    }

    pub fn max_text_bytes(&self) -> usize {
        self.inner.lock().expect("store lock").max_text_bytes
    }

    pub fn max_texts(&self) -> usize {
        self.inner.lock().expect("store lock").max_texts
    }

    pub fn pin(&self) -> String {
        self.inner.lock().expect("store lock").pin.clone()
    }

    pub fn secret(&self) -> String {
        self.inner.lock().expect("store lock").secret.clone()
    }

    pub fn available_bytes(&self) -> u64 {
        let inner = self.inner.lock().expect("store lock");
        let used: u64 = inner.files.iter().map(|file| file.size).sum();
        inner.max_storage_bytes.saturating_sub(used.saturating_add(inner.reserved_bytes))
    }

    pub fn file_path(&self, id: &str) -> Option<PathBuf> {
        let id = parse_uuid_id(id)?;
        Some(self.files_dir.join(id))
    }

    pub fn get_file(&self, id: &str) -> Option<FileRecord> {
        let id = parse_uuid_id(id)?;
        self.inner.lock().expect("store lock").files.iter().find(|file| file.id == id).cloned()
    }

    pub fn list_files(&self) -> Vec<FileRecord> {
        let mut files = self.inner.lock().expect("store lock").files.clone();
        files.sort_by(|a, b| b.uploaded_at.cmp(&a.uploaded_at));
        files
    }

    pub fn get_text(&self, id: &str) -> Option<TextRecord> {
        let id = parse_uuid_id(id)?;
        self.inner.lock().expect("store lock").texts.iter().find(|note| note.id == id).cloned()
    }

    pub fn list_texts(&self) -> Vec<TextRecord> {
        let mut texts = self.inner.lock().expect("store lock").texts.clone();
        texts.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        texts
    }

    pub fn set_file_pinned(&self, id: &str, pinned: bool) -> RoomResult<FileRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.files.iter().position(|file| file.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let previous = inner.files[index].clone();
        if previous.pinned != pinned {
            inner.files[index].pinned = pinned;
            let state = state_from_inner(&inner);
            if let Err(error) = self.persist_state_locked(&state) {
                inner.files[index] = previous;
                return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
            }
        }
        Ok(inner.files[index].clone())
    }

    pub fn set_text_pinned(&self, id: &str, pinned: bool) -> RoomResult<TextRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That shared text was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.texts.iter().position(|note| note.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That shared text was not found."));
        };
        let previous = inner.texts[index].clone();
        if previous.pinned != pinned {
            inner.texts[index].pinned = pinned;
            let state = state_from_inner(&inner);
            if let Err(error) = self.persist_state_locked(&state) {
                inner.texts[index] = previous;
                return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
            }
        }
        Ok(inner.texts[index].clone())
    }

    pub fn set_file_hash(&self, id: &str, hash: &str) -> RoomResult<FileRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.files.iter().position(|file| file.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let previous = inner.files[index].clone();
        if previous.sha256.as_deref() != Some(hash) {
            inner.files[index].sha256 = Some(hash.to_string());
            let state = state_from_inner(&inner);
            if let Err(error) = self.persist_state_locked(&state) {
                inner.files[index] = previous;
                return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
            }
        }
        Ok(inner.files[index].clone())
    }

    pub fn record_download(&self, id: &str) -> RoomResult<FileRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.files.iter().position(|file| file.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let previous = inner.files[index].clone();
        inner.files[index].downloads = previous.downloads.saturating_add(1);
        inner.files[index].last_downloaded_at = Some(iso_now());
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            inner.files[index] = previous;
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        Ok(inner.files[index].clone())
    }

    pub fn reserve(&self, bytes: u64) -> RoomResult<()> {
        let mut inner = self.inner.lock().expect("store lock");
        let used: u64 = inner.files.iter().map(|file| file.size).sum();
        let next = used
            .checked_add(inner.reserved_bytes)
            .and_then(|value| value.checked_add(bytes));
        if next.map(|value| value > inner.max_storage_bytes).unwrap_or(true) {
            return Err(RoomError::new("STORAGE_FULL", "The house drop is full. Delete a file to make room."));
        }
        inner.reserved_bytes = inner.reserved_bytes.checked_add(bytes).expect("reserve overflow");
        Ok(())
    }

    pub fn cancel_reserved(&self, bytes: u64) -> RoomResult<()> {
        let mut inner = self.inner.lock().expect("store lock");
        let Some(next) = inner.reserved_bytes.checked_sub(bytes) else {
            return Err(RoomError::new("RESERVATION_MISSING", "No matching upload reservation."));
        };
        inner.reserved_bytes = next;
        Ok(())
    }

    pub fn commit_file(&self, file: FileRecord) -> RoomResult<()> {
        let mut inner = self.inner.lock().expect("store lock");
        if inner.reserved_bytes < file.size {
            return Err(RoomError::new("RESERVATION_MISSING", "Upload reservation is smaller than the file."));
        }
        if inner.files.iter().any(|item| item.id == file.id) {
            return Err(RoomError::new("DUPLICATE_FILE", "That file already exists in the room."));
        }
        inner.reserved_bytes -= file.size;
        inner.files.push(file.clone());
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            inner.files.retain(|item| item.id != file.id);
            inner.reserved_bytes += file.size;
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        Ok(())
    }

    pub fn remove_file(&self, id: &str) -> RoomResult<FileRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.files.iter().position(|file| file.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That file was not found."));
        };
        let file = inner.files.remove(index);
        let source = self.files_dir.join(&file.id);
        let target = self.trash_dir.join(&file.id);
        if let Err(error) = fs::rename(&source, &target) {
            inner.files.push(file);
            return Err(RoomError::new("DELETE_FAILED", format!("Could not remove the file: {error}")));
        }
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            let _ = fs::rename(&target, &source);
            inner.files.push(file.clone());
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        let delete_at_ms = now_ms() + self.undo_window_ms as i64;
        inner.trash.insert(file.id.clone(), TrashEntry { file: file.clone(), path: target, delete_at_ms });
        Ok(file)
    }

    pub fn restore_file(&self, id: &str) -> RoomResult<FileRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That file cannot be restored."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(entry) = inner.trash.remove(&id) else {
            return Err(RoomError::new("NOT_FOUND", "That file cannot be restored."));
        };
        let expired = entry.delete_at_ms <= now_ms()
            || expires_ms(entry.file.expires_at.as_deref()).is_some_and(|value| value <= now_ms());
        if expired {
            let _ = fs::remove_file(&entry.path);
            return Err(RoomError::new("NOT_FOUND", "That file can no longer be restored."));
        }
        let used: u64 = inner.files.iter().map(|file| file.size).sum();
        if used.saturating_add(inner.reserved_bytes).saturating_add(entry.file.size) > inner.max_storage_bytes {
            inner.trash.insert(id, entry);
            return Err(RoomError::new("STORAGE_FULL", "The house drop is full. Delete a file to make room."));
        }
        let target = self.files_dir.join(&entry.file.id);
        if let Err(error) = fs::rename(&entry.path, &target) {
            inner.trash.insert(id, entry);
            return Err(RoomError::new("RESTORE_FAILED", format!("Could not restore the file: {error}")));
        }
        inner.files.push(entry.file.clone());
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            let _ = fs::rename(&target, &entry.path);
            inner.files.retain(|file| file.id != entry.file.id);
            inner.trash.insert(id, entry);
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        Ok(entry.file)
    }

    pub fn clear_expired_trash(&self, now_ms: i64) -> RoomResult<()> {
        let mut inner = self.inner.lock().expect("store lock");
        let ids: Vec<String> = inner
            .trash
            .iter()
            .filter(|(_, entry)| {
                entry.delete_at_ms <= now_ms
                    || expires_ms(entry.file.expires_at.as_deref()).is_some_and(|value| value <= now_ms)
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            if let Some(entry) = inner.trash.remove(&id) {
                let _ = fs::remove_file(&entry.path);
            }
        }
        Ok(())
    }

    pub fn purge_expired(&self, now_ms: i64) -> RoomResult<Removed> {
        let mut inner = self.inner.lock().expect("store lock");
        let mut removed_files = Vec::new();
        let mut removed_texts = Vec::new();
        let mut files = Vec::with_capacity(inner.files.len());
        for file in inner.files.drain(..) {
            if expires_ms(file.expires_at.as_deref()).is_some_and(|value| value <= now_ms) {
                let _ = fs::remove_file(self.files_dir.join(&file.id));
                removed_files.push(file);
            } else {
                files.push(file);
            }
        }
        inner.files = files;
        let mut texts = Vec::with_capacity(inner.texts.len());
        for note in inner.texts.drain(..) {
            if expires_ms(note.expires_at.as_deref()).is_some_and(|value| value <= now_ms) {
                removed_texts.push(note);
            } else {
                texts.push(note);
            }
        }
        inner.texts = texts;
        let trash_ids: Vec<String> = inner
            .trash
            .iter()
            .filter(|(_, entry)| {
                entry.delete_at_ms <= now_ms
                    || expires_ms(entry.file.expires_at.as_deref()).is_some_and(|value| value <= now_ms)
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in trash_ids {
            if let Some(entry) = inner.trash.remove(&id) {
                let _ = fs::remove_file(&entry.path);
            }
        }
        if !removed_files.is_empty() || !removed_texts.is_empty() {
            let state = state_from_inner(&inner);
            if let Err(error) = self.persist_state_locked(&state) {
                return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
            }
        }
        Ok(Removed { files: removed_files, texts: removed_texts })
    }

    pub fn add_text(&self, raw_name: &str, raw_text: &str, author: &str, expires_in_minutes: Option<u64>) -> RoomResult<TextRecord> {
        let text = raw_text.to_string();
        let bytes = text.len() as u64;
        let mut inner = self.inner.lock().expect("store lock");
        if text.trim().is_empty() {
            return Err(RoomError::new("EMPTY_TEXT", "Write something to share first."));
        }
        if bytes > inner.max_text_bytes as u64 {
            return Err(RoomError::new(
                "TEXT_TOO_LONG",
                format!("That text is too long ({bytes} bytes; limit is {} bytes).", inner.max_text_bytes),
            ));
        }
        if inner.texts.len() >= inner.max_texts {
            return Err(RoomError::new(
                "TOO_MANY_TEXTS",
                format!("The board already holds {} shared notes. Delete one first.", inner.max_texts),
            ));
        }
        let name = sanitize_text_name(raw_name);
        let now = iso_now();
        let expire_minutes = expires_in_minutes.unwrap_or(inner.auto_delete_minutes);
        let expires_at = expires_at_from(expire_minutes, now_ms());
        let note = TextRecord {
            id: Uuid::new_v4().to_string(),
            name,
            text,
            bytes,
            created_at: now,
            author: author.to_string(),
            expires_at,
            pinned: false,
        };
        inner.texts.push(note.clone());
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            inner.texts.retain(|item| item.id != note.id);
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        Ok(note)
    }

    pub fn remove_text(&self, id: &str) -> RoomResult<TextRecord> {
        let Some(id) = parse_uuid_id(id) else {
            return Err(RoomError::new("NOT_FOUND", "That shared text was not found."));
        };
        let mut inner = self.inner.lock().expect("store lock");
        let Some(index) = inner.texts.iter().position(|note| note.id == id) else {
            return Err(RoomError::new("NOT_FOUND", "That shared text was not found."));
        };
        let note = inner.texts.remove(index);
        let state = state_from_inner(&inner);
        if let Err(error) = self.persist_state_locked(&state) {
            inner.texts.push(note.clone());
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the room state: {error}")));
        }
        Ok(note)
    }

    pub fn update_settings(&self, payload: &Value) -> RoomResult<SettingsSnapshot> {
        let obj = payload.as_object().ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Settings must be an object."))?;
        let mut inner = self.inner.lock().expect("store lock");
        let mut next = SettingsOverrides {
            auto_delete_minutes: inner.overrides.auto_delete_minutes,
            max_file_bytes: inner.overrides.max_file_bytes,
            max_storage_bytes: inner.overrides.max_storage_bytes,
            max_text_bytes: inner.overrides.max_text_bytes,
            max_texts: inner.overrides.max_texts,
            collect_only: inner.overrides.collect_only,
        };
        let mut next_auto = inner.auto_delete_minutes;
        let mut next_file = inner.max_file_bytes;
        let mut next_storage = inner.max_storage_bytes;
        let mut next_text = inner.max_text_bytes;
        let mut next_texts = inner.max_texts;
        let mut next_collect = inner.collect_only;
        if let Some(value) = obj.get("autoDeleteMinutes") {
            let value = value.as_u64().ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Auto-delete minutes must be a whole number."))?;
            if value > MAX_AUTO_DELETE_MINUTES {
                return Err(RoomError::new("SETTINGS_INVALID", "Auto-delete minutes must be between 0 and 525600."));
            }
            next_auto = value;
            next.auto_delete_minutes = Some(value);
        }
        if let Some(value) = obj.get("maxFileBytes") {
            let value = value.as_u64().filter(|value| *value > 0).ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Max file size must be a positive whole number."))?;
            next_file = value;
            next.max_file_bytes = Some(value);
        }
        if let Some(value) = obj.get("maxStorageBytes") {
            let value = value.as_u64().filter(|value| *value > 0).ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Max storage must be a positive whole number."))?;
            next_storage = value;
            next.max_storage_bytes = Some(value);
        }
        if let Some(value) = obj.get("maxTextBytes") {
            let value = value.as_u64().filter(|value| *value > 0 && *value <= 64 * 1024 * 1024).ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Max text size must be a positive whole number up to 64 MB."))?;
            next_text = value as usize;
            next.max_text_bytes = Some(next_text);
        }
        if let Some(value) = obj.get("maxTexts") {
            let value = value.as_u64().filter(|value| *value > 0 && *value <= 10_000).ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Max texts must be a positive whole number up to 10000."))?;
            next_texts = value as usize;
            next.max_texts = Some(next_texts);
        }
        if let Some(value) = obj.get("collectOnly") {
            let value = value.as_bool().ok_or_else(|| RoomError::new("SETTINGS_INVALID", "Drop Box must be on or off."))?;
            next_collect = value;
            next.collect_only = Some(value);
        }
        if obj.contains_key("maxStorageBytes") {
            let used: u64 = inner.files.iter().map(|file| file.size).sum();
            if next_storage < used.saturating_add(inner.reserved_bytes) {
                return Err(RoomError::new("STORAGE_IN_USE", "Storage limit cannot be lower than the bytes already in use or reserved."));
            }
        }
        let previous = inner.overrides.clone();
        let previous_auto = inner.auto_delete_minutes;
        let previous_file = inner.max_file_bytes;
        let previous_storage = inner.max_storage_bytes;
        let previous_text = inner.max_text_bytes;
        let previous_texts = inner.max_texts;
        let previous_collect = inner.collect_only;
        inner.overrides = next;
        inner.auto_delete_minutes = next_auto;
        inner.max_file_bytes = next_file;
        inner.max_storage_bytes = next_storage;
        inner.max_text_bytes = next_text;
        inner.max_texts = next_texts;
        inner.collect_only = next_collect;
        if let Err(error) = self.write_settings_locked(&inner) {
            inner.overrides = previous;
            inner.auto_delete_minutes = previous_auto;
            inner.max_file_bytes = previous_file;
            inner.max_storage_bytes = previous_storage;
            inner.max_text_bytes = previous_text;
            inner.max_texts = previous_texts;
            inner.collect_only = previous_collect;
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the settings: {error}")));
        }
        Ok(SettingsSnapshot {
            auto_delete_minutes: inner.auto_delete_minutes,
            max_file_bytes: inner.max_file_bytes,
            max_storage_bytes: inner.max_storage_bytes,
            max_text_bytes: inner.max_text_bytes,
            max_texts: inner.max_texts,
            collect_only: inner.collect_only,
        })
    }

    pub fn rotate_pin(&self) -> RoomResult<String> {
        let mut inner = self.inner.lock().expect("store lock");
        let previous_pin = inner.pin.clone();
        let previous_secret = inner.secret.clone();
        let pin = generate_pin();
        let secret = generate_secret();
        inner.pin = pin.clone();
        inner.secret = secret;
        if let Err(error) = self.write_settings_locked(&inner) {
            inner.pin = previous_pin;
            inner.secret = previous_secret;
            return Err(RoomError::new("SAVE_FAILED", format!("Could not save the settings: {error}")));
        }
        Ok(pin)
    }

    fn write_settings(&self) -> std::io::Result<()> {
        let inner = self.inner.lock().expect("store lock");
        self.write_settings_locked(&inner)
    }

    fn write_settings_locked(&self, inner: &Inner) -> std::io::Result<()> {
        let mut obj = serde_json::Map::new();
        obj.insert("pin".into(), Value::String(inner.pin.clone()));
        obj.insert("sessionSecret".into(), Value::String(inner.secret.clone()));
        if let Some(value) = inner.overrides.auto_delete_minutes {
            obj.insert("autoDeleteMinutes".into(), Value::Number(value.into()));
        }
        if let Some(value) = inner.overrides.max_file_bytes {
            obj.insert("maxFileBytes".into(), Value::Number(value.into()));
        }
        if let Some(value) = inner.overrides.max_storage_bytes {
            obj.insert("maxStorageBytes".into(), Value::Number(value.into()));
        }
        if let Some(value) = inner.overrides.max_text_bytes {
            obj.insert("maxTextBytes".into(), Value::Number((value as u64).into()));
        }
        if let Some(value) = inner.overrides.max_texts {
            obj.insert("maxTexts".into(), Value::Number((value as u64).into()));
        }
        if let Some(value) = inner.overrides.collect_only {
            obj.insert("collectOnly".into(), Value::Bool(value));
        }
        let body = format!("{}\n", serde_json::to_string_pretty(&Value::Object(obj)).expect("settings json"));
        write_atomic(&self.settings_path, &body, true)
    }

    fn persist_state(&self) -> std::io::Result<()> {
        let inner = self.inner.lock().expect("store lock");
        self.persist_state_locked(&state_from_inner(&inner))
    }

    fn persist_state_locked(&self, state: &StateFile) -> std::io::Result<()> {
        let body = format!("{}\n", serde_json::to_string_pretty(state).expect("state json"));
        write_atomic(&self.state_path, &body, false)
    }
}

fn state_from_inner(inner: &Inner) -> StateFile {
    StateFile {
        files: inner.files.clone(),
        texts: inner.texts.clone(),
    }
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let body = fs::read_to_string(path).ok()?;
    serde_json::from_str(&body).ok()
}

fn write_atomic(path: &Path, body: &str, private: bool) -> std::io::Result<()> {
    let temp = path.with_extension(format!("{}.{}.tmp", std::process::id(), Uuid::new_v4()));
    fs::write(&temp, body)?;
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&temp, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    let _ = private;
    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn load_overrides(value: &Value) -> SettingsOverrides {
    let mut result = SettingsOverrides::default();
    if let Some(value) = value.get("autoDeleteMinutes").and_then(Value::as_u64).filter(|value| *value <= MAX_AUTO_DELETE_MINUTES) {
        result.auto_delete_minutes = Some(value);
    }
    if let Some(value) = value.get("maxFileBytes").and_then(Value::as_u64).filter(|value| *value > 0) {
        result.max_file_bytes = Some(value);
    }
    if let Some(value) = value.get("maxStorageBytes").and_then(Value::as_u64).filter(|value| *value > 0) {
        result.max_storage_bytes = Some(value);
    }
    if let Some(value) = value.get("maxTextBytes").and_then(Value::as_u64).filter(|value| *value > 0 && *value <= 64 * 1024 * 1024) {
        result.max_text_bytes = Some(value as usize);
    }
    if let Some(value) = value.get("maxTexts").and_then(Value::as_u64).filter(|value| *value > 0 && *value <= 10_000) {
        result.max_texts = Some(value as usize);
    }
    if let Some(value) = value.get("collectOnly").and_then(Value::as_bool) {
        result.collect_only = Some(value);
    }
    result
}

fn valid_pin(value: &str) -> bool {
    (4..=12).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_digit())
}

fn valid_uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok()
}

fn parse_uuid_id(value: &str) -> Option<String> {
    Uuid::parse_str(value).ok().map(|id| id.to_string())
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|value| value.as_millis() as i64).unwrap_or(0)
}

fn iso_now() -> String {
    chrono::Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn expires_at_from(auto_delete_minutes: u64, now_ms: i64) -> Option<String> {
    if auto_delete_minutes == 0 {
        return None;
    }
    let expires = now_ms + (auto_delete_minutes as i64) * 60_000;
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(expires)
        .map(|value| value.to_rfc3339_opts(SecondsFormat::Millis, true))
}

fn expires_ms(value: Option<&str>) -> Option<i64> {
    let value = value?;
    chrono::DateTime::parse_from_rfc3339(value).ok().map(|value| value.timestamp_millis())
}
