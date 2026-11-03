import * as THREE from 'three';
import type { RatModel } from '../ratModel';
import { TORSO, torsoPart } from '../ratShape';
import { ellipsoid, type Sdf } from '../sdf';
import { boneKind } from '../skeleton';

/**
 * Pose checks on a posed RatModel (P2-053, GAME.md "No interpenetration"): how deep the limbs reach into the torso field
 * and how far the paws go under the floor. The torso is the pear of `TORSO` (the ellipsoids the body is meshed from), each
 * ellipsoid carried by the bone its skin follows, so a bent spine moves it; the limbs are the skinned hand and foot
 * vertices plus points on the lower half of the forearm and shin rods. Model at the origin, feet frame (floor y 0).
 */

export interface PoseProbe {
  /** Lowest skinned paw or foot vertex (m, world, floor 0), and which part it is on. */
  groundMin: number;
  groundPart: string;
  /** Deepest limb point inside the torso (m, world; 0 when every point is outside). */
  torsoDepth: number;
  /** Which limb part is deepest, for a failure message. */
  worst: string;
  /** Eye height (m, world). */
  eyeY: number;
  /** Lowest point of the body and head (fur, ears and nose; every 3rd vertex), m world: the floor check for a roll. */
  bodyMin: number;
  /** Rest position (rig space) of the lowest body vertex, to tell which part dips. */
  lowestRest: [number, number, number];
}

interface TorsoPiece {
  f: Sdf;
  bone: THREE.Bone;
  rest: THREE.Vector3;
}

const LIMB_PARTS = ['pawFL', 'pawFR', 'footHL', 'footHR'] as const;
/** Rod radius of the forearm and the shin near their far end (m, model space, `ratBodyField`). */
const ROD = { forearm: 0.0036, shin: 0.0042 } as const;

/** Body vertices below this rest height (m, rig space) are the lower legs, not the trunk. */
const BODY_FROM_Y = 0.014;

const pieceCache = new WeakMap<RatModel, TorsoPiece[]>();

function torsoPieces(m: RatModel): TorsoPiece[] {
  const hit = pieceCache.get(m);
  if (hit) return hit;
  const L = m.skeletonDef.lift;
  const spine = m.skeletonDef.spine.map((n) => m.skeletonDef.bones.find((b) => b.name === n));
  const out: TorsoPiece[] = [];
  for (const t of TORSO) {
    const q = torsoPart(t, m.params);
    const c: [number, number, number] = [q.c[0], q.c[1] + L, q.c[2]];
    let name = 'hips';
    if (t.bone !== 'hips') {
      // The spine bone whose rest segment holds the centre (the nape past the last bone goes with the last one).
      let best = spine[spine.length - 1];
      for (const b of spine) if (b && c[2] >= b.head[2] && c[2] < b.tail[2]) best = b;
      name = best?.name ?? 'hips';
    }
    const def = m.skeletonDef.bones.find((b) => b.name === name);
    out.push({ f: ellipsoid(c, q.r), bone: m.bone(name), rest: new THREE.Vector3(...(def?.head ?? [0, 0, 0])) });
  }
  pieceCache.set(m, out);
  return out;
}

/**
 * The torso field of a posed rat, for checks every frame (P2-054 attempt 2: the foot IK keeps swinging paws out of the
 * chest and haunch). `update()` after the bones move, then `depth(p)` for world points: how far inside the torso the
 * point is (m, world; negative outside).
 */
export class TorsoField {
  private readonly pieces: TorsoPiece[];
  private readonly inv: THREE.Matrix4[];
  private readonly rigInv = new THREE.Matrix4();
  private readonly w = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private sc = 1;

  constructor(private readonly m: RatModel) {
    this.pieces = torsoPieces(m);
    this.inv = this.pieces.map(() => new THREE.Matrix4());
  }

  update(): void {
    const m = this.m;
    this.sc = m.params.scale;
    this.rigInv.copy(m.rig.matrixWorld).invert();
    this.pieces.forEach((p, i) => (this.inv[i] as THREE.Matrix4).multiplyMatrices(this.rigInv, p.bone.matrixWorld).invert());
  }

  depth(p: THREE.Vector3): number {
    const v = this.v.copy(p).applyMatrix4(this.rigInv);
    let d = Infinity;
    for (let i = 0; i < this.pieces.length; i++) {
      const pc = this.pieces[i] as TorsoPiece;
      const w = this.w.copy(v).applyMatrix4(this.inv[i] as THREE.Matrix4).add(pc.rest);
      d = Math.min(d, pc.f(w.x, w.y, w.z));
    }
    return -d * this.sc;
  }
}

/** Measures the current pose (call after the bones are written). */
export function probePose(m: RatModel): PoseProbe {
  m.object.updateMatrixWorld(true);
  const sc = m.params.scale;
  const rigInv = new THREE.Matrix4().copy(m.rig.matrixWorld).invert();
  const pieces = torsoPieces(m).map((p) => {
    // Rig space -> the bone's rest frame (rest rotations are identity, so the rest frame is a translation to its head).
    const boneRig = new THREE.Matrix4().multiplyMatrices(rigInv, p.bone.matrixWorld);
    return { f: p.f, inv: boneRig.invert(), rest: p.rest };
  });
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  /** Torso field at a rig space point (model meters, negative inside). */
  const field = (x: number, y: number, z: number): number => {
    let d = Infinity;
    for (const p of pieces) {
      w.set(x, y, z).applyMatrix4(p.inv).add(p.rest);
      d = Math.min(d, p.f(w.x, w.y, w.z));
    }
    return d;
  };
  let groundMin = Infinity;
  let groundPart = '';
  let depth = 0;
  let worst = '';
  for (const part of LIMB_PARTS) {
    const r = m.ranges[part];
    if (!r) continue;
    for (let i = r[0]; i < r[1]; i++) {
      m.mesh.getVertexPosition(i, v);
      // getVertexPosition is in the mesh's local (rig) space.
      w.copy(v).applyMatrix4(m.rig.matrixWorld);
      if (w.y < groundMin) {
        groundMin = w.y;
        groundPart = part;
      }
      if (i % 2) continue;
      const d = -field(v.x, v.y, v.z) * sc;
      if (d > depth) {
        depth = d;
        worst = part;
      }
    }
  }
  // Rods: the lower half of each forearm and shin, surface = centre line + rod radius.
  for (const s of ['L', 'R']) {
    for (const [bone, child, rod] of [
      [`forearm${s}`, `paw${s}`, ROD.forearm],
      [`shin${s}`, `foot${s}`, ROD.shin],
    ] as const) {
      const a = m.bone(bone).getWorldPosition(new THREE.Vector3()).applyMatrix4(rigInv);
      const b = m.bone(child).getWorldPosition(new THREE.Vector3()).applyMatrix4(rigInv);
      for (let k = 0; k <= 5; k++) {
        v.lerpVectors(a, b, 0.5 + k * 0.1);
        const d = (-field(v.x, v.y, v.z) - rod) * sc;
        if (d > depth) {
          depth = d;
          worst = bone;
        }
      }
    }
  }
  let bodyMin = Infinity;
  let lowestRest: [number, number, number] = [0, 0, 0];
  const pos0 = m.mesh.geometry.getAttribute('position');
  for (const part of ['body', 'earL', 'earR', 'nose']) {
    const r = m.ranges[part];
    if (!r) continue;
    for (let i = r[0]; i < r[1]; i += 3) {
      // The legs are part of the body mesh; their low ends are checked as paws, so only the trunk and head count here.
      if (part === 'body' && pos0.getY(i) < BODY_FROM_Y) continue;
      m.mesh.getVertexPosition(i, v);
      w.copy(v).applyMatrix4(m.rig.matrixWorld);
      if (w.y < bodyMin) {
        bodyMin = w.y;
        lowestRest = [...(Array.from({ length: 3 }, (_, k) => pos0.getComponent(i, k)) as [number, number, number])];
      }
    }
  }
  const eye = m.sockets.eyes.getWorldPosition(new THREE.Vector3());
  return {
    bodyMin,
    lowestRest, groundMin, groundPart, torsoDepth: depth, worst, eyeY: eye.y - m.object.getWorldPosition(new THREE.Vector3()).y };
}

/**
 * Ear seat (P2-082) on the posed model: how far each ear's base rim has pulled away from the head and neck fur compared
 * with the bind pose (m, world; 0 when it sits as it was built, seated in the head). For every base rim point it takes
 * the distance to the nearest fur point now minus that distance at rest; an ear that floats off a stretched neck shows
 * several millimetres.
 */
export function earGap(m: RatModel): { L: number; R: number } {
  m.object.updateMatrixWorld(true);
  const pos0 = m.mesh.geometry.getAttribute('position');
  const v = new THREE.Vector3();
  const r = m.ranges['body'];
  const ids: number[] = [];
  if (r) for (let i = r[0]; i < r[1]; i++) if (pos0.getZ(i) >= 0.03 && pos0.getY(i) >= 0.035) ids.push(i);
  const restFur = new Float32Array(ids.length * 3);
  const fur = new Float32Array(ids.length * 3);
  ids.forEach((i, k) => {
    restFur[k * 3] = pos0.getX(i);
    restFur[k * 3 + 1] = pos0.getY(i);
    restFur[k * 3 + 2] = pos0.getZ(i);
    m.mesh.getVertexPosition(i, v);
    fur[k * 3] = v.x;
    fur[k * 3 + 1] = v.y;
    fur[k * 3 + 2] = v.z;
  });
  const nearest = (a: Float32Array, x: number, y: number, z: number): number => {
    let best = Infinity;
    for (let k = 0; k < a.length; k += 3) {
      const d = (x - (a[k] as number)) ** 2 + (y - (a[k + 1] as number)) ** 2 + (z - (a[k + 2] as number)) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };
  const sc = m.params.scale;
  const gap = (tag: string): number => {
    let worst = 0;
    for (const i of m.marks[tag] ?? []) {
      const d0 = nearest(restFur, pos0.getX(i), pos0.getY(i), pos0.getZ(i));
      m.mesh.getVertexPosition(i, v);
      worst = Math.max(worst, (nearest(fur, v.x, v.y, v.z) - d0) * sc);
    }
    return worst;
  };
  return { L: gap('earBaseL'), R: gap('earBaseR') };
}

/** Nose tip to rump (the tail root, head of tail0) straight line distance on the posed model (m, world). */
export function noseToRump(m: RatModel): number {
  m.object.updateMatrixWorld(true);
  const r = m.ranges['nose'];
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  let n = 0;
  if (r) {
    for (let i = r[0]; i < r[1]; i++) {
      m.mesh.getVertexPosition(i, v);
      c.add(v);
      n++;
    }
  }
  c.multiplyScalar(1 / Math.max(1, n)).applyMatrix4(m.rig.matrixWorld);
  const t = m.bone('tail0').getWorldPosition(new THREE.Vector3());
  return c.distanceTo(t);
}

/**
 * A clip prop in world space (P2-084): a cord (a segment with a radius) or a ledge (a box). The lab builds these from the
 * props it shows; `propClearance` measures the posed rat against them.
 */
export type PropShape = { kind: 'cord'; a: THREE.Vector3; b: THREE.Vector3; radius: number } | { kind: 'ledge'; box: THREE.Box3 } | WheelShape;

/**
 * P5-096: a valve wheel (world): the rim (a torus of `radius` and `tube` round `centre` in the plane normal to `axis`), the
 * spokes as a thin disc inside it (they spin, so they sweep the whole disc) and the hub. Distances are to the union.
 */
export interface WheelShape {
  kind: 'wheel';
  centre: THREE.Vector3;
  /** Unit normal of the wheel's plane. */
  axis: THREE.Vector3;
  radius: number;
  tube: number;
  /** Half the spokes' depth along the axis (m). */
  spoke: number;
  hub: { r: number; half: number };
}

/** Wheel frame of a point: along the axis (u) and out from the axle in the wheel's plane (rho). */
function wheelLocal(w: WheelShape, p: THREE.Vector3): { u: number; rho: number } {
  const d = new THREE.Vector3().subVectors(p, w.centre);
  const u = d.dot(w.axis);
  const rho = Math.sqrt(Math.max(0, d.lengthSq() - u * u));
  return { u, rho };
}
/** Signed distance to a capped cylinder along the axis (radius r, half length h). */
const cylSd = (u: number, rho: number, r: number, h: number): number => {
  const dx = rho - r;
  const dy = Math.abs(u) - h;
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
};
/** Signed distance from a world point to the wheel's rim alone (the torus; m, negative inside). */
export function rimDistance(w: WheelShape, p: THREE.Vector3): number {
  const { u, rho } = wheelLocal(w, p);
  return Math.hypot(rho - w.radius, u) - w.tube;
}

/**
 * P5-096: how the front paws sit on a wheel's rim: per paw the closest skinned hand vertex to the rim's surface (m, negative
 * inside it), and the deepest any hand vertex goes into the spokes' disc or the hub (a paw through the wheel).
 */
export function pawsOnRim(m: RatModel, w: WheelShape): { L: number; R: number; through: number } {
  m.object.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const out = { L: Infinity, R: Infinity, through: 0 };
  for (const [part, k] of [['pawFL', 'L'], ['pawFR', 'R']] as const) {
    const r = m.ranges[part];
    if (!r) continue;
    for (let i = r[0]; i < r[1]; i++) {
      m.mesh.getVertexPosition(i, v);
      v.applyMatrix4(m.rig.matrixWorld);
      out[k] = Math.min(out[k], rimDistance(w, v));
      const { u, rho } = wheelLocal(w, v);
      const inner = Math.min(cylSd(u, rho, w.radius - w.tube, w.spoke), cylSd(u, rho, w.hub.r, w.hub.half));
      out.through = Math.min(out.through, inner);
    }
  }
  return out;
}

export interface PropClearance {
  /** Closest head point (snout, skull, jaw fur and the nose) to the prop surface (m, world; negative inside it). */
  head: number;
  /** Closest trunk point (body fur, not the legs, paws, head or tail) to the prop surface (m, world; negative inside). */
  body: number;
  /** Rest position (rig space) of the closest head and trunk vertex, to tell which part it is. */
  headRest: [number, number, number];
  bodyRest: [number, number, number];
}

/** Body mesh vertices by part (P2-084), from their skin weights: head (skull and jaw) and trunk (no legs). Cached per model. */
const partCache = new WeakMap<RatModel, { head: number[]; trunk: number[] }>();
function bodyParts(m: RatModel): { head: number[]; trunk: number[] } {
  const hit = partCache.get(m);
  if (hit) return hit;
  const g = m.mesh.geometry;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const pos0 = g.getAttribute('position');
  const bones = m.mesh.skeleton.bones;
  const head: number[] = [];
  const trunk: number[] = [];
  const r = m.ranges['body'];
  if (r) {
    for (let i = r[0]; i < r[1]; i++) {
      let hw = 0;
      let lw = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        const kind = boneKind(bones[si.getComponent(i, k)]?.name ?? '');
        if (kind === 'skull' || kind === 'jaw') hw += w;
        else if (kind === 'frontLeg' || kind === 'hindLeg' || kind === 'shoulder' || kind === 'tail') lw += w;
      }
      if (hw >= 0.5) head.push(i);
      else if (lw < 0.5 && pos0.getY(i) >= BODY_FROM_Y) trunk.push(i);
    }
  }
  const nose = m.ranges['nose'];
  if (nose) for (let i = nose[0]; i < nose[1]; i++) head.push(i);
  const out = { head, trunk };
  partCache.set(m, out);
  return out;
}

/** Signed distance from a world point to the prop's surface (m, negative inside). */
export function propDistance(prop: PropShape, p: THREE.Vector3): number {
  if (prop.kind === 'cord') {
    const ab = new THREE.Vector3().subVectors(prop.b, prop.a);
    const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(p, prop.a).dot(ab) / Math.max(1e-12, ab.lengthSq())));
    return p.distanceTo(new THREE.Vector3().copy(prop.a).addScaledVector(ab, t)) - prop.radius;
  }
  if (prop.kind === 'wheel') {
    const { u, rho } = wheelLocal(prop, p);
    return Math.min(rimDistance(prop, p), cylSd(u, rho, prop.radius, prop.spoke), cylSd(u, rho, prop.hub.r, prop.hub.half));
  }
  const b = prop.box;
  const dx = Math.max(b.min.x - p.x, p.x - b.max.x);
  const dy = Math.max(b.min.y - p.y, p.y - b.max.y);
  const dz = Math.max(b.min.z - p.z, p.z - b.max.z);
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
  return out > 0 ? out : Math.max(dx, dy, dz);
}

/**
 * Prop clearance (P2-084) on the posed model: how close the head and the trunk come to a cord or a ledge (m, world,
 * negative when the prop passes through them). The paws and feet that grip the prop are not counted.
 */
export function propClearance(m: RatModel, prop: PropShape): PropClearance {
  m.object.updateMatrixWorld(true);
  const parts = bodyParts(m);
  const pos0 = m.mesh.geometry.getAttribute('position');
  const v = new THREE.Vector3();
  const near = (ids: number[]): { d: number; rest: [number, number, number] } => {
    let d = Infinity;
    let at = -1;
    for (const i of ids) {
      m.mesh.getVertexPosition(i, v);
      v.applyMatrix4(m.rig.matrixWorld);
      const q = propDistance(prop, v);
      if (q < d) {
        d = q;
        at = i;
      }
    }
    return { d, rest: at < 0 ? [0, 0, 0] : [pos0.getX(at), pos0.getY(at), pos0.getZ(at)] };
  };
  const h = near(parts.head);
  const b = near(parts.trunk);
  return { head: h.d, body: b.d, headRest: h.rest, bodyRest: b.rest };
}

/** Cord radius (m) of the lab's cord prop. */
export const CORD_RADIUS = 0.0022;

/**
 * The cord a swinging rat holds (P2-084): from its top (world) down through the middle of the front paws and on past them
 * (3 cm on Haru, scaled with the rat). The lab draws its cord prop from this, and the clearance tests measure the same line.
 */
export function cordThroughPaws(m: RatModel, top: THREE.Vector3): PropShape & { kind: 'cord' } {
  m.object.updateMatrixWorld(true);
  const paws = m.bone('pawL').getWorldPosition(new THREE.Vector3()).add(m.bone('pawR').getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
  const a = paws.clone().addScaledVector(top.clone().sub(paws).normalize(), -0.03 * m.params.scale);
  return { kind: 'cord', a, b: top.clone(), radius: CORD_RADIUS };
}
