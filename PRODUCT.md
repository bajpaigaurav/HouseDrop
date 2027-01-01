# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Existing repository: Rust (Tokio + Axum) backend plus a React/Vite frontend, served locally by the Rust binary. No stack change is proposed for this redesign.

## Users

People on one trusted home Wi-Fi network. One host computer runs the room and owns the room controls; guests use phones, tablets or other computers on the same LAN and join with a PIN or QR link. No account is needed.

## Product Purpose

HouseDrop moves files, notes, links, keys and media between devices on the same local network without cloud storage, an app install or internet exposure. Success means any person in the room can drop, find and retrieve what they need quickly, and the host can see and moderate the room.

## Positioning

One local room, one host screen and one live board. Everything stays on the host's machine; the room is reachable only on the LAN and updates live through SSE. A neighboring cloud share cannot truthfully copy the combination of local-only storage, host QR/PIN invitation, zero-account guest join and live room state.

## Operating Context

- The host opens the local address on the machine running HouseDrop and sees the room, invite details, board and settings.
- Guests open the LAN address, scan the QR link or enter the room PIN, then upload files, share text or keys, preview media, pin items, copy checksums and download receipts.
- The room is used in a home or small shared space under ordinary indoor light; both host and guests may be on phones or desktop screens.
- Drop Box mode lets the host collect guest uploads privately while the board and text remain hidden from guests.

## Capabilities and Constraints

Confirmed capabilities to preserve:

- Host invite card with PIN, QR code and LAN join address.
- Guest join with device label and signed session cookie.
- Raw streamed uploads, downloads with Range support, text/key notes, live SSE updates, presence, expiry and host settings.
- File and note search, filter and sort; multi-select ZIP export and bulk delete; video/audio/PDF previews; SHA-256 checksums; Drop Box collection mode; paste and cancelable uploads; pins; per-item expiry; keyboard shortcuts; download receipts.
- Host-only settings and PIN rotation; guest restriction semantics in Drop Box mode; local-only privacy; accessible keyboard and touch controls.
- Existing Rust backend and React frontend stay in place. The legacy Node backend remains a reference and is not the default runtime.

Explicit scope decision from the user: redesign the interface only; keep all ten feature capabilities and existing security/API behavior. No feature removal is requested.

## Brand Commitments

- Name: HouseDrop.
- Voice and product truth: plain, direct, house-local sharing; no cloud claims or invented accounts/pricing.
- User constraint for this work: replace the current sticker-board, hand-drawn “vibe-coded” presentation with a simplified, professional website presentation. The visual world is decided after PRODUCT.md.

## Evidence on Hand

- Product behavior, API and tests: `README.md`, `src/`, `rust/src/`, `verify/`, `test/`.
- Feature proof and screenshots: `.100x/shots/final/`, `.100x/shots/must-not-break/`, `.100x/shots/guest-all-rotate/`.
- Existing design/code authority for the incumbent look: `src/styles.css`, `src/App.jsx`, `src/features/`, `src/icons.jsx`.
- No external brand assets, customer logos, pricing or marketing claims are present.

## Product Principles

1. A guest should understand the room and its one next action within seconds.
2. Sharing is the primary task; management controls stay available without crowding the board.
3. The host's screen is the room's single source of truth and invitation.
4. Local-only behavior must be visible in the interface: the room is private to this Wi-Fi and this machine.
5. Familiar interaction patterns beat decorative novelty; every state should feel reliable on a phone and on a desktop.

## Accessibility & Inclusion

- Keyboard users need visible focus, logical tab order, operable dialogs and shortcuts that do not fire while typing.
- Touch targets must remain at least 44px on phone layouts.
- Color contrast must pass for body/large text, including muted metadata.
- Host and guest screens must remain usable on phone, tablet, landscape and desktop viewports without horizontal clipping or overlapping controls.

## Open Decisions

- Visual world, typography and component language for the redesign are intentionally not decided in PRODUCT.md; they belong to the new-work direction step.
