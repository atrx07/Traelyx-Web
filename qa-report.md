# Traelyx landing — visual QA & interaction review

**Target:** http://localhost:8787/ (served from `C:\Users\atrx07\atrx\Traelyx-Web`, commit `d5681d2`)
**Method:** headless Chrome 158 at 1440×900, 1024×768, 768×1024, 390×844, 1920×1080; DOM/computed-style probes, IntersectionObserver instrumentation, click/keyboard passes, console-error hook on every load.
**Console errors across all runs:** 0 (no uncaught errors, no failed requests, no missing fonts/assets).

Screenshots: `qa-screens/` (desktop + mobile sections, `bug-heading-*.png`, `bug-clip-reveal.png`, `mobile-menu.png`, `404.png`).

---

## STATUS — fixes landed

All P0/P1 items and the P2 polish list were implemented and verified. Every check below is re-measured on a fresh load at 1440 / 1024 / 768 / 390 / 1920.

| # | Item | Fix | Verified |
|---|---|---|---|
| 1 | 16 hidden headings | replaced the IntersectionObserver reveal trigger with a rect check (`main.js`) — a clipped element reports `intersectionRatio 0` forever, so the observer could never fire | 0 hidden headings at all 5 viewports, all 43 `.reveal` fire |
| 2 | Mobile HUD cut by fold | tightened the hero stack under 720px (and a height-based rule for landscape laptops) | HUD bottom 828 < 844 at 390×844; 745 < 768 at 1024×768 |
| 3 | Mobile menu pushed content down | `.nav__links` is now a fixed overlay sheet + scrim, Escape closes, focus returns to the burger | header stays 73px, hero top stays 0, scrim works |
| 4 | Two WebGL loops always running | `#gl-bg` pauses past 2× hero height + on tab hide; hero stage pauses on tab hide and draws a single frame under reduced motion; HUD loop pauses when hidden | bg `sweep` frozen after scroll, `calls` stays 1 |
| 5 | Hero CTA gated on reveal | same root cause as #1; now fires at load | CTAs visible at first paint |
| 6 | Replay controls below fold | transport bar overlaid on the stage bottom, stage 522→520px max, replay header spacing tightened, ribbon legend row added | controls bottom 810 < 900 at 1440×900; 775 < 844 at 390×844 |
| 7 | Heading hierarchy | #1 | — |
| 8 | Glow quad rectilinear edge | `exp(-d²·3.2)` × `smoothstep(1.0, 0.72, d)` — falloff reaches 0 inside the quad | no edge visible on visual inspection |
| 9 | 404 dead end | added brand mark, focus rings, two-button action row | brand + 2 actions render |
| 10 | `🐴` in `document.title` | harness artifact, not the site | `curl` returns the clean title |
| 11 | Particles behind body copy | `.section::before` radial scrim darkens the content band | copy sits on clean dark at DNA/Guardian |
| 12 | Touch targets < 44px | 44px minimums under `(pointer: coarse), (max-width: 720px)` | 0 targets under 44px at 390px |
| 13 | Mobile header crowding | brand tag hidden under 420px | header fits, burger 44px |
| 14 | Native scrollbar | `scrollbar-width: thin` + webkit pseudo-elements | styled |
| 15 | Missing ARIA on charts | `role="img"` + `aria-label` on both chart canvases | present |
| 16 | Reduced motion ran 60fps | hero draws one settled frame, loop exits | `heroStage` truthy, one draw |
| 17 | DNA tick labels lied about scale | ticks positioned at `value/60` | 0/8.33/20/80/100% |
| 18 | "synthetic fixture" wording | "demo drive · sample data" | — |
| — | Contrast | `--text-3` #75818f → #7e8b9a | muted tier 4.87 → 5.57:1 |

## Additions landed

- **Hero strands driven by the real lap** — `drive.js` speed normalised and passed into `createHeroStage`; `aSpeed` now samples the lap so the fold's colour ramp is the drive, with a per-strand phase offset so it doesn't read as one flat band.
- **Hero HUD scrubs with scroll** — the readout reads `sampleAtTime(0.18 + heroScroll*0.62)`, so scrolling the fold walks the lap (verified: speed 60→54→56→69→90→84→77 across 0→900px).
- **Section rail → route mini-map** — the dot column is now the demo route drawn as a vertical SVG polyline with a progress stroke and a marker that slides along the lap with page scroll; stops remain clickable section links.
- **Tappable scrubber ticks** — 2px ticks got a 24px invisible hit box; clicking one seeks the replay (verified: click → scrub value 0.49).
- **Double-click reset** on the replay stage returns to the hero framing.
- **Ribbon legend row** — speed / lateral load / low confidence, matching what the 3D actually encodes.
- **Pointer layer toned down** — card tilt 6° → 0.6°, magnetic CTAs 0.18/0.22 → 0.08/0.10.
- **Perf** — DPR caps 1.8 → 1.5 desktop / 1.25 coarse on all three scenes; bloom composer skipped entirely on coarse pointers (compensated with `uGain`/`uAlpha` so the ribbon stays legible); background field 46k → 22.4k points.

### Remaining / not done
- Real touch hardware and Safari/Firefox were not tested (Chrome 158 only, emulated 390×844).
- The deployed Cloudflare build and the `file://` fallback bundle were not exercised — `npm run build` was run after every JS change so `app.bundle.js` is current.
- No CSS/JS unit tests exist in the repo; verification was browser-driven.

---

## Original findings (for reference)

## P0 — Blocking

### 1. Every section heading on the page is invisible
All 16 `.kicker` + `.h2` elements are `opacity: 0` at every viewport (1440, 1024, 768, 390, 1920) — the page has **no visible section headings at all**: "Local-first isn't a setting. It's the architecture.", "From sensor to sentence…", "One time axis…", "A fingerprint, not a verdict.", "Before it ranks…", "Safety that asks first…", "Read it. Build it. Break it." — none of them render.

Root cause is a feedback loop in `assets/css/base.css:284` + `assets/js/main.js:91-103`:

```css
.js .reveal--clip { clip-path: inset(0 0 100% 0); }   /* 0 height visible area */
```

The shared `IntersectionObserver` uses `{ threshold: 0.12 }`. `clip-path: inset(0 0 100%)` clips the element to zero area, and per spec the intersection rectangle is clipped by the target's clip-path — so `intersectionRatio` is **always 0** and the threshold is never crossed. The class `is-in` is never added, so `clip-path` never lifts.

Measured proof on `#principles .h2`:

| state | intersectionRatio |
|---|---|
| with `clip-path: inset(0 0 100%)` | **0** |
| with `clip-path: none` | **1** |

So the reveal is a deadlock: the only thing that can make it visible is the thing that can't fire while it's invisible.

Fix (either works):
- Trigger on `threshold: 0` + `rootMargin` (or `isIntersecting`) instead of a ratio threshold, since clipping zeroes the ratio; **and/or**
- Don't clip the observed element: wrap the text in an inner `<span>` that carries the clip, observe the outer box.

Also set `rootMargin` so above-the-fold headings fire immediately — the hero `.kicker` at `top: 125` is in the first viewport and still hidden.

### 2. Mobile: the hero HUD is cut off by the fold
At 390×844 the `.hero-hud` card sits at `top: 776 → bottom: 942` against `vh 844` — the metric values (`SPEED 65`, `LONG. G`, `LAT. G`, `CONF.`) are sliced mid-glyph by the bottom edge. Only the label row is readable. `mobile-hero.png`.

Cause: `.hero` is `padding-top: 120px` on ≤720px (`base.css:885`) with the HUD dropped into flow at `max-width: 1280px` (`base.css:850-856`), so the fold lands in the middle of the card.

Fix: reduce hero top padding on mobile, or cap `.hero-hud` height / drop the sparkline at ≤720px so the whole card lands above 844.

---

## P1 — High

### 3. Mobile menu is an inline expansion, not an overlay
`#nav.is-open` grows the fixed header from 67px to 462px and pushes the hero content down instead of covering it (`navH: 462`). No scrim, no focus trap, and the burger's `X` ends up below the CTA row instead of in the header line (`mobile-menu.png`). Tapping outside doesn't close it either. `base.css:862-869`.

Fix: make `.nav.is-open .nav__links` a `position: fixed; inset: 67px 0 0` sheet with its own background + scrim, or at minimum `position: absolute; top: 100%` over the hero. Move the burger before `.nav__cta` in DOM or absolutely position it so the X stays in the top bar.

### 4. Two competing WebGL loops run while scrolled away
6 canvases exist: `#gl-bg`, `#gl-hero`, `#gl-replay`, `#hud-spark`, `#chart-speed`, `#chart-g`. The background field (`scene-bg.js:178`) and hero stage (`scene-hero.js:471`) both observe their own canvas and stop when *their* canvas leaves the viewport — but `#gl-bg` is `position: fixed` and always intersecting, so it never stops. Hero + background both run full bloom/composer every frame through the whole 10,600px page. The 2D HUD sparkline loop (`main.js:252`) also never pauses.

Fix: pause `#gl-bg` and the hero HUD rAF when `document.visibilityState === 'hidden'` (there's already an IO on the hero, but it never fires `false` for the fixed bg). Also drop `powerPreference: 'high-performance'` on the hero to `'default'` for battery.

### 5. Hero CTA text is unreadable while the hero copy is off-screen — reveal is opacity-gated on a transition that never runs for `.hero__actions`
`.hero__actions` has class `reveal` with no `reveal--*` variant (`pickVariant` doesn't match it in `main.js:77-88`), so it inherits only the base `.js .reveal { opacity: 0; transform: translateY(22px) }` and relies on `is-in`. In the mobile run the buttons were `opacity: 1` only after the earlier scroll pass; on a fresh load at 390px they start at `opacity: 0` until the IO fires. Confirm by the same IO fix as #1 (threshold 0). Not a second bug — same root cause, worth noting it hits the primary CTA.

### 6. Replay section: controls, charts and stage are all below the fold at 1440×900 and 390×844
`#replay` is 1356px tall; its `.replay__stage` is 522px on desktop, 340–480px on mobile (`base.css:881`). In the section screenshot only the top half of the 3D stage is visible — play/pause, scrubber, speed ×0.5/1/2, tone selector and both charts sit off-screen. On 390px the stage is cut at the fold and the event pins (~4px diamonds) are far below the 44px touch minimum.

Fix: shrink `.replay__stage` to `clamp(280px, 40vh, 420px)` and put the transport bar + scrubber above the stage (or pin them to the stage bottom), so the primary interaction is visible on first paint.

### 7. Heading hierarchy breaks when headings are hidden
`h2` count = 7, `h2` visible = 0. Screen readers get the structure (opacity doesn't remove from the a11y tree), but sighted users get paragraphs with no title — and any automated contrast/heading audit will flag 16 elements with 0 opacity. Same root cause as #1.

---

## P2 — Medium

### 8. Hero DNA center: faint square glow boundary
The `.glow` plane (`scene-hero.js:249`) is a 9×9 `PlaneGeometry` with `exp(-d*d*3.0) - 0.05` clamped at 0 — the `- 0.05` floor leaves a hard cut where `g` hits zero at `d ≈ 1`, which lands *inside* the quad, so the falloff has a visible rectilinear edge instead of reaching black before the plane border. Subtle at 1×, obvious on an OLED/high-contrast display (`hero-desktop.png` crop, right edge of the knot).

Fix: `float g = max(exp(-d*d*4.0) - 0.02, 0.0); g *= smoothstep(1.0, 0.6, d);` — multiply by an edge fade so alpha is guaranteed 0 at the quad boundary.

### 9. 404 page doesn't use the site shell
`python -m http.server` serves Python's own `Error response / Error code: 404` (expected locally), but the real `404.html` is a hand-written dark card with no nav, no logo, no link back to the top section — it's a dead end visually (`404.png` is the local server's page; the deployed one is `404.html`). Add the brand mark + "Back to the top" CTA to match `index.html`.

### 10. Title is "Traelyx — driving telemetry that shows its work" in source, but `document.title` reads `🐴 Traelyx — …` in the browser
`curl` and `fetch('/index.html')` both return the clean `<title>`; only `document.title` has the horse prefix. That's the headless harness injecting it, **not the site** — flagging so nobody chases it. No action.

### 11. Background field competes with body copy
In `guardian`, `source`, `integrity` screenshots the particle wave passes directly behind paragraphs (`principles`, `guardian` worst). Contrast measured on flat bg is fine (body `rgb(165,175,186)` on `#0b0e12` = 8.7:1, muted `rgb(117,129,143)` = 4.87:1), but the bright dots behind text break the local contrast.

Fix: add a `radial-gradient` scrim behind `.section` content columns, or raise the existing veil opacity, or lower `uAmp` for text-heavy sections (mood 2 already does `0.65` — go lower, ~0.4, and add a center-out alpha falloff in the field shader so points thin out behind the copy column).

### 12. Touch targets under 44px on mobile
Burger is 20×40 (hit box is the button, visually 20px wide), replay buttons 32–40px wide and 31px tall (`1×`/`2×`), restart 34×34, tone buttons 40×31, guardian switches 46×22. All are under the 44×44 recommendation.

Fix: `min-width: 44px; min-height: 44px` on `.iconbtn`, `.seg button`, `.switch`, and widen the burger hit area (`padding: 0 10px`).

### 13. Mobile header crowding
At 390px the brand (181px) + CTA (125px) + burger (20px) fill the row to within ~10px of the edge; the burger visually collides with the right edge and the badge's ring overlaps "M8" (`mobile-principles.png` shows the version pill clipped by a ring). Reduce brand tag or hide `.brand__tag` under 400px.

---

## P3 — Low / polish

### 14. Scrollbar is unstyled
Native scrollbar on all platforms clashes with the custom `.section-rail` on the right edge. `scrollbar-width: thin; scrollbar-color: rgba(165,175,186,.25) transparent` + `::-webkit-scrollbar` would match.

### 15. No `aria-label` on the replay stage / canvas
`#gl-replay` has no accessible name; the chart canvases have no `role="img"` + `aria-label`. A screen-reader user gets the HUD numbers but not the chart semantics.

### 16. Reduced motion is handled well — but not for the hero intro
`prefers-reduced-motion` sets `intro = 1` and skips pointer/tilt (good), yet the bloom/composer still renders every frame and the background still sweeps. Under reduced motion, render the hero once and stop the loop (`scene-hero.js:486-496` — cancel rAF after first `composer.render()`).

### 17. `#dna` slider tick labels are non-linear but evenly spaced
`0, 5, 12, 48, 60` sit at equal pixel intervals, so "5" and "12" (7 trips apart) are as far apart as "12" and "48" (36 apart). The thumb position tracks the value linearly, so the tick labels lie about the scale. Either position ticks at `left: value/60 * 100%` or make the labels non-positional.

### 18. Hero HUD "synthetic fixture" wording
`SAMPLE DRIVE · SYNTHETIC FIXTURE` reads like debug chrome to a first-time visitor. It's honest (README says so), but it undercuts the "real product" feel on the fold. Consider `DEMO DRIVE` and move the "synthetic" disclosure into the section copy.

---

## What works (verified)

- Toggle `Network on → Airplane mode` flips `aria-checked`, swaps all 5 `available` chips to `needs network`, updates the note — and the ON DEVICE column never changes. ✔
- Replay: play/pause flips `aria-label`, restart resets, speed segmented control toggles `.on` + `aria-pressed`, tone selector works, scrubber is a real `<input type=range>`. ✔
- Drive DNA slider: at 0 all five dimensions show `INSUFFICIENT DATA` + tick marks instead of a fabricated score, center reads `0 / UNAVAILABLE`; at 48 it shows `48 / COMPLETE`. ✔
- Integrity states: `aria-pressed` moves correctly, Verified is the default on-state. ✔
- Guardian: toggling pairing flips `PAIRED → REVOKED`, all permissions → OFF, and appends `10:01:23 pairing revoked · both sides notified` to the journal. ✔
- Keyboard: skip link is first tab stop, every nav link gets the 2px blue focus ring, no focus traps. ✔
- No horizontal overflow at 390 / 768 / 1024 / 1440 / 1920. ✔
- 0 console errors on every load and after every interaction. ✔
- Reduced-motion: headings become visible (0 hidden) because the CSS override in `base.css:294` sets `clip-path: none`. ✔

---

## Interactive-3D designer POV: proposals

Ordered by impact per hour of work.

### A. Make the hero 3D the product, not wallpaper
Right now the fold is a beautiful point-cloud tunnel that could belong to any SaaS. It says nothing about *driving telemetry*. Three changes:

1. **Drive the strands from the same `drive` object as the replay.** `drive.js` already produces 1200 samples of speed / lateral G / confidence. Map `aSpeed` and `aT` to the actual sample stream (or a 200-point downsample) so the fold's colour ramp literally is the lap. Then "Watch a drive ↓" becomes a promise the fold already keeps — and the wave crests correspond to the real braking/cornering events.
2. **One geometry language across hero and replay.** The hero's concentric DNA arcs and the replay's route ribbon are the same visual family; make the hero's DNA rings *unfurl into* the replay's ribbon on scroll (morph via shader `mix` on scroll progress), so the transition from fold → section 03 reads as one continuous camera move rather than two separate widgets.
3. **Kill the glow quad (issue 8) and replace the stardust with the real route's map.** A faint 3D polyline of the demo route behind the strands, drawn at low opacity, gives the fold specificity.

### B. Fix the scroll-reveal deadlock, then make reveals physical
Issue #1 is a one-line fix (`threshold: 0` or `isIntersecting`), but the current reveal vocabulary is four variants of "fade/clip/rise" — which is what every template does. With a 3D stage behind it, reveals should feel like they come from the scene:

- Headings: `clip-path` wipe **from the baseline up**, timed to the DNA ring head sweep (the ring head is already an animated angle — reuse it as the reveal clock).
- Cards: replace the 6° pointer tilt (`main.js:168-186`) with a **0.6° max** tilt + a specular sheen that follows the cursor (`--mx/--my` are already set, just feed them to a `linear-gradient` overlay). 6° on a 600px card is a 60px vertical shear — it reads as broken perspective, not depth.
- Magnetic CTAs (`main.js:230`): `m*.18 / m*.22` is ~10px on a 60px button. Reduce to `.08/.10` and add a spring return (critically damped), so the button feels weighted instead of jelly.

### C. Replay is the best thing on the page — and it's buried
- **Hoist the transport into the stage**: play/pause + scrubber overlaid on the bottom of the canvas (like a video player), with the charts docked directly under it. The current layout puts the 3D stage first and the controls 600px below it.
- **Make the route ribbon readable at a glance**: add a subtle speed-colour legend (blue→green→amber) inline with the HUD, since the ribbon encodes speed in colour and lateral load in thickness and nothing on screen explains that.
- **Camera**: the idle orbit after 3.8s is good, but there's no way to get back to the hero framing. Add a double-click-to-reset (and a small `⟲` affordance) so the user isn't lost after orbiting.
- **Scrubber events**: the ticks (`main.js:522`) are `title=`-only; on touch they're invisible. Make them tappable 24px targets that seek — the 3D scene already has fat hit spheres for beacons; mirror that in the timeline.

### D. Section rail → mini-map of the lap
The right-hand dot rail is generic. Since the whole page is one drive, replace the dots with a **vertical route scrubber**: the demo route drawn as a thin vertical polyline, with a marker that slides along it as you scroll. Same `drive.js` data, zero new assets, and it ties every section to a position on the lap. Hover shows the section label (already implemented).

### E. Performance budget
- Two full-screen WebGL contexts + one bloom composer on a landing page is heavy. Cap `devicePixelRatio` at 1.5 (currently 1.8 hero / 1.75 bg / 2 charts), and drop the hero composer entirely on `pointer: coarse` — render direct, no bloom, and compensate with slightly brighter stroke alpha. Mobile GPUs will thank you.
- Pause `#gl-bg` when `visibilityState !== 'visible'` and when `scrollY > heroHeight * 2` (it's pure wallpaper by then).
- The background field is 46,000 points (`COLS 230 × ROWS 200`); halving to `160 × 140` is visually indistinguishable under the veil and halves the vertex cost.

### F. Small, high-taste fixes
- **Hero HUD**: replace the static sparkline with the *actual* speed trace at the current scroll-dolly position, so scrolling the hero scrubs the HUD — a 10-line change that makes the fold feel alive.
- **Number formatting**: `+2.4 m/s²` in the HUD vs `+0.0` in the replay — pick one precision and sign convention.
- **Cursor**: `cursor: crosshair` on the replay stage and `grab/grabbing` while orbiting (OrbitControls sets `cursor` only if you let it — currently default arrow).
- **Scroll hint**: the bottom-center scroll pill is a generic mouse glyph; replace with a 3-line "01 / 07" section counter that matches the rail.

---

## Testing notes

- Not tested: real touch hardware (all mobile passes were emulated 390×844), Safari/Firefox (Chrome 158 only), the deployed Cloudflare build (`traelyx.pages.dev`), and the `file://` fallback bundle.
- The headless harness intermittently times out on `Runtime.evaluate` after ~60s of continuous 3D rendering — if a probe returns `_IPCResponseTimeout`, reload before retrying; the page itself never threw.
- `qa-screens/` is untracked; delete or add to `.gitignore` as you prefer.
