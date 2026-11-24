import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../../core/events';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionPhysicsApi, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import type { Practical } from '../../../render/materials';
import type { RegionLook } from '../../../render/look';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import type { BakeLookTweak } from '../../../render/bake';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import { lightMotionCalm } from '../../../render/lightMotion';
import { atmosphereClock } from '../../../render/atmosphere';
import { PropKit } from '../../prefabs/propKit';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { EXT_AXIS_Z, EXT_R, fireExtinguisher } from '../../prefabs/library/fireExtinguisher';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import { buildGasChambers, gasChamberSpecs } from '../../prefabs/gasChamber';
import { buildKujoCageMesh } from '../../raid/kujoCage';
import { coveredBy, type CoverBox, type CoverCamera } from '../koban/coverage';
import { DrainStorm, type StormLightSpec } from '../storm_drains/storm';
import { PRISONER_LOOKS as LINE_LOOKS } from '../../../actors/prisoner/prisonerLine';
import { CageDoors, type CageDoor } from './cageDoors';
import { cornerLampPool, DOCK_LAMPS, dressKujo } from './dressing';
import { buildPart2, type Part2 } from './part2';
import { CagedRats } from './prisoners';
import {
  APRON,
  BELT,
  BENCH,
  BLD,
  BRANCH,
  BRANCH_X,
  BUNDLE_R,
  CABINETS,
  CAGE_H,
  CAGE_W,
  CAGES,
  CEIL,
  CHAMBERS,
  CONSOLE,
  COUNTER_S,
  CRATE_HI,
  CRATE_LO,
  DOCK_DOOR,
  DOCK_LINE,
  DOOR_H,
  FAN_BOX,
  GAS,
  HALF_PI,
  HALL,
  HALL_DOOR,
  HATCH,
  HOLE_GC,
  HOLE_LG,
  HOOD,
  HOSE,
  JBOX,
  KUJO_ANCHORS,
  KUJO_BALANCE,
  KUJO_CAMERAS,
  KUJO_HIDE_SPOTS,
  KUJO_POLES,
  KUJO_SQUEEZE,
  LAB,
  MONITORS,
  OFFICE,
  PLANT,
  RACK_TOP,
  RACKS,
  ROLL_DOOR,
  ROUTES,
  SERVICE_DOOR,
  SHELF,
  SKYLIGHTS,
  SLOT,
  STACK,
  STACK_DOOR,
  SUITS,
  TABLE,
  TETSU_TABLE,
  TIERS,
  TRAY_E,
  TRAY_HOLE,
  TRAY_N,
  TRAY_W,
  TRUNK,
  TRUNK_Z,
  VESTIBULE,
  W_GC,
  W_GN,
  W_GS,
  W_LG,
  W_N,
  WALL,
  YARD,
  cageSlots,
  cctvDrawnFrom,
  type Rack,
} from './layout';
import { QUALITY_PRESETS, type QualityPreset } from '../../../render/quality';
import { texAnisotropy } from '../../../render/textureQuality';

const ID = 'kujo_facility';
/** P6-020 + P7-381: the streaks of the dock's rain column for a preset (a live switch redraws it). */
const dockStreaks = (q: QualityPreset): number => Math.min(320, Math.round(q.rainStreaks * 0.2));

/**
 * The Kujo Pest Control facility, part 1 (regions.json "kujo_facility", P6-015): the vent route, the lab, the decon corridor with
 * its two gas cycle chambers and the cage room. Numbers, anchors and the routes in `layout.ts`. Night (clear and storm look the
 * same indoors until the look pass, P6-016).
 *
 * Systems: the trunk's top (route A, the fire collar squeeze in the lab wall), the branch's open end over the bench (route B's
 * drops), the gas chambers (`BuiltRegion.gasChambers`, the shared prefab), the cable bundles in their trays (balance lines), the
 * cage racks (solid, their wire roofs walkable at 1.2 m), the crates up to R2a, the wash hose (a pole), three CCTV cameras,
 * four hide spots, the prisoners and Tetsu in their cages (`prisoners.ts`; `region('kujoPrisoners', {...})` stages them).
 *
 * Look and sound (P6-016): cold blue white tubes that light down (practicals the gem reads), a slanted cold key through the
 * skylights (the racks' shadows fall across the aisles), the cage room's monitor bank, the gas chambers' red lamps (render only,
 * `GasChamberView`), the clinical white tile and cold blue panels, the galvanised duct, the wire cages; the vertex bake and
 * probes (`bakelight.mjs kujo_facility --time night`, shared by clear and storm), the cold grade, a wet floor only in the cage
 * room (where the sprinklers run), ambience, and in the storm the lightning in the skylights on the fills that are already
 * there (`DrainStorm`, the P5-030 method) with the thunder from the loading dock. The least noir place in the game: part 2's
 * rooms rebake under this rig.
 *
 * Part 2 (P6-020, `part2.ts`): the security office, the service corridor, the conveyor hall, the loading dock; the master switch,
 * the valve and the rain (`FacilitySet`, live only in the storm: M44's weather), the belt through its strip curtain, the real cages
 * on `cages:open` (`cageDoors.ts`), the staff's hall door. The harbor link fires at dock_lip (`linkAt`); the trip is P6-021's.
 */
export const KUJO_LOOK = {
  /** Set with the lamps (the gem reads it): the open floors read Lit under the tubes, the gaps between racks Dim. */
  ambient: 0.68,
  exposureBoost: 1.05,
  aoScale: 1.35,
  look: {
    envScale: 1.2,
    hemiGround: 0x46525c,
    fogColor: 0x0c1418,
    vignette: 0.35,
    fillReach: 2.2,
    // The cold key comes in slanted from the skylights (render only): the racks' and the bench's shadows fall across the floors.
    keyElevationDeg: 66,
    keyAzimuthDeg: 205,
    // Dry indoors in any weather: only the cage room's floor is wet (`cageFloor`), and the storm stays outside the glass.
    wetness: 0.35,
  } satisfies RegionLook,
  bake: { night: { bounceGain: 15, bouncePow: 1.4, aoPow: 1.9 } } as Partial<Record<string, BakeLookTweak>>,
  /** The tube lamps: a cold blue white, hung 0.5 m under the roof, lighting down through a wide soft cone. */
  tube: { color: 0xdbe8f6, cd: 18, dist: 7.0, decay: 1.3, y: CEIL - 0.5, angle: 1.5, penumbra: 0.85 },
  /** Render only fills under the skylights: the night sky's faint spill, and the lights the lightning drives (every preset bakes since P7-182). */
  fill: { color: 0xbccbd8, cd: 0.7, dist: 7.0 },
  /** The monitor bank's cold glow (a practical: the gem reads it). */
  monitors: { color: 0x7ee0d0, cd: 2.0, dist: 3.0, decay: 1.6, emissive: 1.1 },
  /** The skylights' pane (night sky through wired glass) and the lightning's gains (the P5-030 method, render only). */
  sky: { color: 0x0c1420, emissive: 0x4a6a9c, base: 0.5 },
  flash: { sky: 7, fill: 8 },
  /** The cage room's washed concrete (a wettable spec whose dry roughness is already wet: wet in every weather). */
  floorWet: { dryRoughness: 0.3, wetRoughness: 0.16, darken: 0.92, envBoost: 1.4, cover: 0.6 },
  /**
   * P6-020: the office's and the hall's: the same concrete, duller. At the cage room's numbers the interior env's warm panel lay on
   * these floors as a cream oval from their sightlines. Still under 0.44, so the High SSR mirrors the sprinklers' pools.
   */
  roomFloorWet: { dryRoughness: 0.4, wetRoughness: 0.3, darken: 0.92, envBoost: 0.35, cover: 0.6 },
  /** The wet floor's mirror share (`BuiltRegion.reflectFloor`: the cards and the High SSR, only that floor is glossy enough). */
  reflectFloor: 0.8,
} as const;

/** P6-016: the bake's triangle budget per part: big coarse shells, the props' contact shade where a rat reads it. */
// P6-020: walls raised for part 2's long bands (at 900 their bake streaked); the cost is in the props' base density (`tessOf`, steel 1.4 m).
export const KUJO_BAKE_BUDGET = { floor: 800, walls: 1200, ceiling: 160, props: 1200 } as const;

/** P6-016 light shafts (render only): the tubes' cones in the cage room's air. */
const KUJO_VOLUME = { shape: 'cone', length: 3.3, radius: [0.2, 2.0], strength: 0.05, fade: [0.04, 0.2], noise: { scale: 1.0, scroll: [0.02, 0.05, -0.01], amount: 0.5 }, motes: 0.25 } satisfies Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>;
/** P6-016 glare (render only): the tubes a rat height camera looks up into. */
const KUJO_GLARE = { kind: 'point', strength: 0.16, axis: [0, -1, 0], spread: [0.6, -0.1], side: 0.3, clear: 0.3, size: 0.07, near: 2.8 } as const satisfies Omit<GlareSource, 'id' | 'at' | 'color'>;

/** Tube lamps (x, z, name, and for a small closed room its own candela and reach: an unshadowed lamp must end short of the next room). */
const TUBES: ReadonlyArray<readonly [number, number, string, { cd: number; dist: number }?]> = [
  [2.2, 2.6, 'lab_sw'],
  [6.8, 2.6, 'lab_se'],
  [4.4, 8.4, 'lab_n'],
  [12.1, 3.55, 'corridor'],
  [17.6, 4.5, 'cages_w'],
  [21.8, 4.5, 'cages_e'],
  [20.0, 1.2, 'cages_s'],
  [20.4, 8.7, 'cages_n'],
  // Part 2 (P6-020).
  [12.0, 8.7, 'office', { cd: 9, dist: 4.6 }],
  [12.0, 1.4, 'plant', { cd: 8, dist: 4.0 }],
  [12.6, 15.0, 'hall_w', { cd: 16, dist: 6.0 }],
  [18.6, 13.6, 'hall_mid', { cd: 16, dist: 6.0 }],
  [22.6, 15.8, 'hall_e', { cd: 14, dist: 5.6 }],
  [17.2, 18.6, 'dock', { cd: 16, dist: 6.0 }],
];
/**
 * The tubes that lie in the wet floor's mirror: the cage room's. On the office's and the hall's floors a card broke up on the
 * concrete's wet mask into cream patches at rat height (P6-020), so those rooms take only the env's sheen.
 */
const WET_TUBES = new Set(['cages_w', 'cages_e', 'cages_s', 'cages_n']);
/** Render only fills (x, y, z) under the skylights and in the corridor's middle. */
const FILLS: ReadonlyArray<readonly [number, number, number]> = [
  [4.5, 2.6, 2.2],
  [7.5, 2.6, 8.4],
  [12.1, 1.2, 4.5],
  [19.5, 2.6, 4.5],
  [22.4, 2.6, 8.4],
];

type Lvl = 'f' | 'h' | 'n' | 'o';
/**
 * P7-285: the gas lamps' render only reach (m): the light sits 0.5 m from the chambers' outer walls; at 1.1 m its floor pool still fills the mouths' end of the corridor.
 * P7-328 tried 1.4 for a bigger floor wash: it barely grew and laid a red streak on the office floor through the wall; kept 1.1.
 */
export const GAS_LAMP_REACH = 1.1;
const HIGH_Y = 2.6;

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  const pb = new PartBuilder();
  const pbHigh = new PartBuilder();
  /** P6-020: the north half and the office's rooms, each its own merged meshes, so a room out of sight stops drawing. */
  const pbNorth = new PartBuilder();
  const pbOffice = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  const navSources: THREE.Mesh[] = [];
  const smalls: Array<{ id: string; pos: Vec3Tuple }> = [];
  /** Groups of plain static meshes (the chambers, the tube fixtures, small props) merged with the statics at the end. */
  const loose: THREE.Object3D[] = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;
  const H = CEIL;
  const T = WALL;

  // ---- Materials.
  const tileFloor = kit.surface({ texture: 'tex_tile_clinical_white', wet: false, tint: 0xc0c8cc });
  const tileWall = kit.surface({ texture: 'tex_tile_clinical_white', wet: false });
  const panelWall = kit.surface({ texture: 'tex_wall_panel_cold_blue', wet: false });
  panelWall.userData['tileMeters'] = 3.0;
  const concrete = kit.surface({ texture: 'tex_concrete_facility_floor', wet: false, tint: 0xd0d4d6 });
  // The importer's seamless blend doubles the concrete's pattern: at a 1.1 m repeat the grain stays fine at rat height and the
  // doubled patches are too small to pick out (at 3.4 m the grain read as coarse asphalt).
  concrete.userData['tileMeters'] = 1.1;
  // P6-016: the cage room's floor is hosed down: the same concrete, wet in every weather (the sprinklers run here in M44).
  const cageFloor = kit.surface({ texture: 'tex_concrete_facility_floor', tint: 0xe0e4e6, wet: { ...KUJO_LOOK.floorWet } });
  cageFloor.userData['tileMeters'] = 1.1;
  const roomFloor = kit.surface({ texture: 'tex_concrete_facility_floor', tint: 0xe0e4e6, wet: { ...KUJO_LOOK.roomFloorWet } });
  roomFloor.userData['tileMeters'] = 1.1;
  // P7-268: the ceiling is acoustic tile (a 1.2 m grid), tinted back to the old cold grey; before it was flat colour.
  const ceilMat = kit.surface({ texture: 'tex_ceiling_tile', tint: 0xd2e6f4, wet: false });
  const laminate = kit.surface({ texture: 'tex_lab_bench_laminate', wet: false, tint: 0xd4dce8 });
  // The galvanised sheet: a smaller repeat and a lighter, less metallic finish (at 1.2 m and metalness 0.7 under the interior
  // env its spangle read as dark granite).
  const galv = kit.surface({ texture: 'tex_vent_duct_galvanized', wet: false, tint: 0xeef4f8 });
  galv.userData['tileMeters'] = 0.45;
  galv.metalness = 0.35;
  galv.roughness = 0.5;
  const frameSteel = kit.surface({ texture: 'tex_cage_frame_steel_grey', wet: false });
  // P6-016: a mid cold grey: it is a bake target over a bright floor, and paler paint burned to a flat white block.
  // P7-268: brushed painted steel (tex_steel_brushed, a 0.5 m repeat) in the same tint: the machine panels were flat colour.
  const cabinetPaint = kit.surface({ texture: 'tex_steel_brushed', tint: 0xe2eef4, roughness: 0.55, metalness: 0.2, wet: false });
  cabinetPaint.userData['tileMeters'] = 0.5;
  const darkSteel = kit.surface({ color: 0x353b40, roughness: 0.5, metalness: 0.6 });
  const skirt = kit.surface({ color: 0x2c3438, roughness: 0.75 });
  // The cage wire: a pale procedural wire on the top tier's roofs (route B's run) and the racks' ends (P6-016: the art's mean is
  // near black, so the tops read as black slabs against the tile); sheet steel backs and sides; on the fronts a see-through
  // veil, so a prisoner shows through.
  const wireTop = makeWireTop();
  const wireSolid = kit.track(new THREE.MeshStandardMaterial({ color: 0xc4ced4, map: wireTop, roughness: 0.5, metalness: 0.25 }));
  // The fronts' wire is a procedural mask (the art's wires and gaps are too close in value for an alpha): 2 px wires on a 16 px
  // cell, mipmapped, so close up it reads as welded wire and far off as a light grey veil.
  const wireAlpha = makeWireAlpha();
  // P7-268: the veil and the sheet backs carry a quiet paint map (grime streaks and a mottled tone) so they read as worn steel, not flat colour.
  const sheetTex = makeSheetTex(256);
  sheetTex.repeat.set(0.1, 0.1);
  const wireFront = kit.track(new THREE.MeshStandardMaterial({ color: 0xc4ccd2, map: sheetTex, alphaMap: wireAlpha, roughness: 0.4, metalness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const cageBack = kit.surface({ color: 0xaeb8be, roughness: 0.55, metalness: 0.3 });
  const backTex = sheetTex.clone();
  backTex.repeat.set(0.5, 0.5);
  backTex.needsUpdate = true;
  cageBack.map = backTex;
  wireFront.userData['noOccluderDither'] = true;
  wireFront.userData['reflectCard'] = false;
  const labGlass = kit.track(new THREE.MeshStandardMaterial({ color: 0xd8eef4, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
  labGlass.userData['noOccluderDither'] = true;
  const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xeef4fa, emissive: 0xe8f2ff, emissiveIntensity: 2.0, roughness: 0.4 }));
  practicals.push({ material: tubeMat, emissiveBase: 2.0, minOn: 0.97 });
  // P6-016: the skylights' pane (a dark night sky through the wire glass; the storm's flash lifts its emissive).
  const skyPane = kit.track(new THREE.MeshStandardMaterial({ color: KUJO_LOOK.sky.color, emissive: KUJO_LOOK.sky.emissive, emissiveIntensity: KUJO_LOOK.sky.base, roughness: 0.3, metalness: 0.1 }));
  // P6-016: the monitor bank's screens (rows of readouts and a trace, a procedural map, no lettering).
  const monitorTex = makeMonitorTex();
  const monitorMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x06100e, emissive: 0xffffff, emissiveMap: monitorTex, emissiveIntensity: KUJO_LOOK.monitors.emissive, roughness: 0.25 }));

  // ---- Helpers.
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], o: { cast?: boolean; dynamic?: boolean } = {}): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.castShadow = (o.cast ?? false) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    if (!o.dynamic) statics.push(m);
    return m;
  };
  /** A textured axis aligned box with its collider unless `surface` is null; `nav` marks it for the human navmesh. */
  const box = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o: { cast?: boolean; nav?: 'floor' | 'obstacle' } = {}): THREE.Mesh => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const m = mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast: o.cast ?? false });
    m.name = tag;
    if (o.nav) {
      m.userData['nav'] = o.nav;
      navSources.push(m);
    }
    return m;
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const cylCol = (a: V3, b: V3, r: number, tag: string, surface: Surface): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    colliders.push({ shape: 'cylinder', pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], halfHeight: d.length() / 2, radius: r, rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  const PB: Record<Lvl, { b: PartBuilder; y: number }> = { f: { b: pb, y: 0 }, h: { b: pbHigh, y: HIGH_Y }, n: { b: pbNorth, y: 0 }, o: { b: pbOffice, y: 0 } };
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

  /**
   * A wall along x (thin in z) or along z with openings [a, b, y0, y1] along its length; openings may stack (a door with a duct
   * hole over it). Every solid piece has its collider; walls run from y -0.02 to the roof.
   */
  type Hole = readonly [number, number, number, number];
  const wall = (axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number, mat: THREE.Material, tag: string, holes: readonly Hole[] = []): void => {
    // A hole from the floor goes right through (no 2 cm sill to trip the navmesh).
    const open = holes.map((h): Hole => [Math.max(a0, h[0]), Math.min(a1, h[1]), h[2] <= 0 ? -0.02 : h[2], h[3]]);
    // Bands across the wall, not columns: a narrow full height strip beside a hole has only corner vertices, zero AO, and bakes black (P6-020).
    const ys = [...new Set([-0.02, H, ...open.flatMap((h) => [h[2], Math.min(H, h[3])])])].sort((p, q) => p - q);
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i] as number;
      const y1 = ys[i + 1] as number;
      if (y1 - y0 < 1e-4) continue;
      const mid = (y0 + y1) / 2;
      const gaps = open.filter((h) => h[2] < mid && h[3] > mid).sort((p, q) => p[0] - q[0]);
      let u = a0;
      const piece = (u0: number, u1: number): void => {
        if (u1 - u0 < 1e-4) return;
        const min: V3 = axis === 'x' ? [u0, y0, t0] : [t0, y0, u0];
        const max: V3 = axis === 'x' ? [u1, y1, t1] : [t1, y1, u1];
        box(min, max, mat, tag, 'concrete', y0 <= 0 ? { nav: 'obstacle' } : {});
      };
      for (const h of gaps) {
        piece(u, h[0]);
        u = Math.max(u, h[1]);
      }
      piece(u, a1);
    }
  };
  /** A quad builder for thin flat surfaces (the cage wire): per material, merged into one mesh at the end. */
  const quads = new Map<THREE.Material, { p: number[]; n: number[]; uv: number[]; idx: number[] }>();
  const quad = (mat: THREE.Material, c: V3, u: V3, v: V3, w: number, h: number, tile: number): number => {
    let q = quads.get(mat);
    if (!q) {
      q = { p: [], n: [], uv: [], idx: [] };
      quads.set(mat, q);
    }
    const base = q.p.length / 3;
    const nx = u[1] * v[2] - u[2] * v[1];
    const ny = u[2] * v[0] - u[0] * v[2];
    const nz = u[0] * v[1] - u[1] * v[0];
    for (const [su, sv] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const) {
      q.p.push(c[0] + u[0] * su * w + v[0] * sv * h, c[1] + u[1] * su * w + v[1] * sv * h, c[2] + u[2] * su * w + v[2] * sv * h);
      q.n.push(nx, ny, nz);
      // World anchored UVs (the wire pattern lines up across neighbouring cages).
      const wu = c[0] * Math.abs(u[0]) + c[2] * Math.abs(u[2]) + su * w;
      const wv = c[1] * Math.abs(v[1]) + c[2] * Math.abs(v[2]) + sv * h;
      q.uv.push(wu / tile, wv / tile);
    }
    q.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return base;
  };

  // ---- Floors.
  box([LAB.x0, -0.2, LAB.z0], [LAB.x1, 0, LAB.z1], tileFloor, 'floor_lab', 'tile', { nav: 'floor' });
  box([W_LG.x0, -0.2, GAS.z0], [W_GC.x1, 0, GAS.z1], concrete, 'floor_corridor', 'concrete', { nav: 'floor' });
  box([CAGES.x0, -0.2, CAGES.z0], [CAGES.x1, 0, CAGES.z1], cageFloor, 'floor_cages', 'concrete', { nav: 'floor' });
  // P6-020: the service corridor's dry concrete, the office and the hall on the cage room's wet floor (the rain's rooms), the dock
  // dry north of its line, the vestibule. The floors meet under the walls, never overlap (coplanar faces fight).
  box([PLANT.x0, -0.2, PLANT.z0], [PLANT.x1, 0, W_GS.z1], concrete, 'floor_plant', 'concrete', { nav: 'floor' });
  box([OFFICE.x0, -0.2, W_GN.z0], [OFFICE.x1, 0, W_N.z0], roomFloor, 'floor_security', 'concrete', { nav: 'floor' });
  box([HALL.x0, -0.2, W_N.z0], [HALL.x1, 0, DOCK_LINE], roomFloor, 'floor_hall', 'concrete', { nav: 'floor' });
  box([HALL.x0, -0.2, DOCK_LINE], [HALL.x1, 0, HALL.z1 + T], concrete, 'floor_dock', 'concrete', { nav: 'floor' });
  box([VESTIBULE.x0, -0.2, VESTIBULE.z0], [W_LG.x1, 0, VESTIBULE.z1], concrete, 'floor_vestibule', 'concrete', { nav: 'floor' });
  // Steel thresholds in the two openings.
  pbox('f', 'metal', 0x8a9298, [W_LG.x0 - 0.02, 0, GAS.z0], [W_LG.x1 + 0.02, 0.004, GAS.z1]);
  pbox('f', 'metal', 0x8a9298, [W_GC.x0 - 0.02, 0, GAS.z0], [W_GC.x1 + 0.02, 0.004, GAS.z1]);

  // ---- Roof and its beams.
  box([BLD.x0 - T, H, BLD.z0 - T], [BLD.x1 + T, H + 0.2, BLD.z1 + T], ceilMat, 'roof', 'concrete');
  for (const x of [3.0, 6.0, 12.0, 18.0, 21.0, 23.8]) {
    pbox('h', 'paint', 0x5a646c, [x - 0.075, H - 0.012, LAB.z0], [x + 0.075, H, W_N.z0]);
    pbox('h', 'paint', 0x5a646c, [x - 0.005, H - 0.28, LAB.z0], [x + 0.005, H - 0.012, W_N.z0]);
    pbox('h', 'paint', 0x5a646c, [x - 0.075, H - 0.3, LAB.z0], [x + 0.075, H - 0.28, W_N.z0]);
  }
  // P6-020: the same beams over the hall (the lab's two stop at the vestibule's wall).
  for (const x of [12.0, 18.0, 21.0, 23.8]) {
    pbox('n', 'paint', 0x5a646c, [x - 0.075, H - 0.012, W_N.z1], [x + 0.075, H, HALL.z1]);
    pbox('n', 'paint', 0x5a646c, [x - 0.005, H - 0.28, W_N.z1], [x + 0.005, H - 0.012, HALL.z1]);
    pbox('n', 'paint', 0x5a646c, [x - 0.075, H - 0.3, W_N.z1], [x + 0.075, H - 0.28, HALL.z1]);
  }

  // ---- P6-016: the skylights: a steel curb under the slab, a mullion each way, the pane (night sky through wired glass).
  for (const [x0, x1, z0, z1] of SKYLIGHTS) {
    const f = 0.07;
    const d = 0.1;
    pbox('h', 'metal', 0x6c767c, [x0 - f, H - d, z0 - f], [x1 + f, H, z0]);
    pbox('h', 'metal', 0x6c767c, [x0 - f, H - d, z1], [x1 + f, H, z1 + f]);
    pbox('h', 'metal', 0x6c767c, [x0 - f, H - d, z0], [x0, H, z1]);
    pbox('h', 'metal', 0x6c767c, [x1, H - d, z0], [x1 + f, H, z1]);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    pbox('h', 'metal', 0x5a646c, [cx - 0.02, H - 0.05, z0], [cx + 0.02, H - 0.005, z1]);
    pbox('h', 'metal', 0x5a646c, [x0, H - 0.05, cz - 0.02], [x1, H - 0.005, cz + 0.02]);
    quad(skyPane, [cx, H - 0.003, cz], [1, 0, 0], [0, 0, 1], x1 - x0, z1 - z0, 1);
  }

  // ---- Walls. Outer (cold panels), the lab wall (the corridor opening, the trunk's fire collar hole), the corridor's sides, the
  // cage room's west wall (its opening, the trunk's hole), the south half's north wall (sealed in part 1).
  wall('z', BLD.z0 - T, W_N.z1, -T, 0, panelWall, 'wall_w');
  wall('z', BLD.z0 - T, BLD.z1 + T, BLD.x1, BLD.x1 + T, tileWall, 'wall_e');
  wall('x', BLD.x0, W_LG.x1, BLD.z0 - T, BLD.z0, panelWall, 'wall_s_lab');
  wall('x', W_LG.x1, BLD.x1, BLD.z0 - T, BLD.z0, tileWall, 'wall_s_cages');
  wall('x', W_LG.x0, BLD.x1, BLD.z1, BLD.z1 + T, panelWall, 'wall_n_far', [[ROLL_DOOR.x0, ROLL_DOOR.x1, 0, ROLL_DOOR.top]]);
  wall('z', LAB.z0, W_N.z0, W_LG.x0, W_LG.x1, panelWall, 'wall_lab_e', [[GAS.z0, GAS.z1, 0, DOOR_H], [HOLE_LG.z0, HOLE_LG.z1, HOLE_LG.y0, HOLE_LG.y1]]);
  wall('x', W_LG.x1, W_GC.x0, W_GS.z0, W_GS.z1, panelWall, 'wall_corridor_s', [[SERVICE_DOOR.x0, SERVICE_DOOR.x1, 0, SERVICE_DOOR.h]]);
  wall('x', W_LG.x1, W_GC.x0, W_GN.z0, W_GN.z1, panelWall, 'wall_corridor_n', [[SERVICE_DOOR.x0, SERVICE_DOOR.x1, 0, SERVICE_DOOR.h]]);
  wall('z', CAGES.z0, W_N.z0, W_GC.x0, W_GC.x1, tileWall, 'wall_cages_w', [[GAS.z0, GAS.z1, 0, DOOR_H], [HOLE_GC.z0, HOLE_GC.z1, HOLE_GC.y0, HOLE_GC.y1], [TRAY_HOLE.z0, TRAY_HOLE.z1, TRAY_HOLE.y0, TRAY_HOLE.y1]]);
  wall('x', BLD.x0, W_LG.x1, W_N.z0, W_N.z1, panelWall, 'wall_n_lab');
  wall('x', W_LG.x1, BLD.x1, W_N.z0, W_N.z1, tileWall, 'wall_n_cages', [[SLOT.x0, SLOT.x1, 0, SLOT.h], [HATCH.x0, HATCH.x1, 0, HATCH.top], [HALL_DOOR.x0, HALL_DOOR.x1, 0, HALL_DOOR.h]]);
  // P6-020: the hall's west wall (the vestibule's door in it), the vestibule's outer walls, the wall's cold panels.
  wall('z', W_N.z1, BLD.z1, W_LG.x0, W_LG.x1, panelWall, 'wall_hall_w', [[VESTIBULE.door[0], VESTIBULE.door[1], 0, VESTIBULE.h]]);
  wall('z', W_N.z1, VESTIBULE.z1, VESTIBULE.x0 - T, VESTIBULE.x0, panelWall, 'wall_vestibule_w');
  wall('x', VESTIBULE.x0 - T, W_LG.x0, VESTIBULE.z1, VESTIBULE.z1 + T, panelWall, 'wall_vestibule_n');
  // Dark skirting at the foot of the seen walls (scuffed), and the door frames (steel) round both openings.
  const skirting: Array<[V3, V3]> = [
    [[0.0, 0, 0.0], [0.012, 0.12, LAB.z1]],
    [[0, 0, 0], [LAB.x1, 0.12, 0.012]],
    [[0, 0, LAB.z1 - 0.012], [LAB.x1, 0.12, LAB.z1]],
    [[LAB.x1 - 0.012, 0, 0], [LAB.x1, 0.12, GAS.z0]],
    [[LAB.x1 - 0.012, 0, GAS.z1], [LAB.x1, 0.12, LAB.z1]],
    [[CAGES.x0, 0, 0], [CAGES.x1, 0.12, 0.012]],
    [[CAGES.x0, 0, CAGES.z1 - 0.012], [CAGES.x1, 0.12, CAGES.z1]],
    [[CAGES.x1 - 0.012, 0, 0], [CAGES.x1, 0.12, CAGES.z1]],
    [[CAGES.x0, 0, 0], [CAGES.x0 + 0.012, 0.12, GAS.z0]],
    [[CAGES.x0, 0, GAS.z1], [CAGES.x0 + 0.012, 0.12, CAGES.z1]],
    [[W_LG.x1, 0, GAS.z0], [W_GC.x0, 0.12, GAS.z0 + 0.012]],
    [[W_LG.x1, 0, GAS.z1 - 0.012], [W_GC.x0, 0.12, GAS.z1]],
  ];
  for (const [a, b] of skirting) box(a, b, skirt, 'skirt', null);
  for (const x of [W_LG.x0, W_GC.x0]) {
    pbox('f', 'metal', 0x9aa4aa, [x - 0.02, 0, GAS.z0 - 0.06], [x + T + 0.02, DOOR_H, GAS.z0]);
    pbox('f', 'metal', 0x9aa4aa, [x - 0.02, 0, GAS.z1], [x + T + 0.02, DOOR_H, GAS.z1 + 0.06]);
    pbox('h', 'metal', 0x9aa4aa, [x - 0.02, DOOR_H, GAS.z0 - 0.06], [x + T + 0.02, DOOR_H + 0.06, GAS.z1 + 0.06]);
  }

  // ---- The duct: the trunk (collider: its top is route A's floor), the roof stack with its open inspection door, the branch to
  // the bench's grille, the fan box, flanges every 1.2 m, trapeze hangers to the roof.
  box([TRUNK.x0, TRUNK.y0, TRUNK.z0], [TRUNK.x1, TRUNK.top, TRUNK.z1], galv, 'trunk', 'metal');
  box([STACK.x0, TRUNK.top, STACK.z0], [STACK.x1, H, STACK.z1], galv, 'stack', 'metal');
  // The stack's inspection door: a dark recess on its east face (the duct inside), the door swung open to the south.
  const dz0 = TRUNK_Z - STACK_DOOR.w / 2;
  const dz1 = TRUNK_Z + STACK_DOOR.w / 2;
  pbox('h', 'metal', 0x3c4246, [STACK.x1 - 0.012, TRUNK.top + 0.02, dz0], [STACK.x1 + 0.002, TRUNK.top + 0.02 + STACK_DOOR.h, dz1]);
  pbox('h', 'metal', 0x8e989e, [STACK.x1, TRUNK.top + 0.01, dz0 - 0.012], [STACK.x1 + 0.008, TRUNK.top + 0.03 + STACK_DOOR.h, dz0]);
  pbox('h', 'metal', 0x8e989e, [STACK.x1, TRUNK.top + 0.01, dz1], [STACK.x1 + 0.008, TRUNK.top + 0.03 + STACK_DOOR.h, dz1 + 0.012]);
  pbox('h', 'metal', 0x8e989e, [STACK.x1, TRUNK.top + 0.02 + STACK_DOOR.h, dz0], [STACK.x1 + 0.008, TRUNK.top + 0.035 + STACK_DOOR.h, dz1]);
  // The door panel, hinged at the south edge, swung 110 degrees out (it lies back along the stack's south east corner).
  {
    const a = (110 * Math.PI) / 180;
    const w = STACK_DOOR.w;
    const cx = STACK.x1 + 0.006 + (Math.sin(a) * w) / 2;
    const cz = dz0 - 0.012 + (Math.cos(a) * w) / 2;
    pbox('h', 'steel', 0xb0b8bc, [cx - w / 2, TRUNK.top + 0.025, cz - 0.003], [cx + w / 2, TRUNK.top + 0.015 + STACK_DOOR.h, cz + 0.003], [0, Math.PI / 2 - a, 0]);
  }
  pcyl('h', 'metal', 0x6a7278, [STACK.x1 + 0.004, TRUNK.top + 0.06, dz0 - 0.014], [STACK.x1 + 0.004, TRUNK.top + 0.22, dz0 - 0.014], 0.005, 6);
  box([BRANCH.x0, BRANCH.y0, BRANCH.z0], [BRANCH.x1, BRANCH.top, BRANCH.z1], galv, 'branch', 'metal');
  // The branch's grille at its end: the frame, and the louvre panel hanging open from its bottom edge.
  pbox('h', 'metal', 0xc8ced2, [BRANCH.x0 - 0.01, BRANCH.y0 - 0.01, BRANCH.z1], [BRANCH.x1 + 0.01, BRANCH.y0 + 0.015, BRANCH.z1 + 0.012]);
  pbox('h', 'metal', 0xc8ced2, [BRANCH.x0 - 0.01, BRANCH.top - 0.015, BRANCH.z1], [BRANCH.x1 + 0.01, BRANCH.top + 0.002, BRANCH.z1 + 0.012]);
  pbox('h', 'metal', 0xc8ced2, [BRANCH.x0 - 0.01, BRANCH.y0, BRANCH.z1], [BRANCH.x0 + 0.012, BRANCH.top, BRANCH.z1 + 0.012]);
  pbox('h', 'metal', 0xc8ced2, [BRANCH.x1 - 0.012, BRANCH.y0, BRANCH.z1], [BRANCH.x1 + 0.01, BRANCH.top, BRANCH.z1 + 0.012]);
  pbox('h', 'metal', 0x2c3236, [BRANCH.x0 + 0.012, BRANCH.y0 + 0.015, BRANCH.z1 - 0.01], [BRANCH.x1 - 0.012, BRANCH.top - 0.015, BRANCH.z1 + 0.002]);
  {
    const hang = new THREE.Group();
    hang.position.set(BRANCH_X, BRANCH.y0, BRANCH.z1 + 0.01);
    const ph = BRANCH.top - BRANCH.y0 - 0.02;
    const panelGeo = tiledBox(BRANCH.x1 - BRANCH.x0 - 0.01, ph, 0.008, 0.6);
    geosOwn.push(panelGeo);
    const panel = new THREE.Mesh(panelGeo, frameSteel);
    panel.position.set(0, -ph / 2, 0);
    hang.add(panel);
    for (let k = 0; k < 6; k++) {
      const slatGeo = new THREE.BoxGeometry(BRANCH.x1 - BRANCH.x0 - 0.03, 0.006, 0.03);
      geosOwn.push(slatGeo);
      const slat = new THREE.Mesh(slatGeo, darkSteel);
      slat.position.set(0, -0.03 - k * (ph / 6.5), 0.012);
      slat.rotation.x = -0.6;
      hang.add(slat);
    }
    hang.rotation.x = 0.35;
    root.add(hang);
    loose.push(hang);
  }
  box([FAN_BOX.x0, FAN_BOX.y0, FAN_BOX.z0], [FAN_BOX.x1, FAN_BOX.top, FAN_BOX.z1], galv, 'fan_box', 'metal');
  // The fan box's grille face (east) and its motor housing under it.
  pbox('h', 'metal', 0x2e3438, [FAN_BOX.x1, FAN_BOX.y0 + 0.06, FAN_BOX.z0 + 0.15], [FAN_BOX.x1 + 0.01, FAN_BOX.top - 0.06, FAN_BOX.z1 - 0.15]);
  for (let k = 0; k < 6; k++) {
    const y = FAN_BOX.y0 + 0.09 + k * 0.07;
    pbox('h', 'metal', 0xb8c0c4, [FAN_BOX.x1 + 0.004, y, FAN_BOX.z0 + 0.15], [FAN_BOX.x1 + 0.016, y + 0.012, FAN_BOX.z1 - 0.15]);
  }
  pcyl('h', 'enamel', 0x4a6a8a, [15.6, FAN_BOX.y0 - 0.2, 4.5], [15.6, FAN_BOX.y0, 4.5], 0.12, 16);
  // The seams along the trunk's top edges (the folded corner locks catch the light: the run reads as sheet metal).
  for (const z of [TRUNK.z0, TRUNK.z1]) pbox('h', 'steel', 0xd4dade, [TRUNK.x0, TRUNK.top - 0.012, z - 0.004], [TRUNK.x1, TRUNK.top + 0.002, z + 0.004]);
  for (const x of [BRANCH.x0, BRANCH.x1]) pbox('h', 'steel', 0xd4dade, [x - 0.004, BRANCH.top - 0.012, BRANCH.z0], [x + 0.004, BRANCH.top + 0.002, BRANCH.z1]);
  // Flanges round the trunk every 1.2 m (4 mm proud) and the trapeze hangers (a strut under, two rods to the roof).
  for (let x = TRUNK.x0 + 1.2; x < TRUNK.x1 - 0.2; x += 1.2) {
    if (Math.abs(x - W_LG.x0) < 0.25 || Math.abs(x - BRANCH_X) < 0.25) continue;
    pbox('h', 'metal', 0xa8b2b8, [x - 0.012, TRUNK.y0 - 0.004, TRUNK.z0 - 0.004], [x + 0.012, TRUNK.top + 0.004, TRUNK.z1 + 0.004]);
  }
  for (let x = TRUNK.x0 + 1.8; x < TRUNK.x1; x += 2.4) {
    if (Math.abs(x - W_LG.x0) < 0.3) continue;
    pbox('h', 'metal', 0x6c767c, [x - 0.02, TRUNK.y0 - 0.04, TRUNK.z0 - 0.06], [x + 0.02, TRUNK.y0, TRUNK.z1 + 0.06]);
    for (const z of [TRUNK.z0 - 0.04, TRUNK.z1 + 0.04]) pcyl('h', 'metal', 0x80888e, [x, TRUNK.y0 - 0.05, z], [x, H - 0.3, z], 0.006, 6);
  }
  for (const z of [JBOX.z0 - 0.04, JBOX.z1 + 0.04]) pcyl('h', 'metal', 0x80888e, [JBOX.x0 + 0.02, JBOX.y0, z], [JBOX.x0 + 0.02, H - 0.3, z], 0.006, 6);
  // The fire collar: a steel sleeve flange round the trunk on both faces of the lab wall.
  for (const x of [W_LG.x0 - 0.008, W_LG.x1]) {
    pbox('h', 'steel', 0xa0a8ae, [x, HOLE_LG.y1 - 0.004, HOLE_LG.z0 - 0.03], [x + 0.008, HOLE_LG.y1 + 0.03, HOLE_LG.z1 + 0.03]);
    pbox('h', 'steel', 0xa0a8ae, [x, HOLE_LG.y0 - 0.03, HOLE_LG.z0 - 0.03], [x + 0.008, HOLE_LG.y0, HOLE_LG.z1 + 0.03]);
    pbox('h', 'steel', 0xa0a8ae, [x, HOLE_LG.y0, HOLE_LG.z0 - 0.03], [x + 0.008, HOLE_LG.y1, HOLE_LG.z0]);
    pbox('h', 'steel', 0xa0a8ae, [x, HOLE_LG.y0, HOLE_LG.z1], [x + 0.008, HOLE_LG.y1, HOLE_LG.z1 + 0.03]);
  }
  // The hole's inside faces (the wall's cut, the gap over the duct) drawn dark grey, not the panel's paint.
  pbox('h', 'paint', 0x50585c, [W_LG.x0, HOLE_LG.y1 - 0.003, HOLE_LG.z0], [W_LG.x1, HOLE_LG.y1, HOLE_LG.z1]);
  pbox('h', 'paint', 0x50585c, [W_GC.x0, HOLE_GC.y1 - 0.003, HOLE_GC.z0], [W_GC.x1, HOLE_GC.y1, HOLE_GC.z1]);

  // ---- The junction box and the cable trays (wire baskets with the cable bundle in them: route A's balance lines).
  box([JBOX.x0, JBOX.y0, JBOX.z0], [JBOX.x1, JBOX.top, JBOX.z1], cabinetPaint, 'jbox', 'metal');
  pbox('h', 'metal', 0x60686e, [JBOX.x0 + 0.03, JBOX.y0 + 0.03, JBOX.z0 - 0.004], [JBOX.x1 - 0.03, JBOX.top - 0.03, JBOX.z0]);
  const trayRuns: Array<{ a: V3; b: V3; top: number; tag: string }> = [
    { a: [TRAY_N.x, 0, TRAY_N.z0], b: [TRAY_N.x, 0, TRAY_N.z1], top: TRUNK.top, tag: 'tray_north' },
    { a: [TRAY_E.x0, 0, TRAY_E.z], b: [TRAY_E.x1, 0, TRAY_E.z], top: TRUNK.top, tag: 'tray_east' },
    { a: [TRAY_W.x0, 0, TRAY_W.z], b: [TRAY_W.x1, 0, TRAY_W.z], top: TRAY_W.top, tag: 'tray_west' },
  ];
  const bundleTop = TRUNK.top;
  for (const r of trayRuns) {
    const runTop = r.top;
    const alongX = r.a[2] === r.b[2];
    const len = alongX ? r.b[0] - r.a[0] : r.b[2] - r.a[2];
    const yb = runTop - 2 * BUNDLE_R - 0.012;
    // The basket: a floor of cross wires every 5 cm and two side wires.
    for (const side of [-1, 1]) {
      const off = side * 0.05;
      const a: V3 = alongX ? [r.a[0], yb + 0.03, r.a[2] + off] : [r.a[0] + off, yb + 0.03, r.a[2]];
      const b: V3 = alongX ? [r.b[0], yb + 0.03, r.b[2] + off] : [r.b[0] + off, yb + 0.03, r.b[2]];
      pcyl('h', 'metal', 0xb4bcc2, a, b, 0.003, 5);
      const a2: V3 = [a[0], yb, a[2]];
      const b2: V3 = [b[0], yb, b[2]];
      pcyl('h', 'metal', 0xb4bcc2, a2, b2, 0.003, 5);
    }
    for (let s = 0.02; s < len; s += 0.1) {
      const p: V3 = alongX ? [r.a[0] + s, yb, r.a[2]] : [r.a[0], yb, r.a[2] + s];
      const q1: V3 = alongX ? [p[0], yb, p[2] - 0.05] : [p[0] - 0.05, yb, p[2]];
      const q2: V3 = alongX ? [p[0], yb, p[2] + 0.05] : [p[0] + 0.05, yb, p[2]];
      pcyl('h', 'metal', 0xb4bcc2, q1, q2, 0.0025, 4);
    }
    // The bundle (the line) and two thinner cables beside it, tie wraps every 0.4 m.
    const c0: V3 = [r.a[0], runTop - BUNDLE_R, r.a[2]];
    const c1: V3 = [r.b[0], runTop - BUNDLE_R, r.b[2]];
    pcyl('h', 'rubber', 0x2a2e33, c0, c1, BUNDLE_R, 10);
    for (const side of [-1, 1]) {
      const o = side * 0.033;
      pcyl('h', 'rubber', side < 0 ? 0x3a5a8a : 0x8a3a32, alongX ? [c0[0], yb + 0.012, c0[2] + o] : [c0[0] + o, yb + 0.012, c0[2]], alongX ? [c1[0], yb + 0.012, c1[2] + o] : [c1[0] + o, yb + 0.012, c1[2]], 0.009, 6);
    }
    for (let s = 0.2; s < len; s += 0.4) {
      const p: V3 = alongX ? [r.a[0] + s, runTop - BUNDLE_R, r.a[2]] : [r.a[0], runTop - BUNDLE_R, r.a[2] + s];
      const e: V3 = alongX ? [p[0] + 0.006, p[1], p[2]] : [p[0], p[1], p[2] + 0.006];
      pcyl('h', 'plastic', 0xe8e8e0, alongX ? [p[0] - 0.003, p[1], p[2]] : [p[0], p[1], p[2] - 0.003], e, BUNDLE_R + 0.0015, 10);
    }
    // Hangers to the roof every 1.5 m.
    for (let s = 0.4; s < len; s += 1.5) {
      const p: V3 = alongX ? [r.a[0] + s, yb, r.a[2]] : [r.a[0], yb, r.a[2] + s];
      for (const side of [-1, 1]) {
        const q: V3 = alongX ? [p[0], yb, p[2] + side * 0.06] : [p[0] + side * 0.06, yb, p[2]];
        pcyl('h', 'metal', 0x80888e, q, [q[0], H - 0.3, q[2]], 0.004, 5);
      }
    }
    cylCol(c0, c1, BUNDLE_R, r.tag, 'cloth');
  }
  // The east tray ends at a hanger frame (the line's end: route A drops off it onto R3).
  pcyl('h', 'metal', 0x80888e, [TRAY_E.x1 + 0.02, bundleTop - 0.07, TRAY_E.z - 0.07], [TRAY_E.x1 + 0.02, H - 0.3, TRAY_E.z - 0.07], 0.005, 6);
  pcyl('h', 'metal', 0x80888e, [TRAY_E.x1 + 0.02, bundleTop - 0.07, TRAY_E.z + 0.07], [TRAY_E.x1 + 0.02, H - 0.3, TRAY_E.z + 0.07], 0.005, 6);
  pbox('h', 'metal', 0x80888e, [TRAY_E.x1 + 0.005, bundleTop - 0.075, TRAY_E.z - 0.08], [TRAY_E.x1 + 0.035, bundleTop - 0.065, TRAY_E.z + 0.08]);

  // ---- The lab: the island bench with drawers and its reagent shelf, the fume hood and the counter run, the cabinets, the
  // table, the gas canisters, glassware, clipboards.
  box([BENCH.x0 + 0.04, 0, BENCH.z0 + 0.04], [BENCH.x1 - 0.04, BENCH.top - 0.03, BENCH.z1 - 0.04], cabinetPaint, 'bench_base', 'metal');
  box([BENCH.x0, BENCH.top - 0.03, BENCH.z0], [BENCH.x1, BENCH.top, BENCH.z1], laminate, 'bench_top', 'wood');
  pbox('f', 'rubber', 0x24282c, [BENCH.x0 + 0.04, 0, BENCH.z0 + 0.034], [BENCH.x1 - 0.04, 0.08, BENCH.z0 + 0.06]);
  pbox('f', 'rubber', 0x24282c, [BENCH.x0 + 0.04, 0, BENCH.z1 - 0.06], [BENCH.x1 - 0.04, 0.08, BENCH.z1 - 0.034]);
  for (let x = BENCH.x0 + 0.1; x + 0.5 < BENCH.x1; x += 0.56) {
    for (const [z, s] of [[BENCH.z0 + 0.04, -1], [BENCH.z1 - 0.04, 1]] as const) {
      for (const [y0, y1] of [[0.1, 0.42], [0.46, 0.84]] as const) {
        pbox('f', 'paint', 0xbcc6cc, [x, y0, z - (s < 0 ? 0.008 : 0)], [x + 0.52, y1, z + (s > 0 ? 0.008 : 0)]);
        pbox('f', 'metal', 0x9aa2a8, [x + 0.18, y1 - 0.06, z + s * 0.012 - 0.006], [x + 0.34, y1 - 0.045, z + s * 0.012 + 0.006]);
      }
    }
  }
  // The reagent shelf: end uprights and a middle one, a middle board and the top board (route B lands on its top).
  for (const x of [SHELF.x0, (SHELF.x0 + SHELF.x1) / 2 + 0.6, SHELF.x1 - 0.03]) {
    box([x, BENCH.top, SHELF.z0], [x + 0.03, SHELF.top - 0.025, SHELF.z1], frameSteel, 'shelf_upright', 'metal');
  }
  box([SHELF.x0, SHELF.mid - 0.02, SHELF.z0], [SHELF.x1, SHELF.mid, SHELF.z1], laminate, 'shelf_mid', 'wood');
  box([SHELF.x0, SHELF.top - 0.025, SHELF.z0], [SHELF.x1, SHELF.top, SHELF.z1], laminate, 'shelf_top', 'wood');
  // A clamp rail along the shelf's south face (a steel strip) and labels.
  pbox('f', 'metal', 0x9aa4aa, [SHELF.x0, SHELF.mid + 0.08, SHELF.z0 - 0.006], [SHELF.x1, SHELF.mid + 0.095, SHELF.z0]);
  // Glassware (one transparent merged mesh): beakers and flasks on the bench, the shelf's middle board and the counter.
  const glassGeos: THREE.BufferGeometry[] = [];
  const beaker = (x: number, y: number, z: number, r: number, h: number): void => {
    const g = new THREE.CylinderGeometry(r, r * 0.96, h, 14, 1, true);
    g.translate(x, y + h / 2, z);
    glassGeos.push(g);
    const b = new THREE.CircleGeometry(r * 0.96, 14);
    b.rotateX(-Math.PI / 2);
    b.translate(x, y + 0.002, z);
    glassGeos.push(b);
  };
  const flask = (x: number, y: number, z: number, r: number, h: number): void => {
    const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(r, 0.002), new THREE.Vector2(r * 0.98, h * 0.12), new THREE.Vector2(r * 0.32, h * 0.7), new THREE.Vector2(r * 0.3, h), new THREE.Vector2(r * 0.36, h + 0.004)];
    const g = new THREE.LatheGeometry(pts, 14);
    g.translate(x, y, z);
    glassGeos.push(g);
  };
  const liquid = (x: number, y: number, z: number, r: number, h: number, color: number): void => pcyl('f', 'plastic', color, [x, y + 0.002, z], [x, y + h, z], r, 12);
  beaker(3.5, BENCH.top, 4.75, 0.035, 0.09);
  liquid(3.5, BENCH.top, 4.75, 0.032, 0.04, 0x8ac8b8);
  beaker(3.62, BENCH.top, 4.7, 0.025, 0.07);
  flask(3.85, BENCH.top, 4.8, 0.045, 0.14);
  liquid(3.85, BENCH.top, 4.8, 0.03, 0.014, 0xc8b860);
  beaker(5.8, BENCH.top, 6.0, 0.03, 0.08);
  flask(5.95, BENCH.top, 6.1, 0.04, 0.12);
  for (let k = 0; k < 9; k++) {
    const x = SHELF.x0 + 0.2 + k * 0.32;
    if (k % 3 === 2) flask(x, SHELF.mid, 5.55, 0.04, 0.13);
    else beaker(x, SHELF.mid, 5.55, 0.03 + (k % 2) * 0.01, 0.08 + (k % 3) * 0.02);
    if (k % 2 === 0) liquid(x, SHELF.mid, 5.55, 0.026, 0.03, k % 4 === 0 ? 0x6a9ac8 : 0xa8c890);
  }
  // Reagent bottles (brown glass, white caps) on the middle board's back half.
  for (let k = 0; k < 7; k++) {
    const x = SHELF.x0 + 0.35 + k * 0.4;
    pcyl('f', 'glass', 0x4a2e18, [x, SHELF.mid, 5.68], [x, SHELF.mid + 0.11, 5.68], 0.026, 12);
    pcyl('f', 'plastic', 0xe8e8e4, [x, SHELF.mid + 0.11, 5.68], [x, SHELF.mid + 0.13, 5.68], 0.014, 10);
    pbox('f', 'paper', 0xf0eee6, [x - 0.02, SHELF.mid + 0.03, 5.68 - 0.027], [x + 0.02, SHELF.mid + 0.07, 5.68 - 0.025]);
  }
  // A test tube rack with tubes, a microscope, a clipboard and a notebook on the bench.
  pbox('f', 'plastic', 0xdadcd8, [4.0, BENCH.top, 4.55], [4.24, BENCH.top + 0.05, 4.62]);
  for (let k = 0; k < 6; k++) {
    const x = 4.03 + k * 0.035;
    pcyl('f', 'glass', 0xd4e8ec, [x, BENCH.top + 0.01, 4.585], [x, BENCH.top + 0.11, 4.585], 0.006, 8);
    if (k % 2 === 0) pcyl('f', 'plastic', 0x8a3030, [x, BENCH.top + 0.01, 4.585], [x, BENCH.top + 0.045, 4.585], 0.0055, 8);
  }
  pbox('f', 'enamel', 0x2e3236, [5.2, BENCH.top, 4.55], [5.36, BENCH.top + 0.02, 4.75]);
  pcyl('f', 'enamel', 0x2e3236, [5.28, BENCH.top + 0.02, 4.72], [5.28, BENCH.top + 0.2, 4.68], 0.018, 10);
  pcyl('f', 'metal', 0x9aa0a4, [5.28, BENCH.top + 0.2, 4.68], [5.28, BENCH.top + 0.14, 4.6], 0.012, 10);
  pbox('f', 'plastic', 0xe6e8e8, [5.2, BENCH.top + 0.06, 4.56], [5.36, BENCH.top + 0.07, 4.66]);
  const clipboard = (x: number, y: number, z: number, yaw: number): void => {
    pbox('f', 'paint', 0x6b4a2c, [x - 0.115, y, z - 0.155], [x + 0.115, y + 0.006, z + 0.155], [0, yaw, 0]);
    pbox('f', 'paper', 0xeceae2, [x - 0.1, y + 0.006, z - 0.135], [x + 0.1, y + 0.008, z + 0.13], [0, yaw, 0]);
    pbox('f', 'metal', 0xa8aeb2, [x - 0.04, y + 0.006, z + 0.12], [x + 0.04, y + 0.016, z + 0.15], [0, yaw, 0]);
  };
  clipboard(4.9, BENCH.top, 6.1, 0.25);
  clipboard(6.0, COUNTER_S.top, 0.38, -0.1);
  pbox('f', 'paper', 0x3a5878, [3.35, BENCH.top, 5.9], [3.55, BENCH.top + 0.02, 6.16], [0, 0.4, 0]);
  // The fume hood: a body on the south wall, its open sash (glass in a steel frame), the dark work chamber and its light.
  box([HOOD.x0, 0, HOOD.z0], [HOOD.x1, HOOD.work, HOOD.z1], cabinetPaint, 'hood_base', 'metal');
  box([HOOD.x0, HOOD.work, HOOD.z0], [HOOD.x0 + 0.06, HOOD.top, HOOD.z1], cabinetPaint, 'hood_side_w', 'metal');
  box([HOOD.x1 - 0.06, HOOD.work, HOOD.z0], [HOOD.x1, HOOD.top, HOOD.z1], cabinetPaint, 'hood_side_e', 'metal');
  box([HOOD.x0, HOOD.top - 0.42, HOOD.z0], [HOOD.x1, HOOD.top, HOOD.z1], cabinetPaint, 'hood_top', 'metal');
  box([HOOD.x0 + 0.06, HOOD.work, HOOD.z0], [HOOD.x1 - 0.06, HOOD.top - 0.42, HOOD.z0 + 0.05], kit.surface({ color: 0x9aa6ae, roughness: 0.5, metalness: 0.2 }), 'hood_back', 'metal');
  box([HOOD.x0 + 0.06, HOOD.work, HOOD.z0], [HOOD.x1 - 0.06, HOOD.work + 0.02, HOOD.z1 - 0.02], darkSteel, 'hood_work', 'metal');
  col([HOOD.x0, HOOD.work, HOOD.z1 - 0.04], [HOOD.x1, HOOD.top, HOOD.z1], 'hood_sash', 'metal');
  {
    const sash = new THREE.Mesh(new THREE.PlaneGeometry(HOOD.x1 - HOOD.x0 - 0.14, 0.62), labGlass);
    geosOwn.push(sash.geometry);
    sash.position.set((HOOD.x0 + HOOD.x1) / 2, HOOD.work + 0.62 + 0.31, HOOD.z1 - 0.02);
    sash.renderOrder = 1;
    root.add(sash);
    pbox('f', 'metal', 0xb0b8bc, [HOOD.x0 + 0.06, HOOD.work + 0.6, HOOD.z1 - 0.035], [HOOD.x1 - 0.06, HOOD.work + 0.64, HOOD.z1 - 0.005]);
    pbox('f', 'metal', 0xb0b8bc, [HOOD.x0 + 0.2, HOOD.work + 0.6, HOOD.z1 - 0.005], [HOOD.x1 - 0.2, HOOD.work + 0.62, HOOD.z1 + 0.015]);
    // The hood's airflow monitor (a small panel, a green lamp), the baffle slots on its back, a hazard sticker on the sash frame.
    pbox('f', 'plastic', 0x2a2e32, [HOOD.x1 - 0.055, 1.55, HOOD.z1 + 0.0], [HOOD.x1 - 0.005, 1.7, HOOD.z1 + 0.02]);
    psph('f', 'glow', 0x40ff80, [HOOD.x1 - 0.03, 1.66, HOOD.z1 + 0.022], 0.006, 8);
    pbox('f', 'paper', 0xf0eee6, [HOOD.x1 - 0.05, 1.57, HOOD.z1 + 0.021], [HOOD.x1 - 0.01, 1.62, HOOD.z1 + 0.023]);
    for (let k = 0; k < 3; k++) pbox('f', 'metal', 0x3a4248, [HOOD.x0 + 0.2, HOOD.work + 0.25 + k * 0.3, HOOD.z0 + 0.05], [HOOD.x1 - 0.2, HOOD.work + 0.27 + k * 0.3, HOOD.z0 + 0.056]);
    pbox('f', 'paint', 0xe8c020, [HOOD.x0 + 0.08, HOOD.top - 0.4, HOOD.z1], [HOOD.x0 + 0.2, HOOD.top - 0.3, HOOD.z1 + 0.003]);
    pbox('f', 'paint', 0x1a1a1a, [HOOD.x0 + 0.12, HOOD.top - 0.38, HOOD.z1 + 0.003], [HOOD.x0 + 0.16, HOOD.top - 0.32, HOOD.z1 + 0.004]);
    // The base cabinet's doors and handles under the work top.
    for (const x of [HOOD.x0 + 0.06, (HOOD.x0 + HOOD.x1) / 2 + 0.01]) {
      pbox('f', 'paint', 0xc4ccd0, [x, 0.1, HOOD.z1], [x + (HOOD.x1 - HOOD.x0) / 2 - 0.08, HOOD.work - 0.06, HOOD.z1 + 0.008]);
      pbox('f', 'metal', 0x9aa2a8, [x + 0.3, HOOD.work - 0.2, HOOD.z1 + 0.008], [x + 0.32, HOOD.work - 0.1, HOOD.z1 + 0.02]);
    }
    flask(1.5, HOOD.work + 0.02, 0.4, 0.05, 0.16);
    beaker(1.9, HOOD.work + 0.02, 0.45, 0.04, 0.1);
    pcyl('h', 'metal', 0x9aa4aa, [1.8, HOOD.top, 0.4], [1.8, H, 0.4], 0.09, 14);
  }
  // The counter run on the south wall (cabinets, laminate top, a sink with a gooseneck tap).
  box([COUNTER_S.x0, 0, COUNTER_S.z0], [COUNTER_S.x1, COUNTER_S.top - 0.03, COUNTER_S.z1 - 0.04], cabinetPaint, 'counter_base', 'metal');
  box([COUNTER_S.x0, COUNTER_S.top - 0.03, COUNTER_S.z0], [COUNTER_S.x1, COUNTER_S.top, COUNTER_S.z1], laminate, 'counter_top', 'wood');
  for (let x = COUNTER_S.x0 + 0.05; x + 0.55 < COUNTER_S.x1; x += 0.6) {
    pbox('f', 'paint', 0xbcc6cc, [x, 0.1, COUNTER_S.z1 - 0.04], [x + 0.55, COUNTER_S.top - 0.06, COUNTER_S.z1 - 0.032]);
    pbox('f', 'metal', 0x9aa2a8, [x + 0.2, COUNTER_S.top - 0.13, COUNTER_S.z1 - 0.032], [x + 0.35, COUNTER_S.top - 0.115, COUNTER_S.z1 - 0.022]);
  }
  pbox('f', 'steel', 0xb4bcc2, [3.4, COUNTER_S.top - 0.003, 0.15], [3.9, COUNTER_S.top + 0.002, 0.55]);
  pbox('f', 'metal', 0x2c3236, [3.45, COUNTER_S.top - 0.001, 0.2], [3.85, COUNTER_S.top + 0.003, 0.5]);
  pcyl('f', 'metal', 0xc0c8cc, [3.65, COUNTER_S.top, 0.1], [3.65, COUNTER_S.top + 0.3, 0.1], 0.01, 8);
  pcyl('f', 'metal', 0xc0c8cc, [3.65, COUNTER_S.top + 0.3, 0.1], [3.65, COUNTER_S.top + 0.28, 0.26], 0.01, 8);
  // The steel cabinets on the north wall (glass doors over boxes and binders), a waste bin, the lab table (west).
  box([CABINETS.x0, 0, CABINETS.z0], [CABINETS.x1, CABINETS.top, CABINETS.z1], cabinetPaint, 'cabinets', 'metal');
  for (let x = CABINETS.x0 + 0.03; x + 0.9 < CABINETS.x1; x += 0.92) {
    pbox('f', 'paint', 0xb4bec4, [x, 0.08, CABINETS.z0 - 0.01], [x + 0.89, 0.86, CABINETS.z0]);
    pbox('f', 'metal', 0x8a9298, [x + 0.42, 0.7, CABINETS.z0 - 0.022], [x + 0.47, 0.78, CABINETS.z0 - 0.01]);
    pbox('f', 'metal', 0x3a4448, [x + 0.03, 0.95, CABINETS.z0 - 0.004], [x + 0.86, CABINETS.top - 0.06, CABINETS.z0]);
    for (let k = 0; k < 4; k++) pbox('f', 'paper', [0xb89a6a, 0x4a6a8a, 0xc8c4b8, 0x7a5a3a][k % 4] as number, [x + 0.08 + k * 0.19, 1.0, CABINETS.z0 + 0.05], [x + 0.22 + k * 0.19, 1.3, CABINETS.z0 + 0.35]);
    pbox('f', 'glass', 0xc4d8e0, [x + 0.03, 0.95, CABINETS.z0 - 0.012], [x + 0.86, CABINETS.top - 0.06, CABINETS.z0 - 0.008]);
  }
  box([TABLE.x0, TABLE.top - 0.03, TABLE.z0], [TABLE.x1, TABLE.top, TABLE.z1], kit.surface({ color: 0xb8c0c4, roughness: 0.35, metalness: 0.5 }), 'lab_table', 'metal');
  for (const [x, z] of [[TABLE.x0 + 0.04, TABLE.z0 + 0.04], [TABLE.x1 - 0.04, TABLE.z0 + 0.04], [TABLE.x0 + 0.04, TABLE.z1 - 0.04], [TABLE.x1 - 0.04, TABLE.z1 - 0.04]] as const) {
    pcyl('f', 'metal', 0x9aa2a8, [x, 0, z], [x, TABLE.top - 0.03, z], 0.02, 8);
    cylCol([x, 0, z], [x, TABLE.top - 0.03, z], 0.02, 'table_leg', 'metal');
  }
  pbox('f', 'metal', 0x9aa2a8, [TABLE.x0 + 0.04, 0.16, TABLE.z0 + 0.03], [TABLE.x1 - 0.04, 0.18, TABLE.z0 + 0.05]);
  clipboard(1.2, TABLE.top, 8.2, 1.4);
  pbox('f', 'paper', 0xd8d2c0, [1.55, TABLE.top, 8.0], [1.85, TABLE.top + 0.12, 8.3]);
  // Gas canisters by the west wall (green, a yellow band, chained to the wall), a hazmat suit hanging on its hook over them.
  const canister = (x: number, z: number): void => {
    pcyl('f', 'enamel', 0x3e6a4e, [x, 0, z], [x, 0.86, z], 0.085, 18);
    psph('f', 'enamel', 0x3e6a4e, [x, 0.86, z], 0.085, 14, [1, 0.55, 1]);
    pcyl('f', 'paint', 0xc8a020, [x, 0.66, z], [x, 0.72, z], 0.087, 18);
    pcyl('f', 'metal', 0x8c9296, [x, 0.9, z], [x, 0.99, z], 0.022, 10, 0.026);
    cylCol([x, 0, z], [x, 0.94, z], 0.085, 'canister', 'metal');
  };
  for (const z of [1.7, 1.95, 2.5]) canister(0.2, z);
  pcyl('f', 'metal', 0x8a9298, [0.02, 0.7, 1.55], [0.02, 0.7, 2.65], 0.006, 6);
  // ---- Lab walls' small things: a hazard notice board, an eye wash station, a fire extinguisher.
  pbox('f', 'paint', 0x2a4a7a, [0.003, 1.3, 5.6], [0.012, 1.9, 6.4]);
  pbox('f', 'paper', 0xf0eee8, [0.012, 1.38, 5.68], [0.016, 1.62, 5.95]);
  pbox('f', 'paper', 0xfff2a0, [0.012, 1.42, 6.02], [0.016, 1.8, 6.3]);
  pbox('f', 'paper', 0xf0eee8, [0.012, 1.66, 5.7], [0.016, 1.84, 5.9]);
  // P7-288: the shared extinguisher, standing on the floor strapped to the lab's east wall, its sign over it.
  fireExtinguisher(pb, { at: [LAB.x1, 0, 9.4], yaw: -HALF_PI }, { base: 0 });
  cylCol([LAB.x1 - EXT_AXIS_Z, 0, 9.4], [LAB.x1 - EXT_AXIS_Z, 0.5, 9.4], EXT_R, 'extinguisher', 'metal');
  // A first aid box on the wall (green, a white cross).
  pbox('f', 'plastic', 0x2e8a52, [8.9, 1.3, 7.2], [9.0, 1.6, 7.5]);
  pbox('f', 'plastic', 0xf2f2ee, [8.896, 1.43, 7.31], [8.9, 1.47, 7.39]);
  pbox('f', 'plastic', 0xf2f2ee, [8.896, 1.41, 7.33], [8.9, 1.49, 7.37]);

  // ---- The decon corridor: the two chambers (the shared prefab, frosted wire glass), the console between them, hazard paint.
  const chamberGroup = new THREE.Group();
  chamberGroup.name = 'kujo_chambers';
  root.add(chamberGroup);
  geosOwn.push(...buildGasChambers(chamberGroup, kit, colliders, CHAMBERS, { frosted: true, cast: shadowsOn }));
  box([CONSOLE.x0, 0, CONSOLE.z0], [CONSOLE.x1, CONSOLE.top, CONSOLE.z1], cabinetPaint, 'console', 'metal');
  pbox('f', 'rubber', 0x24282c, [CONSOLE.x0, 0, CONSOLE.z0 - 0.004], [CONSOLE.x1, 0.08, CONSOLE.z1 + 0.004]);
  // The console's face at each end: a panel of buttons and a small screen (its glow is a practical).
  const screenMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0a1418, emissive: 0x6ad8c8, emissiveIntensity: 0.6, roughness: 0.2 }));
  practicals.push({ material: screenMat, emissiveBase: 0.6, minOn: 1 });
  for (const [x, s] of [[CONSOLE.x0, -1], [CONSOLE.x1, 1]] as const) {
    pbox('f', 'metal', 0x2e3438, [x + (s < 0 ? -0.006 : 0), 0.62, 4.15], [x + (s > 0 ? 0.006 : 0), 0.98, 4.85]);
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.16), screenMat);
    geosOwn.push(sc.geometry);
    sc.position.set(x + s * 0.008, 0.88, 4.5);
    sc.rotation.y = (s * Math.PI) / 2;
    root.add(sc);
    loose.push(sc);
    for (let k = 0; k < 4; k++) psph('f', 'plastic', [0xc83028, 0x30a050, 0xd8b030, 0xe8e8e8][k] as number, [x + s * 0.008, 0.7, 4.3 + k * 0.13], 0.014, 8);
  }

  // ---- The cage room: the racks (frames, shelf boards, cages; solid colliders up to the wire roofs at 1.2 m), the crates, the
  // hose, Tetsu's table and cage.
  const frameColor = 0x8a949a;
  const rackBoxes: CoverBox[] = [];
  /** P6-020: each front is a door (`CageDoors`): its quad's first vertex, hinge, width, plane. */
  const cageFronts: CageDoor[] = [];
  const buildRack = (r: Rack): void => {
    col([r.x0, 0, r.z0], [r.x1, RACK_TOP, r.z1], `rack_${r.id}`, 'metal');
    rackBoxes.push({ min: [r.x0, 0, r.z0], max: [r.x1, RACK_TOP, r.z1] });
    // Posts at the ends and every 1.2 m, both faces.
    const nPost = Math.max(1, Math.round((r.x1 - r.x0) / 1.2));
    for (let k = 0; k <= nPost; k++) {
      const x = r.x0 + ((r.x1 - r.x0) * k) / nPost;
      for (const z of [r.z0, r.z1]) {
        const x0 = Math.max(r.x0, x - 0.018);
        const z0 = Math.max(r.z0, z - 0.018);
        box([x0, 0, z0], [Math.min(r.x1, x0 + 0.036), RACK_TOP + 0.03, Math.min(r.z1, z0 + 0.036)], frameSteel, 'rack_post', null);
        pbox('f', 'metal', 0x4a5054, [x0 - 0.01, 0, z0 - 0.01], [x0 + 0.046, 0.008, z0 + 0.046]);
      }
    }
    // Shelf boards under each tier (a lip on the faces), a kick rail at the floor.
    for (const t of TIERS) box([r.x0, t - 0.025, r.z0], [r.x1, t, r.z1], frameSteel, 'rack_board', null);
    for (const sl of r.face === 0 ? [-1, 1] : [r.face]) {
      const z = sl > 0 ? r.z1 : r.z0;
      for (const t of TIERS) pbox('f', 'metal', frameColor, [r.x0, t - 0.04, z - (sl > 0 ? 0 : 0.012)], [r.x1, t - 0.02, z + (sl > 0 ? 0.012 : 0)]);
    }
    // The cages: fronts (the veil), backs and roofs (the opaque wire), front frames, water bottles, bedding.
    const wireTile = 0.32;
    for (const s of cageSlots(r)) {
      const zf = s.face > 0 ? s.zFront - 0.004 : s.zFront + 0.004;
      const y0 = s.y;
      const y1 = s.y + CAGE_H;
      const ym = (y0 + y1) / 2;
      const frontBase = quad(wireFront, [s.x, ym, zf], [1, 0, 0], [0, 1, 0], CAGE_W - 0.03, CAGE_H - 0.01, 0.06);
      cageFronts.push({ base: frontBase, hinge: s.x - (CAGE_W - 0.03) / 2, width: CAGE_W - 0.03, z: zf, face: s.face });
      quad(cageBack, [s.x, ym, s.zBack], [-s.face, 0, 0], [0, 1, 0], CAGE_W - 0.03, CAGE_H - 0.01, wireTile);
      // Side walls between neighbouring cages (opaque wire, seen through the fronts).
      for (const dx of [-1, 1]) quad(cageBack, [s.x + (dx * (CAGE_W - 0.03)) / 2, ym, (zf + s.zBack) / 2], [0, 0, dx * s.face], [0, 1, 0], Math.abs(zf - s.zBack), CAGE_H - 0.01, wireTile);
      if (s.tier === TIERS.length - 1) quad(wireSolid, [s.x, y1 - 0.002, (zf + s.zBack) / 2], [1, 0, 0], [0, 0, -s.face], CAGE_W - 0.03, Math.abs(zf - s.zBack), 0.1);
      // The front frame: posts at each side, a top and a bottom bar, the door's latch.
      const zo = s.face > 0 ? zf : zf - 0.008;
      pbox('f', 'metal', frameColor, [s.x - CAGE_W / 2 + 0.008, y0, zo], [s.x - CAGE_W / 2 + 0.02, y1, zo + 0.008]);
      pbox('f', 'metal', frameColor, [s.x + CAGE_W / 2 - 0.02, y0, zo], [s.x + CAGE_W / 2 - 0.008, y1, zo + 0.008]);
      pbox('f', 'metal', frameColor, [s.x - CAGE_W / 2 + 0.008, y1 - 0.012, zo], [s.x + CAGE_W / 2 - 0.008, y1, zo + 0.008]);
      pbox('f', 'metal', frameColor, [s.x - CAGE_W / 2 + 0.008, y0, zo], [s.x + CAGE_W / 2 - 0.008, y0 + 0.012, zo + 0.008]);
      pbox('f', 'metal', 0x5a6064, [s.x + 0.12, ym - 0.02, zo + (s.face > 0 ? 0.008 : -0.006)], [s.x + 0.15, ym + 0.02, zo + (s.face > 0 ? 0.014 : 0)]);
      // A water bottle clipped to the front (its spout through the wire) and shredded paper bedding.
      if (s.index % 2 === 0) {
        const bz = s.zFront - s.face * 0.03;
        pcyl('f', 'plastic', 0xc8dce4, [s.x - 0.16, y0 + 0.12, bz], [s.x - 0.16, y0 + 0.27, bz], 0.022, 10);
        pcyl('f', 'metal', 0xa0a8ac, [s.x - 0.16, y0 + 0.07, bz], [s.x - 0.16, y0 + 0.12, bz], 0.004, 6);
      }
      pbox('f', 'shreds', 0xd6ccb4, [s.x - 0.2, y0, Math.min(zf, s.zBack) + 0.05], [s.x + 0.2, y0 + 0.018, Math.max(zf, s.zBack) - 0.05]);
    }
    // The rack's end panels (opaque wire) at both ends.
    for (const [x, dir] of [[r.x0, -1], [r.x1, 1]] as const) {
      for (const t of TIERS) quad(wireSolid, [x + dir * 0.002, t + CAGE_H / 2, (r.z0 + r.z1) / 2], [0, 0, dir], [0, 1, 0], r.z1 - r.z0 - 0.04, CAGE_H - 0.01, 0.1);
    }
  };
  for (const r of RACKS) buildRack(r);
  // Route B's crates (two stacked supply crates, the high one on a pallet's offcut), with stencilled lids.
  box([CRATE_LO.x0, 0, CRATE_LO.z0], [CRATE_LO.x1, CRATE_LO.top, CRATE_LO.z1], kit.surface({ color: 0x4a6a8a, roughness: 0.6 }), 'crate_lo', 'wood', { cast: true });
  box([CRATE_HI.x0, 0, CRATE_HI.z0], [CRATE_HI.x1, CRATE_HI.top, CRATE_HI.z1], kit.surface({ color: 0x3a5a7a, roughness: 0.6 }), 'crate_hi', 'wood', { cast: true });
  for (const c of [CRATE_LO, CRATE_HI]) {
    pbox('f', 'plastic', 0x2c3e52, [c.x0 - 0.004, c.top - 0.05, c.z0 - 0.004], [c.x1 + 0.004, c.top - 0.03, c.z1 + 0.004]);
    pbox('f', 'plastic', 0x2c3e52, [c.x0 - 0.004, 0.0, c.z0 - 0.004], [c.x1 + 0.004, 0.03, c.z1 + 0.004]);
    pbox('f', 'paper', 0xe8e4d8, [c.x0 + 0.06, c.top * 0.5, c.z1], [c.x1 - 0.06, c.top * 0.5 + 0.08, c.z1 + 0.003]);
  }
  // The wash hose: a reel on the east wall, the hose off its drum over a bracket's hook past R2b's end, hanging to a coil on
  // the floor (the hanging length is route B's pole).
  const reelY = 1.62;
  const reelZ = HOSE.z + 0.45;
  pcyl('f', 'paint', 0xc83a2a, [CAGES.x1 - 0.005, reelY, reelZ], [CAGES.x1 - 0.2, reelY, reelZ], 0.17, 20);
  pcyl('f', 'paint', 0x2c6a3a, [CAGES.x1 - 0.03, reelY, reelZ], [CAGES.x1 - 0.175, reelY, reelZ], 0.12, 18);
  pcyl('f', 'metal', 0x8a9298, [CAGES.x1 - 0.21, reelY, reelZ], [CAGES.x1 - 0.24, reelY, reelZ], 0.03, 10);
  pbox('f', 'metal', 0x6c767c, [CAGES.x1 - 0.03, HOSE.top - 0.02, HOSE.z - 0.02], [CAGES.x1, HOSE.top + 0.06, HOSE.z + 0.02]);
  pcyl('f', 'metal', 0x8a9298, [CAGES.x1 - 0.01, HOSE.top + 0.02, HOSE.z], [HOSE.x - 0.01, HOSE.top + 0.02, HOSE.z], 0.01, 8);
  pcyl('f', 'metal', 0x8a9298, [HOSE.x - 0.01, HOSE.top + 0.02, HOSE.z], [HOSE.x - 0.01, HOSE.top + 0.07, HOSE.z], 0.008, 8);
  pcyl('f', 'rubber', 0x2c6a3a, [HOSE.x, 0.02, HOSE.z], [HOSE.x, HOSE.top, HOSE.z], HOSE.r, 10);
  pb.tube('rubber', 0x2c6a3a, [[HOSE.x, HOSE.top, HOSE.z], [HOSE.x + 0.02, HOSE.top + 0.05, HOSE.z], [HOSE.x + 0.12, HOSE.top + 0.04, HOSE.z + 0.08], [CAGES.x1 - 0.12, reelY + 0.13, reelZ - 0.05], [CAGES.x1 - 0.1, reelY + 0.1, reelZ]], HOSE.r, undefined, 8, 24);
  for (let k = 0; k < 3; k++) pb.torus('rubber', 0x2c6a3a, 0.16 - k * 0.012, HOSE.r, { at: [HOSE.x + 0.36, HOSE.r + k * HOSE.r * 1.9, HOSE.z + 0.02], rot: [Math.PI / 2, 0, 0] }, 8, 28);
  pcyl('f', 'metal', 0x9a8a50, [HOSE.x, 0.0, HOSE.z], [HOSE.x, 0.03, HOSE.z], HOSE.r + 0.004, 10);
  // P6-017: thinner than the drawn hose: the rat (6 cm wide) comes off its foot beside the rack's end, in a 5.9 cm gap to the hose.
  cylCol([HOSE.x, 0, HOSE.z], [HOSE.x, HOSE.top, HOSE.z], 0.006, 'wash_hose', 'cloth');
  // Tetsu's table (steel, legs and a lower shelf) and his cage on it (the Kujo field cage), a lock and a red tag.
  box([TETSU_TABLE.x0, TETSU_TABLE.top - 0.03, TETSU_TABLE.z0], [TETSU_TABLE.x1, TETSU_TABLE.top, TETSU_TABLE.z1], kit.surface({ color: 0xb4bcc0, roughness: 0.35, metalness: 0.55 }), 'tetsu_table', 'metal');
  for (const [x, z] of [[TETSU_TABLE.x0 + 0.03, TETSU_TABLE.z0 + 0.03], [TETSU_TABLE.x1 - 0.03, TETSU_TABLE.z0 + 0.03], [TETSU_TABLE.x0 + 0.03, TETSU_TABLE.z1 - 0.03], [TETSU_TABLE.x1 - 0.03, TETSU_TABLE.z1 - 0.03]] as const) {
    pcyl('f', 'metal', 0x9aa2a8, [x, 0, z], [x, TETSU_TABLE.top - 0.03, z], 0.018, 8);
    cylCol([x, 0, z], [x, TETSU_TABLE.top - 0.03, z], 0.018, 'tetsu_table_leg', 'metal');
  }
  pbox('f', 'metal', 0xa8b0b4, [TETSU_TABLE.x0 + 0.03, 0.2, TETSU_TABLE.z0 + 0.03], [TETSU_TABLE.x1 - 0.03, 0.215, TETSU_TABLE.z1 - 0.03]);
  // The top's apron (a steel rim under its edge) and a cross brace under it: from rat height the underside reads as a table.
  const ty = TETSU_TABLE.top - 0.03;
  pbox('f', 'steel', 0xb4bcc0, [TETSU_TABLE.x0 + 0.01, ty - 0.07, TETSU_TABLE.z0 + 0.01], [TETSU_TABLE.x1 - 0.01, ty, TETSU_TABLE.z0 + 0.025]);
  pbox('f', 'steel', 0xb4bcc0, [TETSU_TABLE.x0 + 0.01, ty - 0.07, TETSU_TABLE.z1 - 0.025], [TETSU_TABLE.x1 - 0.01, ty, TETSU_TABLE.z1 - 0.01]);
  pbox('f', 'steel', 0xb4bcc0, [TETSU_TABLE.x0 + 0.01, ty - 0.07, TETSU_TABLE.z0 + 0.01], [TETSU_TABLE.x0 + 0.025, ty, TETSU_TABLE.z1 - 0.01]);
  pbox('f', 'steel', 0xb4bcc0, [TETSU_TABLE.x1 - 0.025, ty - 0.07, TETSU_TABLE.z0 + 0.01], [TETSU_TABLE.x1 - 0.01, ty, TETSU_TABLE.z1 - 0.01]);
  pbox('f', 'metal', 0x8a9298, [TETSU_TABLE.x0 + 0.03, ty - 0.03, (TETSU_TABLE.z0 + TETSU_TABLE.z1) / 2 - 0.01], [TETSU_TABLE.x1 - 0.03, ty, (TETSU_TABLE.z0 + TETSU_TABLE.z1) / 2 + 0.01]);
  const tetsuCage = buildKujoCageMesh();
  tetsuCage.position.set((TETSU_TABLE.x0 + TETSU_TABLE.x1) / 2 - 0.04, TETSU_TABLE.top, (TETSU_TABLE.z0 + TETSU_TABLE.z1) / 2);
  // The door (local +z) toward the aisle (west).
  tetsuCage.rotation.y = -HALF_PI;
  tetsuCage.name = 'tetsu_cage';
  root.add(tetsuCage);
  pbox('f', 'metal', 0x8a7a40, [TETSU_TABLE.x0 + 0.08, TETSU_TABLE.top + 0.06, 4.46], [TETSU_TABLE.x0 + 0.1, TETSU_TABLE.top + 0.1, 4.54]);
  // Folded hazmat suits in clear bags stacked on R3's top (route A's soft landing).
  box([SUITS.x0, RACK_TOP, SUITS.z0], [SUITS.x1, SUITS.top, SUITS.z1], kit.surface({ color: 0x9aa6ae, roughness: 0.8 }), 'suits', 'cloth', { cast: true });
  for (let k = 0; k < 2; k++) {
    const y = RACK_TOP + 0.035 * (k + 1);
    pbox('f', 'bag', 0xaab6be, [SUITS.x0 - 0.006 + k * 0.004, y - 0.004, SUITS.z0 - 0.006], [SUITS.x1 + 0.006 - k * 0.006, y + 0.002, SUITS.z1 + 0.004]);
  }
  pbox('f', 'paper', 0xf0d040, [SUITS.x0 + 0.15, SUITS.top, SUITS.z0 + 0.12], [SUITS.x0 + 0.33, SUITS.top + 0.002, SUITS.z0 + 0.26]);
  pbox('f', 'plastic', 0x3a6ab0, [SUITS.x0 + 0.4, SUITS.top, SUITS.z1 - 0.2], [SUITS.x0 + 0.47, SUITS.top + 0.002, SUITS.z1 - 0.06]);
  // The feed sacks and a bucket by the north rack (the cage room's hide spot is among the sacks).
  for (const [x, z, ry] of [[15.8, 9.2, 0.3], [16.15, 9.55, -0.4], [15.75, 9.75, 1.2]] as const) {
    pbox('f', 'cloth', 0xc8b88a, [x - 0.18, 0, z - 0.12], [x + 0.18, 0.16, z + 0.12], [0, ry, 0]);
    psph('f', 'cloth', 0xc8b88a, [x, 0.14, z], 0.13, 10, [1.4, 0.35, 0.9]);
  }

  // ---- Lights: the tube lamps (practicals the gem reads), each a fixture on two chains; render only fills.
  const tubeGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.2, 10);
  const housingGeo = new THREE.BoxGeometry(1.3, 0.05, 0.16);
  geosOwn.push(tubeGeo, housingGeo);
  const tubeLights: THREE.SpotLight[] = [];
  const reflectionCards: ReflectionCardSpec[] = [];
  const volumes: LightVolume[] = [];
  const glare: GlareSource[] = [];
  const T0 = KUJO_LOOK.tube;
  for (const [x, z, name, own] of TUBES) {
    const g = new THREE.Group();
    g.position.set(x, T0.y, z);
    for (const dz of [-0.035, 0.035]) {
      const t = new THREE.Mesh(tubeGeo, tubeMat);
      t.rotation.z = HALF_PI;
      t.position.set(0, -0.03, dz);
      g.add(t);
    }
    const hsg = new THREE.Mesh(housingGeo, darkSteel);
    hsg.position.y = 0.01;
    g.add(hsg);
    // P6-016: a troffer: it lights down, not the ceiling or the top of the duct beside it (the bake's fills give the ceiling).
    const cd = own?.cd ?? T0.cd;
    const light = new THREE.SpotLight(T0.color, cd, own?.dist ?? T0.dist, T0.angle, T0.penumbra, T0.decay);
    light.name = `kujo_tube_${name}`;
    light.position.y = -0.12;
    light.target.position.y = -3.0;
    light.castShadow = false;
    // P6-020: part 2's rooms are small and walled: their lamp's bounce double counted into one bright cream bake vertex on the floor
    // (the note in look-and-life). Their bounce comes from the bake fills over them.
    if (own) light.userData['bakeSkip'] = true;
    g.add(light, light.target);
    root.add(g);
    loose.push(g);
    tubeLights.push(light);
    const practical: Practical = { light, lightBase: cd, minOn: 0.95 };
    practicals.push(practical);
    for (const dx of [-0.55, 0.55]) pcyl('h', 'metal', 0x80888e, [x + dx, T0.y + 0.035, z], [x + dx, H - 0.3, z], 0.003, 4);
    const bulb: V3 = [x, T0.y - 0.04, z];
    glare.push({ ...KUJO_GLARE, id: `kujo_glare_${name}`, at: bulb, color: T0.color, light, lightBase: cd });
    // The wet rooms' tubes mirror in their floor (Medium's cards, the streak under High's SSR); the volumes hang in the cage room's air.
    if (WET_TUBES.has(name)) {
      reflectionCards.push({ center: bulb, half: [0.6, 0.03, 0.07], color: T0.color, intensity: 1.5, practical });
      if (name === 'cages_w' || name === 'cages_e') volumes.push({ ...KUJO_VOLUME, id: `kujo_vol_${name}`, from: [x, T0.y - 0.1, z], dir: [0, -1, 0], color: T0.color, light, lightBase: cd });
    }
  }
  const fills: THREE.PointLight[] = [];
  // P6-020 kept a brighter set with a dock fill for Low (no bake there); P7-182 bakes Low too, so every preset has these.
  for (const [x, y, z] of FILLS) {
    const f = new THREE.PointLight(KUJO_LOOK.fill.color, KUJO_LOOK.fill.cd, KUJO_LOOK.fill.dist, 1.0);
    f.position.set(x, y, z);
    f.name = 'kujo_fill';
    f.userData['noLight'] = true;
    f.userData['bakeSkip'] = true;
    root.add(f);
    fills.push(f);
  }

  // ---- P6-016: the cage room's monitor bank: three screens on a wall rail, a recorder box under them, cables down the tile.
  {
    const M = MONITORS;
    const halfW = M.w / 2;
    const xf = M.x + M.depth + 0.004;
    pbox('h', 'metal', 0x4a5258, [M.x, M.y + M.h / 2 + 0.03, 7.0], [M.x + 0.03, M.y + M.h / 2 + 0.06, 8.84]);
    pbox('h', 'metal', 0x4a5258, [M.x, M.y - M.h / 2 - 0.06, 7.0], [M.x + 0.03, M.y - M.h / 2 - 0.03, 8.84]);
    for (const z of M.z) {
      pbox('h', 'plastic', 0x20262a, [M.x + 0.03, M.y - M.h / 2 - 0.02, z - halfW - 0.015], [M.x + M.depth, M.y + M.h / 2 + 0.02, z + halfW + 0.015]);
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(M.w, M.h), monitorMat);
      geosOwn.push(sc.geometry);
      sc.position.set(xf, M.y, z);
      sc.rotation.y = HALF_PI;
      root.add(sc);
    }
    // The recorder under the bank, its green pilot, and the cable run down to the skirting.
    pbox('f', 'plastic', 0x262c30, [M.x, 1.16, 7.6], [M.x + 0.16, 1.24, 8.3]);
    psph('f', 'glow', 0x40ff80, [M.x + 0.162, 1.21, 7.66], 0.005, 8);
    pcyl('f', 'rubber', 0x2a2e33, [M.x + 0.02, 0.12, 8.2], [M.x + 0.02, 1.16, 8.2], 0.008, 6);
    pcyl('f', 'rubber', 0x2a2e33, [M.x + 0.03, 0.12, 8.26], [M.x + 0.03, 1.16, 8.26], 0.006, 6);
    const glow = new THREE.PointLight(KUJO_LOOK.monitors.color, KUJO_LOOK.monitors.cd, KUJO_LOOK.monitors.dist, KUJO_LOOK.monitors.decay);
    glow.name = 'kujo_monitors';
    glow.position.set(M.x + 0.55, M.y - 0.15, 7.92);
    glow.castShadow = false;
    root.add(glow);
    practicals.push({ light: glow, lightBase: KUJO_LOOK.monitors.cd, material: monitorMat, emissiveBase: KUJO_LOOK.monitors.emissive, minOn: 1 });
  }

  // ---- Small props (prefabs) and decals.
  const place = (id: string, x: number, y: number, z: number, ry = 0, s = 1): THREE.Object3D => {
    const o = propKit.object(id);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
    loose.push(o);
    smalls.push({ id, pos: [x, y, z] });
    return o;
  };
  // A pedal bin (white, a yellow biohazard lid) by the counter's end.
  pcyl('f', 'plastic', 0xe8ecee, [8.6, 0, 0.95], [8.6, 0.36, 0.95], 0.14, 16, 0.13);
  pcyl('f', 'plastic', 0xe8c020, [8.6, 0.36, 0.95], [8.6, 0.39, 0.95], 0.145, 16);
  pbox('f', 'metal', 0x8a9298, [8.55, 0, 0.78], [8.65, 0.02, 0.84]);
  colliders.push({ shape: 'cylinder', pos: [8.6, 0.195, 0.95], halfHeight: 0.195, radius: 0.145, tag: 'bin', surface: 'metal' });
  place('paper_scrap', 7.3, 0, 1.2, 0.6);
  place('rubber_band', 2.9, 0, 3.6, 0.2);
  place('paper_ball', 6.8, 0, 7.1, 1.1);
  place('cable_coil', 0.4, 0, 9.6, 0.3);
  place('paper_scrap', 5.4, 0, 7.4, 2.1);
  place('rubber_band', 8.2, 0, 4.1, 1.0);
  place('paper_scrap', 3.3, BENCH.top, 6.25, 0.9);
  place('rubber_band', 4.3, BENCH.top, 4.5, 0.4);
  place('paper_scrap', 10.0, 0, 3.3, 1.7);
  place('rubber_band', 14.7, 0, 5.7, 0.5);
  place('bucket', 24.6, 0, 9.2, 0.6);
  colliders.push({ shape: 'cylinder', pos: [24.6, 0.14, 9.2], halfHeight: 0.14, radius: 0.14, tag: 'bucket', surface: 'metal' });
  // A blue chemical drum (plastic, two bungs on its lid, a hazard label).
  pcyl('f', 'plastic', 0x2a5a9a, [24.55, 0, 8.4], [24.55, 0.88, 8.4], 0.28, 22);
  for (const y of [0.3, 0.6]) pcyl('f', 'plastic', 0x24508a, [24.55, y - 0.015, 8.4], [24.55, y + 0.015, 8.4], 0.285, 22);
  pcyl('f', 'plastic', 0x1e4478, [24.47, 0.88, 8.33], [24.47, 0.9, 8.33], 0.03, 10);
  pcyl('f', 'plastic', 0x1e4478, [24.64, 0.88, 8.47], [24.64, 0.9, 8.47], 0.022, 10);
  pbox('f', 'paper', 0xf0d040, [24.4, 0.45, 8.118], [24.62, 0.62, 8.122]);
  colliders.push({ shape: 'cylinder', pos: [24.55, 0.45, 8.4], halfHeight: 0.45, radius: 0.285, tag: 'drum', surface: 'metal' });
  place('paper_scrap', 18.5, 0, 4.0, 0.4);
  place('rubber_band', 21.0, 0, 5.3, 2.2);
  place('paper_scrap', 22.6, 0, 1.3, 1.2);
  place('cable_coil', 16.0, 0, 10.6, 0.9);
  place('paper_ball', 20.1, 0, 8.4, 0.3);
  place('rubber_band', 17.4, 0, 1.2, 0.7);
  place('paper_scrap', 23.6, 0, 3.4, 2.4);
  // A stack of white bedding boxes (plastic wrapped) by the north rack.
  box([18.98, 0, 8.82], [19.42, 0.3, 9.18], kit.surface({ color: 0x9ca2a4, roughness: 0.7 }), 'bedding_box', 'cardboard', { cast: true });
  pbox('f', 'paper', 0x3a6ab0, [19.05, 0.12, 9.18], [19.35, 0.2, 9.183]);
  // Near the crates and on the rack tops (route B's run and route A's landing): a dropped tag, zip ties, a spent glove's cuff.
  place('paper_scrap', 15.9, 0, 3.35, 0.8);
  place('rubber_band', 15.3, 0, 3.6, 1.9);
  place('paper_scrap', 19.0, RACK_TOP, 2.6, 2.0);
  place('rubber_band', 20.9, RACK_TOP, 2.15, 0.6);
  place('paper_scrap', 23.2, RACK_TOP, 6.9, 1.1);
  place('rubber_band', 22.4, RACK_TOP, 6.45, 2.4);
  const decals = new DecalBatch(26, [-1, -1]); // P7-104: one cell for the whole floor (20 m split the floor decals at x 19)
  const g = (id: string, x: number, z: number, yaw: number, scale: number, o: { tint?: number; opacity?: number } = {}): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground', ...o });
  const tags: DecalPlacement[] = [];
  for (const r of RACKS) {
    for (const s of cageSlots(r)) {
      if ((s.index + s.tier) % 3 !== 0) continue;
      tags.push({ id: 'decal_cage_tag_blank', pos: [s.x + 0.08, s.y + CAGE_H - 0.07, s.zFront + s.face * 0.006], yaw: s.face > 0 ? 0 : Math.PI, scale: 1, orient: 'wall', roll: 0.12 * (((s.index * 7) % 5) - 2) });
    }
  }
  decals.addAll([
    ...tags,
    g('decal_floor_drain_steel', 4.6, 7.9, 0, 1),
    g('decal_floor_drain_steel', 20.1, 4.5, 0, 1),
    g('decal_floor_drain_steel', 12.1, 4.5, 0.1, 0.9),
    g('decal_hazard_arrow_floor', 8.4, 3.5, HALF_PI, 0.8, { opacity: 0.85 }),
    g('decal_hazard_arrow_floor', 8.4, 5.5, HALF_PI, 0.8, { opacity: 0.85 }),
    g('decal_hazard_arrow_floor', 16.2, 4.5, HALF_PI, 1.0, { opacity: 0.8 }),
    g('decal_rat_fur_tufts', 17.3, 3.1, 0.4, 1),
    g('decal_rat_fur_tufts', 19.9, 5.9, 1.9, 1.2),
    g('decal_rat_fur_tufts', 22.8, 3.2, 2.6, 0.9),
    g('decal_rat_fur_tufts', 18.4, 7.4, 0.8, 1),
    g('decal_rat_fur_tufts', 23.1, 9.6, 1.4, 1.1),
    g('decal_grime_smudge', 21.3, 4.1, 0.6, 1.1, { opacity: 0.5 }),
    g('decal_grime_smudge', 6.3, 7.6, 2.2, 0.8, { opacity: 0.45 }),
    g('decal_muddy_footprint', 19.0, 4.8, HALF_PI, 0.8, { tint: 0x8a8a80, opacity: 0.6 }),
    g('decal_muddy_footprint', 18.2, 4.3, HALF_PI, 0.8, { tint: 0x8a8a80, opacity: 0.6 }),
    g('decal_receipt_crumpled', 13.8, 5.6, 0.9, 0.8),
  ]);

  // ---- P6-020: part 2 (`part2.ts`): the rooms' furniture, the belt, the master switch, the valve, the rain, the hall's door. The wires
  // and the wheel are M44's: they answer only in the storm (M43 walks the same rooms on a clear night).
  let cageDoors: CageDoors | null = null;
  let pendingCages: boolean | null = null;
  const part2: Part2 = buildPart2({
    ctx,
    root,
    kit,
    colliders,
    practicals,
    geosOwn,
    live: variant.weather === 'storm',
    shadowsOn,
    box,
    col,
    cylCol,
    pbox,
    pcyl,
    psph,
    place,
    mats: { cabinetPaint, darkSteel, frameSteel, concrete },
    onCages: (instant) => {
      if (cageDoors) cageDoors.start(instant);
      else pendingCages = instant;
      if (!instant) for (const pos of [[19.0, 0.8, 4.5], [20.5, 0.8, 8.8]] as Vec3Tuple[]) physApi?.bus.emit('sfx:play', { id: 'sfx_cage_bars_rattle', pos });
    },
  });
  // P7-285: the office's and the hall's clutter (`dressing.ts`) on their own builders, its solids, the coffee ring sheets.
  const dress = dressKujo(pbOffice, pbNorth);
  for (const s of dress.solids) colliders.push(boxFromBounds(s.min, s.max, { tag: s.tag, surface: s.surface }));
  decals.addAll(dress.decals);
  decals.addAll([
    g('decal_floor_drain_steel', 18.8, 15.0, 0.2, 1),
    g('decal_floor_drain_steel', 12.4, 7.4, 0, 0.9),
    g('decal_floor_drain_steel', 12.6, 1.9, 0.3, 0.9),
    g('decal_rat_fur_tufts', 17.9, 11.9, 1.2, 1),
    g('decal_rat_fur_tufts', 16.0, 16.8, 2.4, 1),
    g('decal_grime_smudge', 19.6, 13.0, 0.6, 1.2, { opacity: 0.45 }),
    g('decal_grime_smudge', 13.2, 16.2, 2.0, 1.1, { opacity: 0.45 }),
    g('decal_grime_smudge', 11.6, 9.8, 0.4, 0.9, { opacity: 0.4 }),
    g('decal_muddy_footprint', 21.0, 14.4, 2.6, 0.8, { tint: 0x8a8a80, opacity: 0.6 }),
    g('decal_muddy_footprint', 20.2, 15.1, 2.6, 0.8, { tint: 0x8a8a80, opacity: 0.6 }),
    g('decal_hazard_arrow_floor', 17.2, 17.3, HALF_PI, 1.0, { opacity: 0.8 }),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  // ---- The prisoners in their cages and Tetsu in his (`prisoners.ts`): shown by default, staged by missions.
  const prisoners = new CagedRats(root, tetsuCage.position.toArray() as Vec3Tuple);

  // ---- Merge the hand built statics by material, the parts by surface, the cage wire quads per material.
  loose.push(chamberGroup);
  for (const o of loose) {
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) statics.push(m);
    });
  }
  // P6-016 bake fills (bake only: no gem, no probes, no GPU cost): each tube's bounce up under the roof, the air between the racks
  // (the wire tops, the cross aisle, the hose's end), under the bench's and the console's edges, the corridor's lintels.
  const bakeFills: ReadonlyArray<readonly [V3, BakeFill]> = [
    ...TUBES.map(([x, z]): readonly [V3, BakeFill] => [[x, H - 0.35, z], { color: T0.color, intensity: 1.5, distance: 3.2, decay: 1.6 }]),
    [[20.1, 1.7, 2.35], { color: T0.color, intensity: 1.6, distance: 3.0, decay: 1.6 }],
    [[23.2, 1.7, 2.35], { color: T0.color, intensity: 1.2, distance: 2.4, decay: 1.6 }],
    [[18.0, 1.7, 2.35], { color: T0.color, intensity: 1.2, distance: 2.4, decay: 1.6 }],
    [[20.5, 1.7, 6.65], { color: T0.color, intensity: 1.4, distance: 3.0, decay: 1.6 }],
    [[12.1, 2.2, 3.5], { color: T0.color, intensity: 1.2, distance: 2.4, decay: 1.6 }],
    [[12.1, 2.2, 5.5], { color: T0.color, intensity: 1.2, distance: 2.4, decay: 1.6 }],
    [[5.0, 3.55, 4.5], { color: T0.color, intensity: 1.4, distance: 3.2, decay: 1.6 }],
    [[12.0, 3.55, 4.5], { color: T0.color, intensity: 1.0, distance: 2.6, decay: 1.6 }],
    // P6-020: the vestibule (no lamp of its own), the wire under the desk's edge, the apron under its canopy, the hall's far corners.
    [[8.1, 2.4, 12.8], { color: T0.color, intensity: 2.2, distance: 3.2, decay: 1.6 }],
    [[10.2, 0.5, 8.5], { color: 0x7ee0d0, intensity: 0.8, distance: 1.6, decay: 1.6 }],
    [[17.2, 2.4, 20.8], { color: T0.color, intensity: 1.6, distance: 3.0, decay: 1.6 }],
    [[10.6, 2.6, 18.4], { color: T0.color, intensity: 1.2, distance: 3.2, decay: 1.6 }],
    [[23.8, 2.6, 18.8], { color: T0.color, intensity: 1.2, distance: 3.2, decay: 1.6 }],
    // P7-328: the bulkhead lamps' pools (dressing.ts): the west corner over the empty pallets, the dock's lip and leveller.
    [cornerLampPool(), { color: T0.color, intensity: 2.0, distance: 2.8, decay: 1.6 }],
    ...DOCK_LAMPS.map((L): readonly [V3, BakeFill] => [[L.at[0] + L.face * 0.8, 1.0, L.at[2] + 0.15], { color: T0.color, intensity: 3.0, distance: 2.4, decay: 1.6 }]),
  ];
  for (const [pos, fill] of bakeFills) addBakeFill(root, pos, fill, 'kujo_bake_fill');

  const merged = mergeStaticMeshes(root, statics, 'kujo_static');
  geosOwn.push(...merged.geos);
  // P6-016 bake density (m between base bake vertices) and each surface's share of the bake's triangles (`KUJO_BAKE_BUDGET`).
  // P6-020: the steel too: at the 0.5 m default the props held 31k of the bake's 38k triangles, under any budget, and that split geometry is what the aisle view paid for.
  const tessOf = new Map<THREE.Material, number>([[tileFloor, 2.0], [concrete, 1.6], [cageFloor, 2.0], [roomFloor, 2.0], [tileWall, 1.6], [panelWall, 1.6], [ceilMat, 5], [galv, 2.0], [frameSteel, 1.4], [cabinetPaint, 1.4], [darkSteel, 1.4]]);
  const groupOf = new Map<THREE.Material, keyof typeof KUJO_BAKE_BUDGET>([[tileFloor, 'floor'], [concrete, 'floor'], [cageFloor, 'floor'], [roomFloor, 'floor'], [tileWall, 'walls'], [panelWall, 'walls'], [ceilMat, 'ceiling']]);
  let nStatic = 0;
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    if (m.userData['bake'] !== 'target') continue;
    const mat = m.material as THREE.Material;
    const t = tessOf.get(mat);
    if (t) m.userData['bakeTess'] = t;
    const group = groupOf.get(mat) ?? 'props';
    m.userData['bakeBudget'] = { group, max: KUJO_BAKE_BUDGET[group] };
    // Named for the bake's per mesh A/B (`region('bake', {op: 'swap', match})`).
    m.name = `kujo_static_${group}_${nStatic++}`;
    // The tubes and the console's screens never mirror (only the cage room's floor is wet: its cards are listed, `reflectionCards`).
    if (mat === tubeMat || mat === screenMat) m.userData['reflectCard'] = false;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  const northMeshes: THREE.Mesh[] = [];
  const officeMeshes: THREE.Mesh[] = [];
  for (const [b, y, tag] of [[pb, 0, 'f'], [pbHigh, HIGH_Y, 'h'], [pbNorth, 0, 'n'], [pbOffice, 0, 'o']] as const) {
    if (b.parts.length === 0) continue;
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      // The hall's and the office's small kit stays out of the shadow pass: only their painted stacks and furniture lay a shadow.
      m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow' && tag !== 'h' && (tag === 'f' || mat === 'paint');
      m.receiveShadow = true;
      m.name = `kujo_${tag}_${mat}`;
      root.add(m);
      if (tag === 'n') northMeshes.push(m);
      else if (tag === 'o') officeMeshes.push(m);
    }
  }
  for (const [mat, q] of quads) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(q.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(q.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
    geo.setIndex(q.idx);
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.name = mat === wireFront ? 'kujo_cage_fronts' : mat === skyPane ? 'kujo_skylights' : 'kujo_cage_wire';
    m.receiveShadow = true;
    // P6-016: the cages' sheet backs cast the key's shadow across the aisles.
    if (mat === cageBack) m.castShadow = shadowsOn;
    if (mat === wireFront) {
      m.renderOrder = 1;
      (geo.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      (geo.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      cageDoors = new CageDoors(geo, cageFronts);
      if (pendingCages !== null) cageDoors.start(pendingCages);
    }
    root.add(m);
  }
  part2.adopt(northMeshes, officeMeshes);
  if (glassGeos.length > 0) {
    const flat = glassGeos.map((x) => (x.index ? x.toNonIndexed() : x));
    const gg = mergeGeometries(flat, false);
    for (const x of new Set([...glassGeos, ...flat])) x.dispose();
    if (gg) {
      geosOwn.push(gg);
      const m = new THREE.Mesh(gg, labGlass);
      m.name = 'kujo_glassware';
      m.renderOrder = 1;
      root.add(m);
    }
  }

  // ---- Cameras (actors), anchors (the cameras' lens points too), camera poses, the coverage snapshot.
  // P6-017: `lightFloor`: the room's cold light reads dim on the gem (0.3) but a camera here sees a rat on the white floor: at the
  // default floor a walking rat filled 0.2/s and no camera ever went alert; at 0.45 a sweep passing over a rat leaves it suspicious
  // and a rat that stays is tracked to the alert (the koban's dim corridor camera, P5-017, needs the same).
  const actors: ActorSpawn[] = KUJO_CAMERAS.map((c) => ({ kind: 'camera', id: c.id, at: c.id, cable: { side: c.side, run: c.run }, phase: c.phase, sweepDeg: c.sweepDeg, shadows: false, overrides: { lightFloor: 0.45 } }));
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(KUJO_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  for (const c of KUJO_CAMERAS) anchors[c.id] = { pos: new THREE.Vector3(...c.lens), yaw: c.yaw };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([0.6, 3.0, 0.6], [6.0, 1.0, 6.0]),
    lab: pose([0.6, 1.2, 9.8], [6.5, 0.6, 3.5]),
    corridor: pose([8.6, 0.5, 4.5], [15.0, 0.4, 4.5]),
    office: pose([14.2, 1.3, 6.6], [9.8, 0.6, 9.0]),
    service: pose([14.6, 1.2, 2.5], [10.4, 0.5, 0.5]),
    hall: pose([9.8, 1.6, 12.0], [20.0, 0.4, 17.0]),
    dock: pose([17.2, 0.5, 15.8], [17.2, 1.2, 26.0]),
    cages: pose([15.6, 1.6, 4.5], [24.0, 0.6, 4.5]),
    tetsu: pose([22.9, 0.25, 4.6], [24.4, 0.7, 4.5]),
    vent: pose([1.0, 3.55, 4.5], [5.0, 3.2, 4.6]),
  };
  const coverBoxes: CoverBox[] = [
    ...rackBoxes,
    ...colliders.flatMap((c) => (c.shape === 'box' && !c.rot && c.tag !== 'roof' && !(c.tag ?? '').startsWith('floor') ? [{ min: [c.pos[0] - c.half[0], c.pos[1] - c.half[1], c.pos[2] - c.half[2]] as Vec3Tuple, max: [c.pos[0] + c.half[0], c.pos[1] + c.half[1], c.pos[2] + c.half[2]] as Vec3Tuple }] : [])),
  ];
  const coverCams: CoverCamera[] = KUJO_CAMERAS.map((c) => ({ id: c.id, lens: c.lens, yaw: c.yaw, sweepDeg: c.sweepDeg }));
  const coverSnapshot = (): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    for (const n of ['vent_route', 'lab_bench', 'lab_floor', 'gas_chamber', 'cage_room', 'tetsu_cage', 'a_corridor', 'a_fan_box', 'a_r3', 'a_r3_end', 'b_r2a', 'b_r2b', 'b_hose', 'cage_north', 'c_crates', 'c_r4', 'c_drum', 'c_hall', 'c_west', 'd_guard', 'd_guard_end', 'conveyor', 'loading_dock']) out[n] = coveredBy(coverCams, KUJO_ANCHORS[n]?.pos as Vec3Tuple, coverBoxes);
    // Route B's exposed stretches: the lab floor on the way to the corridor, R2b's middle.
    out['b_lab_run'] = coveredBy(coverCams, [7.0, 0, 6.0], coverBoxes);
    out['b_r2b_run'] = coveredBy(coverCams, [22.0, RACK_TOP, 2.35], coverBoxes);
    return out;
  };

  // ---- P6-016: the night storm (M44): lightning in the skylights (the P5-030 method: the panes and the fills already there,
  // render only, nothing the gem or the bake reads), the thunder after each flash from the loading dock's door. Built only in the
  // storm; the rain on the roof and the glass are loops (ambience.json).
  let physApi: RegionPhysicsApi | null = null;
  const storm = variant.weather === 'storm' ? buildStorm() : null;
  function buildStorm(): DrainStorm {
    const lights: StormLightSpec[] = fills.map((light) => ({ light, gain: KUJO_LOOK.flash.fill }));
    return new DrainStorm(root, {
      // P6-020: the rain past the open roll door, seen over the leveller from the dock.
      columns: [{ id: 'kujo_dock_rain', x: (APRON.x0 + APRON.x1) / 2, z: APRON.z1 + 1.9, w: 10, d: 3.2, top: 7, floor: YARD.y, count: dockStreaks(ctx.quality), cap: dockStreaks(QUALITY_PRESETS.high) }],
      lights,
      sky: { material: skyPane, base: KUJO_LOOK.sky.base, gain: KUJO_LOOK.flash.sky },
      thunder: 'sfx_amb_thunder_far',
      rumbleAt: () => [...DOCK_DOOR] as Vec3Tuple,
      emit: (id, pos, gain) => physApi?.bus.emit('sfx:play', { id, pos: [...pos] as Vec3Tuple, gain }),
    });
  }
  const camPos = new THREE.Vector3();
  /** The cameras' models, found once the runtime has spawned them (scene children, not under `root`). */
  const cctvModels: THREE.Object3D[] = [];

  return {
    id: ID,
    root,
    colliders,
    navSources,
    anchors,
    cameraPoses,
    // The harbor link comes from regions.json; it fires on the apron at the lip (the trip itself is P6-021's connector).
    links: [],
    linkAt: { loading_dock: 'dock_lip' },
    linkRadius: { loading_dock: 0.6 },
    poles: KUJO_POLES,
    balanceLines: KUJO_BALANCE,
    squeezeGaps: KUJO_SQUEEZE,
    hideSpots: KUJO_HIDE_SPOTS,
    // P6-022: the ring reads in the corridor's band only: the office and the service corridor lie within 3 m of a chamber, behind walls.
    // P7-285: the lamps' red ends short of the office and the service corridor (it lit the office's furniture through the wall).
    gasChambers: gasChamberSpecs(CHAMBERS).map((c) => ({ ...c, hudZ: [GAS.z0, GAS.z1] as const, lampReach: GAS_LAMP_REACH })),
    actors,
    practicals,
    shadow: { center: new THREE.Vector3(12.5, 0, 5.5), halfSize: 13, follow: true },
    groundY: 0,
    indoor: true,
    env: 'interior',
    exposureBoost: KUJO_LOOK.exposureBoost,
    ambientScale: KUJO_LOOK.ambient,
    look: KUJO_LOOK.look,
    // P6-016 look pass (render only): AO, the bake's look, the cage room's wet floor, the tubes' shafts and glare.
    aoScale: KUJO_LOOK.aoScale,
    ...(KUJO_LOOK.bake[variant.time] ? { bakeLook: KUJO_LOOK.bake[variant.time] } : {}),
    reflectFloor: KUJO_LOOK.reflectFloor,
    reflectionCards,
    volumes,
    glare,
    rim: { color: 0xd0dce8, scale: 0.9 },
    // A big hard concrete and steel hall (regions.json reverb).
    reverb: 'vault',
    ratNav: { min: [LAB.x0, LAB.z0], max: [BLD.x1, APRON.z1] },
    // P6-020: the master switch, the valve, the rain and the belt; the eight's bodies behind the loading screen in M44's weather.
    gnawables: part2.set.gnawables,
    interactables: part2.set.interactables,
    masking: part2.set.masking,
    belts: [BELT],
    ...(variant.weather === 'storm' ? { prebuildRats: LINE_LOOKS } : {}),
    onPhysics: (a) => {
      physApi = a;
      part2.onPhysics(a);
    },
    onLeave: () => part2.set.leave(),
    onQuality: (q) => {
      part2.set.setPreset(q);
      storm?.setColumnCount('kujo_dock_rain', dockStreaks(q));
    },
    stepActors: (dt, humans, rat) => part2.step(dt, humans, rat),
    update: (t, dt, _look, camera) => {
      storm?.update(t, camera ? camPos.copy(camera.position) : null, lightMotionCalm.force ?? lightMotionCalm.on, atmosphereClock.hold ?? t);
      if (storm) part2.flash(storm.flashLevel);
      // The caged rats are drawn (and animated) only while the camera is in or at the door of the cage room (P6-015 perf:
      // about 60k triangles each).
      // P6-020: also out of the hall, the office and the service corridor (their walls hide the racks; the door's view stays).
      if (camera) {
        const c = camera.position;
        if (cctvModels.length < KUJO_CAMERAS.length) {
          cctvModels.length = 0;
          for (const o of root.parent?.children ?? []) if (o.name.startsWith('cctv:')) cctvModels.push(o);
        }
        for (const o of cctvModels) o.visible = cctvDrawnFrom(o.name.slice(5), c.x, c.z);
        prisoners.cull(c.x < CAGES.x0 - 1.2 || c.z > W_N.z1 + 0.6 || (c.x < CAGES.x0 && (c.z > GAS.z1 + 0.2 || c.z < GAS.z0 - 0.2)));
      }
      prisoners.step(Math.min(dt, 0.1));
      cageDoors?.update(Math.min(dt, 0.1));
      part2.update(t, dt, camera ? camera.position : null);
    },
    cutsceneStage: (args) => {
      const k = args?.['kujo'] as Record<string, unknown> | undefined;
      if (args === null) {
        prisoners.stage({ prisoners: true, tetsu: true });
        part2.rollOut(false);
      } else if (k) prisoners.stage({ ...(typeof k['prisoners'] === 'boolean' ? { prisoners: k['prisoners'] } : {}), ...(typeof k['tetsu'] === 'boolean' ? { tetsu: k['tetsu'] } : {}) });
      if (k && typeof k['rollOut'] === 'boolean') part2.rollOut(k['rollOut']);
      part2.set.stage(args);
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'kujoSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // P6-020: `region('facility', {op})` (P6-018's reads), `{stage: {...}}` stages as a mission's restart does; the doors' and the hall's state.
      if (cmd === 'facility') {
        const a = (args ?? {}) as Record<string, unknown>;
        if (a['stage']) part2.set.stage({ facility: a['stage'] });
        return part2.set.debug(args, () => ({ ...part2.info(), cageDoorsOpen: cageDoors?.open ?? false }));
      }
      // P6-016: the storm (`{pin: 0..1 | null}` holds the lightning at a level; the read: level, flashes, thunder, lights).
      if (cmd === 'storm') {
        if (!storm) return { on: false };
        const a = (args ?? {}) as Record<string, unknown>;
        if ('pin' in a) storm.pin(typeof a['pin'] === 'number' ? a['pin'] : null);
        return { on: true, ...storm.info() };
      }
      if (cmd === 'kujoCover') return coverSnapshot();
      if (cmd === 'kujoPrisoners') {
        const a = (args ?? {}) as Record<string, unknown>;
        prisoners.stage({ ...(typeof a['prisoners'] === 'boolean' ? { prisoners: a['prisoners'] } : {}), ...(typeof a['tetsu'] === 'boolean' ? { tetsu: a['tetsu'] } : {}) });
        return prisoners.info();
      }
      if (cmd !== 'kujoInfo') return undefined;
      return { id: ID, routes: ROUTES, colliders: colliders.length, smalls: smalls.length, cameras: KUJO_CAMERAS.map((c) => c.id), cover: coverSnapshot(), lights: tubeLights.length, prisoners: prisoners.info() };
    },
    dispose: () => {
      for (const g2 of partGeos) g2.dispose();
      for (const g2 of geosOwn) g2.dispose();
      wireAlpha.dispose();
      wireTop.dispose();
      sheetTex.dispose();
      backTex.dispose();
      monitorTex.dispose();
      part2.dispose();
      storm?.dispose();
      tetsuCage.geometry.dispose();
      (tetsuCage.material as THREE.Material).dispose();
      prisoners.dispose();
      propKit.dispose();
      decalsBuilt.dispose();
    },
  };
}

/** The cage fronts' wire mask: 2 px wires on a 16 px cell (the green channel is what three reads for `alphaMap`). */
function makeWireAlpha(): THREE.DataTexture {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const on = x % 16 < 2 || y % 16 < 2;
      const v = on ? 235 : 18;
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

/**
 * P7-268: a quiet paint map for the cage veil and the sheet backs: a mottled light grey (value noise at two scales) with thin
 * vertical grime streaks. Mean about 0.92 of white, so the material colours keep their tone. Seamless (the noise wraps).
 */
function makeSheetTex(n: number): THREE.DataTexture {
  const px = new Uint8Array(n * n * 4);
  const hash = (x: number, y: number, s: number): number => {
    const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const noise = (x: number, y: number, cell: number, s: number): number => {
    const g = n / cell;
    const fx = (x / cell) % g;
    const fy = (y / cell) % g;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = hash(x0 % g, y0 % g, s);
    const b = hash((x0 + 1) % g, y0 % g, s);
    const c = hash(x0 % g, (y0 + 1) % g, s);
    const d = hash((x0 + 1) % g, (y0 + 1) % g, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const mottle = noise(x, y, 64, 1) * 0.6 + noise(x, y, 16, 2) * 0.4;
      // Streaks: a few columns darker, long in y.
      const streak = noise(x, 0, 4, 3) * (0.55 + 0.45 * noise(x, y, 64, 5));
      const v = 0.96 - mottle * 0.1 - Math.max(0, streak - 0.55) * 0.3;
      const k = Math.round(Math.max(0, Math.min(1, v)) * 255);
      const i = (y * n + x) * 4;
      px[i] = k;
      px[i + 1] = k;
      px[i + 2] = Math.min(255, k + 3);
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = texAnisotropy();
  t.needsUpdate = true;
  return t;
}

/** P6-016: the wire tops' map: pale gaps (the tray under the wire) and brighter wires with a thin shade beside each (a 16 px cell). */
function makeWireTop(): THREE.DataTexture {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const wire = x % 16 < 2 || y % 16 < 2;
      const shade = x % 16 === 2 || y % 16 === 2;
      const v = wire ? 232 : shade ? 104 : 142;
      const i = (y * n + x) * 4;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = texAnisotropy();
  t.needsUpdate = true;
  return t;
}

/** P6-016: the monitors' screens: dark panes with a grid of pale readout blocks and one green trace across the middle (no text). */
function makeMonitorTex(): THREE.DataTexture {
  const w = 96;
  const h = 64;
  const px = new Uint8Array(w * h * 4);
  const put = (x: number, y: number, r: number, g: number, b: number): void => {
    const i = (y * w + x) * 4;
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px[i] = 6;
      px[i + 1] = 26;
      px[i + 2] = 30;
      px[i + 3] = 255;
      // Three columns of readout rows, every other block lit (a fixed pattern: no random in game code).
      const col = Math.floor(x / 32);
      if (x % 32 > 3 && x % 32 < 29 && y % 8 > 2 && y % 8 < 6 && (y < 22 || y > 42) && (Math.floor(y / 8) + col) % 2 === 0) put(x, y, 70, 190, 170);
    }
  }
  for (let x = 2; x < w - 2; x++) {
    const y = 32 + Math.round(5 * Math.sin(x * 0.45) * Math.sin(x * 0.07));
    put(x, y, 120, 255, 170);
    put(x, y + 1, 60, 170, 120);
  }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export const kujoFacility: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
