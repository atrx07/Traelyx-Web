# Third-party notices

Traelyx-Web bundles or redistributes the following third-party components.
Each retains its own licence; nothing here changes the licence of Traelyx's
own source code (Apache-2.0, see the main Traelyx repository).

## three.js r169

- Files: `assets/vendor/three/**`, and the `three` code inlined into
  `assets/js/app.bundle.js`
- Licence: MIT — Copyright © 2010-2024 three.js authors
- Source: https://github.com/mrdoob/three.js
- Included addons: `OrbitControls`, `EffectComposer`, `RenderPass`,
  `UnrealBloomPass`, `OutputPass` and their transitive dependencies
  (`Pass`, `ShaderPass`, `MaskPass`, `CopyShader`, `LuminosityHighPassShader`,
  `OutputShader`)

The MIT notice is preserved verbatim at the top of
`assets/vendor/three/build/three.module.js` and is kept inline in the
minified bundle by `build.mjs` (`legalComments: 'inline'`).

## Fonts (self-hosted, latin subset)

- **Space Grotesk** — SIL Open Font License 1.1 — © 2018 The Space Grotesk
  Project Authors (https://github.com/floriankarsten/space-grotesk)
- **Inter Tight** — SIL Open Font License 1.1 — © 2022 The Inter Project
  Authors (https://github.com/rsms/inter)
- **JetBrains Mono** — SIL Open Font License 1.1 — © 2020 The JetBrains Mono
  Project Authors (https://github.com/JetBrains/JetBrainsMono)

Files: `assets/vendor/fonts/*.woff2`, declared in `assets/css/fonts.css`.

## Build tooling (not redistributed)

- **esbuild** — MIT — used at build time only to produce `app.bundle.js`.

## Sample data

The drive shown on the page is a deterministic **synthetic fixture** generated
by `assets/js/drive.js` from a fixed route and physics-derived speed profile.
It contains no real user telemetry and no personal data.
