import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill } from '../../../render/bakeData';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { DripEmitter } from '../../../render/drips';
import { lightMotionFor, quadCard } from '../../../render/lightMotion';
import { tvStealth } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { SteamEmitter } from '../../prefabs/steam';
import { createPuddleSet, type PuddleSpot } from '../../../render/puddle';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../../region';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { SurfaceKit, tileForMaterial, tiledBox } from '../../prefabs/geom';
import type { V3 } from '../../prefabs/parts';
import type { HookPoint, ZipLine } from '../../../systems/threadLine';
import { holedSlab, openingShape, OPENING_PREFABS, wallSlab } from '../../prefabs/openings';
import type { Placement } from '../../prefabs/placement';
import { PropKit } from '../../prefabs/propKit';
import { addWindPiece } from '../../prefabs/windCloth';
import { WindGeometry, WindSet } from '../../../render/wind';
import { scatter, splitScatter, type ScatterItem } from '../../prefabs/scatter';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { BACK_ALLEY_PREFABS, CRATE_SIDE, laundryPieces } from './props';
import { buildPestVan, SWEEP_ID, type PestVan } from './pestVan';
import { buildFloodNight, KIT_SHIRO_LOOK, type FloodNightStaging } from './floodNight';
import { catShapeAhead } from '../../../actors/cat/catShapeAhead';
import { DEN_PREFABS } from '../den/props';
import { KITCHEN_PREFABS } from '../ramen_kitchen/props';
import { BAIT_BOX, disposeBaitBox, makeBaitBox } from '../../../actors/ai/baitBox';
import { addCarrierLights } from '../../../actors/ai/carrierLights';
import { PUP_LOOKS } from '../../../actors/pup/pupEscort';
import type { EventBus, GameEvents } from '../../../core/events';
import type { LightSource } from '../../../systems/light';
import { createAlleyFlood, type FloodFx } from './flood';
import {
  AC1,
  AC2,
  AC3,
  AC4,
  AC5,
  AC_BRIDGE,
  acZ,
  BAIT_SPOTS,
  baitBoxAt,
  ARCADE_DOOR,
  BA,
  BACK_ALLEY_ANCHORS,
  BACK_ALLEY_PAST_ANCHORS,
  BACK_ALLEY_PAST_SIGNS,
  BACK_ALLEY_BALANCE,
  BACK_ALLEY_CLIMBABLES,
  BACK_ALLEY_HIDE_SPOTS,
  BACK_ALLEY_SIGNS,
  CRATES,
  COURSE_HOOKS,
  CULVERT,
  FLOOD,
  FLOOD_ZONE,
  floods,
  GAS_PIPE,
  JUNCTION_BOX,
  KOBAN_VENT,
  KITCHEN_DOOR,
  KITCHEN_DOOR_X,
  HOOK_Y,
  LAUNDRY,
  LAUNDRY_ZIP,
  COURSE_HOOK_LAND,
  laundryPoints,
  laundryZipPoints,
  METER_BOX,
  NEST_CRATE,
  PAST_BASKET,
  PAST_VAN_SPOT,
  PUP_NESTS,
  ROOF_LADDER,
  ROUTES,
  SCATTER_AVOID,
  STAIRS,
  STAIR_LANDING_Y,
  VAN_BEAM,
  VENT,
  VENT_SILL,
  WEST_LANDING,
  type AcUnit,
} from './layout';
import { dressAlley, STAIR_CONDUIT, STAIR_RAIL, stairRailY } from './dressing';

/**
 * The back alley (regions.json "back_alley", P2-022): 25 m long, 3 m wide and about 10 m tall behind the arcade. Numbers
 * live in `layout.ts`, the alley only props in `props.ts`, the heavy rain flood's look in `flood.ts`, the water's push in
 * `systems/water.ts` (the floor is a flow zone in heavy rain and storm: `BuiltRegion.water`).
 *
 * Light (STYLE_BIBLE "Back alley"): one sodium lamp over the kitchen back door, green LEDs on the AC units, a warm window
 * high up, a cold blue TV flicker from a second floor window, a bulkhead lamp on the stairs, the street lamp at the far
 * end, the warm passage behind the arcade's back door and the teal glow in the broken vent (the goal). Lights are never
 * added or hidden at runtime; the TV only changes intensity.
 */
const HALF_PI = Math.PI / 2;

/**
 * P2B-022 back alley look pass numbers (render only: none reaches the light gem; light intensities, reaches and places stay
 * as they were, only colours change). `aoScale` on the preset's AO, `look` the region look with a layer per time and weather
 * (`applyRegionLook`), `bake` the baked light look per time (rebake after changing it, or a fill: `bakelight.mjs back_alley
 * --time night,dusk`), and the material numbers below, picked per time at build (day keeps the old look).
 */
/**
 * P2B-024 light shafts (render only, `src/render/volumes.ts`): the sodium lamp over the kitchen's back door throws a cone
 * down over the stoop. Strength is display light per metre.
 */
export const BACK_ALLEY_VOLUMES = {
  door: { shape: 'cone', dir: [0, -1, 0.14], length: 2.6, radius: [0.1, 1.0], color: 0xffa24c, strength: 0.5, fade: [0.04, 0.05], noise: { scale: 1.8, scroll: [0.01, -0.06, 0.02], amount: 0.5 }, moteBand: [0.35, 0.95], motes: 1 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from'>>;

/**
 * P2B-032 glare (render only, `src/render/glare.ts`): the sodium bulb under the door lamp's shade (strongest looking up from
 * the stoop) and the cold street lamp past the east end (a bare head on a pole: the same all round, fainter).
 */
export const BACK_ALLEY_GLARE = {
  door: { kind: 'point', color: 0xffa24c, strength: 0.8, axis: [0, -1, 0.15], spread: [0.5, -0.2], side: 0.3, clear: 0.5, size: 0.05 },
  street: { kind: 'point', color: 0xcfe0ff, strength: 0.45, clear: 0.5, size: 0.07 },
} satisfies Record<string, Omit<GlareSource, 'id' | 'at'>>;

export const BACK_ALLEY_LOOK = {
  aoScale: 1.5,
  look: {
    envScale: 0.55,
    hemiGround: 0x141a24,
    fogColor: 0x161d28,
    fillReach: 2.2,
    vignette: 0.6,
    // A little more exposure by night: the cold grade and the dry soot walls left the alley's east end (the TV, the stairs)
    // at the lightcheck floor.
    exposureScale: 1.1,
    // P3-029: at dusk the canyon's floor sees a third less sky (ambientScale, a stealth number set with the lamps); the frame
    // is lifted back by exposure (render only).
    times: { dusk: { exposureScale: 1.32 } },
    // P4-026: thirty years ago on a rainy day (M24) the 10 m deep canyon sank to dusk under the sepia; lifted (render only).
    past: { day: { exposureScale: 1.45 } },
    weathers: {
      // Heavy rain: a denser cold haze down the alley; the upper floors sink into it.
      heavy_rain: { fogColor: 0x18202c, fogScale: 1.25 },
      storm: { fogColor: 0x18202c, fogScale: 1.25 },
    },
  } as RegionLook,
  bake: {
    night: { bounceGain: 70, bouncePow: 2.2, aoPow: 2.4 },
    dusk: { bounceGain: 70, bouncePow: 2.2, aoPow: 2.4 },
  } as Partial<Record<string, BakeLookTweak>>,
  /** Cold grey concrete instead of the warm brown tints (night and dusk; day keeps its own). */
  tints: { floor: 0x9a9ea2, step: 0xb4b8bc, wallN: 0x8a9098, wallS: 0x7c828c, corrugated: 0x8c98a4, rust: 0xc0b6aa, gutter: 0x5c6066, plinth: 0x40444a },
  /** P4-026: the past era's cleaner, paler walls (thirty years less soot), laid over the day tints. */
  pastTints: { wallN: 0xf0e8dc, wallS: 0xe2d8ca, plinth: 0x6a6258 },
  /** Wet specs per surface (laid over materials.json's), and the rust's dry roughness. */
  rough: {
    floor: { wetRoughness: 0.34, cover: 0.65 },
    /**
     * P7-333: the floor under the heavy rain and storm flood. The water sheet is the mirror; the floor under it at the rain
     * floor's 0.19 mirror patches glittered through the water at the rat's feet (ba_route_b_pipe). Damp, about 0.5.
     */
    floorFlood: { wetRoughness: 0.6, cover: 0.5 },
    asphalt: { wetRoughness: 0.5 },
    corrugated: { wetRoughness: 0.26, darken: 0.72 },
    rust: { wetRoughness: 0.5, darken: 0.8 },
    rustDry: 0.82,
  },
  /** Light colours (never intensity, reach or place): the far street lamp and the stair bulkhead are cold LED and fluorescent. */
  colors: { street: 0xbcd0ec, bulkhead: 0xd2e2f0, bulkheadGlow: 0xdce8f4 },
  /** The lit window glass by night (emissive colours). */
  windows: { warm: 0xff8e3a, tv: 0x4a7aff },
  /** The police tag on the junction box: a saturated blue that survives the grade. */
  tag: 0x2a6cff,
  /**
   * Bake fills by night and dusk (render only: no light gem, no probes, no GPU cost), cd and reach (m): the sodium lamp's
   * spill on the arcade wall and door round it, the AC LEDs' green on the wall round each unit, the warm window's and the
   * TV's spill down the apartment wall (the TV static: its flicker is the living world's), and a cold rim of city glow
   * along both roof lines so the upper floors fade into the dark, never to black.
   */
  fills: { sodium: 4.0, sodiumReach: 3.2, led: 0.5, ledReach: 1.0, window: 2.6, windowReach: 2.8, tv: 4.0, tvReach: 3.4, rim: 2.2, rimReach: 3.6 },
  /**
   * P3-029 (not a look number: the gem reads it): at dusk the hemisphere on the 3 m wide, 7 to 10 m deep canyon's floor is
   * this share of the open sky's, so the floor between the lamps reads Hidden (gem about 0.22) and M16's van beam and
   * torches read against it. Night keeps the preset's.
   */
  duskAmbient: 0.5,
  /** Reflection cards for the AC units' green LEDs (the beads are too small to make their own). */
  ledCard: 0.6,
  /** The cold lamps' own reflection cards (their bulbs' emissive is 2.2 and 3). */
  lampCards: { bulkhead: 0.7, street: 1.0 },
} as const;

/** P2B-022: base vertex density of the bake per surface (m; `bakeTessOf`). Rebake after a change. */
export const BACK_ALLEY_BAKE_TESS = { floor: 0.5, wall: 1.0, street: 2.5 } as const;

/** World positions of the AC units' green status LEDs (from `acUnit` in props.ts: the panel's corner, 7 mm proud). */
const AC_LEDS: ReadonlyArray<{ pos: V3; row: -1 | 1 }> = [
  { pos: [1.44, 0.28, -1.156], row: -1 },
  { pos: [1.94, 1.106, -1.156], row: -1 },
  { pos: [3.09, 3.046, -1.156], row: -1 },
  { pos: [5.57, 1.106, 1.156], row: 1 },
  // P3-029: AC5 (a west handed unit like AC2) across from AC4.
  { pos: [5.99, 1.106, -1.156], row: -1 },
];

async function build(ctx: BuildContext, variant: { time: string; weather: string; era: string }): Promise<BuiltRegion> {
  const day = variant.time === 'day';
  const past = variant.era === 'past';
  const flood = floods(variant.weather);
  /** P3-029: M16 "White Vans" (dusk, present): the Kujo van at the mouth, the pup nests, bait boxes already laid. */
  const m16 = variant.time === 'dusk' && !past;
  const rainy = flood || variant.weather === 'rain';
  const root = new THREE.Group();
  root.name = 'back_alley';
  // P4-026: the past era's kitten basket is the kitchen's (the same wicker basket, carried out onto the stoop).
  const propKit = new PropKit().register(BACK_ALLEY_PREFABS).register(OPENING_PREFABS).register(DEN_PREFABS.filter((d) => d.id === 'den_nest')).register(KITCHEN_PREFABS.filter((d) => d.id === 'kit_kitten_basket'));
  const kit: SurfaceKit = propKit.surfaces;
  // P2B-027: the open alley takes the full wind (the laundry, the torn flyers).
  const wind = new WindSet('back_alley', variant.weather);
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const practicals: Practical[] = [];
  const disposers: Array<() => void> = [];
  const hasDom = typeof document !== 'undefined';
  const lightNames: string[] = [];

  // ---- Materials (STYLE_BIBLE: tex_concrete_wet, tex_asphalt_wet, tex_corrugated_metal, tex_metal_rust). Textured
  // surfaces take tile size, roughness, metalness and wetness from materials.json. GPU memory (256 MB at Medium DPR 2):
  // five delivered textures, everything else plain or procedural.
  // P2B-022: by night and dusk the concrete, the cladding and the rust are cold greys (the look pass); day keeps the old tints.
  const L = BACK_ALLEY_LOOK;
  const lookOn = !day && !past;
  const DAY_TINTS = { floor: 0xb4b0a8, step: 0xd0ccc4, wallN: 0xa49c92, wallS: 0x8e8478, corrugated: 0x9aa4a8, rust: 0xb0a090, gutter: 0x6a6660, plinth: 0x4a4640 };
  // P4-026: thirty years ago the walls had less soot on them (`L.pastTints`): under the sepia the dark soot sank to one flat
  // brown and the props in front of it with it.
  const T = lookOn ? L.tints : past ? { ...DAY_TINTS, ...L.pastTints } : DAY_TINTS;
  // Roughness (the look pass, night and dusk): the wet floor a crisper mirror in wider patches (the sodium lamp, the LEDs
  // and the windows lie in it), the asphalt a duller one, the stair rust matte and the cladding a little glossier where
  // wet. The soot walls stay dry (wet patches on them made the SSR trace the walls: +1 ms on High).
  const R = lookOn ? L.rough : null;
  const floorMat = kit.surface({ texture: 'tex_concrete_wet', tint: day ? 0xc8c4bc : T.floor, ...(R ? { wet: flood ? R.floorFlood : R.floor } : {}) });
  const stepMat = kit.surface({ texture: 'tex_concrete_wet', tint: T.step, ...(R ? { wet: R.floor } : {}) });
  const asphalt = kit.surface({ texture: 'tex_asphalt_wet', tint: 0x9aa0a8, ...(R ? { wet: R.asphalt } : {}) });
  const wallN = kit.surface({ texture: 'tex_concrete_soot', tint: T.wallN });
  const wallS = kit.surface({ texture: 'tex_concrete_soot', tint: T.wallS });
  const corrugated = kit.surface({ texture: 'tex_corrugated_metal', tint: T.corrugated, ...(R ? { wet: R.corrugated } : {}) });
  const rust = kit.surface({ texture: 'tex_metal_rust', tint: T.rust, ...(R ? { wet: R.rust } : {}) });
  if (R) {
    rust.roughness = R.rustDry;
    const w = rust.userData['wet'] as { spec: { dryRoughness: number } } | undefined;
    if (w) w.spec.dryRoughness = R.rustDry;
  }
  const bracketMat = kit.surface({ color: 0x3a3e44, roughness: 0.55, metalness: 0.45 });
  const railMat = kit.surface({ color: 0x2e3238, roughness: 0.5, metalness: 0.5 });
  const insul = kit.surface({ color: 0x5a5e62, roughness: 0.9, wet: false });
  const copper = kit.surface({ color: 0xb07040, roughness: 0.45, metalness: 0.6 });
  const pipeMat = kit.surface({ color: 0xc8b040, roughness: 0.55, metalness: 0.3 });
  const rope = kit.surface({ color: 0xc9b088, roughness: 1, wet: false });
  const black = kit.surface({ color: 0x0a0b0d, roughness: 0.9, wet: false });
  const cable = kit.surface({ color: 0x15171c, roughness: 0.7, wet: false });
  const frameMat = kit.surface({ color: 0x2a2c30, roughness: 0.6, metalness: 0.3 });
  // A warm window high on the apartments and the TV's cold flicker in another (lit from inside).
  // P2B-022: by night their glass is a deeper amber and a deeper blue, so they stay warm and cold under the washed out grade.
  const warmWin = kit.track(new THREE.MeshStandardMaterial({ color: 0x1a120a, emissive: lookOn ? L.windows.warm : 0xffa858, emissiveIntensity: 0.75, roughness: 1 }));
  const tvWin = kit.track(new THREE.MeshStandardMaterial({ color: 0x0a0e18, emissive: lookOn ? L.windows.tv : 0x6a90ff, emissiveIntensity: 0.7, roughness: 1 }));
  practicals.push({ material: warmWin, emissiveBase: 0.75, minOn: 0.6 }, { material: tvWin, emissiveBase: 0.7, minOn: 0.6 });
  /** P2B-026: the TV window's pane (the probe's screen box). */
  let tvWinMesh: THREE.Mesh | undefined;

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
  /** An axis aligned box: the drawn tiled box, and its collider unless `surface` is null. */
  const solid = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null = 'concrete', cast = false): THREE.Mesh => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    return mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast });
  };
  const cyl = (r: number, from: V3, to: V3, mat: THREE.Material, seg = 8): THREE.Mesh => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const d = b.clone().sub(a);
    const geo = new THREE.CylinderGeometry(r, r, d.length(), seg);
    const m = mesh(geo, mat, [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2]);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  };

  // ---- Floor: wet concrete with the flood's surface tag in heavy rain (wading steps sound like water), the west landing
  // and the kitchen stoop over it, the curb and the street past the east end. The human navmesh floor is a hidden box.
  const floorSurface: Surface = flood ? 'water' : 'concrete';
  solid([WEST_LANDING.x1, -0.3, BA.zN], [BA.curbX, 0, BA.zS], floorMat, 'floor', floorSurface);
  solid([WEST_LANDING.x0, -0.3, BA.zN], [WEST_LANDING.x1, WEST_LANDING.top, BA.zS], stepMat, 'west_landing', 'concrete');
  const S = KITCHEN_DOOR.stoop;
  solid([S.x0, 0, BA.zN], [S.x1, S.top, S.z1], stepMat, 'kitchen_stoop', 'concrete');
  solid([BA.curbX, -0.3, -4], [BA.x1 + 6, BA.street, 4], asphalt, 'street', 'concrete');
  colliders.push(boxFromBounds([BA.x1 + 0.6, BA.street, -4], [BA.x1 + 0.7, 3, 4], { tag: 'end_barrier' }));
  const navFloor = new THREE.Mesh(tiledBox(BA.curbX - 1.6, 0.3, BA.zS - BA.zN - 0.1, 1), floorMat);
  geos.push(navFloor.geometry);
  navFloor.position.set((1.4 + BA.curbX) / 2, -0.15, 0);
  navFloor.userData['nav'] = 'floor';
  navFloor.visible = false;
  root.add(navFloor);
  // A shallow gutter channel down the middle of the alley (a darker strip of worn concrete) and the curb's edge.
  mesh(new THREE.BoxGeometry(BA.curbX - WEST_LANDING.x1, 0.002, 0.14), kit.surface({ texture: 'tex_concrete_wet', tint: T.gutter }), [(WEST_LANDING.x1 + BA.curbX) / 2, 0.001, 0.05]);
  solid([BA.curbX - 0.12, -0.3, BA.zN], [BA.curbX, 0.004, BA.zS], stepMat, 'curb', 'concrete');

  // ---- Walls: the arcade backs (north) with the drain culvert cut in their foot, the apartments (south) with the broken
  // vent cut over its ledge, the west end with the arcade's back door. Real holes (P2-048), box colliders kept.
  const culvertCut = { x: CULVERT.x, z: BA.zN, y: 0, outline: openingShape('open_culvert').cut };
  mesh(holedSlab(wallSlab([BA.x0 - 0.3, -0.02, BA.zN - 0.6], [BA.x1, BA.hN, BA.zN], '+z', [culvertCut], tileForMaterial(wallN))), wallN, [0, 0, 0]);
  colliders.push(boxFromBounds([BA.x0 - 0.3, -0.3, BA.zN - 0.6], [BA.x1, BA.hN, BA.zN], { tag: 'wall_north', surface: 'concrete' }));
  // P4-026: thirty years ago the vent was whole (a louvred cover on the wall, no hole): Denki broke it open later.
  const ventCut = { x: VENT.x, z: BA.zS, y: VENT_SILL.top, outline: openingShape('open_vent_broken').cut };
  mesh(holedSlab(wallSlab([BA.x0 - 0.3, -0.02, BA.zS], [BA.x1, BA.hS, BA.zS + 0.5], '-z', past ? [] : [ventCut], tileForMaterial(wallS))), wallS, [0, 0, 0]);
  colliders.push(boxFromBounds([BA.x0 - 0.3, -0.3, BA.zS], [BA.x1, BA.hS, BA.zS + 0.5], { tag: 'wall_south', surface: 'concrete' }));
  solid([BA.x0 - 0.3, -0.3, BA.zN], [BA.x0, BA.hN, BA.zS], wallN, 'wall_west', 'concrete');
  // Corrugated sheet cladding over the arcade backs' lower wall east of the culvert (a storeroom's fence).
  mesh(tiledBox(6.6, 2.4, 0.02, tileForMaterial(corrugated)), corrugated, [16.9, 1.2, BA.zN + 0.012]);
  // Plinths: a darker damp band at the foot of both walls (the flood line), a stained wet band in rain.
  for (const z of [BA.zN + 0.004, BA.zS - 0.004]) mesh(new THREE.BoxGeometry(BA.curbX - WEST_LANDING.x1, 0.22, 0.004), kit.surface({ texture: 'tex_concrete_soot', tint: T.plinth }), [(WEST_LANDING.x1 + BA.curbX) / 2, 0.11, z]);
  // The street's far side: a low dark backdrop wall of buildings with lit windows, past the barrier.
  solid([BA.x1 + 5.5, -0.3, -8], [BA.x1 + 6, 10, 8], wallS, 'street_far', null);
  // Across the street: a shop's closed shutter with a warm light under it and its fascia.
  mesh(tiledBox(0.03, 2.5, 5.0, tileForMaterial(corrugated)), corrugated, [BA.x1 + 5.48, 1.25, 0.4]);
  mesh(new THREE.PlaneGeometry(5.0, 0.05), warmWin, [BA.x1 + 5.46, 0.03, 0.4], { rot: [0, -HALF_PI, 0], receive: false });
  mesh(new THREE.BoxGeometry(0.12, 0.5, 5.4), frameMat, [BA.x1 + 5.44, 2.75, 0.4]);
  // The two buildings' street faces either side of the alley mouth.
  for (const [z0, z1] of [[-8, BA.zN], [BA.zS, 8]] as const) solid([BA.x1 - 0.3, -0.3, z0], [BA.x1, 9, z1], wallS, 'street_corner', 'concrete');
  for (let k = 0; k < 6; k++) mesh(new THREE.PlaneGeometry(0.9, 0.7), k % 3 === 1 && !day ? warmWin : frameMat, [BA.x1 + 5.49, 2.2 + (k % 2) * 1.6, -2.6 + Math.floor(k / 2) * 2.4], { rot: [0, -HALF_PI, 0], receive: false });

  // ---- Upper floors: window frames on both walls, a warm window and the TV window on the apartments, two balconies' rails.
  {
    const winGeo = new THREE.PlaneGeometry(0.9, 0.75);
    geos.push(winGeo);
    const winMat = kit.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const list: Array<{ x: number; y: number; z: number; yaw: number; c: number }> = [];
    for (const [z, yaw, ys] of [[BA.zN + 0.006, 0, [3.6, 5.6]], [BA.zS - 0.006, Math.PI, [3.6, 5.6, 7.6]]] as Array<[number, number, number[]]>) {
      for (const y of ys) for (let x = 1.4; x < BA.x1 - 0.5; x += 2.6) {
        if (z > 0 && y === 3.6 && (Math.abs(x - 6.6) < 0.5 || Math.abs(x - 17.0) < 0.5)) continue;
        const k = Math.round(x * 5 + y * 3 + (z > 0 ? 1 : 0));
        list.push({ x, y, z, yaw, c: day ? 0x6a7078 : k % 7 === 0 ? 0x5a4430 : 0x0c0f14 });
      }
    }
    const inst = new THREE.InstancedMesh(winGeo, winMat, list.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    list.forEach((w, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.yaw);
      m4.compose(new THREE.Vector3(w.x, w.y, w.z), q, new THREE.Vector3(1, 1, 1));
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, new THREE.Color(w.c));
    });
    inst.name = 'windows';
    root.add(inst);
    for (const w of list) mesh(new THREE.BoxGeometry(1.0, 0.05, 0.08), frameMat, [w.x, w.y - 0.4, w.z + (w.z < 0 ? 0.03 : -0.03)]);
    // The warm window over the vent and the TV window over the stairs (their own lit planes, a sill each).
    mesh(new THREE.PlaneGeometry(0.9, 0.75), warmWin, [6.6, 3.6, BA.zS - 0.006], { rot: [0, Math.PI, 0], receive: false, dynamic: true });
    tvWinMesh = mesh(new THREE.PlaneGeometry(0.9, 0.75), tvWin, [17.0, 3.6, BA.zS - 0.006], { rot: [0, Math.PI, 0], receive: false, dynamic: true });
    for (const x of [6.6, 17.0]) mesh(new THREE.BoxGeometry(1.0, 0.05, 0.08), frameMat, [x, 3.2, BA.zS - 0.03]);
  }

  // ---- The AC units: housings from the prop batch, their brackets and refrigerant pipes here (the climbable sides).
  const place: Placement[] = [];
  const at = (id: string, x: number, y: number, z: number, yaw = 0, extra: Partial<Placement> = {}): void => {
    place.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  const acAt = (u: AcUnit, id: string): void => {
    const [z0, z1] = acZ(u);
    at(id, (u.x0 + u.x1) / 2, id === 'ba_ac_floor' ? 0 : u.y0, u.row < 0 ? z0 : z1, u.row < 0 ? 0 : Math.PI);
  };
  acAt(AC1, 'ba_ac_floor');
  acAt(AC2, 'ba_ac_wall_w');
  acAt(AC3, 'ba_ac_wall_w');
  acAt(AC4, 'ba_ac_wall_e');
  acAt(AC5, 'ba_ac_wall_w');
  /** A wall bracket under a unit: two steel L arms off the wall, an upright on the climb side from `fromY` with the pipes. */
  const bracket = (u: AcUnit, fromY: number | null): void => {
    const [z0, z1] = acZ(u);
    const wallZ = u.row < 0 ? z0 : z1;
    const out = u.row < 0 ? 1 : -1;
    for (const x of [u.x0 + 0.08, u.x1 - 0.08]) {
      mesh(new THREE.BoxGeometry(0.04, 0.04, u.d + 0.02), bracketMat, [x, u.y0 - 0.02, wallZ + (out * (u.d + 0.02)) / 2]);
      // The diagonal brace back to the wall.
      const m = mesh(new THREE.BoxGeometry(0.03, 0.03, Math.hypot(u.d, 0.3)), bracketMat, [x, u.y0 - 0.17, wallZ + (out * u.d) / 2]);
      m.rotation.x = out * Math.atan2(0.3, u.d);
      mesh(new THREE.BoxGeometry(0.08, 0.1, 0.012), bracketMat, [x, u.y0 - 0.3, wallZ + out * 0.006]);
    }
    if (fromY === null) return;
    // The climb side (the west face): a steel upright from the step below to the unit, the pipes and their insulation.
    const h = u.y0 - fromY;
    if (h > 0.01) {
      solid([u.x0 - 0.012, fromY, Math.min(z0, z1)], [u.x0 + 0.004, u.y0, Math.max(z0, z1)], bracketMat, `${u.id}_upright`, 'metal');
      for (const k of [0.25, 0.5, 0.75]) mesh(new THREE.BoxGeometry(0.018, 0.012, u.d - 0.02), bracketMat, [u.x0 - 0.014, fromY + h * k, (z0 + z1) / 2]);
    }
    const pz = wallZ + out * 0.06;
    cyl(0.017, [u.x0 - 0.035, fromY + 0.02, pz], [u.x0 - 0.035, u.y1 - 0.05, pz], insul, 10);
    cyl(0.009, [u.x0 - 0.03, fromY + 0.02, pz + out * 0.045], [u.x0 - 0.03, u.y1 - 0.12, pz + out * 0.045], copper, 8);
    for (const y of [fromY + 0.15, (fromY + u.y1) / 2, u.y1 - 0.12]) mesh(new THREE.BoxGeometry(0.05, 0.02, 0.1), bracketMat, [u.x0 - 0.03, y, pz + out * 0.02]);
  };
  bracket(AC2, AC1.y1);
  bracket(AC3, null);
  bracket(AC4, METER_BOX.top);
  bracket(AC5, null);
  // AC1's pipes up the wall beside it from the landing, into the wall.
  cyl(0.016, [AC1.x0 - 0.035, WEST_LANDING.top, BA.zN + 0.06], [AC1.x0 - 0.035, AC1.y1 - 0.06, BA.zN + 0.06], insul, 10);
  cyl(0.009, [AC1.x0 - 0.03, WEST_LANDING.top, BA.zN + 0.105], [AC1.x0 - 0.03, AC1.y1 - 0.12, BA.zN + 0.105], copper, 8);
  // AC3's pipe run down the wall to AC2 and a drip pan.
  cyl(0.014, [AC3.x0 + 0.1, AC3.y0, BA.zN + 0.05], [AC2.x1 - 0.1, AC2.y1 + 0.02, BA.zN + 0.05], insul, 8);

  // ---- The south wall's gas pipe (Route B's balance line): over the landing and along the wall foot into the meter box.
  {
    const len = GAS_PIPE.x1 - GAS_PIPE.x0;
    const pipe = mesh(new THREE.CylinderGeometry(GAS_PIPE.r, GAS_PIPE.r, len, 14), pipeMat, [(GAS_PIPE.x0 + GAS_PIPE.x1) / 2, GAS_PIPE.y, GAS_PIPE.z], { cast: true });
    pipe.rotation.z = HALF_PI;
    // Collider only where it is over the floor (over the landing the step itself carries the rat).
    const cx0 = WEST_LANDING.x1;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), HALF_PI);
    colliders.push({ shape: 'cylinder', pos: [(cx0 + METER_BOX.x0) / 2, GAS_PIPE.y, GAS_PIPE.z], halfHeight: (METER_BOX.x0 - cx0) / 2, radius: GAS_PIPE.r, rot: [q.x, q.y, q.z, q.w], tag: 'gas_pipe', surface: 'metal' });
    // Wall clips every metre and a union at the west end where it comes out of the wall.
    for (let x = 1.6; x < METER_BOX.x0; x += 1.0) mesh(new THREE.BoxGeometry(0.02, 0.06, 0.08), bracketMat, [x, GAS_PIPE.y + 0.01, GAS_PIPE.z + 0.04]);
    mesh(new THREE.CylinderGeometry(GAS_PIPE.r + 0.008, GAS_PIPE.r + 0.008, 0.05, 14), pipeMat, [GAS_PIPE.x0 + 0.02, GAS_PIPE.y, GAS_PIPE.z], { rot: [0, 0, HALF_PI] });
  }

  // ---- The external stairs: steel treads with colliders, stringers, the landing and the door landing, railings.
  {
    const z0 = STAIRS.z0;
    const z1 = BA.zS;
    const flight = (x0: number, y0: number, tag: string): void => {
      for (let i = 0; i < STAIRS.steps; i++) {
        const xa = x0 + i * STAIRS.run;
        const top = y0 + STAIRS.rise * (i + 1);
        solid([xa, top - 0.03, z0], [xa + STAIRS.run, top, z1], rust, `${tag}_${i}`, 'metal', true);
      }
      // Stringers (the side beams) on the alley side and against the wall.
      for (const z of [z0 + 0.02, z1 - 0.02]) {
        const len = Math.hypot(STAIRS.run * STAIRS.steps, STAIRS.rise * STAIRS.steps);
        const m = mesh(new THREE.BoxGeometry(len, 0.12, 0.02), railMat, [x0 + (STAIRS.run * STAIRS.steps) / 2, y0 + (STAIRS.rise * STAIRS.steps) / 2 - 0.05, z]);
        m.rotation.z = Math.atan2(STAIRS.rise, STAIRS.run);
      }
      // Hand rail along the alley side on posts.
      for (let i = 0; i <= STAIRS.steps; i += 2) {
        const x = x0 + i * STAIRS.run + 0.05;
        const y = y0 + STAIRS.rise * Math.max(1, i);
        cyl(0.012, [x, y, z0 + 0.02], [x, y + 0.9, z0 + 0.02], railMat, 6);
      }
      cyl(0.016, [x0 + 0.05, y0 + STAIRS.rise + 0.9, z0 + 0.02], [x0 + STAIRS.run * STAIRS.steps + 0.05, y0 + STAIRS.rise * STAIRS.steps + 0.9, z0 + 0.02], railMat, 8);
    };
    flight(STAIRS.x0, 0, 'stair_lo');
    solid([STAIRS.landing.x0, STAIR_LANDING_Y - 0.04, z0], [STAIRS.landing.x1, STAIR_LANDING_Y, z1], rust, 'stair_landing', 'metal', true);
    flight(STAIRS.landing.x1, STAIR_LANDING_Y, 'stair_hi');
    const topY = STAIR_LANDING_Y * 2;
    solid([STAIRS.top.x0, topY - 0.04, z0], [STAIRS.top.x1, topY, z1], rust, 'stair_top', 'metal', true);
    // Landing rails and the posts down to the floor.
    for (const [xa, xb, y] of [[STAIRS.landing.x0, STAIRS.landing.x1, STAIR_LANDING_Y], [STAIRS.top.x0, STAIRS.top.x1, topY]] as const) {
      cyl(0.016, [xa, y + 0.9, z0 + 0.02], [xb, y + 0.9, z0 + 0.02], railMat, 8);
      cyl(0.012, [xa, y + 0.45, z0 + 0.02], [xb, y + 0.45, z0 + 0.02], railMat, 6);
      for (const x of [xa + 0.03, xb - 0.03]) {
        cyl(0.012, [x, y, z0 + 0.02], [x, y + 0.9, z0 + 0.02], railMat, 6);
        cyl(0.03, [x, 0, z0 + 0.04], [x, y - 0.04, z0 + 0.04], railMat, 8);
        colliders.push(boxFromBounds([x - 0.03, 0, z0 + 0.01], [x + 0.03, y - 0.04, z0 + 0.07], { tag: 'stair_post', surface: 'metal' }));
      }
    }
    // The second floor door at the top landing, a bulkhead lamp by it.
    mesh(new THREE.BoxGeometry(0.85, 1.95, 0.04), kit.surface({ color: 0x6a5a4a, roughness: 0.6 }), [(STAIRS.top.x0 + STAIRS.top.x1) / 2, topY + 0.975, BA.zS - 0.02]);
  }

  // ---- The laundry line: a cotton rope (a tube along the line) on the two units' tops, its colliders by segment.
  {
    const pts = laundryPoints(24).map((p) => new THREE.Vector3(...p));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2), 72, LAUNDRY.radius, 7, false);
    mesh(tube, rope, [0, 0, 0], { cast: true });
    const lp = laundryPoints(8);
    for (let i = 1; i < lp.length; i++) {
      const a = new THREE.Vector3(...(lp[i - 1] as V3));
      const b = new THREE.Vector3(...(lp[i] as V3));
      const d = b.clone().sub(a);
      if (d.length() < 1e-4) continue;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      const mid = a.clone().add(b).multiplyScalar(0.5);
      colliders.push({ shape: 'cylinder', pos: [mid.x, mid.y, mid.z], halfHeight: d.length() / 2, radius: LAUNDRY.radius, rot: [q.x, q.y, q.z, q.w], tag: 'laundry_line', surface: 'cloth' });
    }
  }

  // ---- P3-029 the Thread-Line course (M18). AC5's line set: the insulated pipe pair leaves the unit's east side, runs up the
  // arcade wall and across the alley on a galvanised steel angle (the messenger) into the apartment wall; Denki's two screw
  // eyes in the angle are the course's hooks (`hooks`: the runtime draws the eyes and their red tags). The second laundry
  // line, a thin nylon line strung from a wall hook over AC5 down the alley to one over the arcade's back landing (P4-056),
  // is the zip line (drawn here, `drawn: false`).
  // P4-026: Denki's course is not there in the past era (no hooks, no zip line, no line set across the alley).
  const hooks: HookPoint[] = past ? [] : COURSE_HOOKS.map((h) => ({ id: h.id, point: [AC_BRIDGE.x, HOOK_Y, h.z] as V3, facing: [0, 0] as [number, number], surface: 'metal' as const, land: COURSE_HOOK_LAND }));
  const zipLines: ZipLine[] = past ? [] : [{ id: 'laundry_zip', points: laundryZipPoints(8), radius: LAUNDRY_ZIP.radius, surface: 'cloth', drawn: false }];
  if (!past) {
    const Br = AC_BRIDGE;
    const galv = kit.surface({ color: 0x8a9096, roughness: 0.5, metalness: 0.35 });
    const zA = BA.zN;
    const zB = BA.zS;
    // The angle: a flat flange under, an upright flange on its west edge, end plates bolted to each wall.
    mesh(new THREE.BoxGeometry(Br.w, 0.005, zB - zA), galv, [Br.x, Br.y + 0.0025, (zA + zB) / 2], { cast: true });
    mesh(new THREE.BoxGeometry(0.005, Br.w, zB - zA), galv, [Br.x - Br.w / 2 + 0.0025, Br.y + Br.w / 2, (zA + zB) / 2], { cast: true });
    colliders.push(boxFromBounds([Br.x - Br.w / 2, Br.y, zA], [Br.x + Br.w / 2, Br.y + Br.w, zB], { tag: 'ac_bridge', surface: 'metal' }));
    for (const [z, s] of [[zA, 1], [zB, -1]] as const) {
      mesh(new THREE.BoxGeometry(0.12, 0.1, 0.008), galv, [Br.x, Br.y + 0.03, z + s * 0.004]);
      for (const dx of [-0.04, 0.04]) mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6), bracketMat, [Br.x + dx, Br.y + 0.06, z + s * 0.01], { rot: [HALF_PI, 0, 0] });
    }
    // The pipe pair: up the wall from AC5's east side, west along the wall to the angle, across on it, into a wall sleeve.
    const [a5z0] = acZ(AC5);
    const px = AC5.x1 + 0.05;
    const top = Br.y + Br.w + 0.022;
    const wz = a5z0 + 0.05;
    cyl(0.019, [AC5.x1 - 0.02, 1.25, wz], [px, 1.25, wz], insul, 10);
    cyl(0.019, [px, 1.25, wz], [px, top, wz], insul, 10);
    cyl(0.019, [px, top, wz], [Br.x, top, wz], insul, 10);
    cyl(0.019, [Br.x, top, wz], [Br.x, top, zB - 0.01], insul, 10);
    cyl(0.009, [px + 0.03, 1.25, wz + 0.03], [px + 0.03, top - 0.02, wz + 0.03], copper, 8);
    mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 12), insul, [Br.x, top, zB - 0.02], { rot: [HALF_PI, 0, 0] });
    for (let z = zA + 0.4; z < zB - 0.2; z += 0.45) mesh(new THREE.BoxGeometry(Br.w + 0.012, 0.006, 0.012), cable, [Br.x, top - 0.006, z]);
    for (const y of [1.6, 2.1, 2.6]) mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), bracketMat, [px, y, wz]);
    // The nylon line (warm emissive a touch, or the grade turns a pale thin line blue grey) and its two wall hooks.
    const nylon = kit.surface({ color: LAUNDRY_ZIP.color, roughness: 0.75, wet: false });
    nylon.emissive.setHex(0x2a2218);
    const zpts = laundryZipPoints(16).map((p) => new THREE.Vector3(...p));
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zpts), 48, LAUNDRY_ZIP.radius, 6, false), nylon, [0, 0, 0]);
    // Both ends are on the side walls (north over AC5, south over the landing): each shank runs into its wall.
    for (const [p, s] of [[LAUNDRY_ZIP.from, 1], [LAUNDRY_ZIP.to, -1]] as const) {
      mesh(new THREE.TorusGeometry(0.011, 0.0025, 5, 10), bracketMat, [p[0], p[1], p[2]], { rot: [0, HALF_PI, 0] });
      cyl(0.003, [p[0], p[1] + 0.011, p[2]], [p[0], p[1] + 0.011, p[2] - s * 0.03], bracketMat, 5);
    }
    // Plastic pegs left on the line at both ends (out of the slide: the loop rides between them).
    const pegMat = kit.surface({ color: 0x3aa0c8, roughness: 0.6, wet: false });
    const pegRed = kit.surface({ color: 0xd8433a, roughness: 0.6, wet: false });
    for (const [u, m] of [[0.04, pegMat], [0.065, pegRed], [0.94, pegRed], [0.965, pegMat]] as const) {
      const n = zpts.length - 1;
      const q = zpts[Math.round(u * n)] as THREE.Vector3;
      mesh(new THREE.BoxGeometry(0.008, 0.05, 0.012), m, [q.x, q.y - 0.018, q.z]);
    }
  }

  // ---- Overhead: cables sagging across the alley between the walls, a downpipe on each wall.
  for (const [x, y, sag, r] of [[3.4, 4.6, 0.25, 0.008], [9.2, 5.1, 0.35, 0.01], [9.4, 5.2, 0.3, 0.006], [15.6, 4.4, 0.3, 0.009], [20.4, 5.4, 0.4, 0.008]] as const) {
    const pts: V3[] = [];
    for (let k = 0; k <= 10; k++) {
      const u = k / 10;
      pts.push([x + (u - 0.5) * 0.4, y - sag * 4 * u * (1 - u), BA.zN + 0.02 + u * (BA.zS - BA.zN - 0.04)]);
    }
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    mesh(new THREE.TubeGeometry(curve, 24, r, 5, false), cable, [0, 0, 0]);
  }
  at('ba_downpipe', 3.9, 0, BA.zS, Math.PI);
  at('ba_downpipe', 19.2, 0, BA.zN, 0);

  // ---- Props: one batch (instanced when repeated, merged otherwise).
  at('ba_gas_meters', 3.4, 0.86, BA.zN, 0);
  at('ba_meter_box', (METER_BOX.x0 + METER_BOX.x1) / 2, 0, BA.zS, Math.PI);
  if (!past) at('ba_junction_box', (JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, JUNCTION_BOX.y0, BA.zN, 0);
  at('ba_crates', (CRATES.x0 + CRATES.x1) / 2, 0, (CRATES.z0 + CRATES.z1) / 2, 0);
  at('ba_roof_ladder', ROOF_LADDER.x, 0, BA.zN, 0);
  at('ba_kitchen_door', KITCHEN_DOOR_X, S.top, BA.zN, 0);
  at('ba_arcade_door', BA.x0, WEST_LANDING.top, (ARCADE_DOOR.z0 + ARCADE_DOOR.z1) / 2, HALF_PI);
  at('ba_laundry', 0, 0, 0, 0);
  at('open_culvert', CULVERT.x, 0, BA.zN, 0);
  at(past ? 'ba_vent_louvre' : 'open_vent_broken', VENT.x, VENT_SILL.top, BA.zS, Math.PI);
  // The trash corner, a bin, cardboard, a bicycle under the stairs, crates by the kitchen door.
  // P4-026: the past's bags are plain black (pale ones read as big round fruit under the sepia).
  const bagTint = past ? { tint: 0x55585a } : {};
  at('trash_bag', 9.4, 0, -1.22, 0.4, bagTint);
  at('trash_bag', 9.95, 0, -1.25, 2.1, bagTint);
  at('trash_bag', 10.45, 0, -1.2, 1.2, past ? bagTint : { tint: 0x9ab0c8 });
  // P4-026: thirty years ago an old galvanised dustbin stood in the trash corner.
  at(past ? 'ba_bin_galv' : 'trash_bin', 10.95, 0, -1.22, 0.3);
  at('cardboard_flat', 13.4, 0.002, -1.1, 0.25);
  at('bicycle', 12.15, 0, 1.12, HALF_PI + 0.04);
  at('crate_wood', 4.15, 0, -1.3, 0.15);
  // P4-026: in the past the kitten's basket stands on the stoop east of the door (the bucket came later).
  if (past) at('kit_kitten_basket', PAST_BASKET.x, S.top, PAST_BASKET.z, PAST_BASKET.yaw);
  else at('bucket', 5.52, S.top, -1.28, 0.4);
  at('drum_steel', 22.6, 0, 1.12, 0.6);
  at('pallet', 20.2, 0, 1.0, HALF_PI + 0.06);
  // Small things on the dry places a rat stands (in a flood the floor's lie under the water): butts and caps on the
  // landing and the stoop, a lighter on the vent's ledge, a cap on an AC top, a can on the meter box, coins by the stairs.
  at('cigarette_butt', 0.3, WEST_LANDING.top, -1.2, 0.4);
  at('cigarette_butt', 0.42, WEST_LANDING.top, -1.06, 2.0);
  at('bottle_cap', 0.4, WEST_LANDING.top, 0.7, 0, { tint: 0xc8281f });
  // P7-278: off the doormat (4.72 to 5.32): one by the door's west jamb, one on the mat's edge where a cook stubbed it.
  at('cigarette_butt', 4.6, S.top, -1.14, 1.0);
  at('cigarette_butt', 4.66, S.top, -1.31, 2.6);
  if (!past) at('pull_tab', 5.35, S.top, -1.2, 0.8);
  at('lighter', 7.66, VENT_SILL.top, 1.43, 0.3, { tint: 0x3a9aa0 });
  at('bottle_cap', 7.68, VENT_SILL.top, 1.29, 0, { tint: 0x2ee6d6 });
  at('rubber_band', 2.3, AC2.y1, -1.3, 0.5, { tint: 0xd8433a });
  at('bottle_cap', 1.92, AC1.y1, -1.45, 0, { tint: 0xe8e0d0 });
  at('cigarette_butt', 5.62, AC4.y1, 1.22, 0.7);
  at('can_crushed', 4.7, 0, 1.3, 0.9);
  at('coin', 9.4, 0, 1.25, 0.3, { tint: 0xd8b04a });
  at('can_drink', 8.7, 0, 0.6, 0.4, { rot: [HALF_PI, 0, 0], tint: 0xd8433a });
  at('paper_ball', 11.3, 0, -0.4, 0.3);
  // P7-278: the walls by the kitchen door, the denki vent and the stairs (`dressing.ts`); its wall decals join the batch below.
  const dressDecals: DecalPlacement[] = [];
  dressAlley({
    at,
    wallDecal: (id, x, y, row, scale, roll = 0, extra = {}) => dressDecals.push({ id, pos: [x, y, row < 0 ? BA.zN + 0.012 : BA.zS - 0.012], yaw: row < 0 ? 0 : Math.PI, scale, orient: 'wall', roll, ...extra }),
    ground: (id, x, z, yaw, scale = 1, y = 0) => {
      if (id !== 'decal_grime_smudge' || !flood || y > 0) dressDecals.push({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
    },
  });
  {
    // The stair wall's conduit down from its cable run to an outlet box (grey PVC, two clips).
    const C = STAIR_CONDUIT;
    const conduit = kit.surface({ color: 0x8a9094, roughness: 0.6 });
    cyl(C.r, [C.x, C.y0, C.z], [C.x, C.y1, C.z], conduit, 10);
    mesh(new THREE.BoxGeometry(0.09, 0.12, 0.05), conduit, [C.x, C.y0 - 0.06, BA.zS - 0.025]);
    mesh(new THREE.BoxGeometry(0.06, 0.006, 0.002), black, [C.x, C.y0 - 0.06, BA.zS - 0.051]);
    for (const y of [C.y0 + 0.25, C.y1 - 0.2]) mesh(new THREE.BoxGeometry(0.04, 0.012, 0.035), bracketMat, [C.x, y, BA.zS - 0.018]);
    // Denki's tap (P7-278): a thin black cable from the meter board's foot along the wall over the shelf, in front of the
    // downpipe, down into the broken vent's east edge (where the workshop's power comes from).
    if (!past) {
      const zw = BA.zS - 0.012;
      const pts: V3[] = [[8.76, 1.5, zw], [8.66, 1.455, zw], [8.2, 1.445, zw], [8.03, 1.44, zw], [7.96, 1.43, BA.zS - 0.105], [7.88, 1.42, zw], [7.72, 1.22, zw], [7.62, 0.98, zw], [7.6, 0.84, zw - 0.01]];
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.3), 40, 0.004, 5, false), cable, [0, 0, 0]);
      for (const [x, y] of [[8.45, 1.45], [7.8, 1.32], [7.64, 1.06]] as const) mesh(new THREE.BoxGeometry(0.014, 0.012, 0.01), frameMat, [x, y, zw]);
      // Where he spliced it: a grey junction box on the wall by the vent, its lid screw, a strip of red tape.
      const jb = kit.surface({ color: 0x8a9094, roughness: 0.6 });
      mesh(new THREE.BoxGeometry(0.075, 0.095, 0.032), jb, [7.69, 1.14, BA.zS - 0.016]);
      mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.003, 6), frameMat, [7.69, 1.14, BA.zS - 0.033], { rot: [HALF_PI, 0, 0] });
      mesh(new THREE.BoxGeometry(0.02, 0.06, 0.002), kit.surface({ color: 0xc8281f, roughness: 0.7, wet: false }), [7.71, 1.12, BA.zS - 0.033], { rot: [0, 0, 0.5] });
    }
    // The wall side handrail up the lower flight on stand off brackets (wall plates, an arm out to the rail).
    const R = STAIR_RAIL;
    cyl(R.r, [R.x0, stairRailY(R.x0), R.z], [R.x1, stairRailY(R.x1), R.z], railMat, 10);
    for (const x of [R.x0 + 0.08, (R.x0 + R.x1) / 2, R.x1 - 0.08]) {
      const y = stairRailY(x);
      mesh(new THREE.BoxGeometry(0.05, 0.08, 0.008), railMat, [x, y - 0.03, BA.zS - 0.004]);
      mesh(new THREE.BoxGeometry(0.014, 0.014, 0.06), railMat, [x, y - 0.025, BA.zS - 0.035]);
    }
  }
  // P3-029 M16 at dusk: the four pup nests (the den's receipt nest, smaller), nest 3 inside a beer crate on its side.
  if (m16) {
    PUP_NESTS.forEach((n, i) => {
      if (n.id === 'pup_nest_3') {
        at('ba_crate_side', NEST_CRATE.x, 0, NEST_CRATE.z, 0);
        at('den_nest', n.at[0], CRATE_SIDE.wall, n.at[2], 0.6, { scale: 0.36, tint: 0xe8dccc });
      } else at('den_nest', n.at[0], 0, n.at[2], 0.4 + i * 1.7, { scale: 0.6, ...(i % 2 === 1 ? { tint: 0xe8dccc } : {}) });
    });
    // Seed husks and a bottle cap by the nests (what the pups dragged in).
    at('bottle_cap', 11.25, 0, 1.12, 0.3, { tint: 0xd8433a });
    at('cigarette_butt', 9.25, 0, -1.08, 1.1);
    at('pull_tab', 14.05, 0, -1.05, 0.4);
    at('bottle_cap', 3.72, 0, -1.18, 0, { tint: 0x2a62c8 });
  }
  // Clutter: seeded scatter of the alley theme along the floor.
  const scattered: ScatterItem[] = scatter({ seed: 'back_alley', area: { min: [WEST_LANDING.x1 + 0.2, BA.zN + 0.1], max: [BA.curbX - 0.3, BA.zS - 0.1] }, theme: 'alley', density: 1.1, avoid: SCATTER_AVOID, avoidMargin: 0.06 });
  const split = splitScatter(scattered);
  place.push(...split.props);
  const batch = new PropBatch(propKit, { origin: [-2, -10], cell: 30 });
  batch.placeAll(place);
  await batch.prebuild(ctx.slice); // P7-258: the prefabs made a few a frame in a background build
  const built = await batch.buildSliced(ctx.slice); // P7-270: the merge spread over frames too
  await ctx.slice?.();
  root.add(built.group);
  colliders.push(...built.colliders);
  disposers.push(() => built.dispose());

  // ---- The vent's ledge (an old AC pad on two brackets), the denki vent's LED glow (the goal, teal).
  solid([VENT_SILL.x0, VENT_SILL.top - 0.05, VENT_SILL.z0], [VENT_SILL.x1, VENT_SILL.top, BA.zS], stepMat, 'vent_sill', 'concrete', true);
  for (const x of [VENT_SILL.x0 + 0.06, VENT_SILL.x1 - 0.06]) mesh(new THREE.BoxGeometry(0.03, 0.2, BA.zS - VENT_SILL.z0 - 0.02), bracketMat, [x, VENT_SILL.top - 0.15, (VENT_SILL.z0 + BA.zS) / 2]);
  const ledGlow = kit.track(new THREE.MeshBasicMaterial({ color: 0x2ee6d6, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  if (!past) {
    // A small glow deep in the duct and two LED beads on a wire (Denki's), kept small (bloom only on small emissives).
    const g = new THREE.PlaneGeometry(0.16, 0.09);
    mesh(g, ledGlow, [VENT.x, VENT_SILL.top + 0.15, BA.zS + 0.25], { rot: [0, Math.PI, 0], receive: false, dynamic: true });
    const beadMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0a1a18, emissive: 0x2ee6d6, emissiveIntensity: 2.4 }));
    practicals.push({ material: beadMat, emissiveBase: 2.4, minOn: 1 });
    for (const [dx, dy] of [[-0.05, 0.12], [0.04, 0.17]] as const) mesh(new THREE.SphereGeometry(0.006, 8, 6), beadMat, [VENT.x + dx, VENT_SILL.top + dy, BA.zS + 0.06], { receive: false });
    cyl(0.0012, [VENT.x - 0.05, VENT_SILL.top + 0.12, BA.zS + 0.06], [VENT.x + 0.04, VENT_SILL.top + 0.17, BA.zS + 0.06], black, 4);
  }
  // AC LEDs light their fronts a little: green emissive is in the prefab; AC3's gets a dim green spill on the stack.

  // ---- P3-029 M16 at dusk: bait boxes from the van's first visit at two of the bait spots (a collider each: the rat walks
  // round or hops on; the box is lower than the rat).
  const baitBoxes: THREE.Mesh[] = [];
  if (m16) {
    for (const b of BAIT_SPOTS) {
      if (!b.laid) continue;
      const p = baitBoxAt(b);
      const m = makeBaitBox(`bait_box:${b.id}`);
      m.position.set(p[0], p[1], p[2]);
      m.rotation.set(0, b.yaw + 0.15, 0);
      root.add(m);
      baitBoxes.push(m);
      const hw = Math.max(BAIT_BOX.w, BAIT_BOX.d) / 2;
      colliders.push(boxFromBounds([p[0] - hw, 0, p[2] - hw * 0.75], [p[0] + hw, BAIT_BOX.h, p[2] + hw * 0.75], { tag: 'bait_box', surface: 'tile' }));
    }
  }

  // ---- Decals: grime, rust under the units, water rings and receipts on the floor, flyers on the walls.
  const decals: DecalPlacement[] = [];
  const dg = (id: string, x: number, z: number, yaw: number, scale = 1, y = 0): void => {
    decals.push({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  };
  for (const it of split.decals) if (it.id !== 'decal_grime_smudge' || !flood) dg(it.id, it.pos[0], it.pos[2], it.yaw, it.scale);
  dg('decal_receipt_crumpled', 0.75, 0.6, 1.1, 1, WEST_LANDING.top);
  dg('decal_water_ring', 5.42, -1.1, 0.4, 0.8, S.top); // P7-278: by the bucket, off the doormat
  decals.push(...dressDecals);
  const wallDecal = (id: string, x: number, y: number, row: -1 | 1, scale: number, roll = 0): void => {
    decals.push({ id, pos: [x, y, row < 0 ? BA.zN + 0.012 : BA.zS - 0.012], yaw: row < 0 ? 0 : Math.PI, scale, orient: 'wall', roll });
  };
  wallDecal('decal_rust_streak', 1.65, 0.62, -1, 1.0);
  wallDecal('decal_rust_streak', 2.15, 1.05, -1, 1.1);
  wallDecal('decal_rust_streak', 5.9, 0.75, 1, 1.0);
  wallDecal('decal_rust_streak', 3.3, 2.75, -1, 1.2);
  wallDecal('decal_torn_flyer', 7.2, 1.25, -1, 0.75);
  wallDecal('decal_torn_flyer', 14.6, 1.2, 1, 0.7);
  wallDecal('decal_torn_flyer', 11.2, 1.35, -1, 0.7, 0.1);
  wallDecal('decal_rust_streak', 12.8, 0.55, -1, 0.9);
  wallDecal('decal_rust_streak', 21.5, 1.4, -1, 1.1);
  if (m16) {
    // P3-029: the van's wet tyre tracks turning in at the mouth, receipts dragged into the nests.
    dg('decal_van_tire_track', 24.75, -0.35, 1.45, 1.1, BA.street);
    dg('decal_van_tire_track', 24.85, 1.15, 1.6, 1.0, BA.street);
    for (const n of PUP_NESTS) if (n.id !== 'pup_nest_3') dg('decal_receipt_crumpled', n.at[0] + 0.2, n.at[2] + (n.at[2] > 0 ? -0.18 : 0.18), 0.7, 0.8);
    // P7-213: poison pellets spilled from each laid bait box toward the alley's middle (the men pour them in a hurry).
    for (const b of BAIT_SPOTS) {
      if (!b.laid) continue;
      const p = baitBoxAt(b);
      dg('decal_poison_bait', p[0] + 0.06, p[2] + (p[2] > 0 ? -0.17 : 0.17), b.yaw + 0.9, 0.55);
    }
  }
  if (past) {
    // P4-026: where the dogcatcher's van stops (M28): old muddy tyre tracks along the street across the alley's mouth.
    for (const dx of [-0.8, 0.8]) dg('decal_van_tire_track', PAST_VAN_SPOT.x + dx, PAST_VAN_SPOT.z, HALF_PI + 0.04, 1.0, BA.street);
  }
  const decalBatch = new DecalBatch(30, [-2, -10]).addAll(decals).build();
  root.add(decalBatch.group);
  // P2B-027: the torn flyers' loose bottoms lift off the walls in the wind (taped at the top).
  wind.addFlyers(decalBatch.group);
  // P2B-027: the laundry sways in the wind (one mesh, its own cloth material with the sway patch). The rope, the pegs, the
  // tie loops and the climbable towel over AC4 stay in the prop batch and never move; every piece is pegged at its top
  // (its hinge), so the rope's grab points stay still.
  {
    const wg = new WindGeometry();
    const stiff: Record<string, number> = { towel: 0.8, shirt: 1, tshirt: 1, trousers: 0.65, socks: 1.2 };
    laundryPieces().forEach((p, i) => {
      const k = stiff[p.kind] ?? 1;
      addWindPiece(wg, p.id, 'laundry', { at: [0, 0, 0] }, { pivot: p.pivot, axis: [p.normal[0] * k, 0, p.normal[2] * k], phase: 0.6 + i * 1.37 }, p.build);
    });
    const m = wind.addMesh(wg, propKit.ownMaterial('cloth', 'wind'), 'wind_laundry', true);
    if (m) root.add(m);
  }
  disposers.push(() => decalBatch.dispose());

  // ---- Water: the flood in heavy rain and storm; puddles otherwise (one set, cheap env reflections only: a planar set
  // would re-render the whole alley).
  let floodFx: FloodFx | null = null;
  if (flood) floodFx = createAlleyFlood(root, geos, (m) => kit.track(m));
  else if (rainy || variant.weather === 'fog') {
    const spots: PuddleSpot[] = [
      { x: 3.0, z: 0.3, rx: 0.5, rz: 0.3, seed: 1.7, yaw: 0.2 },
      { x: 7.9, z: -0.2, rx: 0.42, rz: 0.26, seed: 4.2 },
      { x: 11.8, z: 0.2, rx: 0.6, rz: 0.34, seed: 6.1, yaw: -0.3 },
      { x: 16.4, z: -0.4, rx: 0.38, rz: 0.22, seed: 2.9, yaw: 0.5 },
      { x: 21.0, z: 0.1, rx: 0.55, rz: 0.3, seed: 8.8 },
    ];
    const set = createPuddleSet({ ...ctx.quality, planarPuddles: false }, spots, { y: 0.003, opacity: 0.6, reflectTint: 0xb0bccc, tint: 0x3a4652 });
    set.name = 'puddles';
    root.add(set);
    geos.push(set.geometry);
  }

  /** Materials whose meshes get no automatic reflection card, and the explicit cards that replace them (P2B-022). */
  const noAutoCard = new Set<THREE.Material>();
  const lampCards: ReflectionCardSpec[] = [];
  // ---- Light. Motivated practicals only (STYLE_BIBLE "Back alley"); never added or hidden at runtime.
  const addLight = (name: string, pos: V3, color: number, intensity: number, distance: number, minOn = 0.9, decay = 1.7): THREE.PointLight => {
    const light = new THREE.PointLight(color, intensity, distance, decay);
    light.position.set(...pos);
    light.name = name;
    root.add(light);
    practicals.push({ light, lightBase: intensity, minOn });
    lightNames.push(name);
    return light;
  };
  // The sodium lamp over the kitchen's back door (its fitting below), the arcade passage's warm spill at the west end.
  const doorLamp = addLight('kitchen_sodium', [KITCHEN_DOOR_X, 2.25, -0.95], 0xffa04a, day ? 1 : 14, 9, 0.1, 1.5);
  // P2B-024: the sodium cone from the lamp's shade down over the stoop and the door (in rain it is full of drops); it
  // follows the lamp's light, so by day it is gone.
  const volumes: LightVolume[] = day ? [] : [{ id: 'alley_door_lamp', ...BACK_ALLEY_VOLUMES.door, from: [KITCHEN_DOOR_X, 2.4, BA.zN + 0.42], light: doorLamp, lightBase: 14 }];
  // P2B-032: the door lamp's bulb glares by night and dusk (it follows the lamp's light, so by day it is gone).
  const glare: GlareSource[] = day ? [] : [{ id: 'alley_door_lamp', ...BACK_ALLEY_GLARE.door, at: [KITCHEN_DOOR_X, 2.41, BA.zN + 0.42], light: doorLamp, lightBase: 14 }];
  addLight('arcade_spill', [0.75, 1.5, -0.1], 0xffb36a, 4.0, 4.5, 0.6);
  // The warm window high over the vent lights the line and AC4 from above; the TV flickers cold blue over the stairs.
  addLight('warm_window', [6.6, 3.0, 0.7], 0xff9e5a, 5.0, 6.0, 0.5);
  const tvLight = addLight('tv_flicker', [17.0, 3.0, 0.7], 0x7a9aff, 5.0, 7.0, 0.5);
  // A bulkhead lamp on the stairs' landing wall, the street lamp past the east end, the teal glow in the broken vent.
  addLight('stairs_bulkhead', [12.2, STAIR_LANDING_Y + 0.9, 1.1], lookOn ? L.colors.bulkhead : 0xffe2b0, 7.0, 6.5, 0.3);
  const streetLamp = addLight('street_lamp', [BA.x1 + 0.6, 3.6, 0.2], lookOn ? L.colors.street : 0xffa04a, day ? 2 : 16, 11, 0.1, 1.5);
  if (!day) glare.push({ id: 'alley_street_lamp', ...BACK_ALLEY_GLARE.street, at: [BA.x1 + 0.6, 3.62, 0.25], light: streetLamp, lightBase: 16 });
  // P2-025: out over the alley, 0.3 m off the (deeper) ledge's front edge: the rats stand on the ledge, a practical closer than
  // 0.3 m burns them teal white.
  if (!past) addLight('vent_teal', [VENT.x, VENT_SILL.top + 0.32, VENT_SILL.z0 - 0.3], 0x2ee6d6, 1.0, 1.8, 0.8);
  // A green spill from the AC stack's LEDs (AC3 high up) so the units read in the dark; dim.
  addLight('ac_green', [2.4, 2.0, -0.7], 0x8affb0, 0.7, 2.6, 0.6);
  // Fittings for the two wall lamps.
  {
    const lampMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: 0xffa04a, emissiveIntensity: 3 }));
    const bulkMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a3428, emissive: lookOn ? L.colors.bulkheadGlow : 0xffe2b0, emissiveIntensity: 2.2 }));
    // The street lamp's own bulb (P2B-022: a cold LED head by night; it shared the sodium bulb's material before).
    const streetMat = lookOn ? kit.track(new THREE.MeshStandardMaterial({ color: 0x2a3038, emissive: L.colors.street, emissiveIntensity: 3 })) : lampMat;
    practicals.push({ material: lampMat, emissiveBase: 3, minOn: 0.1 }, { material: bulkMat, emissiveBase: 2.2, minOn: 0.3 });
    if (streetMat !== lampMat) practicals.push({ material: streetMat, emissiveBase: 3, minOn: 0.1 });
    mesh(new THREE.BoxGeometry(0.03, 0.03, 0.42), frameMat, [KITCHEN_DOOR_X, 2.5, BA.zN + 0.21]);
    const shade = mesh(new THREE.ConeGeometry(0.13, 0.08, 14, 1, true), frameMat, [KITCHEN_DOOR_X, 2.44, BA.zN + 0.42]);
    (shade.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    mesh(new THREE.SphereGeometry(0.035, 10, 8), lampMat, [KITCHEN_DOOR_X, 2.41, BA.zN + 0.42], { receive: false });
    mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), bulkMat, [12.2, STAIR_LANDING_Y + 1.25, BA.zS - 0.03], { receive: false });
    mesh(new THREE.BoxGeometry(0.03, 2.2, 0.03), frameMat, [BA.x1 + 0.6, 2.5, 0.6]);
    mesh(new THREE.SphereGeometry(0.06, 10, 8), streetMat, [BA.x1 + 0.6, 3.62, 0.25], { receive: false });
    // P2B-022: the cold bulkhead and street lamp mirror at rat height right round the rat (a lamp h up at D mirrors
    // D c / (c + h) from the camera): their own cards at a lower gain, so the wet floor shows a soft cold glint, not a white
    // column; the meshes' automatic cards are left out after the merge.
    if (lookOn) {
      noAutoCard.add(bulkMat).add(streetMat);
      const level = (m: THREE.MeshStandardMaterial): Practical | undefined => practicals.find((p) => p.material === m);
      lampCards.push(
        { center: [12.2, STAIR_LANDING_Y + 1.25, BA.zS - 0.03], half: [0.08, 0.05, 0.03], color: L.colors.bulkheadGlow, intensity: L.lampCards.bulkhead, facing: [0, 0, -1], floorY: flood ? FLOOD.depth : 0, ...(level(bulkMat) ? { practical: level(bulkMat) as Practical } : {}) },
        { center: [BA.x1 + 0.6, 3.62, 0.25], half: [0.06, 0.06, 0.06], color: L.colors.street, intensity: L.lampCards.street, floorY: BA.street, ...(level(streetMat) ? { practical: level(streetMat) as Practical } : {}) },
      );
    }
  }

  // ---- P2B-022 bake fills (night and dusk; render only: the bake sees them, the gem, the probes and the GPU do not).
  if (lookOn) {
    const F = L.fills;
    addBakeFill(root, [KITCHEN_DOOR_X, 1.9, BA.zN + 0.45], { color: 0xffa04a, intensity: F.sodium, distance: F.sodiumReach, decay: 1.6 }, 'fill_sodium_door');
    AC_LEDS.forEach((l, i) => addBakeFill(root, [l.pos[0], l.pos[1], l.pos[2] - l.row * 0.12], { color: 0x3aff6a, intensity: F.led, distance: F.ledReach, decay: 1.7 }, `fill_ac_led_${i}`));
    addBakeFill(root, [6.6, 3.3, BA.zS - 0.45], { color: 0xff9e5a, intensity: F.window, distance: F.windowReach, decay: 1.6 }, 'fill_warm_window');
    addBakeFill(root, [17.0, 3.3, BA.zS - 0.45], { color: 0x7a9aff, intensity: F.tv, distance: F.tvReach, decay: 1.6 }, 'fill_tv_window');
    for (let x = 2.5; x < BA.x1; x += 5) addBakeFill(root, [x, 7.6, 0], { color: 0x7088b0, intensity: F.rim, distance: F.rimReach, decay: 1.5 }, `fill_roof_rim_${x}`);
  }

  // ---- P2B-022 reflection cards for the AC units' green LEDs (the beads are under the cards' smallest emitter).
  const reflectionCards: ReflectionCardSpec[] = lookOn
    ? [...AC_LEDS.map((l) => ({ center: l.pos, half: [0.03, 0.02, 0.006] as V3, color: 0x3aff6a, intensity: L.ledCard, facing: [0, 0, -l.row] as V3, floorY: flood ? FLOOD.depth : 0 })), ...lampCards]
    : [];

  // ---- Signage (needs a DOM canvas; skipped in Node tests). Every text is from the word list.
  const signs: SignBuild[] = [];
  // P4-026: the past era's older signs (no junction box sticker; wooden and faded tin plates, an enamel sake advert).
  const signList = past ? BACK_ALLEY_PAST_SIGNS : BACK_ALLEY_SIGNS;
  if (hasDom) {
    await ensureSignageFonts();
    await ctx.slice?.(); // P7-272: the signs' canvases a few a frame in a background build (the look ahead of M28's cut)
    let signT = performance.now();
    for (const s of signList) {
      if (ctx.slice && performance.now() - signT > 8) {
        await ctx.slice();
        signT = performance.now();
      }
      const b = buildSign(s.spec, kit);
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      root.add(b.group);
      signs.push(b);
      if (b.practical) practicals.push(b.practical);
    }
  }

  // ---- Merge the static hand built meshes by material.
  await ctx.slice?.(); // P7-272: the merge on a frame of its own in a background build
  const merged = mergeStaticMeshes(root, statics, 'back_alley_static');
  geos.push(...merged.geos);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && noAutoCard.has(m.material)) m.userData['reflectCard'] = false;
  });
  // P2B-022: the bake's base density per surface (the 25 m alley and its 10 m walls; `bakeTessOf`).
  {
    const tess = new Map<THREE.Material, number>([
      [floorMat, BACK_ALLEY_BAKE_TESS.floor],
      [stepMat, BACK_ALLEY_BAKE_TESS.floor],
      [wallN, BACK_ALLEY_BAKE_TESS.wall],
      [wallS, BACK_ALLEY_BAKE_TESS.wall],
      [asphalt, BACK_ALLEY_BAKE_TESS.street],
    ]);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData['bake'] !== 'target' || Array.isArray(m.material)) return;
      const t = tess.get(m.material);
      if (t !== undefined) m.userData['bakeTess'] = t;
    });
  }

  // P5-018: the koban's wall vent low in the arcade backs near the street end (the duct from the koban's exit vent comes out
  // here, link koban.exit_vent through conn_koban_alley). Render only, no collider (the link hands over on its anchor): never a
  // bake target or an occluder, so the alley's bakes and probes stand.
  {
    const v = propKit.object('ba_vent_louvre');
    v.position.set(KOBAN_VENT.x, 0, BA.zN + 0.001);
    v.scale.setScalar(KOBAN_VENT.scale);
    v.name = 'koban_vent';
    root.add(v);
  }

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries({ ...BACK_ALLEY_ANCHORS, ...(past ? BACK_ALLEY_PAST_ANCHORS : {}) })) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: pose([0.35, 4.6, 0.1], [9.5, 0.3, 0.0]),
    overview_east: pose([12.0, 5.6, -1.1], [21.0, 0.3, 0.6]),
    ac_stack: pose([2.4, 0.5, 0.9], [2.0, 1.0, -1.4]),
    laundry: pose([7.4, 0.9, -0.8], [3.6, 1.4, 0.0]),
    vent: pose([7.2, 0.7, 0.2], [7.45, 0.75, 1.5]),
  };

  // ---- P2B-025: drips and steam (render only, one draw each). Gutters overflow off both roofs in rain (a steady spout in
  // heavy rain), the AC units drip condensate: AC2 onto AC1's top, AC4 onto the floor (faster in rain). The kitchen's
  // exhaust hood breathes steam over its door under the sodium lamp; warm air curls out of the drain culvert.
  const landY = flood ? FLOOD.depth + 0.001 : 0.001;
  const drips: DripEmitter[] = [
    { id: 'gutter_n_a', pos: [9.0, BA.hN - 0.1, BA.zN + 0.14], height: BA.hN - 0.1 - landY, rate: 1.6, heavy: 1.8, lanes: 2, lanesRain: 1, spread: 0.1, ring: 0.06, weather: 'wet', stream: 'heavy', sfx: 'sfx_drip_gutter', hear: 5 },
    { id: 'gutter_s', pos: [13.6, BA.hS - 0.1, BA.zS - 0.14], height: BA.hS - 0.1 - landY, rate: 1.2, heavy: 1.8, lanes: 2, lanesRain: 1, spread: 0.08, ring: 0.06, weather: 'wet', stream: 'heavy', sfx: 'sfx_drip_gutter', hear: 5 },
    { id: 'gutter_n_b', pos: [16.4, BA.hN - 0.1, BA.zN + 0.14], height: BA.hN - 0.1 - landY, rate: 0.9, heavy: 1.6, ring: 0.05, weather: 'wet', sfx: 'sfx_drip_gutter', hear: 5 },
    { id: 'ac2_pan', pos: [1.9, AC2.y0 - 0.006, BA.zN + AC2.d - 0.04], height: AC2.y0 - 0.006 - AC1.y1, rate: 0.55, rain: 1.6, ring: 0.022, sfx: 'sfx_drip_ac', hear: 3 },
    { id: 'ac4_edge', pos: [6.18, AC4.y0 - 0.006, BA.zS - AC4.d + 0.04], height: AC4.y0 - 0.006 - landY, rate: 0.45, rain: 2.2, lanes: 2, lanesRain: 2, spread: 0.06, ring: 0.03, sfx: 'sfx_drip_ac', hear: 3 },
  ];
  const steamAll: SteamEmitter[] = [
    { id: 'kitchen_hood', pos: [KITCHEN_DOOR_X, KITCHEN_DOOR.stoop.top + 2.5, BA.zN + 0.33], count: 14, period: 4.4, rise: 0.55, drift: [0.06, 0, 0.75], spread: 0.12, size: [0.16, 0.7], opacity: day ? 0.18 : 0.36, albedo: 0xdcd8d0 },
    // Warm air from Denki's workshop curling out of the broken vent into the cold rain (M05's goal), lit teal by its LEDs.
    { id: 'denki_vent', pos: [VENT.x, VENT_SILL.top + 0.14, BA.zS - 0.05], count: 8, period: 4.6, rise: 0.45, drift: [0.03, 0, -0.35], spread: 0.07, size: [0.08, 0.38], opacity: day ? 0.12 : 0.24, albedo: 0xd8dcdc },
    { id: 'culvert', pos: [CULVERT.x, (flood ? FLOOD.depth : 0) + 0.06, BA.zN + 0.16], count: 8, period: 5.2, rise: 0.5, drift: [0.04, 0, 0.25], spread: 0.12, size: [0.1, 0.45], opacity: day ? 0.1 : 0.17, albedo: 0xd0d4d4 },
  ];
  // P4-026: no workshop behind the vent in the past, so no warm air out of it.
  const steam = past ? steamAll.filter((e) => e.id !== 'denki_vent') : steamAll;

  // P2B-018: the alley's ambience (AC, TV, rain on the gutter and metal, a dripping pipe, the flood, a far cat, thunder) is
  // in src/data/ambience.json.

  const tvBase = tvLight.intensity;
  const tvPractical = practicals.find((p) => p.light === tvLight);
  // P2B-026 living world (`src/render/lightMotion.ts`): the TV's screen changes colour and brightness like a picture (scene
  // cuts every 1.5 to 5 s, a slow drift, a faint shimmer; steady with the no flashing setting), on the window and its drawn
  // spill. The light gem keeps reading the TV's old numbers (`tvStealth`), so stealth is unchanged.
  const motion = lightMotionFor(root);
  const tvWinBase = tvWin.emissive.clone();
  const tvLightBase = tvLight.color.clone();
  const tvSteady = new THREE.Color(0.55, 0.7, 1.0);
  let practicalScale = 1;
  if (tvPractical) {
    motion.addFlicker({
      id: 'alley_tv',
      kind: 'tv',
      seed: 1709,
      where: tvWinMesh,
      apply: (s) => {
        const c = s.color ?? [tvSteady.r, tvSteady.g, tvSteady.b];
        // The palette relative to the steady colour tints the look pass's deep blue (so the steady TV is the old colour).
        const kr = c[0] / tvSteady.r;
        const kg = c[1] / tvSteady.g;
        const kb = c[2] / tvSteady.b;
        tvWin.emissive.setRGB(tvWinBase.r * kr, tvWinBase.g * kg, tvWinBase.b * kb);
        tvLight.color.setRGB(tvLightBase.r * kr, tvLightBase.g * kg, tvLightBase.b * kb);
        tvWin.emissiveIntensity = 0.7 * s.level * practicalLevel({ material: tvWin, emissiveBase: 0.7, minOn: 0.6 }, practicalScale);
        // The spill swings half as much as the screen (a dark scene never sinks the corner under it, the alley's darkest).
        tvLight.intensity = tvBase * practicalLevel(tvPractical, practicalScale) * (0.5 + 0.5 * s.level);
      },
    });
  }
  // P2B-026: now and then (every 25 to 60 s) a car passes along the street across the alley mouth: its headlight cone sweeps
  // over the street, the far wall and into the mouth (a card on those surfaces, no light). Night and dusk.
  if (!day && !past) {
    const fy = (flood ? FLOOD.depth : 0) + 0.008;
    const x1 = BA.x1;
    const geo = quadCard([
      // The far wall across the street (its face at x1 + 5.5), the street floor, the alley floor and walls by the mouth.
      { o: [x1 + 5.44, BA.street, -6], a: [0, 0, 12], b: [0, 4.2, 0], fade: [1.5, 1.5, 0, 1.6] },
      { o: [x1 - 0.32, BA.street + 0.006, -6], a: [5.74, 0, 0], b: [0, 0, 12], fade: [0, 0, 1.5, 1.5] },
      { o: [x1 - 4.2, fy, BA.zN + 0.01], a: [3.2, 0, 0], b: [0, 0, BA.zS - BA.zN - 0.02], fade: [2.0, 0, 0, 0] },
      { o: [x1 - 4.2, 0, BA.zN + 0.012], a: [3.9, 0, 0], b: [0, 2.6, 0], fade: [2.2, 0, 0, 1.4] },
      { o: [x1 - 4.2, 0, BA.zS - 0.012], a: [3.9, 0, 0], b: [0, 2.6, 0], fade: [2.2, 0, 0, 1.4] },
    ]);
    const laneX = x1 + 2.6;
    const lampY = BA.street + 0.65;
    motion.addSweep({
      id: 'alley_mouth_headlights',
      kind: 'headlight',
      mode: 'spot',
      geometry: geo,
      color: 0xfff0d8,
      gain: variant.time === 'dusk' ? 0.22 : 0.4,
      every: { min: 25, max: 60, dur: 3.6, seed: 4407 },
      spot: { cone: [30, 8], spill: 0, reach: 4 },
      // Driving along the street (+z) and turning in toward the curb past the alley: the lamps 0.65 m up, the beam a little
      // down and angled into the mouth, so it slides across the mouth's floor and walls and on along the far side.
      path: (u) => ({ lamp: [laneX, lampY, -8 + 14 * u], dir: [-0.6, -0.07, 1] }),
      focus: (u) => [x1 - 0.6, 0.5, -8 + 14 * u + 4.4],
      focusRadius: 1.6,
    });
  }
  // P3-029 M16: the Kujo van at the mouth (its own group: it turns), its headlight sweep and stealth beam.
  let van: PestVan | null = null;
  const stealthLights: LightSource[] = [];
  if (m16) {
    van = buildPestVan({ kit, motion, practicals, geos, fy: (flood ? FLOOD.depth : 0) + 0.009 });
    root.add(van.group);
    stealthLights.push(van.stealth);
    disposers.push(() => van?.dispose());
    // P3-031: one pooled carrier light (hidden unless the mission brings a carried light: M16's sprayer and his chest torch).
    addCarrierLights(root, 1);
  }
  // P4-033: M28's flood scene (past night storm): the dogcatcher's van, young Shiro and his basket's lift, staged by the
  // cutscene (`cutsceneStage`), built here hidden so nothing is meshed or compiled mid shot.
  let floodNight: FloodNightStaging | null = null;
  if (past && variant.time === 'night') {
    await ctx.slice?.(); // P7-272: M28's staging (the van, young Shiro) on a frame of its own in a background build
    floodNight = buildFloodNight({ kit, propKit, geos });
    root.add(floodNight.group);
    disposers.push(() => floodNight?.dispose());
  }
  // P3-031: the van's pass as a bus event (`world:sweep`) on the sim step that reads it, for M16's "headlights" line.
  let sweepBus: EventBus<GameEvents> | null = null;
  let sweepOn = false;
  const update = (t: number, _dt: number, look: ResolvedLook): void => {
    floodFx?.update(t);
    practicalScale = look.lighting.practicals;
    motion.update(t);
    van?.update();
    floodNight?.update(t);
    wind.update(t);
    if (tvPractical) setStealthIntensity(tvLight, tvBase * practicalLevel(tvPractical, practicalScale) * tvStealth(t));
  };

  const smallIds = new Set(['coin', 'cigarette_butt', 'bottle_cap', 'paper_ball', 'paper_scrap', 'can_drink', 'can_crushed', 'pull_tab', 'rubber_band', 'lighter', 'bottle_beer']);
  return {
    id: 'back_alley',
    root,
    colliders,
    navSources: [navFloor],
    anchors,
    cameraPoses,
    // drain_entrance also lists storm_drains in regions.json (not built yet): the den link goes first.
    links: [{ to: 'den', via: 'drain_entrance' }],
    // P4-019: the roof ladder is climbed: its link to the rooftops fires on the wall's top, a trip back arrives at its foot.
    linkAt: { roof_ladder: 'roof_ladder_top' },
    climbables: BACK_ALLEY_CLIMBABLES,
    balanceLines: BACK_ALLEY_BALANCE,
    // P3-029: the Thread-Line course's hooks and the zip line (M18).
    hooks,
    zipLines,
    hideSpots: BACK_ALLEY_HIDE_SPOTS,
    // P2-172: the arcade's back door is 0.9 m wide.
    linkRadius: { arcade_back: 0.45 },
    // P7-423: a trip in from the arcade or the parlour lands on arcade_step, clear of the ajar door leaf (camera behind it).
    arriveAt: { arcade_back: 'arcade_step' },
    // P3-035: the rival rats' nav grid (M20's thief runs from the arcade's back to the drain culvert).
    ratNav: { min: [0.05, -1.45], max: [14.0, 1.45] },
    water: flood ? [{ ...FLOOD_ZONE }] : [],
    drips,
    steam,
    // P2B-013: narrow and open to the rain.
    reverb: 'alley',
    practicals,
    // Night lift (render only): the alley is lit by a handful of practicals and must stay readable (lightcheck).
    exposureBoost: 1.85,
    ...(variant.time === 'dusk' ? { ambientScale: L.duskAmbient } : {}),
    // P2B-022 look pass (render only, STYLE_BIBLE "Back alley"): none of it feeds the light gem.
    aoScale: L.aoScale,
    look: L.look,
    ...(lookOn && L.bake[variant.time] ? { bakeLook: L.bake[variant.time] } : {}),
    reflectionCards,
    // P2B-024: the door lamp's sodium cone with dust motes (Medium and High).
    volumes,
    // P2B-032: glare on the door lamp's sodium bulb and the street lamp's head (Medium fainter, High with ghosts).
    glare,
    // P2B-026: the TV's flicker and the headlight sweeps across the alley mouth.
    lightMotion: motion,
    stealthLights,
    ...(m16
      ? {
          // P3-031: the exterminators spray gas: the haze is built and compiled at the load.
          gasReady: true,
          // P3-031: M16's four pups: their body shapes are made behind the loading screen (a build hook), not on their spawn.
          prebuildRats: PUP_LOOKS,
          onPhysics: (api: { bus: EventBus<GameEvents> }) => {
            sweepBus = api.bus;
          },
          stepActors: () => {
            const on = (van?.info().level ?? 0) > 0.05;
            if (on === sweepOn) return;
            sweepOn = on;
            sweepBus?.emit('world:sweep', { id: SWEEP_ID, on, pos: [...VAN_BEAM.at] });
          },
        }
      : {}),
    ...(floodNight
      ? {
          onPhysics: (api: { bus: EventBus<GameEvents> }) => {
            floodNight?.setBus(api.bus);
          },
          cutsceneStage: (args: Record<string, unknown> | null, o?: { instant?: boolean }) => floodNight?.stage(args, o),
        }
      : {}),
    wind,
    // P2B-028: moths at the door lamp by night and dusk; cockroaches on the floor by the kitchen door, the crates and the
    // meters (in a flood they keep to the dry stoop and the west landing).
    creatures: {
      moths: day ? [] : [{ id: 'alley_door_moths', at: [KITCHEN_DOOR_X, 2.41, BA.zN + 0.42], radius: 0.32, count: 8, size: 0.045, lit: 0xffd2a0, min: [KITCHEN_DOOR_X - 0.6, 1.85, BA.zN + 0.08], max: [KITCHEN_DOOR_X + 0.6, 2.42, BA.zN + 0.95] }],
      roaches: flood
        ? [
            { id: 'alley_stoop', y: KITCHEN_DOOR.stoop.top, min: [KITCHEN_DOOR.stoop.x0, BA.zN], max: [KITCHEN_DOOR.stoop.x1, KITCHEN_DOOR.stoop.z1], count: 3, homes: [[KITCHEN_DOOR.stoop.x0 + 0.12, BA.zN + 0.3], [KITCHEN_DOOR.stoop.x1 - 0.12, BA.zN + 0.3]] },
            { id: 'alley_landing', y: WEST_LANDING.top, min: [WEST_LANDING.x0, BA.zN], max: [WEST_LANDING.x1, BA.zS], count: 3, homes: [[0.25, BA.zN + 0.2], [1.05, BA.zS - 0.2], [0.25, BA.zS - 0.25]] },
          ]
        : [{ id: 'alley_floor', y: 0, min: [2.6, BA.zN], max: [9.4, BA.zS], count: 6, homes: [[3.0, BA.zN + 0.15], [KITCHEN_DOOR.stoop.x0 - 0.12, -1.25], [KITCHEN_DOOR.stoop.x1 + 0.15, -1.3], [CRATES.x0 - 0.1, CRATES.z0 - 0.08], [METER_BOX.x0 - 0.1, 1.3], [8.3, BA.zS - 0.12]] }],
    },
    // The wet alley reflects its sodium lamps; the street neon env washed the walls teal.
    env: 'lantern',
    shadow: { center: new THREE.Vector3(5, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    debugCommand: (cmd, args) => {
      if (cmd === 'hideSpots') return BACK_ALLEY_HIDE_SPOTS;
      // The small things (butts, caps, coins, cans, clutter) with their positions: the views check some lie within 2 m.
      if (cmd === 'backAlleySmall') return place.filter((p) => smallIds.has(p.id) || propKit.def(p.id).family === 'small').map((p) => [p.id, ...p.pos]);
      if (cmd === 'backAlleySigns') return signList.map((s) => ({ id: s.id, lines: s.spec.lines, pos: s.pos, built: hasDom }));
      // P4-026: what the era put in or left out (the flashback views and the alley tests quote it).
      if (cmd === 'eraInfo') {
        const has = (id: string): boolean => place.some((p) => p.id === id);
        return {
          era: variant.era,
          junctionBox: has('ba_junction_box'),
          denkiVent: has('open_vent_broken') || lightNames.includes('vent_teal'),
          ventCover: has('ba_vent_louvre'),
          kittenBasket: has('kit_kitten_basket'),
          bins: place.filter((p) => p.id === 'trash_bin' || p.id === 'ba_bin_galv').map((p) => p.id),
          hooks: hooks.length,
          zipLines: zipLines.length,
          signs: signList.map((s) => s.id),
          anchors: Object.keys(BACK_ALLEY_PAST_ANCHORS).filter((k) => k in anchors),
        };
      }
      // P3-029: the M16 van's pass now (its heading, the pass, the stealth beam's candela and direction).
      if (cmd === 'pestVan') return van ? van.info() : null;
      // P4-033: M28's flood scene staging (the van, the kitten, the basket's lift).
      // P7-213: `{stage: {van: 'park'}}` stages it at once for a still (null resets it).
      if (cmd === 'floodNight') {
        const st = (args as { stage?: Record<string, unknown> | null } | undefined)?.stage;
        if (st !== undefined) floodNight?.stage(st, { instant: true });
        return floodNight ? floodNight.info() : null;
      }
      if (cmd !== 'backAlleyInfo') return undefined;
      return {
        time: variant.time,
        weather: variant.weather,
        era: variant.era,
        flood,
        placed: place.length,
        batchMeshes: built.stats.meshes,
        lights: [...lightNames],
        signs: signs.length,
        routes: ROUTES,
        m16,
        hooks: hooks.map((h) => h.id),
        zipLines: zipLines.map((z) => z.id),
      };
    },
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const m of baitBoxes) disposeBaitBox(m);
      for (const g of geos) g.dispose();
      for (const t of textures) t.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

export const backAlley: RegionModule = {
  id: 'back_alley',
  build: (ctx, variant) => build(ctx, variant),
  // P7-272: M28's flood staging (past night) builds young Shiro: his body meshed on the main thread was a 0.45 s frame in
  // the cutscene's look ahead (M28_flood s1). A background build has the worker mesh it first.
  shapesAhead: (variant) => (variant.era === 'past' && variant.time === 'night' ? catShapeAhead(KIT_SHIRO_LOOK) : Promise.resolve()),
};
