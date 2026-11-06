import type { Vec3Tuple } from '../core/events';
import type { Surface } from './noise';

/**
 * Balance lines (P2-061, TECH.md "Traversal", Balance line): wires, ropes, chopsticks and pipes the rat runs along. A line
 * is a polyline of its centre (world m, at least two points, each segment within 45 degrees of level), a radius (0.002 to
 * 0.03 m) and the surface its steps sound on. The rat walks its top. A slack line (a rope) also sways sideways under the
 * rat, up to `slack` m at its middle (`BALANCE_SWAY`).
 *
 * Pure geometry: arc length, the point and tangent at an arc length, and the projection of a point onto the line. The
 * player's balance mode (src/actors/player/balance.ts) drives the rat along it; the region draws the line (and bends a
 * slack one with `swayOffset`).
 */
export interface BalanceLine {
  id: string;
  /** Centre line (world m), at least two points. */
  points: readonly Vec3Tuple[];
  radius: number;
  surface: Surface;
  /** Slack (m): the most a slack rope sways sideways at its middle (0 or left out: taut). Capped at `BALANCE_SWAY.max`. */
  slack?: number;
  /** Runtime sway of a slack line: written by the player every fixed step, read by the region to bend the drawn rope. */
  sway?: LineSway;
  /** P6-024: the fastest a rat goes along it whatever the gait (m/s): a slanted mooring rope is climbed at the pole speed. */
  maxSpeed?: number;
  /**
   * P6-024: the line hangs off something that moves (a moored boat): `slack` may go over `BALANCE_SWAY.max` and the line
   * keeps swaying with nobody on it, at the rider's idle share.
   */
  moored?: boolean;
  /** P6-024: the line is gone (a mooring rope slipped its bollard): nothing snaps to it, a rat on it drops off. */
  gone?: boolean;
}

/** A slack line's sway: amplitude at its middle (m) and the swing's phase (rad). */
export interface LineSway {
  amp: number;
  phase: number;
}

/**
 * How far either side of a balance line the paws stand (m, for the foot IK): just off a thin wire (gripping its sides),
 * on the shoulders of a pipe, never wider than about half the normal stance.
 */
export const balanceHalf = (radius: number, scale: number): number => Math.min(0.011, Math.max(0.005, radius * 0.4 + 0.004)) * scale;

/** Slack rope sway: at most `max` m sideways, swinging at `hz`, easing to its amplitude with `tau` s. */
export const BALANCE_SWAY = { max: 0.03, hz: 1.15, tau: 0.45, idle: 0.4 } as const;

interface Cached {
  /** Arc length at each point. */
  cum: number[];
  length: number;
}

const cache = new WeakMap<BalanceLine, Cached>();

function lengths(l: BalanceLine): Cached {
  let c = cache.get(l);
  if (c) return c;
  const cum = [0];
  let acc = 0;
  for (let i = 1; i < l.points.length; i++) {
    const a = l.points[i - 1] as Vec3Tuple;
    const b = l.points[i] as Vec3Tuple;
    acc += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    cum.push(acc);
  }
  c = { cum, length: acc };
  cache.set(l, c);
  return c;
}

/** Length of the line along its centre (m). */
export const lineLength = (l: BalanceLine): number => lengths(l).length;

export interface LinePoint {
  /** Centre point (world m). */
  pos: Vec3Tuple;
  /** Unit tangent (3D) and its horizontal unit direction [x, z]. */
  tangent: Vec3Tuple;
  dir: [number, number];
  /** Heading of the tangent (yaw: atan2(x, z)). */
  heading: number;
}

/** The centre point and tangent at arc length `s` (clamped to the line). */
export function lineAt(l: BalanceLine, s: number): LinePoint {
  const { cum, length } = lengths(l);
  const ss = Math.max(0, Math.min(length, s));
  let i = 1;
  while (i < cum.length - 1 && (cum[i] as number) < ss) i++;
  const a = l.points[i - 1] as Vec3Tuple;
  const b = l.points[i] as Vec3Tuple;
  const seg = Math.max(1e-9, (cum[i] as number) - (cum[i - 1] as number));
  const t = (ss - (cum[i - 1] as number)) / seg;
  const tx = (b[0] - a[0]) / seg;
  const ty = (b[1] - a[1]) / seg;
  const tz = (b[2] - a[2]) / seg;
  const h = Math.hypot(tx, tz) || 1;
  return {
    pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    tangent: [tx, ty, tz],
    dir: [tx / h, tz / h],
    heading: Math.atan2(tx, tz),
  };
}

/** Sideways sway of the line at arc length `s` (m, + to the left of the tangent): 0 on a taut line. */
export function swayOffset(l: BalanceLine, s: number): number {
  const sw = l.sway;
  if (!sw || !(l.slack ?? 0)) return 0;
  const len = lineLength(l);
  return sw.amp * Math.sin(sw.phase) * Math.sin((Math.PI * Math.max(0, Math.min(len, s))) / Math.max(1e-6, len));
}

/** Where the feet stand on the line at arc length `s`: on its top, moved by the sway. */
export function lineTop(l: BalanceLine, s: number): Vec3Tuple {
  const p = lineAt(l, s);
  const off = swayOffset(l, s);
  // Left of the horizontal tangent (dx, dz) is (dz, -dx) in this frame (y up), the same as `RatController.thinSide`.
  return [p.pos[0] + p.dir[1] * off, p.pos[1] + l.radius, p.pos[2] - p.dir[0] * off];
}

export interface LineProjection {
  /** Arc length of the nearest point (clamped to the line). */
  s: number;
  /** True when the point lies over the line's span (not past either end). */
  inside: boolean;
  /** Horizontal distance from the line's (swayed) centre (m), signed: + to the left of the tangent. */
  side: number;
  /** Height of the line's top there (m). */
  top: number;
  /** Centre height there (m). */
  centre: number;
}

/** The point on the line nearest (x, z), measured on the level (heights do not count). */
export function projectLine(l: BalanceLine, x: number, z: number): LineProjection {
  const { cum } = lengths(l);
  let best: LineProjection | null = null;
  let bestD = Infinity;
  const n = l.points.length;
  for (let i = 1; i < n; i++) {
    const a = l.points[i - 1] as Vec3Tuple;
    const b = l.points[i] as Vec3Tuple;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const h2 = dx * dx + dz * dz;
    if (h2 < 1e-12) continue;
    const raw = ((x - a[0]) * dx + (z - a[2]) * dz) / h2;
    const t = Math.max(0, Math.min(1, raw));
    const seg = (cum[i] as number) - (cum[i - 1] as number);
    const s = (cum[i - 1] as number) + t * seg;
    const off = swayOffset(l, s);
    const hl = Math.sqrt(h2);
    const ux = dx / hl;
    const uz = dz / hl;
    // The swayed centre and the signed distance to the left of the tangent.
    const cx = a[0] + dx * t + uz * off;
    const cz = a[2] + dz * t - ux * off;
    const side = (x - cx) * uz - (z - cz) * ux;
    const along = raw < 0 ? -raw * hl : raw > 1 ? (raw - 1) * hl : 0;
    const d = Math.hypot(side, along);
    if (d < bestD) {
      bestD = d;
      const centre = a[1] + (b[1] - a[1]) * t;
      best = { s, inside: (i > 1 || raw >= 0) && (i < n - 1 || raw <= 1) && along === 0, side, top: centre + l.radius, centre };
    }
  }
  return best ?? { s: 0, inside: false, side: Infinity, top: -Infinity, centre: -Infinity };
}

/**
 * Height of the line's surface under a foot at (x, z) for the foot IK and the probes (`GroundFn` shape): the round top
 * of the line within `reach` m of its centre, else null. A foot beside a thin wire stands at the wire's centre height
 * (gripping its side). `yRef` is where the ray starts: only a line under it counts.
 */
export function lineGround(l: BalanceLine, x: number, z: number, yRef: number, reach = 0.04): { y: number; nx: number; ny: number; nz: number } | null {
  const p = projectLine(l, x, z);
  if (!p.inside || Math.abs(p.side) > reach || p.top > yRef + 1e-6) return null;
  const r = l.radius;
  const d = Math.abs(p.side);
  if (d >= r) return { y: p.centre, nx: 0, ny: 1, nz: 0 };
  const up = Math.sqrt(r * r - d * d);
  // The round top's normal, kept within about 45 degrees of up so a paw on a pipe's shoulder still lies on it.
  const at = lineAt(l, p.s);
  const k = Math.min(0.7, d / r) * Math.sign(p.side);
  const lx = at.dir[1];
  const lz = -at.dir[0];
  const ny = Math.sqrt(1 - k * k);
  return { y: p.centre + up, nx: lx * k, ny, nz: lz * k };
}

/** Steps a slack line's sway: it eases to `rider` amplitude (null: nobody on it, it settles) and swings on. */
export function stepSway(l: BalanceLine, dt: number, rider: { speed: number; walk: number } | null): void {
  const slack = l.moored ? (l.slack ?? 0) : Math.min(BALANCE_SWAY.max, l.slack ?? 0);
  if (slack <= 0) return;
  const sw = (l.sway ??= { amp: 0, phase: 0 });
  const k = rider ? Math.min(1, Math.abs(rider.speed) / Math.max(1e-6, rider.walk)) : 0;
  const want = rider ? slack * (BALANCE_SWAY.idle + (1 - BALANCE_SWAY.idle) * k) : l.moored && !l.gone ? slack * BALANCE_SWAY.idle : 0;
  sw.amp += (want - sw.amp) * (1 - Math.exp(-dt / BALANCE_SWAY.tau));
  if (sw.amp < 1e-6 && !rider) {
    sw.amp = 0;
    sw.phase = 0;
    return;
  }
  sw.phase = (sw.phase + 2 * Math.PI * BALANCE_SWAY.hz * dt) % (Math.PI * 2);
}

/** A respawn starts every line at rest (a respawn is the same whatever came before, P2-151). */
export function resetSway(lines: readonly BalanceLine[]): void {
  for (const l of lines) if (l.sway) l.sway.amp = l.sway.phase = 0;
}
