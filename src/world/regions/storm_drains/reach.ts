import * as THREE from 'three';
import type { BuildContext } from '../../region';
import { practicalLevel, type Practical } from '../../../render/materials';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { DripEmitter } from '../../../render/drips';
import type { LightMotionSet } from '../../../render/lightMotion';
import { candleFlicker } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { ColliderDesc } from '../../../physics/colliders';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { FlowSpec } from '../../../systems/currents';
import type { RaftPlacement } from '../../../systems/rafts';
import type { RivalSpec } from '../../../actors/dobu/rival';
import { addSentryLamps } from '../../../actors/dobu/sentryLamp';
import type { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { SurfaceKit, tiledBox, tileOf } from '../../prefabs/geom';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Surface } from '../../../systems/noise';
import type { TextureId } from '../../../assets/ids.generated';
import { conduit, ConnectorKit, verticalClimb } from '../../prefabs/connectors/kit';
import { OUTFLOW } from './layout';
import { OUTFLOW_PIPE } from './fortLayout';
import {
  ALCOVE,
  AWNING,
  CANAL,
  CRATE,
  DECK,
  DOWNPIPE,
  EAST_LEDGE,
  FILL_Y,
  FLOOR,
  GATE,
  HIGH_PIPE,
  JUNCTION,
  LAMP_AIM,
  NORTH_CULVERT,
  NORTH_QUAY,
  PARAPET,
  PATROL,
  REACH,
  REACH_FILLS,
  REACH_FLOWS,
  REACH_GRATES,
  REACH_LAMPS,
  REACH_RAFTS,
  SHELF,
  SHELF_PIPE,
  SOUTH_QUAY,
  TOWERS,
  towerTop,
  TUNNEL_FLOOR,
} from './reachLayout';

const HALF_PI = Math.PI / 2;
/** One plastic crate texture tile across a crate's side (m). */
const CRATE_TILE = 0.4;
/** The texture each textured part surface draws with (for world scale tiling). */
const TILE_TEX: Partial<Record<PropMatId, TextureId>> = { brick: 'tex_sewer_brick_wet', wallbrick: 'tex_sewer_brick_wet', concrete: 'tex_concrete_wet', soot: 'tex_concrete_soot', oily: 'tex_concrete_oily', wood: 'tex_wood_old', rust: 'tex_metal_rust', cardboard: 'tex_cardboard', slime: 'tex_drain_slime' };

/** Boxes that tile a slab rectangle except for rectangular holes (x0, z0, x1, z1 each). */
export function slabAround(x0: number, z0: number, x1: number, z1: number, holes: ReadonlyArray<readonly [number, number, number, number]>): Array<[number, number, number, number]> {
  const zs = [...new Set([z0, z1, ...holes.flatMap((h) => [h[1], h[3]])])].filter((z) => z >= z0 && z <= z1).sort((a, b) => a - b);
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const za = zs[i] as number;
    const zb = zs[i + 1] as number;
    const zm = (za + zb) / 2;
    const cuts = holes.filter((h) => zm > h[1] && zm < h[3]).map((h) => [h[0], h[2]] as const).sort((a, b) => a[0] - b[0]);
    let x = x0;
    for (const [ha, hb] of cuts) {
      if (ha > x) out.push([x, za, ha, zb]);
      x = Math.max(x, hb);
    }
    if (x < x1) out.push([x, za, x1, zb]);
  }
  return out;
}

/**
 * Light numbers of the reach (cd; the gem reads them). Every reach light is out of reach of the entrance chamber's drawn
 * surfaces (a spot's cone or a lamp's distance stops short of them), so the CH2_end shots there do not change.
 */
const REACH_LIGHTS = {
  grate: { color: 0xa8d2ff, cd: 4.0, dist: 3.9, angle: 0.55 },
  lamp: { color: 0xff9a44 },
} as const;
/**
 * The grate shafts' haze (render only). P5-008 night clear look: teal (the street's cold light through the damp air), so the
 * shafts read apart from the blue black vault and the amber lighters.
 */
export const REACH_SHAFT_COLOR = 0x7fd8d2;
const SHAFT: Omit<LightVolume, 'id' | 'from'> = { shape: 'box', dir: [0.02, -1, 0.06], length: 2.9, side: [1, 0, 0], color: REACH_SHAFT_COLOR, strength: 0.55, fade: [0.06, 0.1], noise: { scale: 2.2, scroll: [0.01, -0.05, 0.02], amount: 0.5 }, moteBand: [0.35, 0.95], motes: 0.3, moteGain: 0.45 };

export interface ReachBuilt {
  /** The reach's own kit: its parts merge apart from the chamber's (their own bake density), its colliders and lines. */
  kit: ConnectorKit;
  practicals: Practical[];
  volumes: LightVolume[];
  drips: DripEmitter[];
  /**
   * P5-008: reflection cards (Medium, High under its SSR) on the canal's black water: the lighters' amber and the grates' teal
   * street light mirrored in it (their floor is the water, not the region's ground).
   */
  cards: ReflectionCardSpec[];
  /** P5-008: the canal as an always wet patch for the cards (world x, z and radii). */
  wetSpots: Array<{ x: number; z: number; rx: number; rz: number }>;
  flows: FlowSpec[];
  rafts: RaftPlacement[];
  squeezeGaps: SqueezeGap[];
  campSpawns: RivalSpec[];
  /** Small props within reach of the rat (the small detail rule check), [id, x, y, z]. */
  smalls: Placement[];
  /**
   * P5-049: every drawable the reach adds under the root (not its lights): the region hides them while the camera is in the
   * entrance chamber (`REACH_CULL`). They stay where they are in the scene graph (the bake's target order).
   */
  drawn: THREE.Object3D[];
  update(t: number, practicalsScale: number): void;
  dispose(): void;
}

/** The camp: the two sentries on their towers and the patrol pair on the bank (spawned by a mission or `region('camp')`). */
export function reachCampSpawns(): RivalSpec[] {
  const out: RivalSpec[] = [];
  for (const t of TOWERS) {
    out.push({ id: `sentry_${t.id.slice(-1)}`, kind: 'sentry', group: 'camp', at: [t.sentry[0], towerTop(t.crates), t.sentry[1]], yaw: -HALF_PI, sentry: { sweep: t.sweep, period: t.period, aim: LAMP_AIM.aim, seed: t.seed, floorY: LAMP_AIM.floorY } });
  }
  out.push({ id: 'patrol_a', kind: 'grunt', group: 'camp', at: [...(PATROL[0] as [number, number, number])], yaw: Math.PI, route: { points: PATROL, start: 0.4 } });
  out.push({ id: 'patrol_b', kind: 'grunt', group: 'camp', at: [...(PATROL[0] as [number, number, number])], yaw: Math.PI, pair: { lead: 'patrol_a' } });
  return out;
}

/** The junk gate: a squeeze under the junk wall's east end, from the ring ledge to the tunnel floor. */
export const reachGate = (): SqueezeGap => ({ id: 'junk_gate', a: [GATE.xa, FLOOR, GATE.a], b: [GATE.xb, FLOOR, GATE.b], height: GATE.height, width: GATE.width });

/**
 * Builds the first reach under `root` with its own kit (the region merges its parts apart from the chamber's, with a coarser
 * bake density, so the chamber's bake keeps its refinement; its colliders, lines and poles join the region's). The chamber
 * itself is untouched but for the tunnel behind the junk wall.
 */
export async function buildReach(ctx: BuildContext, root: THREE.Group, propKit: PropKit, skyMat: THREE.Material, motion: LightMotionSet): Promise<ReachBuilt> {
  const k = new ConnectorKit();
  const pb = k.pb;
  const { x0, x1, z0, z1, top: TOP, wallT: T, slab: SLAB, foot: FOOT } = REACH;
  const practicals: Practical[] = [];
  const drawn: THREE.Object3D[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const disposers: Array<() => void> = [];
  const colliders: ColliderDesc[] = k.colliders;
  const noDraw = { draw: false } as const;
  const surfaces = new SurfaceKit();
  /**
   * An axis aligned solid (the kit's `solid`) drawn with its texture tiled at world scale on every face (a 10 m bank or wall
   * drawn as one box would stretch one brick across it).
   */
  const solid = (min: V3, max: V3, mat: PropMatId, color: number, o: { tag?: string; surface?: Surface; draw?: boolean; collide?: boolean } = {}): void => {
    k.solid(min, max, mat, color, { ...o, draw: false });
    if (o.draw === false) return;
    const w = max[0] - min[0];
    const h = max[1] - min[1];
    const d = max[2] - min[2];
    const tex = TILE_TEX[mat];
    pb.add(mat, color, tex ? tiledBox(w, h, d, tileOf(tex)) : new THREE.BoxGeometry(w, h, d), { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  };

  // ---- The tunnel behind the junk wall: a brick floor at the ledge's height (the water runs under it to the chamber).
  solid([TUNNEL_FLOOR.x0, FOOT, TUNNEL_FLOOR.z0], [TUNNEL_FLOOR.x1, FLOOR, TUNNEL_FLOOR.z1], 'brick', 0x8e867a, { tag: 'tunnel_floor', surface: 'concrete' });
  // Its walls run on to the reach's south wall (index.ts shortens the chamber's to OUTFLOW.z1).

  // ---- Floors: the west block (the camp's bank and the quays' west ends), the quays over the canal, the east ledge, the
  // alcove; the hidden canal bed under the water.
  const paving = 0x9a9084;
  solid([x0, FOOT, z0], [CANAL.x0, FLOOR, z1], 'brick', paving, { tag: 'reach_bank', surface: 'concrete' });
  solid([CANAL.x0, FOOT, SOUTH_QUAY.z0], [x1, FLOOR, SOUTH_QUAY.z1], 'brick', 0xa29888, { tag: 'reach_quay_s', surface: 'concrete' });
  solid([CANAL.x0, FOOT, NORTH_QUAY.z0], [x1, FLOOR, NORTH_QUAY.z1], 'brick', 0xa29888, { tag: 'reach_quay_n', surface: 'concrete' });
  solid([EAST_LEDGE.x0, FOOT, EAST_LEDGE.z0], [EAST_LEDGE.x1, FLOOR, EAST_LEDGE.z1], 'brick', 0x968c80, { tag: 'reach_east_ledge', surface: 'concrete' });
  solid([ALCOVE.x0, FOOT, ALCOVE.z0], [ALCOVE.x1, FLOOR, z0], 'brick', 0x8e867a, { tag: 'reach_alcove', surface: 'concrete' });
  solid([CANAL.x0, FOOT - 0.2, CANAL.z0], [CANAL.x1, CANAL.bed, CANAL.z1], 'concrete', 0, { tag: 'reach_bed', draw: false, surface: 'water' });
  // A slime band down the banks' faces at the waterline, a darker wet line on the quays' faces.
  for (const x of [CANAL.x0 + 0.002, CANAL.x1 - 0.002]) {
    const g = new THREE.PlaneGeometry(CANAL.z1 - CANAL.z0, FLOOR - CANAL.surface + 0.02);
    pb.add('slime', 0x4e5a44, g, { at: [x, (FLOOR + CANAL.surface) / 2, (CANAL.z0 + CANAL.z1) / 2], rot: [0, x < 0 ? HALF_PI : -HALF_PI, 0] });
  }

  // ---- Walls (brick, inward), the ceiling slab with its grates, arch ribs across.
  const wb = 0x9a9084;
  solid([x0 - T, FOOT, z0 - T], [x0, TOP, z1 + T], 'wallbrick', wb, { tag: 'reach_wall_w', surface: 'concrete' });
  // P5-013: the east wall over the east ledge, holed for the sento's outflow pipe (fort.ts draws the pipe).
  {
    const O = OUTFLOW_PIPE;
    const hz0 = O.z - O.r - 0.03;
    const hz1 = O.z + O.r + 0.03;
    const hy1 = O.cy + O.r + 0.03;
    solid([x1, FOOT, EAST_LEDGE.z0], [x1 + T, TOP, hz0], 'wallbrick', wb, { tag: 'reach_wall_e', surface: 'concrete' });
    solid([x1, FOOT, hz1], [x1 + T, TOP, z1 + T], 'wallbrick', wb, { tag: 'reach_wall_e', surface: 'concrete' });
    solid([x1, hy1, hz0], [x1 + T, TOP, hz1], 'wallbrick', wb, { tag: 'reach_wall_e' });
    solid([x1, FOOT, hz0], [x1 + T, FLOOR - 0.02, hz1], 'wallbrick', wb, { tag: 'reach_wall_e' });
  }
  solid([CANAL.x1, FOOT, CANAL.z0], [x1 + T, TOP, EAST_LEDGE.z0], 'wallbrick', 0x948a7e, { tag: 'reach_pier_e', surface: 'concrete' });
  solid([x1, FOOT, z0 - T], [x1 + T, TOP, CANAL.z0], 'wallbrick', wb, { tag: 'reach_wall_e', surface: 'concrete' });
  // North wall: solid but the alcove and the culvert mouth.
  const NC = NORTH_CULVERT;
  for (const [a, b] of [[x0 - T, ALCOVE.x0], [ALCOVE.x1, NC.x0], [NC.x1, x1 + T]] as const) solid([a, FOOT, z0 - T], [b, TOP, z0], 'wallbrick', wb, { tag: 'reach_wall_n', surface: 'concrete' });
  solid([ALCOVE.x0, ALCOVE.top, z0 - T], [ALCOVE.x1, TOP, z0], 'wallbrick', wb, { tag: 'reach_wall_n' });
  solid([NC.x0, NC.top, z0 - T], [NC.x1, TOP, z0], 'wallbrick', wb, { tag: 'reach_wall_n' });
  // P5-013: the culvert's floor and the way up to the fortress are fort.ts's.
  // The alcove: back wall, sides behind the wall's thickness, its roof.
  solid([ALCOVE.x0 - 0.2, FOOT, ALCOVE.z0 - 0.2], [ALCOVE.x1 + 0.2, TOP, ALCOVE.z0], 'wallbrick', 0x8a8276, { tag: 'reach_alcove', surface: 'concrete' });
  for (const [a, b] of [[ALCOVE.x0 - 0.2, ALCOVE.x0], [ALCOVE.x1, ALCOVE.x1 + 0.2]] as const) solid([a, FOOT, ALCOVE.z0], [b, TOP, z0 - T], 'wallbrick', 0x8a8276, { tag: 'reach_alcove', surface: 'concrete' });
  solid([ALCOVE.x0, ALCOVE.top, ALCOVE.z0], [ALCOVE.x1, ALCOVE.top + 0.2, z0 - T], 'soot', 0x6a6864, { tag: 'reach_alcove' });
  // South wall either side of the tunnel mouth, and over it.
  const tw = OUTFLOW.halfW + 0.3;
  solid([x0 - T, FOOT, z1], [-tw, TOP, z1 + T], 'wallbrick', wb, { tag: 'reach_wall_s', surface: 'concrete' });
  solid([tw, FOOT, z1], [x1 + T, TOP, z1 + T], 'wallbrick', wb, { tag: 'reach_wall_s', surface: 'concrete' });
  solid([-tw, OUTFLOW.top + 0.3, z1], [tw, TOP, z1 + T], 'wallbrick', wb, { tag: 'reach_wall_s' });
  // The ceiling, holed for the grates.
  const holes = REACH_GRATES.map((g) => [g.x - g.w / 2, g.z - g.d / 2, g.x + g.w / 2, g.z + g.d / 2] as const);
  for (const [a, za, b, zb] of slabAround(x0 - T, z0 - T, x1 + T, z1 + T, holes)) solid([a, TOP, za], [b, TOP + SLAB, zb], 'soot', 0x8a8682, { tag: 'reach_slab' });
  for (let z = z1 - 1.2; z > z0 + 0.4; z -= 2.1) pb.box('wallbrick', 0x8a8276, [x1 - x0, 0.16, 0.22], { at: [(x0 + x1) / 2, TOP - 0.08, z] });
  // Damp and soot on the walls: dark streaks from the ceiling, a slime band at the floor.
  for (let i = 0; i < 14; i++) {
    const z = z1 - 0.6 - i * 0.68;
    const len = 0.4 + 0.5 * (((i * 37) % 11) / 11);
    pb.box('slime', 0x3a4232, [0.004, len, 0.05 + 0.04 * ((i * 13) % 5) / 5], { at: [x0 + 0.003, TOP - len / 2, z] });
  }

  // ---- The west shelf (route B): a brick bench along the west wall, broken where the shelf pipe bridges it.
  for (const [za, zb] of [[SHELF.z0, SHELF.gap0], [SHELF.gap1, SHELF.z1]] as const) {
    // Its top is the camp's flattened cardboard (a sentry's bunk, quiet underfoot: the collider's surface).
    solid([SHELF.x0, FLOOR - 0.01, za], [SHELF.x1, SHELF.top, zb], 'brick', 0x9a8e80, { tag: 'reach_shelf', surface: 'cardboard' });
    // A worn coping course along its edge.
    pb.box('clay', 0x8a7c6c, [0.03, 0.035, zb - za], { at: [SHELF.x1 - 0.014, SHELF.top - 0.0175, (za + zb) / 2] });
    for (let z = zb - 0.02, i = 0; z > za + 0.1; i++) {
      const len = Math.min(z - za - 0.02, 0.55 + 0.25 * (((i * 37) % 7) / 7));
      pb.box('cardboard', [0xb89a74, 0xa88a66, 0xc0a47e][i % 3] as number, [SHELF.x1 - SHELF.x0 - 0.05 - 0.02 * (i % 2), 0.005, len - 0.015], { at: [(SHELF.x0 + SHELF.x1) / 2 - 0.01, SHELF.top + 0.0025, z - len / 2], rot: [0, 0.03 * ((i % 3) - 1), 0] });
      z -= len;
    }
  }
  // Fallen bricks under the gap.
  for (let i = 0; i < 6; i++) {
    const z = SHELF.gap0 + 0.08 + (SHELF.gap1 - SHELF.gap0 - 0.16) * (((i * 0.37) % 1));
    pb.box('clay', [0x8e8476, 0x9a8f80, 0x7e766a][i % 3] as number, [0.11, 0.035, 0.055], { at: [SHELF.x1 - 0.08 + 0.05 * ((i * 0.53) % 1), FLOOR + 0.018 + (i % 2) * 0.035, z], rot: [0, i * 0.9, 0.05 * (i % 3)] });
  }
  const shelfPipe = conduit(k, { id: 'shelf_pipe', a: [SHELF_PIPE.x, SHELF_PIPE.y, SHELF.gap1 + 0.06], b: [SHELF_PIPE.x, SHELF_PIPE.y, SHELF.gap0 - 0.06], r: SHELF_PIPE.r, surface: 'metal', seed: 31 });
  void shelfPipe;

  // ---- Route C: the downpipe up the south wall onto the junction box, the high pipe hung over the towers.
  solid([JUNCTION.x0, JUNCTION.y0, JUNCTION.z0], [JUNCTION.x1, JUNCTION.top, JUNCTION.z1], 'rust', 0x7a6a5a, { tag: 'reach_junction', surface: 'metal' });
  pb.box('rust', 0x5a4a40, [JUNCTION.x1 - JUNCTION.x0 + 0.02, 0.02, 0.02], { at: [(JUNCTION.x0 + JUNCTION.x1) / 2, JUNCTION.y0 + 0.02, JUNCTION.z0 - 0.005] });
  verticalClimb(k, { id: 'reach_downpipe', foot: [DOWNPIPE.x, FLOOR, DOWNPIPE.z], top: [DOWNPIPE.x, JUNCTION.top, DOWNPIPE.z], drawTop: JUNCTION.top + 0.12, r: DOWNPIPE.r, wall: [0, 1], exit: [JUNCTION.x0 + 0.24, JUNCTION.top, (JUNCTION.z0 + JUNCTION.z1) / 2], arc: { mid: Math.PI, half: (70 * Math.PI) / 180 }, lagging: true, seed: 7 });
  conduit(k, { id: 'high_pipe', a: [HIGH_PIPE.x, HIGH_PIPE.y, HIGH_PIPE.z0], b: [HIGH_PIPE.x, HIGH_PIPE.y, HIGH_PIPE.z1], r: HIGH_PIPE.r, surface: 'metal', seed: 17 });
  // Hangers up to the ceiling and the elbow up into it at the north end.
  for (let z = HIGH_PIPE.z0 - 0.9; z > HIGH_PIPE.z1 + 0.3; z -= 1.4) {
    pb.cyl('steel', 0x6a6e72, 0.004, 0.004, TOP - HIGH_PIPE.y, { at: [HIGH_PIPE.x, (TOP + HIGH_PIPE.y) / 2, z] }, 6);
    pb.torus('steel', 0x6a6e72, HIGH_PIPE.r + 0.004, 0.003, { at: [HIGH_PIPE.x, HIGH_PIPE.y, z], rot: [0, 0, 0] }, 4, 16);
  }
  pb.cyl('steel', 0x8c9092, HIGH_PIPE.r, HIGH_PIPE.r, TOP - HIGH_PIPE.y + 0.03, { at: [HIGH_PIPE.x, (TOP + HIGH_PIPE.y) / 2, HIGH_PIPE.z1 - 0.04] }, 12);
  pb.sphere('steel', 0x8c9092, HIGH_PIPE.r * 1.15, { at: [HIGH_PIPE.x, HIGH_PIPE.y, HIGH_PIPE.z1 - 0.04] }, 10);

  // ---- The towers: stacked beer crates and a sodden plank deck (the sentry stands on its front edge, facing the shelf).
  const props: Placement[] = [];
  // Plastic beer crates in the brewers' colours, sun bleached and grimy (they read against the dark brick).
  const tints = [0xd8b060, 0xc05040, 0x6a90b8];
  // The towers' crates: milk crates (the plastic crate texture, as camp_lab's), merged per colour into one mesh each.
  const crateGeos = new Map<number, THREE.BufferGeometry[]>();
  for (const t of TOWERS) {
    for (let i = 0; i < t.crates; i++) {
      const jx = ((i * 37 + 11) % 7) * 0.004 - 0.012;
      const jz = ((i * 53 + 5) % 5) * 0.004 - 0.008;
      const tint = tints[(i + (t.id === 'tower_b' ? 2 : 0)) % tints.length] as number;
      const g = tiledBox(CRATE.w, CRATE.h - 0.004, CRATE.d, CRATE_TILE);
      g.rotateY((i % 2 ? 0.04 : -0.03));
      g.translate(t.x + jx, FLOOR + i * CRATE.h + (CRATE.h - 0.004) / 2, t.z + jz);
      const list = crateGeos.get(tint) ?? [];
      list.push(g);
      crateGeos.set(tint, list);
    }
    colliders.push({ shape: 'box', pos: [t.x, FLOOR + (t.crates * CRATE.h) / 2, t.z], half: [CRATE.w / 2, (t.crates * CRATE.h) / 2, CRATE.d / 2], tag: t.id, surface: 'wood' });
    const tp = towerTop(t.crates);
    const xa = t.sentry[0] - DECK.front;
    const xb = t.sentry[0] + DECK.back;
    solid([xa, tp - DECK.t, t.z - DECK.w / 2], [xb, tp, t.z + DECK.w / 2], 'wood', 0x7a6450, { tag: `${t.id}_deck`, surface: 'wood' });
    // An olive rag tied to a stick at the deck's back corner (the Dobu-kai colour), a pull-tab chain down the stack.
    pb.cyl('wood', 0x6a5440, 0.006, 0.007, 0.42, { at: [xb - 0.03, tp + 0.21, t.z + DECK.w / 2 - 0.03] }, 6);
    pb.box('cloth', 0x5b5a2e, [0.004, 0.09, 0.12], { at: [xb - 0.03, tp + 0.34, t.z + DECK.w / 2 + 0.03], rot: [0.08, 0, 0.05] });
    const pts: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      pts.push([t.x + CRATE.w / 2 + 0.012 + 0.05 * Math.sin(Math.PI * u), tp - 0.04 - u * 0.75, t.z - 0.1 + 0.2 * u]);
    }
    pb.tube('steel', 0x8a8c90, pts, 0.0015, undefined, 4, 16);
    for (let i = 1; i < 8; i++) {
      const p = pts[i] as V3;
      props.push({ id: 'pull_tab', pos: [p[0] + 0.004, p[1] - 0.016, p[2]], yaw: HALF_PI, rot: [HALF_PI * 0.95, 0, ((i * 0.7) % 1) - 0.5] });
    }
  }
  for (const [tint, list] of crateGeos) {
    const g = mergeGeometries(list);
    for (const x of list) x.dispose();
    if (!g) continue;
    geosOwn.push(g);
    const mat = surfaces.surface({ texture: 'tex_plastic_crate', wet: false, tint });
    const m = new THREE.Mesh(g, mat);
    m.name = 'reach_tower_crates';
    m.castShadow = true;
    m.receiveShadow = true;
    drawn.push(m);
    root.add(m);
  }
  addSentryLamps(root, TOWERS.length);

  // ---- The junk parapet along the bank's canal edge (a collider per run; the junk on it has none).
  {
    const runs: Array<[number, number]> = [];
    let za: number = PARAPET.z0;
    for (const [ga, gb] of PARAPET.gaps) {
      runs.push([za, ga]);
      za = gb;
    }
    runs.push([za, PARAPET.z1]);
    for (const [a, b] of runs) colliders.push({ shape: 'box', pos: [(PARAPET.x0 + PARAPET.x1) / 2, (FLOOR + PARAPET.top) / 2, (a + b) / 2], half: [(PARAPET.x1 - PARAPET.x0) / 2, (PARAPET.top - FLOOR) / 2, (b - a) / 2], tag: 'reach_parapet', surface: 'wood' });
    const kinds = ['crate_wood', 'trash_bag', 'styro_crate', 'cardboard_box', 'bucket', 'trash_bag', 'brick_stack', 'crate_beer'] as const;
    const xm = (PARAPET.x0 + PARAPET.x1) / 2;
    let i = 0;
    for (const [a, b] of runs) {
      for (let z = b - 0.22; z > a + 0.15; z -= 0.42, i++) {
        const id = kinds[i % kinds.length] as string;
        const s = id === 'crate_wood' ? 0.62 : id === 'cardboard_box' ? 0.6 : id === 'styro_crate' ? 0.6 : id === 'trash_bag' ? 0.75 : 0.8;
        props.push({ id, pos: [xm + 0.01 * ((i * 7) % 3), FLOOR, z], yaw: 0.3 * (((i * 13) % 7) - 3), scale: s, ...(id === 'crate_beer' ? { tint: 0x5b5a2e } : id === 'bucket' ? { tint: 0x5b5a2e } : {}) });
      }
    }
  }

  // P5-013: the north culvert's junk barricade is gone (the culvert leads up to the fortress's junk gate, fort.ts).

  // ---- The stash alcove: the sentry's tin (the message capsule goes on it), the crate with the eel scrap on its lid, a
  // rag bedroll, the lighter lamp; the tin awning over the mouth (route C lands on it, loud).
  solid([AWNING.x0, AWNING.top - 0.012, AWNING.z0], [AWNING.x1, AWNING.top, AWNING.z1], 'rust', 0x6a5848, { tag: 'reach_awning', surface: 'metal' });
  for (let i = 0; i < 7; i++) pb.box('rust', 0x6a5a4a, [0.012, 0.008, AWNING.z1 - AWNING.z0], { at: [AWNING.x0 + 0.08 + i * ((AWNING.x1 - AWNING.x0 - 0.16) / 6), AWNING.top + 0.004, (AWNING.z0 + AWNING.z1) / 2] });
  for (const x of [AWNING.x0 + 0.05, AWNING.x1 - 0.05]) {
    pb.cyl('wood', 0x6a5440, 0.012, 0.014, AWNING.top - FLOOR, { at: [x, (AWNING.top + FLOOR) / 2, AWNING.z1 - 0.05] }, 8);
    colliders.push({ shape: 'cylinder', pos: [x, (AWNING.top + FLOOR) / 2, AWNING.z1 - 0.05], halfHeight: (AWNING.top - FLOOR) / 2, radius: 0.014, tag: 'reach_awning_post', surface: 'wood' });
  }
  solid([-1.84, FLOOR, -15.44], [-1.72, FLOOR + 0.09, -15.32], 'enamel', 0xa0382a, { tag: 'reach_stash_tin', surface: 'metal' });
  pb.box('metal', 0xc8a050, [0.124, 0.006, 0.124], { at: [-1.78, FLOOR + 0.093, -15.38] });
  solid([-1.45, FLOOR, -15.48], [-1.15, FLOOR + 0.17, -15.22], 'wood', 0x9a8068, { tag: 'reach_stash_crate', surface: 'wood' });
  pb.box('wood', 0x8a7058, [0.32, 0.012, 0.28], { at: [-1.3, FLOOR + 0.176, -15.35], rot: [0, 0.05, 0] });
  // The bedroll: a rolled olive rag and a flat one.
  pb.cyl('cloth', 0x5b5a2e, 0.045, 0.045, 0.34, { at: [-1.62, FLOOR + 0.045, -15.12], rot: [0, 0, HALF_PI] }, 10);
  // P5-010: the rolled rag is solid (a rat walked through it to the tin): a soft box he hops over or goes round.
  colliders.push({ shape: 'box', pos: [-1.62, FLOOR + 0.045, -15.12], half: [0.17, 0.045, 0.045], tag: 'reach_bedroll', surface: 'cloth' });
  pb.box('cloth', 0x6a6040, [0.36, 0.008, 0.22], { at: [-1.6, FLOOR + 0.004, -15.42], rot: [0, 0.1, 0] });
  // The lamp: a lighter in a wire cage hung from a nail.
  const flameGeo = new THREE.SphereGeometry(0.008, 8, 6);
  geosOwn.push(flameGeo);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(1.6) });
  matsOwn.push(flameMat);
  const lamps: Array<{ light: THREE.PointLight; p: Practical; cd: number; seed: number; flame: THREE.Mesh }> = [];
  for (const L of REACH_LAMPS) {
    const cageTop = L.y + 0.035;
    const cageBot = L.y - 0.085;
    pb.tube('steel', 0x7a7a7a, [[L.x, cageTop + 0.12, L.z], [L.x, cageTop, L.z]], 0.0015, undefined, 4, 4);
    pb.torus('steel', 0x7a7a7a, 0.03, 0.0015, { at: [L.x, cageTop, L.z], rot: [HALF_PI, 0, 0] }, 4, 16);
    pb.cyl('metal', 0x8a7a50, 0.032, 0.032, 0.006, { at: [L.x, cageBot, L.z] }, 14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      pb.cyl('steel', 0x7a7a7a, 0.0014, 0.0014, cageTop - cageBot, { at: [L.x + Math.sin(a) * 0.03, (cageTop + cageBot) / 2, L.z + Math.cos(a) * 0.03] }, 4);
    }
    pb.box('plastic', 0x3a7a3a, [0.024, 0.06, 0.012], { at: [L.x, cageBot + 0.033, L.z] });
    pb.box('metal', 0xb0b0b0, [0.024, 0.01, 0.013], { at: [L.x, cageBot + 0.068, L.z] });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.scale.set(1, 1.9, 1);
    flame.position.set(L.x, L.y, L.z);
    flame.name = `${L.id}_flame`;
    drawn.push(flame);
    root.add(flame);
    const light = new THREE.PointLight(REACH_LIGHTS.lamp.color, L.cd, L.dist, 1.7);
    light.name = L.id;
    light.position.set(L.x, L.y + 0.03, L.z + 0.08);
    // The bake leaves the lighters out (their spill is a bake fill): a lamp inches from brick sets the bake's bounce scale for
    // the whole region, and the chamber's bake must keep its own.
    light.userData['bakeSkip'] = true;
    root.add(light);
    const p: Practical = { light, lightBase: L.cd, minOn: 1 };
    practicals.push(p);
    lamps.push({ light, p, cd: L.cd, seed: L.seed, flame });
  }
  // The camp lamp's stick, planted in a bucket on the parapet.
  {
    const L = REACH_LAMPS[0];
    pb.cyl('wood', 0x6a5440, 0.009, 0.011, L.y + 0.16 - (PARAPET.top - 0.05), { at: [L.x - 0.06, (L.y + 0.16 + PARAPET.top - 0.05) / 2, L.z], rot: [0, 0, 0.1] }, 8);
  }
  let lampScale = 1;
  for (const l of lamps) {
    motion.addFlicker({
      id: l.light.name,
      kind: 'candle',
      seed: l.seed,
      where: l.flame,
      apply: (sm) => {
        l.light.intensity = l.cd * practicalLevel(l.p, lampScale) * sm.level;
        l.flame.scale.set(1, 1.6 + 0.6 * sm.level, 1);
      },
    });
  }

  await ctx.slice?.();

  // ---- The grates: a short brick shaft through the slab, bars, the street's light over them, a cold spot down.
  const volumes: LightVolume[] = [];
  const drips: DripEmitter[] = [];
  for (const g of REACH_GRATES) {
    const y0 = TOP + SLAB;
    const y1 = TOP + 0.42;
    const t = 0.08;
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2 - t], [g.x + g.w / 2 + t, y1, g.z - g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z + g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2 + t], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2], [g.x - g.w / 2, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x + g.w / 2, y0 - 0.02, g.z - g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    const bars = 6;
    for (let i = 0; i < bars; i++) pb.box('rust', 0x3e3a36, [0.02, 0.025, g.d + 0.04], { at: [g.x - g.w / 2 + 0.05 + (i / (bars - 1)) * (g.w - 0.1), y1 - 0.0125, g.z] });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.d), skyMat);
    panel.rotation.x = HALF_PI;
    panel.position.set(g.x, y1 + 0.06, g.z);
    panel.name = 'drains_sky';
    panel.userData['reflectCard'] = false;
    geosOwn.push(panel.geometry);
    drawn.push(panel);
    root.add(panel);
    solid([g.x - g.w / 2 - 0.1, y1, g.z - g.d / 2 - 0.1], [g.x + g.w / 2 + 0.1, y1 + 0.3, g.z + g.d / 2 + 0.1], 'soot', 0, { ...noDraw, tag: 'grate_lid' });
    const L = REACH_LIGHTS.grate;
    const s = new THREE.SpotLight(L.color, L.cd, L.dist, L.angle, 0.75, 1.4);
    s.name = g.id;
    s.position.set(g.x, TOP + 0.42 + 0.15, g.z);
    s.target.position.set(g.x + 0.02, FLOOR, g.z + 0.15);
    s.castShadow = false;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: L.cd, minOn: 1 });
    volumes.push({ id: g.id, ...SHAFT, from: [g.x, TOP + 0.3, g.z], half: [g.w / 2 - 0.03, g.d / 2 - 0.03], light: s, lightBase: L.cd });
    drips.push({ id: g.id, pos: [g.x - 0.12, TOP + 0.28, g.z + 0.06], height: TOP + 0.28 - (Math.abs(g.x) < CANAL.x1 && g.z < CANAL.z1 && g.z > CANAL.z0 ? CANAL.surface : FLOOR), rate: 1 / 3.0, rain: 2.4, heavy: 1.8, lanes: 2, spread: 0.18, lanesRain: 2, ring: 0.04, sfx: 'sfx_drip_gutter' });
  }
  // A leak from a ceiling crack over the canal.
  drips.push({ id: 'reach_leak', pos: [0.2, TOP - 0.02, -12.2], height: TOP - 0.02 - CANAL.surface, rate: 1 / 2.6, ring: 0.05, sfx: 'sfx_drip_pipe' });
  // P5-008: condensation off the pipes (the high pipe's joints over the bank, the shelf pipe over its gap) and the awning's lip.
  drips.push({ id: 'reach_high_pipe_a', pos: [HIGH_PIPE.x, HIGH_PIPE.y - HIGH_PIPE.r, -6.9], height: HIGH_PIPE.y - HIGH_PIPE.r - FLOOR, rate: 1 / 4.2, ring: 0.03, sfx: 'sfx_drip_pipe' });
  drips.push({ id: 'reach_high_pipe_b', pos: [HIGH_PIPE.x, HIGH_PIPE.y - HIGH_PIPE.r, -13.1], height: HIGH_PIPE.y - HIGH_PIPE.r - FLOOR, rate: 1 / 5.0, ring: 0.03, sfx: 'sfx_drip_pipe' });
  drips.push({ id: 'reach_shelf_pipe', pos: [SHELF_PIPE.x, SHELF_PIPE.y - SHELF_PIPE.r, (SHELF.gap0 + SHELF.gap1) / 2], height: SHELF_PIPE.y - SHELF_PIPE.r - FLOOR, rate: 1 / 3.6, ring: 0.03, sfx: 'sfx_drip_pipe' });
  drips.push({ id: 'reach_awning', pos: [AWNING.x1 - 0.06, AWNING.top - 0.014, AWNING.z1 + 0.01], height: AWNING.top - 0.014 - FLOOR, rate: 1 / 4.6, ring: 0.03, sfx: 'sfx_drip_pipe' });

  // ---- P5-008 reflection cards on the canal: each lighter's flame and each grate's street light, on the water's surface.
  const cards: ReflectionCardSpec[] = [];
  const waterY = CANAL.surface + 0.001;
  REACH_LAMPS.forEach((L, i) => {
    const lp = lamps[i];
    cards.push({ center: [L.x, L.y, L.z], half: [0.02, 0.035, 0.02], color: REACH_LIGHTS.lamp.color, intensity: 1.6, floorY: waterY, ...(lp ? { practical: lp.p } : {}) });
  });
  for (const g of REACH_GRATES) cards.push({ center: [g.x, TOP + 0.4, g.z], half: [g.w / 2, 0.02, g.d / 2], color: REACH_SHAFT_COLOR, intensity: 0.9, floorY: waterY });
  const wetSpots = [{ x: (CANAL.x0 + CANAL.x1) / 2, z: (CANAL.z0 + CANAL.z1) / 2, rx: (CANAL.x1 - CANAL.x0) / 2, rz: (CANAL.z1 - CANAL.z0) / 2 }];

  // ---- The black water: an opaque glossy sheet over the canal (the currents' foam and ripples are the runtime's flow view).
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0a1416, roughness: 0.1, metalness: 0.25, emissive: 0x041012, emissiveIntensity: 0.4 });
  matsOwn.push(waterMat);
  {
    const g = new THREE.PlaneGeometry(CANAL.x1 - CANAL.x0 + 0.02, CANAL.z1 - CANAL.z0 + 0.02);
    g.rotateX(-HALF_PI);
    g.translate((CANAL.x0 + CANAL.x1) / 2, CANAL.surface, (CANAL.z0 + CANAL.z1) / 2);
    geosOwn.push(g);
    const water = new THREE.Mesh(g, waterMat);
    water.name = 'drains_reach_water';
    water.receiveShadow = true;
    drawn.push(water);
    root.add(water);
  }
  // The inflow under the north quay: a dark pipe mouth with a rusty lip at the waterline.
  {
    // P5-013: kept under the quay's top (a 0.24 m mouth stood 0.14 m proud of the quay, a dark hump in the views north from
    // current_channel).
    const mouth = new THREE.CylinderGeometry(0.075, 0.075, 0.02, 20, 1, false, 0, Math.PI);
    mouth.rotateZ(HALF_PI);
    mouth.rotateY(-HALF_PI);
    pb.add('soot', 0x1c2022, mouth, { at: [0.0, CANAL.surface, CANAL.z0 + 0.008] });
    const lip = new THREE.TorusGeometry(0.085, 0.012, 6, 20, Math.PI);
    pb.add('rust', 0x6a4a3a, lip, { at: [0.0, CANAL.surface, CANAL.z0 + 0.015] });
  }

  // ---- Small things (the small detail rule) on the quays, the bank, the shelf and the tunnel floor; Dobu-kai camp junk.
  const smalls: Placement[] = [];
  const F = FLOOR + 0.002;
  const put = (id: string, x: number, y: number, z: number, yaw: number, extra: Partial<Placement> = {}): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  // The tunnel floor through the gate.
  put('bottle_cap', 0.4, F, -3.2, 0.4, { tint: 0x5b8a4a });
  put('cigarette_butt', 0.55, F, -3.7, 1.2);
  put('pull_tab', -0.2, F, -3.4, 2.1);
  put('paper_scrap', 0.1, F, -4.1, 0.6);
  // The south quay.
  put('bottle_cap', 0.75, F, -5.05, 1.1, { tint: 0xc04030 });
  put('cigarette_butt', 0.25, F, -4.9, 0.3);
  put('coin', -0.4, F, -5.0, 0.8);
  put('lighter', -1.1, F, -5.1, 2.0, { tint: 0x5b5a2e });
  put('can_crushed', -2.3, FLOOR, -4.85, 1.7);
  put('bottle_beer', -3.1, FLOOR + 0.032, -4.9, 0.6, { rot: [HALF_PI, 0, 0] });
  put('pull_tab', 0.95, F, -6.2, 0.4);
  put('bottle_cap', 1.0, F, -7.3, 2.4, { tint: 0xd8c040 });
  // The bank (the camp): caps, butts, a skewer stick, a chewed can, a broken umbrella by the wall, cardboard bedding.
  for (const [x, z, tint] of [[-2.6, -6.6, 0xc04030], [-1.9, -8.3, 0x4a8a4a], [-2.9, -9.2, 0xd8c040], [-2.2, -10.9, 0xc04030], [-1.7, -12.4, 0x3a6ac0], [-3.0, -12.9, 0x4a8a4a]] as const) put('bottle_cap', x, F, z, x * 3, { tint });
  for (const [x, z] of [[-2.1, -7.1], [-2.8, -8.0], [-1.65, -9.9], [-2.5, -11.6], [-3.1, -13.4]] as const) put('cigarette_butt', x, F, z, z * 2);
  put('yakitori_skewer', -2.0, F, -9.0, 0.7);
  put('can_crushed', -2.7, FLOOR, -10.2, 0.4);
  put('lighter', -1.65, F, -11.1, 1.1, { tint: 0xd04030 });
  // P7-329: moved 1.5 m south from the dark corner at z -12.4 into the camp's fill pool, its navy canopy under a
  // faded khaki tint (the olive 0x5b5a2e made it a black shape on the dark brick).
  put('umbrella_open', -3.25, FLOOR + 0.02, -10.9, 0.8, { rot: [0.0, 0, 1.25], scale: 0.5, tint: 0xb0aa8c });
  put('cardboard_flat', -2.9, F, -7.6, 0.2, { scale: 0.6, tint: 0x8a7a62 });
  put('matchbox', -2.45, F, -9.6, 0.9);
  put('paper_ball', -1.9, F, -6.0, 0.4);
  // The shelf (route B) and the north quay.
  put('bottle_cap', -3.5, SHELF.top + 0.002, -6.1, 0.5, { tint: 0xc04030 });
  put('cigarette_butt', -3.45, SHELF.top + 0.002, -11.0, 1.4);
  put('pull_tab', -3.5, SHELF.top + 0.002, -13.2, 0.3);
  put('bottle_cap', -2.6, F, -14.5, 0.9, { tint: 0xd8c040 });
  put('cigarette_butt', -0.8, F, -14.7, 0.2);
  put('coin', -0.1, F, -14.6, 1.3);
  put('lighter', -2.3, F, -14.85, 0.6, { tint: 0x5b8a4a });
  put('bottle_cap', 0.7, F, -14.3, 2.2, { tint: 0x3a6ac0 });
  put('can_drink', 0.9, FLOOR + 0.033, -14.75, 0.3, { rot: [HALF_PI, 0, 0] });
  put('chopsticks', -1.4, F, -14.95, 1.4);
  const batch = new PropBatch(propKit, { origin: [-4, -16], cell: 20 });
  batch.placeAll([...props, ...smalls]);
  // P7-361: the props' parts and merge spread over frames in a background build.
  await batch.prebuild(ctx.slice);
  const built = await batch.buildSliced(ctx.slice);
  await ctx.slice?.();
  drawn.push(built.group);
  root.add(built.group);
  disposers.push(() => built.dispose());
  // Colliders: the crates of the towers and the parapet's junk are inside their own boxes (dropped); the rest keep theirs.
  const inBox = (c: ColliderDesc): boolean => {
    if (!('pos' in c)) return false;
    const [x, , z] = c.pos;
    if (x >= PARAPET.x0 - 0.12 && x <= PARAPET.x1 + 0.12 && z >= PARAPET.z0 - 0.2 && z <= PARAPET.z1 + 0.2) return true;
    for (const t of TOWERS) if (Math.abs(x - t.x) < CRATE.w / 2 + 0.06 && Math.abs(z - t.z) < CRATE.d / 2 + 0.06) return true;
    return false;
  };
  colliders.push(...built.colliders.filter((c) => !inBox(c)));

  // ---- Decals: Dobu-kai paw marks along the patrol's loop, oil puddles, butts, wrappers, grime by the walls.
  const decals = new DecalBatch(24, [-4, -16]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number, y = FLOOR + 0.002): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_olive_paw_marks', -1.78, -7.0, 0, 0.6),
    d('decal_olive_paw_marks', -2.35, -11.8, Math.PI, 0.6),
    d('decal_olive_paw_marks', -2.05, -13.2, HALF_PI, 0.55),
    d('decal_puddle_oil', -2.5, -8.6, 0.4, 0.9),
    d('decal_puddle_oil', -1.9, -12.6, 1.9, 0.8),
    d('decal_puddle_oil', 0.6, -4.95, 0.7, 0.7),
    d('decal_cigarette_butts', -2.2, -10.2, 1.3, 0.45),
    d('decal_chewed_wrapper', -2.9, -6.9, 0.8, 0.4),
    d('decal_skewer_sticks', -2.6, -12.0, 2.4, 0.5),
    d('decal_grime_smudge', -3.2, -9.6, 1.0, 0.7),
    d('decal_grime_smudge', 0.95, -6.9, 0.2, 0.5),
    d('decal_water_ring', -1.2, -14.6, 0.5, 0.5),
    d('decal_grime_smudge', 0.2, -3.6, 2.0, 0.5),
  ]);
  const decalsBuilt = decals.build();
  drawn.push(decalsBuilt.group);
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- Render only cold fills under the vault (reachLayout `REACH_FILLS`): never in the gem or the bake.
  for (const f of REACH_FILLS) {
    const l = new THREE.PointLight(0x8fb4d8, f.cd, f.dist, 1.0);
    l.position.set(f.x, 'y' in f ? f.y : FILL_Y, f.z);
    l.name = 'reach_fill';
    l.castShadow = false;
    l.userData['noLight'] = true;
    l.userData['bakeSkip'] = true;
    root.add(l);
  }

  // ---- Bake fills (bake only): the cold street light spilling off each grate's pool onto the walls; the lamps' warm spill;
  // a faint cold sheen on the walls the lights miss (so the reach reads as a long brick vault, not a black void). All of
  // them stay a couple of metres clear of the chamber.
  const COLD = 0x7fb6d8;
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[0.6, 0.5, -6.3], { color: COLD, intensity: 1.4, distance: 2.0, decay: 1.7 }],
    [[0.0, 0.5, -9.9], { color: COLD, intensity: 1.3, distance: 2.2, decay: 1.7 }],
    [[-0.4, 0.5, -14.3], { color: COLD, intensity: 1.3, distance: 2.0, decay: 1.7 }],
    [[-0.9, 0.7, -9.6], { color: 0xff9a50, intensity: 0.9, distance: 1.6, decay: 1.7 }],
    [[-1.55, 0.6, -15.2], { color: 0xff9a50, intensity: 1.0, distance: 1.4, decay: 1.7 }],
    [[-3.0, 1.2, -6.8], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[-3.0, 1.2, -10.0], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[-3.0, 1.2, -13.0], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[0.7, 1.2, -11.0], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[0.2, 1.2, -5.6], { color: COLD, intensity: 0.7, distance: 1.6, decay: 1.7 }],
    [[-1.6, 2.2, -8.4], { color: COLD, intensity: 0.7, distance: 1.8, decay: 1.7 }],
    [[-1.6, 2.2, -12.4], { color: COLD, intensity: 0.7, distance: 1.8, decay: 1.7 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'drains_bake_fill');

  const update = (t: number, practicalsScale: number): void => {
    lampScale = practicalsScale;
    for (const l of lamps) setStealthIntensity(l.light, l.cd * practicalLevel(l.p, lampScale) * candleFlicker(t, l.seed));
  };

  return {
    kit: k,
    practicals,
    volumes,
    drips,
    cards,
    wetSpots,
    flows: REACH_FLOWS.map((f) => ({ ...f, min: [...f.min] as [number, number], max: [...f.max] as [number, number], dir: [...f.dir] as [number, number] })),
    rafts: REACH_RAFTS.map((r) => ({ ...r, a: [...r.a] as [number, number], b: [...r.b] as [number, number] })),
    squeezeGaps: [reachGate()],
    campSpawns: reachCampSpawns(),
    smalls,
    drawn,
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      surfaces.dispose();
    },
  };
}
