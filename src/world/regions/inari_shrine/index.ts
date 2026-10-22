import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { shrineCatNav } from './catNav';
import {
  BASIN,
  CAP_TOP,
  CHAIN,
  EAVES_CABLE,
  EMA,
  ENGAWA,
  FENCE,
  FOX,
  GATE,
  HALF_PI,
  HALL,
  HALL_STEPS,
  KENTO,
  KIDAN,
  PAVE,
  POLE,
  POLES,
  PRIEST_HOUSE,
  PRIEST_PATH,
  RIDGE_Y,
  ROOF,
  roofY,
  ROUTES,
  SANDO,
  SECTION_1,
  SECTION_2,
  SHIMENAWA,
  SHRINE_ANCHORS,
  SHRINE_BALANCE,
  SHRINE_CLIMBABLES,
  SHRINE_HIDE_SPOTS,
  SHRINE_POLES,
  SHRINE_SQUEEZE,
  SILL,
  slabX,
  SLABS,
  STEPS,
  stepTop,
  stepX,
  STEPS_TOP_X,
  STONE_LANTERN,
  STONE_LANTERNS,
  STOOP,
  STREET,
  STREET_Y,
  STRING,
  TABLE,
  TOPS_2,
  TORII,
  TORII_N,
  TORII_S,
  toriiX,
  VERANDA,
} from './layout';

/**
 * The Inari shrine (regions.json "inari_shrine", P4-022): numbers and routes in `layout.ts`. Geometry, routes, systems and
 * readable placeholder light for night fog (M23) and dusk (M25); the look and sound pass is P4-023.
 *
 * Systems: route A's stepping slabs, torii bases (a sill), the wooden lantern's climbable side, the second tunnel section's
 * crossbeam tops, the ema rack's rail (a balance line), the rain chain (a pole); route B's lantern pole (a pole), the
 * festival lantern string and the shimenawa (balance lines); the old cable off the eave (the link to the rooftops fires on
 * it, `linkAt`). Gravel (x1.8) everywhere but the paving; hide spots under the offering table's cloth, behind the fox
 * plinths and in the two 9 cm gaps between torii posts (squeeze gaps a cat cannot follow). The shrine priest sweeps the
 * courtyard gravel (P4-014); the human navmesh covers the precinct; Shiro's cat nav (M23) is `catNav.ts`.
 *
 * Light (dusk and night): a sodium street lamp at the foot of the steps, the two stone lanterns' fireboxes, the wooden
 * lantern in the tunnel's break, the festival lanterns, the priest house's shoji, the hall's two big lanterns, a candle on
 * the offering table.
 */
const ID = 'inari_shrine';

/** The look numbers (render only; the P4-023 look pass tunes them). */
export const SHRINE_LOOK = {
  exposureBoost: 1.6,
  look: {
    fogColor: 0x1a2030,
    fillReach: 2.4,
    // Night fog: the precinct swallowed past a few torii, the lanterns' pools still reading (lightcheck).
    weathers: { fog: { fogColor: 0x252c3a, fogScale: 0.55 } },
  } satisfies RegionLook,
} as const;

/** Dusk and night lights (cd, m). Placeholders until P4-023 sets them with the gem. */
const LIGHTS = {
  street: { color: 0xffb060, cd: 24, dist: 8 },
  stoneLantern: { color: 0xffb870, cd: 4.5, dist: 4.2 },
  kento: { color: 0xffc080, cd: 6, dist: 4.5 },
  festival: { color: 0xff8a50, cd: 9, dist: 6 },
  ema: { color: 0xffb070, cd: 4, dist: 3.5 },
  shoji: { color: 0xffd8a0, cd: 4.5, dist: 4.5 },
  hall: { color: 0xff9a5a, cd: 8, dist: 5.5 },
} as const;

/** Colours. */
const C = {
  black: 0x1e1814,
  vermilion: 0xc8321e,
  stone: 0xb4b0a6,
  stoneDark: 0x8a867c,
  bamboo: 0xa49a64,
  bambooNode: 0x847a48,
  hinoki: 0xd8c8a8,
  plaster: 0xd8d2c4,
  darkWood: 0x4a3626,
  copper: 0x7a6a4c,
} as const;

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const night = variant.time === 'night' || variant.time === 'dusk';
  const hasDom = typeof document !== 'undefined';
  const rainy = variant.weather === 'rain' || variant.weather === 'heavy_rain' || variant.weather === 'storm';
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  // Part builders by floor level (`PartBuilder.build` darkens what sits near its local y 0): the precinct (y 0), the
  // street (y -1.2), the torii (one torii at the origin, instanced).
  const pb = new PartBuilder();
  const pbS = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  const shadowsOn = ctx.quality.level !== 'low';

  // ---- Materials.
  const gravelMat = kit.surface({ texture: 'tex_gravel_shrine', tint: 0xc8c6c0, wet: rainy });
  const stoneMat = kit.surface({ texture: 'tex_stone_shrine', tint: 0xd8d4cc, wet: rainy });
  const mossMat = kit.surface({ texture: 'tex_moss_stone_path', tint: 0xc8c8c0, wet: rainy });
  const hinokiMat = kit.surface({ texture: 'tex_wood_hinoki_shrine', tint: 0xe8dcc8, wet: false });
  const kawaraMat = kit.surface({ texture: 'tex_roof_tile_kawara', tint: 0xd0d4dc, wet: rainy });
  const streetMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x8a8a8a, wet: rainy });
  const plasterMat = kit.surface({ color: C.plaster, roughness: 0.9, metalness: 0 });
  const darkWoodMat = kit.surface({ color: C.darkWood, roughness: 0.8, metalness: 0 });
  const blackMat = kit.surface({ color: C.black, roughness: 0.6, metalness: 0 });
  const tileMat = kit.surface({ color: 0x6e6a64, roughness: 0.6, metalness: 0 });
  // The paper glow of every lantern (the festival string, the kento's windows, the stone lanterns' fireboxes, the hall's).
  const paperMat = kit.surface({ texture: 'tex_paper_lantern', tint: 0xffffff, emissive: 0xff7a3a, emissiveIntensity: 0.9, wet: false });
  paperMat.emissiveMap = paperMat.map;
  practicals.push({ material: paperMat, emissiveBase: 0.9, minOn: night ? 0.2 : 0 });
  const shojiMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, emissive: 0xffd8a0, emissiveIntensity: night ? 0.55 : 0 }));
  shojiMat.envMapIntensity = 0.1;

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], o: { cast?: boolean; dynamic?: boolean; rot?: V3; quat?: THREE.Quaternion } = {}): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (o.rot) m.rotation.set(...o.rot);
    if (o.quat) m.quaternion.copy(o.quat);
    m.castShadow = (o.cast ?? false) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    if (!o.dynamic) statics.push(m);
    return m;
  };
  /** A textured axis aligned box (drawn), with its collider when `surface` is given. */
  const tbox = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, cast = false): void => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast });
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface = 'concrete'): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const cylCol = (a: V3, b: V3, r: number, tag: string, surface: Surface): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    colliders.push({ shape: 'cylinder', pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], halfHeight: d.length() / 2, radius: r, rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  /** A box collider tilted about z: its top face from (x0, y0) to (x1, y1), `t` thick, over z0..z1. */
  const slopeCol = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, t: number, tag: string, surface: Surface): void => {
    const a = Math.atan2(y1 - y0, x1 - x0);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
    const cx = (x0 + x1) / 2 + Math.sin(a) * (t / 2);
    const cy = (y0 + y1) / 2 - Math.cos(a) * (t / 2);
    colliders.push({ shape: 'box', pos: [cx, cy, (z0 + z1) / 2], half: [len / 2, t / 2, (z1 - z0) / 2], rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  type Lvl = 'p' | 's';
  const PB: Record<Lvl, { b: PartBuilder; y: number }> = { p: { b: pb, y: 0 }, s: { b: pbS, y: STREET_Y } };
  const pbox = (lv: Lvl, mat: PropMatId, color: number, min: V3, max: V3, rot?: V3): void => {
    const { b, y } = PB[lv];
    b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2 - y, (min[2] + max[2]) / 2], ...(rot ? { rot } : {}) });
  };
  const pcyl = (lv: Lvl, mat: PropMatId, color: number, a: V3, c: V3, r: number, seg = 8, r2?: number): void => {
    const { b, y } = PB[lv];
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    b.cyl(mat, color, r2 ?? r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - y, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };
  const psph = (lv: Lvl, mat: PropMatId, color: number, at: V3, r: number, seg = 10, scale?: V3): void => {
    const { b, y } = PB[lv];
    b.sphere(mat, color, r, { at: [at[0], at[1] - y, at[2]], ...(scale ? { scale } : {}) }, seg);
  };
  const point = (pos: V3, l: { color: number; cd: number; dist: number }, name: string): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    p.name = name;
    root.add(p);
    practicals.push({ light: p, lightBase: l.cd, minOn: 0 });
    return p;
  };

  // ---- The street, the building across it, the stone bank and the steps.
  tbox([STREET.x0, STREET_Y - 0.3, STREET.z0], [STREET.x1, STREET_Y, STREET.z1], streetMat, 'street', 'concrete');
  const farMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x6a6660, wet: false });
  tbox([STREET.x0 - 1.0, STREET_Y, STREET.z0], [STREET.x0, 6.0, STREET.z1], farMat, 'street_block', 'concrete');
  // Its windows (a few lit) and a shuttered shop front at street level.
  for (let y = STREET_Y + 2.6; y < 5.5; y += 2.8) {
    for (let z = -1.6; z < 12; z += 2.2) {
      const lit = night && Math.round(y * 3 + z * 7) % 4 === 0;
      pbox('s', lit ? 'glow' : 'glass', lit ? 0x8a6a40 : 0x22262c, [STREET.x0, y, z], [STREET.x0 + 0.01, y + 1.1, z + 1.1]);
    }
  }
  pbox('s', 'metal', 0x5a5c60, [STREET.x0, STREET_Y, 1.0], [STREET.x0 + 0.03, STREET_Y + 2.2, 4.6]);
  for (let y = STREET_Y + 0.1; y < STREET_Y + 2.2; y += 0.09) pbox('s', 'metal', 0x46484c, [STREET.x0 + 0.03, y, 1.0], [STREET.x0 + 0.035, y + 0.02, 4.6]);
  // The stone bank either side of the steps (its face to the street, its top a stone coping level with the precinct).
  tbox([STEPS.x0, STREET_Y, PRECINCT_Z0()], [STEPS_TOP_X, 0, STEPS.z0], mossMat, 'bank_s', 'concrete');
  tbox([STEPS.x0, STREET_Y, STEPS.z1], [STEPS_TOP_X, 0, PRECINCT_Z1()], mossMat, 'bank_n', 'concrete');
  // The bank's top edge: a low stone kerb with short stone posts (tamagaki) so the street reads as below.
  for (const [z0, z1] of [[PRECINCT_Z0() + 0.3, STEPS.z0 - 0.1], [STEPS.z1 + 0.1, PRECINCT_Z1() - 0.3]] as const) {
    tbox([STEPS.x0 + 0.05, 0, z0], [STEPS.x0 + 0.3, 0.22, z1], stoneMat, 'bank_kerb', 'concrete');
    for (let z = z0 + 0.1; z < z1; z += 1.1) pbox('p', 'oily', C.stone, [STEPS.x0 + 0.1, 0.22, z - 0.07], [STEPS.x0 + 0.25, 0.62, z + 0.07]);
  }
  // The steps: five stone blocks, each from its tread to the top.
  for (let k = 0; k < STEPS.n; k++) tbox([stepX(k), STREET_Y, STEPS.z0], [stepX(k + 1), stepTop(k), STEPS.z1], stoneMat, `step_${k}`, 'concrete');
  // A worn iron hand rail up the middle of the steps' south side (a rat height landmark), its posts in the stone.
  {
    const hz = STEPS.z0 + 0.12;
    const pts: V3[] = [];
    for (let k = 0; k <= STEPS.n; k++) pts.push([stepX(k) + 0.15, (k < STEPS.n ? stepTop(k) : 0) + 0.85, hz]);
    pb.tube('enamel', 0x3a3e42, pts.map((p) => [p[0], p[1], p[2]] as V3), 0.018, undefined, 6, 24);
    for (const k of [0, 2, 4]) pcyl('p', 'enamel', 0x3a3e42, [stepX(k) + 0.15, stepTop(k), hz], [stepX(k) + 0.15, stepTop(k) + 0.85, hz], 0.016, 6);
  }

  // ---- The precinct: gravel over the whole hill top, the paving, the fences.
  tbox([STEPS_TOP_X, -0.3, PRECINCT_Z0()], [PRECINCT_X1(), 0, PRECINCT_Z1()], gravelMat, 'precinct_gravel', 'gravel');
  const pave = (x0: number, x1: number, z0: number, z1: number, tag: string): void => tbox([x0, 0, z0], [x1, PAVE, z1], stoneMat, tag, 'concrete');
  pave(SANDO.west[0], SANDO.west[1], SANDO.z0, SANDO.z1, 'sando_w');
  pave(SANDO.east[0], SANDO.east[1], SANDO.z0, SANDO.z1, 'sando_e');
  pave(PRIEST_PATH.x0, PRIEST_PATH.x1, PRIEST_PATH.z0, PRIEST_PATH.z1, 'priest_path');
  for (let k = 0; k < SLABS.n; k++) {
    const [x0, x1] = slabX(k);
    pave(x0, x1, TORII.z - SLABS.w / 2 + (k % 2 ? 0.02 : -0.01), TORII.z + SLABS.w / 2 + (k % 2 ? 0.01 : -0.02), `slab_${k}`);
  }
  // Kerb stones along the sando's edges (a darker line between the paving and the gravel).
  for (const [x0, x1] of [SANDO.west, SANDO.east] as const) {
    for (const z of [SANDO.z0 - 0.04, SANDO.z1]) pbox('p', 'oily', C.stoneDark, [x0, 0, z], [x1, 0.012, z + 0.04]);
  }
  // The south fence: a stone kerb and a bamboo grid fence on it (yotsume gaki), the cedar grove beyond.
  {
    const z = FENCE.zS;
    tbox([STEPS_TOP_X, 0, z - 0.12], [FENCE.xE, 0.22, z + 0.12], mossMat, 'fence_kerb_s', 'concrete');
    col([STEPS_TOP_X, 0.22, z - 0.06], [FENCE.xE, FENCE.h, z + 0.06], 'fence_s', 'wood');
    bambooFence(STEPS_TOP_X, FENCE.xE, z, 'x');
    // The north fence along the north strip (a board fence) and behind the hall.
    tbox([STEPS_TOP_X, 0, FENCE.zN - 0.05], [PRIEST_HOUSE.x0, FENCE.h, FENCE.zN + 0.05], darkWoodMat, 'fence_n', 'wood');
    for (let x = STEPS_TOP_X + 0.4; x < PRIEST_HOUSE.x0; x += 1.8) pbox('p', 'wood', 0x3a2a1e, [x - 0.04, 0, FENCE.zN - 0.1], [x + 0.04, FENCE.h + 0.08, FENCE.zN - 0.05]);
    tbox([PRIEST_HOUSE.x1, 0, FENCE.zN - 0.05], [FENCE.xE, FENCE.h, FENCE.zN + 0.05], darkWoodMat, 'fence_ne', 'wood');
    // The east fence behind the hall.
    tbox([FENCE.xE - 0.05, 0, PRECINCT_Z0()], [FENCE.xE + 0.05, FENCE.h, PRECINCT_Z1()], darkWoodMat, 'fence_e', 'wood');
  }

  function bambooFence(x0: number, x1: number, z: number, axis: 'x'): void {
    void axis;
    // Posts every 1.8 m, three horizontal poles, uprights every 0.3 m.
    for (let x = x0 + 0.2; x < x1; x += 1.8) pcyl('p', 'paint', C.bambooNode, [x, 0.22, z], [x, FENCE.h + 0.05, z], 0.03, 8);
    for (const y of [0.5, 0.85, 1.15]) pcyl('p', 'paint', C.bamboo, [x0, y, z + 0.035], [x1, y, z + 0.035], 0.016, 6);
    for (let x = x0 + 0.35; x < x1; x += 0.3) pcyl('p', 'paint', C.bamboo, [x, 0.22, z], [x, FENCE.h - 0.02, z], 0.014, 5);
    // Black twine at the crossings every other upright (the small detail).
    for (let x = x0 + 0.35; x < x1; x += 0.6) pbox('p', 'cloth', 0x1a1612, [x - 0.02, 0.83, z + 0.015], [x + 0.02, 0.87, z + 0.055]);
  }

  await ctx.slice?.();

  // ---- The gate torii over the sando (vermilion posts, black kasagi, its plaque).
  {
    const G = GATE;
    for (const z of [G.zS, G.zN]) {
      pcyl('p', 'paint', C.vermilion, [G.x, 0.4, z], [G.x, G.h - 0.3, z], G.r, 16, G.r * 0.9);
      pcyl('p', 'paint', C.black, [G.x, 0, z], [G.x, 0.4, z], G.r + 0.025, 16);
      cylCol([G.x, 0, z], [G.x, G.h - 0.3, z], G.r + 0.025, 'gate_post', 'wood');
    }
    const zc = (G.zS + G.zN) / 2;
    const span = G.zN - G.zS;
    pbox('p', 'paint', C.vermilion, [G.x - 0.09, 2.6, zc - span / 2 - 0.35], [G.x + 0.09, 2.78, zc + span / 2 + 0.35]);
    pbox('p', 'paint', C.vermilion, [G.x - 0.13, G.h - 0.3, zc - span / 2 - 0.55], [G.x + 0.13, G.h - 0.18, zc + span / 2 + 0.55]);
    pbox('p', 'paint', C.black, [G.x - 0.16, G.h - 0.18, zc - span / 2 - 0.62], [G.x + 0.16, G.h, zc + span / 2 + 0.62]);
    // Upturned ends of the kasagi.
    for (const s of [-1, 1]) pbox('p', 'paint', C.black, [G.x - 0.16, G.h - 0.16, zc + s * (span / 2 + 0.6) - 0.15], [G.x + 0.16, G.h + 0.04, zc + s * (span / 2 + 0.6) + 0.15], [s * 0.18, 0, 0]);
    // The plaque strut and the plaque (稲荷神社 on a wooden board when the DOM is there).
    pbox('p', 'paint', C.vermilion, [G.x - 0.06, 2.78, zc - 0.07], [G.x + 0.06, G.h - 0.3, zc + 0.07]);
    pbox('p', 'paint', 0x2a1e16, [G.x - 0.075, 2.82, zc - 0.21], [G.x - 0.06, 3.26, zc + 0.21]);
  }
  let plaque: SignBuild | null = null;
  if (hasDom) {
    await ensureSignageFonts();
    plaque = buildSign({ style: 'wood', lines: ['稲荷神社'], orientation: 'v', width: 0.36, height: 0.4, color: '#2a1e16', ground: '#3a2a1e', ink: '#d8b860', seed: 5101, ppm: 300 }, kit);
    plaque.group.position.set(GATE.x - 0.08, 3.04, (GATE.zS + GATE.zN) / 2);
    plaque.group.rotation.y = -HALF_PI;
    root.add(plaque.group);
    disposers.push(() => plaque?.dispose());
  }

  // ---- The fox statues on their plinths (stone, red bibs; the left one holds a key, the right a jewel).
  for (const [z, face, holds] of [[FOX.zLeft, 0, 'key'], [FOX.zRight, Math.PI, 'jewel']] as const) {
    const P = FOX.plinth;
    tbox([FOX.x - P / 2 - 0.06, 0, z - P / 2 - 0.06], [FOX.x + P / 2 + 0.06, 0.15, z + P / 2 + 0.06], mossMat, 'fox_plinth_base', 'concrete');
    tbox([FOX.x - P / 2, 0.15, z - P / 2], [FOX.x + P / 2, FOX.top, z + P / 2], stoneMat, 'fox_plinth', 'concrete', true);
    foxParts(FOX.x + 0.04, FOX.top, z, face, holds);
    col([FOX.x - 0.05, FOX.top, z - 0.14], [FOX.x + 0.17, FOX.top + 0.58, z + 0.14], 'fox', 'concrete');
    // Coins and a candle stub left on the plinth's foot (offerings).
  }

  /** A seated stone fox at (x, y, z) facing `face` (yaw: 0 faces +z). */
  function foxParts(x: number, y: number, z: number, face: number, holds: 'key' | 'jewel'): void {
    const S = 0xaaa69c;
    const M = 0x8e9682;
    pb.group({ at: [x, y, z], rot: [0, face, 0] }, () => {
      // Haunches, body (leaning up), chest, neck, head, snout, ears.
      pb.sphere('oily', S, 0.13, { at: [0, 0.12, -0.03], scale: [0.95, 0.85, 1.15] }, 14);
      pb.sphere('oily', S, 0.1, { at: [0, 0.28, 0.04], scale: [0.85, 1.5, 0.9], rot: [-0.25, 0, 0] }, 14);
      pb.cyl('oily', S, 0.05, 0.065, 0.12, { at: [0, 0.42, 0.075], rot: [-0.2, 0, 0] }, 12);
      pb.sphere('oily', S, 0.07, { at: [0, 0.5, 0.1], scale: [0.9, 0.85, 1.05] }, 14);
      pb.cyl('oily', S, 0.012, 0.04, 0.12, { at: [0, 0.485, 0.2], rot: [HALF_PI + 0.12, 0, 0] }, 10);
      for (const s of [-1, 1]) {
        pb.cyl('oily', S, 0.003, 0.028, 0.085, { at: [s * 0.04, 0.585, 0.085], rot: [-0.15, 0, s * 0.22] }, 8);
        // Front legs and paws.
        pb.cyl('oily', S, 0.022, 0.026, 0.24, { at: [s * 0.05, 0.12, 0.12] }, 8);
        pb.sphere('oily', S, 0.03, { at: [s * 0.05, 0.015, 0.14], scale: [1, 0.6, 1.3] }, 8);
        // Moss in the folds (the small detail).
        pb.sphere('oily', M, 0.03, { at: [s * 0.09, 0.05, -0.1], scale: [1, 0.5, 1.4] }, 8);
      }
      // The tail curling up behind (bushy, its tip lighter).
      pb.tube('oily', S, [[0, 0.06, -0.16], [0.03, 0.22, -0.24], [0.02, 0.42, -0.2], [0.0, 0.52, -0.13]], 0.045, undefined, 10, 20);
      pb.sphere('oily', 0xb8b4aa, 0.05, { at: [0.0, 0.53, -0.12] }, 10);
      // The red bib round the neck (a cloth cone, front half) and its tie.
      const bib = new THREE.CylinderGeometry(0.075, 0.12, 0.12, 14, 1, true, -HALF_PI, Math.PI);
      pb.add('cloth', 0xc8281e, bib, { at: [0, 0.36, 0.06], rot: [-0.25, 0, 0] });
      pb.torus('cloth', 0xa8201a, 0.06, 0.008, { at: [0, 0.415, 0.07], rot: [HALF_PI - 0.2, 0, 0] }, 5, 18);
      if (holds === 'key') {
        // A key in its mouth: a bar across the snout and a ring.
        pb.cyl('paint', 0xb89a50, 0.008, 0.008, 0.12, { at: [0, 0.47, 0.215], rot: [0, 0, HALF_PI] }, 6);
        pb.torus('paint', 0xb89a50, 0.022, 0.006, { at: [0.07, 0.47, 0.215], rot: [0, HALF_PI, 0] }, 5, 12);
      } else {
        // A jewel under its right paw.
        pb.sphere('oily', 0xc0bcb2, 0.035, { at: [0.06, 0.03, 0.2] }, 12);
      }
    });
  }

  // ---- The two stone lanterns of the forecourt (Kasuga lanterns; the firebox lit with a paper screen).
  const stoneLantern = (x: number, z: number, name: string): void => {
    const L = STONE_LANTERN;
    const s = C.stone;
    pb.cyl('oily', C.stoneDark, L.base / 2, L.base / 2 + 0.02, L.baseH, { at: [x, L.baseH / 2, z] }, 6);
    pb.cyl('oily', s, L.kiso / 2 - 0.06, L.kiso / 2, L.kisoTop - L.baseH, { at: [x, (L.baseH + L.kisoTop) / 2, z] }, 6);
    pb.cyl('oily', s, L.poleR * 0.9, L.poleR, L.platformY[0] - L.kisoTop, { at: [x, (L.kisoTop + L.platformY[0]) / 2, z] }, 12);
    pb.cyl('oily', s, L.platform / 2, L.platform / 2 - 0.08, L.platformY[1] - L.platformY[0], { at: [x, (L.platformY[0] + L.platformY[1]) / 2, z] }, 6);
    // The firebox: four posts round a paper screen (lit).
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      pb.box('oily', s, [0.05, L.boxTop - L.platformY[1], 0.05], { at: [x + Math.cos(a) * (L.box / 2), (L.platformY[1] + L.boxTop) / 2, z + Math.sin(a) * (L.box / 2)], rot: [0, -a, 0] });
    }
    pb.cyl('oily', s, L.roof / 2 - 0.25, L.roof / 2, 0.12, { at: [x, L.boxTop + 0.06, z] }, 6);
    pb.cyl('oily', s, 0.05, L.roof / 2 - 0.25, L.roofTop - L.boxTop - 0.12, { at: [x, (L.boxTop + 0.12 + L.roofTop) / 2, z] }, 6);
    pb.sphere('oily', s, 0.07, { at: [x, L.roofTop + 0.08, z], scale: [1, 1.2, 1] }, 10);
    pb.cyl('oily', s, 0.02, 0.05, 0.08, { at: [x, L.roofTop + 0.17, z] }, 8);
    const glowBox = new THREE.CylinderGeometry(L.box / 2 - 0.03, L.box / 2 - 0.03, L.boxTop - L.platformY[1] - 0.04, 6, 1);
    const g = mesh(glowBox, paperMat, [x, (L.platformY[1] + L.boxTop) / 2, z], { dynamic: true });
    g.name = name;
    g.userData['reflectCard'] = false;
    // Colliders: the base, the pole, the top (camera and sight).
    col([x - L.base / 2, 0, z - L.base / 2], [x + L.base / 2, L.kisoTop, z + L.base / 2], 'stone_lantern_base', 'concrete');
    cylCol([x, L.kisoTop, z], [x, L.platformY[0], z], L.poleR, 'stone_lantern_pole', 'concrete');
    col([x - L.platform / 2, L.platformY[0], z - L.platform / 2], [x + L.platform / 2, L.roofTop, z + L.platform / 2], 'stone_lantern_top', 'concrete');
    if (night) point([x, (L.platformY[1] + L.boxTop) / 2, z], LIGHTS.stoneLantern, `${name}_light`);
  };
  for (const l of STONE_LANTERNS) stoneLantern(l.x, l.z, `ish_${l.id}`);

  await ctx.slice?.();

  // ---- The torii tunnel: one torii built once, instanced along both sections (one draw a surface).
  const toriiGeos: Array<[PropMatId, THREE.BufferGeometry]> = [];
  {
    const t = new PartBuilder();
    const H = TORII;
    for (const z of [-H.half, H.half]) {
      t.cyl('paint', C.vermilion, H.postR * 0.92, H.postR, H.kasagiY - H.collarH, { at: [0, (H.collarH + H.kasagiY) / 2, z] }, 12);
      t.cyl('paint', C.black, H.collarR, H.collarR + 0.004, H.collarH, { at: [0, H.collarH / 2, z] }, 12);
    }
    t.box('paint', C.vermilion, [0.05, 0.06, 2 * H.half + 0.32], { at: [0, H.nuki, 0] });
    t.box('paint', C.vermilion, [0.045, H.kasagiY - H.nuki - 0.06, 0.07], { at: [0, (H.nuki + 0.03 + H.kasagiY) / 2, 0] });
    t.box('paint', C.vermilion, [0.12, 0.06, 2 * H.kasagiHalf - 0.12], { at: [0, H.kasagiY + 0.03, 0] });
    t.box('paint', C.black, [H.kasagiDepth, H.top - H.kasagiY - 0.06, 2 * H.kasagiHalf - 0.1], { at: [0, (H.kasagiY + 0.06 + H.top) / 2, 0] });
    for (const s of [-1, 1]) t.box('paint', C.black, [H.kasagiDepth, 0.06, 0.1], { at: [0, H.top - 0.02, s * (H.kasagiHalf - 0.04)], rot: [s * 0.3, 0, 0] });
    for (const [mat, geo] of t.build()) toriiGeos.push([mat, geo]);
  }
  const toriiAt: number[] = [];
  for (let k = 0; k < SECTION_1.n; k++) toriiAt.push(toriiX(1, k));
  for (let k = 0; k < SECTION_2.n; k++) toriiAt.push(toriiX(2, k));
  {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (const [mat, geo] of toriiGeos) {
      geosOwn.push(geo);
      const im = new THREE.InstancedMesh(geo, propKit.material(mat), toriiAt.length);
      toriiAt.forEach((x, i) => {
        // Each torii a hair off true (donated over the years): a tiny lean and twist.
        q.setFromEuler(new THREE.Euler(0, Math.sin(i * 12.9898) * 0.006, Math.sin(i * 78.233) * 0.004));
        m4.compose(new THREE.Vector3(x, 0, TORII.z), q, new THREE.Vector3(1, 1, 1));
        im.setMatrixAt(i, m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = castsShadow(mat) && shadowsOn;
      im.receiveShadow = true;
      im.name = `ish_torii_${mat}`;
      root.add(im);
    }
    // Colliders: every post (its collar's radius, so no rat walks between two posts 5 cm apart), the kasagi tops.
    for (const x of toriiAt) for (const z of [TORII_S, TORII_N]) cylCol([x, 0, z], [x, TORII.kasagiY, z], TORII.collarR, 'torii_post', 'wood');
    col([toriiX(1, 0) - TORII.kasagiDepth / 2, TORII.kasagiY + 0.06, TOPS_2.z0], [toriiX(1, SECTION_1.n - 1) + TORII.kasagiDepth / 2, TORII.top, TOPS_2.z1], 'torii_tops_1', 'wood');
    col([TOPS_2.x0, TORII.kasagiY + 0.06, TOPS_2.z0], [TOPS_2.x1, TORII.top, TOPS_2.z1], 'torii_tops_2', 'wood');
  }
  // The first section's torii bases: a black lacquered sill along each wall (route A's ledge on the south side).
  for (const [z0, z1, tag] of [[TORII_S - SILL.out, TORII_S + SILL.in, 'torii_base_s'], [TORII_N - SILL.in, TORII_N + SILL.out, 'torii_base_n']] as const) {
    pbox('p', 'paint', 0x2a1c16, [SILL.x0, 0, z0], [SILL.x1, SILL.top, z1]);
    col([SILL.x0, 0, z0], [SILL.x1, SILL.top, z1], tag, 'wood');
    // Its pegs between the posts.
    for (let x = SILL.x0 + 0.09; x < SILL.x1; x += 0.34) pbox('p', 'paint', 0x3a2a1e, [x - 0.012, SILL.top, (z0 + z1) / 2 - 0.012], [x + 0.012, SILL.top + 0.004, (z0 + z1) / 2 + 0.012]);
  }

  // ---- The wooden standing lantern in the tunnel's break (route A's climb).
  {
    const K = KENTO;
    tbox([K.base.x0, 0, K.base.z0], [K.base.x1, K.base.top, K.base.z1], stoneMat, 'kento_base', 'concrete');
    tbox([K.x0, K.base.top, K.z0], [K.x1, K.window[0], K.z1], hinokiMat, 'kento_body', 'wood', true);
    // The window storey: corner posts, a paper screen on each face (lit), the top block, the cap.
    for (const [x, z] of [[K.x0, K.z0], [K.x1, K.z0], [K.x0, K.z1], [K.x1, K.z1]] as const) pbox('p', 'wood', 0x6a5038, [x - (x === K.x0 ? 0 : 0.035), K.window[0], z - (z === K.z0 ? 0 : 0.035)], [x + (x === K.x0 ? 0.035 : 0), K.window[1], z + (z === K.z0 ? 0.035 : 0)]);
    const paper = new THREE.BoxGeometry(K.x1 - K.x0 - 0.03, K.window[1] - K.window[0], K.z1 - K.z0 - 0.03);
    const pm = mesh(paper, paperMat, [(K.x0 + K.x1) / 2, (K.window[0] + K.window[1]) / 2, (K.z0 + K.z1) / 2], { dynamic: true });
    pm.name = 'ish_kento_paper';
    pm.userData['reflectCard'] = false;
    // Thin muntins over the paper (west and east faces: the climb face keeps them flush).
    for (let y = K.window[0] + 0.1; y < K.window[1] - 0.04; y += 0.1) for (const x of [K.x0 - 0.002, K.x1 - 0.004]) pbox('p', 'wood', 0x5a4030, [x, y, K.z0 + 0.02], [x + 0.006, y + 0.012, K.z1 - 0.02]);
    tbox([K.x0, K.window[1], K.z0], [K.x1, K.top - 0.02, K.z1], hinokiMat, 'kento_head', null);
    tbox([K.x0 - 0.02, K.top - 0.02, K.z0 - 0.02], [K.x1 + 0.02, K.top, K.z1 + 0.02], darkWoodMat, 'kento_cap', null);
    col([K.x0, K.base.top, K.z0], [K.x1, K.top, K.z1], 'kento', 'wood');
    // An offering of a cup and a coin on its foot (east side).
    if (night) point([(K.x0 + K.x1) / 2, (K.window[0] + K.window[1]) / 2, (K.z0 + K.z1) / 2], LIGHTS.kento, 'ish_kento_light');
  }

  await ctx.slice?.();

  // ---- The festival lantern poles, the string and its lanterns; the shimenawa up to the eave.
  const lanterns: Array<{ x: number; y: number; z: number; s: number }> = [];
  for (const [px, pz] of [POLES.p1, POLES.p2]) {
    pcyl('p', 'paint', C.bamboo, [px, 0, pz], [px, POLE.top, pz], POLE.r, 12, POLE.r * 0.9);
    for (let y = 0.35; y < POLE.top - 0.1; y += 0.42) pcyl('p', 'paint', C.bambooNode, [px, y, pz], [px, y + 0.018, pz], POLE.r + 0.003, 12);
    pbox('p', 'wood', 0x5a4030, [px - POLE.cap / 2, POLE.top, pz - POLE.cap / 2], [px + POLE.cap / 2, CAP_TOP, pz + POLE.cap / 2]);
    cylCol([px, 0, pz], [px, POLE.top, pz], POLE.r, 'lantern_pole', 'wood');
    col([px - POLE.cap / 2, POLE.top, pz - POLE.cap / 2], [px + POLE.cap / 2, CAP_TOP, pz + POLE.cap / 2], 'pole_cap', 'wood');
    // Its foot in a stone block, a guy rope to the ground.
    pbox('p', 'oily', C.stoneDark, [px - 0.14, 0, pz - 0.14], [px + 0.14, PAVE, pz + 0.14]);
    col([px - 0.14, 0, pz - 0.14], [px + 0.14, PAVE, pz + 0.14], 'pole_pad', 'concrete');
    pcyl('p', 'cloth', 0x8a7a5a, [px, POLE.top - 0.3, pz + 0.02], [px, 0.02, pz + 1.0], 0.004, 4);
  }
  for (const line of SHRINE_BALANCE) {
    const pts = line.points as Vec3Tuple[];
    for (let i = 0; i + 1 < pts.length; i++) cylCol(pts[i] as V3, pts[i + 1] as V3, line.radius, line.id, line.surface);
    if (line.id === 'ema_rail') continue;
    if (line.id === 'lantern_string') {
      pb.tube('cloth', 0xb8a888, pts.map((p) => [p[0], p[1], p[2]] as V3), STRING.r, undefined, 6, 40);
      // Lanterns every so often under it on short cords (not under the poles' caps).
      const n = STRING.lanterns;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const x = POLES.p1[0] + 0.3 + (POLES.p2[0] - POLES.p1[0] - 0.6) * u;
        const a = pts[0] as Vec3Tuple;
        const b = pts[pts.length - 1] as Vec3Tuple;
        const f = (x - a[0]) / (b[0] - a[0]);
        const y = a[1] + (b[1] - a[1]) * f - STRING.sag * 4 * f * (1 - f) - STRING.r;
        pcyl('p', 'cloth', 0x2a2420, [x, y - 0.14, POLES.p1[1]], [x, y, POLES.p1[1]], 0.003, 4);
        lanterns.push({ x, y: y - 0.14 - 0.3, z: POLES.p1[1], s: 1.0 });
      }
    } else if (line.id === 'shimenawa') {
      // A thick straw rope (two twisted strands), paper shide and straw tassels hanging from it.
      pb.tube('cloth', 0xc8b478, pts.map((p) => [p[0], p[1], p[2]] as V3), SHIMENAWA.r, undefined, 8, 60);
      pb.tube('cloth', 0xa8945a, pts.map((p) => [p[0], p[1] + 0.006, p[2] + 0.012] as V3), SHIMENAWA.r * 0.55, undefined, 6, 60);
      for (let k = 1; k < 9; k++) {
        const i = (k / 9) * (pts.length - 1);
        const i0 = Math.floor(i);
        const f = i - i0;
        const a = pts[i0] as Vec3Tuple;
        const b = pts[Math.min(pts.length - 1, i0 + 1)] as Vec3Tuple;
        const p: V3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - SHIMENAWA.r, a[2] + (b[2] - a[2]) * f];
        if (k % 2) {
          // A zigzag paper shide (three steps of white paper).
          for (let j = 0; j < 4; j++) pbox('p', 'paper', 0xf2eee4, [p[0] - 0.035 + (j % 2) * 0.035, p[1] - 0.06 * (j + 1), p[2] - 0.002], [p[0] + (j % 2) * 0.035, p[1] - 0.06 * j, p[2] + 0.002]);
        } else pcyl('p', 'cloth', 0xb8a468, [p[0], p[1] - 0.16, p[2]], [p[0], p[1], p[2]], 0.012, 6, 0.004);
      }
    } else if (line.id === 'eaves_cable') {
      // The old cable off the eave, on into the fog toward the rooftops.
      const far: V3 = [EAVES_CABLE.far[0] - 0.1, EAVES_CABLE.far[1] + 1.2, EAVES_CABLE.far[2] + 2.6];
      pb.tube('rubber', 0x1a1c1e, [...pts.map((p) => [p[0], p[1], p[2]] as V3), far], EAVES_CABLE.r, undefined, 6, 30);
      // Its bracket on the eave and the insulator.
      pbox('p', 'metal', 0x6a6e72, [EAVES_CABLE.foot[0] - 0.05, EAVES_CABLE.foot[1] - 0.01, EAVES_CABLE.foot[2] - 0.03], [EAVES_CABLE.foot[0] + 0.05, EAVES_CABLE.foot[1] + 0.004, EAVES_CABLE.foot[2] + 0.03]);
    }
  }
  // The festival lanterns (one instanced draw), the hall's two big lanterns.
  const hallLanterns: Array<{ x: number; y: number; z: number; s: number }> = [
    { x: ROOF.edgeX + 0.75, y: 1.9, z: 3.4, s: 1.8 },
    { x: ROOF.edgeX + 0.75, y: 1.9, z: 6.6, s: 1.8 },
    // A small lantern hung on the ema rack's middle post (south side), lighting the plaques.
    { x: EMA.posts[1], y: 1.2, z: EMA.z - 0.1, s: 0.8 },
  ];
  {
    const prof: THREE.Vector2[] = [];
    const LH = 0.3;
    for (let k = 0; k <= 10; k++) prof.push(new THREE.Vector2(0.035 + 0.085 * Math.sin((Math.PI * k) / 10), (k / 10) * LH));
    const body = new THREE.LatheGeometry(prof, 14);
    const cap = new THREE.CylinderGeometry(0.045, 0.045, 0.025, 12);
    geosOwn.push(body, cap);
    const all = [...lanterns, ...hallLanterns];
    const bodies = new THREE.InstancedMesh(body, paperMat, all.length);
    const caps = new THREE.InstancedMesh(cap, propKit.material('paint'), all.length * 2);
    const m4 = new THREE.Matrix4();
    const s4 = new THREE.Matrix4();
    all.forEach((l, i) => {
      s4.makeScale(l.s, l.s, l.s);
      bodies.setMatrixAt(i, m4.makeTranslation(l.x, l.y, l.z).multiply(s4));
      caps.setMatrixAt(i * 2, m4.makeTranslation(l.x, l.y + 0.005 * l.s, l.z).multiply(s4));
      caps.setMatrixAt(i * 2 + 1, m4.makeTranslation(l.x, l.y + (LH - 0.005) * l.s, l.z).multiply(s4));
    });
    bodies.name = 'ish_lanterns';
    caps.name = 'ish_lantern_caps';
    bodies.castShadow = false;
    bodies.userData['reflectCard'] = false;
    root.add(bodies, caps);
    // The hall lanterns' hangers from the eave's underside.
    for (const l of hallLanterns.slice(0, 2)) pcyl('p', 'metal', 0x2a2a2a, [l.x, l.y + 0.3 * l.s, l.z], [l.x, roofY(l.x) - 0.16, l.z], 0.004, 4);
    // The ema lantern's bracket off its post.
    const el = hallLanterns[2];
    if (el) pbox('p', 'wood', 0x4a3626, [el.x - 0.01, el.y + 0.24, EMA.z - 0.1], [el.x + 0.01, el.y + 0.26, EMA.z - 0.03]);
    if (night) {
      point([(POLES.p1[0] + POLES.p2[0]) / 2, 1.95, POLES.p1[1]], LIGHTS.festival, 'ish_festival_light');
      point([EMA.posts[1], 1.55, EMA.z - 0.3], LIGHTS.ema, 'ish_ema_light');
      for (const [i, l] of hallLanterns.slice(0, 2).entries()) point([l.x, l.y + 0.25, l.z], LIGHTS.hall, `ish_hall_light_${i}`);
    }
  }

  await ctx.slice?.();

  // ---- The courtyard: the ema rack, the offering table, the rain chain's basin and chain.
  {
    const E = EMA;
    for (const x of E.posts) {
      tbox([x - 0.04, 0, E.z - 0.04], [x + 0.04, E.top - 2 * E.railR, E.z + 0.04], hinokiMat, 'ema_post', 'wood', true);
      pbox('p', 'oily', C.stoneDark, [x - 0.08, 0, E.z - 0.08], [x + 0.08, 0.08, E.z + 0.08]);
    }
    // The top rail (a squared beam: its balance line is the cylinder through its middle).
    tbox([E.x0, E.top - 2 * E.railR, E.z - E.railR], [E.x1, E.top - 0.005, E.z + E.railR], darkWoodMat, 'ema_rail_beam', null, true);
    // Two ropes between the posts with the plaques hanging on them (both faces), red and white strings.
    let n = 0;
    for (const y of E.ropes) {
      pcyl('p', 'cloth', 0xc8b888, [E.posts[0], y, E.z], [E.posts[2], y, E.z], 0.005, 4);
      for (let x = E.posts[0] + 0.08; x < E.posts[2] - 0.06; x += 0.085) {
        n++;
        if (Math.abs(x - E.posts[1]) < 0.07) continue;
        const side = n % 2 ? 1 : -1;
        const tilt = Math.sin(n * 3.7) * 0.12;
        const tint = 0xd8c8a4 - ((n * 37) % 5) * 0x050403;
        pbox('p', 'paint', tint, [x - 0.06, y - 0.14, E.z + side * 0.012 - 0.004], [x + 0.06, y - 0.03, E.z + side * 0.012 + 0.004], [0, 0, tilt]);
        // The pentagon's roof edge (a darker strip) and its string.
        pbox('p', 'paint', 0xb8a47c, [x - 0.06, y - 0.035, E.z + side * 0.012 - 0.005], [x + 0.06, y - 0.025, E.z + side * 0.012 + 0.005], [0, 0, tilt]);
        pbox('p', 'cloth', n % 3 ? 0xc82a20 : 0xf0ece0, [x - 0.003, y - 0.03, E.z + side * 0.006 - 0.002], [x + 0.003, y, E.z + side * 0.006 + 0.002]);
      }
    }
    col([E.posts[0] - 0.04, 0, E.z - 0.03], [E.posts[2] + 0.04, E.ropes[1], E.z + 0.03], 'ema_plaques', 'wood');
  }
  {
    const T = TABLE;
    // A low table (hinoki), a white cloth over its top hanging down the front and sides (no collider: the rat goes under it).
    tbox([T.x0, T.top - 0.04, T.z0], [T.x1, T.top - 0.006, T.z1], hinokiMat, 'table_top', null);
    for (const [x, z] of [[T.x0 + 0.05, T.z0 + 0.05], [T.x1 - 0.05, T.z0 + 0.05], [T.x0 + 0.05, T.z1 - 0.05], [T.x1 - 0.05, T.z1 - 0.05]] as const) {
      pbox('p', 'wood', 0x8a6a48, [x - 0.03, 0, z - 0.03], [x + 0.03, T.top - 0.04, z + 0.03]);
      col([x - 0.03, 0, z - 0.03], [x + 0.03, T.top - 0.04, z + 0.03], 'table_leg', 'wood');
    }
    pbox('p', 'cloth', 0xbab4a8, [T.x0 - 0.01, T.top - 0.006, T.z0 - 0.01], [T.x1 + 0.01, T.top, T.z1 + 0.01]);
    col([T.x0 - 0.01, T.top - 0.04, T.z0 - 0.01], [T.x1 + 0.01, T.top, T.z1 + 0.01], 'offering_cloth', 'cloth');
    // The drape: the south (sando) side and the west end hang to 6 cm off the gravel; a red band along the hem.
    pbox('p', 'cloth', 0xb4aea2, [T.x0 - 0.012, 0.06, T.z0 - 0.012], [T.x1 + 0.012, T.top, T.z0 - 0.006]);
    pbox('p', 'cloth', 0xb4aea2, [T.x0 - 0.012, 0.06, T.z0 - 0.012], [T.x0 - 0.006, T.top, T.z1 + 0.012]);
    pbox('p', 'cloth', 0xb82a20, [T.x0 - 0.014, 0.06, T.z0 - 0.014], [T.x1 + 0.014, 0.1, T.z0 - 0.01]);
    pbox('p', 'cloth', 0xb82a20, [T.x0 - 0.014, 0.06, T.z0 - 0.014], [T.x0 - 0.01, 0.1, T.z1 + 0.014]);
    // The offerings: two sanbo trays on their stands (inari sushi, rice), a pair of sake bottles, cups, a candle, coins,
    // and the Dobu-kai drop (a small paper packet) under the near tray's edge.
    const y = T.top;
    const sanbo = (x: number, z: number, food: 'inari' | 'rice'): void => {
      pb.box('wood', 0xd8c49c, [0.16, 0.06, 0.16], { at: [x, y + 0.03, z] });
      pb.box('wood', 0xe0cca4, [0.2, 0.012, 0.2], { at: [x, y + 0.066, z] });
      for (const [dx, dz] of [[-0.1, 0], [0.1, 0], [0, -0.1], [0, 0.1]] as const) pb.box('wood', 0xd8c49c, [dx ? 0.006 : 0.2, 0.025, dz ? 0.006 : 0.2], { at: [x + dx, y + 0.084, z + dz] });
      col([x - 0.1, y, z - 0.1], [x + 0.1, y + 0.096, z + 0.1], 'sanbo', 'wood');
      if (food === 'inari') {
        for (const [dx, dz, r] of [[-0.04, -0.03, 0.3], [0.035, -0.035, -0.2], [-0.03, 0.035, 0.9], [0.04, 0.04, 1.4], [0.0, 0.0, 2.0]] as const) pb.sphere('cloth', 0xc8883a, 0.034, { at: [x + dx, y + 0.096, z + dz], scale: [1.25, 0.7, 0.85], rot: [0, r, 0] }, 10);
      } else {
        pb.sphere('cloth', 0xf4f0e8, 0.06, { at: [x, y + 0.09, z], scale: [1, 0.75, 1] }, 12);
      }
    };
    sanbo(19.62, 6.33, 'inari');
    sanbo(20.02, 5.94, 'rice');
    for (const [dx, dz] of [[0, 0], [0.09, 0.03]] as const) {
      pb.lathe('plastic', 0xe2e0da, [[0.001, 0], [0.032, 0.002], [0.04, 0.05], [0.036, 0.11], [0.014, 0.15], [0.012, 0.175], [0.016, 0.18]], { at: [19.44 + dx, y, 6.42 + dz] }, 12);
    }
    col([19.4, y, 6.38], [19.57, y + 0.18, 6.49], 'sake_bottles', 'tile');
    for (const [x, z] of [[20.16, 5.84], [20.18, 5.93], [19.42, 6.22]] as const) pb.lathe('plastic', 0xf4f0e8, [[0.001, 0], [0.02, 0.0], [0.026, 0.02], [0.028, 0.022]], { at: [x, y, z] }, 10);
    // The Dobu-kai drop: a folded brown paper packet tied with string, half under the rice tray.
    pb.box('paper', 0x8a6a48, [0.09, 0.012, 0.06], { at: [20.12, y + 0.006, 5.97], rot: [0, 0.3, 0] });
    pb.box('cloth', 0x2a2a2a, [0.004, 0.014, 0.065], { at: [20.12, y + 0.007, 5.97], rot: [0, 0.3, 0] });
  }
  {
    const B = BASIN;
    // The basin: a square granite block, river pebbles heaped in its top, the chain's lowest cup sitting on them.
    tbox([B.x0, 0, B.z0], [B.x1, B.top - 0.02, B.z1], stoneMat, 'basin', 'concrete', true);
    col([B.x0, B.top - 0.02, B.z0], [B.x1, B.top, B.z1], 'basin_pebbles', 'concrete');
    for (let i = 0; i < 26; i++) {
      const u = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const v = (Math.sin(i * 78.233) * 12543.1234) % 1;
      const px = B.x0 + 0.05 + Math.abs(u) * (B.x1 - B.x0 - 0.1);
      const pz = B.z0 + 0.05 + Math.abs(v) * (B.z1 - B.z0 - 0.1);
      pb.sphere('oily', i % 3 ? 0xa8a8a2 : 0x8a8a84, 0.022 + (i % 4) * 0.004, { at: [px, B.top - 0.012, pz], scale: [1.2, 0.6, 1] }, 8);
    }
    // The chain: cups on a wire from the eave's edge down into the basin (copper gone brown and green).
    const cupN = Math.floor((CHAIN.top - B.top) / 0.085);
    for (let k = 0; k < cupN; k++) {
      const yk = B.top + 0.02 + k * 0.085;
      pb.lathe('enamel', k % 2 ? C.copper : 0x6a7a5a, [[0.006, 0], [0.014, 0.004], [0.024, 0.03], [0.03, 0.05], [0.028, 0.052]], { at: [CHAIN.x, yk, CHAIN.z] }, 10);
    }
    pcyl('p', 'enamel', 0x5a4a3a, [CHAIN.x, B.top, CHAIN.z], [CHAIN.x, CHAIN.top + 0.08, CHAIN.z], 0.004, 4);
    // Its bracket under the eave's edge.
    pbox('p', 'enamel', 0x4a3a2a, [CHAIN.x - 0.02, CHAIN.top + 0.02, CHAIN.z - 0.02], [ROOF.edgeX + 0.04, CHAIN.top + 0.05, CHAIN.z + 0.02]);
    cylCol([CHAIN.x, B.top, CHAIN.z], [CHAIN.x, CHAIN.top, CHAIN.z], CHAIN.r, 'rain_chain', 'metal');
  }

  await ctx.slice?.();

  // ---- The priest house: plaster walls, a timber frame, shoji along the veranda (lit), a sliding door ajar over the
  // tiled stoop, a kawara roof.
  {
    const H = PRIEST_HOUSE;
    tbox([H.x0, 0, H.z0], [H.x1, H.wall, H.z1], plasterMat, 'priest_house', 'wood', true);
    // Timber frame on the front: posts, a sill and a head beam.
    for (let x = H.x0; x <= H.x1 + 1e-6; x += (H.x1 - H.x0) / 4) pbox('p', 'wood', 0x5a4030, [x - 0.06, 0, H.z0 - 0.03], [x + 0.06, H.wall, H.z0 + 0.01]);
    pbox('p', 'wood', 0x5a4030, [H.x0, H.wall - 0.25, H.z0 - 0.03], [H.x1, H.wall - 0.12, H.z0 + 0.01]);
    // Shoji along the veranda (two panes per bay, a lattice over the lit paper).
    const s0 = ENGAWA.x0 + 0.08;
    const s1 = ENGAWA.x1 - 0.08;
    const sh = new THREE.PlaneGeometry(s1 - s0, 1.7 - 0.08);
    const sm = mesh(sh, shojiMat, [(s0 + s1) / 2, ENGAWA.top + 0.85, H.z0 - 0.005], { dynamic: true, rot: [0, Math.PI, 0] });
    sm.name = 'ish_shoji';
    sm.rotation.y = Math.PI;
    for (let x = s0; x <= s1 + 1e-6; x += 0.3) pbox('p', 'wood', 0x7a5a3a, [x - 0.012, ENGAWA.top + 0.04, H.z0 - 0.012], [x + 0.012, ENGAWA.top + 1.66, H.z0 - 0.004]);
    for (let y = ENGAWA.top + 0.25; y < ENGAWA.top + 1.66; y += 0.28) pbox('p', 'wood', 0x7a5a3a, [s0, y, H.z0 - 0.012], [s1, y + 0.018, H.z0 - 0.004]);
    // The veranda (engawa): a deck on short posts, a step stone.
    tbox([ENGAWA.x0, 0, ENGAWA.z0], [ENGAWA.x1, ENGAWA.top, ENGAWA.z1], hinokiMat, 'engawa', 'wood');
    tbox([18.6, 0, ENGAWA.z0 - 0.35], [19.2, 0.2, ENGAWA.z0 - 0.02], stoneMat, 'engawa_step', 'concrete');
    // The stoop (tiles) and the door: a glazed sliding door half open, the dark entrance hall behind.
    tbox([STOOP.x0, 0, STOOP.z0], [STOOP.x1, STOOP.top, STOOP.z1], tileMat, 'stoop', 'tile');
    for (let x = STOOP.x0 + 0.2; x < STOOP.x1; x += 0.2) pbox('p', 'paint', 0x5a5650, [x - 0.003, STOOP.top, STOOP.z0], [x + 0.003, STOOP.top + 0.001, STOOP.z1]);
    for (let z = STOOP.z0 + 0.2; z < STOOP.z1; z += 0.2) pbox('p', 'paint', 0x5a5650, [STOOP.x0, STOOP.top, z - 0.003], [STOOP.x1, STOOP.top + 0.001, z + 0.003]);
    pbox('p', 'glass', 0x2a3036, [16.45, 0.04, H.z0 - 0.04], [17.05, 1.9, H.z0 - 0.02]);
    pbox('p', 'wood', 0x5a4030, [16.42, 0.04, H.z0 - 0.05], [17.08, 0.1, H.z0 - 0.01]);
    pbox('p', 'wood', 0x5a4030, [16.42, 1.86, H.z0 - 0.05], [17.08, 1.92, H.z0 - 0.01]);
    pbox('p', 'paint', 0x14100c, [17.08, 0.04, H.z0 - 0.004], [17.5, 1.9, H.z0]);
    // A pair of geta on the stoop, an umbrella stand (the small detail).
    for (const dx of [0, 0.12]) pbox('p', 'wood', 0x9a7a52, [16.95 + dx, 0.02, 9.12], [17.05 + dx, 0.045, 9.32]);
    pcyl('p', 'enamel', 0x3a4a3a, [17.45, 0.02, 9.25], [17.45, 0.42, 9.25], 0.07, 12);
    // The roof: a kawara slab pitched both ways (gable along x), eaves 0.5 m out, the ridge.
    const rz = (H.z0 + H.z1) / 2;
    for (const s of [-1, 1]) {
      const z0 = s < 0 ? H.z0 - H.eaveOut : rz;
      const z1 = s < 0 ? rz : H.z1 + H.eaveOut;
      const ye = H.eaveY;
      const yr = H.ridgeY;
      const run = z1 - z0;
      const pitch = Math.atan2(yr - ye, run);
      const len = Math.hypot(yr - ye, run);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), s < 0 ? -pitch : pitch);
      const c: V3 = [(H.x0 + H.x1) / 2, (ye + yr) / 2 + 0.03, (z0 + z1) / 2];
      mesh(tiledBox(H.x1 - H.x0 + 1.0, 0.06, len, tileForMaterial(kawaraMat)), kawaraMat, c, { quat: q, cast: true });
      colliders.push({ shape: 'box', pos: c, half: [(H.x1 - H.x0 + 1.0) / 2, 0.03, len / 2], rot: [q.x, q.y, q.z, q.w], tag: 'priest_roof', surface: 'tile' });
    }
    pbox('p', 'paint', 0x4a4e54, [H.x0 - 0.5, H.ridgeY, rz - 0.1], [H.x1 + 0.5, H.ridgeY + 0.16, rz + 0.1]);
    // Round end tiles along the front eave, its gutter.
    for (let x = H.x0 - 0.45; x <= H.x1 + 0.45; x += 0.22) pcyl('p', 'paint', 0x5a6068, [x, H.eaveY + 0.02, H.z0 - H.eaveOut - 0.02], [x, H.eaveY + 0.02, H.z0 - H.eaveOut + 0.05], 0.045, 10);
    // The soffit's dark rafters under the front eave.
    for (let x = H.x0 - 0.4; x <= H.x1 + 0.4; x += 0.3) pbox('p', 'wood', 0x3a2a1e, [x - 0.025, H.eaveY - 0.05, H.z0 - H.eaveOut + 0.02], [x + 0.025, H.eaveY, H.z0]);
    if (night) point([18.8, 1.3, H.z0 - 0.9], LIGHTS.shoji, 'ish_shoji_light');
  }

  // ---- The main hall: the stone podium, the veranda and its rail, the hall's body, the front steps, the offertory box
  // and bell, the roof (the eaves band, the sweep up to the ridge, the ridge).
  {
    const K = KIDAN;
    tbox([K.x0, 0, K.z0], [K.x1, K.top, K.z1], mossMat, 'kidan', 'concrete');
    tbox([K.x0 - 0.02, K.top - 0.04, K.z0 - 0.02], [K.x1 + 0.02, K.top, K.z1 + 0.02], stoneMat, 'kidan_coping', null);
    const V = VERANDA;
    // The veranda: a hinoki deck on posts over the podium, the space under it dark (a solid box behind the posts).
    tbox([V.x0, V.top - 0.05, V.z0], [V.x1, V.top, V.z1], hinokiMat, 'veranda_deck', 'wood');
    tbox([V.x0 + 0.12, K.top, V.z0 + 0.12], [V.x1 - 0.12, V.top - 0.05, V.z1 - 0.12], blackMat, 'veranda_under', 'wood');
    for (let z = V.z0 + 0.05; z <= V.z1; z += (V.z1 - V.z0 - 0.1) / 6) pbox('p', 'paint', C.vermilion, [V.x0 + 0.02, K.top, z - 0.05], [V.x0 + 0.12, V.top - 0.05, z + 0.05]);
    // The rail (koran): vermilion posts and two rails along the front and the sides, open at the steps.
    const railRun = (a: V3, b: V3): void => {
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = Math.max(1, Math.round(len / 0.9));
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const p: V3 = [a[0] + (b[0] - a[0]) * f, V.top, a[2] + (b[2] - a[2]) * f];
        pbox('p', 'paint', C.vermilion, [p[0] - 0.03, V.top, p[2] - 0.03], [p[0] + 0.03, V.top + V.railH, p[2] + 0.03]);
      }
      for (const y of [V.top + 0.18, V.top + V.railH - 0.02]) pcyl('p', 'paint', C.vermilion, [a[0], y, a[2]], [b[0], y, b[2]], 0.022, 8);
      col([Math.min(a[0], b[0]) - 0.03, V.top, Math.min(a[2], b[2]) - 0.03], [Math.max(a[0], b[0]) + 0.03, V.top + V.railH, Math.max(a[2], b[2]) + 0.03], 'veranda_rail', 'wood');
    };
    railRun([V.x0 + 0.04, 0, V.z0 + 0.04], [V.x0 + 0.04, 0, HALL_STEPS.z0 - 0.05]);
    railRun([V.x0 + 0.04, 0, HALL_STEPS.z1 + 0.05], [V.x0 + 0.04, 0, V.z1 - 0.04]);
    railRun([V.x0 + 0.04, 0, V.z0 + 0.04], [V.x1 - 0.04, 0, V.z0 + 0.04]);
    railRun([V.x0 + 0.04, 0, V.z1 - 0.04], [V.x1 - 0.04, 0, V.z1 - 0.04]);
    // The front steps: two stone steps up the podium, three wooden ones up to the veranda.
    for (let k = 0; k < 2; k++) tbox([HALL_STEPS.x0 + k * 0.25, 0, HALL_STEPS.z0], [K.x0, (k + 1) * 0.2, HALL_STEPS.z1], stoneMat, `hall_step_${k}`, 'concrete');
    for (let k = 0; k < 3; k++) tbox([K.x0 + k * 0.2, K.top, HALL_STEPS.z0 + 0.05], [V.x0, K.top + (k + 1) * 0.183, HALL_STEPS.z1 - 0.05], hinokiMat, `hall_wood_step_${k}`, 'wood');
    // The hall's body: plaster panels between vermilion pillars, a lattice front with doors.
    const Hh = HALL;
    tbox([Hh.x0, V.top, Hh.z0], [Hh.x1, Hh.wallTop, Hh.z1], plasterMat, 'hall_body', 'wood', true);
    for (let z = Hh.z0; z <= Hh.z1 + 1e-6; z += (Hh.z1 - Hh.z0) / 4) pcyl('p', 'paint', C.vermilion, [Hh.x0 - 0.02, V.top, z], [Hh.x0 - 0.02, Hh.wallTop + 0.1, z], 0.1, 12);
    for (let x = Hh.x0; x <= Hh.x1 + 1e-6; x += (Hh.x1 - Hh.x0) / 4) for (const z of [Hh.z0, Hh.z1]) pcyl('p', 'paint', C.vermilion, [x, V.top, z], [x, Hh.wallTop + 0.1, z], 0.1, 12);
    // The front lattice doors (dark wood grid over the plaster) and the head beam.
    for (let z = Hh.z0 + 0.25; z < Hh.z1 - 0.2; z += 0.12) pbox('p', 'wood', 0x3a2a1e, [Hh.x0 - 0.035, V.top + 0.1, z - 0.012], [Hh.x0 - 0.01, Hh.wallTop - 0.4, z + 0.012]);
    for (let y = V.top + 0.12; y < Hh.wallTop - 0.4; y += 0.12) pbox('p', 'wood', 0x3a2a1e, [Hh.x0 - 0.035, y, Hh.z0 + 0.2], [Hh.x0 - 0.01, y + 0.02, Hh.z1 - 0.2]);
    pbox('p', 'paint', C.vermilion, [Hh.x0 - 0.06, Hh.wallTop - 0.4, Hh.z0 - 0.1], [Hh.x0 + 0.02, Hh.wallTop - 0.25, Hh.z1 + 0.1]);
    // The offertory box on the veranda at the front, the bell rope and the bell hanging from under the eave.
    pbox('p', 'wood', 0x6a4a30, [V.x0 + 0.15, V.top, 4.55], [V.x0 + 0.55, V.top + 0.42, 5.45]);
    for (let z = 4.6; z < 5.42; z += 0.05) pbox('p', 'wood', 0x3a2a1e, [V.x0 + 0.17, V.top + 0.42, z], [V.x0 + 0.53, V.top + 0.43, z + 0.02]);
    col([V.x0 + 0.15, V.top, 4.55], [V.x0 + 0.55, V.top + 0.43, 5.45], 'saisen_box', 'wood');
    const bellX = V.x0 + 0.85;
    psph('p', 'enamel', 0xb89a50, [bellX, 2.55, 5.0], 0.13, 14);
    pcyl('p', 'cloth', 0xd83a2a, [bellX, 1.2, 5.0], [bellX, 2.45, 5.0], 0.025, 8);
    pcyl('p', 'cloth', 0xf0ece0, [bellX + 0.03, 1.2, 5.0], [bellX + 0.03, 2.45, 5.0], 0.012, 6);
    pcyl('p', 'metal', 0x2a2a2a, [bellX, 2.68, 5.0], [bellX, roofY(bellX) - 0.16, 5.0], 0.006, 4);
    // The hall's front shimenawa (a short heavy rope with shide) between the two middle pillars.
    pb.tube('cloth', 0xc8b478, [[Hh.x0 - 0.15, 2.5, 3.6], [Hh.x0 - 0.18, 2.38, 5.0], [Hh.x0 - 0.15, 2.5, 6.4]], 0.05, undefined, 8, 24);
  }
  // The roof: the curved kawara surface (top), the dark soffit under it and the edges, round end tiles along both eaves,
  // the ridge and its ends, the gable boards; colliders: the eave band (the walkable eaves), the sweep, the ridge.
  {
    const R = ROOF;
    const xE = 2 * R.ridgeX - R.edgeX;
    // Sample x: the band in 4 steps, the sweep to the ridge in 20, then the east side mirrored.
    const west: number[] = [];
    for (let i = 0; i <= 4; i++) west.push(R.edgeX + (R.band * i) / 4);
    for (let i = 1; i <= 20; i++) west.push(R.edgeX + R.band + ((R.ridgeX - R.edgeX - R.band) * i) / 20);
    const all = [...west, ...west.slice(0, -1).reverse().map((x) => 2 * R.ridgeX - x)];
    const th = 0.16;
    const strip = (yOf: (x: number) => number, up: boolean, z0: number, z1: number): THREE.BufferGeometry => {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      let dist = 0;
      for (let i = 0; i < all.length; i++) {
        const x = all[i] as number;
        const y = yOf(x);
        if (i > 0) {
          const px = all[i - 1] as number;
          dist += Math.hypot(x - px, y - yOf(px));
        }
        pos.push(x, y, z0, x, y, z1);
        uv.push(dist, z0, dist, z1);
      }
      for (let i = 0; i + 1 < all.length; i++) {
        const a = i * 2;
        if (up) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const top = strip(roofY, true, R.z0, R.z1);
    const under = strip((x) => roofY(x) - th, false, R.z0, R.z1);
    mesh(top, kawaraMat, [0, 0, 0], { cast: true }).name = 'ish_hall_roof';
    mesh(under, darkWoodMat, [0, 0, 0]).name = 'ish_hall_soffit';
    // Gable ends (z0, z1) and the front and back eave faces.
    const ends: number[] = [];
    for (const [z, s] of [[R.z0, -1], [R.z1, 1]] as const) {
      for (let i = 0; i + 1 < all.length; i++) {
        const xa = all[i] as number;
        const xb = all[i + 1] as number;
        const a: V3 = [xa, roofY(xa), z];
        const b: V3 = [xb, roofY(xb), z];
        const c: V3 = [xb, roofY(xb) - th, z];
        const d: V3 = [xa, roofY(xa) - th, z];
        if (s < 0) ends.push(...a, ...b, ...c, ...a, ...c, ...d);
        else ends.push(...a, ...c, ...b, ...a, ...d, ...c);
      }
    }
    for (const [x, s] of [[R.edgeX, -1], [xE, 1]] as const) {
      const y = roofY(x);
      const a: V3 = [x, y, R.z0];
      const b: V3 = [x, y, R.z1];
      const c: V3 = [x, y - th, R.z1];
      const d: V3 = [x, y - th, R.z0];
      if (s < 0) ends.push(...a, ...b, ...c, ...a, ...c, ...d);
      else ends.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
    const endGeo = new THREE.BufferGeometry();
    endGeo.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3));
    endGeo.computeVertexNormals();
    endGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((ends.length / 3) * 2), 2));
    mesh(endGeo, darkWoodMat).name = 'ish_hall_roof_edges';
    // Round end tiles along both eaves.
    for (const x of [R.edgeX, xE]) {
      const sx = x < R.ridgeX ? -1 : 1;
      for (let z = R.z0 + 0.1; z <= R.z1 - 0.05; z += 0.22) pcyl('p', 'paint', 0x5a6068, [x + sx * 0.02, roofY(x) + 0.03, z], [x - sx * 0.06, roofY(x) + 0.03, z], 0.05, 10);
    }
    // The ridge: a stack of ridge tiles with a demon tile at each end.
    pbox('p', 'paint', 0x4a4e56, [R.ridgeX - 0.16, RIDGE_Y - 0.04, R.z0 - 0.1], [R.ridgeX + 0.16, RIDGE_Y + 0.22, R.z1 + 0.1]);
    pbox('p', 'paint', 0x5a5e66, [R.ridgeX - 0.1, RIDGE_Y + 0.22, R.z0 - 0.05], [R.ridgeX + 0.1, RIDGE_Y + 0.3, R.z1 + 0.05]);
    for (const z of [R.z0 - 0.12, R.z1 + 0.12]) pbox('p', 'paint', 0x3a3e46, [R.ridgeX - 0.2, RIDGE_Y - 0.1, z - 0.05], [R.ridgeX + 0.2, RIDGE_Y + 0.42, z + 0.05]);
    // The gable boards under the roof's ends (plaster in a timber frame) over the hall's side walls.
    for (const z of [HALL.z0 + 0.01, HALL.z1 - 0.01]) {
      const shape = new THREE.Shape();
      shape.moveTo(HALL.x0, HALL.wallTop);
      for (let x = HALL.x0; x <= HALL.x1 + 1e-6; x += (HALL.x1 - HALL.x0) / 16) shape.lineTo(x, Math.max(HALL.wallTop, roofY(x) - th - 0.02));
      shape.lineTo(HALL.x1, HALL.wallTop);
      const g = new THREE.ShapeGeometry(shape);
      const m = mesh(g, plasterMat, [0, 0, z]);
      (m.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      pbox('p', 'wood', 0x4a3626, [HALL.x0, HALL.wallTop, z - 0.03], [HALL.x1, HALL.wallTop + 0.08, z + 0.03]);
      pbox('p', 'wood', 0x4a3626, [R.ridgeX - 0.05, HALL.wallTop, z - 0.03], [R.ridgeX + 0.05, RIDGE_Y - 0.2, z + 0.03]);
    }
    // Colliders: the eave band (walkable, kawara: tile), then the sweep in chords up to the ridge on both sides.
    slopeCol(R.edgeX, R.edgeY, R.edgeX + R.band, roofY(R.edgeX + R.band), R.z0, R.z1, 0.12, 'roof_eaves', 'tile');
    slopeCol(xE - R.band, roofY(xE - R.band), xE, R.edgeY, R.z0, R.z1, 0.12, 'roof_eaves_back', 'tile');
    const chords = [R.edgeX + R.band, 22.6, 23.8, R.ridgeX];
    for (let i = 0; i + 1 < chords.length; i++) {
      const a = chords[i] as number;
      const b = chords[i + 1] as number;
      slopeCol(a, roofY(a), b, roofY(b), R.z0, R.z1, 0.2, 'roof_slope', 'tile');
      slopeCol(2 * R.ridgeX - b, roofY(b), 2 * R.ridgeX - a, roofY(a), R.z0, R.z1, 0.2, 'roof_slope', 'tile');
    }
    // The roof's mass over the hall (the camera and sight stop at it).
    col([HALL.x0, HALL.wallTop, HALL.z0], [HALL.x1, roofY(22.9) - 0.2, HALL.z1], 'hall_attic', 'wood');
  }

  await ctx.slice?.();

  // ---- The street lamp at the foot of the steps (sodium), the cedar grove round the precinct.
  {
    const lx = 1.75;
    const lz = 3.3;
    pcyl('s', 'enamel', 0x4a4e52, [lx, STREET_Y, lz], [lx, STREET_Y + 3.6, lz], 0.05, 10);
    // Its arm reaches out over the foot of the steps (north east).
    const hx = lx + 0.42;
    const hz = lz + 0.42;
    pcyl('s', 'enamel', 0x4a4e52, [lx, STREET_Y + 3.6, lz], [hx, STREET_Y + 3.75, hz], 0.03, 8);
    pbox('s', 'enamel', 0x3a3e42, [hx - 0.2, STREET_Y + 3.66, hz - 0.1], [hx + 0.2, STREET_Y + 3.76, hz + 0.1]);
    pbox('s', 'glow', 0xb07a3a, [hx - 0.15, STREET_Y + 3.64, hz - 0.07], [hx + 0.15, STREET_Y + 3.66, hz + 0.07]);
    cylCol([lx, STREET_Y, lz], [lx, STREET_Y + 3.6, lz], 0.05, 'street_lamp', 'metal');
    if (night) point([hx, STREET_Y + 3.45, hz], LIGHTS.street, 'ish_street_light');
  }
  // The hill round the precinct: dark soil and moss under the cedars beyond the fences (draw only: the fences keep the rat in).
  const soilMat = kit.surface({ color: 0x2a2c24, roughness: 0.95, metalness: 0 });
  tbox([STEPS.x0, -0.6, -16], [40, -0.02, FENCE.zS - 0.12], soilMat, 'hill_s', null);
  tbox([STEPS.x0, -0.6, FENCE.zN + 0.05], [40, -0.02, 26], soilMat, 'hill_n', null);
  tbox([FENCE.xE + 0.05, -0.6, FENCE.zS - 0.12], [40, -0.02, FENCE.zN + 0.05], soilMat, 'hill_e', null);
  tbox([STEPS.x0, STREET_Y, -16], [STEPS.x0 + 0.01, -0.6, PRECINCT_Z0()], mossMat, 'bank_far_s', null);
  tbox([STEPS.x0, STREET_Y, PRECINCT_Z1()], [STEPS.x0 + 0.01, -0.6, 26], mossMat, 'bank_far_n', null);
  const trees: Array<[number, number, number]> = [
    [5.0, -1.2, 0.36], [8.6, -1.8, 0.42], [12.4, -1.1, 0.34], [16.2, -2.0, 0.45], [20.0, -1.3, 0.38], [24.0, -1.8, 0.44], [28.0, -1.0, 0.36],
    [31.0, 1.8, 0.48], [31.5, 5.6, 0.42], [31.2, 8.9, 0.46],
    [6.0, 11.4, 0.4], [10.6, 11.0, 0.36], [14.4, 11.6, 0.44], [23.6, 11.2, 0.42], [27.4, 11.8, 0.38],
  ];
  // Cedars (sugi): a straight reddish trunk, a narrow crown of drooping tiers from about 5 m up (a fogged silhouette).
  for (const [i, [x, z, r]] of trees.entries()) {
    pcyl('p', 'paint', 0x4a3428, [x, -1.2, z], [x, 17, z], r, 10, r * 0.55);
    const h0 = 5.0 + (i % 3) * 0.8;
    for (let k = 0; k < 6; k++) {
      const y = h0 + k * 1.8;
      const rr = (2.0 - k * 0.3) * (0.85 + ((i * 7 + k * 3) % 5) * 0.06);
      const dx = Math.sin(i * 3.1 + k * 1.7) * 0.15;
      const dz = Math.cos(i * 2.3 + k * 1.3) * 0.15;
      pb.cyl('paint', k % 2 ? 0x1a2620 : 0x1e2c24, 0.05, rr, 2.2, { at: [x + dx, y, z + dz], rot: [0, i * 0.7 + k, 0] }, 9);
    }
  }

  // ---- Small things (the small detail rule): fallen leaves on the paving and by the kerbs, coins and candle stubs on
  // the plinths and the kento's foot, a fortune slip tied on the fence, a broom and a bucket by the priest house.
  const place: Placement[] = [];
  place.push({ id: 'bucket', pos: [19.2, 0, 8.75], yaw: 0.4 });
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  const leaves: Array<[number, number, number]> = [
    [4.3, PAVE, 4.45], [4.8, PAVE, 5.6], [5.9, PAVE, 4.4], [6.6, PAVE, 5.55], [7.2, PAVE, 4.5], [3.95, 0, 3.6], [4.0, 0, 6.5],
    [7.9, 0, 4.48], [8.6, 0, 5.52], [9.6, 0, 4.47], [10.3, 0, 5.5], [12.4, 0, 4.49], [13.8, 0, 5.53], [15.0, 0, 4.48],
    [16.1, PAVE, 4.42], [17.0, PAVE, 5.58], [18.3, PAVE, 4.5], [19.6, PAVE, 5.5], [20.4, PAVE, 4.45],
    [9.4, 0, 8.4], [11.2, 0, 7.2], [12.8, 0, 8.9], [14.6, 0, 7.0], [17.8, 0, 6.6], [19.0, 0, 7.9], [20.6, 0, 7.4], [16.6, 0, 3.2], [19.4, 0, 2.6], [21.2, 0, 2.2],
    [3.2, STREET_Y, 6.6], [1.4, STREET_Y, 3.9], [0.8, STREET_Y, 6.4],
    [16.45, STOOP.top, 9.05], [17.35, STOOP.top, 8.78], [16.95, 0, 8.42], [17.9, 0, 8.6],
  ];
  for (const [i, [x, y, z]] of leaves.entries()) sm('leaf_dry', x, y, z, i * 1.37);
  for (const [x, y, z] of [[FOX.x + 0.22, FOX.top, FOX.zLeft + 0.2], [FOX.x + 0.25, FOX.top, FOX.zRight - 0.18], [KENTO.base.x1 - 0.05, KENTO.base.top, KENTO.z1 + 0.04], [19.9, TABLE.top, 5.8], [4.6, PAVE, 5.3], [8.1, PAVE, 5.1], [17.4, PAVE, 4.9]] as const) sm('coin', x, y, z, x * 2.3);
  for (const [x, y, z] of [[FOX.x + 0.22, FOX.top, FOX.zLeft - 0.2], [FOX.x + 0.24, FOX.top, FOX.zRight + 0.2], [19.42, TABLE.top, 5.84]] as const) sm('candle_stub', x, y, z, 0.3);
  sm('matchbox', 19.47, TABLE.top, 6.08, 0.6);
  for (const [x, z] of [[5.6, 8.6], [13.3, 3.4], [18.0, 3.0], [3.4, 1.2]] as const) sm('paper_scrap', x, 0, z, x);
  sm('bottle_cap', 2.0, STREET_Y, 6.9, 0.4, 0xc8281f);
  sm('cigarette_butt', 1.1, STREET_Y, 5.8, 1.2);
  sm('cigarette_butt', 0.4, STREET_Y, 4.1, 2.2);
  const batch = new PropBatch(propKit, { origin: [-6, -4], cell: 40 });
  batch.placeAll([...place, ...smalls]);
  const batched = batch.build();
  root.add(batched.group);
  disposers.push(() => batched.dispose());
  colliders.push(...batched.colliders);
  // Decals: ema plaques fallen under the rack, spilled rice and sake by the table, the fox's wet paw prints on the sando.
  const decals = new DecalBatch(40, [-6, -4]);
  const dg = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y + 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    dg('decal_ema_plaques', 16.4, 0, 6.15, 0.4, 0.7),
    dg('decal_ema_plaques', 18.6, 0, 6.2, 2.1, 0.6),
    dg('decal_offering_rice', 19.2, 0, 6.7, 1.0, 0.6),
    dg('decal_sake_puddle', 20.5, PAVE, 5.5, 0.4, 0.5),
    dg('decal_grime_smudge', 6.0, PAVE, 5.0, 1.0, 0.8),
    dg('decal_grime_smudge', 16.8, PAVE, 4.8, 2.4, 0.8),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- The human navmesh floor: the precinct at y 0 (hidden; the solid colliders taller than a step are its obstacles).
  const navFloor = new THREE.Mesh(tiledBox(PRECINCT_X1() - STEPS_TOP_X - 0.2, 0.3, PRECINCT_Z1() - PRECINCT_Z0() - 0.8, 1), gravelMat);
  geosOwn.push(navFloor.geometry);
  navFloor.position.set((PRECINCT_X1() + STEPS_TOP_X) / 2, -0.15, (PRECINCT_Z0() + PRECINCT_Z1()) / 2);
  navFloor.userData['nav'] = 'floor';
  navFloor.visible = false;
  root.add(navFloor);

  // ---- Actors: the shrine priest sweeping the courtyard gravel (P4-014: both hands on the bamboo broom).
  const post = SHRINE_ANCHORS['priest_post'];
  const actors: ActorSpawn[] = [{ id: 'priest', archetype: 'priest', at: 'priest_post', route: [{ anchor: 'priest_post', wait: 9999, look: false, yaw: post?.yaw ?? -HALF_PI, work: 'sweep' }] }];

  // ---- Merge: the hand built statics by material, the parts by surface (one draw per surface per builder).
  const merged = mergeStaticMeshes(root, statics, 'inari_static');
  geosOwn.push(...merged.geos);
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [b, y, tag] of [[pb, 0, 'p'], [pbS, STREET_Y, 's']] as const) {
    if (b.parts.length === 0) continue;
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && tag !== 's' && mat !== 'glow';
      m.receiveShadow = true;
      m.name = `ish_${tag}_${mat}`;
      root.add(m);
    }
  }

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(SHRINE_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([-1.5, 5.5, -3.0], [14.0, 0.5, 5.0]),
    steps: pose([0.6, -0.95, 5.0], [6.0, 0.8, 5.0]),
    tunnel: pose([7.0, 0.35, 5.0], [12.0, 1.0, 5.0]),
    courtyard: pose([15.8, 0.5, 4.6], [20.5, 1.5, 7.0]),
    hall: pose([17.5, 0.6, 3.0], [22.5, 2.5, 5.5]),
  };

  return {
    id: ID,
    root,
    colliders,
    navSources: [navFloor],
    anchors,
    cameraPoses,
    // roof_eaves fires up the old cable (`linkAt`, P4-022: a climb and a cable, not a connector); a trip back from the rooftops
    // arrives on the eave. steps_bottom keeps its back alley link in regions.json only (the alley has no shrine link yet).
    links: [{ to: 'rooftops', via: 'roof_eaves' }],
    linkAt: { roof_eaves: 'eaves_cable_top' },
    climbables: SHRINE_CLIMBABLES,
    poles: SHRINE_POLES,
    balanceLines: SHRINE_BALANCE,
    squeezeGaps: SHRINE_SQUEEZE,
    hideSpots: SHRINE_HIDE_SPOTS,
    actors,
    catNav: shrineCatNav(),
    practicals,
    shadow: { center: new THREE.Vector3(14, 0, 5), halfSize: 10, follow: true },
    groundY: 0,
    ...(night ? { exposureBoost: SHRINE_LOOK.exposureBoost } : {}),
    look: SHRINE_LOOK.look,
    rim: { color: 0xb4bccb, scale: 0.85 },
    reverb: 'alley',
    // A warm lantern reflection environment (the default night env is the city's neon: cyan and magenta rims on the posts).
    env: 'lantern',
    debugCommand: (cmd) => {
      if (cmd === 'shrineSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      if (cmd !== 'shrineInfo') return undefined;
      return { id: ID, routes: ROUTES, torii: toriiAt.length, colliders: colliders.length, smalls: smalls.length };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of partGeos) g.dispose();
      for (const g of geosOwn) g.dispose();
      propKit.dispose();
    },
  };
}

// The precinct's bounds (functions so the build reads top down).
function PRECINCT_X1(): number {
  return FENCE.xE + 0.1;
}
function PRECINCT_Z0(): number {
  return 0;
}
function PRECINCT_Z1(): number {
  return 10.0;
}

export const inariShrine: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
