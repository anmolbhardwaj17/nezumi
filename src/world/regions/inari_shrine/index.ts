import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { streetBlockGeometry } from './streetBlock';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import { practicalLevel, type Practical } from '../../../render/materials';
import { LIGHTING_PRESETS, type RegionLook, type ResolvedLook } from '../../../render/look';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { DripEmitter } from '../../../render/drips';
import type { SteamEmitter } from '../../prefabs/steam';
import { candleFlicker } from '../../../render/flicker';
import { softenMap } from '../../../render/mapSoften';
import { hazeFormUniforms, setHazeForm, useHazeForm, type HazeFormSpec } from '../../../render/hazeForm';
import { lightMotionFor } from '../../../render/lightMotion';
import { instanceSwayer, WindGeometry, WindSet } from '../../../render/wind';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { SkyShade } from '../../../systems/light';
import type { FoleySpot } from '../../../audio/foley';
import type { CreatureSpec } from '../../creatures/creatureSet';
import { splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import { createGroundMist, mistBanks } from '../../prefabs/groundMist';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { getTexture, releaseTexture } from '../../../assets/registry';
import { tileMeters } from '../../../data/materials';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { shrineCatNav } from './catNav';
import { addCardFade, addTrunkRim, crownGeometry, forestRingCards, groveAtlasTexture, groveCedars, trunkCentre, trunkGeometry, trunkRadius, type GroveLight } from './cedars';
import {
  BAMBOO,
  BUSHES,
  bush,
  CANDLE_GLOWS,
  candleRack,
  DC,
  fern,
  GATE_ROPE,
  along,
  grassTuft,
  h01,
  HILL_Y,
  hillFerns,
  hokora,
  HOKORA,
  INCENSE_TIP,
  incenseBurner,
  mossLines,
  mossStrip,
  NEEDLE_DRIFTS,
  needleDrift,
  offeringStand,
  RACK_FLAME,
  root as rootTube,
  rootPaths,
  sakeBarrels,
  SIDE_LANTERN,
  SIDE_LANTERNS,
  sideLantern,
  TEMIZUYA_LAMP,
  TEMIZUYA_SPOUT,
  temizuya,
  temizuyaColliders,
  shimenawaRope,
  SHINBOKU,
  tuftSpots,
  VERANDA_DRESS,
} from './dressing';
import { Fireflies } from './fireflies';
import { edgeBands, edgePebbles, lipJoints, lipStones, paveEdges, stepLipGeometry, wetPatches, type PaveRect, type StepLip, type WetPatch } from './groundBlend';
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
  SAISEN,
  FOX_STATUE,
  TOPS_2,
  TORII,
  TORII_N,
  TORII_S,
  toriiX,
  TUNNEL,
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

/**
 * The look numbers (render only, P4-023 look and sound pass for night fog, M23). `exposureBoost` lifts dusk and night;
 * `aoScale` on the preset's AO; `bake` the vertex bake's look per time (night: `bakelight.mjs inari_shrine --time night`).
 * `skyShade` is a stealth number (the gem reads it, set with the lamps): under the torii's kasagi tops, the hall's eaves and
 * the offering cloth the sky's ambient drops, so the tunnel reads Hidden.
 */
export const SHRINE_LOOK = {
  exposureBoost: 1.6,
  aoScale: 1.4,
  look: {
    fogColor: 0x1a2030,
    fillReach: 2.4,
    // Night fog: a blue grey haze lit by the lanterns (the hill's cedars gone past 10 m, the tunnel's far end a glow); the
    // precinct the rat stands on must still read (lightcheck).
    // P7-176: the sky in the fog a lit haze at the horizon (the crowns stand dark against it), deep slate overhead; the fog a
    // touch cooler so the lanterns' warm pools read against it.
    weathers: { fog: { fogColor: 0x2e3648, fogScale: 0.42, skyTop: 0x0c1220, skyHorizon: 0x3a4458 } },
  } satisfies RegionLook,
  bake: {
    night: { bounceGain: 48, bouncePow: 1.8, aoPow: 2.0 },
  } as Partial<Record<string, BakeLookTweak>>,
  skyShade: {
    floor: 0.45,
    reach: 4,
    // Bars, poles and lines the sky shows through (kept solid for the rat and the camera).
    through: ['lantern_pole', 'pole_cap', 'gate_post', 'fence_s', 'ema_post', 'ema_plaques', 'rain_chain', 'street_lamp', 'table_leg', 'veranda_rail', 'stone_lantern_pole', 'ema_rail', 'lantern_string', 'shimenawa', 'eaves_cable', 'bank_kerb'],
  } satisfies SkyShade,
  /** The offering cloth (P4-023: a warm off white; the pale one burned in the hall lantern and the candle). */
  cloth: 0x969084,
  /** P7-206: a shade lower again (the drape was the brightest flat area by the lantern); each pleat varies under it. */
  clothDrape: 0x847d70,
  /** The torii's lacquer in the fog's damp (P4-023: wet lacquer; the lanterns' highlights run down the posts). */
  lacquer: { roughness: 0.3, env: 1.3 },
  /**
   * P7-176: the haze the unlit cedar crowns are veiled toward with distance (`veilCrowns`, `forestRing`): darker than the
   * horizon's haze (`look.weathers.fog.skyHorizon`) so the crowns stay silhouettes, lighter than the near crowns.
   */
  crownHaze: 0x303a4e,
} as const;

/**
 * P7-425: how the fog shades the buildings (`hazeForm.ts`): roofs a little darker than the haze, walls at it (pale plaster
 * lighter), undersides dark; the kawara's rows and the trims by their albedo; back to the plain fog past 26 to 46 m. The cap
 * stays 1 (the fog takes all of the surface): at 0.88 to 0.97 the hall's lantern lit front showed through red and sharp.
 */
export const SHRINE_HAZE: HazeFormSpec = { top: 0.74, side: 1.04, under: 0.38, alb: { mean: 0.2, lo: 0.5, hi: 1.5, k: 0.85 }, vary: 0.12, cap: 1, far: [26, 46] };

/** P7-312 the ground: the slabs' and the gravel's tiles (m), the dew puddles' colour, gloss and reflection. */
export const SHRINE_GROUND = { stoneTile: 1.2, gravelTile: 0.8, wetColor: 0x07090c, wetRoughness: 0.1, wetEnv: 1.6 } as const;
/** P7-312 dew puddles: x, floor y, z, radius, centre alpha (on the sando by the lanterns, on the gravel by the plinths). */
const WET_PATCHES: readonly WetPatch[] = [
  [6.05, PAVE + 0.0015, 4.62, 0.24, 0.5],
  [5.15, PAVE + 0.0015, 5.42, 0.15, 0.4],
  [16.25, PAVE + 0.0015, 5.25, 0.22, 0.5],
  [17.05, PAVE + 0.0015, 4.6, 0.14, 0.4],
  [7.05, 0.0035, 3.78, 0.3, 0.5],
  [5.9, 0.0035, 6.6, 0.26, 0.45],
  [12.4, 0.0035, 3.55, 0.34, 0.45],
  [9.1, 0.0035, 7.3, 0.3, 0.45],
  [18.2, 0.0035, 7.4, 0.32, 0.45],
];
/** P7-315 the precinct's lip at the top of the steps (`groundBlend.ts` `lipStones`). */
const SHRINE_LIP: StepLip = { x: STEPS_TOP_X, z0: STEPS.z0, z1: STEPS.z1, tread: stepTop(STEPS.n - 1), paveZ: [SANDO.z0, SANDO.z1], paveTop: PAVE };
/**
 * P7-321 the lip's fronts (the slabs' fronts and sides, the riser face): `tex_stone_shrine` at `tile` times the paving's
 * tile, softened round its mean (`softenMap`: `soften.mean` is the map's linear luminance, `mean` its linear channel
 * means; the colour keeps the face's mean albedo that of the tops) and a much flatter normal (at the paving's 1 the
 * magnified normal map lit the 5 cm fronts as dark blotches).
 */
export const SHRINE_LIP_FRONT = {
  tile: 2,
  mean: [0.091, 0.0888, 0.075] as const,
  soften: { mean: 0.0883, strength: 0.7, min: 0.6, max: 1.4 },
  normalScale: 0.15,
} as const;

/** P7-312 needle drifts along the sando's edges (x, z on the gravel). */
const SEAM_NEEDLES: ReadonlyArray<readonly [number, number]> = [[5.25, 4.24], [6.95, 5.77], [4.6, 5.76], [16.4, 5.78], [18.0, 4.23], [20.1, 5.77]];

/**
 * P7-312: how strongly the grove's baked vertex light takes the time's sky, its key (the moon) and the precinct's lanterns
 * (`cedars.ts` `GroveLight`; the trees draw unlit).
 */
export const GROVE_LIGHT = { sky: 1.4, key: 0.6, lamp: 0.5 } as const;

/**
 * P4-023 light shafts (render only, `src/render/volumes.ts`) in night fog: the lanterns' haze, the street lamp's cone, the
 * kento's window glow across the break, the shoji's light out over the courtyard, and the cold moonlight falling through
 * the gap in the torii roof at the break. Strength is display light per metre of full density.
 */
export const SHRINE_VOLUME_STRENGTH = { fog: 1 } as const;
export const SHRINE_VOLUMES = {
  lantern: { shape: 'cone', length: 1.5, radius: [0.12, 0.85], strength: 0.42, fade: [0.04, 0.2], noise: { scale: 1.6, scroll: [0.03, -0.015, 0.02], amount: 0.55 }, moteBand: [0.2, 0.9], motes: 0.6 },
  stone: { shape: 'cone', length: 1.0, radius: [0.1, 0.55], strength: 0.3, fade: [0.05, 0.2], noise: { scale: 1.8, scroll: [0.03, -0.02, 0.02], amount: 0.55 }, motes: 0.3 },
  street: { shape: 'cone', length: 3.4, radius: [0.1, 1.3], strength: 0.4, fade: [0.04, 0.18], noise: { scale: 1.3, scroll: [0.05, -0.02, 0.03], amount: 0.5 }, moteBand: [0.4, 0.95], motes: 0.6 },
  window: { shape: 'box', length: 1.4, half: [0.2, 0.18], strength: 0.4, fade: [0.03, 0.35], noise: { scale: 1.6, scroll: [0.03, -0.02, 0.02], amount: 0.5 }, motes: 0.4 },
  shoji: { shape: 'box', length: 1.6, half: [1.1, 0.8], strength: 0.22, fade: [0.03, 0.4], noise: { scale: 1.4, scroll: [0.04, -0.02, 0.02], amount: 0.5 }, motes: 0.3 },
  string: { shape: 'box', length: 1.8, half: [2.9, 0.3], strength: 0.26, fade: [0.03, 0.3], noise: { scale: 1.4, scroll: [0.05, -0.02, 0.02], amount: 0.55 }, motes: 0.5 },
  // P7-330: the moon's shaft starts just over the torii tops (`MOON_GAP`), soft at its top: from 3.4 m it hung over the
  // break as a pale blob in the sky to a rat looking straight up beside the tunnel (a box seen end on from below).
  moon: { shape: 'box', length: 2.5, half: [0.34, 0.55], strength: 0.3, fade: [0.35, 0.25], noise: { scale: 1.2, scroll: [0.04, -0.03, 0.02], amount: 0.5 }, moteBand: [0.4, 0.95], motes: 0.6 },
  // P7-312: moonlight falling slant through gaps in the cedars' crowns beyond the fences.
  canopy: { shape: 'box', length: 7.5, half: [0.32, 0.6], strength: 0.2, fade: [0.1, 0.3], noise: { scale: 0.9, scroll: [0.03, -0.02, 0.02], amount: 0.6 }, moteBand: [0.6, 1.0], motes: 0.3 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>>;

/**
 * P4-023 glare (render only): the paper lanterns a rat height camera looks up into (soft and wide: paper glows all round),
 * the street lamp's sodium bulb under its shade. At most 2 (Medium) or 3 (High) at once.
 */
export const SHRINE_GLARE = {
  lantern: { kind: 'point', strength: 0.3, clear: 0.3, size: 0.12, near: 2.6 },
  small: { kind: 'point', strength: 0.16, clear: 0.2, size: 0.06, near: 2.0 },
  street: { kind: 'point', strength: 0.5, axis: [0, -1, 0], spread: [0.55, -0.15], side: 0.3, clear: 0.35, size: 0.06, near: 3.0 },
} as const satisfies Record<string, Omit<GlareSource, 'id' | 'at' | 'color'>>;

/** P7-312: the moon's direction down (night key: azimuth 50, elevation 48 degrees) and where its shafts start in the crowns. */
const MOON_DOWN: V3 = [-0.513, -0.743, -0.43];
/** P7-330: how far over the torii tops (m) the moon's shaft through the break starts. */
const MOON_GAP = 0.3;
const MOON_SHAFTS: readonly V3[] =[[13.6, 6.2, -0.6], [12.6, 6.6, 14.2], [24.2, 6.6, 13.8]];
/** P7-312: the grove's mist between the tree rows: its colour and opacity by weather (night only). */
export const GROVE_MIST = { color: 0x6e7a92, opacity: { fog: 0.17, clear: 0.07 } } as const;
/** The grove's mist banks (seeded): two rows south, two north, one east, each bank 4 to 7 m wide and 2.4 to 4 m tall. */
function groveMistBanks(): Array<{ x: number; z: number; w: number; h: number }> {
  const out: Array<{ x: number; z: number; w: number; h: number }> = [];
  let k = 0;
  for (const z of [-2.4, -5.0, 12.2, 14.9]) for (let x = 3.5; x < 31; x += 3.4) out.push({ x: x + (h01(k, 51) - 0.5) * 1.6, z: z + (h01(k, 52) - 0.5) * 0.8, w: 4 + h01(k, 53) * 3, h: 2.4 + h01(k++, 54) * 1.6 });
  for (let z = -1.5; z < 12; z += 3.2) out.push({ x: 32.6 + (h01(k, 51) - 0.5) * 1.2, z: z + (h01(k, 52) - 0.5) * 1.2, w: 4 + h01(k, 53) * 3, h: 2.4 + h01(k++, 54) * 1.6 });
  return out;
}

/** P4-023: the fog's low mist banks over the precinct's gravel (`groundMist.ts`), pale blue grey (P7-176: thinner, a flat pale band). */
export const SHRINE_MIST = { step: 2.4, color: 0x7e8aa2, opacity: 0.2 } as const;

/**
 * Dusk and night lights (cd, m). P4-023 set them with the gem (TECH "New region checklist" step 1, scenario
 * inari_shrine_look): the festival lanterns' pool, the kento's window in the break and the hall lanterns' pools on the
 * podium read over 0.35; the torii tunnel away from the break under 0.15. The stone lanterns are candles (a soft glow: the
 * firebox's stone shades their own foot); the kento's light sits just off its window (inside its collider the gem could
 * not see it). From here on only their colours change.
 */
const LIGHTS = {
  street: { color: 0xffb060, cd: 24, dist: 8 },
  stoneLantern: { color: 0xffb870, cd: 3, dist: 3.2 },
  kento: { color: 0xffc080, cd: 12, dist: 2.6 },
  festival: { color: 0xff8a50, cd: 14, dist: 3.6 },
  shoji: { color: 0xffd8a0, cd: 4.5, dist: 4.5 },
  hall: { color: 0xff9a5a, cd: 10, dist: 5.5 },
  candle: { color: 0xffb860, cd: 0.35, dist: 1.4 },
} as const;

/** The sodium street lamp at the foot of the steps: its post (x, z) and its head out over the steps' foot (hx, hz). */
const STREET_LAMP = { x: 1.75, z: 3.3, hx: 2.17, hz: 3.72 } as const;
/** The street's iron gutter grate by the foot of the steps (a foley spot). */
const GRATE_AT = { x: 1.55, z: 7.4 } as const;
/** P4-023: drifts of fallen ginkgo leaves (`decal_ginkgo_leaves`, crunchy `paper` foley spots): x, y (floor), z, yaw, scale. */
export const SHRINE_LEAF_DRIFTS = [
  { x: 5.4, y: 0, z: 0.62, yaw: 0.3, scale: 0.9 },
  { x: 13.2, y: 0, z: 9.35, yaw: 2.2, scale: 0.85 },
  { x: 21.0, y: 0, z: 9.25, yaw: 1.1, scale: 0.8 },
  { x: 1.7, y: STREET_Y, z: 8.4, yaw: 0.7, scale: 0.75 },
] as const;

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
  // P7-176: the dressing beyond the fences (side shrines, bushes, bamboo, roots: bake targets on the hill) and the flat
  // dressing inside (moss, needles, tufts: drawn only).
  const pbD = new PartBuilder();
  const pbF = new PartBuilder();
  // The vegetation beyond the fences (bushes, ferns, bamboo, the sacred cedars' ropes and roots): drawn only (the bake
  // file's 400 KB limit: these were half its growth).
  const pbV = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;

  // ---- Materials.
  const gravelMat = kit.surface({ texture: 'tex_gravel_shrine', tint: 0xc8c6c0, wet: rainy });
  const stoneMat = kit.surface({ texture: 'tex_stone_shrine', tint: 0xd8d4cc, wet: rainy });
  // P7-312: the paving's slabs and the gravel at a near texel density (slabs about 30 cm, stones 1 to 3.5 cm): at their own
  // tiles (2 m and 0.7 m) the slabs read soft and big next to sharp fine gravel.
  stoneMat.userData['tileMeters'] = SHRINE_GROUND.stoneTile;
  gravelMat.userData['tileMeters'] = SHRINE_GROUND.gravelTile;
  const mossMat = kit.surface({ texture: 'tex_moss_stone_path', tint: 0xc8c8c0, wet: rainy });
  const hinokiMat = kit.surface({ texture: 'tex_wood_hinoki_shrine', tint: 0xe8dcc8, wet: false });
  const kentoMat = kit.surface({ texture: 'tex_wood_hinoki_shrine', tint: 0x9a8a74, wet: false });
  const kawaraMat = kit.surface({ texture: 'tex_roof_tile_kawara', tint: 0xd0d4dc, wet: rainy });
  const streetMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x8a8a8a, wet: rainy });
  const plasterMat = kit.surface({ color: C.plaster, roughness: 0.9, metalness: 0 });
  const darkWoodMat = kit.surface({ color: C.darkWood, roughness: 0.8, metalness: 0 });
  const blackMat = kit.surface({ color: C.black, roughness: 0.6, metalness: 0 });
  const tileMat = kit.surface({ color: 0x6e6a64, roughness: 0.6, metalness: 0 });
  // P7-176: the board fences in old cypress (the hinoki texture is resident already; darkened): a flat dark slab before.
  const fenceMat = kit.surface({ texture: 'tex_wood_hinoki_shrine', tint: 0x9a8670, wet: rainy });
  // P7-176: cedar bark on the trunks; trunks and crowns unlit, out of the fog, veiled toward the haze by distance (their
  // height is mostly far up in the fog: lit and fogged they stood as pale blue pillars).
  const barkMat = kit.track(new THREE.MeshBasicMaterial({ color: 0xffffff, map: getTexture('tex_bark_cedar'), vertexColors: true, fog: false }));
  barkMat.name = 'ish_bark';
  disposers.push(() => releaseTexture('tex_bark_cedar'));
  // P7-312: the crowns' sprays, cores and the far silhouettes cut from one procedural atlas (`cedars.ts`), alpha tested.
  const groveAtlas = groveAtlasTexture();
  disposers.push(() => groveAtlas.dispose());
  const crownMat = kit.track(new THREE.MeshBasicMaterial({ color: 0xffffff, map: groveAtlas, vertexColors: true, fog: false, alphaTest: 0.42, side: THREE.DoubleSide }));
  crownMat.name = 'ish_crowns';
  // P7-321: cards seen edge on fade out (no hard shards looking straight up into the crowns).
  addCardFade(crownMat);
  const crownHaze = new THREE.Color(night ? SHRINE_LOOK.crownHaze : 0x8a9aa8);
  // The paper glow of every lantern (the festival string, the kento's windows, the stone lanterns' fireboxes, the hall's).
  const paperMat = kit.surface({ texture: 'tex_paper_lantern', tint: 0xffffff, emissive: 0xff7a3a, emissiveIntensity: 0.9, wet: false });
  paperMat.emissiveMap = paperMat.map;
  practicals.push({ material: paperMat, emissiveBase: 0.9, minOn: night ? 0.2 : 0 });
  // P7-299: the kento's paper, set back in its frame: a paler, lower glow than the festival paper (its own copy read as a
  // flat red square from the path); a dull albedo, since its own candle's light 0.45 m off the north face burned a pale one white.
  const kentoPaperMat = kit.surface({ color: 0x766c60, roughness: 0.95, metalness: 0, emissive: 0xffbe78, emissiveIntensity: 0.3, wet: false });
  practicals.push({ material: kentoPaperMat, emissiveBase: 0.3, minOn: night ? 0.2 : 0 });
  const shojiMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, emissive: 0xffd8a0, emissiveIntensity: night ? 0.55 : 0 }));
  shojiMat.envMapIntensity = 0.1;
  // P4-023: the priest house's glazed sliding door, frosted and lit from the entrance hall behind it.
  const doorGlassMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x5e5a54, roughness: 0.45, emissive: 0xffc890, emissiveIntensity: night ? 0.11 : 0 }));
  doorGlassMat.envMapIntensity = 0.2;
  // P4-023: the torii's lacquer, damp in the fog (its own copies of the paint, so the batches keep theirs).
  const lacquerMat = propKit.ownMaterial('paint', 'torii_lacquer') as THREE.MeshStandardMaterial;
  lacquerMat.roughness = SHRINE_LOOK.lacquer.roughness;
  lacquerMat.envMapIntensity = SHRINE_LOOK.lacquer.env;
  // P7-425: the buildings keep their form in the fog (`hazeForm.ts`): the hall, the priest house, the kento, the temizuya
  // and the side shrines (prop wood and paint) read with lighter walls, darker roofs and much darker undersides in the haze
  // instead of flat blue grey slabs. Floors, the torii's lacquer and the lit paper keep the plain fog.
  const haze = hazeFormUniforms(SHRINE_HAZE);
  for (const m of [kawaraMat, plasterMat, darkWoodMat, hinokiMat, kentoMat, tileMat, fenceMat, propKit.material('wood'), propKit.material('paint'), propKit.material('enamel')]) useHazeForm(m, haze);
  // P4-023 living world (render only): the region's wind (paper shide, the omikuji, the lanterns), flickering candles.
  const wind = new WindSet(ID, variant.weather);
  const paperWind = new WindGeometry();
  const motion = lightMotionFor(root);
  const candles: Array<{ light: THREE.PointLight; base: number; phase: number; pr: Practical }> = [];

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
  const point = (pos: V3, l: { color: number; cd: number; dist: number }, name: string, candle?: number): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    p.name = name;
    root.add(p);
    const pr: Practical = { light: p, lightBase: l.cd, minOn: 0 };
    practicals.push(pr);
    // A candle flame: it flutters (drawn through the light motion set; the gem keeps reading the flutter).
    if (candle !== undefined) candles.push({ light: p, base: l.cd, phase: candle, pr });
    return p;
  };

  // ---- The street, the building across it, the stone bank and the steps.
  tbox([STREET.x0, STREET_Y - 0.3, STREET.z0], [STREET.x1, STREET_Y, STREET.z1], streetMat, 'street', 'concrete');
  const farMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x6a6660, wet: false });
  tbox([STREET.x0 - 1.0, STREET_Y, STREET.z0], [STREET.x0, 6.0, STREET.z1], farMat, 'street_block', 'concrete');
  // Its shuttered shop front at street level (P7-409: its windows, floors and the town round it are `streetBlock.ts`, drawn
  // in front of it below).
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
  const paveRects: PaveRect[] = [];
  const pave = (x0: number, x1: number, z0: number, z1: number, tag: string): void => {
    paveRects.push({ x0, x1, z0, z1, y: PAVE });
    tbox([x0, 0, z0], [x1, PAVE, z1], stoneMat, tag, 'concrete');
  };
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
    tbox([STEPS_TOP_X, 0, FENCE.zN - 0.05], [PRIEST_HOUSE.x0, FENCE.h, FENCE.zN + 0.05], fenceMat, 'fence_n', 'wood');
    // P7-176: its boards (battens every 0.3 m), a cap rail and a kick board, so the lit fence is not a flat slab.
    for (let x = STEPS_TOP_X + 0.15; x < PRIEST_HOUSE.x0 - 0.05; x += 0.3) pbox('p', 'wood', 0x2e2218, [x - 0.012, 0.06, FENCE.zN - 0.065], [x + 0.012, FENCE.h - 0.04, FENCE.zN - 0.05]);
    pbox('p', 'wood', 0x3a2a1e, [STEPS_TOP_X, FENCE.h - 0.04, FENCE.zN - 0.08], [PRIEST_HOUSE.x0, FENCE.h + 0.03, FENCE.zN + 0.06]);
    pbox('p', 'wood', 0x2a1e16, [STEPS_TOP_X, 0, FENCE.zN - 0.075], [PRIEST_HOUSE.x0, 0.12, FENCE.zN - 0.05]);
    for (let x = STEPS_TOP_X + 0.4; x < PRIEST_HOUSE.x0; x += 1.8) pbox('p', 'wood', 0x3a2a1e, [x - 0.04, 0, FENCE.zN - 0.1], [x + 0.04, FENCE.h + 0.08, FENCE.zN - 0.05]);
    tbox([PRIEST_HOUSE.x1, 0, FENCE.zN - 0.05], [FENCE.xE, FENCE.h, FENCE.zN + 0.05], fenceMat, 'fence_ne', 'wood');
    // The east fence behind the hall.
    tbox([FENCE.xE - 0.05, 0, PRECINCT_Z0()], [FENCE.xE + 0.05, FENCE.h, PRECINCT_Z1()], fenceMat, 'fence_e', 'wood');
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
      pcyl('p', 'paint', C.vermilion, [G.x, 0.4, z], [G.x, G.h - 0.3, z], G.r, 28, G.r * 0.9);
      pcyl('p', 'paint', C.black, [G.x, 0, z], [G.x, 0.4, z], G.r + 0.025, 28);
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
    // P7-246: 30 percent bigger, set east on the plinth (its west side stays Shiro's perch).
    foxParts(FOX.x + FOX_STATUE.dx, FOX.top, z, face, holds);
    const FC = FOX_STATUE.col;
    col([FOX.x + FC.x0, FOX.top, z - FC.half], [FOX.x + FC.x1, FOX.top + FC.h, z + FC.half], 'fox', 'concrete');
    // Coins and a candle stub left on the plinth's foot (offerings).
  }

  /** A seated stone fox at (x, y, z) facing `face` (yaw: 0 faces +z). */
  function foxParts(x: number, y: number, z: number, face: number, holds: 'key' | 'jewel'): void {
    const S = 0xaaa69c;
    const M = 0x8e9682;
    // P7-246: the sitting fox of an inari shrine, 30 percent bigger: slim upright body, a long pointed muzzle, tall
    // pointed ears with hollow fronts, a thick tail curling up its back to a flame tip, the red bib, worn eyes.
    pb.group({ at: [x, y, z], rot: [0, face, 0], scale: FOX_STATUE.scale }, () => {
      // Haunches, body (leaning up), chest, neck, head.
      pb.sphere('oily', S, 0.12, { at: [0, 0.11, -0.03], scale: [0.95, 0.85, 1.15] }, 12);
      pb.sphere('oily', S, 0.09, { at: [0, 0.27, 0.04], scale: [0.85, 1.55, 0.9], rot: [-0.25, 0, 0] }, 12);
      pb.cyl('oily', S, 0.045, 0.06, 0.12, { at: [0, 0.42, 0.075], rot: [-0.2, 0, 0] }, 12);
      pb.sphere('oily', S, 0.062, { at: [0, 0.5, 0.1], scale: [0.95, 0.85, 1.05] }, 14);
      // The muzzle: a long tapering snout, its nose tip darker.
      pb.cyl('oily', S, 0.011, 0.04, 0.13, { at: [0, 0.48, 0.19], rot: [HALF_PI + 0.15, 0, 0] }, 10);
      pb.sphere('oily', 0x6e6c66, 0.013, { at: [0, 0.471, 0.255] }, 8);
      for (const s of [-1, 1]) {
        // Ears: tall flat pointed cones, tilted out, a hollow (darker) front.
        pb.cyl('oily', S, 0.002, 0.034, 0.11, { at: [s * 0.036, 0.6, 0.085], rot: [-0.12, 0, s * 0.2], scale: [1, 1, 0.55] }, 8);
        pb.cyl('oily', 0x7e7a72, 0.001, 0.022, 0.08, { at: [s * 0.036, 0.592, 0.096], rot: [-0.12, 0, s * 0.2], scale: [1, 1, 0.3] }, 6);
        // The eyes: worn narrow slits.
        pb.box('oily', 0x5a5852, [0.022, 0.006, 0.012], { at: [s * 0.03, 0.515, 0.155], rot: [0, s * 0.5, s * -0.3] });
        // Front legs and paws.
        pb.cyl('oily', S, 0.02, 0.024, 0.24, { at: [s * 0.045, 0.12, 0.12] }, 8);
        pb.sphere('oily', S, 0.028, { at: [s * 0.045, 0.015, 0.14], scale: [1, 0.6, 1.3] }, 8);
        // Moss in the folds (the small detail).
        pb.sphere('oily', M, 0.03, { at: [s * 0.085, 0.05, -0.1], scale: [1, 0.5, 1.4] }, 8);
      }
      // The tail: thick, curling up the back, then a flame shaped tip (lighter stone).
      pb.tube('oily', S, [[0, 0.06, -0.15], [0.035, 0.18, -0.25], [0.03, 0.32, -0.24], [0.015, 0.42, -0.19]], 0.05, undefined, 8, 16);
      pb.sphere('oily', 0xb8b4aa, 0.05, { at: [0.015, 0.43, -0.185], scale: [1, 1.1, 1] }, 10);
      pb.cyl('oily', 0xb8b4aa, 0.004, 0.044, 0.1, { at: [0.012, 0.49, -0.21], rot: [-0.55, 0, -0.1] }, 8);
      pb.sphere('oily', M, 0.025, { at: [0.04, 0.3, -0.25], scale: [1, 1.4, 0.6] }, 8);
      // The red bib round the neck (a cloth cone, front half) and its tie.
      const bib = new THREE.CylinderGeometry(0.068, 0.11, 0.12, 14, 1, true, -HALF_PI, Math.PI);
      // P7-213: the bib in the delivered red cloth art (its own surface, decoded small).
      pb.add('foxBib', 0xffffff, bib, { at: [0, 0.36, 0.06], rot: [-0.25, 0, 0] });
      pb.torus('foxBib', 0xd8d0d0, 0.055, 0.008, { at: [0, 0.415, 0.07], rot: [HALF_PI - 0.2, 0, 0] }, 4, 14);
      if (holds === 'key') {
        // A key in its mouth: a bar across the snout and a ring.
        pb.cyl('paint', 0xb89a50, 0.008, 0.008, 0.12, { at: [0, 0.465, 0.215], rot: [0, 0, HALF_PI] }, 6);
        pb.torus('paint', 0xb89a50, 0.022, 0.006, { at: [0.07, 0.465, 0.215], rot: [0, HALF_PI, 0] }, 5, 12);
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
    if (night) point([x, (L.platformY[1] + L.boxTop) / 2, z], LIGHTS.stoneLantern, `${name}_light`, x * 1.7 + z);
  };
  for (const l of STONE_LANTERNS) stoneLantern(l.x, l.z, `ish_${l.id}`);

  await ctx.slice?.();

  // ---- The torii tunnel: one torii built once, instanced along both sections (one draw a surface).
  const toriiGeos: Array<[PropMatId, THREE.BufferGeometry]> = [];
  {
    const t = new PartBuilder();
    const H = TORII;
    for (const z of [-H.half, H.half]) {
      // P7-268: 24 sides (30 degrees a facet at 12 read faceted along the whole tunnel; one geometry, instanced).
      t.cyl('paint', C.vermilion, H.postR * 0.92, H.postR, H.kasagiY - H.collarH, { at: [0, (H.collarH + H.kasagiY) / 2, z] }, 24);
      t.cyl('paint', C.black, H.collarR, H.collarR + 0.004, H.collarH, { at: [0, H.collarH / 2, z] }, 24);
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
      // P4-023: the painted parts in the damp lacquer (glossier: the lanterns' highlights run down the posts).
      const im = new THREE.InstancedMesh(geo, mat === 'paint' ? lacquerMat : propKit.material(mat), toriiAt.length);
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
    // P4-023: its body in the old darker cypress (the pale hinoki burned white a hand from its own candle's light).
    tbox([K.x0, K.base.top, K.z0], [K.x1, K.window[0], K.z1], kentoMat, 'kento_body', 'wood', true);
    // P7-299: a wooden kento, not a red square on a post: a dark foot plate and a shelf (nakadai) round the post, a framed
    // fire box (corner posts, top and bottom rails, a shoji lattice over each window) with its paper set 8 mm back inside
    // the frame and glowing low and warm, a frieze over it and a hipped copper roof with a flat crown (the rat's landing).
    // Everything stays inside the collider on the west face (the climb face) but the roof's thin eave. The candle's light
    // stands outside the lantern and casts no shadow, so every face turned to it burns: keep recesses and overhangs shallow.
    const cx = (K.x0 + K.x1) / 2;
    const cz = (K.z0 + K.z1) / 2;
    const [w0, w1] = K.window;
    const frame = 0x4a3626;
    pbox('p', 'paint', 0x3a2a1e, [K.x0, K.base.top, K.z0 - 0.012], [K.x1 + 0.012, K.base.top + 0.07, K.z1 + 0.012]);
    pbox('p', 'paint', 0x3a2a1e, [K.x0, w0 - 0.05, K.z0 - 0.014], [K.x1 + 0.014, w0, K.z1 + 0.014]);
    // The shelf's brackets under it (south, north and east faces).
    for (const z of [K.z0 + 0.06, K.z1 - 0.06]) pbox('p', 'paint', 0x32241a, [K.x1, w0 - 0.11, z - 0.012], [K.x1 + 0.012, w0 - 0.05, z + 0.012]);
    for (const x of [K.x0 + 0.08, K.x1 - 0.08]) for (const z of [K.z0 - 0.012, K.z1]) pbox('p', 'paint', 0x32241a, [x - 0.012, w0 - 0.11, z], [x + 0.012, w0 - 0.05, z + 0.012]);
    // Corner posts and the top and bottom rails of the fire box (solid bands: the paper box is solid behind them).
    const post = 0.035;
    for (const [x, z] of [[K.x0, K.z0], [K.x1, K.z0], [K.x0, K.z1], [K.x1, K.z1]] as const) pbox('p', 'paint', frame, [x - (x === K.x0 ? 0 : post), w0, z - (z === K.z0 ? 0 : post)], [x + (x === K.x0 ? post : 0), w1, z + (z === K.z0 ? post : 0)]);
    const railLo = 0.035;
    const railHi = 0.04;
    pbox('p', 'paint', frame, [K.x0, w0, K.z0], [K.x1, w0 + railLo, K.z1]);
    pbox('p', 'paint', frame, [K.x0, w1 - railHi, K.z0], [K.x1, w1, K.z1]);
    const inset = 0.008;
    const paper = new THREE.BoxGeometry(K.x1 - K.x0 - 2 * inset, w1 - w0, K.z1 - K.z0 - 2 * inset);
    const pm = mesh(paper, kentoPaperMat, [cx, (w0 + w1) / 2, cz], { dynamic: true });
    pm.name = 'ish_kento_paper';
    pm.userData['reflectCard'] = false;
    // The shoji lattice on each face: two uprights and two cross bars in the opening, from the paper out to 4 mm inside the
    // face (the west face's bars stay behind the climb face).
    const bar = 0.008;
    const ya = w0 + railLo;
    const yb = w1 - railHi;
    const lat = 0x5a4232;
    for (const s of [-1, 1] as const) {
      // West (s -1) and east (s 1) faces: bars run along z.
      const xIn = s < 0 ? K.x0 + inset : K.x1 - inset;
      const xOut = s < 0 ? K.x0 + 0.004 : K.x1 - 0.004;
      const [xa, xb] = [Math.min(xIn, xOut), Math.max(xIn, xOut)];
      for (const t of [1 / 3, 2 / 3]) {
        const z = K.z0 + post + (K.z1 - K.z0 - 2 * post) * t;
        pbox('p', 'paint', lat, [xa, ya, z - bar / 2], [xb, yb, z + bar / 2]);
        const y = ya + (yb - ya) * t;
        pbox('p', 'paint', lat, [xa, y - bar / 2, K.z0 + post], [xb, y + bar / 2, K.z1 - post]);
      }
      // South (s -1) and north (s 1) faces: bars run along x.
      const zIn = s < 0 ? K.z0 + inset : K.z1 - inset;
      const zOut = s < 0 ? K.z0 + 0.004 : K.z1 - 0.004;
      const [za, zb] = [Math.min(zIn, zOut), Math.max(zIn, zOut)];
      for (const t of [1 / 3, 2 / 3]) {
        const x = K.x0 + post + (K.x1 - K.x0 - 2 * post) * t;
        pbox('p', 'paint', lat, [x - bar / 2, ya, za], [x + bar / 2, yb, zb]);
        const y = ya + (yb - ya) * t;
        pbox('p', 'paint', lat, [K.x0 + post, y - bar / 2, za], [K.x1 - post, y + bar / 2, zb]);
      }
    }
    // The frieze over the fire box, then the hipped roof: a square frustum (a four sided cylinder turned 45 degrees) from
    // its eave out over every face down to its flat crown, and a thin fascia under the eave's edge.
    const roofY0 = K.top - 0.085;
    tbox([K.x0, w1, K.z0], [K.x1, roofY0, K.z1], kentoMat, 'kento_head', null);
    const half = (K.x1 - K.x0) / 2;
    const eave = 0.034;
    const crown = half + 0.018;
    const roof = 0x4e6a5c;
    pb.cyl('paint', roof, crown * Math.SQRT2, (half + eave) * Math.SQRT2, 0.072, { at: [cx, roofY0 + 0.036, cz], rot: [0, Math.PI / 4, 0] }, 4, true);
    // Its soffit near black: the candle's shadowless light just under it burned a lighter one white.
    pbox('p', 'paint', 0x0a0806, [cx - half - eave, roofY0 - 0.002, cz - half - eave], [cx + half + eave, roofY0 + 0.001, cz + half + eave]);
    pbox('p', 'paint', 0x5a7868, [cx - crown, roofY0 + 0.072, cz - crown], [cx + crown, K.top, cz + crown]);
    // A ridge knob would sit where the rat lands: a low copper boss at each crown corner instead.
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) psph('p', 'paint', 0x6a8a78, [cx + dx * (crown - 0.012), K.top, cz + dz * (crown - 0.012)], 0.011, 6, [1, 0.6, 1]);
    col([K.x0, K.base.top, K.z0], [K.x1, K.top, K.z1], 'kento', 'wood');
    // Its candle behind the paper (P4-023: the gem's light sits just off the north window, toward the path; inside the
    // kento's collider the gem never saw it).
    if (night) point([(K.x0 + K.x1) / 2 - 0.1, K.window[0] + 0.1, K.z1 + 0.45], LIGHTS.kento, 'ish_kento_light', 2.3);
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
    // P4-028: the eaves cable's first point is its level lead in on the tiles (the roof is its floor there): no collider.
    const solid = line.id === 'eaves_cable' ? pts.slice(1) : pts;
    for (let i = 0; i + 1 < solid.length; i++) cylCol(solid[i] as V3, solid[i + 1] as V3, line.radius, line.id, line.surface);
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
          // A zigzag paper shide (four steps of white paper), P4-023: a piece of the paper wind mesh (it stirs in the air).
          const quads: Quad[] = [];
          for (let j = 0; j < 4; j++) {
            const x0 = p[0] - 0.035 + (j % 2) * 0.035;
            const y0 = p[1] - 0.06 * (j + 1);
            quads.push([[x0, y0 + 0.06, p[2]], [x0 + 0.035, y0 + 0.06, p[2]], [x0 + 0.035, y0, p[2]], [x0, y0, p[2]]]);
          }
          paperWind.add(`ish_shide_${k}`, 'paper', paperQuads(quads, 0xf2eee4), { pivot: p, down: [0, -1, 0], axis: [0, 0, 0.75], phase: k * 1.31 });
        } else pcyl('p', 'cloth', 0xb8a468, [p[0], p[1] - 0.16, p[2]], [p[0], p[1], p[2]], 0.012, 6, 0.004);
      }
    } else if (line.id === 'eaves_cable') {
      // The old cable off the eave, on into the fog toward the rooftops.
      const far: V3 = [EAVES_CABLE.far[0] - 0.1, EAVES_CABLE.far[1] + 1.2, EAVES_CABLE.far[2] + 2.6];
      // (P4-028: drawn from its bracket; the balance line's first point is its level lead in on the tiles.)
      pb.tube('rubber', 0x1a1c1e, [...pts.slice(1).map((p) => [p[0], p[1], p[2]] as V3), far], EAVES_CABLE.r, undefined, 6, 30);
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
    // P4-023: each lantern swings a little from its top in the hill's air, out of step (the festival string's across the
    // string, the hall's heavy pair and the ema rack's barely). The string itself (a balance line) never moves.
    wind.addSwayer(
      instanceSwayer(
        'ish_lanterns',
        'lantern',
        all.map((l, i) => {
          const heavy = i >= lanterns.length;
          return {
            instances: [[bodies, i], [caps, i * 2], [caps, i * 2 + 1]] as Array<[THREE.InstancedMesh, number]>,
            hinge: [l.x, l.y + LH * l.s, l.z] as V3,
            hem: [l.x, l.y, l.z] as V3,
            axis: [0.12 * Math.sin(i * 1.7), 0, heavy ? 0.22 : 0.7 + 0.15 * Math.sin(i * 2.3)] as V3,
            side: [heavy ? 0.08 : 0.2, 0, 0] as V3,
            phase: 0.4 + i * 1.93,
          };
        }),
      ),
    );
    // The hall lanterns' hangers from the eave's underside.
    for (const l of hallLanterns.slice(0, 2)) pcyl('p', 'metal', 0x2a2a2a, [l.x, l.y + 0.3 * l.s, l.z], [l.x, roofY(l.x) - 0.16, l.z], 0.004, 4);
    // The ema lantern's bracket off its post.
    const el = hallLanterns[2];
    if (el) pbox('p', 'wood', 0x4a3626, [el.x - 0.01, el.y + 0.24, EMA.z - 0.1], [el.x + 0.01, el.y + 0.26, EMA.z - 0.03]);
    if (night) {
      point([(POLES.p1[0] + POLES.p2[0]) / 2, 1.95, POLES.p1[1]], LIGHTS.festival, 'ish_festival_light');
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
    // Two ropes between the posts with the plaques hanging on them by their strings, turned a little each way (both
    // faces). P7-246: each plaque is a pentagon board (a gabled top), most with a painted picture on its face.
    const ema = new THREE.Shape();
    ema.moveTo(-0.055, 0);
    ema.lineTo(0.055, 0);
    ema.lineTo(0.055, 0.07);
    ema.lineTo(0, 0.1);
    ema.lineTo(-0.055, 0.07);
    ema.closePath();
    const PICS = [0xc0362a, 0xf0ece2, 0x2a2622, 0xd09a3a, 0xc0362a];
    let n = 0;
    for (const y of E.ropes) {
      pcyl('p', 'cloth', 0xc8b888, [E.posts[0], y, E.z], [E.posts[2], y, E.z], 0.005, 4);
      for (let x = E.posts[0] + 0.08; x < E.posts[2] - 0.06; x += 0.085) {
        n++;
        if (Math.abs(x - E.posts[1]) < 0.07) continue;
        const side = n % 2 ? 1 : -1;
        const tilt = Math.sin(n * 3.7) * 0.1;
        const yaw = Math.sin(n * 2.3) * 0.14;
        const tint = 0xd8c8a4 - ((n * 37) % 5) * 0x050403;
        const zf = E.z + side * 0.02;
        const top = y - 0.032;
        const turn: V3 = [0, yaw + (side < 0 ? Math.PI : 0), tilt];
        // The board hangs from its string's hole at its peak: turned about that point.
        const g = new THREE.ExtrudeGeometry(ema, { depth: 0.007, bevelEnabled: false });
        g.translate(0, -0.1, -0.0035);
        pb.add('paint', tint, g, { at: [x, top, zf], rot: turn });
        // The picture painted on its face (one board in five plain).
        if (n % 5) {
          const pic = new THREE.PlaneGeometry(0.07, 0.045);
          pic.translate(0, -0.06, 0.0045);
          pb.add('paint', PICS[n % PICS.length] ?? 0xc0362a, pic, { at: [x, top, zf], rot: turn });
        }
        // Its string from the rope down to the hole, red or white.
        pcyl('p', 'cloth', n % 3 ? 0xc82a20 : 0xf0ece0, [x, y, E.z], [x, top - 0.006, zf], 0.0015, 3);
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
    pbox('p', 'cloth', SHRINE_LOOK.cloth, [T.x0 - 0.01, T.top - 0.006, T.z0 - 0.01], [T.x1 + 0.01, T.top, T.z1 + 0.01]);
    col([T.x0 - 0.01, T.top - 0.04, T.z0 - 0.01], [T.x1 + 0.01, T.top, T.z1 + 0.01], 'offering_cloth', 'cloth');
    // The drape: the south (sando) side and the west end hang in soft pleats to 6 cm off the gravel, a red band along the
    // hem, a purple woven border where it folds over the table's edge (P7-246: a flat plane before).
    // P7-206: the drape read as a plain cream box (the brightest flat area): each pleat now takes its own shade (the folds
    // facing away a step darker), the hem sags a little unevenly, the foot carries a damp grey band where the gravel splashes
    // it, a few water stains run down from the edge, and paper shide hang over the front. `decal_offering_spread` (the cloth's
    // printed spread) stays a future art hook on the top.
    const ih = (i: number, k: number): number => ((Math.imul(i * 7919 + k * 104729 + 13, 2654435761) >>> 0) % 997) / 997;
    let pleatN = 0;
    const pleats = (a: V3, b: V3, out: V3): void => {
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = Math.max(2, Math.round(len / 0.055));
      const ux = (b[0] - a[0]) / len;
      const uz = (b[2] - a[2]) / len;
      const step = len / n;
      for (let i = 0; i < n; i++) {
        const d0 = i % 2 ? 0.016 : 0;
        const d1 = i % 2 ? 0 : 0.016;
        const p0: V3 = [a[0] + ux * step * i + out[0] * d0, 0, a[2] + uz * step * i + out[2] * d0];
        const p1: V3 = [a[0] + ux * step * (i + 1) + out[0] * d1, 0, a[2] + uz * step * (i + 1) + out[2] * d1];
        const w = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
        const yaw = -Math.atan2(p1[2] - p0[2], p1[0] - p0[0]);
        const cx = (p0[0] + p1[0]) / 2;
        const cz = (p0[2] + p1[2]) / 2;
        // The cloth (the folds shade themselves by facing, and each its own shade) and its red hem, a little uneven.
        const n0 = pleatN++;
        const shade = new THREE.Color(SHRINE_LOOK.clothDrape).multiplyScalar((i % 2 ? 0.93 : 1.0) - 0.06 * ih(n0, 1));
        const sag = 0.012 * ih(n0, 2);
        const hem = 0.1 - sag;
        pb.box('cloth', shade.getHex(), [w + 0.002, T.top - hem, 0.004], { at: [cx, (T.top + hem) / 2, cz], rot: [0, yaw, 0] });
        pb.box('cloth', 0xb82a20, [w + 0.002, 0.04, 0.006], { at: [cx, hem - 0.02, cz], rot: [0, yaw, 0] });
        // The damp foot: a grey brown band over the hem (splashed from the gravel), proud of the cloth by a hair.
        const nx = out[0] * 0.0032;
        const nz = out[2] * 0.0032;
        pb.box('cloth', new THREE.Color(0x5e5850).multiplyScalar(0.9 + 0.15 * ih(n0, 3)).getHex(), [w + 0.002, 0.05 + 0.03 * ih(n0, 4), 0.002], { at: [cx + nx, hem + 0.045, cz + nz], rot: [0, yaw, 0] });
        // Now and then a water stain runs down from the table's edge (a long pale brown streak).
        if (ih(n0, 5) > 0.7) {
          const sl = 0.18 + 0.3 * ih(n0, 6);
          pb.box('cloth', 0x6e6458, [w * 0.6, sl, 0.002], { at: [cx + nx, T.top - 0.07 - sl / 2, cz + nz], rot: [0, yaw, 0] });
        }
      }
    };
    pleats([T.x0 - 0.01, 0, T.z0 - 0.012], [T.x1 + 0.012, 0, T.z0 - 0.012], [0, 0, -1]);
    pleats([T.x0 - 0.012, 0, T.z0 - 0.01], [T.x0 - 0.012, 0, T.z1 + 0.012], [-1, 0, 0]);
    pbox('p', 'cloth', 0x4a2a5a, [T.x0 - 0.038, T.top - 0.05, T.z0 - 0.038], [T.x1 + 0.014, T.top + 0.001, T.z0 - 0.032]);
    pbox('p', 'cloth', 0x4a2a5a, [T.x0 - 0.038, T.top - 0.05, T.z0 - 0.038], [T.x0 - 0.032, T.top + 0.001, T.z1 + 0.014]);
    // P7-206: a straw shimenawa cord along the front's border with three paper shide hanging from it (zigzag strips), and a
    // gold kitsune crest stitched in the middle of the front.
    pcyl('p', 'cloth', 0xb8a070, [T.x0 - 0.04, T.top - 0.055, T.z0 - 0.042], [T.x1 + 0.016, T.top - 0.055, T.z0 - 0.042], 0.009, 6);
    for (const sx of [T.x0 + 0.16, (T.x0 + T.x1) / 2, T.x1 - 0.14]) {
      for (let k = 0; k < 4; k++) {
        const zig = k % 2 ? 0.012 : -0.012;
        pb.box('paper', 0xe8e4da, [0.03, 0.042, 0.002], { at: [sx + zig, T.top - 0.08 - k * 0.04, T.z0 - 0.044 - k * 0.0015], rot: [0.04, 0, k % 2 ? 0.08 : -0.08] });
      }
    }
    {
      const cx = (T.x0 + T.x1) / 2;
      const cy = T.top - 0.38;
      pb.cyl('cloth', 0x8a6a2a, 0.07, 0.07, 0.002, { at: [cx, cy, T.z0 - 0.031], rot: [Math.PI / 2, 0, 0] }, 16);
      pb.cyl('cloth', 0x5a2a20, 0.055, 0.055, 0.002, { at: [cx, cy, T.z0 - 0.0325], rot: [Math.PI / 2, 0, 0] }, 16);
      // The fox's head in the ring: two ears and a narrow snout (gold thread).
      pb.box('cloth', 0xa8843a, [0.05, 0.035, 0.002], { at: [cx, cy - 0.005, T.z0 - 0.034] });
      pb.box('cloth', 0xa8843a, [0.014, 0.04, 0.002], { at: [cx, cy - 0.035, T.z0 - 0.034] });
      for (const s of [-1, 1]) pb.box('cloth', 0xa8843a, [0.014, 0.03, 0.002], { at: [cx + s * 0.018, cy + 0.025, T.z0 - 0.034], rot: [0, 0, s * -0.35] });
    }
    // At the cloth's foot on the gravel: a cup of sake someone set down, two coins, a fallen fried tofu leaf.
    pb.lathe('plastic', 0xf0ece2, [[0.001, 0], [0.02, 0.0], [0.026, 0.024], [0.028, 0.026]], { at: [T.x0 + 0.28, 0.005, T.z0 - 0.09] }, 10);
    for (const [dx, dz] of [[0.42, -0.07], [0.46, -0.1]] as const) pb.cyl('enamel', 0xa8843a, 0.011, 0.011, 0.002, { at: [T.x0 + dx, 0.006, T.z0 + dz], rot: [0.1, 0, 0.12] }, 10);
    pb.box('cloth', 0xb87a3a, [0.05, 0.008, 0.032], { at: [T.x0 + 0.64, 0.008, T.z0 - 0.08], rot: [0, 0.6, 0.05] });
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
      pb.lathe('plastic', 0xc4c0b6, [[0.001, 0], [0.032, 0.002], [0.04, 0.05], [0.036, 0.11], [0.014, 0.15], [0.012, 0.175], [0.016, 0.18]], { at: [19.44 + dx, y, 6.42 + dz] }, 12);
    }
    col([19.4, y, 6.38], [19.57, y + 0.18, 6.49], 'sake_bottles', 'tile');
    for (const [x, z] of [[20.16, 5.84], [20.18, 5.93], [19.42, 6.22]] as const) pb.lathe('plastic', 0xf4f0e8, [[0.001, 0], [0.02, 0.0], [0.026, 0.02], [0.028, 0.022]], { at: [x, y, z] }, 10);
    // The Dobu-kai drop: a folded brown paper packet tied with string, half under the rice tray.
    pb.box('paper', 0x8a6a48, [0.09, 0.012, 0.06], { at: [20.12, y + 0.006, 5.97], rot: [0, 0.3, 0] });
    pb.box('cloth', 0x2a2a2a, [0.004, 0.014, 0.065], { at: [20.12, y + 0.007, 5.97], rot: [0, 0.3, 0] });
    // P4-023: the candle's flame (the stub is a small prop at (19.42, 5.84)): its light just over the flame lights the table
    // (the gem reads it there: the offering table is lit; under the cloth stays dark).
    if (night) point([19.42, y + 0.11, 5.84], LIGHTS.candle, 'ish_table_candle', 4.1);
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
  {
    // P7-246: the small saisen box south of the basin: a dark wooden box on four feet, brass caps on its top corners, a
    // brass ring on its front, eight slats across its top set at an angle (dark inside between them), coins caught in
    // the slats; above it the bell under the eave and its red rope wound with a white cord.
    const S = SAISEN;
    const cx = (S.x0 + S.x1) / 2;
    const cz = (S.z0 + S.z1) / 2;
    const w = S.x1 - S.x0;
    const d = S.z1 - S.z0;
    const body = S.top - 0.05;
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
    for (const [fx, fz] of corners) pb.box('wood', 0x4a3020, [0.05, 0.03, 0.05], { at: [cx + fx * (w / 2 - 0.03), 0.015, cz + fz * (d / 2 - 0.03)] });
    pb.bevelBox('wood', 0xc49a6c, [w, body - 0.03, d], { axis: 'y', r: 0.008 }, { at: [cx, (0.03 + body) / 2, cz] });
    // The rim round the top (four boards), standing up past the slats.
    for (const s of [-1, 1]) {
      pb.box('wood', 0xa87c54, [w + 0.01, 0.05, 0.025], { at: [cx, body + 0.025, cz + s * (d / 2 - 0.0075)] });
      pb.box('wood', 0xa87c54, [0.025, 0.05, d - 0.03], { at: [cx + s * (w / 2 - 0.0075), body + 0.025, cz] });
    }
    // Brass caps on the rim's four corners and a brass ring on the front (west face, toward the sando's end).
    for (const [fx, fz] of corners) pb.box('enamel', 0xb89a50, [0.032, 0.054, 0.032], { at: [cx + fx * (w / 2 - 0.01), body + 0.026, cz + fz * (d / 2 - 0.01)] });
    pb.torus('enamel', 0xb89a50, 0.045, 0.006, { at: [S.x0 - 0.002, body * 0.55, cz], rot: [0, HALF_PI, 0] }, 4, 16);
    // Inside: dark under the slats; the slats run along z, set at an angle (a coin slides off them into the box).
    pb.box('wood', 0x120c08, [w - 0.05, 0.004, d - 0.05], { at: [cx, body - 0.002, cz] });
    const slatX = (k: number): number => S.x0 + 0.035 + (k + 0.5) * ((w - 0.07) / 8);
    for (let k = 0; k < 8; k++) pb.box('wood', 0xd0a878, [0.03, 0.008, d - 0.05], { at: [slatX(k), body + 0.024, cz], rot: [0, 0, 0.5] });
    // Coins caught on the slats (a ten yen copper, a five yen brass, a one yen silver).
    for (const [k, dz, c] of [[2, -0.06, 0xb8743c], [5, 0.04, 0xc8a850], [6, -0.02, 0xd8dade]] as const) {
      pb.cyl('enamel', c, 0.011, 0.011, 0.0015, { at: [slatX(k) + 0.006, body + 0.036, cz + dz], rot: [0, 0, 0.5] }, 10);
    }
    col([S.x0, 0, S.z0], [S.x1, S.top, S.z1], 'saisen_small', 'wood');
    // The bell (suzu) under the eave on a short hanger, and its rope: red, wound with a white cord, a thick tassel end.
    const [rx, rz] = S.rope;
    const eave = roofY(rx) - 0.06;
    pcyl('p', 'metal', 0x2a2a2a, [rx, eave - 0.1, rz], [rx, eave + 0.04, rz], 0.006, 4);
    psph('p', 'enamel', 0xc0a258, [rx, eave - 0.17, rz], 0.07, 12);
    pbox('p', 'enamel', 0x2a2218, [rx - 0.06, eave - 0.2, rz - 0.004], [rx + 0.06, eave - 0.19, rz + 0.004]);
    pb.torus('enamel', 0xb89a50, 0.016, 0.004, { at: [rx, eave - 0.095, rz] }, 4, 10);
    const ropeTop = eave - 0.24;
    const ropeEnd = S.top + 0.38;
    pcyl('p', 'cloth', 0xc8302a, [rx, ropeEnd, rz], [rx, ropeTop, rz], 0.017, 8);
    const coil: V3[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      const a = t * Math.PI * 2 * 5;
      coil.push([rx + Math.cos(a) * 0.017, ropeEnd + (ropeTop - ropeEnd) * t, rz + Math.sin(a) * 0.017]);
    }
    pb.tube('cloth', 0xf0ece0, coil, 0.006, undefined, 3, 60);
    pcyl('p', 'cloth', 0xc8302a, [rx, ropeEnd - 0.14, rz], [rx, ropeEnd, rz], 0.032, 8, 0.018);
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
    // The glazed door (P4-023: frosted, lit from the entrance hall: it read as a black slab) and its muntins.
    mesh(new THREE.BoxGeometry(0.6, 1.86, 0.02), doorGlassMat, [16.75, 0.97, H.z0 - 0.03], { dynamic: true }).name = 'ish_door_glass';
    for (let y = 0.34; y < 1.86; y += 0.18) pbox('p', 'wood', 0x4a3426, [16.45, y, H.z0 - 0.045], [17.05, y + 0.018, H.z0 - 0.04]);
    for (const x of [16.6, 16.75, 16.9]) pbox('p', 'wood', 0x4a3426, [x - 0.01, 0.1, H.z0 - 0.045], [x + 0.01, 1.86, H.z0 - 0.04]);
    pbox('p', 'wood', 0x4a3426, [16.45, 0.1, H.z0 - 0.046], [17.05, 0.3, H.z0 - 0.04]);
    pbox('p', 'wood', 0x5a4030, [16.42, 0.04, H.z0 - 0.05], [17.08, 0.1, H.z0 - 0.01]);
    pbox('p', 'wood', 0x5a4030, [16.42, 1.86, H.z0 - 0.05], [17.08, 1.92, H.z0 - 0.01]);
    // The gap where the door stands open: the entrance hall's dim lamp on its plaster and the step up (P4-023).
    pbox('p', 'glow', 0x6a4a2c, [17.08, 0.04, H.z0 - 0.004], [17.5, 1.9, H.z0]);
    pbox('p', 'wood', 0x2a1e14, [17.08, 0.04, H.z0 - 0.012], [17.5, 0.2, H.z0 - 0.004]);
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
    // P4-023: an iron wind chime (furin) hung from a rafter of the front eave over the veranda, its paper strip in the air
    // (the ambience's chime one-shot comes from here).
    pcyl('p', 'cloth', 0x2a2420, [18.8, 2.405, 9.0], [18.8, 2.45, 9.0], 0.0015, 4);
    psph('p', 'enamel', 0x2e3034, [18.8, 2.38, 9.0], 0.032, 12, [1, 0.85, 1]);
    pcyl('p', 'enamel', 0x24262a, [18.8, 2.352, 9.0], [18.8, 2.36, 9.0], 0.033, 12);
    pcyl('p', 'cloth', 0x2a2420, [18.8, 2.3, 9.0], [18.8, 2.36, 9.0], 0.0012, 4);
    paperWind.add('ish_furin_tanzaku', 'paper', paperQuads([[[18.788, 2.3, 9.0], [18.812, 2.3, 9.0], [18.812, 2.2, 9.0], [18.788, 2.2, 9.0]]], 0xd84a3a), { pivot: [18.8, 2.3, 9.0], down: [0, -1, 0], axis: [0, 0, 1], phase: 0.7 });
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
    const lx = STREET_LAMP.x;
    const lz = STREET_LAMP.z;
    pcyl('s', 'enamel', 0x4a4e52, [lx, STREET_Y, lz], [lx, STREET_Y + 3.6, lz], 0.05, 10);
    // Its arm reaches out over the foot of the steps (north east).
    const hx = STREET_LAMP.hx;
    const hz = STREET_LAMP.hz;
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
  // P7-312: the cedar grove (`cedars.ts`): the first row, the second row and the two sacred cedars, built after the lights
  // (their light is written into the vertex colours).
  const grove = groveCedars();
  // P7-108: a frame back between the big parts below (a sliced build: a retry's build ahead under a light fade, a trip).
  await ctx.slice?.();
  // ---- P7-176 dressing (`dressing.ts`): the life round the tunnel. Beyond the fences (nothing walks there): the second
  // row of cedars, the two sacred cedars by the steps with their shimenawa and roots, the side shrines with their kitsune
  // and votive torii, bushes, ferns, a bamboo clump; inside, flat or high (no collider): moss in the stone joints, needle
  // drifts in the corners, grass and fern tufts by the kerbs, the gate's shimenawa; the four veranda pieces (solid, off
  // every route; the cat nav cuts them out).
  for (const [i, s0] of SHINBOKU.entries()) {
    // Its shimenawa round the trunk at 1.6 m (two straw strands), shide hanging from it, a wooden fence post at its foot.
    // P7-312: the rope hugs the new round trunk (its lean and its widest bark at that height).
    const t = grove.find((c) => c.seed === 90 + i);
    const ry = 1.6 - (t ? t.y : 0);
    const [sx, sz] = t ? trunkCentre(t, ry) : [s0.x, s0.z];
    const s = { x: sx, z: sz, r: s0.r };
    let ringR = s0.r * 0.88 + 0.05;
    if (t) for (let k = 0; k < 32; k++) ringR = Math.max(ringR, trunkRadius(t, ry, (k / 32) * Math.PI * 2) + 0.025);
    const ring: V3[] = Array.from({ length: 17 }, (_, k): V3 => [s.x + Math.cos((k / 16) * Math.PI * 2) * ringR, 1.6 + Math.sin(k * 1.9) * 0.012, s.z + Math.sin((k / 16) * Math.PI * 2) * ringR]);
    shimenawaRope(pbV, ring, 0.04);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + (i ? Math.PI / 4 : -Math.PI / 4) + Math.PI / 2;
      const p: V3 = [s.x + Math.cos(a) * (ringR + 0.03), 1.56, s.z + Math.sin(a) * (ringR + 0.03)];
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      const quads: Quad[] = [];
      for (let j = 0; j < 4; j++) {
        const o = -0.03 + (j % 2) * 0.03;
        const y0 = p[1] - 0.055 * (j + 1);
        quads.push([[p[0] + tx * o, y0 + 0.055, p[2] + tz * o], [p[0] + tx * (o + 0.03), y0 + 0.055, p[2] + tz * (o + 0.03)], [p[0] + tx * (o + 0.03), y0, p[2] + tz * (o + 0.03)], [p[0] + tx * o, y0, p[2] + tz * o]]);
      }
      paperWind.add(`ish_shinboku_shide_${i}_${k}`, 'paper', paperQuads(quads, 0xf2eee4), { pivot: p, down: [0, -1, 0], axis: [tx * 0.7, 0, tz * 0.7], phase: i * 2.1 + k * 1.3 });
    }
  }
  for (const r of rootPaths()) rootTube(pbV, r.pts, r.r);
  for (const [i, hk] of HOKORA.entries()) hokora(pbD, [hk.x, HILL_Y, hk.z], hk.yaw, i * 5 + 2);
  for (const [i, [x, z, r, tall]] of BUSHES.entries()) bush(pbV, [x, HILL_Y, z], r, i * 3 + 1, tall);
  for (const [i, [x, z, len]] of hillFerns().entries()) fern(pbV, [x, HILL_Y, z], len, i + 300);
  // The bamboo clump beyond the north fence: green culms with nodes, leaf sprays at the top (over the fence and the fog).
  for (let k = 0; k < BAMBOO.n; k++) {
    const x = BAMBOO.x + (h01(k, 111) - 0.5) * 1.4;
    const z = BAMBOO.z + (h01(k, 113) - 0.5) * 0.9;
    const hh = 4.2 + h01(k, 115) * 2.4;
    const lean: V3 = [(h01(k, 117) - 0.5) * 0.12, 0, (h01(k, 119) - 0.5) * 0.12];
    pbV.group({ at: [x, HILL_Y, z], rot: lean }, () => {
      pbV.cyl('paint', DC.bamboo, 0.022, 0.03, hh, { at: [0, hh / 2, 0] }, 7);
      for (let y = 0.5; y < hh - 0.3; y += 0.45) pbV.cyl('paint', 0x52602c, 0.034, 0.034, 0.02, { at: [0, y, 0] }, 7);
      for (let j = 0; j < 4; j++) pbV.sphere('cloth', j % 2 ? DC.leaf : DC.leafLight, 0.42, { at: [Math.sin(j * 2.1 + k) * 0.35, hh - 0.6 + j * 0.25, Math.cos(j * 2.1 + k) * 0.35], scale: [1.2, 0.38, 0.9], rot: [0, j * 1.7, 0] }, 7);
    });
  }
  for (const [i, m] of mossLines().entries()) mossStrip(pbF, m.a, m.c, m.w, i + 500);
  // P7-315: moss and grit in the lip stones' joints at the top of the steps, a tuft or two at their backs on the gravel.
  {
    const stones = lipStones(SHRINE_LIP);
    for (const [i, [, z]] of lipJoints(stones).entries()) {
      const s = stones[i]!;
      const top = Math.min(s.top, stones[i + 1]!.top);
      mossStrip(pbF, [SHRINE_LIP.x - 0.004, top - 0.003, z], [SHRINE_LIP.x + 0.1 + 0.08 * h01(i, 131), top - 0.003, z], 0.012, i + 560);
      needleDrift(pbF, [SHRINE_LIP.x - 0.07, SHRINE_LIP.tread, z + (h01(i, 132) - 0.5) * 0.1], 0.05, 0.08, i + 570, 6);
    }
    for (const [i, s] of stones.entries()) {
      if (s.zb > SANDO.z0 && s.za < SANDO.z1) continue;
      grassTuft(pbF, [SHRINE_LIP.x + s.depth + 0.02, 0, s.za + (s.zb - s.za) * (0.2 + 0.6 * h01(i, 133))], 0.05 + 0.03 * h01(i, 134), i + 580);
    }
  }
  for (const [i, [x, y, z, rx, rz]] of NEEDLE_DRIFTS.entries()) needleDrift(pbF, [x, y, z], rx, rz, i + 700, Math.round(30 + rx * 60));
  // P7-312: fallen needles along the sando's edges (the seam with the gravel).
  for (const [i, [x, z]] of SEAM_NEEDLES.entries()) needleDrift(pbF, [x, 0, z], 0.2, 0.055, i + 760, 22);
  for (const [i, [x, y, z, kind]] of tuftSpots().entries()) {
    if (kind === 1) fern(pbF, [x, y, z], 0.13, i + 900, 6);
    else grassTuft(pbF, [x, y, z], 0.07 + h01(i, 121) * 0.06, i + 900);
  }
  // The gate torii's shimenawa under its lower beam: a thick straw rope, four zigzag shide and straw tassels between them.
  shimenawaRope(pb, GATE_ROPE, 0.04);
  for (let k = 0; k < 4; k++) {
    const p = along(GATE_ROPE, 0.2 + k * 0.2);
    p[1] -= 0.035;
    const quads: Quad[] = [];
    for (let j = 0; j < 4; j++) {
      const z0 = p[2] - 0.045 + (j % 2) * 0.045;
      const y0 = p[1] - 0.075 * (j + 1);
      quads.push([[p[0], y0 + 0.075, z0], [p[0], y0 + 0.075, z0 + 0.045], [p[0], y0, z0 + 0.045], [p[0], y0, z0]]);
    }
    paperWind.add(`ish_gate_shide_${k}`, 'paper', paperQuads(quads, 0xf4f0e6), { pivot: p, down: [0, -1, 0], axis: [0.8, 0, 0], phase: k * 1.7 + 0.4 });
  }
  for (const u of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const p = along(GATE_ROPE, u);
    pcyl('p', 'cloth', DC.strawDark, [p[0], p[1] - 0.22, p[2]], [p[0], p[1] - 0.03, p[2]], 0.016, 6, 0.006);
  }
  // The veranda: the candle rack and the incense burner flanking the offertory box, the offering stand, the sake barrels.
  candleRack(pb);
  incenseBurner(pb);
  offeringStand(pb);
  sakeBarrels(pb);
  // Small stone lanterns along the side grounds' fences, lit (solid: their stone).
  for (const [i, l] of SIDE_LANTERNS.entries()) {
    sideLantern(pb, l.x, l.z);
    col([l.x - SIDE_LANTERN.half, 0, l.z - SIDE_LANTERN.half], [l.x + SIDE_LANTERN.half, SIDE_LANTERN.top, l.z + SIDE_LANTERN.half], `side_lantern_${i}`, 'concrete');
  }
  // The purification fountain in the courtyard's empty south corner (solid: the trough and the posts).
  temizuya(pb);
  for (const c of temizuyaColliders()) {
    if (c.r) cylCol(c.min, c.max, c.r, c.tag, 'wood');
    else col(c.min, c.max, c.tag, 'concrete');
  }
  for (const [k, v] of Object.entries(VERANDA_DRESS)) col([v.x0, VERANDA.top, v.z0], [v.x1, v.top, v.z1], `veranda_${k}`, k === 'candleRack' ? 'metal' : 'wood');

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
  for (const [x, y, z] of [[FOX.x + 0.26, FOX.top, FOX.zLeft + 0.23], [FOX.x + 0.26, FOX.top, FOX.zRight - 0.23], [KENTO.base.x1 - 0.05, KENTO.base.top, KENTO.z1 + 0.04], [19.9, TABLE.top, 5.8], [4.6, PAVE, 5.3], [8.1, PAVE, 5.1], [17.4, PAVE, 4.9]] as const) sm('coin', x, y, z, x * 2.3);
  for (const [x, y, z] of [[FOX.x + 0.25, FOX.top, FOX.zLeft - 0.24], [FOX.x + 0.25, FOX.top, FOX.zRight + 0.24], [19.42, TABLE.top, 5.84]] as const) sm('candle_stub', x, y, z, 0.3);
  sm('matchbox', 19.47, TABLE.top, 6.08, 0.6);
  for (const [x, z] of [[5.6, 8.6], [13.3, 3.4], [18.0, 3.0], [3.4, 1.2]] as const) sm('paper_scrap', x, 0, z, x);
  // P7-176: more of the season's litter on the side grounds (dry leaves blown off the hill, a dropped fortune slip, coins
  // by the temizuya) and candle stubs left on the stone lanterns' bases.
  for (const [i, [x, z]] of ([[4.6, 1.1], [6.1, 0.7], [8.4, 1.9], [9.9, 0.8], [11.3, 2.6], [12.6, 1.2], [14.4, 0.9], [15.1, 2.2], [16.0, 1.0], [19.9, 1.2], [20.6, 3.3], [4.8, 9.2], [7.4, 8.9], [8.1, 6.6], [11.7, 9.4], [14.1, 8.6], [15.3, 9.1], [20.4, 8.4]] as const).entries()) sm('leaf_dry', x, 0, z, i * 2.13 + 0.4);
  for (const [x, z] of [[10.7, 1.4], [16.9, 2.5], [8.8, 9.0]] as const) sm('paper_scrap', x, 0, z, x * 1.7, 0xf2eee4);
  for (const [x, z] of [[17.25, 2.35], [18.62, 0.82]] as const) sm('coin', x, 0, z, x * 3.1);
  for (const l of STONE_LANTERNS) for (const a of [0.6, 2.4]) sm('candle_stub', l.x + Math.cos(a) * 0.29, STONE_LANTERN.baseH, l.z + Math.sin(a) * 0.29, a);
  sm('bottle_cap', 2.0, STREET_Y, 6.9, 0.4, 0xc8281f);
  sm('cigarette_butt', 1.1, STREET_Y, 5.8, 1.2);
  sm('cigarette_butt', 0.4, STREET_Y, 4.1, 2.2);
  // P4-023 omikuji: paper fortunes knotted on a straw rope strung between two posts of the south fence in the forecourt
  // (the rope and the knots stay put; each slip's loose end is a piece of the paper wind mesh).
  {
    const z = FENCE.zS + 0.065;
    const y = 0.88;
    const xa = STEPS_TOP_X + 0.23;
    const xb = STEPS_TOP_X + 1.97;
    pb.tube('cloth', 0xb8a470, [[xa, y, z], [(xa + xb) / 2, y - 0.03, z], [xb, y, z]], 0.006, undefined, 6, 24);
    let k = 0;
    for (let x = xa + 0.06; x < xb - 0.04; x += 0.042 + 0.012 * Math.abs(Math.sin(k * 7.1)), k++) {
      const f = (x - xa) / (xb - xa);
      const ry = y - 0.03 * 4 * f * (1 - f);
      // The knot round the rope, then the loose end hanging (a slip folded lengthwise: 1.4 cm wide, 4 to 6 cm long).
      pb.box('paper', 0xeeeae0, [0.016, 0.02, 0.016], { at: [x, ry, z], rot: [0, 0, Math.sin(k * 3.3) * 0.3] });
      const len = 0.04 + 0.02 * Math.abs(Math.sin(k * 5.7));
      const lean = Math.sin(k * 2.9) * 0.012;
      const w = 0.007;
      const top: V3 = [x, ry - 0.008, z + 0.004];
      paperWind.add(`ish_omikuji_${k}`, 'paper', paperQuads([[[x - w, top[1], top[2]], [x + w, top[1], top[2]], [x + w + lean, top[1] - len, top[2] + 0.004], [x - w + lean, top[1] - len, top[2] + 0.004]]], k % 5 === 0 ? 0xe8dcc0 : 0xf2eee6), { pivot: top, down: [0, -1, 0], axis: [0, 0, 0.9], phase: k * 0.97 });
    }
  }
  await ctx.slice?.();
  // P4-023 reacting clutter (P2B-029): the leaves, coins, scraps and butts lying on the open floors (the gravel, the paving,
  // the street, the stoop) move when the rat brushes them; the ones on the plinths, the kento's foot and the table stay put.
  const onFloor = (pl: Placement): boolean => {
    const y = pl.pos[1];
    return Math.abs(y) < 1e-6 || Math.abs(y - PAVE) < 1e-6 || Math.abs(y - STREET_Y) < 1e-6 || Math.abs(y - STOOP.top) < 1e-6;
  };
  const loose = splitClutter(smalls.filter(onFloor));
  const clutterSet = new ClutterSet(propKit, loose.reactive, { seed: ID });
  for (const g of clutterSet.groups.values()) root.add(g);
  disposers.push(() => clutterSet.dispose());
  const batch = new PropBatch(propKit, { origin: [-6, -4], cell: 40 });
  batch.placeAll([...place, ...smalls.filter((pl) => !onFloor(pl)), ...loose.rest]);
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
    // P7-213: a white cat's wet prints up the sando to the offering table (Shiro was here before the rat, M23).
    // Lifted (the art's prints are dark grey: on the dark stone at night they vanished).
    { ...dg('decal_fox_pawprints_wet', 18.35, PAVE, 5.1, -HALF_PI + 0.08, 0.9), brightness: 3.4 },
    { ...dg('decal_fox_pawprints_wet', 19.55, PAVE, 5.0, -HALF_PI - 0.05, 0.9), brightness: 3.4 },
    // P4-023: drifts of fallen ginkgo leaves blown against the south fence, the north fence and the podium's corner, and in
    // the street's gutter (they crunch underfoot: `SHRINE_LEAF_DRIFTS` foley spots).
    ...SHRINE_LEAF_DRIFTS.map((d) => dg('decal_ginkgo_leaves', d.x, d.y, d.z, d.yaw, d.scale)),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());
  await ctx.slice?.();
  // P7-312 the ground blend (`groundBlend.ts`, render only): stones piled against every paving edge, a damp soil and moss
  // band on the gravel along it and moss in the slabs' rim joints, dew puddles on the slabs and the gravel (they catch the
  // lanterns).
  {
    const edges = paveEdges(paveRects, (x) => Math.abs(x - STEPS_TOP_X) < 0.02);
    const pebbleMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, metalness: 0 }));
    pebbleMat.name = 'ish_pebbles';
    const bandMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    bandMat.name = 'ish_edge_band';
    const wetMat = kit.track(new THREE.MeshStandardMaterial({ color: SHRINE_GROUND.wetColor, vertexColors: true, roughness: SHRINE_GROUND.wetRoughness, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    wetMat.envMapIntensity = SHRINE_GROUND.wetEnv;
    wetMat.name = 'ish_wet';
    for (const [g, mat, name, order] of [[edgePebbles(edges, 24, (x) => (x > SANDO.west[1] && x < SANDO.east[0] ? 0.4 : 1)), pebbleMat, 'ish_pebbles', 0], [edgeBands(edges), bandMat, 'ish_edge_band', 1], [wetPatches(WET_PATCHES), wetMat, 'ish_wet', 2]] as const) {
      geosOwn.push(g);
      const m = new THREE.Mesh(g, mat);
      m.name = name;
      m.receiveShadow = true;
      m.castShadow = false;
      m.renderOrder = order;
      m.userData['reflectCard'] = false;
      root.add(m);
    }
    // P7-315 the lip at the top of the steps: old step stones of their own widths and overhangs over a stone riser face
    // (no more straight line of paving over a gravel face).
    // P7-321: the slabs' fronts, sides and the riser face on a softened copy of the stone (`SHRINE_LIP_FRONT`): the masonry
    // map's lichen and joints squeezed into 5 cm fronts read as gritty gravel at 1x; at twice the tile, its variation
    // halved and its normal flattened they read as worn stone. The tops keep the paving's stone.
    const LF = SHRINE_LIP_FRONT;
    const frontMat = softenMap(kit.surface({ texture: 'tex_stone_shrine', tint: 0xd8d4cc, wet: rainy, normalScale: LF.normalScale }), LF.soften);
    // The softened map averages mix(1, channel mean / mean, strength) per channel: the colour makes the face's mean albedo
    // the tint times the map's channel means, as on the tops.
    const keep = (c: number): number => c / (1 + (c / LF.soften.mean - 1) * LF.soften.strength);
    frontMat.color.multiply(new THREE.Color().setRGB(keep(LF.mean[0]), keep(LF.mean[1]), keep(LF.mean[2])));
    frontMat.name = 'ish_step_lip_front';
    // P7-330: the fronts' own shade in vertex colour (`lipShade`: each stone's tone, a damp foot, stains, a worn arris).
    frontMat.vertexColors = true;
    for (const [part, mat, tile] of [['top', stoneMat, 1], ['sides', frontMat, LF.tile]] as const) {
      const lg = stepLipGeometry(SHRINE_LIP, tileForMaterial(stoneMat) * tile, part);
      geosOwn.push(lg);
      const lip = new THREE.Mesh(lg, mat);
      lip.name = part === 'top' ? 'ish_step_lip' : 'ish_step_lip_front';
      lip.receiveShadow = true;
      lip.castShadow = false;
      lip.userData['reflectCard'] = false;
      root.add(lip);
    }
  }

  await ctx.slice?.();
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

  // ---- P4-023 look and life (render only; the gem reads only the lights and the sky shade).
  // The street's iron gutter grate at the foot of the steps (it rings underfoot: a foley spot).
  pbox('s', 'metal', 0x2a2c2e, [GRATE_AT.x - 0.16, STREET_Y, GRATE_AT.z - 0.12], [GRATE_AT.x + 0.16, STREET_Y + 0.006, GRATE_AT.z + 0.12]);
  for (let gx = GRATE_AT.x - 0.13; gx <= GRATE_AT.x + 0.131; gx += 0.026) pbox('s', 'metal', 0x121314, [gx - 0.006, STREET_Y + 0.0062, GRATE_AT.z - 0.1], [gx + 0.006, STREET_Y + 0.0065, GRATE_AT.z + 0.1]);
  // The paper wind mesh: the shimenawa's shide and the omikuji slips (one draw, double sided paper).
  const paperMatW = kit.track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }));
  paperMatW.name = 'ish_paper_wind';
  paperMatW.envMapIntensity = 0.3;
  const paperMesh = wind.addMesh(paperWind, paperMatW, 'ish_wind_paper', false);
  if (paperMesh) root.add(paperMesh);
  disposers.push(() => wind.dispose());
  // Candle flicker (the stone lanterns, the kento, the table's candle): drawn through the light motion set (steady with the
  // no flashing setting or reduced motion); the gem keeps reading the flutter either way (`update`).
  let candleScale = 1;
  for (const [i, c] of candles.entries()) {
    motion.addFlicker({
      id: `ish_candle_${i}`,
      kind: 'candle',
      seed: c.phase,
      apply: (sm) => {
        c.light.intensity = c.base * practicalLevel(c.pr, candleScale) * sm.level;
      },
    });
  }
  const lightNamed = (name: string): THREE.PointLight | null => (root.getObjectByName(name) as THREE.PointLight | undefined) ?? null;
  // Glare (dusk and night): the paper lanterns a rat height camera looks up into, the street lamp under its shade.
  const glare: GlareSource[] = [];
  const glareAt = (id: string, at: V3, light: THREE.PointLight | null, l: { color: number; cd: number }, g: Omit<GlareSource, 'id' | 'at' | 'color' | 'light' | 'lightBase'>): void => {
    glare.push({ id, at, color: l.color, ...g, ...(light ? { light, lightBase: l.cd } : {}) });
  };
  const festMid = lanterns[Math.floor(lanterns.length / 2)];
  if (night) {
    for (const [i, l] of hallLanterns.slice(0, 2).entries()) glareAt(`ish_glare_hall_${i}`, [l.x, l.y + 0.27 * l.s, l.z], lightNamed(`ish_hall_light_${i}`), LIGHTS.hall, SHRINE_GLARE.lantern);
    if (festMid) glareAt('ish_glare_festival', [festMid.x, festMid.y + 0.15, festMid.z], lightNamed('ish_festival_light'), LIGHTS.festival, SHRINE_GLARE.lantern);
    glareAt('ish_glare_kento', [(KENTO.x0 + KENTO.x1) / 2, (KENTO.window[0] + KENTO.window[1]) / 2, KENTO.z1 + 0.02], lightNamed('ish_kento_light'), LIGHTS.kento, SHRINE_GLARE.small);
    for (const l of STONE_LANTERNS) glareAt(`ish_glare_${l.id}`, [l.x, (STONE_LANTERN.platformY[1] + STONE_LANTERN.boxTop) / 2, l.z], lightNamed(`ish_${l.id}_light`), LIGHTS.stoneLantern, SHRINE_GLARE.small);
    glareAt('ish_glare_street', [STREET_LAMP.hx, STREET_Y + 3.62, STREET_LAMP.hz], lightNamed('ish_street_light'), LIGHTS.street, SHRINE_GLARE.street);
  }
  // Light shafts in the fog: the lanterns' haze, the street lamp's cone, the kento's window across the break, the shoji over
  // the courtyard, the moonlight through the gap in the torii roof at the break (night fog only: dusk is rain, clear).
  const volumeK = variant.time === 'night' ? (SHRINE_VOLUME_STRENGTH as Partial<Record<string, number>>)[variant.weather] ?? 0 : 0;
  const volumes: LightVolume[] = [];
  if (volumeK > 0) {
    const V = SHRINE_VOLUMES;
    const vol = (id: string, kind: keyof typeof V, from: V3, dir: V3, color: number, extra: Partial<LightVolume> = {}): void => {
      const base = V[kind] as Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>;
      volumes.push({ ...base, id, from, dir, color, strength: base.strength * volumeK, ...extra } as LightVolume);
    };
    for (const [i, l] of hallLanterns.slice(0, 2).entries()) vol(`ish_vol_hall_${i}`, 'lantern', [l.x, l.y - 0.02, l.z], [0, -1, 0], LIGHTS.hall.color, { length: l.y - 0.42 });
    vol('ish_vol_festival', 'string', [(POLES.p1[0] + POLES.p2[0]) / 2, 2.05, POLES.p1[1]], [0, -1, 0], LIGHTS.festival.color, { side: [1, 0, 0], up: [0, 0, 1] });
    vol('ish_vol_kento', 'window', [(KENTO.x0 + KENTO.x1) / 2, (KENTO.window[0] + KENTO.window[1]) / 2, KENTO.z1 + 0.02], [0, -0.3, 1], LIGHTS.kento.color, { side: [1, 0, 0] });
    for (const l of STONE_LANTERNS) vol(`ish_vol_${l.id}`, 'stone', [l.x, (STONE_LANTERN.platformY[1] + STONE_LANTERN.boxTop) / 2, l.z + (l.z < TORII.z ? 0.16 : -0.16)], [0, -0.2, l.z < TORII.z ? 1 : -1], LIGHTS.stoneLantern.color);
    vol('ish_vol_street', 'street', [STREET_LAMP.hx, STREET_Y + 3.6, STREET_LAMP.hz], [0, -1, 0], LIGHTS.street.color);
    vol('ish_vol_shoji', 'shoji', [(ENGAWA.x0 + ENGAWA.x1) / 2, ENGAWA.top + 0.85, PRIEST_HOUSE.z0 - 0.02], [0, -0.25, -1], LIGHTS.shoji.color, { side: [1, 0, 0] });
    // P7-312: shafts of moonlight through the canopy (along the moon's direction, from the crowns down to the hill).
    for (const [i, from] of MOON_SHAFTS.entries()) vol(`ish_vol_canopy_${i}`, 'canopy', from, MOON_DOWN, 0x9ab0d8, { side: [MOON_DOWN[2], 0, -MOON_DOWN[0]] });
    vol('ish_vol_moon', 'moon', [(TUNNEL.breakX0 + TUNNEL.breakX1) / 2, TORII.top + MOON_GAP, TORII.z + 0.3], [0, -1, -0.22], 0x9ab0d8, { side: [1, 0, 0] });
  }
  // Drips in the fog (condensation off the hall's eave edge onto the gravel, down the rain chain into the basin); in rain
  // the chain carries a stream.
  const drips: DripEmitter[] = [];
  if (variant.weather === 'fog' || rainy) {
    drips.push(
      { id: 'ish_drip_eave_s', pos: [ROOF.edgeX - 0.03, ROOF.edgeY - 0.04, 2.6], height: ROOF.edgeY - 0.044, rate: 0.5, rain: 3, heavy: 1.5, lanes: 3, spread: 1.4, ring: 0.035, sfx: 'sfx_drip_pane', hear: 3 },
      { id: 'ish_drip_eave_n', pos: [ROOF.edgeX - 0.03, ROOF.edgeY - 0.04, 7.7], height: ROOF.edgeY - 0.044, rate: 0.45, rain: 3, heavy: 1.5, lanes: 3, spread: 1.2, ring: 0.035, sfx: 'sfx_drip_pane', hear: 3 },
      { id: 'ish_drip_chain', pos: [CHAIN.x, BASIN.top + 0.26, CHAIN.z], height: 0.24, rate: 0.6, rain: 2, ring: 0.03, stream: 'wet', sfx: 'sfx_drip_pipe', hear: 2.5 },
      // P7-176: the temizuya's spout dribbling into its trough.
      { id: 'ish_drip_temizu', pos: TEMIZUYA_SPOUT, height: 0.18, rate: 1.4, rain: 1.4, ring: 0.03, sfx: 'sfx_drip_pipe', hear: 2.0 },
    );
  }
  // P7-312: mist hanging between the grove's rows beyond the fences (taller banks, thin; the fog thickest, a trace on a clear
  // night, none in the rain or at dusk), so the trunks step back into the haze row by row.
  const groveMistK = variant.time === 'night' ? (GROVE_MIST.opacity as Partial<Record<string, number>>)[variant.weather] ?? 0 : 0;
  const groveMist = groveMistK > 0 ? createGroundMist(groveMistBanks(), { color: GROVE_MIST.color, opacity: groveMistK, near: 3, y: HILL_Y, drift: 0.025 }) : null;
  if (groveMist) {
    groveMist.mesh.name = 'ish_grove_mist';
    root.add(groveMist.mesh);
    disposers.push(() => groveMist.dispose());
  }
  // Low mist banks lying on the precinct in the fog (one draw, no depth write: never a cover).
  // P7-206: the banks overlapped into one flat pale band between the lanterns and the tunnel: each bank now has its own
  // strength (some near clear), height and shade, so the band reads as drifting layers with gaps.
  const mist = variant.weather === 'fog'
    ? createGroundMist(
        mistBanks(STEPS_TOP_X + 0.4, ROOF.edgeX + 1.0, 3.6, SHRINE_MIST.step, 11).map((b, i) => {
          const k = ((Math.imul(i * 7919 + 31, 2654435761) >>> 0) % 997) / 997;
          const j = ((Math.imul(i * 104729 + 17, 2246822519) >>> 0) % 997) / 997;
          return { ...b, z: b.z + TORII.z, a: 0.25 + 0.95 * k, h: b.h * (0.7 + 1.1 * j), shade: 0.72 + 0.4 * j };
        }),
        { color: SHRINE_MIST.color, opacity: SHRINE_MIST.opacity },
      )
    : null;
  if (mist) {
    mist.mesh.name = 'ish_mist';
    root.add(mist.mesh);
    disposers.push(() => mist.dispose());
  }
  // Moths at the lanterns by dusk and night (none in the rain: they shelter).
  const creatures: CreatureSpec | undefined = night && !rainy
    ? {
        moths: [
          ...(festMid ? [{ id: 'ish_festival_moths', at: [festMid.x, festMid.y + 0.15, festMid.z] as V3, radius: 0.3, count: 7, size: 0.032, lit: 0xffb080, min: [festMid.x - 0.7, festMid.y - 0.3, festMid.z - 0.5] as V3, max: [festMid.x + 0.7, festMid.y + 0.5, festMid.z + 0.5] as V3 }] : []),
          { id: 'ish_hall_moths', at: [ROOF.edgeX + 0.75, 2.05, 6.6], radius: 0.36, count: 7, size: 0.034, lit: 0xffb888, min: [ROOF.edgeX + 0.2, 1.5, 6.0], max: [ROOF.edgeX + 1.3, 2.6, 7.2] },
          { id: 'ish_kento_moths', at: [(KENTO.x0 + KENTO.x1) / 2, (KENTO.window[0] + KENTO.window[1]) / 2, KENTO.z1 + 0.1], radius: 0.22, count: 5, size: 0.03, lit: 0xffd0a0, min: [KENTO.x0 - 0.3, KENTO.window[0] - 0.2, KENTO.z1 + 0.04], max: [KENTO.x1 + 0.3, KENTO.top + 0.2, KENTO.z1 + 0.6] },
          { id: 'ish_street_moths', at: [STREET_LAMP.hx, STREET_Y + 3.55, STREET_LAMP.hz], radius: 0.3, count: 7, size: 0.034, lit: 0xffc080, min: [STREET_LAMP.hx - 0.5, STREET_Y + 3.0, STREET_LAMP.hz - 0.5], max: [STREET_LAMP.hx + 0.5, STREET_Y + 3.62, STREET_LAMP.hz + 0.5] },
        ],
      }
    : undefined;
  // Foley spots (the bare floor under them): the street's gutter grate, the leaf drifts (they crunch).
  const foleySpots: FoleySpot[] = [
    { x: GRATE_AT.x, z: GRATE_AT.z, rx: 0.16, rz: 0.12, surface: 'metal' },
    ...SHRINE_LEAF_DRIFTS.map((d): FoleySpot => ({ x: d.x, z: d.z, rx: d.scale * 0.42, rz: d.scale * 0.32, yaw: d.yaw, surface: 'paper' })),
  ];
  // Bake fills (bake only: no gem, no probes): the ema lantern's warm spill on the plaques (it has no live light), the hall
  // lanterns' spill up under the eave and on the lattice front, the city's cold glow on the eave band's kawara (it read
  // black from the eaves), the stone lanterns' candle on the fox plinths' faces.
  if (night) {
    const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
      [[EMA.posts[1], 1.3, EMA.z - 0.28], { color: 0xffb070, intensity: 1.8, distance: 2.2, decay: 1.6 }],
      [[EMA.posts[1], 1.3, EMA.z + 0.28], { color: 0xffb070, intensity: 1.2, distance: 1.8, decay: 1.6 }],
      ...hallLanterns.slice(0, 2).map((l): readonly [V3, BakeFill] => [[l.x, 2.55, l.z], { color: 0xff9a5a, intensity: 2.0, distance: 2.4, decay: 1.6 }]),
      ...([1.8, 4.2, 6.6, 8.6] as const).map((z): readonly [V3, BakeFill] => [[ROOF.edgeX + 0.5, ROOF.edgeY + 1.1, z], { color: 0x8a96b8, intensity: 2.2, distance: 2.4, decay: 1.6 }]),
      ...STONE_LANTERNS.map((l): readonly [V3, BakeFill] => [[l.x - 0.4, 1.0, l.z], { color: 0xffb870, intensity: 0.9, distance: 1.6, decay: 1.6 }]),
      // P7-176: the stone lanterns' warm pools on the gravel and the sando round their feet (the firebox's candle through
      // the paper), the side shrines' candles on the hill, the veranda's candle rack on the hall's front.
      ...STONE_LANTERNS.map((l): readonly [V3, BakeFill] => [[l.x, 0.75, l.z + (l.z < TORII.z ? 0.42 : -0.42)], { color: 0xffb468, intensity: 1.5, distance: 2.1, decay: 1.6 }]),
      ...CANDLE_GLOWS.map((g): readonly [V3, BakeFill] => [g.pos, { color: 0xffb060, intensity: g.intensity, distance: g.distance, decay: 1.6 }]),
      [RACK_FLAME, { color: 0xffb060, intensity: 1.1, distance: 1.6, decay: 1.6 }],
      [TEMIZUYA_LAMP, { color: 0xffa860, intensity: 2.6, distance: 2.4, decay: 1.6 }],
      ...SIDE_LANTERNS.map((l): readonly [V3, BakeFill] => [[l.x, SIDE_LANTERN.window, l.z + (l.z < TORII.z ? 0.2 : -0.2)], { color: 0xffb064, intensity: 1.8, distance: 1.9, decay: 1.6 }]),
    ];
    for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'ish_bake_fill');
  }

  // ---- Merge: the hand built statics by material, the parts by surface (one draw per surface per builder).
  const merged = mergeStaticMeshes(root, statics, 'inari_static');
  geosOwn.push(...merged.geos);
  // P4-023 bake density (m between base bake vertices): the hill, the street and the far block coarse, the precinct's gravel
  // moderate, so the bake's triangle budget is left for its refine rounds round the covers (the plinths, the table, the steps).
  const tessOf = new Map<THREE.Material, number>([[soilMat, 4.0], [streetMat, 2.0], [farMat, 4.0], [gravelMat, 1.2], [mossMat, 1.2], [kawaraMat, 1.4], [plasterMat, 1.2], [hinokiMat, 1.0], [darkWoodMat, 1.4], [stoneMat, 1.0], [blackMat, 1.6], [tileMat, 1.0], [fenceMat, 1.4]]);
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    const tt = tessOf.get(m.material as THREE.Material);
    if (tt) m.userData['bakeTess'] = tt;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [b, y, tag] of [[pb, 0, 'p'], [pbS, STREET_Y, 's'], [pbD, 0, 'd'], [pbF, 0, 'f'], [pbV, 0, 'v']] as const) {
    if (b.parts.length === 0) continue;
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && tag === 'p' && mat !== 'glow';
      m.receiveShadow = true;
      m.name = `ish_${tag}_${mat}`;
      // P4-023: the parts are bake targets (contact shade, the lanterns' spill), not the glow or the glass. P7-176: the flat
      // dressing (moss, needles, tufts) is drawn only.
      if (mat !== 'glass' && mat !== 'glow' && (tag === 'p' || tag === 's' || tag === 'd')) {
        m.userData['bake'] = 'target';
        m.userData['bakeTess'] = 1.5;
      }
      root.add(m);
    }
  }

  // ---- P7-312 the cedar grove (`cedars.ts`): round bark trunks (one draw), the crowns' sprays and cores and the far forest
  // ring's silhouettes (one atlas, three draws: the near crowns cast the moon's dappled shadow on the precinct). Unlit and
  // out of the fog, lit here into the vertex colours from the sky, the moon and the precinct's lanterns, veiled toward the
  // haze by distance.
  {
    const preset = LIGHTING_PRESETS[variant.time];
    const lin = (hex: number, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
    const el = THREE.MathUtils.degToRad(preset.keyElevationDeg);
    const az = THREE.MathUtils.degToRad(preset.keyAzimuthDeg);
    const lamps: Array<{ pos: THREE.Vector3; color: THREE.Color; k: number }> = [];
    root.traverse((o) => {
      const l = o as THREE.PointLight;
      if (!l.isPointLight || l.position.y > 4) return;
      lamps.push({ pos: l.getWorldPosition(new THREE.Vector3()), color: l.color.clone(), k: Math.min(14, l.intensity) * GROVE_LIGHT.lamp });
    });
    const light: GroveLight = {
      sky: lin(preset.hemiSky, preset.hemiIntensity * GROVE_LIGHT.sky),
      ground: lin(preset.hemiGround, preset.hemiIntensity * GROVE_LIGHT.sky),
      key: lin(preset.keyColor, preset.keyIntensity * GROVE_LIGHT.key),
      keyDir: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize(),
      lamps: night ? lamps : [],
      haze: crownHaze,
    };
    // P7-315: the moon's faint rim on the bark (by night; a softer one in the day's diffuse light).
    addTrunkRim(barkMat, light.keyDir, night ? 1 : 0.4);
    const tg = trunkGeometry(grove, tileMeters('tex_bark_cedar'), light);
    geosOwn.push(tg);
    const tm = new THREE.Mesh(tg, barkMat);
    tm.castShadow = shadowsOn;
    tm.receiveShadow = false;
    tm.name = 'ish_trunks';
    tm.userData['reflectCard'] = false;
    root.add(tm);
    const crowns = crownGeometry(grove, light);
    for (const [g, name, cast] of [[crowns.near, 'ish_crowns_near', true], [crowns.far, 'ish_crowns_far', false]] as const) {
      geosOwn.push(g);
      const cm = new THREE.Mesh(g, crownMat);
      cm.name = name;
      cm.castShadow = cast && shadowsOn;
      cm.receiveShadow = false;
      cm.userData['reflectCard'] = false;
      root.add(cm);
    }
    const ring = forestRingCards(crownHaze, new THREE.Color(0x0e1612));
    geosOwn.push(ring);
    const rm = new THREE.Mesh(ring, crownMat);
    rm.name = 'ish_forest_ring';
    rm.userData['reflectCard'] = false;
    root.add(rm);
  }
  // ---- P7-409 the town across the street (`streetBlock.ts`): unlit, out of the fog, veiled toward the haze like the grove
  // (the old slab alone read as a flat blue wall from the precinct).
  {
    const sg = streetBlockGeometry(
      { night, haze: crownHaze, lamp: night ? { pos: new THREE.Vector3(STREET_LAMP.hx, STREET_Y + 3.45, STREET_LAMP.hz), color: new THREE.Color(LIGHTS.street.color) } : null },
      { streetY: STREET_Y, streetX1: STREET.x1, streetZ0: STREET.z0, streetZ1: STREET.z1, bankZ0: PRECINCT_Z0(), bankZ1: PRECINCT_Z1(), hillZ1: 26 },
    );
    geosOwn.push(sg);
    const townMat = kit.track(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    townMat.name = 'ish_town';
    const tm = new THREE.Mesh(sg, townMat);
    tm.name = 'ish_town';
    tm.castShadow = false;
    tm.receiveShadow = false;
    tm.userData['reflectCard'] = false;
    root.add(tm);
  }
  // Fireflies by night out of the rain (render only), the incense's smoke on the veranda.
  const fireflies = night && !rainy ? new Fireflies(root) : null;
  if (fireflies) disposers.push(() => fireflies.dispose());
  const steam: SteamEmitter[] = [
    { id: 'ish_incense', pos: INCENSE_TIP, count: 12, period: 5.5, rise: 0.75, drift: [-0.05, 0, 0.04], spread: 0.012, size: [0.018, 0.16], opacity: 0.2, albedo: 0xc8ccd4 },
  ];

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
    aoScale: SHRINE_LOOK.aoScale,
    ...(SHRINE_LOOK.bake[variant.time] ? { bakeLook: SHRINE_LOOK.bake[variant.time] } : {}),
    // P4-023: the gem's ambient under cover (the torii's kasagi tops, the hall's eaves, the offering cloth) drops with the sky.
    skyShade: SHRINE_LOOK.skyShade,
    rim: { color: 0xb4bccb, scale: 0.85 },
    // P4-023: open air in a walled precinct (the alley's short slap off the hall, the fences and the bank).
    reverb: 'alley',
    // A warm lantern reflection environment (the default night env is the city's neon: cyan and magenta rims on the posts).
    env: 'lantern',
    // P4-023 look and life (render only): the lanterns' haze and the moonlight through the torii's gap in the fog, glare on
    // the lanterns and the street lamp, candles fluttering, the lanterns, shide and omikuji in the air, drips off the eave
    // and down the rain chain, ground mist, moths at the lanterns, the precinct's reacting clutter, the grate and the leaf
    // drifts underfoot. The ambience (crickets, the wind chime, the fog's hush) is in src/data/ambience.json.
    lightMotion: motion,
    wind,
    glare,
    ...(volumes.length ? { volumes } : {}),
    ...(drips.length ? { drips } : {}),
    ...(creatures ? { creatures } : {}),
    steam,
    clutter: clutterSet,
    foleySpots,
    update: (t: number, _dt: number, look: ResolvedLook) => {
      candleScale = look.lighting.practicals;
      motion.update(t);
      wind.update(t);
      mist?.update(t);
      groveMist?.update(t);
      fireflies?.update(t);
      for (const c of candles) setStealthIntensity(c.light, c.base * practicalLevel(c.pr, candleScale) * candleFlicker(t, c.phase));
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'shrineSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // Debug (P7-425): tunes the haze form's shading on every patched material at once (`{top, side, under, alb, vary, cap,
      // far}`); returns the values in force.
      if (cmd === 'shrineHaze') {
        if (args && typeof args === 'object') setHazeForm(haze, args as Partial<HazeFormSpec>);
        return { shape: haze.hazeShape.value.toArray(), alb: haze.hazeAlb.value.toArray(), far: haze.hazeFar.value.toArray(), vary: haze.hazeVary.value };
      }
      if (cmd === 'shrineDress') {
        return { pieces: pbD.parts.length + pbF.parts.length + pbV.parts.length, hokora: HOKORA.length, bushes: BUSHES.length, trunks: grove.length, fireflies: fireflies?.count ?? 0, veranda: Object.keys(VERANDA_DRESS), steam: steam.length, colliders: colliders.length };
      }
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

/** A flat paper quad (corners in order round its edge, world m). */
type Quad = [V3, V3, V3, V3];

/** Paper quads as one non indexed geometry with normals and a vertex colour (a wind piece; double sided material). */
function paperQuads(quads: readonly Quad[], color: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [a, b, c, d] of quads) pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const c = new THREE.Color(color);
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) {
    // Each quad's lower edge a touch darker (the paper's weight and the grime of the hands that tied it).
    const k = i % 6 === 2 || i % 6 === 4 || i % 6 === 5 ? 0.9 : 1;
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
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
