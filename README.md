# HouseDrop

Share files, links, Wi-Fi details and notes from a browser on your home Wi-Fi. No app install, account or cloud upload.

**Live site:** [bajpaigaurav.github.io/HouseDrop](https://bajpaigaurav.github.io/HouseDrop/) · [Quick start](#quick-start) · [Footprint](#footprint-node-vs-rust) · [API](#api-summary)

Start one HouseDrop server on any computer on your home network. The backend is a small Rust (Tokio + Axum) binary and the browser app is the built React bundle. Everyone else opens the address in a browser, joins with the PIN or QR code, and uploads, downloads or deletes files and shared text together. Files and text stay in the server's `data/` folder and never leave your network.

## Demo

![HouseDrop demo: search the board, preview a file, then pin an item](docs/assets/housedrop-demo.gif)

The GIF shows the real app: search the board, preview `wifi-password.txt`, clear the search and pin `shopping-list.txt`.

## Why HouseDrop exists

A house can have an Android phone, an iPhone, two MacBooks, a Windows laptop and a Linux server in the cupboard. Every one of those screens can browse the same Wi-Fi. Moving one file from one screen to another is still awkward.

HouseDrop started from that problem. The author was moving files between Android, iPhone, MacBooks and Linux servers. Each option added a step: message the file to yourself, find a USB cable, add every device to a cloud drive, or pass a flash disk around. AirDrop and Nearby Share work only inside their own ecosystems. Cloud drives need an account, internet access and a copy on someone else's computer.

HouseDrop gives the household one shared board on a computer it already leaves on:

- **An Android phone can drop a photo for the MacBook** without installing an app or uploading it to a cloud account.
- **A guest can get the Wi-Fi key** by opening a browser and copying a shared note.
- **A Linux server can collect files from phones** while the board stays hidden from guests.
- **The host sees the whole board live** over Server-Sent Events, with no refresh button.

| Everyday problem | Usual detour | HouseDrop |
| --- | --- | --- |
| Phone to laptop | Message the file to yourself, or find a cable | Open the room and drop the file |
| Android with an iPhone | AirDrop or Nearby Share stops at the ecosystem edge | One browser board both devices can open |
| Sharing the Wi-Fi key | Read it aloud or send screenshots | Post a note everyone can copy in one tap |
| A large video | Wait for a cloud upload, then download again | Stream it across the local network |
| Guests need to send files | Give them a cloud folder or a messaging group | Turn on Drop Box mode: uploads only |

**Who it is for:** households, roommates, home offices and small homelabs that trust their local Wi-Fi. It is for people who want a simple shared board for their devices without turning their home network into a cloud account.

**What it is not:** an internet file-sharing service, an encrypted-at-rest vault, an account system, a malware scanner or a replacement for automatic backups. See [What HouseDrop does not do](#what-housedrop-does-not-do).

## Live landing page

The public site is a single static page in `docs/`, served by GitHub Pages from the `main` branch `/docs` folder:

- **Live:** [bajpaigaurav.github.io/HouseDrop](https://bajpaigaurav.github.io/HouseDrop/)
- **Source:** `docs/index.html`, `docs/styles.css`, `docs/main.js`, `docs/assets/`
- **No build step:** GitHub Pages serves the static files directly; fonts are self-hosted and the page makes no external requests unless you click a GitHub link.
- **What it covers:** the hero has a working sample handoff, the problem section names the everyday detours, the board section shows a host screenshot, and the dark footprint section compares the Node and Rust runtimes.
- **Local preview:** `python3 -m http.server 53120 --directory docs` and open `http://127.0.0.1:53120/`.
- **Screenshot provenance:** `docs/assets/housedrop-room.png` is the unretouched `parcel-final4` desktop board capture from the app; `docs/assets/housedrop-room.provenance.txt` records the source path and dimensions.
- **Demo GIF:** `docs/assets/housedrop-demo.gif` shows the real app and is embedded above.

## Feature pack

Ten additions built on the Rust runtime:

| Feature | What it does | How to try it |
| --- | --- | --- |
| Board search, filter and sort | Search files and notes by name, uploader, MIME, SHA-256, kind, label or body text; filter All/Files/Notes/Pinned; sort Newest/Oldest/Name/Largest. Pinned items always sort first. | Type in the search box, use the filter chips and sort select, or press `/` or Cmd/Ctrl+K. |
| Multi-select, ZIP and bulk delete | Select mode adds checkboxes to files and notes. Bulk bar offers Select all, Done, Download ZIP and Delete. Bulk delete asks once and cannot be undone; single-file undo still works. | Click Select, pick items, then Download ZIP or Delete. |
| Video, audio and PDF previews | Click a video, audio or PDF card to preview it in the dialog without downloading. Video and audio have controls and never autoplay; PDFs use an inline frame. | Click Preview on `mp4`, `wav` or `pdf` cards. |
| SHA-256 checksum | Upload computes SHA-256 while streaming. Each file card has a copy button; `GET /api/files/:id/checksum` lazily hashes older files and persists the digest. | Click the hash button on a file card. |
| Drop Box collection mode | Host Settings turns on Drop Box mode. Guests see a banner and can upload files only: board and text are hidden, board SSE events are filtered, and all other guest reads/mutations return `403 COLLECT_ONLY`. Turning it off restores the guest board live. | Host: Settings -> Drop Box mode -> Save. Guest: open the LAN URL and upload; the host sees the file while the guest stays on the banner. |
| Paste and cancelable uploads | Paste a file anywhere on the board, or drop files anywhere in the app. Upload queue rows show waiting/uploading status; Cancel aborts active uploads or skips queued ones and releases the server reservation. | Paste a file or drop files outside the DropZone; click Cancel on a queue row. |
| Pinned files and notes | Pin or unpin any file or text from its card. Pins persist in `state.json`, broadcast live and sort ahead of unpinned items. | Click the pin button on a card; reload to confirm it sticks. |
| Per-item expiry | Uploads accept `X-Expires-Minutes` (UI presets 5, 60, 1440, Never, or room default; the server accepts any whole number 0..525600); text accepts `expiresInMinutes`. `0` means never, absent uses the room default, values outside 0..525600 or non-integers return `400 EXPIRY_INVALID`. | Pick an expiry in the upload options or text composer. |
| Keyboard shortcuts | `/` or Cmd/Ctrl+K focuses search, `U` chooses files, `N` focuses the text composer, `S` toggles Select mode, `?` opens the shortcuts dialog and `Esc` closes dialogs or clears focus. Shortcuts are ignored while typing. | Press `?` for the list; press Esc to close it. |
| Download receipts | `GET /api/files/:id/download` increments a persisted receipt once and sets `lastDownloadedAt`; HEAD and previews do not count. Cards show `Downloaded N×` and update live over SSE. | Download a file, then check its card. |

## Quick start

Requires Node.js 22 or newer for the frontend build and a Rust toolchain (`cargo`) for the backend. `openssl` is only needed for the optional HTTPS certificate.

```bash
npm install
npm start
```

`npm start` builds the browser app, builds the Rust backend in release mode, and starts `./rust/target/release/housedrop`. With no certificate files in `data/certs/` it serves plain HTTP on port 3000: open the local URL it prints on the host machine (`http://127.0.0.1:3000`) to see the invite QR, PIN and join link. People on the same Wi-Fi open the printed network URL (`http://<lan-ip>:3000`), scan the QR or enter the PIN. No certificate warning appears on any device and no trust step is needed.

When the machine has more than one address (Wi-Fi plus Tailscale, a Docker bridge, a VPN), the join link, QR code, **Copy link** button and the startup `Join:` line prefer a normal private Wi-Fi/Ethernet address (`192.168.x.y`, `10.x.y.z`, `172.16-31.x.y`). Other addresses still work and are listed after it; Tailscale (`100.64.0.0/10`) and virtual interfaces (`docker*`, `br-*`, `veth*`, `utun*`, `tun*`, `wg*`) come last.

Plain HTTP is the default because HouseDrop is LAN-only and the host view runs on `localhost`, which browsers already treat as a secure context (clipboard copy still works there). Guests on other devices get the legacy copy fallback and can upload, download and use notes as usual. Two tradeoffs on plain HTTP: traffic on the Wi-Fi is unencrypted, and Chrome asks **Keep** on downloads from `http://<lan-ip>` origins.

### Optional HTTPS

If you want an encrypted LAN origin, generate a local CA and server certificate:

```bash
npm run cert
npm start
```

The server then serves HTTPS on the same port, advertises `https://` URLs, and marks the session cookie `Secure`. Browsers show a certificate warning until the CA is trusted on each client device: run `npm run trust-cert` once on the host Mac (approve the system prompt, restart Chrome), and on phones or other devices install `data/certs/ca.pem` as a trusted certificate, or click **Proceed** on the warning once. A device that skips that step still works after **Proceed**, or can run plain HTTP instead.

`npm run cert` writes the LAN address into the certificate; re-run it whenever the host's LAN IP changes.

To rebuild or run only the backend binary:

```bash
npm run build:rust
./rust/target/release/housedrop
```

The server prints the local URL, network URLs, PIN, data folder and limits on start. Stop it with `Ctrl+C`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Builds the frontend and Rust backend, then serves HTTP (or HTTPS when `data/certs/server.crt` and `server.key` exist). |
| `npm run build` | Builds the React frontend into `dist/`. |
| `npm run build:rust` | Builds the release Rust backend into `rust/target/release/housedrop`. |
| `npm run cert` | Optional: generates or refreshes the local CA and HTTPS certificate in `data/certs/`. |
| `npm run trust-cert` | Trusts `data/certs/ca.pem` in the macOS login keychain (approve the system prompt). |
| `npm run start:node` | Legacy Node backend reference (not the default runtime). |
| `npm test` | Runs the legacy unit and integration tests. |
| `npm run test:rust` | Runs the Rust backend unit tests. |
| `npm run test:feature` | Builds the release Rust backend and runs the real HTTP feature proof (`verify/feature-proof.mjs`). |
| `npm run verify` | Runs the legacy room/session property checks plus the exhaustive board-view and expiry checks. |
| `npm run check` | Builds both halves, runs all tests and property checks, including the real HTTP feature proof. |

## How it works

- One Rust process (Tokio + Axum + rustls) serves the built React app and the JSON/SSE API over plain HTTP, or HTTPS when `data/certs/server.crt` and `server.key` exist. It has no GC and no Node runtime in production; Node is only needed to build the frontend.
- The host machine's loopback address (`localhost` / `127.0.0.1` / `::1`) is the host view and sees the invite card, QR code, PIN and join link.
- The join link, QR code and **Copy link** button use the best-ranked address: a private Wi-Fi/Ethernet address first, other addresses next, virtual bridges and Tailscale last. All addresses are listed under `lanUrls` and in the startup `Wi-Fi:` lines.
- A device on the house Wi-Fi opens the network URL and gets the join gate. It can name itself (optional, 40 characters max), enters the PIN (six digits by default; 4 to 12 if `HOUSEDROP_PIN` is set), or opens the host's QR link (`/#pin=...`), and gets an HttpOnly session cookie carrying its device id and label. The host invite card shows who is in the room.
- Files are uploaded as raw request bodies, streamed directly to disk under a random UUID, and listed on every open screen through Server-Sent Events (SSE).
- Text and keys are posted to `/api/texts`, stored as JSON metadata under a random UUID, and listed on every open screen through SSE; text can be copied in one tap and removed by anyone in the room.
- The board is one unified stream of files and notes ordered pinned-first, then by the selected sort. Search matches file name, uploader, MIME, SHA-256, kind, preview type and note name/body/author; filters and sorts operate before rendering.
- File and text cards show the device label that uploaded or shared them, plus the expiry countdown when auto-delete is on.
- Host settings (`/api/host/settings`) control auto-delete minutes for new items, max file size, board storage, max text size, max texts and Drop Box collection mode. Settings are saved in `data/settings.json` and broadcast to every screen.
- Drop Box mode (`collectOnly: true`) is host-controlled. Guests get empty file/text lists, no board SSE payloads and `403 COLLECT_ONLY` for every read or mutation except upload; uploads still work and appear only on the host board.
- Pins, SHA-256 digests, download counts and last-download timestamps persist in `data/state.json`; older state files load with defaults (`pinned: false`, `downloads: 0`, `sha256: null`) and lazily hash on first checksum request.
- Automatic expiry sweeps on start and every 15 seconds: expired files lose their bytes on disk and their metadata, expired text notes are removed, and every open screen gets a removal event. Per-item expiry overrides the room default; `0` means never.
- File downloads stream from disk with a 256 KB read buffer and support HTTP byte ranges (`Accept-Ranges: bytes`, `206 Partial Content`, `Content-Range`, `416` for unsatisfiable or multipart ranges), so browsers and download tools can resume. Successful GET downloads increment a persisted receipt; HEAD and previews do not.
- Media previews stream inline with Range support for video, audio and PDF; PDF previews allow same-origin framing (`X-Frame-Options: SAMEORIGIN`, `CSP frame-ancestors 'self'`), while other previews keep `DENY`.
- `GET /api/files/bundle?ids=...` builds a temporary deflated ZIP of up to 50 selected files or 2 GiB, sanitizes and de-duplicates names, streams it, and deletes the temp file after five minutes. Empty, duplicate, missing and oversized selections return `400 EMPTY_BUNDLE`, `400 DUPLICATE_SELECTION`, `404 NOT_FOUND` and `413 BUNDLE_TOO_LARGE`.
- Uploads are streamed to a temp file while hashing; a canceled or disconnected upload removes its temp file and releases its reserved bytes.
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

- **LAN-only by default.** The UI and API make no external network calls, load no CDNs or remote fonts, and send files nowhere except the local server. The server binds explicit loopback and current LAN IPv4 addresses (no wildcard all-interface listener); set `HOST=127.0.0.1` if you only want the host machine. Because it binds every current address, a VPN or tailnet address such as Tailscale is reachable too: devices on that VPN/tailnet can open the join screen if they can route to the host, and still need the room PIN. The join link and QR code advertise the Wi-Fi address, not the VPN address.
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
- **Preview safety.** Raster images, text-like files, video, audio and PDF get inline previews. HTML, SVG, Markdown and script-like files are never rendered as active content; text previews are served as `text/plain` and truncated. PDF previews are `SAMEORIGIN` with `CSP frame-ancestors 'self'`, and everything else still downloads as an attachment.
- **Response headers.** `Content-Security-Policy` restricts scripts, styles, images, media and connections to `'self'` and blocks framing, except PDF previews which allow same-origin framing. `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (or `SAMEORIGIN` for PDF previews), `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin` on HTTPS/loopback trustworthy origins, `Cross-Origin-Resource-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none` and a restrictive `Permissions-Policy` are set on responses. Plain HTTP LAN origins skip COOP because browsers ignore it there with a console error.
- **Drop Box safety.** Drop Box mode is the only guest restriction: guests may upload files only, get empty board/text lists, no board SSE events, and `403 COLLECT_ONLY` on every other read or mutation. Hosts always see the full board; turning Drop Box off restores guest access live. Pins and other writes remain available to any joined writer when Drop Box is off.
- **Limits.** Per-file and total storage caps, JSON body limit, request timeouts and filename length limits are enforced.
- **No directory listing.** The app never exposes `data/`; unknown API routes return JSON 404s and unknown paths serve the app shell.

### What HouseDrop does not do

- Plain HTTP is the default, so no trust step or certificate warning is involved. If you enable HTTPS with `npm run cert`, there is no automatic trust installation on client devices: each device must trust `data/certs/ca.pem` once; the `npm run trust-cert` helper covers the macOS login keychain.
- No encryption at rest. Files on disk are readable by anyone with access to the server's `data/` folder.
- No accounts or per-user permissions. Anyone with the room PIN can upload, download, copy and delete any file or shared text in the room.
- No multi-room support, file versioning, backups, resumable uploads, video/audio transcoding, or server-side PDF rendering.
- Media previews rely on browser codecs; a browser that cannot play a video or audio codec still shows the download button.
- Drop Box mode hides the board and text from guests but does not stop a guest from uploading files; the host sees every upload. It is not a malware scanner.
- Not safe to expose directly to the internet or a public proxy.

## API summary

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | anyone | Health and version. |
| `GET` | `/api/room` | anyone | Room status; joined clients get device label, devices, settings and limits; host also gets PIN, QR and join link. |
| `POST` | `/api/session` | anyone with PIN | Exchange the PIN and optional `device` label for a session cookie. |
| `POST` | `/api/session/logout` | joined | Clear the session cookie and leave the room. |
| `POST` | `/api/host/rotate-pin` | host only | Regenerate the PIN, rotate the session secret, and sign out guests. |
| `GET` | `/api/host/settings` | host only | Read current auto-delete, size, text and Drop Box settings plus storage usage. |
| `POST` | `/api/host/settings` | host only | Update `autoDeleteMinutes`, `maxFileBytes`, `maxStorageBytes`, `maxTextBytes`, `maxTexts` and `collectOnly` (whole numbers; expiry 0 to 525600 minutes; storage cannot go below current usage; invalid values return `400 SETTINGS_INVALID`). |
| `GET` | `/api/texts` | joined | List shared text notes and text limits; each text includes `pinned` and `expiresAt`. Guests in Drop Box mode get `{ texts: [], collectOnly: true }`. |
| `POST` | `/api/texts` | joined | Share a text note as JSON with `name`, `text` and optional `expiresInMinutes` (max `MAX_TEXT_BYTES` UTF-8 bytes, max `MAX_TEXTS` notes); `0` means never; invalid expiry returns `400 EXPIRY_INVALID`. Guest returns `403 COLLECT_ONLY` in Drop Box mode. |
| `POST` | `/api/texts/:id/pin` | joined | Set a text note's pin with `{ "pinned": true|false }`; rejects non-booleans with `400 PIN_INVALID`; broadcasts `text-updated`. |
| `DELETE` | `/api/texts/:id` | joined | Delete a shared text note. |
| `GET` | `/api/files` | joined | List files and storage usage; each file includes `sha256`, `pinned`, `downloads` and `lastDownloadedAt`. Guests in Drop Box mode get `{ files: [], collectOnly: true, storage }`. |
| `POST` | `/api/files` | joined | Upload one file as a raw body with `X-File-Name`, `X-File-Type` and optional `X-Expires-Minutes` headers; hashes while streaming and broadcasts `file-added`. |
| `GET` | `/api/files/bundle?ids=...` | joined | Download a ZIP of selected files (max 50 files, 2 GiB); rejects empty, duplicate, missing and oversized selections. |
| `GET` | `/api/files/:id/checksum` | joined | Return the file's SHA-256; computes and persists it for legacy files without a digest. |
| `POST` | `/api/files/:id/pin` | joined | Set a file's pin with `{ "pinned": true|false }`; rejects non-booleans with `400 PIN_INVALID`; broadcasts `file-updated`. |
| `GET` | `/api/files/:id/download` | joined | Download exact bytes as an attachment; supports `Range: bytes=...` with `206`/`416` and `Accept-Ranges: bytes`; unauthenticated browser requests redirect to `/`; increments `downloads` and sets `lastDownloadedAt` on GET only. |
| `GET` | `/api/files/:id/preview` | joined | Inline preview for raster images, text-like files, video, audio and PDF; supports Range for media/PDF; PDF uses `SAMEORIGIN` framing, other previews keep `DENY`. |
| `DELETE` | `/api/files/:id` | joined | Delete a file and its metadata; returns `undoWindowMs`. |
| `POST` | `/api/files/:id/restore` | joined | Restore a just-deleted file during the undo window. |
| `GET` | `/api/events` | joined | SSE stream for file, text, presence and settings updates. Guests in Drop Box mode receive no board events (file-added/updated/removed, text-added/updated/removed). |

All mutating API calls require the `X-HouseDrop: 1` header. Browser clients also need a same-origin context.

## Tests and verification

```bash
npm test
```

The suite covers session signing/expiry/tampering, PIN rate limiting, guest vs host access, upload/download byte equality (including SHA-256), full and ranged downloads (206/416/HEAD), zero-byte and binary files, quota and oversize refusals, shared-text limits, text rate limiting and live removal, host settings persistence, host-only settings enforcement, auto-delete sweeps, device labels and presence, restart persistence, path-traversal refusals, cross-origin and missing-header mutation blocks, safe previews/download headers, and two-client SSE updates.

The property ledger for the room quota/reservation/commit/cancel/delete state and the new feature pack is in `verify/ledger.tsv`; run `npm run verify` to re-check the exhaustive room model, the session-token check, and the exhaustive board search/filter/sort and expiry-choice checks. `npm run test:feature` builds the release Rust backend and runs `verify/feature-proof.mjs` against a temporary HTTP server: it checks upload SHA-256, expiry bounds and errors, pin preservation, download receipts, media preview headers, ZIP bundle contents and errors, aborted-upload cleanup, Drop Box permissions and SSE filtering, restart persistence, and room storage invariants. Guest checks use the machine's LAN IPv4 address and are skipped only if no non-loopback interface exists.

## Footprint: Node vs Rust

HouseDrop used to run as a Node/Express server. The default runtime is now one release Rust binary. The reduction is in the **running server footprint**, not in the frontend's feature set.

All measurements below are on the validation Mac (arm64, macOS 27.0). "RSS" is the server process resident set. "Physical footprint" is the number from `vmmap -summary`, which is the better measure of memory the app actually owns.

### Server footprint

| Measurement | Earlier Node server | HouseDrop today (Rust) | What changed |
| --- | ---: | ---: | --- |
| Runtime required on the host | Node.js process | one static Rust binary | No Node runtime in production |
| App source / server artifact | `server/` 76 KiB + installed dependencies | `rust/target/release/housedrop` 5.82 MiB (6,097,696 bytes) | Self-contained release binary |
| Idle app RSS | 79.7-81.7 MiB | 10.0-12.6 MiB | Roughly 6.5-8x lower |
| Idle physical footprint | 37.6 MiB | 3.4-4.1 MiB | Roughly 9-11x lower |
| Peak physical footprint, four parallel 32 MiB downloads | 114.1 MiB | About 4.8 MiB | Roughly 24x lower |
| RSS after a 20-round download soak | About 186 MiB plateau | Not soaked the same way; peak observed in a four-stream burst was about 4.8 MiB physical | No Node GC heap retaining external buffers |
| Threads | 12 | 11-12 | Similar |
| 32 MiB full download, localhost | 0.029 s (~1.1 GB/s) | 0.04 s (~800 MB/s) | Node was slightly faster in this micro-benchmark |
| 8 MiB range download, localhost | 0.008 s | 0.01 s | Comparable |

The old Node server needed an `npm`/`omp` wrapper when started that way; those wrappers added about 136 MiB of separate RSS. The numbers above count only the app process, not the wrapper. Production can run `./rust/target/release/housedrop` directly, so that wrapper memory disappears too.

HouseDrop is CPU-idle at rest (`0.0%` current; near-zero CPU time after minutes of uptime). Large downloads stream through a 256 KiB `ReaderStream` buffer and did not push physical footprint above about 5 MiB. The Rust server does not use a garbage-collected heap or retain Node's external buffers after a burst download.

### Build and deployment footprint

The browser bundle grew when the ten feature-pack additions and self-hosted variable font were added. That is the honest tradeoff: the server got much smaller, while the browser app got a little larger.

| Artifact | Earlier baseline | Current | Notes |
| --- | ---: | ---: | --- |
| Frontend `dist/` | 304 KiB (pre-feature pack) | 383.7 KiB (392,937 bytes) | Ten features, extra preview logic and self-hosted Public Sans |
| JavaScript bundle | Vite/React bundle | 289,919 bytes (87.5 KiB gzip) | Single app bundle |
| CSS bundle | Vite CSS bundle | 43,268 bytes (8.6 KiB gzip) | Parcel Room design system and responsive rules |
| Web fonts | No local font file counted here | 58,276 bytes, four WOFF2 files | Self-hosted; no CDN request at runtime |
| Rust release binary | Not shipped (Node backend) | 6,097,696 bytes (5.82 MiB) | TLS-enabled release build |
| Shipped app total | Node runtime + `server/` + `dist/` + installed dependencies | Binary + `dist/` = about 6.2 MiB | No Node runtime needed to serve it |
| Installed `node_modules` | 51 MiB (build/dev toolchain) | 51 MiB (build/dev toolchain) | Build-time only; not needed once the binary and `dist/` exist |
| Runtime data | Small JSON + files under `data/` | Same: 8 KiB for an empty room | User file bytes are separate from the footprint above |
| Landing page `docs/` | Legacy repo did not have a public site | 2.50 MiB | Static GitHub Pages source, including the 2.3 MiB demo GIF, screenshot and font |

### How to measure it again

On macOS, while HouseDrop is running:

```bash
PID=$(lsof -nP -iTCP:3000 -sTCP:LISTEN -t | head -1)
ps -o pid,rss,vsz,etime,command -p "$PID"
vmmap -summary "$PID" | grep -E 'Physical footprint|Malloc|TOTAL'
stat -f '%z bytes %N' rust/target/release/housedrop
du -sk dist
find dist -type f -exec stat -f '%z %N' {} \; | awk '{s+=$1} END {printf "%d bytes = %.1f KiB\\n", s, s/1024}'
```

RSS includes shared library pages; `vmmap -summary` physical footprint is the better app-owned number. The Node baseline came from a real Node v24 `node server/index.js` process on the same Mac; the Rust numbers come from the release binary built from this repository. The 32 MiB download timings are localhost micro-benchmarks, not a network throughput promise. The current landing page adds a separate `docs/` static directory (about 2.50 MiB including the demo GIF, screenshot and font); it is not part of the running app.

The old Node server stays in `server/index.js` as a regression reference (`npm run start:node`), but the default `npm start` builds and runs the Rust binary. Do not deploy the legacy Node server unless you are intentionally comparing behavior.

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
- `src/` - React frontend, icons, styles, pure board-view/expiry helpers, and feature modules under `src/features/`.
- `public/` - favicon and static public assets.
- `docs/` - single-page GitHub Pages landing site (`index.html`, `styles.css`, `main.js`, `assets/`); static and self-hosted.
- `DESIGN.md`, `PRODUCT.md`, `.impeccable/` - Parcel Room design system, product truth, surface brief and landing provenance.
- `test/` - Node test runner tests.
- `verify/` - room-property checker, board-view property checker, real HTTP feature proof, session check, ledger and red proofs.
- `data/` - runtime files (ignored).
- `.100x/` - build run state and evidence (ignored).
