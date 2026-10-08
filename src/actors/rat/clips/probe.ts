import * as THREE from 'three';
import type { RatModel } from '../ratModel';
import { TORSO, torsoPart } from '../ratShape';
import { ellipsoid, type Sdf } from '../sdf';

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
