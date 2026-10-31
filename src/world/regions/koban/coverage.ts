import type { Vec3Tuple } from '../../../core/events';
import { ARCHETYPES, GAZE_BAND } from '../../../actors/ai/tuning';
import { CCTV } from '../../../actors/ai/cctv';
import { TARGET_AIM_HEIGHT } from '../../../actors/ai/perception';

/**
 * Camera coverage for level design (P5-017, pure): which of a region's CCTV cameras could see a rat standing at a point at some
 * moment of its sweep, by the same geometry the live camera uses (`perception.ts` `perceive` with the `cctv` row): the
 * horizontal cone (half angle) round the lens's pan, the range from the floor point under the lens, the gaze band from the
 * lens and a clear line from the lens to the rat's aim point. Light, movement and the meter are left out: covered means "it
 * can be seen here", not "it will be". The sweep is sampled every degree over +- the camera's amplitude.
 */
export interface CoverCamera {
  id: string;
  /** The lens (world), its base heading, the floor under it. */
  lens: Vec3Tuple;
  yaw: number;
  floorY?: number;
  /** Sweep amplitude each side (degrees), default the CCTV rule's. */
  sweepDeg?: number;
}

/** An axis aligned solid box that stops a sight line. */
export interface CoverBox {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

const DEG = Math.PI / 180;

/** True when the segment from `a` to `b` passes through the box (slab test, open ends shaved 1 mm). */
export function segmentHitsBox(a: Vec3Tuple, b: Vec3Tuple, box: CoverBox): boolean {
  let t0 = 0.001;
  let t1 = 0.999;
  for (let i = 0; i < 3; i++) {
    const d = (b[i] as number) - (a[i] as number);
    const lo = (box.min[i] as number) - (a[i] as number);
    const hi = (box.max[i] as number) - (a[i] as number);
    if (Math.abs(d) < 1e-9) {
      if (lo > 0 || hi < 0) return false;
      continue;
    }
    let ta = lo / d;
    let tb = hi / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** Why a camera does not cover a point (or `seen`). */
export type CoverWhy = 'seen' | 'out_of_range' | 'out_of_cone' | 'out_of_band' | 'blocked';

/** Whether `cam` can see a rat whose feet stand at `feet`, at any pan of its sweep; `boxes` stop sight lines. */
export function cameraCovers(cam: CoverCamera, feet: Vec3Tuple, boxes: readonly CoverBox[]): CoverWhy {
  const a = ARCHETYPES.cctv;
  const floorY = cam.floorY ?? 0;
  const base: Vec3Tuple = [cam.lens[0], floorY, cam.lens[2]];
  const dx = feet[0] - base[0];
  const dz = feet[2] - base[2];
  const dist = Math.hypot(dx, feet[1] - base[1], dz);
  if (dist >= a.visionRange) return 'out_of_range';
  const flat = Math.hypot(dx, dz);
  // The bearing to the point against the pan range: inside amplitude + half angle at some pan.
  if (flat > 0.15) {
    const bearing = Math.atan2(dx, dz);
    const off = Math.abs(Math.atan2(Math.sin(bearing - cam.yaw), Math.cos(bearing - cam.yaw)));
    if (off > ((cam.sweepDeg ?? CCTV.sweepDeg) + a.visionHalfAngleDeg) * DEG) return 'out_of_cone';
  }
  const aim: Vec3Tuple = [feet[0], feet[1] + TARGET_AIM_HEIGHT, feet[2]];
  const elev = Math.atan2(aim[1] - cam.lens[1], Math.max(flat, 0.01)) / DEG;
  if (elev < -GAZE_BAND.cctv.down || elev > GAZE_BAND.cctv.up) return 'out_of_band';
  for (const b of boxes) if (segmentHitsBox(cam.lens, aim, b)) return 'blocked';
  return 'seen';
}

/** The ids of the cameras that cover `feet`. */
export function coveredBy(cams: readonly CoverCamera[], feet: Vec3Tuple, boxes: readonly CoverBox[]): string[] {
  return cams.filter((c) => cameraCovers(c, feet, boxes) === 'seen').map((c) => c.id);
}
