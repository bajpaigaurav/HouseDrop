# Impeccable finish review packet — public landing page

## User request

The app UI is good. Now build one GitHub Pages website explaining what HouseDrop does, with animations and a single-page site. It has to sell the product, feel unique and standout, push the repo, make it public, create a detailed README covering how the earlier build and server footprint was larger and how it is reduced now. The idea should show it solves a real problem and make people aware of it.

## Deliverable and evidence

- Surface: public single-page Persuade site at `https://bajpaigaurav.github.io/HouseDrop/`
- Source: `/Users/gaurav/Desktop/code/localShare/docs/index.html`, `docs/styles.css`, `docs/main.js`, `docs/assets/`
- Live repo: `https://github.com/bajpaigaurav/HouseDrop` — PUBLIC, default branch `main`, homepage set, GitHub Pages source `main /docs`, status `built`.
- Required captures (full page):
  - `.impeccable/review/landing-desktop.png` — 1440x4909, 1440 CSS width (after reviewer fixes)
  - `.impeccable/review/landing-mobile.png` — 390x6563, 390 CSS width (after reviewer fixes)
- Product truth: `PRODUCT.md`
- Design system: `DESIGN.md` (including `## Public Landing Surface: The House Drop`) and `.impeccable/design.json`
- Landing surface brief: `.impeccable/surfaces/docs-index-html.md`
- README: `README.md` (live-site section, real problem section, detailed `## Footprint: Node vs Rust` with runtime/build tables and measurement method)
- Supporting proof:
  - `.100x/shots/landing-final/matrix.md` — 3 viewports, 6 states, 1,306 elements, full-page, 0 broken / 0 weak / 0 info
  - `.100x/shots/landing-all-rotate-proof2/matrix.md` — 15 viewports, 45 states, 9,804 elements, 0 broken / 0 weak / 0 info, all-rotate with resize
  - `.100x/shots/pages-live/matrix.md` — live Pages URL, 3 viewports, 6 states, full-page, 0 broken / 0 weak / 0 info
  - `.100x/shots/landing-final/texts.txt` and live texts — copy lint: slop 0/1k, clarity 0/1k, 857 words, 167 sentences
  - Live interaction proof on `https://bajpaigaurav.github.io/HouseDrop/`: screenshot loaded (1440x900 natural), auto sample landed, `Send a sample` added `front-door-code`, count changed 4 to 5, status updated, copy button showed `Copied`; no horizontal overflow.
- Detector: `impeccable detect docs --json` has no errors; warnings are cramped-padding x2, tight-leading x1 (display headings), plus 9 design-system-font-size advisories; color advisories are clean after documenting landing tokens.
- Asset provenance: `docs/assets/housedrop-room.png` is the unretouched real app board capture from `.100x/shots/parcel-final4/desktop-1440x900-1x__board.png`; provenance file says so. Font `Public Sans Variable` is self-hosted with OFL license. No CDN requests, no external images, no gradients/blur/tilt.

## Direction contract (from surface brief)

**Mode:** Persuade. **Direction:** The House Drop — editorial mailroom poster reusing the Parcel Room world.

**THESIS:** A calm, local-first front door for a household's files. It gives the visitor a sharp problem statement, one working local handoff, and a clear path to the GitHub quick start, without generic SaaS hero metrics or the old sticker/scrapbook look.

**OWN-WORLD:** Label white `#F5F6F3`, petrol ink `#14262E`, pale sage `#E7EFEC`, routing vermilion `#B83B1F` for live/arrival/emphasis, white panels, mist hairlines, Public Sans Variable at editorial scale, tabular mono for counts, sizes and timestamps. Flat 1px hairlines; no gradients, blur, tilt, icon-card grid or hard shadows.

**STORY:** Send it across the room, not across the world. The visitor recognizes the phone-to-laptop detour, sees the local room work, learns three moves, sees the real board screenshot, understands the smaller Rust runtime, and copies the quick start.

**FIRST VIEWPORT:** 64px header with mark, wordmark, section links and Run it. Two-column hero: large headline and plain explanation on the left; illustrative live room on the right with phone-to-host lane, sample manifest, Send a sample button and status.

**FORM:** Single-page scroll: Hero → The gap → How it works (three ordered steps) → The board (real screenshot + ruled feature list) → Footprint (dark petrol section with measured bars and facts) → Run it (copyable terminal) → Footer. Motion: one authored hero handoff (auto once, replayable), footprint bars draw on entering view, copy confirmation; `prefers-reduced-motion` disables motion. No ambient looping animation.

 **FACTS:** Local-only, no app/account/cloud; host needs Node 22+ and Rust/openssl; trusted home Wi-Fi only. Footer/site claims stay within README footprint numbers and provenance.

## Reviewer round 1 fixes applied

1. Replay exhaustion is guarded in `docs/main.js`: before appending past the fourth sample, old `[data-sample]` rows are removed and `sampleCursor` resets to zero. Seven sequential sends cycled cleanly; the button re-enables and status/count stay correct.
2. `.manifest-list` has a fixed 228px height with four seed rows; appended samples scroll inside the list. Browser measurement before/after replay: hero-room height 584px, hero-room top 161px and Send button top 642px all stayed unchanged.
3. Copy handler captures `originalCopyLabel` once and clears the prior reset timer on every click. Double-click test: mid-label `Copied`, then `Copy` after the timeout.
4. Final reviewer verdict: **ship**, no material fixes.

## Reviewer role

Act as `impeccable-finish-reviewer`: fresh eyes, no edits, no browser/server. Read `/Users/gaurav/.agents/skills/impeccable/reference/degraded/finish-reviewer.md`, the packet, the two current captures (use image reads), `PRODUCT.md`, `DESIGN.md` landing section, surface brief, craft floor, README, and sample `docs/index.html`, `docs/styles.css`, `docs/main.js`. Audit persistence, fidelity to the contract for this Persuade surface, ceiling, material fixes, and keep. Return only the disposition line (`disposition: recapture|rebuild|fix|ship`) followed by exactly five sections: persistence, fidelity, ceiling, material_fixes, keep. Be concise; list only material issues. Do not repeat app-review findings; this review is for the public landing surface only.
