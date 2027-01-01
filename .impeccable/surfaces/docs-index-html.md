# Surface brief: HouseDrop public landing page

**Target:** `docs/index.html` (GitHub Pages, single page)
**Mode:** Persuade
**Action:** Visitor should understand the household file-sharing problem, feel that HouseDrop is a local-first alternative to cloud detours, and click through to the GitHub quick start.

## Direction contract

**THESIS:** The House Drop is an editorial mailroom poster for a home that wants one shared board for its files. It reuses the Parcel Room world from the app: paper-white stock, petrol ink, one routing-vermilion signal and mono data marks. It refuses generic SaaS hero-metric templates, euphemisms and the old sticker/scrapbook look.

**OWN-WORLD:** Label white `#F5F6F3`, petrol ink `#14262E`, pale sage `#E7EFEC`, routing vermilion `#B83B1F` for live, arrival and emphasis; white panels; mist hairlines; Public Sans Variable at editorial scale; mono for counts, sizes and timestamps. Flat borders; no gradients, no blur, no tilt, no icon-card grid.

**STORY:** The host understands the problem in the first sentence ("Share files across your Wi-Fi."), sees a working local handoff, recognizes their own phone-to-laptop transfer, learns the three steps, sees the real board and the smaller Rust runtime, then copies the quick-start command. The copy names concrete devices and files and avoids euphemisms.

**FIRST VIEWPORT:** A 64px header with the HouseDrop mark, wordmark, section links and a Get started button. Below, a two-column editorial hero: large headline and short explanation on the left, an illustrative live room on the right with phone-to-host route lane, manifest rows, a send-a-sample control and a live status. Primary action is Run it on your Wi-Fi; secondary action is See the board.

**FORM:** Single-page scroll narrative in the Persuade register. Sections in order: Hero → Why → How it works (three steps) → Board (real screenshot plus feature list) → Footprint (dark contrast section with measured bars and facts) → Run it (copyable terminal command) → Footer. No invented section numbers beyond the ordered how-it-works steps.

**MOTION:** One authored hero moment: a sample travels from the phone to the host along the lane, lands in the manifest and changes the live status. It uses a transform-based handoff, a filling lane line and a 430ms arrival settle on the shared `--ease-smooth` curve. It runs once on first view and can be replayed with the button. Footprint bars draw with `transform: scaleX()` when the dark section enters the viewport. A scroll-driven header progress line appears where supported. Buttons and links ease color and a 1px hover lift; active buttons settle by 1.5%. The copy button confirms with Copied. Everything respects `prefers-reduced-motion` and never moves layout or loops ambiently.

**ORIGIN/PROVENANCE:**
- App screenshot: `docs/assets/housedrop-room.png`, copied unretouched from `.100x/shots/parcel-final4/desktop-1440x900-1x__board.png`; see `docs/assets/housedrop-room.provenance.txt`.
- Demo GIF: `docs/assets/housedrop-demo.gif`, recorded from the local app; see `docs/assets/housedrop-demo.provenance.txt`.
- Font: Public Sans Variable from `@fontsource-variable/public-sans`; OFL text at `docs/assets/public-sans-OFL.txt`.
- No external image or network request; all assets are local to `docs/assets/`.

**FACTS TO KEEP TRUTHFUL:** HouseDrop is local-only, has no accounts or app install, needs Node 22+ and Rust/openssl on the host, and is for a trusted home Wi-Fi. Footprint values come from the README measurements: earlier Node idle RSS 79.7–81.7 MiB and physical 37.6 MiB; current Rust idle RSS 10.0–12.6 MiB and physical 3.4–4.1 MiB; 5.82 MiB release binary; 383.7 KiB current frontend build. Do not claim encryption at rest or internet exposure support.

**REFUSALS:** No gradient text, no glow, no blur, no tilting cards, no hard offset shadows, no generic three-feature icon cards, no stock illustration, no fake stats, no animated background loop, no hover-only content, no text below 12px, no tap targets below 44px, no horizontal scroll.
