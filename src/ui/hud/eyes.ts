import type { Vec3Tuple } from '../../core/events';
import { clampToEdge, type ScreenPoint } from './layout';

/**
 * HUD detection eyes (pure math and the look sheet). One eye per AI within `EYE_RANGE` of the rat, drawn on an ellipse
 * around the screen centre at the screen direction of that AI, filled by its detection meter. STYLE_BIBLE Chapter 1
 * look sheet: suspicious yellow, investigating orange, alert red. The colorblind set runs blue to orange and adds a
 * shape (open eye, half eye, eye with a bar, eye with a burst), so the state never depends on hue alone.
 */
export const EYE_RANGE = 12;

/** What the eye shows. `noticing` is a calm AI whose meter has started to move (it is not yet suspicious). */
export type EyeKind = 'unaware' | 'noticing' | 'suspicious' | 'investigating' | 'alert';
export type EyeShape = 'open' | 'half' | 'bar' | 'burst';

/** The part of a guard snapshot the eyes read. */
export interface EyeSource {
  id: string;
  state: string;
  meter: number;
  pos: Vec3Tuple;
  /**
   * P3-010: `camera` for a CCTV camera (the eye wears a small camera badge; `pos` is the lens, so it is not lifted to head
   * height). P3-014: `rat` for a Dobu-kai rival (its eye is a rat's head height over its feet, not a human's). P4-006:
   * `crow` for a crow locking on or diving (a wing badge; `pos` is the bird, not lifted).
   */
  kind?: 'camera' | 'rat' | 'crow';
  /**
   * P4-040: 0..1, a beat the eye shows now (it swells and throws a ring that grows and fades as the value falls): Shiro's
   * pounce tell, so the dodge cue reads when he is too close for the camera to show his body.
   */
  pulse?: number;
}

export const NOTICING_MIN = 0.04;

export function eyeKind(state: string, meter: number): EyeKind {
  if (state === 'alert') return 'alert';
  if (state === 'investigate' || state === 'search') return 'investigating';
  if (state === 'suspicious') return 'suspicious';
  return meter >= NOTICING_MIN ? 'noticing' : 'unaware';
}

export const DEFAULT_COLORS: Record<Exclude<EyeKind, 'unaware'>, string> = {
  noticing: '#F2C14E',
  suspicious: '#F2C14E',
  investigating: '#FF9E3D',
  alert: '#E2382B',
};

/** Colorblind-safe set: blue to orange, with a lavender midpoint that stays apart from both. */
export const COLORBLIND_COLORS: Record<Exclude<EyeKind, 'unaware'>, string> = {
  noticing: '#4D9DE0',
  suspicious: '#4D9DE0',
  investigating: '#B9A3E8',
  alert: '#FF9E3D',
};

export const COLORBLIND_SHAPES: Record<Exclude<EyeKind, 'unaware'>, EyeShape> = {
  noticing: 'open',
  suspicious: 'half',
  investigating: 'bar',
  alert: 'burst',
};

export const eyeColor = (kind: EyeKind, colorblind: boolean): string | null => (kind === 'unaware' ? null : (colorblind ? COLORBLIND_COLORS : DEFAULT_COLORS)[kind]);
export const eyeShape = (kind: EyeKind, colorblind: boolean): EyeShape => (kind === 'unaware' || !colorblind ? 'open' : COLORBLIND_SHAPES[kind]);

/** Eyes near the rat, nearest first. */
export function nearbyEyes<T extends EyeSource>(ais: readonly T[], rat: Vec3Tuple, range = EYE_RANGE): Array<{ ai: T; dist: number }> {
  return ais
    .map((ai) => ({ ai, dist: Math.hypot(ai.pos[0] - rat[0], ai.pos[2] - rat[2]) }))
    .filter((e) => e.dist <= range)
    .sort((a, b) => a.dist - b.dist);
}

/** Direction (radians, 0 right, clockwise on screen) from the screen centre to a projected point; a point behind the camera points away from its mirror. Straight ahead or on the centre points up. */
export function eyeAngle(p: ScreenPoint, w: number, h: number): number {
  const m = clampToEdge(p, w, h, 0);
  const dx = m.x - w / 2;
  const dy = m.y - h / 2;
  if (!p.behind && Math.hypot(p.x - w / 2, p.y - h / 2) < 10) return -Math.PI / 2;
  return Math.atan2(dy, dx);
}

/** Size of the eye ring for a screen: an ellipse around the centre that stays clear of the rat in the middle. */
export function eyeRing(w: number, h: number): { rx: number; ry: number } {
  const base = Math.min(170, Math.max(104, 0.2 * Math.min(w, h)));
  return { rx: Math.min(base * 1.5, 0.38 * w), ry: base };
}

/** Point on the ring at a direction. */
export const ringPoint = (angle: number, w: number, h: number): { x: number; y: number } => {
  const { rx, ry } = eyeRing(w, h);
  return { x: w / 2 + Math.cos(angle) * rx, y: h / 2 + Math.sin(angle) * ry };
};

const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

/**
 * Pushes angles apart so eyes never overlap: starting after the biggest gap, each angle is kept at least `minSep`
 * radians past the one before, then the cluster is shifted back so its mean stays where it was. Returns the new angles in
 * the input order. More eyes than fit are spread evenly.
 */
export function spreadAngles(angles: readonly number[], minSep = 0.42): number[] {
  const n = angles.length;
  if (n < 2) return [...angles];
  if (n * minSep >= TAU) return angles.map((_, i) => (i * TAU) / n - Math.PI / 2);
  const order = angles.map((a, i) => ({ a: wrap(a), i })).sort((p, q) => p.a - q.a);
  // Start after the biggest gap and unwrap so the angles ascend.
  let start = 0;
  let best = -1;
  for (let k = 0; k < n; k++) {
    const gap = k === n - 1 ? order[0]!.a + TAU - order[k]!.a : order[k + 1]!.a - order[k]!.a;
    if (gap > best) {
      best = gap;
      start = (k + 1) % n;
    }
  }
  const seq = Array.from({ length: n }, (_, j) => order[(start + j) % n]!);
  const orig: number[] = [];
  let prev = -Infinity;
  for (const o of seq) {
    let a = o.a;
    while (a < prev) a += TAU;
    orig.push(a);
    prev = a;
  }
  const next = [...orig];
  for (let k = 1; k < n; k++) next[k] = Math.max(next[k]!, next[k - 1]! + minSep);
  const shift = orig.reduce((s, v, k) => s + (v - next[k]!), 0) / n;
  const out = new Array<number>(n).fill(0);
  seq.forEach((o, k) => {
    out[o.i] = next[k]! + shift;
  });
  return out;
}
