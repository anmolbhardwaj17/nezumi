import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { FoleySpot } from '../../../audio/foley';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionPhysicsApi, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { createPuddleSet, type PuddleSpot } from '../../../render/puddle';
import { lightMotionCalm } from '../../../render/lightMotion';
import { atmosphereClock } from '../../../render/atmosphere';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { DripEmitter } from '../../../render/drips';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { PropKit } from '../../prefabs/propKit';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { flipped, PartBuilder, type V3 } from '../../prefabs/parts';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import { buildKujoCageMesh } from '../../raid/kujoCage';
import { BOOT_SCALE, bootTrail } from '../../../systems/raid';
import { DrainStorm } from '../storm_drains/storm';
import { setStealthIntensity } from '../../../systems/lightSources';
import { buildDocks } from './docks';
import { RAT_VARIANTS } from '../../../actors/rat';
import { PRISONER_LOOKS } from '../../../actors/prisoner/prisonerLine';
import { HarborBackdrop } from './harborBackdrop';
import { SeaSpray, StormSky, slamsIn } from './stormFx';
import { BOAT, DOCK, DOCK_GUSTS, DOCK_HIDE_SPOTS, DOCK_STACKS, SEA_KILL } from './docksLayout';
import {
  BALE_HI,
  BALE_LO,
  BAND,
  BAND_E,
  BAND_N,
  DOCK_DOOR,
  FENCE,
  FILLS,
  FLOODS,
  FORK,
  HALF_PI,
  HARBOR_ANCHORS,
  harborBalance,
  HARBOR_HIDE_SPOTS,
  HARBOR_POLES,
  HEADWALL,
  LOAD_E,
  LOAD_N,
  LOAD_W,
  PALLET,
  RAIL,
  RISER,
  ROUTES,
  STAIR,
  STOCK,
  TROLLEY,
  WEST_DOOR,
  WH,
  YARD,
  type Stack,
} from './layout';
import { texAnisotropy } from '../../../render/textureQuality';
import { softenMap } from '../../../render/mapSoften';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { CRANE_DECALS, dressWarehouse, WAREHOUSE_DECALS, WAREHOUSE_SIGNS } from './dressing';

const ID = 'harbor';

/**
 * Kurohama Harbor (regions.json "harbor"): the warehouse and the yard at the facility gate (part 1, P6-021) and the docks in the typhoon
 * (part 2, P6-024, `docks.ts`). Numbers, anchors and routes in `layout.ts` and `docksLayout.ts`. Night and day, clear, rain and storm.
 *
 * Systems: the pallet stacks and tarped loads (solid, walkable tops), two strapping bands (balance lines), the floodlight rail (a walkable
 * steel top with a gap), the forklift's lift cylinder and the sprinkler riser (poles), the human floor (navmesh); on the docks the
 * container tops, the crane's ladder and cable, two mooring ropes, the typhoon's zones and shelters, the sea (a knock out), the boat.
 *
 * Look (P6-025): the typhoon night. Floodlights on poles and the boat's work lamp are the key, sodium on the docks and warm lamps in the shed;
 * the vertex bake and probes (`bakelight.mjs harbor --time night,day`), the washed out storm grade, a low torn sky (`stormFx.ts`), wet
 * concrete and deck with the lamps' reflection cards, shafts in the rain. An open region: the render system's rain falls outside, `rainRoof`
 * keeps it out of the warehouse and lets it fall on to the sea, and `DrainStorm` puts the storm's lightning in the skylights, the sky and the
 * lamps (`ownLightning`). Sound: `ambience.json`, the slam's schedule here, the gust's chains.
 */
export const HARBOR_LOOK = {
  ambient: 0.8,
  exposureBoost: 1.25,
  aoScale: 1.2,
  look: {
    envScale: 0.9,
    hemiGround: 0x3a4248,
    fogColor: 0x10161c,
    vignette: 0.4,
    fillReach: 2.4,
    wetness: 0.35,
    // The typhoon: a low slate sky over the rig's blue, the fog thinned so the dock's far lamps read the way on.
    weathers: { storm: { skyTop: 0x0a0d10, skyHorizon: 0x1c2327, fogColor: 0x171d21, fogScale: 0.5, wetness: 0.95, envScale: 1.1 }, rain: { wetness: 0.8, skyTop: 0x0c1116, skyHorizon: 0x262e34 }, clear: { skyTop: 0x0c1218, skyHorizon: 0x2c363e } },
    // P7-280: M42's day (audit: saturation 0.11, a near white floor). A cooler, bluer sky and fog, a little less exposure, the
    // key a little lower so the shed's frames get some direction (the day layer replaces the base numbers, never stacks).
    times: { day: { exposureScale: 0.88, skyTop: 0x7393b2, skyHorizon: 0xb2c4d4, fogColor: 0xa8b8c8, hemiGround: 0x50565c, keyElevationDeg: 48, vignette: 0.32 } },
  } satisfies RegionLook,
  /**
   * P7-280: the day's own numbers. The shed's floor was a pale tint under the open day hemisphere (a white floor): by day it is
   * a darker, slightly warm grey concrete; the render fills that stand in for the sky are warm white, not blue white.
   */
  day: { floorTint: 0x9e9a90, yardTint: 0xa4a6a4, fill: 0xf4e6d2, fillOut: 2.2, fillIn: 1.5 },
  /** P7-280: the route A tarps (`tex_tarp_black_wet`, linear mean 0.023) read as black holes at night: a softened map under a slate tint. */
  tarp: { tint: 0x424e58, soften: { mean: 0.023, strength: 0.5, min: 0.5, max: 1.4 } },
  /** Skylight panes: the night sky through wired glass, a dull white by day; the storm's flash lifts them. */
  sky: { color: 0x0c1420, night: 0x34506e, day: 0xc8d4dc, nightBase: 0.55, dayBase: 1.4 },
  /** The flash's gains (P5-030 method, render only): the shed's panes, the floods, the render fills, the sky dome (each held under 0.15 display luma). */
  flash: { sky: 7, door: 0.85, fill: 1.0, shedFill: 0.4, dome: 2.2 },
  /** The shed's render fills over their old strength (they carry the shed's warm walls where the bake has no target: the parts). */
  shedFill: 1.7,
  /** The bake's look at night (the day bake is AO only). */
  bake: { night: { bounceGain: 14, bouncePow: 1.3, aoPow: 1.6 } } as Partial<Record<string, BakeLookTweak>>,
  /**
   * P7-331: a flood's drawn share of its candela on the soaked night dock (rain or storm). dock_e's direct pool burned near
   * white on the wet dock floor at dock_edge; it draws weaker, its shaft, glare and card follow the drawn number, and the
   * stealth gem keeps the full candela (`setStealthIntensity` after the storm registers its lights). The bake is the clear
   * night's, so it is unchanged.
   */
  wetNightDrawn: { dock_e: 0.4 } as Partial<Record<string, number>>,
} as const;

/** P6-025: the bake's triangle budget per part (the 60 x 40 m shell stays coarse; `tessOf` in the build). */
export const HARBOR_BAKE_BUDGET = { floor: 1300, walls: 1100, ceiling: 120, props: 900 } as const;

/** P6-025: the lamps' shafts in the rain (render only, Medium and High). */
const HARBOR_VOLUME = { shape: 'cone', length: 4.6, radius: [0.14, 1.5], strength: 0.12, fade: [0.03, 0.25], noise: { scale: 1.1, scroll: [0.0, -0.3, 0.5], amount: 0.55 }, motes: 0 } satisfies Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>;
/** P6-025 glare (render only): the floods a rat height camera looks up into. */
const HARBOR_GLARE = { kind: 'point', strength: 0.32, spread: [0.7, 0.05], side: 0.25, clear: 0.4, size: 0.1, near: 6 } as const satisfies Omit<GlareSource, 'id' | 'at' | 'color'>;
/** Which floods draw a shaft and a glare, and mirror in the wet concrete (the outdoor ones). */
/** P6-026: the rats of M46's boat: Tetsu and two Dobu-kai. */
const BOAT_RATS = [RAT_VARIANTS.tetsu, PRISONER_LOOKS[4] ?? {}, PRISONER_LOOKS[5] ?? {}] as const;

const STORM_FLOODS = ['apron', 'crane', 'dock_e', 'boat', 'yard'] as const;
/** P6-025: the warm lamps of the shed against the blue storm through the door: the floods' colours inside (colour only: the gem reads the rest). */
const SHED_LAMP = 0xffd9ae;
/** Render only fills in the shed, warmer than the night outside. */
const SHED_FILL = 0xe8c49c;

/** Where a gust's chains and doors sound from: the rows, the west stack, the east wall. */
const GUST_RATTLE: ReadonlyArray<Vec3Tuple> = [[33.0, 2.0, 22.1], [17.0, 2.4, 22.0], [53.4, 2.2, 23.0], [46.0, 1.4, 19.5]];

const DRIPS: DripEmitter[] = [
  { id: 'harbor_door_lintel', pos: [(DOCK_DOOR.x0 + DOCK_DOOR.x1) / 2, DOCK_DOOR.h, WH.z1 + 0.3], height: DOCK_DOOR.h, rate: 9, weather: 'wet', heavy: 1.6, lanes: 3, spread: 1.5 },
  { id: 'harbor_leak_a', pos: [16.4, WH.H - 0.02, 11.2], height: WH.H - 0.02, rate: 1.6, weather: 'wet', heavy: 1.8, lanes: 2, spread: 0.3 },
  { id: 'harbor_leak_b', pos: [24.4, WH.H - 0.02, 15.4], height: WH.H - 0.02, rate: 1.4, weather: 'wet', heavy: 1.8, lanes: 2, spread: 0.4 },
];

/** P6-025 bake fills (bake only: no gem, no probes, no GPU cost): the lamps' bounce on the shed's sheet, the eaves and the container walls. */
const BAKE_FILLS: ReadonlyArray<readonly [V3, BakeFill]> = [
  [[12, 4.2, 4.0], { color: SHED_LAMP, intensity: 3.2, distance: 8, decay: 1.4 }],
  [[24, 4.2, 4.0], { color: SHED_LAMP, intensity: 3.2, distance: 8, decay: 1.4 }],
  [[12, 4.2, 15.0], { color: SHED_LAMP, intensity: 3.2, distance: 8, decay: 1.4 }],
  [[24, 4.2, 15.0], { color: SHED_LAMP, intensity: 3.2, distance: 8, decay: 1.4 }],
  [[18, 1.2, 10.0], { color: SHED_LAMP, intensity: 2.4, distance: 9, decay: 1.4 }],
  // The apron under the door's sodium, the lee of the rows, the crane's flood on row 1's north face, the east flood on the ballast.
  [[26.5, 2.2, 21.2], { color: 0xffb060, intensity: 4.2, distance: 8, decay: 1.4 }],
  [[33.0, 1.6, 22.6], { color: 0xc8d8e4, intensity: 3.0, distance: 7, decay: 1.4 }],
  [[44.5, 1.6, 23.2], { color: 0xffb060, intensity: 3.6, distance: 8, decay: 1.4 }],
];

/** Colours (vertex tints). */
const C = { yellow: 0xc89a1c, black: 0x24282a, steel: 0x6c747a, darkSteel: 0x3e454a, red: 0x8a2a20, strap: 0xc4bca0, frame: 0x59626a, trolley: 0x7c848a } as const;

const SKYLIGHTS: ReadonlyArray<readonly [number, number]> = [[10.5, 13.5], [17.0, 20.0], [23.5, 26.5]];
/** Puddles on the floor under the roof's leaks and across the yard (they stand in every weather: a leaky shed by the sea). */
const PUDDLES: PuddleSpot[] = [
  { x: 16.4, z: 11.2, rx: 0.9, rz: 0.5, seed: 1.7, yaw: 0.3 },
  { x: 21.6, z: 9.8, rx: 0.6, rz: 0.38, seed: 3.4 },
  { x: 24.4, z: 15.4, rx: 1.1, rz: 0.55, seed: 5.1, yaw: -0.2 },
  { x: 10.2, z: 11.6, rx: 0.5, rz: 0.3, seed: 6.6, yaw: 0.8 },
  { x: 18.4, z: 4.4, rx: 0.7, rz: 0.36, seed: 7.9 },
  { x: 3.4, z: 8.0, rx: 0.8, rz: 0.46, seed: 2.2, yaw: 0.5 },
  { x: 4.6, z: 11.4, rx: 0.6, rz: 0.34, seed: 8.3 },
  { x: 24.0, z: 20.4, rx: 1.0, rz: 0.5, seed: 9.2, yaw: 0.2 },
];

const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** The plank bands of `tex_wooden_pallet` (v from the bottom): the art has dark gaps between them, a board samples one plank. */
const PLANKS: ReadonlyArray<readonly [number, number]> = [[0.1, 0.205], [0.29, 0.41], [0.45, 0.56], [0.6, 0.705]];

/** One merged mesh of boards: each a box whose faces sample one plank of the art. */
class BoardSet {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  add(min: V3, max: V3, seed: number): void {
    const band = PLANKS[Math.floor(hash(seed) * PLANKS.length)] as readonly [number, number];
    const u0 = hash(seed + 3.1);
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const len = Math.max(x1 - x0, z1 - z0);
    const face = (a: V3, b: V3, c: V3, d: V3, n: V3): void => {
      const base = this.pos.length / 3;
      for (const [i, p] of [a, b, c, d].entries()) {
        this.pos.push(...p);
        this.nor.push(...n);
        this.uv.push(u0 + (i === 1 || i === 2 ? len * 0.9 : 0), i < 2 ? band[0] : band[1]);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const alongX = x1 - x0 >= z1 - z0;
    // Faces wound for outward normals; the long way of each face runs along the board.
    face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    if (!alongX) {
      this.pos.splice(-12);
      this.nor.splice(-12);
      this.uv.splice(-8);
      this.idx.splice(-6);
      face([x0, y1, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [0, 1, 0]);
    }
    face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
    face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** Pallets stacked `n` high on a footprint, each a little out of true; boards run along the long side. */
function stackPallets(b: BoardSet, s: Pick<Stack, 'x0' | 'x1' | 'z0' | 'z1'>, y0: number, n: number, seed: number): void {
  const h = PALLET.h;
  const w = s.x1 - s.x0;
  const d = s.z1 - s.z0;
  for (let i = 0; i < n; i++) {
    const sd = seed + i * 7.3;
    const ox = (hash(sd) - 0.5) * 0.03;
    const oz = (hash(sd + 1) - 0.5) * 0.03;
    const y = y0 + i * h;
    const x0 = s.x0 + 0.015 + ox;
    const z0 = s.z0 + 0.015 + oz;
    const W = w - 0.03;
    const D = d - 0.03;
    const along = W >= D;
    const L = along ? W : D;
    const A = along ? D : W;
    const put = (u0: number, u1: number, v0: number, v1: number, y0b: number, y1b: number, k: number): void => {
      if (along) b.add([x0 + u0, y0b, z0 + v0], [x0 + u1, y1b, z0 + v1], sd + k);
      else b.add([x0 + v0, y0b, z0 + u0], [x0 + v1, y1b, z0 + u1], sd + k);
    };
    // Five deck boards, three stringers across them, three bottom boards.
    for (let k = 0; k < 5; k++) {
      const c = (A * (k + 0.5)) / 5;
      put(0, L, c - 0.075, c + 0.075, y + h - 0.02, y + h, k);
    }
    for (let k = 0; k < 3; k++) {
      const c = (L * (0.5 + k * 4)) / 9 + (k === 2 ? 0.02 : 0);
      if (along) b.add([x0 + c - 0.05, y + 0.016, z0], [x0 + c + 0.05, y + h - 0.02, z0 + A], sd + 20 + k);
      else b.add([x0, y + 0.016, z0 + c - 0.05], [x0 + A, y + h - 0.02, z0 + c + 0.05], sd + 20 + k);
    }
    for (let k = 0; k < 3; k++) {
      const c = (A * (k + 0.5)) / 3;
      put(0, L, c - 0.06, c + 0.06, y, y + 0.016, 30 + k);
    }
  }
}

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  const pb = new PartBuilder();
  /** Rail, floods, trusses and everything else up high: `build()` darkens what sits near a builder's y 0. */
  const HIGH_Y = 2.6;
  const pbHigh = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  const navSources: THREE.Mesh[] = [];
  const disposers: Array<() => void> = [];
  const day = variant.time === 'day';
  const rainy = variant.weather === 'rain' || variant.weather === 'storm';
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;
  const { x0: X0, x1: X1, z0: Z0, z1: Z1, H, T, plinth } = WH;

  // ---- Materials (the art of B-ch5-typhoon where a surface is its subject).
  // P6-025: the shed's floor stays nearly dry in the storm: only the leaks' puddles shine (a wet floor drew the rail floods as long pale bars).
  const dockFloor = kit.surface({ texture: 'tex_loading_dock_concrete', wet: { dryRoughness: 0.6, wetRoughness: 0.52, darken: 0.97, envBoost: 0.3, cover: 0.3 }, tint: day ? HARBOR_LOOK.day.floorTint : 0xd8dcd8 });
  // The importer's seamless blend doubles the concrete's stains: a 2.4 m repeat shows it as a grid of oil marks, 1.1 m keeps them grit.
  dockFloor.userData['tileMeters'] = 1.1;
  // P7-331: a little less mirror in the rain (patches 0.25, were 0.21): the lamps' streaks on the dock and the yard burned near white.
  const yardFloor = kit.surface({ texture: 'tex_loading_dock_concrete', wet: { dryRoughness: rainy ? 0.36 : 0.6, wetRoughness: 0.28, darken: 0.85, envBoost: 0.9, cover: 0.7 }, tint: day ? HARBOR_LOOK.day.yardTint : 0xc0c6c8 });
  yardFloor.userData['tileMeters'] = 1.1;
  const palletMat = kit.surface({ texture: 'tex_wooden_pallet', wet: false, tint: 0xe8dcc8 });
  const tarpMat = softenMap(kit.surface({ texture: 'tex_tarp_black_wet', wet: false, tint: HARBOR_LOOK.tarp.tint }), HARBOR_LOOK.tarp.soften);
  const sheet = kit.surface({ texture: 'tex_corrugated_metal', wet: false, tint: 0xd0c8ba });
  // Less metal than the table: the interior env leaves bare steel near black where no lamp reaches.
  sheet.metalness = 0.15;
  sheet.roughness = 0.7;
  const plinthMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0x9aa09e });
  const roofMat = kit.surface({ color: 0x3e464c, roughness: 0.8 });
  const containerMats = [0xa8523e, 0x4e7288, 0x5e8c7a].map((tint) => {
    const m = kit.surface({ texture: 'tex_container_steel', wet: false, tint });
    m.metalness = 0.15;
    m.roughness = 0.6;
    return m;
  });
  const skyPane = kit.track(new THREE.MeshStandardMaterial({ color: HARBOR_LOOK.sky.color, emissive: day ? HARBOR_LOOK.sky.day : HARBOR_LOOK.sky.night, emissiveIntensity: day ? HARBOR_LOOK.sky.dayBase : HARBOR_LOOK.sky.nightBase, roughness: 0.3, metalness: 0.1 }));
  const lensMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8eef0, emissive: 0xf0f4f8, emissiveIntensity: 2.2, roughness: 0.3 }));
  practicals.push({ material: lensMat, emissiveBase: 2.2, minOn: 1 });
  const fenceAlpha = makeFenceAlpha();
  const fenceMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xaeb6bc, alphaMap: fenceAlpha, roughness: 0.45, metalness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  fenceMat.userData['noOccluderDither'] = true;
  fenceMat.userData['reflectCard'] = false;

  // ---- Helpers.
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], cast = false): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.castShadow = cast && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    statics.push(m);
    return m;
  };
  const box = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o: { cast?: boolean; nav?: boolean } = {}): THREE.Mesh => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const m = mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], o.cast ?? false);
    m.name = tag;
    if (o.nav) {
      m.userData['nav'] = 'floor';
      navSources.push(m);
    }
    return m;
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const pbox = (mat: PropMatId, color: number, min: V3, max: V3, rot?: V3, high = false): void => {
    (high ? pbHigh : pb).box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2 - (high ? HIGH_Y : 0), (min[2] + max[2]) / 2], ...(rot ? { rot } : {}) });
  };
  const pcyl = (mat: PropMatId, color: number, a: V3, c: V3, r: number, seg = 10, high = false): void => {
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    (high ? pbHigh : pb).cyl(mat, color, r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - (high ? HIGH_Y : 0), (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };
  /** A wall along x (thin in z) or along z, from y0 to y1, with openings [a, b, y0, y1]; every piece has its collider. */
  type Hole = readonly [number, number, number, number];
  const wall = (axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number, y0: number, y1: number, mat: THREE.Material, tag: string, holes: readonly Hole[] = []): void => {
    const ys = [...new Set([y0, y1, ...holes.flatMap((h) => [h[2], h[3]]).filter((y) => y > y0 && y < y1)])].sort((p, q) => p - q);
    for (let i = 0; i + 1 < ys.length; i++) {
      const b0 = ys[i] as number;
      const b1 = ys[i + 1] as number;
      const mid = (b0 + b1) / 2;
      const gaps = holes.filter((h) => h[2] < mid && h[3] > mid).sort((p, q) => p[0] - q[0]);
      let u = a0;
      const piece = (u0: number, u1: number): void => {
        if (u1 - u0 < 1e-4) return;
        box(axis === 'x' ? [u0, b0, t0] : [t0, b0, u0], axis === 'x' ? [u1, b1, t1] : [t1, b1, u1], mat, tag, 'metal');
      };
      for (const h of gaps) {
        piece(u, h[0]);
        u = Math.max(u, h[1]);
      }
      piece(u, a1);
    }
  };

  // ---- Floors. The yard and the dock (outdoors), the warehouse, the strip behind the fence. They meet under the walls.
  box([X0, -0.2, Z0], [X1, 0, Z1], dockFloor, 'floor_wh', 'concrete', { nav: true });
  box([0, -0.2, Z0], [X0, 0, Z1], yardFloor, 'floor_yard', 'concrete', { nav: true });
  box([-3, DOCK.faceY, Z1], [62, 0, DOCK.lip], yardFloor, 'floor_dock', 'concrete', { nav: true, cast: true });
  box([30.15, -0.2, Z0 + 4], [62, 0, Z1], yardFloor, 'floor_east', 'concrete');
  // Painted floor lines: the forklift's lane and the bay marks (yellow, worn), and the door's hazard stripe.
  for (const [a, b] of [[[9.0, 12.0], [29.4, 12.1]], [[9.0, 8.0], [29.4, 8.1]], [[9.0, 8.0], [9.1, 12.1]]] as const) pbox('paint', 0x9a8428, [a[0], 0.001, a[1]], [b[0], 0.0024, b[1]]);
  for (let i = 0; i < 7; i++) pbox('paint', i % 2 ? C.black : 0xb89a24, [DOCK_DOOR.x0 + i * 0.4, 0.001, Z1 - 0.32], [DOCK_DOOR.x0 + (i + 1) * 0.4, 0.0026, Z1 - 0.08]);

  // ---- The shed: a concrete plinth, corrugated sheet over it, steel portal frames, the roof deck, the skylights.
  const dockHole: Hole = [DOCK_DOOR.x0, DOCK_DOOR.x1, -0.02, DOCK_DOOR.h];
  const westHole: Hole = [WEST_DOOR.z0, WEST_DOOR.z1, -0.02, WEST_DOOR.h];
  wall('x', X0 - T, X1 + T, Z0 - T, Z0, -0.02, plinth, plinthMat, 'wall_s');
  wall('x', X0 - T, X1 + T, Z0 - T, Z0, plinth, H, sheet, 'wall_s');
  wall('x', X0 - T, X1 + T, Z1, Z1 + T, -0.02, plinth, plinthMat, 'wall_n', [dockHole]);
  wall('x', X0 - T, X1 + T, Z1, Z1 + T, plinth, H, sheet, 'wall_n', [dockHole]);
  wall('z', Z0, Z1, X0 - T, X0, -0.02, plinth, plinthMat, 'wall_w', [westHole]);
  wall('z', Z0, Z1, X0 - T, X0, plinth, H, sheet, 'wall_w', [westHole]);
  wall('z', Z0, Z1, X1, X1 + T, -0.02, plinth, plinthMat, 'wall_e');
  wall('z', Z0, Z1, X1, X1 + T, plinth, H, sheet, 'wall_e');
  box([X0 - T, H, Z0 - T], [X1 + T, H + 0.15, Z1 + T], roofMat, 'roof', 'metal', { cast: true });
  for (const x of [X0 + 0.1, 12, 18, 24, X1 - 0.1]) {
    for (const [z0, z1] of [[Z0, Z0 + 0.22], [Z1 - 0.22, Z1]] as const) {
      pbox('paint', C.frame, [x - 0.1, 0, z0], [x + 0.1, H, z1]);
      pbox('paint', 0x4a5258, [x - 0.03, 0, z0 + 0.03], [x + 0.03, H, z1 - 0.03]);
      pbox('concrete', 0x8a8e88, [x - 0.16, 0, z0 - 0.02], [x + 0.16, 0.18, z1 + 0.02]);
    }
    // The portal's rafter and a bottom chord with its web, in the dark over the floods.
    pbox('paint', C.frame, [x - 0.08, H - 0.2, Z0], [x + 0.08, H, Z1], undefined, true);
    pbox('paint', C.frame, [x - 0.05, H - 1.05, Z0], [x + 0.05, H - 0.95, Z1], undefined, true);
    for (let z = Z0 + 1; z < Z1; z += 2) pcyl('paint', 0x4e565c, [x, H - 1.0, z], [x, H - 0.18, z + 1], 0.02, 6, true);
  }
  for (const [x0, x1] of SKYLIGHTS) {
    for (const [z0, z1] of [[5.0, 7.5], [12.0, 14.5]] as const) {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      g.rotateX(HALF_PI);
      const m = mesh(g, skyPane, [(x0 + x1) / 2, H - 0.004, (z0 + z1) / 2]);
      m.userData['reflectCard'] = false;
      m.name = 'harbor_skylight';
      pbox('metal', 0x5a646a, [x0 - 0.06, H - 0.1, z0 - 0.06], [x1 + 0.06, H, z0], undefined, true);
      pbox('metal', 0x5a646a, [x0 - 0.06, H - 0.1, z1], [x1 + 0.06, H, z1 + 0.06], undefined, true);
      pbox('metal', 0x5a646a, [x0 - 0.06, H - 0.1, z0], [x0, H, z1], undefined, true);
      pbox('metal', 0x5a646a, [x1, H - 0.1, z0], [x1 + 0.06, H, z1], undefined, true);
    }
  }

  // ---- The doors. West: a steel frame, a sliding leaf pushed back along the outside. North: the roll door up in its box, chains, guides.
  for (const z of [WEST_DOOR.z0 - 0.07, WEST_DOOR.z1]) pbox('paint', C.frame, [X0 - T - 0.04, 0, z], [X0 + 0.04, WEST_DOOR.h, z + 0.07]);
  pbox('paint', C.frame, [X0 - T - 0.04, WEST_DOOR.h, WEST_DOOR.z0 - 0.07], [X0 + 0.04, WEST_DOOR.h + 0.08, WEST_DOOR.z1 + 0.07], undefined, true);
  box([X0 - T - 0.09, 0.03, WEST_DOOR.z1 + 0.04], [X0 - T - 0.04, WEST_DOOR.h, WEST_DOOR.z1 + 2.05], sheet, 'west_leaf', null);
  pbox('metal', 0x5a646a, [X0 - T - 0.12, WEST_DOOR.h + 0.02, WEST_DOOR.z0], [X0 - T - 0.05, WEST_DOOR.h + 0.08, WEST_DOOR.z1 + 2.2], undefined, true);
  for (const x of [DOCK_DOOR.x0 - 0.08, DOCK_DOOR.x1]) pbox('paint', C.frame, [x, 0, Z1 - 0.06], [x + 0.08, DOCK_DOOR.h, Z1 + T + 0.06]);
  pbox('paint', C.darkSteel, [DOCK_DOOR.x0 - 0.15, DOCK_DOOR.h, Z1 - 0.3], [DOCK_DOOR.x1 + 0.15, DOCK_DOOR.h + 0.34, Z1], undefined, true);
  for (let i = 0; i < 6; i++) pbox('paint', i % 2 ? 0x8a7a2a : C.black, [DOCK_DOOR.x0 + i * (DOCK_DOOR.x1 - DOCK_DOOR.x0) / 6, DOCK_DOOR.h - 0.09, Z1 - 0.32], [DOCK_DOOR.x0 + (i + 1) * (DOCK_DOOR.x1 - DOCK_DOOR.x0) / 6, DOCK_DOOR.h, Z1 - 0.28], undefined, true);
  pcyl('rubber', C.black, [DOCK_DOOR.x1 + 0.06, 0.9, Z1 - 0.1], [DOCK_DOOR.x1 + 0.06, DOCK_DOOR.h, Z1 - 0.1], 0.006, 6);
  pbox('paint', 0x3a6a3e, [DOCK_DOOR.x1 + 0.12, 1.15, Z1 - 0.1], [DOCK_DOOR.x1 + 0.3, 1.45, Z1 - 0.01]);

  await ctx.slice?.();

  // ---- The yard's edges: the fence and its gate, the culvert's headwall behind it, the facility's wall, stacked containers.
  box([-0.4, 0, Z0], [0, 5, Z1], plinthMat, 'facility_wall', 'concrete');
  box([HEADWALL.x0, 0, HEADWALL.z0], [HEADWALL.x1, HEADWALL.top, HEADWALL.z1], plinthMat, 'headwall', 'concrete', { cast: true });
  {
    // The culvert's outfall: a precast pipe stub out of the headwall, a lip, a shaded bore (never black), a rusted grating swung aside.
    const y = HEADWALL.mouthY;
    const z = HEADWALL.mouthZ;
    const r = HEADWALL.mouthR;
    const outer = new THREE.CylinderGeometry(r + 0.05, r + 0.05, HEADWALL.stubX - HEADWALL.x1, 28, 1, true);
    pb.add('concrete', 0x9a9e98, outer, { at: [(HEADWALL.x1 + HEADWALL.stubX) / 2, y, z], rot: [0, 0, HALF_PI] });
    const raw = new THREE.CylinderGeometry(r, r, 0.36, 28, 1, true);
    const inner = flipped(raw);
    if (inner !== raw) raw.dispose();
    const from = pb.parts.length;
    pb.add('concrete', 0x5a6266, inner, { at: [HEADWALL.stubX - 0.18, y, z], rot: [0, 0, HALF_PI] });
    pb.shade(from, () => 0.75);
    pb.torus('concrete', 0xa0a49e, r + 0.025, 0.028, { at: [HEADWALL.stubX, y, z], rot: [0, HALF_PI, 0] }, 6, 28);
    pbox('concrete', 0x6a7880, [HEADWALL.stubX - 0.36, y - r, z - r], [HEADWALL.stubX - 0.35, y + r, z + r]);
    for (let b = 0; b < 6; b++) pcyl('rust', 0x7a5a48, [HEADWALL.stubX + 0.02, 0.02, z + r + 0.04 + b * 0.05], [HEADWALL.stubX + 0.22, 0.56, z + r + 0.04 + b * 0.05], 0.007, 5);
    // Rust and silt fanned out on the concrete in front of it.
    pbox('dust', 0x5a4a38, [0.62, 0.0015, z - 0.34], [1.5, 0.0024, z + 0.34]);
  }
  col([HEADWALL.x1, 0, HEADWALL.mouthZ - 0.4], [HEADWALL.stubX, 0.55, HEADWALL.mouthZ + 0.4], 'culvert_stub', 'concrete');
  {
    // Chain link: one transparent mesh of quads, posts and rails in the parts. The gate's two leaves stop at the gap it stands ajar.
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const quad = (x0: number, z0: number, x1: number, z1: number, h: number): void => {
      const b = pos.length / 3;
      pos.push(x0, 0.06, z0, x1, 0.06, z1, x1, h, z1, x0, h, z0);
      const len = Math.hypot(x1 - x0, z1 - z0);
      uv.push(0, 0, len / 0.18, 0, len / 0.18, h / 0.18, 0, h / 0.18);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const x = FENCE.x;
    const [g0, g1] = FENCE.gate;
    const [a0, a1] = FENCE.ajar;
    quad(x, YARD.z0, x, g0, FENCE.h);
    quad(x, g1, x, YARD.z1, FENCE.h);
    // The leaves: the south one shut, the north one swung out a little on its hinge.
    quad(x, g0 + 0.06, x, a0, FENCE.h - 0.14);
    quad(x + 0.04, g1 - 0.06, x + 0.2, a1, FENCE.h - 0.14);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    geosOwn.push(g);
    const m = new THREE.Mesh(g, fenceMat);
    m.name = 'harbor_fence';
    m.renderOrder = 1;
    root.add(m);
    for (let z = YARD.z0; z <= YARD.z1 + 0.01; z += 2.65) if (z < g0 - 0.5 || z > g1 + 0.5) pcyl('metal', 0x8a9298, [x, 0, z], [x, FENCE.h + 0.06, z], 0.024, 8);
    for (const z of [g0, g1]) pcyl('metal', 0x8a9298, [x, 0, z], [x, FENCE.h + 0.1, z], 0.04, 8);
    pcyl('metal', 0x8a9298, [x, FENCE.h, YARD.z0], [x, FENCE.h, g0], 0.016, 6);
    pcyl('metal', 0x8a9298, [x, FENCE.h, g1], [x, FENCE.h, YARD.z1], 0.016, 6);
    for (const [ax, az, bx, bz] of [[x, g0 + 0.06, x, a0], [x + 0.04, g1 - 0.06, x + 0.2, a1]] as const) {
      for (const y of [0.08, 1.1, FENCE.h - 0.14]) pcyl('metal', 0x7a8288, [ax, y, az], [bx, y, bz], 0.018, 6);
      for (const [px, pz] of [[ax, az], [bx, bz]] as const) pcyl('metal', 0x7a8288, [px, 0.08, pz], [px, FENCE.h - 0.14, pz], 0.018, 6);
    }
    // The chain that held it, hanging from the shut leaf, and a stencilled warning plate with no words on it.
    for (let i = 0; i < 7; i++) pb.torus('metal', 0x6a7278, 0.016, 0.003, { at: [x + 0.012, 1.08 - i * 0.03, a0 - 0.015], rot: [i % 2 ? HALF_PI : 0, 0, 0] }, 5, 10);
    pbox('paint', C.red, [x - 0.01, 1.3, g0 + 0.5], [x + 0.004, 1.62, g0 + 1.05]);
    pbox('paint', 0xe0d8c8, [x - 0.012, 1.34, g0 + 0.55], [x + 0.006, 1.58, g0 + 1.0]);
    col([x - 0.02, 0, YARD.z0], [x + 0.02, FENCE.h, a0], 'fence', 'metal');
    col([x - 0.02, 0, a1], [x + 0.02, FENCE.h, YARD.z1], 'fence', 'metal');
    // The fence's stub ends run to the facility wall: the strip behind it has no other way out.
    col([0, 0, YARD.z0 - 0.04], [x, 2.4, YARD.z0], 'fence', 'metal');
    col([0, 0, YARD.z1], [x, 2.4, YARD.z1 + 0.04], 'fence', 'metal');
  }

  /** A shipping container along x or z, its floor at `y`; ribs come from the art, the corner posts and rails from the parts. */
  const container = (axis: 'x' | 'z', x0: number, z0: number, y: number, len: number, mat: number): void => {
    const W = 2.44;
    const CH = 2.6;
    const x1 = axis === 'x' ? x0 + len : x0 + W;
    const z1 = axis === 'x' ? z0 + W : z0 + len;
    box([x0, y, z0], [x1, y + CH, z1], containerMats[mat] as THREE.Material, 'container', 'metal', { cast: y === 0 });
    const tint = [0x5a2a22, 0x1e3e52, 0x2e5044][mat] as number;
    for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) pbox('paint', tint, [px - 0.05, y, pz - 0.05], [px + 0.05, y + CH, pz + 0.05], undefined, y > 1);
    for (const yy of [y, y + CH - 0.08]) {
      pbox('paint', tint, [x0 - 0.05, yy, z0 - 0.05], [x1 + 0.05, yy + 0.08, z0 + 0.05], undefined, y > 1);
      pbox('paint', tint, [x0 - 0.05, yy, z1 - 0.05], [x1 + 0.05, yy + 0.08, z1 + 0.05], undefined, y > 1);
      if (axis === 'z') {
        pbox('paint', tint, [x0 - 0.05, yy, z0 - 0.05], [x0 + 0.05, yy + 0.08, z1 + 0.05], undefined, y > 1);
        pbox('paint', tint, [x1 - 0.05, yy, z0 - 0.05], [x1 + 0.05, yy + 0.08, z1 + 0.05], undefined, y > 1);
      }
    }
  };
  container('x', 0, YARD.z0 - 2.44, 0, 6, 0);
  container('x', 0, YARD.z0 - 2.44, 2.6, 6, 1);
  container('x', 0, YARD.z1, 0, 6, 1);
  container('x', 0, YARD.z1, 2.6, 6, 2);

  await ctx.slice?.();

  // Small props (prefabs) placed through the build, batched below.
  const smalls: Placement[] = [];
  const small = (id: string, x: number, y: number, z: number, yaw = 0): void => {
    smalls.push({ id, pos: [x, y, z], yaw });
  };

  // ---- The pallet stacks. Route A's stair, the tarped loads, the bales, the stock. Boards merge into one mesh; each stack is one collider.
  const boards = new BoardSet();
  const stacked = (s: Stack, i: number): void => {
    colliders.push(boxFromBounds([s.x0, 0, s.z0], [s.x1, s.top, s.z1], { tag: s.id, surface: s.surface }));
    if (s.tarp) {
      const base = PALLET.h;
      stackPallets(boards, s, 0, 1, 90 + i);
      box([s.x0 + 0.015, base, s.z0 + 0.015], [s.x1 - 0.015, s.top, s.z1 - 0.015], tarpMat, `${s.id}_tarp`, null, { cast: true });
      // Lashing round the load: two pale straps, the fold where the sheet is tucked under a corner, a rope end.
      const zm = (s.z0 + s.z1) / 2;
      for (const u of [0.28, 0.72]) {
        const x = s.x0 + (s.x1 - s.x0) * u;
        pbox('cloth', C.strap, [x - 0.018, base, s.z0 + 0.008], [x + 0.018, s.top + 0.002, s.z0 + 0.012]);
        pbox('cloth', C.strap, [x - 0.018, base, s.z1 - 0.012], [x + 0.018, s.top + 0.002, s.z1 - 0.008]);
        pbox('cloth', C.strap, [x - 0.018, s.top, s.z0 + 0.008], [x + 0.018, s.top + 0.002, s.z1 - 0.008]);
      }
      pbox('cloth', 0x1c2226, [s.x0 + 0.008, base, zm - 0.1], [s.x0 + 0.016, s.top - 0.04, zm - 0.08]);
    } else stackPallets(boards, s, 0, Math.round(s.top / PALLET.h), 40 + i * 13);
  };
  [...STAIR, LOAD_W, LOAD_E, LOAD_N, BALE_HI, BALE_LO, ...STOCK, ...DOCK_STACKS].forEach(stacked);
  // The pallet on the forks (route B's first step).
  stackPallets(boards, { x0: FORK.mastX + 0.16, x1: FORK.tineX1, z0: FORK.z - 0.5, z1: FORK.z + 0.5 }, FORK.tineTop, 1, 77);
  col([FORK.mastX + 0.16, 0, FORK.z - 0.5], [FORK.tineX1, FORK.palletTop, FORK.z + 0.5], 'fork_pallet', 'wood');
  // P7-279: the warehouse's goods (the rack, the aisles, the desk, the walls' kit, strip lights): `dressing.ts`.
  let dressSeed = 300;
  dressWarehouse({
    pb,
    pbHigh,
    highY: HIGH_Y,
    pbox,
    pcyl,
    col,
    pallets: (x0, z0, x1, z1, y, n) => stackPallets(boards, { x0, x1, z0, z1 }, y, n, (dressSeed += 11)),
    small,
  });
  const boardGeo = boards.build();
  mesh(boardGeo, palletMat, [0, 0, 0], true).name = 'harbor_pallets';

  // ---- The strapping bands: flat woven band on edge, a steel ratchet in each, the hooks round the loads' corners.
  const band = (a: V3, b: V3): void => {
    const xr = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]);
    const hw = BAND.w / 2;
    const y = a[1];
    pbox('cloth', C.strap, xr ? [a[0] - 0.02, y - 0.004, a[2] - hw] : [a[0] - hw, y - 0.004, a[2] - 0.02], xr ? [b[0] + 0.02, y, b[2] + hw] : [b[0] + hw, y, b[2] + 0.02]);
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[2] + b[2]) / 2;
    pbox('metal', 0x8a9298, xr ? [mx - 0.06, y - 0.034, mz - 0.026] : [mx - 0.026, y - 0.034, mz - 0.06], xr ? [mx + 0.06, y - 0.006, mz + 0.026] : [mx + 0.026, y - 0.006, mz + 0.06]);
    pcyl('metal', 0x7a8288, [mx, y - 0.045, mz], xr ? [mx + 0.08, y - 0.07, mz] : [mx, y - 0.07, mz + 0.08], 0.006, 6);
  };
  band([BAND_E.x0, BAND_E.top, BAND_E.z], [BAND_E.x1, BAND_E.top, BAND_E.z]);
  band([BAND_N.x, BAND_N.top, BAND_N.z0], [BAND_N.x, BAND_N.top, BAND_N.z1]);

  // ---- The floodlight rail, its hangers, the floods; the sprinkler riser.
  const railTop = RAIL.top;
  for (const [x0, x1] of [[RAIL.x0, RAIL.gap[0]], [RAIL.gap[1], RAIL.x1]] as const) {
    const hw = RAIL.w / 2;
    col([x0, railTop - RAIL.d, RAIL.z - hw], [x1, railTop, RAIL.z + hw], 'rail', 'metal');
    pbox('paint', C.steel, [x0, railTop - 0.012, RAIL.z - hw], [x1, railTop, RAIL.z + hw], undefined, true);
    pbox('paint', C.darkSteel, [x0, railTop - RAIL.d + 0.012, RAIL.z - 0.008], [x1, railTop - 0.012, RAIL.z + 0.008], undefined, true);
    pbox('paint', C.darkSteel, [x0, railTop - RAIL.d, RAIL.z - hw], [x1, railTop - RAIL.d + 0.012, RAIL.z + hw], undefined, true);
    for (let x = x0 + 0.35; x < x1; x += 2.2) {
      pcyl('metal', 0x7a8288, [x, railTop, RAIL.z + 0.044], [x, H, RAIL.z + 0.044], 0.008, 6, true);
      pbox('metal', 0x7a8288, [x - 0.03, railTop, RAIL.z + 0.02], [x + 0.03, railTop + 0.006, RAIL.z + 0.058], undefined, true);
    }
  }
  // The section that came out, stood against the wall under the gap; its bolts on the floor.
  pcyl('paint', C.steel, [RAIL.gap[0], 0.02, WH.z1 - 0.1], [RAIL.gap[1] - 0.2, 1.34, WH.z1 - 0.32], 0.05, 6);
  // Conduit along the rail's back, feeding the floods (never in the rat's lane).
  pcyl('metal', 0x8a9298, [RAIL.x0, railTop - 0.1, RAIL.z + 0.11], [RAIL.x1, railTop - 0.1, RAIL.z + 0.11], 0.012, 6, true);
  pcyl('paint', C.red, [RISER.x, 0, RISER.z], [RISER.x, H, RISER.z], RISER.r, 10);
  pcyl('paint', C.red, [RISER.x, H - 0.3, RISER.z], [RISER.x + 2.4, H - 0.3, RISER.z], 0.022, 8, true);
  pb.torus('paint', C.red, RISER.r + 0.01, 0.012, { at: [RISER.x, 0.7, RISER.z], rot: [HALF_PI, 0, 0] }, 6, 14);
  pcyl('paint', 0x7a1e18, [RISER.x, 0.74, RISER.z], [RISER.x + 0.09, 0.74, RISER.z], 0.016, 6);
  pb.torus('metal', C.steel, 0.05, 0.007, { at: [RISER.x + 0.1, 0.74, RISER.z], rot: [0, HALF_PI, 0] }, 5, 12);

  const floodLights: THREE.SpotLight[] = [];
  /** P7-331: floods drawn under their candela, and the candela the gem keeps reading. */
  const gemKept: Array<[THREE.SpotLight, number]> = [];
  const volumes: LightVolume[] = [];
  const glare: GlareSource[] = [];
  const reflectionCards: ReflectionCardSpec[] = [];
  for (const f of FLOODS) {
    const onBoat = f.id === 'boat';
    const indoors = f.at[0] > X0 && f.at[0] < X1 && f.at[2] > Z0 && f.at[2] < Z1;
    const color = indoors && !day ? SHED_LAMP : f.color;
    // P7-331: what the lamp draws (render), against `f.cd` what the gem reads.
    const drawn = f.cd * (rainy && !day ? (HARBOR_LOOK.wetNightDrawn[f.id] ?? 1) : 1);
    const l = new THREE.SpotLight(color, drawn, f.dist, f.id === 'yard' ? 0.95 : 0.85, 0.75, 1.25);
    l.name = `flood_${f.id}`;
    l.position.set(...f.at);
    l.target.position.set(...f.aim);
    l.castShadow = false;
    root.add(l, l.target);
    if (drawn !== f.cd) {
      setStealthIntensity(l, f.cd);
      gemKept.push([l, f.cd]);
    }
    const practical: Practical = { light: l, lightBase: drawn, minOn: 1 };
    practicals.push(practical);
    floodLights.push(l);
    if (!day && (STORM_FLOODS as readonly string[]).includes(f.id)) {
      const axis = new THREE.Vector3(f.aim[0] - f.at[0], f.aim[1] - f.at[1], f.aim[2] - f.at[2]).normalize();
      const dir: Vec3Tuple = [axis.x, axis.y, axis.z];
      // Rain in the beam: a storm's shaft. The boat's rides on the boat (it never leaves while it is seen from here: the shaft fades with it).
      if (rainy) volumes.push({ ...HARBOR_VOLUME, id: `harbor_vol_${f.id}`, from: [...f.at], dir, color: f.color, light: l, lightBase: drawn });
      glare.push({ ...HARBOR_GLARE, id: `harbor_glare_${f.id}`, at: [...f.at], axis: dir, color: f.color, light: l, lightBase: drawn });
      if (rainy) reflectionCards.push({ center: [...f.at], half: [0.16, 0.12, 0.1], color: f.color, intensity: 3.2, practical });
    }
    if (onBoat) continue; // The boat draws its own lamp (it moves with it).
    // The lamp: a dark housing tipped toward its aim, a bright lens, a yoke to what carries it.
    const d = new THREE.Vector3(f.aim[0] - f.at[0], f.aim[1] - f.at[1], f.aim[2] - f.at[2]).normalize();
    const rx = Math.atan2(Math.hypot(d.x, d.z), -d.y) - HALF_PI;
    const ry = Math.atan2(d.x, d.z);
    const hb = f.at[1] > 2 ? pbHigh : pb;
    const yOff = f.at[1] > 2 ? HIGH_Y : 0;
    hb.box('paint', C.darkSteel, [0.34, 0.26, 0.13], { at: [f.at[0], f.at[1] - yOff, f.at[2]], rot: [-rx, ry, 0] });
    const lens = new THREE.PlaneGeometry(0.28, 0.2);
    lens.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-rx, ry, 0, 'YXZ')));
    const m = mesh(lens, lensMat, [f.at[0] + d.x * 0.072, f.at[1] + d.y * 0.072, f.at[2] + d.z * 0.072]);
    m.name = 'harbor_flood_lens';
    m.userData['reflectCard'] = false;
    if (f.rail) pcyl('paint', C.darkSteel, [f.at[0], RAIL.top - RAIL.d, RAIL.z], [f.at[0], f.at[1], f.at[2]], 0.012, 6, true);
  }

  // The culvert's mouth: a little of the facility's cold light out of it (render only), so the bore reads from the yard.
  {
    const f = new THREE.PointLight(0x9fc0dc, 1.6, 1.6, 1.2);
    f.position.set(HEADWALL.stubX + 0.1, 0.3, HEADWALL.mouthZ);
    f.userData['noLight'] = true;
    root.add(f);
  }
  // By day the sky does this job: the open yard and apron get the most of it.
  const stormFills: THREE.PointLight[] = [];
  for (const [x, y, z, cd, dist] of FILLS) {
    const outdoors = x < X0 || z > Z1;
    const color = day ? HARBOR_LOOK.day.fill : outdoors ? (z > 26 ? 0xffe0bc : x > 40 || x < 30 ? 0xffd0a4 : 0xc4d2dc) : SHED_FILL;
    const f = new THREE.PointLight(color, cd * (day ? (outdoors ? HARBOR_LOOK.day.fillOut : HARBOR_LOOK.day.fillIn) :outdoors ? 1 : HARBOR_LOOK.shedFill), day ? dist * 1.4 : dist, 1.1);
    f.position.set(x, y, z);
    f.userData['noLight'] = true;
    root.add(f);
    stormFills.push(f);
  }
  // P6-025: bake only spills; the region's darkest corners read from them (no GPU cost).
  for (const [pos, fill] of BAKE_FILLS) addBakeFill(root, pos, fill, 'harbor_bake_fill');

  await ctx.slice?.();

  // ---- The forklift: parked along the north wall, facing east, key out; the pallet on its forks (above).
  {
    const z = FORK.z;
    const w = FORK.w / 2;
    const { x0, x1, hood, guard, mastX, cyl, tineTop, tineX1 } = FORK;
    pbox('paint', C.yellow, [x0 + 0.08, 0.22, z - w], [x1, hood, z + w]);
    pbox('paint', 0x2e3236, [x0, 0.16, z - w + 0.04], [x0 + 0.1, 0.92, z + w - 0.04]);
    // The side panels' seams and vents, a scuffed step, a hazard strip along the counterweight: it is a worked machine.
    for (const s of [-1, 1]) {
      const f = z + s * (w + 0.002);
      pbox('paint', 0x8a6c14, [x0 + 0.5, 0.3, Math.min(f, f + s * 0.004)], [x0 + 0.52, hood - 0.04, Math.max(f, f + s * 0.004)]);
      pbox('paint', 0x8a6c14, [x0 + 1.4, 0.3, Math.min(f, f + s * 0.004)], [x0 + 1.42, hood - 0.04, Math.max(f, f + s * 0.004)]);
      for (let i = 0; i < 5; i++) pbox('paint', 0x2e3236, [x0 + 0.72 + i * 0.1, 0.62, Math.min(f, f + s * 0.004)], [x0 + 0.78 + i * 0.1, 0.84, Math.max(f, f + s * 0.004)]);
      pbox('metal', 0x5e666c, [x0 + 0.78, 0.22, Math.min(z + s * w, z + s * (w + 0.1))], [x0 + 1.3, 0.26, Math.max(z + s * w, z + s * (w + 0.1))]);
      for (let i = 0; i < 4; i++) pbox('paint', i % 2 ? C.black : 0xd0b030, [x0 + 0.1 + i * 0.09, 0.26, Math.min(f, f + s * 0.004)], [x0 + 0.19 + i * 0.09, 0.34, Math.max(f, f + s * 0.004)]);
    }
    pbox('paint', C.black, [x0 + 0.5, hood, z - w + 0.12], [x0 + 1.25, hood + 0.04, z + w - 0.12]);
    pbox('rubber', C.black, [x0 + 0.72, hood + 0.04, z - 0.2], [x0 + 1.12, hood + 0.16, z + 0.2]);
    pbox('rubber', C.black, [x0 + 0.66, hood + 0.16, z - 0.2], [x0 + 0.76, hood + 0.62, z + 0.2]);
    pcyl('metal', C.darkSteel, [x1 - 0.32, hood, z], [x1 - 0.48, hood + 0.34, z], 0.02, 6);
    pb.torus('rubber', C.black, 0.13, 0.012, { at: [x1 - 0.5, hood + 0.36, z], rot: [HALF_PI + 0.5, 0, 0] }, 6, 18);
    for (const [wx, r] of [[x0 + 0.42, 0.22], [x1 - 0.34, 0.3]] as const) {
      for (const s of [-1, 1]) {
        pcyl('rubber', C.black, [wx, r, z + s * (w - 0.02)], [wx, r, z + s * (w + 0.14)], r, 18);
        pcyl('paint', C.yellow, [wx, r, z + s * (w + 0.14)], [wx, r, z + s * (w + 0.145)], r * 0.55, 14);
      }
    }
    // Overhead guard: four posts, the roof slats.
    for (const [px, s] of [[x0 + 0.12, -1], [x0 + 0.12, 1], [x1 - 0.06, -1], [x1 - 0.06, 1]] as const) pbox('paint', 0x2e3236, [px - 0.03, hood, z + s * (w - 0.06) - 0.03], [px + 0.03, guard, z + s * (w - 0.06) + 0.03]);
    for (let i = 0; i < 6; i++) pbox('paint', 0x2e3236, [x0 + 0.06 + i * 0.36, guard - 0.04, z - w + 0.02], [x0 + 0.13 + i * 0.36, guard, z + w - 0.02]);
    for (const s of [-1, 1]) pbox('paint', 0x2e3236, [x0 + 0.06, guard - 0.04, z + s * (w - 0.05) - 0.03], [x1, guard, z + s * (w - 0.05) + 0.03]);
    // The mast: two channels, cross members, the lift cylinder in the middle (route B's pole), the chain beside it.
    for (const s of [-1, 1]) {
      pbox('paint', C.yellow, [mastX - 0.1, 0.06, z + s * 0.36 - 0.05], [mastX, 3.0, z + s * 0.36 + 0.05]);
      pbox('metal', 0x7a8288, [mastX - 0.03, 0.06, z + s * 0.28 - 0.015], [mastX + 0.02, 3.0, z + s * 0.28 + 0.015]);
    }
    for (const y of [0.6, 1.6, 2.92]) pbox('paint', C.yellow, [mastX - 0.1, y, z - 0.42], [mastX, y + 0.08, z + 0.42]);
    pcyl('metal', 0xb0b8bc, [cyl.x, FORK.palletTop, z], [cyl.x, cyl.top, z], cyl.r, 12);
    pcyl('metal', 0x8a9298, [cyl.x, FORK.palletTop, z], [cyl.x, 0.9, z], cyl.r + 0.012, 12);
    for (let i = 0; i < 26; i++) pb.torus('metal', 0x4e565c, 0.012, 0.003, { at: [cyl.x - 0.06, 0.4 + i * 0.1, z + 0.13], rot: [i % 2 ? HALF_PI : 0, 0, 0] }, 4, 8);
    // The carriage and the two tines (down, the pallet on them).
    pbox('paint', C.black, [mastX + 0.02, 0.08, z - 0.46], [mastX + 0.05, 0.3, z + 0.46]);
    for (const s of [-1, 1]) pbox('metal', 0x5e666c, [mastX + 0.02, tineTop - 0.05, z + s * 0.3 - 0.05], [tineX1, tineTop, z + s * 0.3 + 0.05]);
    // Colliders: the body and guard as one, the mast's back plate, the tines under the pallet.
    col([x0, 0, z - w - 0.14], [x1, guard, z + w + 0.14], 'forklift', 'metal');
    col([mastX - 0.1, 0, z - 0.42], [mastX + 0.04, 3.0, z + 0.42], 'fork_mast', 'metal');
    col([mastX + 0.04, 0, z - 0.5], [mastX + 0.16, FORK.palletTop, z + 0.5], 'fork_step', 'metal');
  }

  // ---- Tetsu's trolley: a flat steel cart, a push bar, the empty field cage with its door dropped, a torn tag, a tuft of grey fur.
  const cage = buildKujoCageMesh({ open: true });
  {
    const { x, z, top, l, w } = TROLLEY;
    pbox('metal', C.trolley, [x - l / 2, top - 0.04, z - w / 2], [x + l / 2, top, z + w / 2]);
    pbox('paint', 0x3a4046, [x - l / 2 + 0.04, top - 0.1, z - w / 2 + 0.04], [x + l / 2 - 0.04, top - 0.04, z + w / 2 - 0.04]);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = x + sx * (l / 2 - 0.1);
        const cz = z + sz * (w / 2 - 0.08);
        pcyl('metal', C.steel, [cx, 0.14, cz], [cx, top - 0.1, cz], 0.018, 8);
        pcyl('rubber', C.black, [cx, 0.07, cz - 0.03], [cx, 0.07, cz + 0.03], 0.07, 14);
      }
    }
    for (const s of [-1, 1]) pcyl('metal', C.steel, [x - l / 2 + 0.02, top, z + s * 0.3], [x - l / 2 + 0.02, top + 0.5, z + s * 0.3], 0.014, 8);
    pcyl('rubber', C.black, [x - l / 2 + 0.02, top + 0.5, z - 0.3], [x - l / 2 + 0.02, top + 0.5, z + 0.3], 0.016, 8);
    col([x - l / 2, top - 0.1, z - w / 2], [x + l / 2, top, z + w / 2], 'trolley', 'metal');
    cage.position.set(x + 0.08, top + 0.002, z);
    cage.rotation.y = HALF_PI;
    root.add(cage);
    const cg = 0.3;
    col([x + 0.08 - cg, top, z - 0.1], [x + 0.08 + cg, top + 0.19, z + 0.1], 'trolley_cage', 'metal');
    // Bedding shreds left in the cage, its food tray, a paper tag torn off.
    pbox('paper', 0xb8b09a, [x - 0.1, top + 0.004, z - 0.06], [x + 0.14, top + 0.01, z + 0.05]);
    pbox('metal', 0x8a9298, [x - 0.17, top + 0.004, z + 0.02], [x - 0.09, top + 0.018, z + 0.08]);
    pbox('paper', 0xd8d0ba, [x + 0.46, top + 0.002, z - 0.2], [x + 0.54, top + 0.003, z - 0.15], [0, 0.5, 0]);
    // A crate beside it (a rat's first step up to the cart).
    pbox('wood', 0xb09a78, [x - 0.3, 0, z + 0.42], [x + 0.08, 0.3, z + 0.78]);
    col([x - 0.3, 0, z + 0.42], [x + 0.08, 0.3, z + 0.78], 'trolley_crate', 'wood');
  }

  // ---- Small props (prefabs), scatter, decals.
  for (const [x, z, yaw] of [[17.0, 2.95, 0.3], [17.65, 3.0, 1.2], [17.3, 3.5, 2.4], [28.0, 12.4, 0.8]] as const) small('drum_steel', x, 0, z, yaw);
  for (const [x, z, yaw] of [[9.4, 16.0, 0.2], [27.0, 2.7, 1.3]] as const) small('crate_wood', x, 0, z, yaw);
  // P6-024: wood and beer crates where cardboard and foam stood: each of those textures cost 11 MB of the region's budget.
  for (const [x, z, yaw] of [[22.2, 2.6, 0.5], [7.5, 12.8, 0.3]] as const) small('crate_wood', x, 0, z, yaw);
  small('crate_beer', 8.1, 0, 13.1, 0.7);
  small('bucket', 14.9, 0, 13.6, 2.2);
  small('bucket', 3.9, 0, 12.9, 1.1);
  small('cable_coil', 16.8, 0, 16.9, 0.4);
  small('trash_bag', 5.4, 0, 6.2, 0.9);
  small('crate_beer', 2.2, 0, 13.8, 1.7);
  small('trash_bag', 3.0, 0, 13.2, 0.3);
  for (const [id, x, z, yaw] of [
    ['bottle_cap', 12.1, 10.3, 0.2], ['cigarette_butt', 11.1, 9.0, 1.4], ['pull_tab', 13.0, 8.4, 2.1], ['paper_scrap', 15.2, 8.9, 0.8], ['rubber_band', 14.6, 7.5, 1.9],
    ['paper_scrap', 13.4, 14.9, 0.5], ['cigarette_butt', 14.2, 15.5, 2.4], ['bottle_cap', 12.9, 15.3, 1.1], ['pull_tab', 20.1, 14.9, 0.7], ['paper_scrap', 21.9, 15.8, 1.6],
    ['cigarette_butt', 23.9, 16.9, 0.9], ['bottle_cap', 25.5, 17.1, 2.7], ['rubber_band', 25.0, 16.3, 0.3], ['paper_scrap', 26.5, 15.1, 1.2], ['pull_tab', 25.2, 14.8, 2.0],
    ['cigarette_butt', 2.1, 10.2, 0.4], ['bottle_cap', 2.9, 9.0, 1.8], ['paper_scrap', 1.8, 8.5, 2.2], ['pull_tab', 3.5, 10.4, 0.6], ['cigarette_butt', 5.2, 9.2, 1.0],
    ['paper_scrap', 7.0, 9.9, 2.6], ['bottle_cap', 8.3, 9.2, 1.5], ['cigarette_butt', 9.9, 9.8, 0.2], ['rubber_band', 19.2, 8.8, 2.3], ['paper_scrap', 22.6, 11.6, 0.9],
    ['bottle_cap', 24.3, 21.0, 0.6], ['cigarette_butt', 26.1, 19.9, 1.2],
  ] as const) small(id, x, 0, z, yaw);
  // On the tops the routes cross: a bolt's worth of life up there too.
  small('paper_scrap', 20.5, LOAD_W.top + 0.003, 6.3, 0.4);
  small('rubber_band', 25.8, LOAD_E.top + 0.003, 6.7, 1.1);
  small('cigarette_butt', 26.2, LOAD_N.top + 0.003, 11.5, 2.0);
  small('bottle_cap', 16.5, 0.8, 6.3, 0.9);
  // ---- The docks' small things: on the concrete along the routes, on the tops, on the deck.
  for (const [id, x, y, z, yaw] of [
    ['cigarette_butt', 24.2, 0, 19.4, 0.5], ['pull_tab', 26.0, 0, 21.2, 1.1], ['bottle_cap', 26.9, 0, 21.9, 2.0], ['paper_scrap', 29.4, 0, 22.5, 0.4], ['rubber_band', 30.9, 0, 22.4, 1.4],
    ['cigarette_butt', 30.7, 0, 23.8, 0.2], ['bottle_cap', 27.9, 0, 19.0, 2.3], ['paper_scrap', 28.9, 0, 19.2, 1.7], ['pull_tab', 44.8, 0, 26.2, 0.3], ['cigarette_butt', 45.9, 0, 26.0, 1.2],
    ['bottle_cap', 38.2, 0, 26.6, 0.8], ['paper_scrap', 39.1, 0, 25.4, 2.2], ['rubber_band', 42.6, 0, 25.3, 0.6], ['pull_tab', 43.9, 0, 24.5, 1.5], ['bottle_cap', 47.2, 0, 24.8, 2.6], ['cigarette_butt', 48.5, 0, 25.5, 0.9],
    ['bottle_cap', 33.4, 0.42, 25.2, 0.4], ['cigarette_butt', 31.7, 0.42, 23.6, 1.8], ['pull_tab', 34.4, 1.9, 23.8, 0.7], ['rubber_band', 35.1, 1.9, 24.5, 2.1],
    ['paper_scrap', 33.4, 2.6, 20.5, 1.0], ['bottle_cap', 38.5, 2.6, 21.1, 0.2], ['pull_tab', 28.9, 2.6, 20.9, 2.5], ['cigarette_butt', 41.2, 2.6, 20.6, 1.3], ['paper_scrap', 47.2, 2.6, 21.3, 0.6],
    ['bottle_cap', 47.5, 0.867, 23.7, 1.9], ['pull_tab', 48.1, 1.733, 22.7, 0.3],
    ['bottle_cap', 43.6, 1.48, 29.0, 1.2], ['cigarette_butt', 44.7, 1.48, 29.8, 2.4], ['pull_tab', 45.4, 1.48, 28.9, 0.7], ['paper_scrap', 44.2, 1.48, 31.9, 1.6], ['rubber_band', 44.6, 1.48, 32.7, 0.5], ['cigarette_butt', 43.0, 1.48, 33.7, 2.0],
    ['bottle_cap', 44.8, 0, 19.0, 0.6], ['paper_scrap', 50.6, 0, 23.4, 1.3],
  ] as const) small(id, x, y + (y > 0 ? 0.003 : 0), z, yaw);
  for (const [x, z, yaw] of [[44.9, 23.2, 0.4], [29.6, 24.9, 1.6]] as const) small('crate_wood', x, 0, z, yaw);
  for (const [x, z, yaw] of [[30.1, 19.0, 0.5], [51.2, 19.2, 1.3]] as const) small('drum_steel', x, 0, z, yaw);
  small('bucket', 25.8, 0, 25.6, 0.7);
  const batch = new PropBatch(propKit, { origin: [-1, 0], cell: 20 });
  batch.placeAll(smalls);
  await batch.prebuild(ctx.slice);
  const batched = await batch.buildSliced(ctx.slice); // P7-270: the merge spread over frames too
  root.add(batched.group);
  colliders.push(...batched.colliders);
  disposers.push(() => batched.dispose());

  const decals = new DecalBatch(20, [-1, 0]);
  // P7-165: dark mud prints vanish on the dark wet concrete at real size: lift them a little (den 1.8, arcade 2.6).
  const HARBOR_PRINT_BRIGHT = 1.6;
  const g = (id: string, x: number, z: number, yaw: number, scale: number, o: { tint?: number; opacity?: number; brightness?: number } = {}): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground', ...o });
  // Boot prints from the trolley to the dock door: the way the men took him (they read as the way on). P7-165: the raid's
  // trail at real boot size (BOOT_SCALE 0.36, about 0.3 m a boot; the table size 1.0 drew 0.85 m boots), toes toward the door.
  const prints: DecalPlacement[] = bootTrail([[15.0, 10.0], [24.6, 17.0]], 0.75, HARBOR_PRINT_BRIGHT).map((d) =>
    g(d.id, d.x, d.z, d.yaw, d.scale ?? BOOT_SCALE, { opacity: d.opacity, ...(d.bright !== undefined ? { brightness: d.bright } : {}) }));
  decals.addAll([
    ...prints,
    g('decal_oil_slick_dock', 12.2, 14.6, 0.4, 1.4, { opacity: 0.8 }),
    g('decal_oil_slick_dock', 21.0, 13.0, 2.0, 1.0, { opacity: 0.7 }),
    g('decal_oil_slick_dock', 4.0, 10.8, 1.2, 1.0, { opacity: 0.7 }),
    g('decal_floor_drain_steel', 20.0, 9.9, 0.1, 1),
    g('decal_grime_smudge', 18.0, 13.6, 0.8, 1.3, { opacity: 0.5 }),
    g('decal_grime_smudge', 9.6, 6.6, 2.2, 1.2, { opacity: 0.45 }),
    g('decal_grime_smudge', 27.2, 7.2, 1.1, 1.2, { opacity: 0.45 }),
    g('decal_rat_fur_tufts', 14.9, 9.9, 0.6, 0.9),
    g('decal_cigarette_butts', 4.4, 7.0, 1.3, 0.8),
    g('decal_cigarette_butts', 25.2, 19.0, 0.3, 0.8),
    g('decal_storm_debris_scatter', 2.8, 11.6, 0.7, 1.1, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', 27.0, 21.6, 1.9, 1.3, { opacity: 0.85 }),
    // The docks: oil and storm wrack on the concrete, a net's trail by the heap, waves washing over the lip.
    g('decal_oil_slick_dock', 34.0, 26.2, 0.6, 1.6, { opacity: 0.8 }),
    g('decal_oil_slick_dock', 44.0, 24.1, 2.1, 1.3, { opacity: 0.75 }),
    g('decal_storm_debris_scatter', 39.0, 24.9, 0.8, 1.4, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', 49.5, 23.2, 2.4, 1.2, { opacity: 0.85 }),
    g('decal_fishing_net_tangle', 28.6, 24.0, 0.5, 1.7),
    g('decal_fishing_net_tangle', 30.0, 22.8, 1.9, 1.1, { opacity: 0.85 }),
    ...[18, 23, 28, 33, 38, 43, 48, 52].map((x, i) => g('decal_wave_foam_dock_edge', x, 26.45, i % 2 ? 3.1 : 0.05, 1.6, { opacity: 0.42 })),
    // P7-213: a fishing port's leavings on the quay (scales off the boats' catch, gull feathers by the edge) and paint the
    // containers scraped off on the yard's concrete where they were dragged into their stacks.
    g('decal_fish_scales', 36.9, 24.4, 0.9, 1.0),
    g('decal_fish_scales', 41.2, 25.6, 2.6, 0.8, { opacity: 0.9 }),
    g('decal_gull_feathers', 36.4, 25.9, 1.7, 0.9),
    g('decal_gull_feathers', 46.8, 24.6, 0.4, 0.8),
    // Where the catch was landed: a melted ice puddle where the fish boxes stood, the scraps the gulls fight over, and the
    // wet trail of the hose the quay was washed down with.
    g('decal_ice_melt_puddle', 37.85, 24.6, 0.3, 1.0),
    g('decal_fish_scrap_pile', 37.65, 25.3, 2.0, 0.9),
    g('decal_hose_water_trail', 45.7, 24.7, 1.3, 1.6),
    // A frayed rope end cut off a mooring line, left by bollard B.
    g('decal_rope_frayed', 48.55, 25.35, 2.3, 0.9),
    g('decal_container_scrape_paint', 3.6, 5.2, 0.15, 1.2, { brightness: 1.6 }),
    g('decal_container_scrape_paint', 3.4, 13.8, 3.0, 1.1, { brightness: 1.6 }),
    ...WAREHOUSE_DECALS,
    ...CRANE_DECALS,
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  // ---- The docks: the rows, the crane, the sea, the boat and its ropes (`docks.ts`).
  const lines = harborBalance();
  const docks = buildDocks({
    ctx,
    root,
    kit,
    propKit,
    colliders,
    navSources,
    shadowsOn,
    stormy: variant.weather === 'storm',
    box,
    col,
    pbox,
    pcyl,
    pb,
    pbHigh,
    highY: HIGH_Y,
    container,
    concrete: plinthMat,
    lines,
    boatLight: floodLights.find((l) => l.name === 'flood_boat') ?? null,
  });

  // P7-279: the warehouse's signs and the crane house's (they need a DOM canvas: skipped in Node; every text from the word list).
  const signs: SignBuild[] = [];
  if (typeof document !== 'undefined') {
    await ensureSignageFonts();
    await ctx.slice?.();
    const frameMat = kit.surface({ color: 0x2a2e32, roughness: 0.6, metalness: 0.3 });
    for (const s of WAREHOUSE_SIGNS) {
      const b = buildSign(s.spec, kit, { frameMat });
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      root.add(b.group);
      signs.push(b);
    }
  }

  const puddleSet = createPuddleSet({ ...ctx.quality, planarPuddles: false }, PUDDLES, { y: 0.003, opacity: 0.6, reflectTint: 0xb0bccc, tint: 0x38444e });
  puddleSet.name = 'puddles';
  root.add(puddleSet);
  geosOwn.push(puddleSet.geometry);
  const foleySpots: FoleySpot[] = PUDDLES.map((p) => ({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, yaw: p.yaw ?? 0, surface: 'water' }));

  await ctx.slice?.();

  // ---- Merge the statics, the parts per prop material.
  const merged = mergeStaticMeshes(root, statics, 'harbor_static');
  geosOwn.push(...merged.geos);
  // P6-025 bake density (m between base bake vertices) and each surface's share of the bake's triangles.
  const tessOf = new Map<THREE.Material, number>([[dockFloor, 2.4], [yardFloor, 2.4], [sheet, 2.4], [plinthMat, 2.4], [roofMat, 8], [tarpMat, 1.6], [palletMat, 1.6], ...containerMats.map((m): [THREE.Material, number] => [m, 2.4])]);
  const groupOf = new Map<THREE.Material, keyof typeof HARBOR_BAKE_BUDGET>([[dockFloor, 'floor'], [yardFloor, 'floor'], [sheet, 'walls'], [plinthMat, 'walls'], [roofMat, 'ceiling'], ...containerMats.map((m): [THREE.Material, 'walls'] => [m, 'walls'])]);
  let nStatic = 0;
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    if (m.userData['bake'] !== 'target') continue;
    const mat = m.material as THREE.Material;
    const t = tessOf.get(mat);
    if (t) m.userData['bakeTess'] = t;
    const group = groupOf.get(mat) ?? 'props';
    m.userData['bakeBudget'] = { group, max: HARBOR_BAKE_BUDGET[group] };
    // Named for the bake's per mesh A/B (`region('bake', {op: 'swap', match})`).
    m.name = `harbor_static_${group}_${nStatic++}`;
    // Only the outdoor floods mirror (their cards are listed): at a storm's wetness the shed's lenses lay long pale bars on its floor.
    if (mat === lensMat || mat === skyPane) m.userData['reflectCard'] = false;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  // P7-279: the parts' printed surface is only the warehouse's kraft cartons here: matte (the label's can sheen glinted the render
  // fills as hot spots on the rack's top cartons).
  let cartonLabel: THREE.MeshStandardMaterial | null = null;
  const partMaterial = (mat: PropMatId): THREE.Material => {
    if (mat !== 'label') return propKit.material(mat);
    if (!cartonLabel) {
      cartonLabel = kit.track(new THREE.MeshStandardMaterial({ map: (propKit.material('label') as THREE.MeshStandardMaterial).map, vertexColors: true, roughness: 0.92, metalness: 0 }));
      cartonLabel.name = 'prop_label_matte';
    }
    return cartonLabel;
  };
  for (const [b, y, tag] of [[pb, 0, 'f'], [pbHigh, HIGH_Y, 'h']] as const) {
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, partMaterial(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow' && tag === 'f';
      m.receiveShadow = true;
      m.name = `harbor_${tag}_${mat}`;
      root.add(m);
    }
  }

  // ---- The storm's lightning: the skylights and the lamps (the render system's rain falls outside; `rainRoof` keeps it off the floor).
  let physApi: RegionPhysicsApi | null = null;
  const stormy = variant.weather === 'storm';
  const rain = rainy
    ? new DrainStorm(root, {
        columns: [],
        lights: [
          ...floodLights.filter((l) => ['flood_yard', 'flood_apron', 'flood_crane', 'flood_dock_e', 'flood_boat'].includes(l.name)).map((light) => ({ light, gain: HARBOR_LOOK.flash.door, practical: true })),
          ...stormFills.map((light) => ({ light, gain: light.position.x < X0 || light.position.z > Z1 ? HARBOR_LOOK.flash.fill : HARBOR_LOOK.flash.shedFill })),
        ],
        sky: { material: skyPane, base: day ? HARBOR_LOOK.sky.dayBase : HARBOR_LOOK.sky.nightBase, gain: HARBOR_LOOK.flash.sky },
        thunder: 'sfx_amb_thunder_far',
        rumbleAt: () => [34, 3, 26],
        emit: (id, pos, gain) => {
          if (stormy) physApi?.bus.emit('sfx:play', { id, pos: [...pos] as Vec3Tuple, gain });
        },
      })
    : null;
  // Plain rain has no lightning.
  if (rain && !stormy) rain.pin(0);
  // P7-331: the storm registers a practical's gem number from its drawn one; a flood drawn weaker keeps its full candela.
  for (const [light, cd] of gemKept) setStealthIntensity(light, cd);
  const camPos = new THREE.Vector3();
  // P6-025: the night storm's sky and the sea's slams.
  const night = variant.time !== 'day';
  const stormSky = stormy && night ? new StormSky(root, HARBOR_LOOK.flash.dome) : null;
  const spray = stormy ? new SeaSpray(root) : null;
  // P7-215: the painted skyline over the sea (night storm, grey day rain) once its file is delivered.
  const backdrop = HarborBackdrop.create(root, variant, HARBOR_LOOK.flash.dome, DOCK.seaY);
  let lastSlam: number | null = null;

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(HARBOR_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([7.0, 2.6, 3.0], [24.0, 0.4, 16.0]),
    floor: pose([10.8, 0.5, 9.5], [15.0, 0.6, 9.5]),
    door: pose([24.8, 0.6, 12.5], [24.8, 1.0, 20.0]),
    gate: pose([5.4, 0.6, 9.5], [0.6, 0.4, 9.5]),
    rail: pose([13.4, 3.4, 16.6], [22.0, 3.0, 16.6]),
    docks: pose([24.0, 2.2, 19.0], [44.0, 1.0, 28.0]),
    boat: pose([37.0, 1.1, 26.4], [45.0, 2.0, 31.0]),
  };

  return {
    id: ID,
    root,
    colliders,
    navSources,
    anchors,
    cameraPoses,
    // The links come from regions.json. The facility's fires in the culvert's mouth, the rat arrives past the gate (`facility_gate`).
    links: [],
    linkAt: { facility_gate: 'gate_mouth' },
    linkRadius: { facility_gate: 0.4 },
    poles: HARBOR_POLES,
    balanceLines: lines,
    hideSpots: [...HARBOR_HIDE_SPOTS, ...DOCK_HIDE_SPOTS],
    // The typhoon blows only in the storm (M46, M44's end); M42's plain rain has none.
    gusts: stormy ? DOCK_GUSTS : [],
    killVolumes: [{ min: SEA_KILL.min, max: SEA_KILL.max }],
    practicals,
    foleySpots,
    shadow: { center: new THREE.Vector3(18, 0, 10), halfSize: 16, follow: true },
    groundY: 0,
    rainRoof: { box: [X0 - T, Z0 - T, X1 + T, Z1 + T], off: [-30, DOCK.lip, 110, 120], seaY: DOCK.seaY },
    ownLightning: true,
    wetFloor: rainy,
    ...(HARBOR_LOOK.bake[variant.time] ? { bakeLook: HARBOR_LOOK.bake[variant.time] } : {}),
    reflectionCards,
    volumes,
    glare,
    // The roll door's lintel running over, the shed's leaks over the puddles they made.
    drips: DRIPS,
    env: 'interior',
    exposureBoost: HARBOR_LOOK.exposureBoost,
    ambientScale: HARBOR_LOOK.ambient,
    aoScale: HARBOR_LOOK.aoScale,
    look: HARBOR_LOOK.look,
    rim: { color: 0xd0dce8, scale: 0.9 },
    reverb: 'alley',
    ratNav: { min: [0.4, Z0], max: [DOCK.x1, DOCK.lip] },
    onPhysics: (a) => {
      physApi = a;
      docks.onPhysics(a);
      a.bus.on('boat:order', (e) => docks.order(e.op));
      // P6-025: each gust shakes the loose steel: chains on the stacks, a container's door now and then (a gust is one gust: the rows' zone).
      a.bus.on('gust:phase', (e) => {
        if (e.zone !== 'dock_rows' || e.to !== 'gust') return;
        const n = Math.round(e.start * 10);
        a.bus.emit('sfx:play', { id: 'sfx_chain_clank_gust', pos: GUST_RATTLE[n % GUST_RATTLE.length] as Vec3Tuple, gain: 0.8 });
        if (n % 3 === 0) a.bus.emit('sfx:play', { id: 'sfx_container_bang_gust', pos: GUST_RATTLE[(n + 2) % GUST_RATTLE.length] as Vec3Tuple, gain: 0.7 });
      });
    },
    // P6-026: M46's rats on the boat are meshed under the loading screen.
    ...(stormy ? { prebuildRats: BOAT_RATS } : {}),
    stepActors: (dt) => docks.step(dt),
    carryRat: (feet) => docks.carry(feet),
    // P6-026: M46's staging: its props on the deck ride the boat; it draws Tetsu's cage itself.
    cutsceneStage: (args) => {
      const a = (args?.['boat'] ?? null) as { attach?: THREE.Object3D; tetsuCage?: boolean; order?: 'hold' | 'gangway' | 'depart' | 'sail' | 'reset' } | null;
      if (!a) return;
      if (a.attach) docks.attach(a.attach);
      if (a.tetsuCage !== undefined) docks.showTetsuCage(a.tetsuCage);
      if (a.order) docks.order(a.order);
    },
    update: (t, _dt, _look, camera) => {
      const cam = camera ? camPos.copy(camera.position) : null;
      rain?.update(t, cam, !stormy || (lightMotionCalm.force ?? lightMotionCalm.on), atmosphereClock.hold ?? t);
      const flash = rain?.flashLevel ?? 0;
      stormSky?.update(cam, flash);
      backdrop?.update(cam, flash);
      if (spray) {
        // Over a jump (a load, a seek) nothing breaks; a held clock holds the burst.
        if (lastSlam !== null && t > lastSlam && t - lastSlam < 1) {
          for (const s of slamsIn(lastSlam, t)) {
            spray.slam(s, t - s.t);
            physApi?.bus.emit('sfx:play', { id: 'sfx_wave_slam_dock', pos: [s.x, -0.4, DOCK.lip + 0.2], gain: 0.55 + 0.4 * s.strength });
          }
        }
        lastSlam = t;
        spray.update(t, flash);
      }
      docks.update(t);
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'harborSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      if (cmd === 'boat') {
        const op = (args as { op?: 'hold' | 'gangway' | 'depart' | 'sail' | 'reset' } | undefined)?.op;
        if (op) docks.order(op);
        return { ...docks.info(), deck: BOAT.deck, stern: BOAT.stern, lip: DOCK.lip };
      }
      if (cmd === 'harborInfo') return { id: ID, routes: ROUTES, colliders: colliders.length, smalls: smalls.length, lights: FLOODS.length };
      // P6-025: the storm (`{pin: 0..1 | null}` holds the lightning at a level; the read: level, flashes, thunder, lights), the spray's bursts.
      if (cmd === 'storm') {
        if (!rain || !stormy) return { on: false };
        const a = (args ?? {}) as Record<string, unknown>;
        if ('pin' in a) rain.pin(typeof a['pin'] === 'number' ? a['pin'] : null);
        // `{slam: x}` breaks a wave on the lip now at x (a still of a burst).
        if (typeof a['slam'] === 'number') spray?.slam({ n: -1, t: lastSlam ?? 0, x: a['slam'], strength: 1 }, 0);
        return { on: true, ...rain.info(), spray: spray?.info() ?? null };
      }
      return undefined;
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g2 of partGeos) g2.dispose();
      for (const g2 of geosOwn) g2.dispose();
      cage.geometry.dispose();
      (cage.material as THREE.Material).dispose();
      fenceAlpha.dispose();
      rain?.dispose();
      stormSky?.dispose();
      backdrop?.dispose();
      spray?.dispose();
      docks.dispose();
      propKit.dispose();
      decalsBuilt.dispose();
      for (const s of signs) s.dispose();
    },
  };
}

/** The chain link's mask: a diamond wire on a 32 px cell (the green channel is what three reads for `alphaMap`). */
function makeFenceAlpha(): THREE.DataTexture {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const on = Math.abs(((x + y) % 32) - 16) < 2 || Math.abs(((x - y + 64) % 32) - 16) < 2;
      const v = on ? 235 : 8;
      const i = (y * n + x) * 4;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = texAnisotropy();
  t.needsUpdate = true;
  return t;
}

export const harbor: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
