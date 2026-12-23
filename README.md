# Traelyx — landing page

A premium, interactive 3D landing page for [Traelyx](https://github.com/atrx07/Traelyx),
the open-source, local-first driving telemetry platform.

No framework, no build step required. Three.js is vendored locally and fonts are
self-hosted, so the page works completely offline.

## Run it

```bash
# any static server works
python -m http.server 8787
# → http://localhost:8787
```

Or just **double-click `index.html`** — a pre-built bundle is loaded automatically
when the page is opened from disk (ES modules are blocked by CORS on `file://`).

## Structure

```
index.html                  all markup + sections
build.mjs                   esbuild bundle for the file:// fallback
package.json                scripts + esbuild devDependency
assets/
  css/
    fonts.css               self-hosted font-faces (OFL)
    base.css                design tokens, layout, components, responsive
  js/
    drive.js                deterministic synthetic drive generator (pure, no three.js)
    scene-bg.js             background point-cloud terrain (three.js, custom GLSL)
    scene-replay.js         the 3D replay: route tube, event beacons, orbit controls
    main.js                 controller: HUD, charts, radar, toggles, scroll sync
    app.bundle.js           built artifact (npm run build) — do not edit by hand
  vendor/
    three/                  three.js r169 + OrbitControls, postprocessing, shaders
    fonts/                  Space Grotesk, Inter Tight, JetBrains Mono (woff2, latin)
```

## What's in the page

| Section | Interaction |
|---|---|
| Hero | live sample HUD that plays a slow lap; background terrain drifts with scroll |
| 01 Local-first | “network on / airplane mode” switch — the on-device column never changes |
| 02 Pipeline | scroll-driven stepper through the six stages, sticky panel + progress rail |
| 03 Replay | **3D route** you can drag to orbit, scrub, play at 0.5×/1×/2×, with synced speed + g-load charts, event beacons, event popups and three commentary tones |
| 04 Drive DNA | radar chart + history slider: below 5 trips every dimension says *insufficient data* rather than inventing a score |
| 05 Integrity | clickable Verified / Questionable / Unranked states; GNSS confidence ribbon |
| 06 Guardian | toggle pairing → permissions revoke, an audit journal entry is added |
| 07 Source | repo card, stack chips, honest release status |

Accessibility: skip link, focus-visible rings, `aria-pressed` on segmented controls,
`role="switch"` on toggles, `prefers-reduced-motion` honoured (behaviour is explicit,
not removed), and a no-boot fallback so copy is never left hidden if scripts fail.

## Editing

- Copy and layout live in `index.html`; tokens (`--blue`, `--ink-900`, …) in `base.css`
  match the Android app's `TraelyxPalette` so the page and the product agree.
- The sample drive is **synthetic** — `drive.js` derives curvature from a fixed route,
  builds a speed profile from lateral/acceleration limits, and derives events from
  thresholds. Nothing is randomised at runtime; every reload shows the same lap.
- The charts and HUD read from that same `drive` object, so a change to `drive.js`
  propagates everywhere at once.

After editing anything in `assets/js/`, rebuild the file:// fallback:

```bash
npm install      # once — installs esbuild (the only devDependency)
npm run build    # bundles assets/js/* → assets/js/app.bundle.js
```

`build.mjs` uses esbuild's JS API (no `npx`, no shell), so it behaves the same
from a terminal, an IDE task, or a Python subprocess.
