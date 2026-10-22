import type { PhysicsWorld } from '../../physics/world';
import { RAT_BODY } from '../../physics/ratController';
import type { Vec3Tuple } from '../../core/events';
import { CLIMB, type Climbable } from '../../systems/climb';
import { MOVE } from './moveTuning';
import { canClimbOut } from './swim';

/**
 * Ledge sensing for the jump-grab. From the rat's chest a ray goes forward to find a wall, then a ray goes down just
 * inside the wall to find its top edge. A ledge can be grabbed when its top is above the feet by `minAbove` to
 * `reach` (the forepaws' reach), the wall is higher than the step height, and there is room to pull up onto it.
 */
export const LEDGE = {
  /** Height of the forward ray above the feet, and of the second, lower ray tried when it misses. */
  chest: 0.07,
  low: 0.035,
  /** The lower ray is only tried this far (m) above the floor under the feet. */
  lowFrom: 0.08,
  /** How far past the capsule surface the wall may be (TECH.md "Ledge grab": moving toward a wall within 0.06 m). */
  wallReach: 0.06,
  /**
   * The ledge top may be this far above the feet and still be grabbed (forepaw reach, TECH.md "Ledge grab": 0.04 to
   * 0.14 m). P2-109: 0.155, the 0.14 m reach plus 15 mm of grip (the paws close over the edge): the full jump tops out at
   * 0.495 m, so the move_course ledge 0.14 m over the nominal 0.50 m apex is 0.145 m over the real one and must be grabbed,
   * while the 0.18 m one (0.185) and the 0.90 m step box from a double jump (0.165) must not.
   */
  reach: 0.155,
  /** A ledge lower than this above the feet is just a step. */
  minAbove: 0.04,
  /** How high above the feet the top search starts; a wall taller than this is not a ledge. */
  searchUp: 0.3,
  /** Clear headroom needed above the ledge top to pull up. */
  headroom: 0.1,
  /** Feet hang this far below the ledge top. */
  hangDrop: 0.085,
  /**
   * Pull up lands the feet this far over the edge (P2-109 attempt 2: 0.11, over half a body length, so the hips and the
   * hind feet end on the top too; 0.055 left the hind legs down the face). A top too shallow for it lands nearer the
   * edge, down to `pullMin` (`landOnTop`).
   */
  pullForward: 0.11,
  pullMin: 0.055,
  /** Shimmy stops this far (m) from where the edge ends (the leading paw stays on it). */
  edgeEnd: 0.045,
  /** The look only (P2-109): the body reaches onto the face of a ledge this jump will catch from this far past the capsule. */
  lookAhead: 0.18,
  /** ... and with its top up to this far over the feet (the jump still rising toward it). */
  lookUp: 0.45,
} as const;

export interface LedgeHit {
  /** World y of the top surface. */
  top: number;
  /** Feet position while hanging (against the wall, below the edge). */
  hang: Vec3Tuple;
  /** Feet position after the pull up (on top, over the edge). */
  land: Vec3Tuple;
  /** Horizontal unit normal of the wall face (pointing out toward the rat). */
  normal: [number, number];
}

/**
 * Where the feet hang (P2-109): at the top's height, `CLIMB.offset` out from the face, like a climb that reached the top
 * of a climbable (the climb pose lowers the hind feet and puts the front paws on the edge). `LedgeHit.hang` stays the
 * sensing point under the edge (shimmy re-senses from it).
 */
export function hangFeet(l: LedgeHit): Vec3Tuple {
  const off = RAT_BODY.radius + RAT_BODY.skin + 0.002 - CLIMB.offset;
  return [l.hang[0] - l.normal[0] * off, l.top, l.hang[2] - l.normal[1] * off];
}

/** Tallest wall section (m) a ledge's climbable stands for under its top (the climb pose reaches 8 cm down it). */
const LEDGE_WALL = 0.2;

/**
 * The ledge as a climbable for the rat's look (P2-109): the hang is the climb pose at the top of this patch and the pull
 * up its climb top mantle, so the P2-081 surface follow bends the back onto the face and arches it over the edge while
 * the crest clip plays the pull up's limbs. The patch runs down from the top to the floor in front (when one is within
 * `LEDGE_WALL`), wide enough for any shimmy; it is only drawn on, never climbed (it is not in the region's list).
 */
export function ledgeClimbable(physics: PhysicsWorld, l: LedgeHit): Climbable {
  const off = RAT_BODY.radius + RAT_BODY.skin + 0.002;
  const wx = l.hang[0] - l.normal[0] * off;
  const wz = l.hang[2] - l.normal[1] * off;
  const floor = physics.groundHeight(wx + l.normal[0] * 0.08, wz + l.normal[1] * 0.08, l.top - 0.02);
  const height = floor !== null && l.top - floor > 0.04 ? Math.min(LEDGE_WALL, l.top - floor) : LEDGE_WALL;
  return { id: `ledge_${wx.toFixed(3)}_${wz.toFixed(3)}_${l.top.toFixed(3)}`, kind: 'wood', base: [wx, l.top - height, wz], normal: [...l.normal], halfWidth: 2, height };
}

/** Unit tangent along a ledge's edge (the rat's right while it faces the wall along -normal). */
export const ledgeTangent = (n: readonly [number, number]): [number, number] => [n[1], -n[0]];

/**
 * Shimmy (P2-109): the hang `along` m further along the edge (+ along `ledgeTangent`), or null when the edge ends there
 * (no wall or top within `LEDGE.edgeEnd` past the new place, a top more than 2 cm off, a turned face) or something
 * stands in the way along the wall.
 */
export function slideLedge(physics: PhysicsWorld, cur: LedgeHit, along: number): LedgeHit | null {
  if (along === 0) return cur;
  const t = ledgeTangent(cur.normal);
  const sg = Math.sign(along);
  // Blocked sideways at the body (a wall or a box beside the ledge): ray along the wall at belly height.
  const side = physics.raycastWorld({ x: cur.hang[0], y: cur.hang[1] + 0.04, z: cur.hang[2] }, { x: t[0] * sg, y: 0, z: t[1] * sg }, Math.abs(along) + RAT_BODY.radius, true);
  if (side) return null;
  const facing: [number, number] = [-cur.normal[0], -cur.normal[1]];
  const at = (d: number): LedgeHit | null => {
    const f: Vec3Tuple = [cur.hang[0] + t[0] * d, cur.hang[1], cur.hang[2] + t[1] * d];
    const h = senseLedge(physics, f, facing);
    if (!h || Math.abs(h.top - cur.top) > 0.02 || h.normal[0] * cur.normal[0] + h.normal[1] * cur.normal[1] < 0.9) return null;
    return h;
  };
  // The paw on the leading side must still find the edge.
  if (!at(along + sg * LEDGE.edgeEnd)) return null;
  return at(along);
}

/** Finds a grabbable ledge ahead of the rat, or null. `facing` is the unit horizontal heading. */
export function senseLedge(physics: PhysicsWorld, feet: Vec3Tuple, facing: [number, number]): LedgeHit | null {
  const p = probeLedge(physics, feet, facing, LEDGE.wallReach, LEDGE.searchUp);
  return p && p.above >= LEDGE.minAbove && p.above <= LEDGE.reach ? p.hit : null;
}

/**
 * P4-012: an edge to climb out onto from the water (`MOVE.swim.climbOut`): a wall ahead along `dir` (unit, horizontal) whose
 * top is at most 0.12 m over the surface (`canClimbOut`), with room to pull up onto it. Null for a taller wall (a 0.2 m edge)
 * or open water.
 */
export function senseClimbOut(physics: PhysicsWorld, feet: Vec3Tuple, dir: [number, number], surface: number): LedgeHit | null {
  const p = probeLedge(physics, feet, dir, LEDGE.wallReach, LEDGE.searchUp);
  return p && canClimbOut(p.hit.top, surface) ? p.hit : null;
}

/**
 * The paws reaching for a ledge (P2-109, the look only): in the air, a ledge `LEDGE.lookAhead` m or less past the capsule
 * that this jump will catch: rising, its top within `reach` of the apex the rat is heading for (`vy` up, `gravity` the
 * rising gravity), or already within reach. The drawn body goes onto the face from here (the snout of a 0.2 m rat sticks
 * out 12 cm past the capsule, so waiting for the grab put the head through the wall).
 */
export function senseLedgeAhead(physics: PhysicsWorld, feet: Vec3Tuple, facing: [number, number], vy: number, gravity: number): LedgeHit | null {
  const p = probeLedge(physics, feet, facing, LEDGE.lookAhead, LEDGE.lookUp);
  if (!p || p.above < LEDGE.minAbove) return null;
  const rise = vy > 0 ? (vy * vy) / (2 * Math.max(1, gravity)) : 0;
  return p.above - rise <= LEDGE.reach ? p.hit : null;
}

/**
 * P2-175 lip catch: a rising jump heading in under an overhang whose rim it can grab (a stool cushion, a bench top, a
 * table lip) is held at the rim instead (a person aims at the cushion; going in under it to land on the tile was a 15 cm
 * take off window in M10). Returns the rim (as a ledge, for the reach look), the underside height and how far (m) the
 * capsule centre may still move toward the face along its normal; null when nothing like that is ahead (or the feet are
 * up past the underside: the ledge grab, `senseLedge`, or a landing on top takes over there).
 */
export interface LipHit {
  ledge: LedgeHit;
  under: number;
  room: number;
}

/**
 * Lip catch numbers: how far ahead of the capsule the underside is looked for, the thickest lip, the hold short of the face,
 * (P2-176) how far a floor under the rim must be over the take off floor to count as the step up the jump lands on, and
 * (P2-179) how square on a new hold's jump must head at the face (cosine, about 53 degrees): one passing alongside a rim,
 * its look ahead strip just under the rim, is not held (a held one goes on to the old 72 degrees).
 */
export const LIP = { ahead: 0.03, thick: 0.25, gap: 0.004, stepUp: 0.05, square: 0.6 } as const;

/** How the body is moving for `senseLip`. */
export interface LipMotion {
  /** Horizontal speed (m/s) along `dir`. */
  speed: number;
  /** How far (m) the body moves this step (the look ahead covers two, so a sprint cannot skip in under the rim). */
  step: number;
  /** The last step held at a rim: the hold goes on until the feet pass the underside. */
  holding: boolean;
  /** Seconds before the feet leave the floor (a jump still gathering), 0 in the air. */
  delay?: number;
  /**
   * P2-176: the height of the floor this jump left (the feet while still gathering). A floor under the rim higher than it
   * is where the jump is going (the low spice board under the high one), so there is no rim to hold at.
   */
  from?: number;
}

/** Feet height `t` s from now for a jump rising at `vy` under `gravity` (falling at the fall gravity past the apex) after `delay`. */
function feetAt(y: number, vy: number, gravity: number, t: number, delay: number): number {
  const tau = Math.max(0, t - delay);
  const g = Math.max(1, gravity);
  const tApex = vy / g;
  if (tau <= tApex) return y + vy * tau - 0.5 * g * tau * tau;
  const d = tau - tApex;
  return y + (vy * vy) / (2 * g) - 0.5 * MOVE.jump.fall * d * d;
}

/**
 * A new hold starts only when this jump would reach the face with its feet still under the underside (it would go in under
 * the rim); a jump that rises past the underside first meets the face as a wall (the ledge grab) or clears the top, as
 * before. A held one goes on until the feet pass the underside (the capsule's round top would still catch the corner).
 */
export function senseLip(physics: PhysicsWorld, feet: Vec3Tuple, dir: [number, number], vy: number, gravity: number, m: LipMotion = { speed: 0, step: 0, holding: false }): LipHit | null {
  if (vy <= 0) return null;
  const holding = m.holding;
  const rise = (vy * vy) / (2 * Math.max(1, gravity));
  const reach = RAT_BODY.radius + LIP.ahead + 2 * m.step;
  // The underside over the strip the capsule moves into next.
  const px = feet[0] + dir[0] * reach;
  const pz = feet[2] + dir[1] * reach;
  const up = physics.raycastWorld({ x: px, y: feet[1] + 0.01, z: pz }, { x: 0, y: 1, z: 0 }, RAT_BODY.halfHeight * 2 + rise + 0.02, false);
  if (!up || up.normal.y > -0.7) return null;
  const under = up.point.y;
  // P2-176: a floor under the rim, higher than the floor the jump left, is the landing this jump is making (from counter A
  // onto the low spice board, the high board 33 cm over it): going in under that rim is the way onto it, never a hold. The
  // hold there stopped the rat dead over the low board's front edge and it landed perched on the corner, then slid off.
  if (m.from !== undefined && under - m.from > LIP.stepUp) {
    const floor = physics.raycastWorld({ x: px, y: under - 0.005, z: pz }, { x: 0, y: -1, z: 0 }, under - 0.005 - m.from, true);
    if (floor && floor.toi > 1e-4 && under - 0.005 - floor.toi > m.from + LIP.stepUp) return null;
  }
  // The rim's face, just above the underside, from the body's centre line.
  const face = physics.raycastWorld({ x: feet[0], y: under + 0.01, z: feet[2] }, { x: dir[0], y: 0, z: dir[1] }, reach + 0.03, true);
  if (!face || face.toi <= 1e-4 || Math.abs(face.normal.y) > 0.3) return null;
  const nl = Math.hypot(face.normal.x, face.normal.z);
  const nx = face.normal.x / nl;
  const nz = face.normal.z / nl;
  if (nx * dir[0] + nz * dir[1] > (holding ? -0.3 : -LIP.square)) return null;
  const sx = face.point.x - nx * 0.02;
  const sz = face.point.z - nz * 0.02;
  const startY = under + LIP.thick + 0.02;
  const down = physics.raycastWorld({ x: sx, y: startY, z: sz }, { x: 0, y: -1, z: 0 }, LIP.thick + 0.04, true);
  if (!down || down.toi <= 1e-4) return null;
  const top = startY - down.toi;
  // This jump must rise to within the paws' reach of the top, and there must be room on top to pull up.
  if (top - (feet[1] + rise) > LEDGE.reach) return null;
  if (physics.raycastWorld({ x: sx - nx * 0.02, y: top + 0.003, z: sz - nz * 0.02 }, { x: 0, y: 1, z: 0 }, LEDGE.headroom, true)) return null;
  const off = RAT_BODY.radius + RAT_BODY.skin + 0.002;
  const ledge: LedgeHit = {
    top,
    hang: [face.point.x + nx * off, top - LEDGE.hangDrop, face.point.z + nz * off],
    land: landOnTop(physics, face.point.x, face.point.z, nx, nz, top),
    normal: [nx, nz],
  };
  // Distance from the body's centre to the face along its normal, less the capsule and a small gap.
  const dn = (feet[0] - face.point.x) * nx + (feet[2] - face.point.z) * nz;
  const room = dn - RAT_BODY.radius - RAT_BODY.skin - LIP.gap;
  if (!holding) {
    const toward = m.speed * -(dir[0] * nx + dir[1] * nz);
    const t = toward > 1e-3 ? Math.max(0, room) / toward : 0;
    if (feetAt(feet[1], vy, gravity, t, m.delay ?? 0) >= under) return null;
  }
  return { ledge, under, room };
}

function probeLedge(physics: PhysicsWorld, feet: Vec3Tuple, facing: [number, number], wallReach: number, searchUp: number): { hit: LedgeHit; above: number } | null {
  // The chest ray, then a lower one (P2-057: the jump rises 5.6 cm a step, so the chest ray can pass over a low top in one
  // step while the top is still in reach; the low ray at `low` sees the wall under any top 0.04 m or more over the feet).
  const dir = { x: facing[0], y: 0, z: facing[1] };
  const reach = RAT_BODY.radius + wallReach;
  let wall = physics.raycastWorld({ x: feet[0], y: feet[1] + LEDGE.chest, z: feet[2] }, dir, reach, false);
  // The low ray only once the rat is well up off the floor under it, so a hop over a 6 cm book never grabs the book.
  if (!wall) {
    const under = physics.groundHeight(feet[0], feet[2], feet[1] + 0.01);
    if (under === null || feet[1] - under >= LEDGE.lowFrom) wall = physics.raycastWorld({ x: feet[0], y: feet[1] + LEDGE.low, z: feet[2] }, dir, reach, false);
  }
  if (!wall || Math.abs(wall.normal.y) > 0.3) return null;
  const nl = Math.hypot(wall.normal.x, wall.normal.z);
  if (nl < 0.5) return null;
  const nx = wall.normal.x / nl;
  const nz = wall.normal.z / nl;
  // Top edge: a ray straight down from just inside the wall, starting above the reach.
  const sx = wall.point.x - nx * 0.02;
  const sz = wall.point.z - nz * 0.02;
  const startY = feet[1] + searchUp;
  const down = physics.raycastWorld({ x: sx, y: startY, z: sz }, { x: 0, y: -1, z: 0 }, searchUp + 0.02, true);
  if (!down || down.toi <= 1e-4) return null; // started inside geometry: the wall is taller than a ledge
  const top = startY - down.toi;
  const above = top - feet[1];
  if (physics.raycastWorld({ x: sx - nx * 0.02, y: top + 0.003, z: sz - nz * 0.02 }, { x: 0, y: 1, z: 0 }, LEDGE.headroom, true)) return null;
  const off = RAT_BODY.radius + RAT_BODY.skin + 0.002;
  const hit: LedgeHit = {
    top,
    hang: [wall.point.x + nx * off, top - LEDGE.hangDrop, wall.point.z + nz * off],
    land: landOnTop(physics, wall.point.x, wall.point.z, nx, nz, top),
    normal: [nx, nz],
  };
  return { hit, above };
}

/**
 * Where a pull up lands (P2-109): `LEDGE.pullForward` in from the face at `(wx, wz)`, or nearer the edge (down to
 * `pullMin`) when the top ends sooner (a shelf board): the first spot back from the far one with ground within 1 cm of
 * the top.
 */
function landOnTop(physics: PhysicsWorld, wx: number, wz: number, nx: number, nz: number, top: number): Vec3Tuple {
  for (let d = LEDGE.pullForward; d > LEDGE.pullMin + 1e-6; d -= 0.0125) {
    const x = wx - nx * d;
    const z = wz - nz * d;
    const g = physics.groundHeight(x, z, top + 0.02);
    if (g !== null && Math.abs(g - top) < 0.01) return [x, top, z];
  }
  return [wx - nx * LEDGE.pullMin, top, wz - nz * LEDGE.pullMin];
}
