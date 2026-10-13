import type { Vec3Tuple } from '../core/events';

/**
 * Climbable surfaces (cloth, cables, pipes, rough wood, rope). A climbable is a vertical patch of a wall: its base
 * point on the surface, the horizontal unit normal pointing out into the open air, a half width and a height. The rat
 * hangs on the plane, steers up and sideways, and mantles over the top edge.
 */
export type ClimbKind = 'cloth' | 'cable' | 'pipe' | 'wood' | 'rope';

export interface Climbable {
  id: string;
  kind: ClimbKind;
  /** Centre of the patch's bottom edge, on the wall surface (x, y, z). */
  base: Vec3Tuple;
  /** Horizontal unit normal [x, z] pointing away from the wall. The rat faces the opposite way. */
  normal: [number, number];
  halfWidth: number;
  height: number;
  /**
   * Thin climbables (P2-117, a cable down a counter front): how far out from the base plane (m) the rat's climb line lies,
   * the line its paws close round and its belly rests on (about the middle of the cable). 0 or left out: the wall itself.
   */
  standoff?: number;
  /**
   * P2-062: the surface follow's profile cache key in place of the base point. A pole's face (`poleFace`) moves round the
   * pole with the rat, so its profile (the same at every angle) is keyed by the pole, not by where the face is now.
   */
  key?: string;
}

/** Cables and ropes are thin (P2-117): the rat climbs centred on them (no sideways moves), its limbs wrapped round. */
export const isThin = (c: Climbable): boolean => c.kind === 'cable' || c.kind === 'rope';

export const CLIMB = {
  /** Distance from the wall plane to the capsule centre while climbing (capsule radius + skin). */
  offset: 0.033,
  /** The rat attaches when its centre is within this distance of the plane (also from the air, TECH.md "Traversal"). */
  reach: 0.065,
  /**
   * Speeds (m/s, P2-062, TECH.md "Traversal": the same on walls, towels and poles, in every movement preset): up, down,
   * sideways on a flat patch, the sneak slide down and the sprint climb (stamina, up only). Full speed on the first step:
   * a pole's 1.2 m in 2.2 s has no room for an ease in.
   */
  speedUp: 0.55,
  speedDown: 0.7,
  speedSide: 0.3,
  speedSlide: 1.5,
  speedSprint: 0.85,
  /** Keep the paws this far from the patch's side edges. */
  edgeMargin: 0.015,
  /** How far over the top edge the mantle lands. */
  mantleForward: 0.07,
  /** The top counts as reached this close to it. */
  topEpsilon: 0.004,
  /**
   * Jump off (P2-062): `kickOff` m/s out from the surface (the jump's run, slowed only by the air drag) and `kickUp` m/s up
   * under the other rise gravity (`MOVE.otherRise` 10.8, applied before the first step's move): 0.2 m up, back at the take
   * off height about 0.35 m out.
   */
  kickOff: 1.37,
  kickUp: 2.17,
  /** A climb start or an air grab eases the feet onto the climb line over this long (s), no snap. */
  catch: 0.08,
} as const;

/**
 * Poles (P2-062, TECH.md "Traversal", Pole climb): poles, broom handles, pipes and cables standing free (radius 0.008 to
 * 0.05 m). The rat climbs up and down the axis and circles it with left and right (`circle` rad/s); `hopOn` m: a pole
 * whose foot stands on a prop (a broom head) is taken from the floor up to this far below its foot.
 */
export const POLE = { circle: 2.5, hopOn: 0.12, minRadius: 0.008, maxRadius: 0.05 } as const;

/** A free standing pole (P2-062). The axis runs from `foot` to `top` (it may lean, like a broom on a cabinet). */
export interface ClimbPole {
  id: string;
  kind: ClimbKind;
  foot: Vec3Tuple;
  top: Vec3Tuple;
  radius: number;
  /**
   * Where round the pole the rat may be: the radial yaw (from the axis out to the rat, forward (sin, cos) like a facing)
   * within `half` rad of `mid`. Left out: all the way round. A broom leaning on a cabinet has its back to the cabinet.
   */
  arc?: { mid: number; half: number };
  /** Where a mantle at the top lands (feet), when the top leads onto something (the cabinet behind a broom). */
  exit?: Vec3Tuple;
}

/** Where the rat is on a pole: `theta` the radial yaw (its side of the pole), `h` m along the axis from the foot. */
export interface PoleState {
  theta: number;
  h: number;
}

/** Axis length (m) and unit direction of a pole. */
export function poleAxis(p: ClimbPole): { len: number; dir: Vec3Tuple } {
  const d: Vec3Tuple = [p.top[0] - p.foot[0], p.top[1] - p.foot[1], p.top[2] - p.foot[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  return { len, dir: len > 1e-9 ? [d[0] / len, d[1] / len, d[2] / len] : [0, 1, 0] };
}

/** Unit direction from the axis out toward the rat at radial yaw `theta`, square to the axis (tilts with a leaning pole). */
export function poleRadial(p: ClimbPole, theta: number): Vec3Tuple {
  const { dir } = poleAxis(p);
  const hx = Math.sin(theta);
  const hz = Math.cos(theta);
  const k = hx * dir[0] + hz * dir[2];
  const r: Vec3Tuple = [hx - k * dir[0], -k * dir[1], hz - k * dir[2]];
  const n = Math.hypot(r[0], r[1], r[2]) || 1;
  return [r[0] / n, r[1] / n, r[2] / n];
}

/** A point on the axis `h` m from the foot. */
export function poleAt(p: ClimbPole, h: number): Vec3Tuple {
  const { dir } = poleAxis(p);
  return [p.foot[0] + dir[0] * h, p.foot[1] + dir[1] * h, p.foot[2] + dir[2] * h];
}

/** Feet while climbing a pole: `CLIMB.offset` out from its surface, like a wall (the capsule just clear of the pole). */
export function poleFeet(p: ClimbPole, s: PoleState): Vec3Tuple {
  const a = poleAt(p, s.h);
  const r = poleRadial(p, s.theta);
  const out = p.radius + CLIMB.offset;
  return [a[0] + r[0] * out, a[1] + r[1] * out, a[2] + r[2] * out];
}

const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Clamps a radial yaw into the pole's arc (all of it when it has none). */
export function clampArc(p: ClimbPole, theta: number): number {
  if (!p.arc) return wrapPi(theta);
  const d = wrapPi(theta - p.arc.mid);
  return wrapPi(p.arc.mid + Math.max(-p.arc.half, Math.min(p.arc.half, d)));
}

/**
 * Where `feet` is relative to a pole: `theta` (radial yaw of the feet), `h` along the axis (the feet projected on it),
 * `d` the horizontal gap from the pole's surface to the feet point (m).
 */
export function poleLocal(p: ClimbPole, feet: Vec3Tuple): PoleState & { d: number } {
  const { dir } = poleAxis(p);
  const rel: Vec3Tuple = [feet[0] - p.foot[0], feet[1] - p.foot[1], feet[2] - p.foot[2]];
  const h = rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2];
  // The axis point at the feet's height (horizontal gap, so a leaning pole is judged level like a wall).
  const t = Math.abs(dir[1]) > 1e-6 ? rel[1] / dir[1] : h;
  const ax = p.foot[0] + dir[0] * t;
  const az = p.foot[2] + dir[2] * t;
  const dx = feet[0] - ax;
  const dz = feet[2] - az;
  return { theta: Math.atan2(dx, dz), h, d: Math.hypot(dx, dz) - p.radius };
}

/**
 * The pole the rat can take right now and where on it, or null: within `CLIMB.reach` of its surface, pushing toward its
 * axis (`moveDir`, unit or zero), inside its arc, between its foot (up to `POLE.hopOn` under it) and near its top.
 */
export function findPole(list: readonly ClimbPole[], feet: Vec3Tuple, moveDir: [number, number]): { pole: ClimbPole; s: PoleState } | null {
  let best: { pole: ClimbPole; s: PoleState } | null = null;
  let bestD = Infinity;
  for (const p of list) {
    const l = poleLocal(p, feet);
    if (l.d < -0.01 || l.d > CLIMB.reach) continue;
    const { len } = poleAxis(p);
    if (l.h < -POLE.hopOn || l.h > len - 0.03) continue;
    const into = -(moveDir[0] * Math.sin(l.theta) + moveDir[1] * Math.cos(l.theta));
    if (into < 0.5) continue;
    if (p.arc && Math.abs(wrapPi(l.theta - p.arc.mid)) > p.arc.half + 1e-6) continue;
    if (l.d < bestD) {
      bestD = l.d;
      best = { pole: p, s: { theta: l.theta, h: Math.max(0, l.h) } };
    }
  }
  return best;
}

export interface PoleInput {
  /** +1 up, -1 down (scaled by the stick). */
  up: number;
  /** Circling, rad/s share: +1 turns `theta` up at `POLE.circle`. */
  circle: number;
  sprint?: boolean;
  slide?: boolean;
}

/** One step on a pole: along the axis at the climb speeds, round it at `POLE.circle`, clamped to the axis and the arc. */
export function stepPole(p: ClimbPole, s: PoleState, i: PoleInput, dt: number): PoleState {
  const { len } = poleAxis(p);
  const h = Math.min(len, Math.max(0, s.h + climbRate(i.up, i) * dt));
  const c = Math.max(-1, Math.min(1, i.circle));
  return { theta: clampArc(p, s.theta + c * POLE.circle * dt), h };
}

/** Up at the top of a pole that leads onto something (its `exit`). */
export const poleAtTop = (p: ClimbPole, s: PoleState, up: number): boolean => !!p.exit && up > 0.3 && s.h >= poleAxis(p).len - CLIMB.topEpsilon;

/**
 * The flat face of a pole toward the rat (P2-062) for the climb look and the surface follow: a patch on the plane through
 * the near line square to `theta`, its profile wall `sink` m inside the near line (the body's floor plane, where the
 * belly rests), keyed by the pole so the follow's profile is built once. Written into `out` when given (one object per
 * pole keeps the follow's identity while the rat circles).
 */
export function poleFace(p: ClimbPole, theta: number, sink: number, out?: Climbable): Climbable {
  const nx = Math.sin(theta);
  const nz = Math.cos(theta);
  const f = out ?? ({ id: p.id, kind: p.kind, base: [0, 0, 0], normal: [0, 1], halfWidth: 0, height: 0 } as Climbable);
  f.id = p.id;
  f.kind = p.kind;
  f.base = [p.foot[0] + nx * p.radius, p.foot[1], p.foot[2] + nz * p.radius];
  f.normal = [nx, nz];
  f.halfWidth = p.radius;
  f.height = p.top[1] - p.foot[1];
  f.standoff = -sink;
  f.key = `pole:${p.id}:${sink.toFixed(4)}`;
  return f;
}

/** The climb speed (m/s, signed) for an up input and the sprint and slide holds (TECH.md "Traversal"). */
export function climbRate(up: number, i: { sprint?: boolean; slide?: boolean } = {}): number {
  if (i.slide) return -CLIMB.speedSlide;
  const u = Math.max(-1, Math.min(1, up));
  if (u > 0) return u * (i.sprint ? CLIMB.speedSprint : CLIMB.speedUp);
  return u * CLIMB.speedDown;
}

/** Unit tangent of a climbable (the surface's "right" when looking at the wall). */
export const tangentOf = (c: Climbable): [number, number] => [c.normal[1], -c.normal[0]];

export interface ClimbLocal {
  /** Distance out from the wall plane. */
  d: number;
  /** Sideways offset from the patch centre along the tangent. */
  u: number;
  /** Height above the patch base. */
  h: number;
}

export function toLocal(c: Climbable, p: Vec3Tuple): ClimbLocal {
  const rx = p[0] - c.base[0];
  const rz = p[2] - c.base[2];
  const t = tangentOf(c);
  return { d: rx * c.normal[0] + rz * c.normal[1], u: rx * t[0] + rz * t[1], h: p[1] - c.base[1] };
}

/** Feet position for a climb state (`u` sideways, `h` up from the patch base). */
export function climbFeet(c: Climbable, u: number, h: number): Vec3Tuple {
  const t = tangentOf(c);
  const out = CLIMB.offset + (c.standoff ?? 0);
  return [c.base[0] + c.normal[0] * out + t[0] * u, c.base[1] + h, c.base[2] + c.normal[1] * out + t[1] * u];
}

/** Where a mantle over the top edge lands (feet). */
export function climbTopExit(c: Climbable, u: number): Vec3Tuple {
  const t = tangentOf(c);
  const k = CLIMB.mantleForward; // forward of the plane, onto the wall's top
  return [c.base[0] - c.normal[0] * k + t[0] * u, c.base[1] + c.height, c.base[2] - c.normal[1] * k + t[1] * u];
}

/**
 * The climbable the rat can grab right now, or null. The rat must be standing or falling next to the patch, inside its
 * width, not above its top, and pushing into the wall (`moveDir` is the world direction of the move input, unit or zero).
 */
export function findClimbable(list: readonly Climbable[], feet: Vec3Tuple, moveDir: [number, number]): Climbable | null {
  let best: Climbable | null = null;
  let bestD = Infinity;
  for (const c of list) {
    const l = toLocal(c, feet);
    if (l.d < -0.01 || l.d > CLIMB.reach) continue;
    if (Math.abs(l.u) > c.halfWidth - CLIMB.edgeMargin * 0.5) continue;
    if (l.h < -0.02 || l.h > c.height - 0.03) continue;
    const into = -(moveDir[0] * c.normal[0] + moveDir[1] * c.normal[1]);
    if (into < 0.5) continue;
    if (l.d < bestD) {
      bestD = l.d;
      best = c;
    }
  }
  return best;
}

export interface ClimbState {
  u: number;
  h: number;
}

export interface ClimbInput {
  /** +1 up, -1 down. */
  up: number;
  /** +1 along the tangent. */
  side: number;
  /** Sprint held while climbing up (stamina, `CLIMB.speedSprint`). */
  sprint?: boolean;
  /** Sneak held: slide down at `CLIMB.speedSlide` (P2-062). */
  slide?: boolean;
}

/**
 * Advances the climb position one step, clamped to the patch. Returns the new state (mutated copy). On a thin climbable
 * the sideways input is ignored and the rat slides onto the cable's line (u 0) at the sideways speed.
 */
export function stepClimb(c: Climbable, s: ClimbState, i: ClimbInput, dt: number): ClimbState {
  const h = Math.min(c.height, Math.max(0, s.h + climbRate(i.up, i) * dt));
  if (isThin(c)) {
    const step = CLIMB.speedSide * dt;
    return { u: Math.abs(s.u) <= step ? 0 : s.u - Math.sign(s.u) * step, h };
  }
  const lim = Math.max(0, c.halfWidth - CLIMB.edgeMargin);
  const u = Math.min(lim, Math.max(-lim, s.u + i.side * CLIMB.speedSide * dt));
  return { u, h };
}

export const atTop = (c: Climbable, s: ClimbState, up: number): boolean => up > 0.3 && s.h >= c.height - CLIMB.topEpsilon;
export const atBottom = (s: ClimbState, down: number): boolean => down < -0.3 && s.h <= CLIMB.topEpsilon;

/**
 * P2-171: the stick direction that means "up" for a climb, latched at the grab: the stick held then (it pushed the rat into
 * the surface, whatever the camera yaw), snapped to the nearest of forward, back, left and right. With the camera facing
 * the wall that is forward, as before; a rat that took a pole by pushing left (camera side on) climbs with left.
 */
export function climbStickLatch(stick: { x: number; y: number }): [number, number] {
  if (Math.hypot(stick.x, stick.y) < 0.2) return [0, 1];
  if (Math.abs(stick.y) >= Math.abs(stick.x)) return [0, stick.y >= 0 ? 1 : -1];
  return [stick.x >= 0 ? 1 : -1, 0];
}

/** The stick read in a climb's latched frame: `up` along the latch, `side` to its right (forward latch: the plain stick). */
export function climbStickAxes(stick: { x: number; y: number }, latch: readonly [number, number]): { up: number; side: number } {
  return { up: stick.x * latch[0] + stick.y * latch[1], side: stick.x * latch[1] - stick.y * latch[0] };
}
