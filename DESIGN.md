---
name: HouseDrop Parcel Room
description: A calm local mailroom manifest for files and notes shared on the home Wi-Fi.
colors:
  labelWhite: "#F5F6F3"
  panelWhite: "#FFFFFF"
  paleSage: "#E7EFEC"
  paleSageHover: "#DDE9E4"
  surfaceMuted: "#EDF1EE"
  petrolInk: "#14262E"
  petrolSoft: "#30464E"
  slateMute: "#5B6B70"
  mistLine: "#D8DFDB"
  mistLineStrong: "#B8C4BF"
  routingVermilion: "#B83B1F"
  routingVermilionDeep: "#9E3119"
  vermilionSoft: "#F7E8E1"
  vermilionTint: "#FBEFE9"
  vermilionLine: "#DBB5A7"
  mailboxSuccess: "#27624C"
  mailboxSuccessSoft: "#E4F0E9"
  warningOchre: "#855210"
  warningSoft: "#FBF3E3"
  warningLine: "#E5D3AC"
  errorBrick: "#A52A1A"
  errorSoft: "#FBEAE6"
  errorLine: "#E6B9B0"
  focusTeal: "#1F6F78"
  mediaStage: "#0D171A"
  onDarkSoft: "#C9D7D4"
  onDarkMute: "#9EB1AE"
  accentOnDark: "#F08A63"
typography:
  display:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.65rem"
    fontWeight: 700
    lineHeight: "1.2"
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 650
    lineHeight: "1.3"
    letterSpacing: "-0.015em"
  title:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: "1.3"
  body:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: "1.5"
  label:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1.4"
  mono:
    fontFamily: "ui-monospace, \"SFMono-Regular\", Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: "1.4"
  small:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: "1.4"
  controlCompact:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.8rem"
    fontWeight: 500
    lineHeight: "1.4"
  control:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.82rem"
    fontWeight: 500
    lineHeight: "1.4"
  input:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.84rem"
    fontWeight: 400
    lineHeight: "1.35"
  controlStrong:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 600
    lineHeight: "1.3"
  bodyCompact:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.45"
  lede:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: "1.55"
  sectionTitle:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 650
    lineHeight: "1.3"
  metric:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.1rem"
    fontWeight: 500
    lineHeight: "1.35"
  wordmark:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: "1.2"
    letterSpacing: "-0.02em"
  previewTitle:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.15rem"
    fontWeight: 650
    lineHeight: "1.35"
  displayCompact:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.45rem"
    fontWeight: 700
    lineHeight: "1.2"
    letterSpacing: "-0.025em"
  displayPhone:
    fontFamily: "\"Public Sans Variable\", \"Public Sans\", \"Avenir Next\", \"Segoe UI\", system-ui, sans-serif"
    fontSize: "1.3rem"
    fontWeight: 700
    lineHeight: "1.2"
    letterSpacing: "-0.025em"
rounded:
  tiny: "3px"
  micro: "4px"
  small: "6px"
  control: "8px"
  well: "10px"
  panel: "14px"
  pill: "999px"
spacing:
  tight: "4px"
  compact: "8px"
  base: "12px"
  section: "16px"
  page: "24px"
  rail: "28px"
components:
  buttonPrimary:
    backgroundColor: "{colors.petrolInk}"
    textColor: "{colors.panelWhite}"
    rounded: "{rounded.control}"
    padding: "0px 14px"
    height: "44px"
  buttonPrimaryHover:
    backgroundColor: "{colors.petrolSoft}"
    textColor: "{colors.panelWhite}"
    rounded: "{rounded.control}"
    padding: "0px 14px"
    height: "44px"
  buttonSecondary:
    backgroundColor: "{colors.panelWhite}"
    textColor: "{colors.petrolInk}"
    rounded: "{rounded.control}"
    padding: "0px 14px"
    height: "44px"
  input:
    backgroundColor: "{colors.panelWhite}"
    textColor: "{colors.petrolInk}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
    height: "44px"
  chipActive:
    backgroundColor: "{colors.petrolInk}"
    textColor: "{colors.panelWhite}"
    rounded: "{rounded.small}"
    padding: "0px 10px"
    height: "44px"
  fileRow:
    backgroundColor: "{colors.paleSage}"
    textColor: "{colors.petrolInk}"
    rounded: "{rounded.panel}"
    padding: "12px 14px"
  modalCard:
    backgroundColor: "{colors.panelWhite}"
    textColor: "{colors.petrolInk}"
    rounded: "{rounded.panel}"
    padding: "24px"
  invitePanel:
    backgroundColor: "{colors.paleSage}"
    textColor: "{colors.petrolInk}"
    rounded: "{rounded.panel}"
    padding: "18px"
---

# Design System: HouseDrop Parcel Room

## Overview

**Creative North Star: "The Parcel Room Manifest"**

HouseDrop is the shared mailroom for one household Wi-Fi: a calm, legible counter where every file, note and key is a routed parcel record. The interface is flat, quiet and scan-first. It refuses the former sticker-board collage of tilted cards, hard offset shadows, dotted wallpaper and playful oversized headings, and it refuses a generic dashboard by letting real room data, routing labels and arrival stamps carry the personality.

The host sees a trustworthy room at a glance: the room heading, live manifest strip and single composer lead the left column; invite/QR, room presence and settings sit in a narrow right rail. A guest sees the same grammar with fewer controls. Nothing decorative competes with the board, and the first viewport spends its height on items rather than chrome.

Imagery is inline SVG only: the house-drop mark, thin-stroke interface icons, file extension glyphs and the generated invite QR. There are no shipped raster assets, stock photos, texture fills or background illustrations.

**Key Characteristics:**
- Calm household mailroom world with label-white ground, pale sage panels, deep petrol ink and routing vermilion state accents.
- One workhorse sans family with tabular mono only for data: counts, IDs, times, hashes and receipts.
- Flat 1px hairline surfaces at rest; soft overlay elevation only for dialogs and toasts.
- Standard web controls: 44px minimum touch targets, visible focus rings, predictable hover and disabled states.
- A single tabbed composer, a live manifest strip and arrival stamps keep the room readable instead of busy.

## Colors

The palette reads like a well-lit parcel counter: paper neutrals, petrol ink and one routing-vermilion accent reserved for live, selected and newly arrived states.

### Primary
- **Routing Vermilion** (`routingVermilion`): live dots and live labels, the New arrival stamp, selected row borders and active checkbox fills. It is the state accent, not decoration.
- **Routing Vermilion Deep** (`routingVermilionDeep`): text-weight accent on soft vermilion surfaces, receipt labels, pin states and destructive-adjacent emphasis.
- **Vermilion Soft** (`vermilionSoft`) and **Vermilion Tint** (`vermilionTint`): quiet fills behind live pills, selected rows, bulk bars and Drop Box notices.
- **Vermilion Line** (`vermilionLine`): 1px outline around soft vermilion surfaces and focus-supporting borders.

### Secondary
- **Mailbox Success** (`mailboxSuccess`) and **Mailbox Success Soft** (`mailboxSuccessSoft`): saved confirmations and non-live success messages. Live state does not use this green; routing vermilion owns liveness.
- **Focus Teal** (`focusTeal`): the global focus-visible ring and active field border.
- **Warning Ochre** (`warningOchre`), **Warning Soft** (`warningSoft`) and **Warning Line** (`warningLine`): near-full storage, reconnect state and expiry timers.
- **Error Brick** (`errorBrick`), **Error Soft** (`errorSoft`) and **Error Line** (`errorLine`): invalid fields, failed uploads and destructive confirmation accents.

### Neutral
- **Label White** (`labelWhite`): the page ground behind the workspace.
- **Pale Sage** (`paleSage`): panels, file and text rows, toolbar, empty states and the invite/settings rail. This is the signature paper surface.
- **Pale Sage Hover** (`paleSageHover`): hover state on pale-sage rows.
- **Petrol Ink** (`petrolInk`): primary text, headings, active controls and dark toast surfaces.
- **Petrol Soft** (`petrolSoft`): body emphasis, hover on primary buttons and secondary headings.
- **Slate Mute** (`slateMute`): metadata, helper text, placeholder text and quiet controls.
- **Mist Line** (`mistLine`) and **Mist Line Strong** (`mistLineStrong`): 1px hairlines, input borders and separators.
- **Panel White** (`panelWhite`): controls, thumbnail tiles, preview stages, modals and QR framing inside sage surfaces.
- **Surface Muted** (`surfaceMuted`): pressed or quiet fills such as icon-button hover, storage tracks and status chips.

Dark theme keeps the same token roles and names with deep petrol surfaces, lighter ink and a warmer vermilion accent. It is implemented under `[data-theme="dark"]` in `src/styles.css`; light tokens above are normative.

**The One Accent Rule.** Routing vermilion is a state signal: live status, arrival, selection and Drop Box emphasis. It must stay rare enough that a single New stamp or live dot reads immediately.

**The Pale Sage Surface Rule.** Panels and rows are pale sage by default; white is reserved for controls, thumbnails, modals and content that needs to lift off the sage paper.

**The Grounded State Rule.** Live is vermilion, reconnect is ochre, saved is mailbox green and errors are brick. A state never borrows another state's color for decoration.

## Typography

**Display Font:** Public Sans Variable (self-hosted via `@fontsource-variable/public-sans`; fallback `"Public Sans", "Avenir Next", "Segoe UI", system-ui, sans-serif`)
**Body Font:** Public Sans Variable (same stack)
**Label/Mono Font:** `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`

**Character:** One clear, slightly narrow workhorse sans carries every heading and control, giving the app a plain-spoken civic-document feel. Tabular mono appears only where a value is scanned or compared: counts, PIN digits, file extensions, hashes, storage, dates and download receipts.

### Hierarchy
- **Display** (700, 1.65rem / 1.2, -0.025em): the single room title on the board; it shrinks to 1.45rem on tablets and 1.3rem on phones.
- **Headline** (650, 1.25rem / 1.3, -0.015em): dialog titles and confirmation headings.
- **Title** (650, 1rem / 1.3): composer section headings, invite title, settings title, card names and empty-state headings.
- **Body** (400, 0.9375rem / 1.5): board copy and body text; helper copy drops to 0.82rem while keeping a 12px minimum for every visible label.
- **Supporting ramp:** compact controls and metadata step through 0.75rem, 0.8rem, 0.8125rem, 0.82rem, 0.84rem, 0.85rem, 0.875rem, 0.9rem, 1.05rem, 1.1rem, 1.125rem, 1.15rem, 1.45rem and 1.3rem for responsive display headings; all are declared as named roles in the frontmatter.
- **Label** (600, 0.75rem / 1.4): field labels, metadata labels and compact status metadata; uppercase meta labels add 0.08em tracking. Buttons and chips use 0.82rem at 600.
- **Mono** (500, 0.75rem / 1.4): pin cells, IDs, counts, sizes, timestamps, receipts, hashes and extension labels; numerals are tabular.

**The Legibility Floor Rule.** No visible text renders below 12px. Tiny decorative captions are removed rather than shrunk; technical values use mono, not a smaller sans.

**The Tabular Data Rule.** Quantities, times, sizes, counts and receipts use tabular numerals so values align and updating numbers do not jitter.

## Layout

The app is a single max-width workspace centered at 1280px with 24px page gutters. A 64px top bar (56px on phones and tablets) spans the viewport and carries the HouseDrop mark, wordmark, LAN-only status, room presence, leave control when applicable and theme toggle.

Below the bar, the ready room uses a two-column grid when the host rail is present: the main column takes the remaining width (`minmax(0, 1fr)`) and the host rail is fixed at 340px, with 28px between columns. The main column stacks the room heading plus live manifest strip, a single tabbed composer panel ("Files" / "Text or key"), upload queue and storage notices, board toolbar, bulk bar when selecting, then the manifest rows. The host rail holds Invite first and Room settings second, with 16px between panels.

The composer is one pale-sage panel with a segmented tab strip. Files mode is compact; Text or key mode reveals a labelled input, three-row textarea, character counter, expiry select and Share button. Guests in Drop Box mode see the Files composer without tabs. This keeps the first viewport focused on one action at a time while preserving both capabilities.

The DOM order is Invite, board, Room settings. Grid areas place Invite in the right rail on desktop and above the board below 980px, so tab order matches the visible order on every breakpoint. Room settings stacks its three limit fields in a single column in the 340px rail and lays out its five auto-delete presets in one five-column row; on narrow phones (480px and below) the presets switch to a three-column, two-row grid so every button keeps a 44px target. At 980px the rail collapses into the single column; the invite card becomes a compact QR/PIN grid. Header padding and page gutters tighten at 720px and 640px; phone rules wrap row actions beneath content, allow filenames to wrap, and keep every interactive target at 44px. At 380px the header and numbers tighten once more.

The spacing rhythm moves in 4px steps with common gaps of 6px, 8px, 10px, 12px, 14px, 16px and 24px. There is no hover-only content, no horizontal page scroll, and no decorative interceptor between the URL and the room.

## Elevation & Depth

The system is flat by default. Depth comes from tonal contrast between the label-white ground, pale-sage panels, white controls and 1px mist hairlines. Cards, rows, toolbar, invite rail and settings rail carry no shadow at rest or on hover.

### Shadow Vocabulary
- **Overlay** (`0 24px 64px rgba(14, 25, 29, 0.24), 0 2px 8px rgba(14, 25, 29, 0.08)`): modal dialogs and the toast stack only. Dark theme uses its own overlay token.
- **Flat** (`none`): panels, toolbar, rows, sticky-free header, invite/settings rail and composer. Borders carry the boundary.

**The Border-First Rule.** If a surface needs separation, draw a 1px mist line or shift to the next tonal paper step. Shadows are reserved for overlays that float above the page.

**The No-Tilt Rule.** Nothing rotates, sticks, tapes, tears or offsets like a scrapbook sticker. Edges align to the grid.

## Shapes

Corners are calm and consistent: panels and rows use a 14px radius (`rounded.panel`); controls, inputs, buttons and tiles use 8px (`rounded.control`); chips, tabs and small tags use 6px (`rounded.small`); status pills, the count chip and progress tracks use full pill rounding (`rounded.pill`). Small stamps, badges and keys use 4px (`rounded.micro`), 3px (`rounded.tiny`) and icon wells use 10px (`rounded.well`). Borders are always 1px hairlines; there are no thick sticker outlines, side stripes, clipped corners or angled silhouettes.

File rows use a square 64px preview tile with a 8px radius; the text-note row uses the same geometry with a tinted document tile. The arrival stamp is the only compact, slightly rectangular ink mark; it is a semantic stamp, not an ornamental badge. No decorative gradients, glass, blur, noise or textured wallpaper are used.

## Components

### Buttons
- **Shape:** 8px radius, 44px minimum height, 1px border, 14px horizontal padding; label 0.875rem at 600 with 8px gap for icons.
- **Primary:** Petrol Ink fill with Panel White text; hover shifts to Petrol Soft.
- **Secondary:** Panel White fill with Petrol Ink text and Mist Line Strong border; hover moves to Surface Muted.
- **Danger:** Panel White fill with Error Brick text and Error Line border; hover uses Error Soft.
- **Quiet and Icon:** transparent or Panel White icon-only buttons at 44px; quiet controls let Slate Mute become Petrol Ink on hover. Active pin state uses Vermilion Soft fill and Vermilion Deep text.
- **States:** 150ms color and border transitions, disabled opacity 0.5, visible 2px Focus Teal ring offset 2px. Buttons never rotate or bounce.

### Chips / Tabs / Tags
- **Filter chips:** 44px high, 6px radius, transparent at rest, Petrol Ink fill with Panel White text when active; hover uses Panel White.
- **Composer tabs:** Files and Text or key sit in a 44px segmented strip with a 6px radius; the active tab is Petrol Ink with Panel White text.
- **Status pills:** rounded pills with either quiet transparent styling or state color from the Grounded State Rule.
- **Arrival stamp:** Routing Vermilion fill, 4px radius, 0.75rem mono uppercase; it appears only for a new arrival and fades in over 240ms with a tiny upward settle.

### Cards / Containers
- **Corner Style:** 14px radius for rows, toolbar, composer, invite card and settings card.
- **Background:** Pale Sage for rows/panels; Panel White for nested thumbnail tiles, preview stages and controls.
- **Shadow Strategy:** none at rest and none on hover; see Border-First Rule.
- **Border:** 1px Mist Line; hover raises the line to Mist Line Strong; selected rows switch to Routing Vermilion border and Vermilion Tint fill.
- **Internal Padding:** 12px 14px for rows, 12px 16px 14px for composer body, 18px for host rail panels, 24px for modal cards.

### Inputs / Fields
- **Style:** 44px minimum height, Panel White fill, 1px Mist Line Strong border, 8px radius, 8px 10px padding; 0.875rem text with Slate Mute placeholders.
- **Focus:** Focus Teal border plus a 2px Focus Teal outline; no glow or transform.
- **Error:** Error Brick border when invalid; Error Brick helper text with an inline alert icon.
- **Numeric fields:** mono tabular values where the field is a limit or time value; preserves 0 as Never for expiry.

### Navigation
- **Top bar:** 64px with a resizable flex layout; HouseDrop mark and wordmark on the left, status pill and 44px icon-only theme toggle on the right. Below 640px the pill hides unless it carries live presence, and the header wraps rather than clips.
- **Host rail:** Invite and Room settings follow the board in DOM; on desktop they occupy the right column; on tablet and phone Invite becomes a compact grid, board follows, and settings closes the page.
- **Menu behavior:** no hamburger; all controls remain visible and keyboard reachable. The shortcuts dialog (`?`) is a real modal dialog with focus trapping and Esc close.

### Signature Components
#### Live Manifest Strip
A compact line in the room heading that reads `Live / Host / 2 in room / Board open` using live state color, separators and tabular counts. The same count feeds the top-bar presence pill and the invite device count, so one presence fact has one number everywhere. On narrow screens it wraps left-aligned; storage meter sits below it in the heading block.

#### Composer Panel
One pale-sage panel with a top tab strip, one visible body at a time, and no nested panel border. Files mode contains the DropZone and expiry select; Text or key mode contains the note field, textarea, counter, expiry select and Share button. The active tab is ink-filled; the panel body uses 12px 16px 14px padding. The keyboard shortcut `N` switches to Text or key and focuses the textarea; `U` returns to Files before opening the picker.

#### Board Row
A pale-sage 14px-radius row with a white 64px preview tile, title at 650 weight, mono metadata line, and a right-aligned icon action cluster. Pin, preview, hash, download and delete all have accessible names and 44px targets. The row supports selection mode without shifting layout: a 44px checkbox replaces the preview interaction, selected fill becomes Vermilion Tint, and the preview tile stays visible as a non-interactive thumb.

#### Preview Sheet
A white modal with overlay elevation, header title, mono metadata line, full-stage media area and a bottom transfer row showing the SHA-256 digest with a Copy action. Images, video, audio and PDFs are inline; PDFs keep SAMEORIGIN framing and a strict CSP. Default downloads remain the only action that increments the receipt.

#### Dialog and Toast
Dialogs are white 14px-radius cards on an overlay scrim, with 24px padding, 650-weight heading and a right-aligned action row. Toasts float at the bottom center on Petrol Ink (or Error Brick for errors), include an optional inline action, and never stack above a modal. Both fade/settle in 180ms.

#### Host Rail Cards
Invite and Room settings are pale-sage panels. The invite card pairs a QR frame with six tabular PIN cells, a full-width Change PIN button, a mono join URL and a device chip list with host role tags. Room settings houses the Drop Box checkbox, five one-row auto-delete presets and three stacked limit inputs; the usage line uses tabular numbers and the Save button spans the rail width.

## Do's and Don'ts

### Do:
- **Do** use the single tabbed composer for files and notes; only one composer body is visible at a time.
- **Do** use Routing Vermilion for live state, arrival stamps and selection state, and preserve at least one exact accent mark at rest on the board.
- **Do** keep Pale Sage as the surface of panels, rows, toolbar and host rail; use Panel White for controls and previews that must read as separate objects.
- **Do** render timestamps, sizes, counts, PIN cells, hashes, storage values and download receipts in tabular mono.
- **Do** keep the DOM order Invite, board, Room settings so keyboard focus follows the visible order on every breakpoint.
- **Do** keep all interactive targets at least 44px high and preserve the Focus Teal ring on keyboard focus.
- **Do** use flat 1px hairlines at rest and reserve the overlay shadow for dialogs and toasts.
- **Do** respect `prefers-reduced-motion` by collapsing stamp, dialog and toast motion to near-zero duration.

### Don't:
- **Don't** reintroduce tilted cards, hard offset shadows, dotted wallpaper, sticker badges, oversized playful headings or sun/cloud illustrations.
- **Don't** use routing vermilion as a decorative fill for large or non-semantic areas; live, selected and arrival states are its only jobs.
- **Don't** put gradients, glass, blur, noise or external image textures on surfaces.
- **Don't** shrink visible labels below 12px to make a layout fit; restructure or stack instead.
- **Don't** show a second panel-within-a-panel border for the Text or key composer; it is one panel with one tab body.
- **Don't** mix presence numbers: the top-bar pill, manifest strip and invite device count must all use the shared deduped device count.
- **Don't** let hover or focus depend on transform, rotation or layout shift; keep motion to color, border and small opacity/settle transitions.
- **Don't** ship a raster asset or external font request; typography is self-hosted and imagery is inline SVG plus the generated QR data URL.

## Public Landing Surface: The House Drop

The one-page public site at `docs/` is a **Persuade** surface that reuses the Parcel Room world rather than inventing a second look. It is editorial and poster-like where the app is compact: the same label-white ground, petrol ink, pale-sage surfaces and routing-vermilion signal, set at a larger display scale.

- **Composition:** 64px header, two-column hero with a live illustrative room, alternating label-white and pale-sage sections, a full-bleed petrol footprint section, and a label-white run section closing on a petrol footer.
- **Hero artifact:** The illustrative room is a white 14px-radius panel. A pale-sage handoff lane carries a phone icon, a parcel token and a host icon; a manifest list sits underneath. The parcel token travels once on first view and replays from the button. New sample rows use a `New` tag and a 430ms arrive settle: the accent tint fades into pale sage while the row settles into place.
- **Story sections:** The Why section uses a large pull quote and a ruled everyday-problem list; how-it-works is a three-column ruled sequence with meaningful 01/02/03 marks; the board section pairs the real app capture with a ruled definition list rather than an icon-card grid.
- **Footprint section:** Dark petrol ground with light text. Two horizontal bars draw to measured proportions with `transform: scaleX()` when the section enters view; facts and the link to the README method sit beside them. Bars are measured data, not decorative metrics.
- **Type & motion:** Public Sans Variable at clamp scales; mono for values, counts and terminal. Motion uses one shared `--ease-smooth` curve (`cubic-bezier(0.16, 1, 0.3, 1)`): the hero copy and room settle in with opacity and `translate3d`, the lane token travels with a transform while the lane line fills, sample rows settle, footprint bars draw with `scaleX`, and a scroll-driven header progress line appears where `animation-timeline: scroll()` is supported. Buttons and links ease colors and a 1px hover lift; active buttons settle by 1.5%. `prefers-reduced-motion` disables all of it.
- **Asset policy:** No raster imagery is used in the app; the landing surface has one provenance-recorded screenshot of the real app (`docs/assets/housedrop-room.png`), a provenance-recorded demo GIF (`docs/assets/housedrop-demo.gif`) used in the README and landing docs, plus the self-hosted font and its OFL text. There are no CDN requests, gradients, blur, tilt or decorative shadows.
- **Rules:** Use the DOM order Hero → Why → How it works → Board → Footprint → Run it → Footer. Keep visible text at 12px or larger and interactive targets at 44px. Do not add a second landing page; the GitHub Pages source is the single static `docs/` page. Keep copy plain and concrete: name the device, action and file; cut euphemisms and binary-contrast slogans.
