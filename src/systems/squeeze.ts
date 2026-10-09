import type { Vec3Tuple } from '../core/events';

/**
 * Squeeze gaps: tagged openings (under a door, between boxes, into a pipe) that only a small rat fits through.
 * A gap is a straight path from mouth `a` to mouth `b` (feet positions just outside each opening). The wall around it
 * is solid, so a normal walk stops at the mouth; entering switches the rat to a driven crawl along the path (a low pose and a short capsule, never a squash: P2-071).
 */
export interface SqueezeGap {
  id: string;
  a: Vec3Tuple;
  b: Vec3Tuple;
  /** Opening height and width (m), for the visuals and for big rats. */
  height: number;
  width: number;
  /** Rats with `scale` above this cannot enter (Dobu-kai bruisers). The default rat has scale 1. */
  maxScale?: number;
}

export const SQUEEZE = {
  /** The rat starts the crawl when its feet are within this distance of a mouth. */
  enterRadius: 0.1,
  speed: 0.22,
  /** Vertical tolerance between the feet and a mouth. */
  heightTolerance: 0.04,
  /** Mouth points sit this far outside the opening's face (every gap definition follows it; the bulky blocker starts there). */
  mouthInset: 0.04,
} as const;

export type SqueezeBlock = 'bulky' | 'too_big';

export interface SqueezeEntry {
  gap: SqueezeGap;
  /** The mouth the rat entered. */
  from: 'a' | 'b';
  /** Path length in meters. */
  length: number;
  /** Unit horizontal direction from the entered mouth to the other. */
  dir: [number, number];
}

export interface SqueezeFind {
  entry: SqueezeEntry | null;
  /** The rat is pushing into a mouth but may not fit: why, for a prompt. */
  blocked: SqueezeBlock | null;
}

const dist2 = (p: Vec3Tuple, q: Vec3Tuple): number => Math.hypot(p[0] - q[0], p[2] - q[2]);

/** Finds the gap the rat is pushing into. `moveDir` is the world move direction (unit or zero). */
export function findSqueeze(list: readonly SqueezeGap[], feet: Vec3Tuple, moveDir: [number, number], opts: { carryingBulky: boolean; scale: number }): SqueezeFind {
  for (const gap of list) {
    for (const from of ['a', 'b'] as const) {
      const m = from === 'a' ? gap.a : gap.b;
      const o = from === 'a' ? gap.b : gap.a;
      if (dist2(feet, m) > SQUEEZE.enterRadius || Math.abs(feet[1] - m[1]) > SQUEEZE.heightTolerance) continue;
      const len = dist2(m, o);
      if (len < 1e-6) continue;
      const dir: [number, number] = [(o[0] - m[0]) / len, (o[2] - m[2]) / len];
      if (moveDir[0] * dir[0] + moveDir[1] * dir[1] < 0.5) continue;
      if (opts.carryingBulky) return { entry: null, blocked: 'bulky' };
      if (opts.scale > (gap.maxScale ?? 1.15)) return { entry: null, blocked: 'too_big' };
      return { entry: { gap, from, length: Math.hypot(o[0] - m[0], o[1] - m[1], o[2] - m[2]), dir }, blocked: null };
    }
  }
  return { entry: null, blocked: null };
}

export interface SqueezeProgress {
  /** Distance travelled from the entered mouth (m). */
  s: number;
  done: 'forward' | 'back' | null;
}

/** Advances the crawl. `along` is the move input component along the path direction (-1..1). */
export function stepSqueeze(p: SqueezeProgress, entry: SqueezeEntry, along: number, dt: number): SqueezeProgress {
  const s = Math.max(0, Math.min(entry.length, p.s + along * SQUEEZE.speed * dt));
  if (s >= entry.length - 1e-6) return { s: entry.length, done: 'forward' };
  if (s <= 0 && along < -0.3) return { s: 0, done: 'back' };
  return { s, done: null };
}

/** Feet position along the gap. */
export function squeezePoint(entry: SqueezeEntry, s: number): Vec3Tuple {
  const m = entry.from === 'a' ? entry.gap.a : entry.gap.b;
  const o = entry.from === 'a' ? entry.gap.b : entry.gap.a;
  const k = entry.length > 0 ? s / entry.length : 0;
  return [m[0] + (o[0] - m[0]) * k, m[1] + (o[1] - m[1]) * k, m[2] + (o[2] - m[2]) * k];
}

/**
 * The gap whose path the feet are on, between its mouths (a teleport, a respawn or a checkpoint inside a slot, P2-087):
 * the entry from the mouth behind `facing` (world x, z) and the distance along it. Null when the feet are in no gap.
 */
export function squeezeAt(list: readonly SqueezeGap[], feet: Vec3Tuple, facing: [number, number], scale = 1): { entry: SqueezeEntry; s: number } | null {
  for (const gap of list) {
    if (scale > (gap.maxScale ?? 1.15)) continue;
    const ax = gap.b[0] - gap.a[0];
    const az = gap.b[2] - gap.a[2];
    const len = Math.hypot(ax, az);
    if (len < 1e-6) continue;
    const ux = ax / len;
    const uz = az / len;
    const t = (feet[0] - gap.a[0]) * ux + (feet[2] - gap.a[2]) * uz;
    if (t <= 0 || t >= len) continue;
    const side = Math.abs((feet[0] - gap.a[0]) * -uz + (feet[2] - gap.a[2]) * ux);
    if (side > gap.width / 2) continue;
    const y = gap.a[1] + ((gap.b[1] - gap.a[1]) * t) / len;
    if (Math.abs(feet[1] - y) > SQUEEZE.heightTolerance) continue;
    const from: 'a' | 'b' = facing[0] * ux + facing[1] * uz >= 0 ? 'a' : 'b';
    const dir: [number, number] = from === 'a' ? [ux, uz] : [-ux, -uz];
    const length = Math.hypot(ax, gap.b[1] - gap.a[1], az);
    const s = ((from === 'a' ? t : len - t) / len) * length;
    return { entry: { gap, from, length, dir }, s };
  }
  return null;
}

/** A box (centre, half extents, yaw about y) in world meters. */
export interface SqueezeBlockBox {
  pos: Vec3Tuple;
  half: Vec3Tuple;
  yaw: number;
}

/**
 * The bulky carry blocker of a gap (P2-091): a box filling the opening between the two mouths (each mouth point is
 * `SQUEEZE.mouthInset` outside its face), `width` wide and `height` tall over the path. Only a rat with a bulky carry
 * collides with it (`bulkyBlock` group), so the refusal is physical at a walk or a sprint while normal squeezing, which
 * is a driven crawl, never touches it. Null for a degenerate gap.
 */
export function squeezeBlocker(gap: SqueezeGap): SqueezeBlockBox | null {
  const ax = gap.b[0] - gap.a[0];
  const az = gap.b[2] - gap.a[2];
  const len = Math.hypot(ax, az);
  if (len < 1e-6) return null;
  const inset = Math.min(SQUEEZE.mouthInset, len / 2 - 0.01);
  const half = Math.max(0.01, len / 2 - inset);
  const y0 = Math.min(gap.a[1], gap.b[1]);
  const y1 = Math.max(gap.a[1], gap.b[1]) + gap.height;
  return {
    pos: [(gap.a[0] + gap.b[0]) / 2, (y0 + y1) / 2, (gap.a[2] + gap.b[2]) / 2],
    half: [gap.width / 2, (y1 - y0) / 2, half],
    yaw: Math.atan2(ax, az),
  };
}
