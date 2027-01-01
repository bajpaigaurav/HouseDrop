mod app;
mod auth;
mod config;
mod store;

use app::{build_router, lan_addresses, lan_urls, spawn_sweeper, AppState};
use config::{Config, VERSION};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use store::Store;
use tokio::net::TcpListener;
use tokio::task::JoinSet;

fn load_dotenv() {
    let Ok(body) = std::fs::read_to_string(".env") else { return };
    for line in body.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let key = key.trim();
        if key.is_empty() || std::env::var_os(key).is_some() {
            continue;
        }
        let value = value.trim().trim_matches('"').trim_matches('\'');
        unsafe {
            std::env::set_var(key, value);
        }
    }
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

async fn bind_listeners(cfg: &Config) -> Result<(Vec<TcpListener>, u16), String> {
    let host = cfg.host.as_str();
    let mut listeners = Vec::new();
    let mut port = cfg.port;
    if host == "0.0.0.0" || host == "auto" {
        let loopback = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
            .await
            .map_err(|error| format!("Could not bind 127.0.0.1:{port}: {error}"))?;
        port = loopback.local_addr().map_err(|error| error.to_string())?.port();
        listeners.push(loopback);
        for address in lan_addresses() {
            let Ok(ip) = address.parse::<IpAddr>() else { continue };
            let listener = TcpListener::bind((ip, port))
                .await
                .map_err(|error| format!("Could not bind {address}:{port}: {error}"))?;
            listeners.push(listener);
        }
    } else {
        let ip = host
            .parse::<IpAddr>()
            .map_err(|_| format!("HOST must be an IP address or 0.0.0.0: {host}"))?;
        let listener = TcpListener::bind((ip, port))
            .await
            .map_err(|error| format!("Could not bind {host}:{port}: {error}"))?;
        port = listener.local_addr().map_err(|error| error.to_string())?.port();
        listeners.push(listener);
    }
    Ok((listeners, port))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    load_dotenv();
    let cfg = Arc::new(Config::load().map_err(|error| -> Box<dyn std::error::Error> { error.into() })?);
    let (listeners, port) = bind_listeners(&cfg)
        .await
        .map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
    let store = Arc::new(Store::new(&cfg).map_err(|error| -> Box<dyn std::error::Error> { error.into() })?);
    let now = chrono::Utc::now().timestamp_millis();
    if let Err(error) = store.purge_expired(now) {
        eprintln!("[housedrop] startup expiry sweep failed: {}", error.message);
    }
    let state = AppState::new(cfg.clone(), store.clone(), port);
    let router = build_router(state.clone());
    spawn_sweeper(state.clone());

    let settings = store.settings_snapshot();
    let urls = lan_urls(port);
    let pin = store.pin();
    let join = urls
        .first()
        .cloned()
        .unwrap_or_else(|| format!("http://127.0.0.1:{port}"));
    println!("HouseDrop {VERSION} is on the house Wi-Fi.");
    println!("  Local:   http://127.0.0.1:{port}");
    if urls.is_empty() {
        println!("  Wi-Fi:   no LAN address found (host is loopback only)");
    } else {
        for url in &urls {
            println!("  Wi-Fi:   {url}");
        }
    }
    println!("  Join:    {join}/#pin={pin}");
    println!("  PIN:     {pin}");
    println!("  Data:    {}", cfg.data_dir.display());
    println!(
        "  Limits:  {} per file, {} total, {} per text",
        format_bytes(settings.max_file_bytes),
        format_bytes(settings.max_storage_bytes),
        format_bytes(settings.max_text_bytes as u64)
    );
    println!(
        "  Expiry:  {}",
        if settings.auto_delete_minutes > 0 {
            format!("{} min auto-delete", settings.auto_delete_minutes)
        } else {
            "never (host can change)".to_string()
        }
    );

    let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    let mut tasks = JoinSet::new();
    for listener in listeners {
        let service = router.clone().into_make_service_with_connect_info::<SocketAddr>();
        let mut shutdown = shutdown_rx.clone();
        tasks.spawn(async move {
            axum::serve(listener, service)
                .with_graceful_shutdown(async move {
                    let _ = shutdown.changed().await;
                })
                .await
        });
    }

    let _ = tokio::signal::ctrl_c().await;
    let _ = shutdown_tx.send(true);
    while let Some(_result) = tasks.join_next().await {}
    Ok(())
}
