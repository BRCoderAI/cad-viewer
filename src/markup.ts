// Markup — annotation pins on the 3D model, freehand drawing overlay,
// persistence and JSON export/import (ported from
// ~/workspace/mcad-ecad-viewer/viewer.js, adapted to this viewer's
// TypeScript architecture; no classic-script code copied).
//
// Pins are numbered sprites + dots in the 3D scene, so they stick to
// the picked point, survive orbiting, and are included in snapshots
// (they render into the WebGL canvas). Freehand strokes live on a 2D
// overlay canvas above the viewport and are composited into the
// snapshot PNG. Both are saved in localStorage, keyed by model, and
// survive a reload; export/import moves them as JSON.
//
// Limits, stated honestly: pins are world-space points on the model
// as loaded — exploding the model, sectioning it, or loading a
// different model does not move the pins with the parts. A pin's
// note is plain text (max 120 chars, as in the source).

import * as THREE from 'three';

export interface MarkupPin {
  n: number;
  pos: [number, number, number];
  note: string;
  colour: string;
}

export interface MarkupStroke {
  colour: string;
  pts: [number, number][];
}

const LS_KEY = 'cad-viewer-markup-v1';
const MAX_NOTE = 120;

interface StoredMarkup {
  version: 1;
  models: Record<string, { pins: MarkupPin[]; strokes: MarkupStroke[] }>;
}

function readStore(): StoredMarkup {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return { version: 1, models: {} };
    const parsed = JSON.parse(raw) as StoredMarkup;
    if (parsed && typeof parsed.models === 'object') return parsed;
  } catch {
    // Corrupt store: start clean rather than failing the viewer.
  }
  return { version: 1, models: {} };
}

function writeStore(store: StoredMarkup): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    // Storage full / unavailable (private mode): markup still works
    // for this session, it just does not survive a reload.
  }
}

export interface MarkupCallbacks {
  /** Jump the camera target to a pin (main owns the controls). */
  onJump: (pos: [number, number, number]) => void;
  /** Called after any pin/stroke change (list + persistence hooks). */
  onChange: () => void;
}

export class Markup {
  pins: MarkupPin[] = [];
  strokes: MarkupStroke[] = [];
  /** Model the in-memory markup belongs to ('' when none). */
  modelKey = '';

  private group = new THREE.Group();
  private drawCanvas: HTMLCanvasElement;
  private listEl: HTMLElement;
  private cb: MarkupCallbacks;
  private currentStroke: MarkupStroke | null = null;
  /** Pin/dot scale, set per model so pins stay readable on any size. */
  private pinScale = 1;
  private drawMode = false;

  constructor(scene: THREE.Scene, drawCanvas: HTMLCanvasElement, listEl: HTMLElement, cb: MarkupCallbacks) {
    this.drawCanvas = drawCanvas;
    this.listEl = listEl;
    this.cb = cb;
    this.group.name = 'Markup pins';
    scene.add(this.group);

    this.drawCanvas.addEventListener('pointerdown', (e) => {
      if (!this.drawMode) return;
      e.preventDefault();
      this.currentStroke = { colour: this.colour, pts: [this.drawPos(e)] };
      this.drawCanvas.setPointerCapture(e.pointerId);
    });
    this.drawCanvas.addEventListener('pointermove', (e) => {
      if (!this.currentStroke) return;
      const pt = this.drawPos(e);
      this.currentStroke.pts.push(pt);
      const g = this.drawCanvas.getContext('2d');
      if (!g) return;
      g.strokeStyle = this.currentStroke.colour;
      g.lineWidth = 3;
      g.lineCap = 'round';
      g.beginPath();
      const prev = this.currentStroke.pts[this.currentStroke.pts.length - 2];
      g.moveTo(prev[0], prev[1]);
      g.lineTo(pt[0], pt[1]);
      g.stroke();
    });
    const endStroke = (): void => {
      if (!this.currentStroke) return;
      if (this.currentStroke.pts.length > 1) this.strokes.push(this.currentStroke);
      this.currentStroke = null;
      this.save();
      this.renderList();
      this.cb.onChange();
    };
    this.drawCanvas.addEventListener('pointerup', endStroke);
    this.drawCanvas.addEventListener('pointercancel', endStroke);
  }

  // -- configuration set by main -------------------------------------------
  colour = '#ffb000';
  note = '';

  /** Size the overlay canvas to the viewport (CSS pixels × dpr). */
  sizeDrawLayer(widthCss: number, heightCss: number, dpr: number): void {
    this.drawCanvas.width = Math.max(1, Math.round(widthCss * dpr));
    this.drawCanvas.height = Math.max(1, Math.round(heightCss * dpr));
    const g = this.drawCanvas.getContext('2d');
    if (g) g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redrawStrokes();
  }

  setDrawMode(on: boolean): void {
    this.drawMode = on;
    this.drawCanvas.classList.toggle('active', on);
  }

  /** Scale pins to the model: a 1.2 mm dot is invisible on a 1 m part. */
  setPinScale(maxDimMm: number): void {
    this.pinScale = THREE.MathUtils.clamp(maxDimMm / 50, 0.4, 4);
    this.rebuildPins();
  }

  // -- pins ------------------------------------------------------------------
  addPinAt(point: THREE.Vector3, note?: string): MarkupPin {
    const n = this.pins.length ? Math.max(...this.pins.map((p) => p.n)) + 1 : 1;
    const pin: MarkupPin = {
      n,
      pos: [+point.x.toFixed(1), +point.y.toFixed(1), +point.z.toFixed(1)],
      note: (note ?? this.note).slice(0, MAX_NOTE).trim(),
      colour: this.colour,
    };
    this.pins.push(pin);
    this.note = '';
    this.save();
    this.rebuildPins();
    this.renderList();
    this.cb.onChange();
    return pin;
  }

  deletePin(pin: MarkupPin): void {
    this.pins = this.pins.filter((p) => p !== pin);
    this.save();
    this.rebuildPins();
    this.renderList();
    this.cb.onChange();
  }

  editPin(pin: MarkupPin): void {
    const v = window.prompt(`Edit note for pin ${pin.n}:`, pin.note || '');
    if (v === null) return;
    pin.note = v.slice(0, MAX_NOTE);
    this.save();
    this.renderList();
    this.cb.onChange();
  }

  private pinSprite(n: number, colour: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const g = c.getContext('2d')!;
    g.fillStyle = colour;
    g.beginPath();
    g.arc(48, 48, 42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 44px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), 48, 50);
    const t = new THREE.CanvasTexture(c);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
    sp.scale.set(7 * this.pinScale, 7 * this.pinScale, 1);
    return sp;
  }

  rebuildPins(): void {
    // Dispose sprite textures/materials; the dot geometry is per-pin
    // and cheap, but dispose it too so repeated rebuilds do not leak.
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.Sprite) {
        (child.material.map as THREE.Texture | null)?.dispose();
        child.material.dispose();
      } else if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }
    for (const pin of this.pins) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(1.2 * this.pinScale, 16, 16),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(pin.colour || '#ffb000') }),
      );
      dot.position.set(...pin.pos);
      this.group.add(dot);
      const sp = this.pinSprite(pin.n, pin.colour || '#ffb000');
      sp.position.set(pin.pos[0], pin.pos[1] + 4 * this.pinScale, pin.pos[2]);
      this.group.add(sp);
    }
  }

  // -- freehand ---------------------------------------------------------------
  private drawPos(e: PointerEvent): [number, number] {
    const r = this.drawCanvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  redrawStrokes(): void {
    const g = this.drawCanvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, this.drawCanvas.width, this.drawCanvas.height);
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const st of this.strokes) {
      if (st.pts.length < 2) continue;
      g.strokeStyle = st.colour || '#ffb000';
      g.beginPath();
      g.moveTo(st.pts[0][0], st.pts[0][1]);
      st.pts.slice(1).forEach((pt) => g.lineTo(pt[0], pt[1]));
      g.stroke();
    }
  }

  // -- list UI ------------------------------------------------------------------
  renderList(): void {
    this.listEl.innerHTML = '';
    if (this.pins.length === 0 && this.strokes.length === 0) {
      const p = document.createElement('p');
      p.className = 'small muted';
      p.textContent = 'No markup yet — turn on “Add pin”, type a note, tap the model.';
      this.listEl.appendChild(p);
      return;
    }
    for (const pin of this.pins) {
      const d = document.createElement('div');
      d.className = 'markup-item';
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(pin.n);
      num.style.background = pin.colour || '#ffb000';
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = pin.note || '(no note)';
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = 'Jump';
      go.addEventListener('click', () => this.cb.onJump(pin.pos));
      const ed = document.createElement('button');
      ed.type = 'button';
      ed.textContent = 'Edit';
      ed.addEventListener('click', () => this.editPin(pin));
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Delete';
      del.addEventListener('click', () => this.deletePin(pin));
      d.append(num, note, go, ed, del);
      this.listEl.appendChild(d);
    }
    if (this.strokes.length > 0) {
      const p = document.createElement('p');
      p.className = 'small muted';
      p.textContent = `${this.strokes.length} freehand stroke(s) on the view.`;
      this.listEl.appendChild(p);
    }
  }

  // -- persistence + export/import ----------------------------------------------
  clearAll(): void {
    this.pins = [];
    this.strokes = [];
    this.save();
    this.rebuildPins();
    this.redrawStrokes();
    this.renderList();
    this.cb.onChange();
  }

  /** Load the stored markup for a model ('' = no model: clear the scene). */
  loadForModel(modelKey: string): void {
    this.modelKey = modelKey;
    const stored = modelKey ? readStore().models[modelKey] : undefined;
    this.pins = stored?.pins ?? [];
    this.strokes = stored?.strokes ?? [];
    this.rebuildPins();
    this.redrawStrokes();
    this.renderList();
  }

  save(): void {
    if (!this.modelKey) return;
    const store = readStore();
    store.models[this.modelKey] = { pins: this.pins, strokes: this.strokes };
    writeStore(store);
  }

  exportJson(): string {
    return JSON.stringify(
      { app: 'cad-viewer-markup', version: 1, modelKey: this.modelKey, pins: this.pins, strokes: this.strokes },
      null,
      2,
    );
  }

  /** Returns true when the JSON parsed and carried pins/strokes. */
  importJson(text: string): boolean {
    try {
      const d = JSON.parse(text) as { pins?: unknown; strokes?: unknown };
      if (Array.isArray(d.pins)) this.pins = d.pins as MarkupPin[];
      if (Array.isArray(d.strokes)) this.strokes = d.strokes as MarkupStroke[];
      this.save();
      this.rebuildPins();
      this.redrawStrokes();
      this.renderList();
      this.cb.onChange();
      return true;
    } catch {
      return false;
    }
  }

  /** The 2D overlay canvas, for snapshot compositing. */
  get overlayCanvas(): HTMLCanvasElement {
    return this.drawCanvas;
  }

  /** The 3D pin group — excluded from section-cap and analysis traversals
   *  by main, which only walks the loaded model's object. */
  get group3d(): THREE.Group {
    return this.group;
  }
}
