import type { Vec3Tuple } from '../../core/events';
import { GONZO, type GonzoMove, type GonzoPhase } from './tuning';

/**
 * P5-025 Gonzo's move timelines and hit shapes (pure, no three). A move runs on its own clock `t` (s): the telegraph, the
 * strike, the recovery. The charge's strike (the run) lasts until a wall or `maxDist`, so its timeline is open ended and
 * the actor ends it; every other move has a fixed length.
 */

/** When the strike lands, s into the move (the charge: when the run starts). */
export function strikeAt(move: GonzoMove): number {
  switch (move) {
    case 'charge':
      return GONZO.charge.tell;
    case 'slam':
      return GONZO.slam.rise + GONZO.slam.tell + GONZO.slam.down;
    case 'roar':
      return GONZO.roar.tell;
    case 'throw':
      return GONZO.throwJunk.release;
    case 'bite':
      return GONZO.bite.tell + GONZO.bite.shut;
  }
}

/** A fixed move's whole length (s); the charge's tell only (its run and stop are open ended). */
export function moveLength(move: GonzoMove): number {
  switch (move) {
    case 'charge':
      return GONZO.charge.tell;
    case 'slam':
      return strikeAt('slam') + GONZO.slam.ringTime + GONZO.slam.recover;
    case 'roar':
      return GONZO.roar.tell + GONZO.roar.hold + GONZO.roar.recover;
    case 'throw':
      return GONZO.throwJunk.release + GONZO.throwJunk.recover;
    case 'bite':
      return GONZO.bite.tell + GONZO.bite.strike + GONZO.bite.recover;
  }
}

/** The phase of a fixed move at `t` (the charge: tell until its run). */
export function phaseAt(move: GonzoMove, t: number): GonzoPhase {
  switch (move) {
    case 'charge':
      return t < GONZO.charge.tell ? 'tell' : 'strike';
    case 'slam': {
      const s = strikeAt('slam');
      return t < s ? 'tell' : t < s + GONZO.slam.ringTime ? 'strike' : 'recover';
    }
    case 'roar':
      return t < GONZO.roar.tell ? 'tell' : t < GONZO.roar.tell + GONZO.roar.hold ? 'strike' : 'recover';
    case 'throw':
      return t < GONZO.throwJunk.release ? 'tell' : 'recover';
    case 'bite':
      return t < GONZO.bite.tell ? 'tell' : t < GONZO.bite.tell + GONZO.bite.strike ? 'strike' : 'recover';
  }
}

/** The slam ring's radius `u` s after the impact (0 before), easing out to `GONZO.slam.ring`. */
export function slamRingRadius(u: number): number {
  if (u <= 0) return 0;
  const k = Math.min(1, u / GONZO.slam.ringTime);
  return 0.12 + (GONZO.slam.ring - 0.12) * (1 - (1 - k) ** 2);
}

/** The junk's point on its arc at share `k` (0 the paw, 1 the target), apex `GONZO.throwJunk.apex` m over the higher end. */
export function junkArc(from: Vec3Tuple, to: Vec3Tuple, k: number): Vec3Tuple {
  const u = Math.max(0, Math.min(1, k));
  // A parabola over the chord: `apex` m over the higher end at the middle.
  const h = Math.max(from[1], to[1]) + GONZO.throwJunk.apex - (from[1] + to[1]) / 2;
  const y = from[1] + (to[1] - from[1]) * u + 4 * h * u * (1 - u);
  return [from[0] + (to[0] - from[0]) * u, y, from[2] + (to[2] - from[2]) * u];
}

/** Haru's body as Gonzo's jaws and run test it: points along his capsule (`back` behind his feet to `front` ahead). */
export function haruPoints(pos: Vec3Tuple, yaw: number, back = 0.09, front = 0.14, n = 5): Vec3Tuple[] {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const out: Vec3Tuple[] = [];
  for (let i = 0; i < n; i++) {
    const s = -back + ((front + back) * i) / (n - 1);
    out.push([pos[0] + fx * s, pos[1] + 0.03, pos[2] + fz * s]);
  }
  return out;
}

/**
 * The bite cone: from `apex` (world, on the floor plane) along `yaw`, out to `range` m within `half` rad. Haru is in it
 * when any of his capsule points (`haruPoints`, with his radius `r`) is; heights within `dy` m of the apex count.
 */
export function inBiteCone(apex: Vec3Tuple, yaw: number, points: readonly Vec3Tuple[], o: { range?: number; half?: number; r?: number; dy?: number } = {}): boolean {
  const range = o.range ?? GONZO.bite.range;
  const half = o.half ?? GONZO.bite.half;
  const r = o.r ?? 0.03;
  const dy = o.dy ?? 0.25;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  for (const p of points) {
    if (Math.abs(p[1] - apex[1]) > dy) continue;
    const vx = p[0] - apex[0];
    const vz = p[2] - apex[2];
    const along = vx * fx + vz * fz;
    const side = Math.abs(vx * fz - vz * fx);
    const d = Math.hypot(vx, vz);
    if (d - r > range) continue;
    // Inside the cone's angle, or within his radius of its edge line (a point just beside the apex).
    if (along > 0 && (side - r) / Math.max(1e-6, along) <= Math.tan(half)) return true;
    if (d <= r) return true;
  }
  return false;
}

/** Closest distance on the floor plane between segments a0-a1 and b0-b1 (x, z). */
export function segDist2D(a0: readonly [number, number], a1: readonly [number, number], b0: readonly [number, number], b1: readonly [number, number]): number {
  const d1x = a1[0] - a0[0];
  const d1z = a1[1] - a0[1];
  const d2x = b1[0] - b0[0];
  const d2z = b1[1] - b0[1];
  const rx = a0[0] - b0[0];
  const rz = a0[1] - b0[1];
  const a = d1x * d1x + d1z * d1z;
  const e = d2x * d2x + d2z * d2z;
  const f = d2x * rx + d2z * rz;
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(rx, rz);
  if (a <= 1e-12) t = Math.max(0, Math.min(1, f / e));
  else {
    const c = d1x * rx + d1z * rz;
    if (e <= 1e-12) s = Math.max(0, Math.min(1, -c / a));
    else {
      const b = d1x * d2x + d1z * d2z;
      const den = a * e - b * b;
      s = den > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  return Math.hypot(a0[0] + d1x * s - (b0[0] + d2x * t), a0[1] + d1z * s - (b0[1] + d2z * t));
}

/**
 * The charge's contact: Gonzo's body from `tail` m behind his feet to his nose, `r` m round, against Haru's capsule (radius
 * 0.03): touching when the two segments come within the sum.
 */
export function chargeTouches(pos: Vec3Tuple, yaw: number, haru: Vec3Tuple, haruYaw: number, o: { tail?: number; r?: number } = {}): boolean {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const tail = o.tail ?? 0.08;
  const r = o.r ?? 0.09;
  const a0: [number, number] = [pos[0] - fx * tail, pos[2] - fz * tail];
  const a1: [number, number] = [pos[0] + fx * GONZO.nose, pos[2] + fz * GONZO.nose];
  const hx = Math.sin(haruYaw);
  const hz = Math.cos(haruYaw);
  const b0: [number, number] = [haru[0] - hx * 0.09, haru[2] - hz * 0.09];
  const b1: [number, number] = [haru[0] + hx * 0.14, haru[2] + hz * 0.14];
  if (Math.abs(haru[1] - pos[1]) > 0.3) return false;
  return segDist2D(a0, a1, b0, b1) <= r + 0.03;
}
