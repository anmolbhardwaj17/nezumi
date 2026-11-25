import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { ResolvedLook } from '../../../render/look';
import { BASE_LOOK } from '../../../render/baseLook';
import { softenMap } from '../../../render/mapSoften';
import { useDetail } from '../../../render/detailTex';
import { detailOn } from '../../../render/textureQuality';
import { createPuddleSet, type PuddleSpot } from '../../../render/puddle';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { LightVolume } from '../../../render/volumes';
import type { DripEmitter } from '../../../render/drips';
import { lightMotionFor } from '../../../render/lightMotion';
import { candleFlicker } from '../../../render/flicker';
import type { LightSource } from '../../../systems/light';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../../region';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { SurfaceKit, tileForMaterial, tileOf, tiledBox } from '../../prefabs/geom';
import { wallSconce } from '../../prefabs/lamp';
import { hashNoise, PartBuilder, projectUV, type V3 } from '../../prefabs/parts';
import { holedSlab, openingShape, OPENING_PREFABS, roundTunnel, wallSlab, type Pt } from '../../prefabs/openings';
import { eraFilter, type Placement } from '../../prefabs/placement';
import { PropKit } from '../../prefabs/propKit';
import { scatter, splitScatter } from '../../prefabs/scatter';
import { denDressing } from './dressing';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import type { SignSpec } from '../../signage/draw';
import { ensureSignageFonts } from '../../signage/draw';
import { PupGroup } from '../../../actors/pup/pup';
import { PUP_LOOKS } from '../../../actors/pup/pupEscort';
import type { RegionPhysicsApi } from '../../region';
import { RAT_VARIANTS } from '../../../actors/rat';
import { resolveRatParams, type RatParams } from '../../../actors/rat/params';
import { ratShapeAhead } from '../../../actors/rat/ratShapeAhead';
import { DEN_PREFABS, SHRINE_TOP, stallCloth } from './props';
import { addWindPiece } from '../../prefabs/windCloth';
import { WindGeometry, WindSet } from '../../../render/wind';
import { createFloodFx } from './floodFx';
import { createRisingFx } from './risingFx';
import {
  BENCH,
  BENCH_TOP,
  DEN_FLOOD,
  denIslands,
  BRIDGE,
  DEN_BALANCE,
  DRAIN_LAMP,
  LED_POST,
  LED_STRING,
  SHELF,
  SHELVES,
  SOFT_ROUTE,
  CHEST,
  CHEST_GAP,
  DEN,
  DEN_ANCHORS,
  DEN_CLIMBABLES,
  DEN_HIDE_SPOTS,
  DEN_PUPS,
  GRATE,
  HATCH,
  KITCHEN_PIPE,
  NESTS,
  NEST_DRIP,
  NEST_CANDLE,
  PANTRY,
  PIER,
  PUP_BELLY_Y,
  SCATTER_AVOID,
  SHRINE,
  STALL,
  STOVE,
  TETSU,
  TRENCH,
  HUB_PLANK,
  WARDROBE,
  ceilingAt,
  vaultShape,
} from './layout';
import { HARU_NEST_SCALE, NEST } from './nest';
import { buildDampPatches } from './damp';

/**
 * The Nezumi-gumi den (regions.json "den"): a 7.8 x 4 m brick sewer chamber under Hotaru Ramen. Layout and numbers live in
 * `layout.ts`, the den only props in `props.ts`. Warm candle pools (shrine, stove, nest, lantern) against cold sewer
 * blue; the grate over Tetsu's mat drips; the era `past` is the younger clan: no Denki workshop, fresh flood marks, mud.
 */

const HALF_PI = Math.PI / 2;
/** The soft route's folded towel by the hatch (its top; the doormat lies on it, P7-303). */
const TOWEL_TOP = 0.008;
const pick = <T>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length] as T;
/**
 * P2B-009: the den's visible light sources for the Medium reflection cards (its glow props are merged prop batches, and
 * its practicals are lights): the bare bulb over the drain, the hanging lantern over Haru's nest, Tetsu's candle, the
 * stove's fire mouth and Denki's bench lamp. The puddles mirror them; the floor itself stays matt (`wetFloor` is off).
 */
const DEN_REFLECTION_CARDS: ReflectionCardSpec[] = [
  { center: [DRAIN_LAMP.x, DRAIN_LAMP.y, DRAIN_LAMP.z], half: [0.02, 0.025, 0.02], color: 0xffc890, intensity: 4 },
  { center: [-1.75, 1.12, 0.35], half: [0.07, 0.09, 0.07], color: 0xff7a4a, intensity: 1.6 },
  { center: [TETSU.cx + 0.35, TETSU.top + 0.06, TETSU.cz + 0.15], half: [0.012, 0.03, 0.012], color: 0xffb061, intensity: 3 },
  // P7-324: on the can's fire door (the old card floated 33 cm out over the floor with the old light).
  { center: [STOVE.cx - 0.08, 0.07, STOVE.cz - 0.03], half: [0.04, 0.03, 0.01], color: 0xff8a3a, intensity: 1.2 },
  { center: [BENCH.cx + 0.327, BENCH_TOP + 0.29, BENCH.cz - 0.163], half: [0.015, 0.015, 0.015], color: 0xffe6c8, intensity: 3 },
];

/** Edge of the den's planar puddle reflection target on High (P2-119: 1024 before). */
const DEN_REFLECTION_PX = 512;
/** The den puddles' look (P2-135, `PuddleLook`): see the puddle build. */
/** P2-144: the trench water: depth over the bed (m), the rise in rain and storm, colour and opacity when calm (the flood makes it opaque). */
const WATER = { depth: 0.015, rain: 0.005, storm: 0.02, color: 0x10202a, opacity: 0.5 } as const;
const DEN_PUDDLE_LOOK = { opacity: 0.55, reflectTint: 0xd2c6b4, saturation: 0.4, cap: 0.55, tint: 0x2e3236 } as const;
const WALL_EXTRA = 0.6; // gable walls and pier reach above the vault so nothing leaks light behind them
/** Rise of the pier's segmental arch (P2-048): the haunches come down to 1.15 m, the crown stays at PIER.archBottom. */
const PIER_ARCH_RISE = 0.35;
/** P7-333: the slab is only damp in rain (a sheltered vault): patches about 0.63 rough over half of it, never a mirror. */
export const DEN_FLOOR_WET = { wetRoughness: 0.72, darken: 0.82, envBoost: 0.7, cover: 0.5 } as const;
/**
 * P2B-024 light shafts (render only, `src/render/volumes.ts`): the grate's cold moonlight slanting down to the floor in
 * front of Tetsu's mat, and the hatch lamp's pale teal cone over the threshold. Strength is display light per metre.
 */
export const DEN_VOLUMES = {
  grate: { shape: 'box', dir: [-0.04, -0.9, -0.42], length: 2.45, side: [1, 0, 0], color: 0x8fd6ff, strength: 0.9, fade: [0.08, 0.06], noise: { scale: 2.2, scroll: [0.01, -0.04, 0.02], amount: 0.5 }, moteBand: [0.4, 0.95], motes: 1.6 },
  hatch: { shape: 'cone', dir: [-0.5, -1, 0], length: 1.0, radius: [0.04, 0.45], color: 0xa8f2e0, strength: 1.0, fade: [0.1, 0.3], noise: { scale: 3, scroll: [0, -0.03, 0.01], amount: 0.4 }, motes: 1 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from'>>;

/**
 * P2B-023: the hatch lamp's light (its bulb stays teal 0x5ff2c8): pale, so Ginko under it reads silver. P7-324: paler still
 * (was 0xcfe9e2: with the grade's teal shadow it read as a teal floor across the east room); the teal stays on the bulb, the
 * cone and the bake rim round the hatch.
 */
const HATCH_LAMP_LIGHT = 0xdde8e4;
/** The gnawed mouse hole in the west wall of Haru's room (P2-048), z of its centre. */
const MOUSE_HOLE_Z = 0.3;
/**
 * P2B-019 den look pass numbers (render only: none reaches the light gem; the tints colour the bake's bounce). `aoScale` on the
 * preset's AO intensity, `look` the region look (`applyRegionLook`), `bake` the baked light look over `BAKE_LOOK`, the
 * exposure on the night look, and the brick tints.
 * Attempt 2: the den is a night scene with deep shadows between the pools. The candles reach 3 to 4.4 m and the light gem
 * reads that reach, so the falloff comes from the surfaces and the render aids: a darker soot brown wall brick (tint about
 * 0.62, less red; the pier and vault 0.68 so the arch close up keeps its readability floor), a shorter follow fill (2 m: it
 * lights the rat and the floor round it, no longer the far walls) and half the flat environment light; then a higher
 * exposure brings the candle and lantern pools up brighter than before, so the step reads as darker walls and brighter
 * pools, not as a darker room. A dark hemisphere ground and a 1.4 m fill were tried: they put the pier arch close up under
 * the lightcheck floor (70% near black).
 */
export const DEN_LOOK = {
  aoScale: 2.0,
  exposureBoost: 2.1,
  // P4-026: the flood night (M28, past night storm) keeps the warm haze and the shorter fill, and halves the follow fill:
  // under the sepia a full one turned young Tetsu's charcoal fur pale in the water (render only).
  // P7-229: the calm base (`BASE_LOOK.indoor`: a slate fog and a near white follow fill, was a brown haze and the peach
  // fill), so the warm stays on the candles and lanterns; the flashback keeps its own warm haze under the sepia.
  look: { vignette: 0.6, ...BASE_LOOK.indoor, fogScale: 1.6, fillReach: 2.0, envScale: 0.5, past: { night: { fogColor: 0x1a1209, fogScale: 1.6, fillReach: 2.0, envScale: 0.5, fillScale: 0.55 } } },
  // The bounce is traced energy to the power 1.6 (`bouncePow` 3.2: the default 1.4 spread it over the room as a flat lift)
  // and much stronger (160), so the spill pools round the candles and the cold lamps instead of lifting every wall. Rebake
  // after changing `bounceGain` or `bouncePow`: the bake fills are compensated with them (`fillValue`).
  bake: { bounceGain: 160, bouncePow: 3.2, aoPow: 3.2 },
  /** Brick tints (the walls, the pier and ribs, the vault): soot dark and a little less red than the texture. */
  brick: 0xa8a098,
  brickDark: 0xb2aaa2,
  vault: 0xb2aaa2,
  /**
   * P7-324: the east room floor read blue teal at night (ea_den_night_bench floor about 46,74,86; now about 64,68,65). The
   * cold lights are colour only (the gem reads their intensity): the grate's moonlight a paler grey blue (was 0x8fd6ff, a
   * saturated cyan whose 4.5 m reach washed the whole east room; the cyan stays on the shaft, the panel and the pool's bake
   * fill) and Denki's lamp a warm white work light (P7-281 0xcfe6ee; the probes turned the follow fill cyan beside it).
   * Ungraded the east floor was then neutral, and the grade's teal slate shadow (which holds the west room's red brick
   * down) turned it blue: the east slab (`floorEast`) is a warmer grey brown, the west slab keeps its cool grey (`floor`).
   */
  moon: 0xb4c8d6,
  /** P7-324: the soft route runner's two cloths (tints on the pale laundry cloth map: a faded indigo). */
  runner: [0x60667e, 0x5a6076] as const,
  /** P7-326: the hatch towel's faded ochre (pale beige read white under the hatch lamp). */
  towel: 0x8c7c64,
  denki: 0xffdcb4,
  /** P7-326: the west slab's grey a little greener (was 0xd0d6de): in the brick's red bounce the cool blue grey read mauve. */
  floor: 0xc8dacf,
  floorEast: 0xf2ccb4,
  /** Brick relief (materials.json has 0.3): the darker brick lost its mortar lines in the grazing candle light at 0.3. */
  brickNormal: 0.6,
  /**
   * P7-265 (quality sweep row 11): the flood band and its line are the wet concrete map (the den's own floor) softened
   * round its mean, the factor scaling the film's alpha too (`softenMap` alpha): a patchy tide stain on the brick, not a
   * flat dark sheet. 0.5 m a map repeat (crisp at the rat's eye).
   */
  flood: { tile: 0.5, soften: { mean: 0.082, strength: 0.8, min: 0.35, max: 1.6, alpha: true } },
} as const;

/**
 * P5-085: the bake's triangle budget per part (`bakeBudgetOf`, as storm_drains P5-056 and pachinko P5-079) and the shell's
 * base density (m, `bakeTessOf`). The den filled the bake's whole 20k (the same 20.8k as its first bake on 2026-10-15),
 * 10.8k of it on the four outer brick walls (3.1 m tall, seen at a grazing angle). Paired A/B on the pinned perf view
 * (High, `region('bake', {op: 'swap'})`): the walls and pier were cut to about 2.5k with no visible change; the floor's
 * splits cost about 0.07 ms whatever their count (1.3k to 3k: the pools by Haru's nest right in front of the camera keep
 * their refinement first), and a smaller floor budget lost the candle pool on the floor by Tetsu's mat, so the floor keeps
 * its 3k. The props' and trench's splits measured about free. Rebake after a change (`bakelight.mjs den --time night`, and
 * `--era past`).
 */
export const DEN_BAKE = {
  walls: { tess: 1.0, max: 1_500 },
  pier: { tess: 0.8, max: 1_000 },
  floor: { max: 3_000 },
  trench: { tess: 1.0, max: 600 },
  props: { max: 2_600 },
} as const;

/** P2B-104: soft fills only the vertex bake sees, at the openings a player must read at night (see the light block). */
const DEN_BAKE_FILLS: ReadonlyArray<readonly [[number, number, number], BakeFill]> = [
  // Attempt 2: 1.7 to 2.6 and the arch fill 1.1 to 2.0, so the darker brick keeps both openings above the readability floor.
  [[(TRENCH.x0 + TRENCH.x1) / 2, 0.3, DEN.z1 - 0.7], { color: 0x9fd4d0, intensity: 2.6, distance: 1.8, decay: 1.7 }],
  [[DEN.x0 + 0.4, 0.2, MOUSE_HOLE_Z], { color: 0xff9a55, intensity: 0.3, distance: 1.5, decay: 1.7 }],
  [[STALL.cx - 0.35, 1.0, STALL.cz - 0.5], { color: 0xffa04a, intensity: 2.0, distance: 2.2, decay: 1.7 }],
  // P2B-019 look pass: the shrine candles' spill down the dais face onto the ladder (the M01 climb), warm.
  [[SHRINE.cx, 0.42, SHRINE.cz + SHRINE.hz + 0.45], { color: 0xffa04a, intensity: 2.0, distance: 1.6, decay: 1.7 }],
  // The cold grate light on the floor and the wall round Tetsu's mat (Tetsu's candle drowned its bounce), cyan.
  // P7-324: the two wide washes take the moonlight's paler grey blue (the saturated cyan over 2 m read as a teal floor all
  // round the mat and the east room); the cyan stays on the tight pool below, the shaft and the panel.
  [[GRATE.x - 0.1, 0.5, GRATE.z - 0.35], { color: 0xb4c8d6, intensity: 0.5, distance: 2.0, decay: 1.7 }],
  // and its wash down the south wall under the grate, behind Tetsu (the cool edge of the talk two-shot).
  [[GRATE.x, 0.95, DEN.z1 - 0.3], { color: 0xb4c8d6, intensity: 0.5, distance: 1.8, decay: 1.7 }],
  // Attempt 2: the grate's moonlight pool on the open floor in front of Tetsu's mat (cyan, tight: the den's one cold pool,
  // read from the hatch side and the clan row).
  // P7-324: tighter (1.1 to 0.75 m, 0.9 to 0.7) so it is a pool at the shaft's foot, not the floor round Haru in the talk.
  [[GRATE.x + 0.1, 0.25, TETSU.cz - TETSU.hz - 0.3], { color: 0x6fd8ff, intensity: 0.7, distance: 0.75, decay: 1.7 }],
  // The hatch lamp's teal on the brick round the hatch (the clan's door reads from across the den).
  [[DEN.x1 - 0.3, 0.6, HATCH.z], { color: 0x5ff2c8, intensity: 0.9, distance: 1.7, decay: 1.7 }],
  // Attempt 2: a tight teal rim on the hatch's jambs and sill, so the opening reads as a lit doorway from the clan row.
  [[DEN.x1 - 0.12, 0.3, HATCH.z], { color: 0x5ff2c8, intensity: 1.4, distance: 0.8, decay: 1.7 }],
];

interface FlickerLight {
  practical: Practical;
  phase: number;
}

/** A hand-made ribbon with a jagged top edge, in the XY plane facing +z: a flood mark along a wall. */
function floodBandGeometry(length: number, topY: number, jag: number, seed: number, tile = 1): THREE.BufferGeometry {
  const n = Math.max(6, Math.round(length / 0.12));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  // P7-265: world scale UVs (one map repeat a `tile` metres), each wall offset by its seed so the four stains differ.
  const u0 = seed * 0.37;
  for (let i = 0; i <= n; i++) {
    const x = -length / 2 + (i / n) * length;
    const wob = Math.sin(i * 1.7 + seed) * 0.5 + Math.sin(i * 0.63 + seed * 2.1) * 0.5;
    const top = topY + wob * jag;
    pos.push(x, 0, 0, x, top, 0);
    uv.push(u0 + x / tile, 0, u0 + x / tile, top / tile);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array<number>(pos.length / 3 * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * P2B-026: a sweep card over the vault's north part and the top of the north wall, 1.5 cm in from them: the vault arc from
 * the wall top (z0) to `zEnd`, then the wall face from y `wallFrom` up to the wall top. Normals point into the room.
 */
function vaultCard(xa: number, xb: number, wallZ: number, zEnd: number, wallFrom: number, v: { radius: number; centerY: number }): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const rows: Array<[number, number, number, number]> = [];
  // The wall strip (y up the north wall face), then the arc.
  rows.push([wallZ, wallFrom, 0, 0], [wallZ, DEN.wallTop, 0, 0]);
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const z = DEN.z0 + 0.02 + ((zEnd - DEN.z0 - 0.02) * i) / steps;
    const y = v.centerY + Math.sqrt(Math.max(0, v.radius * v.radius - z * z)) - 0.015;
    rows.push([z, Math.max(y, DEN.wallTop), -z, -(y - v.centerY)]);
  }
  for (const [r, [z, y, nz, ny]] of rows.entries()) {
    const n = r < 2 ? [0, 0, 1] : [0, ny, nz];
    const len = Math.hypot(n[0] as number, n[1] as number, n[2] as number) || 1;
    for (const x of [xa, xb]) {
      pos.push(x, y, z);
      nrm.push((n[0] as number) / len, (n[1] as number) / len, (n[2] as number) / len);
    }
    if (r > 0) {
      const a = (r - 1) * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** The look of the den's sleeping pup `i` (its nest in `NESTS.pups`). */
function denPupLook(i: number): Partial<RatParams> {
  const d = DEN_PUPS[i] ?? DEN_PUPS[0];
  return { ...RAT_VARIANTS.kobu, id: d.id, fur: d.fur, belly: d.belly, scale: 0.8, seed: 53 + i * 7 };
}

async function build(ctx: BuildContext, variant: { time: string; weather: string; era: string }): Promise<BuiltRegion> {
  const past = variant.era === 'past';
  const root = new THREE.Group();
  root.name = 'den';
  const propKit = new PropKit().register(DEN_PREFABS).register(OPENING_PREFABS);
  // P7-213: thirty years ago Tetsu's mat is the old sepia tatami (same geometry: the past bake is unchanged).
  if (past) propKit.substitute('tatami', 'tatamiOld');
  const kit: SurfaceKit = propKit.surfaces;
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const volumes: LightVolume[] = [];
  const flickers: FlickerLight[] = [];
  const stealthLights: LightSource[] = [];
  const disposers: Array<() => void> = [];
  const hasDom = typeof document !== 'undefined';

  // ---- Materials. Albedo is pulled down so the candle pools carry the scene (noir, not flat).
  const brick = kit.surface({ texture: 'tex_sewer_brick_wet', tint: DEN_LOOK.brick, normalScale: DEN_LOOK.brickNormal });
  const brickDark = kit.surface({ texture: 'tex_sewer_brick_wet', tint: DEN_LOOK.brickDark, normalScale: DEN_LOOK.brickNormal });
  // Den floor (P2-072): warm neutral grey under the lanterns (the old cool tint plus the neon env read purple and teal), only
  // damp in rain (a sheltered vault floor, not a street), real size grit and faint bumps from materials.json.
  // P2-114 attempt 2: a cool grey slab as bright as before (it was warm 0xd9d2c8: with the brick and the nest the whole frame was one brown); the candles warm it in their pools.
  // P7-333: the damp spread over half the slab (cover 0.2 to 0.5): the same mean wetness in a fifth of the floor had made
  // its patches a 0.36 roughness mirror, and the stove and candles lay plastic glare pools on them (campipe, den_stove).
  const concrete = kit.surface({ texture: 'tex_concrete_wet', tint: DEN_LOOK.floor, wet: DEN_FLOOR_WET });
  // P7-324: the east room's slab (Tetsu's mat, Denki's bench, the hatch) its own warmer grey brown: lit by the pale cold
  // lights it read neutral before the grade, and the grade's teal slate shadow (which holds the west room's brick red down)
  // turned it blue teal. Present and past alike (the sepia flattens it).
  const concreteEast = kit.surface({ texture: 'tex_concrete_wet', tint: DEN_LOOK.floorEast, wet: DEN_FLOOR_WET });
  const slime = kit.surface({ texture: 'tex_drain_slime', tint: 0x6f8478 });
  const steel = kit.surface({ texture: 'tex_steel_brushed', tint: 0x9aa0a8 });
  const rust = kit.surface({ texture: 'tex_metal_rust', tint: 0xcdbba5 });
  // P2-144: shallow and half clear (it was 4 to 5 cm deep at 0.9 opacity: a rat in the trench read as a back and a tail).
  const water = kit.surface({ color: WATER.color, roughness: 0.12, metalness: 0.32, wet: false });
  water.transparent = true;
  water.opacity = WATER.opacity;
  water.depthWrite = false;

  // P2-119: every hand built mesh that never moves is merged by material at the end of the build (`mergeStaticMeshes`):
  // about 80 draw calls became about 15. Pass `dynamic: true` for a mesh that moves, blinks or changes later.
  const statics: THREE.Mesh[] = [];
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, opts: { cast?: boolean; receive?: boolean; rot?: V3; dynamic?: boolean } = {}): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (opts.rot) m.rotation.set(...opts.rot);
    m.castShadow = opts.cast ?? false;
    m.receiveShadow = opts.receive ?? true;
    root.add(m);
    if (!opts.dynamic) statics.push(m);
    return m;
  };

  /** One axis aligned solid: collider and the matching tiled visual. Big flat walls do not cast shadows (acne under the grazing key). */
  const solid = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface = 'concrete', cast = false): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
    const sx = max[0] - min[0];
    const sy = max[1] - min[1];
    const sz = max[2] - min[2];
    mesh(tiledBox(sx, sy, sz, tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast });
  };

  const T = DEN.wallThickness;
  /** Middle of the chamber along x (P2-066: the den is no longer centred on x 0). */
  const MID_X = (DEN.x0 + DEN.x1) / 2;
  const top = DEN.vaultTop + WALL_EXTRA;
  // ---- Floor: west and east of the trench, the trench bed in slime brick.
  solid([DEN.x0, -0.3, DEN.z0], [TRENCH.x0, 0, DEN.z1], concrete, 'floor_west', 'concrete');
  solid([TRENCH.x1, -0.3, DEN.z0], [DEN.x1, 0, DEN.z1], concreteEast, 'floor_east', 'concrete');
  solid([TRENCH.x0, -0.4, DEN.z0], [TRENCH.x1, -TRENCH.depth, DEN.z1], slime, 'trench_bed', 'water');
  // Ramp out of the trench at the north end: its top climbs from the bed at z = -1.4 to the floor at z = -2.
  {
    const run = TRENCH.rampZ1 - TRENCH.rampZ0;
    const ang = Math.atan(TRENCH.depth / run);
    const len = Math.hypot(run, TRENCH.depth);
    const mz = (TRENCH.rampZ0 + TRENCH.rampZ1) / 2;
    const my = -TRENCH.depth / 2;
    const w = TRENCH.x1 - TRENCH.x0;
    const thick = 0.04;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang);
    // The slab's top face passes through (mz, my); the centre sits half a thickness below along the slab normal.
    const nrm = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const cy = my - (nrm.y * thick) / 2;
    const cz = mz - (nrm.z * thick) / 2;
    colliders.push({ shape: 'box', pos: [(TRENCH.x0 + TRENCH.x1) / 2, cy, cz], half: [w / 2, thick / 2, len / 2], rot: [q.x, q.y, q.z, q.w], tag: 'trench_ramp', surface: 'concrete' });
    mesh(tiledBox(w, thick, len, tileOf('tex_concrete_wet')), concrete, [(TRENCH.x0 + TRENCH.x1) / 2, cy, cz], { rot: [ang, 0, 0] });
  }
  // Water in the trench, 1.5 cm deep over the bed (2 cm in rain).
  const waterPlane = mesh(new THREE.PlaneGeometry(TRENCH.x1 - TRENCH.x0, DEN.z1 - DEN.z0 - 0.02), water, [(TRENCH.x0 + TRENCH.x1) / 2, -TRENCH.depth + WATER.depth, 0], { rot: [-HALF_PI, 0, 0], receive: false, dynamic: true });
  waterPlane.renderOrder = 1;
  // The south end of the trench runs out through a brick culvert (drain_exit): the prefab `open_culvert` (P2-048) sits in a real
  // arched hole cut through the south wall, with the trench water running in under broken bars.
  const CULVERT_X = (TRENCH.x0 + TRENCH.x1) / 2;

  // ---- Outer walls (inner faces are what the camera sees). Gable ends are taller so the vault never shows daylight behind them.
  // Walls with openings (P2-048) are extruded with the opening's own outline cut through them; their colliders stay boxes.
  const holedWall = (min: V3, max: V3, facing: '+x' | '-x' | '+z' | '-z', holes: Array<{ x: number; z: number; y: number; outline: readonly Pt[] }>, mat: THREE.Material, tag: string): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface: 'concrete' }));
    mesh(holedSlab(wallSlab(min, max, facing, holes, tileForMaterial(mat))), mat, [0, 0, 0]);
  };
  solid([DEN.x0 - T, -0.3, DEN.z0 - T], [DEN.x1 + T, top, DEN.z0], brick, 'wall_north');
  holedWall([DEN.x0 - T, -0.3, DEN.z1], [DEN.x1 + T, top, DEN.z1 + T], '-z', [{ x: CULVERT_X, z: DEN.z1, y: -TRENCH.depth, outline: openingShape('open_culvert').cut }], brick, 'wall_south');
  holedWall([DEN.x0 - T, -0.3, DEN.z0], [DEN.x0, top, DEN.z1], '+x', [{ x: DEN.x0, z: MOUSE_HOLE_Z, y: 0, outline: openingShape('open_hole_brick').cut }], brick, 'wall_west');
  holedWall([DEN.x1, -0.3, DEN.z0], [DEN.x1 + T, top, DEN.z1], '-x', [{ x: DEN.x1, z: HATCH.z, y: 0, outline: openingShape('open_hatch_tunnel').cut }], brick, 'wall_east');
  // Brick pier with the arch opening over Miso's chest (the chest closes the opening up to 45 cm). The opening is a real
  // segmental arch (P2-048: no rectangular holes): the lintel comes down to the springing at the sides, the crown stays at
  // `archBottom`. Its collider is still the box above the crown (nobody reaches the haunches).
  solid([PIER.x0, 0, PIER.z0], [PIER.x1, top, PIER.z1], brickDark, 'pier');
  {
    const zc = (PIER.z1 + DEN.z1) / 2;
    const hw = (DEN.z1 - PIER.z1) / 2;
    const spring = PIER.archBottom - PIER_ARCH_RISE;
    const outer: Pt[] = [[-DEN.z1, top], [-DEN.z1, spring]];
    for (let i = 1; i < 24; i++) {
      const a = (i / 24) * Math.PI;
      outer.push([-(zc + hw * Math.cos(a)), spring + PIER_ARCH_RISE * Math.sin(a)]);
    }
    outer.push([-PIER.z1, spring], [-PIER.z1, top]);
    colliders.push(boxFromBounds([PIER.x0, PIER.archBottom, PIER.z1], [PIER.x1, top, DEN.z1], { tag: 'pier_lintel', surface: 'concrete' }));
    mesh(holedSlab({ facing: '+x', face: PIER.x1, s0: -DEN.z1, s1: -PIER.z1, t0: spring, t1: top, depth: PIER.x1 - PIER.x0, holes: [], tile: tileForMaterial(brickDark), outer }), brickDark, [0, 0, 0]);
    // Voussoirs: a ring of proud bricks round the arch on both faces.
    const vb = new PartBuilder();
    const n = 19;
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * Math.PI;
      const ex = Math.cos(a), ey = Math.sin(a);
      const nz = ex / hw, ny = ey / PIER_ARCH_RISE;
      const nl = Math.hypot(nz, ny);
      const z = zc + hw * ex + (nz / nl) * 0.05;
      const y = spring + PIER_ARCH_RISE * ey + (ny / nl) * 0.05;
      const tint = [0x9a6a58, 0x8a5e4c, 0xa87460][k % 3] as number;
      for (const x of [PIER.x1 + 0.008, PIER.x0 - 0.008]) vb.box('concrete', tint, [0.016, 0.1, 0.058], { at: [x, y, z], rot: [Math.atan2(nz / nl, ny / nl), 0, 0] });
    }
    for (const [mat, geo] of vb.build()) {
      const m = mesh(geo, propKit.material(mat), [0, 0, 0]);
      m.castShadow = false;
    }
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Vault: a segmental brick arch along x, seen from inside.
  const v = vaultShape();
  {
    const arc = v.radius * 2 * v.halfAngle;
    const g = new THREE.CylinderGeometry(v.radius, v.radius, DEN.x1 - DEN.x0, 40, 1, true, -HALF_PI - v.halfAngle, 2 * v.halfAngle);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const tile = tileOf('tex_sewer_brick_wet');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (arc / tile), uv.getY(i) * ((DEN.x1 - DEN.x0) / tile));
    g.rotateZ(-HALF_PI);
    const vault = new THREE.Mesh(g, (() => {
      const m = kit.surface({ texture: 'tex_sewer_brick_wet', tint: DEN_LOOK.vault, normalScale: DEN_LOOK.brickNormal });
      m.side = THREE.BackSide;
      return m;
    })());
    vault.position.set(MID_X, v.centerY, 0);
    vault.receiveShadow = true;
    geos.push(g);
    root.add(vault);
  }
  // Arch ribs over the pilasters, and the pilasters themselves (10 cm proud of the side walls).
  // P2-066: none over the drain (a north pilaster there would stand in the pantry shelf run); the east one moved with the room.
  const ribX = [-2.25, 4.55];
  for (const x of ribX) {
    const arcLen = 2 * v.halfAngle;
    const rib = new THREE.TorusGeometry(v.radius - 0.04, 0.05, 5, 28, arcLen);
    rib.rotateZ(HALF_PI - arcLen / 2);
    rib.rotateY(HALF_PI);
    projectUV(rib, tileOf('tex_sewer_brick_wet'));
    rib.translate(x, v.centerY, 0);
    mesh(rib, brickDark, [0, 0, 0]);
    for (const s of [-1, 1]) {
      const zc = s * (DEN.z1 - 0.05);
      solid([x - 0.14, 0, zc - 0.05], [x + 0.14, DEN.wallTop, zc + 0.05], brickDark, `pilaster_${s < 0 ? 'n' : 's'}_${x}`);
    }
  }
  // Pier rib: the pier is the thick arch of the chamber.
  {
    const arcLen = 2 * v.halfAngle;
    const rib = new THREE.TorusGeometry(v.radius - 0.04, 0.07, 5, 28, arcLen);
    rib.rotateZ(HALF_PI - arcLen / 2);
    rib.rotateY(HALF_PI);
    projectUV(rib, tileOf('tex_sewer_brick_wet'));
    rib.translate((PIER.x0 + PIER.x1) / 2, v.centerY, 0);
    mesh(rib, brickDark, [0, 0, 0]);
  }

  // ---- Flood marks: a faint old line in the present, a fresh brown tide mark in the past.
  {
    // P7-265: the stain's patches come from the den's wet concrete map (already loaded for the floor; no new texture).
    const stainTex = concrete.map;
    const FL = DEN_LOOK.flood;
    const bandMat = kit.track(
      new THREE.MeshStandardMaterial({
        map: stainTex,
        color: past ? 0x120a04 : 0x23201c,
        roughness: past ? 0.35 : 0.95,
        metalness: 0,
        transparent: true,
        opacity: past ? 0.7 : 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    const lineMat = kit.track(
      // P4-026: the past's silt line is a dull khaki (a pale one read as a white zigzag scribble on the dark brick at night).
      new THREE.MeshStandardMaterial({ map: stainTex, color: past ? 0x4a4030 : 0x221d18, roughness: 0.8, transparent: true, opacity: past ? 0.4 : 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    // The near detail first: softenMap replaces `map_fragment`, the detail inserts after it (the other order drops the detail).
    for (const m of [bandMat, lineMat]) {
      if (detailOn()) useDetail(m);
      softenMap(m, FL.soften);
    }
    const level = past ? 0.62 : 0.5;
    const walls: Array<{ len: number; pos: V3; yaw: number }> = [
      { len: DEN.x1 - DEN.x0, pos: [MID_X, 0, DEN.z0 + 0.003], yaw: 0 },
      { len: DEN.x1 - DEN.x0, pos: [MID_X, 0, DEN.z1 - 0.003], yaw: Math.PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x0 + 0.003, 0, 0], yaw: HALF_PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x1 - 0.003, 0, 0], yaw: -HALF_PI },
    ];
    walls.forEach((w, i) => {
      const body = floodBandGeometry(w.len, level, 0.05, i * 3.1, FL.tile);
      const line = floodBandGeometry(w.len, level + 0.025, 0.05, i * 3.1, FL.tile);
      // The line is only the top 2.5 cm: lift its bottom edge to the body top by sharing the wobble and shifting the base.
      const lp = line.getAttribute('position') as THREE.BufferAttribute;
      const bp = body.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < lp.count; k += 2) lp.setY(k, bp.getY(k + 1) - 0.002);
      mesh(body, bandMat, w.pos, { rot: [0, w.yaw, 0], receive: false });
      mesh(line, lineMat, w.pos, { rot: [0, w.yaw, 0], receive: false });
    });
  }

  // ---- P4-012 rising water (M28, GAME.md "Chapter 3 systems": Rising water): a still water sheet over the whole floor at the
  // level (the den water look: dark and glossy, a faint teal glow; nearly opaque and darker than the floor, so it reads as
  // water over the floor's mud and puddles in the past's sepia too, where a lighter sheet matched the floor) and where it meets the walls a pale scum line with a band
  // of wet brick over it: the mark the player reads how high it has come. Hidden while the room is dry; drawn by
  // `risingWater.show` (the runtime's `WaterLevel`), eased in `update`.
  const rising = { level: 0, shown: 0 };
  // It writes depth (drawn after the opaque room, it still shows what is under it), so the puddles, damp patches and the
  // trench water under it, drawn later, stay under the water instead of showing through it.
  const riseMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0c1513, roughness: 0.12, metalness: 0, emissive: 0x1fb0a6, emissiveIntensity: 0.05, transparent: true, opacity: 0.78, depthWrite: true }));
  const risePlane = mesh(new THREE.PlaneGeometry(DEN.x1 - DEN.x0 - 0.004, DEN.z1 - DEN.z0 - 0.004), riseMat, [MID_X, 0, 0], { rot: [-HALF_PI, 0, 0], receive: false, dynamic: true });
  risePlane.name = 'den_rising_water';
  risePlane.renderOrder = 2;
  const riseLineMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xddd3b2, roughness: 0.9, emissive: 0x6a6252, emissiveIntensity: 0.35, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  const riseWetMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0c0907, roughness: 0.3, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  const riseMarks: THREE.Mesh[] = [];
  {
    const walls: Array<{ len: number; pos: V3; yaw: number }> = [
      { len: DEN.x1 - DEN.x0, pos: [MID_X, 0, DEN.z0 + 0.004], yaw: 0 },
      { len: DEN.x1 - DEN.x0, pos: [MID_X, 0, DEN.z1 - 0.004], yaw: Math.PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x0 + 0.004, 0, 0], yaw: HALF_PI },
      { len: DEN.z1 - DEN.z0, pos: [DEN.x1 - 0.004, 0, 0], yaw: -HALF_PI },
    ];
    walls.forEach((w, i) => {
      const wet = mesh(floodBandGeometry(w.len, 0.03, 0.012, i * 2.3 + 1), riseWetMat, w.pos, { rot: [0, w.yaw, 0], receive: false, dynamic: true });
      const line = mesh(floodBandGeometry(w.len, 0.02, 0.004, i * 1.7), riseLineMat, w.pos, { rot: [0, w.yaw, 0], receive: false, dynamic: true });
      wet.userData['riseOffset'] = 0.002;
      line.userData['riseOffset'] = -0.008;
      riseMarks.push(wet, line);
    });
  }
  // P4-026: ripples, glints and a pale foam rim on the walls over the sheet (the water's surface reads under the sepia).
  const risingFx = createRisingFx(geos, (m) => kit.track(m), [MID_X, (DEN.z0 + DEN.z1) / 2], [DEN.x1 - DEN.x0 - 0.004, DEN.z1 - DEN.z0 - 0.004]);
  root.add(risingFx.mesh);
  // While dry the sheet and the marks wait under the floor (drawn, so their programs compile with the region's).
  const showRising = (shown: number, t: number): void => {
    const on = shown > 0.002;
    const y = on ? shown + Math.sin(t * 0.9) * 0.0012 : -0.6;
    risePlane.position.y = y;
    risingFx.update(t, on ? Math.min(1, shown / 0.03) : 0, y);
    // Deeper water hides more of the floor (a flat sheet otherwise looks the same at any depth).
    riseMat.opacity = 0.62 + 0.3 * Math.min(1, shown / DEN_FLOOD.to);
    for (const m of riseMarks) m.position.y = y + (m.userData['riseOffset'] as number);
  };
  showRising(0, 0);

  // ---- Wet pipe across the drain (M01 beat 4). P2-066: a 6 cm balance line (`DEN_BALANCE` wet_pipe) 2.6 m long over the 2.2 m
  // drain, its top 1.5 cm over the floor, the ends half sunk into both banks so the rat walks onto it. Two iron saddles on
  // posts hold it over the water. Nothing stands on its top (the paws walk there): no collars, the bolts are on the underside.
  // P2-144: the collider fills the drain under it (bed to just under the top), so nobody walks under the pipe in the trench.
  const pipeY = BRIDGE.topH - BRIDGE.radius;
  const pipeBox = (): ColliderDesc => boxFromBounds([TRENCH.x0, -TRENCH.depth, BRIDGE.z - BRIDGE.radius], [TRENCH.x1, BRIDGE.topH - 0.005, BRIDGE.z + BRIDGE.radius], { tag: 'wet_pipe', surface: 'metal' });
  {
    const len = BRIDGE.x1 - BRIDGE.x0;
    const g = new THREE.CylinderGeometry(BRIDGE.radius, BRIDGE.radius, len, 18);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.25, uv.getY(i) * (len / tileOf('tex_metal_rust')));
    g.rotateZ(HALF_PI);
    const cx = (BRIDGE.x0 + BRIDGE.x1) / 2;
    mesh(g, rust, [cx, pipeY, BRIDGE.z], { cast: true });
    colliders.push(pipeBox());
    const sb = new PartBuilder();
    for (const x of [TRENCH.x0 + (TRENCH.x1 - TRENCH.x0) / 3, TRENCH.x0 + (2 * (TRENCH.x1 - TRENCH.x0)) / 3]) {
      // A flat iron post from the drain bed to the pipe, and a strap round the pipe's lower half with a bolt each side.
      const postH = pipeY - BRIDGE.radius + TRENCH.depth;
      sb.box('rust', 0x8a6a58, [0.012, postH, 0.03], { at: [x, -TRENCH.depth + postH / 2, BRIDGE.z] });
      sb.box('rust', 0x7a5c4c, [0.05, 0.006, 0.05], { at: [x, -TRENCH.depth + 0.003, BRIDGE.z] });
      const strap = new THREE.TorusGeometry(BRIDGE.radius + 0.003, 0.0035, 5, 12, Math.PI);
      strap.rotateZ(Math.PI); // the lower half
      strap.rotateY(HALF_PI);
      mesh(strap, rust, [x, pipeY, BRIDGE.z], { cast: true });
      for (const s of [-1, 1]) sb.sphere('rust', 0x5a4a40, 0.0045, { at: [x, pipeY - 0.006, BRIDGE.z + s * (BRIDGE.radius + 0.004)] }, 6);
    }
    // Green slime on the underside where it drips (a long thin smear under the middle).
    sb.box('rust', 0x3e5a3a, [len * 0.5, 0.004, 0.02], { at: [cx, pipeY - BRIDGE.radius + 0.002, BRIDGE.z] });
    for (const [mat, geo] of sb.build()) mesh(geo, propKit.material(mat), [0, 0, 0], { cast: true });
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Hub crate lid over the drain (P2-144, HUB_PLANK): built hidden, shown with its collider on `den:plank` (the den hub).
  // Three weathered slats along x on two battens that hang just inside the trench walls, nail heads over the battens, one
  // slat split short at its east end.
  const plankMeshes: THREE.Mesh[] = [];
  let plankOn = false;
  let setPlank: ((on: boolean) => void) | null = null;
  const plankCollider: ColliderDesc = boxFromBounds([HUB_PLANK.x0, 0, HUB_PLANK.z0], [HUB_PLANK.x1, HUB_PLANK.top, HUB_PLANK.z1], { tag: 'hub_plank', surface: 'wood' });
  {
    const pb = new PartBuilder();
    const P = HUB_PLANK;
    const n = 5;
    const gap = 0.01;
    const w = (P.z1 - P.z0 - gap * (n - 1)) / n;
    const th = P.top;
    const cx = (P.x0 + P.x1) / 2;
    const tints = [0xb39a7c, 0x9f8768, 0xa99070];
    for (let i = 0; i < n; i++) {
      const z = P.z0 + w / 2 + i * (w + gap);
      const short = i === 1 ? 0.05 : 0;
      const len = P.x1 - P.x0 - short;
      pb.box('wood', tints[i] ?? 0xa99070, [len, th, w], { at: [cx - short / 2, th / 2, z] });
      // The split end: a sliver of the missing piece still hangs on.
      if (short > 0) pb.box('wood', 0x8f7a5e, [short * 0.6, th * 0.8, w * 0.35], { at: [P.x1 - short * 0.3, th * 0.4, z - w * 0.3], rot: [0, 0.12, 0] });
    }
    // P2-066: the drain is 2.2 m wide, so two more battens stand on stub posts in the water.
    const third = (TRENCH.x1 - TRENCH.x0) / 3;
    for (const bx of [TRENCH.x0 + third, TRENCH.x0 + 2 * third]) for (const s of [-1, 1]) pb.box('wood', 0x6f5c44, [0.024, TRENCH.depth - 0.016, 0.024], { at: [bx, -TRENCH.depth / 2 - 0.008, (P.z0 + P.z1) / 2 + s * (P.z1 - P.z0) * 0.3] });
    for (const bx of [TRENCH.x0 + 0.025, TRENCH.x0 + third, TRENCH.x0 + 2 * third, TRENCH.x1 - 0.025]) {
      pb.box('wood', 0x7f6a50, [0.024, 0.016, P.z1 - P.z0 - 0.01], { at: [bx, -0.008, (P.z0 + P.z1) / 2] });
      for (let i = 0; i < n; i++) {
        const z = P.z0 + w / 2 + i * (w + gap);
        for (const dz of [-w * 0.25, w * 0.25]) pb.cyl('rust', 0x5a4a40, 0.0026, 0.0026, 0.0016, { at: [bx, th + 0.0006, z + dz] }, 8);
      }
    }
    for (const [mat, geo] of pb.build()) {
      const m = mesh(geo, propKit.material(mat), [0, 0, 0], { cast: true, receive: true, dynamic: true });
      m.visible = false;
      plankMeshes.push(m);
    }
  }

  // Flood sheet: when M01 floods the trench, water runs over the top of the pipe (a thin translucent half shell).
  const floodSheetMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x5fe0d0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const floodSheet = (() => {
    const len = BRIDGE.x1 - BRIDGE.x0 - 0.04;
    const g = new THREE.CylinderGeometry(BRIDGE.radius + 0.005, BRIDGE.radius + 0.005, len, 18, 1, true, 0, Math.PI);
    g.rotateZ(HALF_PI);
    const m = mesh(g, floodSheetMat, [(BRIDGE.x0 + BRIDGE.x1) / 2, BRIDGE.topH - BRIDGE.radius, BRIDGE.z], { receive: false, dynamic: true });
    m.renderOrder = 2;
    m.visible = false;
    return m;
  })();
  const pipeCollider: ColliderDesc = pipeBox();
  const flood = { level: 0, shown: 0, blocked: false };
  const floodFx = createFloodFx(root, geos, (m) => kit.track(m));

  // ---- Kitchen pipe: a tee on the north wall whose mouth is the way up to Hotaru Ramen (anchor kitchen_pipe).
  {
    const x = KITCHEN_PIPE.x;
    const z0 = KITCHEN_PIPE.z;
    const branch = new THREE.CylinderGeometry(0.085, 0.085, 0.22, 16, 1, true);
    branch.rotateX(HALF_PI);
    // Outside only (P2-048 attempt 3): the liner below is the inside now, and a double sided branch showed its top through
    // the elbow where the pipe turns up.
    // P2-119: the same surface as `rust` (it was a second identical material), so it merges with the other rusty pipes.
    mesh(branch, rust, [x, 0.085, z0 + 0.11], { cast: true });
    // Inside the mouth (P2-048): a rusty liner darkening toward the elbow, a damp line on the bottom and a warm glint where
    // the riser turns up toward the kitchen, instead of a flat black disc.
    {
      const pb = new PartBuilder();
      roundTunnel(pb, 0.079, 0.085, 0.19, { mat: 'rust', color: 0xd0b098, taper: 1, turn: { dir: 'up', straight: 0.045, radius: 0.1, angle: Math.PI / 2, tail: 0.08 }, backGlow: 0xa0602a, spill: 0.45, grit: false, seed: 7 });
      for (const [mat, geo] of pb.build()) mesh(geo, propKit.material(mat), [x, 0, z0 + 0.22], { receive: true });
    }
    const rim = new THREE.TorusGeometry(0.087, 0.009, 6, 20);
    mesh(rim, steel, [x, 0.085, z0 + 0.22], { cast: true });
    // The riser starts at the top of the branch (P2-048: it used to run down through the branch and was what you saw in
    // the mouth instead of the pipe's inside); the tee's crown is a short collar.
    // Open ended (P2-048 attempt 3): the branch's elbow turns up inside the riser, and a closed riser's bottom cap would
    // show from inside the elbow as a lit disc.
    const rise = new THREE.CylinderGeometry(0.07, 0.07, 2.135, 14, 1, true);
    mesh(rise, rust, [x, 0.17 + 2.135 / 2, z0 + 0.075], { cast: true });
    const collar = new THREE.CylinderGeometry(0.078, 0.086, 0.03, 14, 1, true);
    mesh(collar, rust, [x, 0.165, z0 + 0.075], { cast: true });
    for (const y of [0.55, 1.1, 1.65]) {
      const strap = new THREE.TorusGeometry(0.073, 0.006, 5, 14);
      strap.rotateX(HALF_PI);
      mesh(strap, steel, [x, y, z0 + 0.075]);
    }
    colliders.push(boxFromBounds([x - 0.085, 0, z0], [x + 0.085, 0.17, z0 + 0.22], { tag: 'kitchen_pipe', surface: 'metal' }));
    colliders.push(boxFromBounds([x - 0.07, 0.17, z0], [x + 0.07, 1.9, z0 + 0.145], { tag: 'kitchen_pipe_rise', surface: 'metal' }));
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- P2-066 traversal routes (layout.ts SHELVES, LED_STRING, SOFT_ROUTE; regions.json den notes).
  /** A box collider turned by `yaw` about y (for the soft runner's segments). */
  const yawBox = (cx: number, cy: number, cz: number, half: [number, number, number], yaw: number, tag: string, surface: Surface): ColliderDesc => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    return { shape: 'box', pos: [cx, cy, cz], half, rot: [q.x, q.y, q.z, q.w], tag, surface };
  };
  {
    const rb = new PartBuilder();
    // Pantry shelf run: three boards on iron brackets along the north wall over the drain, Miso's spare jars at the back.
    const depth = SHELF.z1 - SHELF.z0;
    const zc = (SHELF.z0 + SHELF.z1) / 2;
    const jarColors = [0x6a8a5a, 0x9a6a3a, 0x7a8aa0, 0xa0583a];
    SHELVES.forEach((sh, i) => {
      const len = sh.x1 - sh.x0;
      const cx = (sh.x0 + sh.x1) / 2;
      rb.box('wood', i === 1 ? 0xc8b08e : 0xd2bd9c, [len, SHELF.thick, depth], { at: [cx, sh.top - SHELF.thick / 2, zc] });
      // A darker front lip so the edge reads from the floor.
      rb.box('wood', 0x9c8462, [len, SHELF.thick + 0.004, 0.012], { at: [cx, sh.top - SHELF.thick / 2 - 0.002, SHELF.z1 - 0.006] });
      for (const bx of [sh.x0 + 0.07, sh.x1 - 0.07]) {
        rb.box('steel', 0x4a4e56, [0.012, 0.13, 0.012], { at: [bx, sh.top - SHELF.thick - 0.065, SHELF.z0 + 0.006] });
        rb.box('steel', 0x4a4e56, [0.012, 0.012, depth * 0.8], { at: [bx, sh.top - SHELF.thick - 0.006, SHELF.z0 + depth * 0.4] });
        rb.box('steel', 0x4a4e56, [0.01, 0.012, depth * 0.85], { at: [bx, sh.top - SHELF.thick - 0.07, SHELF.z0 + depth * 0.36], rot: [0.72, 0, 0] });
      }
      // Two or three jars with bottle cap lids against the wall, clear of the 8 cm the rat runs along (z -1.89 +- 4 cm).
      for (let k = 0; k < 2 + (i % 2); k++) {
        const x = sh.x0 + 0.12 + k * ((len - 0.24) / Math.max(1, 1 + (i % 2)));
        const h = 0.06 + 0.02 * ((i + k) % 2);
        rb.lathe('glass', pick(jarColors, i * 3 + k), [[0, 0], [0.022, 0], [0.025, 0.01], [0.025, h - 0.012], [0.017, h - 0.004], [0.014, h], [0, h]], { at: [x, sh.top, SHELF.z0 + 0.03] }, 10);
        rb.cyl('metal', pick([0xe2382b, 0xd9b98a, 0xc0c4cc], i + k), 0.0145, 0.0145, 0.006, { at: [x, sh.top + h + 0.003, SHELF.z0 + 0.03] }, 12);
      }
      colliders.push(boxFromBounds([sh.x0, sh.top - SHELF.thick, SHELF.z0], [sh.x1, sh.top, SHELF.z1], { tag: sh.id, surface: 'wood' }));
    });
    // The soft route (M01 beat 5): a worn indigo runner from the pipe to the hatch and a folded towel by the hatch. Cloth steps
    // are a quarter of a concrete step, so walking here does not wake the pups either side.
    const R = SOFT_ROUTE;
    const runnerMat = kit.surface({ texture: 'tex_laundry_cloth', tint: DEN_LOOK.runner[0], wet: false });
    const runnerMat2 = kit.surface({ texture: 'tex_laundry_cloth', tint: DEN_LOOK.runner[1], wet: false });
    for (let i = 0; i + 1 < R.runner.length; i++) {
      const a = R.runner[i] as [number, number];
      const b = R.runner[i + 1] as [number, number];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + (i + 2 < R.runner.length ? R.width * 0.3 : 0);
      const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      const cx = (a[0] + b[0]) / 2;
      const cz = (a[1] + b[1]) / 2;
      const t = R.top - i * 0.0005;
      // P7-324: woven cloth (the laundry cloth map tinted a faded indigo, matt, 50 cm a repeat), was a flat vertex coloured box
      // that read as a blue slab with a plastic sheen in the rain look.
      mesh(tiledBox(len, t, R.width, 0.5), i === 0 ? runnerMat : runnerMat2, [cx, t / 2, cz], { rot: [0, yaw, 0] });
      // Faded woven bands across it every 45 cm (an old tenugui pattern, grey with dirt, not white).
      for (let k = 0.22; k < len - 0.1; k += 0.45) {
        const u = k - len / 2;
        rb.box('cloth', 0x6e6a5e, [0.014, t + 0.0006, R.width * 0.96], { at: [cx + Math.cos(yaw) * u, (t + 0.0006) / 2, cz - Math.sin(yaw) * u], rot: [0, yaw, 0] });
      }
      colliders.push(yawBox(cx, t / 2, cz, [len / 2, t / 2, R.width / 2], yaw, `soft_runner_${i}`, 'cloth'));
      // P7-324: frayed threads off the runner's two outer ends.
      for (const end of [i === 0 ? -1 : 0, i + 2 === R.runner.length ? 1 : 0]) {
        if (!end) continue;
        const ex = cx + Math.cos(yaw) * end * len / 2;
        const ez = cz - Math.sin(yaw) * end * len / 2;
        for (let k = 0; k < 9; k++) {
          const v = -R.width / 2 + 0.014 + (k * (R.width - 0.028)) / 8;
          const fl = 0.01 + 0.008 * Math.abs(hashNoise(k, i, end, 7));
          const ux = ex + Math.cos(yaw) * end * (fl / 2 - 0.002) + Math.sin(yaw) * v;
          const uz = ez - Math.sin(yaw) * end * (fl / 2 - 0.002) + Math.cos(yaw) * v;
          rb.box('cloth', 0x3c4664, [fl, 0.0008, 0.0014], { at: [ux, 0.0004, uz], rot: [0, yaw + 0.3 * hashNoise(k, 3, i, 7), 0] });
        }
      }
    }
    const tw = R.towel;
    // P7-326: woven cloth (the runner's laundry cloth map, a faded ochre, matt), with its folded edge rolled along the room
    // side. It was a flat pale vertex coloured box that read as a white board, a sheen on the wet floor, under the hatch lamp.
    const towelMat = kit.surface({ texture: 'tex_laundry_cloth', tint: DEN_LOOK.towel, wet: false });
    mesh(tiledBox(tw.x1 - tw.x0, TOWEL_TOP, tw.z1 - tw.z0, 0.4), towelMat, [(tw.x0 + tw.x1) / 2, TOWEL_TOP / 2, (tw.z0 + tw.z1) / 2]);
    rb.cyl('cloth', 0x7c705c, TOWEL_TOP * 0.62, TOWEL_TOP * 0.62, tw.z1 - tw.z0 - 0.004, { at: [tw.x0 + 0.003, TOWEL_TOP * 0.55, (tw.z0 + tw.z1) / 2], rot: [HALF_PI, 0, 0] }, 8);
    rb.box('cloth', 0x6e3a30, [tw.x1 - tw.x0 + 0.002, 0.0085, 0.025], { at: [(tw.x0 + tw.x1) / 2, 0.004, tw.z0 + 0.06] });
    colliders.push(boxFromBounds([tw.x0, 0, tw.z0], [tw.x1, TOWEL_TOP, tw.z1], { tag: 'soft_towel', surface: 'cloth' }));
    if (!past) {
      // Denki's LED bead string (a balance line): a black wire tied at the bench's front corner, beads hanging under it (the paws
      // walk the top), tied off on a chopstick post that stands in a thimble of bottle caps by the hatch.
      const [ax, ay, az] = LED_STRING.from;
      const [bx, by, bz] = LED_STRING.to;
      const steps = Math.round(Math.hypot(bx - ax, bz - az) / 0.055);
      const pts: V3[] = [];
      for (let i = 0; i <= steps + 1; i++) {
        const t = i / steps;
        const x = i <= steps ? ax + (bx - ax) * t : LED_POST.x;
        const z = i <= steps ? az + (bz - az) * t : LED_POST.z;
        const y = i <= steps ? ay + (by - ay) * t : LED_POST.top - 0.008;
        pts.push([x, y, z]);
      }
      rb.tube('rubber', 0x181a1f, pts, LED_STRING.radius, undefined, 5, steps * 2);
      const beadColors = [0xff3d8b, 0x2ee6d6, 0xffb347, 0x7dff6a];
      for (let i = 1; i < steps; i++) {
        const p = pts[i] as V3;
        rb.cyl('plastic', 0xe8e8e8, 0.0035, 0.0035, 0.004, { at: [p[0], p[1] - 0.006, p[2]] }, 8);
        rb.sphere('glow', pick(beadColors, i), 0.0048, { at: [p[0], p[1] - 0.011, p[2]] }, 6);
      }
      // The tie at the bench: a knot and a nail in the board's front edge.
      rb.sphere('rubber', 0x181a1f, 0.006, { at: [ax, ay, az] }, 6);
      rb.cyl('steel', 0x8c9098, 0.002, 0.002, 0.02, { at: [ax, BENCH_TOP - 0.008, az + 0.035] }, 5);
      // The post: a chopstick in a thimble full of caps.
      rb.cyl('wood', 0xe0c88e, 0.0035, 0.005, LED_POST.top, { at: [LED_POST.x, LED_POST.top / 2, LED_POST.z] }, 6);
      rb.lathe('metal', 0xd4d4dc, [[0, 0.03], [0.012, 0.027], [0.014, 0.005], [0.016, 0], [0, 0]], { at: [LED_POST.x, 0, LED_POST.z] }, 12);
      rb.sphere('rubber', 0x181a1f, 0.005, { at: [LED_POST.x, LED_POST.top - 0.008, LED_POST.z] }, 6);
      colliders.push(boxFromBounds([LED_POST.x - 0.016, 0, LED_POST.z - 0.016], [LED_POST.x + 0.016, 0.03, LED_POST.z + 0.016], { tag: 'led_post_base', surface: 'metal' }));
      colliders.push(boxFromBounds([LED_POST.x - 0.005, 0.03, LED_POST.z - 0.005], [LED_POST.x + 0.005, LED_POST.top, LED_POST.z + 0.005], { tag: 'led_post', surface: 'wood' }));
    }
    for (const [mat, geo] of rb.build()) mesh(geo, propKit.material(mat), [0, 0, 0], { cast: mat !== 'cloth' && mat !== 'glow', receive: true });
  }
  // The balance lines of this build (the flood takes the wet pipe out of the list while it covers it; no LED string in the past).
  const balanceLines = DEN_BALANCE.filter((l) => !(past && l.id === 'led_string'));
  const wetPipeLine = balanceLines.find((l) => l.id === 'wet_pipe');

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Props: every placement goes through one batch (instanced when repeated, merged otherwise).
  const batch = new PropBatch(propKit, { origin: [DEN.x0, DEN.z0], cell: 20 });
  const place: Placement[] = [];
  const at = (id: string, x: number, y: number, z: number, yaw = 0, extra: Partial<Placement> = {}): void => {
    place.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  at('den_shrine', SHRINE.cx, 0, SHRINE.cz);
  at('den_chest', CHEST.cx, 0, CHEST.cz);
  // P4-059: Miso's stock on the chest up into the arch (present): the chest top is no hop over the drawer slot.
  if (!past) at('den_chest_stock', CHEST.cx, CHEST.height, CHEST.cz);
  at('den_stove', STOVE.cx, 0, STOVE.cz);
  at('den_pantry', PANTRY.cx, 0, PANTRY.cz);
  at('den_stall', STALL.cx, 0, STALL.cz);
  at(past ? 'den_bench_past' : 'den_bench', BENCH.cx, 0, BENCH.cz);
  at('den_tetsu_mat', TETSU.cx, 0, TETSU.cz);
  at('den_wardrobe', WARDROBE.cx, 0, WARDROBE.cz, HALF_PI);
  // P7-303: the doormat lies on the soft route's towel (it was under it, its border poking through).
  at('den_hatch', HATCH.x, TOWEL_TOP, HATCH.z, -HALF_PI);
  // Openings (P2-048): the tunnel behind the hatch, the culvert at the trench's south end, a gnawed hole in Haru's room.
  at('open_hatch_tunnel', HATCH.x, 0, HATCH.z, -HALF_PI);
  at('open_culvert', CULVERT_X, -TRENCH.depth, DEN.z1, Math.PI);
  at('open_hole_brick', DEN.x0, 0, MOUSE_HOLE_Z, HALF_PI);
  at('den_lantern', STALL.cx + 0.2, 0.5, STALL.cz - 0.19);
  at('den_lantern', STOVE.cx + 0.45, 1.1, STOVE.cz + 0.45, 0, { scale: 0.8 });
  at('den_lantern', -1.75, 1.05, 0.35, 0.6, { scale: 1.2 });
  at('den_led_garland', BENCH.cx - 0.1, 1.85, -0.95);
  at('den_led_garland', BENCH.cx - 0.1, 1.95, 0.6);
  // Receipt nests: Haru's bed, two spare ones in the west room, three pups' nests by the hatch.
  at('den_nest', NESTS.haru.x, 0, NESTS.haru.z, 0.3, { scale: HARU_NEST_SCALE });
  for (const [i, n] of NESTS.extra.entries()) at('den_nest', n.x, 0, n.z, i * 1.9, { scale: 0.8 });
  for (const [i, n] of NESTS.pups.entries()) at('den_nest', n.x, 0, n.z, i * 2.3, { scale: 0.62, tint: i === 1 ? 0xe8dccc : 0xffffff });
  // Sleeping pups in the nests by the hatch: real actors with a wake meter (M01 sneaks past them). The noise bus is
  // attached in onPhysics, so until then they just sleep.
  const pups = new PupGroup(
    NESTS.pups.map((n, i) => {
      const d = DEN_PUPS[i] ?? DEN_PUPS[0];
      return { id: d.id, pos: [n.x, PUP_BELLY_Y, n.z] as [number, number, number], yaw: d.yaw, look: denPupLook(i) };
    }),
  );
  root.add(pups.object);
  disposers.push(() => pups.dispose());
  // A sleeping pup is a small solid lump: the rat goes around it, never through it.
  const pupColliders = NESTS.pups.map((n) => boxFromBounds([n.x - 0.06, PUP_BELLY_Y, n.z - 0.06], [n.x + 0.06, PUP_BELLY_Y + 0.045, n.z + 0.06], { tag: 'pup', surface: 'cloth' }));
  colliders.push(...pupColliders);
  // P4-032: M28 takes the nest pups out (its own pups are carried); `cutsceneStage({nestPups})` below.
  let physApi: RegionPhysicsApi | null = null;
  let nestPupsOn = true;
  const showNestPups = (on: boolean): void => {
    if (on === nestPupsOn) return;
    nestPupsOn = on;
    pups.object.visible = on;
    if (on) {
      if (physApi) {
        physApi.addStatics(pupColliders);
        pups.attach(physApi.bus);
      }
    } else {
      physApi?.removeStatics('pup');
      pups.detach();
    }
  };
  // Candles: nest, shrine pair, and the little one on Tetsu's mat; stove side caps and cans as hiding cover.
  // The nest candle (P2-114): just past Haru's nest on the opening view's right, so its flame is in frame behind her (the
  // warm rim on her is the follow rim light, `rim` below: the den keeps its 9 point lights). Off her walk to the ladder.
  at('candle_stub', NEST_CANDLE.x, 0, NEST_CANDLE.z);
  // P7-244: the shrine's candle pair stands up on the thread spools (`SHRINE_TOP`), taller, so the flames show over the dais.
  for (const sx of [-1, 1]) at('candle_stub', SHRINE.cx + sx * SHRINE_TOP.candleX, SHRINE.h + SHRINE_TOP.candleY, SHRINE.cz + SHRINE_TOP.candleZ, 0, { scale: 1.3 });
  at('candle_stub', TETSU.cx + 0.35, TETSU.top, TETSU.cz + 0.22, 0, { scale: 0.8 });
  // (P2-142: clear of the trench edge at 0.45.) P2-066: against the pantry's west half (x 0.12 to 0.26), so the run up to
  // the pantry shelf run (x 0.36) is clear and the M02 walk to the kitchen pipe (x 0) passes them by 5 cm.
  for (const [i, p] of ([[0.15, -1.68], [0.24, -1.6], [0.2, -1.5]] as const).entries()) at('can_drink', p[0], 0, p[1], i * 2, { tint: i === 1 ? 0xe0a040 : 0xd8433a, rot: i === 2 ? [0, 0, HALF_PI] : [0, 0, 0] });
  place.push({ id: 'trash_bag', pos: [-2.7, 0, 1.78], yaw: 0.4, scale: 0.42 });
  // Denki's LED bead strings lie across his bench (modern: dropped in the past).
  at('led_beads', BENCH.cx - 0.05, 0.23, BENCH.cz - 0.05, 0.3);
  at('cable_coil', BENCH.cx - 0.3, 0.23, BENCH.cz + 0.08, 0.5, { scale: 0.35 });
  // Chopsticks, bowls and loose thimbles around Miso's corner; coins and a bundle of rubber bands at the shop.
  // P7-209: toned down (a placement tint): by the stove's fire they glowed hot in M02's outro close shots.
  at('chopsticks', STOVE.cx + 0.1, 0, STOVE.cz + 0.4, 0.4, { tint: 0xa8a098 });
  at('bowl_ramen', STOVE.cx + 0.28, 0, STOVE.cz + 0.5, 0, { scale: 0.45, tint: 0xa8a098 });
  // P2-135: the thimble and the matchbox lie beside the shop puddle, not in it (a red box in the water read as blood).
  at('thimble', -0.34, 0, 0.72, 0.0);
  at('coin', -0.3, 0, 1.2, 0.5);
  at('coin_stack', -0.2, 0, 1.18);
  at('matchbox', -0.42, 0, 0.98, 0.9);
  at('rubber_band', 0.2, 0, 1.1, 0.4);
  // The shrine gets its own coin.
  at('coin', SHRINE.cx + 0.05, 0, SHRINE.cz + 0.55, 0.3);
  // P7-281: the clan's small things on the hub floor and the north wall over the shelves and the bench (`dressing.ts`).
  if (!past) place.push(...denDressing());

  // Clutter: seeded scatter of the den theme (caps, coins, steel balls, receipts) around the furniture.
  const clutter = scatter({
    seed: past ? 'den_past' : 'den_present',
    area: { min: [DEN.x0 + 0.08, DEN.z0 + 0.08], max: [DEN.x1 - 0.08, DEN.z1 - 0.08] },
    theme: 'den',
    density: past ? 3.2 : 5.2,
    avoid: SCATTER_AVOID,
    avoidMargin: 0.04,
  });
  const split = splitScatter(clutter);
  place.push(...split.props);
  batch.placeAll(eraFilter(place, past ? 'past' : 'present', (id) => propKit.def(id)));
  await batch.prebuild(ctx.slice);
  const built = await batch.buildSliced(ctx.slice); // P7-272: the merge spread over frames in a background build
  root.add(built.group);
  colliders.push(...built.colliders);
  disposers.push(() => built.dispose());
  // P2B-027: Miso's stall skirt and its awning's valance stir in the den's draught (one wind mesh, its own cloth material;
  // the den is sheltered: 0.1 of the open alley's wind). The hatch towel and the runner are walked on and stay still.
  const wind = new WindSet('den', variant.weather);
  {
    const wg = new WindGeometry();
    stallCloth().forEach((c, i) => addWindPiece(wg, c.id, c.id.startsWith('stall_valance') ? 'valance' : 'skirt', { at: [STALL.cx, 0, STALL.cz] }, { pivot: c.pivot, axis: c.axis, phase: 0.4 + i * 0.45, oneSided: c.oneSided }, c.build));
    const m = wind.addMesh(wg, propKit.ownMaterial('cloth', 'wind'), 'wind_stall', true);
    if (m) root.add(m);
  }

  // Cords: the middle lantern hangs from the vault, the garlands from hooks in it.
  {
    const cordMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x14130f }));
    const cord = (x: number, z: number, y0: number): void => {
      const y1 = ceilingAt(z) + 0.01;
      const g = new THREE.CylinderGeometry(0.0015, 0.0015, y1 - y0, 4);
      mesh(g, cordMat, [x, (y0 + y1) / 2, z], { receive: false });
    };
    cord(STOVE.cx + 0.45, STOVE.cz + 0.45, 1.1 + 0.08 * 0.8);
    cord(-1.75, 0.35, 1.05 + 0.098 * 1.2);
    cord(STALL.cx + 0.2, STALL.cz - 0.19, 0.5 + 0.098);
    // P2-066: the bare bulb over the drain (its light is the flood light, floodFx).
    cord(DRAIN_LAMP.x, DRAIN_LAMP.z, DRAIN_LAMP.y + 0.035);
    if (!past) {
      for (const dx of [-0.9, 0.7]) {
        cord(BENCH.cx + dx, -0.95, 1.85 + 0.156);
        cord(BENCH.cx + dx, 0.6, 1.95 + 0.156);
      }
    }
  }

  {
    const bb = new PartBuilder();
    bb.cyl('metal', 0x3a3a40, 0.009, 0.009, 0.022, { at: [DRAIN_LAMP.x, DRAIN_LAMP.y + 0.024, DRAIN_LAMP.z] }, 10);
    bb.sphere('glow', 0xffc890, 0.016, { at: [DRAIN_LAMP.x, DRAIN_LAMP.y, DRAIN_LAMP.z], scale: [1, 1.25, 1] }, 10);
    for (const [mat, geo] of bb.build()) mesh(geo, propKit.material(mat), [0, 0, 0]);
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Decals (the delivered grime, ring, receipt and footprint art).
  const decals = new DecalBatch(20, [DEN.x0, DEN.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale = 1, y = 0): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale });
  // P2-128: the scatter's floor grime splats become damp patches (below); the rest of the scatter is unchanged.
  const scatterGrime = split.decals.filter((it) => it.id === 'decal_grime_smudge');
  decals.addAll(split.decals.filter((it) => it.id !== 'decal_grime_smudge').map((it) => d(it.id, it.pos[0], it.pos[2], it.yaw, it.scale)));
  decals.addAll([
    // P7-209: a dark damp ring, not a pale one (it read as a glowing floor ring by the stove in M02's outro).
    { ...d('decal_water_ring', STOVE.cx + 0.05, STOVE.cz + 0.38, 0.4, 1.1), tint: 0x5a544c },
    d('decal_water_ring', TETSU.cx + 0.4, TETSU.cz + 0.62, 1.3, 1.4),
    d('decal_water_ring', TRENCH.x1 + 0.65, 0.3, 0.2, 1.0),
    d('decal_receipt_crumpled', NESTS.haru.x + 0.5, NESTS.haru.z - 0.5, 0.7, 0.9),
    d('decal_receipt_crumpled', -1.3, 1.0, 2.0, 0.9),
    d('decal_receipt_crumpled', NESTS.pups[0].x - 0.5, NESTS.pups[0].z - 0.4, 0.3, 0.9),
    d('decal_cigarette_butts', STALL.cx + 0.6, 1.3, 0.2, 0.8),
  ]);
  if (past) {
    // The flood left mud: footprints and smears along the middle of the floor.
    // P2-066: the prints skip the drain (they are on the banks either side of it).
    for (let i = 0; i < 12; i++) {
      const x = -2.2 + i * 0.42;
      decals.add(d('decal_muddy_footprint', x < TRENCH.x0 ? x : x + (TRENCH.x1 - TRENCH.x0), -0.2 + Math.sin(i * 1.7) * 0.8, i * 1.3, 1.1));
    }
    decals.add(d('decal_grime_smudge', -0.5, -0.2, 0.9, 3.4));
    decals.add(d('decal_grime_smudge', TRENCH.x1 + 0.95, 0.2, 2.2, 3.2));
    // P7-213: the last flood's silt dried in cracked fans where the water stood longest (corners, by the drain's banks).
    // Pale dried mud: lifted so it reads on the dark wet brick floor (as the raid's boot prints, P6-048).
    for (const [x, z, yaw, s] of [[-2.55, 1.55, 0.4, 1.4], [TRENCH.x0 - 0.3, 1.35, 2.1, 1.2], [TRENCH.x1 + 0.35, -1.45, 4.0, 1.3]] as const) {
      decals.add({ ...d('decal_flood_silt', x, z, yaw, s), brightness: 1.8 });
    }
  }
  // Wall decals: rust streaks under the pipes, the pups' scribbles by the nests.
  const wallDecal = (id: string, x: number, y: number, z: number, yaw: number, scale: number, roll = 0): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall', ...(roll ? { roll } : {}) });
  // Soot rises: the smear's streaks (diagonal in the art) are turned upright.
  const SOOT_UP = -1.05;
  // P2-128 attempt 2: the orange drips with their droplets read as blood running down the red brick at play distance.
  // Toned down to a dark brown water and rust stain, half see through, so they sit in the brick instead of on it.
  const STAIN = { tint: 0x6e5444, opacity: 0.5 } as const;
  const stain = (p: DecalPlacement): DecalPlacement => ({ ...p, ...STAIN });
  decals.addAll([
    stain(wallDecal('decal_rust_streak', KITCHEN_PIPE.x + 0.14, 0.7, DEN.z0 + 0.004, 0, 1.5)),
    stain(wallDecal('decal_rust_streak', STOVE.cx - 0.12, 1.2, DEN.z0 + 0.004, 0, 1.3)),
    // P2-128: soot from the candles and the stove on the walls (the grime splat read as a burn mark on brick).
    wallDecal('decal_soot_smear', -1.2, 1.2, DEN.z0 + 0.004, 0, 0.8, SOOT_UP),
    wallDecal('decal_soot_smear', PIER.x0 - 0.004, 1.0, -1.0, -HALF_PI, 0.7, SOOT_UP),
    wallDecal('decal_soot_smear', PIER.x0 - 0.004, 0.45, -0.1, -HALF_PI, 0.55, SOOT_UP),
    stain(wallDecal('decal_rust_streak', PIER.x0 - 0.004, 1.2, -1.55, -HALF_PI, 1.4)),
    stain(wallDecal('decal_rust_streak', PIER.x1 + 0.004, 1.1, -0.7, HALF_PI, 1.3)),
    wallDecal('decal_soot_smear', 0.5, 0.6, DEN.z1 - 0.004, Math.PI, 0.75, SOOT_UP),
    wallDecal('decal_soot_smear', DEN.x0 + 0.004, 0.9, 0.9, HALF_PI, 0.7, SOOT_UP),
  ]);
  if (!past) decals.add(wallDecal('decal_graffiti_shapes', DEN.x1 - 0.004, 0.3, 0.45, -HALF_PI, 0.34));
  if (past) {
    // P7-213: old posters pasted on the west room's south wall when the den was young (sepia, torn, faces blank), drawn
    // only (not a bake target: the wall's bake under it is unchanged).
    const posterMat = kit.surface({ texture: 'tex_wall_poster_sepia', width: 512, tint: new THREE.Color(1.7, 1.6, 1.45), wet: false, roughness: 0.9 });
    const pg = new THREE.PlaneGeometry(0.8, 0.56);
    geos.push(pg);
    const poster = new THREE.Mesh(pg, posterMat);
    poster.position.set(-2.05, 0.92, DEN.z1 - 0.006);
    poster.rotation.y = Math.PI;
    poster.receiveShadow = true;
    poster.name = 'den_past_posters';
    root.add(poster);
  }
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());
  // Damp concrete (P2-128): seepage along the wall bases, round the trench and the drip, plus the scatter's grime spots.
  {
    const damp = buildDampPatches([
      { x: -1.5, z: 0.2, rx: 0.32, rz: 0.22, yaw: 0.5 },
      { x: 0.1, z: 0.4, rx: 0.28, rz: 0.2, yaw: 2.1 },
      { x: TRENCH.x1 + 1.35, z: 0.25, rx: 0.3, rz: 0.24, yaw: 1.1 },
      { x: TRENCH.x0 - 0.12, z: -1.0, rx: 0.16, rz: 0.4, yaw: 0.1 },
      { x: TRENCH.x1 + 0.14, z: 0.6, rx: 0.15, rz: 0.36, yaw: -0.15 },
      { x: -2.2, z: DEN.z0 + 0.16, rx: 0.45, rz: 0.13, yaw: 0.05 },
      { x: TRENCH.x1 + 0.35, z: DEN.z1 - 0.15, rx: 0.4, rz: 0.12, yaw: -0.08 },
      { x: DEN.x1 - 0.15, z: 1.0, rx: 0.12, rz: 0.38, yaw: 0.06 },
      // P2-128 attempt 2: wet slab in the candle pools, so the flames glint on it and the floor reads damp, not clean.
      { x: STOVE.cx + 0.15, z: STOVE.cz + 0.55, rx: 0.34, rz: 0.22, yaw: 0.3 },
      { x: SHRINE.cx + 0.45, z: SHRINE.cz + 0.75, rx: 0.3, rz: 0.2, yaw: 1.7 },
      { x: NEST_CANDLE.x + 0.3, z: NEST_CANDLE.z - 0.35, rx: 0.26, rz: 0.18, yaw: 0.9 },
      ...scatterGrime.map((it, i) => ({ x: it.pos[0], z: it.pos[2], rx: 0.14 * (it.scale ?? 1), rz: 0.1 * (it.scale ?? 1), yaw: it.yaw + i })),
    ]);
    root.add(damp.mesh);
    disposers.push(() => damp.dispose());
  }

  // ---- Puddles: under the pipe drip on the trench side, by the stove, and (past) a wide fresh flood film.
  // P2-119: all on one plane in one mesh, so High renders ONE planar reflection for them (each separate Reflector re-rendered
  // the whole den: 135 draw calls and 262k triangles a puddle), at 512 px (the puddles are small and the water is dark).
  const puddleSpots: PuddleSpot[] = [
    { x: TETSU.cx + 0.5, z: TETSU.cz + 0.58, rx: 0.18, rz: 0.12, seed: 2.1 },
    { x: 0.05, z: 0.9, rx: 0.2, rz: 0.14, seed: 4.4 },
  ];
  if (past) puddleSpots.push({ x: -1.8, z: -0.2, rx: 0.5, rz: 0.3, seed: 1.2 }, { x: TRENCH.x1 + 0.95, z: 0.1, rx: 0.45, rz: 0.25, seed: 7.2 });
  {
    // P2-135: a thin film on the concrete, not tar: the floor shows through (opacity), the reflection is warm (the candles
    // and lanterns) and the shop sign's red is desaturated and capped, so it never reads as blood. Medium and Low get a
    // wet concrete tint at the same cover.
    const p = createPuddleSet(ctx.quality, puddleSpots, { y: 0.003, resolution: DEN_REFLECTION_PX, ...DEN_PUDDLE_LOOK });
    root.add(p);
    geos.push(p.geometry);
    const r = p as THREE.Mesh & { dispose?: () => void };
    if (typeof r.dispose === 'function') disposers.push(() => r.dispose?.());
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Grate in the vault over Tetsu's mat: a cold panel behind iron bars, a cold light, a drip into the catch bowl.
  const gz = GRATE.z;
  const gy = ceilingAt(gz) - 0.012;
  const gTilt = Math.atan2(gz, Math.sqrt(v.radius * v.radius - gz * gz));
  const grate = new THREE.Group();
  grate.position.set(GRATE.x, gy, gz);
  grate.rotation.x = gTilt;
  const panelMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0c1118, emissive: 0x9ec4ff, emissiveIntensity: 1.2, roughness: 1 }));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(GRATE.w, GRATE.d), panelMat);
  panel.rotation.x = HALF_PI; // faces down
  grate.add(panel);
  geos.push(panel.geometry);
  const ironMat = kit.surface({ color: 0x15181d, roughness: 0.5, metalness: 0.7 });
  const frameGeo: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(GRATE.w + 0.04, 0.02, 0.025),
    new THREE.BoxGeometry(GRATE.w + 0.04, 0.02, 0.025),
    new THREE.BoxGeometry(0.025, 0.02, GRATE.d),
    new THREE.BoxGeometry(0.025, 0.02, GRATE.d),
  ];
  const fp: Array<[number, number]> = [[0, -GRATE.d / 2], [0, GRATE.d / 2], [-GRATE.w / 2, 0], [GRATE.w / 2, 0]];
  frameGeo.forEach((g, i) => {
    const m = new THREE.Mesh(g, ironMat);
    m.position.set(fp[i]?.[0] ?? 0, -0.012, fp[i]?.[1] ?? 0);
    grate.add(m);
    geos.push(g);
  });
  for (let i = 0; i < 9; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, GRATE.d), ironMat);
    bar.position.set(-GRATE.w / 2 + 0.03 + (i / 8) * (GRATE.w - 0.06), -0.011, 0);
    grate.add(bar);
    geos.push(bar.geometry);
  }
  root.add(grate);
  for (const c of grate.children) statics.push(c as THREE.Mesh);
  // P2B-019: a cyan moonlight through the grate (was a pale 0xaecbff that Tetsu's candle washed out); colour only, so the
  // light gem is unchanged.
  const coldLight = new THREE.PointLight(DEN_LOOK.moon, 1.6, 4.5, 1.7);
  coldLight.position.set(GRATE.x, gy - 0.35, gz - 0.2);
  root.add(coldLight);
  // P2B-024: the moonlight shaft through the grate, down across the mat's front edge onto the open floor (the cyan pool).
  // The aperture is the grate's own plane (tilted with the vault); the scene depth stops it at the mat and the floor.
  volumes.push({ id: 'den_grate', ...DEN_VOLUMES.grate, from: [GRATE.x, gy - 0.02, gz], up: [0, -Math.sin(gTilt), Math.cos(gTilt)], half: [GRATE.w / 2 - 0.02, GRATE.d / 2 - 0.02], light: coldLight, lightBase: 1.6 });

  // Drip: one drop falls from the grate into the catch bowl on the mat; a ring spreads in the bowl. Second drip: the pipe over
  // the trench (the den drain drip). P2B-025: `BuiltRegion.drips` (one instanced draw); faster when it rains above and in
  // the flood, the ring wider in the flood.
  const bowlPos = new THREE.Vector3(TETSU.cx + 0.18, TETSU.top + 0.004, TETSU.cz + 0.2);
  const dripScale = (): number => 1 + 3 * flood.shown;
  const dripRing = (): number => 1 + 1.2 * flood.shown;
  const trenchWater = -TRENCH.depth + WATER.depth + WATER.rain + 0.002;
  const drips: DripEmitter[] = [
    { id: 'den_grate', pos: [bowlPos.x, gy - 0.04, bowlPos.z], height: gy - 0.04 - (TETSU.top + 0.02), rate: 1 / 1.7, rain: 1.8, ring: 0.026, scale: dripScale, ringScale: dripRing },
    { id: 'den_trench_pipe', pos: [0.6, BRIDGE.topH - 0.04, BRIDGE.z + 0.1], height: BRIDGE.topH - 0.04 - trenchWater, rate: 1 / 2.3, rain: 1.8, ring: 0.026, scale: dripScale, ringScale: dripRing, sfx: 'sfx_drip_pipe', hear: 3.5 },
    // P7-398: a leak in the vault over Haru's nest, in rain only: the drops land on the floor just off the nest's west rim,
    // by his nose. CH1_intro s8 ("His story begins with a drip") and M01's wake ("Is that rain?") frame it from the nest camera.
    { id: 'den_nest_leak', pos: [NEST_DRIP.x, ceilingAt(NEST_DRIP.z) - 0.03, NEST_DRIP.z], height: ceilingAt(NEST_DRIP.z) - 0.03 - 0.003, rate: 1 / 1.1, weather: 'wet', ring: 0.034, sfx: 'sfx_drip_pipe', hear: 1.6 },
  ];
  // Catch bowl on the mat.
  {
    const outer: Array<[number, number]> = [[0, 0], [0.026, 0], [0.034, 0.012], [0.04, 0.03]];
    const inner: Array<[number, number]> = [[0.04, 0.03], [0.036, 0.028], [0.027, 0.012], [0, 0.008]];
    const bowlMat = kit.surface({ color: 0x8a8e96, roughness: 0.35, metalness: 0.8, wet: false });
    const o = new THREE.LatheGeometry(outer.map(([r, y]) => new THREE.Vector2(r, y)), 16);
    const i = new THREE.LatheGeometry(inner.map(([r, y]) => new THREE.Vector2(r, y)), 16);
    mesh(o, bowlMat, [bowlPos.x, TETSU.top, bowlPos.z], { cast: true });
    mesh(i, bowlMat, [bowlPos.x, TETSU.top, bowlPos.z]);
    const wm = new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), kit.track(new THREE.MeshBasicMaterial({ color: 0x1a2c3c })));
    wm.rotation.x = -HALF_PI;
    wm.position.set(bowlPos.x, TETSU.top + 0.019, bowlPos.z);
    geos.push(wm.geometry);
    root.add(wm);
    statics.push(wm);
    bowlPos.y = TETSU.top + 0.02;
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Light. Motivated practicals (STYLE_BIBLE): candle pools, stove fire, lantern, Denki's lamp, the teal hatch lamp.
  /**
   * A candle's light. P7-324 `gem`: the light is drawn (and baked) at `pos` and `draw` times its intensity, but the light gem
   * reads it as before: a stealth only source at `gem.at` with the full intensity and the same flutter (`noLight` takes the
   * drawn one out of the gem), so moving or dimming a light that burnt a surface changes nothing in stealth.
   */
  const candle = (pos: V3, color: number, intensity: number, distance: number, phase: number, gem?: { at: V3; draw: number }): void => {
    const draw = gem?.draw ?? 1;
    const light = new THREE.PointLight(color, intensity * draw, distance, 1.7);
    light.position.set(...pos);
    root.add(light);
    const practical: Practical = { light, lightBase: intensity * draw, minOn: 0.5 };
    practicals.push(practical);
    flickers.push({ practical, phase });
    if (gem) {
      light.userData['noLight'] = true;
      stealthLights.push({
        kind: 'point',
        pos: [...gem.at],
        // The drawn light's own stealth number (`setStealthIntensity` in the update: base x level x flutter) back to full.
        get intensity(): number {
          if (!light.visible) return 0;
          const s = light.userData['stealthIntensity'];
          return (typeof s === 'number' ? s : light.intensity) / draw;
        },
        distance,
        decay: 1.7,
        id: 'den_stove_gem',
      });
    }
  };
  // P2-071: about 20% up from the first pass, the night den sat just under the readability WARN line (mean 0.084).
  candle([-1.75, 1.12, 0.35], 0xff7a4a, 1.85, 4.4, 0.9);
  // The shrine candles' pool. P2-047: at 7 cm over the dais and 15 cm in from the ladder it burnt the head of a rat climbing
  // over the edge white (den_verb_climb); 32 cm up over the shrine's middle it lights the dais and the climber evenly.
  candle([SHRINE.cx, SHRINE.h + 0.32, SHRINE.cz - 0.05], 0xffa04a, 2.8, 4.4, 1.7);
  // P7-324: the stove's glow is drawn 42 cm up, 20 cm out from the can's fire door, at 0.6 of its old candela (12 cm over the
  // open floor 33 cm out it burnt a white yellow blob beside Miso's bowl in den_hub_miso: the floor under it got about 15
  // times a candle pool's light); the gem still reads it at the old place and strength.
  candle([STOVE.cx - 0.08, 0.42, STOVE.cz + 0.17], 0xff8a3a, 2.3, 3.4, 2.9, { at: [STOVE.cx - 0.08, 0.12, STOVE.cz + 0.3], draw: 0.6 });
  // P2B-019: a deeper amber than the old 0xffb061 (colour only, the light gem reads the intensity), so the grate's cold
  // light reads beside it and the tatami no longer burns the talk two-shot.
  candle([TETSU.cx + 0.35, TETSU.top + 0.1, TETSU.cz + 0.15], 0xff9848, 1.45, 3.0, 6.1);
  // P2-066: the lamp's bulb is 0.3 m over the bench top at its back (the rat runs along the bench's front to the LED string).
  // P7-281: Denki's lamp a cool white (was 0x9fe6ff, a saturated cyan that washed the whole east room's floor and brick
  // one teal blue); the cold accents stay the grate's moonlight and the hatch lamp. Colour only: the gem reads intensity.
  candle(past ? [BENCH.cx + 0.1, 0.4, BENCH.cz + 0.3] : [BENCH.cx + 0.327, BENCH_TOP + 0.285, BENCH.cz - 0.163], past ? 0xffb061 : DEN_LOOK.denki, past ? 1.2 : 1.5, 3.2, 5.3);
  // Cold light leaking in through the culvert from the drain beyond (P2-048): it lights the tunnel bricks, the bars and the
  // water at the trench's south end, which was a black hole before. Small and short so the stealth light map barely moves.
  {
    const leak = new THREE.PointLight(0x7fd8d8, 0.65, 1.2, 1.7);
    leak.position.set(CULVERT_X, 0.12, DEN.z1 + 0.5);
    root.add(leak);
    practicals.push({ light: leak, lightBase: 0.65, minOn: 0.6 });
  }
  // P2B-104 bake fills (render only: no light gem, no probes, no GPU cost; `addBakeFill`): the spill a player needs to read
  // the openings at night, motivated by the light already there. The culvert leak off the trench water onto the brick round
  // the mouth; the warm glow inside the gnawed hole onto the floor and wall before it; Miso's stall lantern up the pier face
  // and into the arch over the chest. Rebake the den after changing any (bakelight.mjs den --time night).
  for (const [pos, fill] of DEN_BAKE_FILLS) addBakeFill(root, pos, fill);
  // P2B-023: the bulb glows teal (the clan's door reads from across the den, with the teal bake fills round the hatch), but
  // its light is a pale teal white: Ginko waits under it, and her silver fur read teal (colour only: the gem reads intensity).
  const hatchLamp = wallSconce(kit, { pos: [DEN.x1 - 0.015, 0.78, HATCH.z], yaw: -HALF_PI, color: 0x5ff2c8, lightColor: HATCH_LAMP_LIGHT, intensity: 1.35, distance: 3.8 });
  root.add(hatchLamp.group);
  practicals.push(...hatchLamp.practicals);
  {
    // P2B-024: the hatch lamp's cone down over the hatch onto the threshold (follows the lamp's light).
    const lit = hatchLamp.practicals.find((p) => p.light);
    volumes.push({ id: 'den_hatch_lamp', ...DEN_VOLUMES.hatch, from: [DEN.x1 - 0.08, 0.72, HATCH.z], ...(lit?.light && lit.lightBase ? { light: lit.light, lightBase: lit.lightBase } : {}) });
  }
  geos.push(...hatchLamp.geos);

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Signage (needs a DOM canvas; skipped in Node tests). Every text is from the word list.
  const signs: SignBuild[] = [];
  if (hasDom) {
    await ensureSignageFonts();
    const addSign = (spec: SignSpec, pos: V3, yaw: number): void => {
      const s = buildSign(spec, kit);
      s.group.position.set(...pos);
      s.group.rotation.y = yaw;
      root.add(s.group);
      signs.push(s);
      if (s.practical) practicals.push(s.practical);
    };
    addSign({ style: 'wood', lines: ['本部'], orientation: 'h', width: 0.34, height: 0.15, color: '#efe6cf', seed: 31 }, [DEN.x1 - 0.03, 0.56, HATCH.z], -HALF_PI);
    addSign({ style: 'plate', lines: ['厨房'], orientation: 'h', width: 0.3, height: 0.11, color: '#d9d4c8', seed: 32 }, [KITCHEN_PIPE.x - 0.3, 0.8, DEN.z0 + 0.004], 0);
    // P2-066: over the taller dais' torii (its top is about 0.92 m).
    addSign({ style: 'plate', lines: ['鼠', '組'], orientation: 'h', width: 0.22, height: 0.22, color: '#8f2a22', ground: '#8f2a22', ink: '#e8e0d0', seed: 33 }, [SHRINE.cx, SHRINE.h + 0.52, DEN.z0 + 0.004], 0);
  }

  // P2-119: merge the static hand built meshes by material (walls, ribs, pipes, rings, bolts, straps, cords, grate, bowl).
  {
    const merged = mergeStaticMeshes(root, statics, 'den_static');
    geos.push(...merged.geos);
    // P5-085: the shell's bake targets by surface, named for the per mesh A/B (`region('bake', {op: 'swap', match})`).
    // Each carries its group's share of the bake's triangles (`DEN_BAKE`, `bakeBudgetOf`) and the shell its base density.
    const shell = new Map<THREE.Material, [string, Exclude<keyof typeof DEN_BAKE, 'props'>]>([
      [brick, ['den_shell_brick', 'walls']],
      [brickDark, ['den_shell_brick_dark', 'pier']],
      [concrete, ['den_shell_floor', 'floor']],
      [concreteEast, ['den_shell_floor_east', 'floor']],
      [slime, ['den_shell_trench', 'trench']],
    ]);
    let n = 0;
    for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
      if (m.userData['bake'] !== 'target') continue;
      const s = shell.get(m.material as THREE.Material);
      m.name = s ? s[0] : m.name || `den_static_${n++}`;
      const group = s ? s[1] : 'props';
      const b = DEN_BAKE[group];
      if ('tess' in b) m.userData['bakeTess'] = b.tess;
      m.userData['bakeBudget'] = { group, max: b.max };
    }
  }

  // ---- Anchors, camera poses, verbs.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(DEN_ANCHORS)) {
    anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}), ...(a.camYaw !== undefined ? { camYaw: a.camYaw } : {}), ...(a.arm !== undefined ? { arm: a.arm } : {}) };
  }
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: pose([MID_X, 2.45, 1.7], [MID_X, 0, -0.3]),
    nest: pose([-1.5, 0.22, 0.3], [-2.4, 0.1, 1.0]),
    ladder: pose([SHRINE.cx + 0.55, 0.2, -0.4], [SHRINE.cx, 0.35, -1.6]),
    chest: pose([-1.9, 0.18, 1.0], [-0.85, 0.15, 1.3]),
    stove: pose([-0.1, 0.22, -0.4], [-0.45, 0.12, -1.7]),
    bridge: pose([0.1, 0.25, 0.15], [1.55, 0.0, -0.5]),
    tetsu: pose([TETSU.cx - 1.05, 0.2, 0.55], [TETSU.cx - 0.05, 0.1, TETSU.cz]),
    hatch: pose([HATCH.x - 1.4, 0.22, 0.2], [HATCH.x - 0.1, 0.12, HATCH.z]),
    bench: pose([BENCH.cx - 0.6, 0.2, -0.6], [BENCH.cx, 0.2, -1.7]),
    // P2-066 routes: the pantry shelves seen across the drain, and the LED string from the hatch side.
    shelves: pose([1.6, 0.35, -0.55], [1.5, 0.45, -1.95]),
    led: pose([HATCH.x - 0.25, 0.3, 0.25], [BENCH.cx + 0.3, 0.2, -1.2]),
  };

  const waterTint = new THREE.Color(0x0f3d44);
  const sconcesLevel = (look: ResolvedLook): number => look.lighting.practicals;
  // P2B-026 living world (`src/render/lightMotion.ts`): the candles flutter as before (steady with the no flashing setting or
  // reduced motion; the light gem keeps reading the flutter either way), and now and then (every 25 to 60 s, at night) a
  // car's headlights pass over the grate: the light falls through its bars and crosses the vault on the far side.
  const motion = lightMotionFor(root);
  let candleScale = 1;
  flickers.forEach((f, i) => {
    const p = f.practical;
    motion.addFlicker({
      id: `den_candle_${i}`,
      kind: 'candle',
      seed: f.phase,
      apply: (sm) => {
        if (p.light && p.lightBase !== undefined) p.light.intensity = p.lightBase * practicalLevel(p, candleScale) * sm.level;
      },
    });
  });
  if (variant.time === 'night') {
    const g0 = new THREE.Vector3(GRATE.x, gy, gz);
    const ax = new THREE.Vector3(1, 0, 0);
    const az = new THREE.Vector3(0, -Math.sin(gTilt), Math.cos(gTilt));
    // The lit patch lands on the north half of the vault and the top of the north wall; the card follows them 1.5 cm off.
    const tz = -1.15;
    // West of the grate, so the patch fades out (the cone) before the end bay's rib at x 4.55, which would cut it.
    const target = new THREE.Vector3(GRATE.x - 0.6, ceilingAt(tz) - 0.015, tz);
    const out = g0.clone().sub(target).normalize();
    const lamp0 = g0.clone().addScaledVector(out, 1.8);
    const xa = Math.max(DEN.x0 + 0.05, GRATE.x - 2.7);
    const xb = Math.min(DEN.x1 - 0.03, GRATE.x + 2.7);
    const geo = vaultCard(xa, xb, DEN.z0 + 0.012, 0.75, 1.05, v);
    const span = 1.5;
    motion.addSweep({
      id: 'den_vault_headlights',
      kind: 'headlight',
      mode: 'aperture',
      geometry: geo,
      color: 0xfff0d6,
      gain: 0.34,
      every: { min: 25, max: 60, dur: 3.2, seed: 1103 },
      aperture: {
        center: [g0.x, g0.y, g0.z],
        x: [ax.x, ax.y, ax.z],
        z: [az.x, az.y, az.z],
        half: [GRATE.w / 2, GRATE.d / 2],
        // Soft: two headlights a car's width apart, seen through the grate, blur its edges and its bars.
        soft: 0.045,
        bars: { first: -GRATE.w / 2 + 0.03, step: (GRATE.w - 0.06) / 8, halfWidth: 0.008, count: 9 },
        reach: 4,
      },
      spot: { cone: [19, 5], spill: 0, reach: 4 },
      // The car drives east to west over the grate: the patch runs west to east across the vault.
      path: (u) => {
        const l = lamp0.clone();
        l.x += span * (1 - 2 * u);
        const d = target.clone().sub(l).normalize();
        return { lamp: [l.x, l.y, l.z], dir: [d.x, d.y, d.z] };
      },
      focus: (u) => {
        // Where the ray from the lamp through the grate centre meets the vault (the patch's middle).
        const l = lamp0.clone();
        l.x += span * (1 - 2 * u);
        const d = g0.clone().sub(l).normalize();
        const hit = g0.clone().addScaledVector(d, g0.distanceTo(target));
        return [hit.x, hit.y, hit.z];
      },
      focusRadius: 0.7,
    });
  }
  const update = (t: number, dt: number, look: ResolvedLook): void => {
    pups.update(dt);
    // P4-012: the rising water follows the runtime's level (a few frames of ease, never a pop).
    rising.shown += (rising.level - rising.shown) * Math.min(1, dt * 6);
    if (Math.abs(rising.level - rising.shown) < 1e-4) rising.shown = rising.level;
    showRising(rising.shown, t);
    // The flood level eases toward what the mission asked for (a wave, not a pop).
    flood.shown += (flood.level - flood.shown) * Math.min(1, dt * 3);
    floodSheetMat.opacity = Math.max(0, Math.min(1, (flood.shown - 0.5) / 0.3)) * 0.55;
    floodSheet.visible = floodSheetMat.opacity > 0.01;
    // Candle flicker: three sines per flame; the base level follows the look (candles never go fully out). P2B-026: drawn
    // through the light motion set (steady when calm); the stealth light keeps the flutter (the gem is unchanged).
    candleScale = sconcesLevel(look);
    motion.update(t);
    wind.update(t);
    for (const f of flickers) {
      const p = f.practical;
      if (p.light && p.lightBase !== undefined) setStealthIntensity(p.light, p.lightBase * practicalLevel(p, candleScale) * candleFlicker(t, f.phase));
    }
    const bright = look.variant.time === 'day' || look.flashback;
    panelMat.emissiveIntensity = bright ? 2.8 : 1.1;
    coldLight.intensity = bright ? 2.4 : 1.4;
    // Storm: the trench water rises a little and shivers.
    const lift = look.variant.weather === 'storm' ? WATER.storm : look.variant.weather === 'rain' ? WATER.rain : 0;
    const baseWater = -TRENCH.depth + WATER.depth + lift;
    waterPlane.position.y = Math.min(0.004, baseWater + flood.shown * (0.004 - baseWater)) + Math.sin(t * 1.3) * 0.0015;
    // The rising water glows: brighter, greener surface, foam rim, light and splashes (floodFx) so it reads from behind the rat.
    water.emissive.setHex(0x1fb0a6);
    water.emissiveIntensity = 0.05 + 0.25 * flood.shown; // P2-066: 0.75 lit the whole 2.2 m drain into a glow sheet
    water.color.setHex(WATER.color).lerp(waterTint, flood.shown);
    water.opacity = WATER.opacity + (0.9 - WATER.opacity) * flood.shown;
    floodFx.update(t, dt, flood.shown, flood.blocked, waterPlane.position.y);
  };

  return {
    id: 'den',
    root,
    colliders,
    anchors,
    cameraPoses,
    climbables: DEN_CLIMBABLES,
    balanceLines,
    // P4-012: the den floods on M28's timer (0 to 0.45 m over 4:30); the islands go under lowest first.
    risingWater: {
      spec: { box: { min: [DEN.x0, DEN.z0], max: [DEN.x1, DEN.z1] }, base: 0, bed: -TRENCH.depth, islands: denIslands(past) },
      show: (level: number) => {
        rising.level = level;
      },
    },
    squeezeGaps: [CHEST_GAP],
    hideSpots: DEN_HIDE_SPOTS,
    // P2B-018 (P2B-015 foley spots): the claws splash in the puddles (a little inside their drawn edge); foley only, the
    // floor collider and the noise stay concrete.
    foleySpots: puddleSpots.map((p) => ({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, surface: 'water' as const })),
    // P2B-013: the den is a concrete and brick vault (long, dark reverb).
    reverb: 'vault',
    // P2B-018: the den's ambience (the kitchen overhead, drips, the drain, the candle, traffic) is in src/data/ambience.json.
    // The brick and earth over the vault (the vault is a drawn shell with no collider): sound only.
    soundOccluders: [{ min: [DEN.x0 - 0.3, DEN.vaultTop, DEN.z0 - 0.3], max: [DEN.x1 + 0.3, DEN.vaultTop + 0.6, DEN.z1 + 0.3] }],
    indoor: true,
    // P2B-009 Medium: the puddles mirror the den's bulbs and flames (lit by lights, not practical materials, so listed here).
    reflectionCards: DEN_REFLECTION_CARDS,
    // P2B-024: the grate's moonlight shaft and the hatch lamp's cone, with dust motes (Medium and High).
    volumes,
    drips,
    // P2B-026: the candles' flutter and the headlight sweep through the grate.
    lightMotion: motion,
    wind,
    // P2B-028: a few moths round Denki's bench lamp (its cold bulb at the back of the bench, kept off the bench top and the wall).
    ...(past
      ? {}
      : { creatures: { moths: [{ id: 'den_bench_moths', at: [BENCH.cx + 0.327, BENCH_TOP + 0.29, BENCH.cz - 0.163] as [number, number, number], radius: 0.22, count: 7, size: 0.03, lit: 0xe4f4ff, min: [BENCH.cx - 0.05, BENCH_TOP + 0.08, DEN.z0 + 0.05] as [number, number, number], max: [BENCH.cx + 0.7, BENCH_TOP + 0.5, BENCH.cz + 0.15] as [number, number, number] }] } }),
    // P2-072: the damp floor mirrored the street neon env (cyan and magenta blotches); the den reflects its own warm lanterns.
    env: 'lantern',
    // P2-071 follow up: the night overview and the follow shot sat at mean 0.084 to 0.086 (WARN below 0.09).
    // P2-047: the tighter bloom (it no longer spreads candle glow over the whole vault) and the follow lights without specular
    // took about 18% off the dark den shots and the rim no longer lights the wall in front of the rat; the exposure gives it back without making any glow bigger.
    // P2B-019 attempt 2: 1.55 to 2.1 with the darker brick and the shorter fill (DEN_LOOK): brighter pools, darker walls.
    exposureBoost: DEN_LOOK.exposureBoost,
    // P2-114 attempt 2: a warm candle rim (the street's cool cyan rim made Haru a grey-blue shape against the warm room).
    // P7-229: a paler warm (`BASE_LOOK.rimWarm`, was 0xffa24e): the orange rim painted Haru the room's own orange.
    rim: { color: BASE_LOOK.rimWarm, scale: 4.5 },
    // P2B-019 look pass (render only, STYLE_BIBLE "Den and hub"): grounded contact shade (AO and the baked AO stronger, the
    // bake's coloured spill doubled), a warm dark haze down the vault and a closer vignette. None of it feeds the light gem.
    aoScale: DEN_LOOK.aoScale,
    look: DEN_LOOK.look,
    bakeLook: DEN_LOOK.bake,
    practicals,
    stealthLights,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    onPhysics: (api) => {
      physApi = api;
      if (nestPupsOn) pups.attach(api.bus);
      const off = api.bus.on('world:flood', (e) => {
        flood.level = Math.max(0, Math.min(1, e.level));
        // P2-066: the flooded pipe is no balance line either (the script never floods it under the rat).
        if (e.blocked && !flood.blocked) {
          api.removeStatics('wet_pipe');
          const i = wetPipeLine ? balanceLines.indexOf(wetPipeLine) : -1;
          if (i >= 0) balanceLines.splice(i, 1);
        } else if (!e.blocked && flood.blocked) {
          api.addStatics([pipeCollider]);
          if (wetPipeLine && !balanceLines.includes(wetPipeLine)) balanceLines.unshift(wetPipeLine);
        }
        flood.blocked = e.blocked;
      });
      disposers.push(off);
      setPlank = (on) => {
        if (on === plankOn) return;
        plankOn = on;
        for (const m of plankMeshes) m.visible = on;
        if (on) api.addStatics([plankCollider]);
        else api.removeStatics('hub_plank');
      };
      const offPlank = api.bus.on('den:plank', (e) => setPlank?.(e.on));
      disposers.push(offPlank);
    },
    // P4-032: M28's flood night (past night storm): the four pups it lays round the den for the carry are made behind the
    // loading screen (a build hook), not on their spawn; its staging takes the nest pups out and stops the dogcatcher's van over
    // the grate (`{van: true}`: a headlight pass through the bars).
    ...(past && variant.time === 'night' ? { prebuildRats: PUP_LOOKS } : {}),
    cutsceneStage: (args) => {
      if (args === null) {
        showNestPups(true);
        return;
      }
      if (typeof args['nestPups'] === 'boolean') showNestPups(args['nestPups']);
      if (args['van'] === true) motion.trigger('den_vault_headlights');
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'pups') return pups.describe();
      if (cmd === 'nestPups') return { on: nestPupsOn, visible: pups.object.visible };
      if (cmd === 'flood') return { level: flood.level, shown: +flood.shown.toFixed(3), blocked: flood.blocked, rising: { level: rising.level, shown: +rising.shown.toFixed(4), y: +risePlane.position.y.toFixed(4) } };
      if (cmd === 'hideSpots') return DEN_HIDE_SPOTS;
      // P2-144 stills: lay the hub's crate lid without the hub (`{on: false}` takes it away).
      if (cmd === 'plank') {
        setPlank?.((args as { on?: boolean } | undefined)?.on !== false);
        return { on: plankOn };
      }
      if (cmd !== 'denInfo') return undefined;
      // What this build contains, for verify scripts: era, the bench that exists, and how many modern props were kept.
      return { haruNest: { x: NESTS.haru.x, z: NESTS.haru.z, radius: +(NEST.radius * HARU_NEST_SCALE).toFixed(3) }, era: variant.era, time: variant.time, weather: variant.weather, bench: past ? 'den_bench_past' : 'den_bench', garlands: place.filter((p) => p.id === 'den_led_garland').length, ledBeads: built.stats.placements, hideSpots: DEN_HIDE_SPOTS.length };
    },
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos) g.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

export const den: RegionModule = {
  id: 'den',
  build: (ctx, variant) => build(ctx, variant),
  // P7-258: the four sleeping pups' bodies meshed in workers before a background build (cold, 0.6 s on the main thread).
  shapesAhead: () => Promise.all(NESTS.pups.map((_, i) => ratShapeAhead(resolveRatParams(denPupLook(i))))),
};
