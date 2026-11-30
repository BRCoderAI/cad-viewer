// Headless verification for the V12 port: markup pins + freehand,
// snapshot PNG, exploded view, and the built-in MCAD–ECAD demo device.
// Serves dist/ via `vite preview`, drives the real UI, and checks the
// viewer's own state hook + console errors.
// Run: npm run preview (background) then node tests/verify-v12-markup-snapshot-explode.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIX = path.join(ROOT, 'test-fixtures');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/home/hatch/.cache/puppeteer/chrome-headless-shell-linux64/chrome-headless-shell',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=1280,800'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const consoleErrors = [];
const pageErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(String(e)));

const PORT = process.env.PORT || '4173';
const BASE = `http://localhost:${PORT}/`;
await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 30000 });
await page.waitForFunction(() => window.__viewer !== undefined, { timeout: 15000 });

const results = [];
function check(name, ok, detail = '') {
  results.push({ case: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`);
}
async function state() {
  return page.evaluate(() => window.__viewer.getState());
}
const close = (a, b, tol) => Math.abs(a - b) <= tol;
function pngOk(url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,iVBOR')) return false;
  // A blank/degenerate canvas still encodes, but at this viewport a real
  // render is tens of KB; a 1×1 or empty capture is far smaller.
  return url.length > 20000;
}

// --- demo device loads from the UI button ---
await page.click('#btn-demo');
await page.waitForFunction(() => window.__viewer.getState().loaded, { timeout: 15000 });
let st = await state();
check('demo device loads', st.loaded && st.fileName === 'Demo device — PCB in enclosure', `parts=${st.parts} bbox=${JSON.stringify(st.bboxMm)}`);
check(
  'demo bbox is 88 x 15.8 x 58 mm',
  !!st.bboxMm && close(st.bboxMm[0], 88, 0.5) && close(st.bboxMm[1], 15.8, 0.5) && close(st.bboxMm[2], 58, 0.5),
  `bbox=${JSON.stringify(st.bboxMm)}`,
);
check('demo has many parts (enclosure + PCB + components)', st.parts > 20, `parts=${st.parts}`);
check('demo cross-checks 6/6 PASS', !!st.demo && st.demo.passCount === 6 && st.demo.checks.length === 6, JSON.stringify(st.demo?.checks.map((c) => c.pass)));
check(
  'demo checks are computed values, not placeholders',
  !!st.demo && st.demo.checks.some((c) => c.measured.includes('0.65 mm')) && st.demo.checks.some((c) => c.measured.includes('10.0 mm')),
  JSON.stringify(st.demo?.checks.map((c) => c.measured)),
);
const verdict = await page.$eval('#demo-verdict', (el) => el.textContent);
check('demo verdict badge reads 6 / 6', verdict.includes('6 / 6'), verdict);
check('demo panel is visible', await page.$eval('#panel-demo', (el) => !el.hidden));

// --- demo part click shows its enclosure match ---
// The lid occludes J1 from the default camera, so hide it first — the
// same occlusion a user meets; the lid toggle is part of the demo panel.
await page.click('#chk-demo-lid');
const j1 = await page.evaluate(() => window.__viewer.project([37.5, 2, 0]));
check('USB-C projects on screen', j1 !== null, JSON.stringify(j1));
if (j1) {
  await page.mouse.click(j1[0], j1[1]);
  const selText = await page.$eval('#demo-selected', (el) => el.textContent);
  check('clicking J1 shows the cutout match', selText.includes('USB-C cutout'), selText.slice(0, 120));
}

// --- explode: demo stages + measured displacement ---
await page.evaluate(() => window.__viewer.setExplode(100));
st = await state();
check('explode 100 = Fully exploded', st.explode.stage === 'Fully exploded' && st.explode.value === 100, JSON.stringify(st.explode));
check('demo lid lifts 35 mm at full explode', close(st.explode.maxOffsetMm, 35, 0.01), `maxOffsetMm=${st.explode.maxOffsetMm}`);
check('explode stage label in the DOM', (await page.$eval('#explode-stage', (el) => el.textContent)).includes('Fully exploded'));
await page.screenshot({ path: path.join(SHOTS, 'v12-demo-exploded.png') });
await page.evaluate(() => window.__viewer.setExplode(0));
st = await state();
check('assemble returns to Assembled, offset 0', st.explode.stage === 'Assembled' && st.explode.maxOffsetMm === 0, JSON.stringify(st.explode));

// --- markup pin via the real UI (pin mode + click on the model) ---
await page.type('#inp-markup-note', 'Check USB-C clearance');
await page.click('#chk-pin-mode');
const pcbPt = await page.evaluate(() => window.__viewer.project([0, 0.8, 0]));
check('PCB top projects on screen', pcbPt !== null, JSON.stringify(pcbPt));
if (pcbPt) {
  await page.mouse.click(pcbPt[0], pcbPt[1]);
  // Pin mode stays on for the next pin; the click also lands on the model.
}
st = await state();
check('pin placed by clicking the model', st.markup.pins.length === 1, JSON.stringify(st.markup.pins));
check('pin carries the typed note', st.markup.pins[0]?.note === 'Check USB-C clearance', JSON.stringify(st.markup.pins[0]));
check('pin is listed in the markup list', (await page.$eval('#markup-list', (el) => el.textContent)).includes('Check USB-C clearance'));
// Jump button moves the camera target to the pin.
await page.evaluate(() => window.__viewer.markupAddPin([37.5, 4, 0], 'USB-C top'));
st = await state();
check('second pin via hook is numbered 2', st.markup.pins.length === 2 && st.markup.pins[1].n === 2, JSON.stringify(st.markup.pins.map((p) => p.n)));

// --- freehand drawing on the overlay ---
await page.click('#chk-pin-mode'); // pin mode off (toggle)
await page.click('#chk-draw-mode');
const vp = await (await page.$('#viewport')).boundingBox();
await page.mouse.move(vp.x + 400, vp.y + 300);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(vp.x + 400 + i * 8, vp.y + 300 + i * 3);
await page.mouse.up();
st = await state();
check('freehand stroke recorded', st.markup.strokes.length === 1 && st.markup.strokes[0].pts.length > 5, `strokes=${st.markup.strokes.length} pts=${st.markup.strokes[0]?.pts.length}`);

// --- snapshot: non-blank PNG, with markup + exploded state ---
await page.evaluate(() => window.__viewer.setExplode(100));
const snap1 = await page.evaluate(() => window.__viewer.snapshot());
check('snapshot is a real PNG data URL, not blank', pngOk(snap1), `length=${snap1?.length}`);
await page.screenshot({ path: path.join(SHOTS, 'v12-demo-exploded-markup.png') });
// Section on + snapshot: still a real render, no errors.
await page.click('#btn-section');
const snap2 = await page.evaluate(() => window.__viewer.snapshot());
check('snapshot with section on is a real PNG', pngOk(snap2), `length=${snap2?.length}`);
check('sectioned snapshot differs from the unexploded one', snap2 !== snap1);
await page.click('#btn-section'); // section off again
await page.evaluate(() => window.__viewer.setExplode(0));

// --- markup export / import round-trip ---
const exported = await page.evaluate(() => window.__viewer.markupExport());
check('markup export is JSON with both pins', exported.includes('"n": 1') && exported.includes('Check USB-C clearance'), exported.slice(0, 120));
await page.click('#btn-markup-clear');
st = await state();
check('clear markup empties pins and strokes', st.markup.pins.length === 0 && st.markup.strokes.length === 0);
const imported = await page.evaluate((json) => window.__viewer.markupImport(json), exported);
st = await state();
check('markup import restores pins and strokes', imported && st.markup.pins.length === 2 && st.markup.strokes.length === 1, `pins=${st.markup.pins.length} strokes=${st.markup.strokes.length}`);

// --- markup survives a reload (localStorage, keyed by model) ---
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__viewer !== undefined, { timeout: 15000 });
await page.click('#btn-demo');
await page.waitForFunction(() => window.__viewer.getState().loaded, { timeout: 15000 });
st = await state();
check('markup restored after reload', st.markup.pins.length === 2 && st.markup.strokes.length === 1, `pins=${st.markup.pins.length} strokes=${st.markup.strokes.length}`);
await page.click('#btn-markup-clear');

// --- real STEP: explode works on a loaded multi-part model ---
const input = await page.$('#file-input');
await input.uploadFile(path.join(FIX, 'micro_servo.step'));
await page.waitForFunction(() => window.__viewer.getState().loaded && window.__viewer.getState().parts === 6, { timeout: 60000 });
st = await state();
check('servo STEP loads (6 parts)', st.loaded && st.parts === 6, `parts=${st.parts}`);
check('demo panel hides for a file model', await page.$eval('#panel-demo', (el) => el.hidden));
await page.evaluate(() => window.__viewer.setExplode(100));
st = await state();
check('servo explodes: stage Fully exploded', st.explode.stage === 'Fully exploded', JSON.stringify(st.explode));
check(
  'servo explode offset is 35% of longest side (~10.9 mm)',
  close(st.explode.maxOffsetMm, 31.3 * 0.35, 1.0),
  `maxOffsetMm=${st.explode.maxOffsetMm}`,
);
const snap3 = await page.evaluate(() => window.__viewer.snapshot());
check('snapshot of exploded servo is a real PNG', pngOk(snap3), `length=${snap3?.length}`);
await page.screenshot({ path: path.join(SHOTS, 'v12-servo-exploded.png') });
// Plain click selects a part (and does not place a pin or a measure point).
const servoPt = await page.evaluate(() => window.__viewer.project([6, 0.3, -9.4]));
if (servoPt) await page.mouse.click(servoPt[0], servoPt[1]);
const selected = await page.evaluate(() => document.querySelector('#part-list li.selected')?.textContent ?? null);
check('plain click selects a part in the list', selected !== null, selected ?? 'none selected');
await page.evaluate(() => window.__viewer.setExplode(0));

// --- single-part model: explode disabled ---
await page.click('#btn-clear');
await input.uploadFile(path.join(FIX, 'micro_servo.stl'));
await page.waitForFunction(() => window.__viewer.getState().loaded, { timeout: 30000 });
check('explode controls disable for a single-part model', await page.$eval('#rng-explode', (el) => el.disabled));

console.log(`\nconsole errors: ${JSON.stringify(consoleErrors)}`);
console.log(`page errors: ${JSON.stringify(pageErrors)}`);
check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed, ${failed.length} failed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
