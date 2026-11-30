// Exploded view — works on any loaded multi-part model, not just the
// demo device.
//
// Demo device: the lid lifts 35 mm and the PCB 18 mm out of the base
// (the source viewer's stages). Any other model: every part moves
// outward from the assembly centroid, so a loaded STEP assembly
// explodes along its own shape instead of along a demo-only axis.
// Parts whose centre is (near) the centroid move straight up, so
// nothing stays stuck in the middle.

import * as THREE from 'three';

export interface ExplodeTarget {
  object: THREE.Object3D;
  base: THREE.Vector3;
  dir: THREE.Vector3;
  dist: number;
}

/** Labelled stages, matching the source viewer's wording for the demo. */
export function explodeStage(value: number, demo: boolean): string {
  if (value <= 0) return 'Assembled';
  if (demo) {
    if (value <= 33) return 'Lid off';
    if (value <= 66) return 'PCB out';
    if (value < 100) return 'Mostly exploded';
    return 'Fully exploded';
  }
  if (value <= 33) return 'Separating';
  if (value <= 66) return 'Partly exploded';
  if (value < 100) return 'Mostly exploded';
  return 'Fully exploded';
}

export class Exploder {
  value = 0; // 0..100
  private targets: ExplodeTarget[] = [];

  /** Demo device: lid +35 mm, PCB +18 mm, base stays put. */
  setDemo(lidGroup: THREE.Group, pcbGroup: THREE.Group): void {
    this.targets = [
      { object: lidGroup, base: lidGroup.position.clone(), dir: new THREE.Vector3(0, 1, 0), dist: 35 },
      { object: pcbGroup, base: pcbGroup.position.clone(), dir: new THREE.Vector3(0, 1, 0), dist: 18 },
    ];
    this.apply(this.value);
  }

  /** Generic multi-part model: radial burst from the assembly centroid.
   *  `maxDim` is the longest bbox side in mm; every part moves the same
   *  base distance so the assembly reads as exploded, not scattered. */
  setFromMeshes(meshes: THREE.Mesh[], centroid: THREE.Vector3, maxDim: number): void {
    const dist = Math.max(maxDim * 0.35, 5);
    this.targets = meshes.map((mesh) => {
      const centre = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
      const dir = centre.clone().sub(centroid);
      if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0);
      dir.normalize();
      return { object: mesh, base: mesh.position.clone(), dir, dist };
    });
    this.apply(this.value);
  }

  apply(value: number): void {
    this.value = THREE.MathUtils.clamp(value, 0, 100);
    const t = this.value / 100;
    for (const target of this.targets) {
      target.object.position
        .copy(target.base)
        .addScaledVector(target.dir, target.dist * t);
    }
  }

  /** True while any target is displaced (used to size the section
   *  helper/cap from the live, exploded bounds instead of the rest bbox). */
  get active(): boolean {
    return this.value > 0;
  }

  /** Largest current displacement in mm (0 when assembled). */
  maxOffset(): number {
    return this.targets.reduce((m, t) => Math.max(m, t.dist * this.value / 100), 0);
  }

  reset(): void {
    this.apply(0);
    this.targets = [];
  }
}
