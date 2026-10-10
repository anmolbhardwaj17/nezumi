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
}

/** Cables and ropes are thin (P2-117): the rat climbs centred on them (no sideways moves), its limbs wrapped round. */
export const isThin = (c: Climbable): boolean => c.kind === 'cable' || c.kind === 'rope';

export const CLIMB = {
  /** Distance from the wall plane to the capsule centre while climbing (capsule radius + skin). */
  offset: 0.033,
  /** The rat attaches when its centre is within this distance of the plane. */
  reach: 0.065,
  speedUp: 0.36,
  speedDown: 0.4,
  speedSide: 0.26,
  /** Keep the paws this far from the patch's side edges. */
  edgeMargin: 0.015,
  /** How far over the top edge the mantle lands. */
  mantleForward: 0.07,
  /** The top counts as reached this close to it. */
  topEpsilon: 0.004,
  /** Speed pushed away from the wall when jumping off. */
  kickOff: 0.9,
  kickUp: 1.1,
} as const;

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
}

/**
 * Advances the climb position one step, clamped to the patch. Returns the new state (mutated copy). On a thin climbable
 * the sideways input is ignored and the rat slides onto the cable's line (u 0) at the sideways speed.
 */
export function stepClimb(c: Climbable, s: ClimbState, i: ClimbInput, dt: number): ClimbState {
  const upSpeed = i.up >= 0 ? CLIMB.speedUp : CLIMB.speedDown;
  const h = Math.min(c.height, Math.max(0, s.h + i.up * upSpeed * dt));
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
