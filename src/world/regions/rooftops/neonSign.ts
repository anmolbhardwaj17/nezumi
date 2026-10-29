import type { Vec3Tuple } from '../../../core/events';
import { NEON, TRAP_ZONE } from './eastLayout';

/**
 * The neon sign's fall (P4-019, M30 phase 3), the pure part: when its back stay is gnawed through, the sign swings south
 * on its foot hinge, picks up speed like a falling board, hits its safety chain at `NEON.tilt` and rocks to rest there
 * (a small rebound that dies out). Everything is a function of the sim seconds since the cut, so a held clock shows the
 * same frame on every run.
 *
 * Geometry helpers turn a point given in the sign's own frame (`dz` m out of the hinge line toward the back, `dy` m up from
 * it) into world space at a tilt angle (the top goes toward -z), for the tilted collider and the trapped zone test.
 */

export const SIGN_FALL = {
  /** Seconds from the cut to the chain catching the sign (a gravity swing from a 2 degree lean). */
  fall: 0.62,
  /** The rebound off the chain: its size (share of the tilt) and how fast it dies (s). */
  bounce: 0.08,
  settle: 0.9,
  bounceHz: 2.2,
  /** Seconds after the cut when the sign counts as down (the colliders swap and `sign:tilt` fires). */
  down: 0.62,
} as const;

/** The tilt (radians, the top toward -z) `t` seconds after the cut; 0 before it. */
export function signTiltAt(t: number, tilt: number = NEON.tilt): number {
  if (t <= 0) return 0;
  const F = SIGN_FALL;
  if (t < F.fall) {
    // An accelerating swing (a board pivoting on its foot speeds up as it leans): ease in with a cubic.
    const u = t / F.fall;
    return tilt * u * u * (0.35 + 0.65 * u);
  }
  // Caught by the chain: a short rebound back up that dies out, never past the stop.
  const s = t - F.fall;
  const k = Math.exp(-s / (F.settle / 3)) * Math.abs(Math.sin(Math.PI * F.bounceHz * s));
  return tilt * (1 - F.bounce * k);
}

/** A point of the sign (`x` along it, `dz` toward its back from the hinge line, `dy` up from it) at tilt `a`. */
export function signPoint(x: number, dz: number, dy: number, a: number): Vec3Tuple {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x, NEON.hingeY + dz * s + dy * c, NEON.hingeZ + dz * c - dy * s];
}

/** The sign box's collider pose at tilt `a`: centre, half sizes and the rotation about x (quaternion [x, y, z, w]). */
export function signBox(a: number): { pos: Vec3Tuple; half: Vec3Tuple; rot: [number, number, number, number] } {
  const pos = signPoint((NEON.x0 + NEON.x1) / 2, 0, NEON.h / 2, a);
  // The box's local +y (up the sign) turns toward -z: a rotation of -a about x.
  return { pos, half: [(NEON.x1 - NEON.x0) / 2, NEON.h / 2, NEON.depth / 2], rot: [Math.sin(-a / 2), 0, 0, Math.cos(-a / 2)] };
}

/**
 * Height of the sign's front face over the point (z) at tilt `a`, or null when the face is not over it. The trapped zone
 * is the bay's deck under that face.
 */
export function faceHeightAt(z: number, a: number): number | null {
  const s = Math.sin(a);
  const c = Math.cos(a);
  if (s < 1e-6) return null;
  // Front face points: dz = -depth / 2, dy in [0, h]. z = hingeZ + dz c - dy s.
  const dz = -NEON.depth / 2;
  const dy = (NEON.hingeZ + dz * c - z) / s;
  if (dy < 0 || dy > NEON.h) return null;
  return NEON.hingeY + dz * s + dy * c;
}

export interface CatBox {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

/**
 * Whether a box (a cat's body) is trapped under the tilted sign: inside the bay's zone on the catwalk and under the sign's
 * face all along its width (the sign over it, nowhere for it to stand up through).
 */
export function trappedUnder(box: CatBox, a: number = NEON.tilt): boolean {
  const Z = TRAP_ZONE;
  for (let k = 0; k < 3; k++) if ((box.min[k] as number) < (Z.min[k] as number) - 1e-6 || (box.max[k] as number) > (Z.max[k] as number) + 1e-6) return false;
  for (const z of [box.min[2], (box.min[2] + box.max[2]) / 2, box.max[2]]) {
    const h = faceHeightAt(z, a);
    if (h === null || h < box.max[1]) return false;
  }
  return true;
}

/**
 * The sign's state over a run: upright until `cut(t)`, then the fall. `step(t)` gives the angle and reports once when it
 * is down (the caller fires `sign:tilt` and swaps the colliders).
 */
export class NeonSignState {
  private cutAt: number | null = null;
  private downDone = false;

  get cut(): boolean {
    return this.cutAt !== null;
  }

  get down(): boolean {
    return this.downDone;
  }

  /** The stay parts at sim time `t` (a second cut does nothing). */
  sever(t: number): void {
    if (this.cutAt === null) this.cutAt = t;
  }

  /** Straight to the tilted rest (staging, a cutscene); P4-035: also a fall still under way (it was set to the cut's time). */
  settle(): void {
    if (!this.downDone) this.cutAt = -1e6;
  }

  /** Back upright (a mission restart). */
  reset(): void {
    this.cutAt = null;
    this.downDone = false;
  }

  /** The angle at sim time `t` and whether the sign came down on this step. */
  step(t: number): { angle: number; landed: boolean } {
    if (this.cutAt === null) return { angle: 0, landed: false };
    const since = t - this.cutAt;
    const angle = signTiltAt(since);
    let landed = false;
    if (!this.downDone && since >= SIGN_FALL.down) {
      this.downDone = true;
      landed = true;
    }
    return { angle, landed };
  }

  info(t: number): { cut: boolean; down: boolean; since: number | null; angleDeg: number } {
    const since = this.cutAt === null ? null : t - this.cutAt;
    const angle = since === null ? 0 : signTiltAt(since);
    return { cut: this.cut, down: this.downDone, since: since === null ? null : Number(Math.max(-1, since).toFixed(3)), angleDeg: Number(((angle * 180) / Math.PI).toFixed(2)) };
  }
}
