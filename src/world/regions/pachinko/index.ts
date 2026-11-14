import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import { BASE_LOOK } from '../../../render/baseLook';
import { grainMap, softenMap } from '../../../render/mapSoften';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { lightMotionFor } from '../../../render/lightMotion';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { SteamEmitter } from '../../prefabs/steam';
import type { FoleySpot } from '../../../audio/foley';
import { clutterCluster, splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import { roarZone } from '../../../systems/noiseWindows';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import { castsShadow } from '../../prefabs/propMats';
import { bendPath, pathNearest, pathPointAt } from '../../prefabs/connectors/kit';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts, type SignSpec } from '../../signage/draw';
import { BallField } from '../../balls/ballSet';
import { atlasUV, BOARD_SCREEN, boardOf, MACHINE_ATLAS, MACHINE_FRAMES, makeMachineAtlas, reelUV, type AtlasRect } from './machineAtlas';
import { useEnvGain } from '../../../render/envGain';
import { crownBulbs, glassStreaks, machineMatrix, MachineSet, MK, toHall, type MachinePlace } from './machineKit';
import {
  BACK_EXIT,
  BACK_EXIT_X,
  BALL_BOXES,
  M11_CHAIR,
  M11_CIG_BOX,
  CABINET,
  CABLE,
  CABLE_HOLE,
  CARTONS,
  CONDUIT,
  CORRIDOR,
  COUNTER,
  DESK,
  DESK_BOX,
  DUCT,
  EAST_WALL,
  ENTRANCE,
  ENTRANCE_X,
  HALF_PI,
  ISLANDS,
  ISLAND_A,
  ISLAND_B,
  MACHINE,
  machineX,
  PACHINKO_ANCHORS,
  PACHINKO_BALANCE,
  PACHINKO_POLES,
  PK,
  RACK,
  ROUTES,
  SAFE,
  STACK,
  STAFF_DOOR,
  STAFF_ROOM,
  STANDS,
  STOOL_OUT,
  type Island,
} from './layout';

/**
 * The Golden Dragon pachinko parlour (regions.json "pachinko", P3-024): the hall with two machine islands, the prize
 * counter and its prize stands, the staff corridor, the staff room with the bagman's desk, the tin duct under the ceiling
 * and the back exit. Numbers in `layout.ts` (routes A and B there too).
 *
 * Light: the hall's downlights over the aisles (warm white), a spot on the prize counter, the corridor's cold tube, the
 * bagman's desk lamp, the vestibule's lamp. The machines' lamps and screens are emissive only (render): the lamps flash on
 * the living world clock (`machine` flickers, held steady with the no flashing setting), none of it reaches the light gem.
 * The hall's roar is a constant masking zone (roarZone, factor 0.35) over the hall only; the staff rooms are quiet.
 * P3-025 look and sound pass: smoke in the downlights (volumes), glare on the brightest machine faces, cigarette smoke off
 * the ashtrays (steam), moths at the propped back exit, reacting clutter on the carpet (coins, butts, receipts), the ambience
 * (src/data/ambience.json) and the grade (grades.json pachinko/night/*).
 */
const ID = 'pachinko';
/** How many lamp groups the machines' lamps are split into (one material and one flicker each). */
const LAMP_GROUPS = 6;
/**
 * P5-079: the bake's triangle budget per part (`bakeBudgetOf`, as storm_drains P5-056). The region filled the bake's whole
 * 20k and its pinned perf view (down a hall aisle) cost 0.26 ms on High against the 0.2 ms cap. Measured mesh by mesh
 * (`region('bake', {op: 'swap'})`), the cost is the big hall surfaces seen at a grazing angle: the carpet, the ceiling, the
 * cabinets under the machines; a split on a machine costs almost nothing. So those three get a coarser base (`tessOf`) and a
 * small group budget, worst error first (contact shade at the cabinet feet and under the stools). The props keep about their
 * share (the steel back panels in the service gaps need theirs). The back of house (the cream walls, lino, the office floor,
 * the wood, cardboard, cloth and clay props: `PACHINKO_HOUSE_MATS`) keeps the 5k it had: off screen from the hall, it costs
 * nothing there, and the corridor's box stack keeps its warm bounce.
 */
export const PACHINKO_BAKE_BUDGET = { floor: 450, ceiling: 300, walls: 1_800, props: 3_800, house: 5_000 } as const;
/** P5-079: the PartBuilder surfaces only the back of house uses (group `house`). */
const PACHINKO_HOUSE_MATS: ReadonlySet<string> = new Set(['wood', 'cardboard', 'cloth', 'clay']);

/**
 * P3-025 look numbers (render only: none reaches the light gem, except `ambient`, see below). Rebake after changing `bake`
 * or a fill (`node harness/bin/bakelight.mjs pachinko --time night`).
 */
export const PACHINKO_LOOK = {
  /**
   * The hall's ambient (hemisphere) light over an indoor room's (`BuiltRegion.ambientScale`). The gem reads it: the hall is
   * lit by its lamps and machines, so the service gaps, the corridor and the duct read under 0.15 and the aisles under the
   * downlights over 0.35 (scenario pachinko_look). Set with the lamps, never in a look pass.
   */
  ambient: 0.6,
  exposureBoost: 2.3,
  aoScale: 1.3,
  // P7-229 base look rule (`BASE_LOOK.indoor`): a slate fog and a near white follow fill (was a mauve haze and the peach
  // fill), so the hall's colour comes from its machines, lamps and carpet, not a wash over everything.
  look: { envScale: 0.85, ...BASE_LOOK.indoor, fogScale: 1.5, vignette: 0.38, fillReach: 2.4, tunnelFill: 0.45 } satisfies RegionLook,
  bake: { bounceGain: 50, bouncePow: 2.3, aoPow: 2.4 } satisfies BakeLookTweak,
  /** P7-229: a greyer tint (was 0xb8a4a4): the red swirl texture stays red, but no longer floods every aisle view. */
  carpet: 0xaaa2a6,
  wall: 0xd8ccd8,
  /** P7-236: a darker lacquer tint (was 0xd0c4c8). */
  cabinet: 0x9a9096,
  /** P7-229: a neutral grey (was a reddish 0x6a5a5a: under the warm downlights the whole ceiling read mauve). */
  ceiling: 0x606064,
  cream: 0xa49a88,
  /**
   * P7-265 (quality sweep row 21): the cream paint is the wet concrete map softened round its mean (`softenMap`): faint
   * patches, damp and joints under the paint, not a flat fill. 35% of the map's variation; its own near detail at 0.3.
   */
  creamSoften: { mean: 0.082, strength: 0.35, min: 0.6, max: 1.3 },
  creamDetail: 0.3,
  /** P7-265: the office's carpet tiles and the corridor's linoleum take the shared grain (`grainMap`), no texture memory. */
  officeGrain: { tile: 0.5, strength: 0.6 },
  linoGrain: { tile: 0.6, strength: 0.25 },
  /** The corridor's lower wall (a scuffed green grey wainscot under a rail). */
  wainscot: 0x6e8074,
  lino: 0x6a665e,
  officeFloor: 0x5a5a62,
  /**
   * The red lacquer end caps under a dark grey tint (untinted, the red lacquer texture read as a saturated red sheet
   * filling the service gap view; flat paint read orange): deep oxblood with the grain still showing.
   */
  capTint: 0x4e4040,
  /** P7-230: a neutral dark grey (was 0x423838): the gap's lacquer still reads oxblood, but no longer floods the view red. */
  capGapTint: 0x383838,
  /** Machine lamp gain at full (unlit vertex colour times this; small strips, so a little bloom). */
  lampGain: 1.7,
  /** The machine screens and playfields (steady, under the bloom threshold). */
  screenGain: 0.85,
  fieldGain: 0.55,
  /** P7-236: the machine screens' scrolling reel (atlas), how fast it scrolls (atlas widths a second). */
  reelGain: 0.8,
  reelSpeed: 0.006,
  /** P7-236: the glass sheen's gain (two additive streaks across each window, `glassStreaks`). */
  glass: 1.0,
  /** P7-236: the counter cabinet laminate's tile (m): one panel column per machine (two columns a tile). */
  cabinetTile: 1.08,
  /** P7-256: the machine kits' chrome reflection: the environment's radiance times `gain` plus `lift` (linear, warm). */
  chrome: { gain: 3.6, lift: [0.11, 0.1, 0.085] as [number, number, number] },
} as const;

/**
 * P3-025 light shafts (render only, `src/render/volumes.ts`): the cigarette smoke under the ceiling caught in each hall
 * downlight's cone and the prize counter's spot. Strength is display light per metre (a 3 m cone takes about 0.1).
 */
export const PACHINKO_VOLUMES = {
  hall: { shape: 'cone', dir: [0, -1, 0], length: 3.2, radius: [0.14, 1.45], color: 0xffd8b4, strength: 0.11, fade: [0.03, 0.08], noise: { scale: 1.1, scroll: [0.03, 0.015, -0.02], amount: 0.55 }, moteBand: [0.6, 0.97], motes: 0.25, moteGain: 0.6 },
  prize: { shape: 'cone', length: 3.1, radius: [0.12, 1.1], color: 0xfff0dc, strength: 0.1, fade: [0.03, 0.1], noise: { scale: 1.3, scroll: [0.02, 0.02, 0.01], amount: 0.5 }, moteBand: [0.5, 0.95], motes: 0.3, moteGain: 0.6 },
} as const satisfies { hall: Omit<LightVolume, 'id' | 'from'>; prize: Omit<LightVolume, 'id' | 'from' | 'dir'> };

/**
 * P3-025 glare (render only, `src/render/glare.ts`): the brightest machine faces, the crown lamps of each row's end machines
 * on the main aisles (a rat height camera looks along a row into them). Faint and small: at most 2 (Medium) or 3 (High) at once.
 */
export const PACHINKO_GLARE = {
  face: { kind: 'point', strength: 0.32, spread: [0.55, -0.25], side: 0.2, clear: 0.25, size: 0.08, near: 2.6 },
  /** Machines (row index) whose crowns glare: the row ends. */
  machines: [0, 15],
} as const satisfies { face: Omit<GlareSource, 'id' | 'at' | 'axis' | 'color'>; machines: readonly number[] };

/** Light colours and strengths (cd). The gem reads these. */
const LIGHTS = {
  hall: { color: 0xffe2c0, cd: 24, dist: 7.0, angle: 1.05 },
  hallBack: { color: 0xffe2c0, cd: 22, dist: 7.0, angle: 1.15 },
  prize: { color: 0xfff0d8, cd: 14, dist: 5.0, angle: 1.0 },
  corridor: { color: 0xd8e8f0, cd: 2.4, dist: 2.3 },
  desk: { color: 0xffc078, cd: 1.8, dist: 3.2 },
  vestibule: { color: 0xffb070, cd: 2.0, dist: 2.6 },
} as const;

/** Machine frame colours (the cabinets' trim) and screen gradients (top, bottom). */
const FRAMES = MACHINE_FRAMES;
const SCREENS: ReadonlyArray<readonly [number, number]> = [
  [0x40d8ff, 0x1830a0],
  [0xff5ab0, 0x5a1060],
  [0xffd040, 0xd03010],
  [0x60ff90, 0x106040],
  [0xb070ff, 0x301080],
];
/**
 * Playfield tints (top, bottom): P7-236 a light hue shift over each board's own painted colours (the four boards repeat
 * along a row, so the tint keeps neighbours with the same board apart across the hall).
 */
const FIELD_TINTS: ReadonlyArray<readonly [number, number]> = [
  [0xffffff, 0xffffff],
  [0xffe8f0, 0xf0e8ff],
  [0xe8f4ff, 0xfff4e8],
  [0xfff6dc, 0xffe4dc],
  [0xecffe8, 0xe8f0ff],
];
const LAMP_COLORS = [0xff4060, 0x40e0ff, 0xffd040, 0xff70f0, 0x70ff90, 0xffa040] as const;

/** A wall piece split round rectangular holes: pieces (a0, a1 along the wall, y0, y1) that tile the wall minus the holes. */
function wallPieces(lo: number, hi: number, y0: number, y1: number, holes: ReadonlyArray<{ a0: number; a1: number; y0: number; y1: number }>): Array<[number, number, number, number]> {
  const cuts = [...new Set([lo, hi, ...holes.flatMap((h) => [h.a0, h.a1])])].filter((a) => a >= lo && a <= hi).sort((a, b) => a - b);
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i] as number;
    const b = cuts[i + 1] as number;
    if (b - a < 1e-6) continue;
    const m = (a + b) / 2;
    const hs = holes.filter((h) => m > h.a0 && m < h.a1).sort((p, q) => p.y0 - q.y0);
    let y = y0;
    for (const h of hs) {
      if (h.y0 > y + 1e-6) out.push([a, b, y, h.y0]);
      y = Math.max(y, h.y1);
    }
    if (y < y1 - 1e-6) out.push([a, b, y, y1]);
  }
  return out;
}

/** Quads facing out of a row (normal +z or -z) collected into one geometry: position, normal, uv, colour (top, bottom). */
class QuadSet {
  private readonly geos: THREE.BufferGeometry[] = [];

  add(cx: number, cy: number, z: number, w: number, h: number, out: 1 | -1, top: number, bottom = top, uv?: readonly [number, number, number, number]): void {
    const g = new THREE.PlaneGeometry(w, h);
    // P7-236: a rect of the machine atlas (u0, v0, u1, v1); without one the quad shows the whole texture.
    if (uv) {
      const a = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < a.count; k++) a.setXY(k, uv[0] + a.getX(k) * (uv[2] - uv[0]), uv[1] + a.getY(k) * (uv[3] - uv[1]));
    }
    if (out < 0) g.rotateY(Math.PI);
    g.translate(cx, cy, z);
    const ct = new THREE.Color(top);
    const cb = new THREE.Color(bottom);
    const col = new Float32Array(4 * 3);
    // PlaneGeometry: vertices 0 and 1 on top, 2 and 3 at the bottom.
    for (let i = 0; i < 4; i++) {
      const c = i < 2 ? ct : cb;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geos.push(g);
  }

  /** A quad facing along x (`out` +1 faces +x): `w` along z. */
  addX(x: number, cy: number, cz: number, w: number, h: number, out: 1 | -1, top: number, bottom = top): void {
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateY(out > 0 ? Math.PI / 2 : -Math.PI / 2);
    g.translate(x, cy, cz);
    const ct = new THREE.Color(top);
    const cb = new THREE.Color(bottom);
    const col = new Float32Array(4 * 3);
    for (let i = 0; i < 4; i++) {
      const c = i < 2 ? ct : cb;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geos.push(g);
  }

  build(): THREE.BufferGeometry | null {
    if (this.geos.length === 0) return null;
    const flat = this.geos.map((x) => (x.index ? x.toNonIndexed() : x));
    const g = mergeGeometries(flat);
    for (const x of [...this.geos, ...flat]) x.dispose();
    return g;
  }
}

async function build(ctx: BuildContext, _variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  const pb = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const statics: THREE.Mesh[] = [];
  const hasDom = typeof document !== 'undefined';
  const LK = PACHINKO_LOOK;

  // ---- Materials: the delivered carpet, glitter wall and cabinet textures; plain paint back of house.
  const carpet = kit.surface({ texture: 'tex_carpet_pachinko', tint: LK.carpet, wet: false });
  const glitter = kit.surface({ texture: 'tex_wall_pachinko_glitter', tint: LK.wall, wet: false });
  const cabinet = kit.surface({ texture: 'tex_pachinko_cabinet', tint: LK.cabinet, wet: false });
  const ceilingMat = kit.surface({ color: LK.ceiling, roughness: 0.92, wet: false });
  // P7-265: back of house paint over the wet concrete map (the hall's textures are not plaster), softened to a pale cream.
  const cream = softenMap(kit.surface({ texture: 'tex_concrete_wet', tint: LK.cream, roughness: 0.88, wet: false }), LK.creamSoften);
  const creamDetail = cream.userData['detail'] as { detailStrength: { value: number } } | undefined;
  if (creamDetail) creamDetail.detailStrength.value = LK.creamDetail;
  const lino = grainMap(kit.surface({ color: LK.lino, roughness: 0.55, wet: false }), LK.linoGrain);
  const officeFloor = grainMap(kit.surface({ color: LK.officeFloor, roughness: 0.95, wet: false }), LK.officeGrain);

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, o: { cast?: boolean; dynamic?: boolean } = {}): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.castShadow = o.cast ?? false;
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
  /** A collider only. */
  const col = (min: V3, max: V3, tag: string, surface?: Surface): void => {
    colliders.push(boxFromBounds(min, max, { tag, ...(surface ? { surface } : {}) }));
  };
  /** A drawn PartBuilder box between two corners. */
  const pbox = (mat: Parameters<PartBuilder['box']>[0], color: number, min: V3, max: V3): void => {
    pb.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  };

  // ---- Floors: the hall's carpet (cloth: quiet), the corridor's linoleum (tile), the staff room's carpet tiles, the
  // vestibule's red runner. Human nav floors are hidden boxes (the drawn floors merge).
  const navGeo = new THREE.BoxGeometry(1, 0.1, 1);
  geosOwn.push(navGeo);
  const navFloors: THREE.Mesh[] = [];
  const floor = (x0: number, z0: number, x1: number, z1: number, mat: THREE.Material, tag: string, surface: Surface): void => {
    tbox([x0, -0.1, z0], [x1, 0, z1], mat, tag, surface);
    const n = new THREE.Mesh(navGeo, mat);
    n.scale.set(x1 - x0, 1, z1 - z0);
    n.position.set((x0 + x1) / 2, -0.05, (z0 + z1) / 2);
    n.userData['nav'] = 'floor';
    n.visible = false;
    root.add(n);
    navFloors.push(n);
  };
  floor(PK.x0, PK.z0, EAST_WALL.x0, PK.z1, carpet, 'hall_floor', 'cloth');
  floor(ENTRANCE.vestibule.x0, ENTRANCE.vestibule.z0, ENTRANCE.vestibule.x1, PK.z0, carpet, 'vestibule_floor', 'cloth');
  floor(EAST_WALL.x0, STAFF_DOOR.z0, CORRIDOR.x0, STAFF_DOOR.z1, lino, 'staff_door_sill', 'tile');
  floor(CORRIDOR.x0, CORRIDOR.z0, CORRIDOR.x1, PK.z1, lino, 'corridor_floor', 'tile');
  floor(CORRIDOR.x1, STAFF_ROOM.door.z0, STAFF_ROOM.x0, STAFF_ROOM.door.z1, lino, 'office_door_sill', 'tile');
  floor(STAFF_ROOM.x0, STAFF_ROOM.z0, STAFF_ROOM.x1, PK.z1, officeFloor, 'office_floor', 'cloth');
  floor(BACK_EXIT.x0, PK.z1, BACK_EXIT.x1, PK.z1 + PK.wallT, lino, 'back_exit_sill', 'tile');

  // ---- Walls (rectangular door and duct openings, framed below; no gnawed holes here). The hall faces are the glitter
  // panels, the back of house is cream paint.
  const T = PK.wallT;
  const H = PK.ceiling;
  /** A wall along x (z0..z1 thick) or z (x0..x1 thick) with holes, in one or two materials (split through its thickness). */
  const wallX = (x0: number, x1: number, z0: number, z1: number, holes: Array<{ a0: number; a1: number; y0: number; y1: number }>, matLo: THREE.Material, matHi: THREE.Material, tag: string): void => {
    for (const [a, b, y0, y1] of wallPieces(x0, x1, -0.02, H, holes)) {
      col([a, y0, z0], [b, y1, z1], tag, 'concrete');
      const zm = (z0 + z1) / 2;
      if (matLo === matHi) mesh(tiledBox(b - a, y1 - y0, z1 - z0, tileForMaterial(matLo)), matLo, [(a + b) / 2, (y0 + y1) / 2, zm]);
      else {
        mesh(tiledBox(b - a, y1 - y0, zm - z0, tileForMaterial(matLo)), matLo, [(a + b) / 2, (y0 + y1) / 2, (z0 + zm) / 2]);
        mesh(tiledBox(b - a, y1 - y0, z1 - zm, tileForMaterial(matHi)), matHi, [(a + b) / 2, (y0 + y1) / 2, (zm + z1) / 2]);
      }
    }
  };
  const wallZ = (z0: number, z1: number, x0: number, x1: number, holes: Array<{ a0: number; a1: number; y0: number; y1: number }>, matLo: THREE.Material, matHi: THREE.Material, tag: string): void => {
    for (const [a, b, y0, y1] of wallPieces(z0, z1, -0.02, H, holes)) {
      col([x0, y0, a], [x1, y1, b], tag, 'concrete');
      const xm = (x0 + x1) / 2;
      if (matLo === matHi) mesh(tiledBox(x1 - x0, y1 - y0, b - a, tileForMaterial(matLo)), matLo, [xm, (y0 + y1) / 2, (a + b) / 2]);
      else {
        mesh(tiledBox(xm - x0, y1 - y0, b - a, tileForMaterial(matLo)), matLo, [(x0 + xm) / 2, (y0 + y1) / 2, (a + b) / 2]);
        mesh(tiledBox(x1 - xm, y1 - y0, b - a, tileForMaterial(matHi)), matHi, [(xm + x1) / 2, (y0 + y1) / 2, (a + b) / 2]);
      }
    }
  };
  const ductHole = { a0: DUCT.z - DUCT.half - DUCT.t - 0.02, a1: DUCT.z + DUCT.half + DUCT.t + 0.02, y0: DUCT.floor - DUCT.t - 0.03, y1: DUCT.floor + DUCT.h + DUCT.t + 0.03 };
  // Front (south) wall: the hall part with the entrance, the back of house part.
  wallX(PK.x0 - T, EAST_WALL.x0, PK.z0 - T, PK.z0, [{ a0: ENTRANCE.x0, a1: ENTRANCE.x1, y0: -1, y1: ENTRANCE.h }], cream, glitter, 'wall_front');
  wallX(EAST_WALL.x0, PK.x1 + T, PK.z0 - T, PK.z0, [], cream, cream, 'wall_front_e');
  // Back (north) wall: the hall part, the corridor part with the back exit, the staff room part.
  wallX(PK.x0 - T, EAST_WALL.x0, PK.z1, PK.z1 + T, [], glitter, cream, 'wall_back');
  wallX(EAST_WALL.x0, PK.x1 + T, PK.z1, PK.z1 + T, [{ a0: BACK_EXIT.x0, a1: BACK_EXIT.x1, y0: -1, y1: BACK_EXIT.h }], cream, cream, 'wall_back_e');
  wallZ(PK.z0, PK.z1, PK.x0 - T, PK.x0, [], cream, glitter, 'wall_west');
  wallZ(PK.z0, PK.z1, PK.x1, PK.x1 + T, [], cream, cream, 'wall_east');
  // The hall's east wall: the staff door, the cable's sleeve over it, the duct's pass.
  wallZ(PK.z0, PK.z1, EAST_WALL.x0, EAST_WALL.x1, [
    { a0: STAFF_DOOR.z0, a1: STAFF_DOOR.z1, y0: -1, y1: STAFF_DOOR.h },
    { a0: CABLE_HOLE.z0, a1: CABLE_HOLE.z1, y0: CABLE_HOLE.y0, y1: CABLE_HOLE.y1 },
    ductHole,
  ], glitter, cream, 'wall_staff');
  // The corridor: its south end, its east wall (the staff room door, the duct's pass); the staff room's south wall.
  wallX(CORRIDOR.x0, CORRIDOR.x1 + T, CORRIDOR.z0 - T, CORRIDOR.z0, [], cream, cream, 'corridor_end');
  wallZ(CORRIDOR.z0 - T, PK.z1, CORRIDOR.x1, CORRIDOR.x1 + T, [{ a0: STAFF_ROOM.door.z0, a1: STAFF_ROOM.door.z1, y0: -1, y1: STAFF_ROOM.door.h }, ductHole], cream, cream, 'corridor_east');
  wallX(STAFF_ROOM.x0, PK.x1, STAFF_ROOM.z0 - T, STAFF_ROOM.z0, [], cream, cream, 'office_south');
  // A dark skirting along the hall's walls and the glitter wall's chrome trim band at 2.4 m.
  for (const [x0, z0, x1, z1] of [[0, 0, ENTRANCE.x0, 0.012], [ENTRANCE.x1, 0, 14, 0.012], [0, 11.988, 14, 12], [0, 0, 0.012, 12], [13.988, 0, 14, STAFF_DOOR.z0], [13.988, STAFF_DOOR.z1, 14, 12]] as const) pbox('paint', 0x1a1418, [x0, 0, z0], [x1, 0.1, z1]);
  for (const [x0, z0, x1, z1] of [[0, 0, 14, 0.012], [0, 11.988, 14, 12], [0, 0, 0.012, 12], [13.988, 0, 14, 12]] as const) pbox('metal', 0xc8c0b0, [x0, 2.38, z0], [x1, 2.42, z1]);

  // ---- Ceiling: one slab over everything, the vestibule's soffit.
  tbox([PK.x0 - T, H, ENTRANCE.vestibule.z0 - 0.1], [PK.x1 + T, H + PK.slab, PK.z1 + T], ceilingMat, 'ceiling', 'concrete');
  {
    const V = ENTRANCE.vestibule;
    tbox([V.x0 - 0.2, V.h, V.z0], [V.x1 + 0.2, H, PK.z0 - T], cream, 'vestibule_soffit', 'concrete');
    tbox([V.x0 - 0.2, -0.02, V.z0], [V.x0, V.h, PK.z0 - T], glitter, 'vestibule_w', 'concrete');
    tbox([V.x1, -0.02, V.z0], [V.x1 + 0.2, V.h, PK.z0 - T], glitter, 'vestibule_e', 'concrete');
    // The outer glass doors (shut: the arcade's doors are the shotengai's) with the arcade's neon beyond them.
    col([V.x0, 0, V.z0 - 0.06], [V.x1, V.h, V.z0], 'vestibule_doors', 'metal');
    pbox('metal', 0x9a9aa0, [V.x0, 0, V.z0 - 0.05], [V.x0 + 0.06, V.h, V.z0]);
    pbox('metal', 0x9a9aa0, [V.x1 - 0.06, 0, V.z0 - 0.05], [V.x1, V.h, V.z0]);
    pbox('metal', 0x9a9aa0, [ENTRANCE_X - 0.03, 0, V.z0 - 0.05], [ENTRANCE_X + 0.03, V.h, V.z0]);
    pbox('metal', 0x9a9aa0, [V.x0, V.h - 0.08, V.z0 - 0.05], [V.x1, V.h, V.z0]);
    pbox('rubber', 0x202022, [V.x0, 0, V.z0 - 0.04], [V.x1, 0.05, V.z0 - 0.01]);
    // The inner doors slid open into their pockets either side of the doorway.
    for (const [a, b] of [[ENTRANCE.x0 - 0.78, ENTRANCE.x0 + 0.02], [ENTRANCE.x1 - 0.02, ENTRANCE.x1 + 0.78]] as const) {
      pbox('metal', 0x9a9aa0, [a, 0, PK.z0 - 0.14], [b, 0.08, PK.z0 - 0.1]);
      pbox('metal', 0x9a9aa0, [a, ENTRANCE.h - 0.08, PK.z0 - 0.14], [b, ENTRANCE.h, PK.z0 - 0.1]);
    }
  }
  // The street seen through the outer doors (an emissive panel a little beyond them: the arcade's magenta and cyan).
  const streetMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  matsOwn.push(streetMat);
  {
    const V = ENTRANCE.vestibule;
    const q = new QuadSet();
    q.add(ENTRANCE_X, 1.3, V.z0 - 0.4, V.x1 - V.x0 + 1, 2.8, 1, 0x30183a, 0x101828);
    const g = q.build();
    if (g) {
      const m = mesh(g, streetMat, [0, 0, 0], { dynamic: true });
      m.name = 'pk_street';
      m.userData['reflectCard'] = false;
    }
  }

  await ctx.slice?.();

  // ---- The machine islands. Each row: a cabinet bodied counter to the top (its collider is the whole row; the backs in the
  // service gap are steel panels: kicks off them ring), the steel ball tray ledge, 16 machines (frame, playfield, screen,
  // lamps, the upper tray, the handle), the data lamps on the top's front edge, the steel top, the end caps.
  // P7-236: the machines' atlas (four boards, the data lamp counts, the card faces, the badges, the screen reel), the
  // playfield material (boards, counts, card faces, badges: one draw), the screens on a clone of it (one upload) whose
  // offset scrolls the reel, the glass sheen (one draw), the machine kits as instances (`MachineSet`).
  const atlas = makeMachineAtlas();
  const reelTex = atlas.clone();
  disposers.push(() => atlas.dispose(), () => reelTex.dispose());
  const fieldMat = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, color: new THREE.Color().setScalar(LK.fieldGain) });
  fieldMat.name = 'pk_fields';
  const screenMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(LK.screenGain) });
  const reelMat = new THREE.MeshBasicMaterial({ map: reelTex, vertexColors: true, color: new THREE.Color().setScalar(LK.reelGain) });
  reelMat.name = 'pk_reels';
  const glassMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  glassMat.name = 'pk_glass';
  matsOwn.push(fieldMat, screenMat, reelMat, glassMat);
  const fields = new QuadSet();
  const screens = new QuadSet();
  const reels = new QuadSet();
  const streak = glassStreaks(LK.glass);
  const glassGeos: THREE.BufferGeometry[] = [];
  const lampPB = Array.from({ length: LAMP_GROUPS }, () => new PartBuilder());
  const glare: GlareSource[] = [];
  const machinePlaces: MachinePlace[] = [];
  const M = MACHINE;
  const A = MACHINE_ATLAS;
  const rowsOf = (isl: Island): Array<{ out: 1 | -1; face: number; back: number }> => [
    { out: -1, face: isl.zS, back: isl.gap0 },
    { out: 1, face: isl.zN, back: isl.gap1 },
  ];
  const bulbs = crownBulbs();
  let mi = 0;
  let rowIndex = 0;
  for (const isl of ISLANDS) {
    for (const row of rowsOf(isl)) {
      const s = row.out;
      const zLo = Math.min(row.face, row.back);
      const zHi = Math.max(row.face, row.back);
      // The row's body: one collider (the face and the back), the steel top (metal), drawn cabinet laminate.
      col([isl.x0, 0, zLo], [isl.x1, isl.top - 0.03, zHi], `island_${isl.id}`, 'metal');
      col([isl.x0, isl.top - 0.03, zLo], [isl.x1, isl.top, zHi], `island_${isl.id}_top`, 'metal');
      // (Drawn between the end caps: a shared face z-fought with the caps.) P7-236: the laminate at one panel column per
      // machine (`LK.cabinetTile`; at its own 0.5 m tile it read as brick from the aisle), a darker lacquer tint.
      mesh(tiledBox(isl.x1 - isl.x0 - 2 * M.cap, isl.top - 0.03, zHi - zLo, LK.cabinetTile), cabinet, [(isl.x0 + isl.x1) / 2, (isl.top - 0.03) / 2, (zLo + zHi) / 2]);
      pbox('steel', 0xb8bcc4, [isl.x0, isl.top - 0.03, zLo], [isl.x1, isl.top, zHi]);
      // The ball rails along the top (flush strips, no collider).
      for (const k of [0.32, 0.68]) {
        const z = zLo + (zHi - zLo) * k;
        pbox('steel', 0xdfe2e8, [isl.x0 + 0.1, isl.top, z - 0.012], [isl.x1 - 0.1, isl.top + 0.004, z + 0.012]);
      }
      // The steel back panels in the service gap (riveted seams every machine).
      const bz = row.back - s * 0.004;
      pbox('enamel', 0x464a52, [isl.x0 + M.cap, 0.04, Math.min(bz, row.back)], [isl.x1 - M.cap, isl.top - 0.04, Math.max(bz, row.back)]);
      for (let i = 0; i <= M.n; i++) pbox('steel', 0x7a7e86, [isl.x0 + M.cap + i * M.w - 0.012, 0.04, Math.min(bz, row.back) - 0.006], [isl.x0 + M.cap + i * M.w + 0.012, isl.top - 0.04, Math.max(bz, row.back) + 0.006]);
      // A stiffener rib along the back at mid height and a yellow service label on every other panel.
      pbox('steel', 0x50545c, [isl.x0 + M.cap, 0.92, Math.min(bz, row.back) - 0.008], [isl.x1 - M.cap, 0.96, Math.max(bz, row.back) + 0.008]);
      const lz = bz - s * 0.002;
      for (let i = 1; i < M.n; i += 2) pbox('paper', 0xd8b030, [isl.x0 + M.cap + (i + 0.5) * M.w - 0.05, 1.25, Math.min(bz, lz)], [isl.x0 + M.cap + (i + 0.5) * M.w + 0.05, 1.31, Math.max(bz, lz)]);
      // The ledge: steel, the length of the row, a lip at its edge.
      const lz0 = row.face;
      const lz1 = row.face + s * M.ledge.out;
      col([isl.x0 + M.cap, M.ledge.top - M.ledge.t, Math.min(lz0, lz1)], [isl.x1 - M.cap, M.ledge.top, Math.max(lz0, lz1)], `ledge_${isl.id}`, 'metal');
      pbox('steel', 0xc8ccd2, [isl.x0 + M.cap, M.ledge.top - M.ledge.t, Math.min(lz0, lz1)], [isl.x1 - M.cap, M.ledge.top, Math.max(lz0, lz1)]);
      pbox('steel', 0xa8acb2, [isl.x0 + M.cap, M.ledge.top, lz1 - s * 0.008], [isl.x1 - M.cap, M.ledge.top + 0.012, lz1]);
      // A black kick plate at the counter's foot; P7-236: a chrome kick rail on it (8 cm up) and a gold trim line under
      // the ledge, so the counter reads as a lacquered cabinet with fittings.
      pbox('paint', 0x141216, [isl.x0 + M.cap, 0, Math.min(row.face, row.face + s * 0.01)], [isl.x1 - M.cap, 0.08, Math.max(row.face, row.face + s * 0.01)]);
      pbox('metal', 0xd4d8de, [isl.x0 + M.cap, 0.08, Math.min(row.face, row.face + s * 0.016)], [isl.x1 - M.cap, 0.095, Math.max(row.face, row.face + s * 0.016)]);
      pbox('metal', 0xd8b050, [isl.x0 + M.cap, M.ledge.top - M.ledge.t - 0.016, Math.min(row.face, row.face + s * 0.006)], [isl.x1 - M.cap, M.ledge.top - M.ledge.t - 0.006, Math.max(row.face, row.face + s * 0.006)]);
      for (let i = 0; i < M.n; i++, mi++) {
        const x = machineX(isl, i);
        const at = (p: V3): V3 => toHall(p, x, row.face, s);
        const frame = FRAMES[(mi * 5 + (isl.id === 'a' ? 0 : 3)) % FRAMES.length] as number;
        const group = (mi * 7 + i) % LAMP_GROUPS;
        const board = boardOf(rowIndex, i);
        // The machine's kit (frame, crown, lower panel, trays, handle, card unit) is an instance; about half hold balls.
        machinePlaces.push({ x, faceZ: row.face, out: s, color: frame, balls: (mi * 7 + 3) % 9 < 4 ? 4 + (mi % 5) : 0 });
        // The playfield (3 cm behind the glass), its tint shifted per machine; the glass sheet; the screen on the reel.
        const W = MK.win;
        const wc = at([MK.bx, (W.y0 + W.top) / 2, MK.fieldZ]);
        const tint = FIELD_TINTS[(mi * 5 + i * 3) % FIELD_TINTS.length] as readonly [number, number];
        fields.add(wc[0], wc[1], wc[2], 2 * W.hw, W.top - W.y0, s, tint[0], tint[1], atlasUV(A.boards[board] as AtlasRect));
        glassGeos.push(streak.clone().applyMatrix4(machineMatrix(x, row.face, s)));
        const sw = 2 * W.hw * BOARD_SCREEN.w;
        const sh = (W.top - W.y0) * BOARD_SCREEN.h;
        const sc = at([MK.bx + (BOARD_SCREEN.cu - 0.5) * 2 * W.hw, W.y0 + (W.top - W.y0) * BOARD_SCREEN.cv, MK.fieldZ + 0.001]);
        const st = SCREENS[(mi * 3 + i) % SCREENS.length] as readonly [number, number];
        reels.add(sc[0], sc[1], sc[2], sw, sh, s, st[0], st[1], reelUV(mi, sw / sh));
        // The card unit's face and the lower panel's badge.
        const C = MK.card;
        const cf = at([C.x, (C.face.y0 + C.face.y1) / 2, C.d + 0.0015]);
        fields.add(cf[0], cf[1], cf[2], 2 * C.hw - 0.008, C.face.y1 - C.face.y0, s, 0xffffff, 0xffffff, atlasUV(A.cards[mi % A.cards.length] as AtlasRect));
        const B = MK.badge;
        const bc = at([B.x, B.y, MK.lowDepth + 0.0015]);
        fields.add(bc[0], bc[1], bc[2], B.w, B.h, s, 0xffffff, 0xffffff, atlasUV(A.badges[board] as AtlasRect));
        // Lamps: two strips down the frame beside the glass, five bulbs on the crown, the round lamp on the data lamp box,
        // the handle's red stop button (the group's flicker).
        const lc = LAMP_COLORS[(mi + (i % 2) * 3) % LAMP_COLORS.length] as number;
        const crownColor = LAMP_COLORS[(mi + 2) % LAMP_COLORS.length] as number;
        const lp = lampPB[group] as PartBuilder;
        for (const sx of [-1, 1]) lp.box('glow', lc, [0.012, 0.36, 0.006], { at: at([MK.bx + sx * 0.213, 1.18, MK.depth + 0.003]) });
        bulbs.forEach((b, k) => lp.add('glow', k % 2 ? 0xfff4e0 : crownColor, new THREE.IcosahedronGeometry(0.011, 0), { at: at(b) }));
        lp.cyl('glow', 0xff3020, 0.0055, 0.0055, 0.006, { at: at([MK.handle.x + 0.016, MK.handle.y + 0.016, MK.lowDepth + 0.048]), rot: [HALF_PI, 0, 0] }, 8);
        // P3-025: the row ends' crown lamps glare into a camera looking along the aisle (render only).
        if ((PACHINKO_GLARE.machines as readonly number[]).includes(i)) glare.push({ id: `pk_face_${isl.id}_${s > 0 ? 'n' : 's'}_${i}`, ...PACHINKO_GLARE.face, color: crownColor, at: at([MK.bx, MK.y1 + MK.crown.rise * 0.5, MK.crown.z1 + 0.015]), axis: [0, 0, s] });
        // The data lamp on the top's front edge: a dark box, a red 3 digit count, a round lamp on top.
        const dz = row.face - s * (M.lamp.d / 2 + 0.005);
        col([x - M.lamp.w / 2, isl.top, dz - M.lamp.d / 2], [x + M.lamp.w / 2, isl.top + M.lamp.h, dz + M.lamp.d / 2], `data_lamp_${isl.id}`, 'metal');
        pb.box('plastic', 0x16141a, [M.lamp.w, M.lamp.h, M.lamp.d], { at: [x, isl.top + M.lamp.h / 2, dz] });
        fields.add(x, isl.top + 0.06, dz + s * (M.lamp.d / 2 + 0.002), M.lamp.w - 0.04, 0.05, s, 0xffffff, 0xffffff, atlasUV(A.digits[(mi * 3 + i) % A.digits.length] as AtlasRect));
        lp.cyl('glow', lc, 0.03, 0.034, 0.03, { at: [x, isl.top + M.lamp.h + 0.015, dz] }, 14);
        // An ashtray on the ledge by every other machine (P7-236: 1 cm further out, clear of the lower panel).
        if (i % 2 === 1) {
          pb.cyl('metal', 0xb8bcc4, 0.045, 0.04, 0.022, { at: [x + 0.2, M.ledge.top + 0.011, row.face + s * 0.095] }, 16);
          pb.cyl('metal', 0x3a3a3e, 0.036, 0.036, 0.003, { at: [x + 0.2, M.ledge.top + 0.021, row.face + s * 0.095] }, 16);
        }
      }
      rowIndex++;
      // The end caps: red lacquer panels with a gold edge, a little proud of the row's face.
      for (const [a, b] of [[isl.x0 - 0.006, isl.x0 + M.cap], [isl.x1 - M.cap, isl.x1 + 0.006]] as const) {
        pbox('lacquer', LK.capTint, [a, 0, Math.min(row.face + s * 0.03, row.back)], [b, isl.top, Math.max(row.face + s * 0.03, row.back)]);
        pbox('metal', 0xd8b050, [a - 0.004, isl.top - 0.05, Math.min(row.face + s * 0.032, row.back)], [b + 0.004, isl.top - 0.02, Math.max(row.face + s * 0.032, row.back)]);
      }
    }
    // The steel cover over the service gap east of the chimney, and the gap's east end panel.
    col([isl.chimneyX1, isl.top - 0.03, isl.gap0], [isl.x1, isl.top, isl.gap1], `island_${isl.id}_cover`, 'metal');
    pbox('steel', 0xb0b4bc, [isl.chimneyX1, isl.top - 0.03, isl.gap0], [isl.x1, isl.top, isl.gap1]);
    pbox('steel', 0x9a9ea6, [isl.chimneyX1 - 0.02, isl.top - 0.06, isl.gap0], [isl.chimneyX1, isl.top, isl.gap1]);
    col([isl.x1 - M.cap, 0, isl.gap0], [isl.x1, isl.top, isl.gap1], `island_${isl.id}_end`, 'metal');
    pbox('lacquer', LK.capGapTint, [isl.x1 - M.cap, 0, isl.gap0], [isl.x1, isl.top, isl.gap1]);
    // In the gap: the ball supply pipe along the north back, its brackets, a coiled cable on the floor.
    pb.cyl('steel', 0x9aa0a8, 0.018, 0.018, isl.x1 - isl.x0 - 0.5, { at: [(isl.x0 + isl.x1) / 2 + 0.2, 1.12, isl.gap1 - 0.03], rot: [0, 0, HALF_PI] }, 10);
    for (let x = isl.x0 + 1.1; x < isl.x1 - 0.3; x += 1.1) pbox('steel', 0x6a6e76, [x - 0.01, 1.08, isl.gap1 - 0.05], [x + 0.01, 1.14, isl.gap1]);
  }
  // A ball hopper on island A's cover (the parlour's ball lift), out of route B's way.
  pbox('steel', 0xa8acb4, [6.3, ISLAND_A.top, 3.85], [6.7, ISLAND_A.top + 0.3, 4.15]);
  col([6.3, ISLAND_A.top, 3.85], [6.7, ISLAND_A.top + 0.3, 4.15], 'hopper', 'metal');
  pb.cyl('steel', 0x8a8e96, 0.03, 0.03, PK.ceiling - ISLAND_A.top - 0.3, { at: [6.5, (ISLAND_A.top + 0.3 + PK.ceiling) / 2, 4.0] }, 10);

  // The machines' lamp groups (one material each, flickered), the playfields and the screens.
  const lampMats: THREE.MeshBasicMaterial[] = [];
  const lampMeshes: THREE.Mesh[] = [];
  for (let g = 0; g < LAMP_GROUPS; g++) {
    const geos = (lampPB[g] as PartBuilder).build();
    const geo = geos.get('glow');
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(LK.lampGain) });
    mat.name = `pk_lamps_${g}`;
    matsOwn.push(mat);
    lampMats.push(mat);
    if (!geo) continue;
    const m = mesh(geo, mat, [0, 0, 0], { dynamic: true });
    m.name = `pk_lamps_${g}`;
    m.userData['reflectCard'] = false;
    lampMeshes.push(m);
  }

  // P7-236: the 64 machine kits as instances (near and far levels by camera distance), the balls in their trays.
  const trayBallMat = new THREE.MeshStandardMaterial({ color: 0xd9dde3, metalness: 0.55, roughness: 0.26 });
  trayBallMat.name = 'pk_tray_balls';
  matsOwn.push(trayBallMat);
  // P7-256: the kits' chrome (the trim ring round the glass, the trays, the handle) on its own metal material whose
  // reflection is lifted (`useEnvGain`): under the hall's dim interior map it read mid grey; a parlour's chrome mirrors a
  // hall of lit machines. The hall's other metal (rails, trims) keeps the shared one.
  const chrome = useEnvGain(propKit.ownMaterial('metal', 'pk_chrome') as THREE.MeshStandardMaterial, LK.chrome);
  const machines = new MachineSet(machinePlaces, (id) => (id === 'metal' ? chrome : propKit.material(id)), trayBallMat);
  root.add(machines.group);
  disposers.push(() => machines.dispose());

  await ctx.slice?.();

  // ---- The prize counter, the cartons and the prize stands (route A's shelf run).
  {
    const C = COUNTER;
    col([C.x0, 0, C.z0], [C.x1, C.top, C.z1], 'counter', 'wood');
    pbox('paint', 0x2a1822, [C.x0 + 0.03, 0, C.z0], [C.x1, C.top - 0.04, C.z1]);
    pbox('wood', 0xd8c8a8, [C.x0 - 0.02, C.top - 0.04, C.z0 - 0.02], [C.x1 + 0.02, C.top, C.z1 + 0.02]);
    pbox('metal', 0xd8b050, [C.x0, 0.82, C.z0], [C.x0 + 0.032, 0.85, C.z1]);
    // The front's lit prize window (a strip of prizes behind glass, steady emissive).
    screens.addX(C.x0 - 0.002, 0.5, (C.z0 + C.z1) / 2, C.z1 - C.z0 - 0.2, 0.4, -1, 0x6a4a6a, 0x2a1a2a);
    // The prizes in the window: rows of boxed goods, lit from behind (cigarette cartons, sweets, figures).
    for (let r = 0; r < 2; r++)
      for (let z = C.z0 + 0.2; z < C.z1 - 0.2; z += 0.17) {
        const k = Math.round(z * 37 + r * 11);
        const h = 0.09 + (k % 3) * 0.025;
        screens.addX(C.x0 - 0.004, 0.33 + r * 0.19 + h / 2, z, 0.12, h, -1, prizeColorOf(k), prizeColorOf(k + 3));
      }
    pbox('metal', 0xd8b050, [C.x0 - 0.008, 0.28, C.z0 + 0.08], [C.x0 + 0.03, 0.3, C.z1 - 0.08]);
    pbox('metal', 0xd8b050, [C.x0 - 0.008, 0.7, C.z0 + 0.08], [C.x0 + 0.03, 0.72, C.z1 - 0.08]);
    // Prizes on the counter's south end (the north end stays clear for the route), a bell, a tray of tokens.
    const prizeColors = [0xe04040, 0x40a0e0, 0xf0c040, 0x60c060, 0xf080c0, 0xffffff];
    for (let i = 0; i < 6; i++) pb.box(i % 2 ? 'cardboard' : 'paint', prizeColors[i] as number, [0.12, 0.06 + (i % 3) * 0.03, 0.08], { at: [C.x0 + 0.15 + (i % 2) * 0.22, C.top + 0.03 + (i % 3) * 0.015, C.z0 + 0.25 + i * 0.22], rot: [0, i * 0.3, 0] });
    pb.cyl('metal', 0xd8b050, 0.03, 0.035, 0.03, { at: [C.x0 + 0.18, C.top + 0.015, 1.95] }, 14);
    pb.sphere('metal', 0xe8e8ec, 0.012, { at: [C.x0 + 0.18, C.top + 0.04, 1.95] }, 8);
    pbox('plastic', 0x2a2a30, [C.x0 + 0.1, C.top, 2.1], [C.x0 + 0.42, C.top + 0.02, 2.32]);
    // Behind the counter: the cash drawer, a stool for the clerk.
    pbox('metal', 0x5a5a62, [C.x1, 0.7, 1.4], [C.x1 + 0.12, 0.9, 1.9]);
  }
  {
    const K = CARTONS;
    col([K.x0, 0, K.z0], [K.x1, K.top, K.z1], 'cartons', 'cardboard');
    pb.box('cardboard', 0xc8a878, [K.x1 - K.x0, 0.2, K.z1 - K.z0], { at: [(K.x0 + K.x1) / 2, 0.1, (K.z0 + K.z1) / 2] });
    pb.box('cardboard', 0xb89868, [K.x1 - K.x0 - 0.04, K.top - 0.2, K.z1 - K.z0 - 0.03], { at: [(K.x0 + K.x1) / 2 - 0.01, 0.2 + (K.top - 0.2) / 2, (K.z0 + K.z1) / 2], rot: [0, 0.04, 0] });
    for (const y of [0.2, K.top]) pbox('paper', 0xd8c8a0, [K.x0 + 0.17, y - 0.002, K.z0], [K.x0 + 0.23, y + 0.001, K.z1]);
  }
  for (const st of STANDS) {
    const x0 = COUNTER.x0;
    const x1 = COUNTER.x1;
    col([x0, 0, st.z0], [x1, st.top, st.z1], `stand_${st.id}`, st.surface);
    if (st.id === 'plush') {
      // A plush display: a lacquered cabinet with a pink felt top, plush toys along its back edge.
      pbox('lacquer', 0x9a5a5c, [x0, 0, st.z0], [x1, st.top - 0.03, st.z1]);
      pbox('cloth', 0xe890b8, [x0 - 0.01, st.top - 0.03, st.z0 - 0.01], [x1 + 0.01, st.top, st.z1 + 0.01]);
      for (let i = 0; i < 3; i++) {
        const z = st.z0 + 0.15 + i * 0.25;
        const c = [0xf0d080, 0x90c0f0, 0xf0a0c0][i] as number;
        pb.sphere('cloth', c, 0.055, { at: [x1 - 0.07, st.top + 0.05, z], scale: [1, 0.95, 1] }, 12);
        pb.sphere('cloth', c, 0.04, { at: [x1 - 0.07, st.top + 0.13, z] }, 10);
        for (const e of [-1, 1]) pb.sphere('cloth', c, 0.016, { at: [x1 - 0.07, st.top + 0.17, z + e * 0.026] }, 8);
      }
      // The glass front shows more prizes inside (lit).
      screens.addX(x0 - 0.002, st.top * 0.5, (st.z0 + st.z1) / 2, st.z1 - st.z0 - 0.1, st.top * 0.6, -1, 0x6a4a6a, 0x2a1a2a);
      // Plush toys behind its glass (round shapes: two stacked squares each, pastel).
      for (let r = 0; r < 3; r++)
        for (let z = st.z0 + 0.14; z < st.z1 - 0.1; z += 0.18) {
          const c = [0xf0d080, 0x90c0f0, 0xf0a0c0, 0xb0e8a0][Math.round(z * 13 + r) % 4] as number;
          screens.addX(x0 - 0.004, st.top * 0.25 + r * st.top * 0.2, z, 0.12, 0.1, -1, c, c);
          screens.addX(x0 - 0.004, st.top * 0.25 + r * st.top * 0.2 + 0.08, z, 0.08, 0.07, -1, c, c);
        }
    } else {
      // Open wooden shelves facing the hall, boxed prizes on each board, the top board (or its cartons) the route's step.
      const boards = st.id === 'shelf' ? [0.06, 0.48, 0.9, 1.3] : [0.06, 0.48, 0.92, 1.36];
      pbox('wood', 0x6a4a32, [x0, 0, st.z0], [x1, st.top, st.z0 + 0.025]);
      pbox('wood', 0x6a4a32, [x0, 0, st.z1 - 0.025], [x1, st.top, st.z1]);
      pbox('wood', 0x5a3e2a, [x1 - 0.025, 0, st.z0], [x1, st.top, st.z1]);
      const topY = st.id === 'stock' ? st.top - 0.16 : st.top;
      for (const y of [...boards, topY - 0.025]) pbox('wood', 0x8a6a4a, [x0, y, st.z0], [x1, y + 0.025, st.z1]);
      let n = 0;
      for (const y of boards.slice(1)) {
        for (let z = st.z0 + 0.06; z < st.z1 - 0.12; z += 0.17, n++) {
          const h = 0.12 + (n % 3) * 0.06;
          pb.box(n % 3 === 0 ? 'cardboard' : 'paint', prizeColorOf(n), [0.3, h, 0.13], { at: [x0 + 0.22, y + 0.025 + h / 2, z + 0.065] });
        }
      }
      if (st.id === 'stock') {
        // Cartons of stock on the top board (the route walks on them).
        pb.box('cardboard', 0xc4a474, [x1 - x0, 0.16, st.z1 - st.z0], { at: [(x0 + x1) / 2, st.top - 0.08, (st.z0 + st.z1) / 2] });
        pbox('paper', 0xd8c8a0, [(x0 + x1) / 2 - 0.03, st.top - 0.001, st.z0], [(x0 + x1) / 2 + 0.03, st.top + 0.001, st.z1]);
      }
    }
  }

  // ---- The staff door (open into the corridor against its west wall), its frame, the plate.
  {
    const D = STAFF_DOOR;
    for (const z of [D.z0, D.z1]) pbox('metal', 0x6a6a70, [EAST_WALL.x0 - 0.02, 0, z - 0.025], [EAST_WALL.x1 + 0.02, D.h, z + 0.025]);
    pbox('metal', 0x6a6a70, [EAST_WALL.x0 - 0.02, D.h - 0.04, D.z0], [EAST_WALL.x1 + 0.02, D.h, D.z1]);
    col([CORRIDOR.x0, 0, D.z0 - 0.9], [CORRIDOR.x0 + 0.045, D.h - 0.02, D.z0], 'staff_door_leaf', 'metal');
    pbox('enamel', 0x8a8478, [CORRIDOR.x0, 0, D.z0 - 0.9], [CORRIDOR.x0 + 0.045, D.h - 0.02, D.z0]);
    pb.cyl('metal', 0xc8c8cc, 0.01, 0.01, 0.1, { at: [CORRIDOR.x0 + 0.07, 1.0, D.z0 - 0.8], rot: [HALF_PI, 0, 0] }, 8);
  }
  // ---- The cable line: a taped bundle of three cables in a narrow wire tray, hung on rods; the sleeve over the staff door.
  {
    const y = CABLE.top - CABLE.r;
    colliders.push({ shape: 'cylinder', pos: [(CABLE.x0 + CABLE.x1) / 2, y, CABLE.z], halfHeight: (CABLE.x1 - CABLE.x0) / 2, radius: CABLE.r, rot: [0, 0, Math.SQRT1_2, Math.SQRT1_2], tag: 'cable_line', surface: 'cloth' });
    const len = CABLE.x1 - CABLE.x0;
    pb.cyl('rubber', 0x1a1a1c, CABLE.r, CABLE.r, len, { at: [(CABLE.x0 + CABLE.x1) / 2, y, CABLE.z], rot: [0, 0, HALF_PI] }, 12);
    for (const dz of [-1, 1]) pb.cyl('rubber', 0x3a3a3e, 0.009, 0.009, len, { at: [(CABLE.x0 + CABLE.x1) / 2, y - 0.012, CABLE.z + dz * 0.016], rot: [0, 0, HALF_PI] }, 8);
    // Cloth tape wraps and the tray's side wires and rungs (under the bundle's top), its hangers to the ceiling.
    for (let x = CABLE.x0 + 0.15; x < CABLE.x1; x += 0.3) pb.cyl('cloth', 0xd8d0b8, CABLE.r + 0.002, CABLE.r + 0.002, 0.025, { at: [x, y, CABLE.z], rot: [0, 0, HALF_PI] }, 12);
    for (const dz of [-0.038, 0.038]) pb.cyl('steel', 0xa8acb2, 0.003, 0.003, len, { at: [(CABLE.x0 + CABLE.x1) / 2, y - 0.005, CABLE.z + dz], rot: [0, 0, HALF_PI] }, 6);
    for (let x = CABLE.x0 + 0.1; x < CABLE.x1; x += 0.25) pb.box('steel', 0xa8acb2, [0.004, 0.004, 0.08], { at: [x, y - CABLE.r - 0.003, CABLE.z] });
    for (const x of [13.5, 14.85]) {
      pb.cyl('steel', 0x8a8e96, 0.004, 0.004, PK.ceiling - (y - CABLE.r - 0.005), { at: [x, (PK.ceiling + y - CABLE.r) / 2, CABLE.z - 0.042] }, 6);
      pb.cyl('steel', 0x8a8e96, 0.004, 0.004, PK.ceiling - (y - CABLE.r - 0.005), { at: [x, (PK.ceiling + y - CABLE.r) / 2, CABLE.z + 0.042] }, 6);
      pb.box('steel', 0x8a8e96, [0.012, 0.006, 0.1], { at: [x, y - CABLE.r - 0.006, CABLE.z] });
    }
    // The sleeve: a steel collar plate round the hole on both faces, grey fire putty packed round the bundle.
    const H2 = CABLE_HOLE;
    for (const x of [EAST_WALL.x0 - 0.008, EAST_WALL.x1 + 0.008]) {
      pb.box('steel', 0x9a9ea6, [0.012, 0.04, H2.z1 - H2.z0 + 0.08], { at: [x, H2.y1 + 0.02, (H2.z0 + H2.z1) / 2] });
      pb.box('steel', 0x9a9ea6, [0.012, H2.y1 - H2.y0 + 0.08, 0.04], { at: [x, (H2.y0 + H2.y1) / 2, H2.z0 - 0.02] });
      pb.box('steel', 0x9a9ea6, [0.012, H2.y1 - H2.y0 + 0.08, 0.04], { at: [x, (H2.y0 + H2.y1) / 2, H2.z1 + 0.02] });
    }
    pb.box('paint', 0x8a8682, [EAST_WALL.x1 - EAST_WALL.x0, 0.02, H2.z1 - H2.z0], { at: [(EAST_WALL.x0 + EAST_WALL.x1) / 2, H2.y0 + 0.01, (H2.z0 + H2.z1) / 2] });
    for (const dz of [-1, 1]) pb.box('paint', 0x8a8682, [EAST_WALL.x1 - EAST_WALL.x0, H2.y1 - H2.y0, 0.09], { at: [(EAST_WALL.x0 + EAST_WALL.x1) / 2, (H2.y0 + H2.y1) / 2, CABLE.z + dz * 0.135] });
  }
  // ---- The corridor: the carton rack and the lower stack under the cable's end, a mop bucket, an extinguisher.
  {
    const R = RACK;
    col([R.x0, 0, R.z0], [R.x1, R.top, R.z1], 'rack', 'cardboard');
    for (const [x, z] of [[R.x0 + 0.02, R.z0 + 0.02], [R.x0 + 0.02, R.z1 - 0.02], [R.x1 - 0.02, R.z0 + 0.02], [R.x1 - 0.02, R.z1 - 0.02]] as const) pbox('wood', 0x7a5a3e, [x - 0.02, 0, z - 0.02], [x + 0.02, R.top - 0.2, z + 0.02]);
    for (const y of [0.1, 0.6, 1.1, R.top - 0.22]) pbox('wood', 0x8a6a4a, [R.x0, y, R.z0], [R.x1, y + 0.025, R.z1]);
    let n = 0;
    for (const y of [0.125, 0.625, 1.125]) for (let z = R.z0 + 0.05; z < R.z1 - 0.2; z += 0.25, n++) pb.box('cardboard', n % 2 ? 0xc4a474 : 0xb08e60, [0.4, 0.34, 0.22], { at: [(R.x0 + R.x1) / 2, y + 0.17, z + 0.11], rot: [0, (n % 3) * 0.04, 0] });
    pb.box('cardboard', 0xc8a878, [R.x1 - R.x0, 0.195, R.z1 - R.z0], { at: [(R.x0 + R.x1) / 2, R.top - 0.0975, (R.z0 + R.z1) / 2] });
    const S2 = STACK;
    col([S2.x0, 0, S2.z0], [S2.x1, S2.top, S2.z1], 'carton_stack', 'cardboard');
    pb.box('cardboard', 0xb89868, [S2.x1 - S2.x0, 0.45, S2.z1 - S2.z0], { at: [(S2.x0 + S2.x1) / 2, 0.225, (S2.z0 + S2.z1) / 2] });
    pb.box('cardboard', 0xc8a878, [S2.x1 - S2.x0 - 0.03, S2.top - 0.45, S2.z1 - S2.z0 - 0.02], { at: [(S2.x0 + S2.x1) / 2, 0.45 + (S2.top - 0.45) / 2, (S2.z0 + S2.z1) / 2], rot: [0, -0.05, 0] });
    // The mop bucket by the corridor's south end and the extinguisher on the wall by the back exit.
    pb.cyl('plastic', 0xd0b020, 0.15, 0.13, 0.28, { at: [14.55, 0.14, 4.2] }, 16);
    col([14.4, 0, 4.05], [14.7, 0.28, 4.35], 'mop_bucket', 'cloth');
    pb.cyl('wood', 0xb89060, 0.012, 0.012, 1.25, { at: [14.6, 0.75, 4.25], rot: [0.12, 0, -0.1] }, 8);
    pb.cyl('paint', 0xc02020, 0.06, 0.06, 0.45, { at: [15.45, 0.42, 11.3] }, 14);
    pb.cyl('metal', 0x2a2a2e, 0.02, 0.025, 0.06, { at: [15.45, 0.68, 11.3] }, 10);
    // (P3-025: it hangs on a wall bracket: a steel strap round it and the plate it is screwed to.)
    pbox('steel', 0x6a6e76, [15.5, 0.5, 11.27], [CORRIDOR.x1, 0.56, 11.33]);
    pb.cyl('steel', 0x6a6e76, 0.064, 0.064, 0.03, { at: [15.45, 0.53, 11.3] }, 14);
  }
  // ---- P3-025: the corridor's dressing (it read as bare grey lavender walls): a scuffed green grey wainscot under a rail and
  // a dark skirting on both walls, a cork notice board with pinned sheets, the electrical panel with its conduit, the staff
  // time card rack by the office door, a fire bell, a water pipe on brackets under the ceiling. Drawn parts only (no text).
  {
    const xw = CORRIDOR.x0;
    const xe = CORRIDOR.x1;
    const runs: Array<[number, number, number]> = [
      [xw, CORRIDOR.z0, STAFF_DOOR.z0 - 0.03],
      [xw, STAFF_DOOR.z1 + 0.03, PK.z1],
      [xe, CORRIDOR.z0, STAFF_ROOM.door.z0 - 0.03],
      [xe, STAFF_ROOM.door.z1 + 0.03, PK.z1],
    ];
    for (const [x, z0, z1] of runs) {
      const out = x === xw ? 1 : -1;
      const xa = x + Math.min(0, out * 0.012);
      const xb = x + Math.max(0, out * 0.012);
      pbox('paint', LK.wainscot, [xa, 0.1, z0], [xb, 1.02, z1]);
      pbox('paint', 0x1e1c1c, [x + Math.min(0, out * 0.016), 0, z0], [x + Math.max(0, out * 0.016), 0.1, z1]);
      pbox('wood', 0x6a5440, [x + Math.min(0, out * 0.022), 1.02, z0], [x + Math.max(0, out * 0.022), 1.06, z1]);
      // Scuffs on the wainscot at trolley height (darker strokes).
      for (let z = z0 + 0.4; z < z1 - 0.3; z += 0.9 + ((z * 7) % 3) * 0.2) pbox('paint', 0x4a5850, [x + Math.min(0, out * 0.0135), 0.3 + ((z * 11) % 4) * 0.05, z], [x + Math.max(0, out * 0.0135), 0.33 + ((z * 11) % 4) * 0.05, z + 0.18 + ((z * 5) % 3) * 0.05]);
    }
    // The notice board on the west wall (cork in a wood frame), four sheets pinned at slight angles, red pins.
    const nb = { z0: 7.0, z1: 7.9, y0: 1.22, y1: 1.76 };
    pbox('wood', 0x5a3e2a, [xw, nb.y0 - 0.025, nb.z0 - 0.025], [xw + 0.02, nb.y1 + 0.025, nb.z1 + 0.025]);
    pbox('cardboard', 0x9a7448, [xw, nb.y0, nb.z0], [xw + 0.026, nb.y1, nb.z1]);
    const sheets: Array<[number, number, number, number, number]> = [[7.18, 1.6, 0.21, 0.28, 0.05], [7.46, 1.55, 0.21, 0.3, -0.06], [7.72, 1.62, 0.15, 0.2, 0.08], [7.62, 1.36, 0.2, 0.14, -0.03]];
    for (const [z, y, w, h, r] of sheets) {
      pb.box('paper', 0xe6e2d6, [0.003, h, w], { at: [xw + 0.0285, y - h / 2 + 0.04, z], rot: [r, 0, 0] });
      pb.sphere('plastic', 0xc8281f, 0.006, { at: [xw + 0.032, y + 0.03, z] }, 6);
    }
    // The electrical panel on the east wall: a grey steel box, its door seam and latch, a conduit up to the ceiling.
    pbox('enamel', 0x8a8e88, [xe - 0.09, 1.3, 7.2], [xe, 1.92, 7.62]);
    pbox('steel', 0x5a5e58, [xe - 0.092, 1.33, 7.408], [xe - 0.09, 1.89, 7.412]);
    pb.box('metal', 0x2a2a2e, [0.012, 0.05, 0.02], { at: [xe - 0.096, 1.6, 7.5] });
    pb.cyl('steel', 0x8a8e96, 0.016, 0.016, PK.ceiling - 1.92, { at: [xe - 0.045, (PK.ceiling + 1.92) / 2, 7.41] }, 8);
    // The time card rack by the office door: a steel frame, slots of buff cards, a clock box over it.
    pbox('steel', 0x9a9ea6, [xe - 0.04, 1.08, 8.7], [xe, 1.56, 9.12]);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) pb.box('paper', i % 3 === 1 ? 0xd8c890 : 0xe4dcc0, [0.003, 0.09, 0.07], { at: [xe - 0.042, 1.18 + i * 0.06, 8.82 + j * 0.19] });
    pbox('plastic', 0xd8d4c8, [xe - 0.11, 1.62, 8.78], [xe, 1.84, 9.04]);
    pbox('plastic', 0x1a1a1e, [xe - 0.112, 1.68, 8.82], [xe - 0.11, 1.8, 9.0]);
    // A fire bell on the west wall by the back exit, its pull box under it.
    pb.cyl('paint', 0xc02020, 0.07, 0.07, 0.05, { at: [xw + 0.025, 1.95, 10.9], rot: [0, 0, HALF_PI] }, 16);
    pbox('paint', 0xc02020, [xw, 1.3, 10.83], [xw + 0.04, 1.44, 10.97]);
    // The water pipe along the east side under the ceiling (over the duct), on brackets.
    const pz0 = CORRIDOR.z0 + 0.05;
    pb.cyl('steel', 0xa8aca8, 0.022, 0.022, PK.z1 - pz0, { at: [xe - 0.12, PK.ceiling - 0.16, (pz0 + PK.z1) / 2], rot: [HALF_PI, 0, 0] }, 10);
    for (let z = pz0 + 0.4; z < PK.z1; z += 1.1) pbox('steel', 0x6a6e76, [xe - 0.14, PK.ceiling - 0.14, z - 0.012], [xe, PK.ceiling - 0.12, z + 0.012]);
  }
  // ---- P3-025: the staff room's wall air conditioner (its hum is in the ambience) over the safe, a drain hose down the wall.
  {
    pbox('plastic', 0xe0dcd0, [18.2, 2.25, PK.z1 - 0.22], [19.0, 2.53, PK.z1]);
    pbox('plastic', 0x9a968c, [18.24, 2.27, PK.z1 - 0.224], [18.96, 2.31, PK.z1 - 0.2]);
    pb.box('plastic', 0x6ad08a, [0.01, 0.006, 0.004], { at: [18.9, 2.47, PK.z1 - 0.222] });
    pb.cyl('rubber', 0x8a8a84, 0.008, 0.008, 1.3, { at: [19.03, 1.6, PK.z1 - 0.02] }, 6);
  }
  // ---- The staff room door (open into the room), the staff room: the desk, the box, the chair, the cabinet, the safe.
  {
    const D = STAFF_ROOM.door;
    for (const z of [D.z0, D.z1]) pbox('metal', 0x8a8478, [CORRIDOR.x1 - 0.02, 0, z - 0.025], [CORRIDOR.x1 + T + 0.02, D.h, z + 0.025]);
    pbox('metal', 0x8a8478, [CORRIDOR.x1 - 0.02, D.h - 0.04, D.z0], [CORRIDOR.x1 + T + 0.02, D.h, D.z1]);
    col([STAFF_ROOM.x0, 0, D.z1], [STAFF_ROOM.x0 + 0.045, D.h - 0.02, D.z1 + 0.9], 'office_door_leaf', 'wood');
    pbox('wood', 0x7a5a42, [STAFF_ROOM.x0, 0, D.z1], [STAFF_ROOM.x0 + 0.045, D.h - 0.02, D.z1 + 0.9]);
    const K = DESK;
    col([K.x0, 0, K.z0], [K.x1, K.top, K.z1], 'desk', 'wood');
    pbox('wood', 0x6a4a34, [K.x0 - 0.02, K.top - 0.035, K.z0 - 0.02], [K.x1 + 0.02, K.top, K.z1 + 0.02]);
    pbox('enamel', 0x4a4e56, [K.x1 - 0.45, 0, K.z0 + 0.02], [K.x1 - 0.02, K.top - 0.035, K.z1 - 0.02]);
    pbox('enamel', 0x4a4e56, [K.x0 + 0.02, 0, K.z0 + 0.02], [K.x0 + 0.06, K.top - 0.035, K.z1 - 0.02]);
    pbox('wood', 0x5a3e2a, [K.x0 + 0.06, 0.2, K.z1 - 0.06], [K.x1 - 0.45, K.top - 0.035, K.z1 - 0.03]);
    for (let i = 0; i < 3; i++) pbox('metal', 0xc0c0c4, [K.x1 - 0.3, 0.15 + i * 0.2, K.z0 - 0.005], [K.x1 - 0.17, 0.165 + i * 0.2, K.z0 + 0.01]);
    // On the desk: bundles of notes, a calculator, a cash box, an ashtray, the lamp (the cigarette box, M11's drop, is the
    // `cigarette_box` prefab placed with the small things below).
    const T0 = K.top;
    for (let i = 0; i < 5; i++) pb.box('paper', i % 2 ? 0xb8c8a8 : 0xc8b8a8, [0.16, 0.012, 0.075], { at: [18.85 + (i % 2) * 0.02, T0 + 0.006 + Math.floor(i / 2) * 0.013, 9.2 - (i % 3) * 0.09], rot: [0, (i % 3) * 0.12, 0] });
    for (let i = 0; i < 3; i++) pb.box('paper', 0xd8d0b0, [0.02, 0.014, 0.08], { at: [18.85, T0 + 0.04, 9.2 - i * 0.09] });
    pb.box('plastic', 0x2a2a30, [0.09, 0.015, 0.13], { at: [18.0, T0 + 0.008, 9.2], rot: [0, -0.2, 0] });
    pb.box('enamel', 0x5a6a5a, [0.25, 0.09, 0.18], { at: [19.1, T0 + 0.045, 9.25] });
    pb.cyl('glass', 0x9aa8b0, 0.05, 0.045, 0.025, { at: [18.1, T0 + 0.0125, 8.8] }, 16);
    for (let i = 0; i < 3; i++) pb.cyl('paper', 0xd8c8b0, 0.004, 0.004, 0.03, { at: [18.1 + (i - 1) * 0.015, T0 + 0.027, 8.8 + i * 0.008], rot: [0.2, i, HALF_PI] }, 6);
    // The desk lamp: a base, an arm, a shade over the cash.
    pb.cyl('metal', 0x2a2a2e, 0.06, 0.07, 0.02, { at: [19.2, T0 + 0.01, 9.35] }, 16);
    pb.cyl('metal', 0x2a2a2e, 0.008, 0.008, 0.4, { at: [19.12, T0 + 0.21, 9.3], rot: [0.25, 0, 0.3] }, 8);
    pb.cyl('metal', 0x1e4a2a, 0.035, 0.09, 0.1, { at: [18.98, T0 + 0.38, 9.22], rot: [0, 0, -0.5] }, 18, true);
    // The bagman's chair behind the desk (a seat on a column), the box by the desk's west end (route A).
    pb.cyl('rubber', 0x1a1a1e, 0.24, 0.24, 0.08, { at: [18.55, 0.48, 9.85] }, 18);
    pb.box('rubber', 0x1a1a1e, [0.46, 0.5, 0.08], { at: [18.55, 0.78, 10.08], rot: [-0.12, 0, 0] });
    pb.cyl('metal', 0x8a8a90, 0.025, 0.025, 0.4, { at: [18.55, 0.24, 9.85] }, 10);
    pb.cyl('metal', 0x3a3a40, 0.28, 0.28, 0.03, { at: [18.55, 0.03, 9.85] }, 5);
    colliders.push({ shape: 'cylinder', pos: [18.55, 0.26, 9.85], halfHeight: 0.26, radius: 0.24, tag: 'chair', surface: 'cloth' });
    const B = DESK_BOX;
    col([B.x0, 0, B.z0], [B.x1, B.top, B.z1], 'desk_box', 'cardboard');
    pb.box('cardboard', 0xb89868, [B.x1 - B.x0, B.top, B.z1 - B.z0], { at: [(B.x0 + B.x1) / 2, B.top / 2, (B.z0 + B.z1) / 2] });
    pbox('paper', 0xd8c8a0, [B.x0, B.top - 0.002, (B.z0 + B.z1) / 2 - 0.03], [B.x1, B.top + 0.001, (B.z0 + B.z1) / 2 + 0.03]);
    // The steel cabinet under the duct's end (its grille fell onto it), the safe, a sofa for the staff, a wall clock.
    const C = CABINET;
    col([C.x0, 0, C.z0], [C.x1, C.top, C.z1], 'cabinet', 'metal');
    pbox('enamel', 0x7a7e86, [C.x0, 0, C.z0], [C.x1, C.top, C.z1]);
    pbox('enamel', 0x6a6e76, [C.x0 - 0.006, 0.05, C.z0 + 0.02], [C.x0, C.top - 0.05, (C.z0 + C.z1) / 2 - 0.005]);
    pbox('enamel', 0x6a6e76, [C.x0 - 0.006, 0.05, (C.z0 + C.z1) / 2 + 0.005], [C.x0, C.top - 0.05, C.z1 - 0.02]);
    pb.box('steel', 0xc0c4ca, [0.3, 0.008, 0.36], { at: [C.x1 - 0.2, C.top + 0.004, (C.z0 + C.z1) / 2 + 0.02], rot: [0, 0.25, 0] });
    const S3 = SAFE;
    col([S3.x0, 0, S3.z0], [S3.x1, S3.h, S3.z1], 'safe', 'metal');
    pbox('enamel', 0x2a3a30, [S3.x0, 0, S3.z0], [S3.x1, S3.h, S3.z1]);
    pb.cyl('metal', 0xc8b060, 0.05, 0.05, 0.02, { at: [S3.x0 - 0.01, 0.55, (S3.z0 + S3.z1) / 2], rot: [0, 0, HALF_PI] }, 18);
    col([16.0, 0, 11.1], [17.6, 0.45, 11.85], 'sofa', 'cloth');
    pbox('cloth', 0x4a2a2a, [16.0, 0, 11.1], [17.6, 0.42, 11.85]);
    pbox('cloth', 0x5a3232, [16.0, 0.42, 11.6], [17.6, 0.85, 11.85]);
    pb.cyl('plastic', 0xe8e8e0, 0.15, 0.15, 0.03, { at: [17.2, 2.2, PK.z1 - 0.02], rot: [HALF_PI, 0, 0] }, 20);
    pb.cyl('plastic', 0x1a1a1e, 0.155, 0.155, 0.02, { at: [17.2, 2.2, PK.z1 - 0.012], rot: [HALF_PI, 0, 0] }, 20);
  }
  // ---- The back exit: a steel door propped open outward with a brick, the alley's cold dark beyond it.
  {
    const E = BACK_EXIT;
    for (const x of [E.x0, E.x1]) pbox('metal', 0x5a5e66, [x - 0.03, 0, PK.z1 - 0.02], [x + 0.03, E.h, PK.z1 + T + 0.02]);
    pbox('metal', 0x5a5e66, [E.x0, E.h - 0.05, PK.z1 - 0.02], [E.x1, E.h, PK.z1 + T + 0.02]);
    const leaf = new THREE.BoxGeometry(0.9, E.h - 0.03, 0.045);
    leaf.translate(0.45, (E.h - 0.03) / 2, 0);
    leaf.rotateY(-1.1);
    pb.add('enamel', 0x6a7078, leaf, { at: [E.x1 - 0.02, 0, PK.z1 + T + 0.03] });
    pb.add('clay', 0xa04a34, new THREE.BoxGeometry(0.2, 0.06, 0.1), { at: [E.x1 + 0.3, 0.03, PK.z1 + T + 0.45], rot: [0, 0.4, 0] });
    // P3-025: a chequered steel threshold plate on the sill (it rings underfoot: the metal foley spot).
    pbox('steel', 0x8a8e94, [E.x0 + 0.03, 0, PK.z1 - 0.02], [E.x1 - 0.03, 0.004, PK.z1 + T + 0.02]);
    // Outside: a strip of wet alley floor and a cold wall a metre out (no void through the door).
    tbox([E.x0 - 0.6, -0.1, PK.z1 + T], [E.x1 + 1.4, 0, PK.z1 + T + 1.2], lino, 'alley_step', 'concrete');
    tbox([E.x0 - 0.6, -0.1, PK.z1 + T + 1.2], [E.x1 + 1.4, 2.6, PK.z1 + T + 1.4], cream, 'alley_wall', 'concrete');
    col([E.x0 - 0.6, 0, PK.z1 + T], [E.x0 - 0.4, 2.6, PK.z1 + T + 1.2], 'alley_side_w', 'concrete');
    col([E.x1 + 1.2, 0, PK.z1 + T], [E.x1 + 1.4, 2.6, PK.z1 + T + 1.2], 'alley_side_e', 'concrete');
  }

  // ---- The tin duct (route B): floor, walls and roof with flanged joints, hung on rods; open at both ends. The conduit
  // from island B's top past its mouth.
  {
    const D = DUCT;
    const zA = D.z - D.half;
    const zB = D.z + D.half;
    const yF = D.floor;
    const yR = D.floor + D.h;
    col([D.x0, yF - D.t, zA - D.t], [D.x1, yF, zB + D.t], 'duct_floor', 'metal');
    col([D.x0, yR, zA - D.t], [D.x1, yR + D.t, zB + D.t], 'duct_roof', 'metal');
    col([D.x0, yF, zA - D.t], [D.x1, yR, zA], 'duct_wall_s', 'metal');
    col([D.x0, yF, zB], [D.x1, yR, zB + D.t], 'duct_wall_n', 'metal');
    // Galvanised sheet: the painted metal surface (the brushed steel grain read as bark at rat height inside it).
    const tin = 0x8a929c;
    // (The floor dark matte paint: the tunnel framing's fill sits 7 cm over it and burned a white pool into the enamel.)
    pbox('paint', 0x3e4448, [D.x0, yF - D.t, zA - D.t], [D.x1, yF, zB + D.t]);
    // Dust and lint along the floor's edges (where the draught leaves it).
    for (let x = D.x0 + 0.3; x < D.x1 - 0.2; x += 0.7) for (const z of [zA + 0.012, zB - 0.012]) pb.box('paper', 0x6a645c, [0.22 + ((x * 7) % 3) * 0.06, 0.002, 0.018], { at: [x + ((x * 13) % 5) * 0.03, yF + 0.001, z] });
    pbox('enamel', 0x7e868e, [D.x0, yR, zA - D.t], [D.x1, yR + D.t, zB + D.t]);
    pbox('enamel', tin, [D.x0, yF, zA - D.t], [D.x1, yR, zA]);
    pbox('enamel', tin, [D.x0, yF, zB], [D.x1, yR, zB + D.t]);
    // Joints every 1.2 m: a flange collar outside, a seam line on the floor inside.
    for (let x = D.x0 + 0.6; x < D.x1 - 0.2; x += 1.2) {
      pbox('enamel', 0x8a9098, [x - 0.015, yF - D.t - 0.012, zA - D.t - 0.012], [x + 0.015, yR + D.t + 0.012, zA - D.t]);
      pbox('enamel', 0x8a9098, [x - 0.015, yF - D.t - 0.012, zB + D.t], [x + 0.015, yR + D.t + 0.012, zB + D.t + 0.012]);
      pbox('enamel', 0x8a9098, [x - 0.015, yR + D.t, zA - D.t - 0.012], [x + 0.015, yR + D.t + 0.012, zB + D.t + 0.012]);
      pbox('enamel', 0x8a9098, [x - 0.015, yF - D.t - 0.012, zA - D.t - 0.012], [x + 0.015, yF - D.t, zB + D.t + 0.012]);
      pbox('enamel', 0x6a7078, [x - 0.006, yF, zA], [x + 0.006, yF + 0.002, zB]);
    }
    // Hangers: two rods to the ceiling every 1.5 m, outside the walls.
    for (let x = D.x0 + 0.4; x < D.x1; x += 1.5) {
      if (Math.abs(x - EAST_WALL.x0 - 0.1) < 0.3 || Math.abs(x - CORRIDOR.x1 - 0.1) < 0.3) continue;
      for (const z of [zA - D.t - 0.02, zB + D.t + 0.02]) pb.cyl('steel', 0x7a7e86, 0.005, 0.005, PK.ceiling - yF + D.t + 0.03, { at: [x, (PK.ceiling + yF - D.t - 0.03) / 2, z] }, 6);
      pbox('steel', 0x7a7e86, [x - 0.015, yF - D.t - 0.045, zA - D.t - 0.04], [x + 0.015, yF - D.t - 0.03, zB + D.t + 0.04]);
    }
    // The mouth's raw edge and a bent flap of tin hanging from its roof (the grille that was here is gone).
    pb.box('enamel', 0x9aa0a8, [0.01, 0.12, 2 * D.half - 0.06], { at: [D.x0 + 0.005, yR - 0.05, D.z], rot: [0, 0, 0.5] });
    // P5-075 (Anmol: the step said go down, the duct showed nothing): the far end reads from inside as a way down, not a
    // wall. The floor's cut end is a bright raw strip (an edge: the floor stops there), and the staff room's lamp
    // light comes up through the opening: warm low in the opening and on the roof's last stretch (additive, render only).
    pbox('enamel', 0xc4c9d0, [D.x1 - 0.018, yF, zA], [D.x1, yF + 0.003, zB]);
    {
      const w = 2 * D.half - 0.004;
      const film = new THREE.PlaneGeometry(w, D.h, 8, 6);
      film.rotateY(-HALF_PI);
      const f0 = pb.parts.length;
      pb.add('haze', 0xd08a48, film, { at: [D.x1 + 0.03, yF + D.h / 2, D.z] });
      pb.shade(f0, (_x, y, z) => {
        const u = Math.min(1, Math.abs(z - D.z) / D.half);
        const t = Math.min(1, Math.max(0, (y - yF) / D.h));
        return 1.25 * (1 - u * u * u * u) * (1 - t) * (1 - t);
      });
      const len = 0.6;
      const roof = new THREE.PlaneGeometry(len, w, 10, 6);
      roof.rotateX(HALF_PI);
      const f1 = pb.parts.length;
      pb.add('haze', 0x9a5a28, roof, { at: [D.x1 - len / 2, yR - 0.002, D.z] });
      pb.shade(f1, (x, _y, z) => {
        const u = Math.min(1, Math.abs(z - D.z) / D.half);
        const v = Math.min(1, Math.max(0, (x - (D.x1 - len)) / len));
        return 0.9 * (1 - u * u) * (1 - u * u) * v * v;
      });
    }
    // Collars where it passes the walls.
    // (A frame of four strips on each face of the wall, round the duct: the hole's edge, never across the duct.)
    for (const x of [EAST_WALL.x0, EAST_WALL.x1, CORRIDOR.x1, CORRIDOR.x1 + T]) {
      const dx = x === EAST_WALL.x0 || x === CORRIDOR.x1 ? -0.008 : 0.008;
      const xa = x + Math.min(0, dx);
      const xb = x + Math.max(0, dx);
      const o = 0.045;
      pbox('enamel', 0x7a8088, [xa, yF - D.t - o, zA - D.t - o], [xb, yF - D.t, zB + D.t + o]);
      pbox('enamel', 0x7a8088, [xa, yR + D.t, zA - D.t - o], [xb, yR + D.t + o, zB + D.t + o]);
      pbox('enamel', 0x7a8088, [xa, yF - D.t, zA - D.t - o], [xb, yR + D.t, zA - D.t]);
      pbox('enamel', 0x7a8088, [xa, yF - D.t, zB + D.t], [xb, yR + D.t, zB + D.t + o]);
    }
    // The conduit: up from a junction box on island B's top past the duct's mouth to the ceiling.
    const C = CONDUIT;
    colliders.push({ shape: 'cylinder', pos: [C.x, (ISLAND_B.top + PK.ceiling) / 2, C.z], halfHeight: (PK.ceiling - ISLAND_B.top) / 2, radius: C.r, tag: 'duct_conduit', surface: 'metal' });
    pb.cyl('steel', 0x9a9ea6, C.r, C.r, PK.ceiling - ISLAND_B.top, { at: [C.x, (ISLAND_B.top + PK.ceiling) / 2, C.z] }, 12);
    for (let y = ISLAND_B.top + 0.35; y < PK.ceiling - 0.1; y += 0.5) pb.cyl('steel', 0x7a7e86, C.r + 0.004, C.r + 0.004, 0.02, { at: [C.x, y, C.z] }, 12);
    pbox('enamel', 0x6a6e76, [C.x - 0.06, ISLAND_B.top, C.z + 0.035], [C.x + 0.06, ISLAND_B.top + 0.1, C.z + 0.12]);
    col([C.x - 0.06, ISLAND_B.top, C.z + 0.035], [C.x + 0.06, ISLAND_B.top + 0.1, C.z + 0.12], 'junction_box', 'metal');
  }

  // ---- Ceiling lights: recessed panels over the aisles (practicals) and the spot lights the gem reads.
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x18161a, emissive: 0xfff0dc, emissiveIntensity: 0.9, roughness: 1 });
  const tubeMat = new THREE.MeshStandardMaterial({ color: 0x18181a, emissive: 0xe0f0ff, emissiveIntensity: 0.9, roughness: 1 });
  matsOwn.push(panelMat, tubeMat);
  practicals.push({ material: panelMat, emissiveBase: 0.9, minOn: 1 }, { material: tubeMat, emissiveBase: 0.9, minOn: 1 });
  {
    const panelGeo = new THREE.BoxGeometry(1.6, 0.02, 0.24);
    geosOwn.push(panelGeo);
    const spots: Array<[number, number]> = [];
    for (const z of [1.8, 6.0, 10.4]) for (const x of [2.5, 5.5, 8.5, 11.5]) spots.push([x, z]);
    const inst = new THREE.InstancedMesh(panelGeo, panelMat, spots.length);
    const m4 = new THREE.Matrix4();
    spots.forEach(([x, z], i) => inst.setMatrixAt(i, m4.makeTranslation(x, PK.ceiling - 0.005, z)));
    inst.name = 'pk_ceiling_panels';
    inst.userData['reflectCard'] = false;
    root.add(inst);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1.2), tubeMat);
    geosOwn.push(tube.geometry);
    tube.position.set(14.9, PK.ceiling - 0.03, 5.8);
    tube.userData['reflectCard'] = false;
    root.add(tube);
  }
  const spot = (pos: V3, at: V3, l: { color: number; cd: number; dist: number; angle: number }): THREE.SpotLight => {
    const s = new THREE.SpotLight(l.color, l.cd, l.dist, l.angle, 0.7, 1.4);
    s.position.set(...pos);
    s.target.position.set(...at);
    s.castShadow = false;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: l.cd, minOn: 1 });
    return s;
  };
  const point = (pos: V3, l: { color: number; cd: number; dist: number }): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    root.add(p);
    practicals.push({ light: p, lightBase: l.cd, minOn: 1 });
    return p;
  };
  // P3-025: each hall downlight's cone in the smoke under the ceiling (volumes, render only: they follow the light).
  const volumes: LightVolume[] = [];
  const hallSpots: Array<[V3, V3, typeof LIGHTS.hall | typeof LIGHTS.hallBack]> = [
    [[4.0, PK.ceiling - 0.05, 1.8], [4.0, 0, 2.2], LIGHTS.hall],
    [[9.0, PK.ceiling - 0.05, 1.8], [9.0, 0, 2.2], LIGHTS.hall],
    [[4.0, PK.ceiling - 0.05, 6.0], [4.0, 0, 6.0], LIGHTS.hall],
    [[9.0, PK.ceiling - 0.05, 6.0], [9.0, 0, 6.0], LIGHTS.hall],
    [[6.5, PK.ceiling - 0.05, 10.4], [6.5, 0, 10.2], LIGHTS.hallBack],
  ];
  for (const [from, at, l] of hallSpots) {
    const light = spot(from, at, l);
    const d = new THREE.Vector3(at[0] - from[0], at[1] - from[1], at[2] - from[2]).normalize();
    volumes.push({ id: `pk_hall_${from[0]}_${from[2]}`, ...PACHINKO_VOLUMES.hall, from: [from[0], from[1] - 0.02, from[2]], dir: [d.x, d.y, d.z], light, lightBase: l.cd });
  }
  {
    const from: V3 = [12.2, PK.ceiling - 0.05, 3.4];
    const at: V3 = [12.8, 0.9, 3.9];
    const light = spot(from, at, LIGHTS.prize);
    const d = new THREE.Vector3(at[0] - from[0], at[1] - from[1], at[2] - from[2]).normalize();
    volumes.push({ id: 'pk_prize', ...PACHINKO_VOLUMES.prize, from: [from[0], from[1] - 0.02, from[2]], dir: [d.x, d.y, d.z], light, lightBase: LIGHTS.prize.cd });
  }
  // Its reach stops short of the duct (a light without shadows leaks through the duct's sheet: a cold spot inside it).
  point([14.9, PK.ceiling - 0.25, 5.8], LIGHTS.corridor);
  point([18.95, DESK.top + 0.32, 9.2], LIGHTS.desk);
  point([ENTRANCE_X, ENTRANCE.vestibule.h - 0.15, -0.55], LIGHTS.vestibule);

  // ---- Machine lamp flickers (render only; held steady with the no flashing setting) and the practical scale.
  const motion = lightMotionFor(root);
  let lampScale = 1;
  lampMats.forEach((mat, g) => {
    motion.addFlicker({
      id: `pk_machines_${g}`,
      kind: 'machine',
      seed: 3301 + g * 97,
      ...(lampMeshes[g] ? { where: lampMeshes[g] } : {}),
      apply: (s) => {
        mat.color.setScalar(LK.lampGain * s.level * Math.max(0.6, lampScale));
      },
    });
  });

  await ctx.slice?.();

  // ---- Loose props: the stools, the small things (balls, coins, butts, receipts), boxes in the corridor.
  const place: Placement[] = [];
  for (const isl of ISLANDS)
    for (const row of rowsOf(isl))
      for (let i = 0; i < MACHINE.n; i++) {
        const x = machineX(isl, i);
        place.push({ id: 'stool_round', pos: [x + ((i * 7) % 5 - 2) * 0.012, 0, row.face + row.out * (STOOL_OUT + ((i * 3) % 4) * 0.01)], yaw: i * 0.9 });
      }
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  // P3-030: the bagman's open cigarette box on his desk (M11's drop), standing in front of his chair.
  sm('cigarette_box', M11_CIG_BOX.x, DESK.top, M11_CIG_BOX.z, M11_CIG_BOX.yaw);
  // Lost balls along the aisles, coins and butts by the stools, receipts, a lighter, a bottle cap, a drink can.
  const ballSpots: Array<[number, number]> = [[3.2, 2.5], [3.26, 2.47], [5.9, 2.6], [7.7, 2.45], [9.4, 2.62], [2.6, 5.5], [4.4, 5.4], [6.1, 6.55], [8.9, 6.6], [10.2, 5.5], [4.8, 9.5], [5.0, 9.42], [5.6, 9.3], [7.3, 9.6], [1.4, 8.1], [1.2, 7.6], [11.6, 2.3], [11.5, 6.2], [3.8, 1.1], [6.6, 10.6]];
  ballSpots.forEach(([x, z], i) => sm('steel_ball', x, 0, z, i));
  for (const [x, z, y] of [[4.1, 2.62, 0], [8.4, 5.42, 0], [6.3, 9.4, 0], [12.1, 1.3, 0], [10.7, 6.9, 0], [2.9, 0.9, 0]] as const) sm('coin', x, y, z, x);
  for (const [x, z] of [[3.6, 2.7], [6.8, 2.5], [9.9, 2.66], [5.1, 5.35], [7.6, 6.75], [3.1, 9.35], [9.2, 9.5], [1.6, 4.6], [13.3, 6.4]] as const) sm('cigarette_butt', x, 0, z, x * 2.1);
  sm('paper_scrap', 5.2, 0, 2.1, 0.4);
  sm('paper_scrap', 10.6, 0, 5.9, 1.9);
  sm('paper_scrap', 3.4, 0, 10.4, 2.6);
  sm('lighter', 7.9, 0, 5.4, 0.6, 0xc02a2a);
  sm('bottle_cap', 11.3, 0, 3.2, 1.2, 0xd8c040);
  sm('can_drink', 1.1, 0, 10.9, 0.5);
  sm('coin_stack', 12.65, COUNTER.top, 1.6, 0.3);
  // On the ledges: balls, a lighter by an ashtray, butts.
  for (const isl of ISLANDS) {
    sm('steel_ball', machineX(isl, 3) - 0.1, MACHINE.ledge.top, isl.zS - 0.07, 0);
    sm('steel_ball', machineX(isl, 11) + 0.05, MACHINE.ledge.top, isl.zN + 0.07, 0);
    sm('cigarette_butt', machineX(isl, 7) + 0.22, MACHINE.ledge.top + 0.022, isl.zS - 0.095, 1);
    sm('lighter', machineX(isl, 13) + 0.1, MACHINE.ledge.top, isl.zN + 0.06, 0.3, 0x2a6ac0);
  }
  // Up on island B's top, off the sprint line: a ball caught against a data lamp, a crushed cigarette pack's foil.
  sm('steel_ball', 4.62, ISLAND_B.top, 8.53, 0);
  sm('steel_ball', 7.1, ISLAND_B.top, 7.47, 0);
  sm('pull_tab', 5.8, ISLAND_B.top, 8.5, 1.1);
  // In the corridor and the staff room.
  for (const [x, z] of [[14.6, 8.4], [15.1, 10.6], [14.5, 7.2]] as const) sm('cigarette_butt', x, 0, z, x * 1.7);
  sm('coin', 17.4, 0, 9.8, 0.2);
  sm('paper_ball', 17.0, 0, 8.4, 0.9);
  sm('steel_ball', 14.8, 0, 9.1, 0);
  // Inside the duct: lint and a rubber band blown in from the hall, a ball a player flicked up there long ago.
  sm('paper_scrap', 13.2, DUCT.floor, 8.22, 0.7, 0x8a847a);
  sm('rubber_band', 14.4, DUCT.floor, 8.38, 1.3);
  sm('steel_ball', 15.1, DUCT.floor, 8.46, 0);
  // P3-025: players' ball cups (amber scoops heaped with balls) left on the ledges, one knocked over on the carpet; more
  // receipts (the prize slips) and butts by the stools.
  for (const [isl, i, north] of [[ISLAND_A, 2, false], [ISLAND_A, 9, true], [ISLAND_B, 4, false], [ISLAND_B, 12, false], [ISLAND_B, 10, true]] as const) {
    const z = north ? isl.zN + 0.088 : isl.zS - 0.088;
    // P7-236: under the handle side (the machine's own right), clear of the lower tray.
    sm('ball_cup', machineX(isl, i) + (north ? 0.16 : -0.16), MACHINE.ledge.top, z, i * 0.7);
  }
  smalls.push({ id: 'ball_cup', pos: [7.42, 0.033, 2.66], yaw: 1.1, rot: [0, 0, HALF_PI] });
  for (const [x, z] of [[7.5, 2.58], [7.55, 2.71], [7.6, 2.63]] as const) sm('steel_ball', x, 0, z, 0);
  for (const [x, z, yaw] of [[2.2, 5.6, 0.3], [8.3, 9.55, 1.7], [10.1, 2.7, 2.4], [12.0, 1.1, 0.9]] as const) sm('paper_scrap', x, 0, z, yaw);
  for (const [x, z] of [[4.75, 6.75], [8.65, 2.68], [2.55, 9.4], [10.4, 9.35]] as const) sm('cigarette_butt', x, 0, z, x * 3.3);
  // Reacting clutter (P2B-029): the carpet's coins, caps, butts, receipts and bands move when the rat brushes them (the ones on
  // the ledges, the island tops and in the duct stay put in the batch); dropped change by the prize counter, receipts by the
  // entrance.
  const onFloor = smalls.filter((p) => p.pos[1] === 0);
  const loose = splitClutter(onFloor);
  const clutterPlaced = [...loose.reactive, ...clutterCluster('pk_coins', 'coins', [11.62, 0, 1.55]), ...clutterCluster('pk_receipts', 'receipts', [4.25, 0, 1.05], 0.09)];
  const clutterSet = new ClutterSet(propKit, clutterPlaced, { seed: 'pachinko' });
  for (const g of clutterSet.groups.values()) root.add(g);
  disposers.push(() => clutterSet.dispose());
  const inBatch = [...smalls.filter((p) => p.pos[1] !== 0), ...loose.rest];
  const batch = new PropBatch(propKit, { origin: [-2, -2], cell: 22 });
  batch.placeAll([...place, ...inBatch]);
  const props = batch.build();
  root.add(props.group);
  disposers.push(() => props.dispose());
  colliders.push(...props.colliders);

  // ---- The ball boxes (P3-009: one instanced draw for every ball; the boxes are loose props).
  const balls = new BallField({ seed: 'pachinko', boxes: BALL_BOXES.map((b) => ({ id: b.id, pos: b.pos, yaw: b.yaw })) });
  root.add(balls.mesh);
  disposers.push(() => balls.dispose());

  // ---- Decals: a scatter of balls and a spilled box's mark by the back aisle, butts and grime by the stools.
  const decals = new DecalBatch(22, [-2, -2]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_steel_balls_scatter', 5.9, 9.55, 0.5, 0.6),
    d('decal_ball_box_spill', 8.2, 2.45, 1.4, 0.5),
    d('decal_cigarette_butts', 3.9, 2.55, 0.3, 0.5),
    d('decal_cigarette_butts', 7.0, 6.65, 2.2, 0.45),
    d('decal_grime_smudge', 1.0, 8.0, 0.8, 0.8),
    d('decal_grime_smudge', 11.7, 1.5, 2.0, 0.6),
    // P3-025: an ashtray knocked off a ledge, gum trodden into the carpet, a crumpled receipt; the mop's wet streaks on the
    // corridor's lino by its bucket (the water foley spot).
    d('decal_ashtray_spill', 9.15, 2.62, 0.7, 0.4),
    d('decal_gum_spots', 5.6, 6.3, 1.2, 0.6),
    d('decal_gum_spots', 10.6, 10.0, 2.6, 0.5),
    d('decal_receipt_crumpled', 12.0, 1.55, 0.4, 0.3),
    d('decal_mop_streaks', 14.85, 4.75, 0.1, 0.75),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- Signs (DOM only; every text from the word list).
  const signs: SignBuild[] = [];
  if (hasDom) {
    await ensureSignageFonts();
    for (const s of PACHINKO_SIGNS) {
      const b = buildSign(s.spec, kit);
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      root.add(b.group);
      signs.push(b);
      if (b.practical) practicals.push(b.practical);
    }
  }

  await ctx.slice?.();

  // The playfields and the screens (every quad added above: machines, the counter's and the plush stand's windows).
  // P7-236: the screens' reel and the glass sheen (each one draw for all 64 machines).
  const glassGeo = mergeGeometries(glassGeos);
  for (const g of [streak, ...glassGeos]) g.dispose();
  for (const [g, mat, name] of [[fields.build(), fieldMat, 'pk_fields'], [screens.build(), screenMat, 'pk_screens'], [reels.build(), reelMat, 'pk_reels'], [glassGeo, glassMat, 'pk_glass']] as const) {
    if (!g) continue;
    const m = mesh(g, mat, [0, 0, 0], { dynamic: true });
    m.name = name;
    m.userData['reflectCard'] = false;
    if (mat === glassMat) m.receiveShadow = false;
  }

  // ---- Merge: the hand built textured statics by material, the PartBuilder parts by surface.
  const merged = mergeStaticMeshes(root, statics, 'pachinko_static');
  geosOwn.push(...merged.geos);
  // Bake density per surface (m between bake vertices; the default 0.5 split the big floor, walls and ceiling into
  // +66k triangles, over the 45k a region may add).
  const tessOf = new Map<THREE.Material, number>([[ceilingMat, 3.0], [cream, 1.6], [glitter, 1.4], [carpet, 2.2], [cabinet, 1.8], [lino, 1.2], [officeFloor, 1.4]]);
  // P5-079: the bake budget group of each surface: the hall's floor and walls, else the back of house (cream, lino, office).
  const hallGroup = new Map<THREE.Material, keyof typeof PACHINKO_BAKE_BUDGET>([[carpet, 'floor'], [glitter, 'walls'], [cabinet, 'walls'], [ceilingMat, 'ceiling']]);
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    m.userData['bake'] = 'target';
    const t = tessOf.get(m.material as THREE.Material);
    if (t) m.userData['bakeTess'] = t;
    const group = hallGroup.get(m.material as THREE.Material) ?? 'house';
    m.userData['bakeBudget'] = { group, max: PACHINKO_BAKE_BUDGET[group] };
    // Named for the bake's per mesh A/B (`region('bake', {op: 'swap', match})`).
    if (!m.name) m.name = m.material === ceilingMat ? 'pk_static_ceiling' : m.material === officeFloor ? 'pk_static_office_floor' : 'pk_static';
  }
  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat);
    m.receiveShadow = true;
    m.name = `pk_${mat}`;
    if (mat !== 'glass' && mat !== 'glow') {
      m.userData['bake'] = 'target';
      m.userData['bakeTess'] = 0.9;
      const group = PACHINKO_HOUSE_MATS.has(mat) ? 'house' : 'props';
      m.userData['bakeBudget'] = { group, max: PACHINKO_BAKE_BUDGET[group] };
    }
    root.add(m);
  }
  // Bake fills (bake only): the machines' colour on the aisle floors and the backs of the stools, the service gap's dim
  // spill, the corridor's cold tube, the desk lamp's pool.
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[4.0, 0.9, 2.85], { color: 0xff60c0, intensity: 1.4, distance: 2.4, decay: 1.7 }],
    [[8.5, 0.9, 2.85], { color: 0x40d0ff, intensity: 1.4, distance: 2.4, decay: 1.7 }],
    [[4.0, 0.9, 6.0], { color: 0x40d0ff, intensity: 1.4, distance: 2.4, decay: 1.7 }],
    [[8.5, 0.9, 6.0], { color: 0xff60c0, intensity: 1.4, distance: 2.4, decay: 1.7 }],
    [[6.0, 0.9, 9.3], { color: 0xffc060, intensity: 1.3, distance: 2.6, decay: 1.7 }],
    [[2.5, 0.8, 8.0], { color: 0xffd8b0, intensity: 1.0, distance: 1.4, decay: 1.7 }],
    [[2.5, 0.8, 4.0], { color: 0xffd8b0, intensity: 1.0, distance: 1.4, decay: 1.7 }],
    [[14.9, 1.4, 5.5], { color: 0xd8e8f0, intensity: 1.0, distance: 2.4, decay: 1.7 }],
    [[14.9, 1.4, 10.5], { color: 0xd8e8f0, intensity: 1.0, distance: 2.4, decay: 1.7 }],
    [[17.5, 1.2, 8.0], { color: 0xffc078, intensity: 0.9, distance: 2.4, decay: 1.7 }],
    // The hall's upper half: the ceiling panels' spill on the ceiling and the walls' top, warm over the aisles.
    // (A fill is not shadowed: none may reach into the duct, or its sheet glows from inside.)
    ...([[2.5, 1.8], [2.5, 6.0], [2.5, 10.4], [6.5, 1.8], [6.5, 6.0], [6.5, 10.6], [10.5, 1.8], [10.5, 4.6]] as const).map(([x, z]): readonly [V3, BakeFill] => [[x, 2.9, z], { color: 0xffe8d0, intensity: 3.2, distance: 3.2, decay: 1.6 }]),
    // P3-025: over the island tops (route B's sprint, the data lamps): the machines' warm spill up onto the ceiling and the
    // top's steel. Island B's stop 2 m short of the duct's mouth.
    ...([[3.5, 4.0], [6.5, 4.0], [9.5, 4.0], [3.5, 8.0], [6.5, 8.0], [8.6, 8.0]] as const).map(([x, z]): readonly [V3, BakeFill] => [[x, 2.25, z], { color: 0xffd0b0, intensity: 1.3, distance: 2.0, decay: 1.6 }]),
    // Along the walls (glitter panels) at eye height: a little magenta from the machines.
    [[0.6, 1.4, 6.0], { color: 0xd070d0, intensity: 1.0, distance: 2.6, decay: 1.7 }],
    [[13.4, 1.0, 11.0], { color: 0x60c8ff, intensity: 1.0, distance: 2.2, decay: 1.7 }],
    // Route A's cable line over the staff walkway and its sleeve (the wall and the door frame round it), the corridor side.
    [[13.5, 2.1, 5.35], { color: 0xffd8b0, intensity: 3.0, distance: 2.2, decay: 1.6 }],
    [[13.7, 2.3, 4.9], { color: 0xffd0b0, intensity: 1.6, distance: 1.6, decay: 1.6 }],
    [[14.9, 2.1, 5.35], { color: 0xd8e8f0, intensity: 1.0, distance: 1.6, decay: 1.6 }],
    // Route B's conduit by the duct's mouth (the ceiling and the duct's underside over island B's east end).
    [[10.6, 2.3, 7.5], { color: 0xffd8b0, intensity: 2.0, distance: 1.6, decay: 1.6 }],
    [[10.5, 2.2, 11.4], { color: 0xffc8a0, intensity: 1.6, distance: 2.4, decay: 1.6 }],
    [[6.5, 1.4, 11.5], { color: 0xffc060, intensity: 1.0, distance: 2.6, decay: 1.7 }],
    // P3-025: the service gaps (render only: the gem keeps them dark): the machines' colour leaking through the back seams,
    // dim, so the steel backs and the end caps read instead of a black slot.
    ...ISLANDS.flatMap((isl) => [2.6, 4.4, 6.2, 8.0, 9.8].flatMap((x): Array<readonly [V3, BakeFill]> => [0.6, 1.3].map((y) => [[x, y, (isl.gap0 + isl.gap1) / 2], { color: 0xe0b0c8, intensity: 1.5, distance: 1.6, decay: 1.7 }]))),
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'pk_bake_fill');

  // ---- Anchors, camera poses, the duct's tube for the camera.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(PACHINKO_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  // M11 (P3-030): the bagman's chair, where he spawns and sits (the spot on the floor under its seat: not a stand on spot, so
  // not in PACHINKO_ANCHORS, whose test puts every anchor on a floor).
  anchors['m11_bagman_chair'] = { pos: new THREE.Vector3(M11_CHAIR.x, 0, M11_CHAIR.z), yaw: Math.PI };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([0.6, 3.0, 0.6], [8.0, 0.6, 7.0]),
    rows: pose([1.0, 0.35, 6.0], [9.0, 0.7, 6.0]),
    gap: pose([1.2, 0.5, 8.0], [3.0, 0.9, 8.0]),
    prize: pose([10.6, 0.5, 1.2], [12.7, 1.2, 3.8]),
    staff_room: pose([16.3, 1.4, 7.0], [18.6, 0.7, 9.2]),
  };
  const ductPath = bendPath([DUCT.x0 - 1.5, DUCT.z], HALF_PI, [{ len: DUCT.x1 - DUCT.x0 + 3 }]);
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    if (f[1] < DUCT.floor - 0.05 || f[1] > DUCT.floor + DUCT.h) return null;
    if (f[0] < DUCT.x0 - 0.05 || f[0] > DUCT.x1 + 0.05 || Math.abs(f[2] - DUCT.z) > DUCT.half + 0.02) return null;
    const near = pathNearest(ductPath, f[0], f[2]);
    if (!behind) return { yaw: near.yaw, halfWidth: DUCT.half, side: near.side };
    const fwd = Math.cos(wrap(behind.yaw - near.yaw)) >= 0;
    const heading = fwd ? near.yaw : wrap(near.yaw + Math.PI);
    const s = near.s + (fwd ? -behind.dist : behind.dist);
    return { yaw: near.yaw, halfWidth: DUCT.half, side: near.side, heading, rail: pathPointAt(ductPath, s) };
  };

  // ---- P3-025: cigarette smoke curling off three ashtrays on the ledges (steam pool, one draw, lit by the lights).
  const ashAt = (isl: Island, i: number, out: 1 | -1): V3 => [machineX(isl, i) + 0.2, MACHINE.ledge.top + 0.03, (out < 0 ? isl.zS : isl.zN) + out * 0.095];
  const steam: SteamEmitter[] = [
    { id: 'pk_ash_a_s3', pos: ashAt(ISLAND_A, 3, -1), count: 6, period: 5.2, rise: 0.55, drift: [0.05, 0, -0.06], spread: 0.01, size: [0.025, 0.22], opacity: 0.16, albedo: 0xb8bcc4 },
    { id: 'pk_ash_b_s9', pos: ashAt(ISLAND_B, 9, -1), count: 6, period: 5.6, rise: 0.6, drift: [-0.04, 0, -0.05], spread: 0.01, size: [0.025, 0.24], opacity: 0.15, albedo: 0xb8bcc4 },
    { id: 'pk_ash_b_n5', pos: ashAt(ISLAND_B, 5, 1), count: 6, period: 5.0, rise: 0.5, drift: [0.03, 0, 0.06], spread: 0.01, size: [0.025, 0.2], opacity: 0.15, albedo: 0xb8bcc4 },
  ];
  // ---- P3-025: foley only floor patches: the back exit's steel threshold plate rings, the mop's wet streaks splash.
  const foleySpots: FoleySpot[] = [
    { x: BACK_EXIT_X, z: PK.z1 + T / 2, rx: (BACK_EXIT.x1 - BACK_EXIT.x0) / 2 - 0.03, rz: T / 2 + 0.02, surface: 'metal' },
    { x: 14.85, z: 4.75, rx: 0.32, rz: 0.22, yaw: 0.1, surface: 'water' },
  ];

  const update = (t: number, _dt: number, look: ResolvedLook, camera?: THREE.Camera): void => {
    lampScale = look.lighting.practicals;
    motion.update(t);
    // P7-236: the screens' reel scrolls slowly (one offset for all 64); the machines' detail level follows the camera.
    reelTex.offset.x = (t * LK.reelSpeed) % 1;
    if (camera) machines.update(camera);
  };

  // The hall's roar: overlapping spheres over the hall (a listener inside one hears at 0.35 of the radius); the corridor and
  // the staff room stay out of them.
  const masking = [2.5, 7.0, 11.5].flatMap((x) => [3.0, 9.0].map((z, j) => roarZone({ id: `pachinko_roar_${x}_${j}`, center: [x, 1.5, z], radius: 4.2 })));

  return {
    id: ID,
    root,
    colliders,
    navSources: navFloors,
    anchors,
    cameraPoses,
    // Built links: back to the arcade through the vestibule, out of the back exit into the back alley.
    links: [
      { to: 'shotengai', via: 'entrance' },
      { to: 'back_alley', via: 'back_exit' },
    ],
    linkRadius: { entrance: 0.5, back_exit: 0.45 },
    // P3-035: the rival rats' nav grid (M20's ambush in the staff corridor, the thief's way through the hall).
    ratNav: { min: [0.25, 0.25], max: [19.8, 11.8] },
    poles: PACHINKO_POLES,
    balanceLines: PACHINKO_BALANCE,
    practicals,
    balls,
    props: balls.props,
    masking,
    tubeAt,
    shadow: { center: new THREE.Vector3(9, 1, 6), halfSize: 10, follow: true },
    groundY: 0,
    indoor: true,
    env: 'interior',
    exposureBoost: LK.exposureBoost,
    // P3-025: the hall's ambient under an indoor room's (the gem reads it; set with the lamps, see PACHINKO_LOOK.ambient).
    ambientScale: LK.ambient,
    aoScale: LK.aoScale,
    look: LK.look,
    bakeLook: LK.bake,
    reverb: 'arcade',
    lightMotion: motion,
    // P3-025 look and life (render only): smoke in the downlights, glare on the row ends' crowns, ashtray smoke, moths at the
    // propped back exit's exit sign (they come in from the alley), the carpet's reacting clutter, the foley spots.
    volumes,
    glare,
    steam,
    creatures: { moths: [{ id: 'pk_exit_moths', at: [BACK_EXIT_X, BACK_EXIT.h + 0.15, PK.z1 - 0.1], radius: 0.24, count: 6, size: 0.03, lit: 0xc8f0d0, min: [BACK_EXIT_X - 0.5, BACK_EXIT.h - 0.05, PK.z1 - 0.6], max: [BACK_EXIT_X + 0.5, BACK_EXIT.h + 0.42, PK.z1 - 0.08] }] },
    clutter: clutterSet,
    foleySpots,
    update,
    debugCommand: (cmd) => {
      if (cmd === 'pachinkoSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // The machine lamp groups' drawn level now (each group's material colour over its full gain): the flash audit reads it.
      if (cmd === 'pachinkoLamps') return lampMats.map((m) => m.color.r / LK.lampGain);
      // P7-236: the machine kits' levels (how many draw near), the triangles of one machine at each level, LOD changes.
      if (cmd === 'pachinkoMachines') return { near: machines.nearCount, total: machinePlaces.length, triangles: machines.triangles, changes: machines.changes, balls: machines.meshes.balls.count };
      if (cmd !== 'pachinkoInfo') return undefined;
      return {
        id: ID,
        routes: ROUTES,
        machines: mi,
        lampGroups: LAMP_GROUPS,
        lampLevels: lampMats.map((m) => +m.color.r.toFixed(3)),
        stools: place.length,
        smalls: smalls.length,
        colliders: colliders.length,
        drawn: [...geos.keys()],
        signs: signs.length,
        masking: masking.map((z) => ({ id: z.id, center: z.center, radius: z.radius, factor: z.factor })),
      };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

function prizeColorOf(n: number): number {
  return ([0xe04848, 0x4898e0, 0xf0c848, 0x58b858, 0xf088c0, 0xe8e4dc, 0x9058c8, 0xf08838] as const)[n % 8] as number;
}

/** Signs (every text a word from src/data/signage/words.json; the test checks it). */
export const PACHINKO_SIGNS: Array<{ id: string; spec: SignSpec; pos: V3; yaw: number }> = [
  // The parlour's name in neon high on the back wall, over the back aisle.
  { id: 'kinryu_neon', spec: { style: 'neon', lines: ['金龍'], orientation: 'h', width: 1.6, height: 0.7, color: '#ffc838', seed: 501, ppm: 300 }, pos: [6.5, 2.75, PK.z1 - 0.03], yaw: Math.PI },
  // Staff only, beside the staff door (hall side); the office plate by its door; the emergency exit over the back exit.
  { id: 'staff_only', spec: { style: 'plate', lines: ['関係者以外立入禁止'], orientation: 'h', width: 0.5, height: 0.09, color: '#e8e0d0', ground: '#e8e0d0', ink: '#c8281f', seed: 502 }, pos: [EAST_WALL.x0 - 0.012, 1.55, STAFF_DOOR.z1 + 0.4], yaw: -HALF_PI },
  { id: 'office_plate', spec: { style: 'plate', lines: ['事務所'], orientation: 'h', width: 0.22, height: 0.08, color: '#e8e0d0', ground: '#e8e0d0', ink: '#1a1408', seed: 503 }, pos: [CORRIDOR.x1 - 0.012, 1.6, STAFF_ROOM.door.z0 - 0.25], yaw: -HALF_PI },
  { id: 'exit_sign', spec: { style: 'box', lines: ['非常口'], orientation: 'h', width: 0.36, height: 0.13, color: '#1f9a4a', ground: '#1f9a4a', ink: '#f4f4f4', seed: 504 }, pos: [BACK_EXIT_X, BACK_EXIT.h + 0.15, PK.z1 - 0.06], yaw: Math.PI },
  { id: 'no_smoking', spec: { style: 'sticker', lines: ['禁煙'], orientation: 'h', width: 0.14, height: 0.06, color: '#c8281f', ground: '#f4f4f4', seed: 505 }, pos: [CORRIDOR.x0 + 0.012, 1.5, 10.6], yaw: HALF_PI },
];

export const pachinko: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
