import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng } from '../../core/rng';
import { makeWettable } from '../../render/materials';
import type { RatPose } from './gait';
import { type RatParams, resolveRatParams, type RatVariantId } from './params';
import { VerletChain, type TailStepOpts } from './tail';

/**
 * Procedural low-poly rat, in meters, facing +z, +y up, +x on the rat's left. Base size is 0.2 m nose to tail base.
 * One skinned mesh (fur, ears, paws, tail in vertex colors) plus a glossy-eye group: two draw calls, whiskers one
 * more. Bones are driven by `applyPose` (gait) and `updateTail` (verlet). Cosmetics attach to socket nodes.
 */

export type SocketName = 'eyes' | 'neck' | 'mouth' | 'head' | 'body' | 'tail' | 'earL' | 'earR';
export const SOCKET_NAMES: readonly SocketName[] = ['eyes', 'neck', 'mouth', 'head', 'body', 'tail', 'earL', 'earR'];

export interface Cosmetic {
  object: THREE.Object3D;
  dispose(): void;
}

const BONE_NAMES = [
  'hips', 'chest', 'head', 'earL', 'earR',
  'flUp', 'flLow', 'frUp', 'frLow', 'hlUp', 'hlLow', 'hrUp', 'hrLow',
  'tail0', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5', 'tail6', 'tail7',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

type V = [number, number, number];

/** Rest (bind pose) world position of every bone in model space. */
/** Everything stands this much higher than the first sketch so the legs show under the belly. */
const L = 0.007;
const REST: Record<string, V> = {
  hips: [0, 0.042 + L, -0.035],
  chest: [0, 0.045 + L, 0.03],
  head: [0, 0.05 + L, 0.06],
  earL: [0.02, 0.074 + L, 0.07],
  earR: [-0.02, 0.074 + L, 0.07],
  flUp: [0.027, 0.042 + L, 0.032],
  frUp: [-0.027, 0.042 + L, 0.032],
  hlUp: [0.032, 0.042 + L, -0.05],
  hrUp: [-0.032, 0.042 + L, -0.05],
};
const UPPER = 0.026;
const LOWER = 0.022;
for (const k of ['fl', 'fr', 'hl', 'hr']) {
  const u = REST[`${k}Up`] as V;
  REST[`${k}Low`] = [u[0], u[1] - UPPER, u[2]];
}
const TAIL_SEGS = 8;
const TAIL_BASE: V = [0, 0.041 + L, -0.083];
const TAIL_LEN = 0.19;
const TAIL_SEG_LEN = TAIL_LEN / TAIL_SEGS;

/** Rest positions for one rat: the shared table plus a tail chain scaled by the tail length. */
function restFor(tailLength: number): Record<string, V> {
  const r: Record<string, V> = { ...REST };
  for (let i = 0; i < TAIL_SEGS; i++) r[`tail${i}`] = [TAIL_BASE[0], TAIL_BASE[1], TAIL_BASE[2] - i * TAIL_SEG_LEN * tailLength];
  return r;
}

const PARENT: Record<BoneName, BoneName | null> = {
  hips: null, chest: 'hips', head: 'chest', earL: 'head', earR: 'head',
  flUp: 'chest', flLow: 'flUp', frUp: 'chest', frLow: 'frUp',
  hlUp: 'hips', hlLow: 'hlUp', hrUp: 'hips', hrLow: 'hrUp',
  tail0: 'hips', tail1: 'tail0', tail2: 'tail1', tail3: 'tail2', tail4: 'tail3', tail5: 'tail4', tail6: 'tail5', tail7: 'tail6',
};

const boneIndex = (n: BoneName): number => BONE_NAMES.indexOf(n);

type SkinFn = number | ((x: number, y: number, z: number) => [number, number, number, number]);
type ColorFn = THREE.ColorRepresentation | ((x: number, y: number, z: number) => THREE.Color);

class PartBuilder {
  readonly geos: THREE.BufferGeometry[] = [];
  private readonly rng: () => number;
  /** Vertical shift applied to the next parts (hand-placed body parts sit L above their sketch height). */
  dy = 0;
  constructor(seed: number, private readonly jitter = 0.1) {
    this.rng = createRng(seed);
  }

  /** `geo` is already in model space. Becomes flat shaded, vertex colored and skinned. */
  add(geo: THREE.BufferGeometry, skin: SkinFn, color: ColorFn): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose(); // the caller's temporary: only the converted copy is kept
    if (this.dy !== 0) g.translate(0, this.dy, 0);
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const n = pos.count;
    const colors = new Float32Array(n * 3);
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    const c = new THREE.Color();
    for (let f = 0; f < n; f += 3) {
      const j = 1 + (this.rng() - 0.5) * 2 * this.jitter;
      for (let k = 0; k < 3; k++) {
        const i = f + k;
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (typeof color === 'function') c.copy(color(x, y, z));
        else c.set(color);
        colors[i * 3] = c.r * j;
        colors[i * 3 + 1] = c.g * j;
        colors[i * 3 + 2] = c.b * j;
        if (typeof skin === 'number') {
          si[i * 4] = skin;
          sw[i * 4] = 1;
        } else {
          const [b0, w0, b1, w1] = skin(x, y, z);
          si[i * 4] = b0;
          si[i * 4 + 1] = b1;
          sw[i * 4] = w0;
          sw[i * 4 + 1] = w1;
        }
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    this.geos.push(g);
  }

  merge(): THREE.BufferGeometry {
    const m = mergeGeometries(this.geos, false);
    if (!m) throw new Error('rat: geometry merge failed');
    for (const g of this.geos) g.dispose();
    return m;
  }
}

function ellipsoid(c: V, r: V, wSeg = 8, hSeg = 6): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  g.scale(r[0], r[1], r[2]);
  g.translate(c[0], c[1], c[2]);
  return g;
}

function box(c: V, s: V): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(s[0], s[1], s[2]);
  g.translate(c[0], c[1], c[2]);
  return g;
}

/** Tapered prism from a (radius r0) to b (radius r1). */
function limb(a: V, b: V, r0: number, r1: number, sides = 5): THREE.BufferGeometry {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** Flat disc (ear) whose face normal is `n`; `notch` removes a wedge from the rim (0..1 of the circle). */
function disc(c: V, radius: number, thick: number, n: V, notch: number, notchAt: number, sy = 1): THREE.BufferGeometry {
  const len = Math.max(0.0001, Math.PI * 2 * (1 - notch * 0.45));
  const g = new THREE.CylinderGeometry(radius, radius, thick, 10, 1, false, notchAt, len);
  g.scale(1, 1, sy);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n).normalize()));
  g.translate(c[0], c[1], c[2]);
  return g;
}

const lerpColor = (a: THREE.Color, b: THREE.Color, t: number, out: THREE.Color): THREE.Color => out.copy(a).lerp(b, Math.min(1, Math.max(0, t)));
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface BuildTailOpts {
  segLen: number;
}

export class RatModel {
  /** Owner positions and turns this (feet on the ground, yaw about y). */
  readonly object = new THREE.Group();
  /** Scaled child holding the skeleton and meshes. */
  readonly rig = new THREE.Group();
  readonly params: RatParams;
  readonly mesh: THREE.SkinnedMesh;
  readonly whiskers: THREE.LineSegments;
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  readonly sockets = {} as Record<SocketName, THREE.Object3D>;
  readonly tail: VerletChain;
  private readonly restLocal = {} as Record<BoneName, THREE.Vector3>;
  private readonly rest: Record<string, V>;
  private readonly cosmetics = new Map<SocketName, Cosmetic>();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private tailReady = false;
  private tailLift = 0;
  private tailYaw = 0;
  /** Tail rest curve in hips space (m, unscaled), recomputed per step. */
  private readonly tailRest: THREE.Vector3[] = [];
  private readonly tailTargets: THREE.Vector3[] = [];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();
  private readonly segQuats: THREE.Quaternion[] = [];

  constructor(variant?: RatVariantId | Partial<RatParams>) {
    const params = resolveRatParams(variant);
    this.params = params;
    this.rest = restFor(params.tailLength);
    this.object.name = `rat:${params.id}`;
    this.rig.scale.setScalar(params.scale);
    this.object.add(this.rig);

    // Bones with rest local positions.
    for (const name of BONE_NAMES) {
      const b = new THREE.Bone();
      b.name = name;
      this.bones[name] = b;
    }
    for (const name of BONE_NAMES) {
      const parent = PARENT[name];
      const w = this.rest[name] as V;
      const pw = parent ? (this.rest[parent] as V) : ([0, 0, 0] as V);
      this.bones[name].position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      this.restLocal[name] = this.bones[name].position.clone();
      if (parent) this.bones[parent].add(this.bones[name]);
    }
    this.rig.add(this.bones.hips);
    this.rig.updateMatrixWorld(true);

    const { fur, eyes } = this.buildGeometry(params);
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => this.bones[n]));
    const furMat = makeWettable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }), { wetRoughness: 0.45, darken: 0.72, envBoost: 1.4 });
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.15 });
    this.disposables.push(furMat, eyeMat);
    const merged = mergeGeometries([fur, eyes], true);
    if (!merged) throw new Error('rat: final merge failed');
    fur.dispose();
    eyes.dispose();
    this.disposables.push(merged);
    this.mesh = new THREE.SkinnedMesh(merged, [furMat, eyeMat]);
    this.mesh.name = 'rat:body';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // bounding sphere of a skinned rest pose is fine, but the tail swings out of it
    this.rig.add(this.mesh);
    this.mesh.bind(skeleton);

    this.whiskers = this.buildWhiskers();
    this.bones.head.add(this.whiskers);

    this.buildSockets();

    const seg = TAIL_SEG_LEN * params.scale * params.tailLength;
    this.tail = new VerletChain(new Array<number>(TAIL_SEGS).fill(seg), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
    for (let i = 0; i <= TAIL_SEGS; i++) {
      this.tailRest.push(new THREE.Vector3());
      this.tailTargets.push(new THREE.Vector3());
    }
    for (let i = 0; i < TAIL_SEGS; i++) this.segQuats.push(new THREE.Quaternion());
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Geometry

  private buildGeometry(p: RatParams): { fur: THREE.BufferGeometry; eyes: THREE.BufferGeometry } {
    const B = new PartBuilder(p.seed, 0.07);
    const col = (hex: number): THREE.Color => new THREE.Color(hex);
    const furC = col(p.fur);
    const bellyC = col(p.belly);
    const skinC = col(p.skin);
    const tailC = col(p.tail);
    const tmp = new THREE.Color();
    const bi = boneIndex;
    const bd = p.build;
    const bz = Math.sqrt(bd);
    const furGrad = (x: number, y: number, z: number): THREE.Color => {
      // Belly lighter, back darker, a touch of lightening toward the face.
      void z;
      void x;
      return lerpColor(bellyC, furC, smooth(0.02, 0.062, y), tmp);
    };
    const darkFur = lerpColor(furC, new THREE.Color(0x15110f), 0.25, new THREE.Color());

    B.dy = L;
    // Torso: haunch, chest, nape.
    B.add(ellipsoid([0, 0.046, -0.042], [0.037 * bd, 0.042 * bd, 0.052 * bz], 9, 7), bi('hips'), furGrad);
    B.add(ellipsoid([0, 0.044, 0.024], [0.031 * bd, 0.034 * bd, 0.046 * bz], 9, 7), bi('chest'), furGrad);
    B.add(ellipsoid([0, 0.05, 0.056], [0.025 * bd, 0.026 * bd, 0.026], 8, 6), bi('chest'), furGrad);

    // Head: skull, snout, nose, teeth, scar.
    B.add(ellipsoid([0, 0.056, 0.082], [0.026, 0.026, 0.03], 9, 7), bi('head'), (x, y, z) => lerpColor(furGrad(x, y, z), darkFur, 0.15 * smooth(0.09, 0.12, z), tmp));
    const snout = limb([0, 0.054, 0.097], [0, 0.0505, 0.131], 0.0165, 0.0038, 6);
    snout.scale(1, 0.85, 1);
    snout.translate(0, 0.054 * 0.15, 0);
    B.add(snout, bi('head'), (x, y, z) => lerpColor(furGrad(x, y, z), bellyC, smooth(0.105, 0.12, z) * 0.5, tmp));
    B.add(ellipsoid([0, 0.0505, 0.1325], [0.0058, 0.0048, 0.0048], 6, 4), bi('head'), skinC.clone().lerp(new THREE.Color(0x4a2a30), 0.35));
    const toothC = p.goldTooth ? new THREE.Color(0xd9a82a) : new THREE.Color(0xe9dfc2);
    B.add(box([0.0022, 0.0418, 0.1235], [0.0034, 0.0075, 0.0025]), bi('head'), toothC);
    B.add(box([-0.0022, 0.0418, 0.1235], [0.0034, 0.0075, 0.0025]), bi('head'), p.goldTooth ? new THREE.Color(0xe6c14a) : new THREE.Color(0xe9dfc2));
    if (p.scar) {
      const scar = new THREE.BoxGeometry(0.03, 0.0022, 0.0042);
      scar.rotateY(0.65);
      scar.translate(0, 0.0595, 0.112);
      B.add(scar, bi('head'), new THREE.Color(0xe3b7aa));
    }

    B.dy = 0;
    // Ears (bone-attached): fur outside, pink lining facing forward.
    for (const side of [1, -1] as const) {
      const bone = side === 1 ? 'earL' : 'earR';
      const r = 0.0185 * p.earSize;
      const damaged = p.earDamage > 0 && (p.earDamageSide === 'left') === (side === 1);
      const c = this.rest[bone] as V;
      const n: V = [side * 0.5, 0.18, 0.84];
      const nn = new THREE.Vector3(...n).normalize();
      const outer = disc([c[0] + side * 0.002, c[1] + r * 0.55, c[2]], r, 0.0034, n, damaged ? p.earDamage : 0, 0.15 + (side === 1 ? 0.0 : 0.0), 1.0);
      B.add(outer, bi(bone), (_x, y) => lerpColor(furC, skinC, 0.25 + 0.2 * smooth(0.07, 0.1, y), tmp));
      const inner = disc(
        [c[0] + side * 0.002 + nn.x * 0.0025, c[1] + r * 0.55 + nn.y * 0.0025, c[2] + nn.z * 0.0025],
        r * 0.74,
        0.0022,
        n,
        0,
        0,
        1.0,
      );
      B.add(inner, bi(bone), skinC);
    }

    // Legs.
    const furLeg = lerpColor(furC, bellyC, 0.35, new THREE.Color());
    const toes = (cx: number, cy: number, cz: number, w: number, bone: BoneName): void => {
      for (let t = -1; t <= 1; t++) B.add(box([cx + t * (w / 3), cy, cz], [0.0034, 0.0034, 0.0072]), bi(bone), skinC.clone().lerp(new THREE.Color(0x4a2a30), 0.2));
    };
    for (const side of [1, -1] as const) {
      const f = side === 1 ? 'fl' : 'fr';
      const h = side === 1 ? 'hl' : 'hr';
      // Front: upper arm, forearm, paw with toes.
      const fu = this.rest[`${f}Up`] as V;
      const fk = this.rest[`${f}Low`] as V;
      B.add(limb(fu, fk, 0.0098 * bd, 0.0068, 5), bi(`${f}Up` as BoneName), furLeg);
      B.add(limb(fk, [fk[0], fk[1] - LOWER, fk[2]], 0.0066, 0.005, 5), bi(`${f}Low` as BoneName), furLeg);
      B.add(box([fk[0], fk[1] - LOWER - 0.001, fk[2] + 0.0035], [0.0115, 0.0055, 0.0125]), bi(`${f}Low` as BoneName), skinC);
      toes(fk[0], fk[1] - LOWER - 0.0012, fk[2] + 0.0125, 0.0105, `${f}Low` as BoneName);
      // Hind: fat thigh, shin, long foot with toes.
      const hu = this.rest[`${h}Up`] as V;
      const hk = this.rest[`${h}Low`] as V;
      B.add(ellipsoid([hu[0] + side * 0.004, hu[1] - 0.007, hu[2] - 0.002], [0.0135 * bd, 0.0215, 0.0185], 7, 5), bi(`${h}Up` as BoneName), furGrad);
      B.add(limb(hk, [hk[0], hk[1] - LOWER, hk[2]], 0.0072, 0.0052, 5), bi(`${h}Low` as BoneName), furLeg);
      B.add(box([hk[0], hk[1] - LOWER - 0.001, hk[2] + 0.0095], [0.0115, 0.0055, 0.028]), bi(`${h}Low` as BoneName), skinC);
      toes(hk[0], hk[1] - LOWER - 0.0012, hk[2] + 0.0255, 0.0105, `${h}Low` as BoneName);
    }

    // Tail: tapered tube skinned across the tail bones, banded like a real rat tail.
    this.addTail(B, tailC, p.tailLength);

    // Eyes: glossy beads (their own material group) plus a tiny highlight in the fur group.
    B.dy = L;
    const E = new PartBuilder(p.seed + 1, 0);
    E.dy = L;
    for (const side of [1, -1] as const) {
      const cloudy = p.cloudyEye === (side === 1 ? 'left' : 'right');
      E.add(ellipsoid([side * 0.0205, 0.0645, 0.0965], [0.0058, 0.0062, 0.0058], 8, 6), bi('head'), new THREE.Color(cloudy ? 0x9db0b8 : p.eye));
      if (!cloudy) B.add(ellipsoid([side * 0.0227, 0.0672, 0.1008], [0.0014, 0.0014, 0.0014], 4, 3), bi('head'), new THREE.Color(0x9a9ea4));
    }
    return { fur: B.merge(), eyes: E.merge() };
  }

  private addTail(B: PartBuilder, tailC: THREE.Color, lengthMul: number): void {
    const sides = 5;
    const ringsPerSeg = 3;
    const rings = TAIL_SEGS * ringsPerSeg + 1;
    const tmp = new THREE.Color();
    const dark = tailC.clone().multiplyScalar(0.8);
    const pos: number[] = [];
    const ringPts: V[][] = [];
    const total = TAIL_LEN * lengthMul;
    for (let r = 0; r < rings; r++) {
      const u = r / (rings - 1);
      const z = TAIL_BASE[2] - u * total;
      const rad = 0.0072 * (1 - u) + 0.0019 * u;
      const ring: V[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2 + Math.PI / sides;
        ring.push([Math.cos(a) * rad, TAIL_BASE[1] + Math.sin(a) * rad, z]);
      }
      ringPts.push(ring);
    }
    for (let r = 0; r < rings - 1; r++) {
      const a = ringPts[r] as V[];
      const b = ringPts[r + 1] as V[];
      for (let s = 0; s < sides; s++) {
        const s2 = (s + 1) % sides;
        const p0 = a[s] as V;
        const p1 = a[s2] as V;
        const p2 = b[s] as V;
        const p3 = b[s2] as V;
        pos.push(...p0, ...p2, ...p1, ...p1, ...p2, ...p3);
      }
    }
    // Bone i owns the stretch centred on segment i; vertices blend between neighbours so the tube bends smoothly.
    const skin = (_x: number, _y: number, z: number): [number, number, number, number] => {
      const u = (TAIL_BASE[2] - z) / (TAIL_SEG_LEN * lengthMul); // in segments
      const f = Math.min(TAIL_SEGS - 1, Math.max(0, u - 0.5));
      const a = Math.floor(f);
      const t = f - a;
      const b = Math.min(TAIL_SEGS - 1, a + 1);
      const t0 = boneIndex(`tail${a}` as BoneName);
      const t1 = boneIndex(`tail${b}` as BoneName);
      return [t0, 1 - t, t1, t];
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    B.add(g, skin, (_x, _y, z) => {
      const band = Math.floor((TAIL_BASE[2] - z) / 0.0085) % 2 === 0;
      return tmp.copy(band ? tailC : dark);
    });
  }

  private buildWhiskers(): THREE.LineSegments {
    const verts: number[] = [];
    for (const side of [1, -1] as const) {
      for (let i = 0; i < 4; i++) {
        const row = i - 1.5;
        const x0 = side * 0.0105;
        const y0 = 0.0505 + L + row * 0.0028;
        const z0 = 0.1215;
        const spread = 0.35 + row * 0.16;
        const droop = row * 0.14;
        const len = 0.043 - Math.abs(row) * 0.004;
        const mx = x0 + side * Math.sin(spread) * len * 0.55;
        const my = y0 + Math.sin(droop) * len * 0.4 + 0.002;
        const mz = z0 + Math.cos(spread) * len * 0.55;
        const ex = x0 + side * Math.sin(spread + 0.1) * len;
        const ey = y0 + Math.sin(droop) * len * 0.9 - 0.004;
        const ez = z0 + Math.cos(spread + 0.1) * len;
        verts.push(x0, y0, z0, mx, my, mz, mx, my, mz, ex, ey, ez);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    // Local to the head bone, so subtract the bone's rest position.
    const h = this.rest['head'] as V;
    g.translate(-h[0], -h[1], -h[2]);
    const m = new THREE.LineBasicMaterial({ color: 0xe6dfd0, transparent: true, opacity: 0.85 });
    this.disposables.push(g, m);
    const l = new THREE.LineSegments(g, m);
    l.name = 'rat:whiskers';
    l.frustumCulled = false;
    return l;
  }

  private buildSockets(): void {
    const at = (name: SocketName, bone: BoneName, world: V): void => {
      const n = new THREE.Object3D();
      n.name = `socket:${name}`;
      const b = this.rest[bone] as V;
      n.position.set(world[0] - b[0], world[1] - b[1], world[2] - b[2]);
      this.bones[bone].add(n);
      this.sockets[name] = n;
    };
    at('eyes', 'head', [0, 0.0645 + L, 0.0965]);
    at('neck', 'chest', [0, 0.05 + L, 0.055]);
    at('mouth', 'head', [0, 0.0455 + L, 0.124]);
    at('head', 'head', [0, 0.079 + L, 0.08]);
    at('body', 'hips', [0, 0.05 + L, -0.005]);
    at('tail', 'tail3', [0, TAIL_BASE[1], -0.083 - 3.5 * TAIL_SEG_LEN * this.params.tailLength]);
    at('earL', 'earL', [0.024, 0.0675 + L, 0.0725]);
    at('earR', 'earR', [-0.024, 0.0675 + L, 0.0725]);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Animation

  /** Applies a gait pose to the bones. */
  applyPose(p: RatPose): void {
    const b = this.bones;
    b.hips.position.set(this.restLocal.hips.x, this.restLocal.hips.y + p.bob, this.restLocal.hips.z);
    b.hips.quaternion.setFromEuler(this.tmpE.set(p.hipsPitch, p.hipsYaw, p.hipsRoll, 'YXZ'));
    b.chest.quaternion.setFromEuler(this.tmpE.set(p.chestPitch, p.chestYaw, 0, 'YXZ'));
    b.head.quaternion.setFromEuler(this.tmpE.set(p.headPitch, p.headYaw, p.headRoll, 'YXZ'));
    b.earL.rotation.set(-p.earBack * 0.7, 0, p.earBack * 0.5);
    b.earR.rotation.set(-p.earBack * 0.7, 0, -p.earBack * 0.5);
    this.whiskers.scale.set(1 + p.whisker * 0.35, 1, 1 - p.whisker * 0.12);
    b.flUp.rotation.set(p.flUp, 0, p.splay);
    b.flLow.rotation.set(p.flLow, 0, 0);
    b.frUp.rotation.set(p.frUp, 0, -p.splay);
    b.frLow.rotation.set(p.frLow, 0, 0);
    b.hlUp.rotation.set(p.hlUp, 0, p.splay);
    b.hlLow.rotation.set(p.hlLow, 0, 0);
    b.hrUp.rotation.set(p.hrUp, 0, -p.splay);
    b.hrLow.rotation.set(p.hrLow, 0, 0);
    this.tailLift = p.tailLift;
    this.tailYaw = p.tailYaw;
  }

  /** Rest curve of the tail in hips space, from the current lift and yaw. Droops toward the floor, then trails. */
  private computeTailRest(): void {
    const hipsRest = this.rest['hips'] as V;
    const seg = TAIL_SEG_LEN * this.params.tailLength;
    let x = TAIL_BASE[0] - hipsRest[0];
    let y = TAIL_BASE[1] - hipsRest[1];
    let z = TAIL_BASE[2] - hipsRest[2];
    let pitch = 0;
    this.tailRest[0]?.set(x, y, z);
    for (let i = 0; i < TAIL_SEGS; i++) {
      const droop = i < 3 ? -0.3 + i * 0.1 : 0.02;
      pitch += droop + (i < 4 ? this.tailLift * 0.4 : this.tailLift * 0.15);
      const yaw = this.tailYaw * (0.25 + (0.75 * i) / (TAIL_SEGS - 1)) * (i % 2 === 0 ? 1 : 1);
      const cp = Math.cos(pitch);
      x += Math.sin(yaw) * cp * seg;
      y += Math.sin(pitch) * seg;
      z -= Math.cos(yaw) * cp * seg;
      this.tailRest[i + 1]?.set(x, y, z);
    }
  }

  /** Steps the verlet tail and writes the tail bone rotations. Call once per frame after `applyPose`. */
  updateTail(dt: number, opts: Partial<TailStepOpts> = {}): void {
    this.rig.updateMatrixWorld(true);
    this.computeTailRest();
    const hips = this.bones.hips;
    const groundY = this.object.getWorldPosition(this.tmpV).y;
    const floor = groundY + 0.004 * this.params.scale;
    for (let i = 0; i <= TAIL_SEGS; i++) {
      const t = this.tailTargets[i] as THREE.Vector3;
      t.copy(this.tailRest[i] as THREE.Vector3);
      hips.localToWorld(t);
      // A tail cannot rest below the floor, so the rest shape lies on it.
      if (i > 0 && t.y < floor) t.y = floor;
    }
    const root = this.tailTargets[0] as THREE.Vector3;
    const sc = this.params.scale;
    if (!this.tailReady) {
      this.tail.reset(root, { x: 0, y: 0, z: 0 });
      for (let i = 0; i <= TAIL_SEGS; i++) {
        const t = this.tailTargets[i] as THREE.Vector3;
        this.tail.pos[i * 3] = t.x;
        this.tail.pos[i * 3 + 1] = t.y;
        this.tail.pos[i * 3 + 2] = t.z;
      }
      this.tail.syncPrev();
      this.tailReady = true;
    }
    this.tail.step(dt, root, this.tailTargets, {
      groundY,
      radiusBase: 0.0065 * sc,
      radiusTip: 0.0017 * sc,
      ...opts,
    });
    this.writeTailBones();
  }

  /** Distance (m, world) between the tail tip and where the rest shape wants it: zero standing still, large when whipped. */
  tailLag(): number {
    const t = this.tailTargets[TAIL_SEGS] as THREE.Vector3;
    const p = this.tail.point(TAIL_SEGS);
    return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
  }

  private writeTailBones(): void {
    const rigQ = this.rig.getWorldQuaternion(this.tmpQ).clone();
    const rigInv = rigQ.clone().invert();
    const d = this.tmpV;
    const axis = new THREE.Vector3(0, 0, -1);
    let parent = this.bones.hips.quaternion;
    for (let i = 0; i < TAIL_SEGS; i++) {
      const a = this.tail.point(i);
      const b = this.tail.point(i + 1);
      d.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize().applyQuaternion(rigInv);
      const m = this.segQuats[i] as THREE.Quaternion;
      m.setFromUnitVectors(axis, d);
      const bone = this.bones[`tail${i}` as BoneName];
      bone.quaternion.copy(this.tmpQ2.copy(parent).invert()).multiply(m);
      parent = m;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Cosmetics

  /** Puts a cosmetic on a socket, replacing (and disposing) whatever was there. Pass null to clear. */
  setCosmetic(slot: SocketName, cosmetic: Cosmetic | null): void {
    const old = this.cosmetics.get(slot);
    if (old) {
      old.object.removeFromParent();
      old.dispose();
      this.cosmetics.delete(slot);
    }
    if (cosmetic) {
      this.sockets[slot].add(cosmetic.object);
      this.cosmetics.set(slot, cosmetic);
    }
  }

  cosmeticIn(slot: SocketName): Cosmetic | undefined {
    return this.cosmetics.get(slot);
  }

  /** World position of a socket (for tests and debug). */
  socketWorld(slot: SocketName, out = new THREE.Vector3()): THREE.Vector3 {
    this.rig.updateMatrixWorld(true);
    return this.sockets[slot].getWorldPosition(out);
  }

  /** Teleport: lays the tail out in its rest shape at the current pose (after a respawn). */
  resetTail(): void {
    this.tailReady = false;
  }

  dispose(): void {
    for (const slot of [...this.cosmetics.keys()]) this.setCosmetic(slot, null);
    for (const d of this.disposables) d.dispose();
    this.mesh.skeleton.dispose();
    this.object.removeFromParent();
  }
}
