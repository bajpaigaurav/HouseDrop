use base64::Engine;
use hmac::{Hmac, Mac};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

#[derive(Serialize, Deserialize)]
struct TokenPayload {
    exp: i64,
    iat: i64,
    jti: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    did: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    dev: Option<String>,
}

#[derive(Clone, Debug)]
pub struct VerifiedSession {
    pub exp: i64,
    pub iat: i64,
    pub jti: String,
    pub device_id: String,
    pub label: String,
}

pub fn sanitize_device_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .filter(|ch| !matches!(ch, '\u{0000}'..='\u{001f}' | '\u{007f}' | '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\' | '/'))
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let result = collapsed.chars().take(40).collect::<String>();
    if result.is_empty() {
        "Guest device".into()
    } else {
        result
    }
}

pub fn sanitize_text_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .filter(|ch| !matches!(ch, '\u{0000}'..='\u{001f}' | '\u{007f}' | '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\' | '/'))
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let result = collapsed.chars().take(80).collect::<String>();
    if result.is_empty() {
        "Shared text".into()
    } else {
        result
    }
}

pub fn sanitize_mime(input: &str) -> String {
    let raw = input.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    let valid = !raw.is_empty()
        && raw.len() <= 120
        && raw.split('/').count() == 2
        && raw.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'.' | b'+' | b'-'));
    if valid {
        raw
    } else {
        "application/octet-stream".into()
    }
}

pub fn sanitize_filename(input: &str) -> String {
    let base = input.rsplit('/').next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|ch| {
            if matches!(ch, '\u{0000}'..='\u{001f}' | '\u{007f}' | '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\') {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches('.').trim();
    if trimmed.is_empty() || trimmed.chars().all(|ch| ch == '.') {
        return "file".into();
    }
    let ext = trimmed
        .rfind('.')
        .map(|index| trimmed[index..].to_string())
        .filter(|ext| ext.len() >= 2 && ext.len() <= 11 && ext[1..].chars().all(|ch| ch.is_ascii_alphanumeric()))
        .unwrap_or_default();
    if trimmed.chars().count() > 180 {
        let head: String = trimmed.chars().take(180usize.saturating_sub(ext.chars().count())).collect();
        format!("{head}{ext}")
    } else {
        trimmed.to_string()
    }
}

pub fn create_session(
    secret: &str,
    ttl_ms: i64,
    device: Option<&str>,
    device_id: Option<&str>,
) -> String {
    let now = chrono::Utc::now().timestamp_millis();
    let label = sanitize_device_name(device.unwrap_or(""));
    let device_id = device_id
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(64).collect::<String>())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let payload = TokenPayload {
        exp: now + ttl_ms,
        iat: now,
        jti: Uuid::new_v4().to_string(),
        did: Some(device_id),
        dev: Some(label),
    };
    let json = serde_json::to_vec(&payload).expect("token payload");
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json);
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac key");
    mac.update(encoded.as_bytes());
    let signature = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    format!("{encoded}.{signature}")
}

pub fn verify_session(secret: &str, token: &str) -> Option<VerifiedSession> {
    let mut parts = token.split('.');
    let encoded = parts.next()?;
    let signature = parts.next()?;
    if parts.next().is_some() || encoded.is_empty() || signature.is_empty() {
        return None;
    }
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(encoded.as_bytes());
    let expected = mac.finalize().into_bytes();
    let Ok(provided) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(signature) else {
        return None;
    };
    if !constant_time_eq(&expected, &provided) {
        return None;
    }
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(encoded).ok()?;
    let payload: TokenPayload = serde_json::from_slice(&bytes).ok()?;
    if payload.exp <= chrono::Utc::now().timestamp_millis() {
        return None;
    }
    let device_id = payload.did.unwrap_or_else(|| payload.jti.clone());
    let label = sanitize_device_name(payload.dev.as_deref().unwrap_or(""));
    Some(VerifiedSession {
        exp: payload.exp,
        iat: payload.iat,
        jti: payload.jti,
        device_id,
        label,
    })
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

pub fn generate_pin() -> String {
    let mut rng = rand::thread_rng();
    (0..6).map(|_| char::from(b'0' + rng.gen_range(0..10u8))).collect()
}

pub fn generate_secret() -> String {
    let mut rng = rand::thread_rng();
    let bytes: [u8; 32] = rng.r#gen::<[u8; 32]>();
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn safe_compare(left: &str, right: &str) -> bool {
    constant_time_eq(left.as_bytes(), right.as_bytes())
}

pub fn has_session_secret(secret: &str) -> bool {
    secret.len() >= 32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_roundtrip_and_tamper() {
        let secret = "0123456789abcdef0123456789abcdef";
        let token = create_session(secret, 60_000, Some(" Kitchen phone "), None);
        let session = verify_session(secret, &token).expect("valid session");
        assert_eq!(session.label, "Kitchen phone");
        assert!(verify_session("another-secret-0123456789abcdef", &token).is_none());
        assert!(verify_session(secret, &format!("{token}x")).is_none());
        let expired = create_session(secret, -1, None, None);
        assert!(verify_session(secret, &expired).is_none());
    }

    #[test]
    fn sanitizers_are_safe_and_stable() {
        assert_eq!(sanitize_device_name("  Kitchen <phone>/ "), "Kitchen phone");
        assert_eq!(sanitize_text_name("  "), "Shared text");
        assert_eq!(sanitize_filename("../../bad name.txt"), "bad name.txt");
        assert_eq!(sanitize_filename("..."), "file");
        assert_eq!(sanitize_mime("text/plain; charset=utf-8"), "text/plain");
        assert_eq!(sanitize_mime("not a mime"), "application/octet-stream");
    }

    #[test]
    fn pin_and_secret_shape() {
        let pin = generate_pin();
        assert_eq!(pin.len(), 6);
        assert!(pin.bytes().all(|b| b.is_ascii_digit()));
        assert_eq!(generate_secret().len(), 64);
        assert!(has_session_secret(&generate_secret()));
        assert!(!has_session_secret("short"));
    }
}
