import * as THREE from 'three';
import { contactWorld, LegSolver, legDefs, type LegBones, type LegDef } from '../footIk';
import type { RatModel } from '../ratModel';
import { tailRadius } from '../skeleton';
import { gradient, raycast, type Field2, type V2 } from './field';
import { FOLLOW_DEFAULTS, SpineFollow2D, type SpineStations } from './follow2d';
import { LevelPath, type PathPoint } from './path';

/**
 * Surface following spine on the rat rig (P2-081, decisions.md 2026-10-09 "Spine follows the surface at corners", VERIFY.md
 * rubric 17). A transition (floor to wall, wall to top over an edge, top to wall going down, an outside corner, a pipe)
 * is a plane (`SurfaceFrame`: origin, forward, up in world) and a solid in it (`SurfaceSpec`, 2D fields). The spine path
 * is a level set of the smoothed solid at the spine line's height; the lead (snout end) moves along it to where the owner
 * says (`drive`), the spine stations follow its breadcrumbs (`SpineFollow2D`), and this turns that into the rig:
 *
 * - the hips (root) go to the pelvis chord on the chain, turned to it (no faster than 3.8 degrees per 60 Hz step);
 * - every spine, neck and skull bone gets the bend between its segment and its parent's (35 degrees at most);
 * - the hind legs ride the hips and the front legs the shoulder bone, so at a corner the front paws are already on the
 *   wall while the hind feet are still on the floor; `placeFeet` then puts each foot on the surface under it (the P2-054
 *   leg solver, on the local surface normal) wherever the walking IK is not;
 * - the tail's rest targets follow the tail path (a level set close to the surface, rounded over edges) behind the hips.
 *
 * The physics capsule never bends: this is the visual skeleton only. With weight 0 nothing changes.
 */

export interface SurfaceSpec {
  /** Cache key: the paths are built once per key (and rat scale). */
  key: string;
  /** Exact solid (clearance, rays, feet on the surface). */
  solid: Field2;
  /** Smoothed solid the spine path is a level set of (inside corners filleted, outside edges arched over). */
  spine: Field2;
  /** Smoothed solid for the tail path (a bigger arch over an outside edge: the tail bridges it instead of folding). */
  tail: Field2;
  /** A point near the path's start and the way forward along it. */
  start: V2;
  dir: V2;
  back: number;
  ahead: number;
}

export interface SurfaceFrame {
  /** World point of the plane's (0, 0). */
  origin: THREE.Vector3;
  /** Unit world directions of the plane's +x (forward) and +y (up, the body's back side on a flat floor). */
  forward: THREE.Vector3;
  up: THREE.Vector3;
}

/** One frame's drive: where the lead should be on the spine path (arc length, m), and how much the layer counts. */
export interface SurfaceDrive {
  spec: SurfaceSpec;
  frame: SurfaceFrame;
  /** Target arc length of the lead on the spine path (`SurfaceFollow.path(spec)`). */
  s: number;
  /** 0..1 how much the follow owns the trunk (fades in and out; no snap). */
  weight: number;
}

/** Spine line height over the surface (m at scale 1), outside rounding and the tail's height (P2-081 tuning). */
export const SURFACE = {
  /** Height of the spine path over the (smoothed) surface: the spine line of the climb pose. */
  spineHeight: 0.045,
  /** Lead station: on the snout, this far forward (m, rig z). */
  leadZ: 0.105,
  /** Height of the tail path (m): the tube's radius plus a little. */
  tailHeight: 0.011,
  /** Weight fade (s) when a drive starts or ends. */
  fade: 0.25,
  /** Least spine height a station may sink to (share of `spineHeight`) before the short rays push it out. */
  clear: 0.82,
} as const;

interface Ctx {
  key: string;
  spec: SurfaceSpec;
  spinePath: LevelPath;
  tailPath: LevelPath;
  follow: SpineFollow2D;
}

/** Bones the chain drives, in station order (station 1 on), and the station of the hips and of the tail base. */
interface ChainMap {
  bones: THREE.Bone[];
  /** Index into the follow's angle array per driven bone (segment from its pivot forward). */
  seg: number[];
  hipsStation: number;
  tailStation: number;
  front: number;
}

const AX = new THREE.Vector3(1, 0, 0);
/** Tail joints bend at most this much on a transition (rad), and the tail leaves the pelvis drooping by this. */
/** The tail eases from the base's height down onto the surface over this many segments (P2-081). */
const TAIL_EASE = 4.5;
/** The tail leaves the pelvis drooping this much (rad; the rest shape's root joint is about 30 degrees on a floor), within this. */
const TAIL_DROOP = 0.15;
/** Over this many segments the tail turns from the pelvis line onto the surface curve. */
const TAIL_BLEND = 3;
/** A foot this close to the surface (m) is put on it (further off it is in the air: a reach or a hanging leg). */
const FEET_REACH = 0.05;
/** The skinned sole and toes reach about this far (m) past the foot's bone points. */
const FOOT_SKIN = 0.003;
/** Tail target joints turn at most this much (rad), the root joint (from the drooping pelvis line) less. */
const TAIL_TURN = (28 * Math.PI) / 180;
const TAIL_ROOT_TURN = (10 * Math.PI) / 180;

export class SurfaceFollow {
  /** The weight applied this frame (eased toward the drive's). */
  weight = 0;
  /** Probe reads: the drive's arc length target and the lead's (visual) arc length. */
  sTarget = 0;
  /** How bent the body is (0 flat on the frame's floor, 1 at 20 degrees or more anywhere): the walking IK gives way. */
  bent = 0;
  private ctx: Ctx | null = null;
  private frame: SurfaceFrame = { origin: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) };
  private readonly cache = new Map<string, Ctx>();
  private readonly stations: SpineStations;
  private readonly map: ChainMap;
  private readonly sc: number;
  private readonly legs: LegDef[];
  private readonly legBones: LegBones[];
  private readonly tips: THREE.Vector3[];
  private readonly deepN: V2 = { x: 0, y: 1 };
  private readonly solver = new LegSolver();
  private readonly hipsRest: THREE.Vector3;
  /** Tail targets (world, 13 points) and weight, read by the model's tail step. */
  readonly tailTargets: THREE.Vector3[] = Array.from({ length: 13 }, () => new THREE.Vector3());
  tailWeight = 0;
  private readonly tx = new Float64Array(13);
  private readonly ty = new Float64Array(13);
  private readonly pt: PathPoint = { x: 0, y: 0, tx: 1, ty: 0, nx: 0, ny: 1 };
  private readonly v = Array.from({ length: 8 }, () => new THREE.Vector3());
  private readonly q = Array.from({ length: 5 }, () => new THREE.Quaternion());
  private readonly m = new THREE.Matrix4();
  private readonly g: V2 = { x: 0, y: 0 };

  constructor(readonly model: RatModel) {
    const sk = model.skeletonDef;
    const b = (n: string): (typeof sk.bones)[number] => {
      const f = sk.bones.find((x) => x.name === n);
      if (!f) throw new Error(`rat rig has no bone ${n}`);
      return f;
    };
    this.sc = model.params.scale;
    const names = ['skull', ...[...sk.neck].reverse(), ...[...sk.spine].reverse(), 'hips'];
    const z = [SURFACE.leadZ, ...names.map((n) => b(n).head[2]), sk.tailBase[2]];
    const zs = z.map((v) => v * this.sc);
    const hipsSt = names.length; // station index of the hips (lead is 0)
    this.stations = { z: zs, root: [zs.length - 1, hipsSt - 1] };
    this.map = {
      bones: names.map((n) => model.bone(n as Parameters<RatModel['bone']>[0])),
      // Bone at station j (1..) points along segment j - 1; the hips use the root chord instead.
      seg: names.map((_, i) => i),
      hipsStation: hipsSt,
      tailStation: zs.length - 1,
      front: names.indexOf(model.skeletonDef.bones.find((x) => x.name === 'shoulderL')?.parent ?? 'spine4'),
    };
    this.legs = legDefs(sk);
    // Toe and finger tips in their bone's frame (rest tail minus head), for the foot depth check.
    this.tips = this.legs.map((d) => {
      const bn = b(d.toes ?? d.end);
      return new THREE.Vector3(bn.tail[0] - bn.head[0], bn.tail[1] - bn.head[1], bn.tail[2] - bn.head[2]);
    });
    this.legBones = this.legs.map((d) => ({
      upper: model.bone(d.upper as Parameters<RatModel['bone']>[0]),
      lower: model.bone(d.lower as Parameters<RatModel['bone']>[0]),
      end: model.bone(d.end as Parameters<RatModel['bone']>[0]),
      toes: d.toes ? model.bone(d.toes as Parameters<RatModel['bone']>[0]) : null,
    }));
    const hr = b('hips').head;
    this.hipsRest = new THREE.Vector3(hr[0], hr[1], hr[2]);
  }

  /** The spine path of a spec (built once per key), for owners that turn a physical position into an arc length. */
  path(spec: SurfaceSpec): LevelPath {
    return this.context(spec).spinePath;
  }

  /** P7-098: makes a spec's path and works out its speed table a slice per `next()` (see `SpineFollow2D.prepareSteps`). */
  *warmSteps(spec: SurfaceSpec): Generator<void, void> {
    yield* this.context(spec).follow.prepareSteps();
  }

  /** The follow state of a spec (probes). */
  follower(spec: SurfaceSpec): SpineFollow2D {
    return this.context(spec).follow;
  }

  get active(): boolean {
    return this.ctx !== null && this.weight > 1e-4;
  }

  /** The current lead arc length (or 0). */
  get s(): number {
    return this.ctx?.follow.s ?? 0;
  }

  private context(spec: SurfaceSpec): Ctx {
    const key = `${spec.key}|${this.sc}`;
    let c = this.cache.get(key);
    if (c) return c;
    const hs = SURFACE.spineHeight * this.sc;
    const spinePath = LevelPath.crawl(spec.spine, hs, spec.start, spec.dir, spec.back, spec.ahead);
    const tailPath = LevelPath.crawl(spec.tail, SURFACE.tailHeight * this.sc, spec.start, spec.dir, spec.back, spec.ahead);
    const clear = (x: number, y: number): { d: number; nx: number; ny: number } | null => {
      const d = spec.solid(x, y);
      if (d > hs * 2) return null;
      const n = gradient(spec.solid, x, y);
      return { d, nx: n.x, ny: n.y };
    };
    const clearance = this.stations.z.map((_, i) => (i === 0 ? 0 : hs * SURFACE.clear));
    const follow = new SpineFollow2D(spinePath, this.stations, { ...FOLLOW_DEFAULTS, clear, clearance });
    c = { key, spec, spinePath, tailPath, follow };
    this.cache.set(key, c);
    return c;
  }

  /** Teleport or a new place: no follow until the next drive, which starts from scratch. */
  reset(): void {
    this.ctx = null;
    this.weight = 0;
    this.bent = 0;
    this.tailWeight = 0;
  }

  /**
   * One animation step. `d` null fades the layer out (the body keeps the last chain shape while it fades). A drive on a
   * new spec restarts the chain with the lead at its target and the trail backfilled from the path.
   */
  drive(d: SurfaceDrive | null, dt: number): void {
    const h = Math.max(0, dt);
    const fadeStep = h / SURFACE.fade;
    if (d) {
      const c = this.context(d.spec);
      if (this.ctx !== c || this.weight <= 1e-4) {
        c.follow.reset(d.s);
        this.ctx = c;
      }
      this.frame.origin.copy(d.frame.origin);
      this.frame.forward.copy(d.frame.forward).normalize();
      this.frame.up.copy(d.frame.up).normalize();
      this.sTarget = d.s;
      c.follow.step(d.s, h);
      const want = Math.max(0, Math.min(1, d.weight));
      this.weight += Math.max(-fadeStep, Math.min(fadeStep, want - this.weight));
      if (dt <= 0) this.weight = want;
    } else {
      this.weight = Math.max(0, this.weight - fadeStep);
      if (this.weight <= 1e-4) this.ctx = null;
    }
    // How bent the body is over the frame's floor: the most any segment points up or down.
    const f = this.ctx?.follow;
    let most = 0;
    if (f) {
      for (let i = 0; i < f.angle.length; i++) most = Math.max(most, Math.abs(f.angle[i] as number));
      most = Math.max(most, Math.abs(f.root));
    }
    this.bent = Math.min(1, most / 0.35) * this.weight;
  }

  /** Plane coords (x, y) of a world point. */
  toPlane(p: THREE.Vector3, out: V2 = { x: 0, y: 0 }): V2 {
    const o = this.frame.origin;
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const dz = p.z - o.z;
    out.x = dx * this.frame.forward.x + dy * this.frame.forward.y + dz * this.frame.forward.z;
    out.y = dx * this.frame.up.x + dy * this.frame.up.y + dz * this.frame.up.z;
    return out;
  }

  /** World point of plane coords, plus `lat` m along the lateral axis (the rat's left). */
  toWorld(x: number, y: number, out: THREE.Vector3, lat = 0): THREE.Vector3 {
    const f = this.frame;
    const l = this.v[7] as THREE.Vector3;
    l.crossVectors(f.up, f.forward).normalize();
    return out.copy(f.origin).addScaledVector(f.forward, x).addScaledVector(f.up, y).addScaledVector(l, lat);
  }

  /** Lateral offset (m) of a world point from the plane. */
  lateralOf(p: THREE.Vector3): number {
    const f = this.frame;
    const l = (this.v[7] as THREE.Vector3).crossVectors(f.up, f.forward).normalize();
    return (p.x - f.origin.x) * l.x + (p.y - f.origin.y) * l.y + (p.z - f.origin.z) * l.z;
  }

  /** The exact solid's signed distance at a world point (plane coords), or Infinity without a drive. */
  distance(p: THREE.Vector3): number {
    if (!this.ctx) return Infinity;
    const q = this.toPlane(p, this.g);
    return this.ctx.spec.solid(q.x, q.y);
  }

  /**
   * Writes the chain onto the bones (after `writeBones`): the hips placed and turned onto the pelvis chord, each spine,
   * neck and skull bone bent by its segment's angle over its parent's. Blended by `weight`.
   */
  applyTrunk(offset: readonly number[]): void {
    const c = this.ctx;
    const w = this.weight;
    if (!c || w <= 1e-4) return;
    const fo = c.follow;
    const model = this.model;
    const rig = model.rig;
    rig.updateMatrixWorld(true);
    const sc = this.sc;
    const hs = SURFACE.spineHeight * sc;
    const r = fo.raw;
    // The pelvis turns with its chord (tail base to the first spine joint, one rigid bone), but sits on the hips station
    // itself (on the spine path): placed on the chord it would sink by the chord's sagitta and cut an edge.
    const px = r.px[this.map.hipsStation] as number;
    const py = r.py[this.map.hipsStation] as number;
    const a = fo.root;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    // The hips pivot of the pose (rest plus offset) laid along the pelvis: along it by the offset, over it by its height.
    const hy = (this.hipsRest.y + (offset[1] ?? 0)) * sc - hs;
    const hz = (offset[2] ?? 0) * sc;
    const wx = px + ux * hz - uy * hy;
    const wy = py + uy * hz + ux * hy;
    const hips = model.bone('hips');
    const P = this.v[0] as THREE.Vector3;
    const lat = (offset[0] ?? 0) * sc;
    this.toWorld(wx, wy, P, lat);
    rig.worldToLocal(P);
    hips.position.lerp(P, w);
    // Hips rotation: the frame (rig x left, y up, z forward onto lateral, up, forward), pitched up by the root angle,
    // then the pose's own hips rotation.
    const F = this.frame;
    const L = (this.v[1] as THREE.Vector3).crossVectors(F.up, F.forward).normalize();
    const U = (this.v[2] as THREE.Vector3).crossVectors(F.forward, L).normalize();
    this.m.makeBasis(L, U, F.forward);
    const qf = (this.q[0] as THREE.Quaternion).setFromRotationMatrix(this.m);
    const qp = (this.q[1] as THREE.Quaternion).setFromAxisAngle(AX, -a);
    const rigQ = rig.getWorldQuaternion(this.q[2] as THREE.Quaternion);
    const target = (this.q[3] as THREE.Quaternion).copy(rigQ).invert().multiply(qf).multiply(qp).multiply(hips.quaternion);
    hips.quaternion.slerp(target, w);
    // Bends: each bone's segment angle over its parent's (the hips use the root angle).
    let parentAngle = a;
    const bones = this.map.bones;
    for (let i = bones.length - 1; i >= 0; i--) {
      const bone = bones[i] as THREE.Bone;
      if (bone === hips) continue;
      const ang = fo.angle[this.map.seg[i] as number] as number;
      const bend = ang - parentAngle;
      parentAngle = ang;
      bone.quaternion.premultiply((this.q[4] as THREE.Quaternion).setFromAxisAngle(AX, -bend * w));
    }
    rig.updateMatrixWorld(true);
  }

  /**
   * Feet on the local surface (P2-054 leg solver on the surface normal), for whatever share the walking IK does not
   * hold (`ikWeight`): a foot within 12 mm of the surface goes onto it (a planted pad), one further off keeps its lift.
   */
  placeFeet(ikWeight: number): void {
    const c = this.ctx;
    const free = this.weight * (1 - Math.max(0, Math.min(1, ikWeight)));
    if (!c || this.weight <= 1e-4) return;
    const model = this.model;
    model.rig.updateMatrixWorld(true);
    const C = this.v[3] as THREE.Vector3;
    const N = this.v[4] as THREE.Vector3;
    const Fw = this.v[5] as THREE.Vector3;
    const T = this.v[6] as THREE.Vector3;
    const fo = c.follow;
    const F = this.frame;
    const G = this.v[2] as THREE.Vector3;
    const solid = c.spec.solid;
    for (let i = 0; i < this.legs.length; i++) {
      const def = this.legs[i] as LegDef;
      const bones = this.legBones[i] as LegBones;
      contactWorld(def, bones.end, C);
      const q = this.toPlane(C, this.g);
      const cx = q.x;
      const cy = q.y;
      // The body's own frame at the girdle: forward along its segment, down toward the surface under it.
      const ang = def.front ? (fo.angle[Math.max(0, this.map.front)] as number) : fo.root;
      const tx = Math.cos(ang);
      const ty = Math.sin(ang);
      bones.upper.getWorldPosition(G);
      const gq = this.toPlane(G, this.g);
      // A short ray from under the girdle (the foot's place along the body kept) straight down the body to the surface.
      const along = (cx - gq.x) * tx + (cy - gq.y) * ty;
      const ox = gq.x + tx * along;
      const oy = gq.y + ty * along;
      const inside = solid(cx, cy) < 0;
      const hit = inside ? null : raycast(solid, ox, oy, ty, -tx, FEET_REACH * this.sc * 2);
      let sx: number;
      let sy: number;
      // A foot a blend of poses left inside the surface comes straight out of it (the nearest surface point).
      if (hit !== null) {
        sx = ox + ty * hit;
        sy = oy - tx * hit;
      } else {
        const dd = solid(cx, cy);
        if (dd > FEET_REACH * this.sc) continue;
        const n0 = gradient(solid, cx, cy);
        sx = cx - n0.x * dd;
        sy = cy - n0.y * dd;
      }
      const n = gradient(solid, sx + 1e-4 * tx, sy + 1e-4 * ty);
      // How far the posed foot is over that surface point: a planted pad goes onto it, a foot well off keeps its lift.
      const d = (cx - sx) * n.x + (cy - sy) * n.y;
      if (d > FEET_REACH * this.sc) continue;
      // Wherever the walking IK holds the foot it stays, unless a blend of poses left it in the surface: then it comes out.
      const w = inside ? this.weight : free;
      if (w <= 1e-4) continue;
      const lat = this.lateralOf(C);
      const gap = d < 0.012 * this.sc ? Math.max(0, Math.min(d, 0.002 * this.sc)) : d - 0.01 * this.sc;
      let px = sx + n.x * gap;
      let py = sy + n.y * gap;
      // A lifted foot's target near another face (a pipe beside the floor) is kept out of it too.
      const dt = solid(px, py);
      if (dt < 0) {
        const m = gradient(solid, px, py);
        px -= m.x * dt;
        py -= m.y * dt;
      }
      this.toWorld(px, py, T, lat);
      N.copy(F.forward).multiplyScalar(n.x).addScaledVector(F.up, n.y).normalize();
      Fw.copy(F.forward).multiplyScalar(tx).addScaledVector(F.up, ty);
      const target = { pos: T, normal: N, yaw: 0, fwd: Fw, lift: 0, stance: d < 0.012 * this.sc };
      this.solver.solve(def, bones, target, w);
      model.rig.updateMatrixWorld(true);
      // A flat foot on a curve or in a crease (a pipe on the floor) can still dip a heel or the toes into it: lift the
      // whole foot out by the deepest of them and solve once more.
      // (The skinned sole, heel pad and toes reach about 3 mm past these points.)
      for (let it = 0; it < 3; it++) {
        const deep = this.footDepth(i, bones) - FOOT_SKIN * this.sc;
        if (deep >= 0) break;
        // Out along the normal where it is deepest (the floor, or the wall a toe pokes into at a corner).
        const g = this.deepN;
        T.addScaledVector(F.forward, -deep * g.x).addScaledVector(F.up, -deep * g.y);
        this.solver.solve(def, bones, target, this.weight);
        model.rig.updateMatrixWorld(true);
      }
    }
  }

  /** Least distance (m, negative inside) of a foot's heel or wrist, contact and toe or finger tips to the solid. */
  private footDepth(i: number, b: LegBones): number {
    const c = this.ctx;
    if (!c) return 0;
    const def = this.legs[i] as LegDef;
    const P = this.v[1] as THREE.Vector3;
    let m = Infinity;
    const at = (): void => {
      const q = this.toPlane(P, this.g);
      const d = c.spec.solid(q.x, q.y);
      if (d < m) {
        m = d;
        gradient(c.spec.solid, q.x, q.y, this.deepN);
      }
    };
    b.end.getWorldPosition(P);
    at();
    const H = (this.v[0] as THREE.Vector3).copy(P);
    // The heel pad under and behind the hind foot's heel joint (the wrist pad for a front paw), in the end bone's frame.
    P.set(0, -0.004, def.front ? 0.002 : -0.002).applyMatrix4(b.end.matrixWorld);
    at();
    contactWorld(def, b.end, P);
    at();
    P.lerp(H, 0.5);
    at();
    const tip = this.tips[i] as THREE.Vector3;
    P.copy(tip).applyMatrix4((b.toes ?? b.end).matrixWorld);
    at();
    return m;
  }

  /**
   * Tail targets (world) for the verlet tail (it follows the way the body came, like the spine): along the tail path (a
   * level set close to the surface, rounded over edges) behind the point under the tail base, starting at the base's
   * height and easing down onto the surface over `TAIL_EASE` segments (a smooth cosine, so no joint kinks), the thin end
   * lying on it. `tailWeight` is the share the model blends them in by.
   */
  updateTail(): void {
    const c = this.ctx;
    this.tailWeight = c ? this.weight : 0;
    if (!c || this.tailWeight <= 1e-4) return;
    const model = this.model;
    model.rig.updateMatrixWorld(true);
    const base = model.bone('tail0').getWorldPosition(this.v[3] as THREE.Vector3);
    const lat = this.lateralOf(base);
    const q = this.toPlane(base, this.g);
    const tp = c.tailPath;
    const sN = tp.nearest(q.x, q.y, c.follow.s - c.follow.span, 0.6);
    const pN = tp.at(sN, this.pt);
    const hB = (q.x - pN.x) * pN.nx + (q.y - pN.y) * pN.ny;
    const seg = model.skeletonDef.tailSeg * this.sc;
    const out = this.tailTargets;
    const n = out.length;
    const level = SURFACE.tailHeight * this.sc;
    // A base high over the surface (the body arched over an edge) eases down over a longer stretch.
    const ease = Math.max(TAIL_EASE * seg, hB * 3.2);
    // The pelvis' backward axis drooping a little: the first segments leave the body along it, then blend onto the curve.
    const back = c.follow.root + Math.PI + TAIL_DROOP;
    const bxDir = Math.cos(back);
    const byDir = Math.sin(back);
    const blend = Math.max(TAIL_BLEND * seg, hB * 2.2);
    (out[0] as THREE.Vector3).copy(base);
    // Walk back along the curve over the path (eased from the base's height down onto the surface) and drop a target at
    // every segment length of the curve itself (round an edge the curve is longer than the path under it).
    const ds = 0.002 * this.sc;
    let s = sN;
    let along = 0;
    let px = q.x;
    let py = q.y;
    let i = 1;
    for (let k = 0; k < 800 && i < n; k++) {
      s -= ds;
      const p = tp.at(s, this.pt);
      const walked = sN - s;
      const w = walked >= ease ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * walked) / ease);
      const rest = (tailRadius(i / (n - 1)) + 0.0015) * this.sc - level;
      const h = hB * w + rest * (1 - w);
      let cx = p.x + p.nx * h;
      let cy = p.y + p.ny * h;
      const b = walked >= blend ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * walked) / blend);
      cx = (q.x + bxDir * walked) * (1 - b) + cx * b;
      cy = (q.y + byDir * walked) * (1 - b) + cy * b;
      along += Math.hypot(cx - px, cy - py);
      px = cx;
      py = cy;
      if (along >= i * seg) {
        this.tx[i] = cx;
        this.ty[i] = cy;
        i++;
      }
    }
    for (; i < n; i++) {
      this.tx[i] = this.tx[i - 1] as number;
      this.ty[i] = this.ty[i - 1] as number;
    }
    // Every joint within the limit: walk the targets from the base, each one chased from the joint before it at a
    // segment's length and turned back to the limit (a turn the curve asks for at one joint is spread over the next).
    this.tx[0] = q.x;
    this.ty[0] = q.y;
    let prev = Math.atan2(byDir, bxDir);
    let jx = q.x;
    let jy = q.y;
    for (let k = 1; k < n; k++) {
      const want = Math.atan2((this.ty[k] as number) - jy, (this.tx[k] as number) - jx);
      const lim = k === 1 ? TAIL_ROOT_TURN : TAIL_TURN;
      // Of the turns within the limit, the one nearest the curve's that keeps the tube off the surface (a short ray's
      // worth); if none does, the one furthest from it.
      const need = (tailRadius(k / (n - 1)) + 0.001) * this.sc;
      let best = prev;
      let bestErr = Infinity;
      let fallback = prev;
      let fallbackD = -Infinity;
      for (let t = 0; t <= 12; t++) {
        const a = prev - lim + (2 * lim * t) / 12;
        const dS = c.spec.solid(jx + Math.cos(a) * seg, jy + Math.sin(a) * seg);
        if (dS > fallbackD) {
          fallbackD = dS;
          fallback = a;
        }
        const err = Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want)));
        if (dS >= need && err < bestErr) {
          bestErr = err;
          best = a;
        }
      }
      const a = bestErr < Infinity ? best : fallback;
      jx += Math.cos(a) * seg;
      jy += Math.sin(a) * seg;
      prev = a;
      this.toWorld(jx, jy, out[k] as THREE.Vector3, lat);
    }
  }

  /** Tail point push out of the exact solid (world, in place); true if moved. */
  pushOut(p: { x: number; y: number; z: number }, radius: number): boolean {
    const c = this.ctx;
    if (!c) return false;
    const P = (this.v[6] as THREE.Vector3).set(p.x, p.y, p.z);
    const q = this.toPlane(P, this.g);
    const d = c.spec.solid(q.x, q.y);
    if (d >= radius) return false;
    const n = gradient(c.spec.solid, q.x, q.y);
    const k = radius - d;
    const F = this.frame;
    p.x += (F.forward.x * n.x + F.up.x * n.y) * k;
    p.y += (F.forward.y * n.x + F.up.y * n.y) * k;
    p.z += (F.forward.z * n.x + F.up.z * n.y) * k;
    return true;
  }
}
