import type { Vec3Tuple } from '../../core/events';
import { RAT_BODY } from '../../physics/ratController';
import type { RayHit } from '../../physics/world';
import { toLocal, type Climbable } from '../../systems/climb';
import { isSurface, type Surface } from '../../systems/noise';
import { MOVE } from './moveTuning';

/**
 * Wall kick sensing (P3-002, TECH.md "Traversal": Wall kick, Chimney). In the air the rat touches a wall when a
 * horizontal ray from the capsule's axis (at two heights) meets a steep, flat, non climbable face within `reach` past the
 * capsule. A jump within `MOVE.wallKick.window` s of the touch kicks off it (`kickMotion`). The motion numbers are
 * `MOVE.wallKick` (moveTuning.ts); this file holds the sense geometry and the pure kick arc the unit tests run.
 */
export const WALL_SENSE = {
  /** How far past the capsule surface (and its 2 mm skin) a face still counts as touched (m). */
  reach: 0.012,
  /** Ray heights over the feet (m): the hind feet and the shoulders. */
  heights: [0.025, 0.06] as const,
  /** A face is a wall when its normal's |y| is under this (steeper than 70 degrees). */
  maxNy: Math.cos((70 * Math.PI) / 180),
  /** The ray must meet the face within 60 degrees of square on (dot of the ray and the face normal under -0.5). */
  minFacing: 0.5,
  /** Flat check: rays this far either side along the face (m) must meet it with a normal within `flatDot` of the first. */
  flatSide: 0.025,
  flatDot: 0.97,
  /** A ray that starts inside something thin is ignored (m). */
  minToi: 0.004,
  /** Same wall: normals within this dot and planes within `samePlane` m. */
  sameDot: 0.95,
  samePlane: 0.03,
  /** A press is held (not spent on the double jump) while a kickable wall is this close ahead along the flight (m past the capsule, at most). */
  aheadMax: 0.2,
  /**
   * A wall whose top is at most this far over the feet is low: the double jump (0.25 m) and the ledge grab (0.155 m) get
   * the rat onto it, so with the stick held into it a press is the double jump there, not a kick (M01's 0.7 m dais); one
   * within `clearTop` is taken with the double jump whatever the stick (a rat let go from a hang jumps back up).
   */
  lowTop: 0.42,
  /** A top at most this far over the feet is cleared by the double jump alone: the press is the double jump whatever the stick. */
  clearTop: 0.25,
  /** The top is looked for this far inside the face (m). */
  topIn: 0.012,
} as const;

export type RayFn = (origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number, solid?: boolean) => RayHit | null;

export interface WallHit {
  /** Horizontal unit normal of the face (pointing out, toward the rat). */
  normal: [number, number];
  /** The face's plane offset along `normal` (normal . point, horizontal). */
  plane: number;
  point: Vec3Tuple;
  surface: Surface;
  /** Distance from the capsule's axis to the face (m). */
  dist: number;
  /** Height of the wall's top over the feet when it is low (`WALL_SENSE.lowTop` or less), else null (a tall wall). */
  top: number | null;
}

/** The capsule's axis to its surface plus the controller skin (m). */
export const BODY_REACH = RAT_BODY.radius + RAT_BODY.skin;

/** True when `p` lies on a climbable patch facing the same way (a towel, a ladder): those are climbed, never kicked off. */
function onClimbable(climbables: readonly Climbable[], p: Vec3Tuple, n: [number, number]): boolean {
  for (const c of climbables) {
    if (c.normal[0] * n[0] + c.normal[1] * n[1] < 0.8) continue;
    const l = toLocal(c, p);
    if (Math.abs(l.d) < 0.05 && Math.abs(l.u) <= c.halfWidth + 0.02 && l.h >= -0.02 && l.h <= c.height + 0.02) return true;
  }
  return false;
}

/**
 * The first kickable wall along any of `dirs` (unit horizontal [x, z]) within `reach` m past the capsule, or null. A
 * kickable wall is steep (over 70 degrees), flat over the paws' width (a pole, a cord or a corner edge is not) and not a
 * climbable patch.
 */
export function senseWall(ray: RayFn, feet: Vec3Tuple, dirs: ReadonlyArray<readonly [number, number]>, climbables: readonly Climbable[] = [], reach: number = WALL_SENSE.reach): WallHit | null {
  const len = BODY_REACH + reach;
  let best: WallHit | null = null;
  for (const d of dirs) {
    const dl = Math.hypot(d[0], d[1]);
    if (dl < 1e-6) continue;
    const dx = d[0] / dl;
    const dz = d[1] / dl;
    for (const h of WALL_SENSE.heights) {
      const o = { x: feet[0], y: feet[1] + h, z: feet[2] };
      const hit = ray(o, { x: dx, y: 0, z: dz }, len, true);
      if (!hit || hit.toi < WALL_SENSE.minToi) continue;
      if (Math.abs(hit.normal.y) >= WALL_SENSE.maxNy) continue;
      const nl = Math.hypot(hit.normal.x, hit.normal.z);
      if (nl < 1e-6) continue;
      const n: [number, number] = [hit.normal.x / nl, hit.normal.z / nl];
      if (dx * n[0] + dz * n[1] > -WALL_SENSE.minFacing) continue;
      // Flat over the paws' width: both side rays meet the same face.
      const t: [number, number] = [n[1], -n[0]];
      let flat = true;
      for (const s of [-1, 1]) {
        const so = { x: o.x + t[0] * WALL_SENSE.flatSide * s, y: o.y, z: o.z + t[1] * WALL_SENSE.flatSide * s };
        const sh = ray(so, { x: -n[0], y: 0, z: -n[1] }, hit.toi * Math.abs(dx * n[0] + dz * n[1]) + 0.02, true);
        const sl = sh ? Math.hypot(sh.normal.x, sh.normal.z) : 0;
        if (!sh || sh.toi < WALL_SENSE.minToi || sl < 1e-6 || (sh.normal.x * n[0] + sh.normal.z * n[1]) / sl < WALL_SENSE.flatDot) {
          flat = false;
          break;
        }
      }
      if (!flat) continue;
      const point: Vec3Tuple = [hit.point.x, hit.point.y, hit.point.z];
      if (onClimbable(climbables, point, n)) continue;
      const dist = Math.abs((feet[0] - point[0]) * n[0] + (feet[2] - point[2]) * n[1]);
      if (best && best.dist <= dist) continue;
      best = { normal: n, plane: point[0] * n[0] + point[2] * n[1], point, surface: isSurface(hit.surface) ? hit.surface : 'concrete', dist, top: wallTop(ray, point, n, feet[1]) };
    }
  }
  return best;
}

/**
 * The top of the wall at `point` (face normal `n`) over the feet height `feetY` when it is `WALL_SENSE.lowTop` or less,
 * else null: a ray down just inside the face from that height starts inside a taller wall (a hit at 0).
 */
export function wallTop(ray: RayFn, point: Vec3Tuple, n: readonly [number, number], feetY: number): number | null {
  const y0 = feetY + WALL_SENSE.lowTop + 0.005;
  const hit = ray({ x: point[0] - n[0] * WALL_SENSE.topIn, y: y0, z: point[2] - n[1] * WALL_SENSE.topIn }, { x: 0, y: -1, z: 0 }, y0 - point[1] + 0.01, true);
  if (!hit || hit.toi < 1e-4) return null;
  return y0 - hit.toi - feetY;
}

/** The same face (the same-wall lock): normals within `sameDot`, planes within `samePlane` m. */
export function sameWall(a: Pick<WallHit, 'normal' | 'plane'>, b: Pick<WallHit, 'normal' | 'plane'>): boolean {
  return a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] > WALL_SENSE.sameDot && Math.abs(a.plane - b.plane) < WALL_SENSE.samePlane;
}

/** A wall touched in the air (`age`: seconds since the touch began) and the wall just kicked off (`left`: s of lock). */
export interface WallTouch {
  hit: WallHit;
  age: number;
  /** Seen this step (false: kept for the rest of the window after the rat came off it). */
  now: boolean;
}

/**
 * One step of the touch record: a wall seen now starts a touch (or continues the same one), a wall no longer seen is kept
 * until the window has passed. Pure.
 */
export function stepTouch(cur: WallTouch | null, seen: WallHit | null, dt: number): WallTouch | null {
  if (seen) {
    if (cur && sameWall(cur.hit, seen)) return { hit: seen, age: cur.age + dt, now: true };
    return { hit: seen, age: 0, now: true };
  }
  if (!cur) return null;
  const age = cur.age + dt;
  return age <= MOVE.wallKick.window + 1e-9 ? { hit: cur.hit, age, now: false } : null;
}

/** True when this touch can be kicked off now: inside the window and not the wall locked after the last kick. */
export function kickable(touch: WallTouch | null, lock: { hit: Pick<WallHit, 'normal' | 'plane'>; t: number } | null): boolean {
  if (!touch || touch.age > MOVE.wallKick.window + 1e-9) return false;
  return !(lock && lock.t > 0 && sameWall(lock.hit, touch.hit));
}

/** The kick off a wall with outward normal `n`: horizontal velocity (m/s, x and z) and the vertical speed (m/s). */
export function kickMotion(n: readonly [number, number]): { vel: [number, number]; vy: number } {
  return { vel: [n[0] * MOVE.wallKick.out, n[1] * MOVE.wallKick.out], vy: MOVE.wallKick.up };
}

export interface KickArc {
  /** Highest point above the kick (m). */
  gain: number;
  /** Seconds to that point. */
  tApex: number;
  /** Horizontal distance from the wall face where the feet come back to `land` m under the kick point (m). */
  out: number | null;
}

/**
 * The kick's arc with the stick let go, on the game's 60 Hz semi implicit step (vy -= g dt; y += vy dt): kick rise gravity
 * while rising, then the fall gravity; air drag only. `drop` is how far under the kick the feet land (the kick height
 * over the floor). The feet start `BODY_REACH` out from the face.
 */
export function kickArc(drop: number, dt = 1 / 60): KickArc {
  let vy: number = MOVE.wallKick.up;
  let v: number = MOVE.wallKick.out;
  let y = 0;
  let x = BODY_REACH;
  let gain = 0;
  let tApex = 0;
  for (let k = 1; k < 600; k++) {
    const g = vy > 0 ? MOVE.wallKick.rise : MOVE.jump.fall;
    vy = Math.max(-MOVE.jump.terminal, vy - g * dt);
    y += vy * dt;
    v = Math.max(0, v - MOVE.air.drag * dt);
    x += v * dt;
    if (y > gain) {
      gain = y;
      tApex = k * dt;
    }
    if (y <= -drop) return { gain, tApex, out: x };
  }
  return { gain, tApex, out: null };
}

/**
 * A chimney of two walls `width` m apart (inner faces), kicked on every touch from a first touch at `from` m: the kicks
 * until the feet reach `top` m (null when they never do in `max` kicks) and the feet height at each touch after a kick.
 * `held`: the stick is held across toward the next wall (no air drag on the flight), else let go. Pure, for the tests.
 */
export function chimneyKicks(width: number, from: number, top: number, o: { held?: boolean; max?: number } = {}, dt = 1 / 60): { kicks: number | null; touches: number[] } {
  const gap = width - 2 * BODY_REACH;
  const drag = o.held ? 0 : MOVE.air.drag;
  const touches: number[] = [];
  let y = from;
  for (let kick = 1; kick <= (o.max ?? 10); kick++) {
    let vy: number = MOVE.wallKick.up;
    let v: number = MOVE.wallKick.out;
    let x = 0;
    for (let k = 1; k < 600; k++) {
      const g = vy > 0 ? MOVE.wallKick.rise : MOVE.jump.fall;
      vy = Math.max(-MOVE.jump.terminal, vy - g * dt);
      y += vy * dt;
      v = Math.max(0, v - drag * dt);
      x += v * dt;
      if (y >= top) return { kicks: kick, touches };
      if (y <= 0) return { kicks: null, touches };
      if (x >= gap) break;
    }
    touches.push(y);
  }
  return { kicks: null, touches };
}

/**
 * P5-076 (decisions.md "2026-10-31 Wall kick without left and right keys"): a chimney is two tall, flat, kickable walls
 * facing each other at most `MOVE.wallKick.chimney.width` m apart (inner faces). In one the chain runs on the jump button
 * alone: a press in the air darts to a wall and kicks off it, and each kick flies across to the other wall whatever the
 * stick says (`chimneyVel`).
 */
export interface Chimney {
  /** The wall the rat goes to next (its face normal points back at the rat). */
  to: WallHit;
  /** The wall across from it. */
  other: WallHit;
  /** Inner faces apart (m). */
  width: number;
}

/** A wall the double jump alone clears (top within `WALL_SENSE.clearTop` over the feet): not a chimney wall. */
const clearable = (h: WallHit): boolean => h.top !== null && h.top <= WALL_SENSE.clearTop;

/** True when `a` and `b` face each other (opposite normals). */
export function facesAcross(a: Pick<WallHit, 'normal'>, b: Pick<WallHit, 'normal'>): boolean {
  return a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] < -WALL_SENSE.sameDot;
}

/**
 * The chimney the rat is in, sensed along `dirs` (unit horizontal [x, z], for example the facing, its back and both sides):
 * the nearest kickable wall within the chimney width, and a wall facing it across. `prefer` (a unit [x, z], the stick or
 * the flight) picks the wall it points at as `to` when it points at one of the two (over 0.5 of the way); else `to` is the
 * nearer wall. Null when there is no such pair, or either wall is low enough for the double jump alone.
 */
export function senseChimney(
  ray: RayFn,
  feet: Vec3Tuple,
  dirs: ReadonlyArray<readonly [number, number]>,
  climbables: readonly Climbable[] = [],
  prefer: readonly [number, number] | null = null,
): Chimney | null {
  const width = MOVE.wallKick.chimney.width;
  let best: Chimney | null = null;
  for (const d of dirs) {
    const a = senseWall(ray, feet, [d], climbables, width - BODY_REACH);
    if (!a || clearable(a) || (best && Math.min(best.to.dist, best.other.dist) <= a.dist)) continue;
    const b = senseWall(ray, feet, [a.normal], climbables, width - BODY_REACH);
    if (!b || clearable(b) || !facesAcross(a, b) || a.dist + b.dist > width + 1e-6) continue;
    const [near, far] = a.dist <= b.dist ? [a, b] : [b, a];
    if (!best || near.dist < Math.min(best.to.dist, best.other.dist)) best = { to: near, other: far, width: near.dist + far.dist };
  }
  if (best && prefer) {
    const at = (h: WallHit): number => -(prefer[0] * h.normal[0] + prefer[1] * h.normal[1]);
    if (at(best.other) > 0.5) best = { to: best.other, other: best.to, width: best.width };
  }
  return best;
}

/**
 * One air step of a chimney flight (P5-076): the speed across toward the next wall (`dir`, unit [x, z]) never drops under
 * `along` m/s (no drag, and a stick held back at the wall just left is ignored), and the stick only drifts the rat along
 * the walls, at most `MOVE.wallKick.chimney.steer` m/s (eased over `steerTau` s). `stick` is the stick's target velocity
 * (m/s, world [x, z]). Pure.
 */
export function chimneyVel(vel: readonly [number, number], dir: readonly [number, number], along: number, stick: readonly [number, number], dt: number): [number, number] {
  const C = MOVE.wallKick.chimney;
  const a = Math.max(along, vel[0] * dir[0] + vel[1] * dir[1]);
  const tv: [number, number] = [vel[0] - (vel[0] * dir[0] + vel[1] * dir[1]) * dir[0], vel[1] - (vel[0] * dir[0] + vel[1] * dir[1]) * dir[1]];
  const sa = stick[0] * dir[0] + stick[1] * dir[1];
  let st: [number, number] = [stick[0] - sa * dir[0], stick[1] - sa * dir[1]];
  const sl = Math.hypot(st[0], st[1]);
  if (sl > C.steer) st = [(st[0] / sl) * C.steer, (st[1] / sl) * C.steer];
  const k = Math.min(1, dt / C.steerTau);
  return [a * dir[0] + tv[0] + (st[0] - tv[0]) * k, a * dir[1] + tv[1] + (st[1] - tv[1]) * k];
}

/**
 * P5-078: a chimney flight whose feet cleared the top of the wall ahead lands on that top (it never flies on past the far
 * face). `normal` and `plane` are the wall's face (the normal points back into the chimney), `topY` the top's height,
 * `depth` how far past the face the rat's centre stops (m), `t` seconds since it began.
 */
export interface TopLand {
  normal: [number, number];
  plane: number;
  topY: number;
  depth: number;
  t: number;
}

/**
 * The top landing for a flight that just lost the wall ahead (`to`, last sensed) with the feet at `feet`: a ray down just
 * inside the face from over the feet finds a flat top at or under the feet, and rays further in measure how deep it goes.
 * Null when the feet are not over a top (the flight ran out of wall along the chimney, or timed out) or the top is thinner
 * than `MOVE.wallKick.chimney.topMin`. Pure but for the rays.
 */
export function senseTopLand(ray: RayFn, feet: Vec3Tuple, to: Pick<WallHit, 'normal' | 'plane' | 'point'>, feetSlack = 0.03): TopLand | null {
  const C = MOVE.wallKick.chimney;
  const n = to.normal;
  const y0 = feet[1] + WALL_SENSE.heights[1] + 0.01;
  // A point on the face line at the feet (the face's point moved along the face to the rat).
  const tg: [number, number] = [n[1], -n[0]];
  const along = (feet[0] - to.point[0]) * tg[0] + (feet[2] - to.point[2]) * tg[1];
  const base: [number, number] = [to.point[0] + tg[0] * along, to.point[2] + tg[1] * along];
  const down = (d: number): number | null => {
    const hit = ray({ x: base[0] - n[0] * d, y: y0, z: base[1] - n[1] * d }, { x: 0, y: -1, z: 0 }, y0 - feet[1] + 0.25, true);
    if (!hit || hit.toi < 1e-4 || hit.normal.y < 0.7) return null;
    return y0 - hit.toi;
  };
  const topY = down(WALL_SENSE.topIn);
  if (topY === null || topY > feet[1] + feetSlack) return null;
  // How deep the top goes (2 cm steps, up to twice the stop depth).
  let deep: number = WALL_SENSE.topIn;
  for (let d = 0.02; d <= 2 * C.topDepth + 1e-9; d += 0.02) {
    const y = down(d);
    if (y === null || Math.abs(y - topY) > 0.01) break;
    deep = d;
  }
  if (deep + 0.01 < C.topMin) return null;
  // P5-082: a thin top is landed a little short of its middle (the far edge stays about 4 cm past the body on a 0.1 m top).
  return { normal: [n[0], n[1]], plane: to.plane, topY, depth: Math.min(C.topDepth, Math.max(0.015, deep / 2 - 0.01)), t: 0 };
}

/**
 * One air step of a top landing (P5-078): across the face (toward the wall, `-normal`) the rat goes on at its speed (at least
 * `MOVE.wallKick.chimney.topSeek`, never past the stop depth in one step) until its centre at `feet` is `land.depth` past
 * the face, then the speed across is 0 so it drops onto the top; along the face the stick drifts it as in a chimney flight
 * (`chimneyVel`). `stick` is the stick's target velocity (m/s, world [x, z]). Pure.
 */
export function topLandVel(vel: readonly [number, number], land: Pick<TopLand, 'normal' | 'plane' | 'depth'>, feet: Vec3Tuple, stick: readonly [number, number], dt: number): [number, number] {
  const C = MOVE.wallKick.chimney;
  const dir: [number, number] = [-land.normal[0], -land.normal[1]];
  const past = land.plane - (feet[0] * land.normal[0] + feet[2] * land.normal[1]);
  const left = Math.max(0, land.depth - past);
  const cur = vel[0] * dir[0] + vel[1] * dir[1];
  const a = left <= 1e-4 ? 0 : Math.min(Math.max(cur, C.topSeek), left / dt);
  const v = chimneyVel(vel, dir, 0, stick, dt);
  const va = v[0] * dir[0] + v[1] * dir[1];
  return [v[0] + (a - va) * dir[0], v[1] + (a - va) * dir[1]];
}
