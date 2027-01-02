use crate::auth::{
    create_session, sanitize_device_name, sanitize_filename, sanitize_mime, safe_compare,
    verify_session,
};
use crate::config::{Config, MAX_AUTO_DELETE_MINUTES, VERSION};
use crate::store::{expires_at_from, FileRecord, RoomError, Store, TextRecord};
use async_stream::stream;
use axum::body::Body;
use axum::extract::{ConnectInfo, Path as AxumPath, Query, Request, State};
use axum::http::header::{self, HeaderName};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use base64::Engine;
use futures_util::StreamExt;
use qrcode::QrCode;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::convert::Infallible;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Component, Path as FsPath, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::broadcast;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

const CONTENT_SECURITY_POLICY: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const PDF_PREVIEW_POLICY: &str = "default-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
const MAX_BUNDLE_FILES: usize = 50;
const MAX_BUNDLE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const X_HOUSEDROP: HeaderName = HeaderName::from_static("x-housedrop");
const X_EXPIRES_MINUTES: HeaderName = HeaderName::from_static("x-expires-minutes");

#[derive(Clone, Debug)]
pub struct Auth {
    pub host: bool,
    pub device_id: String,
    pub label: String,
}

#[derive(Clone, Debug)]
struct PresenceDevice {
    id: String,
    label: String,
    role: &'static str,
}

#[derive(Debug)]
struct Attempt {
    count: usize,
    reset_at: u64,
}

#[derive(Clone)]
pub struct AppState {
    pub cfg: Arc<Config>,
    pub store: Arc<Store>,
    pub port: u16,
    pub tls: bool,
    pub tx: broadcast::Sender<String>,
    pub close_tx: broadcast::Sender<()>,
    pub presence: Arc<Mutex<HashMap<u64, PresenceDevice>>>,
    pub next_client_id: Arc<AtomicU64>,
    pub started_at: Instant,
    pub login_attempts: Arc<Mutex<HashMap<String, Attempt>>>,
    pub upload_attempts: Arc<Mutex<HashMap<String, Attempt>>>,
    pub text_attempts: Arc<Mutex<HashMap<String, Attempt>>>,
}

impl AppState {
    pub fn new(cfg: Arc<Config>, store: Arc<Store>, port: u16) -> Self {
        let (tx, _) = broadcast::channel(256);
        let (close_tx, _) = broadcast::channel(16);
        let tls = cfg.tls_enabled();
        Self {
            cfg,
            store,
            port,
            tls,
            tx,
            close_tx,
            presence: Arc::new(Mutex::new(HashMap::new())),
            next_client_id: Arc::new(AtomicU64::new(1)),
            started_at: Instant::now(),
            login_attempts: Arc::new(Mutex::new(HashMap::new())),
            upload_attempts: Arc::new(Mutex::new(HashMap::new())),
            text_attempts: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub retry_after: Option<u64>,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
            retry_after: None,
        }
    }

    pub fn with_retry(mut self, seconds: u64) -> Self {
        self.retry_after = Some(seconds);
        self
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut response = json_response(self.status, json!({"error": self.code, "message": self.message}));
        if let Some(seconds) = self.retry_after {
            if let Ok(value) = HeaderValue::from_str(&seconds.to_string()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
        }
        response
    }
}

impl From<RoomError> for ApiError {
    fn from(error: RoomError) -> Self {
        let status = match error.code {
            "NOT_FOUND" => StatusCode::NOT_FOUND,
            "STORAGE_FULL" | "TEXT_TOO_LONG" | "TOO_MANY_TEXTS" | "TOO_MANY_SHARES" => StatusCode::PAYLOAD_TOO_LARGE,
            "STORAGE_IN_USE" | "DUPLICATE_FILE" => StatusCode::CONFLICT,
            "EMPTY_TEXT" | "TEXT_REQUIRED" | "SETTINGS_INVALID" => StatusCode::BAD_REQUEST,
            "SAVE_FAILED" | "DELETE_FAILED" | "RESTORE_FAILED" => StatusCode::INTERNAL_SERVER_ERROR,
            _ => StatusCode::BAD_REQUEST,
        };
        ApiError::new(status, error.code, error.message)
    }
}

fn json_response(status: StatusCode, value: Value) -> Response {
    let body = serde_json::to_string(&value).unwrap_or_else(|_| "{\"error\":\"INTERNAL_ERROR\",\"message\":\"Could not encode the response.\"}".into());
    let mut response = Response::new(Body::from(body));
    *response.status_mut() = status;
    response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json; charset=utf-8"));
    response
}

fn redirect_to_app() -> Response {
    let mut response = Response::new(Body::empty());
    *response.status_mut() = StatusCode::SEE_OTHER;
    response.headers_mut().insert(header::LOCATION, HeaderValue::from_static("/"));
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|value| value.as_millis() as u64).unwrap_or(0)
}

fn iso_now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn format_bytes(bytes: u64) -> String {
    const KB: u64 = 1024;
    const MB: u64 = 1024 * KB;
    const GB: u64 = 1024 * MB;
    if bytes >= GB {
        let value = bytes as f64 / GB as f64;
        if (value.fract() - 0.0).abs() < 0.05 { format!("{} GB", value.round() as u64) } else { format!("{value:.1} GB") }
    } else if bytes >= MB {
        let value = bytes as f64 / MB as f64;
        if (value.fract() - 0.0).abs() < 0.05 { format!("{} MB", value.round() as u64) } else { format!("{value:.1} MB") }
    } else if bytes >= KB {
        let value = bytes as f64 / KB as f64;
        if (value.fract() - 0.0).abs() < 0.05 { format!("{} KB", value.round() as u64) } else { format!("{value:.1} KB") }
    } else {
        format!("{bytes} bytes")
    }
}

fn preview_info(name: &str) -> Option<(&'static str, &'static str)> {
    let lower = name.to_lowercase();
    let dot = lower.rfind('.')?;
    let ext = &lower[dot..];
    match ext {
        ".png" => Some(("image", "image/png")),
        ".jpg" | ".jpeg" => Some(("image", "image/jpeg")),
        ".gif" => Some(("image", "image/gif")),
        ".webp" => Some(("image", "image/webp")),
        ".avif" => Some(("image", "image/avif")),
        ".mp4" | ".m4v" => Some(("video", "video/mp4")),
        ".webm" => Some(("video", "video/webm")),
        ".mov" => Some(("video", "video/quicktime")),
        ".mp3" => Some(("audio", "audio/mpeg")),
        ".m4a" => Some(("audio", "audio/mp4")),
        ".wav" => Some(("audio", "audio/wav")),
        ".ogg" | ".oga" => Some(("audio", "audio/ogg")),
        ".flac" => Some(("audio", "audio/flac")),
        ".aac" => Some(("audio", "audio/aac")),
        ".pdf" => Some(("pdf", "application/pdf")),
        ".txt" | ".md" | ".markdown" | ".json" | ".csv" | ".tsv" | ".log" | ".yml" | ".yaml"
        | ".xml" | ".ini" | ".conf" | ".js" | ".mjs" | ".ts" | ".tsx" | ".jsx" | ".css"
        | ".html" | ".htm" | ".sh" | ".env" | ".toml" => Some(("text", "text/plain; charset=utf-8")),
        _ => None,
    }
}

fn public_file(file: &FileRecord) -> Value {
    let preview = preview_info(&file.name);
    json!({
        "id": file.id,
        "name": file.name,
        "size": file.size,
        "mime": if file.mime.is_empty() { "application/octet-stream" } else { file.mime.as_str() },
        "uploadedAt": file.uploaded_at,
        "uploader": if file.uploader.is_empty() { "Unknown device" } else { file.uploader.as_str() },
        "expiresAt": file.expires_at,
        "preview": preview.map(|(kind, _)| kind),
        "downloadUrl": format!("/api/files/{}/download", file.id),
        "previewUrl": preview.map(|_| format!("/api/files/{}/preview", file.id)),
        "sha256": file.sha256,
        "pinned": file.pinned,
        "downloads": file.downloads,
        "lastDownloadedAt": file.last_downloaded_at,
    })
}

fn public_text(note: &TextRecord) -> Value {
    json!({
        "id": note.id,
        "name": note.name,
        "text": note.text,
        "bytes": note.bytes,
        "createdAt": note.created_at,
        "author": if note.author.is_empty() { "Unknown device" } else { note.author.as_str() },
        "expiresAt": note.expires_at,
        "pinned": note.pinned,
    })
}

fn parse_cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    for value in headers.get_all(header::COOKIE).iter() {
        let Ok(text) = value.to_str() else { continue };
        for part in text.split(';') {
            let trimmed = part.trim();
            if let Some((key, value)) = trimmed.split_once('=') {
                if key.trim() == name {
                    return Some(value.trim().to_string());
                }
            }
        }
    }
    None
}

fn cookie_header(value: &str, max_age: i64, secure: bool) -> String {
    let mut cookie = format!(
        "hd_session={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

fn request_is_https(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(|value| value.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false)
}

fn is_loopback(remote: IpAddr) -> bool {
    match remote {
        IpAddr::V4(ip) => ip.is_loopback(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.to_ipv4_mapped().map(|ip| ip.is_loopback()).unwrap_or(false),
    }
}

fn auth_from_headers(state: &AppState, headers: &HeaderMap, remote: IpAddr) -> Option<Auth> {
    if is_loopback(remote) {
        return Some(Auth {
            host: true,
            device_id: "host".into(),
            label: "Host".into(),
        });
    }
    let token = parse_cookie_value(headers, "hd_session")?;
    let session = verify_session(&state.store.secret(), &token)?;
    Some(Auth {
        host: false,
        device_id: session.device_id,
        label: session.label,
    })
}

fn require_auth(state: &AppState, headers: &HeaderMap, remote: IpAddr) -> Result<Auth, ApiError> {
    auth_from_headers(state, headers, remote)
        .ok_or_else(|| ApiError::new(StatusCode::UNAUTHORIZED, "AUTH_REQUIRED", "Join the house drop first."))
}

fn require_host(auth: &Auth) -> Result<(), ApiError> {
    if auth.host {
        Ok(())
    } else {
        Err(ApiError::new(StatusCode::FORBIDDEN, "HOST_ONLY", "Only the host screen can do that."))
    }
}

fn guard_mutation(headers: &HeaderMap) -> Result<(), ApiError> {
    if headers.get(X_HOUSEDROP) != Some(&HeaderValue::from_static("1")) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "CSRF_HEADER", "Missing HouseDrop request header."));
    }
    if headers
        .get("sec-fetch-site")
        .and_then(|value| value.to_str().ok())
        .map(|value| value.eq_ignore_ascii_case("cross-site"))
        .unwrap_or(false)
    {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "BAD_ORIGIN", "Cross-origin requests are blocked."));
    }
    if let Some(origin) = headers.get(header::ORIGIN) {
        let Ok(origin) = origin.to_str() else {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "BAD_ORIGIN", "Cross-origin requests are blocked."));
        };
        let Ok(uri) = origin.parse::<axum::http::Uri>() else {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "BAD_ORIGIN", "Cross-origin requests are blocked."));
        };
        let authority = uri.authority().map(|value| value.as_str()).unwrap_or("");
        let host = headers.get(header::HOST).and_then(|value| value.to_str().ok()).unwrap_or("");
        if authority != host {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "BAD_ORIGIN", "Cross-origin requests are blocked."));
        }
    }
    Ok(())
}

fn require_writer(state: &AppState, headers: &HeaderMap, remote: IpAddr) -> Result<Auth, ApiError> {
    let auth = require_auth(state, headers, remote)?;
    guard_mutation(headers)?;
    Ok(auth)
}

fn require_board_read(state: &AppState, auth: &Auth) -> Result<(), ApiError> {
    if !auth.host && state.store.collect_only() {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "COLLECT_ONLY",
            "Drop Box mode is on. Guests can upload files only.",
        ));
    }
    Ok(())
}

fn upload_expiry_minutes(headers: &HeaderMap) -> Result<Option<u64>, ApiError> {
    let Some(raw) = headers.get(&X_EXPIRES_MINUTES) else {
        return Ok(None);
    };
    let raw = raw
        .to_str()
        .map_err(|_| ApiError::new(StatusCode::BAD_REQUEST, "EXPIRY_INVALID", "Expiry must be a whole number of minutes."))?;
    let value: u64 = raw
        .trim()
        .parse()
        .map_err(|_| ApiError::new(StatusCode::BAD_REQUEST, "EXPIRY_INVALID", "Expiry must be a whole number of minutes."))?;
    if value > MAX_AUTO_DELETE_MINUTES {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "EXPIRY_INVALID",
            "Expiry must be between 0 and 525600 minutes.",
        ));
    }
    Ok(Some(value))
}

fn body_expiry_minutes(body: &Value) -> Result<Option<u64>, ApiError> {
    let Some(value) = body.get("expiresInMinutes") else {
        return Ok(None);
    };
    if value.is_null() {
        return Ok(None);
    }
    let value = value
        .as_u64()
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "EXPIRY_INVALID", "Expiry must be a whole number of minutes."))?;
    if value > MAX_AUTO_DELETE_MINUTES {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "EXPIRY_INVALID",
            "Expiry must be between 0 and 525600 minutes.",
        ));
    }
    Ok(Some(value))
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

async fn compute_file_sha256(path: &FsPath) -> Result<String, ApiError> {
    let mut handle = tokio::fs::File::open(path)
        .await
        .map_err(|_| ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "That file is missing from the board."))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 256 * 1024];
    loop {
        let read = handle
            .read(&mut buffer)
            .await
            .map_err(|_| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "READ_FAILED", "Could not read that file."))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex_encode(&hasher.finalize()))
}

fn event_is_board_data(data: &str) -> bool {
    match serde_json::from_str::<Value>(data) {
        Ok(value) => matches!(
            value.get("type").and_then(Value::as_str),
            Some("file-added" | "file-updated" | "file-removed" | "text-added" | "text-updated" | "text-removed")
        ),
        Err(_) => false,
    }
}

fn check_rate(map: &Arc<Mutex<HashMap<String, Attempt>>>, key: &str, limit: usize, window_ms: u64) -> (bool, u64) {
    let now = now_ms();
    let mut map = map.lock().expect("rate map");
    if map.len() > 2000 {
        map.retain(|_, attempt| now <= attempt.reset_at);
    }
    let attempt = map.entry(key.to_string()).or_insert_with(|| Attempt { count: 0, reset_at: now + window_ms });
    if now > attempt.reset_at {
        attempt.count = 0;
        attempt.reset_at = now + window_ms;
    }
    let allowed = attempt.count < limit;
    if allowed {
        attempt.count += 1;
    }
    let retry_after = ((attempt.reset_at.saturating_sub(now) + 999) / 1000).max(1);
    (allowed, retry_after)
}

fn check_login_limit(state: &AppState, key: &str) -> bool {
    let now = now_ms();
    let map = state.login_attempts.lock().expect("login map");
    let Some(attempt) = map.get(key) else { return true };
    if now > attempt.reset_at {
        true
    } else {
        attempt.count < state.cfg.login_limit
    }
}

fn record_failed_login(state: &AppState, key: &str) {
    let now = now_ms();
    let mut map = state.login_attempts.lock().expect("login map");
    if map.len() > 2000 {
        map.retain(|_, attempt| now <= attempt.reset_at);
    }
    let attempt = map.entry(key.to_string()).or_insert_with(|| Attempt {
        count: 0,
        reset_at: now + state.cfg.login_window_ms,
    });
    if now > attempt.reset_at {
        attempt.count = 0;
        attempt.reset_at = now + state.cfg.login_window_ms;
    }
    attempt.count += 1;
}

fn clear_login_limit(state: &AppState, key: &str) {
    state.login_attempts.lock().expect("login map").remove(key);
}

fn json_limit(state: &AppState) -> usize {
    (state.store.max_text_bytes() * 6 + 4096).max(64 * 1024)
}

async fn read_json(req: Request, limit: usize) -> Result<Value, ApiError> {
    let bytes = axum::body::to_bytes(req.into_body(), limit)
        .await
        .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "TOO_LARGE", "That request is too large."))?;
    if bytes.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| ApiError::new(StatusCode::BAD_REQUEST, "BAD_JSON", "That request was not valid JSON."))
}

fn role_limits(state: &AppState) -> Value {
    let settings = state.store.settings_snapshot();
    json!({
        "maxFileBytes": settings.max_file_bytes,
        "maxStorageBytes": settings.max_storage_bytes,
        "maxTextBytes": settings.max_text_bytes,
        "maxTexts": settings.max_texts,
    })
}

fn text_limits(state: &AppState) -> Value {
    let settings = state.store.settings_snapshot();
    json!({"maxTextBytes": settings.max_text_bytes, "maxTexts": settings.max_texts})
}

/// One IPv4 address to advertise, with the interface name and CIDR prefix it came from.
pub type LanCandidate = (String, Ipv4Addr, u8);

/// RFC 1918 private ranges: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16.
pub fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

/// Tailscale's CGNAT range: 100.64.0.0/10 (100.64.0.0 through 100.127.255.255).
pub fn is_tailscale_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 100 && (64..=127).contains(&b)
}

/// Interfaces that usually do not lead to a phone on the house Wi-Fi.
pub fn is_virtual_interface(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    ["docker", "br-", "veth", "utun", "tun", "wg", "tailscale", "zt", "vmnet", "vboxnet", "virbr"]
        .iter()
        .any(|prefix| name.starts_with(prefix))
}

/// Lower is better. Normal private Wi-Fi/Ethernet first, Tailscale last.
fn address_rank(name: &str, ip: Ipv4Addr, prefix_len: u8) -> u8 {
    if is_tailscale_ipv4(ip) {
        return 4;
    }
    if is_private_ipv4(ip) {
        if is_virtual_interface(name) || prefix_len == 32 { 3 } else { 0 }
    } else {
        2
    }
}

/// Rank candidate addresses by how likely a phone on the Wi-Fi can reach them,
/// dedupe by IP, and sort numerically within each rank.
pub fn rank_lan_candidates(candidates: &[LanCandidate]) -> Vec<String> {
    let mut best: BTreeMap<Ipv4Addr, u8> = BTreeMap::new();
    for (name, ip, prefix_len) in candidates {
        let rank = address_rank(name, *ip, *prefix_len);
        let entry = best.entry(*ip).or_insert(rank);
        if rank < *entry {
            *entry = rank;
        }
    }
    let mut ranked: Vec<(u8, Ipv4Addr)> = best.into_iter().map(|(ip, rank)| (rank, ip)).collect();
    ranked.sort();
    ranked.into_iter().map(|(_, ip)| ip.to_string()).collect()
}

pub fn lan_addresses() -> Vec<String> {
    let mut candidates: Vec<LanCandidate> = Vec::new();
    if let Ok(interfaces) = if_addrs::get_if_addrs() {
        for interface in interfaces {
            if let if_addrs::IfAddr::V4(addr) = interface.addr {
                if !addr.ip.is_loopback() && !addr.ip.is_link_local() {
                    candidates.push((interface.name, addr.ip, addr.prefixlen));
                }
            }
        }
    }
    rank_lan_candidates(&candidates)
}

fn scheme(tls: bool) -> &'static str {
    if tls { "https" } else { "http" }
}

pub fn lan_urls(port: u16, tls: bool) -> Vec<String> {
    let scheme = scheme(tls);
    lan_addresses().into_iter().map(|address| format!("{scheme}://{address}:{port}")).collect()
}

/// The first ranked LAN URL, or loopback when there is no LAN address.
pub fn join_base(urls: &[String], port: u16, tls: bool) -> String {
    urls.first().cloned().unwrap_or_else(|| format!("{}://127.0.0.1:{port}", scheme(tls)))
}

fn join_details(port: u16, pin: &str, tls: bool) -> (Vec<String>, String, String, String) {
    let urls = lan_urls(port, tls);
    let base = join_base(&urls, port, tls);
    let join_url = format!("{base}/#pin={}", percent_encode_component(pin));
    let qr_data_url = qr_data_url(&join_url);
    (urls, join_url, qr_data_url, base)
}

fn qr_data_url(value: &str) -> String {
    let Ok(code) = QrCode::new(value.as_bytes()) else { return String::new() };
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(220, 220)
        .quiet_zone(true)
        .build();
    format!(
        "data:image/svg+xml;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(svg.as_bytes())
    )
}

fn presence_devices(presence: &Arc<Mutex<HashMap<u64, PresenceDevice>>>) -> Vec<Value> {
    let map = presence.lock().expect("presence lock");
    let mut unique: HashMap<String, PresenceDevice> = HashMap::new();
    for device in map.values() {
        unique.entry(device.id.clone()).or_insert_with(|| device.clone());
    }
    let mut devices: Vec<_> = unique.into_values().collect();
    devices.sort_by(|a, b| {
        if a.role == b.role {
            a.label.cmp(&b.label)
        } else if a.role == "host" {
            std::cmp::Ordering::Less
        } else {
            std::cmp::Ordering::Greater
        }
    });
    devices.iter().map(|device| json!({"id": device.id, "label": device.label, "role": device.role})).collect()
}

fn broadcast_presence(state: &AppState) {
    let devices = presence_devices(&state.presence);
    let online = state.presence.lock().expect("presence lock").len();
    let _ = state.tx.send(json!({"type": "presence", "online": online, "devices": devices}).to_string());
}

struct PresenceGuard {
    presence: Arc<Mutex<HashMap<u64, PresenceDevice>>>,
    tx: broadcast::Sender<String>,
    client_id: u64,
}

impl PresenceGuard {
    fn new(presence: Arc<Mutex<HashMap<u64, PresenceDevice>>>, tx: broadcast::Sender<String>, client_id: u64) -> Self {
        Self { presence, tx, client_id }
    }
}

impl Drop for PresenceGuard {
    fn drop(&mut self) {
        let devices = {
            let mut map = self.presence.lock().expect("presence lock");
            map.remove(&self.client_id);
            let mut unique: HashMap<String, PresenceDevice> = HashMap::new();
            for device in map.values() {
                unique.entry(device.id.clone()).or_insert_with(|| device.clone());
            }
            let online = map.len();
            let mut devices: Vec<PresenceDevice> = unique.into_values().collect();
            devices.sort_by(|a, b| {
                if a.role == b.role {
                    a.label.cmp(&b.label)
                } else if a.role == "host" {
                    std::cmp::Ordering::Less
                } else {
                    std::cmp::Ordering::Greater
                }
            });
            (online, devices.iter().map(|device| json!({"id": device.id, "label": device.label, "role": device.role})).collect::<Vec<_>>())
        };
        let _ = self.tx.send(json!({"type": "presence", "online": devices.0, "devices": devices.1}).to_string());
    }
}

fn percent_encode_component(value: &str) -> String {
    let mut output = String::new();
    for byte in value.bytes() {
        let ch = byte as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '!' | '~' | '*' | '\'' | '(' | ')') {
            if matches!(ch, '\'' | '(' | ')' | '*') {
                output.push_str(&format!("%{:02X}", byte));
            } else {
                output.push(ch);
            }
        } else {
            output.push_str(&format!("%{byte:02X}"));
        }
    }
    output
}

fn unique_zip_name(name: &str, used: &mut HashSet<String>) -> String {
    let base = sanitize_filename(name);
    let base = if base.is_empty() { "file".to_string() } else { base };
    let (stem, ext) = match base.rfind('.') {
        Some(index) if index > 0 && index + 1 < base.len() => (&base[..index], Some(&base[index + 1..])),
        _ => (base.as_str(), None),
    };
    let mut candidate = base.clone();
    let mut index = 2u32;
    while !used.insert(candidate.clone()) {
        candidate = match ext {
            Some(ext) => format!("{stem} ({index}).{ext}"),
            None => format!("{stem} ({index})"),
        };
        index += 1;
    }
    candidate
}

fn build_bundle_zip(destination: &FsPath, entries: &[(String, PathBuf)]) -> Result<(), String> {
    let file = std::fs::File::create(destination).map_err(|error| format!("create bundle: {error}"))?;
    let mut writer = zip::ZipWriter::new(std::io::BufWriter::new(file));
    let options = zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut used = HashSet::new();
    for (name, path) in entries {
        let zip_name = unique_zip_name(name, &mut used);
        writer.start_file(zip_name, options).map_err(|error| format!("add bundle entry: {error}"))?;
        let mut source = std::fs::File::open(path).map_err(|error| format!("open bundle entry: {error}"))?;
        std::io::copy(&mut source, &mut writer).map_err(|error| format!("write bundle entry: {error}"))?;
    }
    writer.finish().map_err(|error| format!("finish bundle: {error}"))?;
    Ok(())
}

fn content_disposition(filename: &str, disposition: &str) -> String {
    let safe = sanitize_filename(filename);
    let ascii: String = safe
        .chars()
        .map(|ch| if ch.is_ascii() && ch != '"' && ch != '\\' { ch } else { '_' })
        .collect();
    format!("{disposition}; filename=\"{ascii}\"; filename*=UTF-8''{}", percent_encode_component(&safe))
}

fn parse_byte_range(header: &str, size: u64) -> Option<(u64, u64)> {
    let value = header.trim();
    if value.is_empty() || value.contains(',') {
        return None;
    }
    let Some(prefix) = value.get(..6) else { return None };
    if !prefix.eq_ignore_ascii_case("bytes=") {
        return None;
    }
    let value = value.get(6..)?;
    let (raw_start, raw_end) = value.split_once('-')?;
    if raw_start.is_empty() && raw_end.is_empty() {
        return None;
    }
    if raw_start.is_empty() {
        let suffix: u64 = raw_end.parse().ok()?;
        if suffix == 0 || size == 0 {
            return None;
        }
        let start = size.saturating_sub(suffix);
        return Some((start, size - 1));
    }
    let start: u64 = raw_start.parse().ok()?;
    if start >= size {
        return None;
    }
    let end = if raw_end.is_empty() {
        size - 1
    } else {
        let end: u64 = raw_end.parse().ok()?;
        if end < start {
            return None;
        }
        end.min(size - 1)
    };
    if start > end {
        None
    } else {
        Some((start, end))
    }
}

fn range_error(total: u64) -> Response {
    let mut response = json_response(
        StatusCode::RANGE_NOT_SATISFIABLE,
        json!({"error": "RANGE_NOT_SATISFIABLE", "message": "That byte range is not available."}),
    );
    response.headers_mut().insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Ok(value) = HeaderValue::from_str(&format!("bytes */{total}")) {
        response.headers_mut().insert(header::CONTENT_RANGE, value);
    }
    response
}

async fn stream_file_response(req: Request, path: &FsPath, total: u64, file: &FileRecord, content_type: &str, disposition: &str) -> Response {
    let range_header = req.headers().get(header::RANGE).and_then(|value| value.to_str().ok()).map(str::to_string);
    let method = req.method().clone();
    let range = if let Some(value) = range_header.as_deref() {
        let Some(parsed) = parse_byte_range(value, total) else {
            return range_error(total);
        };
        Some(parsed)
    } else {
        None
    };
    let (start, end) = range.unwrap_or((0, total.saturating_sub(1)));
    let length = if total == 0 { 0 } else { end - start + 1 };
    let mut response = Response::new(if method == Method::HEAD || length == 0 {
        Body::empty()
    } else {
        let Ok(mut handle) = tokio::fs::File::open(path).await else {
            return json_response(StatusCode::NOT_FOUND, json!({"error": "NOT_FOUND", "message": "That file is missing from the board."}));
        };
        if start > 0 {
            if tokio::io::AsyncSeekExt::seek(&mut handle, std::io::SeekFrom::Start(start)).await.is_err() {
                return json_response(StatusCode::INTERNAL_SERVER_ERROR, json!({"error": "READ_FAILED", "message": "Could not read that file."}));
            }
        }
        let stream = ReaderStream::with_capacity(handle.take(length), 256 * 1024);
        Body::from_stream(stream)
    });
    *response.status_mut() = if range.is_some() { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK };
    let headers = response.headers_mut();
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    if let Ok(value) = HeaderValue::from_str(content_type) {
        headers.insert(header::CONTENT_TYPE, value);
    }
    if let Ok(value) = HeaderValue::from_str(&content_disposition(&file.name, disposition)) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(value) = HeaderValue::from_str(&length.to_string()) {
        headers.insert(header::CONTENT_LENGTH, value);
    }
    if let Some((start, end)) = range {
        if let Ok(value) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")) {
            headers.insert(header::CONTENT_RANGE, value);
        }
    }
    response
}

fn content_type_for_path(path: &FsPath) -> &'static str {
    let ext = path.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "map" => "application/json",
        _ => "application/octet-stream",
    }
}

fn host_is_loopback(headers: &HeaderMap) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    host == "localhost"
        || host.starts_with("localhost:")
        || host == "127.0.0.1"
        || host.starts_with("127.0.0.1:")
        || host == "[::1]"
        || host.starts_with("[::1]:")
}

async fn security_headers(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let path = req.uri().path().to_string();
    let is_api = path.starts_with("/api");
    let trustworthy_origin = state.tls || request_is_https(req.headers()) || host_is_loopback(req.headers());
    let is_pdf_preview = path.starts_with("/api/files/")
        && path.ends_with("/preview")
        && (req.method() == Method::GET || req.method() == Method::HEAD);
    let mut response = next.run(req).await;
    let is_pdf_response = is_pdf_preview
        && response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(|value| value.starts_with("application/pdf"))
            .unwrap_or(false);
    let headers = response.headers_mut();
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert("permissions-policy", HeaderValue::from_static("camera=(), microphone=(), geolocation=()"));
    headers.insert("cross-origin-resource-policy", HeaderValue::from_static("same-origin"));
    if trustworthy_origin {
        headers.insert("cross-origin-opener-policy", HeaderValue::from_static("same-origin"));
    }
    headers.insert("x-permitted-cross-domain-policies", HeaderValue::from_static("none"));
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(if is_pdf_response {
        PDF_PREVIEW_POLICY
    } else {
        CONTENT_SECURITY_POLICY
    }));
    if is_pdf_response {
        headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("SAMEORIGIN"));
    }
    if is_api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/session", post(session_login))
        .route("/api/session/logout", post(session_logout))
        .route("/api/room", get(room_info))
        .route("/api/files", get(list_files).post(upload_file))
        .route("/api/files/bundle", get(bundle_files))
        .route("/api/files/{id}", axum::routing::delete(delete_file))
        .route("/api/files/{id}/restore", post(restore_file))
        .route("/api/files/{id}/download", get(download_file).head(download_file))
        .route("/api/files/{id}/preview", get(preview_file).head(preview_file))
        .route("/api/files/{id}/checksum", get(file_checksum))
        .route("/api/files/{id}/pin", post(pin_file))
        .route("/api/texts", get(list_texts).post(share_text))
        .route("/api/texts/{id}", axum::routing::delete(delete_text))
        .route("/api/texts/{id}/pin", post(pin_text))
        .route("/api/host/settings", get(get_settings).post(update_settings))
        .route("/api/host/rotate-pin", post(rotate_pin))
        .route("/api/events", get(events))
        .fallback(static_handler)
        .layer(middleware::from_fn_with_state(state.clone(), security_headers))
        .with_state(state)
}

pub fn spawn_sweeper(state: AppState) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(15));
        ticker.tick().await;
        loop {
            ticker.tick().await;
            if let Ok(removed) = state.store.purge_expired(now_ms() as i64) {
                if !removed.files.is_empty() || !removed.texts.is_empty() {
                    let storage = state.store.storage_snapshot();
                    for file in removed.files {
                        let _ = state.tx.send(json!({"type": "file-removed", "id": file.id, "name": file.name, "storage": storage, "expired": true}).to_string());
                    }
                    for note in removed.texts {
                        let _ = state.tx.send(json!({"type": "text-removed", "id": note.id, "name": note.name, "expired": true}).to_string());
                    }
                }
            }
        }
    });
}

async fn health(State(state): State<AppState>) -> Response {
    json_response(
        StatusCode::OK,
        json!({"ok": true, "name": "HouseDrop", "version": VERSION, "uptimeSeconds": state.started_at.elapsed().as_secs()}),
    )
}

async fn session_login(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Result<Response, ApiError> {
    let remote = addr.ip();
    let ip = remote.to_string();
    if !check_login_limit(&state, &ip) {
        let retry = state
            .login_attempts
            .lock()
            .expect("login map")
            .get(&ip)
            .map(|attempt| ((attempt.reset_at.saturating_sub(now_ms()) + 999) / 1000).max(1))
            .unwrap_or(60);
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS", "Too many PIN attempts. Wait a moment and try again.").with_retry(retry));
    }
    let headers = req.headers().clone();
    let body = read_json(req, json_limit(&state)).await?;
    let pin = body.get("pin").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if !safe_compare(pin, &state.store.pin()) {
        record_failed_login(&state, &ip);
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, "INVALID_PIN", "That PIN is not right. Check the host screen and try again."));
    }
    clear_login_limit(&state, &ip);
    let device = body.get("device").and_then(Value::as_str).unwrap_or("");
    let token = create_session(&state.store.secret(), state.cfg.session_ttl_ms as i64, Some(device), None);
    let secure = state.tls || request_is_https(&headers);
    let cookie = cookie_header(&token, (state.cfg.session_ttl_ms / 1000) as i64, secure);
    let mut response = json_response(StatusCode::OK, json!({"ok": true, "deviceLabel": sanitize_device_name(device)}));
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        response.headers_mut().insert(header::SET_COOKIE, value);
    }
    Ok(response)
}

async fn session_logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let secure = state.tls || request_is_https(&headers);
    let mut response = json_response(StatusCode::OK, json!({"ok": true}));
    if let Ok(value) = HeaderValue::from_str(&cookie_header("", 0, secure)) {
        response.headers_mut().insert(header::SET_COOKIE, value);
    }
    response
}

async fn room_info(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Response {
    let auth = auth_from_headers(&state, &headers, addr.ip());
    let settings = state.store.settings_snapshot();
    let settings_value = serde_json::to_value(&settings).unwrap_or(Value::Null);
    let limits = role_limits(&state);
    let storage = state.store.storage_snapshot();
    let Some(auth) = auth else {
        return json_response(
            StatusCode::OK,
            json!({
                "authenticated": false,
                "host": false,
                "needsPin": true,
                "limits": limits,
                "settings": settings_value,
            }),
        );
    };
    let mut payload = json!({
        "authenticated": true,
        "host": auth.host,
        "needsPin": false,
        "role": if auth.host { "host" } else { "guest" },
        "deviceLabel": auth.label,
        "devices": presence_devices(&state.presence),
        "storage": storage,
        "online": state.presence.lock().expect("presence lock").len(),
        "limits": limits,
        "settings": settings_value,
    });
    if auth.host {
        let (urls, join_url, qr, _) = join_details(state.port, &state.store.pin(), state.tls);
        payload["pin"] = json!(state.store.pin());
        payload["lanUrls"] = json!(urls);
        payload["joinUrl"] = json!(join_url);
        payload["qrDataUrl"] = json!(qr);
    }
    json_response(StatusCode::OK, payload)
}

async fn list_files(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    if !auth.host && state.store.collect_only() {
        return Ok(json_response(StatusCode::OK, json!({
            "files": [],
            "storage": state.store.storage_snapshot(),
            "collectOnly": true,
        })));
    }
    let files: Vec<Value> = state.store.list_files().iter().map(public_file).collect();
    Ok(json_response(StatusCode::OK, json!({"files": files, "storage": state.store.storage_snapshot()})))
}

fn upload_filename(headers: &HeaderMap) -> String {
    let raw = headers.get("x-file-name").and_then(|value| value.to_str().ok()).unwrap_or("file");
    let decoded = percent_decode(raw).unwrap_or_else(|| raw.to_string());
    sanitize_filename(&decoded)
}

fn percent_decode(value: &str) -> Option<String> {
    percent_encoding::percent_decode_str(value).decode_utf8().ok().map(|value| value.to_string())
}

async fn upload_file(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Result<Response, ApiError> {
    let remote = addr.ip();
    let auth = require_writer(&state, req.headers(), remote)?;
    let ip = remote.to_string();
    let (allowed, retry) = check_rate(&state.upload_attempts, &ip, state.cfg.upload_limit, state.cfg.upload_window_ms);
    if !allowed {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "TOO_MANY_UPLOADS", "Too many uploads from this device. Wait a minute and try again.").with_retry(retry));
    }
    let expiry_minutes = upload_expiry_minutes(req.headers())?;
    let filename = upload_filename(req.headers());
    let mime_header = req
        .headers()
        .get("x-file-type")
        .or_else(|| req.headers().get("x-file-mime"))
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream");
    let mime = sanitize_mime(mime_header);
    let content_length = req.headers().get(header::CONTENT_LENGTH).and_then(|value| value.to_str().ok()).and_then(|value| value.parse::<u64>().ok());
    let settings = state.store.settings_snapshot();
    let max_file = settings.max_file_bytes;
    if let Some(length) = content_length {
        if length > max_file {
            return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "TOO_LARGE", format!("File is too big. The limit is {}.", format_bytes(max_file))));
        }
        if length > state.store.available_bytes() {
            return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "STORAGE_FULL", "The house drop is full. Delete a file to make room."));
        }
    }
    let mut reserved: u64 = 0;
    let mut temp_path: Option<PathBuf> = None;
    let mut written: u64 = 0;
    let result: Result<FileRecord, ApiError> = async {
        let tmp_dir = state.cfg.data_dir.join("tmp");
        let id = Uuid::new_v4().to_string();
        let temp = tmp_dir.join(&id);
        temp_path = Some(temp.clone());
        if let Some(length) = content_length {
            state.store.reserve(length)?;
            reserved = length;
        }
        let mut handle = tokio::fs::File::create(&temp).await.map_err(|error| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "UPLOAD_FAILED", format!("Could not create the file: {error}")))?;
        let mut hasher = Sha256::new();
        let mut body = req.into_body().into_data_stream();
        while let Some(chunk) = body.next().await {
            let chunk = chunk.map_err(|_| ApiError::new(StatusCode::BAD_REQUEST, "UPLOAD_INTERRUPTED", "The upload stopped before it finished."))?;
            let len = chunk.len() as u64;
            if written.saturating_add(len) > max_file {
                return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "TOO_LARGE", format!("File is too big. The limit is {}.", format_bytes(max_file))));
            }
            if content_length.is_none() {
                state.store.reserve(len)?;
                reserved += len;
            }
            if let Err(error) = handle.write_all(&chunk).await {
                return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "UPLOAD_FAILED", format!("Could not write the file: {error}")));
            }
            hasher.update(&chunk);
            written += len;
        }
        let _ = handle.flush().await;
        if let Some(length) = content_length {
            if written != length {
                return Err(ApiError::new(StatusCode::BAD_REQUEST, "UPLOAD_INCOMPLETE", "The upload did not match the declared size."));
            }
        }
        if reserved > written {
            state.store.cancel_reserved(reserved - written)?;
            reserved = written;
        }
        let file_path = state.cfg.data_dir.join("files").join(&id);
        if let Err(error) = tokio::fs::rename(&temp, &file_path).await {
            state.store.cancel_reserved(reserved)?;
            reserved = 0;
            let _ = tokio::fs::remove_file(&temp).await;
            return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "UPLOAD_FAILED", format!("Could not finish the file: {error}")));
        }
        let now = iso_now();
        let expire_minutes = expiry_minutes.unwrap_or(state.store.settings_snapshot().auto_delete_minutes);
        let record = FileRecord {
            id,
            name: filename,
            size: written,
            mime,
            uploaded_at: now,
            uploader: auth.label,
            expires_at: expires_at_from(expire_minutes, now_ms() as i64),
            sha256: Some(hex_encode(&hasher.finalize())),
            pinned: false,
            downloads: 0,
            last_downloaded_at: None,
        };
        if let Err(error) = state.store.commit_file(record.clone()) {
            let _ = tokio::fs::remove_file(&file_path).await;
            let _ = state.store.cancel_reserved(reserved);
            return Err(error.into());
        }
        temp_path = None;
        Ok(record)
    }
    .await;
    if result.is_err() {
        if let Some(path) = temp_path {
            let _ = tokio::fs::remove_file(path).await;
        }
        if reserved > 0 {
            let _ = state.store.cancel_reserved(reserved);
        }
    }
    let record = result?;
    let storage = state.store.storage_snapshot();
    let payload = json!({"file": public_file(&record), "storage": storage});
    let _ = state.tx.send(json!({"type": "file-added", "file": public_file(&record), "storage": storage}).to_string());
    Ok(json_response(StatusCode::CREATED, payload))
}

fn map_not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "That file was not found.")
}

#[derive(Deserialize)]
struct BundleQuery {
    ids: Option<String>,
}

async fn bundle_files(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Query(query): Query<BundleQuery>,
    req: Request,
) -> Result<Response, ApiError> {
    let Some(auth) = auth_from_headers(&state, req.headers(), addr.ip()) else {
        return Ok(redirect_to_app());
    };
    require_board_read(&state, &auth)?;
    let raw = query.ids.unwrap_or_default();
    if raw.trim().is_empty() {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "EMPTY_BUNDLE", "Choose at least one file to bundle."));
    }
    let mut ids: Vec<String> = Vec::new();
    for part in raw.split(',') {
        let id = part.trim();
        if id.is_empty() {
            continue;
        }
        if ids.iter().any(|existing| existing == id) {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "DUPLICATE_SELECTION", "Each file can only be bundled once."));
        }
        ids.push(id.to_string());
    }
    if ids.is_empty() {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "EMPTY_BUNDLE", "Choose at least one file to bundle."));
    }
    if ids.len() > MAX_BUNDLE_FILES {
        return Err(ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "BUNDLE_TOO_LARGE",
            format!("A bundle can hold at most {MAX_BUNDLE_FILES} files."),
        ));
    }
    let mut entries: Vec<(String, PathBuf)> = Vec::with_capacity(ids.len());
    let mut total: u64 = 0;
    for id in &ids {
        let Some(file) = state.store.get_file(id) else {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "One of those files is no longer on the board."));
        };
        let Some(path) = state.store.file_path(&file.id) else {
            return Err(map_not_found());
        };
        total = total.checked_add(file.size).ok_or_else(|| {
            ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "BUNDLE_TOO_LARGE", "That bundle is too large.")
        })?;
        if total > MAX_BUNDLE_BYTES {
            return Err(ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "BUNDLE_TOO_LARGE",
                "A bundle can hold at most 2 GiB.",
            ));
        }
        entries.push((file.name.clone(), path));
    }
    let tmp_path = state.cfg.data_dir.join("tmp").join(format!("bundle-{}.zip", Uuid::new_v4()));
    let destination = tmp_path.clone();
    let build = tokio::task::spawn_blocking(move || build_bundle_zip(&destination, &entries)).await;
    let build = match build {
        Ok(Ok(())) => Ok(()),
        Ok(Err(error)) => Err(error),
        Err(_) => Err("bundle task stopped".into()),
    };
    if let Err(error) = build {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "BUNDLE_FAILED", format!("Could not build that bundle: {error}")));
    }
    let metadata = match tokio::fs::metadata(&tmp_path).await {
        Ok(metadata) => metadata,
        Err(error) => {
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "BUNDLE_FAILED", format!("Could not read that bundle: {error}")));
        }
    };
    let handle = match tokio::fs::File::open(&tmp_path).await {
        Ok(handle) => handle,
        Err(error) => {
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "BUNDLE_FAILED", format!("Could not open that bundle: {error}")));
        }
    };
    let cleanup = tmp_path.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(300)).await;
        let _ = tokio::fs::remove_file(cleanup).await;
    });
    let stream = ReaderStream::with_capacity(handle, 256 * 1024);
    let mut response = Response::new(Body::from_stream(stream));
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"));
    if let Ok(value) = HeaderValue::from_str(&content_disposition("housedrop-bundle.zip", "attachment")) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(value) = HeaderValue::from_str(&metadata.len().to_string()) {
        headers.insert(header::CONTENT_LENGTH, value);
    }
    Ok(response)
}

async fn file_checksum(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    require_board_read(&state, &auth)?;
    let mut file = state.store.get_file(&id).ok_or_else(map_not_found)?;
    let missing_hash = file.sha256.as_deref().map(str::is_empty).unwrap_or(true);
    if missing_hash {
        let path = state.store.file_path(&file.id).ok_or_else(map_not_found)?;
        let hash = compute_file_sha256(&path).await?;
        file = state.store.set_file_hash(&file.id, &hash)?;
        let _ = state.tx.send(json!({"type": "file-updated", "file": public_file(&file)}).to_string());
    }
    Ok(json_response(StatusCode::OK, json!({"id": file.id, "sha256": file.sha256})))
}

async fn pin_file(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    AxumPath(id): AxumPath<String>,
    req: Request,
) -> Result<Response, ApiError> {
    let auth = require_writer(&state, req.headers(), addr.ip())?;
    require_board_read(&state, &auth)?;
    let body = read_json(req, json_limit(&state)).await?;
    let Some(pinned) = body.get("pinned").and_then(Value::as_bool) else {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "PIN_INVALID", "Send pinned as true or false."));
    };
    let file = state.store.set_file_pinned(&id, pinned)?;
    let payload = public_file(&file);
    let _ = state.tx.send(json!({"type": "file-updated", "file": payload.clone()}).to_string());
    Ok(json_response(StatusCode::OK, json!({"file": payload})))
}

async fn delete_file(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, AxumPath(id): AxumPath<String>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_writer(&state, &headers, addr.ip())?;
    require_board_read(&state, &auth)?;
    let file = state.store.remove_file(&id).map_err(|error| if error.code == "NOT_FOUND" { map_not_found() } else { error.into() })?;
    let storage = state.store.storage_snapshot();
    let _ = state.tx.send(json!({"type": "file-removed", "id": file.id, "name": file.name, "storage": storage}).to_string());
    Ok(json_response(StatusCode::OK, json!({"ok": true, "storage": storage, "undoWindowMs": state.cfg.undo_window_ms})))
}

async fn restore_file(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, AxumPath(id): AxumPath<String>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_writer(&state, &headers, addr.ip())?;
    require_board_read(&state, &auth)?;
    let file = state.store.restore_file(&id)?;
    let storage = state.store.storage_snapshot();
    let _ = state.tx.send(json!({"type": "file-added", "file": public_file(&file), "storage": storage}).to_string());
    Ok(json_response(StatusCode::OK, json!({"file": public_file(&file), "storage": storage})))
}

async fn download_file(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, AxumPath(id): AxumPath<String>, req: Request) -> Result<Response, ApiError> {
    let Some(auth) = auth_from_headers(&state, req.headers(), addr.ip()) else {
        return Ok(redirect_to_app());
    };
    require_board_read(&state, &auth)?;
    let mut file = state.store.get_file(&id).ok_or_else(map_not_found)?;
    let path = state.store.file_path(&file.id).ok_or_else(map_not_found)?;
    let metadata = tokio::fs::metadata(&path).await.map_err(|_| ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "That file is missing from the board."))?;
    if req.method() == Method::GET {
        file = state.store.record_download(&file.id)?;
        let _ = state.tx.send(json!({"type": "file-updated", "file": public_file(&file)}).to_string());
    }
    Ok(stream_file_response(req, &path, metadata.len(), &file, "application/octet-stream", "attachment").await)
}

async fn preview_file(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, AxumPath(id): AxumPath<String>, req: Request) -> Result<Response, ApiError> {
    let auth = require_auth(&state, req.headers(), addr.ip())?;
    require_board_read(&state, &auth)?;
    let file = state.store.get_file(&id).ok_or_else(map_not_found)?;
    let Some((kind, content_type)) = preview_info(&file.name) else {
        return Err(ApiError::new(StatusCode::UNSUPPORTED_MEDIA_TYPE, "PREVIEW_UNSUPPORTED", "No preview for this file type."));
    };
    let path = state.store.file_path(&file.id).ok_or_else(map_not_found)?;
    if matches!(kind, "image" | "video" | "audio" | "pdf") {
        let metadata = tokio::fs::metadata(&path).await.map_err(|_| ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "That file is missing from the board."))?;
        return Ok(stream_file_response(req, &path, metadata.len(), &file, content_type, "inline").await);
    }
    let handle = tokio::fs::File::open(&path).await.map_err(|_| ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "That file is missing from the board."))?;
    let limit = state.cfg.preview_text_bytes as u64;
    let read_length = file.size.min(limit);
    let mut buffer = Vec::with_capacity(read_length as usize);
    let mut limited = handle.take(limit);
    limited.read_to_end(&mut buffer).await.map_err(|_| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "READ_FAILED", "Could not read that file."))?;
    let bytes_read = buffer.len();
    let is_head = req.method() == Method::HEAD;
    let mut response = Response::new(if is_head { Body::empty() } else { Body::from(buffer) });
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    if let Ok(value) = HeaderValue::from_str(&content_disposition(&file.name, "inline")) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(value) = HeaderValue::from_str(&bytes_read.to_string()) {
        headers.insert(header::CONTENT_LENGTH, value);
    }
    if file.size > bytes_read as u64 {
        headers.insert("x-preview-truncated", HeaderValue::from_static("1"));
    }
    Ok(response)
}

async fn list_texts(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    if !auth.host && state.store.collect_only() {
        return Ok(json_response(StatusCode::OK, json!({
            "texts": [],
            "limits": text_limits(&state),
            "collectOnly": true,
        })));
    }
    let texts: Vec<Value> = state.store.list_texts().iter().map(public_text).collect();
    Ok(json_response(StatusCode::OK, json!({"texts": texts, "limits": text_limits(&state)})))
}

async fn share_text(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Result<Response, ApiError> {
    let remote = addr.ip();
    let auth = require_writer(&state, req.headers(), remote)?;
    require_board_read(&state, &auth)?;
    let ip = remote.to_string();
    let (allowed, retry) = check_rate(&state.text_attempts, &ip, state.cfg.upload_limit, state.cfg.upload_window_ms);
    if !allowed {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "TOO_MANY_SHARES", "Too many shares from this device. Wait a minute and try again.").with_retry(retry));
    }
    let body = read_json(req, json_limit(&state)).await?;
    let raw_text = body.get("text").and_then(Value::as_str).unwrap_or("");
    if raw_text.trim().is_empty() {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "TEXT_REQUIRED", "Write or paste some text to share."));
    }
    let raw_name = body.get("name").and_then(Value::as_str).unwrap_or("");
    let expires_in_minutes = body_expiry_minutes(&body)?;
    let note = state.store.add_text(raw_name, raw_text, &auth.label, expires_in_minutes).map_err(|error| {
        if error.code == "TEXT_TOO_LONG" {
            let limit = state.store.max_text_bytes();
            ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "TEXT_TOO_LONG", format!("That text is over the {} limit.", format_text_limit(limit)))
        } else if error.code == "EMPTY_TEXT" {
            ApiError::new(StatusCode::BAD_REQUEST, "TEXT_REQUIRED", "Write or paste some text to share.")
        } else {
            error.into()
        }
    })?;
    let payload = public_text(&note);
    let limits = text_limits(&state);
    let _ = state.tx.send(json!({"type": "text-added", "text": payload}).to_string());
    Ok(json_response(StatusCode::CREATED, json!({"text": payload, "limits": limits})))
}

fn format_text_limit(bytes: usize) -> String {
    if bytes >= 1024 {
        let kb = bytes as f64 / 1024.0;
        if (kb.fract() - 0.0).abs() < 0.05 {
            format!("{} KB", kb.round() as u64)
        } else {
            format!("{kb:.1} KB")
        }
    } else {
        format!("{bytes} bytes")
    }
}

async fn delete_text(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, AxumPath(id): AxumPath<String>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_writer(&state, &headers, addr.ip())?;
    require_board_read(&state, &auth)?;
    let note = state.store.remove_text(&id)?;
    let _ = state.tx.send(json!({"type": "text-removed", "id": note.id, "name": note.name}).to_string());
    Ok(json_response(StatusCode::OK, json!({"ok": true})))
}

async fn pin_text(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    AxumPath(id): AxumPath<String>,
    req: Request,
) -> Result<Response, ApiError> {
    let auth = require_writer(&state, req.headers(), addr.ip())?;
    require_board_read(&state, &auth)?;
    let body = read_json(req, json_limit(&state)).await?;
    let Some(pinned) = body.get("pinned").and_then(Value::as_bool) else {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "PIN_INVALID", "Send pinned as true or false."));
    };
    let note = state.store.set_text_pinned(&id, pinned)?;
    let payload = public_text(&note);
    let _ = state.tx.send(json!({"type": "text-updated", "text": payload.clone()}).to_string());
    Ok(json_response(StatusCode::OK, json!({"text": payload})))
}

async fn get_settings(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    require_host(&auth)?;
    Ok(json_response(StatusCode::OK, json!({
        "settings": state.store.settings_snapshot(),
        "storage": state.store.storage_snapshot(),
    })))
}

async fn update_settings(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Result<Response, ApiError> {
    let auth = require_auth(&state, req.headers(), addr.ip())?;
    require_host(&auth)?;
    guard_mutation(req.headers())?;
    let body = read_json(req, json_limit(&state)).await?;
    let settings = state.store.update_settings(&body)?;
    let storage = state.store.storage_snapshot();
    let limits = role_limits(&state);
    let _ = state.tx.send(json!({"type": "settings-changed", "settings": settings, "limits": limits, "storage": storage}).to_string());
    Ok(json_response(StatusCode::OK, json!({"ok": true, "settings": settings, "storage": storage, "limits": limits})))
}

async fn rotate_pin(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    require_host(&auth)?;
    guard_mutation(&headers)?;
    let pin = state.store.rotate_pin()?;
    let _ = state.close_tx.send(());
    let (urls, join_url, qr, _) = join_details(state.port, &pin, state.tls);
    Ok(json_response(StatusCode::OK, json!({
        "pin": pin,
        "lanUrls": urls,
        "joinUrl": join_url,
        "qrDataUrl": qr,
    })))
}

async fn events(State(state): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, headers: HeaderMap) -> Result<Response, ApiError> {
    let auth = require_auth(&state, &headers, addr.ip())?;
    let is_host = auth.host;
    let collect_store = state.store.clone();
    let client_id = state.next_client_id.fetch_add(1, Ordering::SeqCst);
    let (online, devices) = {
        let mut presence = state.presence.lock().expect("presence lock");
        if presence.len() >= state.cfg.max_sse_clients {
            return Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "TOO_MANY_LIVE_SCREENS", "Too many live screens are connected. Close one and try again."));
        }
        presence.insert(client_id, PresenceDevice {
            id: auth.device_id.clone(),
            label: auth.label.clone(),
            role: if auth.host { "host" } else { "guest" },
        });
        let online = presence.len();
        drop(presence);
        (online, presence_devices(&state.presence))
    };
    let hello = json!({
        "type": "hello",
        "online": online,
        "devices": devices,
        "settings": state.store.settings_snapshot(),
        "limits": role_limits(&state),
        "storage": state.store.storage_snapshot(),
    })
    .to_string();
    broadcast_presence(&state);
    let mut rx = state.tx.subscribe();
    let mut close_rx = state.close_tx.subscribe();
    let guard = PresenceGuard::new(state.presence.clone(), state.tx.clone(), client_id);
    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    heartbeat.tick().await;
    let stream = stream! {
        let _guard = guard;
        yield Ok::<Event, Infallible>(Event::default().data(hello));
        loop {
            tokio::select! {
                _ = close_rx.recv() => break,
                _ = heartbeat.tick() => {
                    yield Ok(Event::default().comment("ping"));
                }
                message = rx.recv() => {
                    match message {
                        Ok(data) => {
                            if !is_host && collect_store.collect_only() && event_is_board_data(&data) {
                                continue;
                            }
                            yield Ok(Event::default().data(data));
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
            }
        }
    };
    let mut response = Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(20))).into_response();
    response.headers_mut().insert("x-accel-buffering", HeaderValue::from_static("no"));
    Ok(response)
}

async fn static_handler(State(state): State<AppState>, req: Request) -> Response {
    let path = req.uri().path();
    if path.starts_with("/api") {
        return json_response(StatusCode::NOT_FOUND, json!({"error": "NOT_FOUND", "message": "That API route was not found."}));
    }
    if req.method() != Method::GET && req.method() != Method::HEAD {
        return json_response(StatusCode::METHOD_NOT_ALLOWED, json!({"error": "METHOD_NOT_ALLOWED", "message": "That method is not allowed here."}));
    }
    let decoded = percent_decode(path.trim_start_matches('/')).unwrap_or_else(|| path.trim_start_matches('/').to_string());
    let relative = FsPath::new(&decoded);
    let safe = !relative.components().any(|part| matches!(part, Component::ParentDir | Component::RootDir | Component::Prefix(_)));
    let mut target = if safe && !decoded.is_empty() {
        state.cfg.dist_dir.join(relative)
    } else if decoded.is_empty() {
        state.cfg.dist_dir.join("index.html")
    } else {
        return json_response(StatusCode::NOT_FOUND, json!({"error": "NOT_FOUND", "message": "Not found."}));
    };
    if target.is_dir() || !target.is_file() {
        target = state.cfg.dist_dir.join("index.html");
    }
    let Ok(bytes) = tokio::fs::read(&target).await else {
        return json_response(StatusCode::NOT_FOUND, json!({"error": "NOT_FOUND", "message": "Build the frontend first with npm run build."}));
    };
    let is_head = req.method() == Method::HEAD;
    let mut response = Response::new(if is_head { Body::empty() } else { Body::from(bytes.clone()) });
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type_for_path(&target)));
    if let Ok(value) = HeaderValue::from_str(&bytes.len().to_string()) {
        headers.insert(header::CONTENT_LENGTH, value);
    }
    let cache = if decoded.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(name: &str, ip: &str, prefix_len: u8) -> LanCandidate {
        (name.to_string(), ip.parse().unwrap(), prefix_len)
    }

    #[test]
    fn wifi_beats_tailscale_and_both_are_listed() {
        let ranked = rank_lan_candidates(&[
            candidate("tailscale0", "100.64.0.10", 32),
            candidate("en0", "192.168.1.20", 24),
        ]);
        assert_eq!(ranked.first().map(String::as_str), Some("192.168.1.20"));
        assert!(ranked.contains(&"100.64.0.10".to_string()));
        assert_eq!(ranked.len(), 2);
    }

    #[test]
    fn wifi_beats_docker_bridge() {
        let ranked = rank_lan_candidates(&[
            candidate("docker0", "172.17.0.1", 16),
            candidate("en0", "192.168.1.20", 24),
        ]);
        assert_eq!(ranked.first().map(String::as_str), Some("192.168.1.20"));
        assert_eq!(ranked.last().map(String::as_str), Some("172.17.0.1"));
    }

    #[test]
    fn tailscale_only_is_used() {
        let ranked = rank_lan_candidates(&[candidate("tailscale0", "100.64.0.10", 32)]);
        assert_eq!(ranked, vec!["100.64.0.10".to_string()]);
    }

    #[test]
    fn tailscale_range_boundaries() {
        assert!(is_tailscale_ipv4("100.64.0.0".parse().unwrap()));
        assert!(is_tailscale_ipv4("100.127.255.255".parse().unwrap()));
        assert!(!is_tailscale_ipv4("100.63.255.255".parse().unwrap()));
        assert!(!is_tailscale_ipv4("100.128.0.0".parse().unwrap()));
    }

    #[test]
    fn private_range_boundaries() {
        assert!(is_private_ipv4("10.0.0.0".parse().unwrap()));
        assert!(is_private_ipv4("10.255.255.255".parse().unwrap()));
        assert!(is_private_ipv4("172.16.0.0".parse().unwrap()));
        assert!(is_private_ipv4("172.31.255.255".parse().unwrap()));
        assert!(!is_private_ipv4("172.15.255.255".parse().unwrap()));
        assert!(!is_private_ipv4("172.32.0.0".parse().unwrap()));
        assert!(is_private_ipv4("192.168.0.0".parse().unwrap()));
        assert!(!is_private_ipv4("192.169.0.1".parse().unwrap()));
    }

    #[test]
    fn numeric_sort_within_a_rank_and_dedupe() {
        let ranked = rank_lan_candidates(&[
            candidate("en0", "192.168.1.9", 24),
            candidate("en1", "192.168.1.10", 24),
            candidate("en0", "192.168.1.9", 24),
        ]);
        assert_eq!(ranked, vec!["192.168.1.9".to_string(), "192.168.1.10".to_string()]);
    }

    #[test]
    fn virtual_private_ranks_below_normal_private() {
        let ranked = rank_lan_candidates(&[
            candidate("br-abc123", "192.168.1.100", 24),
            candidate("en0", "192.168.1.20", 24),
        ]);
        assert_eq!(ranked.first().map(String::as_str), Some("192.168.1.20"));
    }

    #[test]
    fn join_base_falls_back_to_loopback_without_addresses() {
        assert_eq!(join_base(&[], 3000, false), "http://127.0.0.1:3000");
        assert_eq!(join_base(&[], 3000, true), "https://127.0.0.1:3000");
        assert_eq!(
            join_base(&["http://192.168.1.20:3000".to_string()], 3000, false),
            "http://192.168.1.20:3000"
        );
    }
}
