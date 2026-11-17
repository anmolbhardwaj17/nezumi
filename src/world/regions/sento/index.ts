import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Gnawable } from '../../../systems/gnaw';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import { BASE_LOOK } from '../../../render/baseLook';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { DripEmitter } from '../../../render/drips';
import { candleFlicker } from '../../../render/flicker';
import { lightMotionFor } from '../../../render/lightMotion';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { FoleySpot } from '../../../audio/foley';
import type { CreatureSpec } from '../../creatures/creatureSet';
import { splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import type { SteamEmitter } from '../../prefabs/steam';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { dressSento, SENTO_DRESS_FILLS, WALL_LAMP } from './dressing';
import { planarUv, tiledBox, tiledPlane, tileForMaterial } from '../../prefabs/geom';
import { bevelBoxGeometry, PartBuilder, type V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { drawMoriPage, pageCodeOk, PAGE_PX, PAGE_PY } from './pageArt';
import { BOTTLES, bottleGeometry, COOLER_ATLAS, coolerQuad, makeCoolerAtlas } from './coolerAtlas';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BANDAI,
  BASKET_SHELF,
  BATH,
  BATH_IN,
  BENCH,
  BOILER,
  BOILER_DOOR,
  BOILER_ROOM,
  BUCKET_STACK,
  CEIL,
  CH_Z0,
  CH_Z1,
  CHANGING,
  CHANNEL,
  CHANNEL_ANGLE,
  CHANNEL_LEN,
  CHANNEL_X1,
  COOLER,
  DUCKBOARD,
  ENTRANCE,
  FRONT_DOOR,
  GETABAKO,
  GRATE,
  HALF_PI,
  HALL,
  ISLAND,
  L12_IN,
  L12_X,
  LOCKER_12,
  LOCKERS,
  LOCKERS_X1,
  lockerCol,
  MASSAGE,
  MURAL,
  NOTEBOOK,
  OUTFLOW,
  PAGE,
  PARTITION,
  PIPE,
  PIPE_HOLE,
  PIPE_Y,
  PIT,
  PIT_STEPS,
  pitStepTop,
  pitStepZ,
  ROOM,
  ROUTE_B_STOOL,
  ROUTES,
  SENTO_ANCHORS,
  SENTO_BALANCE,
  SENTO_CLIMBABLES,
  SENTO_HIDE_SPOTS,
  SENTO_SLIDES,
  SENTO_SQUEEZE,
  SENTO_STEAM,
  sentoCatNav,
  SENTO_WATER,
  SLIT,
  TOWEL,
  W_EAST,
  W_ENTRY,
  WALL_STATIONS,
  WOOD_STACK,
  woodZ,
} from './layout';
import { texAnisotropy } from '../../../render/textureQuality';

/**
 * Matsu-no-yu, the old public bathhouse (regions.json "sento", P4-024): numbers and routes in `layout.ts`. Geometry, routes,
 * systems and readable placeholder light for night (M26, M38); the look and sound pass is P4-025.
 *
 * Systems: route A's towel climb (`towel_rail`), the locker tops and the hot water pipe (`wall_pipe`, a balance line) into the
 * boiler room; route B's stool and bucket stack onto the bath's rim and the drain channel slide (`drain_slide`). Wet tiles
 * (P4-004: every bath hall floor collider, the bath's rims and step carry `wet`; the changing room boards and the duckboard
 * do not), four steam volumes on their swell and thin cycles, the bath water (a still flow zone: the rat swims), locker 12's
 * ventilation slit (a squeeze gap) with Mori's coat and notebook inside and the delicate page (`mori_page`, slow gnaw).
 * Humans (P4-015): the attendant scrubbing the tile lanes, a bather dozing on the bench, one dozing in the bath, Mori on a
 * stool at a wash station. The human navmesh covers the entrance, the changing room and the bath hall.
 *
 * P4-025 look and sound pass (night): warm tungsten lamps under enamel shades set with the gem (the lanes lit, the locker
 * tops, the towel corner, locker 12 and the steam pocket by the drain in shadow), glossy wet floor tiles, the bath's steam
 * rising lit into the lamps' cones, drips off the hall's ceiling, the Fuji mural washed in the bake, the boiler's fire
 * flickering, cockroaches in the boiler room, the floor's reacting clutter, the `bath` reverb and the hall's ambience.
 */
const ID = 'sento';
/** The bath divider's middle (x). */
const B_DIV_X = (BATH.divider.x0 + BATH.divider.x1) / 2;

/**
 * The look numbers (P4-025, night). `ambient` is a stealth number (the gem's ambient floor, set with the lamps, never in a
 * look pass): under an indoor room's hemisphere so the shadows read under 0.15. The rest is render only: `exposureBoost`,
 * `aoScale`, the look (a warm steam haze in the fog), the bake's look (`bakelight.mjs sento --time night`), the floor
 * tiles' gloss (wettable with a low dry roughness: the bath hall's floor is always wet, so the lamps and the env streak in
 * it whatever the weather) and the rim coping's colour (it read white beside the tile).
 */
export const SENTO_LOOK = {
  ambient: 0.55,
  exposureBoost: 1.65,
  aoScale: 1.25,
  look: {
    envScale: 0.7,
    // P7-229 base look rule (src/render/baseLook.ts): a neutral grey steam haze (was a warm brown 0x3a3430) and a near
    // white follow fill (`BASE_LOOK.indoor`), so the warm is on the lamps' pools and the boiler's fire, not the whole hall.
    fogColor: 0x343638,
    fillColor: BASE_LOOK.indoor.fillColor,
    fogScale: 2.2,
    vignette: 0.4,
    fillReach: 2.4,
    tunnelFill: 0.5,
  } satisfies RegionLook,
  bake: {
    night: { bounceGain: 60, bouncePow: 1.9, aoPow: 2.1 },
  } as Partial<Record<string, BakeLookTweak>>,
  /** The bath hall floor's wet gloss (a wettable spec whose dry roughness is already wet). */
  floorWet: { dryRoughness: 0.24, wetRoughness: 0.14, darken: 0.88, envBoost: 1.5, cover: 0.65 },
  coping: 0x7e8789,
} as const;

/**
 * Night lights (cd, m; P4-025 set them with the gem, scenario sento_look): the changing room's two enamel shaded pendants
 * and the bath hall's four reflector lamps are spots straight down (decay 1.4), so the lanes under them read over 0.35 and
 * the locker tops, the towel corner and the steam pocket by the drain fall out of their cones (under 0.15 with the room's
 * `ambient`); the entrance's milk glass globe, the boiler room's lamp, the sump's caged bulb and the firebox's glow are
 * points. From here on only their colours change.
 */
const LIGHTS = {
  entrance: { color: 0xffc080, cd: 6, dist: 5.5 },
  // P7-229 base look rule: a paler tungsten (was 0xffc888): the pendants' pool covers the whole locker wall, which read one orange.
  changing: { color: 0xffdab4, cd: 24, dist: 5.5, angle: 0.9 },
  hallW: { color: 0xffcf98, cd: 20, dist: 7, angle: 0.7 },
  hallDoor: { color: 0xffcf98, cd: 32, dist: 7, angle: 0.7 },
  bath: { color: 0xffd0a0, cd: 36, dist: 7, angle: 0.7 },
  fire: { color: 0xff7a2a, cd: 5, dist: 4 },
  boiler: { color: 0xffb868, cd: 8, dist: 7.5 },
  sump: { color: 0xffc888, cd: 11, dist: 5 },
} as const;
type SpotDef = { color: number; cd: number; dist: number; angle: number };

/**
 * P4-025 light shafts (render only, `src/render/volumes.ts`): the steam caught in the hall's reflector cones, the boiler's
 * firebox glow across the floor. Strength is display light per metre of full density.
 */
export const SENTO_VOLUMES = {
  hall: { shape: 'cone', length: 3.4, radius: [0.12, 1.5], strength: 0.12, fade: [0.03, 0.1], noise: { scale: 1.2, scroll: [0.02, 0.06, -0.01], amount: 0.6 }, moteBand: [0.4, 0.95], motes: 0.2, moteGain: 0.5 },
  fire: { shape: 'box', length: 1.1, half: [0.22, 0.2], strength: 0.18, fade: [0.03, 0.3], noise: { scale: 1.6, scroll: [0.02, 0.05, 0.02], amount: 0.55 }, motes: 0.4 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from' | 'dir' | 'color'>>;

/** P4-025 glare (render only): the hall's reflector bulbs a rat height camera looks up into, the firebox. */
export const SENTO_GLARE = {
  lamp: { kind: 'point', strength: 0.26, axis: [0, -1, 0], spread: [0.6, -0.1], side: 0.3, clear: 0.3, size: 0.07, near: 2.8 },
  fire: { kind: 'point', strength: 0.18, clear: 0.25, size: 0.08, near: 2.2 },
} as const satisfies Record<string, Omit<GlareSource, 'id' | 'at' | 'color'>>;

/**
 * P4-025 render steam (`src/world/prefabs/steam.ts`, one pool): the baths breathing up into the lamps (big slow puffs off the
 * water, the spout's plume). The stealth steam (`SENTO_STEAM`, the haze the AI reads) is drawn by the hazard view.
 */
export const SENTO_STEAM_PLUMES: SteamEmitter[] = [
  { id: 'sento_bath_w', pos: [3.6, BATH.water + 0.02, 11.05], count: 18, period: 9.0, rise: 1.8, drift: [0.15, 0, -0.4], spread: 1.3, size: [0.5, 1.9], opacity: 0.13, albedo: 0xc8c4c0 },
  { id: 'sento_bath_e', pos: [7.4, BATH.water + 0.02, 11.05], count: 18, period: 9.5, rise: 1.8, drift: [-0.1, 0, -0.4], spread: 1.3, size: [0.5, 1.9], opacity: 0.13, albedo: 0xc8c4c0 },
  { id: 'sento_spout', pos: [3.0, BATH.water + 0.04, BATH.z1 - 0.3], count: 6, period: 5, rise: 1.0, drift: [0.05, 0, -0.25], spread: 0.2, size: [0.18, 0.8], opacity: 0.16, albedo: 0xccc8c4 },
];

const C = {
  // P4-025: aged plaster (the pale one burned near the lamps and the rat's fill).
  plaster: 0xbcae98,
  wainscot: 0x8a6a48,
  darkWood: 0x4a3626,
  brass: 0xb8964a,
  indigo: 0x26345a,
  // P4-025: the wash buckets' yellow a shade deeper (under the reflector lamps it glowed).
  yellow: 0xb08a2c,
  hinoki: 0xd8c29a,
  iron: 0x3a3c40,
  concrete: 0x8c8880,
} as const;

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const night = variant.time === 'night' || variant.time === 'dusk';
  const root = new THREE.Group();
  root.name = ID;
  const hasDom = typeof document !== 'undefined';
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  // Part builders by floor level (`PartBuilder.build` darkens what sits near its local y 0): the floors (y 0), the sump
  // (y -1.1), the bath's inside (y -0.25).
  const pb = new PartBuilder();
  const pbPit = new PartBuilder();
  const pbBath = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;

  // ---- Materials.
  const concreteMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0xb8b2a6, wet: false });
  const boilerFloorMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0xb4aea4, wet: false });
  // P7-229 base look rule: the changing room's boards and the lockers a near neutral tint (were warm 0xe0c49c, 0xdcc8b4,
  // 0xc8ae94): under the tungsten pendants the whole room read one orange; the texture keeps the wood brown.
  const boardsMat = kit.surface({ texture: 'tex_wood_old', tint: 0xcfc4b6, wet: false });
  // P4-025: the bath hall's floor is always wet (a low dry roughness: the lamps and the room streak in it in any weather).
  const floorTileMat = kit.surface({ texture: 'tex_tile_bathhouse_blue', tint: 0xd4dee2, wet: { ...SENTO_LOOK.floorWet } });
  const wallTileMat = kit.surface({ texture: 'tex_tile_bathhouse', tint: 0xe8eef2, wet: false });
  // P4-025: the locker wood a less saturated tint (under the tungsten it read a deep red).
  const lockerMat = kit.surface({ texture: 'tex_wood_locker', tint: 0xcfc8c0, wet: false });
  const doorMat = kit.surface({ texture: 'tex_wood_locker', tint: 0xbab0a6, wet: false });
  // P4-030: locker 12's floor: its own material so its bake is dense (its corners are dark: a coarse quad read black).
  const l12FloorMat = kit.surface({ texture: 'tex_wood_locker', tint: 0xcdc4ba, wet: false });
  const muralMat = kit.surface({ texture: 'tex_sento_fuji_mural', tint: 0xffffff, wet: false });
  const towelMat = kit.surface({ texture: 'tex_towel_terry', tint: 0xf0ece4, wet: false });
  // P7-299: the boiler's riveted shell (a rounded box with world planar UVs), a shade lighter than the old plank box.
  const boilerMat = kit.surface({ texture: 'tex_boiler_iron', tint: 0xffffff, wet: false });
  // The art is near black (mean about 0.22): a tint over 1 lifts it to dark iron that still reads under the room's lamp.
  boilerMat.color.setRGB(2.3, 2.2, 2.1);
  const plasterMat = kit.surface({ color: C.plaster, roughness: 0.9, metalness: 0 });
  const hallPlasterMat = kit.surface({ color: 0xc8d4d8, roughness: 0.85, metalness: 0 });
  const ceilMat = kit.surface({ color: 0x6a5440, roughness: 0.85, metalness: 0 });
  const darkMat = kit.surface({ color: 0x24201c, roughness: 0.9, metalness: 0 });
  const frostMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xc4d0d4, roughness: 0.35, metalness: 0, emissive: 0x3a464c, emissiveIntensity: 0.5 }));
  const waterMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a6e78, roughness: 0.06, metalness: 0.1, emissive: 0x0c2226, emissiveIntensity: 0.6 }));
  waterMat.userData['reflectCard'] = false;
  // Lamp globes (milk glass) and the cooler's lit front: practicals.
  const globeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xfff0d8, roughness: 0.5, emissive: 0xffd8a0, emissiveIntensity: 0.9 }));
  practicals.push({ material: globeMat, emissiveBase: 0.9, minOn: 0.3 });
  // P7-235: the cooler's inside, bottles and sign on its own atlas (the map is set where the cooler is built).
  const coolerMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.5 }));
  practicals.push({ material: coolerMat, emissiveBase: 0.5, minOn: 0.3 });
  // P7-299: a deeper orange and lower (at 1.6 the firebox's glow read as one cream white square at the rat's eye).
  const fireMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x401808, roughness: 0.8, emissive: 0xff4c10, emissiveIntensity: 1.05 }));
  const firePractical: Practical = { material: fireMat, emissiveBase: 1.05, minOn: 0.6 };
  practicals.push(firePractical);
  // P4-025: the front door's glass lit faintly from the street outside (it read as a black void), and the enamel shades.
  const doorGlassMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x242a30, roughness: 0.3, metalness: 0, emissive: 0x52606c, emissiveIntensity: night ? 0.16 : 0.5 }));
  doorGlassMat.envMapIntensity = 0.5;
  const shadeMat = kit.surface({ color: 0x2e4436, roughness: 0.45, metalness: 0 });
  const shadeInMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xf0ece0, roughness: 0.5, emissive: 0xffd8a0, emissiveIntensity: 0.35, side: THREE.BackSide }));
  practicals.push({ material: shadeInMat, emissiveBase: 0.35, minOn: 0.3 });
  // P4-025 living world (render only): the firebox's flicker, the drinks cooler's display.
  const motion = lightMotionFor(root);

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
  const tbox = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o: { cast?: boolean; wet?: boolean } = {}): void => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface, ...(o.wet ? { wet: true } : {}) }));
    mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast: o.cast ?? false });
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface = 'concrete', wet = false): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface, ...(wet ? { wet: true } : {}) }));
  };
  const cylCol = (a: V3, b: V3, r: number, tag: string, surface: Surface): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    colliders.push({ shape: 'cylinder', pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], halfHeight: d.length() / 2, radius: r, rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  type Lvl = 'f' | 'pit' | 'bath';
  const PB: Record<Lvl, { b: PartBuilder; y: number }> = { f: { b: pb, y: 0 }, pit: { b: pbPit, y: PIT.floor }, bath: { b: pbBath, y: BATH.floor } };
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
  /** A ceiling lamp: a cord, a milk glass globe (lit), its light just under it. */
  const lamp = (x: number, z: number, ceil: number, drop: number, l: { color: number; cd: number; dist: number }, name: string): void => {
    const y = ceil - drop;
    pcyl('f', 'cloth', 0x1a1612, [x, y + 0.12, z], [x, ceil, z], 0.004, 4);
    pcyl('f', 'enamel', 0x3a3a36, [x, y + 0.1, z], [x, y + 0.14, z], 0.03, 10, 0.05);
    const g = mesh(new THREE.SphereGeometry(0.11, 16, 12), globeMat, [x, y, z], { dynamic: true });
    g.name = `sento_globe_${name}`;
    g.userData['reflectCard'] = false;
    point([x, y - 0.18, z], l, `sento_light_${name}`);
  };
  /**
   * P4-025: a shaded lamp: a cord, an enamel cone shade (green outside, white inside, lit by its bulb), a bulb under it, and a
   * spot straight down (or at `at`) just under the bulb. Returns the spot and the bulb's point (for glare and the shafts).
   */
  const shadedSpots: Array<{ name: string; light: THREE.SpotLight; bulb: V3; l: SpotDef }> = [];
  const shaded = (x: number, z: number, ceil: number, drop: number, l: SpotDef, name: string, r = 0.2, at?: V3): THREE.SpotLight => {
    const y = ceil - drop;
    pcyl('f', 'cloth', 0x1a1612, [x, y + 0.16, z], [x, ceil, z], 0.004, 4);
    pcyl('f', 'enamel', 0x2a2a28, [x, y + 0.12, z], [x, y + 0.17, z], 0.025, 10);
    const shadeGeo = new THREE.CylinderGeometry(0.035, r, 0.14, 20, 1, true);
    mesh(shadeGeo, shadeMat, [x, y + 0.06, z], { dynamic: true }).name = `sento_shade_${name}`;
    const inner = mesh(shadeGeo.clone(), shadeInMat, [x, y + 0.06, z], { dynamic: true });
    inner.scale.set(0.985, 0.99, 0.985);
    inner.userData['reflectCard'] = false;
    const bulb = mesh(new THREE.SphereGeometry(0.045, 12, 8), globeMat, [x, y - 0.0, z], { dynamic: true });
    bulb.name = `sento_bulb_${name}`;
    bulb.userData['reflectCard'] = false;
    const s = new THREE.SpotLight(l.color, l.cd, l.dist, l.angle, 0.6, 1.4);
    s.position.set(x, y - 0.06, z);
    s.target.position.set(...(at ?? [x, 0, z]));
    s.castShadow = false;
    s.name = `sento_light_${name}`;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: l.cd, minOn: 0 });
    shadedSpots.push({ name, light: s, bulb: [x, y, z], l });
    return s;
  };

  // ---- Floors (slabs: their tops are the floors; deep where a channel or the sump cuts beside them).
  const W = ROOM.wall;
  tbox([ENTRANCE.x0, -0.3, ENTRANCE.z0], [W_ENTRY.x1, 0, ENTRANCE.z1], concreteMat, 'entrance_floor', 'concrete');
  tbox([W_ENTRY.x1, -0.3, CHANGING.z0], [W_EAST.x1, 0, CHANGING.z1], boardsMat, 'changing_floor', 'wood');
  // The bath hall floor (wet tile): round the bath and the drain channel's slot.
  const hallFloor = (min: V3, max: V3, tag: string): void => tbox(min, max, floorTileMat, tag, 'tile', { wet: true });
  hallFloor([HALL.x0, -0.3, HALL.z0], [W_EAST.x0, 0, PIT.z0], 'hall_floor_s');
  hallFloor([HALL.x0, -0.3, PIT.z0], [CHANNEL.x0, 0, BATH.z0], 'hall_floor_m');
  hallFloor([HALL.x0, -0.3, BATH.z0], [BATH.x0, 0, HALL.z1], 'hall_floor_w');
  hallFloor([BATH.x1, -0.3, BATH.z0], [CHANNEL.x0, 0, HALL.z1], 'hall_floor_e');
  hallFloor([CHANNEL.x0, -1.3, PIT.z0], [W_EAST.x0, 0, CH_Z0], 'hall_floor_ch_s');
  hallFloor([CHANNEL.x0, -1.3, CH_Z1], [W_EAST.x0, 0, HALL.z1], 'hall_floor_ch_n');
  // Under the east wall (concrete: the sump's west face) beside the culvert.
  tbox([W_EAST.x0, -1.3, PIT.z0 - 0.4], [W_EAST.x1, -0.02, CH_Z0], boilerFloorMat, 'culvert_s', 'concrete');
  tbox([W_EAST.x0, -1.3, CH_Z1], [W_EAST.x1, -0.02, HALL.z1], boilerFloorMat, 'culvert_n', 'concrete');
  col([W_EAST.x0, -0.3, HALL.z0], [W_EAST.x1, -0.02, PIT.z0 - 0.4], 'under_east_wall', 'concrete');
  // The boiler room floor (concrete) round the sump: its slabs are the pit's south, east and north walls.
  tbox([BOILER_ROOM.x0, -1.3, BOILER_ROOM.z0], [BOILER_ROOM.x1, 0, PIT.z0], boilerFloorMat, 'boiler_floor_s', 'concrete');
  tbox([PIT.x1, -1.3, PIT.z0], [BOILER_ROOM.x1, 0, BOILER_ROOM.z1], boilerFloorMat, 'boiler_floor_e', 'concrete');
  tbox([BOILER_ROOM.x0, -1.3, PIT.z1], [PIT.x1, 0, BOILER_ROOM.z1], boilerFloorMat, 'boiler_floor_n', 'concrete');
  // The sump: its floor and the steps down its south side (east part).
  tbox([PIT.x0, PIT.floor - 0.3, PIT.z0], [PIT.x1, PIT.floor, PIT.z1], boilerFloorMat, 'sump_floor', 'concrete');
  for (let k = 0; k < PIT_STEPS.n; k++) tbox([PIT_STEPS.x0, PIT.floor, pitStepZ(k)], [PIT_STEPS.x1, pitStepTop(k), pitStepZ(k + 1)], boilerFloorMat, `sump_step_${k}`, 'concrete');
  // A low kerb round the sump's open edges (not at the steps' top).
  pbox('f', 'oily', 0x7a766e, [PIT.x0, 0, PIT.z0 - 0.1], [PIT_STEPS.x0, 0.1, PIT.z0]);
  col([PIT.x0, 0, PIT.z0 - 0.1], [PIT_STEPS.x0, 0.1, PIT.z0], 'sump_kerb', 'concrete');
  pbox('f', 'oily', 0x7a766e, [PIT.x1, 0, PIT.z0], [PIT.x1 + 0.1, 0.1, PIT.z1]);
  col([PIT.x1, 0, PIT.z0], [PIT.x1 + 0.1, 0.1, PIT.z1], 'sump_kerb', 'concrete');
  pbox('f', 'oily', 0x7a766e, [PIT.x0, 0, PIT.z1], [PIT.x1 + 0.1, 0.1, PIT.z1 + 0.1]);
  col([PIT.x0, 0, PIT.z1], [PIT.x1 + 0.1, 0.1, PIT.z1 + 0.1], 'sump_kerb', 'concrete');
  // Yellow and black paint on the steps' noses (a warning stripe: the small detail).
  for (let k = 0; k < PIT_STEPS.n; k++) pbox('pit', 'paint', k % 2 ? 0x1a1a1a : 0xc8a028, [PIT_STEPS.x0, pitStepTop(k), pitStepZ(k)], [PIT_STEPS.x1, pitStepTop(k) + 0.002, pitStepZ(k) + 0.04]);

  // ---- Outer walls (one collider each), the room faces drawn per room, the ceilings.
  const wallH = CEIL.bath + 0.2;
  col([-W, -1.4, -W], [ROOM.x1 + W, wallH, 0], 'wall_s', 'concrete');
  col([-W, -1.4, ROOM.z1], [ROOM.x1 + W, wallH, ROOM.z1 + W], 'wall_n', 'concrete');
  col([-W, -1.4, 0], [0, wallH, ROOM.z1], 'wall_w', 'concrete');
  col([ROOM.x1, -1.4, 0], [ROOM.x1 + W, wallH, ROOM.z1], 'wall_e', 'concrete');
  const face = (min: V3, max: V3, mat: THREE.Material): void => tbox(min, max, mat, 'face', null);
  // Entrance: plaster over a dark wainscot.
  face([-0.02, 0, 0], [0, CEIL.entrance, ENTRANCE.z1], plasterMat);
  face([0, 0, -0.02], [FRONT_DOOR.x0, CEIL.entrance, 0], plasterMat);
  face([FRONT_DOOR.x1, 0, -0.02], [W_ENTRY.x0, CEIL.entrance, 0], plasterMat);
  face([FRONT_DOOR.x0, FRONT_DOOR.h, -0.02], [FRONT_DOOR.x1, CEIL.entrance, 0], plasterMat);
  // Changing room: plaster over a wooden wainscot (1.0 m).
  face([W_ENTRY.x1, 0, -0.02], [W_EAST.x0, CEIL.changing, 0], plasterMat);
  pbox('f', 'wood', C.wainscot, [W_ENTRY.x1, 0, 0], [LOCKERS.x0, 1.0, 0.012]);
  pbox('f', 'wood', C.wainscot, [LOCKERS_X1, 0, 0], [W_EAST.x0, 1.0, 0.012]);
  // Bath hall: tiles to 1.8 m, pale blue plaster above, the mural over the bath.
  face([-0.02, 0, HALL.z0 + 0.2], [0, 1.8, HALL.z1], wallTileMat);
  face([-0.02, 1.8, HALL.z0 + 0.2], [0, CEIL.bath, HALL.z1], hallPlasterMat);
  face([0, 0, HALL.z1], [W_EAST.x0, MURAL.y0, HALL.z1 + 0.02], wallTileMat);
  face([0, MURAL.y1, HALL.z1], [W_EAST.x0, CEIL.bath, HALL.z1 + 0.02], hallPlasterMat);
  face([0, MURAL.y0, HALL.z1], [MURAL.x0, MURAL.y1, HALL.z1 + 0.02], wallTileMat);
  face([MURAL.x1, MURAL.y0, HALL.z1], [W_EAST.x0, MURAL.y1, HALL.z1 + 0.02], wallTileMat);
  // Boiler room: bare concrete.
  face([BOILER_ROOM.x0, 0, -0.02], [BOILER_ROOM.x1, CEIL.boiler, 0], boilerFloorMat);
  face([BOILER_ROOM.x0, 0, ROOM.z1], [BOILER_ROOM.x1, CEIL.boiler, ROOM.z1 + 0.02], boilerFloorMat);
  face([ROOM.x1, 0, 0], [ROOM.x1 + 0.02, CEIL.boiler, ROOM.z1], boilerFloorMat);
  // Ceilings (drawn only): dark timber over the entrance and the changing room, a high boarded ceiling over the bath hall.
  face([0, CEIL.entrance, 0], [W_EAST.x0, CEIL.entrance + 0.04, CHANGING.z1], ceilMat);
  face([0, CEIL.bath, HALL.z0], [W_EAST.x0, CEIL.bath + 0.04, HALL.z1], ceilMat);
  face([BOILER_ROOM.x0, CEIL.boiler, 0], [BOILER_ROOM.x1, CEIL.boiler + 0.04, BOILER_ROOM.z1], darkMat);
  for (let x = 0.5; x < W_EAST.x0; x += 1.0) pbox('f', 'wood', 0x3e2e22, [x - 0.04, CEIL.bath - 0.1, HALL.z0], [x + 0.04, CEIL.bath, HALL.z1]);

  // ---- Inner walls: the entrance's east wall (noren doorway), the glass partition, the east wall (pipe hole, culvert).
  {
    const [d0, d1] = W_ENTRY.door;
    tbox([W_ENTRY.x0, -0.02, W_ENTRY.z0], [W_ENTRY.x1, CEIL.changing, d0], plasterMat, 'wall_entry', 'concrete');
    tbox([W_ENTRY.x0, -0.02, d1], [W_ENTRY.x1, CEIL.changing, W_ENTRY.z1], plasterMat, 'wall_entry', 'concrete');
    tbox([W_ENTRY.x0, 2.0, d0], [W_ENTRY.x1, CEIL.changing, d1], plasterMat, 'wall_entry_head', 'concrete');
    // The door frame and the noren: two indigo panels from a rod (drawn only), a white stripe near the hem.
    pbox('f', 'wood', C.darkWood, [W_ENTRY.x0 - 0.02, 0, d0 - 0.05], [W_ENTRY.x1 + 0.02, 2.04, d0]);
    pbox('f', 'wood', C.darkWood, [W_ENTRY.x0 - 0.02, 0, d1], [W_ENTRY.x1 + 0.02, 2.04, d1 + 0.05]);
    pbox('f', 'wood', C.darkWood, [W_ENTRY.x0 - 0.02, 1.96, d0], [W_ENTRY.x1 + 0.02, 2.04, d1]);
    pcyl('f', 'wood', 0x2a1e16, [W_ENTRY.x0 - 0.05, 1.94, d0], [W_ENTRY.x0 - 0.05, 1.94, d1], 0.012, 6);
    const pw = (d1 - d0 - 0.02) / 2;
    for (let i = 0; i < 2; i++) {
      const z0 = d0 + i * (pw + 0.02);
      pbox('f', 'cloth', C.indigo, [W_ENTRY.x0 - 0.06, 1.38, z0], [W_ENTRY.x0 - 0.054, 1.94, z0 + pw], [0, 0, 0.02 * (i ? 1 : -1)]);
      pbox('f', 'cloth', 0xe8e4dc, [W_ENTRY.x0 - 0.062, 1.46, z0], [W_ENTRY.x0 - 0.052, 1.5, z0 + pw], [0, 0, 0.02 * (i ? 1 : -1)]);
    }
  }
  {
    const P = PARTITION;
    const [d0, d1] = P.door;
    // The solid part over the entrance (tiles on the bath side), then the glass wall over a tiled base.
    tbox([0, -0.02, P.z0], [P.glassX0, CEIL.bath, P.z1], plasterMat, 'partition_w', 'concrete');
    face([0, 0, P.z1], [P.glassX0, 1.8, P.z1 + 0.012], wallTileMat);
    col([P.glassX0, -0.02, P.z0], [d0, CEIL.bath, P.z1], 'partition', 'concrete');
    col([d1, -0.02, P.z0], [P.x1, CEIL.bath, P.z1], 'partition', 'concrete');
    col([d0, 2.2, P.z0], [d1, CEIL.bath, P.z1], 'partition_head', 'concrete');
    for (const [x0, x1] of [[P.glassX0, d0], [d1, P.x1]] as const) {
      face([x0, 0, P.z0], [x1, P.base, P.z1], wallTileMat);
      face([x0, P.glassTop, P.z0], [x1, CEIL.bath, P.z1], hallPlasterMat);
      // Frosted glass panes between wooden mullions.
      const n = Math.max(1, Math.round((x1 - x0) / 0.9));
      const span = (x1 - x0) / n;
      mesh(new THREE.BoxGeometry(x1 - x0, P.glassTop - P.base, 0.012), frostMat, [(x0 + x1) / 2, (P.base + P.glassTop) / 2, (P.z0 + P.z1) / 2], { dynamic: false });
      for (let i = 0; i <= n; i++) pbox('f', 'wood', C.darkWood, [x0 + i * span - 0.03, P.base, P.z0 - 0.01], [x0 + i * span + 0.03, P.glassTop, P.z1 + 0.01]);
      for (const y of [P.base, (P.base + P.glassTop) / 2, P.glassTop]) pbox('f', 'wood', C.darkWood, [x0, y - 0.03, P.z0 - 0.01], [x1, y + 0.03, P.z1 + 0.01]);
    }
    // The door: its frame and its glass panel slid open in front of the fixed pane east of it.
    pbox('f', 'wood', C.darkWood, [d0 - 0.04, 0, P.z0 - 0.02], [d0, 2.24, P.z1 + 0.02]);
    pbox('f', 'wood', C.darkWood, [d1, 0, P.z0 - 0.02], [d1 + 0.04, 2.24, P.z1 + 0.02]);
    pbox('f', 'wood', C.darkWood, [d0, 2.2, P.z0 - 0.02], [d1, 2.26, P.z1 + 0.02]);
    pbox('f', 'metal', 0x8a8c8e, [d0, 0, P.z0 + 0.06], [d1, 0.012, P.z1 - 0.06]);
    mesh(new THREE.BoxGeometry(d1 - d0, 1.9, 0.012), frostMat, [d1 + (d1 - d0) / 2 + 0.02, 1.12, P.z1 + 0.035]);
    for (const x of [d1 + 0.02, 2 * d1 - d0 + 0.02]) pbox('f', 'wood', C.darkWood, [x - 0.025, 0.15, P.z1 + 0.02], [x + 0.025, 2.1, P.z1 + 0.05]);
    // The sign over the door on the changing room side: 松の湯.
  }
  let sign: SignBuild | null = null;
  if (hasDom) {
    await ensureSignageFonts();
    sign = buildSign({ style: 'wood', lines: ['松の湯'], orientation: 'h', width: 0.72, height: 0.24, color: '#3a2a1e', ground: '#4a3626', ink: '#e8dcc0', seed: 2611, ppm: 300 }, kit);
    sign.group.position.set(7.0, 2.5, PARTITION.z0 - 0.03);
    sign.group.rotation.y = Math.PI;
    root.add(sign.group);
    disposers.push(() => sign?.dispose());
  }
  {
    const E = W_EAST;
    const H = PIPE_HOLE;
    const D = BOILER_DOOR;
    tbox([E.x0, -0.02, 0], [E.x1, CEIL.bath, H.z0], plasterMat, 'wall_east', 'concrete');
    // P5-024: the wall round the boiler room's staff door (the doorway from the hall's east aisle, D.z0 to D.z1).
    tbox([E.x0, -0.02, H.z1], [E.x1, CEIL.bath, D.z0], plasterMat, 'wall_east', 'concrete');
    tbox([E.x0, -0.02, D.z1], [E.x1, CEIL.bath, ROOM.z1], plasterMat, 'wall_east', 'concrete');
    tbox([E.x0, D.h, D.z0], [E.x1, CEIL.bath, D.z1], plasterMat, 'wall_east_door_head', 'concrete');
    tbox([E.x0, -0.02, H.z0], [E.x1, H.y0, H.z1], plasterMat, 'wall_east', 'concrete');
    tbox([E.x0, H.y1, H.z0], [E.x1, CEIL.bath, H.z1], plasterMat, 'wall_east', 'concrete');
    // P4-025: the boiler room's side of it is bare concrete (round the pipe's hole), not the changing room's plaster.
    face([E.x1, 0, 0], [E.x1 + 0.012, CEIL.boiler, H.z0], boilerFloorMat);
    face([E.x1, 0, H.z1], [E.x1 + 0.012, CEIL.boiler, D.z0], boilerFloorMat);
    face([E.x1, 0, D.z1], [E.x1 + 0.012, CEIL.boiler, ROOM.z1], boilerFloorMat);
    face([E.x1, D.h, D.z0], [E.x1 + 0.012, CEIL.boiler, D.z1], boilerFloorMat);
    face([E.x1, 0, H.z0], [E.x1 + 0.012, H.y0, H.z1], boilerFloorMat);
    face([E.x1, H.y1, H.z0], [E.x1 + 0.012, CEIL.boiler, H.z1], boilerFloorMat);
    // The hall's side of it: tiles to 1.8 m (round the doorway); the changing room's: the wainscot.
    face([E.x0 - 0.012, 0, HALL.z0 + 0.2], [E.x0, 1.8, D.z0], wallTileMat);
    face([E.x0 - 0.012, 0, D.z1], [E.x0, 1.8, HALL.z1], wallTileMat);
    face([E.x0 - 0.012, D.h, D.z0], [E.x0, 1.8, D.z1], wallTileMat);
    // P5-024 the staff door: a wooden threshold flush with the floors, a dark frame, and the door (a wooden panel with a
    // frosted pane, slid along its track on the boiler room side) left open a rat's width at its north end; a kick plate and
    // a sun-faded STAFF tag hook (the small detail). The panel's collider closes the rest of the doorway.
    tbox([E.x0 - 0.02, -0.02, D.z0], [E.x1 + 0.02, 0, D.z1], lockerMat, 'boiler_door_sill', 'wood');
    pbox('f', 'wood', C.darkWood, [E.x0 - 0.03, 0, D.z0 - 0.05], [E.x1 + 0.03, D.h + 0.04, D.z0]);
    pbox('f', 'wood', C.darkWood, [E.x0 - 0.03, 0, D.z1], [E.x1 + 0.03, D.h + 0.04, D.z1 + 0.05]);
    pbox('f', 'wood', C.darkWood, [E.x0 - 0.03, D.h, D.z0], [E.x1 + 0.03, D.h + 0.05, D.z1]);
    // The panel hangs from its track on the boiler room side, slid south along the wall: its north edge stands in the doorway.
    const panel = { x0: E.x1 + 0.004, x1: E.x1 + 0.044, z0: D.z0 - 0.6, z1: D.z1 - D.gap };
    pbox('f', 'wood', 0x6a4a32, [panel.x0, 0.01, panel.z0], [panel.x1, D.h - 0.03, panel.z1]);
    pbox('f', 'enamel', 0x55585a, [panel.x1, 0.01, panel.z0 + 0.03], [panel.x1 + 0.004, 0.18, panel.z1 - 0.03]);
    mesh(new THREE.BoxGeometry(0.008, 0.7, panel.z1 - panel.z0 - 0.24), frostMat, [panel.x1 + 0.002, 1.3, (panel.z0 + panel.z1) / 2]);
    pbox('f', 'enamel', 0x2a2a2a, [panel.x1, 0.95, panel.z1 - 0.07], [panel.x1 + 0.012, 1.05, panel.z1 - 0.04]);
    pbox('f', 'metal', 0x6a6c6e, [E.x1 + 0.004, D.h - 0.02, panel.z0 - 0.04], [E.x1 + 0.05, D.h + 0.02, D.z1 + 0.04]);
    col([E.x0, -0.02, D.z0], [panel.x1, D.h, panel.z1], 'boiler_door', 'wood');
    // The changing room's side of the wall: the wainscot.
    pbox('f', 'wood', C.wainscot, [E.x0 - 0.012, 0, 0.5], [E.x0, 1.0, CHANGING.z1]);
    // The hole's ragged plaster lip (the small detail): chips round the pipe.
    for (const [z, y] of [[H.z0 + 0.02, H.y0 + 0.01], [H.z1 - 0.03, H.y0 + 0.02], [H.z0 + 0.03, H.y1 - 0.02], [H.z1 - 0.02, H.y1 - 0.03]] as const) pbox('f', 'paint', 0xb8ae9a, [E.x0 - 0.008, y - 0.015, z - 0.015], [E.x0, y + 0.015, z + 0.015]);
  }

  await ctx.slice?.();

  // ---- The entrance: the glass front door, the rubber mat, the shoe lockers, an umbrella stand.
  {
    const D = FRONT_DOOR;
    pbox('f', 'wood', C.darkWood, [D.x0 - 0.05, 0, -0.02], [D.x0, D.h + 0.05, 0.03]);
    pbox('f', 'wood', C.darkWood, [D.x1, 0, -0.02], [D.x1 + 0.05, D.h + 0.05, 0.03]);
    pbox('f', 'wood', C.darkWood, [D.x0, D.h, -0.02], [D.x1, D.h + 0.05, 0.03]);
    const half = (D.x1 - D.x0) / 2;
    for (let i = 0; i < 2; i++) {
      const x0 = D.x0 + i * half;
      const z = i ? 0.01 : 0.03;
      pbox('f', 'wood', C.darkWood, [x0, 0, z - 0.01], [x0 + half, 0.12, z + 0.01]);
      pbox('f', 'wood', C.darkWood, [x0, D.h - 0.06, z - 0.01], [x0 + half, D.h, z + 0.01]);
      pbox('f', 'wood', C.darkWood, [x0, 0, z - 0.01], [x0 + 0.05, D.h, z + 0.01]);
      pbox('f', 'wood', C.darkWood, [x0 + half - 0.05, 0, z - 0.01], [x0 + half, D.h, z + 0.01]);
      // P4-025: frosted glass lit faintly by the street outside (its own emissive material, out of the bake).
      const gw = half - 0.1;
      mesh(new THREE.BoxGeometry(gw, D.h - 0.18, 0.008), doorGlassMat, [x0 + half / 2, 0.12 + (D.h - 0.18) / 2, z], { dynamic: true }).userData['reflectCard'] = false;
      // Its middle rail and a paper notice taped to the glass (the hours, no text: the small detail).
      pbox('f', 'wood', C.darkWood, [x0, 0.98, z - 0.012], [x0 + half, 1.04, z + 0.012]);
      if (i === 1) pbox('f', 'paper', 0xd8d0b8, [x0 + 0.2, 1.3, z + 0.006], [x0 + 0.38, 1.55, z + 0.008]);
    }
    // The rubber mat (draw only, 8 mm).
    pbox('f', 'rubber', 0x22262c, [D.x0 + 0.1, 0, 0.06], [D.x1 - 0.1, 0.008, 0.8]);
    // The shoe lockers (getabako): a carcass, cubby doors, each with its wooden key board in the lock.
    const G = GETABAKO;
    tbox([G.x0, 0, G.z0], [G.x1, G.base + G.rows * G.cellH + 0.04, G.z1], lockerMat, 'getabako', 'wood', { cast: true });
    const cw = (G.z1 - G.z0) / G.cols;
    for (let c = 0; c < G.cols; c++) {
      for (let r = 0; r < G.rows; r++) {
        const z0 = G.z0 + c * cw + 0.012;
        const y0 = G.base + r * G.cellH + 0.012;
        tbox([G.x1, y0, z0], [G.x1 + 0.012, y0 + G.cellH - 0.024, z0 + cw - 0.024], doorMat, 'getabako_door', null);
        // The key board (a wooden tag, numbers burnt in) in the lock; a few cubbies are taken (no board).
        if ((c * 5 + r * 3) % 7 !== 2) pbox('f', 'wood', 0xb89060, [G.x1 + 0.012, y0 + G.cellH * 0.45, z0 + cw / 2 - 0.016], [G.x1 + 0.024, y0 + G.cellH * 0.45 + 0.09, z0 + cw / 2 + 0.016]);
        else pbox('f', 'paint', 0x14100c, [G.x1 + 0.012, y0 + G.cellH * 0.6, z0 + cw / 2 - 0.012], [G.x1 + 0.014, y0 + G.cellH * 0.6 + 0.03, z0 + cw / 2 + 0.012]);
      }
    }
    // A potted plant and a hand bell on its top (the small detail).
    pcyl('f', 'clay', 0x8a5a3a, [0.19, G.base + G.rows * G.cellH + 0.04, 3.9], [0.19, G.base + G.rows * G.cellH + 0.2, 3.9], 0.08, 12, 0.1);
    psph('f', 'paint', 0x2e4a2a, [0.19, G.base + G.rows * G.cellH + 0.3, 3.9], 0.14, 10, [1, 0.8, 1]);
    // P7-287: the umbrella stand stands in the corner west of the door now, beside a slipper rack (`dressing.ts`).
    lamp(1.4, 2.5, CEIL.entrance, 0.45, LIGHTS.entrance, 'entrance');
  }

  // ---- The changing room: the locker unit (locker 12 with its slit, Mori's coat and notebook inside), the towel rail, the
  // bench, the massage chair, the bandai, the basket shelf, the drinks cooler.
  const L = LOCKERS;
  {
    // Colliders: the unit round locker 12's box (its sides belong to its neighbours), the box's back, floor, the door round the slit.
    col([L.x0, 0, L.z0], [LOCKER_12.x0 + L.side, L.top, L.z1], 'lockers', 'wood');
    col([LOCKER_12.x1 - L.side, 0, L.z0], [LOCKERS_X1, L.top, L.z1], 'lockers', 'wood');
    col([L12_IN.x0, L.mid[0], L.z0], [L12_IN.x1, L.top, L.z1], 'lockers', 'wood');
    col([L12_IN.x0, 0, L.z0], [L12_IN.x1, L.mid[0], L12_IN.z0], 'locker_12_back', 'wood');
    col([L12_IN.x0, 0, L12_IN.z0], [L12_IN.x1, L.bottom, L.z1], 'locker_12_floor', 'wood');
    col([L12_IN.x0, SLIT.y1, L12_IN.z1], [L12_IN.x1, L.mid[0], L.z1], 'locker_12_door', 'wood');
    col([L12_IN.x0, L.bottom, L12_IN.z1], [SLIT.x0, SLIT.y1, L.z1], 'locker_12_door', 'wood');
    col([SLIT.x1, L.bottom, L12_IN.z1], [L12_IN.x1, SLIT.y1, L.z1], 'locker_12_door', 'wood');
    // The carcass: the top, the back, the sides, the shelves between tiers, every door (locker 12's drawn round its box).
    const lk = (min: V3, max: V3): void => tbox(min, max, lockerMat, 'locker_part', null);
    lk([L.x0, L.top - L.board, L.z0], [LOCKERS_X1, L.top, L.z1]);
    lk([L.x0, 0, L.z0], [LOCKERS_X1, L.top - L.board, L.z0 + L.back]);
    lk([L.x0, 0, L.z1 - 0.06], [LOCKERS_X1, L.bottom, L.z1]);
    for (let c = 0; c <= L.cols; c++) {
      const x = L.x0 + c * L.w;
      lk([x - (c === 0 ? 0 : L.side), 0, L.z0], [x + (c === L.cols ? 0 : L.side), L.top - L.board, L.z1]);
    }
    lk([L.x0, L.mid[0], L.z0], [LOCKERS_X1, L.mid[1], L.z1]);
    // The doors (wood, a shade darker), their brass number plates, small vent slots at the top, the locks and key boards.
    for (let c = 0; c < L.cols; c++) {
      for (const top of [true, false]) {
        const n = 2 * c + (top ? 1 : 2);
        const x0 = L.x0 + c * L.w + L.side;
        const x1 = L.x0 + (c + 1) * L.w - L.side;
        const y0 = top ? L.mid[1] : L.bottom;
        const y1 = top ? L.top - L.board : L.mid[0];
        const zf = L.z1;
        const tone = 0x8a6440 + (((c * 3 + (top ? 1 : 0)) % 3) * 0x050302);
        const door = (min: V3, max: V3): void => tbox(min, max, doorMat, 'locker_door', null);
        if (n === 12) {
          // Locker 12: the door round its broken slit (the louvres gone, two stubs left).
          door([x0, SLIT.y1, zf - L.door], [x1, y1, zf]);
          door([x0, y0, zf - L.door], [SLIT.x0, SLIT.y1, zf]);
          door([SLIT.x1, y0, zf - L.door], [x1, SLIT.y1, zf]);
          pbox('f', 'wood', 0x3a2a1c, [SLIT.x0 - 0.004, SLIT.y1, zf - 0.002], [SLIT.x1 + 0.004, SLIT.y1 + 0.006, zf + 0.002]);
          pbox('f', 'wood', tone, [SLIT.x0 + 0.004, SLIT.y1 - 0.025, zf - 0.012], [SLIT.x0 + 0.03, SLIT.y1 - 0.016, zf - 0.004], [0.6, 0, 0]);
          pbox('f', 'wood', tone, [SLIT.x1 - 0.034, SLIT.y1 - 0.028, zf - 0.012], [SLIT.x1 - 0.006, SLIT.y1 - 0.019, zf - 0.004], [0.7, 0, 0.2]);
        } else {
          door([x0, y0, zf - L.door], [x1, y1, zf]);
          // Bottom vent slots (three louvres) on every door.
          for (let k = 0; k < 3; k++) pbox('f', 'paint', 0x1e1610, [x0 + 0.1, y0 + 0.03 + k * 0.025, zf], [x1 - 0.1, y0 + 0.04 + k * 0.025, zf + 0.002]);
        }
        // The number plate (brass, near the top of the door), the lock, its key board (missing on 12 and a few others).
        pbox('f', 'enamel', C.brass, [(x0 + x1) / 2 - 0.035, y1 - 0.09, zf], [(x0 + x1) / 2 + 0.035, y1 - 0.045, zf + 0.004]);
        pbox('f', 'enamel', 0x5a4a2a, [x1 - 0.06, (y0 + y1) / 2 - 0.02, zf], [x1 - 0.035, (y0 + y1) / 2 + 0.02, zf + 0.008]);
        if (n !== 12 && n % 5 !== 3) pbox('f', 'wood', 0xc09868, [x1 - 0.062, (y0 + y1) / 2 - 0.1, zf + 0.008], [x1 - 0.033, (y0 + y1) / 2 - 0.02, zf + 0.014]);
      }
    }
    // Inside locker 12: pale old wood, Mori's coat on a hook at the back (its hem on the floor), his notebook on the floor
    // with the delicate page half out of it toward the door.
    const In = L12_IN;
    // P4-030: the box's floor is its own baked mesh (a part builder box this low took the builder's floor darkening and
    // read pitch black under the rat in M26's stills); the bake fills by the door and the notebook light it.
    tbox([In.x0, In.y0, In.z0], [In.x1, In.y0 + 0.003, In.z1], l12FloorMat, 'l12_floor', null);
    pbox('f', 'wood', 0xa88a64, [In.x0, In.y0, In.z0], [In.x1, In.y1, In.z0 + 0.004]);
    pbox('f', 'enamel', 0x6a6a6a, [L12_X - 0.01, In.y1 - 0.05, In.z0], [L12_X + 0.01, In.y1 - 0.03, In.z0 + 0.05]);
    // Mori's coat: a worn brown tweed overcoat on a wire hanger, its hem and one sleeve slumped on the floor.
    const coat = 0x4a3a2c;
    pcyl('f', 'enamel', 0x8a8a8a, [L12_X - 0.13, In.y1 - 0.1, In.z0 + 0.06], [L12_X + 0.13, In.y1 - 0.1, In.z0 + 0.06], 0.003, 4);
    pbox('f', 'cloth', coat, [In.x0 + 0.02, 0.3, In.z0 + 0.01], [In.x1 - 0.02, In.y1 - 0.1, In.z0 + 0.11]);
    pbox('f', 'cloth', 0x3a2e22, [L12_X - 0.008, 0.32, In.z0 + 0.11], [L12_X + 0.008, In.y1 - 0.12, In.z0 + 0.114]);
    for (const sx of [-1, 1]) pcyl('f', 'cloth', 0x433428, [L12_X + sx * 0.14, In.y1 - 0.12, In.z0 + 0.07], [L12_X + sx * 0.12, 0.2, In.z0 + 0.1], 0.03, 8);
    pbox('f', 'cloth', 0x40322a, [In.x0 + 0.03, In.y0, In.z0 + 0.02], [In.x1 - 0.03, 0.32, In.z0 + 0.13], [0.1, 0, 0]);
    psph('f', 'cloth', 0x433428, [L12_X + 0.08, In.y0 + 0.02, In.z0 + 0.15], 0.05, 8, [1.0, 0.45, 1.4]);
    for (const y of [0.42, 0.55]) psph('f', 'enamel', 0x2a2018, [L12_X + 0.02, y, In.z0 + 0.112], 0.008, 6);
    col([In.x0, In.y0, In.z0], [In.x1, In.y1 - 0.05, In.z0 + 0.12], 'mori_coat', 'cloth');
    const N = NOTEBOOK;
    pbox('f', 'cloth', 0x2a221c, [N.x - N.w / 2, In.y0 + 0.003, N.z - N.l / 2], [N.x + N.w / 2, In.y0 + N.t, N.z + N.l / 2], [0, 0.12, 0]);
    pbox('f', 'paper', 0xe0d6bc, [N.x - N.w / 2 + 0.004, In.y0 + 0.004, N.z - N.l / 2 + 0.004], [N.x + N.w / 2 + 0.002, In.y0 + N.t - 0.002, N.z + N.l / 2 - 0.004], [0, 0.12, 0]);
    pbox('f', 'cloth', 0x8a2a20, [N.x - 0.002, In.y0 + N.t, N.z - N.l / 2], [N.x + 0.002, In.y0 + N.t + 0.002, N.z + N.l / 2 + 0.02], [0, 0.12, 0]);
    // Locker 12's key board is not in its lock: Mori wears the key on his wrist (the small detail: the empty lock).
    pbox('f', 'paint', 0x0e0a08, [LOCKER_12.x1 - 0.058, (L.bottom + L.mid[0]) / 2 - 0.006, L.z1 + 0.008], [LOCKER_12.x1 - 0.037, (L.bottom + L.mid[0]) / 2 + 0.006, L.z1 + 0.009]);
    // Things on the locker tops off the walk line: a dusty cardboard box, a spare basket, a folded towel.
    pbox('f', 'paint', 0x8a6a48, [5.0, L.top, 0.03], [5.36, L.top + 0.22, 0.12]);
    pbox('f', 'cloth', 0xd8d0c0, [7.3, L.top, 0.38], [7.62, L.top + 0.05, 0.48]);
    // A dust line along the top's back edge.
    pbox('f', 'dust', 0x6a6a64, [L.x0, L.top + 0.001, 0.0], [LOCKERS_X1, L.top + 0.002, 0.08]);
  }
  // The towel rail on the unit's west end and the bath towel hung over it to the floor (route A's climb).
  {
    const T = TOWEL;
    pcyl('f', 'wood', 0x6a4a30, [T.x - 0.03, T.railY, T.z0 - 0.02], [T.x - 0.03, T.railY, T.z1 + 0.02], 0.012, 8);
    for (const z of [T.z0 - 0.02, T.z1 + 0.02]) pbox('f', 'wood', 0x5a3e28, [T.x - 0.04, T.railY - 0.015, z - 0.01], [T.x, T.railY + 0.015, z + 0.01]);
    tbox([T.x - T.t, T.hem, T.z0], [T.x, L.top - 0.01, T.z1], towelMat, 'towel', null);
    tbox([T.x - T.t - 0.03, T.railY - 0.04, T.z0], [T.x - T.t - 0.018, T.railY + 0.015, T.z1], towelMat, 'towel_fold', null);
    for (const y of [T.hem + 0.06, T.hem + 0.1]) pbox('f', 'cloth', 0x2a5a8a, [T.x - T.t - 0.002, y, T.z0], [T.x - T.t, y + 0.022, T.z1]);
  }
  {
    // The bench: two slatted boards on stout legs.
    const B = BENCH;
    for (let k = 0; k < 3; k++) pbox('f', 'wood', 0xe8c090, [B.x0, B.seat - 0.03, B.z0 + 0.01 + k * 0.13], [B.x1, B.seat, B.z0 + 0.13 + k * 0.13]);
    for (const x of [B.x0 + 0.08, B.x1 - 0.16]) pbox('f', 'wood', 0xc89a68, [x, 0, B.z0 + 0.04], [x + 0.08, B.seat - 0.03, B.z1 - 0.04]);
    col([B.x0, B.seat - 0.035, B.z0], [B.x1, B.seat, B.z1], 'bench_seat', 'wood');
    for (const x of [B.x0 + 0.08, B.x1 - 0.16]) col([x, 0, B.z0 + 0.04], [x + 0.08, B.seat - 0.035, B.z1 - 0.04], 'bench_leg', 'wood');
    // The massage chair (vinyl over a big base, coin box on its arm), facing the room.
    const M = MASSAGE;
    pbox('f', 'plastic', 0x6a3a30, [M.x0, 0, M.z0], [M.x1, M.seat, M.z1 - 0.15]);
    pbox('f', 'plastic', 0x5a3028, [M.x0 + 0.08, M.seat, M.z0 + 0.1], [M.x1 - 0.08, M.seat + 0.08, M.z1 - 0.15]);
    pbox('f', 'plastic', 0x6a3a30, [M.x0, 0, M.z1 - 0.2], [M.x1, M.back, M.z1], [-0.12, 0, 0]);
    for (const x of [M.x0, M.x1 - 0.1]) pbox('f', 'plastic', 0x3a2420, [x, M.seat, M.z0 + 0.05], [x + 0.1, M.seat + 0.22, M.z1 - 0.2]);
    pbox('f', 'enamel', 0x8a8a84, [M.x1 - 0.09, M.seat + 0.22, M.z0 + 0.1], [M.x1 - 0.01, M.seat + 0.28, M.z0 + 0.2]);
    col([M.x0, 0, M.z0], [M.x1, M.seat + 0.08, M.z1], 'massage_chair', 'cloth');
    col([M.x0, M.seat, M.z1 - 0.22], [M.x1, M.back, M.z1], 'massage_chair_back', 'cloth');
    // The bandai (P7-299: a booth, not a plank box): the attendant's raised desk by the noren, framed and panelled on its
    // three open faces over a dark toe kick; its counter with a rounded front edge; a front board with a ledge along the
    // top where the bathers put their coins, low side boards; two posts and a beam over it with a short indigo curtain; on
    // the ledge a hand bell and a stack of tickets under a clip, on the counter the coin tray, a ledger, a pen and a cup.
    const Bd = BANDAI;
    col([Bd.x0, 0, Bd.z0], [Bd.x1, Bd.h, Bd.z1], 'bandai', 'wood');
    // The frame is the box's own faces (varnished mid brown: a near black one made the booth one dark block), the panels
    // raised 6 mm proud in each opening between the rails and stiles. A panel set inside the frame, or under strips laid
    // over it, had every bake vertex buried under the frame and read black.
    const fr = 0x7a5638;
    const st = 0.05;
    const pp = 0.006;
    pb.box('paint', fr, [Bd.x1 - Bd.x0, Bd.h - 0.04 - 0.08, Bd.z1 - Bd.z0], { at: [(Bd.x0 + Bd.x1) / 2, (0.08 + Bd.h - 0.04) / 2, (Bd.z0 + Bd.z1) / 2] });
    pbox('f', 'paint', 0x241a12, [Bd.x0, 0, Bd.z0 + 0.025], [Bd.x1 - 0.025, 0.08, Bd.z1 - 0.025]);
    const py0 = 0.08 + st;
    const py1 = Bd.h - 0.04 - st;
    const zm = (Bd.z0 + Bd.z1) / 2;
    const xm = (Bd.x0 + Bd.x1) / 2;
    for (const [za, zb] of [[Bd.z0 + st, zm - st / 2], [zm + st / 2, Bd.z1 - st]] as const) tbox([Bd.x1, py0, za], [Bd.x1 + pp, py1, zb], lockerMat, 'bandai_panel', null);
    for (const [xa, xb] of [[Bd.x0 + st, xm - st / 2], [xm + st / 2, Bd.x1 - st]] as const) {
      tbox([xa, py0, Bd.z0 - pp], [xb, py1, Bd.z0], lockerMat, 'bandai_panel', null);
      tbox([xa, py0, Bd.z1], [xb, py1, Bd.z1 + pp], lockerMat, 'bandai_panel', null);
    }
    // The counter: a thick board, its front edge rounded, out over the east face and a little over the ends.
    const ctop = Bd.h + 0.03;
    pb.bevelBox('paint', 0x6a4a30, [Bd.x1 + 0.06 - Bd.x0, ctop - (Bd.h - 0.04), Bd.z1 - Bd.z0 + 0.05], { axis: 'z', r: [0, 0.01, 0.018, 0] }, { at: [(Bd.x0 + Bd.x1 + 0.06) / 2, (ctop + Bd.h - 0.04) / 2, (Bd.z0 + Bd.z1) / 2] });
    // The front board (above the collider: out of reach) with its coin ledge, the low side boards.
    const fb = { x0: Bd.x1 - 0.03, top: ctop + 0.24 } as const;
    pbox('f', 'paint', 0x4a3424, [fb.x0, ctop, Bd.z0 - 0.02], [Bd.x1, fb.top, Bd.z1 + 0.02]);
    pb.bevelBox('paint', 0x6a4a30, [0.13, 0.022, Bd.z1 - Bd.z0 + 0.08], { axis: 'z', r: [0, 0.006, 0.008, 0] }, { at: [Bd.x1 + 0.025, fb.top + 0.011, (Bd.z0 + Bd.z1) / 2] });
    for (const z of [Bd.z0 - 0.02, Bd.z1 - 0.005]) pbox('f', 'paint', 0x4a3424, [Bd.x0 + 0.3, ctop, z], [Bd.x1, ctop + 0.16, z + 0.025]);
    // The posts, the beam and the curtain: three indigo panels with a little sway, a dark band at the top.
    const postTop = 2.12;
    for (const z of [Bd.z0 - 0.01, Bd.z1 - 0.025]) pbox('f', 'paint', fr, [Bd.x1 - 0.035, fb.top + 0.022, z], [Bd.x1 - 0.005, postTop, z + 0.035]);
    pbox('f', 'paint', fr, [Bd.x1 - 0.04, postTop, Bd.z0 - 0.03], [Bd.x1, postTop + 0.05, Bd.z1 + 0.03]);
    for (const z of [Bd.z0 + 0.005, Bd.z1 - 0.01]) pbox('f', 'paint', fr, [W_ENTRY.x1, postTop + 0.01, z - 0.012], [Bd.x1 - 0.035, postTop + 0.04, z + 0.012]);
    pcyl('f', 'steel', 0x8a8680, [Bd.x1 + 0.012, postTop - 0.01, Bd.z0 - 0.01], [Bd.x1 + 0.012, postTop - 0.01, Bd.z1 + 0.01], 0.006, 6);
    const panelW = (Bd.z1 - Bd.z0 + 0.02 - 0.03) / 3;
    for (let i = 0; i < 3; i++) {
      const z0 = Bd.z0 - 0.01 + i * (panelW + 0.015);
      pbox('f', 'cloth', C.indigo, [Bd.x1 + 0.006, postTop - 0.36, z0], [Bd.x1 + 0.012, postTop - 0.02, z0 + panelW], [0, 0, (i - 1) * 0.03]);
      pbox('f', 'cloth', 0x1a2238, [Bd.x1 + 0.0125, postTop - 0.075, z0], [Bd.x1 + 0.0135, postTop - 0.06, z0 + panelW], [0, 0, (i - 1) * 0.03]);
      const zc = z0 + panelW / 2;
      pcyl('f', 'cloth', 0xd8d0c0, [Bd.x1 + 0.0115, postTop - 0.2, zc], [Bd.x1 + 0.0135, postTop - 0.2, zc], 0.05, 18);
      pcyl('f', 'cloth', C.indigo, [Bd.x1 + 0.0125, postTop - 0.2, zc], [Bd.x1 + 0.0145, postTop - 0.2, zc], 0.03, 18);
    }
    // On the ledge: the hand bell (a brass dome on a wooden foot, its knob), a stack of tickets under a steel clip.
    const ly = fb.top + 0.022;
    const bell = { x: Bd.x1 + 0.03, z: Bd.z0 + 0.16 } as const;
    pcyl('f', 'paint', 0x3a2a1c, [bell.x, ly, bell.z], [bell.x, ly + 0.012, bell.z], 0.045, 14);
    psph('f', 'enamel', C.brass, [bell.x, ly + 0.012, bell.z], 0.036, 12, [1, 0.75, 1]);
    pcyl('f', 'enamel', 0xd8c070, [bell.x, ly + 0.035, bell.z], [bell.x, ly + 0.05, bell.z], 0.006, 6);
    psph('f', 'enamel', 0xd8c070, [bell.x, ly + 0.053, bell.z], 0.009, 8);
    const tk = { x: Bd.x1 + 0.03, z: Bd.z1 - 0.2 } as const;
    pbox('f', 'paper', 0xe8dcc0, [tk.x - 0.035, ly, tk.z - 0.05], [tk.x + 0.035, ly + 0.024, tk.z + 0.05]);
    for (let i = 1; i < 4; i++) pbox('f', 'paint', 0xb0a488, [tk.x + 0.0355, ly + i * 0.006, tk.z - 0.05], [tk.x + 0.036, ly + i * 0.006 + 0.0012, tk.z + 0.05]);
    pbox('f', 'paper', 0xc89a5a, [tk.x - 0.034, ly + 0.024, tk.z - 0.048], [tk.x + 0.034, ly + 0.026, tk.z + 0.048]);
    pbox('f', 'steel', 0x9a9690, [tk.x - 0.022, ly + 0.026, tk.z - 0.055], [tk.x + 0.022, ly + 0.03, tk.z - 0.03]);
    // On the counter: the coin tray (the coin stack sits in it), a ledger open with a pen across it, a tea cup.
    pbox('f', 'paint', 0x1e1a18, [Bd.x0 + 0.2, ctop, Bd.z0 + 0.15], [Bd.x0 + 0.4, ctop + 0.02, Bd.z0 + 0.3]);
    pbox('f', 'paint', 0x6a2418, [Bd.x0 + 0.21, ctop + 0.005, Bd.z0 + 0.16], [Bd.x0 + 0.39, ctop + 0.021, Bd.z0 + 0.29]);
    pbox('f', 'cloth', 0x2a3a4a, [Bd.x0 + 0.18, ctop, Bd.z0 + 0.48], [Bd.x0 + 0.42, ctop + 0.012, Bd.z0 + 0.8]);
    pbox('f', 'paper', 0xece4d0, [Bd.x0 + 0.19, ctop + 0.012, Bd.z0 + 0.49], [Bd.x0 + 0.41, ctop + 0.016, Bd.z0 + 0.79]);
    for (let i = 0; i < 6; i++) pbox('f', 'paint', 0x8a8478, [Bd.x0 + 0.21, ctop + 0.0162, Bd.z0 + 0.52 + i * 0.04], [Bd.x0 + 0.39, ctop + 0.0168, Bd.z0 + 0.523 + i * 0.04]);
    pcyl('f', 'plastic', 0x2a3a6a, [Bd.x0 + 0.24, ctop + 0.02, Bd.z0 + 0.56], [Bd.x0 + 0.36, ctop + 0.02, Bd.z0 + 0.7], 0.004, 6);
    pcyl('f', 'enamel', 0xe8e4dc, [Bd.x0 + 0.5, ctop, Bd.z1 - 0.18], [Bd.x0 + 0.5, ctop + 0.06, Bd.z1 - 0.18], 0.03, 14, 0.036);
    pcyl('f', 'paint', 0x4a5a3a, [Bd.x0 + 0.5, ctop + 0.045, Bd.z1 - 0.18], [Bd.x0 + 0.5, ctop + 0.046, Bd.z1 - 0.18], 0.033, 14);
    // The basket shelf on the east wall: three boards, rattan baskets with folded towels.
    const S = BASKET_SHELF;
    for (const y of S.boards) {
      pbox('f', 'wood', 0x8a6a48, [S.x0, y, S.z0], [S.x1, y + 0.025, S.z1]);
      col([S.x0, y, S.z0], [S.x1, y + 0.025, S.z1], 'basket_shelf', 'wood');
    }
    for (const z of [S.z0, S.z1 - 0.03]) {
      pbox('f', 'wood', 0x6a4a30, [S.x0, 0, z], [S.x1, S.top, z + 0.03]);
      col([S.x0, 0, z], [S.x1, S.top, z + 0.03], 'basket_shelf', 'wood');
    }
    for (const [i, y] of S.boards.entries()) {
      for (let z = S.z0 + 0.08; z + 0.36 < S.z1; z += 0.42) {
        const by = y + 0.025;
        pbox('f', 'wood', 0xb8945a, [S.x0 + 0.04, by, z], [S.x1 - 0.04, by + 0.18, z + 0.36]);
        pbox('f', 'paint', 0x5a3e24, [S.x0 + 0.036, by + 0.17, z - 0.004], [S.x1 - 0.036, by + 0.185, z + 0.364]);
        if ((i + Math.round(z * 3)) % 2 === 0) pbox('f', 'cloth', (i + Math.round(z * 7)) % 3 ? 0xe8e0d0 : 0x6a8ab0, [S.x0 + 0.08, by + 0.15, z + 0.06], [S.x1 - 0.08, by + 0.21, z + 0.3]);
        col([S.x0 + 0.04, by, z], [S.x1 - 0.04, by + 0.18, z + 0.36], 'basket', 'cloth');
      }
    }
    // A heap of used towels on the floor in front of it (a hide spot: soft, no collider).
    for (const [x, z, r, t] of [[10.2, 0.95, 0.16, 0xe8e2d6], [10.32, 1.12, 0.12, 0xd8d0c2], [10.08, 1.1, 0.11, 0x8aa4c0], [10.25, 0.78, 0.1, 0xe0d8ca]] as const) psph('f', 'cloth', t, [x, 0.02, z], r, 10, [1.1, 0.45, 1]);
    // The drinks cooler (P7-235): a cream cabinet with chamfered sides, a rounded top over its lit sign, a framed glass
    // door with a steel handle and hinges, a louvred base; inside, a lit white box with two steel shelves and three rows
    // of bottles (milk, coffee milk, fruit milk, ramune, tea, yogurt) on the cooler's own atlas (`coolerAtlas.ts`). The
    // inside, the bottles and the sign are one mesh on the lit material (no new draw); the collider is unchanged.
    {
      const Co = COOLER;
      const fx = Co.x0;
      const D = Co.x1 - Co.x0;
      const zc = (Co.z0 + Co.z1) / 2;
      const Wz = Co.z1 - Co.z0;
      const cream = 0xe4e6e0;
      const dt = 0.035;
      col([Co.x0 + 0.02, 0, Co.z0], [Co.x1, Co.h, Co.z1], 'cooler', 'metal');
      const signY = 1.44;
      const inner = { x0: fx + dt, x1: Co.x1 - 0.03, y0: 0.18, y1: signY - 0.02, z0: Co.z0 + dt, z1: Co.z1 - dt };
      // The shell: sides, back, the sign box with a rounded top front edge, a dark louvred base.
      for (const z of [Co.z0 + dt / 2, Co.z1 - dt / 2]) pb.bevelBox('enamel', cream, [D - dt, Co.h - 0.12, dt], { r: 0.008 }, { at: [fx + dt + (D - dt) / 2, 0.12 + (Co.h - 0.12) / 2, z] });
      pbox('f', 'enamel', 0xc8cac4, [Co.x1 - 0.03, 0.12, Co.z0 + dt], [Co.x1, Co.h, Co.z1 - dt]);
      pb.bevelBox('enamel', cream, [D, Co.h - signY, Wz], { axis: 'z', r: [0, 0, 0, 0.025], seg: 3 }, { at: [fx + D / 2, (signY + Co.h) / 2, zc] });
      pbox('f', 'paint', 0x34383a, [fx + 0.02, 0, Co.z0 + 0.01], [Co.x1, 0.12, Co.z1 - 0.01]);
      for (let k = 0; k < 5; k++) pbox('f', 'paint', 0x5a5e60, [fx + 0.012, 0.02 + k * 0.018, Co.z0 + 0.06], [fx + 0.02, 0.028 + k * 0.018, Co.z1 - 0.06]);
      // The door: a cream frame round the glass, a dark lip inside it, a steel bar handle on standoffs, two hinges, glints
      // on the glass and a small sticker.
      const dy0 = 0.12;
      const dy1 = signY;
      const st = 0.05;
      pbox('f', 'enamel', cream, [fx, dy0, Co.z0], [fx + dt, dy1, Co.z0 + st]);
      pbox('f', 'enamel', cream, [fx, dy0, Co.z1 - st], [fx + dt, dy1, Co.z1]);
      pbox('f', 'enamel', cream, [fx, dy0, Co.z0 + st], [fx + dt, dy0 + 0.07, Co.z1 - st]);
      pbox('f', 'enamel', cream, [fx, dy1 - 0.05, Co.z0 + st], [fx + dt, dy1, Co.z1 - st]);
      pbox('f', 'paint', 0x2a2e30, [fx + 0.004, dy0 + 0.07, Co.z0 + st], [fx + dt, dy0 + 0.078, Co.z1 - st]);
      pbox('f', 'paint', 0x2a2e30, [fx + 0.004, dy1 - 0.058, Co.z0 + st], [fx + dt, dy1 - 0.05, Co.z1 - st]);
      pbox('f', 'paint', 0x2a2e30, [fx + 0.004, dy0 + 0.07, Co.z0 + st], [fx + dt, dy1 - 0.05, Co.z0 + st + 0.008]);
      pbox('f', 'paint', 0x2a2e30, [fx + 0.004, dy0 + 0.07, Co.z1 - st - 0.008], [fx + dt, dy1 - 0.05, Co.z1 - st]);
      pbox('f', 'paint', 0x8a8e90, [fx - 0.002, dy0 + 0.01, Co.z0 + 0.002], [fx + 0.001, dy1 - 0.01, Co.z0 + 0.006]);
      pcyl('f', 'steel', 0xc8ccd0, [fx - 0.035, 0.6, Co.z1 - 0.03], [fx - 0.035, 1.0, Co.z1 - 0.03], 0.009, 8);
      for (const y of [0.63, 0.97]) pcyl('f', 'steel', 0xb8bcc0, [fx - 0.035, y, Co.z1 - 0.03], [fx + 0.002, y, Co.z1 - 0.03], 0.006, 6);
      for (const y of [dy0 + 0.05, dy1 - 0.05]) pbox('f', 'steel', 0xb0b4b8, [fx - 0.006, y - 0.03, Co.z0 - 0.004], [fx + 0.01, y + 0.03, Co.z0 + 0.012]);
      for (const [y, z, len, rot] of [[0.95, Co.z0 + 0.3, 0.42, 0.55], [0.82, Co.z0 + 0.42, 0.22, 0.55]] as const) pbox('f', 'glass', 0xb4c4c8, [fx + 0.016, y - len / 2, z - 0.0015], [fx + 0.018, y + len / 2, z + 0.0015], [rot, 0, 0]);
      pcyl('f', 'paper', 0xe8c43a, [fx + 0.003, 1.3, Co.z1 - 0.1], [fx + 0.0005, 1.3, Co.z1 - 0.1], 0.025, 12);
      // Two steel shelves inside with a lip and a pale price strip.
      const shelves = [0.58, 0.98];
      for (const y of shelves) {
        pbox('f', 'paint', 0xd8dedf, [inner.x0 + 0.02, y - 0.006, inner.z0], [inner.x1, y, inner.z1]);
        pbox('f', 'steel', 0xc8d0d4, [inner.x0 + 0.02, y - 0.012, inner.z0], [inner.x0 + 0.03, y + 0.014, inner.z1]);
        pbox('f', 'paper', 0xeef0ee, [inner.x0 + 0.018, y - 0.004, inner.z0 + 0.01], [inner.x0 + 0.02, y + 0.006, inner.z1 - 0.01]);
      }
      // The lit mesh: back, sides, the lamp lit ceiling, the floor, the sign, the bottles.
      const lit: THREE.BufferGeometry[] = [];
      const A = COOLER_ATLAS;
      const ih = inner.y1 - inner.y0;
      const id = inner.x1 - inner.x0;
      const iw = inner.z1 - inner.z0;
      lit.push(coolerQuad(A.inside, iw, ih, [inner.x1 - 0.001, (inner.y0 + inner.y1) / 2, zc], '-x'));
      lit.push(coolerQuad(A.inside, id, ih, [(inner.x0 + inner.x1) / 2, (inner.y0 + inner.y1) / 2, inner.z0 + 0.001], '+z'));
      lit.push(coolerQuad(A.inside, id, ih, [(inner.x0 + inner.x1) / 2, (inner.y0 + inner.y1) / 2, inner.z1 - 0.001], '-z'));
      lit.push(coolerQuad(A.lamp, id, iw, [(inner.x0 + inner.x1) / 2, inner.y1 - 0.001, zc], '-y'));
      lit.push(coolerQuad(A.floor, id, iw, [(inner.x0 + inner.x1) / 2, inner.y0 + 0.001, zc], '+y'));
      lit.push(coolerQuad(A.sign, Wz - 0.1, 0.13, [fx - 0.001, (signY + Co.h - 0.03) / 2, zc], '-x'));
      // Each shelf's underside carries a lamp strip (a rat looks up at them: unlit, they read as black slabs).
      for (const y of shelves) lit.push(coolerQuad(A.inside, id - 0.03, iw, [(inner.x0 + inner.x1) / 2 + 0.015, y - 0.0065, zc], '-y'));
      const rows: ReadonlyArray<{ y: number; kinds: readonly number[] }> = [
        { y: shelves[1] ?? 0.98, kinds: [0, 1, 2, 0, 1, 0, 2, 1] },
        { y: shelves[0] ?? 0.58, kinds: [3, 5, 0, 3, 5, 3, 0, 5] },
        { y: inner.y0, kinds: [4, 1, 4, 2, 4, 1, 4, 2] },
      ];
      rows.forEach((row, ri) => {
        row.kinds.forEach((k, i) => {
          const t = BOTTLES[k] ?? BOTTLES[0];
          if (!t) return;
          const z = inner.z0 + 0.06 + (i * (iw - 0.12)) / (row.kinds.length - 1);
          lit.push(bottleGeometry(t, [inner.x0 + 0.1 + ((i + ri) % 3) * 0.012, row.y + 0.001, z], (((i * 7 + ri * 3) % 5) - 2) * 0.12));
        });
      });
      // P7-322: the non-indexed copies are new geometries too; dispose both sets (32 leaked per sento load before).
      const litFlat = lit.map((g) => (g.index ? g.toNonIndexed() : g));
      const litGeo = mergeGeometries(litFlat, false);
      for (const g of new Set([...lit, ...litFlat])) g.dispose();
      if (!litGeo) throw new Error('sento cooler merge failed');
      const coolerTex = makeCoolerAtlas();
      disposers.push(() => coolerTex.dispose());
      coolerMat.map = coolerTex;
      coolerMat.emissiveMap = coolerTex;
      coolerMat.needsUpdate = true;
      const glass = mesh(litGeo, coolerMat, [0, 0, 0], { dynamic: true });
      glass.name = 'sento_cooler_glass';
      glass.userData['reflectCard'] = false;
    }
    // P4-025: two enamel shaded pendants over the room's middle (spots: the locker tops stay out of their cones).
    shaded(5.4, 2.6, CEIL.changing, 0.5, LIGHTS.changing, 'changing_w');
    shaded(8.4, 2.6, CEIL.changing, 0.5, LIGHTS.changing, 'changing_e');
    // P7-287: the warm wall lamp over the basket shelf (east end): its shade and bulb lit like the pendants', its light only a
    // bake fill (`SENTO_DRESS_FILLS`), so the gem and every stealth number stay as they were.
    {
      const [bx, by, bz] = WALL_LAMP.bulb;
      const shadeGeo = new THREE.CylinderGeometry(0.03, 0.12, 0.1, 18, 1, true);
      mesh(shadeGeo, shadeMat, [bx, by + 0.05, bz], { dynamic: true }).name = 'sento_shade_wall';
      const inner = mesh(shadeGeo.clone(), shadeInMat, [bx, by + 0.05, bz], { dynamic: true });
      inner.scale.set(0.985, 0.99, 0.985);
      inner.userData['reflectCard'] = false;
      const bulb = mesh(new THREE.SphereGeometry(0.035, 12, 8), globeMat, [bx, by, bz], { dynamic: true });
      bulb.name = 'sento_bulb_wall';
      bulb.userData['reflectCard'] = false;
    }
    // P7-287: the entrance's slipper rack and umbrella stand, the changing room's fan, towel basket and the lamp's bracket.
    dressSento({ b: pb, colliders });
  }

  await ctx.slice?.();

  // ---- The bath hall: the duckboard, the wash stations, the island, the bath, the mural, the drain channel.
  {
    const D = DUCKBOARD;
    for (let x = D.x0 + 0.02; x + 0.06 < D.x1; x += 0.09) pbox('f', 'wood', C.hinoki, [x, 0.005, D.z0 + 0.02], [x + 0.065, D.top, D.z1 - 0.02]);
    for (const z of [D.z0 + 0.06, D.z1 - 0.1]) pbox('f', 'wood', 0xa88a60, [D.x0, 0, z], [D.x1, 0.006, z + 0.04]);
    col([D.x0, 0, D.z0], [D.x1, D.top, D.z1], 'duckboard', 'wood');
  }
  /** One wash station on a wall at (x, z) facing `nx, nz`: taps, a mirror, a shower on its hook; a soap bar and a bottle on its shelf `shelf` m out. */
  const station = (x: number, z: number, nx: number, nz: number, shelf: number): void => {
    const shelfFace = 0;
    const tx = nx === 0 ? 1 : 0;
    const tz = nz === 0 ? 1 : 0;
    const at = (u: number, y: number, out: number): V3 => [x + tx * u + nx * out, y, z + tz * u + nz * out];
    const fx = (a: V3, b: V3): [V3, V3] => [[Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]];
    // Mirror (a silvered glass pane in a steel frame), taps (red, blue), the shower on its hook with its hose.
    const [m0, m1] = fx(at(-0.18, 0.95, shelfFace + 0.002), at(0.18, 1.42, shelfFace + 0.008));
    pbox('f', 'steel', 0x9aa0a6, m0, m1);
    const [g0, g1] = fx(at(-0.16, 0.97, shelfFace + 0.008), at(0.16, 1.4, shelfFace + 0.01));
    pbox('f', 'glass', 0x8aa0aa, g0, g1);
    for (const [u, c] of [[-0.08, 0xc82a20], [0.08, 0x2a5ac8]] as const) {
      pcyl('f', 'steel', 0xb0b4b8, at(u, 0.66, shelfFace), at(u, 0.66, shelfFace + 0.07), 0.012, 8);
      psph('f', 'plastic', c, at(u, 0.7, shelfFace + 0.07), 0.022, 8);
    }
    pcyl('f', 'steel', 0xb0b4b8, at(0, 0.62, shelfFace + 0.05), at(0, 0.56, shelfFace + 0.09), 0.01, 6);
    pcyl('f', 'steel', 0xc0c4c8, at(0.13, 1.5, shelfFace), at(0.13, 1.62, shelfFace + 0.05), 0.016, 8);
    pcyl('f', 'rubber', 0x2a2e32, at(0.13, 1.5, shelfFace + 0.02), at(0.1, 0.62, shelfFace + 0.05), 0.006, 5);
    // On the shelf: a soap bar and a shampoo bottle.
    const s = at(-0.12, 0.5, shelf * 0.6);
    pbox('f', 'plastic', 0xf0e8c8, [s[0] - 0.03, 0.5, s[2] - 0.03], [s[0] + 0.03, 0.52, s[2] + 0.03]);
    const b = at(0.2, 0.5, shelf * 0.45);
    pb.lathe('plastic', (Math.round(x * 3 + z * 7) % 3) ? 0x3a8a6a : 0xe8e0d0, [[0.001, 0], [0.025, 0], [0.026, 0.12], [0.012, 0.15], [0.01, 0.17]], { at: [b[0], 0.5, b[2]] }, 10);
  };
  {
    const S = WALL_STATIONS;
    // The tiled shelf along the west wall (a step at 0.5 m).
    tbox([S.x0, 0, HALL.z0 + 0.3], [S.x1, S.shelf, HALL.z1], wallTileMat, 'wall_shelf', 'tile', { wet: true });
    for (const z of S.zs) station(0, z, 1, 0, S.x1 - S.x0);
    // The island: back to back stations on its two long faces, a tiled shelf each side.
    const I = ISLAND;
    tbox([I.x0, 0, I.z0], [I.x1, I.h, I.z1], wallTileMat, 'island', 'tile', { cast: true, wet: true });
    tbox([I.x0, 0, I.z0 - I.out], [I.x1, I.shelf, I.z0], wallTileMat, 'island_shelf_s', 'tile', { wet: true });
    tbox([I.x0, 0, I.z1], [I.x1, I.shelf, I.z1 + I.out], wallTileMat, 'island_shelf_n', 'tile', { wet: true });
    pbox('f', 'paint', 0xd8dcd8, [I.x0 - 0.01, I.h, I.z0 - 0.01], [I.x1 + 0.01, I.h + 0.03, I.z1 + 0.01]);
    for (const x of I.xs) {
      station(x, I.z0, 0, -1, I.out);
      station(x, I.z1, 0, 1, I.out);
    }
  }
  {
    // The bath: its rims (tile, wet), the floor inside, the submerged seat step, the divider, the water, a brass spout.
    const B = BATH;
    const In = BATH_IN;
    const rim = (min: V3, max: V3, tag: string): void => tbox(min, max, wallTileMat, tag, 'tile', { wet: true });
    rim([B.x0, -0.45, B.z0], [B.x1, B.top, In.z0], 'bath_rim_s');
    rim([B.x0, -0.45, In.z0], [In.x0, B.top, B.z1], 'bath_rim_w');
    rim([In.x1, -0.45, In.z0], [B.x1, B.top, B.z1], 'bath_rim_e');
    rim([B.divider.x0, -0.45, In.z0], [B.divider.x1, B.top, B.z1], 'bath_divider');
    // White coping on the rims' tops (the small detail: the rounded edge tiles).
    for (const [x0, z0, x1, z1] of [[B.x0, B.z0, B.x1, In.z0], [B.x0, In.z0, In.x0, B.z1], [In.x1, In.z0, B.x1, B.z1], [B.divider.x0, In.z0, B.divider.x1, B.z1]] as const) pbox('f', 'plastic', SENTO_LOOK.coping, [x0 - 0.005, B.top - 0.01, z0 - 0.005], [x1 + 0.005, B.top + 0.002, z1 + 0.005]);
    tbox([In.x0, B.floor - 0.2, In.z0], [In.x1, B.floor, In.z1], floorTileMat, 'bath_floor', 'tile', { wet: true });
    for (const [x0, x1] of [[In.x0, B.divider.x0], [B.divider.x1, In.x1]] as const) tbox([x0, B.floor, In.z0], [x1, B.step.top, B.step.z1], wallTileMat, 'bath_step', 'tile', { wet: true });
    // The water (opaque at rat height; written depth so the bather's legs stay under it).
    const wm = mesh(tiledPlane(In.x1 - In.x0, In.z1 - In.z0, 1), waterMat, [(In.x0 + In.x1) / 2, B.water, (In.z0 + In.z1) / 2], { dynamic: true, rot: [-HALF_PI, 0, 0] });
    wm.name = 'sento_bath_water';
    // A brass spout on the wall over the west bath, its stream falling into the water.
    pcyl('bath', 'enamel', C.brass, [3.0, 0.78, In.z1], [3.0, 0.76, In.z1 - 0.16], 0.03, 10);
    pcyl('bath', 'glass', 0xd8e8ee, [3.0, B.water, In.z1 - 0.17], [3.0, 0.74, In.z1 - 0.17], 0.008, 6);
    // A thermometer on the divider (the small detail).
    pbox('f', 'plastic', 0xe8e4dc, [B.divider.x0 + 0.04, B.top + 0.002, 10.8], [B.divider.x1 - 0.04, B.top + 0.012, 11.0]);
    // P4-025: two reflector lamps over the bath's front (the rims and the aisle lit; the steam rises into their cones).
    shaded(4.0, 9.45, CEIL.bath, 0.9, LIGHTS.bath, 'bath_w', 0.24);
    shaded(7.0, 9.45, CEIL.bath, 0.9, LIGHTS.bath, 'bath_e', 0.24);
  }
  {
    // The Fuji mural over the bath (tile art, 2 m a repeat), a border of plain blue tiles.
    const M = MURAL;
    const mm = mesh(tiledPlane(M.x1 - M.x0, M.y1 - M.y0, tileForMaterial(muralMat)), muralMat, [(M.x0 + M.x1) / 2, (M.y0 + M.y1) / 2, M.z - 0.004], { rot: [0, Math.PI, 0] });
    mm.name = 'sento_fuji_mural';
    for (const y of [M.y0 - 0.06, M.y1]) pbox('f', 'plastic', 0x2a4a7a, [M.x0, y, M.z - 0.012], [M.x1, y + 0.06, M.z]);
    for (const x of [M.x0 - 0.06, M.x1]) pbox('f', 'plastic', 0x2a4a7a, [x, M.y0 - 0.06, M.z - 0.012], [x + 0.06, M.y1 + 0.06, M.z]);
  }
  {
    // The drain channel: its tiled floor at 25 degrees (the slide's collider is its top), a film of water on it, the grate.
    const a = new THREE.Vector3(CHANNEL.x0, 0, CHANNEL.z);
    const dir = new THREE.Vector3(Math.cos(CHANNEL_ANGLE), -Math.sin(CHANNEL_ANGLE), 0);
    const nrm = new THREE.Vector3(Math.sin(CHANNEL_ANGLE), Math.cos(CHANNEL_ANGLE), 0);
    const mid = a.clone().addScaledVector(dir, CHANNEL_LEN / 2);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -CHANNEL_ANGLE);
    const th = 0.08;
    const pc = mid.clone().addScaledVector(nrm, -th / 2);
    colliders.push({ shape: 'box', pos: [pc.x, pc.y, pc.z], half: [CHANNEL_LEN / 2 + 0.02, th / 2, CHANNEL.inner / 2 + 0.02], rot: [q.x, q.y, q.z, q.w], tag: 'drain_slide', surface: 'tile' });
    mesh(tiledBox(CHANNEL_LEN + 0.04, th, CHANNEL.inner + 0.04, 1), floorTileMat, [pc.x, pc.y, pc.z], { quat: q });
    const film = new THREE.PlaneGeometry(CHANNEL_LEN, 0.08);
    const fm = mesh(film, waterMat, [mid.x + nrm.x * 0.002, mid.y + nrm.y * 0.002, CHANNEL.z], { dynamic: true, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-HALF_PI, 0, -CHANNEL_ANGLE, 'ZYX')) });
    fm.name = 'sento_channel_water';
    // Side walls of the chute where it runs out into the sump (west of its foot), and the wedge under it.
    const xs = W_EAST.x1;
    const ys = -(xs - CHANNEL.x0) * Math.tan(CHANNEL_ANGLE);
    for (const z of [CH_Z0 - 0.04, CH_Z1]) {
      const wallTop = 0.12;
      colliders.push({ shape: 'convex', points: [xs, ys, z, xs, ys + wallTop, z, CHANNEL_X1, -CHANNEL.drop, z, CHANNEL_X1, -CHANNEL.drop + wallTop, z, xs, ys, z + 0.04, xs, ys + wallTop, z + 0.04, CHANNEL_X1, -CHANNEL.drop, z + 0.04, CHANNEL_X1, -CHANNEL.drop + wallTop, z + 0.04], tag: 'chute_wall', surface: 'concrete' });
    }
    colliders.push({ shape: 'convex', points: [xs, ys - 0.08, CH_Z0 - 0.04, xs, PIT.floor, CH_Z0 - 0.04, CHANNEL_X1, PIT.floor, CH_Z0 - 0.04, xs, ys - 0.08, CH_Z1 + 0.04, xs, PIT.floor, CH_Z1 + 0.04, CHANNEL_X1, PIT.floor, CH_Z1 + 0.04], tag: 'chute_wedge', surface: 'concrete' });
    // Draw the chute's walls and wedge (concrete) as one shape each side.
    const chute = new THREE.BufferGeometry();
    const len = CHANNEL_X1 - xs;
    const prism = (z0: number, z1: number, top: (x: number) => number, bottom: (x: number) => number): number[] => {
      const p: number[] = [];
      const A0: V3 = [xs, bottom(xs), z0];
      const A1: V3 = [xs, top(xs), z0];
      const B0: V3 = [CHANNEL_X1, bottom(CHANNEL_X1), z0];
      const B1: V3 = [CHANNEL_X1, top(CHANNEL_X1), z0];
      const zz = (v: V3): V3 => [v[0], v[1], z1];
      const quad = (a: V3, b: V3, c: V3, d: V3): void => {
        p.push(...a, ...b, ...c, ...a, ...c, ...d);
      };
      quad(A0, B0, B1, A1);
      quad(zz(A0), zz(A1), zz(B1), zz(B0));
      quad(A1, B1, zz(B1), zz(A1));
      quad(A0, A1, zz(A1), zz(A0));
      return p;
    };
    void len;
    const slope = (x: number): number => -(x - CHANNEL.x0) * Math.tan(CHANNEL_ANGLE);
    const pts = [
      ...prism(CH_Z0 - 0.04, CH_Z0, (x) => slope(x) + 0.12, () => PIT.floor),
      ...prism(CH_Z1, CH_Z1 + 0.04, (x) => slope(x) + 0.12, () => PIT.floor),
      ...prism(CH_Z0, CH_Z1, (x) => slope(x) - 0.08, () => PIT.floor),
    ];
    chute.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    chute.computeVertexNormals();
    chute.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pts.length / 3) * 2).map((_, i) => (i % 2 ? pts[Math.floor(i / 2) * 3 + 1] ?? 0 : pts[Math.floor(i / 2) * 3] ?? 0)), 2));
    const chuteMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x948e84, wet: false });
    chuteMat.side = THREE.DoubleSide;
    const cm = mesh(chute, chuteMat);
    cm.name = 'sento_chute';
    // The grate over the channel's last stretch before the wall (iron bars across it; the rat slides under).
    const G = GRATE;
    col([G.x0, -0.025, CH_Z0 - 0.02], [G.x1, 0, CH_Z1 + 0.02], 'drain_grate', 'metal');
    for (let x = G.x0 + 0.02; x < G.x1; x += 0.045) pbox('f', 'enamel', 0x2a2c2e, [x, -0.025, CH_Z0 - 0.02], [x + 0.012, 0, CH_Z1 + 0.02]);
    for (const z of [CH_Z0 - 0.02, CH_Z1 + 0.01]) pbox('f', 'enamel', 0x2a2c2e, [G.x0, -0.025, z], [G.x1, 0, z + 0.012]);
    // The channel's inner walls: old grey render, darker toward its bottom (2 mm inside the slot, over the slabs' tile faces).
    const chWallMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0x8a9294, wet: false });
    for (const z of [CH_Z0 + 0.001, CH_Z1 - 0.003]) tbox([CHANNEL.x0, -1.2, z], [W_EAST.x0, -0.004, z + 0.002], chWallMat, 'channel_wall', null);
    // The channel's edge tiles (a darker line) along the hall floor.
    for (const z of [CH_Z0 - 0.03, CH_Z1]) pbox('f', 'plastic', 0x4a6a80, [CHANNEL.x0, 0, z], [W_EAST.x0, 0.002, z + 0.03]);
  }
  // P4-025: the hall's reflector lamps over the west stations' aisle and the glass door's lane.
  shaded(2.6, 6.3, CEIL.bath, 1.1, LIGHTS.hallW, 'hall_w', 0.24);
  shaded(7.5, 6.1, CEIL.bath, 1.1, LIGHTS.hallDoor, 'hall_door', 0.24);

  await ctx.slice?.();

  // ---- The boiler room: the boiler, its flue, the firewood stair, the pipe in from the wall, the sump's outflow, a tank.
  {
    const B = BOILER;
    // P7-299: a riveted steel boiler, not a plank box: a firebrick plinth, a rounded steel shell in riveted plates (two
    // girth seams, two upright seams on the north face), a worn top plate (flat: route A walks it), the firebox's cast frame
    // with its door ajar and the coals against the glow, an ash door under it, a pressure gauge and a water glass on the
    // north face, valves and pipes, a safety valve and a manhole on the top's east end, the stack with its collar and damper.
    col([B.x0, 0, B.z0], [B.x1, B.top, B.z1], 'boiler', 'metal');
    const bcx = (B.x0 + B.x1) / 2;
    const bcz = (B.z0 + B.z1) / 2;
    const bw = B.x1 - B.x0;
    const bd = B.z1 - B.z0;
    const R = 0.16;
    const plinth = 0.14;
    const plateY = B.top - 0.07;
    pb.box('clay', 0xd8906a, [bw, plinth, bd], { at: [bcx, plinth / 2, bcz] });
    // Its mortar joints on the faces the room sees (two courses, joints staggered), 1 mm proud.
    const mortar = 0x9a9288;
    pbox('f', 'paint', mortar, [B.x0 - 0.001, 0.066, B.z0 + 0.02], [B.x0, 0.074, B.z1 + 0.001]);
    pbox('f', 'paint', mortar, [B.x1, 0.066, B.z0 + 0.02], [B.x1 + 0.001, 0.074, B.z1 + 0.001]);
    pbox('f', 'paint', mortar, [B.x0 - 0.001, 0.066, B.z1], [B.x1 + 0.001, 0.074, B.z1 + 0.001]);
    for (const [c, y0, y1] of [[0, 0, 0.066], [1, 0.074, plinth]] as const) {
      for (let x = B.x0 + 0.11 + c * 0.11; x < B.x1 - 0.04; x += 0.22) pbox('f', 'paint', mortar, [x - 0.004, y0, B.z1], [x + 0.004, y1, B.z1 + 0.001]);
      for (let z = B.z1 - 0.11 - c * 0.11; z > B.z0 + 0.04; z -= 0.22) {
        pbox('f', 'paint', mortar, [B.x0 - 0.001, y0, z - 0.004], [B.x0, y1, z + 0.004]);
        pbox('f', 'paint', mortar, [B.x1, y0, z - 0.004], [B.x1 + 0.001, y1, z + 0.004]);
      }
    }
    // The shell in the boiler iron art (plates and bolts), mapped by world position per face (the bevel has no UVs).
    const shellGeo = bevelBoxGeometry([bw, plateY - plinth, bd], { axis: 'y', r: R, seg: 4 });
    shellGeo.translate(bcx, (plinth + plateY) / 2, bcz);
    planarUv(shellGeo, tileForMaterial(boilerMat));
    mesh(shellGeo, boilerMat, [0, 0, 0], { cast: true }).name = 'sento_boiler_shell';
    pb.bevelBox('enamel', 0x58534c, [bw, B.top - plateY, bd], { axis: 'y', r: R, seg: 4 }, { at: [bcx, (plateY + B.top) / 2, bcz] });
    // Girth seams (lap straps 8 mm proud) at the plinth, low and high; the top plate's edge band.
    const seams = [plinth + 0.03, 0.78, 1.24] as const;
    for (const y of seams) pb.bevelBox('enamel', 0x3c3935, [bw + 0.016, 0.035, bd + 0.016], { axis: 'y', r: R + 0.008, seg: 4 }, { at: [bcx, y, bcz] });
    pb.bevelBox('enamel', 0x3c3935, [bw + 0.012, 0.022, bd + 0.012], { axis: 'y', r: R + 0.006, seg: 4 }, { at: [bcx, plateY + 0.004, bcz] });
    // Upright seams on the north face (the face the room sees past the firewood), and rivet heads along every seam on the
    // north, west and east faces (flat discs, a shade lighter so they catch the lamp).
    const upX = [12.86, 13.42] as const;
    for (const x of upX) pbox('f', 'enamel', 0x3c3935, [x - 0.016, plinth, B.z1], [x + 0.016, plateY, B.z1 + 0.008]);
    const rivet = 0x6a645c;
    const rivN = (x: number, y: number): void => pcyl('f', 'enamel', rivet, [x, y, B.z1 + 0.006], [x, y, B.z1 + 0.014], 0.0075, 6);
    const rivW = (z: number, y: number, x: number = B.x0): void => pcyl('f', 'enamel', rivet, [x - 0.006, y, z], [x - 0.014, y, z], 0.0075, 6);
    const rivE = (z: number, y: number): void => pcyl('f', 'enamel', rivet, [B.x1 + 0.006, y, z], [B.x1 + 0.014, y, z], 0.0075, 6);
    const fireZ0 = B.fire.z0 - 0.06;
    const fireZ1 = B.fire.z1 + 0.06;
    for (const y of [...seams.slice(1), plateY + 0.004]) {
      for (let x = B.x0 + R + 0.02; x < B.x1 - R - 0.01; x += 0.075) rivN(x, y);
      for (let z = B.z0 + R + 0.02; z < B.z1 - R - 0.01; z += 0.075) {
        rivE(z, y);
        rivW(z, y);
      }
    }
    for (const x of upX) for (let y = plinth + 0.1; y < plateY - 0.05; y += 0.09) rivN(x, y);
    // The firebox: a cast iron frame round the opening (on the west face), the glow set back in it, a grate bar and coals
    // against the glow; the door hangs open on its south hinges (its foot clears the floor: a rat passes under it).
    const fy0 = B.fire.y0;
    const fy1 = B.fire.y1;
    const fx = B.x0 - 0.03;
    pbox('f', 'enamel', 0x26241f, [fx, fy0 - 0.045, fireZ0], [B.x0, fy0, fireZ1]);
    pbox('f', 'enamel', 0x26241f, [fx, fy1, fireZ0], [B.x0, fy1 + 0.05, fireZ1]);
    pbox('f', 'enamel', 0x26241f, [fx, fy0, fireZ0], [B.x0, fy1, B.fire.z0]);
    pbox('f', 'enamel', 0x26241f, [fx, fy0, B.fire.z1], [B.x0, fy1, fireZ1]);
    for (const [y, z] of [[fy0 - 0.022, fireZ0 + 0.02], [fy0 - 0.022, fireZ1 - 0.02], [fy1 + 0.025, fireZ0 + 0.02], [fy1 + 0.025, fireZ1 - 0.02]] as const) rivW(z, y, fx);
    const glow = mesh(new THREE.PlaneGeometry(B.fire.z1 - B.fire.z0, fy1 - fy0), fireMat, [B.x0 - 0.008, (fy0 + fy1) / 2, (B.fire.z0 + B.fire.z1) / 2], { dynamic: true, rot: [0, -HALF_PI, 0] });
    glow.name = 'sento_firebox';
    glow.userData['reflectCard'] = false;
    pbox('f', 'enamel', 0x1a1816, [B.x0 - 0.02, fy0 + 0.04, B.fire.z0], [B.x0 - 0.012, fy0 + 0.052, B.fire.z1]);
    for (const [z, r, s] of [[0.55, 0.03, 0x1c1612], [0.63, 0.024, 0x2a1a10], [0.7, 0.032, 0x1a1410], [0.79, 0.026, 0x241812], [0.87, 0.03, 0x1c1612], [0.95, 0.022, 0x2a1a10]] as const) psph('f', 'paint', s, [B.x0 - 0.016, fy0 + 0.035, z], r, 6, [0.5, 0.8, 1]);
    // P7-299: the fire seen through upright fire bars and a second, higher layer of half burnt wood (the open glow alone
    // was one flat blown out square at the rat's eye).
    for (const [z, y, r] of [[0.6, 0.075, 0.026], [0.74, 0.08, 0.03], [0.9, 0.07, 0.024], [0.67, 0.115, 0.02], [0.83, 0.12, 0.022]] as const) psph('f', 'paint', 0x2a1a12, [B.x0 - 0.014, fy0 + y, z], r, 6, [0.45, 0.7, 1.2]);
    for (let z = B.fire.z0 + 0.07; z < B.fire.z1 - 0.03; z += 0.075) pbox('f', 'enamel', 0x1a1816, [B.x0 - 0.022, fy0, z - 0.006], [B.x0 - 0.012, fy1, z + 0.006]);
    // The door: swung wide open (about 115 degrees) on two hinges at the frame's south edge, back toward the wall, so the
    // fire's light (0.35 m out from the opening, no shadows) does not burn its face; a cross rib, an air slide, a latch bar.
    const doorW = fireZ1 - fireZ0 - 0.02;
    const doorH = fy1 - fy0 + 0.08;
    const hingeZ = fireZ0 + 0.005;
    pb.group({ at: [fx - 0.004, (fy0 + fy1) / 2, hingeZ], rot: [0, -2.0, 0] }, () => {
      pb.box('enamel', 0x2c2a27, [0.022, doorH, doorW], { at: [-0.011, 0, doorW / 2] });
      // Its inner face: a sooty lining plate inside a rim (the fire lights this face; bare, it read as a flat orange card).
      pb.box('paint', 0x16120f, [0.004, doorH - 0.07, doorW - 0.07], { at: [0.002, 0, doorW / 2] });
      for (const dy of [-0.08, 0.08]) pb.box('paint', 0x0e0c0a, [0.006, 0.012, doorW - 0.12], { at: [0.004, dy, doorW / 2] });
      pb.box('enamel', 0x3a3631, [0.01, 0.035, doorW - 0.06], { at: [-0.027, 0, doorW / 2] });
      pb.box('enamel', 0x3a3631, [0.01, doorH - 0.06, 0.035], { at: [-0.027, 0, doorW / 2] });
      for (const dz of [-0.06, -0.02, 0.02, 0.06]) pb.box('paint', 0x120e0c, [0.004, 0.012, 0.024], { at: [-0.034, doorH / 2 - 0.06, doorW / 2 + dz] });
      pb.box('steel', 0x9a9690, [0.012, 0.022, 0.16], { at: [-0.04, -0.02, doorW - 0.1] });
      pb.box('paint', 0x5a3a24, [0.026, 0.026, 0.06], { at: [-0.05, -0.02, doorW - 0.05] });
    });
    for (const y of [fy0 + 0.06, fy1 - 0.06]) pcyl('f', 'steel', 0x8a8680, [fx - 0.012, y - 0.04, hingeZ], [fx - 0.012, y + 0.04, hingeZ], 0.01, 8);
    // The ash door under the firebox (shut): a low plate with a sliding air damper.
    pbox('f', 'enamel', 0x2c2a27, [B.x0 - 0.02, 0.025, B.fire.z0 + 0.04], [B.x0, fy0 - 0.06, B.fire.z1 - 0.04]);
    for (const dz of [0.08, 0.16, 0.24, 0.32]) pbox('f', 'paint', 0x120e0c, [B.x0 - 0.024, 0.06, B.fire.z0 + 0.04 + dz], [B.x0 - 0.02, 0.09, B.fire.z0 + 0.055 + dz]);
    // The pressure gauge on a siphon pipe and the water gauge glass with its two cocks, on the north face east of the
    // firewood (seen over and past it); a feed valve wheel below them.
    const gx = 13.62;
    pcyl('f', 'steel', 0x8a8680, [gx, 1.18, B.z1], [gx, 1.18, B.z1 + 0.05], 0.009, 8);
    pb.torus('steel', 0x8a8680, 0.022, 0.006, { at: [gx, 1.22, B.z1 + 0.05], rot: [0, HALF_PI, 0] }, 5, 12);
    pcyl('f', 'enamel', 0xb89040, [gx, 1.36, B.z1 + 0.04], [gx, 1.36, B.z1 + 0.075], 0.068, 18);
    pcyl('f', 'plastic', 0xf0ece0, [gx, 1.36, B.z1 + 0.075], [gx, 1.36, B.z1 + 0.078], 0.058, 18);
    pbox('f', 'paint', 0x2a2a2a, [gx - 0.002, 1.36, B.z1 + 0.078], [gx + 0.002, 1.405, B.z1 + 0.081], [0, 0, -0.7]);
    pbox('f', 'paint', 0xa82418, [gx + 0.02, 1.38, B.z1 + 0.078], [gx + 0.034, 1.384, B.z1 + 0.08], [0, 0, 0.6]);
    pcyl('f', 'steel', 0x8a8680, [gx, 1.24, B.z1 + 0.05], [gx, 1.3, B.z1 + 0.05], 0.008, 8);
    const wx = 13.5;
    for (const y of [0.88, 1.16]) {
      pcyl('f', 'steel', 0x8a8680, [wx, y, B.z1], [wx, y, B.z1 + 0.05], 0.012, 8);
      pbox('f', 'paint', 0xa82418, [wx - 0.035, y - 0.006, B.z1 + 0.045], [wx + 0.035, y + 0.006, B.z1 + 0.06]);
    }
    pcyl('f', 'glass', 0x9ab0b0, [wx, 0.9, B.z1 + 0.05], [wx, 1.14, B.z1 + 0.05], 0.011, 8);
    pcyl('f', 'paint', 0x2a3436, [wx, 0.9, B.z1 + 0.05], [wx, 1.02, B.z1 + 0.05], 0.008, 8);
    for (const x of [wx - 0.022, wx + 0.022]) pcyl('f', 'steel', 0x8a8680, [x, 0.9, B.z1 + 0.05], [x, 1.14, B.z1 + 0.05], 0.003, 4);
    pcyl('f', 'pipe', 0x8a7a6a, [13.7, 0.42, B.z1], [13.7, 0.42, B.z1 + 0.07], 0.022, 10);
    pb.torus('enamel', 0x8a1a10, 0.05, 0.007, { at: [13.7, 0.42, B.z1 + 0.08] }, 5, 16);
    pbox('f', 'enamel', 0x8a1a10, [13.698, 0.38, B.z1 + 0.075], [13.702, 0.46, B.z1 + 0.08]);
    // A feed pipe out of the east face up the wall corner and a drain cock low on the east face.
    pcyl('f', 'pipe', 0x7a6a5a, [B.x1, 1.1, 0.9], [14.9, 1.1, 0.9], 0.03, 12);
    pcyl('f', 'pipe', 0x7a6a5a, [14.9, 1.1, 0.9], [14.9, CEIL.boiler, 0.9], 0.03, 12);
    pcyl('f', 'enamel', 0x5a4a3a, [B.x1 + 0.01, 1.1, 0.9], [B.x1 + 0.04, 1.1, 0.9], 0.042, 12);
    pcyl('f', 'pipe', 0x7a6a5a, [B.x1, 0.3, 0.6], [B.x1 + 0.09, 0.3, 0.6], 0.016, 8);
    pb.torus('enamel', 0x8a1a10, 0.03, 0.005, { at: [B.x1 + 0.09, 0.3, 0.6], rot: [0, HALF_PI, 0] }, 5, 12);
    // On the top's east end (off route A's line): the safety valve with its weighted lever, a bolted manhole cover.
    const sv = { x: 13.55, z: 1.15 } as const;
    pcyl('f', 'enamel', 0x2c2a27, [sv.x, B.top, sv.z], [sv.x, B.top + 0.03, sv.z], 0.05, 12);
    pcyl('f', 'steel', 0x8a8680, [sv.x, B.top + 0.03, sv.z], [sv.x, B.top + 0.14, sv.z], 0.022, 10);
    pcyl('f', 'steel', 0x8a8680, [sv.x, B.top + 0.15, sv.z], [sv.x - 0.24, B.top + 0.12, sv.z], 0.006, 6);
    psph('f', 'enamel', 0x3a3631, [sv.x - 0.24, B.top + 0.12, sv.z], 0.026, 8);
    cylCol([sv.x, B.top, sv.z], [sv.x, B.top + 0.16, sv.z], 0.05, 'boiler_valve', 'metal');
    pcyl('f', 'enamel', 0x3c3935, [13.4, B.top, 0.75], [13.4, B.top + 0.005, 0.75], 0.17, 18);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      pcyl('f', 'enamel', rivet, [13.4 + Math.cos(a) * 0.145, B.top + 0.005, 0.75 + Math.sin(a) * 0.145], [13.4 + Math.cos(a) * 0.145, B.top + 0.014, 0.75 + Math.sin(a) * 0.145], 0.009, 6);
    }
    // The stack up to the ceiling: a collar on the top plate, a damper handle, riveted bands.
    const F = B.flue;
    pcyl('f', 'enamel', 0x2a2826, [F.x, B.top, F.z], [F.x, CEIL.boiler, F.z], F.r, 16);
    pcyl('f', 'enamel', 0x3c3935, [F.x, B.top, F.z], [F.x, B.top + 0.06, F.z], F.r + 0.03, 16);
    for (let y = B.top + 0.3; y < CEIL.boiler; y += 0.4) pcyl('f', 'enamel', 0x1e1c1a, [F.x, y, F.z], [F.x, y + 0.03, F.z], F.r + 0.008, 16);
    pcyl('f', 'steel', 0x8a8680, [F.x - F.r, B.top + 0.42, F.z], [F.x - F.r - 0.1, B.top + 0.42, F.z], 0.006, 6);
    pbox('f', 'paint', 0x5a3a24, [F.x - F.r - 0.14, B.top + 0.41, F.z - 0.012], [F.x - F.r - 0.09, B.top + 0.43, F.z + 0.012]);
    cylCol([F.x, B.top, F.z], [F.x, CEIL.boiler, F.z], F.r, 'flue', 'metal');
    lamp(12.6, 5.6, CEIL.boiler, 0.5, LIGHTS.boiler, 'boiler');
    // A caged bulb on the wall over the sump (its steps and the outflow).
    pbox('f', 'enamel', 0x3a3a3a, [13.15, 2.05, ROOM.z1 - 0.12], [13.35, 2.1, ROOM.z1]);
    const cage = mesh(new THREE.SphereGeometry(0.06, 12, 8), globeMat, [13.25, 1.98, ROOM.z1 - 0.1], { dynamic: true });
    cage.name = 'sento_globe_sump';
    cage.userData['reflectCard'] = false;
    for (let k = 0; k < 4; k++) pbox('f', 'enamel', 0x2a2a2a, [13.25 - 0.003, 1.92, ROOM.z1 - 0.1 - 0.065 + k * 0.04], [13.25 + 0.003, 2.05, ROOM.z1 - 0.1 - 0.06 + k * 0.04]);
    point([13.0, 1.6, ROOM.z1 - 0.45], LIGHTS.sump, 'sento_light_sump');
    point([B.x0 - 0.35, 0.45, (B.fire.z0 + B.fire.z1) / 2], LIGHTS.fire, 'sento_fire_light');
  }
  {
    // The firewood stacked as a stair (P7-299: split logs, not plank boxes): each block's collider is unchanged; in it lie
    // rows of split logs along z (round billets and wedge splits, bark brown, their cut ends pale on the north face), the
    // top row's tops on the block's top (route A lands on them), a dark core behind the gaps.
    const Wd = WOOD_STACK;
    // An integer hash, not fract(sin(n) * 43758): Math.sin differs in its last bits between Node and Chrome, and that
    // amplified noise moved log vertices, so the Node build's bake layout hash missed the browser's (a stale bake).
    const hash = (n: number): number => {
      let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
      x ^= x >>> 13;
      x = Math.imul(x, 0xc2b2ae35);
      x ^= x >>> 16;
      return (x >>> 0) / 4294967296;
    };
    // Bark on the old wood art (grain along each log; the art is dark, so the tints are pale).
    const bark = [0xc8a07a, 0xb08a66, 0xd4ac84, 0xa88262] as const;
    const cut = [0xa88a62, 0x987a56, 0xb4966e, 0x8a7050] as const;
    const pitch = 0.1;
    /** How far a log's section reaches above (up) and below (down) its axis, for `seg` sides turned by `spin`, in radii. */
    const reach = (seg: number, spin: number): { up: number; down: number } => {
      let up = -1;
      let down = -1;
      for (let i = 0; i < seg; i++) {
        // Cylinder points (r sin a, y, r cos a) turned about y by spin, then about x by 90 degrees: world y = -r cos(a + spin).
        const c = Math.cos((i / seg) * Math.PI * 2 + spin);
        up = Math.max(up, -c);
        down = Math.max(down, c);
      }
      return { up, down };
    };
    for (let k = 0; k < Wd.tops.length; k++) {
      const [z0, z1] = woodZ(k);
      const top = Wd.tops[k] as number;
      // The next block north hides this block's north face below its own top.
      const hiddenBelow = (Wd.tops[k + 1] as number | undefined) ?? 0;
      col([Wd.x0, 0, z0], [Wd.x1, top, z1], 'firewood', 'wood');
      pbox('f', 'paint', 0x3a2a1c, [Wd.x0 + 0.03, 0, z0 + 0.01], [Wd.x1 - 0.03, top - 0.04, z1 - 0.025]);
      const rows = Math.max(1, Math.round(top / (pitch * 0.9)));
      for (let row = 0; row < rows; row++) {
        const yc = rows === 1 ? top / 2 : top - 0.045 - ((top - 0.09) * row) / (rows - 1);
        const shift = row % 2 ? pitch / 2 : 0;
        const xs: number[] = [];
        for (let x = Wd.x0 + pitch / 2 + shift; x < Wd.x1 - pitch * 0.3; x += pitch) xs.push(x);
        for (const [ix, x] of xs.entries()) {
          const outer = ix === 0 || ix === xs.length - 1;
          const shown = row === 0 || yc + 0.03 > hiddenBelow;
          if (!outer && !shown) continue;
          const n = k * 1000 + row * 37 + Math.round(x * 100);
          const h = hash(n);
          const h2 = hash(n * 7 + 3);
          const wedge = h < 0.25;
          const seg = wedge ? 3 : 7;
          const r = (wedge ? 0.05 : 0.043) + h2 * 0.008;
          const spin = h * Math.PI * 2;
          const ext = reach(seg, spin);
          const lx = Math.min(Wd.x1 - r, Math.max(Wd.x0 + r, x + (h2 - 0.5) * 0.012));
          // The top row's tops on the block's top, the bottom row on the floor.
          const ly = row === 0 ? top - r * ext.up : row === rows - 1 ? r * ext.down : yc + (h - 0.5) * 0.01;
          const za = z0 + 0.012 + h2 * 0.02;
          const zb = z1 - 0.004 - h * 0.008;
          pb.cyl('wood', bark[Math.floor(h2 * 4) % 4] as number, r, r, zb - za, { at: [lx, ly, (za + zb) / 2], rot: [HALF_PI, spin, 0] }, seg);
          if (shown) pb.cyl('paint', cut[Math.floor(h * 4) % 4] as number, r * 0.86, r * 0.86, 0.004, { at: [lx, ly, zb + 0.0015], rot: [HALF_PI, spin, 0] }, seg);
        }
      }
    }
    // A chopping block and a hatchet by the stack; a coal shovel against the wall.
    pcyl('f', 'wood', 0x6a4a30, [14.0, 0, 3.0], [14.0, 0.4, 3.0], 0.18, 14);
    col([13.82, 0, 2.82], [14.18, 0.4, 3.18], 'chopping_block', 'wood');
    pbox('f', 'enamel', 0x5a5c60, [13.98, 0.4, 2.9], [14.02, 0.48, 3.02], [0, 0, -0.3]);
    pcyl('f', 'wood', 0x8a6a48, [14.0, 0.44, 2.96], [14.25, 0.62, 2.96], 0.012, 6);
    pcyl('f', 'wood', 0x7a5a38, [14.9, 0, 4.4], [14.98, 1.05, 4.4], 0.014, 6);
    pbox('f', 'enamel', 0x3a3c40, [14.88, 0.0, 4.3], [14.96, 0.04, 4.5], [0, 0, 0.1]);
  }
  {
    // The hot water pipe: up the south wall in the corner past the lockers, out along the wall at the lockers' top, through
    // the east wall's hole, over the boiler's top (it lies on it) and down into it; brackets to the wall every metre.
    const yc = PIPE_Y;
    pcyl('f', 'pipe', 0x8a7a6a, [PIPE.riserX, 0, PIPE.riserZ], [PIPE.riserX, yc - 0.04, PIPE.riserZ], PIPE.r, 12);
    pb.tube('pipe', 0x8a7a6a, [[PIPE.riserX, yc - 0.06, PIPE.riserZ], [PIPE.riserX, yc - 0.005, PIPE.riserZ + 0.03], [PIPE.riserX + 0.005, yc, PIPE.z - 0.05], [PIPE.x0 + 0.06, yc, PIPE.z]], PIPE.r, undefined, 12, 12);
    pcyl('f', 'pipe', 0x8a7a6a, [PIPE.x0 + 0.06, yc, PIPE.z], [PIPE.x1, yc, PIPE.z], PIPE.r, 12);
    pb.tube('pipe', 0x8a7a6a, [[PIPE.x1 - 0.01, yc, PIPE.z], [PIPE.x1 + 0.03, yc - 0.008, PIPE.z], [PIPE.x1 + 0.05, BOILER.top + 0.004, PIPE.z]], PIPE.r, undefined, 12, 8);
    pcyl('f', 'enamel', 0x5a4a3a, [PIPE.x1 + 0.05, BOILER.top, PIPE.z], [PIPE.x1 + 0.05, BOILER.top + 0.012, PIPE.z], PIPE.r + 0.02, 12);
    // Its joints (flanges) and brackets; a valve on the boiler room side.
    for (let x = PIPE.x0 + 0.6; x < PIPE.x1 - 0.2; x += 1.0) {
      pcyl('f', 'enamel', 0x5a4a3a, [x, yc, PIPE.z], [x + 0.03, yc, PIPE.z], PIPE.r + 0.008, 12);
      if (x < W_EAST.x0 - 0.2 || x > W_EAST.x1 + 0.2) pbox('f', 'enamel', 0x3a3a3a, [x - 0.015, yc - PIPE.r - 0.012, 0], [x + 0.015, yc - PIPE.r, PIPE.z]);
    }
    // A valve on the riser (its wheel facing the room).
    pcyl('f', 'enamel', 0x5a4a3a, [PIPE.riserX, 1.0, PIPE.riserZ], [PIPE.riserX, 1.0, PIPE.riserZ + 0.08], 0.008, 6);
    pb.torus('enamel', 0x8a1a10, 0.045, 0.007, { at: [PIPE.riserX, 1.0, PIPE.riserZ + 0.085] }, 5, 14);
    for (const line of SENTO_BALANCE) {
      const pts = line.points as Vec3Tuple[];
      for (let i = 0; i + 1 < pts.length; i++) cylCol(pts[i] as V3, pts[i + 1] as V3, line.radius, line.id, line.surface);
    }
    // Other pipes up the boiler room walls (draw only, out of the way).
    pcyl('f', 'pipe', 0x7a6a5a, [14.95, 0, 6.5], [14.95, CEIL.boiler, 6.5], 0.045, 12);
    pcyl('f', 'pipe', 0x7a6a5a, [14.95, 2.6, 6.5], [11.2, 2.6, 6.5], 0.045, 12);
  }
  {
    // A hot water tank on legs (enamel green), a crate of scrap lumber, a mop bucket.
    pcyl('f', 'enamel', 0x3a5a4a, [14.4, 0.3, 5.6], [14.4, 2.3, 5.6], 0.45, 20);
    for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]] as const) pcyl('f', 'enamel', 0x2a2a2a, [14.4 + dx, 0, 5.6 + dz], [14.4 + dx, 0.32, 5.6 + dz], 0.025, 6);
    cylCol([14.4, 0, 5.6], [14.4, 2.3, 5.6], 0.45, 'tank', 'metal');
    // The sump's outflow pipe: a concrete ring in the pit's east wall, an iron grate over it, the dark pipe behind.
    const O = OUTFLOW;
    pcyl('pit', 'oily', 0x7a766e, [O.x - 0.03, O.y, O.z], [O.x + 0.02, O.y, O.z], O.r + 0.06, 20);
    pcyl('pit', 'paint', 0x34342e, [O.x + 0.02, O.y, O.z], [O.x + 0.5, O.y - 0.05, O.z], O.r, 18);
    for (let k = -3; k <= 3; k++) pbox('pit', 'enamel', 0x2a2422, [O.x - 0.04, O.y - O.r, O.z + k * 0.055 - 0.006], [O.x - 0.028, O.y + O.r, O.z + k * 0.055 + 0.006]);
    pbox('pit', 'enamel', 0x2a2422, [O.x - 0.04, O.y - 0.006, O.z - O.r], [O.x - 0.028, O.y + 0.006, O.z + O.r]);
    // A trickle of water across the sump floor from the chute to the outflow (the small detail).
    pbox('pit', 'glass', 0x283436, [CHANNEL_X1, PIT.floor, O.z - 0.03], [O.x, PIT.floor + 0.0015, O.z + 0.03]);
  }

  // ---- Small things (the small detail rule): coins, a hair band, a bottle cap, a receipt on the changing room floor; stools
  // and buckets at the wash stations; route B's stool and bucket stack by the bath.
  const place: Placement[] = [];
  for (const z of WALL_STATIONS.zs) place.push({ id: 'stool_bath', pos: [0.8, 0, z], yaw: HALF_PI });
  for (const x of ISLAND.xs) {
    place.push({ id: 'stool_bath', pos: [x, 0, ISLAND.z0 - ISLAND.out - 0.35], yaw: Math.sin(x * 3) * 0.2 });
    place.push({ id: 'stool_bath', pos: [x, 0, ISLAND.z1 + ISLAND.out + 0.35], yaw: Math.PI + Math.sin(x * 5) * 0.2 });
  }
  place.push({ id: 'stool_bath', pos: [ROUTE_B_STOOL.x, 0, ROUTE_B_STOOL.z], yaw: 0 });
  place.push({ id: 'bucket', pos: [14.6, 0, 9.0], yaw: 0.5 });
  place.push({ id: 'crate_wood', pos: [14.4, 0, 7.6], yaw: 0.2 });
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  sm('coin', 6.55, 0, 0.78, 0.4);
  sm('coin', 3.9, 0, 3.0, 1.1);
  sm('coin', 10.3, 0, 3.6, 2.0);
  sm('coin_stack', BANDAI.x0 + 0.3, BANDAI.h + 0.05, BANDAI.z0 + 0.22, 0.3);
  sm('rubber_band', 5.4, 0, 2.2, 0.7, 0x2a2a2a);
  sm('rubber_band', 8.2, 0, 0.95, 1.9, 0xc83a5a);
  sm('bottle_cap', 10.2, 0, 4.0, 0.2, 0xe8e4dc);
  sm('bottle_cap', 9.9, 0, 3.4, 1.4, 0xe8e4dc);
  sm('paper_scrap', 4.6, 0, 1.6, 0.9);
  sm('paper_scrap', 1.7, 0, 3.6, 2.2);
  sm('cigarette_butt', 1.2, 0, 0.4, 1.0);
  sm('coin', 12.9, 0, 3.8, 0.2);
  sm('bottle_cap', 13.2, PIT.floor, 10.2, 0.6);
  sm('pull_tab', 12.4, PIT.floor, 11.1, 1.2);
  sm('coin', 2.6, 0, 6.3, 0.9);
  // The bath hall: hair ties, shampoo caps, a coin dropped from a pocket, a cap by the drain.
  sm('rubber_band', 8.0, 0, 8.3, 0.3, 0x3a5ac8);
  sm('rubber_band', 6.4, BATH.top, 9.85, 1.2, 0x1a1a1a);
  sm('rubber_band', 4.4, BATH.top, 9.8, 0.4, 0xc83a5a);
  sm('bottle_cap', 9.0, 0, 9.1, 0.5, 0xe8e4dc);
  sm('bottle_cap', 9.55, 0, 11.0, 2.2, 0x3a8a6a);
  sm('rubber_band', 9.9, 0, 11.7, 0.9, 0xc83a5a);
  sm('coin', 10.3, 0, 9.6, 1.7);
  sm('bottle_cap', 4.1, 0, 8.4, 0.8, 0xe8e4dc);
  // P4-025 more small things: a coin and a hair tie under the bench, a cap by the cooler's foot, a coin by the sump's steps.
  sm('coin', 5.9, 0, 2.62, 2.4);
  sm('rubber_band', 6.3, 0, 3.15, 0.2, 0x8a3a6a);
  sm('bottle_cap', 10.3, 0, 4.42, 1.0, 0xc8a030);
  sm('coin', 12.3, 0, 8.05, 0.7);
  // P4-025 reacting clutter (P2B-029): the coins, caps, hair ties, scraps and butts lying on the floors move when the rat
  // brushes them; the ones on the bandai, the bath's rims and the sump stay put.
  const onFloor = (pl: Placement): boolean => Math.abs(pl.pos[1]) < 1e-6;
  const loose = splitClutter(smalls.filter(onFloor));
  const clutterSet = new ClutterSet(propKit, loose.reactive, { seed: ID });
  for (const g of clutterSet.groups.values()) root.add(g);
  disposers.push(() => clutterSet.dispose());
  const batch = new PropBatch(propKit, { origin: [-1, -1], cell: 40 });
  batch.placeAll([...place, ...smalls.filter((pl) => !onFloor(pl)), ...loose.rest]);
  const batched = batch.build();
  root.add(batched.group);
  disposers.push(() => batched.dispose());
  colliders.push(...batched.colliders);
  // Wash buckets (yellow plastic): one on each island stool, upside down; route B's bucket stack (nested, upside down,
  // a folded towel on top: its top is the towel).
  {
    const bucket = (x: number, y: number, z: number, up: boolean): void => {
      const h = 0.17;
      pcyl('f', 'plastic', C.yellow, [x, y, z], [x, y + h, z], up ? 0.11 : 0.13, 18, up ? 0.13 : 0.11);
      pb.torus('plastic', 0xc8a030, up ? 0.13 : 0.11, 0.006, { at: [x, y + (up ? h : 0.004), z], rot: [HALF_PI, 0, 0] }, 5, 20);
    };
    for (const x of ISLAND.xs) bucket(x, 0.2, ISLAND.z0 - ISLAND.out - 0.35, false);
    for (const z of [5.9, 7.7, 10.4]) bucket(0.22, WALL_STATIONS.shelf, z, false);
    const K = BUCKET_STACK;
    const step = (K.top - 0.04 - 0.17) / (K.n - 1);
    for (let i = 0; i < K.n; i++) {
      const y = i * step;
      pcyl('f', 'plastic', i % 3 === 1 ? 0xb48c28 : C.yellow, [K.x, y, K.z], [K.x, y + 0.17, K.z], 0.11, 18, 0.13);
      pb.torus('plastic', 0xb8901e, 0.13, 0.005, { at: [K.x, y + 0.004, K.z], rot: [HALF_PI, 0, 0] }, 5, 20);
    }
    pbox('f', 'cloth', 0xe8e0d0, [K.x - 0.1, K.top - 0.04, K.z - 0.1], [K.x + 0.1, K.top, K.z + 0.1]);
    pbox('f', 'cloth', 0x6a8ab0, [K.x - 0.1, K.top - 0.025, K.z - 0.102], [K.x + 0.1, K.top - 0.015, K.z - 0.1]);
    colliders.push({ shape: 'cylinder', pos: [K.x, (K.top - 0.04) / 2, K.z], halfHeight: (K.top - 0.04) / 2, radius: K.r, tag: 'bucket_stack', surface: 'tile' });
    col([K.x - 0.1, K.top - 0.04, K.z - 0.1], [K.x + 0.1, K.top, K.z + 0.1], 'bucket_stack_towel', 'cloth');
    // A second stack by the island's west end and a few loose buckets (draw: they stand where nobody walks).
    for (let i = 0; i < 6; i++) pcyl('f', 'plastic', C.yellow, [ISLAND.x0 - 0.25, i * 0.03, ISLAND.z1 + 0.5], [ISLAND.x0 - 0.25, i * 0.03 + 0.17, ISLAND.z1 + 0.5], 0.11, 18, 0.13);
    colliders.push({ shape: 'cylinder', pos: [ISLAND.x0 - 0.25, 0.17, ISLAND.z1 + 0.5], halfHeight: 0.17, radius: 0.13, tag: 'bucket_stack', surface: 'tile' });
  }
  // Decals: wet bare footprints and soap suds on the tiles, steam drips down the tile walls, drips under the boiler's pipe.
  const decals = new DecalBatch(40, [-1, -1]);
  const dg = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y + 0.002, z], yaw, scale, orient: 'ground' });
  const dw = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall' });
  decals.addAll([
    dg('decal_wet_footprints_bare', 7.0, 0, 6.1, 0.1, 1),
    dg('decal_wet_footprints_bare', 6.0, 0, 8.6, 1.5, 1),
    dg('decal_wet_footprints_bare', 3.2, 0, 9.2, -1.4, 0.9),
    dg('decal_soap_suds', 0.75, 0, 7.7, 0.6, 1),
    dg('decal_soap_suds', 4.7, 0, 6.5, 2.0, 0.9),
    dg('decal_wet_tile_sheen', 5.4, 0, 9.3, 0.0, 1.6),
    dg('decal_wet_tile_sheen', 9.5, 0, 9.9, 1.0, 1.2),
    dg('decal_wet_footprints_bare', 7.1, 0, 4.7, 0.0, 0.8),
    dw('decal_steam_drips', 0.004, 1.2, 6.4, HALF_PI, 1),
    dw('decal_steam_drips', 3.4, 1.3, HALL.z1 - 0.004, Math.PI, 1),
    dw('decal_boiler_steam_drips', 12.0, 1.4, 0.004, 0, 1),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- The delicate page (slow gnaw, M26): it lies half out of Mori's notebook. Whole: it comes free and lies loose by
  // the door; torn: two ragged halves; taken (M26: in the rat's mouth): none. P4-030: the page is a canvas (`pageArt.ts`:
  // ruled lines, the evidence room sketched, a circled S) on which the mission writes the evidence room code (staging
  // `{ page: { code } }`); the torn halves each keep two of its digits.
  const pageLooks = (() => {
    const paper = kit.surface({ color: 0xe4dac0, roughness: 0.95, emissive: 0x2a2416, emissiveIntensity: 0.5 });
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let tex: THREE.CanvasTexture | null = null;
    if (canvas) {
      canvas.width = PAGE_PX;
      canvas.height = PAGE_PY;
      const g2 = canvas.getContext('2d');
      if (g2) drawMoriPage(g2, null);
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = texAnisotropy();
      disposers.push(() => tex?.dispose());
    }
    // The written face: the canvas, a little self lit (the box is dark: the pencil must read from the door).
    const face = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, ...(tex ? { map: tex, emissiveMap: tex } : {}), emissive: 0x3a342a, emissiveIntensity: 1 });
    disposers.push(() => face.dispose());
    /** A sheet `w` by `l` (its long side along local z, the canvas top at -z) showing the canvas window u0..u1, v0..v1. */
    const sheet = (w: number, l: number, u0 = 0, u1 = 1, v0 = 0, v1 = 1): THREE.Group => {
      const g = new THREE.Group();
      const s = new THREE.BoxGeometry(w, 0.0012, l);
      geosOwn.push(s);
      const m = new THREE.Mesh(s, paper);
      m.castShadow = shadowsOn;
      m.receiveShadow = true;
      g.add(m);
      const top = new THREE.PlaneGeometry(w, l);
      top.rotateX(-Math.PI / 2);
      const uv = top.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      geosOwn.push(top);
      const t = new THREE.Mesh(top, face);
      t.position.y = 0.0007;
      t.receiveShadow = true;
      g.add(t);
      return g;
    };
    const y = L12_IN.y0 + 0.004;
    const whole = sheet(0.075, 0.1);
    whole.position.set(PAGE.pos[0] + 0.004, y, PAGE.pos[2] - 0.04);
    whole.rotation.y = 0.12;
    const free = sheet(0.075, 0.1);
    free.position.set(PAGE.pos[0] - 0.02, y, PAGE.pos[2] + 0.06);
    free.rotation.y = 0.5;
    free.visible = false;
    // Torn: the left half (the first two digits) and the right half, ragged apart.
    const torn = new THREE.Group();
    // (Thrown apart to the box's sides: the rat stands at the notebook between them.)
    const a = sheet(0.038, 0.1, 0, 0.5, 0, 1);
    a.position.set(PAGE.pos[0] - 0.115, y, PAGE.pos[2] + 0.11);
    a.rotation.y = 0.5;
    const b = sheet(0.037, 0.085, 0.5, 1, 0.15, 1);
    b.position.set(PAGE.pos[0] + 0.105, y + 0.0004, PAGE.pos[2] + 0.02);
    b.rotation.y = -0.25;
    torn.add(a, b);
    torn.visible = false;
    root.add(whole, free, torn);
    return {
      whole,
      free,
      torn,
      write: (code: string | null): void => {
        if (!canvas || !tex) return;
        const g2 = canvas.getContext('2d');
        if (!g2) return;
        drawMoriPage(g2, pageCodeOk(code) ? code : null);
        tex.needsUpdate = true;
      },
    };
  })();
  let pageState: 'whole' | 'free' | 'torn' | 'taken' = 'whole';
  let pageCode: string | null = null;
  const showPage = (st: typeof pageState): void => {
    pageState = st;
    pageLooks.whole.visible = st === 'whole';
    pageLooks.free.visible = st === 'free';
    pageLooks.torn.visible = st === 'torn';
  };
  /**
   * P4-030 staging (`BuiltRegion.cutsceneStage`, the mission's `stageRegion`): `{ page: { code?, state? } }` writes the code on
   * the page and shows it whole, free, torn or taken (gone: in the rat's mouth). Null (a cutscene's end) leaves the page as is.
   */
  const stage = (args: Record<string, unknown> | null): void => {
    const pg = args?.['page'];
    if (!pg || typeof pg !== 'object') return;
    const o = pg as { code?: unknown; state?: unknown };
    if (typeof o.code === 'string' && pageCodeOk(o.code) && o.code !== pageCode) {
      pageCode = o.code;
      pageLooks.write(pageCode);
    }
    if (o.state === 'whole' || o.state === 'free' || o.state === 'torn' || o.state === 'taken') showPage(o.state);
  };
  const gnawables: Gnawable[] = [
    {
      id: 'mori_page',
      kind: 'paper',
      prompt: 'Ease the page out',
      delicate: true,
      pos: [...PAGE.pos],
      time: 4,
      // P4-030: staged free, torn or taken (an M26 restart after the page), it is out of the notebook: nothing to gnaw.
      enabled: () => pageState === 'whole',
      onDone: (o) => showPage(o?.torn === true ? 'torn' : 'free'),
    },
  ];

  // ---- The human navmesh floor: the entrance, the changing room and the bath hall at y 0 (hidden; the solid colliders
  // taller than a step are its obstacles; the boiler room is staff only and out of it).
  const navFloor = new THREE.Mesh(tiledBox(W_EAST.x0 - 0.2, 0.3, ROOM.z1 - 0.2, 1), concreteMat);
  geosOwn.push(navFloor.geometry);
  navFloor.position.set(W_EAST.x0 / 2, -0.15, ROOM.z1 / 2);
  navFloor.userData['nav'] = 'floor';
  navFloor.visible = false;
  root.add(navFloor);

  // ---- Actors (P4-015): the attendant scrubbing the tile lanes, a bather dozing on the bench, one dozing in the bath (the
  // water hides him from the chest down), Mori on a stool at a west wall station.
  const actors: ActorSpawn[] = [
    {
      id: 'attendant',
      archetype: 'attendant',
      at: 'att_lockers',
      route: [
        { anchor: 'att_lockers', wait: 6, look: false, yaw: Math.PI, work: 'sweep' },
        { anchor: 'att_door', wait: 1, look: false, yaw: 0 },
        { anchor: 'att_hall', wait: 6, look: false, yaw: 0, work: 'sweep' },
        { anchor: 'att_bath', wait: 6, look: false, yaw: 0, work: 'sweep' },
      ],
    },
    { id: 'bather_bench', archetype: 'bather', at: 'seat_bench', sleep: { seat: BENCH.seat, footZ: 0.4 } },
    { id: 'bather_bath', archetype: 'bather', at: 'seat_bath', sleep: { seat: BATH.step.top - BATH.floor, footZ: 0.45 } },
    { id: 'mori', archetype: 'mori_bath', at: 'seat_mori', seat: { at: 'seat_mori', seat: 0.2, counter: WALL_STATIONS.shelf, footZ: 0.25 } },
  ];

  // ---- P4-025 look and life (render only; the gem reads only the lights and `ambientScale`).
  // Small things on the bath's rims and floor: rubber ducks (one on the west rim, one bobbing in the east bath), a dropped
  // soap bar on the tiles by the island, a soap dish on the divider.
  const duck = (x: number, y: number, z: number, yaw: number, k: number): void => {
    const c = Math.cos(yaw);
    const s2 = Math.sin(yaw);
    const at = (fx: number, fy: number): V3 => [x + s2 * fx * k, y + fy * k, z + c * fx * k];
    psph('f', 'plastic', 0xe8c020, at(0, 0.022), 0.03 * k, 12, [1.0, 0.72, 1.3]);
    psph('f', 'plastic', 0xe8c020, at(0.026, 0.05), 0.019 * k, 10);
    pbox('f', 'plastic', 0xe06a18, [at(0.044, 0.047)[0] - 0.006 * k, y + 0.044 * k, at(0.044, 0.047)[2] - 0.006 * k], [at(0.044, 0.047)[0] + 0.006 * k, y + 0.05 * k, at(0.044, 0.047)[2] + 0.006 * k], [0, yaw, 0]);
    for (const side of [-1, 1]) psph('f', 'enamel', 0x101010, [at(0.036, 0.056)[0] + Math.cos(yaw) * side * 0.009 * k, y + 0.056 * k, at(0.036, 0.056)[2] - Math.sin(yaw) * side * 0.009 * k], 0.0035 * k, 6);
    psph('f', 'plastic', 0xe8c020, at(-0.03, 0.03), 0.012 * k, 8, [1, 0.8, 1.2]);
  };
  duck(2.25, BATH.top + 0.002, 9.84, 0.4, 1);
  duck(8.15, BATH.water - 0.012, 10.95, -2.2, 0.85);
  pbox('f', 'plastic', 0xf2e4c8, [6.92, 0, 8.22], [6.98, 0.02, 8.3], [0, 0.6, 0]);
  pbox('f', 'enamel', 0xd8dcd8, [B_DIV_X - 0.05, BATH.top + 0.002, 10.35], [B_DIV_X + 0.05, BATH.top + 0.012, 10.47]);
  pbox('f', 'plastic', 0xe8d8b8, [B_DIV_X - 0.03, BATH.top + 0.012, 10.37], [B_DIV_X + 0.03, BATH.top + 0.03, 10.45]);

  // Light shafts: the bath's steam in the hall's reflector cones, the firebox's glow out over the boiler room floor.
  const volumes: LightVolume[] = [];
  for (const sp of shadedSpots) {
    if (!sp.name.startsWith('hall') && !sp.name.startsWith('bath')) continue;
    volumes.push({ ...SENTO_VOLUMES.hall, id: `sento_vol_${sp.name}`, from: [sp.bulb[0], sp.bulb[1] - 0.04, sp.bulb[2]], dir: [0, -1, 0], color: sp.l.color, length: sp.bulb[1] - 0.1, light: sp.light, lightBase: sp.l.cd });
  }
  const fireLight = root.getObjectByName('sento_fire_light') as THREE.PointLight | undefined;
  volumes.push({ ...SENTO_VOLUMES.fire, id: 'sento_vol_fire', from: [BOILER.x0 - 0.05, (BOILER.fire.y0 + BOILER.fire.y1) / 2, (BOILER.fire.z0 + BOILER.fire.z1) / 2], dir: [-1, -0.25, 0.05], side: [0, 0, 1], up: [0, 1, 0], color: LIGHTS.fire.color, ...(fireLight ? { light: fireLight, lightBase: LIGHTS.fire.cd } : {}) });
  // Glare: the hall's four reflector bulbs (seen from under them), the firebox.
  const glare: GlareSource[] = [];
  for (const sp of shadedSpots) {
    if (!sp.name.startsWith('hall') && !sp.name.startsWith('bath')) continue;
    glare.push({ ...SENTO_GLARE.lamp, id: `sento_glare_${sp.name}`, at: [sp.bulb[0], sp.bulb[1] - 0.03, sp.bulb[2]], color: sp.l.color, light: sp.light, lightBase: sp.l.cd });
  }
  glare.push({ ...SENTO_GLARE.fire, id: 'sento_glare_fire', at: [BOILER.x0 - 0.05, (BOILER.fire.y0 + BOILER.fire.y1) / 2, (BOILER.fire.z0 + BOILER.fire.z1) / 2], color: LIGHTS.fire.color, ...(fireLight ? { light: fireLight, lightBase: LIGHTS.fire.cd } : {}) });
  // Condensation dripping off the hall's high ceiling: into both baths (a plop in still water) and onto the tiles.
  const CEIL_DRIP = CEIL.bath - 0.1;
  const drips: DripEmitter[] = [
    { id: 'sento_drip_bath_w', pos: [2.6, CEIL_DRIP, 10.7], height: CEIL_DRIP - BATH.water, rate: 0.3, lanes: 2, spread: 0.7, ring: 0.045, sfx: 'sfx_drip_pipe', hear: 4 },
    { id: 'sento_drip_bath_e', pos: [8.2, CEIL_DRIP, 11.25], height: CEIL_DRIP - BATH.water, rate: 0.22, lanes: 2, spread: 0.6, ring: 0.045, sfx: 'sfx_drip_pipe', hear: 4 },
    { id: 'sento_drip_tiles', pos: [5.6, CEIL_DRIP, 8.55], height: CEIL_DRIP, rate: 0.18, lanes: 1, ring: 0.035, sfx: 'sfx_drip_pane', hear: 3.5 },
    { id: 'sento_drip_stations', pos: [1.25, CEIL_DRIP, 6.4], height: CEIL_DRIP, rate: 0.14, lanes: 1, ring: 0.03, sfx: 'sfx_drip_pane', hear: 3.5 },
  ];
  // Cockroaches in the boiler room's warm corners (by the firewood and along the east wall), clear of the chopping block.
  const creatures: CreatureSpec = {
    roaches: [{ id: 'sento_boiler_roaches', y: 0, min: [13.45, 1.7], max: [14.85, 4.8], count: 4, homes: [[14.85, 2.1], [14.85, 4.0], [13.45, 2.05], [14.2, 4.75]], avoid: [{ c: [14.0, 3.0], r: 0.3 }] }],
  };
  // Foley spots (the bare floor under them): the rubber mat inside the front door, the heap of used towels, the wash
  // stations' spilled water.
  const foleySpots: FoleySpot[] = [
    { x: (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, z: 0.43, rx: (FRONT_DOOR.x1 - FRONT_DOOR.x0) / 2 - 0.1, rz: 0.37, surface: 'cloth' },
    { x: 10.2, z: 0.98, rx: 0.24, rz: 0.26, surface: 'cloth' },
    { x: 0.8, z: 7.7, rx: 0.3, rz: 0.22, surface: 'water' },
    { x: 4.7, z: 6.5, rx: 0.26, rz: 0.18, yaw: 0.4, surface: 'water' },
  ];
  // Bake fills (bake only: no gem, no probes): the lamps' bounce up under the ceilings (the spots light only down), the
  // Fuji mural's wash, the street's cool glow through the front door, the firebox's spill, the sump's bulb, the bench's
  // end panels (they read black against the lit room) and a faint spill into locker 12 through its slit and vents.
  if (night) {
    const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
      ...shadedSpots.map((sp): readonly [V3, BakeFill] => [[sp.bulb[0], sp.bulb[1] + 0.35, sp.bulb[2]], { color: sp.l.color, intensity: sp.name.startsWith('changing') ? 1.4 : 2.2, distance: 2.6, decay: 1.6 }]),
      ...([1.6, 3.9, 6.2, 8.6] as const).map((x): readonly [V3, BakeFill] => [[x, 3.1, HALL.z1 - 0.9], { color: 0xffe0b8, intensity: 2.4, distance: 2.6, decay: 1.6 }]),
      [[1.5, 1.2, 0.35], { color: 0x8a9cb4, intensity: 1.0, distance: 2.0, decay: 1.6 }],
      [[BOILER.x0 - 0.25, 0.2, (BOILER.fire.z0 + BOILER.fire.z1) / 2], { color: 0xff7a2a, intensity: 1.6, distance: 1.8, decay: 1.6 }],
      [[12.7, -0.5, 9.6], { color: 0xffc888, intensity: 1.4, distance: 2.0, decay: 1.6 }],
      [[BENCH.x0 - 0.35, 0.3, (BENCH.z0 + BENCH.z1) / 2], { color: 0xffc888, intensity: 0.5, distance: 0.8, decay: 1.6 }],
      [[BENCH.x1 + 0.35, 0.3, (BENCH.z0 + BENCH.z1) / 2], { color: 0xffc888, intensity: 0.5, distance: 0.8, decay: 1.6 }],
      // P4-030: brighter (was 0.8 over 0.6 m) and a second low by the notebook: M26's stills look into the box past the rat
      // (render only); the boards in front of lockers 11 to 13 pick up the changing room's bounce.
      [[L12_X, 0.45, L12_IN.z1 - 0.06], { color: 0xffc888, intensity: 1.3, distance: 0.8, decay: 1.6 }],
      [[L12_X, 0.16, L12_IN.z0 + 0.12], { color: 0xffc888, intensity: 0.7, distance: 0.6, decay: 1.6 }],
      [[L12_X, 0.4, LOCKERS.z1 + 0.5], { color: 0xffc888, intensity: 3, distance: 1.3, decay: 1.6 }],
      // The hall's tiled walls away from the lamps (the east wall by the drain, the glass wall's tiled base): the floor's bounce.
      [[10.4, 2.0, 8.4], { color: 0xffd8b0, intensity: 1.6, distance: 2.6, decay: 1.6 }],
      [[10.4, 2.0, 11.2], { color: 0xffd8b0, intensity: 1.4, distance: 2.4, decay: 1.6 }],
      [[0.6, 2.4, 10.5], { color: 0xffd8b0, intensity: 1.4, distance: 2.4, decay: 1.6 }],
    ];
    for (const [pos, fill] of [...fills, ...SENTO_DRESS_FILLS]) addBakeFill(root, pos, fill, 'sento_bake_fill');
  }
  // The firebox flickers (drawn through the light motion set, steady with the no flashing setting); the gem keeps reading
  // the flutter either way (`update`).
  let fireScale = 1;
  if (fireLight) {
    motion.addFlicker({
      id: 'sento_fire',
      kind: 'candle',
      seed: 3.7,
      apply: (sm) => {
        fireLight.intensity = LIGHTS.fire.cd * practicalLevel({ light: fireLight, minOn: 0.6 }, fireScale) * sm.level;
        fireMat.emissiveIntensity = firePractical.emissiveBase! * practicalLevel(firePractical, fireScale) * (0.75 + 0.25 * sm.level);
      },
    });
  }

  // ---- Merge: the hand built statics by material, the parts by surface (one draw per surface per builder).
  const merged = mergeStaticMeshes(root, statics, 'sento_static');
  geosOwn.push(...merged.geos);
  // P4-025 bake density (m between base bake vertices): coarse on the big plain faces, finer on the mural (its wash) and
  // the lockers, so the bake's triangle budget is left for its refine rounds round the covers.
  const tessOf = new Map<THREE.Material, number>([[floorTileMat, 1.0], [wallTileMat, 1.0], [plasterMat, 1.2], [hallPlasterMat, 1.4], [ceilMat, 1.8], [darkMat, 2.0], [boilerFloorMat, 1.2], [concreteMat, 1.0], [boardsMat, 1.0], [muralMat, 0.7], [lockerMat, 0.8], [doorMat, 0.8], [l12FloorMat, 0.05]]);
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    const tt = tessOf.get(m.material as THREE.Material);
    if (tt) m.userData['bakeTess'] = tt;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [b, y, tag] of [[pb, 0, 'f'], [pbPit, PIT.floor, 'pit'], [pbBath, BATH.floor, 'bath']] as const) {
    if (b.parts.length === 0) continue;
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow';
      m.receiveShadow = true;
      m.name = `sento_${tag}_${mat}`;
      // P4-025: the parts are bake targets (contact shade, the fills' spill), not the glass or the glow.
      if (mat !== 'glass' && mat !== 'glow') {
        m.userData['bake'] = 'target';
        m.userData['bakeTess'] = 1.5;
      }
      root.add(m);
    }
  }

  // ---- P5-024 camera guides: down the drain slide (from its head on the hall floor under the east wall into the sump) the
  // camera looks along it from behind and above, at about the chute's own slope (a flatter arm meets the rising chute behind);
  // through the staff door's gap it looks along the gap (the way the rat faces).
  const D_GAP = { z0: BOILER_DOOR.z1 - BOILER_DOOR.gap, z1: BOILER_DOOR.z1 };
  const sentoGuide = (f: [number, number, number], facing: number): number | { yaw: number; arm: number; pitch: number } | null => {
    if (f[2] > CH_Z0 - 0.12 && f[2] < CH_Z1 + 0.12 && f[0] > CHANNEL.x0 - 0.3 && f[0] < CHANNEL_X1 + 0.35 && f[1] < 0.03) return { yaw: HALF_PI, arm: 0.5, pitch: 0.55 };
    if (f[2] > D_GAP.z0 - 0.08 && f[2] < D_GAP.z1 + 0.08 && f[0] > W_EAST.x0 - 0.45 && f[0] < W_EAST.x1 + 0.45 && f[1] > -0.1) return Math.abs(Math.atan2(Math.sin(facing - HALF_PI), Math.cos(facing - HALF_PI))) < HALF_PI ? HALF_PI : -HALF_PI;
    return null;
  };

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(SENTO_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([0.6, 3.6, 0.6], [8.0, 0.3, 6.5]),
    changing: pose([3.4, 1.2, 4.6], [7.0, 0.6, 0.5]),
    lockers: pose([L12_X + 0.6, 0.25, 1.4], [L12_X, 0.15, 0.5]),
    locker_inside: pose([L12_IN.x1 - 0.04, 0.2, L12_IN.z1 - 0.03], [L12_X - 0.03, 0.03, 0.22]),
    hall: pose([7.4, 1.2, 5.6], [4.0, 0.6, 10.5]),
    bath: pose([8.8, 0.7, 8.4], [4.0, 1.4, 11.5]),
    boiler: pose([11.6, 1.4, 6.8], [13.0, 0.8, 1.2]),
    sump: pose([12.2, 0.6, 8.6], [12.8, -0.9, 10.6]),
  };

  return {
    id: ID,
    root,
    colliders,
    navSources: [navFloor],
    anchors,
    cameraPoses,
    // P5-013: the sump's outflow pipe down to the storm drains (drain_channel to storm_drains.sento_outflow, through the
    // connector conn_sento_drains). The back alley link (entrance_shoes) stays a stub in regions.json: the alley has none yet.
    links: [{ to: 'storm_drains', via: 'drain_channel' }],
    // P5-024 (M38): the rat nav grid (rivals, Ginko's runs) covers the whole building.
    ratNav: { min: [ROOM.x0, ROOM.z0], max: [ROOM.x1, ROOM.z1] },
    // P5-024 (M38): the boiler room's floor for a moving cat (the hired market cat).
    catNav: sentoCatNav(),
    // P5-024: down the drain slide's lower half under the east wall into the sump, the camera looks along the slide from
    // behind and above (the follow camera's arm met the wall over the culvert and lost the rat under the frame).
    cameraGuide: (f, facing) => sentoGuide(f, facing),
    climbables: SENTO_CLIMBABLES,
    balanceLines: SENTO_BALANCE,
    slides: SENTO_SLIDES,
    squeezeGaps: SENTO_SQUEEZE,
    hideSpots: SENTO_HIDE_SPOTS,
    gnawables,
    // P4-025: the stealth steam's haze drawn softer and greyer (under the reflector lamps it read as white puffs).
    smokeVolumes: SENTO_STEAM.map((v) => ({ ...v, pos: [...v.pos], radii: [...v.radii], ...(v.steam ? { steam: { ...v.steam } } : {}), view: { opacity: 0.45, albedo: 0x9e9a94 } })),
    water: SENTO_WATER,
    actors,
    practicals,
    shadow: { center: new THREE.Vector3(7.5, 0, 6), halfSize: 8, follow: true },
    groundY: 0,
    indoor: true,
    env: 'interior',
    ...(night ? { exposureBoost: SENTO_LOOK.exposureBoost } : {}),
    // P4-025: the bathhouse's ambient under an indoor room's (the gem reads it; set with the lamps, see SENTO_LOOK.ambient).
    ambientScale: SENTO_LOOK.ambient,
    look: SENTO_LOOK.look,
    aoScale: SENTO_LOOK.aoScale,
    ...(SENTO_LOOK.bake[variant.time] ? { bakeLook: SENTO_LOOK.bake[variant.time] } : {}),
    rim: { color: 0xc8bca8, scale: 0.85 },
    // P4-025: a tiled bath hall (its own space: long, bright, a dense cluster of tile reflections).
    reverb: 'bath',
    // P4-025 look and life (render only): the steam in the hall's reflector cones and the firebox's glow, glare on the
    // reflector bulbs and the fire, the baths' render steam, drips off the ceiling, the firebox's flicker, cockroaches in
    // the boiler room, the floors' reacting clutter, the mat, the towels and the spilled water underfoot. No wind (a
    // sealed building: the noren hangs still). The ambience (the hall's echo, the spout, the boiler) is in ambience.json.
    lightMotion: motion,
    volumes,
    glare,
    steam: SENTO_STEAM_PLUMES.map((e) => ({ ...e, pos: [...e.pos] })),
    drips,
    creatures,
    clutter: clutterSet,
    foleySpots,
    update: (t: number, _dt: number, look: ResolvedLook) => {
      fireScale = look.lighting.practicals;
      motion.update(t);
      if (fireLight) setStealthIntensity(fireLight, LIGHTS.fire.cd * practicalLevel({ light: fireLight, minOn: 0.6 }, fireScale) * candleFlicker(t, 3.7));
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'sentoSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // P4-030 staging for stills: the page's look and code (`{ page: { code?, state? } }`), as the mission stages it.
      if (cmd === 'sentoStage') {
        stage((args ?? null) as Record<string, unknown> | null);
        return { page: pageState, code: pageCode };
      }
      if (cmd !== 'sentoInfo') return undefined;
      return { id: ID, routes: ROUTES, page: pageState, code: pageCode, colliders: colliders.length, smalls: smalls.length, lockerCol12: lockerCol(12) };
    },
    cutsceneStage: (args) => stage(args),
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of partGeos) g.dispose();
      for (const g of geosOwn) g.dispose();
      propKit.dispose();
    },
  };
}

export const sento: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
