import type { Vec3Tuple } from '../core/events';

/**
 * Squeeze gaps: tagged openings (under a door, between boxes, into a pipe) that only a small rat fits through.
 * A gap is a straight path from mouth `a` to mouth `b` (feet positions just outside each opening). The wall around it
 * is solid, so a normal walk stops at the mouth; entering switches the rat to a driven, flattened crawl along the path.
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
  /** The rat body is flattened to this fraction of its height inside a gap. */
  flatten: 0.5,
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
