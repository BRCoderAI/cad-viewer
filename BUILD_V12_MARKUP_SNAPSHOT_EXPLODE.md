# CAD Viewer — V12 build report (markup, snapshot, exploded view, demo device)

Date: 2026-11-30. Status: **built and verified** — new V12 suite 35/35,
existing suites re-run after the change (see §Test results). Nothing
published or deployed; no GitHub push. Local build only.

## What was ported

Balaji's call (2026-11-30): port the MCAD–ECAD viewer's interactions
into cad-viewer instead of publishing the standalone demo viewer
separately. Source: `~/workspace/mcad-ecad-viewer/` (viewer.js DIM
constants + feature behaviour). That folder is untouched. Nothing was
copy-pasted: the classic-script (three r128 global) code was rebuilt
as TypeScript modules on cad-viewer's Vite + three r180 architecture.

## Files added / changed

| File | What |
|---|---|
| `src/demoDevice.ts` (new) | Demo device builder + the 6 cross-checks, computed from the `DIM` constants (board 80×50×1.6, holes Ø3.2 at ±35/±20, cavity 84×54, enclosure 88×58, standoffs Ø6, USB-C 9×3.2, cutout 11×4.5, keep-out 5 mm). Geometry is primitives (PCB, enclosure with a real USB-C cutout in the east wall, standoffs, copper layers, components with designator sprites), Y-up, 1 unit = 1 mm — the same convention as the rest of the viewer. Returns a `LoadedModel` plus groups, layer groups, enclosure material, highlight frames, clickables, checks. |
| `src/explode.ts` (new) | `Exploder`: demo device = lid +35 mm, PCB +18 mm (the source stages); any other model = every part moves outward from the assembly centroid, 35% of the longest side at full explode (parts at the centroid move straight up). Labelled stages via `explodeStage()`. |
| `src/markup.ts` (new) | `Markup`: numbered pin sprites + dots in the 3D scene (so they orbit with the model and render into snapshots), freehand strokes on a 2D overlay canvas, list rendering (Jump / Edit / Delete), localStorage persistence keyed by model (`cad-viewer-markup-v1`, one entry per model key), JSON export/import. Pin/dot size scales with the model (`maxDim/50`, clamped 0.4–4). |
| `src/main.ts` | Renderer `preserveDrawingBuffer: true` + synchronous re-render before capture (snapshot can never be blank); Snapshot button; Demo device button + `loadDemoDevice()`; Explode slider/stage/button; Markup panel wiring (pin/draw modes, highlight, clear, export/import); plain-click part selection (`pickMesh`); demo panel (cross-check table, layer toggles, enclosure show/hide, opacity, X-ray); `__viewer` hook extended (`demo`, `markup`, `explode` incl. `maxOffsetMm`, `snapshot()`, `loadDemo()`, `setExplode()`, `markupAddPin/Export/Import()`, `pickPartAt()`). |
| `index.html` | Toolbar: Snapshot + Demo device buttons. Sidebar: Exploded view panel, Markup panel, Demo device panel (hidden until the demo loads). Viewport: `<canvas id="draw-layer">` overlay. Empty state: "Load the demo device" button. |
| `src/style.css` | Markup list, demo check table (PASS green / FAIL red), draw-layer overlay (pointer-events only in draw mode), verdict badge. |
| `tests/verify-v12-markup-snapshot-explode.mjs` (new) | 35 headless checks (see below). |
| `README.md` | Snapshot / Markup / Exploded view / Demo device sections. |
| `src/main.ts` (bug fix found by this work) | **three.js raycasts ignore `visible`.** A hidden lid, layer, or part stayed clickable — the V12 test caught the lid being picked while hidden. Picking (`pickMeasurePoint`, `pickMesh`, and the section parity test in `isPointInsideSolid`) now filters hits through `isShown()`, which walks the ancestor chain. This also fixes measure clicks on hidden parts, which predates V12. |

## Behaviour notes (honest limits)

- Pins are world-space points on the model as loaded. Exploding the
  model, sectioning it, or loading a different model does not move
  the pins with the parts. Stored markup is keyed by model
  (file name + bbox size; `demo-device` for the sample), so pins are
  only restored on the model they were drawn on.
- The snapshot PNG contains the WebGL frame (model, section cut +
  caps, measure lines, pins, exploded state) plus the freehand
  overlay composited on top. The HTML measure label is DOM, not
  canvas, so it is not in the PNG — the 3D measure line is.
- Demo device bbox is 88 × 15.8 × 58 mm: the hidden highlight frames
  (which stick 0.3 mm above the lid) and the silk label sprites are
  excluded from the bbox, so the file panel shows the real enclosure
  size.
- The demo device is built from primitives, not a loaded file. Real
  KiCad import (`.kicad_pcb`) is still out of scope — export Gerber +
  drill from KiCad and open those instead (the ECAD path already
  supports that).
- Single-part models and 2D ECAD boards have nothing to explode: the
  explode controls disable for them.
- Selection now clones the selected mesh's materials for the highlight
  emissive (and restores the originals on deselect). The demo device
  shares one material across all enclosure meshes — tinting it in
  place would have tinted the whole enclosure.

## Test results

Baseline (before changes, `npm run build` clean): `verify.mjs`
13/13, `verify-section-measure.mjs` 25/25, 0 console/page errors.

After (this build, `npm run build` clean, 0 console/page errors in
every suite):

| Suite | Result |
|---|---|
| `tests/verify-v12-markup-snapshot-explode.mjs` (new) | 35/35 — demo loads (69 parts, bbox 88×15.8×58), 6/6 checks PASS with computed values (0.65 mm USB-C clearance, 10.0 mm nearest keep-out), J1 click shows the cutout match, explode 100 = Fully exploded with 35 mm lid lift, assemble back to 0, pin placed by real UI click with typed note, pin 2 numbered via hook, freehand stroke recorded, snapshots are real non-blank PNGs (incl. section-on and exploded servo), export/import round-trip, markup survives a reload, servo STEP explodes (6 parts, 10.95 mm offset = 35% of 31.3 mm), plain click selects a part, explode disables for a single-part STL |
| `tests/verify.mjs` | 13/13 |
| `tests/verify-section-measure.mjs` | 25/25 |
| `tests/verify-v11-measure-history.mjs` | 35/35 |
| `tests/verify-v11-section-capping.mjs` | 37/37 |
| `tests/verify-v11-ai-design-check.mjs` | 38/38 |
| `tests/verify-v11-ecad-gerber.mjs` | 33/33 |
| `tests/verify-m2.mjs` | 16/16 — note: first run without a server log showed 15/16 on the "OCCT JS+WASM fetched" check (CDP saw 0 worker requests); re-run against a logging static server passed 16/16 with the server log proving js=1 wasm=1 fetched. The B-rep loading path was not touched by this change, and every STEP/IGES/BREP load in the suite passed — the 15/16 was the test's CDP observation gap, not an app regression. |
| `tests/verify-v11-progress.mjs` | 12/12 |

Visual check: `tests/shots/v12-demo-exploded-markup.png` (exploded
demo, pins 1–2 + freehand stroke visible, markup list populated) and
`tests/shots/v12-servo-exploded.png` (servo parts separated radially)
were inspected and read correctly.

## What was NOT verified

- Visual render on a phone / small viewport (headless 1280×800 only).
- Real KiCad import — still out of scope, by design.
- Snapshot download in a real browser (the headless test verifies the
  PNG bytes via `__viewer.snapshot()`; the download itself is a plain
  anchor click).
- GitHub Pages serving (no deploy; `dist/` is built locally only).

## Run it locally

```bash
npm install
npm run build
npm run preview   # http://localhost:4173
node tests/verify-v12-markup-snapshot-explode.mjs
```

Click **Demo device** (toolbar, or the empty-state button) for the
sample; **Snapshot** downloads the current view as a PNG.
