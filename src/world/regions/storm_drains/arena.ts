import * as THREE from 'three';
import type { BuildContext } from '../../region';
import { practicalLevel, type Practical } from '../../../render/materials';
import { addBakeFill, litMaterial, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { DripEmitter } from '../../../render/drips';
import type { LightMotionSet } from '../../../render/lightMotion';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import { candleFlicker } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { Interactable } from '../../../systems/interact';
import type { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import { tiledBox, tileOf } from '../../prefabs/geom';
import type { ColliderDesc } from '../../../physics/colliders';
import { ConnectorKit, conduit, verticalClimb } from '../../prefabs/connectors/kit';
import { FlowView } from '../../flowView';
import { slabAround } from './reach';
import { DECK, YARD } from './fortLayout';
import {
  ARENA,
  ARENA_FLOW,
  ARENA_GRATE,
  ARENA_LAMPS,
  ARENA_STAIN,
  ARENA_WATER,
  arenaPoint,
  EAST_POLE,
  ENTRY,
  ENTRY_INNER_X,
  INFLOW,
  JUNK_PILES,
  LOW_FLOOR,
  OUTFLOW_SLOT,
  OVER_PIPE,
  OVER_PIPE_ENDS,
  overPipeTop,
  PLATFORM,
  platformAt,
  PLATFORMS,
  RAMPS,
  RING_WALK,
  SCUFFS,
  STANDS,
  VALVE,
  valvePrompt,
  VALVES,
  WEST_STEPS,
} from './arenaLayout';

/**
 * storm_drains part 3 (P5-026): Gonzo's arena (layout in `arenaLayout.ts`), its entry tunnel from the fortress yard, the
 * water of the low ring (`water`: the drawn sheet the runtime's rising water drives) and the flood current's cue sheet. Merged
 * on its own (a coarse bake density and its own bake budget group), its drawables listed for the region's arena cull.
 */
const HALF_PI = Math.PI / 2;
const TAU = Math.PI * 2;
/** P5-026: the arena's base bake density (m) and its share of the bake's triangle budget (its own group). */
export const ARENA_BAKE = { tess: 1.6, budget: 1_600 } as const;
/** Light numbers (cd; the gem reads them). */
const LIGHTS = {
  grate: { color: 0xa8d2ff, cd: 9.0, dist: 5.4, angle: 0.62 },
  lamp: { color: 0xff9a44 },
} as const;
/**
 * Render only cold fills (noLight, bakeSkip): the walls and the walkway read round the grate's pool. P5-108 lifted them
 * (7.0 to 11.6 cd, reach 6.6 to 7.2 m) so the boss camera's views of the walls and the walkway's inner face read 0.10 mean;
 * a longer reach spills into the fortress yard and washes the pool flat. `dist` is in the bake hash: rebake after it.
 */
const FILLS: ReadonlyArray<{ x: number; y: number; z: number; cd: number; dist: number }> = [
  { x: ARENA.cx + 3.6, y: 2.85, z: ARENA.cz - 3.4, cd: 11.6, dist: 7.2 },
  { x: ARENA.cx - 3.6, y: 2.85, z: ARENA.cz - 3.4, cd: 11.6, dist: 7.2 },
  { x: ARENA.cx - 3.4, y: 2.85, z: ARENA.cz + 3.6, cd: 11.0, dist: 7.2 },
  { x: ARENA.cx + 3.4, y: 2.85, z: ARENA.cz + 3.6, cd: 11.0, dist: 7.2 },
  // The tunnel from the yard (its walls and floor read from the walkway).
  { x: ENTRY.x0 - 0.7, y: 1.05, z: ARENA.cz, cd: 1.0, dist: 1.4 },
];
const SHAFT_COLOR = 0x8fd0e0;
const SHAFT: Omit<LightVolume, 'id' | 'from'> = { shape: 'box', dir: [0.0, -1, 0.04], length: 3.4, side: [1, 0, 0], color: SHAFT_COLOR, strength: 0.5, fade: [0.05, 0.12], noise: { scale: 2.0, scroll: [0.01, -0.07, 0.02], amount: 0.55 }, moteBand: [0.3, 0.95], motes: 0.35, moteGain: 0.45 };
/** P5-027: the valve's hold (s) and how far the wheel turns over it (turns). */
export const VALVE_HOLD = { seconds: 3.0, turns: 1.5 } as const;
/** P5-027: what a valve's hold tells the region (the hazards): its start, its progress, a let go, the open. */
export type ValveHook = (id: string, kind: 'start' | 'step' | 'cancel' | 'open', k: number) => void;
/** P5-027: the foam line where the flood meets the walkway's face and the gap's wall (shown from `from` m deep). */
const FOAM = { color: 0xb4bebb, emissive: 0x1c2426, opacity: 0.55, width: 0.05, from: 0.03 } as const;
/** The low ring's water: dark and glossy, more opaque as it deepens (the floor reads through the dry sheet). */
const WATER_LOOK = { color: 0x0a1416, roughness: 0.45, opacity: { dry: 0.5, deep: 0.88 } } as const;
/**
 * P5-030: the flood's surface sheen: a slow ripple normal map (drifting, `repeat` tiles over the sheet) that comes in with
 * the water, and a smoother surface once it floods (the lamps, the grate's pool and the lightning glint on it in broken
 * streaks instead of one round blob). The dry sheet keeps its old look (no ripple, roughness 0.45).
 */
export const WATER_SHEEN = { repeat: 22, normal: 0.35, roughness: 0.34, env: 1.5, drift: [0.011, 0.017] as const } as const;

type Geo = { pos: number[]; nor: number[]; uv: number[]; shade: number[] };
const geoOf = (g: Geo): THREE.BufferGeometry => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
  if (g.shade.length) geo.setAttribute('shade', new THREE.Float32BufferAttribute(g.shade, 1));
  return fixWinding(geo);
};

/** Makes every triangle's winding agree with its vertex normals (a hand built surface is never back face culled). */
function fixWinding(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  const nAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const attrs = Object.values(geo.attributes) as THREE.BufferAttribute[];
  for (let i = 0; i + 2 < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    n.fromBufferAttribute(nAttr, i);
    if (b.dot(n) >= 0) continue;
    for (const at of attrs)
      for (let k = 0; k < at.itemSize; k++) {
        const t = at.getComponent(i + 1, k);
        at.setComponent(i + 1, k, at.getComponent(i + 2, k));
        at.setComponent(i + 2, k, t);
      }
  }
  return geo;
}

/** An up facing band between radii r0 and r1, angles a0 to a1, at height y (UVs planar in x, z). */
function ringBand(r0: number, r1: number, a0: number, a1: number, y: number, n: number, tile: number): THREE.BufferGeometry {
  const g: Geo = { pos: [], nor: [], uv: [], shade: [] };
  const v = (r: number, a: number): void => {
    const [x, z] = arenaPoint(r, a);
    g.pos.push(x, y, z);
    g.nor.push(0, 1, 0);
    g.uv.push(x / tile, z / tile);
  };
  for (let i = 0; i < n; i++) {
    const u0 = a0 + ((a1 - a0) * i) / n;
    const u1 = a0 + ((a1 - a0) * (i + 1)) / n;
    v(r0, u0);
    v(r1, u0);
    v(r1, u1);
    v(r0, u0);
    v(r1, u1);
    v(r0, u1);
  }
  return geoOf(g);
}

/** A hole in an arc face: its angle centre and half angle, its y span. */
type ArcHole = { a: number; half: number; y0: number; y1: number };
/**
 * A vertical arc face of radius r from angle a0 to a1 (rows at `ys`), facing the centre (inward) or away, skipping `holes`.
 * UVs: the arc length and the height over `tile`; `shade(y, a)` darkens the vertices (a wet foot, soot, streaks).
 */
function arcFace(r: number, a0: number, a1: number, ys: number[], n: number, inward: boolean, tile: number, holes: ArcHole[] = [], shade?: (y: number, a: number) => number): THREE.BufferGeometry {
  const angles = new Set<number>();
  for (let i = 0; i <= n; i++) angles.add(+(a0 + ((a1 - a0) * i) / n).toFixed(6));
  for (const h of holes) {
    for (const e of [h.a - h.half, h.a + h.half]) if (e > a0 && e < a1) angles.add(+e.toFixed(6));
  }
  const as = [...angles].sort((x, y) => x - y);
  const rows = [...new Set([...ys, ...holes.flatMap((h) => [h.y0, h.y1])])].filter((y) => y >= (ys[0] as number) - 1e-9 && y <= (ys[ys.length - 1] as number) + 1e-9).sort((x, y) => x - y);
  const inHole = (a: number, y: number): boolean => holes.some((h) => Math.abs(Math.atan2(Math.sin(a - h.a), Math.cos(a - h.a))) < h.half && y > h.y0 && y < h.y1);
  const s = inward ? -1 : 1;
  const g: Geo = { pos: [], nor: [], uv: [], shade: [] };
  const v = (a: number, y: number): void => {
    const [x, z] = arenaPoint(r, a);
    g.pos.push(x, y, z);
    g.nor.push(s * Math.sin(a), 0, s * Math.cos(a));
    g.uv.push((a * r) / tile, y / tile);
    if (shade) g.shade.push(shade(y, a));
  };
  for (let i = 0; i + 1 < as.length; i++) {
    const u0 = as[i] as number;
    const u1 = as[i + 1] as number;
    if (u1 - u0 < 1e-5) continue;
    for (let j = 0; j + 1 < rows.length; j++) {
      const y0 = rows[j] as number;
      const y1 = rows[j + 1] as number;
      if (inHole((u0 + u1) / 2, (y0 + y1) / 2)) continue;
      v(u0, y0);
      v(u1, y0);
      v(u1, y1);
      v(u0, y0);
      v(u1, y1);
      v(u0, y1);
    }
  }
  return geoOf(g);
}

/** A radial end face (the walkway's ends) at angle a from r0 to r1, y0 to y1, facing toward increasing (+1) or decreasing angle. */
function radialFace(a: number, r0: number, r1: number, y0: number, y1: number, side: 1 | -1, tile: number): THREE.BufferGeometry {
  const g: Geo = { pos: [], nor: [], uv: [], shade: [] };
  // The tangent toward increasing angle: (cos a, -sin a).
  const nx = side * Math.cos(a);
  const nz = -side * Math.sin(a);
  const v = (r: number, y: number): void => {
    const [x, z] = arenaPoint(r, a);
    g.pos.push(x, y, z);
    g.nor.push(nx, 0, nz);
    g.uv.push(r / tile, y / tile);
  };
  v(r0, y0);
  v(r1, y0);
  v(r1, y1);
  v(r0, y0);
  v(r1, y1);
  v(r0, y1);
  return geoOf(g);
}

/** A cheap hash in [0, 1) (no Math.random in game code). */
const rnd = (i: number, seed: number): number => {
  const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export interface ArenaBuilt {
  kit: ConnectorKit;
  practicals: Practical[];
  volumes: LightVolume[];
  drips: DripEmitter[];
  cards: ReflectionCardSpec[];
  interactables: Interactable[];
  smalls: Placement[];
  /** Every drawable of the arena (never its lights): the region's arena cull hides them away from it. */
  drawn: THREE.Object3D[];
  /** The haze cards: the tunnel's arena end (shown while the arena is hidden), the doorway (while the fortress is hidden). */
  haze: { arenaEnd: THREE.Mesh; door: THREE.Mesh };
  /** The platform ring's groups (one each, so P5-027 can sink them), by id. */
  platforms: Map<string, THREE.Group>;
  /** The valves' wheels (a group each, turned about the wall pipe's axis), by id. */
  wheels: Map<string, THREE.Group>;
  /** The drawn water: `show(level)` from the runtime's rising water (m over the floor), the current's cue sheet on or off. */
  water: { show(level: number): void; current(on: boolean): void; shown(on: boolean): void; info(): { level: number; sheetY: number; opacity: number; roughness: number; ripple: number; current: boolean; foam: boolean; presses: Record<string, number> } };
  /** P5-027: the valves' holds tell this hook (the region's hazards). */
  setValveHook(fn: ValveHook | null): void;
  /** P5-027: a valve back to shut (staging: its prompt again), or marked open without a hold. */
  setValveOpen(id: string, open: boolean): void;
  /** P5-027: a platform drawn `drop` m under its top (phase 3's sink; the region moves its collider). */
  dropPlatform(id: string, drop: number): void;
  update(t: number, practicalsScale: number): void;
  dispose(): void;
}

/** Builds the arena and its tunnel under `root` (the region adds the kit's colliders, poles and lines). */
export async function buildArena(ctx: BuildContext, root: THREE.Group, propKit: PropKit, skyMat: THREE.Material, motion: LightMotionSet): Promise<ArenaBuilt> {
  const k = new ConnectorKit();
  const pb = k.pb;
  const colliders: ColliderDesc[] = k.colliders;
  const practicals: Practical[] = [];
  const drawn: THREE.Object3D[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const disposers: Array<() => void> = [];
  const { cx, cz, r: R, wallT: T, top: TOP, slab: SLAB, foot: FOOT } = ARENA;
  const W = RING_WALK;
  const tb = tileOf('tex_sewer_brick_wet');
  const tc = tileOf('tex_concrete_wet');

  // ---- The round wall: brick, inward facing, the tunnel's mouth cut out (east, over the walkway). A wet dark foot, a tide
  // line of slime the old storm floods left (`ARENA_STAIN`), soot toward the slab, vertical streaks.
  const tunnelHalf = Math.asin((ENTRY.z1 - ENTRY.z0) / 2 / R);
  {
    const shade = (y: number, a: number): number => {
      const wet = 1 - 0.38 * THREE.MathUtils.smoothstep(0.75, 0.05, y);
      const soot = 1 - 0.3 * THREE.MathUtils.smoothstep(2.0, TOP, y);
      const streak = 0.88 + 0.12 * Math.sin(a * 41.0 + Math.sin(a * 9.0) * 2.0);
      return wet * soot * streak;
    };
    const geo = arcFace(R, 0, TAU, [LOW_FLOOR, 0.3, W.top, 1.0, ENTRY.top, 2.0, TOP], 180, true, tb, [{ a: HALF_PI, half: tunnelHalf, y0: W.top, y1: ENTRY.top }], shade);
    pb.add('wallbrick', 0xa0968a, geo);
    // The slime line the old floods left (a band over the full flood's level), only where the low ring meets the wall (the gap).
    const band = arcFace(R - 0.004, -W.a0, W.a0, [ARENA_STAIN + 0.02, ARENA_STAIN + 0.09], 24, true, tb);
    pb.add('slime', 0x4e5a44, band);
  }
  // Wall colliders: segments round the ring (the tunnel's mouth leaves its gap; a lintel over it).
  {
    const n = 72;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      const am = (a0 + a1) / 2;
      const half = R * Math.sin((a1 - a0) / 2) + 0.03;
      const [x, z] = arenaPoint(R + T / 2, am);
      const open = Math.abs(Math.atan2(Math.sin(am - HALF_PI), Math.cos(am - HALF_PI))) < tunnelHalf + (a1 - a0) / 2;
      const spans: Array<[number, number]> = open ? [[FOOT, W.top], [ENTRY.top, TOP]] : [[FOOT, TOP]];
      for (const [y0, y1] of spans) k.yawBox([x, (y0 + y1) / 2, z], [half, (y1 - y0) / 2, T / 2], am, 'arena_wall', 'concrete');
    }
  }

  // ---- The low ring: the floor (old brick paving, a drain's silt in its joints), solid down to the foot.
  colliders.push({ shape: 'box', pos: [cx, (FOOT + LOW_FLOOR) / 2, cz], half: [R + T, (LOW_FLOOR - FOOT) / 2, R + T], tag: 'arena_floor', surface: 'concrete' });
  {
    const g = new THREE.CircleGeometry(R + 0.02, 96);
    g.rotateX(-HALF_PI);
    g.translate(cx, LOW_FLOOR, cz);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const shade = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, p.getX(i) / tb, p.getZ(i) / tb);
      const rr = Math.hypot(p.getX(i) - cx, p.getZ(i) - cz);
      // Darker toward the middle (the drain's silt) and at the wall's foot.
      shade[i] = 0.8 + 0.2 * THREE.MathUtils.smoothstep(0.5, 3.5, rr) - 0.12 * THREE.MathUtils.smoothstep(6.0, R, rr);
    }
    g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
    pb.add('brick', 0x8a8274, g);
    // A drain in the middle under the grate: an iron ring and its bars (flush, never a step).
    pb.torus('rust', 0x5a4a40, 0.28, 0.02, { at: [cx, LOW_FLOOR + 0.002, cz], rot: [HALF_PI, 0, 0], scale: [1, 1, 0.12] }, 6, 28);
    for (let i = 0; i < 5; i++) pb.box('rust', 0x3e3632, [0.016, 0.004, 0.5], { at: [cx - 0.2 + i * 0.1, LOW_FLOOR + 0.002, cz] });
    pb.cyl('soot', 0x0c0e0e, 0.26, 0.26, 0.002, { at: [cx, LOW_FLOOR + 0.0008, cz] }, 24);
  }

  // ---- The raised walkway round three quarters (top, inner face with the inflow and outflow mouths, the two end faces).
  {
    const n = 96;
    pb.add('concrete', 0x948e84, ringBand(W.r0, W.r1 + 0.02, W.a0, W.a1, W.top, n, tc));
    const slotHalf = Math.asin(OUTFLOW_SLOT.w / 2 / W.r0);
    const inHalf = Math.asin((INFLOW.r + 0.03) / W.r0);
    const holes: ArcHole[] = [
      { a: OUTFLOW_SLOT.a, half: slotHalf, y0: OUTFLOW_SLOT.y0, y1: OUTFLOW_SLOT.y1 },
      { a: INFLOW.a, half: inHalf, y0: INFLOW.cy - INFLOW.r - 0.03, y1: INFLOW.cy + INFLOW.r + 0.03 },
    ];
    const shade = (y: number): number => 1 - 0.3 * THREE.MathUtils.smoothstep(0.4, 0.02, y);
    pb.add('brick', 0x8e867a, arcFace(W.r0, W.a0, W.a1, [LOW_FLOOR, OUTFLOW_SLOT.y0, OUTFLOW_SLOT.y1, W.top], n, true, tb, holes, shade));
    pb.add('brick', 0x8e867a, radialFace(W.a0, W.r0, R, LOW_FLOOR, W.top, -1, tb));
    pb.add('brick', 0x8e867a, radialFace(W.a1, W.r0, R, LOW_FLOOR, W.top, 1, tb));
    // A coping of iron angle along the walkway's inner edge (the edge reads from the low ring and from above).
    const lip = arcFace(W.r0 - 0.012, W.a0, W.a1, [W.top - 0.03, W.top + 0.006], n, true, 1);
    pb.add('rust', 0x6a5a4c, lip);
    pb.add('rust', 0x6a5a4c, ringBand(W.r0 - 0.012, W.r0 + 0.03, W.a0, W.a1, W.top + 0.006, n, 1));
    // Colliders: segments along the span (the face is the box's inner side).
    const m = 54;
    for (let i = 0; i < m; i++) {
      const a0 = W.a0 + ((W.a1 - W.a0) * i) / m;
      const a1 = W.a0 + ((W.a1 - W.a0) * (i + 1)) / m;
      const am = (a0 + a1) / 2;
      // Wide enough to close the joints at the outer edge (each box's inner side is a chord tangent at r0).
      const half = (R + 0.1) * Math.tan((a1 - a0) / 2) + 0.01;
      const rm = (W.r0 + R + 0.1) / 2;
      const [x, z] = arenaPoint(rm, am);
      k.yawBox([x, (FOOT + W.top) / 2, z], [half, (W.top - FOOT) / 2, (R + 0.1 - W.r0) / 2], am, 'arena_walkway', 'concrete');
    }
    // The end faces need a square end: a thin box on each end's line (the segments' corners there are cut on the slant).
    for (const [a, s] of [[W.a0, 1], [W.a1, -1]] as const) {
      const [x, z] = arenaPoint((W.r0 + R) / 2, a + s * 0.01);
      k.yawBox([x, (FOOT + W.top) / 2, z], [0.06, (W.top - FOOT) / 2, (R - W.r0) / 2], a, 'arena_walkway', 'concrete');
    }
  }
  // The outflow slot (east, under the entry): a dark mouth with bars and the sluice gate's iron frame over it.
  {
    const [x, z] = arenaPoint(W.r0, OUTFLOW_SLOT.a);
    const h = OUTFLOW_SLOT.y1 - OUTFLOW_SLOT.y0;
    pb.box('soot', 0x0a0c0c, [0.02, h, OUTFLOW_SLOT.w], { at: [x + 0.09, OUTFLOW_SLOT.y0 + h / 2, z] });
    for (const s of [-1, 1]) pb.box('brick', 0x6a6458, [0.1, h, 0.02], { at: [x + 0.05, OUTFLOW_SLOT.y0 + h / 2, z + s * (OUTFLOW_SLOT.w / 2 - 0.01)] });
    pb.box('brick', 0x6a6458, [0.1, 0.02, OUTFLOW_SLOT.w], { at: [x + 0.05, OUTFLOW_SLOT.y0 + 0.01, z] });
    pb.box('brick', 0x6a6458, [0.1, 0.02, OUTFLOW_SLOT.w], { at: [x + 0.05, OUTFLOW_SLOT.y1 - 0.01, z] });
    for (let i = 0; i < 9; i++) pb.box('rust', 0x4a3e36, [0.016, h, 0.016], { at: [x + 0.012, OUTFLOW_SLOT.y0 + h / 2, z - OUTFLOW_SLOT.w / 2 + 0.06 + i * ((OUTFLOW_SLOT.w - 0.12) / 8)] });
    // The sluice gate: an iron plate raised over the slot in its channel irons (valve A lowers it, P5-027).
    pb.box('rust', 0x6a5444, [0.02, 0.2, OUTFLOW_SLOT.w + 0.06], { at: [x - 0.012, OUTFLOW_SLOT.y1 + 0.12, z] });
    for (const s of [-1, 1]) pb.box('steel', 0x4e5256, [0.03, W.top - OUTFLOW_SLOT.y0 - 0.02, 0.03], { at: [x - 0.015, (OUTFLOW_SLOT.y0 + W.top) / 2, z + s * (OUTFLOW_SLOT.w / 2 + 0.05)] });
    for (let i = 0; i < 6; i++) pb.sphere('steel', 0x5a4a40, 0.006, { at: [x - 0.023, OUTFLOW_SLOT.y1 + 0.06 + (i % 2) * 0.12, z - 0.3 + Math.floor(i / 2) * 0.3] }, 5);
    // A slime tongue on the floor in front where the water leaves.
    pb.box('slime', 0x3e4a38, [0.36, 0.002, OUTFLOW_SLOT.w - 0.1], { at: [x - 0.18, LOW_FLOOR + 0.001, z] });
  }
  // The inflow culvert (west): a round iron mouth through the walkway's face, its grate closed until valve B opens it.
  {
    const [x, z] = arenaPoint(W.r0, INFLOW.a);
    const rot: V3 = [0, 0, HALF_PI];
    pb.cyl('rust', 0x6a4a3a, INFLOW.r + 0.03, INFLOW.r + 0.03, 0.06, { at: [x + 0.02, INFLOW.cy, z], rot }, 22);
    pb.cyl('soot', 0x0a0c0c, INFLOW.r, INFLOW.r, 0.02, { at: [x - 0.02, INFLOW.cy, z], rot }, 22);
    pb.torus('rust', 0x5a3e30, INFLOW.r + 0.015, 0.015, { at: [x + 0.052, INFLOW.cy, z], rot: [0, HALF_PI, 0] }, 6, 24);
    for (let i = 0; i < 5; i++) {
      const zz = z - INFLOW.r * 0.8 + i * ((INFLOW.r * 1.6) / 4);
      const hh = 2 * Math.sqrt(Math.max(0, INFLOW.r * INFLOW.r - (zz - z) ** 2));
      pb.box('rust', 0x3e3632, [0.016, hh, 0.016], { at: [x + 0.05, INFLOW.cy, zz] });
    }
    // Green slime down from its lip and a fan of silt on the floor in front.
    pb.sphere('slime', 0x5a6a4a, 0.06, { at: [x + 0.06, INFLOW.cy - INFLOW.r - 0.01, z], scale: [0.5, 0.35, 1.8] }, 8);
    pb.box('dust', 0x3a3428, [0.6, 0.002, 0.8], { at: [x + 0.32, LOW_FLOOR + 0.001, z] });
  }

  // ---- Ramps (radial) from the walkway's inner edge down to the low ring, with stepped fills under them.
  for (const rp of RAMPS) {
    const run = W.r0 - rp.rIn;
    const rise = W.top - LOW_FLOOR;
    const len = Math.hypot(run, rise);
    const ang = Math.atan2(rise, run);
    const t = 0.06;
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rp.a);
    // Its local +z runs out along the radius: a turn about local x by -ang lifts the outer (+z) end.
    const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -ang);
    const q = qYaw.clone().multiply(qTilt);
    const rm = (W.r0 + rp.rIn) / 2;
    const [x, z] = arenaPoint(rm, rp.a);
    const y = (W.top + LOW_FLOOR) / 2 - t / 2 / Math.cos(ang);
    colliders.push({ shape: 'box', pos: [x, y, z], half: [rp.w / 2, t / 2, len / 2 + 0.01], rot: [q.x, q.y, q.z, q.w], tag: rp.id, surface: 'concrete' });
    // P5-099: a solid wedge under the whole slab, its top on the slab's underside and its foot under the floor. The stepped
    // fills below leave the slab's low quarter open (the first fill is under a centimetre) and gaps between them, and the
    // brick side faces are drawn only: a knocked back rat slid in under the ramp's foot and the camera went into its tunnel
    // framing in Gonzo's fight (gonzo_cam).
    {
      const T = 0.8;
      const d = t / 2 + T / 2;
      colliders.push({ shape: 'box', pos: [x + Math.sin(rp.a) * Math.sin(ang) * d, y - Math.cos(ang) * d, z + Math.cos(rp.a) * Math.sin(ang) * d], half: [rp.w / 2, T / 2, len / 2 + 0.01], rot: [q.x, q.y, q.z, q.w], tag: `${rp.id}_under`, surface: 'concrete' });
    }
    const g = tiledBox(rp.w, t, len + 0.02, tc);
    g.applyQuaternion(q);
    pb.add('concrete', 0x8a847a, g, { at: [x, y, z] });
    // Cleats across it (grip for wet paws), a centimetre proud.
    for (let i = 1; i < 7; i++) {
      const u = i / 7;
      const [cxp, czp] = arenaPoint(rp.rIn + run * u, rp.a);
      const cl = new THREE.BoxGeometry(rp.w - 0.08, 0.008, 0.02);
      cl.applyQuaternion(q);
      pb.add('wood', 0x6a5644, cl, { at: [cxp, LOW_FLOOR + rise * u + 0.004, czp] });
    }
    // Under it: stepped brick fills, each under the slab (no rat or camera gets under the ramp), and its brick side faces.
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const ra = rp.rIn + (run * (i + 0.15)) / steps;
      const rb = rp.rIn + (run * (i + 1)) / steps;
      const h = LOW_FLOOR + rise * ((i + 0.15) / steps) - 0.03;
      if (h <= LOW_FLOOR + 0.01) continue;
      const [fx, fz] = arenaPoint((ra + rb) / 2, rp.a);
      k.yawBox([fx, (FOOT + h) / 2, fz], [rp.w / 2 - 0.01, (h - FOOT) / 2, (rb - ra) / 2], rp.a, `${rp.id}_fill`, 'concrete');
    }
    for (const s of [-1, 1]) {
      const side = new THREE.BufferGeometry();
      const [ax, az] = arenaPoint(rp.rIn, rp.a);
      const [bx, bz] = arenaPoint(W.r0, rp.a);
      const ox = Math.cos(rp.a) * (s * (rp.w / 2 - 0.002));
      const oz = -Math.sin(rp.a) * (s * (rp.w / 2 - 0.002));
      side.setAttribute('position', new THREE.Float32BufferAttribute([ax + ox, LOW_FLOOR, az + oz, bx + ox, LOW_FLOOR, bz + oz, bx + ox, W.top - t, bz + oz], 3));
      side.setAttribute('normal', new THREE.Float32BufferAttribute([ox, 0, oz, ox, 0, oz, ox, 0, oz].map((v) => v / (rp.w / 2)), 3));
      side.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, run / tb, 0, run / tb, rise / tb], 2));
      pb.add('brick', 0x7e766a, fixWinding(side));
    }
  }

  await ctx.slice?.();

  // ---- The platform ring over the gap: five iron platforms on pillars, each its own group (P5-027 sinks them).
  const platforms = new Map<string, THREE.Group>();
  const platGeos: THREE.BufferGeometry[] = [];
  for (const [i, p] of PLATFORMS.entries()) {
    const [x, z] = platformAt(p);
    const ppb = new ConnectorKit().pb;
    const plateY = p.top - PLATFORM.plate / 2;
    ppb.cyl('rust', 0x7a6050, PLATFORM.radius, PLATFORM.radius, PLATFORM.plate, { at: [0, plateY, 0] }, 28);
    ppb.torus('rust', 0x6a5444, PLATFORM.radius - 0.01, 0.012, { at: [0, p.top - 0.004, 0], rot: [HALF_PI, 0, 0] }, 5, 32);
    // A tread of welded bars across the plate (a grip, flush within a centimetre), rivets round the rim.
    for (let j = -3; j <= 3; j++) {
      const len = 2 * Math.sqrt(Math.max(0, (PLATFORM.radius - 0.06) ** 2 - (j * 0.11) ** 2));
      ppb.box('steel', 0x5e5450, [0.014, 0.006, len], { at: [j * 0.11, p.top + 0.003, 0], rot: [0, p.a + 0.3 * i, 0] });
    }
    for (let j = 0; j < 12; j++) {
      const a = (j / 12) * TAU;
      ppb.sphere('steel', 0x4a4038, 0.008, { at: [Math.sin(a) * (PLATFORM.radius - 0.035), p.top + 0.001, Math.cos(a) * (PLATFORM.radius - 0.035)], scale: [1, 0.6, 1] }, 5);
    }
    // The pillar, its brackets under the plate and its footing on the floor.
    const ph = plateY - PLATFORM.plate / 2 - LOW_FLOOR;
    ppb.cyl('rust', 0x6a5444, PLATFORM.pillar, PLATFORM.pillar + 0.01, ph, { at: [0, LOW_FLOOR + ph / 2, 0] }, 14);
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * TAU + 0.4;
      ppb.box('rust', 0x5e4a3c, [0.02, 0.12, 0.26], { at: [Math.sin(a) * 0.15, plateY - PLATFORM.plate / 2 - 0.06, Math.cos(a) * 0.15], rot: [0, a, 0] });
    }
    ppb.cyl('concrete', 0x6a6458, 0.16, 0.18, 0.06, { at: [0, LOW_FLOOR + 0.03, 0] }, 14);
    // Slime and rust where the floods reached on the pillar.
    ppb.cyl('slime', 0x4e5a44, PLATFORM.pillar + 0.004, PLATFORM.pillar + 0.004, 0.05, { at: [0, ARENA_STAIN + 0.01, 0] }, 14);
    const grp = new THREE.Group();
    grp.name = p.id;
    grp.position.set(x, 0, z);
    for (const [mat, geo] of ppb.build()) {
      platGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = castsShadow(mat);
      m.receiveShadow = true;
      m.name = `${p.id}_${mat}`;
      if (litMaterial(m.material) && !(m.material as THREE.Material).transparent) {
        m.userData['bake'] = 'target';
        m.userData['bakeTess'] = ARENA_BAKE.tess;
        m.userData['bakeBudget'] = { group: 'arena', max: ARENA_BAKE.budget };
      }
      grp.add(m);
    }
    root.add(grp);
    drawn.push(grp);
    platforms.set(p.id, grp);
    colliders.push({ shape: 'cylinder', pos: [x, plateY, z], halfHeight: PLATFORM.plate / 2, radius: PLATFORM.radius, tag: p.id, surface: 'metal' });
    // P5-027: the pillar on its own tag (phase 3 moves the plate by its id, `RegionPhysicsApi.moveStatic` moves a tag's first).
    colliders.push({ shape: 'cylinder', pos: [x, LOW_FLOOR + (plateY - PLATFORM.plate / 2) / 2, z], halfHeight: (plateY - PLATFORM.plate / 2 - LOW_FLOOR) / 2, radius: PLATFORM.pillar + 0.01, tag: `${p.id}_pillar`, surface: 'metal' });
  }

  // ---- The overhead pipe (route C): a balance pipe east to west on two iron stands, hung from the slab between them.
  const PT = overPipeTop();
  for (const s of [STANDS.east, STANDS.west]) {
    k.solid([s.x0, W.top, s.z0], [s.x1, PT, s.z1], 'rust', 0, { tag: 'arena_stand', surface: 'metal', draw: false });
    const w = s.x1 - s.x0;
    const d = s.z1 - s.z0;
    pb.add('rust', 0x8a7058, tiledBox(w, PT - W.top, d, 0.5), { at: [(s.x0 + s.x1) / 2, (W.top + PT) / 2, (s.z0 + s.z1) / 2] });
    // A riveted cap plate and a band of rivets down each corner.
    pb.box('rust', 0x6a5444, [w + 0.02, 0.012, d + 0.02], { at: [(s.x0 + s.x1) / 2, PT - 0.006, (s.z0 + s.z1) / 2] });
    for (let j = 0; j < 5; j++) for (const zz of [s.z0 - 0.002, s.z1 + 0.002]) pb.sphere('steel', 0x4a4038, 0.007, { at: [s.x0 + 0.08 + j * ((w - 0.16) / 4), PT - 0.04, zz] }, 5);
  }
  conduit(k, { id: 'arena_pipe', a: [OVER_PIPE_ENDS.east, OVER_PIPE.y, OVER_PIPE.z], b: [OVER_PIPE_ENDS.west, OVER_PIPE.y, OVER_PIPE.z], r: OVER_PIPE.r, surface: 'metal', seed: 29 });
  for (let x = OVER_PIPE_ENDS.east - 1.4; x > OVER_PIPE_ENDS.west + 0.8; x -= 1.6) {
    pb.cyl('steel', 0x6a6e72, 0.004, 0.004, TOP - OVER_PIPE.y, { at: [x, (TOP + OVER_PIPE.y) / 2, OVER_PIPE.z] }, 6);
    pb.torus('steel', 0x6a6e72, OVER_PIPE.r + 0.004, 0.003, { at: [x, OVER_PIPE.y, OVER_PIPE.z], rot: [0, HALF_PI, 0] }, 4, 16);
  }
  // The east pole up onto the east stand (lagged: grippy), against the wall.
  const se = STANDS.east;
  verticalClimb(k, {
    id: 'arena_pole',
    foot: [EAST_POLE.x, W.top, EAST_POLE.z],
    top: [EAST_POLE.x, PT, EAST_POLE.z],
    drawTop: PT + 0.14,
    r: EAST_POLE.r,
    wall: [1, 0],
    exit: [(se.x0 + se.x1) / 2 - 0.1, PT, (se.z0 + se.z1) / 2],
    arc: { mid: -HALF_PI + 0.35, half: (70 * Math.PI) / 180 },
    lagging: true,
    seed: 23,
  });
  // The west stand's junk steps down to the walkway: two crates on a pallet, a beer crate's rope tie.
  for (const [i, st] of WEST_STEPS.entries()) {
    k.solid([st.x - st.w / 2, W.top, st.z - st.d / 2], [st.x + st.w / 2, st.top, st.z + st.d / 2], 'wood', 0, { tag: 'arena_steps', surface: 'wood', draw: false });
    const tint = [0x9a8068, 0x8a7058][i % 2] as number;
    pb.add('wood', tint, tiledBox(st.w, st.top - W.top - 0.004, st.d, 0.4), { at: [st.x, (W.top + st.top) / 2, st.z], rot: [0, 0.03 * (i ? 1 : -1), 0] });
    // Slats on its sides (a crate, not a block).
    for (let j = 1; j < 4; j++) pb.box('wood', 0x6a5644, [st.w + 0.006, 0.02, st.d + 0.006], { at: [st.x, W.top + ((st.top - W.top) * j) / 4, st.z] });
  }

  await ctx.slice?.();

  // ---- The valves: iron wheels on wall pipes over the walkway, a painted ring where the rat stands to turn one.
  const wheels = new Map<string, THREE.Group>();
  const wheelGeos: THREE.BufferGeometry[] = [];
  const interactables: Interactable[] = [];
  const presses = new Map<string, number>();
  const opened = new Set<string>();
  // P5-103: how far each shut wheel was turned when it was let go (0..1 of the hold): the next hold goes on from there.
  const turned = new Map<string, number>();
  const valveHook: { fn: ValveHook | null } = { fn: null };
  for (const v of VALVES) {
    const out = R - VALVE.wallOut;
    const [wx, wz] = arenaPoint(out, v.a);
    const [px, pz] = arenaPoint(R - 0.04, v.a);
    // The stub out of the wall (radial), the trunk pipe up the wall into the slab, its brackets.
    const qStub = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.sin(v.a), 0, Math.cos(v.a)));
    const e = new THREE.Euler().setFromQuaternion(qStub);
    pb.cyl('rust', 0x7a5a48, 0.03, 0.03, VALVE.wallOut + 0.04, { at: [(wx + px) / 2, VALVE.wheelY, (wz + pz) / 2], rot: [e.x, e.y, e.z] }, 14);
    pb.cyl('rust', 0x7a5a48, 0.045, 0.045, TOP - VALVE.wheelY + 0.04, { at: [px, (TOP + VALVE.wheelY) / 2, pz] }, 16);
    pb.sphere('rust', 0x6a4a3a, 0.05, { at: [px, VALVE.wheelY, pz] }, 12);
    for (const y of [1.2, 1.9, 2.6]) pb.torus('steel', 0x5a5e62, 0.05, 0.005, { at: [px, y, pz], rot: [HALF_PI, 0, 0] }, 4, 16);
    colliders.push({ shape: 'cylinder', pos: [px, (W.top + TOP) / 2, pz], halfHeight: (TOP - W.top) / 2, radius: 0.05, tag: `${v.id}_pipe`, surface: 'metal' });
    // The wheel (its own group, turned about the stub's axis): rim, four spokes, the hub; red enamel worn to the iron.
    const wpb = new ConnectorKit().pb;
    wpb.torus('enamel', 0xa0382a, VALVE.wheelR, 0.011, {}, 6, 26);
    for (let j = 0; j < 4; j++) wpb.box('enamel', 0x8a3024, [0.008, 2 * VALVE.wheelR, 0.008], { rot: [0, 0, (j * Math.PI) / 4] });
    wpb.cyl('steel', 0x5a5e62, 0.02, 0.02, 0.03, { rot: [HALF_PI, 0, 0] }, 12);
    for (let j = 0; j < 6; j++) {
      const a = (j / 6) * TAU;
      wpb.sphere('rust', 0x6a4a3a, 0.012, { at: [Math.cos(a) * VALVE.wheelR, Math.sin(a) * VALVE.wheelR, 0], scale: [1, 1, 0.7] }, 6);
    }
    const grp = new THREE.Group();
    grp.name = `${v.id}_wheel`;
    grp.position.set(wx, VALVE.wheelY, wz);
    grp.rotation.set(0, v.a, 0);
    const spin = new THREE.Group();
    spin.name = `${v.id}_spin`;
    grp.add(spin);
    for (const [mat, geo] of wpb.build()) {
      wheelGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = `${v.id}_wheel_${mat}`;
      spin.add(m);
    }
    root.add(grp);
    drawn.push(grp);
    wheels.set(v.id, spin);
    colliders.push({ shape: 'box', pos: [wx, VALVE.wheelY, wz], half: [VALVE.wheelR + 0.01, VALVE.wheelR + 0.01, 0.05], rot: (() => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.a);
      return [q.x, q.y, q.z, q.w] as [number, number, number, number];
    })(), tag: `${v.id}_wheel`, surface: 'metal' });
    // The painted ring on the walkway where the rat stands (a worn yellow, the gang's mark for "turn here").
    const [rx, rz] = arenaPoint(VALVE.promptR, v.a);
    // Worn: in arcs with gaps where the paint came off.
    for (let j = 0; j < 5; j++) {
      const a0 = (j / 5) * TAU + 0.25 * rnd(j, 17);
      const ring = new THREE.RingGeometry(0.155, 0.172, 10, 1, a0, (TAU / 5) * (0.55 + 0.3 * rnd(j, 19)));
      ring.rotateX(-HALF_PI);
      pb.add('paint', 0x8a7432, ring, { at: [rx, W.top + 0.0015, rz] });
    }
    // An iron tag on the trunk pipe (no text: the colour tells them apart, the sluice is A).
    pb.box('paint', v.id === 'valve_a' ? 0xc8b040 : 0x4a8ab0, [0.06, 0.04, 0.004], { at: [px - Math.sin(v.a) * 0.05, VALVE.wheelY + 0.18, pz - Math.cos(v.a) * 0.05], rot: [0, v.a, 0] });
    presses.set(v.id, 0);
    // P5-027: interact held 3 s turns the wheel (1.5 turns over the hold, it stays where a let go leaves it); the hazards hear
    // the start, the progress, a cancel and the open (`valveHook`). An open valve offers no prompt. P5-103: the turn stays too:
    // a hold after a let go goes on from where the wheel stands (the 3 s are held time in all, not one unbroken hold).
    let base = 0;
    interactables.push({
      id: v.id,
      kind: 'generic',
      pos: valvePrompt(v),
      radius: VALVE.reach,
      prompt: 'Hold to turn',
      enabled: () => !opened.has(v.id),
      // P5-096: Haru is drawn on the walkway in front of the wheel with his forepaws on its low rim while the hold runs.
      turn: { at: [wx, VALVE.wheelY, wz], normal: [-Math.sin(v.a), -Math.cos(v.a)] },
      hold: {
        seconds: VALVE_HOLD.seconds,
        resume: () => turned.get(v.id) ?? 0,
        start: () => {
          presses.set(v.id, (presses.get(v.id) ?? 0) + 1);
          const k0 = turned.get(v.id) ?? 0;
          base = spin.rotation.z + k0 * VALVE_HOLD.turns * TAU;
          valveHook.fn?.(v.id, 'start', k0);
        },
        step: (k: number) => {
          spin.rotation.z = base - k * VALVE_HOLD.turns * TAU;
          valveHook.fn?.(v.id, 'step', k);
        },
        cancel: (k: number) => {
          turned.set(v.id, k);
          valveHook.fn?.(v.id, 'cancel', k);
        },
      },
      use: () => {
        turned.delete(v.id);
        opened.add(v.id);
        valveHook.fn?.(v.id, 'open', 1);
      },
    });
  }

  // ---- The ceiling: a slab over the arena with the grate's hole in the middle, brick ribs radiating under it.
  {
    const g = ARENA_GRATE;
    const hole = [g.x - g.w / 2, g.z - g.d / 2, g.x + g.w / 2, g.z + g.d / 2] as const;
    for (const [x0, z0, x1, z1] of slabAround(cx - R - T, cz - R - T, cx + R + T, cz + R + T, [hole])) k.solid([x0, TOP, z0], [x1, TOP + SLAB, z1], 'soot', 0x7e7a76, { tag: 'arena_slab' });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      const r0 = 0.9;
      const [x, z] = arenaPoint((r0 + R) / 2, a);
      pb.box('wallbrick', 0x8a8276, [0.2, 0.16, R - r0], { at: [x, TOP - 0.08, z], rot: [0, a, 0] });
    }
    // The grate: a short brick shaft through the slab, its bars, the storm's light over them (the sky panel), a lid collider.
    const y0 = TOP + SLAB;
    const y1 = TOP + g.depth;
    const t = 0.08;
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2 - t], [g.x + g.w / 2 + t, y1, g.z - g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z + g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2 + t], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2], [g.x - g.w / 2, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x + g.w / 2, y0 - 0.02, g.z - g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    for (let i = 0; i < 8; i++) pb.box('rust', 0x3e3a36, [0.022, 0.026, g.d + 0.04], { at: [g.x - g.w / 2 + 0.05 + (i / 7) * (g.w - 0.1), y1 - 0.013, g.z] });
    pb.box('rust', 0x3e3a36, [g.w + 0.04, 0.03, 0.03], { at: [g.x, y1 - 0.015, g.z - g.d / 2] });
    pb.box('rust', 0x3e3a36, [g.w + 0.04, 0.03, 0.03], { at: [g.x, y1 - 0.015, g.z + g.d / 2] });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.d), skyMat);
    panel.rotation.x = HALF_PI;
    panel.position.set(g.x, y1 + 0.06, g.z);
    panel.name = 'drains_sky';
    panel.userData['reflectCard'] = false;
    geosOwn.push(panel.geometry);
    drawn.push(panel);
    root.add(panel);
    k.solid([g.x - g.w / 2 - 0.1, y1, g.z - g.d / 2 - 0.1], [g.x + g.w / 2 + 0.1, y1 + 0.3, g.z + g.d / 2 + 0.1], 'soot', 0, { draw: false, tag: 'grate_lid' });
  }

  // ---- The entry tunnel from the yard's west wall: its floor up from the deck to the walkway, walls, roof (its own parts,
  // never culled: it is seen from the yard and from the arena).
  const tk = new ConnectorKit();
  {
    const z0 = ENTRY.z0;
    const z1 = ENTRY.z1;
    const xIn = ENTRY_INNER_X - 0.02;
    // Floor: flat at the walkway's height from the arena to the ramp, the ramp down to the deck at the doorway.
    tk.solid([xIn, FOOT, z0], [ENTRY.rampX, W.top, z1], 'brick', 0x8e867a, { tag: 'arena_tunnel', surface: 'concrete' });
    {
      const run = ENTRY.x1 - ENTRY.rampX;
      const rise = W.top - DECK;
      const len = Math.hypot(run, rise);
      const ang = Math.atan2(rise, run);
      // Rising toward -x: a turn about +z by -ang lifts the box's -x end.
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -ang);
      const t = 0.06;
      const mx = (ENTRY.rampX + ENTRY.x1) / 2;
      const y = (W.top + DECK) / 2 - t / 2 / Math.cos(ang);
      tk.colliders.push({ shape: 'box', pos: [mx, y, (z0 + z1) / 2], half: [len / 2 + 0.01, t / 2, (z1 - z0) / 2], rot: [q.x, q.y, q.z, q.w], tag: 'arena_tunnel_ramp', surface: 'concrete' });
      const g = tiledBox(len + 0.02, t, z1 - z0, tc);
      g.applyQuaternion(q);
      tk.pb.add('concrete', 0x8a847a, g, { at: [mx, y, (z0 + z1) / 2] });
      tk.solid([ENTRY.rampX, FOOT, z0], [ENTRY.x1, DECK - 0.01, z1], 'concrete', 0, { draw: false, tag: 'arena_tunnel_fill' });
    }
    // Walls either side (from the arena's wall through the yard's wall), the roof, a soot band and a cold drip line.
    const w = 0.3;
    tk.solid([xIn - 0.02, FOOT, z0 - w], [ENTRY.x1, ENTRY.top + 0.3, z0], 'wallbrick', 0x968c80, { tag: 'arena_tunnel', surface: 'concrete' });
    tk.solid([xIn - 0.02, FOOT, z1], [ENTRY.x1, ENTRY.top + 0.3, z1 + w], 'wallbrick', 0x968c80, { tag: 'arena_tunnel', surface: 'concrete' });
    tk.solid([xIn - 0.02, ENTRY.top, z0], [ENTRY.x1, ENTRY.top + 0.3, z1], 'soot', 0x6a6864, { tag: 'arena_tunnel_roof' });
    // A lintel of old rails over the mouth on the arena side, an olive rag on a nail (the gang's door).
    tk.pb.box('rust', 0x5a4a40, [0.04, 0.06, z1 - z0 + 0.3], { at: [xIn - 0.02, ENTRY.top - 0.03, (z0 + z1) / 2] });
    tk.pb.box('cloth', 0x3e3d22, [0.004, 0.1, 0.05], { at: [xIn - 0.024, ENTRY.top - 0.12, z1 + 0.08], rot: [0.08, 0, 0.05] });
    tk.pb.box('dust', 0x3a3428, [1.3, 0.002, 0.3], { at: [(xIn + ENTRY.rampX) / 2 + 0.2, W.top + 0.001, (z0 + z1) / 2 + 0.05] });
  }

  // ---- Lighter lamps by the valves: a stick out of the wall, a lighter burning in a wire cage hung from it (warm, the gem
  // reads them; the valves read in their pools).
  const flameGeo = new THREE.SphereGeometry(0.008, 8, 6);
  geosOwn.push(flameGeo);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(1.6) });
  matsOwn.push(flameMat);
  const lamps: Array<{ light: THREE.PointLight; p: Practical; cd: number; seed: number; flame: THREE.Mesh }> = [];
  for (const L of ARENA_LAMPS) {
    const [lx, lz] = arenaPoint(R - 0.26, L.a);
    const [sx, sz] = arenaPoint(R - 0.005, L.a);
    const cageTop = L.y + 0.035;
    const cageBot = L.y - 0.085;
    const armY = cageTop + 0.12;
    pb.tube('steel', 0x7a7a7a, [[lx, armY, lz], [lx, cageTop, lz]], 0.0015, undefined, 4, 4);
    pb.torus('steel', 0x7a7a7a, 0.03, 0.0015, { at: [lx, cageTop, lz], rot: [HALF_PI, 0, 0] }, 4, 16);
    pb.cyl('metal', 0x8a7a50, 0.032, 0.032, 0.006, { at: [lx, cageBot, lz] }, 14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4;
      pb.cyl('steel', 0x7a7a7a, 0.0014, 0.0014, cageTop - cageBot, { at: [lx + Math.sin(a) * 0.03, (cageTop + cageBot) / 2, lz + Math.cos(a) * 0.03] }, 4);
    }
    pb.box('plastic', 0xc83a2c, [0.024, 0.06, 0.012], { at: [lx, cageBot + 0.033, lz] });
    pb.box('metal', 0xb0b0b0, [0.024, 0.01, 0.013], { at: [lx, cageBot + 0.068, lz] });
    // The stick: driven into a joint of the wall, out over the walkway.
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(lx - sx, 0, lz - sz).normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    pb.cyl('wood', 0x6a5440, 0.008, 0.008, Math.hypot(lx - sx, lz - sz) + 0.02, { at: [(lx + sx) / 2, armY, (lz + sz) / 2], rot: [e.x, e.y, e.z] }, 8);
    pb.box('cloth', 0x5b5a2e, [0.004, 0.09, 0.05], { at: [(lx + 2 * sx) / 3, armY - 0.06, (lz + 2 * sz) / 3], rot: [0.05, L.a, 0.08] });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.scale.set(1, 1.9, 1);
    flame.position.set(lx, L.y, lz);
    flame.name = `${L.id}_flame`;
    drawn.push(flame);
    root.add(flame);
    const [ix, iz] = arenaPoint(R - 0.4, L.a);
    const light = new THREE.PointLight(LIGHTS.lamp.color, L.cd, L.dist, 1.7);
    light.name = L.id;
    light.position.set(ix, L.y + 0.03, iz);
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

  // ---- The grate's cold spot on the centre, its shaft, the storm through it (drips), render only fills.
  const volumes: LightVolume[] = [];
  const drips: DripEmitter[] = [];
  {
    const L = LIGHTS.grate;
    const s = new THREE.SpotLight(L.color, L.cd, L.dist, L.angle, 0.7, 1.4);
    s.name = 'arena_grate';
    s.position.set(ARENA_GRATE.x, TOP + 0.6, ARENA_GRATE.z);
    s.target.position.set(ARENA_GRATE.x, LOW_FLOOR, ARENA_GRATE.z + 0.15);
    s.castShadow = false;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: L.cd, minOn: 1 });
    volumes.push({ id: 'arena_grate', ...SHAFT, from: [ARENA_GRATE.x, TOP + 0.3, ARENA_GRATE.z], half: [ARENA_GRATE.w / 2 - 0.03, ARENA_GRATE.d / 2 - 0.03], light: s, lightBase: L.cd });
    const fall = TOP + 0.28 - (LOW_FLOOR + ARENA_WATER.dry);
    drips.push({ id: 'arena_storm_a', pos: [ARENA_GRATE.x - 0.18, TOP + 0.28, ARENA_GRATE.z - 0.1], height: fall, rate: 1 / 1.8, rain: 3.0, heavy: 2.2, lanes: 3, spread: 0.3, lanesRain: 2, ring: 0.05, sfx: 'sfx_drip_gutter' });
    drips.push({ id: 'arena_storm_b', pos: [ARENA_GRATE.x + 0.2, TOP + 0.28, ARENA_GRATE.z + 0.15], height: fall, rate: 1 / 2.2, weather: 'wet', rain: 2.6, heavy: 2.4, lanes: 3, spread: 0.3, lanesRain: 1, ring: 0.05, stream: 'heavy', sfx: 'sfx_drip_gutter' });
    // Leaks round the slab and the inflow's weep.
    drips.push({ id: 'arena_leak_ne', pos: [cx + 3.1, TOP - 0.02, cz - 3.9], height: TOP - 0.02 - LOW_FLOOR, rate: 1 / 3.6, ring: 0.04, rain: 1.5, sfx: 'sfx_drip_pipe' });
    const [ix, iz] = arenaPoint(W.r0 - 0.06, INFLOW.a);
    drips.push({ id: 'arena_inflow', pos: [ix, INFLOW.cy - INFLOW.r, iz], height: INFLOW.cy - INFLOW.r - LOW_FLOOR, rate: 1.4, lanes: 2, spread: 0.08, ring: 0.05, rain: 1.4, sfx: 'sfx_drip_pipe' });
  }
  for (const f of FILLS) {
    const l = new THREE.PointLight(0x8fb4d8, f.cd, f.dist, 1.0);
    l.position.set(f.x, f.y, f.z);
    l.name = 'arena_fill';
    l.castShadow = false;
    l.userData['noLight'] = true;
    l.userData['bakeSkip'] = true;
    root.add(l);
  }

  // ---- Props: the junk piles (Gonzo's throws), the small detail, chains of pull tabs on the wall.
  const props: Placement[] = [];
  const smalls: Placement[] = [];
  const put = (list: Placement[], id: string, x: number, y: number, z: number, yaw: number, extra: Partial<Placement> = {}): void => {
    list.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  const pileKit: Array<[string, number, number, number, Partial<Placement>]> = [
    // id, along (m, round the pile's centre, tangent), out (m, radial), yaw, extra
    ['crate_wood', 0, 0.1, 0.2, { tint: 0x9a8a78 }],
    ['crate_beer', 0.42, 0.05, -0.3, { tint: 0x5b5a2e }],
    ['can_crushed', -0.32, -0.12, 0.7, {}],
    ['bottle_beer', 0.2, -0.28, 1.1, { rot: [HALF_PI, 0, 0] }],
    ['brick', -0.4, 0.15, 0.4, {}],
    ['brick', -0.5, -0.05, 1.3, {}],
    ['can_drink', 0.55, -0.25, 2.0, { rot: [HALF_PI, 0, 0] }],
    ['bucket', -0.15, 0.32, 0.6, { tint: 0x5b5a2e }],
  ];
  for (const [pi, jp] of JUNK_PILES.entries()) {
    const [px, pz] = arenaPoint(jp.r, jp.a);
    const tx = Math.cos(jp.a);
    const tz = -Math.sin(jp.a);
    const ox = Math.sin(jp.a);
    const oz = Math.cos(jp.a);
    for (const [j, [id, along, outR, yaw, extra]] of pileKit.entries()) {
      if (pi % 2 === 1 && j === 1) continue;
      put(props, id, px + tx * along + ox * outR, LOW_FLOOR, pz + tz * along + oz * outR, yaw + jp.a + pi, extra);
    }
    // A second crate on the first (a heap, not a row).
    put(props, 'cardboard_box', px + ox * 0.1, LOW_FLOOR + 0.25, pz + oz * 0.1, jp.a + 0.4, { scale: 0.6, tint: 0x8a7a62 });
  }
  // The small detail rule: caps, butts, tabs and coins on the walkway and the low ring, bones of the gang's meals.
  const S = (a: number, rr: number, y: number, id: string, yaw: number, tint?: number): void => {
    const [x, z] = arenaPoint(rr, a);
    put(smalls, id, x, y + 0.002, z, yaw, tint !== undefined ? { tint } : {});
  };
  const DEG = Math.PI / 180;
  const wy = W.top;
  S(84 * DEG, 6.1, wy, 'bottle_cap', 0.4, 0xc04030);
  S(96 * DEG, 6.6, wy, 'cigarette_butt', 1.2);
  S(110 * DEG, 6.2, wy, 'pull_tab', 2.1);
  S(128 * DEG, 6.5, wy, 'coin', 0.8);
  S(170 * DEG, 6.0, wy, 'cigarette_butt', 0.5);
  S(186 * DEG, 6.7, wy, 'bottle_cap', 1.7, 0xd8c040);
  S(208 * DEG, 6.3, wy, 'matchbox', 0.3);
  S(236 * DEG, 6.0, wy, 'cigarette_butt', 2.2);
  S(252 * DEG, 6.7, wy, 'pull_tab', 0.9);
  S(296 * DEG, 6.1, wy, 'bottle_cap', 2.6, 0x3a6ac0);
  S(310 * DEG, 6.75, wy, 'lighter', 1.1, 0x5b5a2e);
  S(60 * DEG, 6.4, wy, 'yakitori_skewer', 0.6);
  S(70 * DEG, 6.1, wy, 'bottle_cap', 1.4, 0x4a8a4a);
  S(30 * DEG, 4.2, LOW_FLOOR, 'can_crushed', 0.4);
  S(12 * DEG, 3.6, LOW_FLOOR, 'bottle_cap', 0.2, 0xc04030);
  S(350 * DEG, 5.2, LOW_FLOOR, 'cigarette_butt', 1.8);
  S(200 * DEG, 3.4, LOW_FLOOR, 'paper_ball', 0.9);
  S(140 * DEG, 2.6, LOW_FLOOR, 'bottle_cap', 1.0, 0xd8c040);
  S(60 * DEG, 2.2, LOW_FLOOR, 'pull_tab', 0.3);
  S(300 * DEG, 2.7, LOW_FLOOR, 'coin', 1.6);
  S(230 * DEG, 2.0, LOW_FLOOR, 'chopsticks', 2.4);
  S(100 * DEG, 3.6, LOW_FLOOR, 'cigarette_butt', 0.7);
  // On the platforms and the stands.
  for (const [i, p] of PLATFORMS.entries()) if (i % 2 === 0) S(p.a + 0.01, PLATFORM.r - 0.2, p.top, i ? 'bottle_cap' : 'cigarette_butt', i * 0.9, 0xc04030);
  put(smalls, 'pull_tab', (STANDS.east.x0 + STANDS.east.x1) / 2, PT + 0.002, OVER_PIPE.z + 0.12, 0.4);
  put(smalls, 'cigarette_butt', (STANDS.west.x0 + STANDS.west.x1) / 2, PT + 0.002, OVER_PIPE.z - 0.1, 1.3);
  put(smalls, 'bottle_cap', -4.45, DECK + 0.002, ARENA.cz + 0.12, 0.6, { tint: 0xd8c040 });
  put(smalls, 'cigarette_butt', -5.2, W.top + 0.002, ARENA.cz - 0.15, 2.0);
  // Pull-tab chains (the gang's trophies) strung along the wall over the walkway.
  const chainAt = (a0: number, a1: number, y: number, sag: number): void => {
    const pts: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      const [x, z] = arenaPoint(R - 0.03, a0 + (a1 - a0) * u);
      pts.push([x, y - sag * Math.sin(Math.PI * u), z]);
    }
    pb.tube('steel', 0x8a8c90, pts, 0.0015, undefined, 4, 24);
    for (let i = 1; i < 12; i++) {
      const p = pts[i] as V3;
      props.push({ id: 'pull_tab', pos: [p[0], p[1] - 0.018, p[2]], yaw: 0, rot: [HALF_PI * 0.95, 0, ((i * 0.7) % 1) - 0.5] });
    }
  };
  chainAt(150 * DEG, 172 * DEG, 1.55, 0.14);
  chainAt(196 * DEG, 218 * DEG, 1.6, 0.12);
  chainAt(60 * DEG, 78 * DEG, 1.5, 0.1);

  // ---- Charge scuffs: claw scrapes where he hit the walkway's face and the gap's wall, crumbled brick at their feet.
  const decals = new DecalBatch(24, [cx - R - 1, cz - R - 1]);
  const dl: DecalPlacement[] = [];
  for (const [i, s] of SCUFFS.entries()) {
    const rr = 'wall' in s && s.wall ? R - 0.004 : W.r0 - 0.004;
    const [x, z] = arenaPoint(rr, s.a);
    // The face looks at the centre: the decal faces -radial (yaw a + PI); rolled near level (a charge scrapes sideways).
    dl.push({ id: 'decal_scratch_marks', pos: [x, s.y, z], yaw: s.a + Math.PI, orient: 'wall', roll: -0.7 + 0.25 * rnd(i, 3), scale: 0.95 + 0.3 * rnd(i, 5) });
    dl.push({ id: 'decal_soot_smear', pos: [arenaPoint(rr - 0.001, s.a + 0.03)[0], s.y - 0.04, arenaPoint(rr - 0.001, s.a + 0.03)[1]], yaw: s.a + Math.PI, orient: 'wall', roll: 0.2, scale: 0.45, opacity: 0.6 });
    const [fx, fz] = arenaPoint(rr - 0.14, s.a);
    dl.push({ id: 'decal_plaster_crumble_dust', pos: [fx, LOW_FLOOR, fz], yaw: s.a * 3, scale: 1.4 });
    // Chips knocked off the brick, on the floor under the scrape.
    for (let j = 0; j < 3; j++) {
      const [bx, bz] = arenaPoint(rr - 0.06 - 0.1 * rnd(i * 7 + j, 11), s.a + (rnd(i * 5 + j, 13) - 0.5) * 0.06);
      pb.box('clay', [0x8e8476, 0x9a8f80, 0x7e766a][j % 3] as number, [0.03 + 0.02 * rnd(j, i), 0.014, 0.022], { at: [bx, LOW_FLOOR + 0.007, bz], rot: [0, rnd(i, j + 3) * 3, 0.1] });
    }
    // Something small knocked loose at the foot (the small detail rule).
    {
      const [qx, qz] = arenaPoint(rr - 0.3, s.a - 0.04);
      put(smalls, ['bottle_cap', 'cigarette_butt', 'pull_tab', 'paper_scrap'][i % 4] as string, qx, LOW_FLOOR + 0.002, qz, i * 1.3, i % 4 === 0 ? { tint: 0xc04030 } : {});
    }
    // The scrape itself bitten into the brick: a pale gouge (fresh brick under the grime) a few millimetres proud.
    const [gx, gz] = arenaPoint(rr - 0.003, s.a);
    pb.box('clay', 0xb8a890, [0.22, 0.012, 0.004], { at: [gx, s.y + 0.02, gz], rot: [0, s.a, 0.08] });
    pb.box('clay', 0xa89880, [0.16, 0.009, 0.004], { at: [gx, s.y - 0.04, gz], rot: [0, s.a, 0.05] });
  }
  // Wet and grime on the walkway and the low ring, Gonzo's olive paw marks round his ring.
  const g = (id: string, a: number, rr: number, y: number, yaw: number, scale: number): void => {
    const [x, z] = arenaPoint(rr, a);
    dl.push({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  };
  g('decal_grime_smudge', 1.75, 6.2, W.top + 0.002, 0.5, 0.8);
  g('decal_grime_smudge', 3.6, 6.4, W.top + 0.002, 1.5, 0.7);
  g('decal_olive_paw_marks', 2.4, 3.6, LOW_FLOOR, 1.0, 0.8);
  g('decal_olive_paw_marks', 0.6, 3.0, LOW_FLOOR, 2.2, 0.8);
  g('decal_olive_paw_marks', 4.4, 3.4, LOW_FLOOR, 0.3, 0.8);
  g('decal_puddle_oil', 3.0, 2.2, LOW_FLOOR, 0.6, 0.9);
  g('decal_cigarette_butts', 4.9, 6.2, W.top + 0.002, 1.2, 0.5);
  g('decal_water_ring', 2.0, 6.3, W.top + 0.002, 0.2, 0.5);
  decals.addAll(dl);
  await ctx.slice?.();
  const decalsBuilt = decals.build();
  drawn.push(decalsBuilt.group);
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());
  const batch = new PropBatch(propKit, { origin: [cx - R - 1, cz - R - 1], cell: 20 });
  batch.placeAll([...props, ...smalls]);
  // P7-361: the props' parts and merge spread over frames in a background build.
  await batch.prebuild(ctx.slice);
  const built = await batch.buildSliced(ctx.slice);
  await ctx.slice?.();
  drawn.push(built.group);
  root.add(built.group);
  disposers.push(() => built.dispose());
  // Keep the junk piles' bigger pieces' colliders (crates, buckets): the small things and the wall's tabs need none.
  const keep = (c: ColliderDesc): boolean => 'pos' in c && Math.hypot(c.pos[0] - cx, c.pos[2] - cz) < W.r0 - 0.1 && c.pos[1] < 0.6;
  colliders.push(...built.colliders.filter(keep));

  // ---- The water of the low ring: a dark glossy sheet the rising water lifts, and the flood current's cue sheet.
  const rippleTex = (() => {
    // Tileable ripples: a few plane waves with whole cycles across the tile, their slopes as the normal.
    const n = 128;
    const data = new Uint8Array(n * n * 4);
    const waves = [
      [3, 1, 0.5, 0.3],
      [-2, 4, 0.35, 1.7],
      [5, -3, 0.22, 2.9],
      [1, 7, 0.16, 4.1],
      [-7, -2, 0.12, 0.8],
    ] as const;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let gx = 0;
        let gy = 0;
        for (const [kx, ky, amp, ph] of waves) {
          const a = (TAU * (kx * i + ky * j)) / n + ph + rnd(i * 3 + j * 977, 1.3) * 0.15;
          const c = Math.cos(a) * amp;
          gx += c * kx;
          gy += c * ky;
        }
        const nx = -gx * 0.09;
        const ny = -gy * 0.09;
        const l = Math.hypot(nx, ny, 1);
        data.set([Math.round((nx / l) * 127.5 + 127.5), Math.round((ny / l) * 127.5 + 127.5), Math.round((1 / l) * 127.5 + 127.5), 255], (j * n + i) * 4);
      }
    }
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(WATER_SHEEN.repeat, WATER_SHEEN.repeat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.name = 'arena_water_ripple';
    t.needsUpdate = true;
    return t;
  })();
  disposers.push(() => rippleTex.dispose());
  const waterMat = new THREE.MeshStandardMaterial({ color: WATER_LOOK.color, roughness: WATER_LOOK.roughness, metalness: 0, emissive: 0x041012, emissiveIntensity: 0.4, transparent: true, opacity: WATER_LOOK.opacity.dry, depthWrite: true, normalMap: rippleTex, normalScale: new THREE.Vector2(0, 0) });
  matsOwn.push(waterMat);
  const sheetGeo = new THREE.CircleGeometry(R - 0.01, 96);
  sheetGeo.rotateX(-HALF_PI);
  geosOwn.push(sheetGeo);
  const sheet = new THREE.Mesh(sheetGeo, waterMat);
  sheet.name = 'arena_water';
  sheet.renderOrder = 2;
  sheet.receiveShadow = true;
  sheet.castShadow = false;
  sheet.userData['reflectCard'] = false;
  sheet.position.set(cx, LOW_FLOOR + ARENA_WATER.dry, cz);
  drawn.push(sheet);
  root.add(sheet);
  // The current's cues: shown with the current on and while the arena is drawn (`syncCurrent`, never in `drawn`).
  const flowView = new FlowView(root, [{ ...ARENA_FLOW, surface: LOW_FLOOR }], { alpha: 0.42, color: 0.36 });
  flowView.mesh.name = 'arena_current_cues';
  flowView.mesh.visible = false;
  flowView.mesh.userData['arenaCull'] = true;
  // P5-027: the foam line where the flood meets the walkway's face (its span) and the gap's wall, broken by a hashed alpha.
  const foamTex = (() => {
    const n = 64;
    const data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        // Clumps (smooth value noise on an 8 texel grid that wraps) with a fine grain: broken foam, gaps between the clumps.
        const a = rnd(i * 7 + j * 131, 3.1);
        const cell = 8;
        const cn = n / cell;
        const ci = Math.floor(i / cell);
        const cj = Math.floor(j / cell);
        const fx = (i % cell) / cell;
        const fy = (j % cell) / cell;
        const sx = fx * fx * (3 - 2 * fx);
        const sy = fy * fy * (3 - 2 * fy);
        const h = (x: number, y: number): number => rnd((x % cn) * 13 + (y % cn) * 57, 5.7);
        const top = h(ci, cj) + (h(ci + 1, cj) - h(ci, cj)) * sx;
        const bot = h(ci, cj + 1) + (h(ci + 1, cj + 1) - h(ci, cj + 1)) * sx;
        const b = top + (bot - top) * sy;
        const m = 0.8 * b + 0.2 * a;
        const v = Math.round(255 * THREE.MathUtils.smoothstep(m, 0.3, 0.75));
        data.set([v, v, v, 255], (j * n + i) * 4);
      }
    }
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(36, 36);
    // A data texture samples nearest by default: smooth it (close to the lens the foam read as a checker).
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  })();
  // Lit (the lamps and the grate's pool show it, the dark stretches hide it), a faint glow so the line still reads at night.
  const foamMat = new THREE.MeshStandardMaterial({ color: FOAM.color, emissive: FOAM.emissive, roughness: 0.85, metalness: 0, transparent: true, opacity: FOAM.opacity, alphaMap: foamTex, depthWrite: false });
  matsOwn.push(foamMat);
  const foamGeos = [
    new THREE.RingGeometry(W.r0 - FOAM.width, W.r0 - 0.004, 120, 1, W.a0 - HALF_PI, W.a1 - W.a0),
    new THREE.RingGeometry(R - 0.012 - FOAM.width, R - 0.012, 32, 1, W.a1 - HALF_PI, TAU - (W.a1 - W.a0)),
  ];
  const foam = new THREE.Group();
  foam.name = 'arena_foam';
  foam.visible = false;
  foam.position.set(cx, 0, cz);
  for (const g2 of foamGeos) {
    g2.rotateX(-HALF_PI);
    geosOwn.push(g2);
    const m = new THREE.Mesh(g2, foamMat);
    m.name = 'arena_foam_line';
    m.renderOrder = 3;
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData['reflectCard'] = false;
    foam.add(m);
  }
  foamTex.name = 'arena_foam_alpha';
  disposers.push(() => foamTex.dispose());
  // Shown with the water deep enough and while the arena is drawn (`water.shown`, never in `drawn`, as the current's cues).
  foam.userData['arenaCull'] = true;
  root.add(foam);
  const water = { level: 0, current: false };
  const showLevel = (level: number): void => {
    water.level = Math.max(0, level);
    const shown = Math.max(water.level, ARENA_WATER.dry);
    sheet.position.y = LOW_FLOOR + shown;
    // P5-030: the water clouds over as it deepens (a wading rat still reads through the low flood); the sheen is full from
    // the low flood on.
    const deep = THREE.MathUtils.smoothstep(shown, ARENA_WATER.dry, ARENA_WATER.full);
    const k = THREE.MathUtils.smoothstep(shown, ARENA_WATER.dry, ARENA_WATER.low);
    waterMat.opacity = WATER_LOOK.opacity.dry + (WATER_LOOK.opacity.deep - WATER_LOOK.opacity.dry) * deep;
    // P5-030: the sheen comes in with the water (none on the dry sheet).
    waterMat.normalScale.set(WATER_SHEEN.normal * k, WATER_SHEEN.normal * k);
    waterMat.roughness = WATER_LOOK.roughness + (WATER_SHEEN.roughness - WATER_LOOK.roughness) * k;
    waterMat.envMapIntensity = 1 + (WATER_SHEEN.env - 1) * k;
    flowView.mesh.position.y = shown;
    foam.position.y = LOW_FLOOR + shown + 0.002;
    foam.visible = water.level >= FOAM.from && sheet.visible;
  };
  showLevel(0);

  // ---- Haze cards (the region shows them when the far side is culled): the tunnel's arena end facing the yard, the doorway
  // facing the arena. Unlit planes, never surfaces of the bake or the probes ('haze' in the name).
  const hazeMat = new THREE.MeshBasicMaterial({ color: 0x030b0f });
  matsOwn.push(hazeMat);
  const hazeCard = (x: number, facing: 1 | -1, name: string): THREE.Mesh => {
    const g2 = new THREE.PlaneGeometry(ENTRY.z1 - ENTRY.z0 + 0.04, ENTRY.top - DECK + 0.1);
    g2.rotateY(facing > 0 ? HALF_PI : -HALF_PI);
    g2.translate(x, (ENTRY.top + DECK) / 2, (ENTRY.z0 + ENTRY.z1) / 2);
    geosOwn.push(g2);
    const m = new THREE.Mesh(g2, hazeMat);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData['reflectCard'] = false;
    m.visible = false;
    root.add(m);
    return m;
  };
  const haze = { arenaEnd: hazeCard(ENTRY_INNER_X - 0.05, 1, 'arena_haze_end'), door: hazeCard(YARD.x0 - 0.04, -1, 'arena_haze_door') };

  // ---- Bake fills (bake only): the grate's cold pool off the low ring, the lamps' warm spill, a cold sheen on the walls.
  const COLD = 0x7fb6d8;
  const fills: Array<readonly [V3, BakeFill]> = [
    [[cx, 0.6, cz], { color: COLD, intensity: 1.6, distance: 3.2, decay: 1.7 }],
    [[cx + 4.0, 1.4, cz - 3.0], { color: COLD, intensity: 0.9, distance: 3.0, decay: 1.7 }],
    [[cx - 4.0, 1.4, cz - 3.0], { color: COLD, intensity: 0.9, distance: 3.0, decay: 1.7 }],
    [[cx, 1.4, cz + 4.6], { color: COLD, intensity: 0.9, distance: 3.0, decay: 1.7 }],
    [[cx + 5.2, 1.0, cz + 1.8], { color: COLD, intensity: 0.7, distance: 2.4, decay: 1.7 }],
  ];
  for (const L of ARENA_LAMPS) {
    const [x, z] = arenaPoint(R - 0.45, L.a);
    fills.push([[x, L.y, z], { color: 0xff9a50, intensity: 1.0, distance: 1.6, decay: 1.7 }]);
  }
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'drains_bake_fill');

  // ---- Reflection cards on the water (the lamps' amber, the grate's teal): the low ring's sheet is always wet.
  const cards: ReflectionCardSpec[] = [];
  for (const [i, L] of ARENA_LAMPS.entries()) {
    const [x, z] = arenaPoint(R - 0.26, L.a);
    const lp = lamps[i];
    cards.push({ center: [x, L.y, z], half: [0.02, 0.035, 0.02], color: LIGHTS.lamp.color, intensity: 1.2, floorY: LOW_FLOOR + ARENA_WATER.dry + 0.001, ...(lp ? { practical: lp.p } : {}) });
  }

  // ---- Merge the drawn parts by surface (own bake group); the tunnel's on their own (never culled).
  const geos = pb.build();
  const addMerged = (mat: PropMatId, geo: THREE.BufferGeometry, name: string, list: THREE.Object3D[] | null): void => {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = name;
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') {
      m.userData['bake'] = 'target';
      m.userData['bakeTess'] = ARENA_BAKE.tess;
      m.userData['bakeBudget'] = { group: 'arena', max: ARENA_BAKE.budget };
    }
    list?.push(m);
    root.add(m);
  };
  for (const [mat, geo] of geos) addMerged(mat, geo, `drains_arena_${mat}`, drawn);
  const tunnelGeos = tk.pb.build();
  for (const [mat, geo] of tunnelGeos) addMerged(mat, geo, `drains_arena_tunnel_${mat}`, null);
  colliders.push(...tk.colliders);

  const update = (t: number, practicalsScale: number): void => {
    lampScale = practicalsScale;
    for (const l of lamps) setStealthIntensity(l.light, l.cd * practicalLevel(l.p, lampScale) * candleFlicker(t, l.seed));
    flowView.update(t);
    rippleTex.offset.set((t * WATER_SHEEN.drift[0]) % 1, (t * WATER_SHEEN.drift[1]) % 1);
  };

  return {
    kit: k,
    practicals,
    volumes,
    drips,
    cards,
    interactables,
    smalls,
    drawn,
    haze,
    platforms,
    wheels,
    water: {
      show: showLevel,
      current: (on: boolean) => {
        water.current = on;
        flowView.mesh.visible = on && sheet.visible;
      },
      shown: (on: boolean) => {
        flowView.mesh.visible = on && water.current;
        foam.visible = on && water.level >= FOAM.from;
      },
      info: () => ({ level: +water.level.toFixed(4), sheetY: +(sheet.position.y - LOW_FLOOR).toFixed(4), opacity: +waterMat.opacity.toFixed(3), roughness: +waterMat.roughness.toFixed(3), ripple: +waterMat.normalScale.x.toFixed(3), current: water.current, foam: foam.visible, presses: Object.fromEntries(presses) }),
    },
    setValveHook: (fn: ValveHook | null) => {
      valveHook.fn = fn;
    },
    setValveOpen: (id: string, open: boolean) => {
      if (open) opened.add(id);
      else opened.delete(id);
      // A reset or a retry's restore: the wheel's turn starts over.
      turned.delete(id);
    },
    dropPlatform: (id: string, drop: number) => {
      const g2 = platforms.get(id);
      if (g2) g2.position.y = -drop;
    },
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      flowView.dispose();
      for (const g2 of geos.values()) g2.dispose();
      for (const g2 of tunnelGeos.values()) g2.dispose();
      for (const g2 of platGeos) g2.dispose();
      for (const g2 of wheelGeos) g2.dispose();
      for (const g2 of geosOwn) g2.dispose();
      for (const m of matsOwn) m.dispose();
    },
  };
}
