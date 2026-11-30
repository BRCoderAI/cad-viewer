// MCAD–ECAD demo device — built-in sample (ported from
// ~/workspace/mcad-ecad-viewer/viewer.js, adapted to this viewer's
// TypeScript + three.js module architecture; no classic-script code
// copied, geometry rebuilt from the same DIM constants).
//
// The device: an 80×50×1.6 mm 4-layer PCB inside an 88×58 mm
// two-part enclosure. 1 scene unit = 1 mm, Y-up, board in the XZ
// plane — the same convention as the rest of this viewer.
//
// The 6 MCAD↔ECAD cross-checks are computed from DIM here, not
// hand-typed, so the panel cannot say PASS for geometry that does
// not fit — the same pattern the source viewer follows.

import * as THREE from 'three';
import type { LoadedModel, MeshStat } from './loaders';

// ---------------------------------------------------------------------------
// Dimensions (mm) — the single source of truth for geometry + checks.
// ---------------------------------------------------------------------------
export const DEMO_DIM = {
  board: { w: 80, d: 50, t: 1.6 }, // PCB, centre at origin
  hole: { dia: 3.2, xy: [[-35, -20], [35, -20], [-35, 20], [35, 20]] as [number, number][] },
  cavity: { w: 84, d: 54 }, // enclosure internal
  enclosure: { w: 88, d: 58, wall: 2, baseH: 13.8, lidT: 2, floorTop: -5.8, lidUnder: 6.0 },
  standoff: { dia: 6, h: 5, xy: [[-35, -20], [35, -20], [-35, 20], [35, 20]] as [number, number][] },
  usb: { w: 9, h: 3.2, centreX: 37.5, centreZ: 0 }, // connector body; top = 0.8 + 3.2 = 4.0
  cutout: { w: 11, h: 4.5, centreY: 2.4 }, // east-wall cutout for USB-C
  keepOut: 5, // mm clear around mounting holes
} as const;

export const DEMO_BOARD_TOP = DEMO_DIM.board.t / 2; // 0.8

export interface DemoPartMeta {
  id: string;
  name: string;
  desc: string;
  /** Which enclosure feature this part matches, if any. */
  match: 'cutout' | 'window' | 'opening' | 'cavity';
  matchText: string;
  pos: [number, number];
  size: [number, number, number];
}

export const DEMO_PARTS: DemoPartMeta[] = [
  { id: 'U1', name: 'U1 — MCU, QFN-48, 7×7 mm', pos: [-5, 0], size: [7, 1.0, 7], match: 'cavity', matchText: 'No enclosure feature — sits inside the cavity, 5.0 mm clear to the lid.', desc: 'Main controller. 1.0 mm tall.' },
  { id: 'Y1', name: 'Y1 — Crystal, 5×3.2 mm', pos: [12, -12], size: [5, 0.8, 3.2], match: 'cavity', matchText: 'No enclosure feature — inside the cavity.', desc: '16 MHz crystal for the MCU.' },
  { id: 'J1', name: 'J1 — USB-C connector', pos: [37.5, 0], size: [7, 3.2, 9], match: 'cutout', matchText: 'Matches the 11 × 4.5 mm cutout in the east wall — 1.0 mm clear per side, 0.65 mm top/bottom.', desc: 'Power + data. Protrudes 1 mm past the board edge, through the wall cutout.' },
  { id: 'J2', name: 'J2 — Battery connector (JST)', pos: [-36, 10], size: [6, 2.5, 4], match: 'cavity', matchText: 'Internal connector — no wall cutout. 3.0 mm clear of the west wall.', desc: '2-pin JST for the battery, inside the enclosure.' },
  { id: 'LED1', name: 'LED1 — Status LED (green)', pos: [-20, -18], size: [2, 1.0, 1.25], match: 'window', matchText: 'Matches the clear window in the lid directly above it.', desc: 'Power / status LED, visible through the lid window.' },
  { id: 'LED2', name: 'LED2 — Status LED (amber)', pos: [-10, -18], size: [2, 1.0, 1.25], match: 'window', matchText: 'Matches the clear window in the lid directly above it.', desc: 'Charging / fault LED, visible through the lid window.' },
  { id: 'SW1', name: 'SW1 — Tactile button, 6×6 mm', pos: [0, 18], size: [6, 2.5, 6], match: 'opening', matchText: 'Matches the 6 × 6 mm opening in the lid — the button is pressable with the lid on.', desc: 'User button, 2.5 mm tall.' },
  { id: 'C1', name: 'C1–C8 — Passives (0805)', pos: [20, 8], size: [2, 0.8, 1.25], match: 'cavity', matchText: 'No enclosure feature — inside the cavity, clear of all keep-outs.', desc: '8× 0805 capacitors / resistors around the MCU. Shown as one group; all are clear of the mounting-hole keep-outs.' },
];

/** Extra 0805 passives around the MCU (part of the C1 group). */
export const DEMO_EXTRA_PASSIVES: [number, number][] = [
  [-16, 6], [8, -4], [24, -6], [-14, -8], [16, 14], [-24, 4], [28, 12], [4, -16],
];

export const DEMO_MATCH_LABEL: Record<DemoPartMeta['match'], string> = {
  cutout: 'Enclosure match: USB-C cutout (east wall)',
  window: 'Enclosure match: lid window',
  opening: 'Enclosure match: lid button opening',
  cavity: 'Enclosure match: inside the cavity (no feature needed)',
};

// ---------------------------------------------------------------------------
// Cross-checks — computed from DIM, tolerances: alignment ≤ 0.2 mm,
// clearance ≥ 0.5 mm.
// ---------------------------------------------------------------------------
export interface DemoCheck {
  name: string;
  measured: string;
  pass: boolean;
}

export function computeDemoChecks(): DemoCheck[] {
  const DIM = DEMO_DIM;
  const dist = ([x1, z1]: readonly [number, number], [x2, z2]: readonly [number, number]) =>
    Math.hypot(x1 - x2, z1 - z2);
  const checks: DemoCheck[] = [];
  { // 1. mounting holes vs standoffs — same XY by construction
    const off = Math.max(...DIM.hole.xy.map((h, i) => dist(h, DIM.standoff.xy[i])));
    checks.push({ name: 'Mounting holes ↔ standoffs', measured: `offset ${off.toFixed(2)} mm (limit ≤ 0.2 mm)`, pass: off <= 0.2 });
  }
  { // 2. USB-C vs cutout
    const side = (DIM.cutout.w - DIM.usb.w) / 2;
    const vert = (DIM.cutout.h - DIM.usb.h) / 2;
    const min = Math.min(side, vert);
    checks.push({ name: 'USB-C ↔ wall cutout', measured: `${min.toFixed(2)} mm min. clear (${side.toFixed(2)} side, ${vert.toFixed(2)} top/bottom; limit ≥ 0.5 mm)`, pass: min >= 0.5 });
  }
  { // 3. board outline vs cavity
    const sx = (DIM.cavity.w - DIM.board.w) / 2;
    const sz = (DIM.cavity.d - DIM.board.d) / 2;
    checks.push({ name: 'Board outline ↔ cavity', measured: `${sx.toFixed(1)} mm / side (X), ${sz.toFixed(1)} mm / side (Z); limit ≥ 0.5 mm`, pass: Math.min(sx, sz) >= 0.5 });
  }
  { // 4. tallest part vs lid
    const clear = DIM.enclosure.lidUnder - (DEMO_BOARD_TOP + DIM.usb.h);
    checks.push({ name: 'Tallest part (USB-C) ↔ lid', measured: `${clear.toFixed(1)} mm clear (top 4.0 mm, lid underside 6.0 mm; limit ≥ 0.5 mm)`, pass: clear >= 0.5 });
  }
  { // 5. keep-out around mounting holes (named parts + extra passives)
    const pts = [...DEMO_PARTS.map((p) => p.pos), ...DEMO_EXTRA_PASSIVES];
    const minD = Math.min(...pts.flatMap((p) => DIM.hole.xy.map((h) => dist(p, h))));
    checks.push({ name: 'Keep-out: parts vs mounting holes', measured: `nearest part ${minD.toFixed(1)} mm from a hole centre (limit ≥ ${DIM.keepOut} mm)`, pass: minD >= DIM.keepOut });
  }
  { // 6. battery connector vs west wall (internal, no cutout)
    const j2 = DEMO_PARTS.find((p) => p.id === 'J2')!;
    const westEdge = j2.pos[0] - j2.size[0] / 2;
    const clear = westEdge - -(DIM.cavity.w / 2); // cavity west inner wall at -42, connector west edge at -39
    checks.push({ name: 'Battery connector ↔ west wall', measured: `${clear.toFixed(1)} mm clear, internal — no cutout needed`, pass: clear >= 0.5 });
  }
  return checks;
}

// ---------------------------------------------------------------------------
// Geometry — built from DIM with three.js primitives (the source demo's
// approach: no real KiCad/STEP import; the board and enclosure are
// dimension-true primitives, not a loaded file).
// ---------------------------------------------------------------------------
export interface DemoDevice {
  model: LoadedModel;
  /** Assembly groups, for the explode view (lid +35, PCB +18). */
  baseGroup: THREE.Group;
  pcbGroup: THREE.Group;
  lidGroup: THREE.Group;
  /** PCB copper/silk layer groups, for the layer toggles. */
  layerGroups: Record<'top' | 'in1' | 'in2' | 'bot' | 'silk', THREE.Group>;
  /** Shared enclosure material (opacity / X-ray act on this). */
  enclosureMaterial: THREE.MeshStandardMaterial;
  /** Wireframe frames shown when the matching part is selected. */
  cutoutFrame: THREE.Mesh;
  openingFrame: THREE.Mesh;
  windowGroup: THREE.Group;
  /** Clickable component meshes (userData.demoPartId set). */
  clickables: THREE.Mesh[];
  checks: DemoCheck[];
}

function boxMesh(
  w: number, h: number, d: number, colour: number,
  opts: { x?: number; y?: number; z?: number; rough?: number; metal?: number; transparent?: boolean; opacity?: number; name?: string } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({
      color: colour, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0.1,
      transparent: !!opts.transparent, opacity: opts.opacity ?? 1,
    }),
  );
  m.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
  if (opts.name) m.name = opts.name;
  return m;
}

function cylMesh(
  r: number, h: number, colour: number,
  opts: { x?: number; y?: number; z?: number; rough?: number; metal?: number; transparent?: boolean; opacity?: number; name?: string } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, h, 32),
    new THREE.MeshStandardMaterial({
      color: colour, roughness: opts.rough ?? 0.5, metalness: opts.metal ?? 0.3,
      transparent: !!opts.transparent, opacity: opts.opacity ?? 1,
    }),
  );
  m.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
  if (opts.name) m.name = opts.name;
  return m;
}

function labelSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.font = 'bold 36px sans-serif';
  g.textAlign = 'center';
  g.fillText(text, 128, 44);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
  s.scale.set(10, 2.5, 1);
  return s;
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex();
  if (index) return index.count / 3;
  const pos = geometry.getAttribute('position');
  return pos ? pos.count / 3 : 0;
}

export function buildDemoDevice(): DemoDevice {
  const DIM = DEMO_DIM;
  const E = DIM.enclosure;
  const object = new THREE.Group();
  object.name = 'Demo device — PCB in enclosure';

  const baseGroup = new THREE.Group();
  baseGroup.name = 'Enclosure base';
  const pcbGroup = new THREE.Group();
  pcbGroup.name = 'PCB assembly';
  const lidGroup = new THREE.Group();
  lidGroup.name = 'Enclosure lid';
  object.add(baseGroup, pcbGroup, lidGroup);

  const encMat = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, roughness: 0.55, metalness: 0.05, transparent: true, opacity: 1 });
  const encBox = (w: number, h: number, d: number, x: number, y: number, z: number, name: string): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), encMat);
    m.position.set(x, y, z);
    m.name = name;
    return m;
  };

  // --- enclosure base, with a real USB-C cutout in the east wall ---
  baseGroup.add(encBox(E.w, 2, E.d, 0, -6.8, 0, 'Base floor')); // floor: top at -5.8
  baseGroup.add(encBox(E.w, 13.8, E.wall, 0, -0.9, -(E.d / 2 - 1), 'Base north wall'));
  baseGroup.add(encBox(E.w, 13.8, E.wall, 0, -0.9, E.d / 2 - 1, 'Base south wall'));
  baseGroup.add(encBox(E.wall, 13.8, E.d - 2 * E.wall, -(E.w / 2 - 1), -0.9, 0, 'Base west wall'));
  const ex = E.w / 2 - 1;
  const cu = DIM.cutout;
  baseGroup.add(encBox(E.wall, 13.8, 21.5, ex, -0.9, -16.25, 'Base east wall N')); // z -27 … -5.5
  baseGroup.add(encBox(E.wall, 13.8, 21.5, ex, -0.9, 16.25, 'Base east wall S')); // z 5.5 … 27
  baseGroup.add(encBox(E.wall, 7.95, 11, ex, -3.825, 0, 'Base east wall below cutout')); // y -7.8 … 0.15
  baseGroup.add(encBox(E.wall, 1.35, 11, ex, 5.325, 0, 'Base east wall above cutout')); // y 4.65 … 6.0

  const cutoutFrame = boxMesh(0.6, cu.h + 1.5, cu.w + 1.5, 0xffd166, { x: ex, y: cu.centreY, z: 0, name: 'USB-C cutout frame' });
  cutoutFrame.material = new THREE.MeshBasicMaterial({ color: 0xffd166, wireframe: true });
  cutoutFrame.visible = false;
  cutoutFrame.userData.demoFrame = true; // highlight frame: not a part, excluded from the bbox
  baseGroup.add(cutoutFrame);

  // Standoffs (brass), tops at board bottom -0.8
  const standoffGroup = new THREE.Group();
  standoffGroup.name = 'Standoffs';
  for (const [x, z] of DIM.standoff.xy) {
    standoffGroup.add(cylMesh(DIM.standoff.dia / 2, DIM.standoff.h, 0xb5a642, { x, y: -0.8 - DIM.standoff.h / 2, z, metal: 0.8, rough: 0.35, name: 'Standoff' }));
    standoffGroup.add(cylMesh(1.1, 0.6, 0x888888, { x, y: -0.8 - 0.3, z, metal: 0.9, name: 'Standoff screw' }));
  }
  baseGroup.add(standoffGroup);

  // --- lid (plate with LED windows + button opening) ---
  const lidY = E.lidUnder + E.lidT / 2; // 7.0
  lidGroup.add(encBox(E.w, E.lidT, 44, 0, lidY, -7, 'Lid north strip')); // z -29 … 15
  lidGroup.add(encBox(E.w, E.lidT, 8, 0, lidY, 25, 'Lid south strip')); // z 21 … 29
  lidGroup.add(encBox(41, E.lidT, 6, -23.5, lidY, 18, 'Lid middle west')); // x -44 … -3
  lidGroup.add(encBox(41, E.lidT, 6, 23.5, lidY, 18, 'Lid middle east')); // x 3 … 44
  const windowGroup = new THREE.Group();
  windowGroup.name = 'Lid LED windows';
  for (const p of DEMO_PARTS.filter((p) => p.id.startsWith('LED'))) {
    windowGroup.add(cylMesh(1.6, 2.2, 0x9fd8ff, { x: p.pos[0], y: lidY, z: p.pos[1], transparent: true, opacity: 0.55, rough: 0.1, metal: 0, name: `${p.id} window` }));
  }
  lidGroup.add(windowGroup);
  const openingFrame = boxMesh(7.5, 0.6, 7.5, 0xffd166, { x: 0, y: lidY + 1, z: 18, name: 'Button opening frame' });
  openingFrame.material = new THREE.MeshBasicMaterial({ color: 0xffd166, wireframe: true });
  openingFrame.visible = false;
  openingFrame.userData.demoFrame = true; // highlight frame: not a part, excluded from the bbox
  lidGroup.add(openingFrame);

  // --- PCB ---
  const pcb = boxMesh(DIM.board.w, DIM.board.t, DIM.board.d, 0x0d6e3f, { rough: 0.5, name: 'PCB 80×50×1.6 (4-layer FR-4)' });
  pcbGroup.add(pcb);
  for (const [x, z] of DIM.hole.xy) {
    pcbGroup.add(cylMesh(DIM.hole.dia / 2, DIM.board.t + 0.1, 0x111111, { x, y: 0, z, name: 'Mounting hole Ø3.2' }));
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.5, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.9, roughness: 0.3 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, DEMO_BOARD_TOP + 0.05, z);
    ring.name = 'Mounting hole annular ring';
    pcbGroup.add(ring);
  }

  // Copper layers
  const layerGroups: DemoDevice['layerGroups'] = {
    top: new THREE.Group(), in1: new THREE.Group(), in2: new THREE.Group(),
    bot: new THREE.Group(), silk: new THREE.Group(),
  };
  layerGroups.top.name = 'Top copper (L1)';
  layerGroups.in1.name = 'Inner plane (L2, GND)';
  layerGroups.in2.name = 'Inner plane (L3, 3V3)';
  layerGroups.bot.name = 'Bottom copper (L4)';
  layerGroups.silk.name = 'Silkscreen + designators';
  const copper = 0xb87333;
  const trace = (g: THREE.Group, x1: number, z1: number, x2: number, z2: number, y: number): void => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const t = boxMesh(len, 0.08, 0.5, copper, { x: (x1 + x2) / 2, y, z: (z1 + z2) / 2, metal: 0.8, rough: 0.35, name: 'Copper trace' });
    t.rotation.y = -Math.atan2(dz, dx);
    g.add(t);
  };
  const topY = DEMO_BOARD_TOP + 0.06;
  const botY = -DEMO_BOARD_TOP - 0.06;
  trace(layerGroups.top, -5, 0, 12, -12, topY);
  trace(layerGroups.top, -5, 0, 37.5, 0, topY);
  trace(layerGroups.top, -5, 0, -36, 10, topY);
  trace(layerGroups.top, 12, -12, 20, 8, topY);
  trace(layerGroups.top, -20, -18, -5, 0, topY);
  trace(layerGroups.top, 0, 18, -5, 0, topY);
  trace(layerGroups.bot, -5, 0, 12, -12, botY);
  trace(layerGroups.bot, -5, 0, -20, -18, botY);
  trace(layerGroups.bot, 20, 8, 37.5, 0, botY);
  layerGroups.in1.add(boxMesh(78, 0.1, 48, 0x2f6f4f, { y: 0.27, transparent: true, opacity: 0.85, name: 'GND plane' }));
  layerGroups.in2.add(boxMesh(78, 0.1, 48, 0x8a6d1b, { y: -0.27, transparent: true, opacity: 0.85, name: '3V3 plane' }));
  for (const p of DEMO_PARTS) {
    const [w, , d] = p.size;
    const o = boxMesh(w + 1.2, 0.05, d + 1.2, 0xffffff, { x: p.pos[0], y: topY + 0.03, z: p.pos[1], name: `${p.id} silkscreen` });
    o.material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    layerGroups.silk.add(o);
    const s = labelSprite(p.id);
    s.position.set(p.pos[0], DEMO_BOARD_TOP + 2.2, p.pos[1] + p.size[2] / 2 + 2.5);
    layerGroups.silk.add(s);
  }
  Object.values(layerGroups).forEach((g) => pcbGroup.add(g));

  // Components (clickable)
  const clickables: THREE.Mesh[] = [];
  for (const p of DEMO_PARTS) {
    const [w, h, d] = p.size;
    const m = boxMesh(w, h, d, p.id === 'J1' ? 0x8a8f98 : p.id === 'LED1' ? 0x2ecc40 : p.id === 'LED2' ? 0xffa500 : p.id === 'J2' ? 0xd8d8d8 : p.id === 'Y1' ? 0xc0c0c0 : p.id === 'C1' ? 0x8b5a2b : 0x222222, {
      x: p.pos[0], y: DEMO_BOARD_TOP + h / 2, z: p.pos[1],
      metal: p.id === 'J1' ? 0.7 : 0.2, rough: 0.45, name: p.name,
    });
    m.userData.demoPartId = p.id;
    pcbGroup.add(m);
    clickables.push(m);
    if (p.id === 'C1') {
      for (const [x, z] of DEMO_EXTRA_PASSIVES) {
        const c = boxMesh(2, 0.8, 1.25, 0x8b5a2b, { x, y: DEMO_BOARD_TOP + 0.4, z, name: 'C1–C8 — Passive (0805)' });
        c.userData.demoPartId = 'C1';
        pcbGroup.add(c);
        clickables.push(c);
      }
    }
    if (p.id === 'J1') {
      const t = boxMesh(2, 0.8, 6, 0x1a1a1a, { x: 40.2, y: DEMO_BOARD_TOP + 1.2, z: 0, name: 'J1 — USB-C tongue' });
      t.userData.demoPartId = 'J1';
      pcbGroup.add(t);
      clickables.push(t);
    }
  }

  // LoadedModel stats, same shape as the file loaders produce.
  const meshes: MeshStat[] = [];
  let triangles = 0;
  let vertices = 0;
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry as THREE.BufferGeometry;
    const tris = Math.round(triangleCount(geometry));
    const verts = geometry.getAttribute('position')?.count ?? 0;
    meshes.push({ name: child.name || 'Part', triangles: tris, vertices: verts });
    triangles += tris;
    vertices += verts;
  });
  const model: LoadedModel = {
    object,
    meshes,
    triangles,
    vertices,
    unitsNote: 'mm — built-in demo device (primitives, not a loaded file)',
  };

  return {
    model, baseGroup, pcbGroup, lidGroup, layerGroups,
    enclosureMaterial: encMat, cutoutFrame, openingFrame, windowGroup,
    clickables, checks: computeDemoChecks(),
  };
}
