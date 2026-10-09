import type { RatPose } from '../gait';
import { boneKind, type RatSkeletonDef, type V3 as SkV3 } from '../skeleton';
import { quatAngle, quatFromEuler } from './quat';
import type { BoneGroup } from './types';

/**
 * The rig as the clip system sees it (P2-053): bone order, groups for the masks and the shares the gait adapter uses.
 * `BonePose` is one full pose of the rig (a local quaternion per bone, the hips offset, a root rotation, the tail rest
 * shape and the whisker fan). The gait, every clip sample and every blend produce one; `RatModel.writeBones` applies it.
 */

/**
 * The rest rig has straight legs; the standing pose bends them (LEG_REST), which lifts the paws about 3.3 mm off the
 * floor. The body sits this much lower so the hand and the long hind foot stand on the ground (P2-052; P2-054 foot IK).
 */
export const STANCE_DROP = 0.0033;

/**
 * Pose adapter (P2-051): the gait still writes the flat `RatPose` of the 21 bone rig (hips, chest, head, legs); these
 * shares spread the old single joints over the anatomy bones. Chest pitch and yaw bend the front three spine bones (their
 * weighted pivot sits where the old chest pivot was), the head turn is spread over the two neck bones and the skull.
 */
export const CHEST_SHARES: readonly number[] = [0, 0, 0, 0.15, 0.35, 0.5];
/** The chest shares for a spine of `n` bones: the same split over its last three bones. */
export function chestShares(n: number): number[] {
  const tail = CHEST_SHARES.slice(-3);
  return [...new Array<number>(Math.max(0, n - tail.length)).fill(0), ...tail.slice(Math.max(0, tail.length - n))];
}
export const HEAD_SHARES: readonly number[] = [0.2, 0.35, 0.45];

export interface RigInfo {
  names: string[];
  index: Record<string, number>;
  group: BoneGroup[];
  spine: number[];
  head: number[];
  tail: number[];
  hips: number;
  /** Rest head of the hips bone (rig space), for the root pivot. */
  hipsRest: SkV3;
  chest: number[];
  armChestShare: number;
  /** Rest head of every bone (rig space) and its parent index (-1 for the hips), for the planar leg solver. */
  rest: SkV3[];
  parent: number[];
  /**
   * How far down this rat's body may go compared with Haru's (its belly height over Haru's, squared): a heavy belly hangs
   * lower, so a clip's crouch or splat drops it less (`bindPose` scales downward hips offsets by this).
   */
  lowK: number;
  key: string;
}

export function groupOf(name: string): BoneGroup {
  const k = boneKind(name);
  if (k === 'neck' || k === 'skull' || k === 'jaw' || k === 'ear') return 'head';
  if (k === 'tail') return 'tail';
  return 'body';
}

const rigCache = new Map<string, RigInfo>();
/** The belly ellipsoid of the torso (`ratShape.ts` TORSO, the 'spine' piece): centre height and vertical radius at build 1. */
const BELLY = { y: 0.0285, r: 0.0175 } as const;

/** Rig info for a skeleton (cached by its bone list: every rat with the same spine count shares one). */
export function rigInfo(skel: RatSkeletonDef, build = 1): RigInfo {
  const names = skel.bones.map((b) => b.name);
  const belly = (bd: number): number => BELLY.y - BELLY.r * Math.pow(bd, 0.55) + skel.lift;
  const lowK = +Math.min(1.1, Math.pow(belly(build) / belly(1), 2)).toFixed(3);
  const key = `${names.join(',')}|${lowK}`;
  const hit = rigCache.get(key);
  if (hit) return hit;
  const index: Record<string, number> = {};
  names.forEach((n, i) => (index[n] = i));
  const ix = (n: string): number => {
    const i = index[n];
    if (i === undefined) throw new Error(`rat rig has no bone ${n}`);
    return i;
  };
  const chest = chestShares(skel.spine.length);
  const sh = skel.bones.find((b) => b.name === 'shoulderL')?.parent ?? '';
  const at = skel.spine.indexOf(sh);
  const hipsDef = skel.bones.find((b) => b.name === 'hips');
  const info: RigInfo = {
    names,
    index,
    group: names.map(groupOf),
    spine: skel.spine.map(ix),
    head: [...skel.neck, 'skull'].map(ix),
    tail: skel.tail.map(ix),
    hips: ix('hips'),
    hipsRest: hipsDef ? hipsDef.head : [0, 0, 0],
    chest,
    armChestShare: at < 0 ? 0 : chest.slice(at + 1).reduce((a, b) => a + b, 0),
    rest: skel.bones.map((b) => b.head),
    parent: skel.bones.map((b) => (b.parent ? (index[b.parent] ?? -1) : -1)),
    lowK,
    key,
  };
  rigCache.set(key, info);
  return info;
}

export interface TailState {
  lift: number;
  yaw: number;
  curlPitch: number;
  curlYaw: number;
  stiffness: number;
  /** 1: the tail lies on the plane of the feet (standing); 0: it hangs free below them (hanging, swinging, in the air). */
  floor: number;
}

/**
 * Rotations are kept as euler triples (YXZ, local) and blended component by component, like the gait blends its pose
 * keys: a crossfade between any two poses is continuous (no shortest path flip when two poses are half a turn apart),
 * and the flip's root can run a full 2 PI. `quat(i)` gives the quaternion the model writes.
 */
export class BonePose {
  readonly n: number;
  /** Local euler (x, y, z) per bone, rig bone order. */
  readonly e: Float64Array;
  /** Hips position offset from its rest head (rig space, m before scale), the stance drop and the root pivot included. */
  readonly offset: [number, number, number] = [0, 0, 0];
  /** Euler of the whole body's rotation (applied to the hips on top of its own rotation). */
  readonly root: [number, number, number] = [0, 0, 0];
  readonly tail: TailState = { lift: 0, yaw: 0, curlPitch: 0, curlYaw: 0, stiffness: 1, floor: 1 };
  whisker = 0;
  /** Share of the head look at allowed in this pose (1 normally, 0 in a flip). */
  look = 1;

  constructor(readonly rig: RigInfo) {
    this.n = rig.names.length;
    this.e = new Float64Array(this.n * 3);
    this.reset();
  }

  reset(): this {
    this.e.fill(0);
    this.offset.fill(0);
    this.root.fill(0);
    Object.assign(this.tail, { lift: 0, yaw: 0, curlPitch: 0, curlYaw: 0, stiffness: 1, floor: 1 });
    this.whisker = 0;
    this.look = 1;
    return this;
  }

  copy(b: BonePose): this {
    this.e.set(b.e);
    for (let j = 0; j < 3; j++) {
      this.offset[j] = b.offset[j] as number;
      this.root[j] = b.root[j] as number;
    }
    Object.assign(this.tail, b.tail);
    this.whisker = b.whisker;
    this.look = b.look;
    return this;
  }

  setEuler(bone: number, x: number, y: number, z: number): void {
    this.e[bone * 3] = x;
    this.e[bone * 3 + 1] = y;
    this.e[bone * 3 + 2] = z;
  }

  /** Quaternion (x, y, z, w) of bone i into out at o. */
  quat(i: number, out: Float64Array | number[], o = 0): void {
    quatFromEuler(this.e[i * 3] as number, this.e[i * 3 + 1] as number, this.e[i * 3 + 2] as number, out, o);
  }

  /** Blends toward `src` with a weight per group (override layer). */
  blend(src: BonePose, w: Readonly<Record<BoneGroup, number>>): void {
    const g = this.rig.group;
    const e = this.e;
    for (let i = 0; i < this.n; i++) {
      const k = w[g[i] as BoneGroup];
      if (k <= 0) continue;
      for (let j = i * 3; j < i * 3 + 3; j++) e[j] = (e[j] as number) + ((src.e[j] as number) - (e[j] as number)) * k;
    }
    const b = w.body;
    if (b > 0) {
      for (let j = 0; j < 3; j++) {
        this.offset[j] = (this.offset[j] as number) + ((src.offset[j] as number) - (this.offset[j] as number)) * b;
        // The root takes the short way round: a flip that ended at 2 PI fades back to 0 without spinning back.
        const r0 = this.root[j] as number;
        let d = (src.root[j] as number) - r0;
        d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
        this.root[j] = r0 + d * b;
      }
    }
    const t = w.tail;
    if (t > 0) {
      const a = this.tail;
      const s = src.tail;
      a.lift += (s.lift - a.lift) * t;
      a.yaw += (s.yaw - a.yaw) * t;
      a.curlPitch += (s.curlPitch - a.curlPitch) * t;
      a.curlYaw += (s.curlYaw - a.curlYaw) * t;
      a.stiffness += (s.stiffness - a.stiffness) * t;
      a.floor += (s.floor - a.floor) * t;
    }
    const h = w.head;
    if (h > 0) this.whisker += (src.whisker - this.whisker) * h;
    const any = Math.max(w.body, w.head, w.tail);
    this.look += (src.look - this.look) * any;
  }

  /** Adds `delta` on top (additive layer): every angle and offset moves by the delta times the group weight. */
  add(delta: BonePose, w: Readonly<Record<BoneGroup, number>>): void {
    const g = this.rig.group;
    const e = this.e;
    for (let i = 0; i < this.n; i++) {
      const k = w[g[i] as BoneGroup];
      if (k <= 0) continue;
      for (let j = i * 3; j < i * 3 + 3; j++) e[j] = (e[j] as number) + (delta.e[j] as number) * k;
    }
    const b = w.body;
    if (b > 0) {
      for (let j = 0; j < 3; j++) {
        this.offset[j] = (this.offset[j] as number) + (delta.offset[j] as number) * b;
        this.root[j] = (this.root[j] as number) + (delta.root[j] as number) * b;
      }
    }
    const t = w.tail;
    if (t > 0) {
      const a = this.tail;
      const s = delta.tail;
      a.lift += s.lift * t;
      a.yaw += s.yaw * t;
      a.curlPitch += s.curlPitch * t;
      a.curlYaw += s.curlYaw * t;
      a.stiffness *= 1 + (s.stiffness - 1) * t;
    }
    if (w.head > 0) this.whisker += delta.whisker * w.head;
  }

  /** Largest change of any posed bone (not the tail, which the sim drives) between this pose and `b`, in radians. */
  maxStep(b: BonePose, scratch = new Float64Array(8)): { d: number; bone: number } {
    let d = 0;
    let bone = -1;
    for (let i = 0; i < this.n; i++) {
      if (this.rig.group[i] === 'tail') continue;
      this.quat(i, scratch, 0);
      b.quat(i, scratch, 4);
      const x = quatAngle(scratch, 0, scratch, 4);
      if (x > d) {
        d = x;
        bone = i;
      }
    }
    return { d, bone };
  }
}

/**
 * The gait adapter (P2-051) as a pure function: the 21 bone `RatPose` of the procedural gait to a full `BonePose`. Chest
 * pitch and yaw spread over the front spine bones, the head over neck0, neck1 and the skull, the arms add the chest share
 * of the spine bones after their shoulder, the long hind foot lies flat on the floor (or on the wall when pitched up).
 */
export function gaitToBones(p: RatPose, out: BonePose): BonePose {
  const r = out.rig;
  const ix = r.index;
  const set = (name: string, x: number, y: number, z: number): void => {
    const i = ix[name];
    if (i !== undefined) out.setEuler(i, x, y, z);
  };
  out.reset();
  out.offset[1] = p.bob - STANCE_DROP;
  out.setEuler(r.hips, p.hipsPitch, p.hipsYaw, p.hipsRoll);
  // The whole back's bend (P2-055) spreads evenly over the spine; the gait's chest pitch and yaw stay on the front bones.
  const nS = r.spine.length;
  for (let i = 0; i < nS; i++) {
    const k = r.chest[i] ?? 0;
    out.setEuler(r.spine[i] as number, p.chestPitch * k + p.spineFlex / nS, p.chestYaw * k + p.spineYaw / nS, 0);
  }
  for (let i = 0; i < r.head.length; i++) {
    const k = HEAD_SHARES[i] ?? 0;
    out.setEuler(r.head[i] as number, p.headPitch * k, p.headYaw * k, p.headRoll * k);
  }
  set('earL', -p.earBack * 0.7, 0, p.earBack * 0.5);
  set('earR', -p.earBack * 0.7, 0, -p.earBack * 0.5);
  const ca = r.armChestShare;
  set('upperArmL', p.flUp + p.chestPitch * ca, p.chestYaw * ca, p.splay);
  set('forearmL', p.flLow, 0, 0);
  set('upperArmR', p.frUp + p.chestPitch * ca, p.chestYaw * ca, -p.splay);
  set('forearmR', p.frLow, 0, 0);
  set('thighL', p.hlUp, 0, p.splay);
  set('shinL', p.hlLow, 0, 0);
  set('thighR', p.hrUp, 0, -p.splay);
  set('shinR', p.hrLow, 0, 0);
  // P2-052: the long hind foot lies flat on the ground (heel down) whatever the thigh and shin do; on a wall (the body
  // pitched up steeply) it lies flat against the wall instead. Foot IK (P2-054) replaces this.
  const onFloor = 1 - smoothstepN(0.6, 1.0, Math.abs(p.hipsPitch));
  set('footL', -(p.hlUp + p.hlLow + p.hipsPitch * onFloor), 0, 0);
  set('footR', -(p.hrUp + p.hrLow + p.hipsPitch * onFloor), 0, 0);
  out.tail.lift = p.tailLift;
  out.tail.yaw = p.tailYaw;
  out.whisker = Math.min(1, Math.max(0, p.whisker));
  return out;
}

function smoothstepN(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
