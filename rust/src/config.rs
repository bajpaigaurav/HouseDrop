use std::env;
use std::path::PathBuf;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const MAX_AUTO_DELETE_MINUTES: u64 = 525_600;

#[derive(Clone, Debug)]
pub struct Config {
    pub port: u16,
    pub host: String,
    pub data_dir: PathBuf,
    pub dist_dir: PathBuf,
    pub max_file_bytes: u64,
    pub max_storage_bytes: u64,
    pub max_text_bytes: usize,
    pub max_texts: usize,
    pub auto_delete_minutes: u64,
    pub preview_text_bytes: usize,
    pub session_ttl_ms: u64,
    pub max_sse_clients: usize,
    pub upload_limit: usize,
    pub upload_window_ms: u64,
    pub undo_window_ms: u64,
    pub login_limit: usize,
    pub login_window_ms: u64,
    pub pin: Option<String>,
    pub session_secret: Option<String>,
    pub tls_cert: Option<PathBuf>,
    pub tls_key: Option<PathBuf>,
}

impl Config {
    pub fn load() -> Result<Self, String> {
        let port = parse_positive("PORT", 3000, 1, u16::MAX as u64)? as u16;
        let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".into());
        let data_dir = PathBuf::from(env::var("DATA_DIR").unwrap_or_else(|_| "data".into()));
        let dist_dir = PathBuf::from(env::var("DIST_DIR").unwrap_or_else(|_| "dist".into()));
        let max_file_mb = parse_positive("MAX_FILE_MB", 1024, 1, 1_000_000)?;
        let max_storage_mb = parse_positive("MAX_STORAGE_MB", 10240, 1, 1_000_000)?;
        let max_text_bytes = parse_positive("MAX_TEXT_BYTES", 8192, 1, 64 * 1024 * 1024)? as usize;
        let max_texts = parse_positive("MAX_TEXTS", 100, 1, 10_000)? as usize;
        let auto_delete_minutes = parse_nonnegative("AUTO_DELETE_MINUTES", 0, MAX_AUTO_DELETE_MINUTES)?;
        let preview_text_bytes = parse_positive("PREVIEW_TEXT_BYTES", 128 * 1024, 1, 16 * 1024 * 1024)? as usize;
        let session_ttl_hours = parse_positive("SESSION_TTL_HOURS", 24, 1, 24 * 365)?;
        let max_sse_clients = parse_positive("MAX_SSE_CLIENTS", 64, 1, 10_000)? as usize;
        let upload_limit = parse_positive("UPLOAD_LIMIT", 30, 1, 10_000)? as usize;
        let undo_window_ms = parse_positive("UNDO_WINDOW_MS", 8000, 1, 3_600_000)?;
        let pin = env::var("HOUSEDROP_PIN").ok().filter(|value| !value.is_empty());
        if let Some(value) = &pin {
            if value.len() < 4 || value.len() > 12 || !value.bytes().all(|b| b.is_ascii_digit()) {
                return Err("HOUSEDROP_PIN must be 4 to 12 digits.".into());
            }
        }
        let session_secret = env::var("SESSION_SECRET").ok().filter(|value| !value.is_empty());
        if let Some(value) = &session_secret {
            if value.len() < 32 {
                return Err("SESSION_SECRET must be at least 32 characters.".into());
            }
        }
        let cert_env = env::var("TLS_CERT").ok().filter(|value| !value.is_empty());
        let key_env = env::var("TLS_KEY").ok().filter(|value| !value.is_empty());
        let (tls_cert, tls_key) = match (cert_env, key_env) {
            (Some(cert), Some(key)) => (Some(PathBuf::from(cert)), Some(PathBuf::from(key))),
            (Some(_), None) | (None, Some(_)) => {
                return Err("TLS_CERT and TLS_KEY must be set together.".into());
            }
            (None, None) => {
                let cert = data_dir.join("certs/server.crt");
                let key = data_dir.join("certs/server.key");
                if cert.is_file() && key.is_file() {
                    (Some(cert), Some(key))
                } else {
                    (None, None)
                }
            }
        };
        if let Some(cert) = &tls_cert {
            if !cert.is_file() {
                return Err(format!("TLS certificate not found: {}", cert.display()));
            }
        }
        if let Some(key) = &tls_key {
            if !key.is_file() {
                return Err(format!("TLS key not found: {}", key.display()));
            }
        }
        Ok(Self {
            port,
            host,
            data_dir,
            dist_dir,
            max_file_bytes: max_file_mb * 1024 * 1024,
            max_storage_bytes: max_storage_mb * 1024 * 1024,
            max_text_bytes,
            max_texts,
            auto_delete_minutes,
            preview_text_bytes,
            session_ttl_ms: session_ttl_hours * 60 * 60 * 1000,
            max_sse_clients,
            upload_limit,
            upload_window_ms: 60_000,
            undo_window_ms,
            login_limit: 10,
            login_window_ms: 10 * 60_000,
            pin,
            session_secret,
            tls_cert,
            tls_key,
        })
    }

    pub fn tls_enabled(&self) -> bool {
        self.tls_cert.is_some() && self.tls_key.is_some()
    }

    pub fn auto_delete_ms(&self) -> Option<u64> {
        if self.auto_delete_minutes == 0 {
            None
        } else {
            Some(self.auto_delete_minutes * 60_000)
        }
    }
}

fn parse_positive(name: &str, default: u64, min: u64, max: u64) -> Result<u64, String> {
    let raw = env::var(name).ok();
    let Some(raw) = raw else {
        return Ok(default);
    };
    let value = raw
        .parse::<u64>()
        .map_err(|_| format!("{name} must be a whole number."))?;
    if value < min || value > max {
        return Err(format!("{name} must be between {min} and {max}."));
    }
    Ok(value)
}

fn parse_nonnegative(name: &str, default: u64, max: u64) -> Result<u64, String> {
    let raw = env::var(name).ok();
    let Some(raw) = raw else {
        return Ok(default);
    };
    let value = raw
        .parse::<u64>()
        .map_err(|_| format!("{name} must be a whole number."))?;
    if value > max {
        return Err(format!("{name} must be between 0 and {max}."));
    }
    Ok(value)
}
