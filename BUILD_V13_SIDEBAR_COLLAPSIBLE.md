# CAD Viewer v1.3 — collapsible side panel (build report)

Balaji's report on his phone: the panel (part info) was not collapsible,
so it shrank the 3D preview area. Fixed locally only — NOT published,
NOT pushed.

## What changed

- `index.html` — new first toolbar button `#btn-panel` ("Hide panel" /
  "Show panel", `aria-pressed` / `aria-expanded`), always visible in the
  topbar.
- `src/style.css` — `#app.sidebar-collapsed #sidebar { display: none }`,
  so the viewport flexes to full width. Topbar now wraps (`min-height`
  48px instead of fixed 48px) so the toggle never overflows off-screen.
  On phones (`max-width: 767px`) the open panel is an overlay
  (`position: absolute`, `min(320px, 86vw)`, shadow) instead of squeezing
  the viewport to a strip; the brand subtitle hides to save space.
- `src/main.ts` — `setSidebarCollapsed()` toggles the class, relabels the
  button, persists an explicit toggle in localStorage
  (`cad-viewer.sidebar-collapsed`), and re-runs `resize()` (the
  ResizeObserver on `#viewport` also fires). On load, with no stored
  choice, the panel starts collapsed below 768px and open on desktop.
  Exposed on `window.__viewer` as `getState().sidebar.collapsed` and
  `setSidebarCollapsed(collapsed)` for headless checks.

## Tests (all against `npm run build` + `vite preview`, 0 console errors)

| Suite | Result |
|---|---|
| `tests/verify-v13-sidebar-collapsible.mjs` (new) | 19/19 — desktop open by default (viewport 1000px), toggle collapses to full 1280px and reopens; phone 390px starts collapsed with a full-width viewport, toggle opens the panel as an overlay (viewport stays 390px), demo device loads and the part list fills after reopening, fit-to-view still works |
| `tests/verify.mjs` | 13/13 |
| `tests/verify-section-measure.mjs` | 25/25 |
| `tests/verify-v12-markup-snapshot-explode.mjs` | 35/35 |

Screenshots: `tests/shots/v13-phone-collapsed.png` (full-width preview,
"Show panel" visible) and `tests/shots/v13-phone-panel-open.png`.

## How to run locally

```bash
export PATH="$HOME/.local/bin:$PATH"
cd ~/workspace/cad-viewer
npm install
npm run build
npm run preview   # http://localhost:4173
node tests/verify-v13-sidebar-collapsible.mjs
```

## NOT verified

- Real-phone render: headless 390×844 only. Balaji should open the live
  build on his phone and confirm the toggle, the overlay panel, and that
  the 3D view fills the screen on load.
- Not published: `dist/` is rebuilt locally only; the live site still
  serves v1.2 until the next GitHub push (which also needs the old
  bundles deleted — the v1.2 delete of `index-A7XCuZLD.js` was approved
  and committed separately; the CSS delete was still pending when this
  build finished).
