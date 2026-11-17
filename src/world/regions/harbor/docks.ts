import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { SfxId } from '../../../assets/ids.generated';
import { boxFromBounds, type BoxColliderDesc, type ColliderDesc } from '../../../physics/colliders';
import type { BuildContext, RegionPhysicsApi } from '../../region';
import { lineAt, lineLength, swayOffset, type BalanceLine } from '../../../systems/balance';
import { tileForMaterial, type SurfaceKit } from '../../prefabs/geom';
import { softenMap } from '../../../render/mapSoften';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import type { PropKit } from '../../prefabs/propKit';
import { KUJO_CAGE, buildKujoCageMesh } from '../../raid/kujoCage';
import { BALLAST, BOAT, BOAT_X0, BOAT_X1, BOLLARD, BOLLARDS, BOX, CRANE, DOCK, DOCK_BOXES, ROPE, ROPE_A_TOP, ROPE_B_TOP, ROW_1, type DockBox } from './docksLayout';
import { BOAT_RUN, BoatRun, type BoatEvent } from './boatDeparture';

/**
 * The docks' build (P6-024): the dock's dressing, the crane, the sea, the Kujo boat and the ropes. Numbers in `docksLayout.ts`. The boat
 * is its own group: everything on it moves together when it leaves, its colliders each with their own tag (`moveStatic`). The ropes
 * are CPU strips that follow their balance lines' sway.
 */

/** Colours (vertex tints). */
const C = { yellow: 0xc89a1c, black: 0x24282a, steel: 0x6c747a, darkSteel: 0x3e454a, red: 0x8a2a20, white: 0xc8ccc8, tyre: 0x202326, orange: 0xc8561c, rope: 0xa08a60, net: 0x3c5a4a, cabin: 0xb8bcb8 } as const;

export interface DocksKit {
  ctx: BuildContext;
  root: THREE.Object3D;
  kit: SurfaceKit;
  propKit: PropKit;
  colliders: ColliderDesc[];
  navSources: THREE.Mesh[];
  shadowsOn: boolean;
  stormy: boolean;
  /** Static helpers of the region's build. */
  box(min: V3, max: V3, mat: THREE.Material, tag: string, surface: 'concrete' | 'metal' | null, o?: { cast?: boolean; nav?: boolean }): THREE.Mesh;
  col(min: V3, max: V3, tag: string, surface: 'concrete' | 'metal' | 'wood' | 'cloth'): void;
  pbox(mat: PropMatId, color: number, min: V3, max: V3, rot?: V3, high?: boolean): void;
  pcyl(mat: PropMatId, color: number, a: V3, c: V3, r: number, seg?: number, high?: boolean): void;
  pb: PartBuilder;
  pbHigh: PartBuilder;
  highY: number;
  container(axis: DockBox['axis'], x: number, z: number, y: number, len: number, mat: number): void;
  concrete: THREE.Material;
  /** The balance lines of this build (the ropes' views follow them). */
  lines: readonly BalanceLine[];
  /** The boat's flood, moved into its group here (the region's rig made it). */
  boatLight: THREE.SpotLight | null;
}

export interface Docks {
  /** Per render frame: the sea, the ropes, the boat's and gangway's places. */
  update(t: number): void;
  /** Per fixed step. */
  step(dt: number): void;
  onPhysics(api: RegionPhysicsApi): void;
  /** Where the boat puts the feet of a rat on it this step, or null. */
  carry(feet: Vec3Tuple): Vec3Tuple | null;
  run: BoatRun;
  order(op: 'hold' | 'gangway' | 'depart' | 'sail' | 'reset'): void;
  /** P6-026: a mission's prop on the deck rides the boat from now on (world coordinates at the mooring). */
  attach(o: THREE.Object3D): void;
  /** P6-026: M46 draws Tetsu's cage itself (its door opens): the stacks' instance of it goes. */
  showTetsuCage(on: boolean): void;
  /** Debug read. */
  info(): Record<string, unknown>;
  dispose(): void;
}

const SEA_WAVES = /* glsl */ `
  uniform float uSeaT;
  uniform float uSeaAmp;
  vec3 seaWave(vec2 p) {
    float t = uSeaT;
    float h = 0.0;
    vec2 g = vec2(0.0);
    // Long swells off the open water, then a short chop across them.
    vec4 ks = vec4(0.42, 0.9, 1.9, 3.3);
    vec4 sp = vec4(0.8, 1.15, 1.7, 2.6);
    vec4 am = vec4(0.5, 0.26, 0.11, 0.05);
    vec2 d0 = normalize(vec2(0.25, 1.0));
    vec2 d1 = normalize(vec2(-0.5, 0.86));
    vec2 d2 = normalize(vec2(0.8, 0.6));
    vec2 d3 = normalize(vec2(-0.9, 0.35));
    float a0 = dot(p, d0) * ks.x - t * sp.x;
    float a1 = dot(p, d1) * ks.y - t * sp.y;
    float a2 = dot(p, d2) * ks.z - t * sp.z;
    float a3 = dot(p, d3) * ks.w - t * sp.w;
    h = am.x * sin(a0) + am.y * sin(a1) + am.z * sin(a2) + am.w * sin(a3);
    g = d0 * (am.x * ks.x * cos(a0)) + d1 * (am.y * ks.y * cos(a1)) + d2 * (am.z * ks.z * cos(a2)) + d3 * (am.w * ks.w * cos(a3));
    return vec3(h, g) * uSeaAmp;
  }
`;

/** The sea: one grid, moved in the vertex shader; a dark steep swell in a storm, a low one in plain weather. */
function buildSea(k: DocksKit): { mesh: THREE.Mesh; update(t: number): void; dispose(): void } {
  const W = 150;
  const D = 100;
  const g = new THREE.PlaneGeometry(W, D, 90, 60);
  g.rotateX(-Math.PI / 2);
  g.translate(30, 0, DOCK.lip + D / 2 - 1.5);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2c4654, emissive: 0x0c1a22, roughness: 0.3, metalness: 0.1, envMapIntensity: 1.8 });
  mat.name = 'harbor_sea';
  const uniforms = { uSeaT: { value: 0 }, uSeaAmp: { value: k.stormy ? 0.62 : 0.2 } };
  mat.onBeforeCompile = (s) => {
    s.uniforms['uSeaT'] = uniforms.uSeaT;
    s.uniforms['uSeaAmp'] = uniforms.uSeaAmp;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SEA_WAVES}`)
      .replace('#include <beginnormal_vertex>', `vec3 seaW = seaWave(position.xz);\nvec3 objectNormal = normalize(vec3(-seaW.y, 1.0, -seaW.z));`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\ntransformed.y += seaW.x;\nvSeaH = seaW.x;\nvSeaZ = position.z;`)
      .replace('#include <common>', `#include <common>\nvarying float vSeaH;\nvarying float vSeaZ;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSeaH;\nvarying float vSeaZ;\nuniform float uSeaAmp;`)
      // Foam: pale on the crests, a churned band against the quay.
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat seaFoam = smoothstep(0.26, 0.52, vSeaH / max(0.01, uSeaAmp)) * 0.55 + (1.0 - smoothstep(${DOCK.lip.toFixed(2)}, ${(DOCK.lip + 1.0).toFixed(2)}, vSeaZ)) * (0.14 + 0.2 * sin(vSeaH * 9.0 + vSeaZ * 7.0));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.7, 0.74), clamp(seaFoam, 0.0, 0.8));`);
  };
  mat.customProgramCacheKey = () => 'harbor_sea';
  mat.userData['noOccluderDither'] = true;
  mat.userData['reflectCard'] = false;
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'harbor_sea';
  mesh.position.y = DOCK.seaY;
  mesh.frustumCulled = false;
  k.root.add(mesh);
  return {
    mesh,
    update: (t) => {
      uniforms.uSeaT.value = t;
    },
    dispose: () => {
      g.dispose();
      mat.dispose();
    },
  };
}

/** A strip tube along a balance line: its rings follow the line's sway every frame; a slipped rope's top falls away. */
class RopeStrip {
  private static readonly RINGS = 16;
  private static readonly SIDES = 6;
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;
  private readonly len: number;
  private lastKey = '';

  constructor(
    private readonly line: BalanceLine,
    private readonly drawR: number,
    mat: THREE.Material,
    tile: number,
  ) {
    const R = RopeStrip.RINGS;
    const S = RopeStrip.SIDES;
    const n = (R + 1) * (S + 1);
    this.len = lineLength(line);
    const uv = new Float32Array(n * 2);
    const nor = new Float32Array(n * 3);
    const idx: number[] = [];
    for (let i = 0; i <= R; i++) {
      for (let j = 0; j <= S; j++) {
        const k = i * (S + 1) + j;
        uv[k * 2] = (j / S) * 0.25;
        uv[k * 2 + 1] = ((i / R) * this.len) / tile;
        if (i < R && j < S) idx.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = `harbor_${line.id}`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.write(0);
  }

  /** `fall`: 0 on the line, 1 the top end in the water. */
  write(fall: number): void {
    const key = `${(this.line.sway?.amp ?? 0).toFixed(4)}:${(this.line.sway?.phase ?? 0).toFixed(3)}:${fall.toFixed(3)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const R = RopeStrip.RINGS;
    const S = RopeStrip.SIDES;
    const at0 = lineAt(this.line, 0);
    const u = new THREE.Vector3(...at0.tangent);
    const side = new THREE.Vector3(at0.dir[1], 0, -at0.dir[0]);
    const up = new THREE.Vector3().crossVectors(side, u).normalize();
    const p = new THREE.Vector3();
    const nors = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i <= R; i++) {
      const s = (i / R) * this.len;
      const at = lineAt(this.line, s);
      const off = swayOffset(this.line, s);
      p.set(at.pos[0] + at.dir[1] * off, at.pos[1], at.pos[2] - at.dir[0] * off);
      if (fall > 0) {
        // The top end drops off the rail and the rope swings down from its bollard, curling as it goes.
        const k = i / R;
        p.y += (DOCK.seaY - 0.2 - at.pos[1]) * fall * k * (0.6 + 0.4 * k);
      }
      for (let j = 0; j <= S; j++) {
        const a = (j / S) * Math.PI * 2;
        const c = Math.cos(a);
        const d = Math.sin(a);
        const nx = side.x * c + up.x * d;
        const ny = side.y * c + up.y * d;
        const nz = side.z * c + up.z * d;
        const q = i * (S + 1) + j;
        this.pos.setXYZ(q, p.x + nx * this.drawR, p.y + ny * this.drawR, p.z + nz * this.drawR);
        nors.setXYZ(q, nx, ny, nz);
      }
    }
    this.pos.needsUpdate = true;
    nors.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
  }
}

export function buildDocks(k: DocksKit): Docks {
  const { root, kit, pb, colliders, shadowsOn } = k;
  const { pbox, pcyl, col, box } = k;
  const own: THREE.BufferGeometry[] = [];
  const disposers: Array<() => void> = [];

  // ---- The containers, the crane, the ballast.
  for (const b of DOCK_BOXES) k.container(b.axis, b.x, b.z, b.y, b.len, b.mat);

  // The quay's edge: a painted lip, a steel nosing, a fender of old tyres down the face at each bollard, a rusted ladder.
  const lip = DOCK.lip;
  pbox('paint', 0xb89a24, [DOCK.x0, 0.0005, lip - 0.16], [DOCK.x1, 0.0022, lip - 0.02]);
  pbox('metal', C.darkSteel, [DOCK.x0, -0.05, lip - 0.015], [DOCK.x1, 0.006, lip + 0.012]);
  for (const x of [18, 24, 30, 36, 41, 47, 52]) {
    pb.torus('rubber', C.tyre, 0.26, 0.09, { at: [x, -0.42, lip + 0.1], rot: [0, 0, 0] }, 8, 18);
    pcyl('metal', C.darkSteel, [x, -0.1, lip + 0.03], [x, 0.0, lip - 0.06], 0.012, 5);
  }
  for (const x of [33.4, 33.72]) pcyl('rust', 0x7a5a48, [x, -1.8, lip + 0.04], [x, 0.02, lip + 0.04], 0.012, 6);
  for (let i = 0; i < 6; i++) pcyl('rust', 0x7a5a48, [33.4, -1.7 + i * 0.3, lip + 0.04], [33.72, -1.7 + i * 0.3, lip + 0.04], 0.01, 5);

  // Crane rails let into the concrete, and a cable trench's plates along the base.
  for (const z of [19.05, 24.1]) pbox('metal', 0x5e666c, [DOCK.x0, 0.0005, z - 0.04], [DOCK.x1, 0.0035, z + 0.04]);

  // The crane's base: a concrete block, the steel house on it, the legs up into the dark, the ladder, a lit cab.
  box([CRANE.x0, 0, CRANE.z0], [CRANE.x1, CRANE.top, CRANE.z1], k.concrete, 'crane_base', 'concrete', { cast: true });
  const hs = CRANE.house;
  col([hs.x0, CRANE.top, hs.z0], [hs.x1, hs.top, hs.z1], 'crane_house', 'metal');
  // P7-279: the house is painted steel plate: the riveted girder art (512 px, no normal: 1.4 MB) softened round its mean under a
  // crane yellow, so its plate seams, rivets and paint wear read as marks on yellow paint, not as the art's olive green. P7-317:
  // a weathered yellow (0xd0a028 with about 30% of its chroma taken off: it read as a loud sign yellow by day).
  const girder = softenMap(kit.surface({ texture: 'tex_steel_girder', width: 512, wet: false, tint: 0xc2a04c, metalness: 0.15, roughness: 0.6 }), { mean: 0.05, strength: 0.55, min: 0.5, max: 1.35 });
  girder.userData['tileMeters'] = 0.9;
  box([hs.x0, CRANE.top, hs.z0], [hs.x1, hs.top - 0.03, hs.z1], girder, 'crane_house_body', null, { cast: true });
  pbox('paint', 0x2c3236, [hs.x0 - 0.03, hs.top - 0.03, hs.z0 - 0.03], [hs.x1 + 0.03, hs.top, hs.z1 + 0.03]);
  // A hazard stripe band round the house's foot and along the base's top edge (the art at 512 px: 1.4 MB), 3 mm proud.
  const hazard = kit.surface({ texture: 'tex_hazard_stripe_floor', width: 512, wet: false, tint: 0xe8e0d0, roughness: 0.6 });
  hazard.userData['tileMeters'] = 0.7;
  const band = (y0: number, y1: number, x0: number, x1: number, z0: number, z1: number, d: number): void => {
    box([x0 - d, y0, z0 - d], [x0, y1, z1 + d], hazard, 'crane_band', null);
    box([x1, y0, z0 - d], [x1 + d, y1, z1 + d], hazard, 'crane_band', null);
    box([x0, y0, z0 - d], [x1, y1, z0], hazard, 'crane_band', null);
    box([x0, y0, z1], [x1, y1, z1 + d], hazard, 'crane_band', null);
  };
  band(CRANE.top + 0.05, CRANE.top + 0.25, hs.x0, hs.x1, hs.z0, hs.z1, 0.003);
  band(CRANE.top - 0.1, CRANE.top - 0.012, CRANE.x0, CRANE.x1, CRANE.z0, CRANE.z1, 0.003);
  // The base's steel nosing on its top edges, the house's foot flange bolted down all round (nuts with washers), corner plates.
  for (const [a, b] of [[[CRANE.x0 - 0.006, CRANE.top - 0.012, CRANE.z0 - 0.006], [CRANE.x1 + 0.006, CRANE.top + 0.004, CRANE.z0 + 0.04]], [[CRANE.x0 - 0.006, CRANE.top - 0.012, CRANE.z1 - 0.04], [CRANE.x1 + 0.006, CRANE.top + 0.004, CRANE.z1 + 0.006]], [[CRANE.x0 - 0.006, CRANE.top - 0.012, CRANE.z0], [CRANE.x0 + 0.04, CRANE.top + 0.004, CRANE.z1]], [[CRANE.x1 - 0.04, CRANE.top - 0.012, CRANE.z0], [CRANE.x1 + 0.006, CRANE.top + 0.004, CRANE.z1]]] as const) pbox('metal', 0x5a6266, [...a] as V3, [...b] as V3);
  const fl = 0.04;
  pbox('paint', 0x8a6c14, [hs.x0 - fl, CRANE.top, hs.z0 - fl], [hs.x1 + fl, CRANE.top + 0.025, hs.z1 + fl]);
  const nut = (x: number, z: number): void => {
    pb.cyl('metal', 0x5e666c, 0.03, 0.03, 0.004, { at: [x, CRANE.top + 0.027, z] }, 10);
    pb.cyl('metal', 0x4e565c, 0.019, 0.019, 0.022, { at: [x, CRANE.top + 0.04, z] }, 6);
    pb.cyl('rust', 0x8a6a50, 0.007, 0.007, 0.016, { at: [x, CRANE.top + 0.058, z] }, 6);
  };
  for (let x = hs.x0 + 0.2; x < hs.x1 - 0.1; x += 0.45) for (const z of [hs.z0 - fl / 2, hs.z1 + fl / 2]) nut(x, z);
  for (let z = hs.z0 + 0.2; z < hs.z1 - 0.1; z += 0.45) {
    if (Math.abs(z - CRANE.ladderZ) < 0.2) continue;
    for (const x of [hs.x0 - fl / 2, hs.x1 + fl / 2]) nut(x, z);
  }
  for (const [x, z, sx, sz] of [[hs.x0, hs.z0, -1, -1], [hs.x0, hs.z1, -1, 1], [hs.x1, hs.z0, 1, -1], [hs.x1, hs.z1, 1, 1]] as const) {
    pbox('paint', 0x6a5410, [Math.min(x, x + sx * 0.16), CRANE.top, Math.min(z, z + sz * 0.16)], [Math.max(x, x + sx * 0.16), CRANE.top + 0.03, Math.max(z, z + sz * 0.16)]);
    nut(x + sx * 0.1, z + sz * 0.1);
  }
  // The access door in the west face: a frame, the leaf a little proud, hinges, the handle, a louvre; the roof seam's drip strip.
  {
    const d0 = hs.z0 + 0.18;
    const d1 = hs.z0 + 0.74;
    const y0 = CRANE.top + 0.3;
    const y1 = hs.top - 0.2;
    const x = hs.x0;
    pbox('paint', 0x6a5410, [x - 0.012, y0 - 0.03, d0 - 0.03], [x, y1 + 0.03, d1 + 0.03]);
    box([x - 0.02, y0, d0], [x - 0.004, y1, d1], girder, 'crane_door', null);
    for (const y of [y0 + 0.12, y1 - 0.12]) pcyl('metal', 0x4e565c, [x - 0.022, y - 0.06, d1 - 0.01], [x - 0.022, y + 0.06, d1 - 0.01], 0.012, 8);
    pcyl('metal', 0x5a6266, [x - 0.02, (y0 + y1) / 2, d0 + 0.08], [x - 0.05, (y0 + y1) / 2, d0 + 0.08], 0.01, 6);
    pcyl('metal', 0x5a6266, [x - 0.05, (y0 + y1) / 2, d0 + 0.08], [x - 0.05, (y0 + y1) / 2 - 0.02, d0 + 0.2], 0.009, 6);
    for (let i = 0; i < 5; i++) pbox('paint', C.darkSteel, [x - 0.03, y0 + 0.08 + i * 0.05, d0 + 0.12], [x - 0.02, y0 + 0.1 + i * 0.05, d1 - 0.12]);
  }
  for (let i = 0; i < 6; i++) pbox('paint', C.darkSteel, [hs.x1, CRANE.top + 0.5 + i * 0.12, hs.z0 + 0.3], [hs.x1 + 0.004, CRANE.top + 0.56 + i * 0.12, hs.z1 - 0.3]);
  // Stiffener ribs down the long faces, where the plates meet.
  for (const x of [hs.x0 + 1.2, hs.x0 + 2.45]) {
    for (const [z0, z1] of [[hs.z0 - 0.025, hs.z0], [hs.z1, hs.z1 + 0.025]] as const) pbox('paint', 0xb48a1c, [x - 0.03, CRANE.top + 0.25, z0], [x + 0.03, hs.top - 0.03, z1]);
  }
  // The ladder: two stiles either side of the pole line, rungs.
  for (const s of [-1, 1]) pcyl('metal', 0x7a8288, [CRANE.ladderX, CRANE.top, CRANE.ladderZ + s * 0.14], [CRANE.ladderX, hs.top + 0.1, CRANE.ladderZ + s * 0.14], 0.012, 6);
  for (let y = CRANE.top + 0.12; y < hs.top; y += 0.2) pcyl('metal', 0x7a8288, [CRANE.ladderX, y, CRANE.ladderZ - 0.14], [CRANE.ladderX, y, CRANE.ladderZ + 0.14], 0.009, 5);
  pcyl('metal', 0x8a9298, [CRANE.ladderX, CRANE.top, CRANE.ladderZ], [CRANE.ladderX, hs.top - 0.02, CRANE.ladderZ], 0.025, 8);
  // Legs.
  for (const [x, z] of [[hs.x0 + 0.3, hs.z0 + 0.3], [hs.x1 - 0.3, hs.z0 + 0.3], [hs.x0 + 0.3, hs.z1 - 0.3], [hs.x1 - 0.3, hs.z1 - 0.3]] as const) {
    if (x > hs.x1 - 0.5 && z > hs.z1 - 0.5) continue; // The cable's corner of the roof stays clear.
    pbox('paint', C.yellow, [x - 0.16, hs.top, z - 0.16], [x + 0.16, CRANE.legTop, z + 0.16], undefined, true);
    col([x - 0.16, hs.top, z - 0.16], [x + 0.16, CRANE.legTop, z + 0.16], 'crane_leg', 'metal');
  }
  pbox('paint', C.yellow, [hs.x0 - 0.5, CRANE.legTop, hs.z0 - 0.5], [hs.x1 + 7.5, CRANE.legTop + 0.6, hs.z1 + 0.5], undefined, true);
  pbox('paint', 0xe0dcc8, [hs.x0 + 0.6, CRANE.legTop - 1.6, hs.z1 - 1.3], [hs.x0 + 2.0, CRANE.legTop, hs.z1], undefined, true);
  pbox('glow', 0xffd8a0, [hs.x0 + 0.7, CRANE.legTop - 1.0, hs.z1 - 0.006], [hs.x0 + 1.9, CRANE.legTop - 0.4, hs.z1 + 0.004], undefined, true);
  for (let y = 3; y < CRANE.legTop - 1; y += 2.2) {
    pcyl('paint', C.darkSteel, [hs.x0 + 0.3, y, hs.z0 + 0.3], [hs.x1 - 0.3, y + 2, hs.z0 + 0.3], 0.03, 6, true);
    pcyl('paint', C.darkSteel, [hs.x0 + 0.3, y, hs.z0 + 0.3], [hs.x0 + 0.3, y + 2, hs.z1 - 0.3], 0.03, 6, true);
  }
  // The flood's bracket on the leg, the east flood's mast.
  pcyl('paint', C.darkSteel, [33.9, 6.3, 24.7], [33.9, 6.3, 25.5], 0.02, 6, true);
  pcyl('paint', C.darkSteel, [50.0, 0, 18.35], [50.0, 5.1, 18.35], 0.05, 8);
  pcyl('paint', C.darkSteel, [50.0, 5.0, 18.35], [50.0, 5.0, 18.0], 0.02, 6, true);
  col([49.95, 0, 18.3], [50.05, 5.1, 18.4], 'mast', 'metal');
  // The cable's end on the roof: a junction box, its strain clamp at the bollard.
  pbox('paint', C.darkSteel, [hs.x1 - 0.18, hs.top, CRANE.ladderZ + 0.42], [hs.x1 - 0.02, hs.top + 0.1, CRANE.ladderZ + 0.58]);

  // Ballast blocks: stacked precast slabs, each with a lifting eye.
  {
    const b = BALLAST;
    const h = b.top / 4;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        const w = (b.x1 - b.x0) / 3;
        const x0 = b.x0 + j * w + (i % 2 ? 0.05 : 0.02);
        pbox('concrete', 0x8a8e88 + (i * 0x050505), [x0, i * h, b.z0 + 0.02 * (j % 2)], [x0 + w - 0.06, (i + 1) * h - 0.008, b.z1 - 0.02 * ((j + 1) % 2)]);
        pb.torus('rust', 0x7a5a48, 0.05, 0.012, { at: [x0 + w / 2, (i + 1) * h - 0.05, b.z1 + 0.012], rot: [0, 0, 0] }, 5, 10);
      }
    }
    col([b.x0, 0, b.z0], [b.x1, b.top, b.z1], 'ballast', 'concrete');
  }

  // Bollards: a cast iron post with a mushroom head, a ring of rust on the concrete.
  for (const b of BOLLARDS) {
    pb.lathe('paint', 0x2e3236, [[0.18, 0], [0.16, 0.02], [0.11, 0.05], [0.1, 0.26], [0.13, 0.31], [BOLLARD.r, 0.35], [BOLLARD.r, BOLLARD.top - 0.012], [BOLLARD.r - 0.02, BOLLARD.top], [0, BOLLARD.top]], { at: [b.x, 0, b.z] }, 16);
    pcyl('rust', 0x6a4a38, [b.x, 0.0004, b.z], [b.x, 0.0018, b.z], 0.26, 16);
    const half = BOLLARD.r * 0.86;
    colliders.push(boxFromBounds([b.x - half, 0, b.z - half], [b.x + half, BOLLARD.top, b.z + half], { tag: `bollard_${b.id}`, surface: 'metal' }));
  }
  // A rope's eye dropped over the working bollards' heads.
  for (const b of BOLLARDS.slice(0, 2)) pb.torus('cloth', C.rope, BOLLARD.r - 0.05, ROPE.r, { at: [b.x, BOLLARD.top - 0.05, b.z], rot: [Math.PI / 2, 0, 0] }, 6, 18);

  // The lashing rod up row 1's south face (route C's pole), its turnbuckle and clamps: pale galvanised steel, so it reads on the dark box.
  {
    const x = 28.4;
    const z = ROW_1.z0 - 0.075;
    pcyl('paint', 0xb8bcb4, [x, 0, z], [x, BOX.h, z], 0.02, 8);
    pcyl('paint', 0xc8a82c, [x, 0.9, z], [x, 1.3, z], 0.03, 8);
    for (const y of [0.3, 1.5, 2.4]) pbox('metal', 0x6a7278, [x - 0.04, y, z - 0.02], [x + 0.04, y + 0.03, ROW_1.z0]);
  }

  // ---- Coiled ropes, nets, buoys, oil drums and fish boxes along the dock.
  const coil = (b: PartBuilder, x: number, y: number, z: number, R: number, turns: number, color: number = C.rope): void => {
    for (let i = 0; i < turns; i++) b.torus('cloth', color, R - (i % 2) * 0.02, 0.022, { at: [x, y + 0.022 + i * 0.038, z], rot: [Math.PI / 2, 0, 0] }, 6, 22);
  };
  coil(pb, 31.0, 0, 24.6, 0.3, 6);
  coil(pb, 26.4, 0, 24.8, 0.34, 7);
  coil(pb, 49.2, 0, 24.2, 0.3, 5);
  coil(pb, 43.0, 0, 26.2, 0.26, 4);
  col([30.72, 0, 24.32], [31.28, 0.26, 24.88], 'coil', 'cloth');
  col([26.1, 0, 24.5], [26.7, 0.3, 25.1], 'coil', 'cloth');
  col([48.92, 0, 23.92], [49.48, 0.22, 24.48], 'coil', 'cloth');
  // A net heaped by row 1's north west corner, its floats showing.
  {
    const g = new THREE.SphereGeometry(1, 14, 8);
    g.scale(0.75, 0.3, 0.55);
    pb.add('cloth', C.net, g, { at: [28.4, 0.0, 23.2] });
    const h = new THREE.SphereGeometry(1, 12, 7);
    h.scale(0.5, 0.22, 0.42);
    pb.add('cloth', 0x34503f, h, { at: [29.0, 0.0, 23.7] });
    for (const [x, z] of [[28.0, 23.3], [28.5, 23.75], [28.95, 23.2], [29.3, 23.8], [27.85, 23.65]] as const) pb.sphere('plastic', C.orange, 0.05, { at: [x, 0.2 + ((x * 13) % 1) * 0.06, z] }, 8);
  }
  col([27.75, 0, 22.9], [29.1, 0.2, 23.4], 'net', 'cloth');
  // Buoys: a lashed heap of big floats, a tall spar buoy on its side.
  for (const [x, z, r, c] of [[42.0, 22.6, 0.26, C.orange], [42.56, 22.5, 0.22, C.white], [43.1, 22.64, 0.26, C.orange], [42.3, 22.5, 0.2, C.white]] as const) {
    pb.sphere('plastic', c, r, { at: [x, r, z] }, 12);
    pb.torus('cloth', C.rope, r * 0.62, 0.008, { at: [x, r, z], rot: [Math.PI / 2, 0, 0] }, 5, 14);
  }
  col([41.76, 0, 22.3], [43.36, 0.5, 22.9], 'buoys', 'cloth');
  pcyl('paint', C.red, [37.6, 0.16, 26.0], [38.8, 0.16, 26.1], 0.16, 12);
  pbox('paint', 0xc8ccc8, [38.2, 0.0, 25.86], [38.3, 0.33, 26.24], [0, 0.08, 0]);
  col([37.6, 0, 25.85], [38.8, 0.32, 26.25], 'spar_buoy', 'wood');

  // ---- The sea, the wet dock's sound and the boat.
  const sea = buildSea(k);
  disposers.push(sea.dispose);

  // The boat is one group: a hull, a deck, parts for everything on it.
  const boat = new THREE.Group();
  boat.name = 'kujo_boat';
  root.add(boat);
  const hullMat = kit.surface({ texture: 'tex_boat_hull_paint', wet: false, tint: 0xd0d4d8 });
  hullMat.metalness = 0.2;
  hullMat.roughness = 0.5;
  hullMat.side = THREE.DoubleSide;
  // P6-025: the deck takes the weather like the concrete: its work lamp lies in it (the High SSR, Medium's card).
  const deckMat = kit.surface({ texture: 'tex_boat_deck_steel_wet', wet: { dryRoughness: 0.46, wetRoughness: 0.34, darken: 0.9, envBoost: 0.7, cover: 0.55 }, tint: 0xd8dcdc });
  deckMat.metalness = 0.2;
  const halfBeamAt = (z: number): number => {
    if (z <= BOAT.fore) return BOAT.beam / 2;
    const u = (z - BOAT.fore) / (BOAT.bow - BOAT.fore);
    return (BOAT.beam / 2) * Math.max(0.02, 1 - u * u * 0.98);
  };
  {
    // The hull's skin: both sides and the transom from under the sea to the deck's edge, a little flare at the top.
    const Y0 = -2.6;
    const Y1 = BOAT.deck + 0.02;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const tile = tileForMaterial(hullMat, 3);
    const quad = (a: V3, b: V3, c: V3, d: V3, ua: number, ub: number): void => {
      const n = pos.length / 3;
      pos.push(...a, ...b, ...c, ...d);
      uv.push(ua / tile, a[1] / tile, ub / tile, b[1] / tile, ub / tile, c[1] / tile, ua / tile, d[1] / tile);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const N = 14;
    for (const s of [-1, 1]) {
      let u = 0;
      for (let i = 0; i < N; i++) {
        const z0 = BOAT.stern + ((BOAT.bow - BOAT.stern) * i) / N;
        const z1 = BOAT.stern + ((BOAT.bow - BOAT.stern) * (i + 1)) / N;
        const b0 = halfBeamAt(z0);
        const b1 = halfBeamAt(z1);
        const du = Math.hypot(z1 - z0, b1 - b0);
        const a: V3 = [BOAT.x + s * b0 * 0.9, Y0, z0];
        const c: V3 = [BOAT.x + s * b1 * 0.9, Y0, z1];
        const d: V3 = [BOAT.x + s * b0, Y1, z0];
        const e: V3 = [BOAT.x + s * b1, Y1, z1];
        if (s > 0) quad(a, c, e, d, u, u + du);
        else quad(c, a, d, e, u + du, u);
        u += du;
      }
    }
    quad([BOAT_X1 - BOAT.beam * 0.05, Y0, BOAT.stern], [BOAT_X0 + BOAT.beam * 0.05, Y0, BOAT.stern], [BOAT_X0, Y1, BOAT.stern], [BOAT_X1, Y1, BOAT.stern], 0, BOAT.beam);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    own.push(g);
    const m = new THREE.Mesh(g, hullMat);
    m.name = 'kujo_boat_hull';
    m.castShadow = shadowsOn;
    m.receiveShadow = true;
    boat.add(m);
    // The deck.
    const shape = new THREE.Shape();
    shape.moveTo(BOAT_X0, BOAT.stern);
    shape.lineTo(BOAT_X1, BOAT.stern);
    for (let i = 1; i <= 8; i++) {
      const z = BOAT.fore + ((BOAT.bow - BOAT.fore) * i) / 8;
      shape.lineTo(BOAT.x + halfBeamAt(z), z);
    }
    for (let i = 8; i >= 1; i--) {
      const z = BOAT.fore + ((BOAT.bow - BOAT.fore) * i) / 8;
      shape.lineTo(BOAT.x - halfBeamAt(z), z);
    }
    const d = new THREE.ShapeGeometry(shape);
    const dp = d.getAttribute('position') as THREE.BufferAttribute;
    const duv = d.getAttribute('uv') as THREE.BufferAttribute;
    const dt = tileForMaterial(deckMat, 2);
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i);
      const z = dp.getY(i);
      dp.setXYZ(i, x, BOAT.deck, z);
      duv.setXY(i, x / dt, z / dt);
    }
    d.setIndex([...(d.getIndex()?.array ?? [])].reverse());
    d.computeVertexNormals();
    own.push(d);
    const dm = new THREE.Mesh(d, deckMat);
    dm.name = 'kujo_boat_deck';
    dm.receiveShadow = true;
    dm.userData['nav'] = 'floor';
    boat.add(dm);
    k.navSources.push(dm);
  }

  // Everything on the deck: parts in the deck's frame (`build()` shades what sits near local y 0).
  const pbb = new PartBuilder();
  const Dy = BOAT.deck;
  const bb = (mat: PropMatId, color: number, min: V3, max: V3): void => {
    pbb.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2 - Dy, (min[2] + max[2]) / 2] });
  };
  const bc = (mat: PropMatId, color: number, a: V3, c: V3, r: number, seg = 8): void => {
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    pbb.cyl(mat, color, r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - Dy, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };
  /** The boat's colliders, each with its own tag (they move one by one). */
  const boatCols: BoxColliderDesc[] = [];
  const bcol = (min: V3, max: V3, surface: 'metal' | 'wood' | 'cloth'): void => {
    const d = boxFromBounds(min, max, { tag: `boat_c${boatCols.length}`, surface });
    boatCols.push(d);
    colliders.push(d);
  };
  const { railT, stern, fore, rail, cabin, gangway, gate, corner } = BOAT;
  const bulwark = 0x2a3a4e;
  const cap = 0x6a7076;
  const wallBox = (x0: number, z0: number, x1: number, z1: number): void => {
    bb('paint', bulwark, [x0, Dy, z0], [x1, rail - 0.03, z1]);
    bb('paint', cap, [x0 - 0.012, rail - 0.03, z0 - 0.012], [x1 + 0.012, rail, z1 + 0.012]);
    bcol([x0, Dy, z0], [x1, rail, z1], 'metal');
  };
  // Hull and deck, the solid fore part behind the cabin, the bulwarks (one piece each side of each opening), the corner blocks.
  bcol([BOAT_X0, -2.6, stern], [BOAT_X1, Dy, fore], 'metal');
  bcol([BOAT_X0, -2.6, fore], [BOAT_X1, Dy + cabin.h + 0.3, BOAT.bow], 'metal');
  wallBox(BOAT_X0, stern + corner, BOAT_X0 + railT, fore);
  wallBox(BOAT_X1 - railT, stern + corner, BOAT_X1, fore);
  wallBox(BOAT_X0 + corner, stern, gangway[0], stern + railT);
  wallBox(gangway[1], stern, gate[0], stern + railT);
  wallBox(gate[1], stern, BOAT_X1 - corner, stern + railT);
  for (const [x0, x1] of [[BOAT_X0, BOAT_X0 + corner], [BOAT_X1 - corner, BOAT_X1]] as const) {
    bb('paint', bulwark, [x0, Dy, stern], [x1, rail - 0.03, stern + corner]);
    bb('paint', cap, [x0 - 0.012, rail - 0.03, stern - 0.012], [x1 + 0.012, rail, stern + corner + 0.012]);
    bcol([x0, Dy, stern], [x1, rail, stern + corner], 'metal');
  }
  // The gate's chain, hanging from one post; the stern's lifebelt; a painted hazard strip at each opening.
  bc('metal', C.steel, [gate[0], Dy, stern + 0.07], [gate[0], rail + 0.1, stern + 0.07], 0.018);
  bc('metal', C.steel, [gate[1], Dy, stern + 0.07], [gate[1], rail + 0.1, stern + 0.07], 0.018);
  for (let i = 0; i < 9; i++) pbb.torus('metal', 0x6a7278, 0.012, 0.0028, { at: [gate[1] - 0.02, rail - 0.1 - i * 0.024, stern + 0.07], rot: [i % 2 ? Math.PI / 2 : 0, 0, 0] }, 4, 8);
  for (let i = 0; i < 6; i++) {
    bb('paint', i % 2 ? C.black : 0xd0b030, [gate[0] + i * 0.2, Dy + 0.0006, stern + 0.01], [gate[0] + (i + 1) * 0.2, Dy + 0.002, stern + 0.14]);
    bb('paint', i % 2 ? C.black : 0xd0b030, [gangway[0] + (i * 1.1) / 6, Dy + 0.0006, stern + 0.01], [gangway[0] + ((i + 1) * 1.1) / 6, Dy + 0.002, stern + 0.14]);
  }
  pbb.torus('plastic', C.orange, 0.2, 0.05, { at: [BOAT.x + 0.1, rail - 0.2 - Dy, stern - 0.05], rot: [0, 0, 0] }, 8, 18);
  // The cabin: a white steel house, a lit wheelhouse window band, a door, a stack, a mast with a lamp and a radar bar.
  bb('paint', C.cabin, [cabin.x0, Dy, cabin.z0], [cabin.x1, Dy + cabin.h, cabin.z1]);
  bb('paint', 0x8a8e88, [cabin.x0 - 0.08, Dy + cabin.h, cabin.z0 - 0.08], [cabin.x1 + 0.08, Dy + cabin.h + 0.08, cabin.z1 + 0.08]);
  bb('paint', 0x4a5258, [cabin.x0 + 0.4, Dy + 0.02, cabin.z0 - 0.006], [cabin.x0 + 1.1, Dy + 1.9, cabin.z0]);
  bb('glow', 0xffd8a0, [cabin.x0 + 1.5, Dy + 1.3, cabin.z0 - 0.008], [cabin.x1 - 0.3, Dy + 1.9, cabin.z0 - 0.001]);
  for (let i = 1; i < 5; i++) bb('paint', C.darkSteel, [cabin.x0 + 1.5 + i * 0.36, Dy + 1.3, cabin.z0 - 0.012], [cabin.x0 + 1.53 + i * 0.36, Dy + 1.9, cabin.z0 - 0.006]);
  for (const x of [BOAT_X0 + railT, cabin.x1]) bb('paint', C.cabin, [x, Dy, cabin.z0], [x + 0.5 - railT + 0.02, Dy + 1.0, cabin.z0 + 0.06]);
  bc('paint', C.white, [BOAT.x, Dy + cabin.h, 34.0], [BOAT.x, Dy + cabin.h + 2.2, 34.0], 0.05);
  bc('paint', C.darkSteel, [BOAT.x, Dy + cabin.h + 0.7, 34.0], [BOAT.x, Dy + cabin.h + 0.7, 33.6], 0.022);
  bb('paint', C.red, [cabin.x0 + 0.3, Dy + cabin.h + 0.08, cabin.z1 - 1.3], [cabin.x0 + 0.9, Dy + cabin.h + 1.0, cabin.z1 - 0.7]);
  // Bitts by each stern corner, a coil on the deck, fish boxes.
  for (const x of [42.25, 45.75]) {
    bc('paint', C.darkSteel, [x - 0.1, Dy, 29.3], [x - 0.1, Dy + 0.24, 29.3], 0.05);
    bc('paint', C.darkSteel, [x + 0.1, Dy, 29.3], [x + 0.1, Dy + 0.24, 29.3], 0.05);
    bc('paint', C.darkSteel, [x - 0.16, Dy + 0.18, 29.3], [x + 0.16, Dy + 0.18, 29.3], 0.02);
    bcol([x - 0.16, Dy, 29.24], [x + 0.16, Dy + 0.24, 29.36], 'metal');
  }
  coil(pbb, 42.3, 0, 29.9, 0.26, 4);
  bcol([42.05, Dy, 29.66], [42.55, Dy + 0.16, 30.14], 'cloth');

  // Cage stacks, lashed with lock strings: one instanced draw. Tetsu's stands alone at the front of the deck, on a crate.
  const cageMesh = buildKujoCageMesh();
  const STACKS = [
    { x0: 41.98, z0: 30.5, cols: 8, rows: 2, tiers: 3 },
    { x0: 44.9, z0: 31.8, cols: 5, rows: 2, tiers: 2 },
  ] as const;
  const stackBox = (s: (typeof STACKS)[number]): { x1: number; z1: number; h: number } => ({ x1: s.x0 + s.cols * 0.24, z1: s.z0 + s.rows * 0.66, h: s.tiers * (KUJO_CAGE.height + 0.02) });
  const count = STACKS.reduce((n, s) => n + s.cols * s.rows * s.tiers, 0) + 1;
  const cages = new THREE.InstancedMesh(cageMesh.geometry, cageMesh.material, count);
  cages.name = 'kujo_boat_cages';
  cages.castShadow = false;
  cages.receiveShadow = false;
  const m4 = new THREE.Matrix4();
  let ci = 0;
  for (const s of STACKS) {
    const { x1, z1, h } = stackBox(s);
    for (let t = 0; t < s.tiers; t++) {
      for (let c = 0; c < s.cols; c++) {
        for (let r = 0; r < s.rows; r++) {
          m4.makeTranslation(s.x0 + 0.12 + c * 0.24, Dy + 0.03 + t * (KUJO_CAGE.height + 0.02), s.z0 + 0.33 + r * 0.66);
          cages.setMatrixAt(ci++, m4);
        }
      }
    }
    bb('wood', 0x8a7458, [s.x0 - 0.02, Dy, s.z0 - 0.02], [x1 + 0.02, Dy + 0.028, z1 + 0.02]);
    bcol([s.x0, Dy, s.z0], [x1, Dy + h + 0.03, z1], 'metal');
    // The lashing: pale lock strings round the stack, each with a knot and a lead seal.
    for (const u of [0.2, 0.5, 0.8]) {
      const z = s.z0 + (z1 - s.z0) * u;
      bb('cloth', 0xd8d0b8, [s.x0 - 0.008, Dy + 0.02, z - 0.004], [s.x0 - 0.002, Dy + h + 0.04, z + 0.004]);
      bb('cloth', 0xd8d0b8, [x1 + 0.002, Dy + 0.02, z - 0.004], [x1 + 0.008, Dy + h + 0.04, z + 0.004]);
      bb('cloth', 0xd8d0b8, [s.x0 - 0.008, Dy + h + 0.034, z - 0.004], [x1 + 0.008, Dy + h + 0.04, z + 0.004]);
      pbb.sphere('metal', 0x8a8e88, 0.012, { at: [x1 + 0.01, h + 0.03, z] }, 6);
    }
  }
  // Tetsu's: alone on a low crate. M46 ties its lock string (the mission's prop, it frays and snaps).
  const TC = { x: 44.35, z: 33.4, y: Dy + 0.16 } as const;
  bb('wood', 0x8a7458, [TC.x - 0.16, Dy, TC.z - 0.36], [TC.x + 0.16, Dy + 0.16, TC.z + 0.36]);
  bcol([TC.x - 0.16, Dy, TC.z - 0.36], [TC.x + 0.16, TC.y + KUJO_CAGE.height, TC.z + 0.36], 'wood');
  m4.makeTranslation(TC.x, TC.y, TC.z);
  cages.setMatrixAt(ci++, m4);
  cages.count = ci;
  cages.instanceMatrix.needsUpdate = true;
  boat.add(cages);
  const cagesAll = ci;
  disposers.push(() => {
    cages.dispose();
    cageMesh.geometry.dispose();
    (cageMesh.material as THREE.Material).dispose();
  });

  // The boat's flood hangs off the mast.
  if (k.boatLight) {
    const l = k.boatLight;
    boat.add(l, l.target);
    bb('paint', C.darkSteel, [l.position.x - 0.17, l.position.y - 0.1, l.position.z - 0.08], [l.position.x + 0.17, l.position.y + 0.16, l.position.z + 0.06]);
    // P6-025: its lens, toward the stern and the dock (the mast's work lamp is the boat's key).
    bb('glow', 0xffe6c8, [l.position.x - 0.14, l.position.y - 0.08, l.position.z - 0.088], [l.position.x + 0.14, l.position.y + 0.14, l.position.z - 0.08]);
  }

  // The gangway: its own group on a hinge at the stern; two stringers, cleats, a rope rail.
  const gangwayLen = Math.hypot(BOAT.deck, 2.7);
  const gangwayTilt = Math.atan2(BOAT.deck, 2.7);
  const gangwayX = (gangway[0] + gangway[1]) / 2;
  const gp = new PartBuilder();
  {
    const w = gangway[1] - gangway[0] - 0.08;
    // P7-213: the deck and its cleats in the wet dock plank art (decoded small: harbor textures sit near the budget).
    gp.box('dockPlank', 0xd8d2c8, [w, 0.03, gangwayLen], { at: [0, 0.2, -gangwayLen / 2] });
    for (const s of [-1, 1]) {
      gp.box('metal', C.steel, [0.04, 0.09, gangwayLen], { at: [s * (w / 2 + 0.02), 0.19, -gangwayLen / 2] });
      gp.tube('cloth', C.rope, [[s * (w / 2 + 0.02), 0.88, -0.1], [s * (w / 2 + 0.02), 0.82, -gangwayLen / 2], [s * (w / 2 + 0.02), 0.88, -gangwayLen + 0.1]], 0.008);
      for (let i = 0; i < 5; i++) gp.cyl('metal', C.steel, 0.012, 0.012, 0.7, { at: [s * (w / 2 + 0.02), 0.56, -0.1 - (i * (gangwayLen - 0.2)) / 4] }, 6);
    }
    for (let i = 0; i < 11; i++) gp.box('dockPlank', 0xb0a898, [w, 0.018, 0.03], { at: [0, 0.222, -0.15 - i * 0.28] });
  }
  const gangwayGroup = new THREE.Group();
  gangwayGroup.name = 'kujo_boat_gangway';
  gangwayGroup.position.set(gangwayX, BOAT.deck - 0.215, stern);
  gangwayGroup.rotation.x = -gangwayTilt;
  boat.add(gangwayGroup);
  const gangwayGeos: THREE.BufferGeometry[] = [];
  for (const [mat, geo] of gp.build()) {
    gangwayGeos.push(geo);
    const m = new THREE.Mesh(geo, k.propKit.material(mat));
    m.castShadow = castsShadow(mat) && shadowsOn;
    m.receiveShadow = true;
    gangwayGroup.add(m);
  }
  disposers.push(() => gangwayGeos.forEach((g) => g.dispose()));
  {
    // Its collider: a ramp the rat and the men walk, its top on the planks.
    const a = -gangwayTilt;
    const cz = stern - 1.35;
    const cy = BOAT.deck / 2 - 0.03 * Math.cos(gangwayTilt);
    colliders.push({ shape: 'box', pos: [gangwayX, cy, cz], half: [(gangway[1] - gangway[0]) / 2 - 0.02, 0.03, gangwayLen / 2], rot: [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], tag: 'boat_gangway', surface: 'wood' });
  }

  const boatGeos: THREE.BufferGeometry[] = [];
  for (const [mat, geo] of pbb.build()) {
    geo.translate(0, Dy, 0);
    boatGeos.push(geo);
    const m = new THREE.Mesh(geo, k.propKit.material(mat));
    m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow';
    m.receiveShadow = true;
    m.name = `kujo_boat_${mat}`;
    boat.add(m);
  }
  disposers.push(() => boatGeos.forEach((g) => g.dispose()));

  // ---- The ropes. Their drawn radius a little over the line's, so a paw sits in the lay.
  const ropeMat = kit.surface({ texture: 'tex_rope_mooring', wet: false, tint: 0xd8ccb0 });
  const cableMat = kit.surface({ color: 0x24282a, roughness: 0.55 });
  const strips: RopeStrip[] = [];
  for (const line of k.lines) {
    if (line.id !== 'mooring_rope_a' && line.id !== 'mooring_rope_b' && line.id !== 'crane_cable') continue;
    const s = line.id === 'crane_cable' ? new RopeStrip(line, line.radius, cableMat, 1) : new RopeStrip(line, line.radius * 1.05, ropeMat, tileForMaterial(ropeMat, 0.5));
    root.add(s.mesh);
    strips.push(s);
  }
  disposers.push(() => strips.forEach((s) => s.dispose()));
  const ropes = k.lines.filter((l) => l.moored);

  // ---- The boat's run.
  const run = new BoatRun();
  let api: RegionPhysicsApi | null = null;
  let lastPull = 0;
  let gangwayIn = true;
  const emit = (id: SfxId, pos: Vec3Tuple, gain = 1): void => api?.bus.emit('sfx:play', { id, pos, gain });
  const report = (evs: BoatEvent[]): void => {
    for (const e of evs) {
      api?.bus.emit('boat:state', { phase: e.phase });
      if (e.phase === 'gangway_up') {
        gangwayOut();
        emit('sfx_chain_clank_gust', [gangwayX, BOAT.deck, stern], 0.8);
      } else if (e.phase === 'depart') emit('sfx_ship_horn_departing', [BOAT.x, 4, 34], 1);
      else if (e.phase === 'ropes_slip') {
        for (const l of ropes) l.gone = true;
        emit('sfx_chain_clank_gust', [ROPE_A_TOP.x, BOAT.rail, ROPE_A_TOP.z], 1);
        emit('sfx_chain_clank_gust', [ROPE_B_TOP.x, BOAT.rail, ROPE_B_TOP.z], 1);
      }
    }
  };
  const order = (op: 'hold' | 'gangway' | 'depart' | 'sail' | 'reset'): void => {
    if (op === 'hold') {
      run.holdGangway();
      gangwayOut();
    } else if (op === 'gangway') report(run.raiseGangway());
    else if (op === 'depart') report(run.depart());
    else if (op === 'sail') report(run.sail());
    else {
      run.reset();
      for (const l of ropes) l.gone = false;
      lastPull = 0;
      moveBoat(0);
      cages.count = cagesAll;
      if (!gangwayIn) {
        const g = gangwayCollider;
        if (g) api?.addStatics([g]);
        gangwayIn = true;
      }
    }
  };
  const gangwayCollider = colliders.find((c) => c.tag === 'boat_gangway') ?? null;
  const gangwayOut = (): void => {
    if (gangwayIn) api?.removeStatics('boat_gangway');
    gangwayIn = false;
  };
  const moveBoat = (pull: number): void => {
    boat.position.z = pull;
    for (const c of boatCols) api?.moveStatic?.(c.tag as string, [c.pos[0], c.pos[1], c.pos[2] + pull], [0, 0, 0, 1]);
  };
  let carryDelta = 0;

  return {
    run,
    order,
    attach: (o) => {
      boat.add(o);
    },
    showTetsuCage: (on) => {
      cages.count = on ? cagesAll : cagesAll - 1;
    },
    onPhysics: (a) => {
      api = a;
    },
    step: (dt) => {
      report(run.step(dt));
      const p = run.pull;
      carryDelta = p - lastPull;
      if (carryDelta !== 0) {
        moveBoat(p);
        lastPull = p;
      }
    },
    carry: (feet) => {
      if (carryDelta === 0) return null;
      const onBoat = feet[1] >= BOAT.deck - 0.1 && feet[0] > BOAT_X0 - 0.1 && feet[0] < BOAT_X1 + 0.1 && feet[2] > stern + lastPull - carryDelta - 0.1 && feet[2] < BOAT.bow + lastPull;
      return onBoat ? [feet[0], feet[1], feet[2] + carryDelta] : null;
    },
    update: (t) => {
      sea.update(t);
      gangwayGroup.rotation.x = -gangwayTilt + run.lift * (gangwayTilt + BOAT_RUN.liftAngle);
      boat.position.z = run.pull;
      const fall = run.slip;
      for (const s of strips) s.write(s.mesh.name === 'harbor_crane_cable' ? 0 : fall);
    },
    info: () => ({ pull: +run.pull.toFixed(3), lift: +run.lift.toFixed(3), slip: +run.slip.toFixed(3), departing: run.departing, gangwayIn, gone: ropes.map((l) => l.gone === true), sway: ropes.map((l) => l.sway?.amp ?? 0), lengths: k.lines.filter((l) => l.moored || l.id === 'crane_cable').map((l) => [l.id, +lineLength(l).toFixed(3)]), ropeTops: [ROPE_A_TOP, ROPE_B_TOP] }),
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of own) g.dispose();
    },
  };
}
