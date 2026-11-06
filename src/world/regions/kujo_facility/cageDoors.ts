import type * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';

/**
 * P6-020: the cage fronts' wire as doors. Every front is one quad of the merged `kujo_cage_fronts` mesh; on `cages:open` each swings
 * out on its west hinge, the locks letting go one after another along the racks. Only that mesh's vertices move, for under a
 * second, so a closed room costs nothing. Render only: the racks stay solid, the rats in them are `CagedRats`.
 */
export const CAGE_DOORS = {
  /** How far a door swings (rad), how long one takes (s), the spread of the locks letting go (s). */
  swing: 1.75,
  seconds: 0.45,
  stagger: 0.7,
  seed: 6020,
} as const;

/** One door: its first vertex in the merged mesh, its hinge side's x, its width, its plane's z, the way it swings. */
export interface CageDoor {
  base: number;
  hinge: number;
  width: number;
  z: number;
  face: 1 | -1;
}

/** How far door `i` has swung `t` s after the switch went (0..1, eased). Pure. */
export function doorSwing(i: number, t: number): number {
  const u = (t - CAGE_DOORS.stagger * hashUnit(i, CAGE_DOORS.seed)) / CAGE_DOORS.seconds;
  const k = Math.min(1, Math.max(0, u));
  return k * k * (3 - 2 * k);
}

export class CageDoors {
  private clock: number | null = null;
  private done = false;

  constructor(
    private readonly geo: THREE.BufferGeometry,
    private readonly doors: readonly CageDoor[],
  ) {}

  get open(): boolean {
    return this.clock !== null;
  }

  /** The switch went. `instant`: a restart past it, the doors already open. */
  start(instant: boolean): void {
    if (this.clock !== null) return;
    this.clock = instant ? CAGE_DOORS.stagger + CAGE_DOORS.seconds : 0;
    this.write();
  }

  update(dt: number): void {
    if (this.clock === null || this.done) return;
    this.clock += dt;
    this.write();
  }

  private write(): void {
    const t = this.clock ?? 0;
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    this.doors.forEach((d, i) => {
      const a = doorSwing(i, t) * CAGE_DOORS.swing;
      const c = Math.cos(a);
      const s = Math.sin(a);
      // The quad's corners run -x -y, +x -y, +x +y, -x +y: the two +x ones are the door's free edge.
      for (const k of [1, 2]) pos.setXYZ(d.base + k, d.hinge + d.width * c, pos.getY(d.base + k), d.z + d.face * d.width * s);
      for (let k = 0; k < 4; k++) nor.setXYZ(d.base + k, -d.face * s, 0, c);
    });
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    if (t >= CAGE_DOORS.stagger + CAGE_DOORS.seconds) {
      this.done = true;
      this.geo.computeBoundingSphere();
    }
  }
}
