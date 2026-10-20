import type { Vec3Tuple } from '../../core/events';
import type { HookPoint, ZipLine } from '../../systems/threadLine';
import { MOVE } from './moveTuning';

/**
 * The Thread-Line's rules (P3-017, GAME.md "Chapter 2 systems", Thread-Line). Pure: which hook or zip line the gadget
 * button would take now, and the slide down a zip line. The numbers are `MOVE.thread` (the same in every preset); the
 * swing from a hook is the cord swing (`swing.ts`) on a cord made at run time.
 */

const T = MOVE.thread;

/** The gadget id of the Thread-Line (items.json `gadgets`). */
export const THREAD_LINE = 'thread_line';

/** True when nothing solid is between `a` and `b` (the line's flight). */
export type ClearFn = (a: Vec3Tuple, b: Vec3Tuple) => boolean;

export interface HookAim {
  kind: 'hook';
  hook: HookPoint;
  /** Paws to the hook (m). */
  dist: number;
  /** The line's length once it holds (m, `lenMin` to `lenMax`). */
  len: number;
}

export interface ZipAim {
  kind: 'zip';
  line: ZipLine;
  /** Where along the line the loop catches (m from its first point). */
  s: number;
  /** That point (world m). */
  at: Vec3Tuple;
}

export type ThreadAim = HookAim | ZipAim;

/** The line's length for a hook `dist` m from the paws. */
export const hookLength = (dist: number): number => Math.min(T.lenMax, Math.max(T.lenMin, dist));

/**
 * The hook the gadget would fire at from the paws at `paws` with the rat facing `facing` (rad, 0 faces +z): within
 * reach (the hook's own, else `range`: `MOVE.thread.range`, 4 m with Denki's Long line, P3-018), over the paws, in front (or nearly overhead), the rat on the side the hook faces, and a clear line to it. The
 * closest one most in front wins; the clear line (a ray) is only tested for the candidates in that order.
 */
export function selectHook(hooks: readonly HookPoint[], paws: Vec3Tuple, facing: number, clear: ClearFn, range: number = T.range): HookAim | null {
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const cosFront = Math.cos(T.front);
  const cands: Array<{ hook: HookPoint; dist: number; score: number }> = [];
  for (const h of hooks) {
    const dx = h.point[0] - paws[0];
    const dy = h.point[1] - paws[1];
    const dz = h.point[2] - paws[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > (h.reach ?? range) + 1e-9 || dy < T.minAbove) continue;
    const dh = Math.hypot(dx, dz);
    let along = 1;
    if (dh > T.overhead) {
      along = (dx * fx + dz * fz) / dh;
      if (along < cosFront - 1e-9) continue;
    }
    const fl = Math.hypot(h.facing[0], h.facing[1]);
    // The rat must be on the side the hook faces (from the hook to the rat along its facing).
    if (fl > 1e-6 && dh > 1e-6 && -(dx * h.facing[0] + dz * h.facing[1]) / (dh * fl) < -1e-6) continue;
    cands.push({ hook: h, dist, score: dist * (1.5 - 0.5 * along) });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const c of cands) if (clear(paws, c.hook.point)) return { kind: 'hook', hook: c.hook, dist: c.dist, len: hookLength(c.dist) };
  return null;
}

/** Total length of a zip line (m). */
export function zipLength(line: ZipLine): number {
  let L = 0;
  for (let i = 1; i < line.points.length; i++) {
    const a = line.points[i - 1] as Vec3Tuple;
    const b = line.points[i] as Vec3Tuple;
    L += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return L;
}

/** The point `s` m along the line (clamped to it) and the unit tangent there (toward the line's end). */
export function zipAt(line: ZipLine, s: number): { p: Vec3Tuple; t: Vec3Tuple } {
  const pts = line.points;
  let rest = Math.max(0, s);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Vec3Tuple;
    const b = pts[i] as Vec3Tuple;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const t: Vec3Tuple = len > 1e-9 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len] : [1, 0, 0];
    if (rest <= len || i === pts.length - 1) {
      const k = Math.min(len, rest);
      return { p: [a[0] + t[0] * k, a[1] + t[1] * k, a[2] + t[2] * k], t };
    }
    rest -= len;
  }
  const p0 = (pts[0] ?? [0, 0, 0]) as Vec3Tuple;
  return { p: [...p0], t: [1, 0, 0] };
}

/** The slope of the line at `s` (rad, + going up toward the end). */
export function zipSlope(line: ZipLine, s: number): number {
  const t = zipAt(line, s).t;
  return Math.atan2(t[1], Math.hypot(t[0], t[2]));
}

/**
 * The point of the line closest to `p` seen from above (the rat under it): `s` along the line, that point, the distance
 * across (horizontal, m) and how far the line is over `p` there (m).
 */
export function zipNearest(line: ZipLine, p: Vec3Tuple): { s: number; at: Vec3Tuple; across: number; up: number } {
  let best = { s: 0, at: [...(line.points[0] as Vec3Tuple)] as Vec3Tuple, across: Infinity, up: 0 };
  let s0 = 0;
  for (let i = 1; i < line.points.length; i++) {
    const a = line.points[i - 1] as Vec3Tuple;
    const b = line.points[i] as Vec3Tuple;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const hx = b[0] - a[0];
    const hz = b[2] - a[2];
    const h2 = hx * hx + hz * hz;
    const k = h2 > 1e-12 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * hx + (p[2] - a[2]) * hz) / h2)) : 0;
    const at: Vec3Tuple = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const across = Math.hypot(p[0] - at[0], p[2] - at[2]);
    if (across < best.across - 1e-9) best = { s: s0 + len * k, at, across, up: at[1] - p[1] };
    s0 += len;
  }
  return best;
}

/**
 * The zip line the gadget would take from the paws at `paws`: within `zip.reach` m across and up to `zip.up` m over
 * the paws (a line at the paws' height counts, standing on its high end), away from its ends, with a clear line up to
 * it. The nearest across wins.
 */
export function selectZip(lines: readonly ZipLine[], paws: Vec3Tuple, clear: ClearFn): ZipAim | null {
  const Z = T.zip;
  const cands: Array<{ line: ZipLine; s: number; score: number }> = [];
  for (const line of lines) {
    if (line.points.length < 2) continue;
    const L = zipLength(line);
    if (L <= 2 * Z.end + 0.05) continue;
    const n = zipNearest(line, paws);
    if (n.across > Z.reach + 1e-9 || n.up < -0.05 || n.up > Z.up + 1e-9) continue;
    const s = Math.min(L - Z.end - 0.05, Math.max(Z.end, n.s));
    cands.push({ line, s, score: n.across + Math.abs(n.up) * 0.3 });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const c of cands) {
    const at = zipAt(c.line, c.s).p;
    if (clear(paws, at)) return { kind: 'zip', line: c.line, s: c.s, at };
  }
  return null;
}

/** A slide down a zip line: where along it (m) and the speed along it (m/s, + toward its end). */
export interface ZipSlide {
  s: number;
  v: number;
}

const SUB = 1 / 240;

/**
 * One step of the slide (`dt` s, cut into 1/240 s steps): the slope pulls with `zip.g` times its sine, `zip.drag`
 * holds against the motion (and holds the loop still on a line too flat to pull it), the speed is capped at
 * `zip.max`. Returns the mean pull along the line's heading this step (m/s2, for the body's sway) and whether the slide
 * ran into the line's last `zip.end` m (where it drops the rat off).
 */
export function stepZip(z: ZipSlide, line: ZipLine, dt: number): { end: boolean; accel: number } {
  const Z = T.zip;
  const L = zipLength(line);
  const n = Math.max(1, Math.ceil(dt / SUB - 1e-9));
  const h = dt / n;
  const v0 = z.v;
  for (let i = 0; i < n; i++) {
    const t = zipAt(line, z.s).t;
    const pull = -Z.g * t[1];
    if (Math.abs(z.v) < 1e-6 && Math.abs(pull) <= Z.drag) {
      z.v = 0;
      continue;
    }
    const drag = Math.abs(z.v) < 1e-6 ? Math.sign(pull) * Z.drag : Math.sign(z.v) * Z.drag;
    let v = z.v + (pull - drag) * h;
    // Drag never reverses the slide on its own.
    if (Math.sign(v) !== Math.sign(z.v) && z.v !== 0 && Math.abs(pull) <= Z.drag) v = 0;
    z.v = Math.max(-Z.max, Math.min(Z.max, v));
    z.s += z.v * h;
    if ((z.v > 0 && z.s >= L - Z.end) || (z.v < 0 && z.s <= Z.end)) return { end: true, accel: (z.v - v0) / Math.max(1e-6, h * (i + 1)) };
  }
  return { end: false, accel: (z.v - v0) / Math.max(1e-6, dt) };
}

/**
 * The hanging body's sway under the moving loop (render and pose only, the slide is `stepZip`): a pendulum of length
 * `len` whose pivot accelerates `accel` m/s2 along the swing's heading, under the swing gravity, damped by `zip.sway`.
 * Speeding up swings the body back, the steady slide hangs it straight.
 */
export function stepSway(st: { theta: number; omega: number }, len: number, accel: number, dt: number): void {
  const n = Math.max(1, Math.ceil(dt / SUB - 1e-9));
  const h = dt / n;
  const g = MOVE.swing.g;
  for (let i = 0; i < n; i++) {
    const a = -(g / len) * Math.sin(st.theta) - (accel / len) * Math.cos(st.theta) - T.zip.sway * st.omega;
    st.omega += a * h;
    st.theta += st.omega * h;
  }
}
