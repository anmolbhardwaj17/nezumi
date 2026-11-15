import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../../core/events';
import { createRng } from '../../../core/rng';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionPhysicsApi, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Gnawable } from '../../../systems/gnaw';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import { CCTV } from '../../../actors/ai/cctv';
import type { Practical } from '../../../render/materials';
import { practicalLevel } from '../../../render/materials';
import { grainMap } from '../../../render/mapSoften';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import type { DripEmitter } from '../../../render/drips';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { lightMotionFor } from '../../../render/lightMotion';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { FoleySpot } from '../../../audio/foley';
import { PropKit } from '../../prefabs/propKit';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { EXT_AXIS_Z, fireExtinguisher } from '../../prefabs/library/fireExtinguisher';
import type { PropMatId } from '../../prefabs/propMats';
import { castsShadow } from '../../prefabs/propMats';
import { coveredBy, type CoverBox, type CoverCamera } from './coverage';
import { makeVentFilm } from './ventFilm';
import { buildExitVentMouth, buildWing, type WingKit } from './wing';
import { dressKoban } from './dressing';
import { KobanStaff, STAFF_IDS, type StaffLayout } from './staff';
import { STATIC, writeStatic } from './monitorStatic';
import type { GuardSeat } from '../../../actors/ai/guard';
import {
  BENCH,
  BLD,
  CABLE,
  CAMROOM,
  CEIL,
  COAT_STAND,
  CONDUIT,
  COUNTER,
  DESK,
  DOOR_H,
  DUCT,
  EXIT_VENT,
  FAN,
  FEED_BITE,
  FEED_ID,
  FILE_BOXES,
  FILES,
  FRONT_DOOR,
  GRILLE,
  HALF_PI,
  HALL,
  INTERROG,
  ISLAND,
  KOBAN_ANCHORS,
  KOBAN_BALANCE,
  KOBAN_CAMERAS,
  KOBAN_CORDS,
  KOBAN_HIDE_SPOTS,
  KOBAN_POLES,
  KOBAN_SQUEEZE,
  LOBBY,
  MORI_CHAIR,
  EV_CORR,
  WING_POLES,
  MIRROR,
  MON_DESK,
  MORI_DESK,
  NOOK,
  OFFICE,
  PIPE,
  PIPE_Y,
  RACK,
  RADIATOR,
  ROUTES,
  STAIR,
  stepTop,
  stepZ,
  TABLE,
  KETTLE,
  STAFF_SEAT,
  VENT_A,
  VENT_B,
  W_CE,
  W_IH,
  W_N,
  W_OL,
  W_S,
  WALL,
  WING,
} from './layout';

/**
 * The Kurohama Police Station interior (regions.json "koban", P5-017 part 1): numbers and routes in `layout.ts`. Night, rain
 * (M35). Geometry, routes, the three hall and lobby cameras, the feed cable and readable placeholder light; the look and sound
 * pass is P5-020, the station's staff P5-019, Mori's desk, the evidence room, the keypad and the exit vent's connector P5-018.
 *
 * Systems: route A's cable conduit (a pole) up to vent A, the insulated duct's top, the ceiling pipe (a balance line) over the
 * stairs; route B's vent B (a squeeze beside the radiator's pipe), the desk island's kneeholes, the bench; route C's transfer
 * grille (a squeeze), the recorder rack (a hop) and the feed cable (gnawed through, every camera goes dark: `CameraSpawn.feed`).
 * The ceiling fan's pull chain (a swing cord) and the data cable (a balance line) cross the file aisle. Nine hide spots.
 *
 * P5-020 look and sound pass (night rain): cold green white tubes (the office's and the lobby's as troffers set with the gem),
 * amber desk lamps, the evidence room's harsh white bulb, a failing tube over the file aisle, the fan turning, a ceiling leak
 * by the windows, the night bake (`KOBAN_BAKE_BUDGET`, `BAKED_PARTS`), the grade `koban/night/*`, Mori's carpet, the
 * ambience in ambience.json and the kitchen reverb (a hard room).
 */
const ID = 'koban';
/** P5-020: Mori's carpet square (x, z): under his desk and chair, short of the kettle cabinet and the pinboard wall. */
const CARPET = { x0: 6.15, x1: 8.12, z0: 0.08, z1: 2.0 } as const;
/** P5-020: the rain leak through the ceiling by the office's windows (the stain, the drips, the pool under them). */
const LEAK = { x: 3.0, z: 0.62 } as const;

/**
 * The look numbers (night). `ambient` is a stealth number (the gem's ambient floor, set with the lamps); the rest is render
 * only (P5-020 look pass): `exposureBoost`, `aoScale`, the look (a cool damp fog, the follow fill's reach), the bake's look
 * (`bakelight.mjs koban --time night`).
 */
export const KOBAN_LOOK = {
  ambient: 0.6,
  exposureBoost: 0.65,
  aoScale: 1.4,
  look: { envScale: 1.1, hemiGround: 0x2c3430, fogColor: 0x0c1216, vignette: 0.45, fillReach: 2.0, tunnelFill: 0.6 } satisfies RegionLook,
  bake: { night: { bounceGain: 12, bouncePow: 1.6, aoPow: 2.8 } } as Partial<Record<string, BakeLookTweak>>,
} as const;

/**
 * P5-020: the bake's triangle budget per part (`bakeBudgetOf`, as pachinko's P5-079): the big floors, walls and ceiling get a
 * coarse base (`tessOf` in the build) and a small group share; the furniture's parts (the desks, cabinets, chairs, the wing's
 * lockers) keep the contact shade the rat reads at its height.
 */
/** P5-020: the PartBuilder surfaces the bake writes to (the furniture's frames and panels). */
const BAKED_PARTS: ReadonlySet<string> = new Set(['metal', 'enamel', 'wood']);
/**
 * P7-265 (quality sweep row 22): the shared grain on plain colour surfaces (`grainMap`): Mori's carpet square (a pile fleck,
 * 30 cm a repeat) and the painted steel furniture (a faint worn paint, 25 cm a repeat). Render only; strength is the share of
 * the grain's +-34% that shows.
 */
export const KOBAN_GRAIN = {
  carpet: { tile: 0.3, strength: 0.75 },
  paint: { tile: 0.25, strength: 0.3 },
} as const;

export const KOBAN_BAKE_BUDGET = { floor: 300, walls: 300, ceiling: 120, props: 600, nook: 500 } as const;

/**
 * Night lights (cd, m). P5-017 set the intensities and places with the gem; P5-020 (the look pass) set the colours (cold
 * green white tubes, amber desk lamps, a harsh blue white bulb in the evidence room) and turned the office's and the lobby's
 * panels into troffers that light down (spots), so the office floor reads Dim, under the desks, the file aisle and under the
 * lobby bench Hidden, the hall and the stairs Lit (scenario koban_look). The street's glow through the windows and the front
 * door is render only (`noLight`): it lit the floor under the desks.
 */
const TUBE = 0xdcf2e4;
const LIGHTS = {
  panel: { color: TUBE, cd: 14, dist: 5.0 },
  hall: { color: TUBE, cd: 20, dist: 6.5 },
  lobby: { color: TUBE, cd: 16, dist: 6.0 },
  desk: { color: 0xffa850, cd: 2.0, dist: 2.6 },
  interrog: { color: 0xffd09a, cd: 9.0, dist: 4.5 },
  monitors: { color: 0x8ab0ff, cd: 2.6, dist: 3.4 },
  well: { color: 0xffe0b8, cd: 4.0, dist: 4.0 },
  nook: { color: 0xffb060, cd: 8.0, dist: 6.5 },
  street: { color: 0x6a8ec8, cd: 2.5, dist: 4.0 },
  wing: { color: 0xeef4ff, cd: 1.5, dist: 4.0 },
} as const;
/** P5-020: the office troffers' cone (straight down) and the lobby's (turned toward the front door and the stairs). */
const TROFFER = { angle: 1.05, penumbra: 0.55 } as const;
const LOBBY_TROFFER = { angle: 1.0, penumbra: 0.4, dir: [0.32, -0.92, -0.23] as V3 } as const;

const C = {
  // P5-020: the office's steel desks a pale institutional grey green (at rat height the old mid grey read as dark blue slabs).
  steel: 0x9ea8a2,
  steelDark: 0x6e7874,
  cabinet: 0x8e9692,
  black: 0x1c1e22,
  paper: 0xe6e0d0,
  manila: 0xc9a46a,
  blue: 0x2a4a8a,
  red: 0xa82820,
  chrome: 0xc8ccd0,
  foil: 0xb8bcc0,
  cream: 0xd8d0bc,
  wood: 0x6a4a30,
} as const;

/** A 64 x 64 night street seen through rain (soft lamp bokeh over a dark blue grey), the glass's emissive map. */
function streetPixels(rainy: boolean, seed: number, size = 64): Uint8Array {
  const rng = createRng(seed);
  const px = new Uint8Array(size * size * 4);
  const blobs = Array.from({ length: 9 }, () => ({ x: rng() * size, y: size * (0.35 + rng() * 0.45), r: 3 + rng() * 6, c: rng() < 0.5 ? [255, 190, 110] : rng() < 0.5 ? [140, 190, 255] : [255, 120, 90], k: 0.35 + rng() * 0.5 }));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = y / size;
      let r = 14 + 10 * v;
      let g = 20 + 12 * v;
      let b = 32 + 14 * v;
      for (const bl of blobs) {
        const d = Math.hypot(x - bl.x, y - bl.y) / bl.r;
        if (d < 1.6) {
          const f = Math.exp(-d * d * 1.6) * bl.k * (rainy ? 0.8 : 1);
          r += (bl.c[0] as number) * f;
          g += (bl.c[1] as number) * f;
          b += (bl.c[2] as number) * f;
        }
      }
      // Rain streaks: faint vertical lines.
      if (rainy && (x * 7 + Math.floor(y / 9)) % 13 === 0) {
        r += 10;
        g += 12;
        b += 16;
      }
      const i = ((size - 1 - y) * size + x) * 4;
      px[i] = Math.min(255, r);
      px[i + 1] = Math.min(255, g);
      px[i + 2] = Math.min(255, b);
      px[i + 3] = 255;
    }
  }
  return px;
}

/** A 64 x 48 grey CCTV view of a hall (vanishing lines, a lit floor), the monitors' emissive map. */
function feedPixels(seed: number, w = 64, h = 48): Uint8Array {
  const rng = createRng(seed);
  const px = new Uint8Array(w * h * 4);
  const vx = w * (0.4 + rng() * 0.2);
  const vy = h * 0.55;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dy = (y - vy) / h;
      const dx = (x - vx) / w;
      let v = 60;
      // The floor (lower part) brighter toward the camera, the walls darker, the ceiling lights as two bright bands.
      if (y < vy) v = 70 + 90 * Math.min(1, -dy * 2.4) * (1 - Math.min(1, Math.abs(dx) * 1.6));
      else v = 40 + 40 * (1 - Math.min(1, Math.abs(dx) * 2));
      if (Math.abs(Math.abs(dx) - Math.abs(dy) * 1.3) < 0.02) v += 40;
      if (y > vy && y < vy + 3 && Math.abs(dx) < 0.25) v += 70;
      v += (rng() - 0.5) * 18;
      if (y % 3 === 0) v *= 0.85;
      const i = (y * w + x) * 4;
      px[i] = Math.max(0, Math.min(255, v * 0.92));
      px[i + 1] = Math.max(0, Math.min(255, v));
      px[i + 2] = Math.max(0, Math.min(255, v * 0.96));
      px[i + 3] = 255;
    }
  }
  return px;
}

async function build(_ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const rainy = variant.weather !== 'clear';
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  // Part builders: the floor level props, and the ones high up (the duct's straps, the fan, the conduit's top): `build()`
  // darkens what sits near its local y 0, so the high builder works in the frame of the ceiling space (y - 2).
  const pb = new PartBuilder();
  const pbHigh = new PartBuilder();
  const HIGH_Y = 2.0;
  const colliders: ColliderDesc[] = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const statics: THREE.Mesh[] = [];
  const navSources: THREE.Mesh[] = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;
  const T = WALL;
  const H = CEIL;

  // ---- Materials.
  const vinylMat = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false });
  const officeFloorMat = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false, tint: 0xc4c0b4 });
  const wallMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false });
  // P5-020: the hall's paint a paler institutional green grey (the beige glared yellow under the tubes).
  const hallWallMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false, tint: 0xbcc4b8 });
  const interrogWallMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false, tint: 0xb0b2aa });
  const ceilMat = kit.surface({ texture: 'tex_ceiling_tile', wet: false });
  const outerMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false, tint: 0x9aa0a0 });
  const nookFloorMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0x8e8a84 });
  const blockMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0xb8b8b2 });
  const canopyMat = kit.surface({ texture: 'tex_corrugated_metal', wet: false, tint: 0x8a8e90 });
  const deskTopMat = kit.surface({ texture: 'tex_desk_veneer', wet: false });
  const stairMat = kit.surface({ color: 0xa8a49a, roughness: 0.85, metalness: 0 });
  // P7-265: the skirting and the painted steel take the shared grain as their map (no texture memory): a fine fleck of
  // worn paint round the same mean colour, not a flat fill.
  const skirtMat = grainMap(kit.surface({ color: 0x2b2a28, roughness: 0.8 }), KOBAN_GRAIN.paint);
  const doorMat = kit.surface({ color: 0x8a949a, roughness: 0.5, metalness: 0.3 });
  // Painted steel office furniture (the cabinets, the counter, the rack): a light grey green enamel. P7-298: plain paint (the
  // P7-265 grain fleck read as blotchy green slabs at rat eye); the drawn fronts carry the detail.
  const steelPaint = kit.surface({ color: 0x9aa49e, roughness: 0.45, metalness: 0.3 });
  const wingFloorMat = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false, tint: 0x9a968c });
  // The duct's foil faced insulation (crinkled silver), quiet underfoot.
  const foilMat = kit.surface({ color: C.foil, roughness: 0.5, metalness: 0.55 });
  const mirrorMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.06, metalness: 0.7, emissive: 0x0c1218, emissiveIntensity: 1 }));
  // P5-020: the tubes' diffusers a cold green white; the failing tube over the file aisle has its own (it stutters alone).
  const panelMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe4f0e8, roughness: 0.6, emissive: TUBE, emissiveIntensity: 1.3 }));
  practicals.push({ material: panelMat, emissiveBase: 1.3, minOn: 0.97 });
  const failingMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe4f0e8, roughness: 0.6, emissive: TUBE, emissiveIntensity: 1.3 }));
  const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x40382a, emissive: 0xffd6a0, emissiveIntensity: 2.0, roughness: 0.5 }));
  practicals.push({ material: bulbMat, emissiveBase: 2.0, minOn: 0.95 });
  // P5-020: the evidence room's bare bulb burns a harsh blue white.
  const harshMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8eef8, emissive: 0xf2f6ff, emissiveIntensity: 2.6, roughness: 0.4 }));
  practicals.push({ material: harshMat, emissiveBase: 2.6, minOn: 0.95 });
  // P5-020: Mori's corner has a worn carpet square (claw foley: cloth); the rest of the floors are vinyl (the tile takes).
  // P7-265: its pile is the shared grain (a 256 px R8 map, no new texture), round the same dark slate.
  const carpetMat = grainMap(kit.surface({ color: 0x2c3036, roughness: 1, metalness: 0 }), KOBAN_GRAIN.carpet);

  // The windows' night street (rain on it) and the monitors' feed.
  const streetTex = new THREE.DataTexture(streetPixels(rainy, 91), 64, 64, THREE.RGBAFormat);
  streetTex.colorSpace = THREE.SRGBColorSpace;
  streetTex.magFilter = THREE.LinearFilter;
  streetTex.minFilter = THREE.LinearFilter;
  streetTex.generateMipmaps = false;
  streetTex.needsUpdate = true;
  textures.push(streetTex);
  const glassMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0a0e14, map: streetTex, emissiveMap: streetTex, emissive: 0xd8e4ff, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0 }));
  glassMat.userData['reflectCard'] = false;
  const feedTex = new THREE.DataTexture(feedPixels(17), 64, 48, THREE.RGBAFormat);
  feedTex.colorSpace = THREE.SRGBColorSpace;
  feedTex.magFilter = THREE.LinearFilter;
  feedTex.minFilter = THREE.LinearFilter;
  feedTex.generateMipmaps = false;
  feedTex.needsUpdate = true;
  textures.push(feedTex);
  const screenMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x101418, map: feedTex, emissiveMap: feedTex, emissive: 0xd8f0e8, emissiveIntensity: 0.75, roughness: 0.2 }));
  screenMat.userData['reflectCard'] = false;
  practicals.push({ material: screenMat, emissiveBase: 0.75, minOn: 1 });

  // ---- Helpers.
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], o: { cast?: boolean; dynamic?: boolean; rot?: V3 } = {}): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (o.rot) m.rotation.set(...o.rot);
    m.castShadow = (o.cast ?? false) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    if (!o.dynamic) statics.push(m);
    return m;
  };
  /** A textured axis aligned box (drawn), with its collider unless `surface` is null; `nav` marks it for the human navmesh. */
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
  const col = (min: V3, max: V3, tag: string, surface: Surface = 'concrete'): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const cylCol = (a: V3, b: V3, r: number, tag: string, surface: Surface): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    colliders.push({ shape: 'cylinder', pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], halfHeight: d.length() / 2, radius: r, rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  type Lvl = 'f' | 'h';
  const PB: Record<Lvl, { b: PartBuilder; y: number }> = { f: { b: pb, y: 0 }, h: { b: pbHigh, y: HIGH_Y } };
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
   * A wall along x (thin in z) from x0 to x1 with openings, or along z (`axis: 'z'`). An opening is [a, b, y0, y1] along the
   * wall's length: the pieces below y0 and above y1 stay. Every piece has its collider; walls run from y -0.02.
   */
  type Hole = readonly [number, number, number, number];
  const wall = (axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number, mat: THREE.Material, tag: string, holes: readonly Hole[] = [], top = H, o: { collider?: boolean; nav?: boolean } = {}): void => {
    const cuts = [...holes].sort((p, q) => p[0] - q[0]);
    const piece = (u0: number, u1: number, y0: number, y1: number): void => {
      if (u1 - u0 < 1e-4 || y1 - y0 < 1e-4) return;
      const min: V3 = axis === 'x' ? [u0, y0, t0] : [t0, y0, u0];
      const max: V3 = axis === 'x' ? [u1, y1, t1] : [t1, y1, u1];
      box(min, max, mat, tag, o.collider === false ? null : 'concrete', o.nav !== false && y0 <= 0 ? { nav: 'obstacle' } : {});
    };
    let u = a0;
    for (const [h0, h1, y0, y1] of cuts) {
      piece(u, h0, -0.02, top);
      piece(h0, h1, -0.02, y0);
      piece(h0, h1, y1, top);
      u = h1;
    }
    piece(u, a1, -0.02, top);
  };
  const point = (pos: V3, l: { color: number; cd: number; dist: number }, name: string, o: { practical?: boolean } = {}): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    p.name = name;
    root.add(p);
    if (o.practical !== false) practicals.push({ light: p, lightBase: l.cd, minOn: 0.95 });
    return p;
  };
  /**
   * A ceiling fluorescent panel (lit diffuser) and its light 0.3 m under it. P5-020: `spot` makes the light a troffer that
   * lights down its cone (the office, the lobby); `mat` gives the diffuser its own material (the failing tube).
   */
  const panelGeo = new THREE.BoxGeometry(1.2, 0.03, 0.3);
  geosOwn.push(panelGeo);
  type PanelOpts = { spot?: { angle: number; penumbra: number; dir?: V3 }; mat?: THREE.MeshStandardMaterial };
  const panel = (x: number, z: number, l: { color: number; cd: number; dist: number }, name: string, rotY = 0, o: PanelOpts = {}): THREE.PointLight | THREE.SpotLight => {
    const m = new THREE.Mesh(panelGeo, o.mat ?? panelMat);
    m.position.set(x, H - 0.016, z);
    m.rotation.y = rotY;
    m.userData['reflectCard'] = false;
    root.add(m);
    if (o.mat) m.name = `koban_${name}_diffuser`;
    else statics.push(m);
    pbox('h', 'metal', C.chrome, [x - 0.62, H - 0.045, z - 0.17], [x + 0.62, H - 0.03, z - 0.15], rotY ? [0, rotY, 0] : undefined);
    if (!o.spot) return point([x, H - 0.32, z], l, `koban_${name}`);
    const d = o.spot.dir ?? [0, -1, 0];
    const sp = new THREE.SpotLight(l.color, l.cd, l.dist, o.spot.angle, o.spot.penumbra, 1.5);
    sp.position.set(x, H - 0.32, z);
    sp.target.position.set(x + d[0], H - 0.32 + d[1], z + d[2]);
    sp.name = `koban_${name}`;
    sp.castShadow = false;
    root.add(sp, sp.target);
    practicals.push({ light: sp, lightBase: l.cd, minOn: 0.95 });
    return sp;
  };
  // P5-018: the part 2 builder (`wing.ts`) works with these same helpers.
  const smallsEarly: Array<{ id: string; pos: Vec3Tuple }> = [];
  const frameOf = { f: (_axis: 'x' | 'z', _a0: number, _a1: number, _t0: number, _t1: number): void => undefined };
  const wk: WingKit = {
    root,
    kit,
    colliders,
    geosOwn,
    textures,
    practicals,
    smalls: smallsEarly,
    box,
    col,
    cylCol,
    pbox,
    pcyl,
    psph,
    wall,
    frame: (axis, a0, a1, t0, t1) => frameOf.f(axis, a0, a1, t0, t1),
    point,
    panel,
    mats: { wall: wallMat, steelPaint, door: doorMat, deskTop: deskTopMat, skirt: skirtMat },
  };

  // ---- Floors.
  box([OFFICE.x0, -0.2, OFFICE.z0], [OFFICE.x1, 0, OFFICE.z1], officeFloorMat, 'floor_office', 'tile', { nav: 'floor' });
  box([W_OL.x0, -0.2, W_OL.door[0]], [W_OL.x1, 0, W_OL.door[1]], vinylMat, 'floor_door_ol', 'tile', { nav: 'floor' });
  box([LOBBY.x0, -0.2, LOBBY.z0], [LOBBY.x1, 0, LOBBY.z1], vinylMat, 'floor_lobby', 'tile', { nav: 'floor' });
  box([HALL.x0, -0.2, W_S.z0], [HALL.x1, 0, HALL.z1], vinylMat, 'floor_hall', 'tile', { nav: 'floor' });
  box([INTERROG.x0, -0.2, INTERROG.z0], [W_IH.x1, 0, INTERROG.z1], vinylMat, 'floor_interrog', 'tile', { nav: 'floor' });
  box([CAMROOM.x0, -0.2, W_N.z0], [CAMROOM.x1, 0, CAMROOM.z1], vinylMat, 'floor_camroom', 'tile', { nav: 'floor' });
  box([W_CE.x0, -0.2, W_N.z0], [WING.x1, 0, WING.z1], wingFloorMat, 'floor_wing', 'tile', { nav: 'floor' });
  box([NOOK.x0, -0.2, NOOK.z0], [0, 0, NOOK.z1], nookFloorMat, 'floor_nook', 'concrete');

  // ---- Outer walls. The west wall in two layers (beige inside, sooty concrete outside), vent A high and vent B low in it.
  const ventA: Hole = [VENT_A.z0, VENT_A.z1, VENT_A.y0, VENT_A.y1];
  const ventB: Hole = [VENT_B.z - VENT_B.w / 2, VENT_B.z + VENT_B.w / 2, 0, VENT_B.h];
  wall('z', BLD.z0 - T, BLD.z1 + T, -T / 2, 0, wallMat, 'wall_w', [ventA, ventB]);
  wall('z', BLD.z0 - T, BLD.z1 + T, -T, -T / 2, outerMat, 'wall_w_out', [ventA, ventB], H + 0.3, { collider: false, nav: false });
  wall('z', BLD.z0 - T, BLD.z1 + T, BLD.x1, BLD.x1 + T, wallMat, 'wall_e');
  wall('x', BLD.x0, BLD.x1, BLD.z1, BLD.z1 + T, wallMat, 'wall_n');
  wall('x', BLD.x0, BLD.x1, BLD.z0 - T, BLD.z0, wallMat, 'wall_s');
  // Inner walls: office and lobby, the hall's south wall, the interrogation room's east wall, the hall's north wall, the camera
  // room's east wall.
  const ductHole: Hole = [DUCT.z0 - 0.01, DUCT.z1 + 0.01, DUCT.y0, H];
  wall('z', OFFICE.z0, OFFICE.z1, W_OL.x0, W_OL.x1, wallMat, 'wall_office_lobby', [[W_OL.door[0], W_OL.door[1], 0, DOOR_H], ductHole]);
  wall('x', BLD.x0, BLD.x1, W_S.z0, W_S.z1, hallWallMat, 'wall_hall_s', [[W_S.office[0], W_S.office[1], 0, DOOR_H], [W_S.lobby[0], W_S.lobby[1], 0, DOOR_H]]);
  wall('z', W_S.z1, BLD.z1, W_IH.x0, W_IH.x1, interrogWallMat, 'wall_interrog_e', [[W_IH.door[0], W_IH.door[1], 0, DOOR_H], [GRILLE.z - GRILLE.w / 2, GRILLE.z + GRILLE.w / 2, 0, GRILLE.h]]);
  wall('x', W_IH.x1, BLD.x1, W_N.z0, W_N.z1, hallWallMat, 'wall_hall_n', [[W_N.cam[0], W_N.cam[1], 0, DOOR_H], [W_N.evidence[0], W_N.evidence[1], 0, DOOR_H]]);
  wall('z', W_N.z1, BLD.z1, W_CE.x0, W_CE.x1, wallMat, 'wall_camroom_e');
  // The interrogation room's plaster faces (its west wall's inside, the hall wall's north face over it): a thin lining.
  box([0.001, 0, INTERROG.z0], [0.004, H, INTERROG.z1], interrogWallMat, 'lining_interrog_w', null);
  // Ceiling (a lid collider: the camera stays in), open over the stairwell; the stairwell's shaft up to the next floor.
  const W0 = STAIR.well;
  box([-T, H, BLD.z0 - T], [STAIR.x0 - T, H + 0.1, BLD.z1 + T], ceilMat, 'ceiling', 'concrete');
  box([STAIR.x0 - T, H, W0.z1], [BLD.x1 + T, H + 0.1, BLD.z1 + T], ceilMat, 'ceiling', 'concrete');
  box([STAIR.x0 - T, H, BLD.z0 - T], [STAIR.x0, H + 0.1, W0.z1], ceilMat, 'ceiling', 'concrete');
  box([STAIR.x0 - T, H, W0.z1 - 0.001], [BLD.x1, W0.top, W0.z1 + 0.15], wallMat, 'well_n', 'concrete');
  box([STAIR.x0 - T, H, BLD.z0], [STAIR.x0, W0.top, W0.z1], wallMat, 'well_w', 'concrete');
  box([STAIR.x0 - T, W0.top, BLD.z0 - T], [BLD.x1 + T, W0.top + 0.1, W0.z1 + 0.15], ceilMat, 'well_lid', 'concrete');
  box([BLD.x1, H, BLD.z0 - T], [BLD.x1 + T, W0.top, W0.z1 + 0.15], wallMat, 'well_e', 'concrete');
  box([STAIR.x0, H, BLD.z0 - T], [BLD.x1, W0.top, BLD.z0], wallMat, 'well_s', 'concrete');
  // The upstairs landing's glow (an emissive panel in the shaft) and its lamp.
  pbox('h', 'glow', 0x8a7a5a, [STAIR.x0 + 0.15, W0.top - 0.02, 0.5], [STAIR.x1 - 0.15, W0.top - 0.005, 1.6]);
  point([STAIR.x0 + 0.5, W0.top - 0.35, 1.0], LIGHTS.well, 'koban_well');
  // Skirting along the office and hall walls (a dark rubber band).
  box([OFFICE.x0 + 0.001, 0, OFFICE.z0], [OFFICE.x0 + 0.012, 0.08, OFFICE.z1], skirtMat, 'skirt', null);
  box([HALL.x0, 0, HALL.z1 - 0.012], [W_N.cam[0], 0.08, HALL.z1], skirtMat, 'skirt', null);
  box([W_N.cam[1], 0, HALL.z1 - 0.012], [W_N.evidence[0], 0.08, HALL.z1], skirtMat, 'skirt', null);
  box([HALL.x0, 0, W_S.z1], [W_S.office[0], 0.08, W_S.z1 + 0.012], skirtMat, 'skirt', null);
  box([W_S.office[1], 0, W_S.z1], [W_S.lobby[0], 0.08, W_S.z1 + 0.012], skirtMat, 'skirt', null);

  // ---- The alley nook: the block wall (west), its ends (the exit vent's grille in the north one), the canopy.
  box([NOOK.x0 - T, -0.02, NOOK.z0 - T], [NOOK.x0, NOOK.wallTop, NOOK.z1 + T], blockMat, 'nook_wall_w', 'concrete');
  box([NOOK.x0, -0.02, NOOK.z0 - T], [-T, NOOK.wallTop, NOOK.z0], blockMat, 'nook_wall_s', 'concrete');
  {
    const x0 = EXIT_VENT.x - EXIT_VENT.w / 2;
    const x1 = EXIT_VENT.x + EXIT_VENT.w / 2;
    box([NOOK.x0, -0.02, NOOK.z1], [x0, NOOK.wallTop, NOOK.z1 + T], blockMat, 'nook_wall_n', 'concrete');
    box([x1, -0.02, NOOK.z1], [-T, NOOK.wallTop, NOOK.z1 + T], blockMat, 'nook_wall_n', 'concrete');
    box([x0, EXIT_VENT.h, NOOK.z1], [x1, NOOK.wallTop, NOOK.z1 + T], blockMat, 'nook_wall_n', 'concrete');
    // The exit vent (P5-018): open, the link to the back alley through conn_koban_alley.
    buildExitVentMouth(wk, { x0, x1, h: EXIT_VENT.h, z: NOOK.z1, t: T });
  }
  // The canopy: corrugated tin on two brackets, its gutter along the west edge (drips in the rain), a lid collider.
  box([NOOK.x0 - T, NOOK.canopy, NOOK.z0 - T], [0, NOOK.canopy + 0.04, NOOK.z1 + T], canopyMat, 'nook_canopy', 'metal');
  pcyl('f', 'metal', C.steelDark, [NOOK.x0 + 0.05, NOOK.canopy - 0.05, NOOK.z0 - 0.05], [NOOK.x0 + 0.05, NOOK.canopy - 0.05, NOOK.z1 + 0.05], 0.05, 10);
  // The cable conduit (vent A's climb): up the outside wall from a junction box by the floor, bending into the wall under the vent.
  pcyl('f', 'metal', 0x8a8e8a, [CONDUIT.x, 0.12, CONDUIT.z], [CONDUIT.x, VENT_A.y0 - 0.1, CONDUIT.z], CONDUIT.r, 10);
  pcyl('h', 'metal', 0x8a8e8a, [CONDUIT.x, VENT_A.y0 - 0.12, CONDUIT.z], [-T, VENT_A.y0 - 0.12, CONDUIT.z], CONDUIT.r, 10);
  psph('h', 'metal', 0x8a8e8a, [CONDUIT.x, VENT_A.y0 - 0.12, CONDUIT.z], CONDUIT.r * 1.05, 10);
  pbox('f', 'metal', 0x6e7470, [CONDUIT.x - 0.06, 0, CONDUIT.z - 0.03], [-T, 0.16, CONDUIT.z + 0.15]);
  for (const y of [0.6, 1.3, 2.0]) pbox('f', 'metal', C.chrome, [CONDUIT.x - 0.026, y, CONDUIT.z - 0.03], [-T, y + 0.018, CONDUIT.z + 0.03]);
  cylCol([CONDUIT.x, 0, CONDUIT.z], [CONDUIT.x, VENT_A.y0 - 0.1, CONDUIT.z], CONDUIT.r, 'vent_conduit', 'metal');
  // Vent A's mouth: a galvanised liner round the hole, its grille hanging off one screw beside it.
  {
    const z0 = VENT_A.z0;
    const z1 = VENT_A.z1;
    // The liner sits inside the hole (never flush with the wall's cut faces: coplanar faces z-fight in the follow view).
    pbox('h', 'metal', 0xa8aeb4, [-T - 0.01, VENT_A.y1 - 0.012, z0], [0.005, VENT_A.y1, z1]);
    pbox('h', 'metal', 0xa8aeb4, [-T - 0.01, VENT_A.y0, z0], [0.005, VENT_A.y1 - 0.012, z0 + 0.012]);
    pbox('h', 'metal', 0xa8aeb4, [-T - 0.01, VENT_A.y0, z1 - 0.012], [0.005, VENT_A.y1 - 0.012, z1]);
    // The office's cool light in the hole: a one sided film at the outer face (render only), so the way in reads from the
    // nook floor. It fades as the camera comes within 1.6 m and is culled past the wall (attempt 1's box through the wall
    // whited out the frame when the follow camera trailed the rat in).
    {
      const film = makeVentFilm('koban_vent_a_haze', 0x8c98b4, z1 - z0 - 0.03, VENT_A.y1 - VENT_A.y0 - 0.02, [-T + 0.012, (VENT_A.y0 + VENT_A.y1 - 0.012) / 2, (z0 + z1) / 2], [-1, 0, 0]);
      geosOwn.push(film.geometry);
      kit.track(film.material as THREE.Material);
      root.add(film);
    }
    // The grille, hanging from its top north screw, swung down along the wall north of the hole.
    const gx = -T - 0.015;
    // P5-020: painted, dull (bare galvanised, its flat face mirrored the nook's two bulbs as hot spots on the sill view).
    pbox('h', 'enamel', 0x8a8e88, [gx - 0.01, VENT_A.y0 - 0.32, z1 + 0.03], [gx, VENT_A.y0 + 0.02, z1 + 0.37], [0, 0, 0]);
    for (let k = 0; k < 6; k++) pbox('h', 'enamel', 0x6a6e6a, [gx - 0.018, VENT_A.y0 - 0.3 + k * 0.055, z1 + 0.05], [gx - 0.008, VENT_A.y0 - 0.288 + k * 0.055, z1 + 0.35]);
  }
  // Vent B's mouth: the radiator's feed pipe out of the ground and through the gap, a grille bent back off the gap.
  {
    const z0 = VENT_B.z - VENT_B.w / 2;
    const z1 = VENT_B.z + VENT_B.w / 2;
    pcyl('f', 'metal', 0xa07a4a, [-0.42, 0.115, VENT_B.z + 0.05], [0.09, 0.115, VENT_B.z + 0.05], 0.014, 8);
    pcyl('f', 'metal', 0xa07a4a, [-0.42, 0, VENT_B.z + 0.05], [-0.42, 0.115, VENT_B.z + 0.05], 0.014, 8);
    psph('f', 'metal', 0xa07a4a, [-0.42, 0.115, VENT_B.z + 0.05], 0.016, 8);
    pcyl('f', 'metal', 0xa07a4a, [0.09, 0.115, VENT_B.z + 0.05], [0.09, RADIATOR.y0 + 0.05, VENT_B.z + 0.05], 0.014, 8);
    // The sleeve's rusty rim and the grille lying bent on the concrete south of the gap.
    pbox('f', 'rust', 0x7a5a40, [-T - 0.012, VENT_B.h, z0 - 0.015], [-T + 0.005, VENT_B.h + 0.015, z1 + 0.015]);
    pbox('f', 'metal', 0xb0b4b0, [-T - 0.22, 0.004, z0 - 0.3], [-T - 0.04, 0.012, z0 - 0.08], [0, 0.4, 0]);
    // Warm light inside the gap (the radiator room beyond): a soft additive film (render only).
    pbox('f', 'haze', 0xffc890, [-T + 0.01, 0.005, z0 + 0.01], [-0.005, VENT_B.h - 0.01, z1 - 0.01]);
    // P5-018: and the way out seen from inside, under the radiator: the nook's cool night in the gap (one sided, facing the
    // room, faded as the camera comes near: every vent shows where it goes).
    {
      const film = makeVentFilm('koban_vent_b_out', 0x8ca4c8, z1 - z0 - 0.02, VENT_B.h - 0.02, [-0.004, VENT_B.h / 2, VENT_B.z], [1, 0, 0]);
      geosOwn.push(film.geometry);
      kit.track(film.material as THREE.Material);
      root.add(film);
    }
  }
  // Odds in the nook: flattened boxes against the block wall (a hide), a bin, cans, puddles, a caged bulb over the wall.
  pbox('f', 'cardboard', 0xb08a5a, [NOOK.x0 + 0.02, 0, 9.2], [NOOK.x0 + 0.08, 0.9, 9.95], [0, 0, -0.22]);
  pbox('f', 'cardboard', 0xa88458, [NOOK.x0 + 0.05, 0, 9.3], [NOOK.x0 + 0.11, 0.75, 9.9], [0, 0, -0.32]);
  col([NOOK.x0, 0, 9.2], [NOOK.x0 + 0.05, 0.9, 9.95], 'nook_boxes', 'cardboard');
  {
    const lampPos: V3 = [-T - 0.12, 2.65, 7.6];
    pbox('f', 'metal', C.black, [-T - 0.02, lampPos[1] - 0.05, lampPos[2] - 0.05], [-T, lampPos[1] + 0.05, lampPos[2] + 0.05]);
    pcyl('f', 'metal', C.black, [-T - 0.02, lampPos[1], lampPos[2]], [lampPos[0], lampPos[1], lampPos[2]], 0.012, 6);
    const bulb = mesh(new THREE.SphereGeometry(0.04, 10, 8), bulbMat, [lampPos[0], lampPos[1] - 0.04, lampPos[2]], { dynamic: true });
    bulb.name = 'koban_nook_bulb';
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      pcyl('f', 'metal', C.black, [lampPos[0] + Math.cos(a) * 0.055, lampPos[1] - 0.1, lampPos[2] + Math.sin(a) * 0.055], [lampPos[0] + Math.cos(a) * 0.055, lampPos[1], lampPos[2] + Math.sin(a) * 0.055], 0.003, 4);
    }
    point([lampPos[0] - 0.1, lampPos[1] - 0.2, lampPos[2]], LIGHTS.nook, 'koban_nook');
    // A second caged bulb over the exit vent's end of the nook.
    const nb: V3 = [-T - 0.1, 2.4, NOOK.z1 - 0.5];
    pbox('f', 'metal', C.black, [-T - 0.02, nb[1] - 0.04, nb[2] - 0.04], [-T, nb[1] + 0.04, nb[2] + 0.04]);
    const bulbN = mesh(new THREE.SphereGeometry(0.035, 10, 8), bulbMat, [nb[0], nb[1], nb[2]], { dynamic: true });
    bulbN.name = 'koban_nook_bulb_n';
    point([nb[0] - 0.15, nb[1] - 0.15, nb[2]], { ...LIGHTS.nook, cd: 3.5, dist: 4.0 }, 'koban_nook_n');
  }
  // The back alley's cool glow at the nook's open south end (render and gem: dim).
  point([-0.9, 1.6, NOOK.z0 + 0.2], LIGHTS.street, 'koban_alley_glow', { practical: false });

  // ---- The duct: the insulated duct along the office's north wall, through the wall over the lobby, up into the ceiling at the
  // east wall; straps every 1.2 m; its top is route A's walk (cloth: the foil facing is quiet).
  box([DUCT.x0, DUCT.y0, DUCT.z0], [DUCT.x1, DUCT.top, DUCT.z1], foilMat, 'duct', 'cloth', { cast: true });
  box([DUCT.x1, DUCT.y0, DUCT.z0], [BLD.x1, H, DUCT.z1], foilMat, 'duct_riser', 'cloth');
  for (let x = 0.8; x < DUCT.x1 - 0.3; x += 1.2) {
    if (Math.abs(x - (W_OL.x0 + W_OL.x1) / 2) < 0.3) continue;
    pbox('h', 'metal', 0x9aa0a4, [x - 0.012, DUCT.y0 - 0.006, DUCT.z0 - 0.006], [x + 0.012, DUCT.y0, DUCT.z1 + 0.006]);
    pbox('h', 'metal', 0x9aa0a4, [x - 0.012, DUCT.y0, DUCT.z0 - 0.006], [x + 0.012, DUCT.top + 0.002, DUCT.z0]);
    pbox('h', 'metal', 0x9aa0a4, [x - 0.012, DUCT.y0, DUCT.z1], [x + 0.012, DUCT.top + 0.002, DUCT.z1 + 0.006]);
    pcyl('h', 'metal', 0x9aa0a4, [x, DUCT.top, DUCT.z0 - 0.004], [x, H, DUCT.z0 - 0.004], 0.004, 4);
    pcyl('h', 'metal', 0x9aa0a4, [x, DUCT.top, DUCT.z1 + 0.004], [x, H, DUCT.z1 + 0.004], 0.004, 4);
  }
  // Taped seams on the foil (darker bands).
  for (let x = 2.4; x < DUCT.x1; x += 2.4) pbox('h', 'cloth', 0x8a8e90, [x - 0.03, DUCT.top, DUCT.z0 - 0.003], [x + 0.03, DUCT.top + 0.002, DUCT.z1 + 0.003]);

  // ---- The ceiling pipe over the stairs (route A's balance line): out of the duct's side, south over the stairs, an elbow up
  // into the stairwell at its end; two hangers.
  pcyl('h', 'metal', 0x7a7c78, [PIPE.x, PIPE_Y, DUCT.z0 + 0.05], [PIPE.x, PIPE_Y, PIPE.z1 - 0.05], PIPE.r, 12);
  pcyl('h', 'metal', 0x7a7c78, [PIPE.x, PIPE_Y, PIPE.z1 - 0.05], [PIPE.x, STAIR.well.top, PIPE.z1 - 0.05], PIPE.r, 12);
  psph('h', 'metal', 0x7a7c78, [PIPE.x, PIPE_Y, PIPE.z1 - 0.05], PIPE.r * 1.1, 10);
  for (const z of [4.0, 3.0]) {
    pcyl('h', 'metal', C.black, [PIPE.x, PIPE_Y + PIPE.r, z], [PIPE.x, H, z], 0.004, 4);
    pbox('h', 'metal', C.black, [PIPE.x - PIPE.r - 0.004, PIPE_Y - PIPE.r - 0.004, z - 0.01], [PIPE.x + PIPE.r + 0.004, PIPE_Y - PIPE.r, z + 0.01]);
  }
  cylCol([PIPE.x, PIPE_Y, PIPE.z0], [PIPE.x, PIPE_Y, PIPE.z1], PIPE.r, 'ceiling_pipe', 'metal');

  // ---- The stairs (solid steps, vinyl treads with a dark nosing) and a solid balustrade on their open (west) side.
  for (let k = 0; k < STAIR.n; k++) {
    const [z0, z1] = stepZ(k);
    box([STAIR.x0, -0.02, z0], [STAIR.x1, stepTop(k), z1], stairMat, 'stair', 'tile');
    pbox('f', 'rubber', 0x2a2a28, [STAIR.x0 + 0.08, stepTop(k), z1 - 0.04], [STAIR.x1, stepTop(k) + 0.004, z1]);
    // A low curb on the open side (the rat stays on the treads; the lobby camera sees over it).
    box([STAIR.x0 - 0.06, stepTop(k), z0], [STAIR.x0, stepTop(k) + 0.08, z1], stairMat, 'stair_curb', 'concrete');
  }
  // The handrail on three square newel posts (drawn only: the camera's view of the treads passes between them).
  const railAt = (k: number): V3 => [STAIR.x0 - 0.03, stepTop(k) + 0.9, (stepZ(k)[0] + stepZ(k)[1]) / 2];
  for (const k of [0, 5, 10]) pbox('f', 'wood', 0x5a3a24, [STAIR.x0 - 0.055, stepTop(k) + 0.08, (stepZ(k)[0] + stepZ(k)[1]) / 2 - 0.025], [STAIR.x0 - 0.005, stepTop(k) + 0.92, (stepZ(k)[0] + stepZ(k)[1]) / 2 + 0.025]);
  pcyl('f', 'wood', 0x5a3a24, railAt(0), railAt(10), 0.022, 8);

  // ---- Doors: the front glass door (shut, rain on it), the evidence wing's steel door (shut: part 2), the interrogation and
  // camera room doors standing open against their walls, frames on every opening.
  {
    const fz = BLD.z0 + 0.012;
    const gw = FRONT_DOOR.x1 - FRONT_DOOR.x0;
    const g = mesh(new THREE.PlaneGeometry(gw - 0.1, FRONT_DOOR.h - 0.12), glassMat, [(FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, (FRONT_DOOR.h - 0.12) / 2 + 0.05, fz], { dynamic: true });
    g.name = 'koban_front_glass';
    pbox('f', 'metal', 0x9aa0a4, [FRONT_DOOR.x0, 0, BLD.z0], [FRONT_DOOR.x0 + 0.05, FRONT_DOOR.h, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0x9aa0a4, [FRONT_DOOR.x1 - 0.05, 0, BLD.z0], [FRONT_DOOR.x1, FRONT_DOOR.h, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0x9aa0a4, [FRONT_DOOR.x0, FRONT_DOOR.h - 0.06, BLD.z0], [FRONT_DOOR.x1, FRONT_DOOR.h, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0x9aa0a4, [(FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2 - 0.02, 0, BLD.z0], [(FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2 + 0.02, FRONT_DOOR.h, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0x9aa0a4, [FRONT_DOOR.x0, 0, BLD.z0], [FRONT_DOOR.x1, 0.1, BLD.z0 + 0.03]);
    for (const x of [(FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2 - 0.06, (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2 + 0.06]) pcyl('f', 'metal', C.chrome, [x, 0.8, BLD.z0 + 0.06], [x, 1.25, BLD.z0 + 0.06], 0.012, 8);
  }
  // The interrogation room's door open into the room against... standing out from the wall on its hinge (north jamb).
  box([W_IH.x0 - 0.8, 0.01, W_IH.door[1] + 0.02], [W_IH.x0 - 0.02, DOOR_H - 0.02, W_IH.door[1] + 0.06], doorMat, 'interrog_door', 'metal');
  // The camera room's door open into the room (hinged at its east jamb).
  box([W_N.cam[1] + 0.02, 0.01, W_N.z1 + 0.02], [W_N.cam[1] + 0.06, DOOR_H - 0.02, W_N.z1 + 0.8], doorMat, 'camroom_door', 'metal');
  // Frames (painted steel) round the inner doorways.
  const frame = (axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number): void => {
    const f = 0.04;
    if (axis === 'x') {
      pbox('f', 'enamel', 0x6a706c, [a0 - f, 0, t0 - 0.01], [a0, DOOR_H + f, t1 + 0.01]);
      pbox('f', 'enamel', 0x6a706c, [a1, 0, t0 - 0.01], [a1 + f, DOOR_H + f, t1 + 0.01]);
      pbox('f', 'enamel', 0x6a706c, [a0, DOOR_H, t0 - 0.01], [a1, DOOR_H + f, t1 + 0.01]);
    } else {
      pbox('f', 'enamel', 0x6a706c, [t0 - 0.01, 0, a0 - f], [t1 + 0.01, DOOR_H + f, a0]);
      pbox('f', 'enamel', 0x6a706c, [t0 - 0.01, 0, a1], [t1 + 0.01, DOOR_H + f, a1 + f]);
      pbox('f', 'enamel', 0x6a706c, [t0 - 0.01, DOOR_H, a0], [t1 + 0.01, DOOR_H + f, a1]);
    }
  };
  frameOf.f = frame;
  frame('x', W_S.office[0], W_S.office[1], W_S.z0, W_S.z1);
  frame('x', W_S.lobby[0], W_S.lobby[1], W_S.z0, W_S.z1);
  frame('x', W_N.cam[0], W_N.cam[1], W_N.z0, W_N.z1);
  frame('x', W_N.evidence[0], W_N.evidence[1], W_N.z0, W_N.z1);
  frame('z', W_IH.door[0], W_IH.door[1], W_IH.x0, W_IH.x1);
  frame('z', W_OL.door[0], W_OL.door[1], W_OL.x0, W_OL.x1);

  // ---- The office: the desk island (six steel desks, two rows back to back), Mori's corner desk, the chairs, the clutter.
  const deskTops: Array<{ x0: number; z0: number; front: 1 | -1 }> = [];
  const desk = (x0: number, z0: number, front: 1 | -1, tag: string): void => {
    const x1 = x0 + DESK.w;
    const z1 = z0 + DESK.d;
    deskTops.push({ x0, z0, front });
    box([x0, DESK.top - 0.03, z0], [x1, DESK.top, z1], deskTopMat, `${tag}_top`, 'wood', { cast: true });
    const L = DESK.leg;
    for (const lx of [x0 + 0.02, x1 - 0.02 - L]) {
      for (const lz of [z0 + 0.02, z1 - 0.02 - L]) {
        pbox('f', 'enamel', C.steel, [lx, 0, lz], [lx + L, DESK.top - 0.03, lz + L]);
        col([lx, 0, lz], [lx + L, DESK.top - 0.03, lz + L], `${tag}_leg`, 'metal');
      }
    }
    // The modesty panel on the back (the side away from the chair), a drawer box under the top on the right.
    const back = front === -1 ? z1 - 0.03 : z0;
    pbox('f', 'enamel', C.steel, [x0 + 0.05, DESK.panelY0, back], [x1 - 0.05, DESK.top - 0.03, back + 0.03]);
    col([x0 + 0.05, DESK.panelY0, back], [x1 - 0.05, DESK.top - 0.03, back + 0.03], `${tag}_panel`, 'metal');
    const dx0 = x1 - 0.5;
    pbox('f', 'enamel', C.steelDark, [dx0, DESK.top - 0.18, z0 + 0.05], [x1 - 0.05, DESK.top - 0.03, z1 - 0.05]);
    const fz = front === -1 ? z0 + 0.045 : z1 - 0.045;
    pbox('f', 'metal', C.chrome, [dx0 + 0.15, DESK.top - 0.12, Math.min(fz, fz + front * 0.012)], [dx0 + 0.3, DESK.top - 0.105, Math.max(fz, fz + front * 0.012)]);
    col([dx0, DESK.top - 0.18, z0 + 0.05], [x1 - 0.05, DESK.top - 0.03, z1 - 0.05], `${tag}_drawer`, 'metal');
  };
  // P5-019: a chair a man sits on (the desk sitter's, Mori's) has no collider: the human navmesh must reach its seat (a solid
  // chair is an obstacle, and its nearest walkable point lies 0.46 m off, out of the sitting reach).
  const chair = (x: number, z: number, yaw: number, tag: string, solid = true): void => {
    const seat = 0.46;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    pcyl('f', 'metal', C.black, [x, 0.06, z], [x, seat - 0.04, z], 0.022, 8);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + yaw;
      // A spoke from the stem out to its caster (the box turned about its own middle, so its middle sits half way out).
      const mx = x + Math.sin(a) * 0.13;
      const mz = z + Math.cos(a) * 0.13;
      pbox('f', 'plastic', 0x4a4e54, [mx - 0.012, 0.03, mz - 0.13], [mx + 0.012, 0.05, mz + 0.13], [0, a, 0]);
      // P5-020: a twin wheel caster on a short fork (it read as a dark ball at rat height).
      const cx = x + Math.sin(a) * 0.26;
      const cz = z + Math.cos(a) * 0.26;
      const ax = Math.cos(a) * 0.011;
      const az = -Math.sin(a) * 0.011;
      pcyl('f', 'plastic', 0x5c6066, [cx - ax, 0.017, cz - az], [cx + ax, 0.017, cz + az], 0.017, 10);
      pbox('f', 'metal', 0x8a8e92, [cx - 0.006, 0.017, cz - 0.006], [cx + 0.006, 0.034, cz + 0.006]);
    }
    // P5-020: a mid grey blue weave seat on a pale plastic shell (the old dark navy read as a flat dark box).
    pbox('f', 'cloth', 0x4a5464, [x - 0.23, seat - 0.02, z - 0.23], [x + 0.23, seat + 0.03, z + 0.23], [0, yaw, 0]);
    pbox('f', 'plastic', 0x6a6e72, [x - 0.235, seat - 0.055, z - 0.235], [x + 0.235, seat - 0.02, z + 0.235], [0, yaw, 0]);
    pbox('f', 'cloth', 0x4a5464, [x - 0.22 - s * 0.24, seat + 0.1, z - 0.03 - c * 0.24], [x + 0.22 - s * 0.24, seat + 0.5, z + 0.03 - c * 0.24], [0, yaw, 0]);
    if (!solid) return;
    col([x - 0.2, seat - 0.05, z - 0.2], [x + 0.2, seat + 0.03, z + 0.2], `${tag}_seat`, 'cloth');
    col([x - 0.03, 0, z - 0.03], [x + 0.03, seat - 0.05, z + 0.03], `${tag}_stem`, 'metal');
  };
  for (const [i, x0] of ISLAND.xs.entries()) {
    desk(x0, ISLAND.zS, -1, `desk_s${i}`);
    desk(x0, ISLAND.zN, 1, `desk_n${i}`);
    chair(x0 + 0.62, ISLAND.zS - 0.38, 0, `chair_s${i}`, i !== 1);
    chair(x0 + 0.78, ISLAND.zN + DESK.d + 0.38, Math.PI + 0.3 * (i - 1), `chair_n${i}`);
  }
  // Mori's desk (its pedestal drawer, P5-018) is built with the evidence wing (`wing.ts`); his chair pushed back west of it.
  chair(MORI_CHAIR.x, MORI_CHAIR.z, 0.2, 'chair_mori', false);
  // P5-020: the worn carpet square in Mori's corner (drawn only, 4 mm of pile: the rat's claws go soft on it, `foleySpots`).
  {
    const c = mesh(tiledBox(CARPET.x1 - CARPET.x0, 0.004, CARPET.z1 - CARPET.z0, tileForMaterial(carpetMat)), carpetMat, [(CARPET.x0 + CARPET.x1) / 2, 0.002, (CARPET.z0 + CARPET.z1) / 2]);
    c.name = 'koban_carpet';
    pbox('f', 'cloth', 0x3a3c38, [CARPET.x0 - 0.01, 0, CARPET.z0 - 0.01], [CARPET.x1 + 0.01, 0.003, CARPET.z0 + 0.02]);
    pbox('f', 'cloth', 0x3a3c38, [CARPET.x0 - 0.01, 0, CARPET.z1 - 0.02], [CARPET.x1 + 0.01, 0.003, CARPET.z1 + 0.01]);
  }

  // Desk clutter (the small detail rule): files and folder stacks, papers, mugs, a phone, a base radio, pen cups, a stamp pad.
  const smalls = smallsEarly;
  const Y = DESK.top;
  const mug = (x: number, z: number, color: number, coffee = true): void => {
    pcyl('f', 'plastic', color, [x, Y, z], [x, Y + 0.09, z], 0.038, 12, 0.035);
    pcyl('f', 'plastic', coffee ? 0x2a1608 : color, [x, Y + 0.075, z], [x, Y + 0.082, z], 0.034, 10);
    pbox('f', 'plastic', color, [x + 0.036, Y + 0.02, z - 0.006], [x + 0.058, Y + 0.07, z + 0.006]);
    smalls.push({ id: 'mug', pos: [x, Y, z] });
  };
  const folders = (x: number, z: number, n: number, yaw: number): void => {
    for (let k = 0; k < n; k++) {
      const c = k % 3 === 0 ? C.manila : k % 3 === 1 ? 0x3a5a8a : 0xb8b0a0;
      pbox('f', 'paper', c, [x - 0.12, Y + k * 0.012, z - 0.16], [x + 0.12, Y + (k + 1) * 0.012, z + 0.16], [0, yaw + (k % 2) * 0.06, 0]);
    }
    smalls.push({ id: 'folders', pos: [x, Y, z] });
  };
  const papers = (x: number, z: number, yaw: number): void => {
    pbox('f', 'paper', C.paper, [x - 0.105, Y, z - 0.148], [x + 0.105, Y + 0.004, z + 0.148], [0, yaw, 0]);
    smalls.push({ id: 'papers', pos: [x, Y, z] });
  };
  const phone = (x: number, z: number): void => {
    pbox('f', 'plastic', 0x2a2c30, [x - 0.1, Y, z - 0.09], [x + 0.1, Y + 0.05, z + 0.09], [0.18, 0, 0]);
    pbox('f', 'plastic', 0x2a2c30, [x - 0.11, Y + 0.055, z - 0.03], [x + 0.11, Y + 0.085, z + 0.02]);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) pbox('f', 'plastic', 0xd8d4c8, [x - 0.04 + j * 0.03, Y + 0.052, z - 0.06 + k * 0.025], [x - 0.025 + j * 0.03, Y + 0.056, z - 0.048 + k * 0.025]);
    smalls.push({ id: 'phone', pos: [x, Y, z] });
  };
  const radio = (x: number, z: number, yaw: number): void => {
    // A base station radio: a grey box, a speaker grille, two knobs, a red channel read out, the whip antenna; its hand mic.
    pbox('f', 'enamel', 0x4a4e50, [x - 0.15, Y, z - 0.11], [x + 0.15, Y + 0.09, z + 0.11], [0, yaw, 0]);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const at = (s: number, u: number): [number, number] => [x + fx * 0.112 + Math.cos(yaw) * s, z + fz * 0.112 - Math.sin(yaw) * s + u * 0];
    for (const s of [-0.08, -0.04]) {
      const [kx, kz] = at(s, 0);
      pcyl('f', 'plastic', C.black, [kx, Y + 0.045, kz], [kx + fx * 0.018, Y + 0.045, kz + fz * 0.018], 0.012, 10);
    }
    const [gx, gz] = at(0.07, 0);
    pbox('f', 'metal', 0x2a2a2a, [gx - 0.05, Y + 0.02, gz - 0.005], [gx + 0.05, Y + 0.07, gz + 0.005], [0, yaw, 0]);
    const [rx, rz] = at(0.0, 0);
    pbox('f', 'glow', 0xc03018, [rx - 0.025, Y + 0.06, rz - 0.003], [rx + 0.025, Y + 0.075, rz + 0.003], [0, yaw, 0]);
    pcyl('f', 'metal', 0x2a2a2a, [x - fx * 0.08, Y + 0.09, z - fz * 0.08], [x - fx * 0.08 + 0.02, Y + 0.42, z - fz * 0.08], 0.003, 4);
    pbox('f', 'plastic', C.black, [x + 0.2, Y, z - 0.03], [x + 0.26, Y + 0.035, z + 0.06], [0, 0.4, 0]);
    smalls.push({ id: 'radio', pos: [x, Y, z] });
  };
  const penCup = (x: number, z: number): void => {
    pcyl('f', 'metal', 0x6a6e70, [x, Y, z], [x, Y + 0.1, z], 0.03, 10);
    pcyl('f', 'plastic', 0x1a3a8a, [x - 0.01, Y + 0.05, z], [x - 0.016, Y + 0.17, z + 0.01], 0.004, 5);
    pcyl('f', 'plastic', C.red, [x + 0.01, Y + 0.05, z + 0.005], [x + 0.02, Y + 0.16, z - 0.004], 0.004, 5);
    smalls.push({ id: 'pens', pos: [x, Y, z] });
  };
  // P7-243 (audit row 10): a flat monitor (a dim standby screen), a keyboard and mouse, an in tray, on two of the six desks.
  const monitor = (x: number, z: number, face: 1 | -1): void => {
    pbox('f', 'plastic', 0x2a2c30, [x - 0.1, Y, z - 0.08], [x + 0.1, Y + 0.012, z + 0.08]);
    pbox('f', 'plastic', 0x2a2c30, [x - 0.025, Y + 0.012, z - 0.015 - face * 0.03], [x + 0.025, Y + 0.24, z + 0.015 - face * 0.03]);
    const zf = z;
    pbox('f', 'plastic', 0x34373c, [x - 0.25, Y + 0.17, zf - 0.02], [x + 0.25, Y + 0.48, zf + 0.02], [-face * 0.08, 0, 0]);
    pbox('f', 'glow', 0x16222c, [x - 0.232, Y + 0.186, zf + face * 0.021 - 0.001], [x + 0.232, Y + 0.464, zf + face * 0.021 + 0.001], [-face * 0.08, 0, 0]);
    pbox('f', 'glow', 0x2a8040, [x + 0.21, Y + 0.176, zf + face * 0.021 - 0.001], [x + 0.216, Y + 0.18, zf + face * 0.021 + 0.002], [-face * 0.08, 0, 0]);
    smalls.push({ id: 'monitor', pos: [x, Y, z] });
  };
  const keyboard = (x: number, z: number, face: 1 | -1, mouseX: number): void => {
    pbox('f', 'plastic', 0xd4d0c4, [x - 0.22, Y, z - 0.075], [x + 0.22, Y + 0.022, z + 0.075]);
    // Five rows of keys (the row nearest the user is the space bar row, shorter).
    for (let k = 0; k < 5; k++) {
      const kz = z - face * (0.05 - k * 0.025);
      pbox('f', 'plastic', 0x9a968a, [x - (k === 4 ? 0.1 : 0.2), Y + 0.022, kz - 0.009], [x + (k === 4 ? 0.1 : 0.2), Y + 0.028, kz + 0.009]);
    }
    psph('f', 'plastic', 0xd4d0c4, [mouseX, Y + 0.012, z + face * 0.01], 0.03, 10, [0.7, 0.42, 1]);
    pcyl('f', 'plastic', 0x2a2c30, [mouseX, Y + 0.004, z - face * 0.02], [mouseX - 0.02, Y + 0.004, z - face * 0.3], 0.003, 4);
  };
  const inTray = (x: number, z: number, yaw: number, sheets: number): void => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
    pbox('f', 'plastic', 0x3a4a5a, [x - 0.13, Y, z - 0.17], [x + 0.13, Y + 0.006, z + 0.17], [0, yaw, 0]);
    for (const u of [-1, 1]) {
      const [px, pz] = at(u * 0.126, 0);
      pbox('f', 'plastic', 0x3a4a5a, [px - 0.004, Y, pz - 0.17], [px + 0.004, Y + 0.05, pz + 0.17], [0, yaw, 0]);
    }
    const [bx, bz] = at(0, -0.166);
    pbox('f', 'plastic', 0x3a4a5a, [bx - 0.13, Y, bz - 0.004], [bx + 0.13, Y + 0.05, bz + 0.004], [0, yaw, 0]);
    for (let k = 0; k < sheets; k++) pbox('f', 'paper', k % 3 === 2 ? C.manila : C.paper, [x - 0.105, Y + 0.006 + k * 0.004, z - 0.148], [x + 0.105, Y + 0.01 + k * 0.004, z + 0.148], [0, yaw + (k % 2 ? 0.05 : -0.04), 0]);
    smalls.push({ id: 'in_tray', pos: [x, Y, z] });
  };
  // Island south row (chairs south: the front edge is z0).
  monitor(1.36, ISLAND.zS + 0.52, -1);
  keyboard(1.36, ISLAND.zS + 0.2, -1, 1.66);
  folders(0.97, ISLAND.zS + 0.33, 5, 0.1);
  mug(1.75, ISLAND.zS + 0.18, 0xe8e0d0);
  papers(2.05, ISLAND.zS + 0.35, -0.2);
  radio(2.9, ISLAND.zS + 0.4, Math.PI);
  mug(3.35, ISLAND.zS + 0.16, 0x3a5a8a);
  phone(4.1, ISLAND.zS + 0.4);
  folders(4.6, ISLAND.zS + 0.32, 7, -0.15);
  // Island north row (chairs north: the front edge is z1).
  monitor(1.45, ISLAND.zN + 0.17, 1);
  keyboard(1.45, ISLAND.zN + 0.5, 1, 1.78);
  inTray(1.0, ISLAND.zN + 0.22, 0.15, 6);
  papers(1.92, ISLAND.zN + 0.28, 0.3);
  penCup(2.0, ISLAND.zN + 0.55);
  folders(2.75, ISLAND.zN + 0.4, 3, 0.4);
  mug(3.2, ISLAND.zN + 0.52, 0xc8b898);
  phone(3.85, ISLAND.zN + 0.35);
  papers(4.45, ISLAND.zN + 0.45, -0.4);
  mug(4.75, ISLAND.zN + 0.55, 0xe8e0d0);
  // Mori's desk: piled files, a cold coffee, an ashtray, the desk lamp (amber).
  folders(MORI_DESK.x0 + 0.3, MORI_DESK.z0 + 0.35, 9, 0.2);
  mug(MORI_DESK.x0 + 0.75, MORI_DESK.z0 + 0.2, 0xe8e0d0);
  pcyl('f', 'glass', 0x5a6068, [MORI_DESK.x0 + 1.0, Y, MORI_DESK.z0 + 0.25], [MORI_DESK.x0 + 1.0, Y + 0.02, MORI_DESK.z0 + 0.25], 0.05, 12, 0.055);
  const deskLamp = (x: number, z: number, name: string): void => {
    pcyl('f', 'enamel', 0x2a3a30, [x, Y, z], [x, Y + 0.02, z], 0.07, 14, 0.08);
    pcyl('f', 'metal', C.chrome, [x, Y + 0.02, z], [x + 0.08, Y + 0.36, z - 0.02], 0.008, 6);
    pcyl('f', 'enamel', 0x2a3a30, [x + 0.08, Y + 0.33, z - 0.02], [x + 0.2, Y + 0.28, z - 0.02], 0.08, 14, 0.03);
    point([x + 0.17, Y + 0.24, z - 0.02], LIGHTS.desk, `koban_${name}`);
    smalls.push({ id: 'lamp', pos: [x, Y, z] });
  };
  deskLamp(MORI_DESK.x1 - 0.25, MORI_DESK.z0 + 0.5, 'lamp_mori');
  deskLamp(ISLAND.xs[0] + 0.25, ISLAND.zN + 0.55, 'lamp_island');
  // P5-019: the low steel cabinet under the south wall east of the second window (Mori's coffee run): an electric kettle on its
  // base, a coffee jar, a sugar tin, two mugs, a stack of paper cups.
  box([KETTLE.x0, 0, KETTLE.z0], [KETTLE.x1, KETTLE.top - 0.03, KETTLE.z1], steelPaint, 'kettle_cabinet', 'metal', { cast: true });
  box([KETTLE.x0 - 0.01, KETTLE.top - 0.03, KETTLE.z0], [KETTLE.x1 + 0.01, KETTLE.top, KETTLE.z1 + 0.01], deskTopMat, 'kettle_cabinet_top', 'wood');
  pbox('f', 'metal', C.chrome, [KETTLE.x0 + 0.15, 0.3, KETTLE.z1 - 0.004], [KETTLE.x0 + 0.3, 0.32, KETTLE.z1 + 0.012]);
  {
    const K = KETTLE.top;
    const kx = KETTLE.x0 + 0.14;
    const kz = (KETTLE.z0 + KETTLE.z1) / 2;
    pcyl('f', 'plastic', C.black, [kx, K, kz], [kx, K + 0.025, kz], 0.08, 14);
    pcyl('f', 'plastic', 0xe8e4dc, [kx, K + 0.025, kz], [kx, K + 0.21, kz], 0.07, 14, 0.06);
    pcyl('f', 'plastic', C.black, [kx, K + 0.21, kz], [kx, K + 0.225, kz], 0.045, 10);
    pbox('f', 'plastic', C.black, [kx - 0.018, K + 0.08, kz - 0.1], [kx + 0.018, K + 0.2, kz - 0.06]);
    pcyl('f', 'plastic', 0xe8e4dc, [kx, K + 0.17, kz + 0.06], [kx, K + 0.2, kz + 0.1], 0.016, 8, 0.01);
    pcyl('f', 'glass', 0x4a2a14, [kx + 0.15, K, kz - 0.06], [kx + 0.15, K + 0.12, kz - 0.06], 0.04, 12);
    pcyl('f', 'plastic', 0xb02a20, [kx + 0.15, K + 0.12, kz - 0.06], [kx + 0.15, K + 0.14, kz - 0.06], 0.042, 12);
    pcyl('f', 'metal', 0xc8c0a8, [kx + 0.26, K, kz - 0.08], [kx + 0.26, K + 0.09, kz - 0.08], 0.035, 12);
    for (const [dx, dz, c] of [[0.24, 0.07, 0xe8e0d0], [0.33, 0.02, 0x3a5a8a]] as const) {
      pcyl('f', 'plastic', c, [kx + dx, K, kz + dz], [kx + dx, K + 0.09, kz + dz], 0.036, 12, 0.033);
      pbox('f', 'plastic', c, [kx + dx + 0.034, K + 0.02, kz + dz - 0.006], [kx + dx + 0.055, K + 0.07, kz + dz + 0.006]);
    }
    pcyl('f', 'paper', 0xf0ece0, [KETTLE.x1 - 0.06, K, kz + 0.1], [KETTLE.x1 - 0.06, K + 0.12, kz + 0.1], 0.032, 10, 0.026);
    smalls.push({ id: 'kettle', pos: [kx, K, kz] });
  }

  let fanBlades: THREE.Mesh | null = null;
  // ---- The file aisle: row A (its 12 cm gap a hide) and row B against the north wall, grey 4 drawer cabinets.
  // P7-298: each cabinet reads as one at rat height: a dark toe kick, four drawer fronts proud of the carcass with a stepped
  // bevel (a raised field, a pale top lip, a dark bottom hem), a bar pull on a dark back plate, a chrome card holder with a
  // cream card (pencil strokes, no readable text), a lock in the top drawer, a seam between cabinets and a lip along the top.
  const cabinets = (x0: number, x1: number, z0: number, z1: number, faceZ: number, tag: string): void => {
    box([x0, 0, z0], [x1, FILES.top, z1], steelPaint, tag, 'metal', { cast: true });
    const n = Math.max(1, Math.round((x1 - x0) / 0.47));
    const w = (x1 - x0) / n;
    const out = faceZ > (z0 + z1) / 2 ? 1 : -1;
    /** A box on the face: x span, y span, depth off the face (d0 to d1, metres out). */
    const fb = (mat: PropMatId, color: number, xa: number, xb: number, ya: number, yb: number, d0: number, d1: number): void =>
      pbox('f', mat, color, [xa, ya, Math.min(faceZ + out * d0, faceZ + out * d1)], [xb, yb, Math.max(faceZ + out * d0, faceZ + out * d1)]);
    // The toe kick (dark, the whole run) and the lip along the top front edge.
    fb('enamel', 0x2e3331, x0 + 0.004, x1 - 0.004, 0, 0.07, 0, 0.002);
    fb('enamel', 0xb4bdb7, x0, x1, FILES.top - 0.018, FILES.top, 0, 0.005);
    const H = 0.31;
    for (let i = 0; i < n; i++) {
      const cx = x0 + (i + 0.5) * w;
      // The seam between two cabinets of a run.
      if (i > 0) fb('enamel', 0x2e3331, x0 + i * w - 0.004, x0 + i * w + 0.004, 0.07, FILES.top - 0.018, 0, 0.002);
      for (let d = 0; d < 4; d++) {
        const ya = 0.08 + d * H;
        const yb = ya + H;
        const xa = cx - w / 2 + 0.012;
        const xb = cx + w / 2 - 0.012;
        // The gap under the front (a dark groove), the front, its raised field, the top lip and bottom hem.
        fb('enamel', 0x343a37, xa - 0.006, xb + 0.006, ya - 0.006, ya + 0.004, 0, 0.002);
        fb('enamel', 0x9aa49e, xa, xb, ya + 0.004, yb - 0.006, 0, 0.006);
        fb('enamel', 0xa7b1ab, xa + 0.02, xb - 0.02, ya + 0.024, yb - 0.026, 0.006, 0.009);
        fb('enamel', 0xc4ccc7, xa, xb, yb - 0.012, yb - 0.006, 0.006, 0.0075);
        fb('enamel', 0x6c7671, xa, xb, ya + 0.004, ya + 0.01, 0.006, 0.0075);
        // The bar pull on its dark plate.
        const py = ya + 0.2;
        fb('metal', 0x2a2e2d, cx - 0.075, cx + 0.075, py - 0.018, py + 0.018, 0.009, 0.012);
        fb('metal', C.chrome, cx - 0.062, cx - 0.05, py - 0.006, py + 0.006, 0.012, 0.026);
        fb('metal', C.chrome, cx + 0.05, cx + 0.062, py - 0.006, py + 0.006, 0.012, 0.026);
        fb('metal', 0x9ca2a6, cx - 0.065, cx + 0.065, py - 0.008, py + 0.008, 0.02, 0.03);
        // The card holder over the pull: a chrome frame, the card, two short pencil strokes on every other card.
        const cy = ya + 0.25;
        fb('metal', 0x8a9094, cx - 0.05, cx + 0.05, cy - 0.019, cy + 0.019, 0.009, 0.011);
        fb('paper', 0xece6d4, cx - 0.043, cx + 0.043, cy - 0.013, cy + 0.013, 0.011, 0.0118);
        if ((i + d) % 2 === 0) {
          fb('paper', 0x4a4c56, cx - 0.032, cx + 0.012, cy + 0.002, cy + 0.005, 0.0118, 0.0122);
          fb('paper', 0x4a4c56, cx - 0.032, cx - 0.004, cy - 0.006, cy - 0.003, 0.0118, 0.0122);
        }
        // The lock in the top drawer's corner.
        if (d === 3) {
          const ly = yb - 0.045;
          const lx = xb - 0.04;
          pcyl('f', 'metal', C.chrome, [lx, ly, faceZ + out * 0.008], [lx, ly, faceZ + out * 0.016], 0.011, 10);
          fb('metal', 0x2a2e2d, lx - 0.0015, lx + 0.0015, ly - 0.006, ly + 0.006, 0.016, 0.0165);
        }
      }
    }
  };
  cabinets(FILES.x0, FILES.gap[0], FILES.aZ[0], FILES.aZ[1], FILES.aZ[1], 'files_a');
  cabinets(FILES.gap[1], FILES.x1, FILES.aZ[0], FILES.aZ[1], FILES.aZ[1], 'files_a');
  cabinets(FILES.x0, FILES.x1, FILES.bZ[0], FILES.bZ[1], FILES.bZ[0], 'files_b');
  // File boxes stacked across the aisle's east end (route B hops over them), lids and labels.
  box([FILE_BOXES.x0, 0, FILES.aZ[1]], [FILE_BOXES.x1, FILE_BOXES.top, FILES.bZ[0]], kit.surface({ texture: 'tex_cardboard', wet: false, tint: 0xc8b090 }), 'file_boxes', 'cardboard', { cast: true });
  for (const z of [FILES.aZ[1] + 0.3, FILES.aZ[1] + 0.62]) pbox('f', 'cardboard', 0xa88a60, [FILE_BOXES.x0 - 0.004, 0.02, z - 0.005], [FILE_BOXES.x1 + 0.004, FILE_BOXES.top - 0.02, z + 0.005]);
  pbox('f', 'paper', 0xece6d4, [FILE_BOXES.x0 - 0.003, 0.12, FILES.aZ[1] + 0.08], [FILE_BOXES.x0, 0.2, FILES.aZ[1] + 0.22]);
  pbox('f', 'paper', 0xece6d4, [FILE_BOXES.x0 - 0.003, 0.12, FILES.aZ[1] + 0.4], [FILE_BOXES.x0, 0.2, FILES.aZ[1] + 0.54]);
  // On the cabinets: binders, a box of files, a dusty plant.
  pbox('f', 'cardboard', 0xb08a5a, [FILES.x0 + 0.6, FILES.top, FILES.aZ[0] + 0.05], [FILES.x0 + 0.95, FILES.top + 0.25, FILES.aZ[0] + 0.3]);
  for (let k = 0; k < 6; k++) pbox('f', 'plastic', k % 2 ? 0x2a4a8a : 0x8a2a2a, [FILES.x1 - 0.7 + k * 0.07, FILES.top, FILES.bZ[0] + 0.08], [FILES.x1 - 0.645 + k * 0.07, FILES.top + 0.3, FILES.bZ[0] + 0.36]);
  smalls.push({ id: 'binders', pos: [FILES.x1 - 0.5, FILES.top, FILES.bZ[0] + 0.2] });
  // The data cable strung over the aisle's west end (a balance line), its ties on the cabinet tops.
  pcyl('f', 'plastic', 0x2a2c30, [CABLE.x, FILES.top - CABLE.r, FILES.aZ[1] - 0.3], [CABLE.x, FILES.top - CABLE.r, FILES.bZ[0] + 0.3], CABLE.r, 6);
  pcyl('f', 'plastic', 0x2a2c30, [CABLE.x, FILES.top - CABLE.r, FILES.aZ[1] - 0.3], [CABLE.x, 0.02, FILES.aZ[0] - 0.02], CABLE.r, 6);
  // The ceiling fan over the aisle: a downrod, the motor, four blades, a light bowl (its pull chain is the swing cord).
  {
    const y = FAN.body;
    pcyl('h', 'metal', 0x8a8478, [FAN.x, y + 0.08, FAN.z], [FAN.x, H, FAN.z], 0.012, 8);
    pcyl('h', 'enamel', 0x8a8478, [FAN.x, y, FAN.z], [FAN.x, y + 0.1, FAN.z], 0.09, 16, 0.07);
    // P5-020: the four blades turn slowly (one mesh about the downrod, render only: never a bake target or a collider).
    const blades: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const b = new THREE.BoxGeometry(0.4, 0.008, 0.11);
      b.translate(0.3, 0, 0);
      b.rotateY((k / 4) * Math.PI * 2 + 0.4);
      blades.push(b);
    }
    const bladeGeo = mergeGeometries(blades);
    for (const b of blades) b.dispose();
    // The prop surfaces draw with vertex colours (`PartBuilder`): the blades' wood tint as one.
    const wc = new THREE.Color(C.wood);
    const nb = bladeGeo.getAttribute('position').count;
    bladeGeo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: nb * 3 }, (_, i) => (i % 3 === 0 ? wc.r : i % 3 === 1 ? wc.g : wc.b)), 3));
    fanBlades = mesh(bladeGeo, propKit.material('wood'), [FAN.x, y + 0.074, FAN.z], { dynamic: true });
    fanBlades.name = 'koban_fan_blades';
    psph('h', 'glass', 0xe8dcc0, [FAN.x, y - 0.005, FAN.z], 0.06, 12, [1, 0.55, 1]);
  }

  // ---- The coat stand by the hall door (a hide among the coats).
  {
    const { x, z } = COAT_STAND;
    pcyl('f', 'wood', C.wood, [x, 0.03, z], [x, 1.78, z], 0.02, 8);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.3;
      pbox('f', 'wood', C.wood, [x - 0.01, 0.008, z - 0.01], [x + 0.01, 0.03, z + 0.24], [0, a, 0]);
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      pcyl('f', 'wood', C.wood, [x, 1.65, z], [x + Math.sin(a) * 0.12, 1.72, z + Math.cos(a) * 0.12], 0.008, 5);
    }
    // Two coats and a cap hanging; the long coat reaches 0.3 m off the floor.
    pbox('f', 'cloth', 0x2a3240, [x - 0.2, 0.3, z - 0.2], [x + 0.06, 1.62, z - 0.03], [0, 0.2, 0.04]);
    pbox('f', 'cloth', 0x5a4a38, [x - 0.02, 0.62, z + 0.03], [x + 0.2, 1.62, z + 0.18], [0, -0.3, -0.04]);
    pcyl('f', 'cloth', 0x1c2a4a, [x + 0.08, 1.7, z + 0.05], [x + 0.08, 1.78, z + 0.05], 0.09, 12, 0.1);
    col([x - 0.02, 0, z - 0.02], [x + 0.02, 1.78, z + 0.02], 'coat_stand', 'wood');
  }

  // ---- The rain windows in the office's south wall: a glass pane on the wall (the street at night), a frame, a sill, half
  // drawn blinds, the rain drops sliding (only in rain).
  const WINDOWS = [{ x0: 1.0, x1: 2.6 }, { x0: 3.4, x1: 5.0 }] as const;
  const WIN = { y0: 0.95, y1: 2.1 } as const;
  for (const w of WINDOWS) {
    const cx = (w.x0 + w.x1) / 2;
    const ww = w.x1 - w.x0;
    const g = mesh(new THREE.PlaneGeometry(ww, WIN.y1 - WIN.y0), glassMat, [cx, (WIN.y0 + WIN.y1) / 2, BLD.z0 + 0.012], { dynamic: true });
    g.name = 'koban_window_glass';
    pbox('f', 'metal', 0xa0a4a8, [w.x0 - 0.05, WIN.y0 - 0.05, BLD.z0], [w.x1 + 0.05, WIN.y0, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0xa0a4a8, [w.x0 - 0.05, WIN.y1, BLD.z0], [w.x1 + 0.05, WIN.y1 + 0.05, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0xa0a4a8, [w.x0 - 0.05, WIN.y0, BLD.z0], [w.x0, WIN.y1, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0xa0a4a8, [w.x1, WIN.y0, BLD.z0], [w.x1 + 0.05, WIN.y1, BLD.z0 + 0.03]);
    pbox('f', 'metal', 0xa0a4a8, [cx - 0.02, WIN.y0, BLD.z0], [cx + 0.02, WIN.y1, BLD.z0 + 0.03]);
    pbox('f', 'enamel', 0xc8c4b8, [w.x0 - 0.08, WIN.y0 - 0.06, BLD.z0], [w.x1 + 0.08, WIN.y0 - 0.03, BLD.z0 + 0.14]);
    // Venetian blinds over the top third, the bottom slat crooked.
    for (let k = 0; k < 8; k++) {
      const y = WIN.y1 - 0.03 - k * 0.045;
      pbox('f', 'plastic', 0xd8d4c8, [w.x0 + 0.02, y - 0.004, BLD.z0 + 0.045], [w.x1 - 0.02, y, BLD.z0 + 0.085], [k === 7 ? 0.5 : 0.25, 0, k === 7 ? 0.03 : 0]);
    }
    pbox('f', 'plastic', 0xd8d4c8, [w.x0 + 0.02, WIN.y1 - 0.02, BLD.z0 + 0.04], [w.x1 - 0.02, WIN.y1 + 0.02, BLD.z0 + 0.09]);
  }
  // Rain drops on the panes (the front door's too): a few dozen that slide and hold.
  const panes = [...WINDOWS.map((w) => ({ cx: (w.x0 + w.x1) / 2, w: w.x1 - w.x0, y0: WIN.y0, h: WIN.y1 - WIN.y0 })), { cx: (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, w: FRONT_DOOR.x1 - FRONT_DOOR.x0 - 0.12, y0: 0.15, h: FRONT_DOOR.h - 0.3 }];
  const DROPS = rainy ? 34 * panes.length : 0;
  const dropGeo = new THREE.PlaneGeometry(0.011, 0.028);
  geosOwn.push(dropGeo);
  const dropMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x9ab8e8, transparent: true, opacity: 0.38, depthWrite: false }));
  const drops = new THREE.InstancedMesh(dropGeo, dropMat, Math.max(1, DROPS));
  drops.count = DROPS;
  drops.frustumCulled = false;
  drops.renderOrder = 3;
  drops.name = 'koban_rain_drops';
  root.add(drops);
  const dropRng = createRng(611);
  const dropState = Array.from({ length: DROPS }, (_, i) => {
    const p = panes[i % panes.length] as (typeof panes)[number];
    return { p, x: (dropRng() - 0.5) * (p.w - 0.06), y: dropRng() * p.h, v: 0.004 + dropRng() * 0.03, s: 0.5 + dropRng() * 0.9, hold: dropRng() * 3 };
  });
  const dm = new THREE.Matrix4();
  const dq = new THREE.Quaternion();
  const dv = new THREE.Vector3();
  const ds = new THREE.Vector3();
  const writeDrops = (dt: number): void => {
    for (const d of dropState) {
      if (d.hold > 0) d.hold -= dt;
      else {
        d.y -= d.v * dt;
        if (dropRng() < 0.002) d.hold = 0.8 + dropRng() * 2;
        if (d.y < 0.02) {
          d.y = d.p.h - 0.02;
          d.x = (dropRng() - 0.5) * (d.p.w - 0.06);
        }
      }
    }
    for (let i = 0; i < DROPS; i++) {
      const d = dropState[i];
      if (!d) continue;
      dm.compose(dv.set(d.p.cx + d.x, d.p.y0 + d.y, BLD.z0 + 0.019), dq, ds.set(d.s, d.s * (1 + d.v * 30), 1));
      drops.setMatrixAt(i, dm);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
  writeDrops(0);

  // ---- The lobby: the front counter, the waiting bench, a rubber mat, an umbrella stand, a plant, the notice board.
  box([COUNTER.x0, 0, COUNTER.z0], [COUNTER.x1, COUNTER.top - 0.04, COUNTER.z1], steelPaint, 'counter', 'metal', { cast: true });
  box([COUNTER.x0, COUNTER.top - 0.04, COUNTER.z0 - 0.03], [COUNTER.x1 + 0.05, COUNTER.top, COUNTER.z1 + 0.03], deskTopMat, 'counter_top', 'wood');
  pbox('f', 'rubber', 0x1c1c1a, [COUNTER.x1 - 0.004, 0, COUNTER.z0], [COUNTER.x1 + 0.004, 0.08, COUNTER.z1]);
  // On the counter: the visitors' book, a pen on a chain, handheld radios in their charger, a bell.
  pbox('f', 'paper', 0x2a4a3a, [COUNTER.x1 - 0.32, COUNTER.top, 1.1], [COUNTER.x1 - 0.06, COUNTER.top + 0.02, 1.45], [0, 0.1, 0]);
  pbox('f', 'enamel', 0x3a3e40, [COUNTER.x0 + 0.08, COUNTER.top, 2.5], [COUNTER.x0 + 0.42, COUNTER.top + 0.06, 2.65]);
  for (let k = 0; k < 3; k++) {
    pbox('f', 'plastic', C.black, [COUNTER.x0 + 0.12 + k * 0.1, COUNTER.top + 0.04, 2.54], [COUNTER.x0 + 0.17 + k * 0.1, COUNTER.top + 0.2, 2.6]);
    pcyl('f', 'plastic', C.black, [COUNTER.x0 + 0.135 + k * 0.1, COUNTER.top + 0.2, 2.57], [COUNTER.x0 + 0.135 + k * 0.1, COUNTER.top + 0.28, 2.57], 0.005, 5);
    psph('f', 'glow', k === 1 ? 0xd03020 : 0x30c050, [COUNTER.x0 + 0.155 + k * 0.1, COUNTER.top + 0.065, 2.66], 0.004, 5);
  }
  smalls.push({ id: 'radios', pos: [COUNTER.x0 + 0.25, COUNTER.top, 2.58] });
  psph('f', 'metal', C.chrome, [COUNTER.x1 - 0.15, COUNTER.top + 0.02, 0.8], 0.035, 12, [1, 0.6, 1]);
  // P7-243 (audit row 10): the counter was a plain pale slab. All render only on the batch's existing surfaces (no draw):
  {
    const X1 = COUNTER.x1;
    const T = COUNTER.top;
    const { z0, z1 } = COUNTER;
    // The bell on its black base and its plunger.
    pcyl('f', 'plastic', C.black, [X1 - 0.15, T, 0.8], [X1 - 0.15, T + 0.012, 0.8], 0.042, 14);
    pcyl('f', 'metal', C.chrome, [X1 - 0.15, T + 0.035, 0.8], [X1 - 0.15, T + 0.055, 0.8], 0.006, 6);
    // The laminate top's front edge: a dark brown band 6 mm proud, an aluminium nosing strip under it.
    pbox('f', 'plastic', 0x3a2c22, [X1 + 0.05, T - 0.04, z0 - 0.03], [X1 + 0.056, T, z1 + 0.03]);
    pbox('f', 'metal', C.chrome, [X1, T - 0.052, z0], [X1 + 0.012, T - 0.04, z1]);
    // The front: four raised panels between steel pilasters, a rail under the top, notices taped on two panels at rat height.
    const bays = 4;
    const bw = (z1 - z0) / bays;
    for (let k = 0; k <= bays; k++) {
      const z = z0 + k * bw;
      pbox('f', 'enamel', C.steelDark, [X1, 0.08, Math.max(z0, z - 0.022)], [X1 + 0.014, T - 0.052, Math.min(z1, z + 0.022)]);
    }
    for (let k = 0; k < bays; k++) {
      const za = z0 + k * bw + 0.06;
      const zb = z0 + (k + 1) * bw - 0.06;
      pbox('f', 'enamel', 0xaab4ae, [X1, 0.16, za], [X1 + 0.006, T - 0.14, zb]);
      pbox('f', 'enamel', 0x7c8680, [X1, 0.15, za - 0.008], [X1 + 0.004, 0.16, zb + 0.008]);
    }
    pbox('f', 'enamel', C.steelDark, [X1, T - 0.11, z0], [X1 + 0.01, T - 0.09, z1]);
    // Notices: a white sheet with a blue header, a yellow one with a red bar (tape corners pale), slightly crooked.
    const notice = (zc: number, y: number, w: number, h: number, ground: number, bar: number, roll: number): void => {
      pbox('f', 'paper', ground, [X1 + 0.007, y - h / 2, zc - w / 2], [X1 + 0.009, y + h / 2, zc + w / 2], [roll, 0, 0]);
      pbox('f', 'paper', bar, [X1 + 0.0095, y + h / 2 - 0.05, zc - w / 2 + 0.012], [X1 + 0.0105, y + h / 2 - 0.015, zc + w / 2 - 0.012], [roll, 0, 0]);
      for (const ty of [-1, 1]) pbox('f', 'paper', 0xe8e4d4, [X1 + 0.0095, y + ty * (h / 2 - 0.008) - 0.008, zc - w / 2 - 0.006], [X1 + 0.011, y + ty * (h / 2 - 0.008) + 0.008, zc - w / 2 + 0.03], [roll, 0, 0]);
    };
    notice(z0 + bw * 1.5, 0.52, 0.21, 0.297, 0xf0eee6, 0x2a4a8a, 0.03);
    notice(z0 + bw * 2.5 + 0.04, 0.48, 0.21, 0.26, 0xe8d860, 0xc02a1e, -0.05);
    // The visitors' screen: an aluminium frame on the top, its acrylic shown as a few thin glints (the glass surface is
    // opaque; haze streaks cost a draw here: the only other haze, vent B's, is out of the lobby views), the paper slot.
    const sx = X1 - 0.33;
    const sz0 = 1.55;
    const sz1 = 2.75;
    const sTop = T + 0.56;
    const slot = { z0: 1.95, z1: 2.35, y: T + 0.07 };
    for (const z of [sz0, sz1]) pbox('f', 'metal', C.chrome, [sx - 0.012, T, z - 0.012], [sx + 0.012, sTop, z + 0.012]);
    pbox('f', 'metal', C.chrome, [sx - 0.012, sTop - 0.02, sz0], [sx + 0.012, sTop, sz1]);
    pbox('f', 'metal', C.chrome, [sx - 0.01, slot.y, sz0], [sx + 0.01, slot.y + 0.016, sz1]);
    for (const [za, zb] of [
      [sz0 + 0.012, slot.z0],
      [slot.z1, sz1 - 0.012],
    ] as const)
      pbox('f', 'metal', C.chrome, [sx - 0.008, T, za], [sx + 0.008, slot.y, zb]);
    for (let k = 0; k < 5; k++) {
      const za = sz0 + 0.06 + k * 0.23;
      pbox('f', 'glass', 0xb8c8d0, [sx - 0.0015, slot.y + 0.05 + (k % 2) * 0.06, za], [sx + 0.0015, sTop - 0.06 - (k % 3) * 0.05, za + 0.008 + (k % 2) * 0.006], [0.25, 0, 0]);
    }
    // The forms tray on the visitors' side: a grey plastic tray with a stack of blank forms and a pen on its cord.
    const fx = X1 - 0.13;
    const fz = 2.95;
    pbox('f', 'plastic', 0x5a6064, [fx - 0.12, T, fz - 0.16], [fx + 0.12, T + 0.006, fz + 0.16]);
    for (const a of [-1, 1]) pbox('f', 'plastic', 0x5a6064, [fx + a * 0.12 - 0.004, T, fz - 0.16], [fx + a * 0.12 + 0.004, T + 0.035, fz + 0.16]);
    for (const s of [-1, 1]) pbox('f', 'plastic', 0x5a6064, [fx - 0.12, T, fz + s * 0.16 - 0.004], [fx + 0.12, T + 0.035, fz + s * 0.16 + 0.004]);
    for (let k = 0; k < 4; k++) pbox('f', 'paper', k % 2 ? 0xf2f0e8 : 0xe6e8f0, [fx - 0.105, T + 0.006 + k * 0.004, fz - 0.148], [fx + 0.105, T + 0.01 + k * 0.004, fz + 0.148], [0, (k - 1.5) * 0.03, 0]);
    pcyl('f', 'plastic', 0x1a3a8a, [fx - 0.06, T + 0.026, fz - 0.1], [fx + 0.05, T + 0.026, fz + 0.06], 0.005, 6);
    smalls.push({ id: 'forms', pos: [fx, T, fz] });
  }
  // The bench: slats on two steel frames.
  for (const x of [BENCH.x0 + 0.04, BENCH.x1 - 0.04]) {
    pbox('f', 'metal', C.steelDark, [x - 0.02, 0, BENCH.z0 + 0.02], [x + 0.02, BENCH.seat - 0.03, BENCH.z0 + 0.05]);
    pbox('f', 'metal', C.steelDark, [x - 0.02, 0, BENCH.z1 - 0.05], [x + 0.02, BENCH.seat - 0.03, BENCH.z1 - 0.02]);
    col([x - 0.02, 0, BENCH.z0 + 0.02], [x + 0.02, BENCH.seat - 0.03, BENCH.z0 + 0.05], 'bench_leg', 'metal');
    col([x - 0.02, 0, BENCH.z1 - 0.05], [x + 0.02, BENCH.seat - 0.03, BENCH.z1 - 0.02], 'bench_leg', 'metal');
  }
  for (let k = 0; k < 4; k++) pbox('f', 'wood', 0x8a6a48, [BENCH.x0, BENCH.seat - 0.03, BENCH.z0 + k * 0.105], [BENCH.x1, BENCH.seat, BENCH.z0 + k * 0.105 + 0.09]);
  col([BENCH.x0, BENCH.seat - 0.03, BENCH.z0], [BENCH.x1, BENCH.seat, BENCH.z1], 'bench_seat', 'wood');
  pbox('f', 'paper', 0xd8d0b8, [BENCH.x0 + 0.3, BENCH.seat, BENCH.z0 + 0.1], [BENCH.x0 + 0.52, BENCH.seat + 0.004, BENCH.z0 + 0.4], [0, 0.3, 0]);
  // The entrance mat, the umbrella stand with two umbrellas, a potted plant by the stairs.
  pbox('f', 'rubber', 0x2a2c2a, [FRONT_DOOR.x0 + 0.05, 0, 0.1], [FRONT_DOOR.x1 - 0.05, 0.008, 0.9]);
  pcyl('f', 'metal', 0x5a6068, [10.42, 0, 0.35], [10.42, 0.5, 0.35], 0.11, 14);
  pcyl('f', 'plastic', 0x1a2a4a, [10.4, 0.1, 0.33], [10.38, 0.95, 0.3], 0.012, 6);
  pcyl('f', 'plastic', 0x8a1a1a, [10.45, 0.1, 0.38], [10.5, 0.88, 0.42], 0.012, 6);
  col([10.31, 0, 0.24], [10.53, 0.5, 0.46], 'umbrella_stand', 'metal');
  const PL: V3 = [8.68, 0, 0.28];
  pcyl('f', 'clay', 0x8a5a3a, PL, [PL[0], 0.32, PL[2]], 0.16, 14, 0.12);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    pbox('f', 'cloth', 0x3a5a2a, [PL[0] - 0.02, 0.3, PL[2] - 0.02], [PL[0] + 0.02, 0.85 + (k % 3) * 0.1, PL[2] + 0.02], [0.4 * Math.cos(a), a, 0.4 * Math.sin(a)]);
  }
  col([PL[0] - 0.16, 0, PL[2] - 0.16], [PL[0] + 0.16, 0.32, PL[2] + 0.16], 'plant', 'concrete');
  // The notice board on the lobby's east facing west wall (south of the counter's end? on the west wall over the counter).
  pbox('f', 'wood', 0x7a5a3a, [LOBBY.x0, 1.35, 0.6], [LOBBY.x0 + 0.03, 2.1, 2.2]);
  pbox('f', 'cardboard', 0xa88a60, [LOBBY.x0 + 0.03, 1.38, 0.63], [LOBBY.x0 + 0.035, 2.07, 2.17]);

  // ---- The hall: a bench (a hide under it), a fire extinguisher, a wall clock.
  {
    const bx0 = 7.6;
    const bx1 = 8.8;
    const bz0 = HALL.z1 - 0.4;
    const bz1 = HALL.z1 - 0.02;
    for (const x of [bx0 + 0.04, bx1 - 0.04]) {
      pbox('f', 'metal', C.steelDark, [x - 0.02, 0, bz0 + 0.02], [x + 0.02, 0.39, bz1 - 0.02]);
      col([x - 0.02, 0, bz0 + 0.02], [x + 0.02, 0.39, bz1 - 0.02], 'hall_bench_leg', 'metal');
    }
    pbox('f', 'plastic', 0x3a4a6a, [bx0, 0.39, bz0], [bx1, 0.42, bz1]);
    col([bx0, 0.39, bz0], [bx1, 0.42, bz1], 'hall_bench', 'metal');
    // The fire extinguisher on its bracket by the camera room's door (P7-288: the shared prefab, its sign over it). The clock
    // over the office door is in `dressing.ts` (P7-283).
    fireExtinguisher(pb, { at: [W_N.cam[0] - 0.3, 0, HALL.z1], yaw: Math.PI }, { base: 0.45 });
    smalls.push({ id: 'extinguisher', pos: [W_N.cam[0] - 0.3, 0, HALL.z1 - EXT_AXIS_Z] });
  }
  // ---- P7-283: the bare rooms dressed (the hall's notice board, water cooler, coat hooks, mop bucket and clock; the
  // interrogation table's cup and ashtray, the radiator's stain; the camera room's floor cables), on existing surfaces.
  const dress = dressKoban(pb);
  for (const d of dress.solids) {
    if (d.box) col(d.box.min, d.box.max, d.tag, d.surface);
    if (d.cyl) colliders.push({ shape: 'cylinder', pos: [d.cyl.at[0], d.cyl.at[1] + d.cyl.h / 2, d.cyl.at[2]], halfHeight: d.cyl.h / 2, radius: d.cyl.r, tag: d.tag, surface: d.surface });
  }

  // ---- The interrogation room: the table, two chairs, the one way mirror, the radiator, the lamp.
  box([TABLE.x0, TABLE.top - 0.03, TABLE.z0], [TABLE.x1, TABLE.top, TABLE.z1], kit.surface({ color: 0x8a8478, roughness: 0.6 }), 'interrog_table', 'metal', { cast: true });
  for (const lx of [TABLE.x0 + 0.03, TABLE.x1 - 0.06]) {
    for (const lz of [TABLE.z0 + 0.03, TABLE.z1 - 0.06]) {
      pbox('f', 'metal', C.steelDark, [lx, 0, lz], [lx + 0.03, TABLE.top - 0.03, lz + 0.03]);
      col([lx, 0, lz], [lx + 0.03, TABLE.top - 0.03, lz + 0.03], 'interrog_table_leg', 'metal');
    }
  }
  const stool = (x: number, z: number, yaw: number): void => {
    for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as const) {
      pbox('f', 'metal', C.steelDark, [x + lx - 0.012, 0, z + lz - 0.012], [x + lx + 0.012, 0.44, z + lz + 0.012]);
      col([x + lx - 0.012, 0, z + lz - 0.012], [x + lx + 0.012, 0.44, z + lz + 0.012], 'interrog_chair_leg', 'metal');
    }
    pbox('f', 'plastic', 0x4a4a48, [x - 0.2, 0.44, z - 0.2], [x + 0.2, 0.47, z + 0.2]);
    col([x - 0.2, 0.44, z - 0.2], [x + 0.2, 0.47, z + 0.2], 'interrog_chair', 'metal');
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    pbox('f', 'plastic', 0x4a4a48, [x - 0.2 - s * 0.19, 0.6, z - 0.02 - c * 0.19], [x + 0.2 - s * 0.19, 0.9, z + 0.02 - c * 0.19], [0, yaw, 0]);
  };
  stool(1.8, TABLE.z0 - 0.4, 0);
  stool(1.8, TABLE.z1 + 0.4, Math.PI);
  pbox('f', 'paper', C.manila, [1.55, TABLE.top, 8.6], [1.85, TABLE.top + 0.008, 8.85], [0, 0.2, 0]);
  pbox('f', 'paper', C.paper, [2.05, TABLE.top, 8.5], [2.26, TABLE.top + 0.003, 8.8], [0, -0.4, 0]);
  smalls.push({ id: 'interrog_table', pos: [1.8, TABLE.top, 8.8] });
  box([W_IH.x0 - 0.01, MIRROR.y0, MIRROR.z0], [W_IH.x0, MIRROR.y1, MIRROR.z1], mirrorMat, 'one_way_mirror', null);
  pbox('f', 'metal', 0x4a4e50, [W_IH.x0 - 0.03, MIRROR.y0 - 0.04, MIRROR.z0 - 0.04], [W_IH.x0, MIRROR.y0, MIRROR.z1 + 0.04]);
  pbox('f', 'metal', 0x4a4e50, [W_IH.x0 - 0.03, MIRROR.y1, MIRROR.z0 - 0.04], [W_IH.x0, MIRROR.y1 + 0.04, MIRROR.z1 + 0.04]);
  // The camera room's side of the mirror: dark glass looking in.
  box([W_IH.x1, MIRROR.y0, MIRROR.z0], [W_IH.x1 + 0.01, MIRROR.y1, MIRROR.z1], kit.track(new THREE.MeshStandardMaterial({ color: 0x262c32, roughness: 0.1, metalness: 0.2, emissive: 0x4a4436, emissiveIntensity: 0.6 })), 'mirror_back', null);
  // The radiator (cream fins on two legs) over vent B, its valve.
  // Cast iron columns close together (a 1 cm gap), rounded tops.
  for (let k = 0; k < 24; k++) {
    const z = RADIATOR.z0 + 0.03 + k * ((RADIATOR.z1 - RADIATOR.z0 - 0.06) / 23);
    pbox('f', 'enamel', 0xd8d0bc, [RADIATOR.x0, RADIATOR.y0, z - 0.019], [RADIATOR.x1, RADIATOR.y1 - 0.02, z + 0.019]);
    pcyl('f', 'enamel', 0xd8d0bc, [RADIATOR.x0 + 0.01, RADIATOR.y1 - 0.02, z], [RADIATOR.x1 - 0.01, RADIATOR.y1 - 0.02, z], 0.019, 8);
  }
  pbox('f', 'enamel', 0xd0c8b4, [RADIATOR.x0 + 0.01, RADIATOR.y0 + 0.02, RADIATOR.z0], [RADIATOR.x1 - 0.01, RADIATOR.y0 + 0.06, RADIATOR.z1]);
  // P5-020: a shaded back web between the columns (through the gaps the lit wall made the columns read as a fence).
  pbox('f', 'enamel', 0x8c8474, [RADIATOR.x0 + 0.02, RADIATOR.y0 + 0.02, RADIATOR.z0 + 0.02], [RADIATOR.x0 + 0.045, RADIATOR.y1 - 0.04, RADIATOR.z1 - 0.02]);
  pbox('f', 'enamel', 0xd0c8b4, [RADIATOR.x0 + 0.01, RADIATOR.y1 - 0.06, RADIATOR.z0], [RADIATOR.x1 - 0.01, RADIATOR.y1 - 0.02, RADIATOR.z1]);
  for (const z of [RADIATOR.z0 + 0.05, RADIATOR.z1 - 0.05]) {
    pbox('f', 'enamel', 0xc8c0aa, [RADIATOR.x0 + 0.02, 0, z - 0.02], [RADIATOR.x1 - 0.02, RADIATOR.y0, z + 0.02]);
    col([RADIATOR.x0 + 0.02, 0, z - 0.02], [RADIATOR.x1 - 0.02, RADIATOR.y0, z + 0.02], 'radiator_leg', 'metal');
  }
  col([RADIATOR.x0, RADIATOR.y0, RADIATOR.z0], [RADIATOR.x1, RADIATOR.y1, RADIATOR.z1], 'radiator', 'metal');
  pcyl('f', 'metal', C.chrome, [0.09, RADIATOR.y0 + 0.05, VENT_B.z + 0.05], [0.2, RADIATOR.y0 + 0.05, VENT_B.z + 0.05], 0.012, 8);
  // The shaded lamp over the table (a spot straight down) and a cord.
  {
    const x = 1.8;
    const z = 8.8;
    const y = 2.15;
    pcyl('h', 'cloth', C.black, [x, y + 0.1, z], [x, H, z], 0.004, 4);
    pcyl('h', 'enamel', 0x2a3428, [x, y, z], [x, y + 0.12, z], 0.025, 14, 0.2);
    const b = mesh(new THREE.SphereGeometry(0.035, 10, 8), bulbMat, [x, y + 0.02, z], { dynamic: true });
    b.name = 'koban_interrog_bulb';
    const sp = new THREE.SpotLight(LIGHTS.interrog.color, LIGHTS.interrog.cd, LIGHTS.interrog.dist, 0.95, 0.6, 1.5);
    sp.position.set(x, y - 0.02, z);
    sp.target.position.set(x, 0, z);
    sp.name = 'koban_interrog';
    sp.castShadow = false;
    root.add(sp, sp.target);
    practicals.push({ light: sp, lightBase: LIGHTS.interrog.cd, minOn: 0.95 });
  }

  // ---- The camera room: the monitor desk and its six monitors (the feed), the chair, the recorder rack and the feed cable.
  box([MON_DESK.x0, MON_DESK.top - 0.03, MON_DESK.z0], [MON_DESK.x1, MON_DESK.top, MON_DESK.z1], deskTopMat, 'monitor_desk', 'wood', { cast: true });
  for (const lx of [MON_DESK.x0 + 0.03, MON_DESK.x1 - 0.06]) {
    pbox('f', 'enamel', C.steel, [lx, 0, MON_DESK.z0 + 0.04], [lx + 0.03, MON_DESK.top - 0.03, MON_DESK.z1 - 0.04]);
    col([lx, 0, MON_DESK.z0 + 0.04], [lx + 0.03, MON_DESK.top - 0.03, MON_DESK.z1 - 0.04], 'monitor_desk_leg', 'metal');
  }
  pbox('f', 'enamel', C.steel, [MON_DESK.x0 + 0.06, 0.3, MON_DESK.z1 - 0.05], [MON_DESK.x1 - 0.06, MON_DESK.top - 0.03, MON_DESK.z1 - 0.02]);
  const screens: THREE.Mesh[] = [];
  const screenGeo = new THREE.PlaneGeometry(0.4, 0.3);
  geosOwn.push(screenGeo);
  for (let i = 0; i < 6; i++) {
    const row = i < 3 ? 0 : 1;
    const x = MON_DESK.x0 + 0.45 + (i % 3) * 0.7;
    const y = row === 0 ? MON_DESK.top + 0.2 : MON_DESK.top + 0.67;
    const z = MON_DESK.z1 - (row === 0 ? 0.32 : 0.2);
    pbox('f', 'plastic', 0x2a2c30, [x - 0.24, y - 0.19, z - 0.16], [x + 0.24, y + 0.19, z - 0.005]);
    if (row === 0) pbox('f', 'plastic', 0x2a2c30, [x - 0.1, MON_DESK.top, z - 0.14], [x + 0.1, y - 0.19, z - 0.04]);
    const s = mesh(screenGeo, screenMat, [x, y, z - 0.162], { dynamic: true, rot: [0, Math.PI, 0] });
    s.name = 'koban_monitor';
    s.scale.x = i % 2 === 0 ? 1 : -1;
    screens.push(s);
  }
  // The upper row's wall shelf.
  pbox('f', 'enamel', C.steelDark, [MON_DESK.x0 + 0.1, MON_DESK.top + 0.45, MON_DESK.z1 - 0.38], [MON_DESK.x1 - 0.1, MON_DESK.top + 0.48, MON_DESK.z1]);
  for (const x of [MON_DESK.x0 + 0.15, MON_DESK.x1 - 0.15]) pbox('f', 'metal', C.steelDark, [x - 0.015, MON_DESK.top, MON_DESK.z1 - 0.04], [x + 0.015, MON_DESK.top + 0.45, MON_DESK.z1 - 0.01]);
  // A keyboard, a mug, a log book, a chair.
  pbox('f', 'plastic', 0x2a2c30, [4.9, MON_DESK.top, MON_DESK.z0 + 0.05], [5.35, MON_DESK.top + 0.02, MON_DESK.z0 + 0.2]);
  pcyl('f', 'plastic', 0xe8e0d0, [5.6, MON_DESK.top, MON_DESK.z0 + 0.12], [5.6, MON_DESK.top + 0.09, MON_DESK.z0 + 0.12], 0.037, 12, 0.034);
  pbox('f', 'paper', 0x2a4a3a, [4.3, MON_DESK.top, MON_DESK.z0 + 0.04], [4.6, MON_DESK.top + 0.015, MON_DESK.z0 + 0.25], [0, 0.15, 0]);
  smalls.push({ id: 'keyboard', pos: [5.1, MON_DESK.top, MON_DESK.z0 + 0.12] });
  chair(5.1, MON_DESK.z0 - 0.45, Math.PI - 0.2, 'chair_monitor');
  // The recorder rack (a short steel cabinet with lit recorder fronts) against the east wall; the feed cable comes down the wall,
  // over the rack's top (the bite) and along the floor to the monitor desk.
  box([RACK.x0, 0, RACK.z0], [RACK.x1, RACK.top, RACK.z1], kit.surface({ color: 0x6e7674, roughness: 0.45, metalness: 0.35 }), 'rack', 'metal', { cast: true });
  for (let k = 0; k < 3; k++) {
    pbox('f', 'plastic', 0x1a1c20, [RACK.x0 - 0.006, 0.06 + k * 0.1, RACK.z0 + 0.04], [RACK.x0, 0.13 + k * 0.1, RACK.z1 - 0.04]);
    psph('f', 'glow', k === 2 ? 0xe04030 : 0x40d060, [RACK.x0 - 0.007, 0.095 + k * 0.1, RACK.z0 + 0.08], 0.004, 5);
  }
  const cableMat = kit.surface({ color: 0x15171a, roughness: 0.55, metalness: 0.1 });
  const copperMat = kit.surface({ color: 0xc8743a, roughness: 0.4, metalness: 0.8 });
  const feedPath: V3[] = [
    [W_CE.x0 - 0.02, H - 0.05, 8.83],
    [W_CE.x0 - 0.02, RACK.top + 0.03, 8.83],
    [RACK.x1 - 0.03, RACK.top + 0.014, 8.83],
    [FEED_BITE[0], RACK.top + 0.014, FEED_BITE[2]],
    [RACK.x0 + 0.04, RACK.top + 0.014, 8.83],
    [RACK.x0 - 0.03, RACK.top - 0.04, 8.83],
    [RACK.x0 - 0.03, 0.014, 8.83],
    [RACK.x0 - 0.03, 0.014, MON_DESK.z0 + 0.2],
    [MON_DESK.x1 - 0.4, 0.014, MON_DESK.z0 + 0.3],
  ];
  const tube = (pts: V3[], r: number, mat: THREE.Material, name: string): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.1);
    const m = mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 6), r, 8, false), mat, [0, 0, 0], { dynamic: true });
    m.name = name;
    m.castShadow = shadowsOn;
    return m;
  };
  // Drawn in three parts: the bite's middle (goes when cut), and the two runs either side; copper ends show once cut (kept
  // drawn at no size until then, so their program is compiled at load).
  const biteA: V3 = [FEED_BITE[0] + 0.035, RACK.top + 0.014, FEED_BITE[2]];
  const biteB: V3 = [FEED_BITE[0] - 0.035, RACK.top + 0.014, FEED_BITE[2]];
  tube([...feedPath.slice(0, 3), biteA], 0.011, cableMat, 'koban_feed_run_a');
  tube([biteB, ...feedPath.slice(4)], 0.011, cableMat, 'koban_feed_run_b');
  const feedMid = tube([biteA, FEED_BITE.map((v, i) => (i === 1 ? v + 0.014 : v)) as V3, biteB], 0.011, cableMat, 'koban_feed_mid');
  const copperGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.02, 6);
  geosOwn.push(copperGeo);
  const copper: THREE.Mesh[] = [biteA, biteB].map((p, i) => {
    const m = new THREE.Mesh(copperGeo, copperMat);
    m.position.set(p[0] + (i === 0 ? -0.008 : 0.008), p[1], p[2]);
    m.rotation.z = HALF_PI;
    m.scale.setScalar(1e-3);
    m.name = 'koban_feed_copper';
    root.add(m);
    return m;
  });
  // Cable clips on the wall run, the junction box where it comes out of the ceiling.
  for (const y of [1.2, 2.0, 2.7]) pbox('f', 'metal', C.chrome, [W_CE.x0 - 0.035, y, 8.81], [W_CE.x0, y + 0.015, 8.85]);
  pbox('h', 'metal', 0x6a6e70, [W_CE.x0 - 0.08, H - 0.25, 8.7], [W_CE.x0, H - 0.05, 8.96]);
  // Monitor light (cool) and a small lamp.
  point([5.15, 1.25, MON_DESK.z0 - 0.15], LIGHTS.monitors, 'koban_monitors');
  panel(5.2, 9.0, { ...LIGHTS.panel, cd: 4.5, dist: 6.5 }, 'panel_camroom');
  let feedCut = false;
  // P5-019: once the feed is cut the monitor bank shows static (the feed texture redrawn `STATIC.fps` times a second).
  let staticFrame = -1;
  let staticClock = 0;
  const staticData = feedTex.image.data as Uint8Array;
  const drawStatic = (dt: number): void => {
    staticClock += dt;
    const f = Math.floor(staticClock * STATIC.fps);
    if (f === staticFrame) return;
    staticFrame = f;
    writeStatic(staticData, 64, 48, f);
    feedTex.needsUpdate = true;
  };
  const cutFeed = (): void => {
    if (feedCut) return;
    feedCut = true;
    feedMid.scale.setScalar(1e-3);
    feedMid.position.set(FEED_BITE[0], FEED_BITE[1], FEED_BITE[2]);
    for (const c of copper) c.scale.setScalar(1);
    // The monitors lose the picture: grey snow, a touch cooler and dimmer than the feed.
    screenMat.emissive.setHex(0xb8c4cc);
    drawStatic(0);
  };

  // ---- P5-018 part 2: Mori's desk and its drawer, the pinboard, the evidence corridor and its keypad, the evidence room (the
  // lockers, the capsule locker and its tubes, the shelves, the fan, the camera's conduit), route B's pipe (`wing.ts`).
  const wing = buildWing(wk);
  // The evidence room's caged bulb (dim: the camera's floor reads, the tops stay dark).
  {
    const bp: V3 = [8.1, H - 0.25, 9.2];
    pcyl('h', 'metal', C.black, [bp[0], bp[1] + 0.06, bp[2]], [bp[0], H, bp[2]], 0.01, 6);
    // P5-020: a bare bulb burning harsh blue white (the evidence room's cold light, set against the office's amber lamps).
    const bulb = mesh(new THREE.SphereGeometry(0.035, 10, 8), harshMat, bp, { dynamic: true });
    bulb.name = 'koban_wing_bulb';
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      pcyl('h', 'metal', C.black, [bp[0] + Math.cos(a) * 0.05, bp[1] - 0.05, bp[2] + Math.sin(a) * 0.05], [bp[0] + Math.cos(a) * 0.05, bp[1] + 0.06, bp[2] + Math.sin(a) * 0.05], 0.003, 4);
    }
    point([bp[0], bp[1] - 0.12, bp[2]], LIGHTS.wing, 'koban_wing');
  }

  // ---- Lights: office panels, hall panels, the lobby's panel, the street's glow through the front door.
  panel(1.9, 2.2, LIGHTS.panel, 'panel_office_w', 0, { spot: TROFFER });
  panel(4.5, 2.2, LIGHTS.panel, 'panel_office_e', 0, { spot: TROFFER });
  // P5-020: the tube over the file aisle is failing (it stutters on the visual clock; the gem reads it steady).
  const failing = panel(6.9, 3.15, LIGHTS.panel, 'panel_files', HALF_PI, { spot: TROFFER, mat: failingMat });
  panel(1.8, 7.2, { ...LIGHTS.panel, cd: 3.5, dist: 6.5 }, 'panel_interrog_back');
  panel(5.7, 6.4, LIGHTS.hall, 'panel_hall_w');
  panel(9.6, 6.4, LIGHTS.hall, 'panel_hall_e');
  panel(9.6, 2.4, LIGHTS.lobby, 'panel_lobby', HALF_PI, { spot: LOBBY_TROFFER });
  // The street's glow through the front door and the windows: render only since P5-020 (it lit the floor under the desks).
  point([(FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 1.4, 0.35], LIGHTS.street, 'koban_street_glow', { practical: false }).userData['noLight'] = true;
  point([3.0, 1.6, 0.35], { ...LIGHTS.street, cd: 1.8 }, 'koban_window_glow', { practical: false }).userData['noLight'] = true;
  // Render only fills (the light gem never reads them). P5-020: the bake's bounce and its fills light the statics and the
  // probes the characters (every preset since P7-182, which dropped Low's eight extra fills: Low has the bake too). The alley
  // nook's two (its dark block and concrete take little from the bake) stay, warmer.
  const nookFills: Array<[number, number, number]> = [[-0.8, 1.2, 9.4], [-0.8, 1.4, 5.4]];
  for (const [x, y, z] of nookFills) {
    const f = new THREE.PointLight(0xd8c8b0, 2.4, 3.6, 1.0);
    f.position.set(x, y, z);
    f.name = 'koban_fill';
    f.userData['noLight'] = true;
    f.userData['bakeSkip'] = true;
    root.add(f);
  }

  // ---- Small props (prefabs) and decals: wanted posters on the walls, shoe prints, coffee rings, puddles in the nook.
  const place = (id: string, x: number, y: number, z: number, ry = 0, s = 1): THREE.Object3D => {
    const o = propKit.object(id);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
    smalls.push({ id, pos: [x, y, z] });
    // P5-018: small things in the evidence wing are hidden with its other small drawables while the camera cannot see in.
    if (x > WING.x0 && z > W_N.z1) wing.adopt(o);
    return o;
  };
  place('trash_bin', 0.35, 0, 0.45, 0.4);
  colliders.push({ shape: 'cylinder', pos: [0.35, 0.17, 0.45], halfHeight: 0.17, radius: 0.14, tag: 'bin', surface: 'metal' });
  place('paper_ball', 0.7, 0, 0.75, 1.1);
  place('paper_scrap', 3.1, 0, 3.2, 0.6);
  place('rubber_band', 2.3, 0, 1.95, 0.2);
  place('coin', 4.0, 0, 1.75, 0.3);
  place('cigarette_butt', -0.6, 0, 6.3, 2.0);
  place('cigarette_butt', -1.1, 0, 8.4, 0.7);
  place('can_crushed', -1.3, 0, 6.9, 1.3);
  place('bottle_cap', -0.5, 0, 9.8, 0.2);
  place('paper_scrap', 9.8, 0, 4.7, 1.4);
  place('cigarette_butt', 7.2, 0, 6.6, 0.4);
  place('paper_scrap', 5.1, 0, 9.4, 2.2);
  place('rubber_band', 6.0, 0, 8.2, 1.0);
  place('coin', 2.6, 0, 10.4, 0.8);
  place('cable_run', 4.2, 0, CAMROOM.z1 - 0.03, 0);
  place('paper_scrap', 6.3, 0, 4.62, 0.9);
  place('rubber_band', 6.9, 0, 4.2, 1.7);
  place('cigarette_butt', 10.3, 0, 6.55, 0.3);
  place('paper_ball', 9.6, 0, 6.95, 0.0);
  place('coin', 11.3, 0, 5.05, 1.2);
  // P5-018: the evidence corridor and room: a mop bucket by the corridor's wall, a cable coil, scraps, a dropped tag, butts.
  place('bucket', 11.3, 0, 8.9, 0.6);
  colliders.push({ shape: 'cylinder', pos: [11.3, 0.14, 8.9], halfHeight: 0.14, radius: 0.14, tag: 'ev_bucket', surface: 'metal' });
  place('cable_coil', 9.7, 0, 7.6, 0.4);
  place('paper_scrap', 10.4, 0, 9.1, 0.3);
  place('cigarette_butt', 11.2, 0, 7.9, 1.7);
  place('rubber_band', 9.8, 0, 8.6, 2.1);
  place('coin', 10.95, 0, 10.75, 0.4);
  place('paper_scrap', 8.4, 0, 9.6, 1.1);
  place('rubber_band', 7.9, 0, 9.9, 0.6);
  place('cigarette_butt', 8.8, 0, 8.6, 2.6);
  place('paper_ball', 7.7, 0, 9.4, 0.2);
  place('coin', 7.95, 0, 0.55, 0.9);
  place('paper_scrap', 7.2, 0, 0.2, 2.4);
  const decals = new DecalBatch(20, [-2, -1]);
  const g = (id: string, x: number, z: number, yaw: number, scale: number, y = 0.002): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  const w = (id: string, x: number, y: number, z: number, yaw: number, scale: number, roll = 0): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall', roll });
  decals.addAll([
    ...dress.decals,
    g('decal_wet_shoe_prints', 9.6, 1.2, 0.1, 1.0),
    // P5-020: rain walked in: a wet sheen off the front door's mat; under the ceiling leak by the window, its drips' pool.
    g('decal_wet_tile_sheen', 9.45, 1.05, 0.4, 1.3),
    g('decal_wet_tile_sheen', LEAK.x, LEAK.z, 1.1, 1.0),
    g('decal_wet_shoe_prints', 10.2, 3.4, 0.6, 0.9),
    // P5-020: the hall's prints are dry (wet floor reads only at the front door's mat and under the leak by the window).
    g('decal_grime_smudge', 7.0, 6.4, 1.6, 0.8),
    g('decal_dust_footprints_rat', 5.6, 8.3, 0.2, 0.5),
    g('decal_grime_smudge', 1.1, 6.6, 0.9, 0.7),
    g('decal_receipt_crumpled', 3.0, 4.1, 1.2, 0.4),
    g('decal_cigarette_butts', -0.9, 9.9, 0.2, 0.45),
    { ...g('decal_puddle_oil', -0.8, 6.0, 0.4, 1.0), opacity: 0.55 },
    { ...g('decal_puddle_oil', -1.1, 8.6, 2.1, 0.8), opacity: 0.55 },
    g('decal_coffee_ring_papers', 2.6, 2.6, 0.5, 0.5, DESK.top + 0.002),
    g('decal_coffee_ring_papers', MORI_DESK.x0 + 0.55, MORI_DESK.z0 + 0.4, -0.3, 0.5, DESK.top + 0.002),
    g('decal_ashtray_spill', 2.1, 8.95, 0.7, 0.35, TABLE.top + 0.002),
    // P5-018: wet shoe prints up the evidence corridor to the keypad, grime by the lockers.
    g('decal_grime_smudge', 10.9, 8.2, 0.05, 0.8),
    g('decal_grime_smudge', 10.3, 9.6, -1.4, 0.6),
    g('decal_grime_smudge', 8.0, 8.5, 0.4, 0.8),
    g('decal_dust_footprints_rat', 7.3, 9.9, 1.2, 0.45),
    w('decal_wanted_poster_blank', EV_CORR.x1 - 0.006, 1.55, 9.6, -HALF_PI, 0.9, 0.03),
    w('decal_torn_flyer', EV_CORR.x1 - 0.006, 1.3, 8.4, -HALF_PI, 0.7, -0.08),
    // Wanted posters: the office's west wall, the hall's walls, the lobby's notice board.
    w('decal_wanted_poster_blank', 0.006, 1.55, 1.6, HALF_PI, 1.0, 0.03),
    w('decal_wanted_poster_blank', 0.006, 1.6, 2.4, HALF_PI, 0.9, -0.05),
    w('decal_wanted_poster_blank', 0.006, 1.5, 3.2, HALF_PI, 1.0, 0.02),
    w('decal_wanted_poster_blank', 6.9, 1.55, HALL.z1 - 0.006, Math.PI, 0.9, 0.04),
    w('decal_wanted_poster_blank', 9.0, 1.6, HALL.z1 - 0.006, Math.PI, 1.0, -0.03),
    w('decal_wanted_poster_blank', 7.3, 1.5, W_S.z1 + 0.006, 0, 0.9, 0.0),
    w('decal_wanted_poster_blank', LOBBY.x0 + 0.04, 1.75, 1.0, HALF_PI, 0.85, 0.05),
    w('decal_wanted_poster_blank', LOBBY.x0 + 0.04, 1.72, 1.7, HALF_PI, 0.85, -0.04),
    w('decal_torn_flyer', LOBBY.x0 + 0.042, 1.65, 1.35, HALF_PI, 0.6, 0.1),
    w('decal_torn_flyer', -T - 0.006, 1.3, 8.0, -HALF_PI, 0.7, 0.1),
    // Rain on the glass (a still layer under the moving drops).
    ...(rainy ? WINDOWS.map((wn) => w('decal_rain_on_window', (wn.x0 + wn.x1) / 2, (WIN.y0 + WIN.y1) / 2, BLD.z0 + 0.016, 0, 1.4, 0)) : []),
    ...(rainy ? [w('decal_rain_on_window', (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, 1.0, BLD.z0 + 0.016, 0, 1.6, 0)] : []),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  // ---- P5-020: the leak by the windows: a brown water stain in the ceiling tiles (rings drying out from its middle, one
  // tile's edge sagging), its drips into the pool on the floor (rain only).
  {
    const sy = H - 0.002;
    pcyl('h', 'cloth', 0x8a7a5c, [LEAK.x - 0.05, sy - 0.001, LEAK.z + 0.04], [LEAK.x - 0.05, sy, LEAK.z + 0.04], 0.34, 18);
    pcyl('h', 'cloth', 0x7a6a4c, [LEAK.x, sy - 0.0025, LEAK.z], [LEAK.x, sy - 0.0015, LEAK.z], 0.22, 16);
    pcyl('h', 'cloth', 0x5e5038, [LEAK.x + 0.02, sy - 0.004, LEAK.z - 0.01], [LEAK.x + 0.02, sy - 0.003, LEAK.z - 0.01], 0.09, 12);
    pbox('h', 'cloth', 0x6a5c42, [LEAK.x - 0.3, sy - 0.018, LEAK.z + 0.28], [LEAK.x + 0.3, sy - 0.006, LEAK.z + 0.3], [0.12, 0, 0]);
  }
  // ---- Drips: off the canopy's gutter in the nook (rain only), from the duct's riser seam onto the stair's foot (any weather).
  const drips: DripEmitter[] = [
    { id: 'koban_leak', pos: [LEAK.x + 0.02, H - 0.01, LEAK.z - 0.01], height: H - 0.01, rate: 0.5, weather: 'wet', lanes: 1, ring: 0.035, sfx: 'sfx_drip_pane', hear: 3.5 },
    { id: 'koban_canopy', pos: [NOOK.x0 + 0.05, NOOK.canopy - 0.1, 5.2], height: NOOK.canopy - 0.1, rate: 0.6, weather: 'wet', lanes: 3, spread: 2.2, ring: 0.04, sfx: 'sfx_drip_pipe', hear: 4 },
    { id: 'koban_canopy_n', pos: [NOOK.x0 + 0.05, NOOK.canopy - 0.1, 9.6], height: NOOK.canopy - 0.1, rate: 0.4, weather: 'wet', lanes: 2, spread: 0.8, ring: 0.035, sfx: 'sfx_drip_pipe', hear: 4 },
  ];

  // ---- The feed cable (gnawed through: every camera on the feed goes dark) and the cameras.
  let api: RegionPhysicsApi | null = null;
  const gnawables: Gnawable[] = [
    {
      id: FEED_ID,
      kind: 'wire',
      prompt: 'Bite the feed cable',
      pos: [FEED_BITE[0], FEED_BITE[1], FEED_BITE[2]],
      time: CCTV.gnawTime,
      reach: 0.22,
      onDone: () => {
        cutFeed();
        api?.bus.emit('sfx:play', { id: 'sfx_cable_gnaw_spark', pos: [FEED_BITE[0], FEED_BITE[1] + 0.03, FEED_BITE[2]] });
        // P5-019: every camera on the feed is blind for the rest of the visit; the staff hear of it (`staff.ts`: a check 20 s on).
        api?.bus.emit('camera:blind', { feed: FEED_ID, cameras: KOBAN_CAMERAS.map((c) => c.id), pos: [...FEED_BITE] });
      },
    },
  ];
  const actors: ActorSpawn[] = KOBAN_CAMERAS.map((c) => ({ kind: 'camera', id: c.id, at: c.id, cable: { side: c.side, run: c.run }, phase: c.phase, feed: FEED_ID, shadows: false }));
  // ---- P5-019: the station's staff: three foot officers (the desk sitter, the hall pair at the counter, the door watcher) and
  // Mori at his desk. The officers bark from the CH2 officer bank, Mori from his own (CH3). `staff.ts` moves them on.
  const deskSeat = { seat: STAFF_SEAT.officer, counter: DESK.top, footZ: 0.36, handZ: 0.4 } as const;
  const moriSeat = { seat: STAFF_SEAT.mori, counter: DESK.top, footZ: 0.34, handZ: 0.36 } as const;
  const shift = { as: 'officer_shift', chapter: 2 } as const;
  actors.push(
    { id: STAFF_IDS.desk, archetype: 'officer', at: 'off_desk', seat: { at: 'off_desk', ...deskSeat }, bark: { as: 'officer_sleepy', chapter: 2 } },
    { id: STAFF_IDS.hallA, archetype: 'officer', at: 'off_rest_a', bark: shift },
    { id: STAFF_IDS.hallB, archetype: 'officer', at: 'off_rest_b', bark: shift },
    { id: STAFF_IDS.door, archetype: 'officer', at: 'off_door', bark: shift },
    { id: STAFF_IDS.mori, archetype: 'mori', at: 'mori_seat', seat: { at: 'mori_seat', ...moriSeat }, bark: { chapter: 3 } },
  );
  const spot = (n: string): { pos: Vec3Tuple; yaw: number } => {
    const a = KOBAN_ANCHORS[n];
    if (!a) throw new Error(`koban: no anchor ${n}`);
    return { pos: [...a.pos], yaw: a.yaw };
  };
  const seatAt = (n: string, s: { seat: number; counter: number; footZ: number; handZ: number }): GuardSeat => ({ ...spot(n), ...s });
  const staffLayout: StaffLayout = {
    deskSeat: seatAt('off_desk', deskSeat),
    deskWindow: spot('off_desk_window'),
    restA: spot('off_rest_a'),
    restB: spot('off_rest_b'),
    hallE: spot('off_hall_e'),
    hallW: spot('off_hall_w'),
    door: spot('off_door'),
    moriSeat: seatAt('mori_seat', moriSeat),
    moriCoffee: spot('mori_coffee'),
    check: spot('off_check'),
    pad: spot('off_pad'),
  };
  let staff: KobanStaff | null = null;
  const staffOffs: Array<() => void> = [];

  // ---- P5-020 living world (render only): the failing tube over the file aisle stutters (photosensitive safe, steady with the
  // no flashing setting; the gem reads it steady at its full intensity), the ceiling fan turns.
  const motion = lightMotionFor(root);
  let tubeScale = 1;
  const failingPractical: Practical = { light: failing, lightBase: LIGHTS.panel.cd, material: failingMat, emissiveBase: 1.3, minOn: 0.95 };
  practicals.push(failingPractical);
  const drawFailing = (f: number): void => {
    failing.intensity = LIGHTS.panel.cd * practicalLevel(failingPractical, tubeScale) * f;
    failingMat.emissiveIntensity = 1.3 * practicalLevel(failingPractical, tubeScale) * (0.35 + 0.65 * f);
  };
  motion.addFlicker({ id: 'koban_tube', kind: 'tube', seed: 2, apply: (sm) => drawFailing(sm.level) });
  let fanAngle = 0;
  let fanTurns = 0;
  // Claw foley (foley only: the floor colliders and the noise stay tile): the carpet in Mori's corner, the front door's mat.
  const foleySpots: FoleySpot[] = [
    { x: (CARPET.x0 + CARPET.x1) / 2, z: (CARPET.z0 + CARPET.z1) / 2, rx: (CARPET.x1 - CARPET.x0) / 2 - 0.02, rz: (CARPET.z1 - CARPET.z0) / 2 - 0.02, surface: 'cloth' },
    { x: (FRONT_DOOR.x0 + FRONT_DOOR.x1) / 2, z: 0.5, rx: (FRONT_DOOR.x1 - FRONT_DOOR.x0) / 2 - 0.08, rz: 0.38, surface: 'cloth' },
  ];

  // ---- P5-020 bake fills (bake only: no gem, no probes, no GPU cost): the troffers light only down, so each one's bounce up
  // under the ceiling; a faint floor bounce under the desk island (the desk tops' undersides and the modesty panels read as
  // black slabs at rat height); the evidence room's harsh white on its walls and lockers; vent A's sill and the duct's top
  // inside the wall; the stair well's landing light down the stairs.
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    ...([[1.9, 2.2], [4.5, 2.2], [6.9, 3.15], [9.6, 2.4], [5.7, 6.4], [9.6, 6.4], [10.55, 8.5]] as const).map(([x, z]): readonly [V3, BakeFill] => [[x, H - 0.3, z], { color: TUBE, intensity: 1.6, distance: 2.4, decay: 1.6 }]),
    ...([1.5, 2.9, 4.3] as const).flatMap((x): Array<readonly [V3, BakeFill]> => [
      [[x, 0.3, ISLAND.zS + 0.35], { color: 0xb8c8c0, intensity: 0.35, distance: 1.0, decay: 1.6 }],
      [[x, 0.3, ISLAND.zN + 0.35], { color: 0xb8c8c0, intensity: 0.35, distance: 1.0, decay: 1.6 }],
    ]),
    [[8.1, 2.45, 9.2], { color: 0xeef4ff, intensity: 4.5, distance: 3.6, decay: 1.6 }],
    [[7.6, 1.2, 8.9], { color: 0xeef4ff, intensity: 1.2, distance: 1.8, decay: 1.6 }],
    [[8.2, 1.0, 10.1], { color: 0xeef4ff, intensity: 1.2, distance: 1.8, decay: 1.6 }],
    [[0.3, 2.7, (DUCT.z0 + DUCT.z1) / 2], { color: TUBE, intensity: 0.8, distance: 1.1, decay: 1.6 }],
    // The front counter's face toward the lobby (the troffer lights its top, not its front).
    [[8.65, 0.5, 1.8], { color: TUBE, intensity: 0.8, distance: 1.6, decay: 1.6 }],
    // The alley nook: its two caged bulbs' warm spill on the block wall, the canopy's underside and the concrete; the alley's
    // cool glow at the open south end; the exit vent's corner.
    [[-0.5, 2.3, 7.6], { color: 0xffb060, intensity: 6.0, distance: 4.0, decay: 1.6 }],
    [[-0.5, 2.1, 10.1], { color: 0xffb060, intensity: 4.0, distance: 3.0, decay: 1.6 }],
    [[-0.9, 1.4, 5.0], { color: 0x6a8ec8, intensity: 3.0, distance: 3.0, decay: 1.6 }],
    [[-0.85, 0.6, 9.9], { color: 0xffc080, intensity: 1.6, distance: 1.6, decay: 1.6 }],
    // Under the lobby bench's slats (a black slab over a rat beside it).
    [[9.25, 0.15, 5.05], { color: TUBE, intensity: 0.5, distance: 0.9, decay: 1.6 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'koban_bake_fill');

  // ---- Merge: the hand built statics by material, the parts by surface.
  const merged = mergeStaticMeshes(root, statics, 'koban_static');
  geosOwn.push(...merged.geos);
  // P5-020 bake density (m between base bake vertices) and each surface's share of the bake's triangles (`KOBAN_BAKE_BUDGET`).
  const tessOf = new Map<THREE.Material, number>([[officeFloorMat, 2.5], [vinylMat, 2.5], [wingFloorMat, 2.5], [carpetMat, 2.5], [deskTopMat, 0.9], [wallMat, 2.0], [hallWallMat, 2.0], [interrogWallMat, 2.0], [ceilMat, 4.0], [outerMat, 1.2], [blockMat, 1.0], [nookFloorMat, 1.0], [canopyMat, 1.5]]);
  const groupOf = new Map<THREE.Material, keyof typeof KOBAN_BAKE_BUDGET>([[officeFloorMat, 'floor'], [vinylMat, 'floor'], [wingFloorMat, 'floor'], [carpetMat, 'floor'], [wallMat, 'walls'], [hallWallMat, 'walls'], [interrogWallMat, 'walls'], [ceilMat, 'ceiling'], [outerMat, 'nook'], [blockMat, 'nook'], [nookFloorMat, 'nook'], [canopyMat, 'nook']]);
  let nStatic = 0;
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    if (m.userData['bake'] !== 'target') continue;
    const mat = m.material as THREE.Material;
    const t = tessOf.get(mat);
    if (t) m.userData['bakeTess'] = t;
    const group = groupOf.get(mat) ?? 'props';
    m.userData['bakeBudget'] = { group, max: KOBAN_BAKE_BUDGET[group] };
    // Named for the bake's per mesh A/B (`region('bake', {op: 'swap', match})`).
    if (!m.name || m.name.startsWith('koban_static')) m.name = `koban_static_${group}_${nStatic++}`;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [b, y, tag] of [[pb, 0, 'f'], [pbHigh, HIGH_Y, 'h']] as const) {
    if (b.parts.length === 0) continue;
    for (const [mat, geo] of b.build()) {
      if (y !== 0) geo.translate(0, y, 0);
      partGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow';
      m.receiveShadow = true;
      m.name = `koban_${tag}_${mat}`;
      // P5-020: the furniture's parts are bake targets (contact shade, the bounce under the desks: steel, enamel, wood); the
      // small things (paper, plastic, cloth, rubber...) are not: each patched material costs every pixel it draws (bakecheck).
      if (BAKED_PARTS.has(mat)) {
        m.userData['bake'] = 'target';
        m.userData['bakeTess'] = 3.0;
        m.userData['bakeBudget'] = { group: 'props', max: KOBAN_BAKE_BUDGET.props };
      }
      root.add(m);
    }
  }

  // ---- Anchors (the cameras' lens points too), camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(KOBAN_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  for (const c of KOBAN_CAMERAS) anchors[c.id] = { pos: new THREE.Vector3(...c.lens), yaw: c.yaw };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([0.8, 2.8, 0.4], [6.5, 0.4, 4.5]),
    office: pose([0.5, 0.9, 0.5], [5.5, 0.5, 4.0]),
    hall: pose([4.2, 1.2, 6.4], [11.0, 0.5, 6.6]),
    lobby: pose([8.6, 1.4, 0.4], [11.0, 0.8, 4.5]),
    interrogation: pose([3.2, 1.3, 6.2], [0.8, 0.5, 9.5]),
    camera_room: pose([4.1, 1.3, 7.7], [6.0, 0.4, 10.4]),
    nook: pose([-1.4, 1.4, 4.6], [-0.2, 1.0, 9.0]),
    // The two vents from the nook at rat height: vent A high up the conduit, vent B low by the radiator's pipe.
    vent_a: pose([-1.35, 0.25, 6.2], [-0.15, 2.4, 5.0]),
    vent_b: pose([-1.2, 0.18, 8.2], [-0.15, 0.05, 9.0]),
  };

  // ---- The camera coverage snapshot (level design check and the debug probe): solid boxes stop the lines.
  const coverBoxes: CoverBox[] = colliders.flatMap((c) => (c.shape === 'box' && !c.rot ? [{ min: [c.pos[0] - c.half[0], c.pos[1] - c.half[1], c.pos[2] - c.half[2]] as Vec3Tuple, max: [c.pos[0] + c.half[0], c.pos[1] + c.half[1], c.pos[2] + c.half[2]] as Vec3Tuple }] : []));
  const coverCams: CoverCamera[] = KOBAN_CAMERAS.map((c) => ({ id: c.id, lens: c.lens, yaw: c.yaw }));
  const coverSnapshot = (): Record<string, string[]> => {
    const at = (n: string): Vec3Tuple => KOBAN_ANCHORS[n]?.pos as Vec3Tuple;
    const out: Record<string, string[]> = {};
    for (const n of ['hall_mid', 'hall_end', 'vent_a', 'vent_a_in', 'vent_b', 'vent_b_in', 'station_vent', 'camera_room', 'office_floor', 'interrogation', 'a_step', 'a_stair_foot']) out[n] = coveredBy(coverCams, at(n), coverBoxes);
    return out;
  };

  return {
    id: ID,
    root,
    colliders,
    navSources,
    anchors,
    cameraPoses,
    // Both regions.json links stay stubs here: the shotengai door (M15, held back) and the exit vent to the back alley (part 2
    // builds its connector).
    // P5-018: the exit vent leads to the back alley through conn_koban_alley; the shotengai door stays a stub (M15, held back).
    links: [{ to: 'back_alley', via: 'exit_vent' }],
    poles: [...KOBAN_POLES, ...WING_POLES],
    balanceLines: KOBAN_BALANCE,
    swingCords: KOBAN_CORDS,
    squeezeGaps: KOBAN_SQUEEZE,
    hideSpots: KOBAN_HIDE_SPOTS,
    gnawables,
    actors,
    // P5-018: the twelve capsule tubes (carry props the magnet pulls), Mori's drawer and the keypad (the heist set).
    props: wing.props,
    pullables: wing.pullables,
    interactables: wing.heist.interactables,
    practicals,
    drips,
    shadow: { center: new THREE.Vector3(5.5, 0, 5.5), halfSize: 8, follow: true },
    groundY: 0,
    indoor: true,
    env: 'interior',
    exposureBoost: KOBAN_LOOK.exposureBoost,
    ambientScale: KOBAN_LOOK.ambient,
    look: KOBAN_LOOK.look,
    // P5-020 look pass (render only): AO, the bake's look, the failing tube's stutter, the claws on the carpet and the mat.
    aoScale: KOBAN_LOOK.aoScale,
    ...(KOBAN_LOOK.bake[variant.time] ? { bakeLook: KOBAN_LOOK.bake[variant.time] } : {}),
    lightMotion: motion,
    foleySpots,
    rim: { color: 0xc8d0d4, scale: 0.9 },
    // A hard room (vinyl, plaster, steel furniture): the kitchen space (P5-020 sound pass; regions.json reverb).
    reverb: 'kitchen',
    ratNav: { min: [NOOK.x0, BLD.z0], max: [BLD.x1, BLD.z1] },
    onPhysics: (a) => {
      api = a;
      wing.heist.bind(a);
      // P5-019: the staff schedule (a region without guards, a headless test, has none).
      for (const off of staffOffs.splice(0)) off();
      const g = a.guards;
      staff = g
        ? new KobanStaff({ info: () => g.info(), route: (id, r, m) => g.route(id, r, m), sit: (id, s) => g.sit(id, s), tipOff: (id, s, max) => g.tipOff(id, s, max), emit: (e) => a.bus.emit('ai:patrol', e) }, staffLayout)
        : null;
      staffOffs.push(
        a.bus.on('camera:blind', () => staff?.blind()),
        a.bus.on('heist:alarm', (e) => void staff?.alarm(e.pos)),
      );
    },
    update: (t: number, dt: number, look: ResolvedLook, camera) => {
      tubeScale = look.lighting.practicals;
      motion.update(t);
      // The gem reads the failing tube steady (it never changes with a render setting or the visual clock).
      setStealthIntensity(failing, LIGHTS.panel.cd * practicalLevel(failingPractical, tubeScale));
      // The fan turns about 40 times a minute on the visual clock (held with it for stills).
      const a = t * 4.2;
      if (fanBlades && a !== fanAngle) {
        fanTurns += Math.abs(a - fanAngle) > 1e-6 ? 1 : 0;
        fanAngle = a;
        fanBlades.rotation.y = a;
      }
      if (DROPS > 0) writeDrops(Math.min(dt, 0.1));
      if (camera) wing.cull(camera.position);
      if (feedCut) drawStatic(Math.min(dt, 0.1));
    },
    stepActors: (dt, _humans, rat) => {
      staff?.step(dt);
      wing.heist.step(dt, rat);
    },
    carryRat: (feet) => wing.heist.carryRat(feet),
    // On the keypad the camera looks along it toward the door; in front of Mori's drawer as it opens, into it.
    cameraGuide: (feet) => wing.heist.cameraGuide(feet),
    // A mission stages the save's code (`{ heist: { code } }`): the pad takes it and Mori's page on the pinboard shows it.
    cutsceneStage: (args) => {
      wing.heist.stage(args);
      const h = args?.['heist'] as Record<string, unknown> | undefined;
      if (h && 'code' in h) wing.page?.redraw(typeof h['code'] === 'string' ? h['code'] : null);
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'heist') {
        const a = (args ?? {}) as Record<string, unknown>;
        if (a['op'] === 'code') wing.page?.redraw(typeof a['code'] === 'string' ? a['code'] : null);
        return wing.heist.debug(args);
      }
      if (cmd === 'kobanSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      if (cmd === 'kobanWing') return { culled: wing.culled().length, shown: wing.culled().filter((o) => o.visible).length };
      if (cmd === 'kobanCover') return coverSnapshot();
      // P5-020: the look pass's moving parts (the fan's turns counted by frames that moved it, the failing tube's level).
      if (cmd === 'kobanLook') return { fanTurns, fanAngle: Number(fanAngle.toFixed(3)), tube: Number(failing.intensity.toFixed(3)), tubeGem: failing.userData['stealthIntensity'] ?? null };
      // P5-019: the staff schedule: a snapshot; staging `{hold: true|false}` (nobody is sent anywhere new) or `{clock: t}`.
      if (cmd === 'kobanStaff') {
        const a = (args ?? {}) as Record<string, unknown>;
        if (typeof a['hold'] === 'boolean') staff?.hold(a['hold']);
        if (typeof a['clock'] === 'number') staff?.setClock(a['clock']);
        return staff ? { ...staff.snapshot(), feedCut, static: staticFrame } : null;
      }
      if (cmd !== 'kobanInfo') return undefined;
      return { id: ID, routes: ROUTES, feedCut, colliders: colliders.length, smalls: smalls.length, cameras: KOBAN_CAMERAS.map((c) => c.id), cover: coverSnapshot() };
    },
    dispose: () => {
      for (const g2 of partGeos) g2.dispose();
      for (const g2 of geosOwn) g2.dispose();
      for (const t of textures) t.dispose();
      propKit.dispose();
      decalsBuilt.dispose();
      wing.heist.dispose();
      for (const off of staffOffs.splice(0)) off();
      staff = null;
    },
  };
}

export const koban: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
