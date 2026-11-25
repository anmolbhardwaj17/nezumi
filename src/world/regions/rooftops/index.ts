import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { assets } from '../../../assets/registry';
import { glowMaterial } from '../../prefabs/vertexPainter';
import { buildSkyline, skyTime } from './skyline';
import { glowAtlas, skylineMaterial, windowAtlas } from './skylineTextures';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Launcher } from '../../../systems/launcher';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { flipped, PartBuilder, type V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import { wallSconce } from '../../prefabs/lamp';
import { spoonLauncherAt } from '../../prefabs/spoonLauncher';
import { acUnit as alleyAcUnit } from '../back_alley/props';
import { ensureSignageFonts } from '../../signage/draw';
import { lightMotionFor } from '../../../render/lightMotion';
import { softenMap } from '../../../render/mapSoften';
import { useDetail } from '../../../render/detailTex';
import { detailOn } from '../../../render/textureQuality';
import { WindGeometry, WindSet } from '../../../render/wind';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import type { BakeLookTweak } from '../../../render/bake';
import type { GlareSource } from '../../../render/glare';
import type { LightVolume } from '../../../render/volumes';
import type { DripEmitter } from '../../../render/drips';
import { createPuddleSet } from '../../../render/puddle';
import type { SteamEmitter } from '../../prefabs/steam';
import type { FoleySpot } from '../../../audio/foley';
import type { CreatureSpec } from '../../creatures/creatureSet';
import { splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import { addSheet, sheetMaterial, type SheetSpec } from './sheets';
import { dressFace, FacadeMats, fhash, type FaceSpec, type FacadeOut, type FacadeStyle } from './facades';
import { buildEast, EAST_LIGHTS, LIT_WINDOWS, WINDOW_SPOT } from './east';
import { rooftopsCatNav } from './catNav';
import { dressRooftops } from './dressing';
import { BOARD, canyonLanes, CANYON, CATWALK, CROSS_BREAK, EAST_BALANCE, EAST_POLES, EAST_ROUTES, MORI_BLD, MORI_WIN, NEON, ROOFTOPS_ALL_ANCHORS } from './eastLayout';
import {
  AC_STEP,
  BASKET,
  BLOCKS,
  CABLE,
  CANOPY,
  CRATE,
  DISH,
  dishFrame,
  dishPoint,
  GAP_BC,
  GAP_CD,
  GUTTER_ANGLE,
  GUTTER_LEN,
  GUTTER_C,
  GUTTER_SLIDE,
  HALF_PI,
  HUT,
  JUNCTION_BOX,
  JUNCTION_CRATE,
  LADDER,
  LINE,
  LINE_TOP,
  MACHINE,
  MAST,
  PARAPET,
  PARAPET_BREAK,
  PARAPET_H,
  PIPE,
  PUMP_BOX,
  RISER,
  ROOF_A,
  ROOF_B,
  ROOF_C,
  ROOF_D,
  ROOFTOPS_BALANCE,
  ROOFTOPS_GUSTS,
  ROOFTOPS_POLES,
  ROOFTOPS_SLIDES,
  ROUTES,
  SHED,
  SHED_ROOM,
  SHEET_LINES,
  SPOON,
  STAIR,
  stairCol,
  STAND,
  STREET_Y,
  TANK,
  type Roof,
  ROOFTOPS_PUDDLES,
  ROOF_GARDEN,
} from './layout';

/**
 * The rooftops (regions.json "rooftops", P4-018): part 1, the west block. Numbers and routes in `layout.ts`.
 * Geometry, routes, systems and readable placeholder light (day clear, night fog); the look and sound pass follows.
 *
 * Systems: two balance lines on route A (the laundry line, the lagged parapet pipe) and the cable bridge both routes
 * cross, route B's slide (the fallen gutter, P2-064), the spoon launcher onto the tank stand (P2-064, drawn by the
 * runtime), the tank's riser pipe (a pole), a gust zone along the street canyon under the cable bridge (P4-005), two
 * crows circling the open roofs by day (roosting on the parapets at night) and Karasu perched on his broken dish
 * (P4-006). Cover from the crows: the laundry canopy, the shed's eave, under the AC units, under the tank stand. Every
 * street is 7.6 m under roof A: a fall off an edge knocks the rat out (restart at the ladder top).
 *
 * Light: by day the overcast sky; at night (fog) the hut's door lamp, a small lamp by the ladder, a bulb under the laundry
 * canopy, the machine room's door lamp and the sodium lamp over the tank stand, a work lamp on the machine room roof, a
 * floodlight on the antenna mast; the neighbours' windows and the mast's red light are emissive.
 */
const ID = 'rooftops';

/**
 * The look numbers (render only, P4-020 look and sound pass for day clear (M22) and dusk clear (M27); P4-021 night fog (M23's
 * end) and night heavy rain (M30)). `exposureBoost` lifts dusk and night only (day has its own `times.day` layer);
 * `aoScale` on the preset's AO; `bake` the vertex bake's look per time (night: one bake for fog and rain, traced clear).
 */
export const ROOFTOPS_LOOK = {
  exposureBoost: 1.55,
  aoScale: 1.4,
  look: {
    fogColor: 0x1c2230,
    fillReach: 2.6,
    times: {
      // Day: the overcast sky's haze thinned (the far blocks kept their colour and their window rows at 30 to 50 m), a
      // touch less exposure on the pale roofs, a soft vignette.
      // P7-275: the high overcast sun a little lower and from the south east (the routes look north and west), so the
      // hut, the crates and the units throw soft shadows away from the camera and the faces it sees read lit; a darker
      // bounce under the downward and side faces gives the boxes some shape (the gem reads neither).
      day: { fogScale: 0.42, exposureScale: 0.94, vignette: 0.3, keyElevationDeg: 50, keyAzimuthDeg: 150, hemiGround: 0x585c62 },
      // Dusk: a warm violet haze over the city, the low sun from the west over the arcade's roofs (render only).
      dusk: { fogColor: 0x2c2a3c, fogScale: 0.55, keyAzimuthDeg: -70, keyElevationDeg: 14 },
    },
    weathers: {
      // Night fog (M23's end): the city's glow thick in the air, the far blocks gone in it, but the roof the rat stands on
      // must read (lightcheck).
      // P7-275: thinned 0.5 to 0.3 so the far blocks and their lit windows read through it (it erased the city).
      fog: { fogColor: 0x363c4a, fogScale: 0.3 },
      // Night heavy rain (M30): a cold wet haze, the far blocks dim behind the rain.
      // P7-292: a cool follow fill (the probes tint it toward the local light, so under the neon it lands near neutral and
      // Haru's brown reads brown, not pink).
      heavy_rain: { fogColor: 0x1a2230, fogScale: 0.9, fillColor: 0xe6eaf2 },
    },
  } satisfies RegionLook,
  bake: {
    day: { aoPow: 1.6 },
    dusk: { bounceGain: 45, bouncePow: 1.8, aoPow: 2.0 },
    night: { bounceGain: 45, bouncePow: 1.8, aoPow: 2.0 },
  } as Partial<Record<string, BakeLookTweak>>,
  /** The gem's sky shade (`BuiltRegion.skyShade`, a stealth number set with the cover, P4-020). */
  skyShade: { floor: 0.15, reach: 4, through: ['catwalk_rail', 'catwalk_toe', 'catwalk_end', 'ladder_rail', 'canopy_post', 'line_post', 'maze_post', 'board_post', 'mast_leg', 'pipe_stanchion', 'stand_leg', 'maze_tank_leg'] },
  tar: 0xf0ece4,
  /** P7-177: the tar's day colour lift (linear; the texture's mean is near black). */
  tarDayLift: 2.4,
  /**
   * P7-275: by day the tar's white stones (its spread 56% of its mean, lifted 2.4x) read as a loud salt and pepper over half
   * of every frame. `softenMap` keeps 30% of the map's variation round its mean (`mean`, linear luminance of
   * tex_roof_tar_gravel); `factor` is the softened map's own mean (measured on the image), so the day colour keeps the old
   * mean albedo. The near detail (its own map again, materials.json) drops to `detail` with it. Night keeps the map as is.
   */
  tarSoft: { mean: 0.0499, strength: 0.3, factor: 0.917, detail: 0.2 },
  /**
   * P7-276: roof B's (and roof D's) oily concrete by day the same way (its floor noise was twice the calmed tar's): the map
   * kept at 30% round its mean (linear luminance of tex_concrete_oily, measured once), the colour carrying the mean albedo.
   */
  coatSoft: { mean: 0.1456, strength: 0.3, factor: 0.985, detail: 0.2 },
  /** Roof B's skin: pale coated concrete (a crow's dive shadow reads on it). */
  coat: 0xe8e4dc,
  // P7-177: the colours seen (`FacadeMats` works the tint out): pale warm concrete parapets under a paler coping, the
  // hut's and the machine room's walls the same, the blocks' own walls a shade darker.
  parapet: 0xaaa69e,
  coping: 0xc2beb5,
  wallFar: 0xa09c94,
  /** P7-177: the near walls' colour at night (linear factor). */
  nightWall: 0.55,
  kawara: 0xc8ccd0,
} as const;

/**
 * P4-020 glare (render only): the wall lamps (a small bright bulb under a shade, seen all round) and the bare bulbs under the
 * canopy. Dusk and night only (they follow their lights, off by day).
 */
export const ROOFTOPS_GLARE = {
  sconce: { kind: 'point', strength: 0.42, clear: 0.3, size: 0.04, near: 3.0 },
  bulb: { kind: 'point', strength: 0.34, clear: 0.25, size: 0.035, near: 2.4 },
  // P4-021: the neon sign's face (a big pink source facing south, fainter from the side).
  neon: { kind: 'point', strength: 0.5, axis: [0, 0, -1], spread: [0.5, -0.2], side: 0.35, clear: 0.6, size: 0.4, near: 4.0 },
} as const satisfies Record<string, Omit<GlareSource, 'id' | 'at' | 'color'>>;

/**
 * P4-021 light shafts at night in fog (render only, `src/render/volumes.ts`): every lamp throws a cone of lit haze, the neon's
 * face a box of pink haze out over the catwalk's bay. None in the rain: in heavy rain they cost about 0.85 ms on High at the
 * east view, over the 10.5 ms budget with the SSR, and the rain has its own layers. Strength is display light per metre of
 * full density, by weather.
 */
export const ROOFTOPS_VOLUME_STRENGTH = { fog: 1 } as const;
export const ROOFTOPS_VOLUMES = {
  sconce: { shape: 'cone', length: 2.3, radius: [0.07, 0.95], strength: 0.75, fade: [0.04, 0.12], noise: { scale: 1.6, scroll: [0.04, -0.02, 0.03], amount: 0.5 }, moteBand: [0.3, 0.95], motes: 1 },
  bulb: { shape: 'cone', length: 1.6, radius: [0.06, 1.0], strength: 0.6, fade: [0.03, 0.12], noise: { scale: 1.8, scroll: [0.04, -0.02, 0.02], amount: 0.5 }, motes: 1 },
  flood: { shape: 'cone', length: 4.2, radius: [0.12, 1.6], strength: 0.36, fade: [0.04, 0.3], noise: { scale: 1.2, scroll: [0.06, -0.02, 0.03], amount: 0.55 }, motes: 0.6 },
  neon: { shape: 'box', length: 1.6, half: [1.0, 1.05], strength: 0.42, fade: [0.02, 0.35], noise: { scale: 1.4, scroll: [0.05, -0.03, 0.02], amount: 0.55 }, motes: 0.5 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>>;


/** The sodium lamp's x on the machine room's south wall (P4-020: clear of the FRP tank, which it burned white at 0.55 m). */
const SODIUM_X = 12.55;

/** P4-020 small things with a sound or a plume: the loose tin sheet on roof C, roof B's cast iron drain, the kitchen vent on roof C. */
export const ROOFTOPS_TIN = { x: 20.35, z: 4.6, w: 0.92, d: 0.62, yaw: 0.3 } as const;
export const ROOFTOPS_DRAIN = { x: 11.6, z: 1.05 } as const;
export const ROOFTOPS_VENT = { x: 22.55, z: 6.1, r: 0.11, top: 0.62 } as const;

/** P4-020: dry leaves blown up onto the roofs, along the parapets' feet and in the corners: [x, y, z, yaw]. */
export const ROOFTOPS_LEAVES: ReadonlyArray<readonly [number, number, number, number]> = [
  // Roof A: the south west corner, the west parapet, the ladder's corner, the canopy's north side.
  [0.36, 0, 1.2, 0.4], [0.42, 0, 2.1, 1.9], [0.32, 0, 0.36, 2.7], [8.6, 0, 0.36, 0.9], [7.95, 0, 0.42, 2.2], [0.42, 0, 12.9, 1.3], [1.3, 0, 13.62, 0.2], [2.2, 0, 13.6, 2.9],
  // Roof B: along the south parapet and the east side.
  [9.32, -1.4, 0.36, 0.6], [11.4, -1.4, 0.32, 2.0], [15.2, -1.4, 2.2, 1.4], [15.24, -1.4, 4.4, 0.3], [9.28, -1.4, 6.8, 2.5],
  // Roof C: the corners.
  [18.85, 0, 0.4, 1.0], [19.4, 0, 0.32, 2.4], [23.15, 0, 6.9, 0.7], [18.9, 0, 13.62, 1.8],
  // Roof D: the west parapet by the board, round the maze, the north coping's foot.
  [26.86, 0, 4.0, 0.2], [27.0, 0, 4.55, 1.6], [36.62, 0, 9.0, 2.1], [30.0, 0, 13.62, 0.5], [33.6, 0, 13.6, 2.8], [28.2, 0, 7.4, 1.2],
];

/**
 * Dusk and night lights (cd, m; off by day). P4-020 (set with the gem, TECH "New region checklist" step 1): the lamps over
 * the stealth lanes are strong enough that a rat in their pool reads over 0.35 at dusk (practicals at 0.7), scenario
 * rooftops_look; from here on only their colours change.
 */
const LIGHTS = {
  hut: { color: 0xffc98e, cd: 16, dist: 8 },
  ladder: { color: 0xffc080, cd: 5, dist: 4.5 },
  canopy: { color: 0xffd8a0, cd: 14, dist: 5.5 },
  machineDoor: { color: 0xd8e4ff, cd: 18, dist: 7 },
  sodium: { color: 0xffb060, cd: 15, dist: 8 },
  work: { color: 0xffd0a0, cd: 7, dist: 4.5 },
  mast: { color: 0xffc888, cd: 14, dist: 8 },
} as const;

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const night = variant.time === 'night' || variant.time === 'dusk';
  const hasDom = typeof document !== 'undefined';
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  // Three part builders, each with its own floor at local y 0 (`PartBuilder.build` darkens what sits near y 0 as a contact
  // shadow): roof A, C and D (world y 0), roof B (world y -1.4), the streets (world y -7.6).
  const pb = new PartBuilder();
  const pbB = new PartBuilder();
  const pbS = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const statics: THREE.Mesh[] = [];
  const LK = ROOFTOPS_LOOK;
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;

  // ---- Materials (textures shared with the registry: tar, soot concrete, kawara, the tank, laundry, corrugated sheet).
  // Wet only in the rain (night fog's damp would mirror the city's neon environment in blotches across the tar).
  const rainy = variant.weather === 'rain' || variant.weather === 'heavy_rain' || variant.weather === 'storm';
  const tarA = kit.surface({ texture: 'tex_roof_tar_gravel', tint: LK.tar, wet: rainy });
  // P7-177: by day the black tar is lifted toward the pale, sun bleached tar the style asks for (night keeps it black).
  if (variant.time === 'day') {
    // P7-275: the map softened round its mean (no texture memory): the colour now carries the albedo the map's mean gave.
    const S = LK.tarSoft;
    softenMap(tarA, { mean: S.mean, strength: S.strength });
    tarA.color.multiplyScalar((LK.tarDayLift * S.mean) / S.factor);
    const det = tarA.userData['detail'] as { detailStrength?: { value: number } } | undefined;
    if (det?.detailStrength) det.detailStrength.value = S.detail;
  }
  const coatB = kit.surface({ texture: 'tex_concrete_oily', tint: LK.coat, wet: rainy });
  if (variant.time === 'day') {
    const S = LK.coatSoft;
    softenMap(coatB, { mean: S.mean, strength: S.strength });
    coatB.color.multiplyScalar(S.mean / S.factor);
    const det = coatB.userData['detail'] as { detailStrength?: { value: number } } | undefined;
    if (det?.detailStrength) det.detailStrength.value = S.detail;
  }
  // P7-177: the walls by day read as dark speckled granite slabs (the oily concrete): the parapets, the hut and the machine
  // room take pale weather stained concrete, the copings a paler cap, the roof blocks and the neighbours painted render or
  // small tiles in their own colours (`facades.ts`; colour maps only, decoded small: the roofs' GPU memory is nearly spent).
  const facadeMats = new FacadeMats();
  disposers.push(() => facadeMats.dispose());
  // All decoded at 512 px with no normal map (P7-177: at 1024 the roofs went over 256 MB at Medium DPR 2).
  // Until the stained concrete is delivered the near walls take the smooth facility concrete lifted pale (the oily
  // concrete lifted pale read as terrazzo at rat height, its placeholder as blurred camouflage).
  const nearWall = { texture: 'tex_concrete_facility_floor' as const, tile: 1.4 };
  // The painted render's stand in: the plain beige station wall, tinted per block.
  const plainRender = { texture: 'tex_wall_station_beige' as const, tile: 1.2 };
  const parapetMat = facadeMats.make('tex_concrete_stained_day', LK.parapet, 512, { fallback: nearWall });
  const copingMat = facadeMats.make('tex_concrete_stained_day', LK.coping, 512, { fallback: nearWall });
  const wallMat = facadeMats.make('tex_concrete_stained_day', LK.wallFar, 512, { fallback: nearWall });
  // At night the pale concrete would glow under the lamps and the city's glow: the walls keep their night weight.
  if (variant.time === 'night') for (const m of [parapetMat, copingMat, wallMat]) m.color.multiplyScalar(LK.nightWall);
  const kawaraMat = kit.surface({ texture: 'tex_roof_tile_kawara', tint: LK.kawara, wet: false });
  // The FRP panel tank: pale blue grey moulded panels (plain: the steel tank texture read as a dark riveted wall).
  const tankMat = kit.surface({ color: 0xc4d2d6, roughness: 0.62, metalness: 0 });
  const crateMat = kit.surface({ texture: 'tex_plastic_crate', tint: 0xffffff, wet: false });
  // Sheets and towels: plain cotton colours (the laundry texture read as hessian at rat height). P4-020: every sheet of both
  // blocks is a piece of one wind mesh (`sheets.ts`) that sways in the region's wind and snaps in a gust.
  const SHEET = { white: 0xf2eee6, blue: 0xdfe8ee, towel: 0x9cc0dc, towel2: 0xe6a898 } as const;
  const wind = new WindSet(ID, variant.weather);
  const laundry = new WindGeometry();
  const sheet = (spec: SheetSpec): V3 => addSheet(laundry, spec);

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
  /** A part box in world coordinates on the right builder (by its floor: roof B's or the street's). */
  type Lvl = 'a' | 'b' | 's';
  const PB: Record<Lvl, { b: PartBuilder; y: number }> = { a: { b: pb, y: 0 }, b: { b: pbB, y: ROOF_B.y }, s: { b: pbS, y: STREET_Y } };
  const pbox = (lv: Lvl, mat: PropMatId, color: number, min: V3, max: V3): void => {
    const { b, y } = PB[lv];
    b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2 - y, (min[2] + max[2]) / 2] });
  };
  /** A part cylinder between two world points. */
  const pcyl = (lv: Lvl, mat: PropMatId, color: number, a: V3, c: V3, r: number, seg = 8): void => {
    const { b, y } = PB[lv];
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    b.cyl(mat, color, r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - y, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };
  const psph = (lv: Lvl, mat: PropMatId, color: number, at: V3, r: number, seg = 10): void => {
    const { b, y } = PB[lv];
    b.sphere(mat, color, r, { at: [at[0], at[1] - y, at[2]] }, seg);
  };
  // Lights (night: on; day: off).
  const point = (pos: V3, l: { color: number; cd: number; dist: number }, name: string): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    p.name = name;
    root.add(p);
    practicals.push({ light: p, lightBase: l.cd, minOn: 0 });
    return p;
  };
  const sconce = (pos: V3, yaw: number, l: { color: number; cd: number; dist: number }, spot?: { target: V3; angle: number; penumbra: number }): THREE.Light | null => {
    const s = wallSconce(kit, { pos, yaw, color: l.color, intensity: l.cd, distance: l.dist, minOn: 0, ...(spot ? { spot: { target: [...spot.target], angle: spot.angle, penumbra: spot.penumbra } } : {}) });
    root.add(s.group);
    geosOwn.push(...s.geos);
    practicals.push(...s.practicals);
    return s.practicals[0]?.light ?? null;
  };

  // ---- The buildings: one block a roof down to the street (the facades seen across the gaps), the roof slabs on top.
  const STREET = { x0: -6, x1: 52, z0: -8, z1: 22 };
  // P7-177: the faces' dressing (`facades.ts`) goes on the street level builder: render only (no collider, no bake target,
  // no shadow), so routes, cover and the gem are what they were. Weather stains on the faces join the decal batch.
  const facadeDecals: DecalPlacement[] = [];
  const fOut: FacadeOut = {
    box: (mat, color, min, max) => pbox('s', mat, color, min, max),
    cyl: (mat, color, a, b, r, seg) => pcyl('s', mat, color, a, b, r, seg),
    decals: facadeDecals,
  };
  let facadePieces = 0;
  const facade = (f: FaceSpec, st: FacadeStyle): void => {
    facadePieces += dressFace(fOut, f, st, night, LIT_WINDOWS);
  };
  // The roof blocks' own walls (bake targets, very coarse): roof A's warm cream render (roof B's west wall at rat height),
  // roof C's brown tiles, roof B's and D's stained concrete.
  const blockA = facadeMats.make('tex_wall_render_painted_day', 0xd0c4ae, 512, { fallback: plainRender });
  const blockC = facadeMats.make('tex_wall_tile_day', 0x9c8270);
  const roofBlock = (r: Roof, tag: string, top: THREE.Material, wall: THREE.Material): void => {
    // The facade mass.
    tbox([r.x0, STREET_Y, r.z0], [r.x1, r.y - 0.06, r.z1], wall, `${tag}_mass`, 'concrete');
    // The roof's tar skin (the floor collider).
    tbox([r.x0, r.y - 0.06, r.z0], [r.x1, r.y, r.z1], top, `${tag}_roof`, 'concrete');
    // A band of floor lines on the facades every 2.8 m (the storeys), a darker plinth at the street.
    for (let y = r.y - 2.6; y > STREET_Y + 0.5; y -= 2.8) {
      for (const [a, b] of [
        [[r.x0 - 0.03, y, r.z0 - 0.03], [r.x1 + 0.03, y + 0.12, r.z0]],
        [[r.x0 - 0.03, y, r.z1], [r.x1 + 0.03, y + 0.12, r.z1 + 0.03]],
        [[r.x1, y, r.z0], [r.x1 + 0.03, y + 0.12, r.z1]],
        [[r.x0 - 0.03, y, r.z0], [r.x0, y + 0.12, r.z1]],
      ] as Array<[V3, V3]>)
        pbox('s', 'paint', 0xbab6ae, a, b);
    }
  };
  roofBlock(ROOF_A, 'roof_a', tarA, blockA);
  roofBlock(ROOF_B, 'roof_b', coatB, wallMat);
  roofBlock(ROOF_C, 'roof_c', tarA, blockC);
  roofBlock(ROOF_D, 'roof_d', coatB, wallMat);
  // P7-177: the faces over the two street gaps (seen from the cable bridge and the crossing): the backs of flats, small
  // things only (nothing stands out over 0.35 m), clear round the cable's line and the crossing board.
  const clearBC = [[CABLE.z - 1.3, CABLE.z + 1.3]] as const;
  const clearCD = [[CROSS_BREAK.z0 - 0.7, CROSS_BREAK.z1 + 0.7]] as const;
  facade({ axis: 'x', at: ROOF_B.x1, out: 1, from: ROOF_B.z0 + 0.1, to: ROOF_B.z1 - 0.1, y0: STREET_Y, y1: ROOF_B.y }, { kind: 'backs', seed: 11, maxOut: 0.35, clear: clearBC, frame: 0xd8d8d2 });
  facade({ axis: 'x', at: ROOF_C.x0, out: -1, from: ROOF_C.z0 + 0.1, to: ROOF_C.z1 - 0.1, y0: STREET_Y, y1: ROOF_C.y }, { kind: 'backs', seed: 12, maxOut: 0.35, clear: clearBC, frame: 0x5c4e42 });
  facade({ axis: 'x', at: ROOF_C.x1, out: 1, from: ROOF_C.z0 + 0.1, to: ROOF_C.z1 - 0.1, y0: STREET_Y, y1: ROOF_C.y }, { kind: 'backs', seed: 13, maxOut: 0.35, clear: clearCD });
  facade({ axis: 'x', at: ROOF_D.x0, out: -1, from: ROOF_D.z0 + 0.1, to: ROOF_D.z1 - 0.1, y0: STREET_Y, y1: ROOF_D.y }, { kind: 'backs', seed: 14, maxOut: 0.35, clear: clearCD, frame: 0xd8d8d2 });
  // Roof B's west wall (roof A's block standing 1.4 m over it): a downpipe from roof A's gutter, a stain under it.
  pcyl('b', 'paint', 0x9a9c98, [ROOF_A.x1 + 0.06, ROOF_B.y, 12.9], [ROOF_A.x1 + 0.06, -0.05, 12.9], 0.04, 8);
  pbox('b', 'paint', 0x8a8c88, [ROOF_A.x1, ROOF_B.y, 12.8], [ROOF_A.x1 + 0.16, ROOF_B.y + 0.05, 13.0]);
  facadeDecals.push({ id: 'decal_wall_water_stain', pos: [ROOF_A.x1 + 0.004, -0.75, 12.55], yaw: HALF_PI, scale: 0.7, orient: 'wall', tint: 0x9a9286, opacity: 0.4 });
  // The street and the alley floor 7.6 m down (one slab: a fall lands here, over 6 m: knocked out).
  // P4-020: the street has its own material (the same texture at its floor scale), so its bake can be finer than the walls'
  // (the canyon's shop light pools at dusk).
  const streetMat = kit.surface({ texture: 'tex_concrete_oily', tint: LK.wallFar, wet: false });
  tbox([STREET.x0, STREET_Y - 0.3, STREET.z0], [STREET.x1, STREET_Y, STREET.z1], streetMat, 'street', 'concrete');
  // The neighbours: the arcade's backs south of the alley (lower), a taller block west of roof A, tall blocks north of the
  // north street.
  // P4-019: the block north of the east canyon starts at z 18 behind its own front (the canyon's north face at z 17, with
  // its doorways and windows, is the east block's: `east.ts`); Mori's block stands east of roof D.
  // P7-177: each neighbour in its own wall (cream tiles, peach render, white tiles, pale blue grey render) and dressed by
  // kind: the arcade's backs (units, ducts, small windows), the party wall over roof A, the flats north of the street with
  // their balconies, laundry and futons, the small office block with its stacked sign.
  const farMat = facadeMats.make('tex_concrete_stained_day', 0xa8a49c, 512, { fallback: nearWall });
  const farMats = [
    facadeMats.make('tex_wall_tile_day', 0xcfc5b0),
    facadeMats.make('tex_wall_render_painted_day', 0xd6b49a, 512, { fallback: plainRender }),
    facadeMats.make('tex_wall_tile_day', 0xdcd6c8),
    facadeMats.make('tex_wall_render_painted_day', 0xb4bec4, 512, { fallback: plainRender }),
    farMat,
  ] as const;
  // P4-020: the canyon's north front (east.ts), a bake target (the shop light's spill at dusk); P7-177 in buff tiles.
  const canyonMat = facadeMats.make('tex_wall_tile_day', 0xc4b49a);
  const neighbours: Array<{ min: V3; max: V3; faces: Array<[FaceSpec, FacadeStyle]> }> = [
    { min: [-6, STREET_Y, -8], max: [44, -1.2, -3.2], faces: [[{ axis: 'z', at: -3.2, out: 1, from: -6, to: 44, y0: STREET_Y, y1: -1.2 }, { kind: 'backs', seed: 21, maxOut: 0.4, units: 0.55 }]] },
    {
      min: [-6, STREET_Y, -3.2],
      max: [0, 3.6, 17.6],
      faces: [
        // The party wall over roof A: one storey of small windows over the coping, units on brackets clear of the hut.
        [{ axis: 'x', at: 0, out: 1, from: ROOF_A.z0 + 0.2, to: ROOF_A.z1 - 0.2, y0: PARAPET_H.a, y1: 3.6 }, { kind: 'backs', seed: 22, levels: [0.95], maxOut: 0.34, units: 0.7, unitFloor: PARAPET_H.a + 0.1, clear: [[HUT.z0 - 0.3, HUT.z1 + 0.3]], frame: 0x5c4e42 }],
        [{ axis: 'x', at: 0, out: 1, from: -3.2, to: ROOF_A.z0, y0: STREET_Y, y1: 3.6 }, { kind: 'backs', seed: 23, maxOut: 0.3, bay: 1.6 }],
        [{ axis: 'x', at: 0, out: 1, from: ROOF_A.z1, to: 17.6, y0: STREET_Y, y1: 3.6 }, { kind: 'backs', seed: 24, maxOut: 0.34, bay: 1.7 }],
      ],
    },
    { min: [-6, STREET_Y, 17.6], max: [8.5, 5.4, 22], faces: [[{ axis: 'z', at: 17.6, out: -1, from: -6, to: 8.5, y0: STREET_Y, y1: 5.4 }, { kind: 'flats', seed: 25, frame: 0x5c4e42, bay: 2.4 }]] },
    { min: [8.5, STREET_Y, 17.6], max: [19.5, 3.2, 22], faces: [[{ axis: 'z', at: 17.6, out: -1, from: 8.5, to: 19.5, y0: STREET_Y, y1: 3.2 }, { kind: 'office', seed: 26, sign: true, bay: 1.8 }]] },
    { min: [19.5, STREET_Y, 18.0], max: [44, 7.2, 22], faces: [] },
  ];
  for (const [i, n] of neighbours.entries()) {
    tbox(n.min, n.max, farMats[i] ?? farMat, `neighbour_${i}`, 'concrete');
    for (const [f, st] of n.faces) facade(f, st);
    neighbourRoof(i, n.min, n.max);
  }
  {
    // P7-276: the party wall over roof A read as one flat blurred beige sheet at the start and west views: a cornice under
    // its roof line, the lead flashing where roof A's parapet meets it, damp rising from the flashing and runs under the
    // cornice (render only, the street builder).
    const z0 = -3.2;
    const z1 = 17.6;
    pbox('s', 'paint', 0xcdb9a0, [0, 3.5, z0], [0.055, 3.6, z1]);
    pbox('s', 'paint', 0xa8967e, [0, 3.475, z0], [0.035, 3.5, z1]);
    pbox('s', 'paint', 0x7e807c, [0, PARAPET_H.a - 0.005, ROOF_A.z0 + 0.2], [0.012, PARAPET_H.a + 0.05, ROOF_A.z1 - 0.2]);
    for (const [z, y, roll, sc, op] of [[1.6, 1.32, Math.PI, 0.8, 0.26], [8.7, 1.3, Math.PI, 0.9, 0.24], [12.3, 1.32, Math.PI, 0.7, 0.26], [3.2, 3.05, 0, 0.8, 0.3], [10.4, 3.05, 0, 0.9, 0.28]] as const)
      facadeDecals.push({ id: 'decal_wall_water_stain', pos: [0.004, y, z], yaw: HALF_PI, roll, scale: sc, orient: 'wall', tint: 0x8a7c6c, opacity: op });
    facadePieces += 3;
  }
  // P7-276: near detail on the walls a rat stands against (their own map again at 4.7x, faded by 3.4 m; no texture memory):
  // at 512 px a close wall read as a blurred single tone.
  if (detailOn()) for (const m of [parapetMat, copingMat, wallMat, blockA, farMats[1]]) useDetail(m, { source: 'self', strength: 0.5 });
  /**
   * P7-177: a neighbour's roof as the play roofs see it: its parapet lip, an FRP panel water tank on a steel stand with its
   * ladder, a stair hut with a TV antenna, and by block: potted plants behind a rail along the party wall's roof (over roof
   * A), a drying rack with sheets on the flats north of the street. Street builder: render only.
   */
  function neighbourRoof(i: number, min: V3, max: V3): void {
    const top = max[1];
    const lip = 0xc4beb2;
    pbox('s', 'paint', lip, [min[0], top, min[2]], [max[0], top + 0.9, min[2] + 0.2]);
    pbox('s', 'paint', lip, [min[0], top, max[2] - 0.2], [max[0], top + 0.9, max[2]]);
    if (top <= 3) return;
    // Kept well inside the block's own roof (never over the play roofs).
    const w = max[0] - min[0];
    const d = max[2] - min[2];
    const cz = min[2] + d * 0.5;
    const cx = min[0] + w * (i % 2 ? 0.3 : 0.62);
    frpTank(cx, cz, top, 1.8, 1.6, 1.2, 1.4);
    const hx = min[0] + w * (i % 2 ? 0.7 : 0.25);
    const hw = Math.min(1.2, w * 0.15);
    const hz0 = cz - Math.min(1.1, d * 0.2);
    const hz1 = cz + Math.min(1.0, d * 0.2);
    pbox('s', 'paint', 0xb4aea4, [hx - hw, top, hz0], [hx + hw, top + 2.4, hz1]);
    pbox('s', 'paint', 0x8e8a82, [hx - hw - 0.05, top + 2.4, hz0 - 0.05], [hx + hw + 0.05, top + 2.5, hz1 + 0.05]);
    pbox('s', 'enamel', 0x7a8a84, [hx - 0.4, top, hz0 - 0.03], [hx + 0.4, top + 2.0, hz0]);
    yagi(hx + hw * 0.5, (hz0 + hz1) / 2, top + 2.5, 2.1 + 0.4 * (i % 2));
    if (i === 1) {
      // The party wall's roof garden: a white rail along its east edge, pots behind it (shrubs, a small maple, herbs).
      for (let z = 0.4; z < ROOF_A.z1; z += 1.5) pbox('s', 'paint', 0xd6d6ce, [-0.09, top, z - 0.02], [-0.05, top + 1.1, z + 0.02]);
      for (const y of [top + 0.55, top + 1.08]) pbox('s', 'paint', 0xd6d6ce, [-0.09, y, 0.4], [-0.05, y + 0.03, ROOF_A.z1 - 0.6]);
      let k = 0;
      for (let z = 0.9; z < ROOF_A.z1 - 0.8; z += 0.55 + 0.5 * fhash(7, z)) {
        k++;
        if (fhash(8, z) < 0.25) continue;
        const r = 0.12 + 0.08 * fhash(9, z);
        const x = -0.45 - 0.2 * fhash(10, z);
        const ph = 0.22 + 0.15 * fhash(11, z);
        pcyl('s', 'paint', k % 3 === 0 ? 0x6a6e70 : 0xa8603e, [x, top, z], [x, top + ph, z], r, 8);
        const green = [0x5e7a4c, 0x6e8a52, 0x4e6a42, 0x7a9058][k % 4] as number;
        psph('s', 'paint', green, [x, top + ph + r * 1.2, z], r * (1.6 + 1.2 * fhash(12, z)), 6);
        if (fhash(13, z) < 0.3) psph('s', 'paint', green, [x + 0.08, top + ph + r * 2.4, z - 0.06], r * 1.3, 6);
      }
    }
    if (i === 2 && !night) {
      // A drying rack on the flats' roof: two T stands and two poles, sheets and towels on them.
      const rz = min[2] + 1.6;
      for (const x of [-3.4, -0.6]) {
        pcyl('s', 'metal', 0xb8bcbc, [x, top, rz], [x, top + 1.8, rz], 0.025, 6);
        pcyl('s', 'metal', 0xb8bcbc, [x, top + 1.8, rz - 0.35], [x, top + 1.8, rz + 0.35], 0.02, 6);
        pbox('s', 'paint', 0x8a8a84, [x - 0.2, top, rz - 0.2], [x + 0.2, top + 0.12, rz + 0.2]);
      }
      for (const dz of [-0.33, 0.33]) pcyl('s', 'metal', 0xc0c4c4, [-3.4, top + 1.8, rz + dz], [-0.6, top + 1.8, rz + dz], 0.014, 6);
      const cols = [0xf2eee6, 0xdfe8ee, 0x9cc0dc, 0xe6a898, 0xe8d890] as const;
      for (const [x0, x1, h, dz, c] of [[-3.2, -2.2, 1.1, -0.33, 0], [-2.1, -1.5, 0.6, -0.33, 2], [-1.4, -0.8, 0.5, -0.33, 3], [-3.1, -1.9, 1.2, 0.33, 1], [-1.7, -1.0, 0.7, 0.33, 4]] as const)
        pbox('s', 'cloth', cols[c] as number, [x0, top + 1.8 - h, rz + dz - 0.015], [x1, top + 1.79, rz + dz + 0.015]);
    }
  }
  /** An FRP panel water tank on a steel stand: pale moulded panels with their seams, a lid, a ladder and the outlet pipe. */
  function frpTank(cx: number, cz: number, y: number, w: number, d: number, legs: number, h: number): void {
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) pbox('s', 'enamel', 0x6a7276, [cx + dx * (w / 2 - 0.08) - 0.05, y, cz + dz * (d / 2 - 0.08) - 0.05], [cx + dx * (w / 2 - 0.08) + 0.05, y + legs, cz + dz * (d / 2 - 0.08) + 0.05]);
    pbox('s', 'enamel', 0x5a6266, [cx - w / 2, y + legs - 0.1, cz - d / 2], [cx + w / 2, y + legs, cz + d / 2]);
    const t0 = y + legs;
    pbox('s', 'paint', 0xbccacd, [cx - w / 2, t0, cz - d / 2], [cx + w / 2, t0 + h, cz + d / 2]);
    for (let yy = t0 + 0.5; yy < t0 + h - 0.1; yy += 0.5) pbox('s', 'paint', 0xa4b4b8, [cx - w / 2 - 0.015, yy - 0.015, cz - d / 2 - 0.015], [cx + w / 2 + 0.015, yy + 0.015, cz + d / 2 + 0.015]);
    for (let xx = cx - w / 2 + 0.5; xx < cx + w / 2 - 0.1; xx += 0.5) pbox('s', 'paint', 0xa4b4b8, [xx - 0.015, t0, cz - d / 2 - 0.015], [xx + 0.015, t0 + h, cz + d / 2 + 0.015]);
    pcyl('s', 'paint', 0x9aacb2, [cx, t0 + h, cz], [cx, t0 + h + 0.06, cz], 0.3, 12);
    for (const dz of [-0.2, 0.2]) pbox('s', 'metal', 0x9aa0a6, [cx + w / 2 + 0.05, y, cz + dz - 0.015], [cx + w / 2 + 0.08, t0 + h + 0.4, cz + dz + 0.015]);
    for (let yy = y + 0.3; yy < t0 + h + 0.3; yy += 0.3) pbox('s', 'metal', 0x9aa0a6, [cx + w / 2 + 0.05, yy, cz - 0.2], [cx + w / 2 + 0.08, yy + 0.02, cz + 0.2]);
    pcyl('s', 'paint', 0x8a9096, [cx - 0.4, t0, cz], [cx - 0.4, y, cz], 0.05, 8);
  }
  /** A TV antenna: a mast with two booms of elements (a dark line drawing against the white sky). */
  function yagi(x: number, z: number, y: number, h: number, lv: Lvl = 's'): void {
    pcyl(lv, 'metal', 0x8a9096, [x, y, z], [x, y + h, z], 0.022, 6);
    for (const [yb, len, n] of [[y + h - 0.12, 1.5, 9], [y + h - 0.7, 0.9, 6]] as const) {
      pcyl(lv, 'metal', 0x8a9096, [x - len / 2, yb, z], [x + len / 2, yb, z], 0.012, 4);
      for (let k = 0; k < n; k++) {
        const ex = x - len / 2 + 0.08 + (k * (len - 0.16)) / (n - 1);
        const el = 0.62 - (0.3 * k) / n;
        pcyl(lv, 'metal', 0x9aa0a6, [ex, yb, z - el / 2], [ex, yb, z + el / 2], 0.006, 4);
      }
    }
  }

  // ---- Parapets: a body and a coping, per run. `runs` lists [axis, fixed, from, to, side] per roof.
  const parapet = (roof: Roof, h: number, axis: 'x' | 'z', fixed: number, from: number, to: number, tag: string): void => {
    const inward = axis === 'x' ? (fixed <= roof.z0 + 1e-6 ? 1 : -1) : fixed <= roof.x0 + 1e-6 ? 1 : -1;
    parapetAt(roof.y, h, axis, fixed, from, to, tag, inward);
  };
  /** A parapet run on a floor at `y0`: `fixed` is its outer face, its body runs `inward` (+1 or -1) by its thickness. */
  function parapetAt(y0: number, h: number, axis: 'x' | 'z', fixed: number, from: number, to: number, tag: string, inward: 1 | -1): void {
    const t = PARAPET.t;
    const cp = PARAPET.coping;
    const lip = PARAPET.lip;
    if (axis === 'x') {
      // Along x at z = fixed (fixed is the outer face; the body runs inward by t, toward the roof's middle).
      const z0 = Math.min(fixed, fixed + inward * t);
      const z1 = Math.max(fixed, fixed + inward * t);
      tbox([from, y0, z0], [to, y0 + h - cp, z1], parapetMat, `${tag}_body`, 'concrete', true);
      tbox([from - lip, y0 + h - cp, z0 - lip], [to + lip, y0 + h, z1 + lip], copingMat, `${tag}_coping`, 'concrete');
    } else {
      const x0 = Math.min(fixed, fixed + inward * t);
      const x1 = Math.max(fixed, fixed + inward * t);
      tbox([x0, y0, from], [x1, y0 + h - cp, to], parapetMat, `${tag}_body`, 'concrete', true);
      tbox([x0 - lip, y0 + h - cp, from - lip], [x1 + lip, y0 + h, to + lip], copingMat, `${tag}_coping`, 'concrete');
    }
  }
  const t = PARAPET.t;
  // Roof A: the south parapet with the ladder's gap, the west, the north, the east with the broken bit.
  parapet(ROOF_A, PARAPET_H.a, 'x', ROOF_A.z0, ROOF_A.x0, LADDER.x - LADDER.gap / 2, 'a_south_w');
  parapet(ROOF_A, PARAPET_H.a, 'x', ROOF_A.z0, LADDER.x + LADDER.gap / 2, ROOF_A.x1, 'a_south_e');
  parapet(ROOF_A, PARAPET_H.a, 'z', ROOF_A.x0, ROOF_A.z0 + t, ROOF_A.z1 - t, 'a_west');
  parapet(ROOF_A, PARAPET_H.a, 'x', ROOF_A.z1, ROOF_A.x0, ROOF_A.x1, 'a_north');
  parapet(ROOF_A, PARAPET_H.a, 'z', ROOF_A.x1, ROOF_A.z0 + t, PARAPET_BREAK.z0, 'a_east_s');
  parapet(ROOF_A, PARAPET_H.a, 'z', ROOF_A.x1, PARAPET_BREAK.z1, ROOF_A.z1 - t, 'a_east_n');
  {
    // The broken bit: a ragged stump 0.3 m high, chunks of the coping and bricks at its ends, the rest fallen on roof B.
    const x0 = ROOF_A.x1 - t;
    const x1 = ROOF_A.x1;
    tbox([x0, 0, PARAPET_BREAK.z0], [x1, 0.3, PARAPET_BREAK.z1], parapetMat, 'a_east_break', 'concrete');
    for (const [z, dir] of [[PARAPET_BREAK.z0, 1], [PARAPET_BREAK.z1, -1]] as const) {
      // Each broken end: concrete chunks stepping down off the full height (tipped a little, never square), the brick core
      // showing between them, two rusty rebar ends bent out of the break.
      const chunks: Array<[number, number, number, number]> = [
        // [height top, length into the gap, x inset, tilt]
        [PARAPET_H.a - 0.07, 0.07, 0.0, 0.12],
        [0.78, 0.06, 0.012, -0.18],
        [0.6, 0.08, 0.004, 0.22],
        [0.44, 0.06, 0.016, -0.1],
      ];
      let along = 0;
      for (const [k, [top, len, inset, tilt]] of chunks.entries()) {
        const za = dir > 0 ? z + along : z - along - len;
        const h = top - 0.3;
        pb.box('oily', 0xd8d2c8, [t - 2 * inset - 0.01, h, len], { at: [(x0 + x1) / 2 + (k % 2 ? 0.004 : -0.004), 0.3 + h / 2, za + len / 2], rot: [tilt * dir, 0, (k % 2 ? 0.05 : -0.04)] });
        // The brick core between the chunk and the next (darker, set back).
        pbox('a', 'clay', 0x8a5040, [x0 + 0.04, 0.3, dir > 0 ? za + len - 0.01 : za - 0.02], [x1 - 0.04, Math.max(0.33, top - 0.12), dir > 0 ? za + len + 0.02 : za + 0.01]);
        along += len - 0.008;
      }
      for (const [y, dy] of [[0.72, -0.03], [0.86, 0.04]] as const) {
        const za = z + dir * 0.02;
        pcyl('a', 'metal', 0x6a4a3a, [x0 + 0.07, y, za], [x0 + 0.07 + 0.02, y + dy, za + dir * 0.16], 0.004, 5);
      }
    }
    // Rubble on the stump and pieces of the coping lying on it.
    for (const [z, w, h, r] of [[3.75, 0.09, 0.05, 0.4], [3.95, 0.12, 0.04, -0.3], [4.2, 0.07, 0.05, 0.8]] as const) pb.box('oily', 0xc8c0b4, [0.11, h, w], { at: [x0 + 0.1, 0.3 + h / 2, z], rot: [0, r, 0.1] });
    for (const [x, z, s] of [[9.25, 3.4, 0.9], [9.6, 4.8, 1.1], [9.4, 4.6, 0.8], [10.1, 3.7, 1.0]] as const) pbox('b', 'clay', 0x8a5040, [x, ROOF_B.y, z], [x + 0.21 * s, ROOF_B.y + 0.06, z + 0.1 * s]);
  }
  // Roof B: south, the east runs either side of the machine room, the north (behind the shed).
  parapet(ROOF_B, PARAPET_H.b, 'x', ROOF_B.z0, ROOF_B.x0, ROOF_B.x1, 'b_south');
  parapet(ROOF_B, PARAPET_H.b, 'z', ROOF_B.x1, ROOF_B.z0 + t, MACHINE.z0, 'b_east_s');
  parapet(ROOF_B, PARAPET_H.b, 'z', ROOF_B.x1, MACHINE.z1, ROOF_B.z1 - t, 'b_east_n');
  parapet(ROOF_B, PARAPET_H.b, 'x', ROOF_B.z1, ROOF_B.x0, ROOF_B.x1, 'b_north');
  // Roof C: the west (0.9 m, where the cable lands), south, north, the east (1.1 m) broken where the crossing board lies
  // (P4-019; roof D's parapets are the east block's, `east.ts`).
  parapet(ROOF_C, PARAPET_H.cWest, 'z', ROOF_C.x0, ROOF_C.z0 + t, ROOF_C.z1 - t, 'c_west');
  parapet(ROOF_C, PARAPET_H.c, 'x', ROOF_C.z0, ROOF_C.x0, ROOF_C.x1, 'c_south');
  parapet(ROOF_C, PARAPET_H.c, 'x', ROOF_C.z1, ROOF_C.x0, ROOF_C.x1, 'c_north');
  parapet(ROOF_C, PARAPET_H.cEast, 'z', ROOF_C.x1, ROOF_C.z0 + t, CROSS_BREAK.z0, 'c_east_s');
  parapet(ROOF_C, PARAPET_H.cEast, 'z', ROOF_C.x1, CROSS_BREAK.z1, ROOF_C.z1 - t, 'c_east_n');
  // Pigeon spikes along stretches of coping nobody walks (roof A's west, roof C's north).
  function spikes(lv: Lvl, x0: number, z0: number, x1: number, z1: number, y: number): void {
    const n = Math.floor(Math.hypot(x1 - x0, z1 - z0) / 0.12);
    for (let i = 0; i <= n; i++) {
      const u = i / Math.max(1, n);
      const x = x0 + (x1 - x0) * u;
      const z = z0 + (z1 - z0) * u;
      pbox(lv, 'metal', 0x9aa0a6, [x - 0.03, y, z - 0.03], [x + 0.03, y + 0.008, z + 0.03]);
      for (const [dx, dz, lean] of [[0, 0, 0], [0.018, 0.012, 0.35], [-0.018, -0.01, -0.35]] as const) {
        const { b, y: by } = PB[lv];
        b.cyl('metal', 0xb0b6bc, 0.0015, 0.002, 0.09, { at: [x + dx, y + 0.05 - by, z + dz], rot: [lean, 0, lean * 0.6] }, 4);
      }
    }
  }
  spikes('a', ROOF_A.x0 + t / 2, 8.6, ROOF_A.x0 + t / 2, 12.8, PARAPET_H.a);
  spikes('a', 19.6, ROOF_C.z1 - t / 2, 22.6, ROOF_C.z1 - t / 2, PARAPET_H.c);

  await ctx.slice?.();

  // ---- The ladder top: the alley's steel ladder up the south face, its grab rails over the gap in the parapet.
  {
    const lx = LADDER.x;
    const half = LADDER.rails / 2;
    for (const s of [-1, 1]) {
      const x = lx + s * half;
      pcyl('s', 'metal', 0x8a9096, [x, -3.4, -0.18], [x, 0.0, -0.18], 0.016);
      // The grab rail: up over the edge, then bent back down onto the roof.
      // P7-276: galvanised (pale paint: the metal material read as two dark shafts at the start view), a yellow grip sleeve
      // over the top, clamp collars and a stay bolted to the parapet's end on the roof leg.
      pb.tube('paint', 0xb2b6b2, [[x, 0, -0.18], [x, 0.85, -0.16], [x, 1.08, 0.0], [x, 0.98, 0.22], [x, 0.0, 0.32]], 0.016, undefined, 6, 20);
      cylCol([x, 0, 0.28], [x, 0.95, 0.24], 0.018, 'ladder_rail', 'metal');
      pcyl('a', 'plastic', 0xd8ac2a, [x, 1.072, -0.06], [x, 1.072, 0.06], 0.022, 10);
      // The parapet run's end beside this rail and the middle of the stay's plate on its inner face.
      const pe = s < 0 ? LADDER.x - LADDER.gap / 2 : LADDER.x + LADDER.gap / 2;
      const pm = pe + s * 0.025;
      for (const [y, z] of [[0.42, 0.276], [0.8, 0.245]] as const) {
        pcyl('a', 'paint', 0x6e726e, [x, y - 0.02, z + 0.002], [x, y + 0.02, z - 0.002], 0.023, 10);
        pcyl('a', 'paint', 0x8a8e8a, [x, y - 0.026, z + 0.003], [x, y - 0.02, z + 0.002], 0.0205, 10);
        pcyl('a', 'paint', 0x8a8e8a, [x, y + 0.02, z - 0.002], [x, y + 0.026, z - 0.003], 0.0205, 10);
        pbox('a', 'paint', 0x8a8e8a, [Math.min(x, pm) - 0.006, y - 0.012, PARAPET.t], [Math.max(x, pm) + 0.006, y + 0.012, z - 0.012]);
        pbox('a', 'paint', 0x7a7e7a, [pm - 0.025, y - 0.04, PARAPET.t], [pm + 0.025, y + 0.04, PARAPET.t + 0.006]);
      }
      // P7-276 attempt 2: the start view's camera sees only the roof leg's first 0.3 m (it read as a plain grey cylinder): a
      // bolted clamp collar, a band of yellow grip tape, a weld collar and a rust bloom at its foot, a band on the street leg.
      const legZ = (y: number): number => 0.32 - (0.1 * y) / 0.98;
      const ring = (y0: number, y1: number, r: number, c: number): void => pcyl('a', 'paint', c, [x, y0, legZ(y0)], [x, y1, legZ(y1)], r, 10);
      ring(0.0, 0.028, 0.026, 0x5e625e);
      ring(0.028, 0.075, 0.0172, 0x8a7462);
      ring(0.15, 0.185, 0.0215, 0x6e726e);
      ring(0.147, 0.153, 0.0195, 0x8a8e8a);
      ring(0.182, 0.188, 0.0195, 0x8a8e8a);
      pbox('a', 'paint', 0x5a5e5a, [x - 0.006, 0.157, legZ(0.167) - 0.034], [x + 0.006, 0.178, legZ(0.167) - 0.02]);
      ring(0.245, 0.275, 0.0172, 0xd0a428);
      for (const y of [0.3, 0.62]) pcyl('a', 'paint', 0x6e726e, [x, y - 0.018, -0.18 + (0.02 * y) / 0.85], [x, y + 0.018, -0.18 + (0.02 * y) / 0.85], 0.021, 10);
      // Stand off brackets into the wall.
      for (const y of [-3.0, -1.6, -0.3]) pbox('s', 'metal', 0x6a7076, [x - 0.012, y, -0.18], [x + 0.012, y + 0.03, 0.0]);
    }
    for (let y = -3.3; y < -0.05; y += 0.25) pcyl('s', 'metal', 0x9aa0a6, [lx - half, y, -0.18], [lx + half, y, -0.18], 0.011, 6);
    // The rail feet bolted to the roof and a worn patch of tar where everyone steps off.
    for (const s of [-1, 1]) pbox('a', 'paint', 0x7a7e7a, [lx + s * half - 0.03, 0, 0.29], [lx + s * half + 0.03, 0.012, 0.36]);
  }

  // ---- The stairwell hut: concrete box, a steel door on its east face, a lamp over the door, a small hood.
  tbox([HUT.x0, 0, HUT.z0], [HUT.x1, HUT.h, HUT.z1], parapetMat, 'hut', 'concrete', true);
  tbox([HUT.x0 - 0.06, HUT.h, HUT.z0 - 0.06], [HUT.x1 + 0.06, HUT.h + 0.1, HUT.z1 + 0.06], wallMat, 'hut_roof', null, true);
  pbox('a', 'enamel', 0x6a8078, [HUT.x1, 0.02, HUT.door.z0], [HUT.x1 + 0.03, HUT.door.h, HUT.door.z1]);
  pbox('a', 'enamel', 0x3a4a44, [HUT.x1 + 0.03, 0.9, HUT.door.z1 - 0.14], [HUT.x1 + 0.06, 1.02, HUT.door.z1 - 0.1]);
  pbox('a', 'paint', 0xb8b2a8, [HUT.x1, 0, HUT.door.z0 - 0.1], [HUT.x1 + 0.35, 0.12, HUT.door.z1 + 0.1]);
  col([HUT.x1, 0, HUT.door.z0 - 0.1], [HUT.x1 + 0.35, 0.12, HUT.door.z1 + 0.1], 'hut_step');
  // The hood over the door (a crow cover pocket on the step).
  pbox('a', 'enamel', 0x8a948e, [HUT.x1, HUT.door.h + 0.08, HUT.door.z0 - 0.2], [HUT.x1 + 0.5, HUT.door.h + 0.12, HUT.door.z1 + 0.2]);

  // ---- Route B's step: two cinder blocks, the AC unit on its rails against the parapet (its fan grille faces west).
  {
    const B = BLOCKS;
    tbox([B.x0, 0, B.z0], [B.x1, B.top, B.z1], wallMat, 'cinder_blocks', 'concrete');
    pbox('a', 'paint', 0x6a6660, [B.x0 + 0.03, B.top / 2 - 0.004, B.z0 - 0.002], [B.x1 - 0.03, B.top / 2 + 0.004, B.z0]);
    for (const [x, z] of [[B.x0 + 0.1, B.z0 + 0.1], [B.x1 - 0.1, B.z1 - 0.1]] as const) pbox('a', 'paint', 0x3a3834, [x - 0.04, B.top - 0.002, z - 0.03], [x + 0.04, B.top + 0.001, z + 0.03]);
    const A = AC_STEP;
    for (const z of [A.z0 + 0.06, A.z1 - 0.06]) {
      pbox('a', 'enamel', 0x6a625a, [A.x0 - 0.04, 0, z - 0.03], [A.x1, A.rails, z + 0.03]);
      col([A.x0 - 0.04, 0, z - 0.03], [A.x1, A.rails, z + 0.03], 'ac_rail', 'metal');
    }
    // P7-245 (P7-234 audit row 15): the back alley's AC build (fan behind its wire grille, service panel, coil guard on
    // the south side, drain hose) on the rails, its back on the parapet, the fan toward the roof (west). The collider is
    // the housing's box as before; the rust line in paint (no rust texture on the roofs).
    col([A.x0, A.rails, A.z0], [A.x1, A.top, A.z1], 'ac_step', 'metal');
    pb.group({ at: [A.x1, A.rails, (A.z0 + A.z1) / 2], rot: [0, -HALF_PI, 0] }, () => alleyAcUnit(pb, A.top - A.rails, -1, { depth: A.x1 - A.x0, rust: 'paint', film: false, seed: 4, lite: true }));
    // Its refrigerant pipes in cream tape, along the roof to the hut.
    pcyl('a', 'paint', 0xe2d8c0, [A.x0 + 0.1, 0.3, A.z1 + 0.02], [A.x0 + 0.1, 0.03, A.z1 + 0.02], 0.02);
    pcyl('a', 'paint', 0xe2d8c0, [A.x0 + 0.1, 0.03, A.z1 + 0.02], [A.x0 + 0.1, 0.03, 8.4], 0.02);
  }
  // More outdoor units along roof A's south parapet (cover pockets under their rails) and one on roof B.
  const acUnit = (lv: Lvl, x0: number, z0: number, y0: number): void => {
    const w = 0.8;
    const d = 0.3;
    for (const x of [x0 + 0.08, x0 + w - 0.08]) {
      pbox(lv, 'enamel', 0x6a625a, [x - 0.03, y0, z0 - 0.04], [x + 0.03, y0 + 0.14, z0 + d + 0.04]);
      col([x - 0.03, y0, z0 - 0.04], [x + 0.03, y0 + 0.14, z0 + d + 0.04], 'ac_rail', 'metal');
    }
    pbox(lv, 'enamel', 0xdcd6c8, [x0, y0 + 0.14, z0], [x0 + w, y0 + 0.64, z0 + d]);
    col([x0, y0 + 0.14, z0], [x0 + w, y0 + 0.64, z0 + d], 'ac_unit', 'metal');
    const { b, y } = PB[lv];
    b.cyl('paint', 0x26292e, 0.17, 0.17, 0.004, { at: [x0 + 0.32, y0 + 0.39 - y, z0 + d + 0.002], rot: [HALF_PI, 0, 0] }, 24);
    b.torus('metal', 0xc8c4b8, 0.17, 0.008, { at: [x0 + 0.32, y0 + 0.39 - y, z0 + d + 0.006] }, 6, 28);
    for (let k = -3; k <= 3; k++) pbox(lv, 'metal', 0x4a4e54, [x0 + 0.15, y0 + 0.39 + k * 0.045 - 0.003, z0 + d + 0.008], [x0 + 0.49, y0 + 0.39 + k * 0.045 + 0.003, z0 + d + 0.012]);
  };
  acUnit('a', 4.4, 0.25, 0);
  acUnit('a', 5.5, 0.25, 0);
  acUnit('b', 10.2, 0.25, ROOF_B.y);

  // ---- Route B's slide: the fallen gutter (a half round galvanised trough), its high end on the AC's lid.
  {
    const G = GUTTER_SLIDE;
    const th = GUTTER_ANGLE;
    const dir = new THREE.Vector3(Math.cos(th), -Math.sin(th), 0);
    const nrm = new THREE.Vector3(Math.sin(th), Math.cos(th), 0);
    const a = new THREE.Vector3(G.x0, G.y0, G.z);
    const mid = a.clone().addScaledVector(dir, GUTTER_LEN / 2);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -th);
    // Colliders: the channel floor (its top on the line the feet ride) and two low walls (the course gutter's).
    const plate = 0.01;
    const pc = mid.clone().addScaledVector(nrm, -plate / 2);
    colliders.push({ shape: 'box', pos: [pc.x, pc.y, pc.z], half: [GUTTER_LEN / 2, plate / 2, G.inner / 2 + 0.01], rot: [q.x, q.y, q.z, q.w], tag: 'gutter_slide', surface: 'metal' });
    for (const s of [-1, 1]) {
      const wc = mid.clone().addScaledVector(nrm, G.wall / 2);
      colliders.push({ shape: 'box', pos: [wc.x, wc.y, wc.z + s * (G.inner / 2 + 0.003)], half: [GUTTER_LEN / 2, G.wall / 2, 0.003], rot: [q.x, q.y, q.z, q.w], tag: 'gutter_slide', surface: 'metal' });
    }
    // The drawn trough: a half cylinder whose lowest inside line is the ride line, its rolled beads, the end cap.
    const R = G.inner / 2 + 0.006;
    const axis = mid.clone().addScaledVector(nrm, R);
    const outer = new THREE.CylinderGeometry(R + 0.002, R + 0.002, GUTTER_LEN, 16, 1, true, 0, Math.PI);
    outer.rotateZ(-HALF_PI);
    const inner = new THREE.CylinderGeometry(R, R, GUTTER_LEN, 16, 1, true, 0, Math.PI);
    inner.rotateZ(-HALF_PI);
    const innerF = flipped(inner);
    inner.dispose();
    const e = new THREE.Euler().setFromQuaternion(q);
    // Lift the trough 2 mm so its floor never hides the feet (the ride line sits on the channel's inside).
    const at: V3 = [axis.x, axis.y - 0.002, axis.z];
    pb.add('metal', 0xb8bec4, outer, { at, rot: [e.x, e.y, e.z] });
    pb.add('metal', 0xa8aeb4, innerF, { at, rot: [e.x, e.y, e.z] });
    for (const s of [-1, 1]) {
      const b0 = a.clone().addScaledVector(nrm, R).add(new THREE.Vector3(0, 0, s * R));
      const b1 = b0.clone().addScaledVector(dir, GUTTER_LEN);
      pb.tube('metal', 0xc8ced4, [[b0.x, b0.y, b0.z], [b1.x, b1.y, b1.z]], 0.005, undefined, 5, 2);
    }
    // The end cap on the high end (on the AC's lid) and a hanger strap still on it, a dent near the bottom.
    pb.cyl('metal', 0xa8aeb4, R, R, 0.004, { at: [G.x0 - 0.004, G.y0 + R * 0.55, G.z], rot: [0, 0, HALF_PI] }, 14);
    pbox('a', 'metal', 0x8a9096, [G.x0 + 0.22, G.y0 - 0.02, G.z - R - 0.01], [G.x0 + 0.24, G.y0 + 0.11, G.z - R]);
    // Its low end rests on a broken brick on roof B.
    pbox('b', 'clay', 0x8a5040, [G.x1 - 0.12, ROOF_B.y, G.z - 0.11], [G.x1 + 0.08, ROOF_B.y + 0.03, G.z + 0.12]);
  }

  // ---- The laundry roof: the low corrugated canopy on its steel frame, the crate stair, the lines and the sheets.
  {
    const C = CANOPY;
    for (const x of C.posts) {
      for (const z of [C.z0, C.z1 - 0.12]) {
        pbox('a', 'enamel', 0x7a8a84, [x - 0.025, 0, z - 0.025], [x + 0.025, C.y, z + 0.025]);
        col([x - 0.025, 0, z - 0.025], [x + 0.025, C.y, z + 0.025], 'canopy_post', 'metal');
      }
      pbox('a', 'enamel', 0x7a8a84, [x - 0.02, C.y - 0.06, C.z0], [x + 0.02, C.y, C.z1]);
    }
    pbox('a', 'enamel', 0x7a8a84, [C.x0, C.y - 0.06, C.z0 - 0.02], [C.x1, C.y, C.z0 + 0.02]);
    pbox('a', 'enamel', 0x7a8a84, [C.x0, C.y - 0.06, C.z1 - 0.14], [C.x1, C.y, C.z1 - 0.1]);
    // The sheet: corrugated plastic (pale, the day's light through it), its collider the overhead cover (crows) and the
    // camera's ceiling.
    colliders.push(boxFromBounds([C.x0 - 0.05, C.y, C.z0 - 0.08], [C.x1 + 0.05, C.y + C.t, C.z1], { tag: 'laundry_canopy', surface: 'metal' }));
    {
      const x0 = C.x0 - 0.05;
      const x1 = C.x1 + 0.05;
      const pitch = 0.076;
      const n = Math.ceil((x1 - x0) / (pitch / 4));
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const y = C.y + 0.012 + 0.009 * Math.sin((2 * Math.PI * (x - x0)) / pitch);
        pos.push(x, y, C.z0 - 0.08, x, y, C.z1);
        uv.push(i / n, 0, i / n, 1);
      }
      for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const canopyMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xd6e2d2, roughness: 0.4, metalness: 0, side: THREE.DoubleSide, emissive: night ? 0x000000 : 0x3a4238 }));
      canopyMat.envMapIntensity = 0.4;
      mesh(g, canopyMat, [0, 0, 0], { cast: true, dynamic: true }).name = 'rt_canopy_sheet';
    }
    // A gutter along its front edge.
    pcyl('a', 'metal', 0xa8aeb4, [C.x0 - 0.05, C.y - 0.02, C.z0 - 0.12], [C.x1 + 0.05, C.y - 0.02, C.z0 - 0.12], 0.035, 10);
  }
  {
    // The crate stair (blue storage crates, a flattened carton on each column's top).
    for (let k = 0; k < STAIR.cols; k++) {
      const c = stairCol(k);
      for (let n = 0; n <= k; n++) {
        const y0 = n * CRATE.h;
        tbox([STAIR.x0, y0, c.z0], [STAIR.x1, y0 + CRATE.h - 0.004, c.z1], crateMat, `crate_${k}_${n}`, null);
      }
      pbox('a', 'paint', 0xb08a5a, [STAIR.x0 + 0.01, c.top - CRATE.pad, c.z0 + 0.01], [STAIR.x1 - 0.01, c.top, c.z1 - 0.01]);
      col([STAIR.x0, 0, c.z0], [STAIR.x1, c.top, c.z1], `crate_stair_${k}`, 'cardboard');
    }
    // The line's post west of the stair, the line over the top crate and on east to the pipe's riser (its collider too).
    pbox('a', 'enamel', 0x8a9490, [LINE.postX - 0.03, 0, LINE.z - 0.03], [LINE.postX + 0.03, LINE_TOP + 0.12, LINE.z + 0.03]);
    col([LINE.postX - 0.03, 0, LINE.z - 0.03], [LINE.postX + 0.03, LINE_TOP + 0.12, LINE.z + 0.03], 'line_post', 'metal');
    const ly = LINE_TOP - LINE.r;
    pcyl('a', 'plastic', 0xe8e4d8, [LINE.x0, ly, LINE.z], [LINE.x1, ly, LINE.z], LINE.r, 6);
    cylCol([LINE.x0, ly, LINE.z], [LINE.x1, ly, LINE.z], LINE.r, 'laundry_line', 'cloth');
    // A knot at the post.
    psph('a', 'plastic', 0xd8d4c8, [LINE.postX + 0.035, ly, LINE.z], 0.01, 8);
    // The lines with the sheets and towels (hung from the canopy frame), pegs on them.
    for (const z of SHEET_LINES.z) pcyl('a', 'plastic', 0xd8d4c8, [SHEET_LINES.x0, SHEET_LINES.y, z], [SHEET_LINES.x1, SHEET_LINES.y, z], 0.004, 5);
    const hang = (x: number, z: number, w: number, h: number, color: number, seed: number): void => {
      // Folds deepen toward the hem; a towel is heavier (it swings less).
      sheet({ id: `rt_sheet_w${seed}`, w, h, top: [x, SHEET_LINES.y - 0.005, z], along: 'x', color, seed, fold: [0.012, 0.03], stiffness: w < 0.6 ? 0.75 : 1 });
      for (const dx of [-w * 0.42, 0, w * 0.42]) pbox('a', 'plastic', seed % 2 ? 0x5ab0d8 : 0xe8a040, [x + dx - 0.006, SHEET_LINES.y - 0.03, z - 0.01], [x + dx + 0.006, SHEET_LINES.y + 0.02, z + 0.01]);
    };
    hang(3.3, SHEET_LINES.z[0], 1.2, 0.95, SHEET.white, 1);
    hang(4.75, SHEET_LINES.z[0], 1.3, 1.0, SHEET.blue, 2);
    hang(6.0, SHEET_LINES.z[0], 0.55, 0.7, SHEET.towel, 3);
    hang(7.35, SHEET_LINES.z[0], 1.2, 0.95, SHEET.white, 4);
    hang(3.0, SHEET_LINES.z[1], 0.5, 0.68, SHEET.towel2, 5);
    hang(4.2, SHEET_LINES.z[1], 1.25, 1.0, SHEET.white, 6);
    hang(5.65, SHEET_LINES.z[1], 1.2, 0.9, SHEET.blue, 7);
    hang(6.9, SHEET_LINES.z[1], 0.55, 0.7, SHEET.towel, 8);
    hang(7.85, SHEET_LINES.z[1], 0.5, 0.66, SHEET.towel2, 9);
    // A futon airing over a low rack by the north parapet, a plastic laundry basket (M22's ring in it), a peg bag.
    pbox('a', 'metal', 0xb4bac2, [5.4, 0, 12.85], [7.4, 0.02, 12.9]);
    for (const x of [5.45, 7.35]) for (const z of [12.9, 13.5]) pcyl('a', 'metal', 0xb4bac2, [x, 0, z], [x, 0.5, z], 0.01, 6);
    pbox('a', 'cloth', 0xc86a5a, [5.35, 0.5, 12.82], [7.45, 0.56, 13.58]);
    pbox('a', 'cloth', 0xc86a5a, [5.35, 0.18, 12.8], [7.45, 0.56, 12.84]);
    col([5.35, 0.5, 12.82], [7.45, 0.56, 13.58], 'futon', 'cloth');
    // P4-027: a low basket heaped with folded laundry level with its rim (M22's ring lies on the heap, a mission prop).
    const K = BASKET;
    pb.cyl('plastic', 0xe86a8a, K.r, K.r - 0.025, K.h, { at: [K.x, K.h / 2, K.z] }, 16, true);
    pb.torus('plastic', 0xd85a7a, K.r - 0.004, 0.007, { at: [K.x, K.h - 0.004, K.z], rot: [HALF_PI, 0, 0] }, 6, 24);
    // The folded laundry: a towel, a shirt and a pillow case in a heap (soft slabs, a little tilted), its top the collider's.
    pb.box('cloth', 0xe8e2d4, [0.3, 0.05, 0.24], { at: [K.x - 0.01, K.h - 0.03, K.z + 0.02], rot: [0.04, 0.3, -0.03] });
    pb.box('cloth', 0x6a8ab8, [0.22, 0.03, 0.18], { at: [K.x + 0.04, K.h - 0.008, K.z + 0.05], rot: [-0.05, -0.4, 0.04] });
    pb.box('cloth', 0xd8b070, [0.16, 0.022, 0.12], { at: [K.x - 0.06, K.h - 0.006, K.z - 0.03], rot: [0.03, 0.9, 0] });
    col([K.x - K.r, 0, K.z - K.r], [K.x + K.r, K.h, K.z + K.r], 'laundry_basket', 'cloth');
  }

  // ---- Route A's lagged parapet pipe: a riser at the line's end, east over the parapet on stanchions, into the pump box.
  {
    const py = LINE_TOP - PIPE.r;
    pcyl('a', 'paint', 0xe4dcc8, [PIPE.x0, 0, PIPE.z], [PIPE.x0, py - PIPE.r, PIPE.z], PIPE.r, 12);
    psph('a', 'paint', 0xe4dcc8, [PIPE.x0, py - 0.005, PIPE.z], PIPE.r * 1.05, 12);
    pcyl('a', 'paint', 0xe4dcc8, [PIPE.x0, py, PIPE.z], [PIPE.x1, py, PIPE.z], PIPE.r, 12);
    cylCol([PIPE.x0, 0, PIPE.z], [PIPE.x0, py - PIPE.r, PIPE.z], PIPE.r, 'pipe_riser', 'metal');
    cylCol([PIPE.x0, py, PIPE.z], [PIPE.x1, py, PIPE.z], PIPE.r, 'parapet_pipe', 'cloth');
    // Tape bands every 0.6 m (the lagging's seams).
    for (let x = PIPE.x0 + 0.3; x < PIPE.x1 - 0.1; x += 0.6) pcyl('a', 'paint', 0xb8ae98, [x - 0.015, py, PIPE.z], [x + 0.015, py, PIPE.z], PIPE.r + 0.002, 12);
    // Stanchions: on roof A's coping, on roof B (tall), the pump box takes the end.
    const stan = (lv: Lvl, x: number, y0: number): void => {
      pbox(lv, 'enamel', 0x5a6266, [x - 0.015, y0, PIPE.z - 0.015], [x + 0.015, py - PIPE.r, PIPE.z + 0.015]);
      pbox(lv, 'enamel', 0x5a6266, [x - 0.05, y0, PIPE.z - 0.05], [x + 0.05, y0 + 0.008, PIPE.z + 0.05]);
      col([x - 0.015, y0, PIPE.z - 0.015], [x + 0.015, py - PIPE.r - 0.005, PIPE.z + 0.015], 'pipe_stanchion', 'metal');
    };
    stan('a', ROOF_A.x1 - t / 2, PARAPET_H.a);
    stan('b', 10.7, ROOF_B.y);
    // The pump's control box on the machine room roof (its lid level with the pipe's top, a step off the line).
    const P = PUMP_BOX;
    tbox([P.x0, MACHINE.top, P.z0], [P.x1, P.top, P.z1], kit.surface({ color: 0xc8c4b4, roughness: 0.5, metalness: 0.2 }), 'pump_box', 'metal', true);
    pbox('b', 'enamel', 0x8a9088, [P.x0 + 0.05, MACHINE.top + 0.05, P.z0 - 0.003], [P.x1 - 0.05, P.top - 0.06, P.z0]);
    pbox('b', 'metal', 0xd8c860, [P.x1 - 0.12, P.top - 0.16, P.z0 - 0.006], [P.x1 - 0.07, P.top - 0.12, P.z0 - 0.003]);
    // P7-177: it read as a plain grey box: louvres down its east end, a rating plate, a door seam and handle, a conduit
    // into the roof, a rust streak under the louvres, a padlock.
    for (let k = 0; k < 4; k++) pbox('b', 'enamel', 0x8a9088, [P.x1, MACHINE.top + 0.1 + k * 0.05, P.z0 + 0.08], [P.x1 + 0.006, MACHINE.top + 0.125 + k * 0.05, P.z1 - 0.08]);
    pbox('b', 'paint', 0xe8e4d8, [P.x0 + 0.08, P.top - 0.12, P.z0 - 0.005], [P.x0 + 0.2, P.top - 0.07, P.z0 - 0.002]);
    pbox('b', 'paint', 0x5a5e5a, [P.x0 + 0.04, MACHINE.top + 0.05, P.z0 - 0.004], [P.x0 + 0.046, P.top - 0.06, P.z0 - 0.001]);
    pbox('b', 'metal', 0x3a3c3e, [P.x1 - 0.1, MACHINE.top + 0.14, P.z0 - 0.02], [P.x1 - 0.08, MACHINE.top + 0.2, P.z0 - 0.003]);
    pcyl('b', 'paint', 0x7a7e80, [P.x0 + 0.05, MACHINE.top, P.z1 + 0.03], [P.x0 + 0.05, MACHINE.top + 0.12, P.z1 + 0.03], 0.012, 6);
    facadeDecals.push({ id: 'decal_rust_streak', pos: [P.x1 + 0.004, MACHINE.top + 0.05, (P.z0 + P.z1) / 2], yaw: HALF_PI, scale: 0.7, orient: 'wall', tint: 0x7a6a5a, opacity: 0.45 });
  }

  await ctx.slice?.();

  // ---- The old shed on roof B: board walls, a kawara pent roof falling south to its eave over the pipe, the eave gutter.
  {
    const S = SHED;
    const frontTop = S.eaveY + (S.z0 - S.eaveZ) * ((S.ridgeY - S.eaveY) / (S.z1 - S.eaveZ));
    const by = ROOF_B.y;
    // The collider is the whole shed as before (the doorway is shut to the rat: the door stands ajar inward).
    col([S.x0, by, S.z0], [S.x1, frontTop, S.z1], 'shed', 'wood');
    // P7-245 (P7-234 audit row 15): drawn with a room behind its door: the front wall (6 cm) with the doorway, a store room
    // wider than the door (its walls and ceiling blocks of the same concrete), lined inside with dark boards.
    const D = SHED_ROOM;
    tbox([S.x0, by, S.z0 + D.depth], [S.x1, frontTop, S.z1], wallMat, 'shed', null, true);
    tbox([S.x0, by, S.z0], [D.door0, frontTop, S.z0 + D.wall], wallMat, 'shed_front_w', null, true);
    tbox([D.door1, by, S.z0], [S.x1, frontTop, S.z0 + D.wall], wallMat, 'shed_front_e', null, true);
    tbox([D.door0, by + D.doorH, S.z0], [D.door1, frontTop, S.z0 + D.wall], wallMat, 'shed_lintel', null, true);
    tbox([S.x0, by, S.z0 + D.wall], [D.x0, frontTop, S.z0 + D.depth], wallMat, 'shed_side_w', null, true);
    tbox([D.x1, by, S.z0 + D.wall], [S.x1, frontTop, S.z0 + D.depth], wallMat, 'shed_side_e', null, true);
    tbox([D.x0, by + D.h, S.z0 + D.wall], [D.x1, frontTop, S.z0 + D.depth], wallMat, 'shed_ceiling', null, true);
    shedRoom(S.z0, by);
    // Board cladding on its front: vertical boards cut round the doorway's frame boards. P7-245: weathered paint, not the
    // wood texture (under the eave's shade it read black).
    const F0 = D.door0 - 0.07;
    const F1 = D.door1 + 0.07;
    const top = frontTop - 0.02;
    for (let x = S.x0 + 0.05; x < S.x1 - 0.05; x += 0.2) {
      const c = 0x9a8468 + ((Math.round(x * 13) % 3) * 0x080604);
      const a = x;
      const e = Math.min(x + 0.19, S.x1 - 0.05);
      if (e <= F0 || a >= F1) {
        pbox('b', 'paint', c, [a, by + 0.04, S.z0 - 0.02], [e, top, S.z0]);
        continue;
      }
      if (F0 - a > 0.01) pbox('b', 'paint', c, [a, by + 0.04, S.z0 - 0.02], [F0, top, S.z0]);
      if (e - F1 > 0.01) pbox('b', 'paint', c, [F1, by + 0.04, S.z0 - 0.02], [e, top, S.z0]);
      pbox('b', 'paint', c, [Math.max(a, F0), by + D.doorH + 0.07, S.z0 - 0.02], [Math.min(e, F1), top, S.z0]);
    }
    for (const [x0, x1] of [[F0, D.door0], [D.door1, F1]] as const) pbox('b', 'paint', 0x7a6450, [x0, by + 0.02, S.z0 - 0.03], [x1, by + D.doorH + 0.07, S.z0]);
    pbox('b', 'paint', 0x7a6450, [D.door0, by + D.doorH, S.z0 - 0.03], [D.door1, by + D.doorH + 0.07, S.z0]);
    // The kawara roof: a slab tilted south (its collider the overhead cover over the pipe).
    const rise = S.ridgeY - S.eaveY;
    const run = S.z1 - S.eaveZ;
    const pitch = Math.atan2(rise, run);
    const len = Math.hypot(rise, run);
    const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -pitch);
    const c: V3 = [(S.x0 + S.x1) / 2, (S.eaveY + S.ridgeY) / 2 + 0.03, (S.eaveZ + S.z1) / 2];
    const roofGeo = tiledBox(S.x1 - S.x0 + 0.2, 0.06, len, tileForMaterial(kawaraMat));
    mesh(roofGeo, kawaraMat, c, { quat: qx, cast: true });
    colliders.push({ shape: 'box', pos: c, half: [(S.x1 - S.x0 + 0.2) / 2, 0.03, len / 2], rot: [qx.x, qx.y, qx.z, qx.w], tag: 'shed_roof', surface: 'tile' });
    // The eave's round end tiles and the gutter along the eave.
    for (let x = S.x0 - 0.08; x <= S.x1 + 0.08; x += 0.2) pcyl('b', 'paint', 0x6a7078, [x, S.eaveY + 0.02, S.eaveZ - 0.02], [x, S.eaveY + 0.02, S.eaveZ + 0.06], 0.05, 10);
    const gy = S.eaveY - 0.04;
    const gz = S.eaveZ - 0.06;
    const half = new THREE.CylinderGeometry(0.05, 0.05, S.x1 - S.x0 + 0.2, 12, 1, true, 0, Math.PI);
    half.rotateZ(-HALF_PI);
    const halfIn = flipped(half);
    pbB.add('metal', 0xa8aeb4, half, { at: [(S.x0 + S.x1) / 2, gy - ROOF_B.y + 0.05, gz] });
    pbB.add('metal', 0x989ea4, halfIn, { at: [(S.x0 + S.x1) / 2, gy - ROOF_B.y + 0.05, gz] });
    // A downpipe at its east end, down the shed's corner to roof B.
    pcyl('b', 'metal', 0xa8aeb4, [S.x1 + 0.06, gy, gz], [S.x1 + 0.06, gy, S.z0 + 0.05], 0.025);
    pcyl('b', 'metal', 0xa8aeb4, [S.x1 + 0.06, gy, S.z0 + 0.05], [S.x1 + 0.06, ROOF_B.y + 0.1, S.z0 + 0.05], 0.025);
    // Struts from the front wall up to the eave (over the pipe's rat line).
    for (const x of [9.5, 11.9]) pcyl('b', 'wood', 0x6a5038, [x, 1.32, S.z0], [x, S.eaveY - 0.01, S.eaveZ + 0.12], 0.025, 6);
  }

  /**
   * P7-245: inside the shed's store room: dark board linings (walls, ceiling, reveals, a plank floor), the plank door
   * standing ajar inward about its west jamb (ledged and braced, strap hinges, a hasp), a galvanised bucket in the gap,
   * a wooden crate with a coil of rope on it at the back (the set piece within its 1,500 triangles). Render only (the shed's collider fills the room).
   */
  function shedRoom(z0: number, by: number): void {
    const D = SHED_ROOM;
    const zi = z0 + D.wall;
    const zb = z0 + D.depth;
    const t = 0.015;
    const lin = 0x8a7258;
    const yTop = by + D.h;
    pbox('b', 'paint', lin, [D.x0, by, zb - t], [D.x1, yTop, zb]);
    for (const [x0, x1] of [[D.x0, D.x0 + t], [D.x1 - t, D.x1]] as const) pbox('b', 'paint', lin, [x0, by, zi], [x1, yTop, zb]);
    pbox('b', 'paint', 0x786248, [D.x0, yTop - t, zi], [D.x1, yTop, zb]);
    pbox('b', 'paint', 0x907860, [D.door0, by, z0], [D.door0 + 0.012, by + D.doorH, zi]);
    pbox('b', 'paint', 0x907860, [D.door1 - 0.012, by, z0], [D.door1, by + D.doorH, zi]);
    pbox('b', 'paint', 0x907860, [D.door0, by + D.doorH - 0.012, z0], [D.door1, by + D.doorH, zi]);
    pbox('b', 'paint', 0x948068, [D.x0, by, zi], [D.x1, by + 0.012, zb]);
    const { b } = PB.b;
    // The door: five planks, two ledges and a brace on its outer face, strap hinges, a hasp and a pull, 57 degrees open.
    const dw = D.door1 - D.door0 - 0.03;
    const dh = D.doorH - 0.03;
    b.group({ at: [D.door0 + 0.013, 0.006, zi], rot: [0, -1.0, 0] }, () => {
      for (let i = 0; i < 5; i++) b.box('paint', [0xa48c6c, 0x988064, 0xac9474, 0x9e8668, 0xa89070][i] as number, [dw / 5 - 0.004, dh, 0.022], { at: [(i + 0.5) * (dw / 5), dh / 2, -0.011] });
      for (const y of [0.3, dh - 0.3]) b.box('paint', 0x8a7254, [dw - 0.04, 0.09, 0.02], { at: [dw / 2, y, -0.032] });
      const run = dw - 0.12;
      const rise = dh - 0.69;
      b.box('paint', 0x8a7254, [Math.hypot(run, rise), 0.08, 0.02], { at: [dw / 2, dh / 2, -0.032], rot: [0, 0, Math.atan2(rise, run)] });
      for (const y of [0.3, dh - 0.3]) b.box('paint', 0x2e2a26, [0.26, 0.03, 0.004], { at: [0.13, y, -0.044] });
      b.box('metal', 0x8a8e90, [0.11, 0.028, 0.006], { at: [dw - 0.06, 1.0, -0.025] });
      b.box('paint', 0x3a3430, [0.024, 0.14, 0.03], { at: [dw - 0.12, 1.0, -0.037] });
    });
    // A galvanised bucket in the gap (something dark in it, a wire bail), the wooden crate and a coil of rope at the back.
    const bx = 10.88;
    const bz = zi + 0.3;
    b.cyl('enamel', 0x9aa2a6, 0.13, 0.105, 0.27, { at: [bx, 0.135, bz] }, 12);
    b.cyl('paint', 0x2a2620, 0.12, 0.12, 0.004, { at: [bx, 0.271, bz] }, 8);
    b.torus('enamel', 0xb0b6ba, 0.13, 0.006, { at: [bx, 0.27, bz], rot: [HALF_PI, 0, 0] }, 3, 12);
    b.tube('metal', 0x8a8e92, [[bx - 0.128, 0.24, bz], [bx - 0.09, 0.36, bz + 0.02], [bx, 0.4, bz + 0.03], [bx + 0.09, 0.36, bz + 0.02], [bx + 0.128, 0.24, bz]], 0.003, undefined, 3, 6);
    const cx = 11.27;
    const cz = zb - t - 0.2;
    const W = 0.5, Dd = 0.35, H = 0.3;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', 0xc8b494, [0.04, H, 0.04], { at: [cx + sx * (W / 2 - 0.02), H / 2, cz + sz * (Dd / 2 - 0.02)] });
    for (let i = 0; i < 2; i++) {
      const y = 0.08 + i * 0.14;
      const tone = i % 2 ? 0xdccaa8 : 0xc4ae8c;
      for (const sz of [-1, 1]) b.box('wood', tone, [W, 0.1, 0.012], { at: [cx, y, cz + sz * (Dd / 2 - 0.006)] });
      for (const sx of [-1, 1]) b.box('wood', tone, [0.012, 0.1, Dd - 0.08], { at: [cx + sx * (W / 2 - 0.006), y, cz] });
    }
    b.box('wood', 0xbca888, [W - 0.02, 0.012, Dd - 0.02], { at: [cx, H - 0.006, cz] });
    b.torus('cloth', 0xc8b48a, 0.1, 0.022, { at: [cx - 0.04, H + 0.022, cz + 0.02], rot: [HALF_PI, 0, 0] }, 4, 12);
  }

  // ---- The water tank: its steel stand (a grating deck 0.9 m over roof B), the FRP panel tank, the riser pipe.
  {
    const D = STAND;
    for (const [x, z] of [[D.x0 + 0.05, D.z0 + 0.05], [D.x1 - 0.05, D.z0 + 0.05], [D.x0 + 0.05, D.z1 - 0.05], [D.x1 - 0.05, D.z1 - 0.05]] as const) {
      pbox('b', 'enamel', 0x4a5a6a, [x - 0.05, ROOF_B.y, z - 0.05], [x + 0.05, D.top - D.t, z + 0.05]);
      col([x - 0.05, ROOF_B.y, z - 0.05], [x + 0.05, D.top - D.t, z + 0.05], 'stand_leg', 'metal');
      pbox('b', 'paint', 0xb8b2a8, [x - 0.12, ROOF_B.y, z - 0.12], [x + 0.12, ROOF_B.y + 0.1, z + 0.12]);
    }
    // Cross bracing on the south and east faces.
    pcyl('b', 'enamel', 0x4a5a6a, [D.x0 + 0.05, ROOF_B.y + 0.12, D.z0 + 0.05], [D.x1 - 0.05, D.top - D.t - 0.05, D.z0 + 0.05], 0.012, 6);
    pcyl('b', 'enamel', 0x4a5a6a, [D.x1 - 0.05, ROOF_B.y + 0.12, D.z0 + 0.05], [D.x0 + 0.05, D.top - D.t - 0.05, D.z0 + 0.05], 0.012, 6);
    // The deck: a frame and a grating of bars (the collider is the whole deck).
    col([D.x0, D.top - D.t, D.z0], [D.x1, D.top, D.z1], 'stand_deck', 'metal');
    pbox('b', 'enamel', 0x3e4c5a, [D.x0, D.top - D.t, D.z0], [D.x1, D.top - D.t + 0.03, D.z1]);
    for (const [a, b] of [
      [[D.x0, D.top - D.t, D.z0], [D.x1, D.top, D.z0 + 0.04]],
      [[D.x0, D.top - D.t, D.z1 - 0.04], [D.x1, D.top, D.z1]],
      [[D.x0, D.top - D.t, D.z0], [D.x0 + 0.04, D.top, D.z1]],
      [[D.x1 - 0.04, D.top - D.t, D.z0], [D.x1, D.top, D.z1]],
    ] as Array<[V3, V3]>)
      pbox('b', 'enamel', 0x4a5a6a, a, b);
    for (let x = D.x0 + 0.06; x < D.x1 - 0.04; x += 0.035) pbox('b', 'metal', 0x6a7884, [x, D.top - 0.022, D.z0 + 0.04], [x + 0.006, D.top - 0.002, D.z1 - 0.04]);
    // The tank: panels on a grid, a vent cap, the hatch (M22's bottle cap lies beside it: a mission prop at `tank_cap`).
    const T = TANK;
    tbox([T.x0, D.top, T.z0], [T.x1, T.top, T.z1], tankMat, 'water_tank', 'metal', true);
    // The panels' bolted flanges (0.4 m panels): thin seams a little darker than the moulding, on the faces a rat sees.
    const seam = 0xa4b2b6;
    for (let x = T.x0 + 0.4; x < T.x1 - 0.1; x += 0.4) {
      pbox('b', 'paint', seam, [x - 0.008, D.top, T.z0 - 0.008], [x + 0.008, T.top - 0.004, T.z0]);
      pbox('b', 'paint', seam, [x - 0.008, D.top, T.z1 - 0.001], [x + 0.008, T.top - 0.004, T.z1 + 0.007]);
    }
    for (let z = T.z0 + 0.4; z < T.z1 - 0.1; z += 0.4) for (const [xa, xb] of [[T.x0 - 0.008, T.x0], [T.x1, T.x1 + 0.008]] as const) pbox('b', 'paint', seam, [xa, D.top, z - 0.008], [xb, T.top - 0.004, z + 0.008]);
    for (let y = D.top + 0.47; y < T.top - 0.1; y += 0.47) {
      pbox('b', 'paint', seam, [T.x0, y - 0.008, T.z0 - 0.008], [T.x1, y + 0.008, T.z0]);
      pbox('b', 'paint', seam, [T.x0 - 0.008, y - 0.008, T.z0], [T.x0, y + 0.008, T.z1]);
      pbox('b', 'paint', seam, [T.x1, y - 0.008, T.z0], [T.x1 + 0.008, y + 0.008, T.z1]);
    }
    // The hatch lid sits 1.5 mm under the rat's 2 cm auto step (a bump, never a wall).
    pb.cyl('paint', 0xd0cec2, 0.2, 0.2, 0.015, { at: [14.0, T.top + 0.0075, 7.75] }, 20);
    pb.cyl('metal', 0x8a9096, 0.02, 0.02, 0.004, { at: [14.0, T.top + 0.017, 7.75] }, 8);
    col([13.8, T.top, 7.55], [14.2, T.top + 0.015, 7.95], 'tank_hatch', 'metal');
    pb.cyl('paint', 0xb8b6aa, 0.05, 0.05, 0.2, { at: [14.6, T.top + 0.1, 7.85] }, 12);
    pb.cyl('paint', 0xb8b6aa, 0.09, 0.07, 0.05, { at: [14.6, T.top + 0.22, 7.85] }, 12);
    col([14.53, T.top, 7.78], [14.67, T.top + 0.25, 7.92], 'tank_vent', 'metal');
    // The riser pipe up the south face (route B's pole) with its clamps, bent into the tank just under the lid.
    const R = RISER;
    pcyl('b', 'metal', 0x8a949c, [R.x, D.top, R.z], [R.x, T.top - 0.07, R.z], R.r, 12);
    pcyl('b', 'metal', 0x8a949c, [R.x, T.top - 0.07, R.z], [R.x, T.top - 0.07, T.z0], R.r * 0.95, 12);
    for (const y of [D.top + 0.35, D.top + 0.85]) pcyl('b', 'metal', 0x6a747c, [R.x, y, R.z - R.r - 0.004], [R.x, y, T.z0], 0.006, 5);
    pcyl('b', 'metal', 0x6a747c, [R.x - 0.04, D.top + 0.6, R.z], [R.x + 0.04, D.top + 0.6, R.z], R.r + 0.006, 12);
    cylCol([R.x, D.top, R.z], [R.x, T.top - 0.05, R.z], R.r, 'tank_riser', 'metal');
  }

  // ---- The spoon launcher (P2-064): its colliders and data; the runtime draws and flips it.
  const spoon = spoonLauncherAt('tank_spoon', [SPOON.x, ROOF_B.y, SPOON.hingeZ], 0);
  colliders.push(...spoon.colliders);
  const launchers: Launcher[] = [spoon.launcher];

  // ---- The lift machine room behind the tank: concrete box, a steel door, louvres; its roof level with the tank's lid.
  {
    const M = MACHINE;
    tbox([M.x0, ROOF_B.y, M.z0], [M.x1, M.top - 0.06, M.z1], parapetMat, 'machine_room', 'concrete', true);
    // P7-276: its slab under the same tar as the roofs (a pale concrete top read as another place in the cable view).
    tbox([M.x0 - 0.04, M.top - 0.06, M.z0], [M.x1, M.top - 0.008, M.z1 + 0.04], wallMat, 'machine_roof_slab', null, true);
    tbox([M.x0 - 0.04, M.top - 0.008, M.z0], [M.x1, M.top, M.z1 + 0.04], tarA, 'machine_roof_tar', null, true);
    col([M.x0 - 0.04, M.top - 0.06, M.z0], [M.x1, M.top, M.z1 + 0.04], 'machine_roof', 'concrete');
    pbox('b', 'enamel', 0x6a7a80, [M.x0 - 0.03, ROOF_B.y + 0.02, 9.0], [M.x0, ROOF_B.y + 2.0, 9.9]);
    pbox('b', 'metal', 0xb8b0a0, [M.x0 - 0.05, ROOF_B.y + 0.95, 9.75], [M.x0 - 0.03, ROOF_B.y + 1.05, 9.82]);
    for (let k = 0; k < 6; k++) pbox('b', 'enamel', 0x5a6466, [M.x0 - 0.03, ROOF_B.y + 1.2 + k * 0.08, 10.6], [M.x0, ROOF_B.y + 1.24 + k * 0.08, 11.3]);
    // A stand pipe and a cable tray along the roof's edge (small things the rat passes).
    pbox('b', 'metal', 0x8a9096, [M.x0 + 0.08, M.top, 8.5], [M.x0 + 0.2, M.top + 0.06, 10.4]);
    col([M.x0 + 0.08, M.top, 8.5], [M.x0 + 0.2, M.top + 0.06, 10.4], 'cable_tray', 'metal');
  }

  // ---- Karasu's broken satellite dish on the machine room roof: off its bent mount, the bowl tipped toward the nest
  // anchor, the nest of twigs and wire hangers in its low side, his shiny things.
  {
    const Dh = DISH;
    const f = dishFrame();
    const v = f.v;
    // The mount: a block on the roof, the bent pole up to the bowl's back.
    const foot: V3 = [v[0] - f.h[0] * 0.05, MACHINE.top, v[2] - f.h[1] * 0.05];
    pbox('b', 'paint', 0xa8a298, [foot[0] - 0.16, MACHINE.top, foot[2] - 0.16], [foot[0] + 0.16, MACHINE.top + 0.1, foot[2] + 0.16]);
    pcyl('b', 'metal', 0x7a8086, [foot[0], MACHINE.top + 0.1, foot[2]], [v[0] - f.n[0] * 0.03, v[1] - 0.06, v[2] - f.n[2] * 0.03], 0.028);
    // The bowl (a shallow paraboloid, painted, front and back faces) turned onto its normal.
    const prof: Array<[number, number]> = [];
    for (let i = 0; i <= 10; i++) {
      const r = (Dh.r * i) / 10;
      prof.push([Math.max(0.001, r), Dh.depth * (r / Dh.r) ** 2]);
    }
    const bowl = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
    const bowlIn = flipped(bowl);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...f.n));
    const e = new THREE.Euler().setFromQuaternion(q);
    const at: V3 = [v[0], v[1] - ROOF_B.y, v[2]];
    // The lathe's faces point out of the bowl (the dish's grey back); the flipped copy is its pale inside.
    pbB.add('paint', 0x9aa0a4, bowl, { at, rot: [e.x, e.y, e.z] });
    pbB.add('paint', 0xdadedc, bowlIn, { at, rot: [e.x, e.y, e.z] });
    // A rim band (the dish's rolled edge) and the snapped feed arm hanging off it.
    const rim: V3[] = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      rim.push(dishPoint(Math.cos(a) * Dh.r, Math.sin(a) * Dh.r, Dh.depth));
    }
    pbB.tube('paint', 0xc8ccca, rim.map((p) => [p[0], p[1] - ROOF_B.y, p[2]] as V3), 0.008, undefined, 5, 48);
    const arm0 = dishPoint(-Dh.r * 0.95, 0.05, Dh.depth);
    pcyl('b', 'metal', 0x9aa0a6, arm0, [arm0[0] - f.h[0] * 0.12 + 0.05, MACHINE.top + 0.02, arm0[2] - f.h[1] * 0.12], 0.007, 5);
    pbox('b', 'enamel', 0x5a6066, [arm0[0] - f.h[0] * 0.12, MACHINE.top, arm0[2] - f.h[1] * 0.12 - 0.04], [arm0[0] - f.h[0] * 0.12 + 0.1, MACHINE.top + 0.06, arm0[2] - f.h[1] * 0.12 + 0.04]);
    col([v[0] - 0.42, MACHINE.top, v[2] - 0.42], [v[0] + 0.42, MACHINE.top + 0.5, v[2] + 0.42], 'dish', 'metal');
    // The nest: a ring of twigs in the bowl's low side (and a few wire hangers), a bed of grass, the shiny things in it.
    const nestAt = (along: number, side: number, up: number): V3 => dishPoint(-0.17 + along, side, up);
    const low = (along: number, side: number): number => Dh.depth * (Math.hypot(-0.17 + along, side) / Dh.r) ** 2;
    pbB.add('cloth', 0x8a7a50, new THREE.CylinderGeometry(0.15, 0.12, 0.03, 14), { at: (() => { const p = nestAt(0, 0, low(0, 0) + 0.012); return [p[0], p[1] - ROOF_B.y, p[2]] as V3; })(), rot: [e.x, e.y, e.z] });
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      const r = 0.13 + (i % 3) * 0.02;
      const a1 = a + 0.9;
      const p0 = nestAt(Math.cos(a) * r, Math.sin(a) * r, low(Math.cos(a) * r, Math.sin(a) * r) + 0.02 + (i % 4) * 0.006);
      const p1 = nestAt(Math.cos(a1) * (r + 0.02), Math.sin(a1) * (r + 0.02), low(Math.cos(a1) * r, Math.sin(a1) * r) + 0.03 + (i % 3) * 0.006);
      const wire = i % 7 === 0;
      pcyl('b', wire ? 'metal' : 'wood', wire ? 0xa8b0b8 : 0x5a4430, p0, p1, wire ? 0.0022 : 0.0045, 4);
    }
    for (const [da, ds, c] of [[0.03, -0.03, 0xd8c040], [-0.05, 0.04, 0xc8281f], [0.05, 0.06, 0xe0e4ea], [-0.02, -0.07, 0xb8bcc0]] as const) {
      const p = nestAt(da, ds, low(da, ds) + 0.032);
      pbB.add('metal', c, new THREE.CylinderGeometry(0.012, 0.012, 0.004, 12), { at: [p[0], p[1] - ROOF_B.y, p[2]], rot: [e.x, e.y, e.z] });
    }
  }

  // ---- The cable bridge: a bundle of three cables over the street gap, brackets at both ends (the top cable is the line).
  {
    const line = ROOFTOPS_BALANCE.find((b) => b.id === 'cable_bridge');
    const pts = (line?.points ?? []) as Vec3Tuple[];
    pb.tube('rubber', 0x2a2c30, pts.map((p) => [p[0], p[1], p[2]] as V3), CABLE.r, undefined, 8, 24);
    pb.tube('rubber', 0x222428, pts.map((p) => [p[0], p[1] - 0.03, p[2] + 0.02] as V3), 0.009, undefined, 6, 24);
    pb.tube('rubber', 0x1e2024, pts.map((p) => [p[0], p[1] - 0.026, p[2] - 0.022] as V3), 0.008, undefined, 6, 24);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as Vec3Tuple;
      const b = pts[i + 1] as Vec3Tuple;
      cylCol([a[0], a[1], a[2]], [b[0], b[1], b[2]], CABLE.r, 'cable_bridge', 'metal');
    }
    // Ties round the bundle every 0.5 m, the steel brackets the bundle hangs from at each end.
    for (let x = CABLE.x0 + 0.5; x < CABLE.x1 - 0.2; x += 0.5) {
      const u = (x - CABLE.x0) / (CABLE.x1 - CABLE.x0);
      const y = CABLE.top - CABLE.r - CABLE.sag * 4 * u * (1 - u);
      pb.torus('plastic', 0x101012, 0.026, 0.004, { at: [x, y - 0.014, CABLE.z], rot: [0, HALF_PI, 0] }, 4, 10);
    }
    pbox('b', 'enamel', 0x5a6266, [CABLE.x0 - 0.18, MACHINE.top, CABLE.z - 0.06], [CABLE.x0 - 0.02, MACHINE.top + 0.012, CABLE.z + 0.06]);
    pbox('a', 'enamel', 0x5a6266, [CABLE.x1 + 0.02, PARAPET_H.cWest, CABLE.z - 0.06], [CABLE.x1 + 0.18, PARAPET_H.cWest + 0.012, CABLE.z + 0.06]);
    // The bundle drops down roof C's parapet face to a junction box.
    const J = JUNCTION_BOX;
    pcyl('a', 'rubber', 0x2a2c30, [CABLE.x1 + 0.22, PARAPET_H.cWest - 0.01, CABLE.z + 0.15], [CABLE.x1 + 0.24, J.top, CABLE.z + 0.15], 0.012, 6);
    // P4-027: a taller cabinet (a door seam, a padlocked hasp) on a plinth, and a storage crate beside it: three single
    // jumps back up onto the coping.
    pbox('a', 'enamel', 0x7a8288, [J.x0, 0.05, J.z0], [J.x1, J.top, J.z1]);
    pbox('a', 'paint', 0x5a5e60, [J.x0 - 0.01, 0, J.z0 - 0.01], [J.x1 + 0.01, 0.05, J.z1 + 0.01]);
    pbox('a', 'enamel', 0x6a7278, [J.x1, 0.1, CABLE.z + 0.005], [J.x1 + 0.003, J.top - 0.05, CABLE.z + 0.012]);
    pbox('a', 'metal', 0xb8b0a0, [J.x1, J.top - 0.24, CABLE.z + 0.06], [J.x1 + 0.012, J.top - 0.2, CABLE.z + 0.09]);
    col([J.x0, 0, J.z0], [J.x1, J.top, J.z1], 'junction_box', 'metal');
    const JC = JUNCTION_CRATE;
    tbox([JC.x0, 0, JC.z0], [JC.x1, JC.top - 0.004, JC.z1], crateMat, 'junction_crate', null);
    pbox('a', 'paint', 0xb08a5a, [JC.x0 + 0.01, JC.top - 0.005, JC.z0 + 0.01], [JC.x1 - 0.01, JC.top, JC.z1 - 0.01]);
    col([JC.x0, 0, JC.z0], [JC.x1, JC.top, JC.z1], 'junction_crate', 'cardboard');
    // P4-027: roof C's box gutter along the parapet's foot north of the box (M22's pachinko ball lies in it): a galvanised
    // trough (pale paint: the metal material reads black under the day sky), its walls under the rat's step (drawn only),
    // a dark wet bed, an outlet grate at its north end.
    const G = GUTTER_C;
    pbox('a', 'paint', 0x6a6e70, [G.x0, 0, G.z0], [G.x1, 0.002, G.z1]);
    pbox('a', 'paint', 0xb4b8b6, [G.x1 - 0.008, 0, G.z0], [G.x1, G.wall, G.z1]);
    pbox('a', 'paint', 0xb4b8b6, [G.x0, 0, G.z0 - 0.008], [G.x1, G.wall, G.z0]);
    pbox('a', 'paint', 0xa8acaa, [G.x0, 0.002, G.z1 - 0.12], [G.x1 - 0.008, 0.006, G.z1]);
    for (let k = 0; k < 4; k++) pbox('a', 'paint', 0x3a3c3e, [G.x0 + 0.02, 0.006, G.z1 - 0.1 + k * 0.024], [G.x1 - 0.028, 0.0065, G.z1 - 0.09 + k * 0.024]);
  }

  // ---- Roof C: the antenna mast on its plinth (a lattice, dishes and whips on it, a red aviation light on top).
  {
    const Mx = MAST;
    pbox('a', 'paint', 0x8a857c, [Mx.x - Mx.half - 0.12, 0, Mx.z - Mx.half - 0.12], [Mx.x + Mx.half + 0.12, 0.14, Mx.z + Mx.half + 0.12]);
    col([Mx.x - Mx.half - 0.12, 0, Mx.z - Mx.half - 0.12], [Mx.x + Mx.half + 0.12, 0.14, Mx.z + Mx.half + 0.12], 'mast_plinth');
    const top = Mx.h;
    const legs: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sz] of legs) {
      const bx = Mx.x + sx * Mx.half;
      const bz = Mx.z + sz * Mx.half;
      const tx = Mx.x + sx * Mx.half * 0.35;
      const tz = Mx.z + sz * Mx.half * 0.35;
      pcyl('a', 'metal', 0xb8bcc0, [bx, 0.14, bz], [tx, top, tz], 0.018, 6);
      cylCol([bx, 0.14, bz], [bx + (tx - bx) * 0.3, top * 0.3, bz + (tz - bz) * 0.3], 0.02, 'mast_leg', 'metal');
    }
    for (let y = 0.6; y < top - 0.3; y += 0.6) {
      const f = 1 - (0.65 * y) / top;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = legs[i] as [number, number];
        const [bx2, bz2] = legs[(i + 1) % 4] as [number, number];
        pcyl('a', 'metal', 0xa8acb0, [Mx.x + ax * Mx.half * f, y, Mx.z + az * Mx.half * f], [Mx.x + bx2 * Mx.half * f, y + 0.6, Mx.z + bz2 * Mx.half * f], 0.007, 4);
      }
    }
    // Two small dishes and a panel antenna on it, whips at the top, the aviation light.
    for (const [y, yaw] of [[3.4, 0.6], [4.4, -2.1]] as const) {
      const g = new THREE.LatheGeometry([0, 0.04, 0.08, 0.12, 0.16].map((r) => new THREE.Vector2(Math.max(0.001, r), 0.5 * r * r)), 16);
      pb.add('paint', 0xe0e2e0, g, { at: [Mx.x + Math.sin(yaw) * 0.25, y, Mx.z + Math.cos(yaw) * 0.25], rot: [HALF_PI * 0.9, yaw, 0] });
    }
    pbox('a', 'paint', 0xd8dad8, [Mx.x - 0.08, 2.6, Mx.z + 0.14], [Mx.x + 0.08, 3.2, Mx.z + 0.2]);
    for (const dx of [-0.05, 0.05]) pcyl('a', 'metal', 0xc8ccd0, [Mx.x + dx, top, Mx.z], [Mx.x + dx, top + 0.9, Mx.z], 0.006, 4);
    psph('a', 'glow', 0xff2a1a, [Mx.x, top + 0.95, Mx.z], 0.05, 10);
    // A floodlight bracket at 2.5 m facing the roof (its light at night).
    pbox('a', 'enamel', 0x3a3e44, [Mx.x - 0.08, 2.48, Mx.z - Mx.half - 0.12], [Mx.x + 0.08, 2.6, Mx.z - Mx.half + 0.02]);
  }

  // ---- P4-020: the loose tin sheet lying on roof C (corrugated, a rusty edge, held down by a brick), roof B's roof drain
  // (a cast iron dome grate in a lead apron), the kitchen exhaust vent on roof C (a galvanised mushroom cap, steaming).
  {
    const T = ROOFTOPS_TIN;
    // A point on the sheet: `u` along its length, `v` across it (the sheet turned by its yaw).
    const L = (u: number, v: number): [number, number] => [T.x + Math.cos(T.yaw) * u - Math.sin(T.yaw) * v, T.z + Math.sin(T.yaw) * u + Math.cos(T.yaw) * v];
    const ripples = 9;
    for (let i = 0; i < ripples; i++) {
      // Corrugations: ridges across the sheet (each a narrow box), lying a few mm proud of the tar.
      const [x, z] = L(0, -T.d / 2 + (T.d * (i + 0.5)) / ripples);
      pb.box('metal', i % 2 ? 0x9aa0a4 : 0x8a9094, [T.w, 0.004, T.d / ripples + 0.002], { at: [x, 0.002 + (i % 2) * 0.002, z], rot: [0, -T.yaw, 0] });
    }
    // The rusty torn edge along one long side and a brick on a corner.
    {
      const [x, z] = L(0.08, T.d / 2 - 0.015);
      pb.box('metal', 0x7a4a30, [T.w * 0.7, 0.003, 0.03], { at: [x, 0.0065, z], rot: [0, -T.yaw, 0] });
      const [bx, bz] = L(0.32, -0.18);
      pb.box('clay', 0x8a5040, [0.21, 0.06, 0.1], { at: [bx, 0.036, bz], rot: [0, -T.yaw + 0.4, 0] });
      col([bx - 0.085, 0, bz - 0.085], [bx + 0.085, 0.066, bz + 0.085], 'tin_brick');
    }
    const D = ROOFTOPS_DRAIN;
    pbox('b', 'metal', 0x5a5a58, [D.x - 0.2, ROOF_B.y, D.z - 0.2], [D.x + 0.2, ROOF_B.y + 0.003, D.z + 0.2]);
    pbB.cyl('metal', 0x3a3a3c, 0.12, 0.12, 0.012, { at: [D.x, 0.006, D.z] }, 16);
    for (let k = 0; k < 6; k++) pbB.box('metal', 0x2a2a2c, [0.2, 0.004, 0.012], { at: [D.x, 0.014, D.z], rot: [0, (k / 6) * Math.PI, 0] });
    const V = ROOFTOPS_VENT;
    // Galvanised steel as a pale matte paint (the metal material reads black under the flat day sky).
    pcyl('a', 'paint', 0xb4bab8, [V.x, 0, V.z], [V.x, V.top - 0.12, V.z], V.r, 14);
    pb.cyl('paint', 0x8a9094, V.r + 0.03, V.r + 0.03, 0.03, { at: [V.x, 0.015, V.z] }, 14);
    pb.cyl('paint', 0xc4cac8, V.r * 1.9, V.r * 1.2, 0.09, { at: [V.x, V.top - 0.045, V.z] }, 16);
    pb.cyl('paint', 0x5a6064, V.r * 1.05, V.r * 1.05, 0.06, { at: [V.x, V.top - 0.12, V.z] }, 14);
    cylCol([V.x, 0, V.z], [V.x, V.top, V.z], V.r * 1.9, 'kitchen_vent', 'metal');
  }

  // ---- P7-177 roof dressing (by day the roofs read as one grey floor): tar repair patches and damp stains (decals, below),
  // roof A's second drain, the coat's sealed joints on roof B, scuppers and moss at the parapets' feet, the hut's small
  // window, meter box, downpipe and TV antenna, and a pot garden in roof A's north west corner (solid: colliders and a hole
  // in the cat nav, off every route; decisions.md P7-177).
  let roofPieces = 0;
  const rp = <T>(v: T): T => {
    roofPieces++;
    return v;
  };
  {
    // Roof A's second drain, in the north east corner by the futon rack.
    const dx = 8.45;
    const dz = 13.45;
    rp(pbox('a', 'metal', 0x5a5a58, [dx - 0.18, 0, dz - 0.18], [dx + 0.18, 0.003, dz + 0.18]));
    rp(pb.cyl('metal', 0x3a3a3c, 0.1, 0.1, 0.012, { at: [dx, 0.006, dz] }, 16));
    for (let k = 0; k < 5; k++) rp(pb.box('metal', 0x2a2a2c, [0.17, 0.004, 0.012], { at: [dx, 0.014, dz], rot: [0, (k / 5) * Math.PI, 0] }));
    // Roof B's coat: sealed joints every 2.4 m across the open part (a few mm proud: never a step).
    for (const z of [2.4, 4.8, 7.2]) rp(pbox('b', 'rubber', 0x5a5852, [ROOF_B.x0 + 0.02, ROOF_B.y, z - 0.012], [ROOF_B.x1 - 0.21, ROOF_B.y + 0.003, z + 0.012]));
    for (const x of [11.4]) rp(pbox('b', 'rubber', 0x5a5852, [x - 0.012, ROOF_B.y, ROOF_B.z0 + 0.21], [x + 0.012, ROOF_B.y + 0.003, SHED.z0 - 0.02]));
    // Scuppers through the parapets' feet (a dark slot, a rust stain under it outside) and moss in the wet corners.
    for (const [lv, x, y] of [['a', 7.6, 0], ['a', 3.2, 0], ['b', 14.2, ROOF_B.y], ['a', 21.0, 0]] as const) {
      rp(pbox(lv, 'paint', 0x2a2826, [x - 0.08, y, PARAPET.t - 0.002], [x + 0.08, y + 0.07, PARAPET.t + 0.003]));
      facadeDecals.push({ id: 'decal_rust_streak', pos: [x, y - 0.25, -0.004], yaw: Math.PI, scale: 1.2, orient: 'wall', tint: 0x6a5a4a, opacity: 0.45 });
    }
    for (const [lv, x0, z0, x1, z1, y] of [['a', 0.2, 0.2, 0.55, 0.34, 0], ['a', 0.2, 0.2, 0.3, 0.6, 0], ['a', 8.5, 0.2, 8.8, 0.3, 0], ['b', 15.18, 0.2, 15.3, 0.7, ROOF_B.y], ['a', 18.7, 13.62, 19.3, 13.8, 0]] as const)
      rp(pbox(lv, 'paint', 0x5e7a4c, [x0, y, z0], [x1, y + 0.006, z1]));
    // The hut: a small frosted window in its north face (frame, lattice, sill), a meter box and its conduit on the south
    // face, a downpipe down its north east corner (a collider: the rat brushes it), a vent and a TV antenna on its roof.
    const H = HUT;
    const hz = H.z1;
    rp(pbox('a', 'paint', 0xc4c8c4, [1.1, 1.35, hz], [1.7, 1.95, hz + 0.012]));
    for (const [a, b, c, d] of [[1.06, 1.1, 1.35, 1.99], [1.7, 1.74, 1.35, 1.99], [1.06, 1.74, 1.95, 1.99]] as const) rp(pbox('a', 'paint', 0x5c4e42, [a, c, hz], [b, d, hz + 0.04]));
    rp(pbox('a', 'paint', 0xd2cec6, [1.0, 1.29, hz], [1.8, 1.35, hz + 0.08]));
    for (let x = 1.16; x < 1.7; x += 0.11) rp(pbox('a', 'paint', 0xb0b4b4, [x, 1.33, hz + 0.06], [x + 0.016, 1.97, hz + 0.075]));
    facadeDecals.push({ id: 'decal_wall_water_stain', pos: [1.25, 0.85, hz + 0.004], yaw: 0, scale: 0.5, orient: 'wall', tint: 0x9a9286, opacity: 0.4 });
    rp(pbox('a', 'enamel', 0x9aa0a0, [1.9, 1.15, H.z0 - 0.06], [2.3, 1.6, H.z0]));
    rp(pbox('a', 'glass', 0x6a7880, [2.0, 1.4, H.z0 - 0.064], [2.2, 1.52, H.z0 - 0.06]));
    rp(pcyl('a', 'paint', 0x8a8c88, [2.1, 1.6, H.z0 - 0.03], [2.1, H.h, H.z0 - 0.03], 0.016, 6));
    const px = H.x1 + 0.05;
    const pz = H.z1 + 0.05;
    rp(pcyl('a', 'paint', 0x9a9c98, [px, 0.08, pz], [px, H.h - 0.08, pz], 0.035, 8));
    rp(pcyl('a', 'paint', 0x9a9c98, [px, 0.08, pz], [px + 0.12, 0.02, pz + 0.1], 0.035, 8));
    rp(pbox('a', 'paint', 0x8a8c88, [px - 0.08, H.h - 0.18, pz - 0.08], [px + 0.08, H.h, pz + 0.08]));
    for (const y of [0.7, 1.6]) rp(pbox('a', 'metal', 0x7a7c7a, [px - 0.05, y, H.z1], [px + 0.05, y + 0.03, pz + 0.04]));
    cylCol([px, 0, pz], [px, H.h, pz], 0.04, 'hut_downpipe', 'metal');
    facadeDecals.push({ id: 'decal_wall_water_stain', pos: [px - 0.25, 0.5, H.z1 + 0.004], yaw: 0, scale: 0.6, orient: 'wall', tint: 0x9a9286, opacity: 0.35 });
    rp(pcyl('a', 'paint', 0xb4bab8, [2.2, H.h + 0.1, 5.6], [2.2, H.h + 0.45, 5.6], 0.06, 10));
    rp(pb.cyl('paint', 0xc4cac8, 0.12, 0.08, 0.06, { at: [2.2, H.h + 0.47, 5.6] }, 12));
    yagi(0.9, 6.6, H.h + 0.1, 2.0, 'a');
    roofPieces += 20;
    // The pot garden (roof A's north west corner, west of the canopy, where no route goes): a white box of green
    // onions, terracotta and grey plastic pots of shrubs, a small tree, a watering can.
    const G = ROOF_GARDEN;
    rp(pbox('a', 'paint', 0xe6e4dc, [G.x0 + 0.04, 0, G.z0 + 0.05], [G.x0 + 0.36, 0.22, G.z0 + 0.6]));
    rp(pbox('a', 'paint', 0x3a2e24, [G.x0 + 0.06, 0.2, G.z0 + 0.07], [G.x0 + 0.34, 0.215, G.z0 + 0.58]));
    col([G.x0 + 0.04, 0, G.z0 + 0.05], [G.x0 + 0.36, 0.22, G.z0 + 0.6], 'garden_box', 'wood');
    for (let k = 0; k < 12; k++) {
      const x = G.x0 + 0.09 + 0.22 * fhash(41, k);
      const z = G.z0 + 0.1 + 0.45 * fhash(42, k);
      rp(pcyl('a', 'paint', k % 3 ? 0x6a9a4a : 0x88b060, [x, 0.21, z], [x + 0.04 * (fhash(43, k) - 0.5), 0.38 + 0.1 * fhash(44, k), z + 0.04 * (fhash(45, k) - 0.5)], 0.006, 4));
    }
    const pots: Array<[number, number, number, number, number]> = [
      [0.47, 11.78, 0.13, 0.25, 0xa8603e],
      [0.74, 11.98, 0.1, 0.19, 0x6a6e70],
      [0.5, 12.3, 0.14, 0.3, 0xa8603e],
      [0.76, 12.5, 0.09, 0.17, 0xb87050],
    ];
    for (const [i, [x, z, r, h, c]] of pots.entries()) {
      rp(pb.cyl('paint', c, r, r * 0.78, h, { at: [x, h / 2, z] }, 10));
      rp(pb.cyl('paint', c, r * 1.1, r * 1.1, 0.03, { at: [x, h - 0.015, z] }, 10));
      rp(pb.cyl('paint', 0x3a2e24, r * 0.95, r * 0.95, 0.01, { at: [x, h - 0.01, z] }, 10));
      col([x - r, 0, z - r], [x + r, h, z + r], 'garden_pot', 'wood');
      const green = [0x5e7a4c, 0x6e8a52, 0x4e6a42, 0x7a9058][i] as number;
      if (i === 2) {
        // A small maple: a thin trunk and three crowns.
        rp(pcyl('a', 'wood', 0x5a4434, [x, h, z], [x + 0.03, h + 0.45, z - 0.02], 0.015, 5));
        for (const [ox, oy, oz, rr] of [[0.0, 0.5, 0.0, 0.16], [0.09, 0.42, 0.06, 0.12], [-0.06, 0.4, -0.07, 0.11]] as const) rp(psph('a', 'paint', 0x8a9a48, [x + ox, h + oy, z + oz], rr, 6));
      } else {
        rp(psph('a', 'paint', green, [x, h + r * 0.7, z], r * 1.35, 6));
        rp(psph('a', 'paint', green, [x + r * 0.4, h + r * 1.2, z - r * 0.3], r * 0.9, 6));
      }
    }
    // The watering can (green plastic) by the box.
    rp(pcyl('a', 'plastic', 0x4a8a5a, [0.78, 0, 11.32], [0.78, 0.17, 11.32], 0.065, 10));
    rp(pcyl('a', 'plastic', 0x4a8a5a, [0.78, 0.05, 11.38], [0.78, 0.2, 11.52], 0.011, 5));
    rp(pbox('a', 'plastic', 0x3a7a4a, [0.765, 0.17, 11.26], [0.795, 0.23, 11.38]));
    col([0.715, 0, 11.255], [0.845, 0.17, 11.385], 'garden_can', 'wood');
  }

  // ---- The east block (P4-019, `east.ts`): roof D, the crossing, the canyon, the maze, the billboard and its catwalk, the
  // neon sign, Mori's block and room, the Kurosawa tower.
  const motion = lightMotionFor(root);
  if (hasDom) await ensureSignageFonts();
  const east = await buildEast({
    root,
    kit,
    propKit,
    night,
    rainy,
    hasDom,
    shadowsOn,
    motion,
    mats: { parapet: parapetMat, wall: wallMat, far: farMats[0], canyon: canyonMat, tank: tankMat },
    facade,
    sheetColors: [SHEET.white, SHEET.blue, SHEET.towel, SHEET.white, SHEET.towel2],
    sheet,
    colliders,
    practicals,
    geosOwn,
    disposers,
    mesh,
    tbox,
    col,
    cylCol,
    pbox: (lv, mat, color, min, max) => pbox(lv, mat, color, min, max),
    pcyl: (lv, mat, color, a, c, r, seg) => pcyl(lv, mat, color, a, c, r, seg),
    psph: (lv, mat, color, at, r, seg) => psph(lv, mat, color, at, r, seg),
    pb,
    parapet: parapetAt,
    spikes: (x0, z0, x1, z1, y) => spikes('a', x0, z0, x1, z1, y),
    point,
    sconce,
  });

  await ctx.slice?.();

  // ---- Small things (the small detail rule): caps, butts, pull tabs, coins, bricks, a bucket, a mop, cable coils, pots.
  const place: Placement[] = [];
  place.push({ id: 'bucket', pos: [4.6, 0, 6.2], yaw: 0.3 });
  place.push({ id: 'crate_beer', pos: [7.6, 0, 7.9], yaw: 0.2 });
  place.push({ id: 'crate_beer', pos: [10.2, ROOF_B.y, 9.4], yaw: 1.3 });
  place.push({ id: 'cable_coil', pos: [12.8, ROOF_B.y, 1.0], yaw: 0.4 });
  place.push({ id: 'cable_coil', pos: [20.2, 0, 2.6], yaw: 1.1 });
  place.push({ id: 'brick_stack', pos: [6.6, 0, 6.2], yaw: 0.1 });
  place.push({ id: 'brick', pos: [11.8, ROOF_B.y, 5.2], yaw: 0.6 });
  place.push({ id: 'drum_steel', pos: [22.6, 0, 1.0], yaw: 0.0 });
  place.push({ id: 'bucket', pos: [14.0, ROOF_B.y, 12.8], yaw: 1.2 });
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  for (const [x, z] of [[2.6, 1.6], [3.4, 3.1], [4.6, 2.2], [6.2, 3.4], [7.1, 1.4], [2.9, 4.6], [5.6, 8.2], [3.8, 8.6], [6.6, 5.0]] as const) sm('cigarette_butt', x, 0, z, x * 2.1);
  for (const [x, z, c] of [[2.3, 2.4, 0xc8281f], [5.1, 3.8, 0xd8c040], [7.4, 2.6, 0xe8e0d0], [3.2, 7.9, 0xc8281f], [6.9, 8.6, 0xd8c040]] as const) sm('bottle_cap', x, 0, z, x, c);
  for (const [x, z] of [[4.1, 4.4], [7.7, 5.5], [2.4, 3.6]] as const) sm('pull_tab', x, 0, z, z * 1.3);
  for (const [x, z] of [[3.0, 2.8], [6.4, 1.8]] as const) sm('coin', x, 0, z, x * 1.7);
  sm('paper_scrap', 4.9, 0, 6.9, 0.8);
  sm('can_crushed', 7.2, 0, 6.6, 1.4);
  // Roof B.
  for (const [x, z] of [[10.6, 2.0], [11.6, 4.6], [12.4, 2.8], [13.2, 3.6], [14.6, 1.6], [11.2, 7.4], [12.6, 9.6]] as const) sm('cigarette_butt', x, ROOF_B.y, z, x * 1.9);
  for (const [x, z, c] of [[10.9, 3.2, 0xc8281f], [13.9, 2.4, 0xe8e0d0], [12.0, 6.2, 0xd8c040], [14.4, 4.9, 0xc8281f]] as const) sm('bottle_cap', x, ROOF_B.y, z, x, c);
  sm('pull_tab', 12.9, ROOF_B.y, 5.0, 0.6);
  sm('coin', 13.4, ROOF_B.y, 2.0, 0.2);
  sm('can_drink', 10.4, ROOF_B.y, 10.4, 1.1);
  // The machine room roof and roof C.
  for (const [x, z] of [[13.4, 9.6], [14.9, 9.2], [12.8, 11.8]] as const) sm('cigarette_butt', x, MACHINE.top, z, x * 1.3);
  sm('bottle_cap', 13.9, MACHINE.top, 10.2, 0.4, 0xd8c040);
  sm('pull_tab', 15.1, MACHINE.top, 9.7, 0.9);
  for (const [x, z] of [[19.4, 9.4], [20.2, 11.2], [21.9, 9.1], [19.9, 7.6], [22.4, 12.0]] as const) sm('cigarette_butt', x, 0, z, x * 2.7);
  for (const [x, z, c] of [[20.5, 8.6, 0xc8281f], [19.6, 10.9, 0xe8e0d0], [22.1, 10.4, 0xd8c040]] as const) sm('bottle_cap', x, 0, z, x, c);
  sm('coin', 21.0, 0, 9.0, 0.5);
  sm('paper_scrap', 22.6, 0, 8.2, 0.4);
  // P4-020: dry leaves blown up onto the roofs from the street trees, lying along the parapets' feet and in the corners.
  for (const [x, y, z, yaw] of ROOFTOPS_LEAVES) sm('leaf_dry', x, y, z, yaw);
  {
    // P7-177: roof A's walkway: two rows of pale concrete pavers from the ladder top to the hut's door step (5 mm proud, no
    // collider: never a step), one cracked, one missing, the tones varied, never over a small thing lying on the tar.
    for (let z = 0.42, k = 0; z < HUT.door.z0 - 0.35; z += 0.42, k++) {
      for (const [j, x] of [2.78, 3.2].entries()) {
        const q = fhash(51, k, j);
        if (q < 0.06) continue;
        if (smalls.some((p) => p.pos[1] === 0 && p.pos[0] > x - 0.04 && p.pos[0] < x + 0.43 && p.pos[2] > z - 0.04 && p.pos[2] < z + 0.43)) continue;
        // Nor over a rain or morning puddle (the water lies where slabs are missing).
        if (ROOFTOPS_PUDDLES.top.some((w) => x < w.x + w.rx + 0.05 && x + 0.39 > w.x - w.rx - 0.05 && z < w.z + w.rz + 0.05 && z + 0.39 > w.z - w.rz - 0.05)) continue;
        // In the walls' concrete (textured slabs, never flat white sheets; merged with the walls: no draw call).
        tbox([x, 0, z], [x + 0.39, 0.005, z + 0.39], wallMat, 'paver', null);
        roofPieces++;
        if (q > 0.9) rp(pbox('a', 'paint', 0x4a4844, [x + 0.05, 0.005, z + 0.18], [x + 0.34, 0.006, z + 0.195]));
      }
    }
  }
  // P7-276: the parapets' feet, the hut's smoking corner, roof B's pots and hose, roof C's tarp (`dressing.ts`).
  const dressDecals: DecalPlacement[] = [];
  roofPieces += dressRooftops(
    {
      pbox: (lv, mat, color, min, max) => pbox(lv, mat, color, min, max),
      pcyl: (lv, mat, color, a, c, r, seg) => pcyl(lv, mat, color, a, c, r, seg),
      psph: (lv, mat, color, at, r, seg) => psph(lv, mat, color, at, r, seg),
      pa: pb,
      pbB,
      col,
      place,
      smalls,
      decals: dressDecals,
    },
    { dry: !rainy },
  );
  place.push(...east.place);
  smalls.push(...east.smalls);
  // P4-020 reacting clutter (P2B-029): the caps, butts, tabs, coins, scraps and leaves lying on the open roofs (roof A, C and
  // D at 0, roof B, the machine room's roof) move when the rat brushes them; the rest (on the tank, the plank, the catwalk,
  // the street) stay in the batch.
  const onRoof = (p: Placement): boolean => {
    const [x, y, z] = p.pos;
    const inR = (r: Roof): boolean => x > r.x0 + 0.15 && x < r.x1 - 0.15 && z > r.z0 + 0.15 && z < r.z1 - 0.15;
    if (y === 0) return inR(ROOF_A) || inR(ROOF_C) || inR(ROOF_D);
    if (y === ROOF_B.y) return inR(ROOF_B);
    return y === MACHINE.top && x > MACHINE.x0 + 0.1 && x < MACHINE.x1 - 0.1 && z > MACHINE.z0 + 0.1 && z < MACHINE.z1 - 0.1;
  };
  const loose = splitClutter(smalls.filter(onRoof));
  const clutterSet = new ClutterSet(propKit, loose.reactive, { seed: ID });
  for (const g of clutterSet.groups.values()) root.add(g);
  disposers.push(() => clutterSet.dispose());
  const batch = new PropBatch(propKit, { origin: [-6, -8], cell: 30 });
  batch.placeAll([...place, ...smalls.filter((p) => !onRoof(p)), ...loose.rest]);
  // P7-361: the props' parts and their merge spread over frames in a background build (one 0.43 s stretch on a phone).
  await batch.prebuild(ctx.slice);
  const batched = await batch.buildSliced(ctx.slice);
  root.add(batched.group);
  disposers.push(() => batched.dispose());
  colliders.push(...batched.colliders);
  // Decals: bird droppings and crow feathers on the open roofs, grime, rust streaks down the tank and the stand.
  const decals = new DecalBatch(30, [-6, -8]);
  const dg = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y + 0.002, z], yaw, scale, orient: 'ground' });
  // P7-177: the tar patches; until their art is delivered the grime smudge stands in, toned to old tar (the patch's
  // placeholder is a hard near black square that reads as a gap at a rat height grazing angle).
  const patchArt = assets.getImageUrl('decal_roof_tar_patch') !== null;
  const tarPatches: DecalPlacement[] = (
    [
      [6.6, 0, 2.1, 0.4, 1.6],
      [1.5, 0, 3.9, 1.7, 1.2],
      [5.3, 0, 10.5, 2.6, 1.4],
      [7.9, 0, 6.9, 0.9, 1.0],
      [10.6, ROOF_B.y, 4.1, 1.1, 1.3],
      [20.1, 0, 6.1, 2.2, 1.8],
      [22.1, 0, 2.9, 0.3, 1.2],
      [19.7, 0, 12.4, 1.4, 1.1],
    ] as const
  ).map(([x, y, z, yaw, sc]) => (patchArt ? dg('decal_roof_tar_patch', x, y, z, yaw, sc) : { ...dg('decal_grime_smudge', x, y, z, yaw, sc * 1.1), tint: 0x3a3836, opacity: 0.7 }));
  decals.addAll([
    dg('decal_bird_dropping_roof', 3.6, 0, 2.6, 0.3, 0.4),
    dg('decal_bird_dropping_roof', 6.1, 0, 4.4, 1.9, 0.35),
    dg('decal_bird_dropping_roof', 11.4, ROOF_B.y, 2.4, 0.8, 0.4),
    dg('decal_bird_dropping_roof', 14.4, MACHINE.top, 9.8, 2.6, 0.38),
    dg('decal_bird_dropping_roof', 20.8, 0, 8.8, 1.2, 0.4),
    dg('decal_crow_feathers', 5.0, 0, 3.0, 1.1, 0.45),
    dg('decal_crow_feathers', 12.2, ROOF_B.y, 3.6, 2.4, 0.4),
    dg('decal_crow_feathers', 14.6, MACHINE.top, 10.9, 0.4, 0.42),
    dg('decal_crow_shiny_things', 14.85, MACHINE.top, 10.95, 0.9, 0.36),
    dg('decal_grime_smudge', 2.2, 0, 1.0, 1.0, 1.0),
    dg('decal_grime_smudge', 8.0, 0, 4.6, 2.2, 0.9),
    dg('decal_grime_smudge', 13.0, ROOF_B.y, 4.4, 0.6, 1.0),
    dg('decal_cigarette_butts', 20.4, 0, 12.4, 0.7, 0.4),
    dg('decal_puddle_oil', 11.0, ROOF_B.y, 6.0, 0.5, 0.6),
    // P7-177: tar repair patches on the tar roofs and the coat, grime round the garden.
    ...tarPatches,
    dg('decal_grime_smudge', 0.62, 0, 11.9, 0.4, 0.9),
    { id: 'decal_rust_streak', pos: [13.75, STAND.top + 0.7, TANK.z0 - 0.004], yaw: Math.PI, scale: 0.7, orient: 'wall', tint: 0x8a7a6a, opacity: 0.6 },
    { id: 'decal_rust_streak', pos: [ROOF_A.x1 + 0.004, -0.4, 6.6], yaw: HALF_PI, scale: 0.9, orient: 'wall', tint: 0x6a5a4a, opacity: 0.5 },
    ...east.decals,
    ...facadeDecals,
    ...dressDecals,
  ]);
  await ctx.slice?.();
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());
  await ctx.slice?.();

  // ---- P7-252, P7-261: Kurohama round the roofs as real low poly geometry in depth layers (`skyline.ts`: five rows of
  // city blocks with roof clutter and neon, the bay with boats and an anchored freighter, the Kurosawa tower's
  // waterfront, the lit container terminal and its cranes and ships, the far shore, the bridge's lamp string, the hills'
  // lights, mist bands), lit in its vertex colours with window grids from a shared atlas: two draws, no lights, no bake.
  // It replaced the painted skyline ring (`backdrop_city_day`, `_dusk`, `_night`). In fog it is not built: fogged at 50
  // to 95 m it drew flat pale shapes on a darker sky; the fog takes the distance instead.
  if (variant.weather !== 'fog') {
    const time = skyTime(variant.time);
    const sky = buildSkyline(time);
    const winTex = windowAtlas(time);
    const cityMat = skylineMaterial(winTex, time, sky.veil);
    const glowTex = glowAtlas();
    const glowMat = glowMaterial(glowTex);
    glowMat.name = 'rt_skyline_glow';
    const city = new THREE.Mesh(sky.plain, cityMat);
    city.name = 'rooftops_skyline';
    const glows = new THREE.Mesh(sky.glows, glowMat);
    glows.name = 'rooftops_skyline_glow';
    for (const m of [city, glows]) {
      m.userData['reflectCard'] = false;
      m.castShadow = false;
      m.receiveShadow = false;
      root.add(m);
    }
    disposers.push(() => {
      sky.plain.dispose();
      sky.glows.dispose();
      cityMat.dispose();
      glowMat.dispose();
      winTex.dispose();
      glowTex.dispose();
    });
  }

  await ctx.slice?.();
  // ---- Lights (night: on; day: off).
  const hutLamp = sconce([HUT.x1 + 0.01, 2.25, (HUT.door.z0 + HUT.door.z1) / 2], HALF_PI, LIGHTS.hut);
  sconce([3.4, 0.82, ROOF_A.z0 + t + 0.01], 0, LIGHTS.ladder);
  const canopyBulb = point([5.2, 1.58, 12.9], LIGHTS.canopy, 'rt_canopy_bulb');
  pb.cyl('metal', 0x1a1a1a, 0.003, 0.003, CANOPY.y - 1.64, { at: [5.2, (CANOPY.y + 1.64) / 2, 12.9] }, 4);
  psph('a', 'glow', 0xb89a70, [5.2, 1.62, 12.9], 0.028, 10);
  const doorLamp = sconce([MACHINE.x0 - 0.01, ROOF_B.y + 2.2, 9.45], -HALF_PI, LIGHTS.machineDoor);
  const sodiumLamp = sconce([SODIUM_X, ROOF_B.y + 2.0, MACHINE.z0 - 0.01], Math.PI, LIGHTS.sodium);
  // A caged work lamp on a short post on the machine room's roof (Karasu's dish and the cable's start).
  pbox('b', 'enamel', 0x3a3e44, [13.6, MACHINE.top, 9.25], [13.64, MACHINE.top + 0.6, 9.29]);
  pbox('b', 'enamel', 0x3a3e44, [13.55, MACHINE.top, 9.2], [13.69, MACHINE.top + 0.02, 9.34]);
  psph('b', 'glow', 0xb8a080, [13.62, MACHINE.top + 0.64, 9.27], 0.03, 10);
  point([13.62, MACHINE.top + 0.66, 9.2], LIGHTS.work, 'rt_work_lamp');
  point([MAST.x, 2.5, MAST.z - MAST.half - 0.2], LIGHTS.mast, 'rt_mast_flood');

  // ---- P4-020 look and life (render only; the gem reads only the lights and the sky shade).
  // The laundry of both blocks in the region's wind (one mesh, its own cloth material; the lines, the pegs and the maze's
  // sheet colliders stay put). A gust over the cable gap snaps them too (`windGustSync`).
  const windMesh = wind.addMesh(laundry, kit.track(sheetMaterial()), 'rt_wind_laundry', shadowsOn);
  if (windMesh) root.add(windMesh);
  disposers.push(() => wind.dispose());
  // Glare (dusk and night: the lamps are off by day): the wall lamps a rat height camera looks up into, the canopy's bare
  // bulb, the maze's bulb. At most 2 (Medium) or 3 (High) at once.
  const glare: GlareSource[] = [];
  const glareAt = (id: string, at: V3, light: THREE.Light | null, l: { color: number; cd: number }, g: Omit<GlareSource, 'id' | 'at' | 'color' | 'light' | 'lightBase'>): void => {
    glare.push({ id, at, color: l.color, ...g, ...(light ? { light, lightBase: l.cd } : {}) });
  };
  glareAt('rt_glare_hut', [HUT.x1 + 0.15, 2.25, (HUT.door.z0 + HUT.door.z1) / 2], hutLamp, LIGHTS.hut, ROOFTOPS_GLARE.sconce);
  glareAt('rt_glare_door', [MACHINE.x0 - 0.15, ROOF_B.y + 2.2, 9.45], doorLamp, LIGHTS.machineDoor, ROOFTOPS_GLARE.sconce);
  glareAt('rt_glare_sodium', [SODIUM_X, ROOF_B.y + 2.0, MACHINE.z0 - 0.15], sodiumLamp, LIGHTS.sodium, ROOFTOPS_GLARE.sconce);
  glareAt('rt_glare_canopy', [5.2, 1.6, 12.9], canopyBulb, LIGHTS.canopy, ROOFTOPS_GLARE.bulb);
  // P4-021: the east block's lamps a rat height camera looks into at night: the maze's bulb, Mori's window lamp, the neon's
  // face (a wide pink source seen from the catwalk and the roof in front of it).
  const lightNamed = (name: string): THREE.Light | null => (root.getObjectByName(name) as THREE.Light | undefined) ?? null;
  if (night) {
    glareAt('rt_glare_maze', [31.4, 1.8, 8.2], lightNamed('rt_maze_bulb'), EAST_LIGHTS.maze, ROOFTOPS_GLARE.bulb);
    glareAt('rt_glare_window', [MORI_BLD.x0 - 0.15, MORI_WIN.head + 0.32, MORI_WIN.z1 + 0.18], null, EAST_LIGHTS.window, ROOFTOPS_GLARE.sconce);
    glareAt('rt_glare_neon', [(NEON.x0 + NEON.x1) / 2, NEON.hingeY + NEON.h / 2, NEON.hingeZ - NEON.depth / 2 - 0.2], lightNamed('rt_neon_light'), { color: EAST_LIGHTS.neon.color, cd: EAST_LIGHTS.neonDrawn.cd }, ROOFTOPS_GLARE.neon);
  }
  // P4-021 light shafts at night in fog (render only): every lamp's cone of lit haze, the neon's pink box over the catwalk's
  // bay. Night fog only (dusk is clear, day has no lamps, the rain has its own layers).
  const volumeK = variant.time === 'night' ? (ROOFTOPS_VOLUME_STRENGTH as Partial<Record<string, number>>)[variant.weather] ?? 0 : 0;
  const volumes: LightVolume[] = [];
  if (volumeK > 0) {
    const V = ROOFTOPS_VOLUMES;
    const vol = (id: string, kind: keyof typeof V, from: V3, dir: V3, color: number, extra: Partial<LightVolume> = {}): void => {
      const base = V[kind] as Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>;
      volumes.push({ ...base, id, from, dir, color, strength: base.strength * volumeK, ...extra } as LightVolume);
    };
    const hutDoorZ = (HUT.door.z0 + HUT.door.z1) / 2;
    vol('rt_vol_hut', 'sconce', [HUT.x1 + 0.14, 2.2, hutDoorZ], [0.22, -1, 0], LIGHTS.hut.color, { length: 2.25 });
    vol('rt_vol_door', 'sconce', [MACHINE.x0 - 0.14, ROOF_B.y + 2.15, 9.45], [-0.22, -1, 0], LIGHTS.machineDoor.color, { length: 2.1 });
    vol('rt_vol_sodium', 'sconce', [SODIUM_X, ROOF_B.y + 1.95, MACHINE.z0 - 0.14], [0, -1, -0.22], LIGHTS.sodium.color, { length: 1.95 });
    vol('rt_vol_canopy', 'bulb', [5.2, 1.56, 12.9], [0, -1, 0], LIGHTS.canopy.color, { length: 1.55 });
    vol('rt_vol_maze', 'bulb', [31.4, 1.76, 8.2], [0, -1, 0], EAST_LIGHTS.maze.color, { length: 1.75 });
    vol('rt_vol_mast', 'flood', [MAST.x, 2.45, MAST.z - MAST.half - 0.24], [0, -0.55, -1], LIGHTS.mast.color);
    {
      const from: V3 = [MORI_BLD.x0 - 0.3, MORI_WIN.head + 0.27, MORI_WIN.z1 + 0.18];
      const t = WINDOW_SPOT.target;
      vol('rt_vol_window', 'sconce', from, [t[0] - from[0], t[1] - from[1], t[2] - from[2]], EAST_LIGHTS.window.color, { length: 1.9 });
    }
    vol('rt_vol_canyon', 'flood', [31.6, 2.05, CANYON.z1 - 0.14], [0, -0.5, -1], EAST_LIGHTS.canyonHigh.color, { length: 3.6, radius: [0.08, 1.3] });
    vol('rt_vol_board', 'flood', [30.3, BOARD.y1 + 0.2, BOARD.z - 0.95], [0, -1, 0.3], EAST_LIGHTS.flood.color, { length: 2.8, radius: [0.14, 1.5], motes: 0.3 });
    // The neon: haze lit pink in front of its face, out over the bay and the roof under it.
    vol('rt_vol_neon', 'neon', [(NEON.x0 + NEON.x1) / 2, NEON.hingeY + NEON.h / 2, NEON.hingeZ - NEON.depth / 2 - 0.04], [0, -0.2, -1], EAST_LIGHTS.neon.color, { side: [1, 0, 0], up: [0, 1, -0.2] });
  }
  // P4-021 drips in rain (render only, one draw): the shed's downpipe and the canopy's gutter spout (a steady stream in heavy
  // rain), the hut's hood, the tank stand's deck, the billboard's foot onto the catwalk and the catwalk's edge onto roof D. In
  // fog the tank's lid sweats a slow drip onto its stand (condensation).
  const drips: DripEmitter[] = [];
  if (rainy) {
    drips.push(
      { id: 'rt_drip_downpipe', pos: [SHED.x1 + 0.06, ROOF_B.y + 0.1, SHED.z0 + 0.05], height: 0.096, rate: 1.4, heavy: 1.6, ring: 0.07, weather: 'wet', stream: 'heavy', sfx: 'sfx_drip_gutter', hear: 4 },
      { id: 'rt_drip_canopy_gutter', pos: [CANOPY.x1 + 0.06, CANOPY.y - 0.04, CANOPY.z0 - 0.12], height: CANOPY.y - 0.044, rate: 1.6, heavy: 1.7, ring: 0.06, weather: 'wet', stream: 'heavy', sfx: 'sfx_drip_gutter', hear: 5 },
      { id: 'rt_drip_hut_hood', pos: [HUT.x1 + 0.48, HUT.door.h + 0.08, (HUT.door.z0 + HUT.door.z1) / 2], height: HUT.door.h + 0.076, rate: 1.3, heavy: 1.6, lanes: 3, lanesRain: 2, spread: 0.32, ring: 0.04, weather: 'wet', sfx: 'sfx_drip_gutter', hear: 3 },
      { id: 'rt_drip_stand', pos: [14.0, STAND.top - 0.06, STAND.z0 - 0.01], height: STAND.top - 0.064 - ROOF_B.y, rate: 1.1, heavy: 1.6, lanes: 3, lanesRain: 2, spread: 0.7, ring: 0.04, weather: 'wet', hear: 3 },
      { id: 'rt_drip_board', pos: [30.3, BOARD.y0 - 0.01, BOARD.z - 0.03], height: BOARD.y0 - 0.014 - CATWALK.top, rate: 2.0, heavy: 1.6, lanes: 3, lanesRain: 2, spread: 2.2, ring: 0.035, weather: 'wet', hear: 3 },
      { id: 'rt_drip_catwalk', pos: [32.2, CATWALK.top - 0.12, CATWALK.z0 - 0.01], height: CATWALK.top - 0.124, rate: 1.8, heavy: 1.6, lanes: 3, lanesRain: 2, spread: 2.4, ring: 0.05, weather: 'wet', hear: 3 },
    );
  } else if (variant.weather === 'fog') {
    drips.push({ id: 'rt_drip_tank_sweat', pos: [13.55, TANK.top - 0.02, TANK.z0 - 0.012], height: TANK.top - 0.024 - STAND.top, rate: 0.35, lanes: 2, spread: 0.5, ring: 0.025, sfx: 'sfx_drip_ac', hear: 3 });
  }
  // P4-021 puddles on the wet roofs in rain (one set a floor; env reflections only: a planar set would redraw the city), the
  // biggest under the neon sign on roof D (its pink and cyan in the water).
  const puddleFoley: FoleySpot[] = [];
  if (rainy) {
    for (const [spots, y, name] of [[ROOFTOPS_PUDDLES.top, 0, 'rt_puddles'], [ROOFTOPS_PUDDLES.b, ROOF_B.y, 'rt_puddles_b']] as const) {
      const set = createPuddleSet({ ...ctx.quality, planarPuddles: false }, spots, { y: y + 0.003, opacity: 0.62, reflectTint: 0xc0c4d0, tint: 0x30363e });
      set.name = name;
      root.add(set);
      geosOwn.push(set.geometry);
      const r = set as THREE.Mesh & { dispose?: () => void };
      if (typeof r.dispose === 'function') disposers.push(() => r.dispose?.());
      for (const p of spots) puddleFoley.push({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, yaw: p.yaw ?? 0, surface: 'water' });
    }
  }
  // Moths at the lamps by dusk and night (none by day, none in the rain: they shelter).
  const creatures: CreatureSpec | undefined = night && !rainy
    ? {
        moths: [
          { id: 'rt_hut_moths', at: [HUT.x1 + 0.17, 2.24, (HUT.door.z0 + HUT.door.z1) / 2], radius: 0.26, count: 7, size: 0.034, lit: 0xffd8a8, min: [HUT.x1 + 0.06, 1.8, 5.8], max: [HUT.x1 + 0.7, 2.6, 6.7] },
          { id: 'rt_sodium_moths', at: [SODIUM_X, ROOF_B.y + 1.98, MACHINE.z0 - 0.17], radius: 0.28, count: 7, size: 0.034, lit: 0xffc080, min: [SODIUM_X - 0.45, ROOF_B.y + 1.5, MACHINE.z0 - 0.75], max: [SODIUM_X + 0.45, ROOF_B.y + 2.4, MACHINE.z0 - 0.06] },
          { id: 'rt_canopy_moths', at: [5.2, 1.56, 12.9], radius: 0.24, count: 6, size: 0.032, lit: 0xffe0b0, min: [4.7, 1.2, 12.4], max: [5.7, 1.68, 13.4] },
          { id: 'rt_maze_moths', at: [31.4, 1.78, 8.2], radius: 0.24, count: 6, size: 0.032, lit: 0xffd8a8, min: [30.9, 1.35, 7.7], max: [31.9, 2.2, 8.7] },
        ],
      }
    : undefined;
  // Steam off the ramen shop's kitchen exhaust below roof C (a galvanised mushroom vent), pale grey, drifting east.
  const steam: SteamEmitter[] = [{ id: 'rt_vent_steam', pos: [ROOFTOPS_VENT.x, ROOFTOPS_VENT.top + 0.03, ROOFTOPS_VENT.z], count: 7, period: 4.6, rise: 0.9, drift: [0.35, 0, 0.12], spread: 0.1, size: [0.06, 0.42], opacity: 0.12, albedo: 0xc8c8c4 }];
  // Foley spots (the bare tar under them): the loose tin sheet lying on roof A, the cast iron roof drain on roof B.
  const foleySpots: FoleySpot[] = [
    { x: ROOFTOPS_TIN.x, z: ROOFTOPS_TIN.z, rx: ROOFTOPS_TIN.w / 2, rz: ROOFTOPS_TIN.d / 2, yaw: ROOFTOPS_TIN.yaw, surface: 'metal' },
    { x: ROOFTOPS_DRAIN.x, z: ROOFTOPS_DRAIN.z, rx: 0.13, rz: 0.13, surface: 'metal' },
    ...puddleFoley,
  ];
  // Bake fills (bake only: no gem, no probes): by dusk the lamps' warm spill up the hut's and the machine room's walls and
  // the canopy's underside, the city's cold glow along the parapets' inner faces.
  if (night) {
    const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
      [[HUT.x1 + 0.3, 2.6, (HUT.door.z0 + HUT.door.z1) / 2], { color: 0xffc98e, intensity: 1.6, distance: 2.4, decay: 1.6 }],
      [[MACHINE.x0 - 0.3, ROOF_B.y + 2.5, 9.45], { color: 0xd8e4ff, intensity: 1.4, distance: 2.4, decay: 1.6 }],
      [[SODIUM_X, ROOF_B.y + 2.3, MACHINE.z0 - 0.3], { color: 0xffb060, intensity: 1.8, distance: 2.6, decay: 1.6 }],
      [[5.2, 1.45, 11.6], { color: 0xffd8a0, intensity: 1.2, distance: 2.6, decay: 1.6 }],
      // The street canyon 7.6 m down (M27: Mori's walk home): the shop fronts' and doorways' warm spill along its floor, the
      // last of the sky down its walls, so the lane reads from the roofs (lightcheck on rt_lane_*).
      ...([22.5, 26.5, 30.5, 34.5, 38.5, 42.5] as const).flatMap((x): Array<readonly [V3, BakeFill]> => [
        [[x, STREET_Y + 1.0, 15.6], { color: 0xffc890, intensity: 2.4, distance: 3.4, decay: 1.5 }],
        [[x + 2.0, STREET_Y + 3.6, 15.5], { color: 0x9aa4c8, intensity: 1.6, distance: 3.2, decay: 1.5 }],
        // The north front faces away from the low sun: its lower floors catch the doorways' warm light, its upper ones the
        // last of the sky over the canyon.
        [[x + 1.0, STREET_Y + 2.8, 16.3], { color: 0xffb880, intensity: 3.4, distance: 3.0, decay: 1.5 }],
        [[x + 1.0, -1.2, 16.2], { color: 0x8a94c0, intensity: 3.4, distance: 3.6, decay: 1.5 }],
      ]),
    ];
    for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'rt_bake_fill');
  }

  // ---- Actors: two crows circling the open roofs by day (night: roosting on the parapets), Karasu on his dish.
  const actors: ActorSpawn[] = [
    { kind: 'crow', id: 'crow_a', circle: { at: 'crow_circle_a', radius: 3.6, height: 7.6, dir: 1, phaseDeg: 40 }, roost: 'roost_a' },
    { kind: 'crow', id: 'crow_b', circle: { at: 'crow_circle_b', radius: 3.0, height: 7.8, dir: -1, phaseDeg: 220 }, roost: 'roost_b' },
    { kind: 'crow', id: 'karasu', look: 'karasu', npc: { at: 'karasu_perch' } },
  ];

  await ctx.slice?.();
  // ---- Merge: the hand built statics by material, the parts by surface (one draw per surface per builder).
  const merged = mergeStaticMeshes(root, statics, 'rooftops_static');
  await ctx.slice?.();
  geosOwn.push(...merged.geos);
  // P4-020 bake density (m between base bake vertices): the facades down to the street (the wall material) very coarse and
  // the roofs' skins and parapets moderate, so the bake's triangle budget (BAKE_PARAMS.maxAddedTriangles) is left for its
  // refine rounds round the covers (the outdoor units' pockets, the stands, the crates); the far blocks are not targets.
  const tessOf = new Map<THREE.Material, number>([[tarA, 1.2], [coatB, 1.2], [parapetMat, 1.6], [copingMat, 1.6], [wallMat, 4.0], [blockA, 4.0], [blockC, 4.0], [streetMat, 3.0], [canyonMat, 3.0], [kawaraMat, 1.2], [tankMat, 1.0]]);
  // P7-177: the neighbours' walls are not bake targets (as the one far material was).
  const notTargets = new Set<THREE.Material>([...farMats]);
  // The merged meshes and the statics left on their own (a material only one static uses is never merged).
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    if (notTargets.has(m.material as THREE.Material)) {
      delete m.userData['bake'];
      continue;
    }
    const tt = tessOf.get(m.material as THREE.Material);
    if (tt) m.userData['bakeTess'] = tt;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [b, y, tag] of [[pb, 0, 'a'], [pbB, ROOF_B.y, 'b'], [pbS, STREET_Y, 's']] as const) {
    if (b.parts.length === 0) continue;
    await ctx.slice?.();
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && tag !== 's';
      m.receiveShadow = true;
      m.name = `rt_${tag}_${mat}`;
      // P4-020: the roofs' parts are bake targets (contact shade, the lamps' spill by dusk); the street's are not.
      if (tag !== 's' && mat !== 'glass' && mat !== 'glow') {
        m.userData['bake'] = 'target';
        m.userData['bakeTess'] = 1.5;
      }
      root.add(m);
    }
  }

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(ROOFTOPS_ALL_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([-2.0, 6.5, -4.5], [10.0, -0.5, 7.0]),
    roof_a: pose([1.0, 0.4, 1.4], [7.5, 0.8, 9.0]),
    laundry: pose([2.4, 0.5, 8.6], [6.0, 1.2, 11.5]),
    roof_b: pose([9.6, -0.9, 1.0], [14.0, -0.4, 7.0]),
    cable: pose([14.6, 1.4, 9.0], [19.0, 0.8, 10.2]),
    east: pose([22.0, 6.0, -3.0], [32.0, 0.5, 7.0]),
    canyon: pose([25.0, 1.4, 13.2], [40.0, -6.0, 15.6]),
    catwalk: pose([27.0, 3.4, 0.4], [35.5, 3.2, 2.2]),
    mori_window: pose([36.4, 1.45, 13.0], [39.5, 1.2, 12.9]),
  };

  return {
    id: ID,
    root,
    colliders,
    navSources: [east.navFloor],
    anchors,
    cameraPoses,
    // ladder_top also lists the arcade's roof walkway in regions.json; the alley's ladder goes first (a plain walk-on link
    // at the alley's ladder foot, the climb under the loading cover: decisions.md 2026-10-22 P4-018).
    // P4-022: the antenna links to the shrine (its eave cable comes up here; a trip down arrives on the shrine's eaves).
    links: [{ to: 'back_alley', via: 'ladder_top' }, { to: 'inari_shrine', via: 'antenna' }],
    poles: [...ROOFTOPS_POLES, ...EAST_POLES],
    balanceLines: [...ROOFTOPS_BALANCE, ...EAST_BALANCE],
    slides: ROOFTOPS_SLIDES,
    launchers,
    gusts: ROOFTOPS_GUSTS,
    gnawables: east.gnawables,
    actors,
    // P4-013: the canyon's pedestrian lanes (a mission or a staging call puts walkers on them; none at load).
    crowd: { lanes: canyonLanes(), seed: 'rooftops' },
    // P4-008: where Shiro's feet may be (M30).
    catNav: rooftopsCatNav(),
    lightMotion: motion,
    practicals,
    shadow: { center: new THREE.Vector3(10, 0, 7), halfSize: 9, follow: true },
    groundY: 0,
    ...(night ? { exposureBoost: LK.exposureBoost } : {}),
    look: LK.look,
    aoScale: LK.aoScale,
    ...(LK.bake[variant.time] ? { bakeLook: LK.bake[variant.time] } : {}),
    // P4-020: the gem's ambient under cover (the canopy, the outdoor units, the tank stands) drops with the sky it sees.
    skyShade: LK.skyShade,
    rim: { color: 0xb4bccb, scale: 0.85 },
    // P4-020: open air over the roofs (the driest space, a parapet's bounce, a faint slap off the far blocks).
    reverb: 'rooftop',
    // P4-021: at night in the rain the wet roofs mirror the city's glow and the neon (`city`), not the neon kind's cyan strip.
    ...(variant.time === 'night' && rainy ? { env: 'city' as const } : {}),
    wind,
    glare,
    steam,
    ...(volumes.length ? { volumes } : {}),
    ...(drips.length ? { drips } : {}),
    ...(creatures ? { creatures } : {}),
    clutter: clutterSet,
    foleySpots,
    stepActors: (dt) => east.step(dt),
    // P4-034: the tilting neon sign carries a rat on its top (M30's stay gnawed from the clamp).
    carryRat: (feet) => east.carryRat(feet),
    onPhysics: (api) => east.onPhysics(api),
    cutsceneStage: (args, o) => {
      void o;
      east.stage(args);
    },
    update: (t, _dt, look) => {
      motion.update(t);
      wind.update(t);
      east.update(look.lighting.practicals);
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'rooftopsSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // P7-177: the day dressing's counts (facade pieces, roof pieces, facade decals).
      if (cmd === 'rooftopsDress') return { pieces: facadePieces + roofPieces, facades: facadePieces, roof: roofPieces, decals: facadeDecals.length };
      const e = east.debug(cmd, args);
      if (e !== undefined) return e;
      if (cmd !== 'rooftopsInfo') return undefined;
      return { id: ID, routes: { ...ROUTES, ...EAST_ROUTES }, gaps: { bc: GAP_BC, cd: GAP_CD }, smalls: smalls.length, props: place.length, colliders: colliders.length, street: STREET_Y };
    },
    dispose: () => {
      east.dispose();
      for (const fn of disposers) fn();
      for (const g of partGeos) g.dispose();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      propKit.dispose();
    },
  };
}

export { ROOFTOPS_PUDDLES } from './layout';
export const rooftops: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
