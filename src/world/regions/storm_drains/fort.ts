import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildContext } from '../../region';
import { practicalLevel, type Practical } from '../../../render/materials';
import { addBakeFill, litMaterial, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { DripEmitter } from '../../../render/drips';
import type { LightMotionSet } from '../../../render/lightMotion';
import { candleFlicker } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { ColliderDesc } from '../../../physics/colliders';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { FlowSpec } from '../../../systems/currents';
import type { SlidePath } from '../../../systems/slide';
import type { SwingCord } from '../../../systems/swing';
import type { PropSpec } from '../../../systems/props';
import type { RivalSpec } from '../../../actors/dobu/rival';
import { addSentryLamps } from '../../../actors/dobu/sentryLamp';
import type { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import type { Placement } from '../../prefabs/placement';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { beerCrate } from '../../prefabs/library/containers';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import { SurfaceKit, tiledBox, tileOf } from '../../prefabs/geom';
import type { Surface } from '../../../systems/noise';
import type { TextureId } from '../../../assets/ids.generated';
import { bendPath, ConnectorKit, pathCapsules, pathNearest, pathPointAt, pipeEnd, pipeRun, solidGround, sweepTube, type PathSamples } from '../../prefabs/connectors/kit';
import { FLOOR, REACH } from './reachLayout';
import { ENTRY as ARENA_ENTRY } from './arenaLayout';
import {
  CHAIN,
  CHANNEL,
  CHUTE,
  COVER,
  CULVERT,
  DECK,
  DIVIDER,
  DOOR,
  FORT_CORDS,
  FORT_FILLS,
  FORT_FLOWS,
  FORT_GRATE,
  FORT_LAMPS,
  FORT_SLIDES,
  FORT_SQUEEZES,
  JAMB,
  LANE_E,
  LANE_W,
  LEDGER,
  LEDGER_PIPE,
  LEDGER_ROOM,
  OUTFLOW_PIPE,
  PLANK,
  PLANK_T,
  POCKET,
  SHELF,
  STEP_CRATE,
  STEPS,
  WALKWAY,
  WATCH,
  watchTop,
  YARD,
} from './fortLayout';

const HALF_PI = Math.PI / 2;
/** P5-013: the fortress's base bake density (m) and its share of the bake's triangle budget (its own group). */
export const FORT_BAKE = { tess: 1.5, budget: 1_500 } as const;
const CRATE_TILE = 0.4;
const TILE_TEX: Partial<Record<PropMatId, TextureId>> = { brick: 'tex_sewer_brick_wet', wallbrick: 'tex_sewer_brick_wet', concrete: 'tex_concrete_wet', soot: 'tex_concrete_soot', oily: 'tex_concrete_oily', wood: 'tex_wood_old', rust: 'tex_metal_rust', cardboard: 'tex_cardboard', slime: 'tex_drain_slime' };
/** Light numbers (cd; the gem reads them). */
const LIGHTS = {
  grate: { color: 0xa8d2ff, cd: 3.6, dist: 3.6, angle: 0.55 },
  lamp: { color: 0xff9a44 },
} as const;
const SHAFT_COLOR = 0x7fd8d2;
const SHAFT: Omit<LightVolume, 'id' | 'from'> = { shape: 'box', dir: [0.02, -1, 0.05], length: 2.6, side: [1, 0, 0], color: SHAFT_COLOR, strength: 0.5, fade: [0.06, 0.1], noise: { scale: 2.2, scroll: [0.01, -0.05, 0.02], amount: 0.5 }, moteBand: [0.35, 0.95], motes: 0.3, moteGain: 0.45 };

/** The ledger pipe's centre line on the floor plane (mouth in the yard's north wall, north, the bend east, into the room). */
export const ledgerPipePath = (): PathSamples =>
  bendPath([LEDGER_PIPE.x, LEDGER_PIPE.z], Math.PI, [{ len: LEDGER_PIPE.north }, { turn: HALF_PI, radius: LEDGER_PIPE.bend }, { len: LEDGER_ROOM.x0 - (LEDGER_PIPE.x + LEDGER_PIPE.bend) }]);

/** The fortress's camp: the watch post's sentry and the two patrol pairs (spawned by a mission or `region('camp')`). */
export function fortCampSpawns(): RivalSpec[] {
  return [
    { id: 'fort_watch', kind: 'sentry', group: 'camp', at: [WATCH.x, watchTop(), WATCH.z - 0.05], yaw: WATCH.yaw, sentry: { sweep: WATCH.sweep, period: WATCH.period, aim: WATCH.aim, seed: WATCH.seed, floorY: DECK } },
    { id: 'fort_w_a', kind: 'grunt', group: 'camp', at: [...(LANE_W[0] as [number, number, number])], yaw: Math.PI, route: { points: LANE_W, start: 0.3 } },
    { id: 'fort_w_b', kind: 'grunt', group: 'camp', at: [...(LANE_W[0] as [number, number, number])], yaw: Math.PI, pair: { lead: 'fort_w_a' } },
    { id: 'fort_e_a', kind: 'grunt', group: 'camp', at: [...(LANE_E[0] as [number, number, number])], yaw: 0, route: { points: LANE_E, start: 2.2 } },
    { id: 'fort_e_b', kind: 'grunt', group: 'camp', at: [...(LANE_E[0] as [number, number, number])], yaw: 0, pair: { lead: 'fort_e_a' } },
  ];
}

export interface FortBuilt {
  kit: ConnectorKit;
  practicals: Practical[];
  volumes: LightVolume[];
  drips: DripEmitter[];
  cards: ReflectionCardSpec[];
  wetSpots: Array<{ x: number; z: number; rx: number; rz: number }>;
  flows: FlowSpec[];
  slides: SlidePath[];
  swingCords: SwingCord[];
  squeezeGaps: SqueezeGap[];
  campSpawns: RivalSpec[];
  props: PropSpec[];
  smalls: Placement[];
  /** Every drawable the fortress adds (never its lights): the region's draw cull hides them from the entrance chamber. */
  drawn: THREE.Object3D[];
  /** Drawables in the reach (the sento's outflow): hidden with the reach from the chamber, never with the fortress. */
  reachDrawn: THREE.Object3D[];
  /** The ledger pipe for the camera (`BuiltRegion.tubeAt`, `cameraGuide`). */
  tubeAt(f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null;
  cameraGuide(f: [number, number, number], facing: number): number | null;
  update(t: number, practicalsScale: number): void;
  dispose(): void;
}

/**
 * Builds the fortress, the ledger room, the current channel and the sento's outflow mouth under `root`, merged on its own
 * (a coarse bake density and its own bake budget group, so the chamber's and the reach's bakes keep their refinement).
 */
export async function buildFort(ctx: BuildContext, root: THREE.Group, propKit: PropKit, skyMat: THREE.Material, motion: LightMotionSet): Promise<FortBuilt> {
  const k = new ConnectorKit();
  const pb = k.pb;
  const colliders: ColliderDesc[] = k.colliders;
  const practicals: Practical[] = [];
  const drawn: THREE.Object3D[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const disposers: Array<() => void> = [];
  const surfaces = new SurfaceKit();
  const FOOT = REACH.foot;
  const T = YARD.wallT;
  const solid = (min: V3, max: V3, mat: PropMatId, color: number, o: { tag?: string; surface?: Surface; draw?: boolean; collide?: boolean } = {}): void => {
    k.solid(min, max, mat, color, { ...o, draw: false });
    if (o.draw === false) return;
    const w = max[0] - min[0];
    const h = max[1] - min[1];
    const d = max[2] - min[2];
    const tex = TILE_TEX[mat];
    pb.add(mat, color, tex ? tiledBox(w, h, d, tileOf(tex)) : new THREE.BoxGeometry(w, h, d), { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  };
  const wb = 0x968c80;

  // ---- The culvert up from the reach's north quay: the walkway (its foot, the ramp, the top landing), the divider, the chute.
  solid([WALKWAY.x0, FOOT, WALKWAY.rampZ1], [WALKWAY.x1, FLOOR, CULVERT.z1], 'brick', 0x8e867a, { tag: 'fort_walk_foot', surface: 'concrete' });
  {
    // The ramp: a tilted brick slab from the foot (0.14) up to the top landing (0.50), and the fill under it (no draw).
    const run = WALKWAY.rampZ1 - WALKWAY.rampZ0;
    const rise = DECK - FLOOR;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run);
    // Rising toward -z (north): a turn about +x by +ang lifts the box's -z end.
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang);
    const t = 0.06;
    const cx = (WALKWAY.x0 + WALKWAY.x1) / 2;
    const cz = (WALKWAY.rampZ0 + WALKWAY.rampZ1) / 2;
    const cy = (FLOOR + DECK) / 2 - (t / 2) / Math.cos(ang);
    colliders.push({ shape: 'box', pos: [cx, cy, cz], half: [(WALKWAY.x1 - WALKWAY.x0) / 2, t / 2, len / 2 + 0.01], rot: [q.x, q.y, q.z, q.w], tag: 'fort_ramp', surface: 'concrete' });
    const g = tiledBox(WALKWAY.x1 - WALKWAY.x0, t, len + 0.02, tileOf('tex_concrete_wet'));
    g.applyQuaternion(q);
    pb.add('concrete', 0x8a847a, g, { at: [cx, cy, cz] });
    k.solid([WALKWAY.x0, FOOT, WALKWAY.rampZ0], [WALKWAY.x1, FLOOR + 0.02, WALKWAY.rampZ1], 'concrete', 0, { draw: false, tag: 'fort_ramp_fill' });
    // Cleats across the ramp (old timber battens, grip for wet paws), proud by a centimetre.
    for (let i = 1; i < 6; i++) {
      const u = i / 6;
      pb.box('wood', 0x6a5644, [WALKWAY.x1 - WALKWAY.x0 - 0.1, 0.008, 0.02], { at: [cx, FLOOR + rise * u + 0.004, WALKWAY.rampZ1 - run * u], rot: [ang, 0, 0] });
    }
  }
  solid([WALKWAY.x0, FOOT, CULVERT.z0], [WALKWAY.x1, DECK, WALKWAY.rampZ0], 'brick', 0x8e867a, { tag: 'fort_walk_top', surface: 'concrete' });
  // The divider between the walkway and the chute, the culvert's walls and its low ceiling.
  solid([DIVIDER.x0, FOOT, CULVERT.z0], [DIVIDER.x1, CULVERT.top, CULVERT.z1], 'wallbrick', 0x8a8276, { tag: 'fort_divider', surface: 'concrete' });
  solid([CULVERT.x0 - T, FOOT, CULVERT.z0 - 0.02], [CULVERT.x0, CULVERT.top + 0.3, CULVERT.z1 - 0.3], 'wallbrick', wb, { tag: 'fort_culvert_w', surface: 'concrete' });
  solid([CULVERT.x0 - T, CULVERT.top, CULVERT.z0], [CULVERT.x1 + T, CULVERT.top + 0.3, CULVERT.z1 - 0.3], 'soot', 0x6a6864, { tag: 'fort_culvert_roof' });
  // The chute: its floor a tilted slab from the lip down to the old floor, the run out flat to the quay.
  {
    const run = CHUTE.z1 - CHUTE.z0;
    const rise = CHUTE.top - FLOOR;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang);
    const t = 0.06;
    const cx = (CHUTE.x0 + CHUTE.x1) / 2;
    const cz = (CHUTE.z0 + CHUTE.z1) / 2;
    const cy = (FLOOR + CHUTE.top) / 2 - (t / 2) / Math.cos(ang);
    colliders.push({ shape: 'box', pos: [cx, cy, cz], half: [(CHUTE.x1 - CHUTE.x0) / 2, t / 2, len / 2 + 0.01], rot: [q.x, q.y, q.z, q.w], tag: 'fort_chute', surface: 'water' });
    const g = tiledBox(CHUTE.x1 - CHUTE.x0, t, len + 0.02, tileOf('tex_concrete_oily'));
    g.applyQuaternion(q);
    pb.add('oily', 0x7e7a72, g, { at: [cx, cy, cz] });
    k.solid([CHUTE.x0, FOOT, CHUTE.z0], [CHUTE.x1, FLOOR, CHUTE.z1], 'concrete', 0, { draw: false, tag: 'fort_chute_fill' });
    // The water sheeting down it: a dark wet film over the slab and the run out, a foam line at its foot.
    const film = new THREE.PlaneGeometry(CHUTE.x1 - CHUTE.x0 - 0.06, len);
    film.rotateX(-HALF_PI);
    film.applyQuaternion(q);
    pb.add('dust', 0x0e1618, film, { at: [cx, cy + (t / 2) / Math.cos(ang) + 0.003, cz] });
    solid([CHUTE.x0, FOOT, CHUTE.z1], [CHUTE.x1, FLOOR, CULVERT.z1], 'brick', 0x8a8276, { tag: 'fort_chute_out', surface: 'water' });
    const out = new THREE.PlaneGeometry(CHUTE.x1 - CHUTE.x0 - 0.08, CULVERT.z1 - CHUTE.z1 + 0.6);
    out.rotateX(-HALF_PI);
    pb.add('dust', 0x10181a, out, { at: [cx, FLOOR + 0.0015, (CHUTE.z1 + CULVERT.z1 + 0.6) / 2] });
    for (let i = 0; i < 5; i++) pb.box('glass', 0xa8c0c4, [0.04 + 0.02 * (i % 2), 0.002, 0.012], { at: [CHUTE.x0 + 0.12 + i * 0.12, FLOOR + 0.002, CHUTE.z1 + 0.04 + 0.02 * (i % 3)], rot: [0, 0.2 * (i - 2), 0] });
  }

  // ---- The scrap door across the walkway's top landing: corrugated tin and a pallet wired to an angle iron frame; the junk
  // jamb beside it (the squeeze runs through it, low by the wall).
  solid([DOOR.x0, DECK, DOOR.z0], [DOOR.x1, DOOR.top, DOOR.z1], 'rust', 0, { tag: 'fort_door', surface: 'metal', draw: false });
  {
    const zc = (DOOR.z0 + DOOR.z1) / 2;
    const w = DOOR.x1 - DOOR.x0;
    const h = DOOR.top - DECK - 0.02;
    // Corrugated tin: ridges as thin vertical boxes over a flat sheet.
    pb.box('rust', 0x7a6050, [w - 0.04, h * 0.62, 0.008], { at: [(DOOR.x0 + DOOR.x1) / 2, DECK + h * 0.31 + 0.01, zc + 0.03], rot: [0.02, 0, 0.01] });
    for (let x = DOOR.x0 + 0.04; x < DOOR.x1 - 0.03; x += 0.035) pb.box('rust', 0x86685a, [0.012, h * 0.62, 0.012], { at: [x, DECK + h * 0.31 + 0.01, zc + 0.036] });
    // The pallet over the top part, its slats.
    for (let i = 0; i < 4; i++) pb.box('wood', [0x7a6450, 0x6a5644, 0x806a54][i % 3] as number, [w - 0.02, 0.07, 0.02], { at: [(DOOR.x0 + DOOR.x1) / 2, DECK + h * 0.66 + i * 0.075, zc + 0.02], rot: [0, 0, 0.02 * (i - 1.5)] });
    for (const x of [DOOR.x0 + 0.06, (DOOR.x0 + DOOR.x1) / 2, DOOR.x1 - 0.06]) pb.box('wood', 0x5a4838, [0.06, h * 0.36, 0.03], { at: [x, DECK + h * 0.8, zc - 0.005] });
    // The angle iron frame and its wire lashings; an olive rag on the latch (the Dobu-kai colour).
    pb.box('steel', 0x5a5e62, [0.025, h, 0.025], { at: [DOOR.x0 + 0.012, DECK + h / 2, zc] });
    pb.box('steel', 0x5a5e62, [0.025, h, 0.025], { at: [DOOR.x1 - 0.012, DECK + h / 2, zc] });
    for (const y of [0.18, 0.48, 0.74]) pb.torus('steel', 0x8a8c90, 0.02, 0.0018, { at: [DOOR.x1 - 0.03, DECK + y, zc + 0.03], rot: [0, HALF_PI, 0] }, 4, 12);
    pb.box('cloth', 0x5b5a2e, [0.06, 0.12, 0.004], { at: [DOOR.x1 - 0.08, DECK + 0.42, zc + 0.05], rot: [0.05, 0.1, 0.12] });
    // The jamb: bricks, a dented can and a tyre packed between the door and the wall, tight to the culvert's roof.
    solid([JAMB.x0, DECK, JAMB.z0], [JAMB.x1, CULVERT.top, JAMB.z1], 'brick', 0, { tag: 'fort_jamb', surface: 'concrete', draw: false });
    const jx = (JAMB.x0 + JAMB.x1) / 2;
    const jz = (JAMB.z0 + JAMB.z1) / 2;
    // The squeeze's hole low in it: a dark mouth on both faces (never a black cap: a shaded recess).
    for (let i = 0; i < 6; i++) pb.box('clay', [0x8e8476, 0x9a8f80, 0x7e766a][i % 3] as number, [0.19, 0.06, 0.17], { at: [jx, DECK + 0.13 + i * 0.075, jz], rot: [0, 0.08 * ((i % 3) - 1), 0.03 * (i % 2)] });
    pb.cyl('plastic', 0x2a2a2a, 0.095, 0.095, 0.06, { at: [jx, DECK + 0.62, jz], rot: [HALF_PI, 0, 0] }, 18);
    pb.box('clay', 0x8a7e70, [0.19, 0.3, 0.17], { at: [jx, DECK + 0.85, jz] });
    pb.box('clay', 0x847868, [0.19, 0.25, 0.17], { at: [jx, DECK + 1.1, jz] });
    for (const z of [JAMB.z0 - 0.002, JAMB.z1 + 0.002]) {
      pb.box('soot', 0x161a1a, [0.13, 0.095, 0.004], { at: [-0.55, DECK + 0.05, z] });
      pb.box('clay', 0x7a7064, [0.17, 0.02, 0.02], { at: [-0.55, DECK + 0.1, z] });
    }
  }

  // ---- The yard: walls, the vault, the plank deck over the old floor (solid under it but for the pocket), the channel.
  const tw = 0.9;
  solid([YARD.x0 - T, FOOT, YARD.z1], [CULVERT.x0 - T, YARD.top, YARD.z1 + tw], 'wallbrick', wb, { tag: 'fort_wall_s', surface: 'concrete' });
  solid([CULVERT.x0 - T, CULVERT.top + 0.3, YARD.z1], [CULVERT.x1 + T, YARD.top, YARD.z1 + 0.3], 'wallbrick', wb, { tag: 'fort_wall_s' });
  // P5-026: the west wall has the doorway into the tunnel to Gonzo's arena (arena.ts builds the tunnel's floor and sides).
  solid([YARD.x0 - T, FOOT, LEDGER_ROOM.z0 - T], [YARD.x0, YARD.top, ARENA_ENTRY.z0], 'wallbrick', wb, { tag: 'fort_wall_w', surface: 'concrete' });
  solid([YARD.x0 - T, FOOT, ARENA_ENTRY.z1], [YARD.x0, YARD.top, YARD.z1 + tw], 'wallbrick', wb, { tag: 'fort_wall_w', surface: 'concrete' });
  solid([YARD.x0 - T, ARENA_ENTRY.top, ARENA_ENTRY.z0], [YARD.x0, YARD.top, ARENA_ENTRY.z1], 'wallbrick', wb, { tag: 'fort_wall_w' });
  // Its lintel (an old rail) and an olive rag on a nail: the gang's door to the boss.
  pb.box('rust', 0x5a4a40, [0.05, 0.06, ARENA_ENTRY.z1 - ARENA_ENTRY.z0 + 0.3], { at: [YARD.x0 + 0.02, ARENA_ENTRY.top - 0.03, (ARENA_ENTRY.z0 + ARENA_ENTRY.z1) / 2] });
  pb.box('cloth', 0x3e3d22, [0.004, 0.1, 0.05], { at: [YARD.x0 + 0.004, ARENA_ENTRY.top - 0.12, ARENA_ENTRY.z0 - 0.06], rot: [0.06, 0, -0.05] });
  solid([YARD.x1, FOOT, LEDGER_ROOM.z0 - T], [YARD.x1 + T, YARD.top, CULVERT.z1 - 0.3], 'wallbrick', wb, { tag: 'fort_wall_e', surface: 'concrete' });
  // The north wall: west of the pipe's mouth, over it, east of it to the room, the room's south wall, over the channel's arch.
  const PM = { x0: LEDGER_PIPE.x - LEDGER_PIPE.r - 0.03, x1: LEDGER_PIPE.x + LEDGER_PIPE.r + 0.03, top: DECK + LEDGER_PIPE.cy + LEDGER_PIPE.r + 0.03 };
  const NZ = { z0: LEDGER_ROOM.z1, z1: YARD.z0 };
  {
    // Mortar round the pipe's mouth closing the wall's square cut on the yard's face (a face with a round hole).
    const hw = (PM.x1 - PM.x0) / 2;
    const cyw = DECK + LEDGER_PIPE.cy;
    const patch = new THREE.Shape([new THREE.Vector2(-hw, DECK - cyw), new THREE.Vector2(hw, DECK - cyw), new THREE.Vector2(hw, PM.top - cyw), new THREE.Vector2(-hw, PM.top - cyw)]);
    const hole = new THREE.Path();
    hole.absarc(0, 0, LEDGER_PIPE.r + 0.012, 0, Math.PI * 2, true);
    patch.holes.push(hole);
    pb.add('concrete', 0x7a7266, new THREE.ShapeGeometry(patch, 16), { at: [LEDGER_PIPE.x, cyw, YARD.z0 + 0.002] });
  }
  solid([YARD.x0, FOOT, NZ.z0], [PM.x0, YARD.top, NZ.z1], 'wallbrick', wb, { tag: 'fort_wall_n', surface: 'concrete' });
  solid([PM.x0, PM.top, NZ.z0], [PM.x1, YARD.top, NZ.z1], 'wallbrick', wb, { tag: 'fort_wall_n' });
  solid([PM.x1, FOOT, NZ.z0], [CHANNEL.x0, YARD.top, NZ.z1], 'wallbrick', wb, { tag: 'fort_wall_n', surface: 'concrete' });
  const ARCH = 0.78;
  solid([CHANNEL.x0, ARCH, NZ.z0], [CHANNEL.x1, YARD.top, NZ.z1], 'wallbrick', wb, { tag: 'fort_wall_n' });
  pb.box('clay', 0x7e7266, [CHANNEL.x1 - CHANNEL.x0 + 0.04, 0.05, NZ.z1 - NZ.z0 + 0.03], { at: [(CHANNEL.x0 + CHANNEL.x1) / 2, ARCH + 0.025, (NZ.z0 + NZ.z1) / 2] });
  // The vault and its grate.
  {
    const g = FORT_GRATE;
    const hole = [g.x - g.w / 2, g.z - g.d / 2, g.x + g.w / 2, g.z + g.d / 2] as const;
    const xa = YARD.x0 - T;
    const xb = YARD.x1 + T;
    const za = NZ.z0;
    const zb = YARD.z1 + 0.3;
    const zs = [...new Set([za, zb, hole[1], hole[3]])].sort((a, b) => a - b);
    for (let i = 0; i + 1 < zs.length; i++) {
      const z0 = zs[i] as number;
      const z1 = zs[i + 1] as number;
      const inHole = (z0 + z1) / 2 > hole[1] && (z0 + z1) / 2 < hole[3];
      if (!inHole) solid([xa, YARD.top, z0], [xb, YARD.top + YARD.slab, z1], 'soot', 0x8a8682, { tag: 'fort_slab' });
      else {
        solid([xa, YARD.top, z0], [hole[0], YARD.top + YARD.slab, z1], 'soot', 0x8a8682, { tag: 'fort_slab' });
        solid([hole[2], YARD.top, z0], [xb, YARD.top + YARD.slab, z1], 'soot', 0x8a8682, { tag: 'fort_slab' });
      }
    }
    // Arch ribs across the vault, the pipe the chain hangs from.
    for (const z of [-17.3, -19.3]) pb.box('wallbrick', 0x8a8276, [YARD.x1 - YARD.x0, 0.16, 0.22], { at: [(YARD.x0 + YARD.x1) / 2, YARD.top - 0.08, z] });
    pb.cyl('steel', 0x7a7e80, 0.035, 0.035, YARD.x1 - YARD.x0, { at: [(YARD.x0 + YARD.x1) / 2, CHAIN.pivot[1] + 0.04, CHAIN.pivot[2]], rot: [0, 0, HALF_PI] }, 12);
    for (const x of [YARD.x0 + 0.6, -0.5]) pb.cyl('steel', 0x6a6e72, 0.004, 0.004, YARD.top - CHAIN.pivot[1] - 0.04, { at: [x, (YARD.top + CHAIN.pivot[1] + 0.04) / 2, CHAIN.pivot[2]] }, 6);
    pb.torus('steel', 0x8a8c90, 0.02, 0.004, { at: [CHAIN.pivot[0], CHAIN.pivot[1] + 0.02, CHAIN.pivot[2]], rot: [0, HALF_PI, 0] }, 6, 14);
  }
  // The deck: one collider box per strip over the old floor (the middle strip's cardboard mats are quiet), but the pocket
  // under the planks (route C) which keeps the old floor and the planks over it.
  {
    const strips: Array<[number, number, Surface]> = [
      [YARD.x0, -2.3, 'wood'],
      [-2.3, -1.1, 'cardboard'],
      [-1.1, CHANNEL.x0, 'wood'],
    ];
    for (const [xa, xb, surface] of strips) {
      const holes = xa < POCKET.x1 && xb > POCKET.x0 ? [[POCKET.x0, POCKET.z0, POCKET.x1, POCKET.z1] as const] : [];
      const zs = [...new Set([YARD.z0, YARD.z1, ...holes.flatMap((h) => [h[1], h[3]])])].sort((a, b) => a - b);
      for (let i = 0; i + 1 < zs.length; i++) {
        const z0 = zs[i] as number;
        const z1 = zs[i + 1] as number;
        const zm = (z0 + z1) / 2;
        const h = holes.find((q) => zm > q[1] && zm < q[3]);
        const cuts = h ? [[xa, h[0]], [h[2], xb]] : [[xa, xb]];
        for (const [a, b] of cuts) if ((b as number) - (a as number) > 0.005) k.solid([a as number, FOOT, z0], [b as number, DECK, z1], 'wood', 0, { draw: false, tag: 'fort_deck', surface });
        // Over the pocket: the planks and the joists under them (a 10 cm thick lid: the camera never rises through it).
        if (h) k.solid([Math.max(xa, h[0]), POCKET.lid, z0], [Math.min(xb, h[2]), DECK, z1], 'wood', 0, { draw: false, tag: 'fort_deck', surface });
      }
    }
    // The pocket: the old brick floor, its walls (the fill's faces) and a crack of light between two planks over it.
    const PF = POCKET.floor;
    solid([POCKET.x0, FOOT, POCKET.z0], [POCKET.x1, PF, POCKET.z1], 'brick', 0x7a7266, { tag: 'fort_pocket', surface: 'concrete' });
    // Its walls: the old floor's brick cut through (a course of the drain's floor) and the packed silt under the deck.
    for (const [a, b, c, d] of [[POCKET.x0 - 0.01, POCKET.x0, POCKET.z0, POCKET.z1], [POCKET.x1, POCKET.x1 + 0.01, POCKET.z0, POCKET.z1]] as const) pb.box('brick', 0x8a8072, [b - a, POCKET.lid - PF, d - c], { at: [(a + b) / 2, (POCKET.lid + PF) / 2, (c + d) / 2] });
    for (const [c, d] of [[POCKET.z0 - 0.01, POCKET.z0], [POCKET.z1, POCKET.z1 + 0.01]] as const) pb.box('brick', 0x8a8072, [POCKET.x1 - POCKET.x0, POCKET.lid - PF, d - c], { at: [(POCKET.x0 + POCKET.x1) / 2, (POCKET.lid + PF) / 2, (c + d) / 2] });
    pb.box('wood', 0x4a3c30, [POCKET.x1 - POCKET.x0 + 0.02, 0.01, POCKET.z1 - POCKET.z0 + 0.02], { at: [(POCKET.x0 + POCKET.x1) / 2, POCKET.lid - 0.005, (POCKET.z0 + POCKET.z1) / 2] });
    // Joists across under the planks.
    for (let z = POCKET.z1 - 0.15; z > POCKET.z0 + 0.1; z -= 0.4) pb.box('wood', 0x5a4838, [POCKET.x1 - POCKET.x0, 0.04, 0.05], { at: [(POCKET.x0 + POCKET.x1) / 2, POCKET.lid - 0.02, z] });
    // Silt and a cap in the pocket.
    pb.box('dust', 0x3a3428, [0.3, 0.002, 0.6], { at: [(POCKET.x0 + POCKET.x1) / 2, PF + 0.001, (POCKET.z0 + POCKET.z1) / 2] });
    // Planks across the yard (east-west), a centimetre gap between, the dark under them showing in the gaps.
    pb.box('soot', 0x161614, [CHANNEL.x0 - YARD.x0, 0.01, YARD.z1 - YARD.z0], { at: [(YARD.x0 + CHANNEL.x0) / 2, DECK - PLANK_T - 0.005, (YARD.z0 + YARD.z1) / 2] });
    const plankW = 0.125;
    let i = 0;
    for (let z = YARD.z1 - 0.005; z - plankW > YARD.z0 - 0.02; z -= plankW + 0.008, i++) {
      const zc = z - plankW / 2;
      // Each run broken into two or three boards of a few lengths.
      const cuts = [YARD.x0, YARD.x0 + 1.1 + 0.6 * (((i * 37) % 7) / 7), -0.9 + 0.5 * (((i * 13) % 5) / 5), CHANNEL.x0];
      for (let j = 0; j + 1 < cuts.length; j++) {
        const a = (cuts[j] as number) + (j ? 0.004 : 0);
        const b = (cuts[j + 1] as number) - 0.004;
        if (b - a < 0.05) continue;
        const tint = [0x8a7058, 0x7a6450, 0x94785e, 0x6e5a48][(i * 3 + j) % 4] as number;
        pb.add('wood', tint, tiledBox(b - a, PLANK_T, Math.min(plankW, zc - YARD.z0 + plankW / 2), tileOf('tex_wood_old')), { at: [(a + b) / 2, DECK - PLANK_T / 2, Math.max(zc, YARD.z0 + plankW / 2)], rot: [0, 0, 0.004 * ((i % 3) - 1)] });
      }
    }
    // The deck's edge along the channel: a facing board, the bank a little proud of the water.
    pb.add('wood', 0x5a4838, tiledBox(0.03, DECK - CHANNEL.surface + 0.04, YARD.z1 - YARD.z0, tileOf('tex_wood_old')), { at: [CHANNEL.x0 - 0.015, (DECK + CHANNEL.surface - 0.04) / 2, (YARD.z0 + YARD.z1) / 2] });
    // Cardboard mats down the middle strip (quiet underfoot), overlapping a little.
    for (let z = YARD.z1 - 0.05, n = 0; z > YARD.z0 + 0.2; n++) {
      const len = 0.5 + 0.2 * (((n * 37) % 7) / 7);
      pb.box('cardboard', [0xb89a74, 0xa88a66, 0xc0a47e][n % 3] as number, [1.12 - 0.04 * (n % 2), 0.004, len], { at: [-1.7 + 0.02 * ((n % 3) - 1), DECK + 0.002, z - len / 2], rot: [0, 0.03 * ((n % 3) - 1), 0] });
      z -= len - 0.04;
    }
  }
  // The channel: its hidden bed, the lip's bed, the black water, a slime line on the bank faces.
  k.solid([CHANNEL.x0, FOOT, CHANNEL.z0], [CHANNEL.x1, CHANNEL.bed, CHANNEL.lipZ0], 'concrete', 0, { draw: false, tag: 'fort_channel_bed', surface: 'water' });
  solid([CHANNEL.x0, FOOT, CHANNEL.lipZ0], [CHANNEL.x1, CHANNEL.lipBed, CULVERT.z0], 'brick', 0x6a645a, { tag: 'fort_lip', surface: 'water' });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0a1416, roughness: 0.1, metalness: 0.25, emissive: 0x041012, emissiveIntensity: 0.4 });
  matsOwn.push(waterMat);
  {
    const g = new THREE.PlaneGeometry(CHANNEL.x1 - CHANNEL.x0 + 0.02, CULVERT.z0 - CHANNEL.z0 + 0.02);
    g.rotateX(-HALF_PI);
    g.translate((CHANNEL.x0 + CHANNEL.x1) / 2, CHANNEL.surface, (CHANNEL.z0 + CULVERT.z0) / 2);
    geosOwn.push(g);
    const water = new THREE.Mesh(g, waterMat);
    water.name = 'drains_fort_water';
    water.receiveShadow = true;
    drawn.push(water);
    root.add(water);
    const slime = new THREE.PlaneGeometry(CULVERT.z0 - CHANNEL.z0, 0.07);
    pb.add('slime', 0x4e5a44, slime, { at: [CHANNEL.x0 + 0.002, CHANNEL.surface + 0.02, (CHANNEL.z0 + CULVERT.z0) / 2], rot: [0, HALF_PI, 0] });
    pb.add('slime', 0x4e5a44, slime.clone(), { at: [CHANNEL.x1 - 0.002, CHANNEL.surface + 0.02, (CHANNEL.z0 + CULVERT.z0) / 2], rot: [0, -HALF_PI, 0] });
  }

  await ctx.slice?.();

  // ---- The ledger room: the old pipe junction (riveted iron walls, an iron plate floor), the inflow over the channel's head,
  // Gonzo's crate desk with the lighter, the ledger by it, the gang's bottle cap hoard.
  {
    const R = LEDGER_ROOM;
    solid([R.x0, FOOT, R.z0], [CHANNEL.x0, DECK, R.z1], 'rust', 0x6a5a4c, { tag: 'fort_room_floor', surface: 'metal' });
    // Floor plates' seams and rivets.
    for (let x = R.x0 + 0.38; x < CHANNEL.x0 - 0.1; x += 0.38) pb.box('steel', 0x4a4440, [0.008, 0.003, R.z1 - R.z0 - 0.02], { at: [x, DECK + 0.0015, (R.z0 + R.z1) / 2] });
    solid([R.x0 - T, FOOT, R.z0 - T], [R.x1 + T, R.top + 0.3, R.z0], 'rust', 0x7a6050, { tag: 'fort_room_n', surface: 'metal' });
    // The west wall, holed for the pipe's end.
    const pz = ledgerPipePath()[ledgerPipePath().length - 1]?.p[1] ?? -20.75;
    const hr = LEDGER_PIPE.r + 0.03;
    solid([R.x0 - T, FOOT, R.z0], [R.x0, R.top, pz - hr], 'rust', 0x7a6050, { tag: 'fort_room_w', surface: 'metal' });
    solid([R.x0 - T, FOOT, pz + hr], [R.x0, R.top, R.z1], 'rust', 0x7a6050, { tag: 'fort_room_w', surface: 'metal' });
    solid([R.x0 - T, DECK + LEDGER_PIPE.cy + hr, pz - hr], [R.x0, R.top, pz + hr], 'rust', 0x7a6050, { tag: 'fort_room_w' });
    solid([R.x0 - T, FOOT, pz - hr], [R.x0, DECK, pz + hr], 'rust', 0x7a6050, { tag: 'fort_room_w' });
    solid([R.x0 - T, R.top, R.z0 - T], [R.x1 + T, R.top + 0.3, R.z1], 'rust', 0x5a4a40, { tag: 'fort_room_roof' });
    // Rivet rows round the walls.
    for (let x = R.x0 + 0.1; x < R.x1 - 0.05; x += 0.09) for (const y of [DECK + 0.32, DECK + 0.72]) pb.sphere('steel', 0x5a4a40, 0.006, { at: [x, y, R.z0 + 0.003] }, 5);
    // The inflow: a big pipe mouth in the north wall over the channel's head pouring in.
    pb.cyl('rust', 0x6a4a3a, 0.16, 0.16, 0.06, { at: [(CHANNEL.x0 + CHANNEL.x1) / 2, CHANNEL.surface + 0.3, R.z0 + 0.03], rot: [HALF_PI, 0, 0] }, 18);
    pb.cyl('soot', 0x1a1e20, 0.13, 0.13, 0.02, { at: [(CHANNEL.x0 + CHANNEL.x1) / 2, CHANNEL.surface + 0.3, R.z0 + 0.065], rot: [HALF_PI, 0, 0] }, 18);
    // A vertical trunk pipe in the north west corner with a valve wheel; a junction box on the wall.
    pb.cyl('rust', 0x7a5a48, 0.1, 0.1, R.top - DECK, { at: [R.x0 + 0.16, (R.top + DECK) / 2, R.z0 + 0.16] }, 16);
    colliders.push({ shape: 'cylinder', pos: [R.x0 + 0.16, (R.top + DECK) / 2, R.z0 + 0.16], halfHeight: (R.top - DECK) / 2, radius: 0.1, tag: 'fort_room_trunk', surface: 'metal' });
    pb.torus('enamel', 0xa0382a, 0.07, 0.008, { at: [R.x0 + 0.16, DECK + 0.62, R.z0 + 0.28], rot: [0, 0, 0] }, 6, 20);
    for (let i = 0; i < 4; i++) pb.box('enamel', 0xa0382a, [0.006, 0.13, 0.006], { at: [R.x0 + 0.16, DECK + 0.62, R.z0 + 0.28], rot: [0, 0, (i * Math.PI) / 4] });
    pb.box('rust', 0x6a5a4a, [0.3, 0.22, 0.08], { at: [-0.05, DECK + 0.7, R.z0 + 0.04] });
    // The desk: an upturned wooden crate, the lighter in a tin lid on it, a pencil stub and a cap ledger tally.
    solid([0.1, DECK, -21.53], [0.5, DECK + 0.25, -21.23], 'wood', 0x9a8068, { tag: 'fort_desk', surface: 'wood' });
    pb.box('wood', 0x8a7058, [0.42, 0.012, 0.32], { at: [0.3, DECK + 0.256, -21.38], rot: [0, 0.04, 0] });
    pb.box('cloth', 0x5b5a2e, [0.2, 0.004, 0.14], { at: [0.22, DECK + 0.264, -21.36], rot: [0, -0.2, 0] });
    // A rag bedroll by the west wall, a stack of bottle caps (the gang's money).
    pb.cyl('cloth', 0x5b5a2e, 0.04, 0.04, 0.3, { at: [-0.4, DECK + 0.04, -20.42], rot: [0, 0, HALF_PI] }, 10);
    colliders.push({ shape: 'box', pos: [-0.4, DECK + 0.04, -20.42], half: [0.15, 0.04, 0.04], tag: 'fort_bedroll', surface: 'cloth' });
    for (let i = 0; i < 9; i++) pb.cyl('metal', [0xc04030, 0xd8c040, 0x4a8a4a, 0x3a6ac0][i % 4] as number, 0.0145, 0.0145, 0.004, { at: [0.42 + 0.002 * (i % 2), DECK + 0.002 + i * 0.0045, -20.5], rot: [0, i * 0.7, 0] }, 12);
    for (let i = 0; i < 7; i++) pb.cyl('metal', [0xd8c040, 0xc04030, 0x3a6ac0][i % 3] as number, 0.0145, 0.0145, 0.004, { at: [0.36, DECK + 0.002 + i * 0.0045, -20.54], rot: [0, i * 0.5, 0] }, 12);
  }

  // ---- The ledger pipe (A and B): a big old drain pipe from the yard's north wall round a bend into the room, in its own kit
  // at local floor 0 (`pipeRun`), lifted to the deck; the ground round it is solid (the camera never finds space outside it).
  const path = ledgerPipePath();
  const pk = new ConnectorKit();
  pipeRun(pk, { path: path.map((q) => ({ ...q })), r: LEDGER_PIPE.r, cy: LEDGER_PIPE.cy, seed: 13, ceiling: LEDGER_PIPE.ceiling, halfWidth: LEDGER_PIPE.halfW, glow: [{ end: 'start', color: 0x5f8aa0, peak: 0.12, reach: 0.5 }, { end: 'end', color: 0xc07038, peak: 0.16, reach: 0.6 }], color: 0x8e9a96, bedColor: 0x6e6a60, tag: 'fort_pipe' });
  const p0 = path[0] as { p: [number, number]; yaw: number };
  const pN = path[path.length - 1] as { p: [number, number]; yaw: number };
  pipeEnd(pk, { at: [p0.p[0], p0.p[1] + 0.01], yaw: 0, r: LEDGER_PIPE.r, cy: LEDGER_PIPE.cy, seed: 15 });
  pipeEnd(pk, { at: [pN.p[0] - 0.01, pN.p[1]], yaw: HALF_PI, r: LEDGER_PIPE.r, cy: LEDGER_PIPE.cy, seed: 17 });
  solidGround(pk, {
    min: [YARD.x0 + 0.6, FLOOR - DECK, LEDGER_ROOM.z0 - 0.05],
    max: [LEDGER_ROOM.x0, 1.0, NZ.z0],
    cell: 0.1,
    margin: 0.02,
    open: pathCapsules(path, LEDGER_PIPE.cy, LEDGER_PIPE.r + 0.01),
    tag: 'fort_pipe_ground',
  });
  // Lifted to the deck; the pipe's bed is silt over the iron (quiet underfoot, like the culvert's concrete: pipeRun says metal).
  for (const c of pk.colliders) {
    if ('pos' in c) c.pos = [c.pos[0], c.pos[1] + DECK, c.pos[2]];
    if (c.tag === 'fort_pipe') c.surface = 'concrete';
  }
  colliders.push(...pk.colliders);
  const pipeGeos = pk.pb.build();

  // ---- Route B: the crate steps and the plank by the south wall, the landing shelf along the north wall (its brackets).
  const props: Placement[] = [];
  const crateGeos = new Map<number, THREE.BufferGeometry[]>();
  const crate = (x: number, y: number, z: number, tint: number, rot = 0): void => {
    const g = tiledBox(STEP_CRATE.w, STEP_CRATE.h - 0.004, STEP_CRATE.d, CRATE_TILE);
    g.rotateY(rot);
    g.translate(x, y + (STEP_CRATE.h - 0.004) / 2, z);
    const list = crateGeos.get(tint) ?? [];
    list.push(g);
    crateGeos.set(tint, list);
  };
  // P7-329: tex_plastic_crate is a red map (mean 118, 49, 38), so a tint only scales its channels: these lift green and blue
  // over red to mute it to a rust ochre (about 94, 48, 34), a dull brick red (78, 43, 40) and a dark mauve grey (47, 34, 38). The
  // old 0xd8b060, 0xc05040 and 0x6a90b8 came out near pure orange, pure red and purple.
  const CRATE_OCHRE = 0xcefbea, CRATE_RED = 0xa9dfff, CRATE_GREY = 0x6fc0ff;
  const tints = [CRATE_OCHRE, CRATE_RED, CRATE_GREY];
  STEPS.forEach((s, si) => {
    for (let i = 0; i < s.crates; i++) crate(s.x, DECK + i * STEP_CRATE.h, s.z, tints[(si + i) % 3] as number, (i % 2 ? 0.02 : -0.015));
    colliders.push({ shape: 'box', pos: [s.x, DECK + (s.crates * STEP_CRATE.h) / 2, s.z], half: [STEP_CRATE.w / 2, (s.crates * STEP_CRATE.h) / 2, STEP_CRATE.d / 2], tag: 'fort_step', surface: 'wood' });
  });
  // The plank's three crates under it (against the wall), the plank on top running north.
  for (let i = 0; i < 3; i++) crate((PLANK.x0 + PLANK.x1) / 2 - 0.12, DECK + i * STEP_CRATE.h, YARD.z1 - STEP_CRATE.d / 2 - 0.01, tints[(i + 1) % 3] as number);
  colliders.push({ shape: 'box', pos: [(PLANK.x0 + PLANK.x1) / 2 - 0.12, DECK + 1.5 * STEP_CRATE.h, YARD.z1 - STEP_CRATE.d / 2 - 0.01], half: [STEP_CRATE.w / 2, 1.5 * STEP_CRATE.h, STEP_CRATE.d / 2], tag: 'fort_plank_crates', surface: 'wood' });
  solid([PLANK.x0, PLANK.top - 0.03, PLANK.z1], [PLANK.x1, PLANK.top, YARD.z1], 'wood', 0x7a6450, { tag: 'fort_plank', surface: 'wood' });
  // The landing shelf: a slab of old boards on iron brackets, the camp's cardboard on it (quiet).
  solid([SHELF.x0, SHELF.top - SHELF.t, SHELF.z0], [SHELF.x1, SHELF.top, SHELF.z1], 'wood', 0x6e5a48, { tag: 'fort_shelf', surface: 'cardboard' });
  pb.box('cardboard', 0xb09070, [SHELF.x1 - SHELF.x0 - 0.06, 0.004, SHELF.z1 - SHELF.z0 - 0.04], { at: [(SHELF.x0 + SHELF.x1) / 2, SHELF.top + 0.002, (SHELF.z0 + SHELF.z1) / 2] });
  for (const x of [SHELF.x0 + 0.1, -2.35, -1.05]) {
    pb.box('steel', 0x4e5256, [0.02, 0.02, SHELF.z1 - SHELF.z0 - 0.02], { at: [x, SHELF.top - SHELF.t - 0.01, (SHELF.z0 + SHELF.z1) / 2] });
    pb.box('steel', 0x4e5256, [0.02, 0.24, 0.02], { at: [x, SHELF.top - SHELF.t - 0.13, SHELF.z0 + 0.012] });
  }

  // ---- Cover in the middle strip: crate stacks and bottle stacks (beer bottles standing on a crate).
  for (const c of COVER) {
    if (c.kind === 'crates') {
      crate(c.x, DECK, c.z, CRATE_RED, 0.03);
      crate(c.x + 0.01, DECK + STEP_CRATE.h, c.z - 0.01, CRATE_OCHRE, -0.05);
      colliders.push({ shape: 'box', pos: [c.x, DECK + STEP_CRATE.h, c.z], half: [STEP_CRATE.w / 2, STEP_CRATE.h, STEP_CRATE.d / 2], tag: 'fort_cover', surface: 'wood' });
    } else {
      crate(c.x, DECK, c.z, CRATE_GREY, -0.02);
      for (let i = 0; i < 6; i++) props.push({ id: 'bottle_beer', pos: [c.x - 0.12 + (i % 3) * 0.12, DECK + STEP_CRATE.h, c.z - 0.06 + Math.floor(i / 3) * 0.12], yaw: i * 0.9 });
      colliders.push({ shape: 'box', pos: [c.x, DECK + 0.25, c.z], half: [STEP_CRATE.w / 2, 0.25, STEP_CRATE.d / 2], tag: 'fort_cover', surface: 'wood' });
    }
  }
  // ---- The watch post (P7-300): three moulded beer crates stacked by the channel (`beerCrate`, their own builder from the
  // deck up, not baked, like the textured crates), a deck of four old boards nailed to two battens that rest on the top
  // crate's rim, cords lashing the battens down to the crate's middle rail, a rag on a stick lashed to a cleat at the corner.
  colliders.push({ shape: 'box', pos: [WATCH.x, DECK + (WATCH.crates * STEP_CRATE.h) / 2, WATCH.z], half: [STEP_CRATE.w / 2, (WATCH.crates * STEP_CRATE.h) / 2, STEP_CRATE.d / 2], tag: 'fort_watch', surface: 'wood' });
  const wpb = new PartBuilder();
  // Old crates gone dull in the drain's damp (the yard's other crates are as muted).
  // P7-329: muted again (were 0x34566e, 0x9c8238, 0x8a3e30): a slate blue, an ochre, a brick red under the sewer's teal.
  const watchTints = [0x3a5062, 0x8c7a4a, 0x7a4238] as const;
  for (let i = 0; i < WATCH.crates; i++) {
    wpb.group({ at: [WATCH.x + 0.004 * (i % 2), i * STEP_CRATE.h, WATCH.z], rot: [0, i % 2 ? 0.04 : -0.03, 0] }, () =>
      beerCrate(wpb, { w: STEP_CRATE.w, d: STEP_CRATE.d, h: STEP_CRATE.h - 0.004, color: watchTints[i % 3] as number, bottles: [] }),
    );
  }
  {
    const tp = watchTop();
    const rim = DECK + WATCH.crates * STEP_CRATE.h - 0.004;
    const zf = WATCH.z + 0.18;
    const zb = WATCH.z - 0.28;
    solid([WATCH.x - 0.26, tp - 0.03, zb], [WATCH.x + 0.26, tp, zf], 'wood', 0x7a6450, { tag: 'fort_watch_deck', surface: 'wood', draw: false });
    const bt = tp - rim - 0.018;
    for (const sx of [-1, 1]) pb.box('wood', 0x5e4c3a, [0.032, bt, zf - zb - 0.03], { at: [WATCH.x + sx * 0.165, rim + bt / 2, (zf + zb) / 2 - 0.005] });
    // Four boards across the battens, a finger's gap between them, each its own tone and a hair off square.
    const boards = [
      { w: 0.108, tone: 0x7a6450, yaw: 0.012, dx: 0.004, len: 0.52 },
      { w: 0.104, tone: 0x6c5844, yaw: -0.01, dx: -0.006, len: 0.5 },
      { w: 0.11, tone: 0x846c56, yaw: 0.008, dx: 0.002, len: 0.52 },
      { w: 0.1, tone: 0x705a46, yaw: -0.014, dx: -0.01, len: 0.49 },
    ];
    let z = zf;
    for (const bd of boards) {
      const cz = z - bd.w / 2;
      pb.box('wood', bd.tone, [bd.len, 0.018, bd.w], { at: [WATCH.x + bd.dx, tp - 0.009, cz], rot: [0, bd.yaw, 0] });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.cyl('steel', 0x2a2c30, 0.0035, 0.0035, 0.002, { at: [WATCH.x + sx * 0.165, tp + 0.001, cz + sz * bd.w * 0.28] }, 6);
      z -= bd.w + 0.012;
    }
    // Cords from each batten's ends over the board edge and down to the top crate's middle rail.
    const rail = DECK + (WATCH.crates - 1) * STEP_CRATE.h + (0.045 + STEP_CRATE.h - 0.054) / 2;
    const face = STEP_CRATE.d / 2 + 0.01;
    for (const sx of [-1, 1]) {
      const x = WATCH.x + sx * 0.165;
      pb.tube('cloth', 0x8a7a5a, [[x, tp + 0.003, zf - 0.03], [x, tp + 0.002, zf + 0.003], [x + sx * 0.004, tp - 0.03, WATCH.z + face + 0.01], [x + sx * 0.008, rail + 0.012, WATCH.z + face]], 0.003, undefined, 4, 8);
      pb.tube('cloth', 0x847454, [[x, tp + 0.003, WATCH.z - 0.1], [x, tp + 0.002, WATCH.z - face - 0.006], [x - sx * 0.006, rail + 0.012, WATCH.z - face]], 0.003, undefined, 4, 6);
      for (const zz of [WATCH.z + face, WATCH.z - face]) pb.torus('cloth', 0x7a6a4c, 0.0115, 0.0036, { at: [x + sx * 0.006, rail, zz], rot: [0, HALF_PI, 0] }, 4, 8);
    }
    // The rag on a stick, lashed to a cleat nailed at the deck's front corner.
    const sx0 = WATCH.x + 0.22;
    const sz0 = WATCH.z + 0.14;
    pb.box('wood', 0x5a4836, [0.016, 0.035, 0.04], { at: [sx0 + 0.016, tp + 0.0175, sz0] });
    pb.cyl('wood', 0x6a5440, 0.006, 0.007, 0.42, { at: [sx0, tp + 0.21, sz0] }, 6);
    for (const y of [tp + 0.012, tp + 0.026]) pb.torus('cloth', 0x8a7a5a, 0.021, 0.0028, { at: [sx0 + 0.0085, y, sz0], rot: [HALF_PI, 0, 0] }, 4, 12);
    pb.box('cloth', 0x5b5a2e, [0.12, 0.09, 0.004], { at: [sx0 + 0.06, tp + 0.34, sz0], rot: [0.05, 0, 0.08] });
  }
  for (const [mat, geo] of wpb.build()) {
    geo.translate(0, DECK, 0);
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.name = `fort_watch_${mat}`;
    m.castShadow = castsShadow(mat);
    m.receiveShadow = true;
    drawn.push(m);
    root.add(m);
  }
  addSentryLamps(root, 1);
  for (const [tint, list] of crateGeos) {
    const g = mergeGeometries(list);
    for (const x of list) x.dispose();
    if (!g) continue;
    geosOwn.push(g);
    const mat = surfaces.surface({ texture: 'tex_plastic_crate', wet: false, tint });
    const m = new THREE.Mesh(g, mat);
    m.name = 'fort_crates';
    m.castShadow = true;
    m.receiveShadow = true;
    drawn.push(m);
    root.add(m);
  }

  // ---- Pull-tab chains strung along the yard's walls (trophies), the junk heaped in the corners.
  const chainAt = (a: V3, b: V3, sag: number): void => {
    const pts: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * Math.sin(Math.PI * u), a[2] + (b[2] - a[2]) * u]);
    }
    pb.tube('steel', 0x8a8c90, pts, 0.0015, undefined, 4, 20);
    for (let i = 1; i < 10; i++) {
      const p = pts[i] as V3;
      props.push({ id: 'pull_tab', pos: [p[0], p[1] - 0.018, p[2] + 0.004], yaw: 0, rot: [HALF_PI * 0.95, 0, ((i * 0.7) % 1) - 0.5] });
    }
  };
  chainAt([-3.6, 1.6, YARD.z1 - 0.01], [-2.4, 1.55, YARD.z1 - 0.01], 0.12);
  chainAt([YARD.x0 + 0.01, 1.7, -17.4], [YARD.x0 + 0.01, 1.65, -18.9], 0.1);
  props.push(
    { id: 'drum_steel', pos: [-3.55, DECK, -17.25], yaw: 0.4, scale: 0.85, tint: 0x6a7a6a },
    // P5-026: moved off the arena's doorway (it was at z -19.55).
    { id: 'trash_bag', pos: [-3.55, DECK, -17.75], yaw: 1.4, scale: 0.75 },
    { id: 'styro_crate', pos: [-3.45, DECK, -18.85], yaw: 0.2, scale: 0.6, tint: 0xa8aca4 },
    { id: 'bucket', pos: [-3.62, DECK, -18.32], yaw: 0.3, tint: 0x5b5a2e },
    { id: 'cardboard_box', pos: [-0.25, DECK, -19.62], yaw: 0.25, scale: 0.6, tint: 0x8a7a62 },
    { id: 'crate_wood', pos: [-0.05, DECK, -16.98], yaw: 0.1, scale: 0.7, tint: 0x9a8a78 },
  );

  // ---- The sento's outflow: a pipe mouth in the reach's east wall over the east ledge (its link), a dark bend inside. Its own
  // builder: it is in the reach (the region hides it with the reach from the chamber, never with the fortress).
  const ok = new ConnectorKit();
  {
    const opb = ok.pb;
    const z = OUTFLOW_PIPE.z;
    const r = OUTFLOW_PIPE.r;
    const cy = OUTFLOW_PIPE.cy;
    const x1 = REACH.x1;
    const tube = sweepTube([[x1 - 0.02, cy, z], [x1 + 0.3, cy, z], [x1 + 0.5, cy, z + 0.06], [x1 + 0.62, cy, z + 0.3], [x1 + 0.66, cy, z + 0.55]], r, 24, (sv) => 0.55 * (1 - Math.min(1, sv / 0.9)) + 0.12);
    opb.add('pipe', 0x8a7a6a, tube);
    // The boiler room's warm light far up the pipe: a faint haze on its inner wall past the bend (no light).
    const glow = sweepTube([[x1 + 0.5, cy, z + 0.06], [x1 + 0.62, cy, z + 0.3], [x1 + 0.66, cy, z + 0.55]], r * 0.97, 24, (sv) => 0.16 * Math.min(1, sv / 0.4));
    opb.add('haze', 0x9a5a34, glow);
    opb.torus('rust', 0x6a4a3a, r + 0.015, 0.02, { at: [x1 + 0.005, cy, z], rot: [0, HALF_PI, 0] }, 6, 22);
    opb.box('slime', 0x4e5a44, [0.004, 0.06, 2 * r - 0.04], { at: [x1 - 0.001, cy - r + 0.03, z] });
    // Mortar round the pipe closing the wall's square hole (a face with a round hole).
    const hr = r + 0.03;
    const patch = new THREE.Shape([new THREE.Vector2(-hr, -hr), new THREE.Vector2(hr, -hr), new THREE.Vector2(hr, hr), new THREE.Vector2(-hr, hr)]);
    const hole = new THREE.Path();
    hole.absarc(0, 0, r + 0.012, 0, Math.PI * 2, true);
    patch.holes.push(hole);
    const pg = new THREE.ShapeGeometry(patch, 16);
    pg.rotateY(-HALF_PI);
    opb.add('concrete', 0x7a7266, pg, { at: [x1 - 0.002, cy, z] });
    // A floor in the mouth (the rat steps in a little), a stop collider behind it, a sill of silt.
    k.solid([x1 - 0.02, FOOT, z - r], [x1 + 0.14, FLOOR, z + r], 'concrete', 0, { draw: false, tag: 'fort_outflow_floor', surface: 'concrete' });
    k.solid([x1 + 0.14, FOOT, z - r - 0.05], [x1 + 0.5, cy + r + 0.05, z + r + 0.05], 'concrete', 0, { draw: false, tag: 'fort_outflow_plug' });
    opb.box('dust', 0x3a3428, [0.14, 0.003, 2 * r - 0.06], { at: [x1 + 0.06, FLOOR + 0.0015, z] });
  }

  await ctx.slice?.();

  // ---- Lighters (warm, the gem reads them), the grate (a cold spot and a shaft), render only cold fills.
  const flameGeo = new THREE.SphereGeometry(0.008, 8, 6);
  geosOwn.push(flameGeo);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(1.6) });
  matsOwn.push(flameMat);
  const lamps: Array<{ light: THREE.PointLight; p: Practical; cd: number; seed: number; flame: THREE.Mesh }> = [];
  for (const L of FORT_LAMPS) {
    const cageTop = L.y + 0.035;
    const cageBot = L.y - 0.085;
    pb.tube('steel', 0x7a7a7a, [[L.x, cageTop + 0.12, L.z], [L.x, cageTop, L.z]], 0.0015, undefined, 4, 4);
    pb.torus('steel', 0x7a7a7a, 0.03, 0.0015, { at: [L.x, cageTop, L.z], rot: [HALF_PI, 0, 0] }, 4, 16);
    pb.cyl('metal', 0x8a7a50, 0.032, 0.032, 0.006, { at: [L.x, cageBot, L.z] }, 14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      pb.cyl('steel', 0x7a7a7a, 0.0014, 0.0014, cageTop - cageBot, { at: [L.x + Math.sin(a) * 0.03, (cageTop + cageBot) / 2, L.z + Math.cos(a) * 0.03] }, 4);
    }
    pb.box('plastic', 0xc83a2c, [0.024, 0.06, 0.012], { at: [L.x, cageBot + 0.033, L.z] });
    pb.box('metal', 0xb0b0b0, [0.024, 0.01, 0.013], { at: [L.x, cageBot + 0.068, L.z] });
    // Its stick: the camp's planted in a bucket on the deck, the ledger room's from the desk.
    const foot = L.id === 'fort_lamp_camp' ? DECK + 0.2 : DECK + 0.26;
    pb.cyl('wood', 0x6a5440, 0.008, 0.01, cageTop + 0.16 - foot, { at: [L.x - 0.05, (cageTop + 0.16 + foot) / 2, L.z] }, 8);
    pb.cyl('wood', 0x6a5440, 0.007, 0.007, 0.06, { at: [L.x - 0.025, cageTop + 0.14, L.z], rot: [0, 0, HALF_PI] }, 6);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.scale.set(1, 1.9, 1);
    flame.position.set(L.x, L.y, L.z);
    flame.name = `${L.id}_flame`;
    drawn.push(flame);
    root.add(flame);
    const light = new THREE.PointLight(LIGHTS.lamp.color, L.cd, L.dist, 1.7);
    light.name = L.id;
    light.position.set(L.x + 0.06, L.y + 0.03, L.z + 0.06);
    light.userData['bakeSkip'] = true;
    root.add(light);
    const p: Practical = { light, lightBase: L.cd, minOn: 1 };
    practicals.push(p);
    lamps.push({ light, p, cd: L.cd, seed: L.seed, flame });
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
  const volumes: LightVolume[] = [];
  const drips: DripEmitter[] = [];
  {
    const g = FORT_GRATE;
    const y0 = YARD.top + YARD.slab;
    const y1 = YARD.top + 0.42;
    const t = 0.08;
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2 - t], [g.x + g.w / 2 + t, y1, g.z - g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z + g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2 + t], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2], [g.x - g.w / 2, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    solid([g.x + g.w / 2, y0 - 0.02, g.z - g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    for (let i = 0; i < 6; i++) pb.box('rust', 0x3e3a36, [0.02, 0.025, g.d + 0.04], { at: [g.x - g.w / 2 + 0.05 + (i / 5) * (g.w - 0.1), y1 - 0.0125, g.z] });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.d), skyMat);
    panel.rotation.x = HALF_PI;
    panel.position.set(g.x, y1 + 0.06, g.z);
    panel.name = 'drains_sky';
    panel.userData['reflectCard'] = false;
    geosOwn.push(panel.geometry);
    drawn.push(panel);
    root.add(panel);
    k.solid([g.x - g.w / 2 - 0.1, y1, g.z - g.d / 2 - 0.1], [g.x + g.w / 2 + 0.1, y1 + 0.3, g.z + g.d / 2 + 0.1], 'soot', 0, { draw: false, tag: 'grate_lid' });
    const L = LIGHTS.grate;
    const s = new THREE.SpotLight(L.color, L.cd, L.dist, L.angle, 0.75, 1.4);
    s.name = g.id;
    s.position.set(g.x, YARD.top + 0.57, g.z);
    s.target.position.set(g.x - 0.1, CHANNEL.surface, g.z + 0.1);
    s.castShadow = false;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: L.cd, minOn: 1 });
    volumes.push({ id: g.id, ...SHAFT, from: [g.x, YARD.top + 0.3, g.z], half: [g.w / 2 - 0.03, g.d / 2 - 0.03], light: s, lightBase: L.cd });
    drips.push({ id: g.id, pos: [g.x - 0.1, YARD.top + 0.28, g.z + 0.05], height: YARD.top + 0.28 - CHANNEL.surface, rate: 1 / 3.2, rain: 2.4, heavy: 1.8, lanes: 2, spread: 0.16, lanesRain: 2, ring: 0.04, sfx: 'sfx_drip_gutter' });
  }
  // The inflow's pour into the channel's head, a leak over the deck.
  drips.push({ id: 'fort_inflow', pos: [(CHANNEL.x0 + CHANNEL.x1) / 2, CHANNEL.surface + 0.2, LEDGER_ROOM.z0 + 0.08], height: 0.2, rate: 1.8, lanes: 3, spread: 0.08, ring: 0.06, rain: 1.6, sfx: 'sfx_drip_pipe' });
  drips.push({ id: 'fort_leak', pos: [-3.0, YARD.top - 0.02, -18.0], height: YARD.top - 0.02 - DECK, rate: 1 / 3.4, ring: 0.04, sfx: 'sfx_drip_pipe' });
  // The pocket under the planks: the yard's light through the cracks (render only, a short reach: it lights only the pocket).
  {
    const l = new THREE.PointLight(0x7f9cb8, 1.4, 1.0, 1.0);
    l.position.set((POCKET.x0 + POCKET.x1) / 2 - 0.08, POCKET.lid - 0.06, (POCKET.z0 + POCKET.z1) / 2);
    l.name = 'fort_pocket_fill';
    l.castShadow = false;
    l.userData['noLight'] = true;
    l.userData['bakeSkip'] = true;
    root.add(l);
  }
  for (const f of FORT_FILLS) {
    const l = new THREE.PointLight(0x8fb4d8, f.cd, f.dist, 1.0);
    l.position.set(f.x, f.y, f.z);
    l.name = 'fort_fill';
    l.castShadow = false;
    l.userData['noLight'] = true;
    l.userData['bakeSkip'] = true;
    root.add(l);
  }

  // ---- Reflection cards on the channel (the grate's teal and the ledger room's lighter), the channel always wet.
  const waterY = CHANNEL.surface + 0.001;
  const cards: ReflectionCardSpec[] = [];
  const lp = lamps[1];
  const LL = FORT_LAMPS[1];
  cards.push({ center: [LL.x, LL.y, LL.z], half: [0.02, 0.035, 0.02], color: LIGHTS.lamp.color, intensity: 1.4, floorY: waterY, ...(lp ? { practical: lp.p } : {}) });
  cards.push({ center: [FORT_GRATE.x, YARD.top + 0.4, FORT_GRATE.z], half: [FORT_GRATE.w / 2, 0.02, FORT_GRATE.d / 2], color: SHAFT_COLOR, intensity: 0.9, floorY: waterY });
  const wetSpots = [{ x: (CHANNEL.x0 + CHANNEL.x1) / 2, z: (CHANNEL.z0 + CULVERT.z0) / 2, rx: (CHANNEL.x1 - CHANNEL.x0) / 2, rz: (CULVERT.z0 - CHANNEL.z0) / 2 }];

  // ---- Small things (the small detail rule): the culvert, the deck's lanes and strip, the shelf, the ledger room.
  const smalls: Placement[] = [];
  const put = (id: string, x: number, y: number, z: number, yaw: number, extra: Partial<Placement> = {}): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  const F = FLOOR + 0.002;
  const D = DECK + 0.002;
  put('bottle_cap', -0.35, F, -15.15, 0.4, { tint: 0xc04030 });
  put('cigarette_butt', 0.1, F, -15.32, 1.2);
  put('pull_tab', -0.5, D, -16.4, 2.1);
  put('coin', 0.2, D, -16.8, 0.8);
  put('cigarette_butt', 0.7, F, -15.2, 0.4);
  for (const [x, z, tint] of [[-2.65, -17.6, 0xc04030], [-0.75, -18.4, 0x4a8a4a], [-1.85, -18.3, 0xd8c040], [-1.55, -19.2, 0x3a6ac0], [-3.2, -19.0, 0xc04030], [-0.3, -17.3, 0xd8c040]] as const) put('bottle_cap', x, D, z, x * 3, { tint });
  for (const [x, z] of [[-2.0, -17.7], [-1.45, -18.6], [-2.9, -18.1], [-0.55, -19.4], [-3.3, -17.6]] as const) put('cigarette_butt', x, D, z, z * 2);
  put('yakitori_skewer', -1.9, D, -19.0, 0.7);
  put('lighter', -2.5, D, -18.7, 1.1, { tint: 0x5b5a2e });
  put('can_crushed', -3.0, DECK, -19.6, 0.4);
  put('matchbox', -1.4, D, -17.6, 0.9);
  put('paper_ball', -0.4, D, -18.0, 0.4);
  put('bottle_cap', -2.4, SHELF.top + 0.002, -19.7, 0.5, { tint: 0xc04030 });
  put('cigarette_butt', -1.3, SHELF.top + 0.002, -19.6, 1.4);
  put('pull_tab', -0.3, D, -20.5, 0.3);
  put('coin', -0.45, D, -21.3, 1.3);
  put('cigarette_butt', 0.0, D, -20.9, 0.2);
  put('bottle_cap', 0.38, D, -20.85, 2.2, { tint: 0x3a6ac0 });
  put('chopsticks', -0.3, D, -21.45, 1.4);
  put('lighter', 0.4, DECK + 0.262, -21.45, 0.6, { tint: 0x5b8a4a });
  put('bottle_cap', 0.95, F, -7.2, 0.3, { tint: 0xd8c040 });
  put('cigarette_butt', 0.9, F, -6.55, 1.1);
  const batch = new PropBatch(propKit, { origin: [-4, -22], cell: 20 });
  batch.placeAll([...props, ...smalls]);
  const built = batch.build();
  drawn.push(built.group);
  root.add(built.group);
  disposers.push(() => built.dispose());
  // The cover's and the junk's prefab colliders are inside their own boxes or not needed (bottles): only keep the bigger junk's.
  const keep = (c: ColliderDesc): boolean => {
    if (!('pos' in c)) return false;
    const [x, , z] = c.pos;
    for (const cv of COVER) if (Math.abs(x - cv.x) < 0.3 && Math.abs(z - cv.z) < 0.25) return false;
    return x < -3.2 || (x > -0.4 && z > -17.2) || z < -19.4;
  };
  colliders.push(...built.colliders.filter(keep));

  // ---- Decals: paw marks along both lanes, grime, an oil puddle, wet by the channel.
  const decals = new DecalBatch(24, [-4, -22]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number, y = D): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_olive_paw_marks', -2.65, -18.2, 0, 0.55),
    d('decal_olive_paw_marks', -0.75, -18.6, Math.PI, 0.55),
    d('decal_puddle_oil', -2.9, -17.5, 0.4, 0.6),
    d('decal_grime_smudge', -0.3, -19.2, 1.0, 0.6),
    d('decal_cigarette_butts', -3.2, -18.6, 1.3, 0.45),
    d('decal_grime_smudge', 0.1, -15.3, 2.0, 0.5, F),
    d('decal_water_ring', -0.2, -21.0, 0.5, 0.45),
    // P7-213: the camp's tabs and caps scattered off the chains round the lighter by lane W and in the ledger room, and
    // foam streaks riding the channel's current down to the lip.
    d('decal_pulltab_chain_scatter', -3.15, -18.05, 0.7, 0.55),
    d('decal_pulltab_chain_scatter', -0.4, -20.75, 2.4, 0.5),
    d('decal_current_foam', (CHANNEL.x0 + CHANNEL.x1) / 2, -18.4, Math.PI, 0.6, CHANNEL.surface + 0.004),
    d('decal_current_foam', (CHANNEL.x0 + CHANNEL.x1) / 2 + 0.05, -20.3, Math.PI + 0.1, 0.55, CHANNEL.surface + 0.004),
  ]);
  const decalsBuilt = decals.build();
  drawn.push(decalsBuilt.group);
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- Gonzo's ledger: a fat pocket notebook (olive cloth cover, a cream page block, a rubber band round it), bulky.
  const ledgerGroup = new THREE.Group();
  {
    const [hx, hy, hz] = LEDGER.half;
    const cover = new THREE.Mesh(new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz), new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.85 }));
    const pages = new THREE.Mesh(new THREE.BoxGeometry(2 * hx - 0.004, 2 * hy - 0.005, 2 * hz + 0.0006), new THREE.MeshStandardMaterial({ color: 0xd8ccae, roughness: 0.9 }));
    pages.position.x = 0.0015;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.004, 2 * hy + 0.002, 2 * hz + 0.002), new THREE.MeshStandardMaterial({ color: 0xa0382a, roughness: 0.6 }));
    band.position.x = -hx * 0.4;
    for (const m of [cover, pages, band]) {
      m.castShadow = true;
      m.receiveShadow = true;
      geosOwn.push(m.geometry);
      matsOwn.push(m.material as THREE.Material);
      ledgerGroup.add(m);
    }
    ledgerGroup.name = 'fort_ledger';
  }
  const ledgerProps: PropSpec[] = [{ id: 'gonzo_ledger', shape: 'box', half: [...LEDGER.half], pos: [LEDGER.x, DECK + LEDGER.half[1] + 0.001, LEDGER.z], yaw: 0.35, mass: 0.04, mesh: ledgerGroup, carry: { itemId: LEDGER.itemId, bulky: true, prompt: 'Pick up the ledger', mouthPos: [0, -0.006, 0.012], mouthRot: [0, HALF_PI, 0] } }];

  // ---- Bake fills (bake only): the grate's cold pool off the channel, the lighters' warm spill, a faint sheen on the walls.
  const COLD = 0x7fb6d8;
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[0.8, 0.7, -18.9], { color: COLD, intensity: 1.3, distance: 2.0, decay: 1.7 }],
    [[-3.3, 1.0, -18.3], { color: 0xff9a50, intensity: 0.9, distance: 1.5, decay: 1.7 }],
    [[0.1, 0.9, -21.0], { color: 0xff9a50, intensity: 1.0, distance: 1.4, decay: 1.7 }],
    [[-2.2, 1.4, -17.6], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[-1.4, 1.4, -19.3], { color: COLD, intensity: 0.8, distance: 1.8, decay: 1.7 }],
    [[0.2, 0.8, -15.9], { color: COLD, intensity: 0.8, distance: 1.4, decay: 1.7 }],
    // The boiler room's warm light far up the sento's outflow, spilling a little round its mouth.
    [[REACH.x1 + 0.1, OUTFLOW_PIPE.cy, OUTFLOW_PIPE.z], { color: 0xff9a50, intensity: 0.7, distance: 0.7, decay: 1.7 }],
    [[-1.7, 0.75, -20.3], { color: COLD, intensity: 0.6, distance: 1.0, decay: 1.7 }],
    [[(POCKET.x0 + POCKET.x1) / 2, POCKET.lid - 0.08, (POCKET.z0 + POCKET.z1) / 2], { color: COLD, intensity: 0.7, distance: 0.8, decay: 1.7 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'drains_bake_fill');

  // ---- Merge the drawn parts by surface (own bake group), the pipe's parts lifted to the deck.
  const geos = pb.build();
  const addMerged = (mat: PropMatId, geo: THREE.BufferGeometry, name: string): void => {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = name;
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') {
      m.userData['bake'] = 'target';
      m.userData['bakeTess'] = FORT_BAKE.tess;
      m.userData['bakeBudget'] = { group: 'fort', max: FORT_BAKE.budget };
    }
    drawn.push(m);
    root.add(m);
  };
  for (const [mat, geo] of geos) addMerged(mat, geo, `drains_fort_${mat}`);
  // P7-213: the ledger pipe's iron in the riveted wet pipe art (same geometry and UVs: the bake's layout is unchanged).
  for (const [mat, geo] of pipeGeos) {
    geo.translate(0, DECK, 0);
    addMerged(mat === 'pipe' ? 'pipeRust' : mat, geo, `drains_fort_pipe_${mat}`);
  }
  // The outflow's parts: hidden with the reach from the chamber only (`reachDrawn`), not with the fortress.
  const outflowGeos = ok.pb.build();
  const reachDrawn: THREE.Object3D[] = [];
  for (const [mat, geo] of outflowGeos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = `drains_outflow_${mat}`;
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent) {
      m.userData['bake'] = 'target';
      m.userData['bakeTess'] = FORT_BAKE.tess;
      m.userData['bakeBudget'] = { group: 'fort', max: FORT_BAKE.budget };
    }
    reachDrawn.push(m);
    root.add(m);
  }

  // ---- The camera in the ledger pipe (P2-076 tube rail, as conn_den_kitchen's).
  const floorHalf = Math.sqrt(LEDGER_PIPE.r * LEDGER_PIPE.r - LEDGER_PIPE.cy * LEDGER_PIPE.cy) - 0.006;
  const total = pN ? (path[path.length - 1] as { s: number }).s : 0;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const inPipe = (f: [number, number, number]): { s: number; yaw: number; d: number; side: number } | null => {
    if (f[1] < DECK - 0.05 || f[1] > DECK + LEDGER_PIPE.ceiling) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.2 || near.s < 0.12 || near.s > total - 0.05) return null;
    return near;
  };
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    const near = inPipe(f);
    if (!near) return null;
    if (!behind) return { yaw: near.yaw, halfWidth: floorHalf, side: near.side };
    const fwd = Math.cos(wrap(behind.yaw - near.yaw)) >= 0;
    const heading = fwd ? near.yaw : wrap(near.yaw + Math.PI);
    const s = Math.max(0, Math.min(total + 0.3, near.s + (fwd ? -behind.dist : behind.dist)));
    return { yaw: near.yaw, halfWidth: floorHalf, side: near.side, heading, rail: pathPointAt(path, s) };
  };
  const cameraGuide = (f: [number, number, number], facing: number): number | null => {
    const near = inPipe(f);
    if (!near) return null;
    const back = wrap(near.yaw + Math.PI);
    const off = (a: number): number => Math.abs(wrap(a - facing));
    return off(near.yaw) <= off(back) ? near.yaw : back;
  };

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
    flows: FORT_FLOWS.map((f) => ({ ...f, min: [...f.min] as [number, number], max: [...f.max] as [number, number], dir: [...f.dir] as [number, number] })),
    slides: FORT_SLIDES.map((s) => ({ ...s, points: s.points.map((p) => [...p] as [number, number, number]) })),
    swingCords: FORT_CORDS.map((c) => ({ ...c, pivot: [...c.pivot] as [number, number, number] })),
    squeezeGaps: FORT_SQUEEZES.map((g) => ({ ...g, a: [...g.a] as [number, number, number], b: [...g.b] as [number, number, number] })),
    campSpawns: fortCampSpawns(),
    props: ledgerProps,
    smalls,
    drawn,
    reachDrawn,
    tubeAt,
    cameraGuide,
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      for (const g of pipeGeos.values()) g.dispose();
      for (const g of outflowGeos.values()) g.dispose();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      surfaces.dispose();
    },
  };
}

