import { LEG_REST } from '../gait';
import { STANCE_DROP, type RigInfo } from './rig';
import type { V3 } from './types';

/**
 * Planted legs for grounded clip poses (P2-053): a planar two bone solve in the side plane, so a crouch, a squash or a
 * splat keeps the hands and the long hind feet on the floor where they stand, with the hand and foot flat. Authoring aid
 * only (the poses stay plain data); the gait's own foot IK is P2-054. Pitch only: yaw is ignored and a leg's roll (splay)
 * shortens its vertical reach by cos(roll).
 */

type P2 = [number, number]; // (y, z)

/** Planted spots sit this far above the standing ones (m): the euler blend between two planted keys dips a little. */
const PLANT_LIFT = 0.0008;


const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const rot = (v: P2, a: number): P2 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
/** World pitch of a direction (0 = straight down, + swings the far end back). */
const angleOf = (d: P2): number => Math.atan2(-d[1], -d[0]);

interface Fk {
  pos: P2[];
  /** Accumulated pitch of each bone's frame (root, ancestors and the bone itself). */
  ang: number[];
}

/** Planar forward kinematics of the whole rig from euler x angles, the hips offset (stance drop included) and the root. */
function fk(rig: RigInfo, e: ArrayLike<number>, offset: readonly number[], rootX: number, pivot: V3): Fk {
  const n = rig.names.length;
  const pos: P2[] = new Array(n);
  const ang: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const p = rig.parent[i] as number;
    const r = rig.rest[i] as V3;
    if (p < 0) {
      const rel = rot([r[1] - pivot[1], r[2] - pivot[2]], rootX);
      pos[i] = [pivot[1] + rel[0] + (offset[1] as number), pivot[2] + rel[1] + (offset[2] as number)];
      ang[i] = rootX + (e[i * 3] as number);
    } else {
      const pr = rig.rest[p] as V3;
      const d = rot([r[1] - pr[1], r[2] - pr[2]], ang[p] as number);
      const pp = pos[p] as P2;
      pos[i] = [pp[0] + d[0], pp[1] + d[1]];
      ang[i] = (ang[p] as number) + (e[i * 3] as number);
    }
  }
  return { pos, ang };
}

const standCache = new Map<string, Fk>();
/** The standing pose (LEG_REST, the gait's idle stance) of this rig. */
function standing(rig: RigInfo): Fk {
  const hit = standCache.get(rig.key);
  if (hit) return hit;
  const e = new Float64Array(rig.names.length * 3);
  const set = (n: string, x: number): void => {
    const i = rig.index[n];
    if (i !== undefined) e[i * 3] = x;
  };
  for (const s of ['L', 'R']) {
    set(`upperArm${s}`, LEG_REST.frontUp);
    set(`forearm${s}`, LEG_REST.frontLow);
    set(`thigh${s}`, LEG_REST.hindUp);
    set(`shin${s}`, LEG_REST.hindLow);
    set(`foot${s}`, -(LEG_REST.hindUp + LEG_REST.hindLow));
  }
  const f = fk(rig, e, [0, -STANCE_DROP, 0], 0, [0, 0, 0]);
  standCache.set(rig.key, f);
  return f;
}

export interface PlantOpts {
  front?: boolean;
  hind?: boolean;
  /** Move the planted spot forward (+) or back (m) from where it stands: one number for the pair, or [left, right]. */
  reachFront?: number | readonly [number, number];
  reachHind?: number | readonly [number, number];
  /**
   * Put the wrists at this rig space point (y, z) instead of their standing spot: front paws hooked on a ledge top. A pair
   * of points ([left, right]) puts each wrist on its own spot (P5-096: paws gripping a valve wheel, one over the other).
   */
  frontAt?: readonly [number, number] | readonly [readonly [number, number], readonly [number, number]];
  /** P5-096: front hands pitched this much (rad, + curls the fingers down) from flat when on `frontAt`: a grip on a rim. */
  frontPitch?: number;
}

/** The wrist spot of side `k` (0 left, 1 right) from `frontAt`, or null. */
function frontSpot(o: PlantOpts, k: 0 | 1): readonly [number, number] | null {
  const a = o.frontAt;
  if (!a) return null;
  return typeof a[0] === 'number' ? (a as readonly [number, number]) : ((a as readonly [readonly [number, number], readonly [number, number]])[k] ?? null);
}

/**
 * Rewrites the pitch of the legs in `e` (eulers, rig order) so the wrists and heels sit where they stand (shifted by
 * the reach), with the hands and hind feet flat. `offset` includes the stance drop.
 */
export function plantLegs(rig: RigInfo, e: Float64Array, offset: readonly number[], rootTurn: number, pivot: V3, o: PlantOpts): void {
  const st = standing(rig);
  // A flip or roll key ends a whole turn round: the legs solve the same as at 0.
  const rootX = wrap(rootTurn);
  const legs: Array<[string, string, string, number, boolean, 0 | 1]> = [];
  const side = (r: number | readonly [number, number] | undefined, k: 0 | 1): number => (typeof r === 'number' ? r : r ? r[k] : 0);
  for (const [s, k] of [['L', 0], ['R', 1]] as const) {
    if (o.front) legs.push([`upperArm${s}`, `forearm${s}`, `paw${s}`, side(o.reachFront, k), true, k]);
    if (o.hind) legs.push([`thigh${s}`, `shin${s}`, `foot${s}`, side(o.reachHind, k), false, k]);
  }
  for (const [up, low, end, reach, isFront, k] of legs) {
    const iu = rig.index[up];
    const il = rig.index[low];
    const ie = rig.index[end];
    if (iu === undefined || il === undefined || ie === undefined) continue;
    const f = fk(rig, e, offset, rootX, pivot);
    const J = f.pos[iu] as P2;
    // A hair above the standing spot: in between two planted keys the euler blend dips a little.
    const spot = isFront ? frontSpot(o, k) : null;
    const target: P2 = spot ? [spot[0], spot[1] + reach] : [(st.pos[ie] as P2)[0] + PLANT_LIFT, (st.pos[ie] as P2)[1] + reach];
    const ru = rig.rest[iu] as V3;
    const rl = rig.rest[il] as V3;
    const re = rig.rest[ie] as V3;
    const L1 = Math.hypot(rl[1] - ru[1], rl[2] - ru[2]);
    const L2 = Math.hypot(re[1] - rl[1], re[2] - rl[2]);
    const A1 = angleOf([rl[1] - ru[1], rl[2] - ru[2]]);
    const A2 = angleOf([re[1] - rl[1], re[2] - rl[2]]);
    // Splay: the leg plane is rolled, so the same vertical drop needs a longer reach in that plane.
    const roll = Math.min(1.2, Math.abs(e[iu * 3 + 2] as number));
    const dv: P2 = [(target[0] - J[0]) / Math.cos(roll), target[1] - J[1]];
    let d = Math.hypot(dv[0], dv[1]);
    d = Math.min(L1 + L2 - 1e-5, Math.max(Math.abs(L1 - L2) + 1e-5, d));
    const phi = angleOf(dv);
    const alpha = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    const parentAng = f.ang[rig.parent[iu] as number] as number;
    let best: [number, number] | null = null;
    for (const sgn of [1, -1]) {
      const th1 = phi + sgn * alpha;
      const E: P2 = [-Math.cos(th1) * L1, -Math.sin(th1) * L1];
      const th2 = angleOf([dv[0] - E[0], dv[1] - E[1]]);
      const upX = th1 - A1 - parentAng;
      const lowX = th2 - A2 - (parentAng + upX);
      // Keep the knee and elbow bending the way they do standing: the lower bone folds forward of the upper one.
      const bend = wrap(th2 - A2 - (th1 - A1));
      if (bend <= 0.02 && (!best || Math.abs(upX - (e[iu * 3] as number)) < Math.abs(best[0] - (e[iu * 3] as number)))) best = [upX, lowX];
    }
    if (!best) continue;
    e[iu * 3] = wrap(best[0]);
    e[il * 3] = wrap(best[1]);
    // Hand and hind foot flat: the same world pitch as standing.
    const f2 = fk(rig, e, offset, rootX, pivot);
    e[ie * 3] = wrap((st.ang[ie] as number) - (f2.ang[il] as number) + (spot ? (o.frontPitch ?? 0) : 0));
  }
}
