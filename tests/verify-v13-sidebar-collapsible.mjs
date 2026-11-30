// Headless verification for the collapsible side panel (v1.3).
// The panel holds the part info; on a phone it otherwise eats most of
// the 3D preview. Checks: toggle button, desktop default open, phone
// default collapsed, viewport widens when collapsed, panels still work
// after reopening. Run: npm run preview (background) then
// node tests/verify-v13-sidebar-collapsible.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/home/hatch/.cache/puppeteer/chrome-headless-shell-linux64/chrome-headless-shell',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=1280,800'],
});
const consoleErrors = [];
const pageErrors = [];
const PORT = process.env.PORT || '4173';
const BASE = `http://localhost:${PORT}/`;

const results = [];
function check(name, ok, detail = '') {
  results.push({ case: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`);
}
async function freshPage(width, height) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForFunction(() => window.__viewer !== undefined, { timeout: 15000 });
  // Start from a clean slate: no remembered toggle from an earlier run.
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle0', timeout: 30000 });
  await page.waitForFunction(() => window.__viewer !== undefined, { timeout: 15000 });
  return page;
}
async function viewportWidth(page) {
  return page.$eval('#viewport', (el) => el.clientWidth);
}
async function sidebarVisible(page) {
  return page.$eval('#sidebar', (el) => getComputedStyle(el).display !== 'none' && el.offsetWidth > 0);
}

// --- desktop 1280x800: panel open by default, toggle collapses it ---
let page = await freshPage(1280, 800);
let st = await page.evaluate(() => window.__viewer.getState());
check('toggle button exists, labelled Hide panel', (await page.$eval('#btn-panel', (el) => el.textContent)) === 'Hide panel');
check('desktop: sidebar open by default', st.sidebar.collapsed === false && (await sidebarVisible(page)));
const wideOpen = await viewportWidth(page);
check('desktop: viewport leaves room for the 280px panel', wideOpen === 1000, `viewport=${wideOpen}`);
await page.click('#btn-panel');
await new Promise((r) => setTimeout(r, 300));
st = await page.evaluate(() => window.__viewer.getState());
check('toggle collapses the sidebar', st.sidebar.collapsed === true && !(await sidebarVisible(page)));
check('toggle relabels to Show panel', (await page.$eval('#btn-panel', (el) => el.textContent)) === 'Show panel');
const wideClosed = await viewportWidth(page);
check('desktop: viewport takes the full width when collapsed', wideClosed === 1280, `viewport=${wideClosed}`);
await page.click('#btn-panel');
await new Promise((r) => setTimeout(r, 300));
st = await page.evaluate(() => window.__viewer.getState());
check('toggle reopens the sidebar', st.sidebar.collapsed === false && (await sidebarVisible(page)));
check('desktop: viewport back to 1000px after reopening', (await viewportWidth(page)) === 1000);
await page.close();

// --- phone 390x844: panel collapsed by default, full-width preview ---
page = await freshPage(390, 844);
st = await page.evaluate(() => window.__viewer.getState());
check('phone: sidebar collapsed by default', st.sidebar.collapsed === true, JSON.stringify(st.sidebar));
check('phone: sidebar hidden on load', !(await sidebarVisible(page)));
check('phone: viewport is the full screen width', (await viewportWidth(page)) === 390, `viewport=${await viewportWidth(page)}`);
check('phone: toggle still reachable, labelled Show panel', (await page.$eval('#btn-panel', (el) => el.textContent)) === 'Show panel');
await page.screenshot({ path: path.join(SHOTS, 'v13-phone-collapsed.png') });
// Open it: on a phone it overlays, so the viewport must stay full width.
await page.click('#btn-panel');
await new Promise((r) => setTimeout(r, 300));
st = await page.evaluate(() => window.__viewer.getState());
check('phone: toggle opens the sidebar', st.sidebar.collapsed === false && (await sidebarVisible(page)));
check('phone: viewport stays full width with the panel open (overlay)', (await viewportWidth(page)) === 390, `viewport=${await viewportWidth(page)}`);
// Panels still work after reopening: load the demo device, part list fills.
await page.click('#btn-demo');
await page.waitForFunction(() => window.__viewer.getState().loaded, { timeout: 15000 });
st = await page.evaluate(() => window.__viewer.getState());
check('phone: demo device loads with the panel reopened', st.loaded && st.parts > 20, `parts=${st.parts}`);
check('phone: part list shows parts after reopening', (await page.$eval('#part-list', (el) => el.children.length)) > 0);
await page.screenshot({ path: path.join(SHOTS, 'v13-phone-panel-open.png') });
// Collapse again: fit-to-view still works, viewport stays full width.
await page.click('#btn-panel');
await new Promise((r) => setTimeout(r, 300));
await page.click('#btn-fit');
await new Promise((r) => setTimeout(r, 300));
check('phone: fit-to-view works after collapsing again', (await viewportWidth(page)) === 390 && (await page.evaluate(() => window.__viewer.getState())).loaded);
await page.close();

check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 400));
check('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 400));
const failed = results.filter((r) => !r.ok).length;
console.log(failed === 0 ? `\nALL ${results.length} CHECKS PASSED` : `\n${failed}/${results.length} CHECKS FAILED`);
await browser.close();
process.exit(failed === 0 ? 0 : 1);
