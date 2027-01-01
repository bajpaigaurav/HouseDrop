# HouseDrop

Share anything across the house Wi-Fi from a browser - files, links, keys or a quick note. No app, no account, no cloud.

Start one HouseDrop server on any computer on your home network. The backend is a small Rust (Tokio + Axum) binary and the browser app is the built React bundle. Everyone else opens the address in a browser, joins with the PIN or QR code, and uploads, downloads or deletes files and shared text together. Files and text stay in the server's `data/` folder and never leave your network.

## Quick start

Requires Node.js 22 or newer for the frontend build, a Rust toolchain (`cargo`) for the backend, and `openssl` to generate the local HTTPS certificate.

```bash
npm install
npm start
```

`npm start` builds the browser app, builds the Rust backend in release mode, generates or refreshes the local HTTPS certificate in `data/certs/`, and starts `./rust/target/release/housedrop`. Open the local URL it prints on the host machine (`https://127.0.0.1:3000` by default) to see the invite QR, PIN and join link. People on the same Wi-Fi open the printed network URL (`https://<lan-ip>:3000`), scan the QR or enter the PIN.

Trust the local CA once so Chrome accepts the HTTPS origin without a certificate warning:

```bash
npm run trust-cert
```

Approve the macOS prompt; then restart Chrome. Other devices need `data/certs/ca.pem` trusted once, or can use Chrome's per-download **Keep** option on HTTP.

To rebuild or run only the backend binary:

```bash
npm run build:rust
./rust/target/release/housedrop
```

The server prints the local URL, network URLs, PIN, data folder and limits on start. Stop it with `Ctrl+C`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Builds the frontend and Rust backend, refreshes the local certificate, then serves HTTPS. |
| `npm run build` | Builds the React frontend into `dist/`. |
| `npm run build:rust` | Builds the release Rust backend into `rust/target/release/housedrop`. |
| `npm run cert` | Generates or refreshes the local CA and HTTPS certificate in `data/certs/`. |
| `npm run trust-cert` | Trusts `data/certs/ca.pem` in the macOS login keychain (approve the system prompt). |
| `npm run start:node` | Legacy Node backend reference (not the default runtime). |
| `npm test` | Runs the legacy unit and integration tests. |
| `npm run test:rust` | Runs the Rust backend unit tests. |
| `npm run check` | Builds, runs the tests and the property checks. |

## How it works

- One Rust process (Tokio + Axum + rustls) serves the built React app and the JSON/SSE API over HTTPS when `data/certs/server.crt` and `server.key` exist. It has no GC and no Node runtime in production; Node is only needed to build the frontend.
- The host machine's loopback address (`localhost` / `127.0.0.1` / `::1`) is the host view and sees the invite card, QR code, PIN and join link.
- A device on the house Wi-Fi opens the network URL and gets the join gate. It can name itself (optional, 40 characters max), enters the PIN (six digits by default; 4 to 12 if `HOUSEDROP_PIN` is set), or opens the host's QR link (`/#pin=...`), and gets an HttpOnly session cookie carrying its device id and label. The host invite card shows who is in the room.
- Files are uploaded as raw request bodies, streamed directly to disk under a random UUID, and listed on every open screen through Server-Sent Events (SSE).
- Text and keys are posted to `/api/texts`, stored as JSON metadata under a random UUID, and listed on every open screen through SSE; text can be copied in one tap and removed by anyone in the room.
- File and text cards show the device label that uploaded or shared them, plus the expiry countdown when auto-delete is on.
- Host settings (`/api/host/settings`) control auto-delete minutes for new items plus max file size, board storage and max text size. Settings are saved in `data/settings.json` and broadcast to every screen.
- Automatic expiry sweeps on start and every 15 seconds: expired files lose their bytes on disk and their metadata, expired text notes are removed, and every open screen gets a removal event.
- File downloads stream from disk with a 256 KB read buffer and support HTTP byte ranges (`Accept-Ranges: bytes`, `206 Partial Content`, `Content-Range`, `416` for unsatisfiable or multipart ranges), so browsers and download tools can resume.
- Deleting a file moves it to a temporary trash for 8 seconds so the board can offer Undo, then permanently removes its bytes and metadata; every open screen removes it immediately.
- Deleting shared text removes it from every open screen immediately.

Everything is stored in `data/`:
- `data/files/<uuid>` - file bytes
- `data/state.json` - file and shared-text metadata
- `data/settings.json` - generated PIN, session secret and host settings (file mode 0600)

`data/` is ignored by git. To start fresh, stop the server and remove `data/`.

## Configuration

Copy `.env.example` to `.env` if you want to change defaults. The server reads `.env` from the working directory when it starts.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP/HTTPS port. |
| `HOST` | `0.0.0.0` | Auto-binds explicit loopback (`127.0.0.1`) plus current LAN IPv4 addresses; `0.0.0.0` and `auto` both mean this explicit multi-bind, never a wildcard all-interface listener. Use `127.0.0.1` to restrict to the host only. |
| `DATA_DIR` | `./data` | Folder for files, metadata and settings. |
| `TLS_CERT` | `DATA_DIR/certs/server.crt` when present | Server certificate; HTTPS is enabled when both cert and key exist. |
| `TLS_KEY` | `DATA_DIR/certs/server.key` when present | Server private key; `TLS_CERT` and `TLS_KEY` must be set together. |
| `MAX_FILE_MB` | `1024` | Maximum size of one upload in MB. |
| `MAX_STORAGE_MB` | `10240` | Maximum total bytes of files plus in-flight reservations. |
| `MAX_TEXT_BYTES` | `8192` | Maximum UTF-8 bytes for one shared text note. |
| `MAX_TEXTS` | `100` | Maximum number of shared text notes in the room. |
| `AUTO_DELETE_MINUTES` | `0` | Default auto-delete for new files and text (`0` means never). Host settings can override it at runtime. |
| `HOUSEDROP_PIN` | generated | Optional fixed join PIN, 4 to 12 digits. |
| `SESSION_SECRET` | generated | Optional 32+ character session-signing secret. |
| `SESSION_TTL_HOURS` | `24` | Session lifetime in hours. Use a shorter value on shared devices. |
| `MAX_SSE_CLIENTS` | `64` | Maximum number of simultaneous live-screen SSE connections. |
| `UPLOAD_LIMIT` | `30` | Maximum uploads per client IP per minute. |

Commands accept the same environment variables inline, for example:

```bash
PORT=8080 MAX_FILE_MB=200 MAX_STORAGE_MB=2000 npm start
```

## Security model

HouseDrop is designed for a trusted home network, not for internet exposure.

- **LAN-only by default.** The UI and API make no external network calls, load no CDNs or remote fonts, and send files nowhere except the local server. The server binds explicit loopback and current LAN IPv4 addresses (no wildcard all-interface listener); set `HOST=127.0.0.1` if you only want the host machine.
- **Join gate.** Guests need the room PIN to get a signed, HttpOnly, SameSite=Lax session cookie. Session tokens are HMAC-signed with a secret kept in `data/settings.json`; forged, tampered and expired tokens are rejected.
- **Host access.** Only a loopback connection whose `Host` is `localhost`, `127.0.0.1` or `::1` is treated as the host. A remote device cannot become host by sending a header.
- **Mutation checks.** Every POST and DELETE requires the `X-HouseDrop: 1` header, rejects cross-site fetch metadata, and checks that an Origin header (when present) matches the request host.
- **Login throttling.** Repeated bad PINs from one address are throttled temporarily.
- **Session lifetime and TLS.** Sessions last 24 hours by default (`SESSION_TTL_HOURS`), and a shorter value such as 8 hours is recommended on shared devices. When `data/certs/server.crt` and `server.key` exist, HouseDrop serves HTTPS on the same port, advertises `https://` invite/QR URLs and marks the session cookie `Secure`. The certificate is signed by the local CA in `data/certs/ca.pem`; trust that CA on each client once. Behind a TLS reverse proxy, `X-Forwarded-Proto: https` also enables `Secure` cookies.
- **Host PIN rotation.** The host screen can change the PIN from the invite card. Rotation regenerates the PIN, rotates the session secret, signs out every guest screen and invalidates outstanding guest cookies; the host remains on loopback.
- **Host settings and expiry.** Only the loopback host screen can read or change settings; guests get `403 HOST_ONLY`. Auto-delete and size changes validate whole-number limits, refuse a storage cap below bytes already in use, apply to new items, and keep existing files and notes intact when a limit is lowered.
- **Device labels.** Device labels are sanitized text labels for presence and authorship only; they never grant access. The session token signs a random device id plus the sanitized label, and the same device id across tabs counts once in the room list.
- **Upload safety.** Uploads are streamed directly to a temp file, capped per file and in total, and committed with an atomic rename. Failed, aborted or over-limit uploads release their reservation and leave no partial file. File names are sanitized and stripped of paths; bytes are stored under random UUIDs. No user name is ever joined into a filesystem path.
- **Upload throttling.** Upload attempts are rate-limited per client IP (`UPLOAD_LIMIT` per minute) so one device cannot exhaust the room in a burst. The board shows a clear full state and refuses new files until space is freed.
- **Text throttling.** Text shares use the same per-client rate limit (`TOO_MANY_SHARES`, `429` with `Retry-After`).
- **Download safety.** Every download is sent as `Content-Type: application/octet-stream` with `Content-Disposition: attachment` and an RFC 5987 UTF-8 filename. Missing or malformed IDs return 404. Range requests only read stored file bytes, reject multipart or invalid ranges with `416`, and never expose paths. An unauthenticated browser download redirects to `/` so a stale session returns to the join screen instead of downloading a JSON error.
- **Chrome insecure-download warning.** Chrome's Safe Browsing flags downloads from a plain `http://<lan-ip>` origin because the connection is not encrypted; the file is not corrupted. HTTPS with a trusted local CA avoids the warning entirely. If HTTPS is disabled or the CA is not trusted, choose **Keep** in Chrome's download bubble, or add the LAN URL under Chrome's **Insecure content** site setting.
- **Preview safety.** Only raster images and text-like files get inline previews. HTML, SVG, Markdown and script-like files are never rendered as active content; text previews are served as `text/plain` and truncated. Everything else only downloads as an attachment.
- **Response headers.** `Content-Security-Policy` restricts scripts, styles, images, media and connections to `'self'` and blocks framing. `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none` and a restrictive `Permissions-Policy` are set on responses.
- **Limits.** Per-file and total storage caps, JSON body limit, request timeouts and filename length limits are enforced.
- **No directory listing.** The app never exposes `data/`; unknown API routes return JSON 404s and unknown paths serve the app shell.

### What HouseDrop does not do

- No automatic trust installation on client devices. Each device must trust `data/certs/ca.pem` once; the `npm run trust-cert` helper covers the macOS login keychain. Without certificate files, HouseDrop falls back to HTTP.
- No encryption at rest. Files on disk are readable by anyone with access to the server's `data/` folder.
- No accounts or per-user permissions. Anyone with the room PIN can upload, download, copy and delete any file or shared text in the room.
- No multi-room support, file versioning, backups, resumable uploads, or video/audio transcoding.
- Not safe to expose directly to the internet or a public proxy.

## API summary

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | anyone | Health and version. |
| `GET` | `/api/room` | anyone | Room status; joined clients get device label, devices, settings and limits; host also gets PIN, QR and join link. |
| `POST` | `/api/session` | anyone with PIN | Exchange the PIN and optional `device` label for a session cookie. |
| `POST` | `/api/session/logout` | joined | Clear the session cookie and leave the room. |
| `POST` | `/api/host/rotate-pin` | host only | Regenerate the PIN, rotate the session secret, and sign out guests. |
| `GET` | `/api/host/settings` | host only | Read current auto-delete and size settings plus storage usage. |
| `POST` | `/api/host/settings` | host only | Update `autoDeleteMinutes`, `maxFileBytes`, `maxStorageBytes`, `maxTextBytes` (whole numbers; expiry 0 to 525600 minutes; storage cannot go below current usage). |
| `GET` | `/api/texts` | joined | List shared text notes and text limits. |
| `POST` | `/api/texts` | joined | Share a text note as JSON with `name` and `text` (max `MAX_TEXT_BYTES` UTF-8 bytes, max `MAX_TEXTS` notes). |
| `DELETE` | `/api/texts/:id` | joined | Delete a shared text note. |
| `GET` | `/api/files` | joined | List files and storage usage. |
| `POST` | `/api/files` | joined | Upload one file as a raw body with `X-File-Name` and `X-File-Type` headers. |
| `GET` | `/api/files/:id/download` | joined | Download exact bytes as an attachment; supports `Range: bytes=...` with `206`/`416` and `Accept-Ranges: bytes`; unauthenticated browser requests redirect to `/`. |
| `GET` | `/api/files/:id/preview` | joined | Inline preview for raster images and text-like files. |
| `DELETE` | `/api/files/:id` | joined | Delete a file and its metadata; returns `undoWindowMs`. |
| `POST` | `/api/files/:id/restore` | joined | Restore a just-deleted file during the undo window. |
| `GET` | `/api/events` | joined | SSE stream for file, text and presence updates. |

All mutating API calls require the `X-HouseDrop: 1` header. Browser clients also need a same-origin context.

## Tests and verification

```bash
npm test
```

The suite covers session signing/expiry/tampering, PIN rate limiting, guest vs host access, upload/download byte equality (including SHA-256), full and ranged downloads (206/416/HEAD), zero-byte and binary files, quota and oversize refusals, shared-text limits, text rate limiting and live removal, host settings persistence, host-only settings enforcement, auto-delete sweeps, device labels and presence, restart persistence, path-traversal refusals, cross-origin and missing-header mutation blocks, safe previews/download headers, and two-client SSE updates.

The property ledger for the room quota/reservation/commit/cancel/delete state is in `verify/ledger.tsv`; run `npm run verify` to re-check the exhaustive room model and the sampled session-token checks.

## Minimal footprint

The default runtime is the release Rust binary, not Node. Measured on the validation Mac (arm64, macOS):

| Measurement | Rust backend | Previous Node backend |
| --- | ---: | ---: |
| Idle app RSS | 10.0 MiB (TLS build) | 81.7 MiB |
| Physical footprint | 3.4 MiB (TLS idle) | 37.6 MiB |
| Threads | 11-12 | 12 |
| Release binary | 5.5 MiB (with TLS) | requires Node + `node_modules` |
| 32 MiB full download (localhost) | 0.04 s (~800 MB/s) | 0.029 s (~1.1 GB/s) |
| 8 MiB range download (localhost) | 0.01 s | 0.008 s |

The app is CPU-idle when idle (`0.0%` current; near-zero CPU time after minutes of uptime). Large downloads use a 256 KB `ReaderStream` buffer and did not push physical footprint above about 5 MiB. Supervisor overhead (for example `npm` or a harness wrapper) is separate from the backend RSS; production can run `./rust/target/release/housedrop` directly.

## Rust backend development

The Rust source lives in `rust/src/`:

- `config.rs` - environment and `.env` settings.
- `auth.rs` - device labels, PIN/session signing and sanitizers.
- `store.rs` - persisted files, shared text, quota reservations, trash/undo and expiry sweeps.
- `app.rs` - Axum routes, SSE, Range downloads, security headers and static frontend.
- `main.rs` - listener binding, graceful shutdown and startup sweep.

```bash
cargo check --manifest-path rust/Cargo.toml
cargo test --manifest-path rust/Cargo.toml
cargo build --release --manifest-path rust/Cargo.toml
```

## Project layout

- `rust/` - Rust backend (Tokio + Axum): config, auth, store, routes, SSE and Range downloads.
- `scripts/` - local CA/HTTPS certificate generation and macOS keychain trust helpers.
- `server/` - legacy Node/Express backend reference, kept for regression parity.
- `src/` - React frontend, icons, styles, and optional feature modules under `src/features/`.
- `public/` - favicon and static public assets.
- `test/` - Node test runner tests.
- `verify/` - room-property checker and ledger.
- `data/` - runtime files (ignored).
- `.100x/` - build run state and evidence (ignored).
