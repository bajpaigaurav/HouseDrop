---
version: 1
slug: "src-app-jsx"
primary_target: "src/App.jsx"
related_targets: []
---

# Surface brief: HouseDrop room workspace

- Scope: the primary room surface at `/` for host and guest, including gate, loading, ready board, search/filter/sort, selection/bulk, previews, Drop Box, settings, dialogs, empty/error states and responsive variants.
- Visitor mode: Operate.
- Audience and job: a host on the room computer wants to open HouseDrop, see the room and invite details quickly, and share or manage items with minimal friction; guests on the same Wi-Fi want to join and drop, find, preview or copy something within seconds. Host-share is the priority.
- Task and action: primary action is adding a file or note; host invite and room controls stay immediately legible without competing with the board.
- Proof and content: real room data from the running app (files, notes, storage, online count, PIN/join URL). No invented customers, pricing or cloud claims.
- Constraints: preserve the Rust/React stack and all ten existing capabilities, security and API behavior; no feature removal; no external network calls or CDN fonts; keyboard, touch and contrast requirements from PRODUCT.md; legacy Node backend untouched.
- Chosen direction: Parcel Room — a calm household mailroom manifest with label white, deep petrol ink, routing vermilion and pale sage surfaces, a clean standard app shell, and one live manifest strip plus arrival stamp as the signature.
- Memorable moment: a new drop lands with a routing stamp and the live manifest line updates immediately; opening a preview gives the file the full stage.

## Direction contract

THESIS: A calm household mailroom manifest for the shared Wi-Fi room. It refuses the incumbent sticker-board collage with tilted cards, hard offset shadows, dotted wallpaper and oversized playful headings, and refuses a generic dashboard by making every item read as a routed parcel record.

OWN-WORLD: Label-white `#F5F6F3` ground, deep petrol `#14262E` ink, routing vermilion `#B83B1F` accent for live/selected/arrival states, pale sage `#E7EFEC` panels, mist borders, tabular mono for IDs, counts, times and receipts, and one workhorse sans family. Flat surfaces, 1px hairlines, 8–12px control radii, 12–16px cards, one soft overlay elevation, no decoration.

STORY: The host sees a trustworthy room, the invite QR/PIN and controls at a glance; a guest understands where to drop and how to find or open an item. They believe everything is local and organized, then add, pin, preview, copy or collect with confidence.

FIRST VIEWPORT: A 64px top bar with HouseDrop wordmark, LAN-only status and theme/leave controls. Below, a max-width workspace: a compact room heading and live manifest strip; a two-column grid with a single compact composer, toolbar and readable manifest rows on the left (about 8 columns), and a narrow invite/QR + settings rail on the right (about 4 columns). Primary action is the single add/drop composer; all controls are standard web affordances at 44px minimum touch targets.

FORM: Parcel Room, the fourth of seven grounded directions drawn from household mailrooms and parcel routing slips; code-led Operate surface. seed:94e91394eabece14

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
