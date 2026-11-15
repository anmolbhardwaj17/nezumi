import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../../core/events';
import type { Practical } from '../../../render/materials';
import { setStealthIntensity } from '../../../systems/lightSources';
import { PartBuilder } from '../../prefabs/parts';
import type { PropKit } from '../../prefabs/propKit';
import { type LetterState } from './hazards';
import { BOLT, BOLTS, CATWALK, FALL_LANE, LETTER_FALL, MAST, MAST_BEND, PARAPET } from './layout';

/**
 * P6-029 how the roof's hazards look (`hazards.ts` is the state). 3 draw calls of its own, all always ready:
 *   - the bolts' heads: one instanced mesh; a head leans as the teeth go on and drops onto the deck when it comes free;
 *   - the fall lane: one flat mesh on the roof and on the catwalk's bay, drawn only from the creak until the letter lands: a hard rim on
 *     exactly `FALL_LANE` and chevrons running the way the letter will fall;
 *   - the mast over the collar with the two guys that meet it: one mesh whose vertices follow the bend.
 * The letter itself is the region's own group: `LetterView` tips it, dims its neon and takes its light away when it breaks.
 */

export const LANE_LOOK = { color: 0xff3a22, rim: 0.14, chevron: 0.9, scroll: 0.9, y: 0.014, pulseHz: 1.6, fade: 0.2 } as const;

/** A wide `u` strip of chevrons (u 0 to 0.8), a solid rim strip (u over 0.84): the same texture scrolls in `v` under both. */
function laneTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      let a = 0;
      if (u > 0.84) a = 255;
      else if (u < 0.8) {
        const across = Math.abs(u / 0.8 - 0.5) * 2;
        const f = (v + across * 0.5 + 1) % 1;
        a = f < 0.5 ? 150 : 34;
      }
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A flat quad over x0..x1, z0..z1 at y, with its `u` running over z from u0 to u1 and its `v` growing to the west by the metre. */
function quad(out: { pos: number[]; uv: number[]; idx: number[] }, x0: number, x1: number, z0: number, z1: number, y: number, u0: number, u1: number): void {
  const b = out.pos.length / 3;
  const v = (x: number): number => (FALL_LANE.x1 - x) / LANE_LOOK.chevron;
  out.pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
  out.uv.push(u0, v(x0), u0, v(x1), u1, v(x1), u1, v(x0));
  out.idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
}

function laneGeometry(): THREE.BufferGeometry {
  const o = { pos: [] as number[], uv: [] as number[], idx: [] as number[] };
  const L = FALL_LANE;
  const r = LANE_LOOK.rim;
  const rimU = [0.88, 0.98] as const;
  const area = (x0: number, x1: number, z0: number, z1: number, y: number): void => {
    quad(o, x0, x1, z0 + r, z1 - r, y, 0.01, 0.79);
    quad(o, x0, x1, z0, z0 + r, y + 0.0005, rimU[0], rimU[1]);
    quad(o, x0, x1, z1 - r, z1, y + 0.0005, rimU[0], rimU[1]);
  };
  // The roof, from the tip to the catwalk's front (under the deck there is nothing to see), and its far end.
  area(L.x0, CATWALK.x0, L.z0, L.z1, LANE_LOOK.y);
  quad(o, L.x0, L.x0 + r, L.z0 + r, L.z1 - r, LANE_LOOK.y + 0.0005, rimU[0], rimU[1]);
  // The catwalk's bay: a rat on it at the bolts sees its own feet in the lane.
  area(CATWALK.x0, CATWALK.x1, L.z0, L.z1, CATWALK.top + BOLT.proud + 0.004);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
  g.setIndex(o.idx);
  return g;
}

/** The lane on the roof: bright enough to read through the storm from the boss camera's arm, on from the creak to the landing. */
export class LaneMark {
  readonly mesh: THREE.Mesh;
  private readonly tex = laneTexture();
  private readonly geo = laneGeometry();
  private readonly mat: THREE.MeshBasicMaterial;
  private on = 0;
  shown = false;

  constructor(root: THREE.Object3D) {
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, color: LANE_LOOK.color, transparent: true, depthWrite: false, fog: false, opacity: 0, side: THREE.DoubleSide });
    this.mat.name = 'kurosawa_fall_lane';
    // Over 1 keeps the red through the rain and the night's tone map.
    this.mat.color.multiplyScalar(2.2);
    this.mat.userData['noOccluderDither'] = true;
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'kurosawa_fall_lane';
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
  }

  /** Per frame. `want` the lane is up; `t` a clock for the pulse. A calm screen (the no flashing setting) holds it steady. */
  update(dt: number, want: boolean, t: number, calm: boolean): void {
    this.on = Math.max(0, Math.min(1, this.on + (want ? dt / LANE_LOOK.fade : -dt / (LANE_LOOK.fade * 0.5))));
    this.shown = this.on > 0;
    this.mesh.visible = this.shown;
    if (!this.shown) return;
    if (!calm) this.tex.offset.y = (t * LANE_LOOK.scroll) % 1;
    const pulse = calm ? 1 : 0.8 + 0.2 * Math.cos(t * Math.PI * 2 * LANE_LOOK.pulseHz);
    this.mat.opacity = this.on * pulse;
  }

  dispose(): void {
    this.tex.dispose();
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

const HEAD_DROP = { time: 0.42, hop: 0.05 } as const;
/** Where each head lies once it dropped: off its plate along the sign's foot, never toward the rat biting it. */
const HEAD_REST: readonly [number, number, number][] = [
  [0.03, 0.12, 1.2],
  [0.05, -0.13, 2.4],
  [0.02, -0.12, 0.5],
];

/** The three bolt heads: leaning with the teeth (`stage` 0..2), dropped when cut. */
export class BoltHeads {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo: THREE.BufferGeometry;
  /** 0..2 the lean, and how far through its drop (0 on, 1 lying on the deck). */
  private readonly lean: number[];
  private readonly drop: number[];
  private readonly want: number[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private dirty = true;

  constructor(root: THREE.Object3D, kit: PropKit) {
    const b = new PartBuilder();
    // Painted, rusted steel: a bare 'metal' head dropped on the deck takes the neon as a bright glint.
    b.cyl('paint', 0x5e5a50, BOLT.head.r - 0.004, BOLT.head.r, BOLT.head.h, { at: [0, BOLT.head.h / 2 + 0.2, 0] }, 6);
    const built = [...b.build().values()][0] as THREE.BufferGeometry;
    built.translate(0, -0.2, 0);
    this.geo = built;
    this.mesh = new THREE.InstancedMesh(built, kit.material('paint'), BOLTS.length);
    this.mesh.name = 'kurosawa_bolt_heads';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData['reflectCard'] = false;
    root.add(this.mesh);
    this.lean = BOLTS.map(() => 0);
    this.drop = BOLTS.map(() => 0);
    this.want = BOLTS.map(() => 0);
    this.write();
  }

  /** A bolt's state: `stage` 0..2 the teeth's steps, `cut` the head comes off (`instant` puts it there now). */
  set(i: number, stage: number, cut: boolean, instant = false): void {
    this.lean[i] = stage;
    this.want[i] = cut ? 1 : 0;
    if (instant || !cut) this.drop[i] = cut ? 1 : 0;
    this.dirty = true;
  }

  update(dt: number): void {
    for (let i = 0; i < this.drop.length; i++) {
      const d = this.drop[i] as number;
      const w = this.want[i] as number;
      if (d !== w) {
        this.drop[i] = Math.min(w, d + dt / HEAD_DROP.time);
        this.dirty = true;
      }
    }
    if (this.dirty) this.write();
  }

  /** Where head `i` sits now (the checks). */
  headAt(i: number): Vec3Tuple {
    this.mesh.getMatrixAt(i, this.m);
    this.p.setFromMatrixPosition(this.m);
    return [this.p.x, this.p.y, this.p.z];
  }

  private write(): void {
    const top = CATWALK.top + BOLT.proud;
    BOLTS.forEach((b, i) => {
      const d = this.drop[i] as number;
      const stage = this.lean[i] as number;
      const r = HEAD_REST[i] as readonly [number, number, number];
      const a = stage * 0.14;
      // Off the stud, up a little, over and down on its side.
      const hop = 4 * d * (1 - d) * HEAD_DROP.hop;
      this.p.set(b.x + r[0] * d, top + BOLT.head.r * 0.82 * d + hop, b.z + r[1] * d);
      this.e.set(a * Math.cos(r[2]) + d * (Math.PI / 2), r[2], a * Math.sin(r[2]));
      this.q.setFromEuler(this.e);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = false;
  }

  dispose(): void {
    this.geo.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}

/**
 * The mast over the collar and the two drawn guys, one mesh. Each vertex has a weight: on the mast the square of its height up the bend,
 * on a guy its share of the way from its foot to the ring. A bend writes `base + weight x top`; only then, so a still mast costs nothing.
 */
export class MastBendView {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly base: Float32Array;
  private readonly weight: Float32Array;
  private readonly pos: THREE.BufferAttribute;
  private readonly beacon: THREE.Object3D | null;
  private readonly beaconBase = new THREE.Vector3();
  private readonly lastTop: [number, number] = [0, 0];

  constructor(root: THREE.Object3D, kit: PropKit, mast: PartBuilder, guys: PartBuilder, beacon: THREE.Object3D | null) {
    const mastGeo = [...mast.build().values()][0] as THREE.BufferGeometry;
    const guyGeo = [...guys.build().values()][0] as THREE.BufferGeometry;
    const merged = mergeGeometries([mastGeo, guyGeo], false);
    if (!merged) throw new Error('mast merge failed');
    const nMast = mastGeo.getAttribute('position').count;
    mastGeo.dispose();
    guyGeo.dispose();
    this.geo = merged;
    this.pos = merged.getAttribute('position') as THREE.BufferAttribute;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.base = Float32Array.from(this.pos.array as ArrayLike<number>);
    this.weight = new Float32Array(this.pos.count);
    const ring = mastWeight(MAST_BEND.ring);
    for (let i = 0; i < this.pos.count; i++) {
      const y = this.pos.getY(i);
      // A guy's height runs from about its foot to the ring: its share of that is its share of the wire.
      this.weight[i] = i < nMast ? mastWeight(y) : ring * Math.max(0, Math.min(1, (y - GUY_FOOT_Y) / (MAST_BEND.ring - GUY_FOOT_Y)));
    }
    this.mesh = new THREE.Mesh(merged, kit.material('paint'));
    this.mesh.name = 'kurosawa_mast_upper';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    root.add(this.mesh);
    this.beacon = beacon;
    if (beacon) this.beaconBase.copy(beacon.position);
  }

  /** The top's offset (m, x and z). */
  set(tx: number, tz: number): void {
    if (Math.abs(tx - this.lastTop[0]) < 1e-5 && Math.abs(tz - this.lastTop[1]) < 1e-5) return;
    this.lastTop[0] = tx;
    this.lastTop[1] = tz;
    const a = this.pos.array as Float32Array;
    for (let i = 0; i < this.pos.count; i++) {
      const w = this.weight[i] as number;
      a[i * 3] = (this.base[i * 3] as number) + w * tx;
      a[i * 3 + 2] = (this.base[i * 3 + 2] as number) + w * tz;
    }
    this.pos.needsUpdate = true;
    if (this.beacon) this.beacon.position.set(this.beaconBase.x + mastWeight(MAST.top) * tx, this.beaconBase.y, this.beaconBase.z + mastWeight(MAST.top) * tz);
  }

  dispose(): void {
    this.geo.dispose();
    this.mesh.removeFromParent();
  }
}

/** The two guys' feet stand on the parapet. */
const GUY_FOOT_Y = PARAPET.h;
const mastWeight = (y: number): number => {
  const k = Math.max(0, (y - MAST_BEND.from) / (MAST.top - MAST_BEND.from));
  return k * k;
};

export interface LetterParts {
  group: THREE.Group;
  glass: THREE.Mesh;
  halo: THREE.Mesh;
  tubeMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  panelMat: THREE.MeshStandardMaterial;
  /** The letter's own practicals: the emissive and light numbers the render system re-applies. */
  tube: Practical;
  panel: Practical;
  lightP: Practical;
  light: THREE.PointLight;
  /** P7-311: what the gem reads while the letter is lit (the light is drawn weaker, `lightP.lightBase`). Default: the drawn base. */
  stealthBase?: number;
  /** Sets the light's base where something else also draws it (the storm's flash). */
  setLightBase(cd: number): void;
}

/** The neon's flicker while the letter is working loose: a few steps a second, never under half. */
function flicker(t: number): number {
  const n = Math.floor(t * 13);
  const h = Math.sin(n * 127.1) * 43758.5453;
  return 0.55 + 0.45 * (h - Math.floor(h));
}

/** The letter drawn from the hazards: its angle, its neon, the light that goes with it. */
export class LetterView {
  private readonly tubeBase: number;
  private readonly panelBase: number;
  private readonly lightBase: number;
  private readonly haloColor: THREE.Color;
  private readonly lightAt: THREE.Vector3;
  /** The neon's level now (1 lit, 0 dead): the checks read it. */
  level = 1;

  constructor(private readonly p: LetterParts) {
    this.tubeBase = p.tube.emissiveBase ?? 1;
    this.panelBase = p.panel.emissiveBase ?? 1;
    this.lightBase = p.lightP.lightBase ?? 1;
    this.haloColor = p.haloMat.color.clone();
    this.lightAt = p.light.position.clone();
  }

  update(state: LetterState, angle: number, t: number, calm: boolean): void {
    const P = this.p;
    P.group.rotation.z = angle;
    const dead = state === 'down';
    const moving = state === 'creak' || state === 'fall';
    const k = dead ? 0 : moving ? (calm ? 0.85 : flicker(t)) : 1;
    this.level = k;
    P.glass.visible = !dead;
    P.halo.visible = !dead;
    P.tube.emissiveBase = this.tubeBase * k;
    P.panel.emissiveBase = this.panelBase * k;
    P.lightP.lightBase = this.lightBase * k;
    P.tubeMat.emissiveIntensity = this.tubeBase * k;
    P.panelMat.emissiveIntensity = this.panelBase * k;
    P.haloMat.color.copy(this.haloColor).multiplyScalar(k);
    // Past about 30 degrees of tip the light goes out with it: low over the wet roof a point light makes a hot flare under itself.
    const low = Math.max(0, Math.min(1, 1 - (angle - 0.3) / 0.8));
    P.setLightBase(this.lightBase * k * low);
    // The gem reads the neon as it was until it breaks.
    setStealthIntensity(P.light, dead ? 0 : (P.stealthBase ?? this.lightBase));
    // The light rides with the letter, never under the roof.
    const [hx, hy] = LETTER_FALL.hinge;
    const dx = this.lightAt.x - hx;
    const dy = this.lightAt.y - hy;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    P.light.position.set(hx + dx * c - dy * s, Math.max(0.3, hy + dx * s + dy * c), this.lightAt.z);
  }
}
