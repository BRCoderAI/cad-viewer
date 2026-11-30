// CAD Viewer — M0 scaffold + M1 mesh formats + M2 B-rep core.
//
// Pure client-side: files are read with the File API and never leave the
// machine. B-rep formats (STEP/IGES/BREP) are parsed by OCCT in WASM
// inside a Web Worker, lazy-loaded on first B-rep open (see brep.ts).
// Proprietary formats are refused by name with the STEP workaround
// (SCOPE.md §6).

import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { identifyFile, brepFormatId } from './formats';
import { loadModel, type LoadedModel } from './loaders';
import {
  computeAnalysis,
  buildWarnings,
  buildSummary,
  massG,
  type AnalysisResult,
  type AnalysisOptions,
} from './analysis';
import {
  parseBrep,
  brepToModel,
  terminateBrepWorker,
  BREP_LOAD_CANCELLED,
  DEFLECTION_PRESETS,
  DEFAULT_DEFLECTION_KEY,
  type BrepFormat,
  type BrepProgressStage,
} from './brep';
import {
  classifyEcadFile,
  buildEcadBoard,
  sampleLayerPixel,
  type EcadBoard,
  type EcadLayerInfo,
} from './ecad';
import {
  buildDemoDevice,
  computeDemoChecks,
  DEMO_MATCH_LABEL,
  DEMO_PARTS,
  type DemoCheck,
  type DemoDevice,
} from './demoDevice';
import { Exploder, explodeStage } from './explode';
import { Markup } from './markup';

type Unit = 'mm' | 'cm' | 'in';
const UNIT_FACTOR: Record<Unit, number> = { mm: 1, cm: 0.1, in: 1 / 25.4 };
const UNIT_LABEL: Record<Unit, string> = { mm: 'mm', cm: 'cm', in: 'in' };

// ---------- DOM ----------
const viewport = document.getElementById('viewport') as HTMLDivElement;
const emptyState = document.getElementById('empty-state') as HTMLDivElement;
const dropOverlay = document.getElementById('drop-overlay') as HTMLDivElement;
const toast = document.getElementById('toast') as HTMLDivElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;
const statusStats = document.getElementById('status-stats') as HTMLSpanElement;
const fileInfo = document.getElementById('file-info') as HTMLDivElement;
const partList = document.getElementById('part-list') as HTMLUListElement;
const partsEmpty = document.getElementById('parts-empty') as HTMLDivElement;
const partCount = document.getElementById('part-count') as HTMLSpanElement;
const btnOpen = document.getElementById('btn-open') as HTMLButtonElement;
const btnFit = document.getElementById('btn-fit') as HTMLButtonElement;
const btnWire = document.getElementById('btn-wire') as HTMLButtonElement;
const btnGrid = document.getElementById('btn-grid') as HTMLButtonElement;
const btnClear = document.getElementById('btn-clear') as HTMLButtonElement;
const appEl = document.getElementById('app') as HTMLDivElement;
const btnPanel = document.getElementById('btn-panel') as HTMLButtonElement;
const btnMeasure = document.getElementById('btn-measure') as HTMLButtonElement;
const btnSection = document.getElementById('btn-section') as HTMLButtonElement;
const selUnits = document.getElementById('sel-units') as HTMLSelectElement;
const selDeflection = document.getElementById('sel-deflection') as HTMLSelectElement;
const selSectionAxis = document.getElementById('sel-section-axis') as HTMLSelectElement;
const rngSection = document.getElementById('rng-section') as HTMLInputElement;
const btnSectionFlip = document.getElementById('btn-section-flip') as HTMLButtonElement;
const sectionInfo = document.getElementById('section-info') as HTMLDivElement;
const measureInfo = document.getElementById('measure-info') as HTMLDivElement;
const btnMeasureClear = document.getElementById('btn-measure-clear') as HTMLButtonElement;
const btnMeasureClearAll = document.getElementById('btn-measure-clear-all') as HTMLButtonElement;
const measureHistoryList = document.getElementById('measure-history-list') as HTMLUListElement;
const measureHistoryEmpty = document.getElementById('measure-history-empty') as HTMLDivElement;
const measureLabel = document.getElementById('measure-label') as HTMLDivElement;
const loadOverlay = document.getElementById('load-overlay') as HTMLDivElement;
const loadTitle = document.getElementById('load-title') as HTMLDivElement;
const loadStage = document.getElementById('load-stage') as HTMLDivElement;
const loadElapsed = document.getElementById('load-elapsed') as HTMLDivElement;
const btnLoadCancel = document.getElementById('btn-load-cancel') as HTMLButtonElement;
const analysisStatus = document.getElementById('analysis-status') as HTMLDivElement;
const analysisControls = document.getElementById('analysis-controls') as HTMLDivElement;
const analysisResults = document.getElementById('analysis-results') as HTMLDivElement;
const selAnalysisMaterial = document.getElementById('sel-analysis-material') as HTMLSelectElement;
const inpAnalysisDensity = document.getElementById('inp-analysis-density') as HTMLInputElement;
const inpAnalysisWall = document.getElementById('inp-analysis-wall') as HTMLInputElement;
const inpAnalysisHole = document.getElementById('inp-analysis-hole') as HTMLInputElement;
const btnAnalysisRerun = document.getElementById('btn-analysis-rerun') as HTMLButtonElement;
const btnSnapshot = document.getElementById('btn-snapshot') as HTMLButtonElement;
const btnDemo = document.getElementById('btn-demo') as HTMLButtonElement;
const btnEmptyDemo = document.getElementById('btn-empty-demo') as HTMLButtonElement;
const rngExplode = document.getElementById('rng-explode') as HTMLInputElement;
const explodeVal = document.getElementById('explode-val') as HTMLSpanElement;
const explodeStageEl = document.getElementById('explode-stage') as HTMLElement;
const btnExplodeToggle = document.getElementById('btn-explode-toggle') as HTMLButtonElement;
const chkPinMode = document.getElementById('chk-pin-mode') as HTMLInputElement;
const inpMarkupNote = document.getElementById('inp-markup-note') as HTMLInputElement;
const selMarkupColour = document.getElementById('sel-markup-colour') as HTMLSelectElement;
const chkDrawMode = document.getElementById('chk-draw-mode') as HTMLInputElement;
const btnMarkupHighlight = document.getElementById('btn-markup-highlight') as HTMLButtonElement;
const btnMarkupClear = document.getElementById('btn-markup-clear') as HTMLButtonElement;
const btnMarkupExport = document.getElementById('btn-markup-export') as HTMLButtonElement;
const inpMarkupImport = document.getElementById('inp-markup-import') as HTMLInputElement;
const markupListEl = document.getElementById('markup-list') as HTMLDivElement;
const drawLayer = document.getElementById('draw-layer') as HTMLCanvasElement;
const panelDemo = document.getElementById('panel-demo') as HTMLElement;
const demoSelected = document.getElementById('demo-selected') as HTMLDivElement;
const demoVerdict = document.getElementById('demo-verdict') as HTMLDivElement;
const demoChecksBody = document.querySelector('#demo-checks tbody') as HTMLTableSectionElement;
const chkLayerTop = document.getElementById('chk-layer-top') as HTMLInputElement;
const chkLayerIn1 = document.getElementById('chk-layer-in1') as HTMLInputElement;
const chkLayerIn2 = document.getElementById('chk-layer-in2') as HTMLInputElement;
const chkLayerBot = document.getElementById('chk-layer-bot') as HTMLInputElement;
const chkLayerSilk = document.getElementById('chk-layer-silk') as HTMLInputElement;
const chkDemoLid = document.getElementById('chk-demo-lid') as HTMLInputElement;
const chkDemoBase = document.getElementById('chk-demo-base') as HTMLInputElement;
const chkDemoXray = document.getElementById('chk-demo-xray') as HTMLInputElement;
const rngDemoOpacity = document.getElementById('rng-demo-opacity') as HTMLInputElement;

// ---------- three.js scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, preserveDrawingBuffer: true });
// stencil: true is required for the section caps — the stencil buffer is
// what marks the inside of a cut solid (see the capping code below).
// preserveDrawingBuffer: true keeps the last frame readable so the
// snapshot PNG is never a blank canvas; the snapshot also re-renders
// synchronously before capture, so both guards cover it.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
/** Clipping planes (section view) need this on; materials carry the plane. */
renderer.localClippingEnabled = true;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e1116);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100000);
camera.position.set(120, 90, 120);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(120, 180, 90);
scene.add(key);
const fill = new THREE.DirectionalLight(0xbfd4ff, 0.7);
fill.position.set(-100, 60, -120);
scene.add(fill);

const grid = new THREE.GridHelper(200, 20, 0x2a3342, 0x1c2330);
grid.position.y = -0.01;
scene.add(grid);
/** The grid toggle state (the button), independent of the model type. */
let gridEnabled = true;
/** A 2D board has no floor: the grid is hidden while an ECAD board is
 *  open, and restored for 3D models / an empty scene. */
function applyGridVisibility(): void {
  grid.visible = gridEnabled && !current?.ecad;
  btnGrid.setAttribute('aria-pressed', String(grid.visible));
}

// ---------- state ----------
let current: { model: LoadedModel; fileName: string; formatLabel: string; bboxMm: THREE.Box3; ecad?: EcadBoard | null } | null = null;
let selectedMesh: THREE.Mesh | null = null;
let units: Unit = 'mm';
let wireframe = false;
/** Tessellation detail for B-rep files; re-parses the open file on change. */
let deflectionKey = DEFAULT_DEFLECTION_KEY;
/** The open B-rep file (if any), kept so a deflection change can re-parse it. */
let lastBrep: { file: File; format: BrepFormat } | null = null;
/** Milliseconds the current model took to load (parse + build). */
let loadMs = 0;
/** On-device design-check result for the current model (null until run). */
let analysisResult: AnalysisResult | null = null;
/** The built-in demo device, when it is the loaded model (null otherwise). */
let demoDevice: DemoDevice | null = null;
/** Exploded-view controller: demo groups or a radial burst for any model. */
const exploder = new Exploder();
/** Markup (pins + freehand) — owns its 3D pin group and overlay canvas. */
const markup = new Markup(scene, drawLayer, markupListEl, {
  onJump: (pos) => {
    controls.target.set(pos[0], pos[1], pos[2]);
    controls.update();
  },
  onChange: () => {
    // Persistence is handled inside Markup; the list re-renders there.
  },
});
/** Pin-placement mode: clicks on the model drop a numbered pin. */
let pinMode = false;

// ---------- load progress (B-rep loads only; mesh loads are fast) ----------
// OCCT's parse is one synchronous call inside the worker, so there is no
// true percentage to report. The overlay shows the real stage instead —
// Loading OCCT / Parsing / Converting / Building — plus elapsed seconds
// ticking up on the main thread, which stays free while the worker parses.
/** True while a B-rep parse (load or re-tessellation) is in flight. */
let loadInProgress = false;
/** Stage key currently shown in the overlay ('' when no load is active). */
let loadStageKey = '';
/** performance.now() timestamp the current load started at. */
let loadStartedAt = 0;
/** File name of the load in progress ('' when none). */
let loadFileName = '';
let loadElapsedTimer: number | undefined;

/** Stage key -> the honest label shown in the overlay. */
function loadStageLabel(stage: BrepProgressStage, fileName: string, reTessellating: boolean): string {
  switch (stage) {
    case 'loading-occt':
      return 'Loading OCCT…';
    case 'parsing':
      return reTessellating ? `Re-tessellating ${fileName}…` : `Parsing ${fileName}…`;
    case 'converting':
      return 'Converting meshes…';
    case 'building':
      return 'Building model…';
  }
}

function showLoadOverlay(fileName: string, stage: string): void {
  loadFileName = fileName;
  loadStageKey = stage;
  loadStartedAt = performance.now();
  loadTitle.textContent = `Loading ${fileName}`;
  loadStage.textContent = stage;
  loadElapsed.textContent = '0 s';
  loadOverlay.hidden = false;
  window.clearInterval(loadElapsedTimer);
  loadElapsedTimer = window.setInterval(() => {
    loadElapsed.textContent = `${Math.floor((performance.now() - loadStartedAt) / 1000)} s`;
  }, 250);
}

function setLoadStage(stage: string): void {
  loadStageKey = stage;
  loadStage.textContent = stage;
}

function hideLoadOverlay(): void {
  loadOverlay.hidden = true;
  loadStageKey = '';
  loadFileName = '';
  window.clearInterval(loadElapsedTimer);
  loadElapsedTimer = undefined;
}

/** Abort the in-flight B-rep load, if any: kill the worker, hide the overlay. */
function cancelBrepLoad(): void {
  if (!loadInProgress) return;
  terminateBrepWorker();
  loadInProgress = false;
  hideLoadOverlay();
  setStatus('Load cancelled.');
}

// ---------- section (clipping plane, mesh level) ----------
type SectionAxis = 'x' | 'y' | 'z';
const AXIS_INDEX: Record<SectionAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
let sectionEnabled = false;
let sectionAxis: SectionAxis = 'x';
/** Section plane offset in mm (world/model coordinates). */
let sectionOffsetMm = 0;
let sectionFlipped = false;
/** The single clipping plane, shared by every model material (updated in place). */
const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
/** Translucent visualisation of the section plane; never clipped, never raycast. */
let sectionHelper: THREE.Mesh | null = null;

// ---------- section capping (stencil-buffer caps) ----------
// A cut solid is a hollow shell: clipping alone shows the inside of the
// far wall. The caps close it with filled faces, using the standard
// stencil technique (three.js webgl_clipping_stencil):
//   - two invisible meshes per model mesh share its geometry: back faces
//     increment the stencil buffer, front faces decrement it (both
//     clipped by the same section plane, depth/color writes off);
//   - a flat plane at the cut is then drawn only where the stencil count
//     is non-zero — exactly the inside of the solid at the cut, including
//     holes (a bore counts back to zero) and multiple parts.
//   - the stencil meshes are children of the model meshes, so they inherit
//     each part's transform and its show/hide state; they are rebuilt only
//     when the section is toggled, the axis changes, or the model changes
//     — never per frame and never per slider tick (only the cap plane
//     moves with the slider).
// The technique needs closed solids: an open shell (some IGES files) caps
// incorrectly, which is a property of the file, not the viewer.
/** Flat accent colour of the cap faces — distinct from any model colour. */
const SECTION_CAP_COLOR = 0xe8590c;
/** Invisible stencil-writing meshes (back + front face per model mesh). */
let sectionStencilMeshes: THREE.Mesh[] = [];
/** The filled cap face: one plane at the cut, drawn where stencil != 0. */
let sectionCapPlane: THREE.Mesh | null = null;

// ---------- measure (point-to-point, on the tessellated mesh) ----------
const raycaster = new THREE.Raycaster();
let measureMode = false;
/** Picked points in mm (world coordinates); 0, 1 or 2 entries. */
let measurePoints: THREE.Vector3[] = [];
let measureGroup: THREE.Group | null = null;
/** Midpoint of the current measurement, for the screen label. */
const measureMidpoint = new THREE.Vector3();
/** Last pointerdown position, to tell a click apart from an orbit drag. */
let pointerDownPos: [number, number] | null = null;

/** One completed measurement kept in the history list. */
interface MeasureEntry {
  id: number;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  distanceMm: number;
}
/** Completed measurements, in the order they were made. */
let measureHistory: MeasureEntry[] = [];
let measureNextId = 1;
/** Id of the history entry the active measurement belongs to (null while
 *  only one point is picked — the measurement is not complete yet). */
let activeMeasureId: number | null = null;

function resize(): void {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  if (w === 0 || h === 0) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  markup.sizeDrawLayer(w, h, Math.min(window.devicePixelRatio, 2));
}
new ResizeObserver(resize).observe(viewport);
window.addEventListener('resize', resize);
resize();

// ---------- collapsible side panel ----------
// The panel holds the part info, so on a phone it would otherwise eat
// most of the 3D preview. It starts collapsed on small screens and open
// on desktop; an explicit toggle is remembered across reloads.
const SIDEBAR_KEY = 'cad-viewer.sidebar-collapsed';
let sidebarCollapsed = false;
function setSidebarCollapsed(collapsed: boolean, persist = true): void {
  sidebarCollapsed = collapsed;
  appEl.classList.toggle('sidebar-collapsed', collapsed);
  btnPanel.textContent = collapsed ? 'Show panel' : 'Hide panel';
  btnPanel.setAttribute('aria-pressed', String(!collapsed));
  btnPanel.setAttribute('aria-expanded', String(!collapsed));
  if (persist) {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      // Private mode / storage blocked: the toggle still works this session.
    }
  }
  // The ResizeObserver fires on the viewport size change, but resize
  // explicitly so the renderer never keeps the old width for a frame.
  requestAnimationFrame(resize);
}
{
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(SIDEBAR_KEY);
  } catch {
    stored = null;
  }
  const startCollapsed =
    stored !== null ? stored === '1' : window.matchMedia('(max-width: 767px)').matches;
  setSidebarCollapsed(startCollapsed, false);
}
btnPanel.addEventListener('click', () => setSidebarCollapsed(!sidebarCollapsed));

function animate(): void {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
  // Keep the measure label pinned to the midpoint of the measurement.
  if (!measureLabel.hidden && measurePoints.length === 2) {
    const v = measureMidpoint.clone().project(camera);
    if (v.z > 1) {
      measureLabel.hidden = true;
    } else {
      const rect = viewport.getBoundingClientRect();
      measureLabel.style.left = `${(v.x * 0.5 + 0.5) * rect.width}px`;
      measureLabel.style.top = `${(-v.y * 0.5 + 0.5) * rect.height}px`;
    }
  }
}
animate();

// ---------- helpers ----------
function fmt(n: number, digits = 2): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

function formatDims(box: THREE.Box3): string {
  const size = new THREE.Vector3();
  box.getSize(size);
  const f = UNIT_FACTOR[units];
  const u = UNIT_LABEL[units];
  return `${fmt(size.x * f)} × ${fmt(size.y * f)} × ${fmt(size.z * f)} ${u}`;
}

let toastTimer: number | undefined;
function showToast(message: string, kind: 'error' | 'info' = 'error', ms = 8000): void {
  toast.textContent = message;
  toast.className = kind === 'info' ? 'info' : '';
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, ms);
}

function setStatus(text: string, stats = ''): void {
  statusText.textContent = text;
  statusStats.textContent = stats;
}

function fitToView(): void {
  if (!current) return;
  const box = current.bboxMm;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 1);
  const dist = (maxDim / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * 1.6;
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (dir.lengthSq() === 0) dir.set(1, 0.7, 1).normalize();
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.near = Math.max(dist / 1000, 0.01);
  camera.far = dist * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
}

// ---------- section ----------
function sectionRange(): [number, number] | null {
  if (!current) return null;
  const i = AXIS_INDEX[sectionAxis];
  return [current.bboxMm.min.getComponent(i), current.bboxMm.max.getComponent(i)];
}

/** Bounds the section helper/cap are sized from. While exploded the
 *  parts have moved, so the live bounds of the displaced model are
 *  used instead of the rest bbox — otherwise the cap plane would be
 *  too small to cover the exploded cross-section. */
function effectiveBbox(): THREE.Box3 {
  if (!current) return new THREE.Box3();
  if (!exploder.active) return current.bboxMm;
  return new THREE.Box3().setFromObject(current.model.object);
}

/** Recompute the clipping plane from axis / offset / flip (same object, updated in place). */
function updateSectionPlane(): void {
  const i = AXIS_INDEX[sectionAxis];
  const n = new THREE.Vector3();
  n.setComponent(i, sectionFlipped ? 1 : -1);
  sectionPlane.normal.copy(n);
  // Kept side is normal·p + constant >= 0: unflipped keeps axis <= offset.
  sectionPlane.constant = sectionFlipped ? -sectionOffsetMm : sectionOffsetMm;
}

/** Attach or detach the clipping plane on every model material (not the helper/markers). */
function applyClipping(): void {
  scene.traverse((child) => {
    // The cap plane is the cut face itself: it must never be clipped by
    // the section plane (it lies exactly on it). The stencil meshes keep
    // the plane — it is what their counting is clipped by.
    if (child instanceof THREE.Mesh && child !== sectionHelper && !child.userData.sectionCap) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        m.clippingPlanes = sectionEnabled ? [sectionPlane] : null;
        // The plane count is part of the shader program — recompile on toggle.
        m.needsUpdate = true;
      }
    }
  });
}

function disposeSectionHelper(): void {
  if (!sectionHelper) return;
  scene.remove(sectionHelper);
  sectionHelper.geometry.dispose();
  (sectionHelper.material as THREE.Material).dispose();
  sectionHelper = null;
}

/** One invisible stencil-writing mesh for a model mesh: back faces
 *  increment the stencil buffer, front faces decrement it (see the
 *  capping note above). Shares the model mesh's geometry and, as its
 *  child, its transform and show/hide state. */
function makeSectionStencilMesh(mesh: THREE.Mesh, side: THREE.Side, op: THREE.StencilOp): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial();
  mat.depthWrite = false;
  mat.depthTest = false;
  mat.colorWrite = false;
  mat.stencilWrite = true;
  mat.stencilFunc = THREE.AlwaysStencilFunc;
  mat.stencilRef = 0;
  mat.stencilFail = op;
  mat.stencilZFail = op;
  mat.stencilZPass = op;
  mat.side = side;
  mat.clippingPlanes = [sectionPlane];
  const stencil = new THREE.Mesh(mesh.geometry, mat);
  stencil.renderOrder = 1;
  stencil.userData.sectionStencil = true;
  return stencil;
}

/** Remove the cap plane and every stencil mesh. Their materials are owned
 *  here; the geometry is shared with the model mesh and is not disposed. */
function disposeSectionCaps(): void {
  for (const m of sectionStencilMeshes) {
    m.parent?.remove(m);
    (m.material as THREE.Material).dispose();
  }
  sectionStencilMeshes = [];
  if (sectionCapPlane) {
    scene.remove(sectionCapPlane);
    sectionCapPlane.geometry.dispose();
    (sectionCapPlane.material as THREE.Material).dispose();
    sectionCapPlane = null;
  }
}

/** Rebuild the stencil meshes and cap plane for the current model and
 *  section. Called when the section is toggled, the axis changes, or the
 *  model changes — never per frame or per slider tick. */
function buildSectionCaps(): void {
  disposeSectionCaps();
  if (!sectionEnabled || !current) return;
  for (const mesh of orderedMeshes()) {
    const back = makeSectionStencilMesh(mesh, THREE.BackSide, THREE.IncrementWrapStencilOp);
    const front = makeSectionStencilMesh(mesh, THREE.FrontSide, THREE.DecrementWrapStencilOp);
    mesh.add(back);
    mesh.add(front);
    sectionStencilMeshes.push(back, front);
  }
  const capMat = new THREE.MeshBasicMaterial({
    color: SECTION_CAP_COLOR,
    side: THREE.DoubleSide,
    // Flat accent colour: no lighting and no tone mapping, so the cap
    // renders in exactly this colour.
    toneMapped: false,
    stencilWrite: true,
    stencilRef: 0,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFail: THREE.ReplaceStencilOp,
    stencilZFail: THREE.ReplaceStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  sectionCapPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), capMat);
  sectionCapPlane.renderOrder = 2;
  sectionCapPlane.userData.sectionCap = true;
  // Clear the stencil once the cap has drawn, so nothing later in the
  // frame can read a stale count (the renderer clears it per frame too).
  sectionCapPlane.onAfterRender = () => renderer.clearStencil();
  scene.add(sectionCapPlane);
  updateSectionCapPlane();
}

/** Size and position the cap plane at the current cut. Cheap — only the
 *  plane moves with the slider; the stencil meshes never rebuild. */
function updateSectionCapPlane(): void {
  if (!sectionCapPlane || !current) return;
  const box = effectiveBbox();
  const i = AXIS_INDEX[sectionAxis];
  const size = new THREE.Vector3();
  box.getSize(size);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const dims = [size.x, size.y, size.z].filter((_, k) => k !== i);
  // Same axis-X width/height swap as the helper above: local X maps to
  // world Z, so the plane must span the Z size in width and the Y size
  // in height, or the cap would miss a sliver of the cross-section.
  const [w, h] = sectionAxis === 'x' ? [dims[1], dims[0]] : dims;
  sectionCapPlane.geometry.dispose();
  sectionCapPlane.geometry = new THREE.PlaneGeometry(w, h);
  if (sectionAxis === 'x') {
    sectionCapPlane.rotation.set(0, Math.PI / 2, 0);
    sectionCapPlane.position.set(sectionOffsetMm, center.y, center.z);
  } else if (sectionAxis === 'y') {
    sectionCapPlane.rotation.set(Math.PI / 2, 0, 0);
    sectionCapPlane.position.set(center.x, sectionOffsetMm, center.z);
  } else {
    sectionCapPlane.rotation.set(0, 0, 0);
    sectionCapPlane.position.set(center.x, center.y, sectionOffsetMm);
  }
}

/** Rebuild the translucent plane visualisation at the current cut position. */
function updateSectionHelper(): void {
  disposeSectionHelper();
  if (!sectionEnabled || !current) return;
  const box = effectiveBbox();
  const i = AXIS_INDEX[sectionAxis];
  const size = new THREE.Vector3();
  box.getSize(size);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const dims = [size.x, size.y, size.z].filter((_, k) => k !== i);
  // For axis X the plane's local X maps to world Z (rotation.y), so the
  // width/height order is swapped vs the filtered sizes; Y and Z map
  // straight. (Without the swap the plane is short on one cross-section
  // axis — e.g. for the pulley it would miss the outer rim of the disc.)
  const [w, h] = sectionAxis === 'x' ? [dims[1], dims[0]] : dims;
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x58a6ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  if (sectionAxis === 'x') {
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(sectionOffsetMm, center.y, center.z);
  } else if (sectionAxis === 'y') {
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(center.x, sectionOffsetMm, center.z);
  } else {
    mesh.position.set(center.x, center.y, sectionOffsetMm);
  }
  mesh.renderOrder = 10;
  sectionHelper = mesh;
  scene.add(mesh);
}

function refreshSectionInfo(): void {
  if (!sectionEnabled) {
    sectionInfo.textContent = current
      ? 'Section off — press Section in the toolbar to cut the model.'
      : 'Section off — load a model first.';
    return;
  }
  const dir = sectionFlipped ? '≥' : '≤';
  sectionInfo.textContent =
    `Cutting at ${sectionAxis.toUpperCase()} = ${fmt(sectionOffsetMm)} mm — keeping ${sectionAxis} ${dir} ${fmt(sectionOffsetMm)} mm.`;
  if (current) {
    setStatus(
      `Section on — ${sectionAxis.toUpperCase()} = ${fmt(sectionOffsetMm)} mm.`,
      `${fmt(current.model.triangles)} triangles · ${formatDims(current.bboxMm)}`,
    );
  }
}

/** Sync slider range/value and control enablement with the loaded model. */
function refreshSectionControls(): void {
  const range = sectionRange();
  const hasModel = current !== null;
  selSectionAxis.disabled = !hasModel;
  btnSectionFlip.disabled = !hasModel || !sectionEnabled;
  rngSection.disabled = !hasModel || !sectionEnabled;
  if (range) {
    const [lo, hi] = range;
    rngSection.min = String(lo.toFixed(2));
    rngSection.max = String(hi.toFixed(2));
    rngSection.step = '0.1';
    sectionOffsetMm = THREE.MathUtils.clamp(sectionOffsetMm, lo, hi);
    rngSection.value = String(sectionOffsetMm);
  }
  updateSectionPlane();
  updateSectionHelper();
  buildSectionCaps();
  refreshSectionInfo();
}

// ---------- measure ----------
function measureDistanceMm(): number | null {
  if (measurePoints.length < 2) return null;
  return measurePoints[0].distanceTo(measurePoints[1]);
}

function formatDistance(mm: number): string {
  return `${fmt(mm * UNIT_FACTOR[units])} ${UNIT_LABEL[units]}`;
}

function rebuildMeasureGraphics(): void {
  if (measureGroup) {
    scene.remove(measureGroup);
    measureGroup.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    });
    measureGroup = null;
  }
  if (measurePoints.length === 0) return;
  const maxDim = current
    ? Math.max(current.bboxMm.max.x - current.bboxMm.min.x, current.bboxMm.max.y - current.bboxMm.min.y, current.bboxMm.max.z - current.bboxMm.min.z, 1)
    : 30;
  const r = THREE.MathUtils.clamp(maxDim * 0.006, 0.15, 1.5);
  const group = new THREE.Group();
  for (const p of measurePoints) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(r, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffb000 }),
    );
    marker.position.copy(p);
    group.add(marker);
  }
  if (measurePoints.length === 2) {
    const lineGeo = new THREE.BufferGeometry().setFromPoints(measurePoints);
    group.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x58a6ff })));
  }
  measureGroup = group;
  scene.add(group);
}

function refreshMeasureDisplay(): void {
  const d = measureDistanceMm();
  if (measurePoints.length === 0) {
    measureInfo.textContent = measureMode
      ? 'Click two points on the model.'
      : 'Measure off — enable it in the toolbar, then click two points on the model.';
  } else if (measurePoints.length === 1) {
    const p = measurePoints[0];
    measureInfo.innerHTML =
      `Point 1: (${fmt(p.x)}, ${fmt(p.y)}, ${fmt(p.z)}) mm<br/>Click a second point.`;
  } else {
    const p1 = measurePoints[0];
    const p2 = measurePoints[1];
    measureInfo.innerHTML =
      `Point 1: (${fmt(p1.x)}, ${fmt(p1.y)}, ${fmt(p1.z)}) mm<br/>` +
      `Point 2: (${fmt(p2.x)}, ${fmt(p2.y)}, ${fmt(p2.z)}) mm<br/>` +
      `<b>Distance: ${formatDistance(d!)} (${fmt(d!)} mm)</b>`;
  }
  btnMeasureClear.disabled = measurePoints.length === 0;
  if (d !== null) {
    measureLabel.textContent = formatDistance(d);
    measureLabel.hidden = false;
    measureMidpoint.copy(measurePoints[0]).add(measurePoints[1]).multiplyScalar(0.5);
  } else {
    measureLabel.hidden = true;
  }
}

function clearMeasurement(): void {
  // The active measurement is the newest history entry: clearing it
  // removes its record too, so the list never shows a measurement that
  // is no longer on screen. Older entries stay.
  if (activeMeasureId !== null) {
    measureHistory = measureHistory.filter((e) => e.id !== activeMeasureId);
    activeMeasureId = null;
  }
  measurePoints = [];
  rebuildMeasureGraphics();
  refreshMeasureDisplay();
  renderMeasureHistory();
}

/** Empty the whole history, including the active measurement. */
function clearMeasureHistory(): void {
  measureHistory = [];
  activeMeasureId = null;
  measurePoints = [];
  rebuildMeasureGraphics();
  refreshMeasureDisplay();
  renderMeasureHistory();
}

/** Remove one history entry; if it is the active measurement, its
 *  markers/line/label go with it. */
function deleteMeasureEntry(id: number): void {
  measureHistory = measureHistory.filter((e) => e.id !== id);
  if (activeMeasureId === id) {
    activeMeasureId = null;
    measurePoints = [];
    rebuildMeasureGraphics();
    refreshMeasureDisplay();
  }
  renderMeasureHistory();
}

function formatPoint(p: THREE.Vector3): string {
  return `(${fmt(p.x)}, ${fmt(p.y)}, ${fmt(p.z)})`;
}

// ---------- design check (on-device analysis, see src/analysis.ts) ----------
const ANALYSIS_MATERIALS: Record<string, { label: string; density: number }> = {
  aluminium: { label: 'Aluminium', density: 2.7 },
  steel: { label: 'Steel', density: 7.85 },
  pla: { label: 'PLA', density: 1.24 },
  abs: { label: 'ABS', density: 1.04 },
  custom: { label: 'Custom', density: 2.7 },
};

/** Read the material / threshold controls as analysis options. */
function analysisOptions(): AnalysisOptions {
  const key = selAnalysisMaterial.value;
  const preset = ANALYSIS_MATERIALS[key] ?? ANALYSIS_MATERIALS.aluminium;
  const density =
    key === 'custom'
      ? Number(inpAnalysisDensity.value) || preset.density
      : preset.density;
  return {
    materialLabel: preset.label,
    densityGcm3: density,
    minHoleMm: Number(inpAnalysisHole.value) || 1.0,
    thinWallMm: Number(inpAnalysisWall.value) || 1.0,
  };
}

/** Run the analysis over the current model's meshes and render the panel.
 *  Synchronous and mesh-sized: ~0.1 s for the servo, ~1 s for the rack. */
function runAnalysis(): void {
  if (!current) {
    analysisResult = null;
    renderAnalysis();
    return;
  }
  if (current.ecad) {
    // A 2D board has no mesh volume to analyse — say so, instead of
    // running the 3D design check over flat planes.
    analysisResult = null;
    analysisStatus.textContent = 'Design check is for 3D models — a 2D board has no mesh volume to analyse.';
    analysisControls.hidden = true;
    analysisResults.innerHTML = '';
    return;
  }
  current.model.object.updateMatrixWorld(true);
  try {
    analysisResult = computeAnalysis(orderedMeshes(), current.fileName);
  } catch (err) {
    analysisResult = null;
    const msg = err instanceof Error ? err.message : String(err);
    analysisStatus.textContent = `Design check failed: ${msg}`;
    analysisControls.hidden = true;
    analysisResults.innerHTML = '';
    return;
  }
  renderAnalysis();
}

function renderAnalysis(): void {
  if (!analysisResult) {
    analysisStatus.textContent = current
      ? 'Design check not run yet.'
      : 'Load a model to run the on-device design check.';
    analysisControls.hidden = true;
    analysisResults.innerHTML = '';
    return;
  }
  const result = analysisResult;
  const opts = analysisOptions();
  const warnings = buildWarnings(result, opts);
  const summary = buildSummary(result, opts);
  analysisStatus.textContent =
    `Computed on-device in ${result.computeMs} ms from the tessellated mesh — no upload, no network, no AI.`;
  analysisControls.hidden = false;
  const holeGroups = new Map<string, number>();
  for (const h of result.holes) {
    const k = fmt(h.diameterMm);
    holeGroups.set(k, (holeGroups.get(k) ?? 0) + 1);
  }
  const holeText =
    result.holes.length === 0
      ? 'None found'
      : [...holeGroups.entries()].map(([d, c]) => `Ø${d} mm${c > 1 ? ` ×${c}` : ''}`).join(', ');
  const rows: [string, string][] = [
    ['Parts', String(result.parts.length)],
    ['Total volume (mesh)', `${fmt(result.totalVolumeMm3)} mm³`],
    ['Mass', `${fmt(massG(result, opts.densityGcm3), 1)} g in ${opts.materialLabel} (${fmt(opts.densityGcm3)} g/cm³)`],
    [
      'Largest part',
      result.largestPart
        ? `${result.largestPart.name} — ${fmt(result.largestPart.volumeMm3)} mm³`
        : '—',
    ],
    ['Holes', `${result.holes.length} — ${holeText}`],
    [
      'Thinnest wall (sampled)',
      result.minWallMm !== null ? `about ${fmt(result.minWallMm)} mm` : 'no sample hit a surface',
    ],
    ['Open shells', result.openPartNames.length > 0 ? result.openPartNames.join(', ') : 'none'],  ];
  analysisResults.innerHTML = '';
  const dl = document.createElement('dl');
  dl.className = 'analysis-rows';
  for (const [label, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    dl.append(dt, dd);
  }
  analysisResults.appendChild(dl);
  const warnTitle = document.createElement('div');
  warnTitle.className = 'analysis-sub';
  warnTitle.textContent = warnings.length === 0 ? 'DFM warnings — none at the current thresholds.' : `DFM warnings (${warnings.length})`;
  analysisResults.appendChild(warnTitle);
  if (warnings.length > 0) {
    const ul = document.createElement('ul');
    ul.className = 'analysis-warnings';
    for (const w of warnings) {
      const li = document.createElement('li');
      li.textContent = w;
      ul.appendChild(li);
    }
    analysisResults.appendChild(ul);
  }
  const sumTitle = document.createElement('div');
  sumTitle.className = 'analysis-sub';
  sumTitle.textContent = 'Summary';
  analysisResults.appendChild(sumTitle);
  const sum = document.createElement('p');
  sum.className = 'analysis-summary';
  sum.textContent = summary;
  analysisResults.appendChild(sum);
}

/** Rebuild the sidebar history list from measureHistory (distance in the
 *  current units, point coordinates in mm, as in the active panel). */
function renderMeasureHistory(): void {
  measureHistoryList.innerHTML = '';
  measureHistoryEmpty.hidden = measureHistory.length > 0;
  btnMeasureClearAll.disabled = measureHistory.length === 0;
  measureHistory.forEach((entry, index) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.className = 'mhist-text';
    const dist = document.createElement('b');
    dist.textContent = `#${index + 1} · ${formatDistance(entry.distanceMm)}`;
    const pts = document.createElement('span');
    pts.className = 'muted';
    pts.textContent = ` ${formatPoint(entry.p1)} → ${formatPoint(entry.p2)} mm`;
    text.append(dist, pts);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mhist-del';
    del.textContent = '×';
    del.title = 'Delete this measurement';
    del.setAttribute('aria-label', `Delete measurement ${index + 1}`);
    del.addEventListener('click', () => deleteMeasureEntry(entry.id));
    li.append(text, del);
    measureHistoryList.appendChild(li);
  });
}

function refreshFilePanel(): void {
  if (!current) {
    fileInfo.innerHTML = 'No file loaded.';
    return;
  }
  if (current.ecad) {
    const board = current.ecad;
    const [xmin, ymin, xmax, ymax] = board.boardBboxMm;
    const drillText =
      board.drills.length > 0
        ? `<div>Drills: ${fmt(board.drills.length)} hits · Ø${board.drillSizes.join(', Ø')} mm</div>`
        : '';
    fileInfo.innerHTML =
      `<div class="fname">${escapeHtml(current.fileName)}</div>` +
      `<div>Format: Gerber / Excellon (ECAD) — 2D layer stack</div>` +
      `<div>Layers: ${board.layers.length}${board.outlinePresent ? '' : ' · no outline layer — board size is the layer union'}</div>` +
      `<div>Board: ${fmt(xmax - xmin)} × ${fmt(ymax - ymin)} mm</div>` +
      drillText +
      `<div class="muted">Layers are drawn as exported — a mask layer shows its openings, drill hits are the tool positions. Files never leave this machine.</div>`;
    return;
  }
  const { fileName, formatLabel, model, bboxMm } = current;
  const size = new THREE.Vector3();
  bboxMm.getSize(size);
  fileInfo.innerHTML =
    `<div class="fname">${escapeHtml(fileName)}</div>` +
    `<div>Format: ${escapeHtml(formatLabel)}</div>` +
    `<div>Size: ${formatDims(bboxMm)} <span class="muted">(${escapeHtml(model.unitsNote)})</span></div>` +
    `<div>Dimensions (X × Y × Z): ${fmt(size.x)} × ${fmt(size.y)} × ${fmt(size.z)} mm</div>` +
    `<div>Triangles: ${fmt(model.triangles)} · Vertices: ${fmt(model.vertices)}</div>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

function orderedMeshes(): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  current?.model.object.traverse((child) => {
    // Skip the invisible stencil meshes (children of the model meshes).
    if (child instanceof THREE.Mesh && !child.userData.sectionStencil) meshes.push(child);
  });
  return meshes;
}

/** Original materials of the selected mesh, saved when selection clones
 *  them for the highlight emissive. The demo device shares one material
 *  across all enclosure meshes — tinting it in place would tint the
 *  whole enclosure, so selection always works on a clone, and the
 *  originals are restored (clones disposed) on deselect. */
let selectedMeshOriginals: THREE.Material[] | null = null;

function selectMesh(mesh: THREE.Mesh | null): void {
  if (selectedMesh && selectedMeshOriginals) {
    const clones = Array.isArray(selectedMesh.material) ? selectedMesh.material : [selectedMesh.material];
    for (const m of clones) m.dispose();
    selectedMesh.material =
      selectedMeshOriginals.length === 1 ? selectedMeshOriginals[0] : selectedMeshOriginals;
    selectedMeshOriginals = null;
  }
  selectedMesh = mesh;
  if (mesh) {
    const originals = Array.isArray(mesh.material) ? [...mesh.material] : [mesh.material];
    selectedMeshOriginals = originals;
    const clones = originals.map((m) => {
      const c = m.clone();
      if (c instanceof THREE.MeshStandardMaterial) c.emissive.setHex(0x1f6feb);
      return c;
    });
    mesh.material = clones.length === 1 ? clones[0] : clones;
  }
  const selectedIndex = mesh ? orderedMeshes().indexOf(mesh) : -1;
  for (const li of partList.children) {
    li.classList.toggle('selected', Number((li as HTMLLIElement).dataset.meshIndex) === selectedIndex);
  }
  updateDemoSelection(mesh);
}

/** Demo device only: show the selected component's enclosure match and
 *  light up its matching feature (USB-C cutout frame, lid button
 *  opening, LED windows). Non-demo models have no match to show. */
function updateDemoSelection(mesh: THREE.Mesh | null): void {
  if (!demoDevice) return;
  const partId = mesh?.userData.demoPartId as string | undefined;
  const part = partId ? DEMO_PARTS.find((p) => p.id === partId) : undefined;
  demoDevice.cutoutFrame.visible = part?.match === 'cutout';
  demoDevice.openingFrame.visible = part?.match === 'opening';
  for (const w of demoDevice.windowGroup.children) {
    if (w instanceof THREE.Mesh) {
      const mat = w.material as THREE.MeshStandardMaterial;
      mat.opacity = part?.match === 'window' ? 0.9 : 0.55;
    }
  }
  if (!part) {
    demoSelected.textContent =
      'Click a component (in 3D or in the Parts list) to see its enclosure match.';
    return;
  }
  demoSelected.innerHTML = '';
  const name = document.createElement('strong');
  name.textContent = part.name;
  const desc = document.createElement('div');
  desc.textContent = part.desc;
  const match = document.createElement('div');
  match.textContent = `${DEMO_MATCH_LABEL[part.match]} — ${part.matchText}`;
  demoSelected.append(name, desc, match);
}

/** Colour the selected part in the markup colour (Markup panel). */
function highlightSelected(): void {
  if (!selectedMesh) {
    setStatus('Highlight: select a part first (click it in 3D or in the Parts list).');
    return;
  }
  const mats = Array.isArray(selectedMesh.material) ? selectedMesh.material : [selectedMesh.material];
  for (const m of mats) {
    if (m instanceof THREE.MeshStandardMaterial) m.emissive.setHex(new THREE.Color(markup.colour).getHex());
  }
  setStatus(`Highlighted ${selectedMesh.name} in the markup colour.`);
}

function rebuildPartList(): void {
  partList.innerHTML = '';
  if (!current) {
    partsEmpty.hidden = false;
    partCount.textContent = '';
    return;
  }
  partsEmpty.hidden = true;
  partCount.textContent = `(${current.model.meshes.length})`;
  // Stats are matched by position, not by name: B-rep assemblies routinely
  // give several solids the same path (e.g. four "… / body" solids), so a
  // name lookup would show the first solid's counts on every duplicate.
  const meshes = orderedMeshes();
  const stats = current.model.meshes;
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    const stat = stats[i];
    const li = document.createElement('li');
    li.dataset.meshIndex = String(i);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = mesh.visible;
    checkbox.title = 'Show / hide this part';
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    checkbox.addEventListener('change', () => {
      mesh.visible = checkbox.checked;
    });
    const name = document.createElement('span');
    name.className = 'pname';
    name.textContent = mesh.name;
    const tris = document.createElement('span');
    tris.className = 'ptris';
    tris.textContent = stat?.note ?? (stat ? `${fmt(stat.triangles)} tris` : '');
    li.append(checkbox, name, tris);
    li.addEventListener('click', () => selectMesh(mesh));
    partList.appendChild(li);
  }
}

function clearModel(): void {
  // Clearing during a load aborts it — otherwise the overlay would stay
  // up while the load finished behind the cleared state.
  if (loadInProgress) cancelBrepLoad();
  // Restore the selected mesh's original materials before disposing.
  selectMesh(null);
  exploder.reset();
  refreshExplodeUI();
  demoDevice = null;
  panelDemo.hidden = true;
  setPinMode(false);
  setDrawMode(false);
  markup.loadForModel('');
  grid.position.y = -0.01;
  // The stencil meshes are children of the model meshes: take them (and
  // the cap plane) down before the model traverse disposes the geometry.
  disposeSectionCaps();
  if (current) {
    scene.remove(current.model.object);
    current.model.object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          // ECAD layers carry a canvas texture; glTF models may too.
          const withMap = m as THREE.MeshStandardMaterial & { map?: THREE.Texture | null };
          withMap.map?.dispose();
          m.dispose();
        }
      }
    });
  }
  current = null;
  applyGridVisibility();
  selectedMesh = null;
  lastBrep = null;
  loadMs = 0;
  analysisResult = null;
  renderAnalysis();
  clearMeasureHistory();
  refreshSectionControls();
  emptyState.hidden = false;
  rebuildPartList();
  refreshFilePanel();
  setStatus('Ready.');
}

/** Open a set of Gerber / drill files as one 2D board (see src/ecad.ts).
 *  The board faces the camera square-on; the part list becomes the layer
 *  list, with the same show/hide checkboxes as the 3D parts. */
async function openEcad(files: { file: File; info: EcadLayerInfo }[]): Promise<void> {
  const t0 = performance.now();
  setStatus(`Loading ${files.length} ECAD layer(s)…`);
  try {
    const { board, errors } = await buildEcadBoard(files);
    clearModel();
    const [xmin, ymin, xmax, ymax] = board.boardBboxMm;
    const cx = (xmin + xmax) / 2;
    const cy = (ymin + ymax) / 2;
    // Square-on front view: the board lies in the XY plane, so look
    // straight down +Z at its centre before fitting.
    camera.position.set(cx, cy, 100);
    controls.target.set(cx, cy, 0);
    current = {
      model: {
        object: board.object,
        meshes: board.layers.map((l) => ({
          name: l.label,
          triangles: 2,
          vertices: 4,
          note:
            l.kind === 'drill'
              ? `${l.drills.length} drill${l.drills.length === 1 ? '' : 's'}`
              : `${l.padCount} pad${l.padCount === 1 ? '' : 's'}`,
        })),
        triangles: board.layers.length * 2,
        vertices: board.layers.length * 4,
        unitsNote: 'mm — Gerber / Excellon coordinates',
      },
      fileName: board.layers.length === 1 ? board.layers[0].fileName : `${board.layers.length} ECAD files`,
      formatLabel: 'Gerber / Excellon (ECAD)',
      bboxMm: new THREE.Box3(
        new THREE.Vector3(xmin, ymin, 0),
        new THREE.Vector3(xmax, ymax, board.layers.length * 0.05),
      ),
      ecad: board,
    };
    scene.add(board.object);
    emptyState.hidden = true;
    fitToView();
    rebuildPartList();
    refreshFilePanel();
    applyClipping();
    refreshSectionControls();
    applyGridVisibility();
    setupExplodeForCurrent();
    setupMarkupForCurrent();
    loadMs = Math.round(performance.now() - t0);
    runAnalysis(); // no-op for ECAD: the panel says the check is for 3D models
    const skipped = errors.length > 0 ? ` Skipped ${errors.length} file(s): ${errors.map((e) => `${e.fileName} (${e.message})`).join('; ')}` : '';
    if (skipped) showToast(`Some ECAD files could not be opened:${skipped}`, 'error');
    setStatus(
      `Loaded ${board.layers.length} ECAD layer(s) in ${loadMs} ms.${errors.length > 0 ? ` Skipped: ${errors.map((e) => e.fileName).join(', ')}.` : ''}`,
      `${fmt(xmax - xmin)} × ${fmt(ymax - ymin)} mm board · ${board.drills.length} drill hits`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showToast(`Failed to open the ECAD board:\n${msg}`);
    setStatus(`Failed to open ECAD board: ${msg}`);
  }
}

async function openFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  // ECAD drop: every Gerber / drill file in the drop becomes a layer of
  // one board. A .txt counts as a drill file only when its content looks
  // like Excellon (see ecad.ts) — plain text stays unrecognised, and a
  // .mtl is still only an OBJ companion.
  const ecadFiles: { file: File; info: EcadLayerInfo }[] = [];
  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.mtl')) continue;
    const textHead = file.name.toLowerCase().endsWith('.txt')
      ? await file.slice(0, 4096).text()
      : '';
    const info = classifyEcadFile(file.name, textHead);
    if (info) ecadFiles.push({ file, info });
  }
  if (ecadFiles.length > 0) {
    const others = files.filter(
      (f) => !ecadFiles.some((e) => e.file === f) && !f.name.toLowerCase().endsWith('.mtl'),
    );
    if (others.length > 0) {
      showToast(
        `Opened the ${ecadFiles.length} Gerber / drill file(s) as one board; ignored ${others.length} non-ECAD file(s).`,
        'info',
      );
    }
    await openEcad(ecadFiles);
    return;
  }
  const modelFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.mtl'));
  // Pick the first openable model file; .mtl files are only used as
  // companions to an OBJ of the same name (see loaders.ts).
  for (const file of modelFiles) {
    const info = await identifyFile(file);
    if (info.status === 'proprietary') {
      showToast(info.blockedMessage ?? `Cannot open ${info.label}.`, 'info');
      setStatus(`Refused ${file.name} — ${info.label} is not openable in this build.`);
      continue;
    }
    if (info.status !== 'supported') {
      showToast(
        `Cannot open "${file.name}" — unrecognised format.\nSupported here: STL, OBJ, glTF/GLB, PLY, AMF, STEP, IGES, BREP.`,
        'error',
      );
      setStatus(`Unrecognised file: ${file.name}.`);
      continue;
    }
    const t0 = performance.now();
    setStatus(`Loading ${file.name}…`);
    try {
      let model: LoadedModel;
      const brepFormat = brepFormatId(info.label);
      if (brepFormat) {
        // One parse at a time: the worker runs a single synchronous
        // ReadFile, so a second parse would only queue behind the first.
        if (loadInProgress) {
          showToast('A B-rep file is still loading — cancel it first, then open another.', 'info');
          setStatus('Still loading — cancel the current load first.');
          return;
        }
        loadInProgress = true;
        showLoadOverlay(file.name, `Parsing ${file.name}…`);
        setStatus(`Parsing ${file.name}… (OCCT WASM loads on the first B-rep file, ~8 MB)`);
        try {
          const parsed = await parseBrep(
            brepFormat,
            await file.arrayBuffer(),
            DEFLECTION_PRESETS[deflectionKey].params,
            (stage) => setLoadStage(loadStageLabel(stage, file.name, false)),
          );
          // Yield once so "Building model…" paints before the synchronous
          // mesh build blocks the main thread.
          setLoadStage(loadStageLabel('building', file.name, false));
          await new Promise((r) => setTimeout(r, 0));
          model = brepToModel(parsed, info.label);
        } finally {
          loadInProgress = false;
          hideLoadOverlay();
        }
      } else {
        model = await loadModel(info.id, file, files);
      }
      if (model.triangles === 0) {
        showToast(`"${file.name}" loaded but contains no triangles.`, 'error');
        setStatus(`Empty model: ${file.name}.`);
        continue;
      }
      clearModel(); // also clears lastBrep — re-set below for B-rep files
      lastBrep = brepFormat ? { file, format: brepFormat } : null;
      current = {
        model,
        fileName: file.name,
        formatLabel: info.label,
        bboxMm: new THREE.Box3().setFromObject(model.object),
      };
      scene.add(model.object);
      emptyState.hidden = true;
      fitToView();
      rebuildPartList();
      refreshFilePanel();
      applyClipping();
      refreshSectionControls();
      setupExplodeForCurrent();
      setupMarkupForCurrent();
      loadMs = Math.round(performance.now() - t0);
      // Yield once so the loaded model paints before the synchronous
      // analysis blocks the main thread (fast on small models, ~1 s on
      // the 1,000-part rack).
      await new Promise((r) => setTimeout(r, 0));
      runAnalysis();
      setStatus(
        `Loaded ${file.name} (${info.label}) in ${loadMs} ms.`,
        `${fmt(model.triangles)} triangles · ${formatDims(current.bboxMm)}`,
      );
      return; // one model at a time in this milestone
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === BREP_LOAD_CANCELLED) {
        // Deliberate cancel, not a failure: no toast, no error status.
        // cancelBrepLoad already hid the overlay and set the status.
        return;
      }
      showToast(`Failed to open "${file.name}" (${info.label}):\n${msg}`);
      setStatus(`Failed to open ${file.name}: ${msg}`);
    }
  }
  if (modelFiles.length > 1) setStatus('Only the first openable model was loaded (one model at a time).');
}

/** Key the stored markup is saved under: the demo device has a fixed
 *  key; a file is keyed by name + bbox size, so markup follows the
 *  model it was drawn on and is not shown on a different model. */
function modelKeyForCurrent(): string {
  if (!current) return '';
  if (demoDevice) return 'demo-device';
  const s = new THREE.Vector3();
  current.bboxMm.getSize(s);
  return `${current.fileName}::${s.x.toFixed(1)}x${s.y.toFixed(1)}x${s.z.toFixed(1)}`;
}

/** Point the exploder at the current model: demo groups, or a radial
 *  burst from the assembly centroid for any other model. ECAD boards
 *  (flat layer planes) and single-part models have nothing to explode. */
function setupExplodeForCurrent(): void {
  if (!current || current.ecad) {
    exploder.reset();
    refreshExplodeUI();
    return;
  }
  if (demoDevice) {
    exploder.setDemo(demoDevice.lidGroup, demoDevice.pcbGroup);
  } else {
    const meshes = orderedMeshes();
    const centre = new THREE.Vector3();
    current.bboxMm.getCenter(centre);
    const size = new THREE.Vector3();
    current.bboxMm.getSize(size);
    exploder.setFromMeshes(meshes, centre, Math.max(size.x, size.y, size.z));
  }
  refreshExplodeUI();
}

function refreshExplodeUI(): void {
  rngExplode.value = String(exploder.value);
  explodeVal.textContent = `${exploder.value}%`;
  explodeStageEl.textContent = `Stage: ${explodeStage(exploder.value, demoDevice !== null)}`;
  btnExplodeToggle.textContent = exploder.value >= 100 ? 'Assemble' : 'Explode';
  const canExplode = current !== null && !current.ecad && orderedMeshes().length >= 2;
  rngExplode.disabled = !canExplode;
  btnExplodeToggle.disabled = !canExplode;
}

/** Size pins to the model and restore its stored markup, if any. */
function setupMarkupForCurrent(): void {
  if (!current) {
    markup.loadForModel('');
    return;
  }
  const size = new THREE.Vector3();
  current.bboxMm.getSize(size);
  markup.setPinScale(Math.max(size.x, size.y, size.z));
  markup.loadForModel(modelKeyForCurrent());
}

/** Render the demo device's computed cross-checks into the demo panel. */
function renderDemoChecks(): void {
  const checks: DemoCheck[] = demoDevice ? demoDevice.checks : computeDemoChecks();
  demoChecksBody.innerHTML = '';
  let pass = 0;
  for (const c of checks) {
    if (c.pass) pass += 1;
    const tr = document.createElement('tr');
    const tdName = document.createElement('td');
    tdName.textContent = c.name;
    const tdMeasured = document.createElement('td');
    tdMeasured.textContent = c.measured;
    const tdResult = document.createElement('td');
    tdResult.textContent = c.pass ? 'PASS' : 'FAIL';
    tdResult.className = c.pass ? 'pass' : 'fail';
    tr.append(tdName, tdMeasured, tdResult);
    demoChecksBody.appendChild(tr);
  }
  demoVerdict.textContent = `${pass} / ${checks.length} checks PASS`;
  demoVerdict.className = pass === checks.length ? 'demo-verdict pass' : 'demo-verdict fail';
}

/** Reset the demo panel controls to their defaults and apply them. */
function resetDemoControls(): void {
  if (!demoDevice) return;
  chkLayerTop.checked = true;
  chkLayerIn1.checked = true;
  chkLayerIn2.checked = true;
  chkLayerBot.checked = true;
  chkLayerSilk.checked = true;
  chkDemoLid.checked = true;
  chkDemoBase.checked = true;
  chkDemoXray.checked = false;
  rngDemoOpacity.value = '100';
  demoDevice.layerGroups.top.visible = true;
  demoDevice.layerGroups.in1.visible = true;
  demoDevice.layerGroups.in2.visible = true;
  demoDevice.layerGroups.bot.visible = true;
  demoDevice.layerGroups.silk.visible = true;
  demoDevice.lidGroup.visible = true;
  demoDevice.baseGroup.visible = true;
  applyDemoOpacity();
}

/** Enclosure opacity: X-ray overrides the slider at 25%, as in the source. */
function applyDemoOpacity(): void {
  if (!demoDevice) return;
  demoDevice.enclosureMaterial.opacity = chkDemoXray.checked ? 0.25 : Number(rngDemoOpacity.value) / 100;
  demoDevice.enclosureMaterial.needsUpdate = true;
}

/** Load the built-in MCAD–ECAD demo device (80×50×1.6 mm 4-layer PCB
 *  inside its 88×58 mm enclosure) as a sample model. Geometry is
 *  built from primitives from the DIM constants — no file is loaded
 *  and no KiCad/STEP import is involved (still out of scope). */
function loadDemoDevice(): void {
  if (loadInProgress) cancelBrepLoad();
  const t0 = performance.now();
  clearModel();
  const demo = buildDemoDevice();
  demoDevice = demo;
  demo.model.object.updateMatrixWorld(true);
  // Bbox from the real parts only: the hidden highlight frames stick
  // 0.3 mm above the lid and would otherwise inflate the Y size, and
  // the silk label sprites are not solid geometry either.
  const demoBbox = new THREE.Box3();
  demo.model.object.traverse((child) => {
    if (child instanceof THREE.Mesh && !child.userData.demoFrame) demoBbox.expandByObject(child);
  });
  current = {
    model: demo.model,
    fileName: 'Demo device — PCB in enclosure',
    formatLabel: 'MCAD–ECAD demo device (built-in sample)',
    bboxMm: demoBbox,
  };
  scene.add(demo.model.object);
  emptyState.hidden = true;
  // The grid would cut through the middle of the enclosure at its
  // usual y ≈ 0 — drop it just below the base floor instead.
  grid.position.y = current.bboxMm.min.y - 0.5;
  fitToView();
  rebuildPartList();
  refreshFilePanel();
  applyClipping();
  refreshSectionControls();
  setupExplodeForCurrent();
  setupMarkupForCurrent();
  renderDemoChecks();
  resetDemoControls();
  updateDemoSelection(null);
  panelDemo.hidden = false;
  loadMs = Math.round(performance.now() - t0);
  runAnalysis();
  setStatus(
    `Loaded the demo device in ${loadMs} ms.`,
    `${fmt(demo.model.triangles)} triangles · ${formatDims(current.bboxMm)}`,
  );
}

// ---------- snapshot (PNG of the current view) ----------
/** Render the current view to a PNG data URL: the WebGL frame (model,
 *  section cut + caps, measure lines, markup pins, exploded state)
 *  with the freehand overlay composited on top. The renderer is
 *  re-rendered synchronously first (and was created with
 *  preserveDrawingBuffer), so the capture is never a blank canvas.
 *  The HTML measure label is DOM, not canvas, so it is not in the PNG
 *  — the 3D measure line is. */
function snapshotDataUrl(): string | null {
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const g = out.getContext('2d');
  if (!g) return null;
  g.drawImage(src, 0, 0);
  if (drawLayer.width > 0) g.drawImage(drawLayer, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

function takeSnapshot(): void {
  const url = snapshotDataUrl();
  if (!url) {
    showToast('Snapshot failed — could not read the canvas.', 'error');
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cad-viewer-snapshot.png';
  a.click();
  setStatus('Snapshot saved as cad-viewer-snapshot.png.');
}

// ---------- measure picking (section-aware, cap-aware) ----------
/**
 * Parity test: is point p (on the cut plane) inside the solid?
 * Cast a ray from p toward the kept side along the section normal and
 * count the model surfaces it crosses — odd means inside. The raycast
 * ignores clipping planes, so this tests the full (unclipped) solid.
 * The origin is nudged a fraction of a micron sideways, inside the cut
 * plane, so a ray through an edge or a vertex cannot flip the count.
 *
 * NOTE: three.js raycasts cull back faces for FrontSide materials, so a
 * ray starting INSIDE a solid would see nothing — every boundary it
 * meets is a back face from the inside. The model materials are flipped
 * to DoubleSide for this one synchronous raycast and restored at once;
 * no frame renders in between and no needsUpdate is set, so the
 * on-screen materials are untouched.
 */
function isPointInsideSolid(p: THREE.Vector3): boolean {
  const dir = sectionPlane.normal.clone();
  const jitter = new THREE.Vector3(0.00031, 0.00047, 0.00059);
  jitter.setComponent(AXIS_INDEX[sectionAxis], 0);
  // Hidden parts are not in the rendered solid — exclude them, or a
  // hidden lid would still count as a boundary in the parity test.
  const meshes = orderedMeshes().filter(isShown);
  const savedSides: { mat: THREE.Material; side: THREE.Side }[] = [];
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      savedSides.push({ mat: m, side: m.side });
      m.side = THREE.DoubleSide;
    }
  }
  let crossings = 0;
  try {
    raycaster.set(p.clone().add(jitter), dir);
    const hits = raycaster.intersectObjects(meshes, false);
    for (const h of hits) if (h.distance > 1e-4) crossings += 1;
  } finally {
    for (const { mat, side } of savedSides) mat.side = side;
  }
  return crossings % 2 === 1;
}

/**
 * Raycast for measure picking: the model meshes plus the section cap face.
 * Returns the first hit that survives the section rules — a model hit on
 * the kept side, or a cap hit that the parity test confirms is inside the
 * solid (so a click on the cap picks the cap surface point, not the far
 * wall behind it, and a click on the cap plane outside the solid falls
 * through to the surface behind it, if any).
 */
function pickMeasurePoint(clientX: number, clientY: number): THREE.Vector3 | null {
  if (!current) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const targets: THREE.Object3D[] = orderedMeshes();
  if (sectionEnabled && sectionCapPlane) targets.push(sectionCapPlane);
  const hits = raycaster.intersectObjects(targets, false);
  for (const hit of hits) {
    if (!isShown(hit.object)) continue; // hidden part / layer: not clickable
    if (hit.object === sectionCapPlane) {
      if (isPointInsideSolid(hit.point)) return hit.point.clone();
      continue;
    }
    // A section plane hides geometry in the render, so ignore hits on the cut-away side.
    if (!sectionEnabled || sectionPlane.distanceToPoint(hit.point) >= -1e-4) return hit.point.clone();
  }
  return null;
}

/**
 * Raycast for part selection: the model meshes only (no cap plane —
 * the cap is not a part). Respects the section kept-side rule, so a
 * click on the cut-away side selects nothing.
 */
function pickMesh(clientX: number, clientY: number): THREE.Mesh | null {
  if (!current) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(orderedMeshes(), false);
  for (const hit of hits) {
    if (hit.object instanceof THREE.Mesh && isShown(hit.object)) {
      if (!sectionEnabled || sectionPlane.distanceToPoint(hit.point) >= -1e-4) return hit.object;
    }
  }
  return null;
}

/** three.js raycasts ignore `visible` — a hidden part, layer or whole
 *  group still intersects. Picking must check the chain up to the
 *  scene, or a hidden lid (or a hidden part-list entry) stays clickable. */
function isShown(obj: THREE.Object3D): boolean {
  let o: THREE.Object3D | null = obj;
  while (o) {
    if (!o.visible) return false;
    o = o.parent;
  }
  return true;
}

// ---------- modes: measure / pin / draw (mutually exclusive) ----------
/** Pin mode and measure mode both claim canvas clicks; draw mode claims
 *  the overlay instead. Only one is ever on. */
function setMeasureMode(on: boolean): void {
  measureMode = on;
  btnMeasure.setAttribute('aria-pressed', String(measureMode));
  renderer.domElement.style.cursor = measureMode || pinMode ? 'crosshair' : '';
  refreshMeasureDisplay();
  setStatus(measureMode ? 'Measure on — click two points on the model.' : 'Measure off.');
}

function setPinMode(on: boolean): void {
  pinMode = on;
  chkPinMode.checked = on;
  if (on) {
    setMeasureMode(false);
    setDrawMode(false);
  }
  renderer.domElement.style.cursor = measureMode || pinMode ? 'crosshair' : '';
}

function setDrawMode(on: boolean): void {
  chkDrawMode.checked = on;
  markup.setDrawMode(on);
  if (on) setPinMode(false);
}

// ---------- events ----------
btnOpen.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  void openFiles(Array.from(fileInput.files ?? []));
  fileInput.value = '';
});
btnFit.addEventListener('click', fitToView);
btnClear.addEventListener('click', clearModel);
btnWire.addEventListener('click', () => {
  wireframe = !wireframe;
  btnWire.setAttribute('aria-pressed', String(wireframe));
  scene.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) if (m instanceof THREE.MeshStandardMaterial) m.wireframe = wireframe;
    }
  });
});
btnGrid.addEventListener('click', () => {
  gridEnabled = !gridEnabled;
  applyGridVisibility();
});
btnSection.addEventListener('click', () => {
  sectionEnabled = !sectionEnabled;
  btnSection.setAttribute('aria-pressed', String(sectionEnabled));
  if (sectionEnabled && current) {
    const range = sectionRange();
    if (range) sectionOffsetMm = (range[0] + range[1]) / 2;
  }
  applyClipping();
  refreshSectionControls();
  if (current) {
    setStatus(
      sectionEnabled
        ? `Section on — ${sectionAxis.toUpperCase()} = ${fmt(sectionOffsetMm)} mm.`
        : 'Section off.',
      `${fmt(current.model.triangles)} triangles · ${formatDims(current.bboxMm)}`,
    );
  }
});
selSectionAxis.addEventListener('change', () => {
  sectionAxis = selSectionAxis.value as SectionAxis;
  if (current) {
    const range = sectionRange();
    if (range) sectionOffsetMm = (range[0] + range[1]) / 2;
  }
  refreshSectionControls();
});
rngSection.addEventListener('input', () => {
  sectionOffsetMm = Number(rngSection.value);
  updateSectionPlane();
  updateSectionHelper();
  updateSectionCapPlane();
  refreshSectionInfo();
});
btnSectionFlip.addEventListener('click', () => {
  sectionFlipped = !sectionFlipped;
  updateSectionPlane();
  refreshSectionInfo();
});
btnMeasure.addEventListener('click', () => {
  const on = !measureMode;
  if (on) setPinMode(false);
  setMeasureMode(on);
});
btnMeasureClear.addEventListener('click', clearMeasurement);
btnMeasureClearAll.addEventListener('click', clearMeasureHistory);
btnLoadCancel.addEventListener('click', cancelBrepLoad);
selAnalysisMaterial.addEventListener('change', () => {
  inpAnalysisDensity.hidden = selAnalysisMaterial.value !== 'custom';
  renderAnalysis();
});
inpAnalysisDensity.addEventListener('input', renderAnalysis);
inpAnalysisWall.addEventListener('input', renderAnalysis);
inpAnalysisHole.addEventListener('input', renderAnalysis);
btnAnalysisRerun.addEventListener('click', runAnalysis);

// ---------- snapshot / demo device / explode / markup events ----------
btnSnapshot.addEventListener('click', takeSnapshot);
btnDemo.addEventListener('click', () => loadDemoDevice());
btnEmptyDemo.addEventListener('click', () => loadDemoDevice());

rngExplode.addEventListener('input', () => {
  exploder.apply(Number(rngExplode.value));
  refreshExplodeUI();
  updateSectionHelper();
  updateSectionCapPlane();
});
btnExplodeToggle.addEventListener('click', () => {
  exploder.apply(exploder.value >= 100 ? 0 : 100);
  refreshExplodeUI();
  updateSectionHelper();
  updateSectionCapPlane();
});

chkPinMode.addEventListener('change', () => setPinMode(chkPinMode.checked));
chkDrawMode.addEventListener('change', () => setDrawMode(chkDrawMode.checked));
selMarkupColour.addEventListener('change', () => {
  markup.colour = selMarkupColour.value;
});
inpMarkupNote.addEventListener('input', () => {
  markup.note = inpMarkupNote.value;
});
btnMarkupHighlight.addEventListener('click', highlightSelected);
btnMarkupClear.addEventListener('click', () => {
  markup.clearAll();
  setStatus('Markup cleared.');
});
btnMarkupExport.addEventListener('click', () => {
  const blob = new Blob([markup.exportJson()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'cad-viewer-markup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
inpMarkupImport.addEventListener('change', () => {
  const f = inpMarkupImport.files?.[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const ok = markup.importJson(String(r.result));
    if (!ok) showToast('Could not read that markup file.', 'error');
    else setStatus('Markup imported.');
  };
  r.readAsText(f);
  inpMarkupImport.value = '';
});

// Demo device panel: PCB layer toggles, enclosure show/hide + opacity.
chkLayerTop.addEventListener('change', () => {
  if (demoDevice) demoDevice.layerGroups.top.visible = chkLayerTop.checked;
});
chkLayerIn1.addEventListener('change', () => {
  if (demoDevice) demoDevice.layerGroups.in1.visible = chkLayerIn1.checked;
});
chkLayerIn2.addEventListener('change', () => {
  if (demoDevice) demoDevice.layerGroups.in2.visible = chkLayerIn2.checked;
});
chkLayerBot.addEventListener('change', () => {
  if (demoDevice) demoDevice.layerGroups.bot.visible = chkLayerBot.checked;
});
chkLayerSilk.addEventListener('change', () => {
  if (demoDevice) demoDevice.layerGroups.silk.visible = chkLayerSilk.checked;
});
chkDemoLid.addEventListener('change', () => {
  if (demoDevice) demoDevice.lidGroup.visible = chkDemoLid.checked;
});
chkDemoBase.addEventListener('change', () => {
  if (demoDevice) demoDevice.baseGroup.visible = chkDemoBase.checked;
});
chkDemoXray.addEventListener('change', applyDemoOpacity);
rngDemoOpacity.addEventListener('input', applyDemoOpacity);

/** Pick a measure point, place a markup pin, or select a part on a real
 *  click (not an orbit drag). Pin mode wins over measure mode, which
 *  wins over selection; a plain click on empty space deselects. */
renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!pointerDownPos) return;
  const moved = Math.hypot(e.clientX - pointerDownPos[0], e.clientY - pointerDownPos[1]);
  pointerDownPos = null;
  if (moved > 6 || !current) return;
  if (pinMode) {
    const hitPoint = pickMeasurePoint(e.clientX, e.clientY);
    if (!hitPoint) {
      setStatus('Pin: no surface under that click — try a point on the model.');
      return;
    }
    const pin = markup.addPinAt(hitPoint, inpMarkupNote.value);
    inpMarkupNote.value = '';
    markup.note = '';
    setStatus(`Pin ${pin.n} placed at (${pin.pos.join(', ')}) mm.`);
    return;
  }
  if (measureMode) {
    const hitPoint = pickMeasurePoint(e.clientX, e.clientY);
    if (!hitPoint) {
      setStatus('Measure: no surface under that click — try a point on the model.');
      return;
    }
    if (measurePoints.length === 2) {
      // A third click starts a new measurement; the completed one stays in
      // the history list.
      measurePoints = [];
      activeMeasureId = null;
    }
    measurePoints.push(hitPoint);
    if (measurePoints.length === 2) {
      const entry: MeasureEntry = {
        id: measureNextId,
        p1: measurePoints[0].clone(),
        p2: measurePoints[1].clone(),
        distanceMm: measurePoints[0].distanceTo(measurePoints[1]),
      };
      measureNextId += 1;
      measureHistory.push(entry);
      activeMeasureId = entry.id;
      renderMeasureHistory();
    }
    rebuildMeasureGraphics();
    refreshMeasureDisplay();
    const d = measureDistanceMm();
    if (d !== null && current) {
      setStatus(
        `Measured ${formatDistance(d)} (${fmt(d)} mm).`,
        `${fmt(current.model.triangles)} triangles · ${formatDims(current.bboxMm)}`,
      );
    }
    return;
  }
  selectMesh(pickMesh(e.clientX, e.clientY));
});
selUnits.addEventListener('change', () => {
  units = selUnits.value as Unit;
  refreshFilePanel();
  refreshMeasureDisplay();
  renderMeasureHistory();
  if (current) {
    setStatus(statusText.textContent ?? '', `${fmt(current.model.triangles)} triangles · ${formatDims(current.bboxMm)}`);
  }
});

selDeflection.addEventListener('change', () => {
  deflectionKey = selDeflection.value;
  if (!current || !lastBrep) {
    setStatus('Ready — detail applies to the next STEP / IGES / BREP file.');
    return;
  }
  if (loadInProgress) {
    setStatus('Still loading — wait for the current load to finish.');
    return;
  }
  const { file, format } = lastBrep;
  const label = current.formatLabel;
  const fileName = current.fileName;
  const t0 = performance.now();
  setStatus(`Re-tessellating ${fileName} (${DEFLECTION_PRESETS[deflectionKey].label} detail)…`);
  void (async () => {
    loadInProgress = true;
    showLoadOverlay(fileName, `Re-tessellating ${fileName}…`);
    try {
      const parsed = await parseBrep(
        format,
        await file.arrayBuffer(),
        DEFLECTION_PRESETS[deflectionKey].params,
        (stage) => setLoadStage(loadStageLabel(stage, fileName, true)),
      );
      // Yield once so "Building model…" paints before the synchronous
      // mesh build blocks the main thread.
      setLoadStage(loadStageLabel('building', fileName, true));
      await new Promise((r) => setTimeout(r, 0));
      const model = brepToModel(parsed, label);
      if (model.triangles === 0) {
        showToast(`Re-tessellation produced no triangles — keeping the previous mesh.`, 'error');
        return;
      }
      scene.remove(current!.model.object);
      current!.model.object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) m.dispose();
        }
      });
      current!.model = model;
      current!.bboxMm = new THREE.Box3().setFromObject(model.object);
      scene.add(model.object);
      fitToView();
      rebuildPartList();
      refreshFilePanel();
      applyClipping();
      refreshSectionControls();
      setupExplodeForCurrent();
      setupMarkupForCurrent();
      loadMs = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 0));
      runAnalysis();
      setStatus(
        `Re-tessellated ${fileName} (${DEFLECTION_PRESETS[deflectionKey].label}) in ${loadMs} ms.`,
        `${fmt(model.triangles)} triangles · ${formatDims(current!.bboxMm)}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === BREP_LOAD_CANCELLED) {
        // Deliberate cancel: keep the previous mesh, no toast.
        setStatus('Re-tessellation cancelled.');
        return;
      }
      showToast(`Re-tessellation failed:\n${msg}`);
      setStatus(`Re-tessellation failed: ${msg}`);
    } finally {
      loadInProgress = false;
      hideLoadOverlay();
    }
  })();
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth += 1;
  dropOverlay.hidden = false;
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  void openFiles(Array.from(e.dataTransfer?.files ?? []));
});

// ---------- test hook (used by the headless verification, not by the UI) ----------
interface ViewerState {
  loaded: boolean;
  fileName: string | null;
  format: string | null;
  triangles: number;
  vertices: number;
  bboxMm: [number, number, number] | null;
  /** Bbox minimum corner in mm (world coordinates). */
  bboxMinMm: [number, number, number] | null;
  /** Bbox maximum corner in mm (world coordinates). */
  bboxMaxMm: [number, number, number] | null;
  parts: number;
  partNames: string[];
  /** First-material colour of each part, '#rrggbb' (null when unavailable). */
  partColors: (string | null)[];
  /** Milliseconds the current model took to load (parse + build). */
  loadMs: number;
  /** Current tessellation-detail key (coarse | medium | fine). */
  deflection: string;
  status: string;
  section: { enabled: boolean; axis: string; offsetMm: number; flipped: boolean; capped: boolean; capColor: string };
  measure: {
    mode: boolean;
    points: [number, number, number][];
    distanceMm: number | null;
    history: { id: number; p1: [number, number, number]; p2: [number, number, number]; distanceMm: number }[];
  };
  /** B-rep load progress: stage is the current overlay label ('' when idle). */
  loading: { active: boolean; stage: string; fileName: string | null; elapsedMs: number };
  /** On-device design check (null until run): mesh volume, mass, holes,
   *  largest part, sampled wall, DFM warnings and the plain-language summary. */
  analysis: {
    computed: boolean;
    computeMs: number;
    parts: number;
    totalVolumeMm3: number;
    massG: number;
    material: string;
    densityGcm3: number;
    holes: { diameterMm: number; count: number }[];
    holeCount: number;
    largestPart: { name: string; volumeMm3: number } | null;
    minWallMm: number | null;
    wallSamples: number;
    warnings: string[];
    summary: string;
  } | null;
  /** ECAD board (null unless a Gerber / drill board is open): the layer
   *  stack, board outline bounds, drill hits and per-layer render stats. */
  ecad: {
    layers: {
      fileName: string;
      kind: string;
      side: string | null;
      label: string;
      color: string;
      visible: boolean;
      bboxMm: [number, number, number, number];
      pixelCount: number;
      drillCount: number;
      padCount: number;
      drills: { x: number; y: number; d: number }[];
      warnings: string[];
    }[];
    boardBboxMm: [number, number, number, number];
    outlinePresent: boolean;
    drillCount: number;
    drillSizes: number[];
    drills: { x: number; y: number; d: number }[];
  } | null;
  /** Built-in demo device (null unless it is the loaded model): the 6
   *  computed MCAD↔ECAD cross-checks. */
  demo: {
    loaded: boolean;
    checks: { name: string; measured: string; pass: boolean }[];
    passCount: number;
  } | null;
  /** Markup pins + freehand strokes on the current model. */
  markup: {
    pinMode: boolean;
    pins: { n: number; pos: [number, number, number]; note: string; colour: string }[];
    strokes: { colour: string; pts: [number, number][] }[];
  };
  /** Exploded view: slider value 0–100 and the labelled stage. */
  explode: { value: number; stage: string; demo: boolean; maxOffsetMm: number };
  /** Side panel: true while the panel is hidden. */
  sidebar: { collapsed: boolean };
}
(window as unknown as {
  __viewer: {
    getState: () => ViewerState;
    /** Project a world point (mm) to canvas client coordinates, or null if behind the camera. */
    project: (p: [number, number, number]) => [number, number] | null;
    /** Raycast at client coordinates (same path as a measure click); hit point in mm, or null. */
    raycastAt: (clientX: number, clientY: number) => [number, number, number] | null;
    /** Sample the rasterised ECAD layer at a Gerber coordinate (mm):
     *  [r, g, b, a] (0-255), or null when the point is outside the layer
     *  image or no ECAD board is open. */
    ecadSample: (layerIndex: number, xMm: number, yMm: number) => [number, number, number, number] | null;
    /** Render the current view to a PNG data URL (see snapshotDataUrl). */
    snapshot: () => string | null;
    /** Load the built-in demo device. */
    loadDemo: () => void;
    /** Set the explode slider (0–100) and refresh the UI. */
    setExplode: (value: number) => void;
    /** Show or hide the side panel. */
    setSidebarCollapsed: (collapsed: boolean) => void;
    /** Place a markup pin at a world point (mm); returns the pin. */
    markupAddPin: (p: [number, number, number], note?: string) => { n: number; pos: [number, number, number]; note: string; colour: string };
    /** Serialise the current markup as JSON. */
    markupExport: () => string;
    /** Load markup from JSON; true when it parsed. */
    markupImport: (json: string) => boolean;
    /** Select the part under client coordinates (same path as a plain click). */
    pickPartAt: (clientX: number, clientY: number) => string | null;
  };
}).__viewer = {
  getState: () => {
    const partNames: string[] = [];
    const partColors: (string | null)[] = [];
    current?.model.object.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.sectionStencil) {
        partNames.push(child.name);
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const first = mats[0];
        partColors.push(
          first instanceof THREE.MeshStandardMaterial ? `#${first.color.getHexString()}` : null,
        );
      }
    });
    return {
      loaded: current !== null,
      fileName: current?.fileName ?? null,
      format: current?.formatLabel ?? null,
      triangles: current?.model.triangles ?? 0,
      vertices: current?.model.vertices ?? 0,
      bboxMm: current
        ? (() => {
            const s = new THREE.Vector3();
            current.bboxMm.getSize(s);
            return [s.x, s.y, s.z] as [number, number, number];
          })()
        : null,
      bboxMinMm: current ? [current.bboxMm.min.x, current.bboxMm.min.y, current.bboxMm.min.z] : null,
      bboxMaxMm: current ? [current.bboxMm.max.x, current.bboxMm.max.y, current.bboxMm.max.z] : null,
      parts: current?.model.meshes.length ?? 0,
      partNames,
      partColors,
      loadMs,
      deflection: deflectionKey,
      status: statusText.textContent ?? '',
      section: {
        enabled: sectionEnabled,
        axis: sectionAxis,
        offsetMm: sectionOffsetMm,
        flipped: sectionFlipped,
        /** True while the filled cap face exists (section on + model loaded). */
        capped: sectionCapPlane !== null,
        capColor: `#${SECTION_CAP_COLOR.toString(16).padStart(6, '0')}`,
      },
      measure: {
        mode: measureMode,
        points: measurePoints.map((p) => [p.x, p.y, p.z] as [number, number, number]),
        distanceMm: measureDistanceMm(),
        /** Completed measurements, in order: id, both points and distance (mm). */
        history: measureHistory.map((e) => ({
          id: e.id,
          p1: [e.p1.x, e.p1.y, e.p1.z] as [number, number, number],
          p2: [e.p2.x, e.p2.y, e.p2.z] as [number, number, number],
          distanceMm: e.distanceMm,
        })),
      },
      loading: {
        active: loadInProgress,
        stage: loadStageKey,
        fileName: loadFileName || null,
        elapsedMs: loadInProgress ? Math.round(performance.now() - loadStartedAt) : 0,
      },
      analysis: (() => {
        if (!analysisResult) return null;
        const opts = analysisOptions();
        const holeGroups = new Map<number, number>();
        for (const h of analysisResult.holes) {
          const d = Math.round(h.diameterMm * 100) / 100;
          holeGroups.set(d, (holeGroups.get(d) ?? 0) + 1);
        }
        return {
          computed: true,
          computeMs: analysisResult.computeMs,
          parts: analysisResult.parts.length,
          totalVolumeMm3: analysisResult.totalVolumeMm3,
          massG: massG(analysisResult, opts.densityGcm3),
          material: opts.materialLabel,
          densityGcm3: opts.densityGcm3,
          holes: [...holeGroups.entries()]
            .map(([diameterMm, count]) => ({ diameterMm, count }))
            .sort((a, b) => a.diameterMm - b.diameterMm),
          holeCount: analysisResult.holes.length,
          largestPart: analysisResult.largestPart,
          minWallMm: analysisResult.minWallMm,
          wallSamples: analysisResult.parts.reduce((n, p) => n + p.wallSamples, 0),
          warnings: buildWarnings(analysisResult, opts),
          summary: buildSummary(analysisResult, opts),
        };
      })(),
      ecad: current?.ecad
        ? {
            layers: current.ecad.layers.map((l) => ({
              fileName: l.fileName,
              kind: l.kind,
              side: l.side,
              label: l.label,
              color: l.color,
              visible: l.mesh.visible,
              bboxMm: l.bboxMm,
              pixelCount: l.pixelCount,
              drillCount: l.drills.length,
              padCount: l.padCount,
              drills: l.drills,
              warnings: l.warnings,
            })),
            boardBboxMm: current.ecad.boardBboxMm,
            outlinePresent: current.ecad.outlinePresent,
            drillCount: current.ecad.drills.length,
            drillSizes: current.ecad.drillSizes,
            drills: current.ecad.drills,
          }
        : null,
      demo: demoDevice
        ? {
            loaded: true,
            checks: demoDevice.checks,
            passCount: demoDevice.checks.filter((c) => c.pass).length,
          }
        : null,
      markup: {
        pinMode,
        pins: markup.pins,
        strokes: markup.strokes,
      },
      explode: {
        value: exploder.value,
        stage: explodeStage(exploder.value, demoDevice !== null),
        demo: demoDevice !== null,
        maxOffsetMm: exploder.maxOffset(),
      },
      /** Side panel: true while the panel (parts, measure, section, …) is hidden. */
      sidebar: { collapsed: sidebarCollapsed },
    };
  },
  project: (p) => {
    const v = new THREE.Vector3(p[0], p[1], p[2]).project(camera);
    if (v.z > 1) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    return [rect.left + (v.x * 0.5 + 0.5) * rect.width, rect.top + (-v.y * 0.5 + 0.5) * rect.height];
  },
  raycastAt: (clientX, clientY) => {
    const p = pickMeasurePoint(clientX, clientY);
    return p ? [p.x, p.y, p.z] : null;
  },
  ecadSample: (layerIndex, xMm, yMm) => {
    const layer = current?.ecad?.layers[layerIndex];
    if (!layer) return null;
    return sampleLayerPixel(layer, xMm, yMm);
  },
  snapshot: () => snapshotDataUrl(),
  loadDemo: () => loadDemoDevice(),
  setExplode: (value) => {
    exploder.apply(value);
    refreshExplodeUI();
    updateSectionHelper();
    updateSectionCapPlane();
  },
  /** Show or hide the side panel. */
  setSidebarCollapsed: (collapsed) => setSidebarCollapsed(collapsed),
  markupAddPin: (p, note) => markup.addPinAt(new THREE.Vector3(p[0], p[1], p[2]), note),
  markupExport: () => markup.exportJson(),
  markupImport: (json) => markup.importJson(json),
  pickPartAt: (clientX, clientY) => {
    const mesh = pickMesh(clientX, clientY);
    if (!mesh) return null;
    selectMesh(mesh);
    return mesh.name;
  },
};

markup.colour = selMarkupColour.value;
refreshExplodeUI();
markup.renderList();

setStatus('Ready — drop a file or use Open file.');
