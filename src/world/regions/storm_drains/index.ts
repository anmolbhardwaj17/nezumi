import * as THREE from 'three';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import type { BakeLookTweak } from '../../../render/bake';
import { addBakeFill, litMaterial, RENDER_CULL, type BakeFill } from '../../../render/bakeData';
import type { LightVolume } from '../../../render/volumes';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { DripEmitter } from '../../../render/drips';
import { lightMotionFor } from '../../../render/lightMotion';
import { candleFlicker } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { ColliderDesc } from '../../../physics/colliders';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import { castsShadow } from '../../prefabs/propMats';
import { tileOf } from '../../prefabs/geom';
import { ConnectorKit } from '../../prefabs/connectors/kit';
import { createDrainWater } from './water';
import { buildReach, slabAround } from './reach';
import { REACH, REACH_ANCHORS, REACH_CULL, reachDrawnFrom, TUNNEL_HAZE } from './reachLayout';
import { buildFort } from './fort';
import { FORT_ANCHORS, FORT_CULL, fortDrawnFrom, LEDGER_ROOM } from './fortLayout';
import { DrainStaging } from './staging';
import { buildArena } from './arena';
import { ARENA, ARENA_ANCHORS, ARENA_CULL, ARENA_CUT_CAMS, ARENA_FLOW, ARENA_RISING, ARENA_WATER, arenaCurrentZone, arenaDrawnFrom, arenaPoint, inArena, LOW_FLOOR as LOW_FLOOR_ARENA, PLATFORM, PLATFORMS, JUNK_PILES, platformAt, platformGaps, RAMPS, RING_WALK, valvePrompt, VALVES } from './arenaLayout';
import { actorMul, ARENA_HAZ, ArenaHazards, valveGuide, VALVE_CAM } from './arenaHazards';
import { makeGonzoArena } from './gonzoArena';
import { DrainStorm, type RainColumnSpec, type StormLightSpec } from './storm';
import { FORT_GRATE, YARD, CHANNEL } from './fortLayout';
import { REACH_GRATES } from './reachLayout';
import { ARENA_GRATE } from './arenaLayout';
import { lightMotionCalm } from '../../../render/lightMotion';
import { atmosphereClock } from '../../../render/atmosphere';
import type { Vec3Tuple } from '../../../core/events';
import type { RegionPhysicsApi } from '../../region';
import {
  CHAMBER,
  CULVERT,
  DIVE,
  GONZO,
  GRATE,
  JUNK,
  LAMP,
  LANDING,
  LEDGE,
  OUTFLOW,
  OUTLET,
  ringPoint,
  STORM_DRAINS_ANCHORS,
  STUB_ANCHOR_IDS,
  STUB_WALK,
  WALL_OPENINGS,
  WATER,
  WATER_GRATE,
} from './layout';

/**
 * storm_drains (P3-028), the first slice: the entrance chamber under the back alley's drain (M20's end, CH2_end shots 3 to
 * 7). Layout in `layout.ts`, the black water in `water.ts`, Gonzo's staging in `gonzo.ts`. Everything past the junk wall at
 * the north end is P5 (regions.json note): its anchors stand on a hidden walkway in the outflow stub behind the wall.
 *
 * Light (regions.json: "only from grates above and Dobu-kai lighter lamps"): the entrance grate's cold street light falls
 * on the landing, a second grate's shaft lands on the water where Gonzo rises, and one lighter lamp in a jar burns on the
 * junk wall (warm, flickering). A faint cold spill comes down the culvert's shaft from the alley. Lights are never added or
 * hidden at runtime; the lamp only changes intensity.
 */
const ID = 'storm_drains';
/** P5-007: the reach's base bake density (m): coarse, so the bake budget's refinement still goes to the chamber. */
const REACH_BAKE_TESS = 1.5;
/**
 * P5-056: the bake's triangle budget per part (`bakeBudgetOf`). The reach's refinement made its pinned perf view cost
 * 0.23 ms (Medium) and 0.31 ms (High) against the 0.2 ms cap: its share is capped (worst error first, so the contact shade
 * at wall feet and under props stays), and the chamber keeps about the share it had (the CH2_end hold shots).
 */
const BAKE_BUDGET = { chamber: 12_000, reach: 1_800 } as const;
const HALF_PI = Math.PI / 2;
/** Where the culvert's trickle runs (x): down the culvert's west half and over the landing's lip, clear of entrance_grate. */
const TRICKLE_X = -0.42;
/** P7-193: the High preset's render scale in the storm drains (`BuiltRegion.highRenderScale`). */
export const STORM_DRAINS_HIGH_RENDER_SCALE = 0.9;

/**
 * Look numbers (render only: none reaches the light gem). Started from the den kitchen pipe's dark teal (STYLE_BIBLE "Chapter
 * 1 grades": `conn_den_kitchen/night/*` is the start point for storm_drains); the lighter lamp is the warm accent. Rebake
 * after changing `bake` or a fill: node harness/bin/bakelight.mjs storm_drains --time night.
 */
export const DRAINS_LOOK = {
  exposureBoost: 3.4,
  aoScale: 1.5,
  /**
   * P5-008 night clear pass (M31, M33, M39): the brick and the quays stay wet whatever the weather (`wetness`), a blue black
   * fog down the reach, a touch more exposure for the darker wet brick. Rain and storm keep the base numbers (CH2_end is shot
   * in rain and held by `storm_drains_ch2_hold`).
   */
  look: { envScale: 0.75, fogColor: 0x08151a, vignette: 0.5, fillReach: 2.0, weathers: { clear: { wetness: 0.9, fogColor: 0x050c1a, fogScale: 1.4, exposureScale: 1.32, vignette: 0.55 } } } satisfies RegionLook,
  bake: { bounceGain: 45, bouncePow: 2.4, aoPow: 2.6 } satisfies BakeLookTweak,
  /** Wall brick (cold grey brown), the slime band at the waterline, the ledge and landing tops. */
  brick: 0xa49a8c,
  slime: 0x5e6a52,
  ledge: 0x9a948a,
  /** The street light seen through the grates (emissive panels over the bars). */
  sky: 0x9ec8ff,
} as const;

/** Light shafts (render only): the entrance grate onto the landing, the water grate onto gonzo_rise. */
export const DRAINS_VOLUMES = {
  grate: { shape: 'box', dir: [0.02, -1, -0.12], length: 2.45, side: [1, 0, 0], color: 0x9fd4ff, strength: 0.6, fade: [0.06, 0.08], noise: { scale: 2.4, scroll: [0.01, -0.05, 0.02], amount: 0.5 }, moteBand: [0.35, 0.95], motes: 0.3, moteGain: 0.45 },
  water: { shape: 'box', dir: [0.02, -1, -0.11], length: 2.6, side: [1, 0, 0], color: 0x8fcaff, strength: 0.55, fade: [0.06, 0.06], noise: { scale: 2.0, scroll: [0.0, -0.04, 0.01], amount: 0.55 }, moteBand: [0.3, 0.95], motes: 0.25, moteGain: 0.45 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from'>>;

/**
 * P5-030: the lightning's gains on the lights it drives (drawn intensity x (1 + gain x level), render only): the arena's
 * grate spot (the cold white key through the roof opening) and its four high cold fills, the other grates' spots and the
 * fortress's fills, the street's sky panels; and the rain columns' streaks. P5-108: the arena's fills were lifted, so their gain
 * came down (0.42 to 0.12) to hold the flash's display luma step at about 0.12 (limit 0.15).
 */
export const STORM_FLASH = { arenaKey: 2.6, arenaFill: 0.12, grateKey: 3, fill: 0.6, sky: 3, arenaStreaks: 90, fortStreaks: 36 } as const;

/** P5-008: the chamber's shafts on a clear night are the reach's teal (rain keeps the CH2_end pale blue). */
const CLEAR_SHAFT = { grate: 0x8fdcd6, water: 0x7fd2d0 } as const;

/** Light colours and strengths (cd). The gem reads these: a look pass changes colours only. */
const LIGHTS = {
  grate: { color: 0xa8d2ff, cd: 7.0, dist: 4.4, angle: 0.62 },
  water: { color: 0x98caff, cd: 5.0, dist: 3.8, angle: 0.5 },
  lamp: { color: 0xff9a44, cd: 2.6, dist: 4.2 },
  culvert: { color: 0x9fc4e8, cd: 2.0, dist: 2.6, angle: 0.7 },
} as const;

/**
 * P4-038: the CH2_end chamber lights (staging `light`, off in play, render only: `noLight`). A cold fill high under the
 * grates lifts the brick and the landing (the wide shots read 0.06 mean luminance without it, the lightcheck floor); a cold
 * rim from the culvert mouth edges Haru, the thief and Gonzo's back against the dark wall. The water stays black: it is a
 * dark glossy sheet, the fill only puts a soft sheen on it.
 */
const CUT_LIGHTS = {
  fill: { color: 0x8cbce4, cd: 6.0, dist: 4.4, pos: [-0.2, 1.8, 0.7] as V3 },
  rim: { color: 0xa8d2ff, cd: 2.0, dist: 3.0, angle: 0.32, pos: [0.1, 1.05, 2.2] as V3, at: [0.1, 0.14, 1.5] as V3 },
} as const;

type GeoBuild = { pos: number[]; nor: number[]; uv: number[]; col: number[] };

/** An inward facing piece of the round wall: quads between angle samples and y rows, skipping the openings. */
function roundWall(r: number, tile: number, shade: (y: number, a: number) => number, tint: THREE.Color): THREE.BufferGeometry {
  const angles = new Set<number>();
  const n = 120;
  for (let i = 0; i <= n; i++) angles.add(+((i / n) * Math.PI * 2).toFixed(6));
  for (const o of WALL_OPENINGS) {
    angles.add(+(o.a - o.half).toFixed(6));
    angles.add(+(o.a + o.half).toFixed(6));
  }
  // Openings round the seam at 0: express the culvert's edges in [0, 2PI).
  const as = [...angles].map((a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).sort((x, y) => x - y);
  if ((as[as.length - 1] as number) < Math.PI * 2 - 1e-6) as.push(Math.PI * 2);
  const ys = [CHAMBER.foot, WATER.y, LEDGE.top, 0.32, 0.6, CULVERT.top, OUTFLOW.top, 1.9, CHAMBER.top];
  const inOpening = (a: number, y: number): boolean =>
    WALL_OPENINGS.some((o) => {
      const d = Math.atan2(Math.sin(a - o.a), Math.cos(a - o.a));
      return Math.abs(d) < o.half && y > o.y0 && y < o.y1;
    });
  const g: GeoBuild = { pos: [], nor: [], uv: [], col: [] };
  const vert = (a: number, y: number): void => {
    const [x, z] = ringPoint(r, a);
    g.pos.push(x, y, z);
    g.nor.push(-Math.sin(a), 0, -Math.cos(a));
    g.uv.push((a * r) / tile, y / tile);
    const k = shade(y, a);
    g.col.push(tint.r * k, tint.g * k, tint.b * k);
  };
  for (let i = 0; i + 1 < as.length; i++) {
    const a0 = as[i] as number;
    const a1 = as[i + 1] as number;
    if (a1 - a0 < 1e-5) continue;
    for (let j = 0; j + 1 < ys.length; j++) {
      const y0 = ys[j] as number;
      const y1 = ys[j + 1] as number;
      if (inOpening((a0 + a1) / 2, (y0 + y1) / 2)) continue;
      // Seen from the centre (normal toward the axis): a0 is on the right when a grows counter clockwise from above.
      vert(a0, y0);
      vert(a1, y1);
      vert(a1, y0);
      vert(a0, y0);
      vert(a0, y1);
      vert(a1, y1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
  return fixWinding(geo);
}

/** Makes every triangle's winding agree with its vertex normals (so a hand built surface is never back face culled). */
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
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    b.sub(a);
    c.sub(a);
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

/** A flat ring piece facing up (the ledge's top) between radii r0 and r1 and angles a0 to a1 (my angle convention). */
function ringTop(r0: number, r1: number, a0: number, a1: number, n: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const u0 = a0 + ((a1 - a0) * i) / n;
    const u1 = a0 + ((a1 - a0) * (i + 1)) / n;
    const [ax, az] = ringPoint(r0, u0);
    const [bx, bz] = ringPoint(r1, u0);
    const [cx, cz] = ringPoint(r1, u1);
    const [dx, dz] = ringPoint(r0, u1);
    pos.push(ax, 0, az, bx, 0, bz, cx, 0, cz, ax, 0, az, cx, 0, cz, dx, 0, dz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return fixWinding(g);
}

/** A vertical arc face of radius r between angles a0 and a1, from y0 to y1, facing the axis (inward) or away. */
function arcFace(r: number, a0: number, a1: number, y0: number, y1: number, n: number, inward: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const s = inward ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const u0 = a0 + ((a1 - a0) * i) / n;
    const u1 = a0 + ((a1 - a0) * (i + 1)) / n;
    const [ax, az] = ringPoint(r, u0);
    const [bx, bz] = ringPoint(r, u1);
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    for (const u of [u0, u1, u1, u0, u1, u0]) nor.push(s * Math.sin(u), 0, s * Math.cos(u));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return fixWinding(g);
}

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const k = new ConnectorKit();
  const pb = k.pb;
  const propKit = new PropKit();
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const { r: R, wallT: T, top: TOP, slab: SLAB, foot: FOOT } = CHAMBER;
  const wet = variant.weather !== 'clear';

  // ---- The round wall: brick, inward facing, the culvert and the outflow mouths cut out. A slime band at the waterline,
  // soot toward the slab, the brick darker low where it stays wet.
  {
    const tint = new THREE.Color(DRAINS_LOOK.brick);
    const slime = new THREE.Color(DRAINS_LOOK.slime);
    const geo = roundWall(R, tileOf('tex_sewer_brick_wet'), (y, a) => {
      const wetBand = 1 - 0.35 * THREE.MathUtils.smoothstep(0.55, 0.05, y);
      const soot = 1 - 0.25 * THREE.MathUtils.smoothstep(1.6, TOP, y);
      const streak = 0.9 + 0.1 * Math.sin(a * 23.0 + Math.sin(a * 7.0) * 2.0);
      return wetBand * soot * streak;
    }, tint);
    // The slime band: tint the vertices under the tide line toward the slime colour.
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const s = THREE.MathUtils.smoothstep(0.42, 0.12, pos.getY(i)) * 0.75;
      col.setXYZ(i, THREE.MathUtils.lerp(col.getX(i), slime.r * 0.8, s), THREE.MathUtils.lerp(col.getY(i), slime.g * 0.8, s), THREE.MathUtils.lerp(col.getZ(i), slime.b * 0.8, s));
    }
    geosOwn.push(geo);
    const wall = new THREE.Mesh(geo, propKit.material('wallbrick'));
    wall.name = 'drains_wall';
    wall.receiveShadow = true;
    wall.castShadow = false;
    wall.userData['bake'] = 'target';
    wall.userData['bakeBudget'] = { group: 'chamber', max: BAKE_BUDGET.chamber };
    root.add(wall);
  }
  // Wall colliders: segments round the ring, solid where the wall is (the openings leave their gap; a lintel over them).
  {
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const half = R * Math.sin((a1 - a0) / 2) + 0.03;
      const [cx, cz] = ringPoint(R + T / 2, am);
      const open = WALL_OPENINGS.find((o) => Math.abs(Math.atan2(Math.sin(am - o.a), Math.cos(am - o.a))) < o.half + 0.01);
      const spans: Array<[number, number]> = open ? [[FOOT, open.y0], [open.y1, TOP]] : [[FOOT, TOP]];
      for (const [y0, y1] of spans) {
        if (y1 - y0 < 0.01) continue;
        k.yawBox([cx, (y0 + y1) / 2, cz], [half, (y1 - y0) / 2, T / 2], am, 'wall', 'concrete');
      }
    }
  }

  // ---- The ring ledge round the wall (a brick footing just over the water), all round but the outflow mouth.
  {
    const out = WALL_OPENINGS[1];
    const a0 = out.a + out.half + 0.02;
    const a1 = out.a - out.half - 0.02 + Math.PI * 2;
    const inner = R - LEDGE.w;
    const top = ringTop(inner, R + 0.02, a0, a1, 96);
    top.translate(0, LEDGE.top, 0);
    pb.add('concrete', DRAINS_LOOK.ledge, top);
    pb.add('brick', 0x8a8478, arcFace(inner, a0, a1, FOOT, LEDGE.top, 96, true));
    // Slime on the ledge's face at the waterline (a soft film).
    const n = 40;
    for (let i = 0; i < n; i++) {
      const am = a0 + ((a1 - a0) * (i + 0.5)) / n;
      const half = (R - LEDGE.w / 2) * Math.sin((a1 - a0) / n / 2) + 0.02;
      const [cx, cz] = ringPoint(R - LEDGE.w / 2 + 0.04, am);
      k.yawBox([cx, (FOOT + LEDGE.top) / 2, cz], [half, (LEDGE.top - FOOT) / 2, LEDGE.w / 2 + 0.04], am, 'ledge', 'concrete');
    }
  }

  // ---- The landing under the entrance grate: brick paved, its lip to the water a little broken.
  {
    const { x0, x1, z0, top } = LANDING;
    const z1 = R + 0.05;
    k.solid([x0, FOOT, z0], [x1, top, z1], 'brick', 0xa29888, { tag: 'landing', surface: 'concrete' });
    // Broken bricks along the lip (never higher than 1.5 cm over it, so nothing snags the rat), a slime film down its face.
    for (let i = 0; i < 5; i++) {
      const x = x0 + 0.12 + ((x1 - x0 - 0.24) * ((i * 0.37) % 1));
      const c = [0x8e8476, 0x9a8f80, 0x7e766a][i % 3] as number;
      pb.box('clay', c, [0.04 + 0.02 * ((i * 0.53) % 1), 0.01, 0.03], { at: [x, top + 0.005, z0 + 0.06 + 0.04 * ((i * 0.71) % 1)], rot: [0, i * 0.8, 0.04] });
    }
    const film = new THREE.PlaneGeometry(x1 - x0, 0.2);
    pb.add('dust', 0x3a4a34, film, { at: [(x0 + x1) / 2, top - 0.1, z0 - 0.002], rot: [0, Math.PI, 0] });
  }

  // ---- The culvert from the alley: a brick tunnel south to a shaft up (the way back to the alley), water trickling down
  // its floor and over the landing's lip.
  {
    const hw = CULVERT.halfW;
    const zs = Math.sqrt(R * R - hw * hw) - 0.06;
    const w = 0.3;
    k.solid([-hw, FOOT, zs], [hw, CULVERT.floor, CULVERT.z1], 'oily', 0x8e8a80, { tag: 'culvert', surface: 'concrete' });
    k.solid([-hw - w, FOOT, zs], [-hw, CULVERT.shaftTop, CULVERT.z1 + w], 'wallbrick', 0xa0968a, { tag: 'culvert', surface: 'concrete' });
    k.solid([hw, FOOT, zs], [hw + w, CULVERT.shaftTop, CULVERT.z1 + w], 'wallbrick', 0xa0968a, { tag: 'culvert', surface: 'concrete' });
    k.solid([-hw, CULVERT.top, zs], [hw, CULVERT.top + 0.25, CULVERT.shaftZ0], 'soot', 0x8a8780, { tag: 'culvert' });
    k.solid([-hw, CULVERT.top + 0.25, CULVERT.shaftZ0 - 0.3], [hw, CULVERT.shaftTop, CULVERT.shaftZ0], 'wallbrick', 0x9a9084, { tag: 'culvert' });
    k.solid([-hw, CULVERT.floor, CULVERT.z1], [hw, CULVERT.shaftTop, CULVERT.z1 + w], 'wallbrick', 0xa0968a, { tag: 'culvert', surface: 'concrete' });
    // The shaft's lid (the alley's culvert above): bars and a dim cold glow, a collider so the camera stays down here.
    k.solid([-hw - w, CULVERT.shaftTop, CULVERT.shaftZ0 - 0.3], [hw + w, CULVERT.shaftTop + 0.2, CULVERT.z1 + w], 'soot', 0x6a6864, { tag: 'culvert_lid', draw: false });
    for (let i = 0; i < 6; i++) pb.box('rust', 0x4a4440, [0.018, 0.02, CULVERT.z1 - CULVERT.shaftZ0], { at: [-hw + 0.08 + (i / 5) * (2 * hw - 0.16), CULVERT.shaftTop - 0.012, (CULVERT.shaftZ0 + CULVERT.z1) / 2] });
    // Step irons up the shaft's end wall (the way up to the alley).
    for (let i = 0; i < 4; i++) {
      const y = CULVERT.top + 0.15 + i * 0.3;
      pb.box('rust', 0x5a4a40, [0.22, 0.016, 0.016], { at: [0, y, CULVERT.z1 - 0.1] });
      for (const sx of [-0.1, 0.1]) pb.box('rust', 0x5a4a40, [0.016, 0.016, 0.1], { at: [sx, y, CULVERT.z1 - 0.05] });
    }
    // The trickle down the culvert floor: a dark wet film (no gloss: a mirror strip caught the grate light as a hot spot).
    const z0 = zs - 0.2;
    const trickle = new THREE.PlaneGeometry(0.16, CULVERT.z1 - z0 - 0.04);
    trickle.rotateX(-HALF_PI);
    pb.add('dust', 0x10161a, trickle, { at: [TRICKLE_X, CULVERT.floor + 0.0015, (CULVERT.z1 + z0) / 2] });
  }

  // ---- The outflow mouth (north) and the stub tunnel behind the junk wall (P5 builds what lies past it).
  {
    const hw = OUTFLOW.halfW;
    const zs = -Math.sqrt(R * R - hw * hw) + 0.06;
    const w = 0.3;
    // P5-007: the tunnel runs on into the reach's south wall (no end wall); its floor is the reach's (reach.ts).
    k.solid([-hw - w, FOOT, OUTFLOW.z1], [-hw, OUTFLOW.top + 0.3, zs], 'wallbrick', 0x8a8478, { tag: 'outflow', surface: 'concrete' });
    k.solid([hw, FOOT, OUTFLOW.z1], [hw + w, OUTFLOW.top + 0.3, zs], 'wallbrick', 0x8a8478, { tag: 'outflow', surface: 'concrete' });
    k.solid([-hw, OUTFLOW.top, OUTFLOW.z1], [hw, OUTFLOW.top + 0.3, zs], 'soot', 0x6a6864, { tag: 'outflow' });
    // The hidden walkway carrying the stub anchors (no drawing: nobody sees it past the junk).
    k.solid([STUB_WALK.x0, FOOT, STUB_WALK.z0], [STUB_WALK.x1, STUB_WALK.top, STUB_WALK.z1], 'concrete', 0, { tag: 'stub_walk', draw: false, surface: 'concrete' });
  }

  // ---- The water bed (hidden; the water is deep: a rat in it is knocked out) and the ceiling slab with its two grates.
  k.solid([-R - T, FOOT - 0.2, OUTFLOW.z1 - 0.3], [R + T, WATER.bed, R + T], 'concrete', 0, { tag: 'bed', draw: false, surface: 'water' });
  const holes = [
    [GRATE.x - GRATE.w / 2, GRATE.z - GRATE.d / 2, GRATE.x + GRATE.w / 2, GRATE.z + GRATE.d / 2],
    [WATER_GRATE.x - WATER_GRATE.w / 2, WATER_GRATE.z - WATER_GRATE.d / 2, WATER_GRATE.x + WATER_GRATE.w / 2, WATER_GRATE.z + WATER_GRATE.d / 2],
  ] as const;
  for (const [x0, z0, x1, z1] of slabAround(-R - T, -R - T, R + T, R + T, holes)) k.solid([x0, TOP, z0], [x1, TOP + SLAB, z1], 'soot', 0x8a8682, { tag: 'slab' });

  // Each grate: a short brick shaft through the slab, iron bars at its top, the street's light over them (an emissive panel),
  // and a lid collider so the camera never rises through it.
  const skyMat = new THREE.MeshStandardMaterial({ color: 0x0a0e14, emissive: DRAINS_LOOK.sky, emissiveIntensity: 1.1, roughness: 1 });
  matsOwn.push(skyMat);
  practicals.push({ material: skyMat, emissiveBase: 1.1, minOn: 1 });
  const grate = (g: { x: number; z: number; w: number; d: number; depth: number }, bars: number): void => {
    const y0 = TOP + SLAB;
    const y1 = TOP + g.depth;
    const t = 0.08;
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2 - t], [g.x + g.w / 2 + t, y1, g.z - g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z + g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2 + t], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x - g.w / 2 - t, y0 - 0.02, g.z - g.d / 2], [g.x - g.w / 2, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    k.solid([g.x + g.w / 2, y0 - 0.02, g.z - g.d / 2], [g.x + g.w / 2 + t, y1, g.z + g.d / 2], 'wallbrick', 0x8a8478, { tag: 'grate_shaft' });
    // The shaft inside the slab's thickness (the slab's boxes stop at the hole; its faces show there).
    for (let i = 0; i < bars; i++) pb.box('rust', 0x3e3a36, [0.02, 0.025, g.d + 0.04], { at: [g.x - g.w / 2 + 0.05 + (i / (bars - 1)) * (g.w - 0.1), y1 - 0.0125, g.z] });
    pb.box('rust', 0x3e3a36, [g.w + 0.04, 0.03, 0.03], { at: [g.x, y1 - 0.015, g.z - g.d / 2] });
    pb.box('rust', 0x3e3a36, [g.w + 0.04, 0.03, 0.03], { at: [g.x, y1 - 0.015, g.z + g.d / 2] });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.d), skyMat);
    panel.rotation.x = HALF_PI;
    panel.position.set(g.x, y1 + 0.06, g.z);
    panel.name = 'drains_sky';
    // No mirror card: the panel's card streaked across the water as a pale paddle beside gonzo_rise (the spot's own
    // highlight on the water is the grate's reflection).
    panel.userData['reflectCard'] = false;
    geosOwn.push(panel.geometry);
    root.add(panel);
    k.solid([g.x - g.w / 2 - 0.1, y1, g.z - g.d / 2 - 0.1], [g.x + g.w / 2 + 0.1, y1 + 0.3, g.z + g.d / 2 + 0.1], 'soot', 0, { tag: 'grate_lid', draw: false });
  };
  grate(GRATE, 8);
  grate(WATER_GRATE, 6);
  // The culvert shaft's glow (the alley over it), the same panel.
  {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2 * CULVERT.halfW, CULVERT.z1 - CULVERT.shaftZ0), skyMat);
    panel.rotation.x = HALF_PI;
    panel.position.set(0, CULVERT.shaftTop + 0.04, (CULVERT.shaftZ0 + CULVERT.z1) / 2);
    panel.userData['reflectCard'] = false;
    geosOwn.push(panel.geometry);
    root.add(panel);
  }

  // ---- The rusty outlet high on the east wall, pouring a thin stream into the water.
  const [ox, oz] = ringPoint(R - 0.12, OUTLET.angle);
  {
    const [wx, wz] = ringPoint(R + 0.05, OUTLET.angle);
    const dir = new THREE.Vector3(ox - wx, 0, oz - wz).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const e = new THREE.Euler().setFromQuaternion(q);
    pb.cyl('pipe', 0x8a6a56, 0.075, 0.075, 0.34, { at: [(ox + wx) / 2, OUTLET.y, (oz + wz) / 2], rot: [e.x, e.y, e.z] }, 16);
    pb.cyl('rust', 0x6a4a3a, 0.085, 0.085, 0.04, { at: [ox, OUTLET.y, oz], rot: [e.x, e.y, e.z] }, 16);
    pb.sphere('slime', 0x6a7a5a, 0.05, { at: [ox, OUTLET.y - 0.08, oz], scale: [1.4, 0.4, 1.2] }, 8);
  }

  await ctx.slice?.();

  // ---- The junk wall across the outflow mouth (Dobu-kai territory starts behind it), its collider, the lighter lamp.
  k.solid([JUNK.x0, FOOT, JUNK.z0], [JUNK.x1, JUNK.top, JUNK.z1], 'wood', 0, { tag: 'junk_wall', draw: false, surface: 'wood' });
  const junk: Placement[] = [
    { id: 'pallet', pos: [0.05, 0.43, -2.6], yaw: 0, rot: [HALF_PI, 0, 0.05] },
    { id: 'drum_steel', pos: [-0.62, -0.3, -2.36], yaw: 0.4, tint: 0x7a8a7a },
    { id: 'crate_wood', pos: [0.14, -0.11, -2.34], yaw: 0.12 },
    { id: 'crate_wood', pos: [0.17, 0.205, -2.38], yaw: -0.14, tint: 0xb0a090 },
    { id: 'crate_beer', pos: [0.64, -0.12, -2.28], yaw: -0.3, tint: 0x5b5a2e },
    { id: 'cardboard_box', pos: [0.62, 0.24, -2.36], yaw: 0.25, scale: 0.72, tint: 0x8a7a62 },
    { id: 'trash_bag', pos: [-0.24, -0.14, -2.2], yaw: 0.6, scale: 0.85 },
    { id: 'styro_crate', pos: [0.12, 0.52, -2.4], yaw: 0.06, scale: 0.85, tint: 0xa8aca4 },
    { id: 'bucket', pos: [-0.62, 0.61, -2.36], yaw: 0.3, tint: 0x5b5a2e },
    { id: 'pipe_straight', pos: [0.2, 0.79, -2.46], yaw: 0.08 },
    { id: 'stool_round', pos: [0.84, -0.12, -2.12], yaw: 0.4, rot: [0.18, 0, 0.12], tint: 0xa04030 },
    { id: 'brick_stack', pos: [0.6, 0.567, -2.4], yaw: -0.2 },
    { id: 'trash_bag', pos: [-0.3, 0.22, -2.42], yaw: 2.1, scale: 0.7 },
    { id: 'cardboard_flat', pos: [-0.05, 0.84, -2.5], yaw: 0.3, rot: [0.25, 0, 0.1], scale: 0.7 },
    // The upper course, wedged up to the boards: a crate on the styrofoam, a bag and a beer crate on the right.
    { id: 'crate_wood', pos: [0.05, 0.775, -2.44], yaw: 0.2, tint: 0x9a8a78 },
    { id: 'trash_bag', pos: [0.58, 0.72, -2.42], yaw: 1.2, scale: 0.75 },
    { id: 'crate_beer', pos: [-0.3, 0.7, -2.48], yaw: -0.15, tint: 0x5b5a2e },
  ];
  // Barricade boards nailed across the top of the mouth (their ends in the wall), so no dark tunnel shows over the junk.
  for (const [y, roll, c] of [[1.04, 0.05, 0x7a6450], [1.17, -0.04, 0x6a5644], [1.3, 0.03, 0x806a54], [1.41, -0.02, 0x705a48]] as const) {
    pb.box('wood', c, [1.86, 0.1, 0.025], { at: [0, y, -2.3], rot: [0, 0, roll] });
    for (const sx of [-0.8, 0.8]) pb.cyl('rust', 0x4a3a30, 0.006, 0.006, 0.012, { at: [sx, y + roll * sx, -2.284], rot: [HALF_PI, 0, 0] }, 6);
  }
  // The lighter lamp: a broom stick planted in the bucket on the drum, an arm out over the water, and hung from it on a
  // wire a little cage (a tin lid, four wires, a ring) holding a disposable lighter that burns; an olive rag (the
  // Dobu-kai colour) knotted on the stick. The flame is LAMP.
  {
    const sx = -0.62;
    const sz = -2.36;
    const armY = LAMP.y + 0.14;
    pb.cyl('wood', 0x6a5440, 0.011, 0.013, armY + 0.02 - 0.63, { at: [sx, (armY + 0.02 + 0.63) / 2, sz] }, 8);
    pb.cyl('wood', 0x6a5440, 0.009, 0.009, LAMP.z - sz + 0.03, { at: [sx, armY, (LAMP.z + sz) / 2 + 0.015], rot: [HALF_PI, 0, 0] }, 8);
    const cageTop = LAMP.y + 0.035;
    const cageBot = LAMP.y - 0.085;
    pb.tube('steel', 0x7a7a7a, [[LAMP.x, armY - 0.008, LAMP.z], [LAMP.x, cageTop, LAMP.z]], 0.0015, undefined, 4, 4);
    pb.torus('steel', 0x7a7a7a, 0.032, 0.0015, { at: [LAMP.x, cageTop, LAMP.z], rot: [HALF_PI, 0, 0] }, 4, 18);
    pb.cyl('metal', 0x8a7a50, 0.034, 0.034, 0.006, { at: [LAMP.x, cageBot, LAMP.z] }, 16);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      pb.cyl('steel', 0x7a7a7a, 0.0014, 0.0014, cageTop - cageBot, { at: [LAMP.x + Math.sin(a) * 0.032, (cageTop + cageBot) / 2, LAMP.z + Math.cos(a) * 0.032] }, 4);
    }
    // The lighter standing on the lid (body, then the steel hood the flame comes out of).
    pb.box('plastic', 0xc83a2c, [0.024, 0.06, 0.012], { at: [LAMP.x, cageBot + 0.033, LAMP.z] });
    pb.box('metal', 0xb0b0b0, [0.024, 0.01, 0.013], { at: [LAMP.x, cageBot + 0.068, LAMP.z] });
    pb.box('cloth', 0x5b5a2e, [0.05, 0.1, 0.004], { at: [sx + 0.012, armY - 0.07, sz + 0.012], rot: [0.05, 0.6, 0.08] });
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(1.6) });
  matsOwn.push(flameMat);
  const flameGeo = new THREE.SphereGeometry(0.008, 8, 6);
  geosOwn.push(flameGeo);
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.scale.set(1, 1.9, 1);
  flame.position.set(LAMP.x, LAMP.y, LAMP.z);
  flame.name = 'drains_lamp_flame';
  flame.castShadow = false;
  root.add(flame);
  // Pull-tab chains strung across the junk (Dobu-kai trophies): a wire sagging between nails, a tab every few centimetres.
  // Each: from, to, sag, how far its middle bows out toward the chamber (clear of the bucket, the bags and the crates).
  const chains: Array<[V3, V3, number, number]> = [
    [[-0.9, 0.98, -Math.sqrt(CHAMBER.r ** 2 - 0.81)], [0.86, 0.95, -Math.sqrt(CHAMBER.r ** 2 - 0.86 ** 2)], 0.1, 0.12],
    [[-0.31, 0.58, -2.14], [0.6, 0.55, -2.19], 0.08, 0.06],
  ];
  for (const [a, b, sag, bow] of chains) {
    const pts: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      const sw = Math.sin(Math.PI * u);
      pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * sw, a[2] + (b[2] - a[2]) * u + bow * sw]);
    }
    pb.tube('steel', 0x8a8c90, pts, 0.0016, undefined, 4, 24);
    for (let i = 1; i < 12; i++) {
      const p = pts[i] as V3;
      junk.push({ id: 'pull_tab', pos: [p[0], p[1] - 0.018, p[2] + 0.004], yaw: 0, rot: [HALF_PI * 0.95, 0, (i * 0.7) % 1 - 0.5] });
    }
  }

  // ---- Floating trash (the water's overlay rings each piece) and the small things on the landing and the ledge.
  const floats: Placement[] = [
    { id: 'bottle_beer', pos: [-0.75, -0.022, 0.2], yaw: 0.6, rot: [HALF_PI, 0, 0] },
    { id: 'can_drink', pos: [0.95, -0.02, 0.35], yaw: 2.2, rot: [HALF_PI, 0, 0] },
    { id: 'umbrella_open', pos: [-1.15, -0.32, -0.75], yaw: 0.8, rot: [Math.PI, 0, 0.1], scale: 0.55, tint: 0x5b5a2e },
    { id: 'cardboard_flat', pos: [1.2, -0.012, -0.9], yaw: 0.4, scale: 0.45, tint: 0x6a5a48 },
    { id: 'paper_ball', pos: [-0.2, -0.008, -0.6], yaw: 1.1 },
    { id: 'bottle_beer', pos: [0.3, -0.022, -1.65], yaw: 1.9, rot: [HALF_PI, 0, 0] },
    { id: 'bottle_beer', pos: [0.37, -0.022, -1.66], yaw: 1.95, rot: [HALF_PI, 0, 0] },
    { id: 'styro_crate', pos: [-0.55, -0.24, -1.45], yaw: 0.5, scale: 0.5, tint: 0x9a9e98 },
  ];
  const floatRings: Array<[number, number]> = [[-0.75, 0.2], [0.95, 0.35], [-1.15, -0.75], [1.2, -0.9], [-0.2, -0.6], [0.33, -1.65], [-0.55, -1.45]];
  const T0 = LANDING.top + 0.002;
  const smalls: Placement[] = [
    { id: 'bottle_cap', pos: [-0.42, T0, 1.12], yaw: 0.4, tint: 0xc04030 },
    { id: 'cigarette_butt', pos: [0.32, T0, 1.25], yaw: 1.2 },
    { id: 'pull_tab', pos: [-0.12, T0, 0.97], yaw: 2.1 },
    { id: 'coin', pos: [0.6, T0, 1.55], yaw: 0.2 },
    { id: 'lighter', pos: [-0.7, T0, 1.4], yaw: 0.9, tint: 0x5b8a4a },
    { id: 'paper_scrap', pos: [0.75, T0, 1.05], yaw: 0.9 },
    { id: 'chopsticks', pos: [-0.85, T0 + 0.002, 1.75], yaw: 1.3 },
    { id: 'matchbox', pos: [0.48, T0, 1.85], yaw: 0.3 },
    { id: 'cigarette_butt', pos: [-0.3, T0, 1.65], yaw: 2.4 },
    { id: 'bottle_cap', pos: [0.2, T0, 2.05], yaw: 1.7, tint: 0xd8c040 },
    { id: 'can_crushed', pos: [-0.62, LANDING.top, 2.0], yaw: 2.2 },
    { id: 'brick', pos: [0.82, LANDING.top, 1.9], yaw: 0.4 },
    { id: 'bottle_beer', pos: [0.95, LANDING.top + 0.032, 1.5], yaw: 0.3, rot: [HALF_PI, 0, 0] },
    { id: 'pull_tab', pos: [0.1, T0, 3.1], yaw: 0.7 },
    { id: 'bottle_cap', pos: [-0.2, T0, 2.75], yaw: 0.2, tint: 0x3a6ac0 },
    { id: 'cigarette_butt', pos: [0.25, T0, 3.4], yaw: 0.5 },
  ];
  // On the ring ledge (west, toward the junk wall): caps, butts, a lighter.
  for (const [a, id, tint] of [[3.9, 'bottle_cap', 0xc04030], [3.7, 'cigarette_butt', undefined], [3.55, 'pull_tab', undefined], [4.2, 'lighter', 0xd04030], [2.6, 'bottle_cap', 0x4a8a4a], [2.4, 'cigarette_butt', undefined]] as const) {
    const [x, z] = ringPoint(R - LEDGE.w / 2, a);
    smalls.push({ id, pos: [x, LEDGE.top + 0.002, z], yaw: a * 1.7, ...(tint !== undefined ? { tint } : {}) });
  }
  const batch = new PropBatch(propKit, { origin: [-5, -5], cell: 20 });
  batch.placeAll([...junk, ...floats, ...smalls]);
  // P7-361: the props' parts and merge spread over frames in a background build.
  await batch.prebuild(ctx.slice);
  const props = await batch.buildSliced(ctx.slice);
  await ctx.slice?.();
  root.add(props.group);
  disposers.push(() => props.dispose());
  // Floating pieces have no collider (nothing walks on the water); the junk's own are inside the wall's box anyway.
  const onWater = (c: ColliderDesc): boolean => 'pos' in c && Math.hypot(c.pos[0], c.pos[2]) < R - LEDGE.w - 0.02 && c.pos[2] < LANDING.z0 - 0.02;
  // P5-007: the tilted stool at the junk's east end is drawn only (its seat hung over the junk gate's mouth on the ledge).
  const stool = (c: ColliderDesc): boolean => 'pos' in c && Math.hypot(c.pos[0] - 0.84, c.pos[2] + 2.12) < 0.2;
  k.colliders.push(...props.colliders.filter((c) => !onWater(c) && !stool(c)));

  // ---- Decals: water rings and grime on the landing, a rust run under the outlet, butts by the culvert mouth.
  const decals = new DecalBatch(20, [-5, -5]);
  const d = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_water_ring', -0.5, LANDING.top + 0.002, 1.3, 0.4, 0.6),
    d('decal_grime_smudge', 0.55, LANDING.top + 0.002, 1.7, 1.2, 0.5),
    d('decal_cigarette_butts', -0.15, LANDING.top + 0.002, 2.1, 0.7, 0.5),
    d('decal_water_ring', 0.3, LANDING.top + 0.002, 0.98, 1.0, 0.4),
    d('decal_grime_smudge', -0.8, LANDING.top + 0.002, 1.9, 2.0, 0.45),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  await ctx.slice?.();

  // ---- Lights (the gem reads them): the two grates' street light, the lighter lamp, the culvert shaft's spill.
  const spot = (pos: V3, at: V3, l: { color: number; cd: number; dist: number; angle: number }): THREE.SpotLight => {
    const s = new THREE.SpotLight(l.color, l.cd, l.dist, l.angle, 0.75, 1.4);
    s.position.set(...pos);
    s.target.position.set(...at);
    s.castShadow = false;
    root.add(s, s.target);
    practicals.push({ light: s, lightBase: l.cd, minOn: 1 });
    return s;
  };
  const grateLight = spot([GRATE.x, TOP + GRATE.depth + 0.15, GRATE.z], [GRATE.x, 0, GRATE.z - 0.35], LIGHTS.grate);
  const waterLight = spot([WATER_GRATE.x, TOP + WATER_GRATE.depth + 0.15, WATER_GRATE.z], [GONZO.x, 0.1, GONZO.z], LIGHTS.water);
  spot([0, CULVERT.shaftTop - 0.05, (CULVERT.shaftZ0 + CULVERT.z1) / 2], [0, CULVERT.floor, CULVERT.shaftZ0 - 0.3], LIGHTS.culvert);
  const lamp = new THREE.PointLight(LIGHTS.lamp.color, LIGHTS.lamp.cd, LIGHTS.lamp.dist, 1.7);
  // A little in front of the flame (toward the chamber), so the cage and the lighter right by it are not burned white.
  lamp.position.set(LAMP.x + 0.02, LAMP.y + 0.03, LAMP.z + 0.14);
  root.add(lamp);
  const lampP: Practical = { light: lamp, lightBase: LIGHTS.lamp.cd, minOn: 1 };
  practicals.push(lampP);
  const motion = lightMotionFor(root);
  let lampScale = 1;
  motion.addFlicker({
    id: 'drains_lamp',
    kind: 'candle',
    seed: 0.7,
    where: flame,
    apply: (sm) => {
      lamp.intensity = LIGHTS.lamp.cd * practicalLevel(lampP, lampScale) * sm.level;
      flame.scale.set(1, 1.6 + 0.6 * sm.level, 1);
    },
  });

  const volumes: LightVolume[] = [
    { id: 'drains_grate', ...DRAINS_VOLUMES.grate, ...(wet ? {} : { color: CLEAR_SHAFT.grate }), from: [GRATE.x, TOP + 0.3, GRATE.z], half: [GRATE.w / 2 - 0.03, GRATE.d / 2 - 0.03], light: grateLight, lightBase: LIGHTS.grate.cd },
    { id: 'drains_water_grate', ...DRAINS_VOLUMES.water, ...(wet ? {} : { color: CLEAR_SHAFT.water }), from: [WATER_GRATE.x, TOP + 0.3, WATER_GRATE.z], half: [WATER_GRATE.w / 2 - 0.03, WATER_GRATE.d / 2 - 0.03], light: waterLight, lightBase: LIGHTS.water.cd },
  ];
  // Drips: rain through the entrance grate onto the landing (always a little, more in rain), a ceiling leak over the water,
  // the outlet's stream, the culvert's trickle over the landing's lip.
  const drips: DripEmitter[] = [
    // Off to the west of entrance_grate (a drop line through Haru standing there read as a wire through her).
    { id: 'drains_grate', pos: [GRATE.x - 0.16, TOP + 0.28, GRATE.z + 0.1], height: TOP + 0.28 - LANDING.top, rate: 1 / 2.4, rain: 2.6, heavy: 1.8, lanes: 3, spread: 0.22, lanesRain: 2, ring: 0.03, sfx: 'sfx_drip_gutter' },
    { id: 'drains_ceiling', pos: [-0.95, TOP - 0.02, 0.15], height: TOP - 0.02 - WATER.y, rate: 1 / 3.2, ring: 0.05, sfx: 'sfx_drip_pipe' },
    { id: 'drains_outlet', pos: [ox, OUTLET.y - 0.06, oz], height: OUTLET.y - 0.06 - WATER.y, rate: 1.6, lanes: 2, spread: 0.03, ring: 0.06, rain: 1.6, sfx: 'sfx_drip_pipe' },
    { id: 'drains_lip', pos: [TRICKLE_X, LANDING.top - 0.004, LANDING.z0 - 0.012], height: LANDING.top - WATER.y, rate: 1.4, stream: 'any', ring: 0.04, rain: 1.5 },
  ];
  // ---- The water.
  const water = createDrainWater(root, floatRings, [
    { x: GRATE.x, z: GRATE.z - 0.4, r: 0.55, strength: 0.9, color: 0x9fd0f0 },
    { x: GONZO.x - 0.02, z: GONZO.z + 0.08, r: 0.45, strength: 0.6, color: 0x98c8f0 },
    { x: LAMP.x, z: LAMP.z + 0.3, r: 0.8, strength: 0.8, color: 0xffa860 },
  ]);
  disposers.push(() => water.dispose());

  // ---- P5-007: the first reach of the Drowned Quarter past the junk wall (reach.ts), into the same kit.
  const reach = await buildReach(ctx, root, propKit, skyMat, motion);
  disposers.push(() => reach.dispose());
  k.colliders.push(...reach.kit.colliders);
  k.balanceLines.push(...reach.kit.balanceLines);
  k.poles.push(...reach.kit.poles);
  practicals.push(...reach.practicals);
  volumes.push(...reach.volumes);
  drips.push(...reach.drips);
  // P5-008: the canal is always wet for the reflection cards (on the chamber's sheet: never hidden by the reach cull).
  (water.sheet.userData['puddleSpots'] as Array<{ x: number; z: number; rx: number; rz: number }>).push(...reach.wetSpots);
  // ---- P5-013: the junk fortress, the ledger room, the current channel and the sento's outflow (fort.ts), merged on its own.
  const fort = await buildFort(ctx, root, propKit, skyMat, motion);
  disposers.push(() => fort.dispose());
  k.colliders.push(...fort.kit.colliders);
  practicals.push(...fort.practicals);
  volumes.push(...fort.volumes);
  drips.push(...fort.drips);
  (water.sheet.userData['puddleSpots'] as Array<{ x: number; z: number; rx: number; rz: number }>).push(...fort.wetSpots);
  // ---- P5-026: Gonzo's arena west of the fortress yard (arena.ts), its tunnel from the yard, merged on its own.
  const arena = await buildArena(ctx, root, propKit, skyMat, motion);
  disposers.push(() => arena.dispose());
  // P5-027: the arena's hazards (the valves' floods, the current, the platforms' sink, the current slam), wired to the bus and
  // the runtime's water once the physics world exists (`onPhysics`).
  let physApi: RegionPhysicsApi | null = null;
  let floodRush = false;
  // On the current's lane, east of the middle toward the outflow slot (where the flood pours out).
  const FLOOD_RUSH_AT: Vec3Tuple = [ARENA.cx + 2.0, LOW_FLOOR_ARENA + 0.1, (ARENA_FLOW.min[1] + ARENA_FLOW.max[1]) / 2];
  // P7-162: the flood rush loop stops in `onLeave` (the region bus still works there); a stop sent from `dispose` came
  // after the bus was released and was dropped, so the loop played on in the next region.
  const stopFloodRush = (): void => {
    if (floodRush) physApi?.bus.emit('sfx:play', { id: 'sfx_amb_arena_flood_rush', pos: FLOOD_RUSH_AT, loop: 'stop' });
    floodRush = false;
  };
  const hazards = new ArenaHazards({
    emit: (type, data) => physApi?.bus.emit(type, data),
    rise: (r) => physApi?.bus.emit('water:rise', { rise: r }),
    zone: (z) => {
      if (!physApi?.water) return;
      if (z) physApi.water.set(z);
      else physApi.water.remove('arena_current');
    },
    cues: (on) => {
      arena.water.current(on);
      // P5-030: the flood rushing along the current's lane to the outflow while the current runs (a loop: started, stopped).
      if (on === floodRush) return;
      floodRush = on;
      physApi?.bus.emit('sfx:play', { id: 'sfx_amb_arena_flood_rush', pos: FLOOD_RUSH_AT, gain: 0.85, loop: on ? 'start' : 'stop' });
    },
    platform: (id, drop) => {
      arena.dropPlatform(id, drop);
      const p = PLATFORMS.find((q) => q.id === id);
      if (!p || !physApi?.moveStatic) return;
      const [x, z] = platformAt(p);
      const plateY = p.top - PLATFORM.plate / 2 - drop;
      physApi.moveStatic(id, [x, plateY, z], [0, 0, 0, 1]);
      physApi.moveStatic(`${id}_pillar`, [x, LOW_FLOOR_ARENA + (p.top - PLATFORM.plate - LOW_FLOOR_ARENA) / 2 - drop, z], [0, 0, 0, 1]);
    },
  });
  const valvePos = (id: string): Vec3Tuple => {
    const v = VALVES.find((q) => q.id === id);
    return v ? valvePrompt(v) : [ARENA.cx, 0.6, ARENA.cz];
  };
  arena.setValveHook((id, kind, k) => {
    if (kind === 'start') hazards.turnStart(id, valvePos(id), k);
    else if (kind === 'step') hazards.turnStep(id, k, valvePos(id));
    else if (kind === 'cancel') hazards.turnCancel(id, k);
    else hazards.open(id, valvePos(id));
  });
  // P5-028: the arena as Gonzo's brain sees it; a retry puts the hazards back as the phase's start had them.
  const bossArena = makeGonzoArena({
    hazards,
    restore: (snap) => {
      hazards.reset();
      for (const v of VALVES) arena.setValveOpen(v.id, false);
      physApi?.bus.emit('water:rise', { hold: snap.level });
      hazards.setLevel(snap.level);
      hazards.holdGoal(snap.level);
      for (const v of VALVES) {
        if (!snap.valves[v.id]) continue;
        hazards.valves[v.id] = 'open';
        arena.setValveOpen(v.id, true);
        if (v.id === 'valve_b') hazards.setCurrent(true);
      }
      // An open valve's flood finishes rising (a retry from a phase start caught mid rise).
      if (snap.valves['valve_a'] || snap.valves['valve_b']) hazards.flood(ARENA_HAZ.low.to, ARENA_HAZ.low.over, 'retry');
      if (snap.phase3) hazards.phase(3, 'retry');
    },
  });
  // The AI rats near Haru (the valve camera leans toward them), the last step's.
  let rats: readonly Vec3Tuple[] = [];
  let bossFeet: Vec3Tuple | null = null;
  let valveCam = true;
  let camHeld: { side: 1 | -1; lean: number; arm: number } | null = null;
  let lastGuide: ReturnType<typeof valveGuide> = null;
  // Platforms under a rat standing on one as it sinks: where its top was last step.
  const plateTop = (i: number): number => (PLATFORMS[i]?.top ?? 0) - (hazards.drops[i] ?? 0);
  let lastTops = PLATFORMS.map((_, i) => plateTop(i));
  k.colliders.push(...arena.kit.colliders);
  k.balanceLines.push(...arena.kit.balanceLines);
  k.poles.push(...arena.kit.poles);
  practicals.push(...arena.practicals);
  volumes.push(...arena.volumes);
  drips.push(...arena.drips);
  // The reach's cards on the canal, and on a clear night the junk wall lighter's amber in the chamber's black water (rain
  // keeps CH2_end's water as it was).
  const reflectionCards: ReflectionCardSpec[] = [...reach.cards, ...fort.cards, ...arena.cards];
  if (!wet) reflectionCards.push({ center: [LAMP.x, LAMP.y, LAMP.z], half: [0.02, 0.035, 0.02], color: LIGHTS.lamp.color, intensity: 1.6, floorY: WATER.y, practical: lampP });

  await ctx.slice?.();
  // ---- Merge the drawn parts by surface.
  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `drains_${mat}`;
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') {
      m.userData['bake'] = 'target';
      m.userData['bakeBudget'] = { group: 'chamber', max: BAKE_BUDGET.chamber };
    }
    root.add(m);
  }
  // P5-007 the reach's parts, merged on their own: a coarse bake density (its long walls and floors), so the bake's
  // triangle budget still refines the chamber as before (the CH2_end shots there must not change).
  const reachGeos = reach.kit.pb.build();
  for (const [mat, geo] of reachGeos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `drains_reach_${mat}`;
    reach.drawn.push(m);
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') {
      m.userData['bake'] = 'target';
      m.userData['bakeTess'] = REACH_BAKE_TESS;
      m.userData['bakeBudget'] = { group: 'reach', max: BAKE_BUDGET.reach };
    }
    root.add(m);
  }
  // Bake fills (bake only: no gem, no probes, no GPU): the cold street light spilling off the landing and the water onto the
  // walls, the lamp's warm spill on the junk and the west wall, the culvert's end.
  const COLD = 0x7fb6d8;
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[0, 0.5, 1.2], { color: COLD, intensity: 1.6, distance: 2.0, decay: 1.7 }],
    [[0.4, 0.3, -0.2], { color: COLD, intensity: 1.2, distance: 2.2, decay: 1.7 }],
    [[-1.4, 0.6, 0.6], { color: COLD, intensity: 0.9, distance: 1.6, decay: 1.7 }],
    [[1.5, 0.6, 0.4], { color: COLD, intensity: 0.9, distance: 1.6, decay: 1.7 }],
    [[-0.5, 0.8, -1.8], { color: 0xff9a50, intensity: 1.2, distance: 1.8, decay: 1.7 }],
    [[0, 0.6, 3.0], { color: COLD, intensity: 0.8, distance: 1.4, decay: 1.7 }],
    // The far walls the lights miss (east, north east, west) and the slab round the grates: a faint cold sheen so the well
    // reads as a round room and not a black void.
    [[1.6, 1.0, -0.7], { color: COLD, intensity: 1.1, distance: 1.8, decay: 1.7 }],
    [[1.1, 1.0, -1.7], { color: COLD, intensity: 0.9, distance: 1.6, decay: 1.7 }],
    [[-1.7, 1.0, -0.4], { color: COLD, intensity: 0.9, distance: 1.6, decay: 1.7 }],
    [[0.2, 2.05, 0.5], { color: COLD, intensity: 0.9, distance: 1.6, decay: 1.7 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'drains_bake_fill');

  // ---- P5-049: the tunnel's dark behind the junk wall, as the chamber sees it through the gaps in the junk. While the camera
  // is in the chamber the reach is not drawn (`REACH_CULL`), so this card stands in for it: one unlit plane just behind the
  // junk, facing the chamber (from the tunnel it is a back face, never drawn), shown only while the reach is hidden. Not a
  // surface of the bake or the probes ('haze' in its name keeps it out of their rays).
  const tunnelHaze = (() => {
    const g = new THREE.PlaneGeometry(2 * OUTFLOW.halfW + 0.04, OUTFLOW.top + 0.02 - WATER.bed);
    g.translate(0, (OUTFLOW.top + 0.02 + WATER.bed) / 2, JUNK.z0 - 0.03);
    geosOwn.push(g);
    const mat = new THREE.MeshBasicMaterial({ color: TUNNEL_HAZE.color });
    matsOwn.push(mat);
    const m = new THREE.Mesh(g, mat);
    m.name = 'drains_tunnel_haze';
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData['reflectCard'] = false;
    root.add(m);
    return m;
  })();

  // ---- The CH2_end chamber lights (P4-038): in the scene at 0 from the build (no program change when the cutscene starts).
  const cutFill = new THREE.PointLight(CUT_LIGHTS.fill.color, 0, CUT_LIGHTS.fill.dist, 1.5);
  cutFill.position.set(...CUT_LIGHTS.fill.pos);
  const cutRim = new THREE.SpotLight(CUT_LIGHTS.rim.color, 0, CUT_LIGHTS.rim.dist, CUT_LIGHTS.rim.angle, 0.8, 1.5);
  cutRim.position.set(...CUT_LIGHTS.rim.pos);
  cutRim.target.position.set(...CUT_LIGHTS.rim.at);
  for (const l of [cutFill, cutRim]) {
    l.castShadow = false;
    l.userData['noLight'] = true;
  }
  cutFill.name = 'drains_cut_fill';
  cutRim.name = 'drains_cut_rim';
  root.add(cutFill, cutRim, cutRim.target);

  // ---- Gonzo and the thief, staged on demand (the debug stage, the CH2_end cutscene: `cutsceneStage`, staging.ts).
  const staging = new DrainStaging(root, water, [
    { light: cutFill, cd: CUT_LIGHTS.fill.cd },
    { light: cutRim, cd: CUT_LIGHTS.rim.cd },
  ]);
  let simT = 0;
  const camPos = new THREE.Vector3();

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries({ ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS, ...ARENA_ANCHORS, ...ARENA_CUT_CAMS })) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    landing: pose([-0.55, 0.42, 2.05], [0.1, 0.15, 0.2]),
    grate_down: pose([0.04, TOP - 0.06, GRATE.z + 0.12], [0.02, LANDING.top, 0.62]),
    // Low on the water in front of him (he looms over the camera), the landing behind it.
    gonzo: pose([0.27, 0.13, 0.28], [GONZO.x, 0.13, GONZO.z]),
    dive: pose([-0.32, 0.42, 1.5], [DIVE.x - 0.02, 0.02, DIVE.z + 0.05]),
    junk: pose([-0.62, 0.42, -0.72], [-0.55, 0.42, -2.25]),
    overview: pose([1.6, 1.95, 1.7], [-0.3, 0.1, -0.7]),
    // P5-026 the arena: the boss view (high and back over the entry, the whole low ring and both valves), a low wide one.
    // The boss camera: behind and over Haru on the low ring, Gonzo in the grate's pool beyond (the fight's framing).
    arena_boss: pose([ARENA.cx + 1.65, 0.85, ARENA.cz + 1.3], [ARENA.cx + 0.6, 0.18, ARENA.cz + 0.4]),
    arena_wide: pose([ARENA.cx - 0.6, 2.2, ARENA.cz + 6.75], [ARENA.cx, 0.3, ARENA.cz - 2.0]),
    arena_valves: pose([ARENA.cx - 1.4, 1.5, ARENA.cz + 0.4], [ARENA.cx - 5.6, 0.7, ARENA.cz - 0.2]),
    // P5-027: the flood current's lane from its south side by the outflow (its streaks), and the low ring by the SW ramp from
    // over the middle (the flood's level on the walkway's face: its foam line).
    arena_current: pose([ARENA.cx + 4.55, 0.78, ARENA.cz + 1.75], [ARENA.cx + 4.1, 0.04, ARENA.cz - 0.05]),
    arena_flood: pose([ARENA.cx - 2.2, 1.0, ARENA.cz + 2.2], [ARENA.cx - 5.0, 0.12, ARENA.cz + 1.0]),
  };

  // ---- P5-030: the night storm (M36, M40): lightning through the grates (the lights already there, render only), heavy rain
  // falling through the arena's and the fortress's grates, the thunder after each flash. Built only in the storm.
  const storm = variant.weather === 'storm' ? buildStorm() : null;
  function buildStorm(): DrainStorm {
    const named = (name: string): Array<THREE.PointLight | THREE.SpotLight> => {
      const out: Array<THREE.PointLight | THREE.SpotLight> = [];
      root.traverse((o) => {
        const l = o as THREE.PointLight;
        if (o.name === name && (l.isPointLight || (o as THREE.SpotLight).isSpotLight)) out.push(l);
      });
      return out;
    };
    const lights: StormLightSpec[] = [];
    for (const l of named('arena_grate')) lights.push({ light: l, gain: STORM_FLASH.arenaKey, practical: true });
    for (const l of named('arena_fill')) lights.push({ light: l, gain: STORM_FLASH.arenaFill });
    for (const l of named(FORT_GRATE.id)) lights.push({ light: l, gain: STORM_FLASH.grateKey, practical: true });
    for (const l of named('fort_fill')) lights.push({ light: l, gain: STORM_FLASH.fill });
    for (const g of REACH_GRATES) for (const l of named(g.id)) lights.push({ light: l, gain: STORM_FLASH.grateKey, practical: true });
    lights.push({ light: grateLight, gain: STORM_FLASH.grateKey, practical: true }, { light: waterLight, gain: STORM_FLASH.grateKey, practical: true });
    const columns: RainColumnSpec[] = [
      { id: 'arena', x: ARENA_GRATE.x, z: ARENA_GRATE.z, w: ARENA_GRATE.w, d: ARENA_GRATE.d, top: ARENA.top + 0.25, floor: () => LOW_FLOOR_ARENA + Math.max(ARENA_WATER.dry, hazards.level), count: STORM_FLASH.arenaStreaks, spread: 0.12 },
      { id: 'fort', x: FORT_GRATE.x, z: FORT_GRATE.z, w: FORT_GRATE.w, d: FORT_GRATE.d, top: YARD.top + 0.25, floor: CHANNEL.surface, count: STORM_FLASH.fortStreaks, spread: 0.06 },
    ];
    const grates: Vec3Tuple[] = [
      [ARENA_GRATE.x, ARENA.top + 0.4, ARENA_GRATE.z],
      [FORT_GRATE.x, YARD.top + 0.4, FORT_GRATE.z],
      ...REACH_GRATES.map((g) => [g.x, 2.7 + 0.4, g.z] as Vec3Tuple),
      [GRATE.x, TOP + 0.4, GRATE.z],
    ];
    const s = new DrainStorm(root, {
      columns,
      lights,
      sky: { material: skyMat, base: 1.1, gain: STORM_FLASH.sky },
      rumbleAt: (cam) => {
        if (!cam) return grates[0] as Vec3Tuple;
        let best = grates[0] as Vec3Tuple;
        let bd = Infinity;
        for (const g of grates) {
          const d = Math.hypot(g[0] - cam.x, g[2] - cam.z);
          if (d < bd) {
            bd = d;
            best = g;
          }
        }
        return best;
      },
      emit: (id, pos, gain) => physApi?.bus.emit('sfx:play', { id, pos: [...pos] as Vec3Tuple, gain }),
    });
    const [arenaRain, fortRain] = s.meshes;
    if (arenaRain) arena.drawn.push(arenaRain);
    if (fortRain) fort.drawn.push(fortRain);
    disposers.push(() => s.dispose());
    return s;
  }

  // P5-049: the reach's drawables are hidden while the camera is in the entrance chamber (`REACH_CULL`). Render only: the
  // bake and the probes read them as shown (`RENDER_CULL`), and the lights stay (their count must not change in play).
  reach.drawn.push(...fort.reachDrawn);
  for (const o of reach.drawn) o.userData[RENDER_CULL] = true;
  // P5-013: the fortress is hidden with the reach from the chamber, and from the reach's south part too (`FORT_CULL`).
  for (const o of fort.drawn) {
    o.userData[RENDER_CULL] = true;
    o.userData['fortCull'] = true;
  }
  // P5-026: the arena is drawn only from the yard's west part and past it (`ARENA_CULL`); from inside it the reach and the
  // fortress are hidden. Its tunnel is never culled; a haze card stands in for whichever side is hidden.
  for (const o of arena.drawn) {
    o.userData[RENDER_CULL] = true;
    o.userData['arenaCull'] = true;
  }
  let frames = 0;
  let reachShown = true;
  let reachPin: boolean | null = null;
  let fortShown = true;
  let fortPin: boolean | null = null;
  let arenaShown = true;
  let arenaPin: boolean | null = null;
  let camIn = false;
  const showReach = (on: boolean): void => {
    if (reachShown === on) return;
    reachShown = on;
    for (const o of reach.drawn) o.visible = on;
  };
  const showFort = (on: boolean): void => {
    if (fortShown === on) return;
    fortShown = on;
    for (const o of fort.drawn) o.visible = on;
  };
  const showArena = (on: boolean): void => {
    if (arenaShown === on) return;
    arenaShown = on;
    for (const o of arena.drawn) o.visible = on;
    arena.water.shown(on);
  };
  const update = (t: number, dt: number, look: ResolvedLook, camera?: THREE.Camera): void => {
    if (camera) {
      // The haze card from the first frame (the load's warm up drew it): only from the chamber side of the show line, so a
      // camera following the rat out of the gate never has it in front of the rat. The reach after the warm up frames.
      const z = camPos.copy(camera.position).z;
      const x = camPos.x;
      // P5-026: from inside the arena the reach and the fortress are hidden (lights stay).
      camIn = inArena(x);
      const fromReach = reachPin ?? (reachDrawnFrom(z) && !camIn);
      tunnelHaze.visible = !fromReach;
      if (++frames > REACH_CULL.afterFrames || reachPin !== null) showReach(fromReach);
      if (frames > REACH_CULL.afterFrames || fortPin !== null || reachPin !== null) showFort(fortPin ?? ((reachPin ?? fromReach) && fortDrawnFrom(z)));
      if (frames > REACH_CULL.afterFrames || arenaPin !== null) showArena(arenaPin ?? arenaDrawnFrom(x, z));
      arena.haze.arenaEnd.visible = !arenaShown;
      arena.haze.door.visible = !fortShown && arenaShown;
    }
    simT = t;
    lampScale = look.lighting.practicals;
    setStealthIntensity(lamp, LIGHTS.lamp.cd * practicalLevel(lampP, lampScale) * candleFlicker(t, 0.7));
    water.update(t);
    reach.update(t, lampScale);
    fort.update(t, lampScale);
    arena.update(t, lampScale);
    staging.update(t, dt);
    storm?.update(t, camera ? camPos.copy(camera.position) : null, lightMotionCalm.force ?? lightMotionCalm.on, atmosphereClock.hold ?? t);
  };

  return {
    id: ID,
    root,
    colliders: k.colliders,
    anchors,
    cameraPoses,
    // Built links: back to the alley, P5-013 the sento through its outflow pipe (conn_sento_drains); regions.json also lists
    // den and subway (later P5 tasks).
    links: [
      { to: 'back_alley', via: 'entrance_grate' },
      { to: 'sento', via: 'sento_outflow' },
    ],
    // The outflow's link fires in the pipe's mouth (walking along the east ledge past it never does).
    linkAt: { sento_outflow: 'sento_pipe_in' },
    linkRadius: { sento_outflow: 0.1 },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0.5, 0), halfSize: 3.2, follow: true },
    // P5-007 the first reach: currents, rafts, the junk gate, the routes' shelf pipe, high pipe and downpipe, the camp.
    flows: [...reach.flows, ...fort.flows],
    // Foam on black water under a 3.4 exposure lift: fainter and greyer than the lab's lamp lit channel, still reading.
    flowCues: { alpha: 0.55, color: 0.42 },
    rafts: reach.rafts,
    squeezeGaps: [...reach.squeezeGaps, ...fort.squeezeGaps],
    // P5-013 the fortress: the chute (a slide), the pull-tab chain (a swing), the ledger (a bulky carry), the ledger pipe's camera.
    slides: fort.slides,
    swingCords: fort.swingCords,
    props: fort.props,
    tubeAt: fort.tubeAt,
    // P5-027: at a valve the camera frames the wheel, Haru and the rats coming at him (`valveGuide`); else the fortress's.
    cameraGuide: (feet, facing) => {
      if (valveCam && inArena(feet[0])) {
        // P5-029: Gonzo counts from the boss camera's 6 m (the grunts from the valve camera's own range).
        const g = valveGuide(feet, rats, (id) => hazards.guideLive(id), camHeld, bossFeet ? [bossFeet] : []);
        lastGuide = g;
        if (g) {
          camHeld = { side: g.side, lean: g.lean, arm: g.arm };
          return { yaw: g.yaw, arm: g.arm, pitch: g.pitch };
        }
      }
      camHeld = null;
      return fort.cameraGuide(feet, facing);
    },
    balanceLines: k.balanceLines,
    poles: k.poles,
    // P5-026: the valves' prompts; P5-027 interact held 3 s turns one (`arenaHazards.ts`).
    interactables: arena.interactables,
    // P5-026: the arena's low ring floods (P5-027: valve A to 0.06, a wade; phase 3 to 0.3, swim depth); a dry room at every
    // load (the drawn 0.02 sheet). The hazards' current follows the level.
    risingWater: {
      spec: ARENA_RISING,
      show: (level: number) => {
        arena.water.show(level);
        hazards.setLevel(level);
      },
    },
    onLeave: () => stopFloodRush(),
    onPhysics: (api) => {
      physApi = api;
      // The boss brain (or a mission script) asks for a phase's hazards: phase 3 floods the middle and sinks the platforms.
      api.bus.on('arena:phase', (e) => hazards.phase(e.phase));
    },
    // P5-027: the hazards step on the sim clock; the current slam acts on Gonzo after his own step.
    stepBoss: (dt, boss, ratFeet) => {
      rats = ratFeet;
      bossFeet = boss && boss.alive() ? boss.feet : null;
      hazards.step(dt);
      hazards.stepBoss(dt, boss);
    },
    // P5-027: the flood slows Gonzo and the grunts (x0.6 wading, Gonzo x0.5 in the current's path).
    actorSpeedMul: (feet, who) => actorMul(feet, hazards, who),
    // P5-027: a platform sinking under Haru takes him down with it (he swims off once it is under).
    carryRat: (feet) => {
      const tops = PLATFORMS.map((_, i) => plateTop(i));
      let out: Vec3Tuple | null = null;
      PLATFORMS.forEach((p, i) => {
        const was = lastTops[i] ?? p.top;
        const now = tops[i] ?? p.top;
        if (out || now >= was - 1e-6) return;
        const [x, z] = platformAt(p);
        if (Math.hypot(feet[0] - x, feet[2] - z) > PLATFORM.radius + 0.02 || Math.abs(feet[1] - was) > 0.03) return;
        out = [feet[0], now, feet[2]];
      });
      lastTops = tops;
      return out;
    },
    campSpawns: [...reach.campSpawns, ...fort.campSpawns],
    ratNav: { min: [REACH.x0, LEDGER_ROOM.z0], max: [REACH.x1, CHAMBER.r] },
    // P5-028: the arena's own rat nav area (the low ring, the ramps and the walkway; the platforms over 0.85 are left out).
    ratNavAreas: [{ id: 'arena', min: [ARENA.cx - ARENA.r - 0.1, ARENA.cz - ARENA.r - 0.1], max: [ARENA.cx + ARENA.r + 0.1, ARENA.cz + ARENA.r + 0.1], floorY: LOW_FLOOR_ARENA, top: 0.85 }],
    bossArena,
    groundY: WATER.y,
    indoor: true,
    env: 'interior',
    exposureBoost: DRAINS_LOOK.exposureBoost,
    aoScale: DRAINS_LOOK.aoScale,
    look: DRAINS_LOOK.look,
    bakeLook: DRAINS_LOOK.bake,
    // P7-145: no bake atlas here. On the High perf view the atlas variant measured 0.26 ms slower than the split
    // geometry (bakecheck --atlas-ab, IQR 0.02): here the vertex bake programs run 0.14 ms under the plain ones, a driver
    // layout the atlas variant does not get (P5-085 saw the same sensitivity).
    bakeAtlasSkip: false,
    // P7-193: High draws at 0.9 of its pixel ratio here. At full resolution the storm view (storm_drains_storm) measured
    // 10.7 to 10.8 ms gpuCost on an idle machine, over the 10.5 ms High budget, and the entrance chamber 10.3; at 0.9 they
    // read 9.0 and 8.5 (the cost is fill: water, wet brick, AO and SSR on every pixel).
    highRenderScale: STORM_DRAINS_HIGH_RENDER_SCALE,
    reverb: 'pipe',
    // P5-008: the brick floors and quays are wet in any weather: the claws sound damp on them (foley only).
    foleyDamp: true,
    reflectionCards,
    volumes,
    drips,
    lightMotion: motion,
    killVolumes: [
      { min: [-R - 0.2, FOOT - 0.3, -R - 0.2], max: [R + 0.2, WATER.kill, R + 0.2] },
      { min: [-OUTFLOW.halfW, FOOT - 0.3, OUTFLOW.z1], max: [OUTFLOW.halfW, WATER.kill, -R + 0.1] },
    ],
    foleySpots: [
      { x: TRICKLE_X, z: (CULVERT.z1 + LANDING.z0) / 2, rx: 0.12, rz: (CULVERT.z1 - LANDING.z0) / 2, surface: 'water' },
      { x: GRATE.x - 0.16, z: GRATE.z + 0.1, rx: 0.25, rz: 0.18, surface: 'water' },
    ],
    creatures: {
      moths: [],
      roaches: [{ id: 'drains_landing', y: LANDING.top, min: [LANDING.x0 + 0.1, LANDING.z0 + 0.15], max: [LANDING.x1 - 0.1, 2.1], count: 3, homes: [[-0.95, 1.9], [0.95, 1.75], [-0.5, 2.15]] }],
    },
    update,
    debugCommand: (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>;
      if (cmd === 'drainInfo') {
        return {
          id: ID,
          weather: variant.weather,
          wet,
          chamber: CHAMBER,
          water: water.info(),
          gonzo: staging.gonzo?.info() ?? null,
          staging: staging.info(),
          junk: JUNK,
          stubs: STUB_ANCHOR_IDS.length,
          colliders: k.colliders.length,
          drawn: [...geos.keys()],
          lamp: { intensity: lamp.intensity, stealth: lamp.userData['stealthIntensity'] ?? null },
        };
      }
      // P5-049: whether the reach is drawn now (the camera's side of the show line) and how many drawables it hides.
      // `{pin: true|false}` holds it shown or hidden (an A/B of what the cull hides), `{pin: null}` gives it back to the camera.
      if (cmd === 'reachCull') {
        if ('pin' in a) {
          reachPin = typeof a['pin'] === 'boolean' ? a['pin'] : null;
          if (reachPin !== null) {
            showReach(reachPin);
            tunnelHaze.visible = !reachPin;
          }
        }
        if (typeof a['haze'] === 'number') (tunnelHaze.material as THREE.MeshBasicMaterial).color.setHex(a['haze']);
        return { shown: reachShown, haze: tunnelHaze.visible, pin: reachPin, showZ: REACH_CULL.showZ, camZ: +camPos.z.toFixed(3), drawn: reach.drawn.length, frames, fort: { shown: fortShown, pin: fortPin, showZ: FORT_CULL.showZ, drawn: fort.drawn.length } };
      }
      // P5-013: the fortress's draw cull (`FORT_CULL`); `{pin: true|false|null}` as reachCull's.
      if (cmd === 'fortCull') {
        if ('pin' in a) {
          fortPin = typeof a['pin'] === 'boolean' ? a['pin'] : null;
          if (fortPin !== null) showFort(fortPin);
        }
        return { shown: fortShown, pin: fortPin, showZ: FORT_CULL.showZ, camZ: +camPos.z.toFixed(3), drawn: fort.drawn.length };
      }
      if (cmd === 'drainSmall') return [...smalls, ...floats, ...reach.smalls, ...fort.smalls, ...arena.smalls].map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      // P5-026 the arena: `{current: true|false}` shows the flood current's cue sheet (the zone itself is the runtime's:
      // `region('waterZone', {zone: currentZone})`, P5-027 turns it on with valve B), `{pin}` holds its draw cull. The read: the
      // water (the level the runtime's rising water last gave, the drawn sheet's height over the floor), the valves (prompt,
      // presses), the platforms (top, drawn y), the jumps of the platform route, the cull, the current's zone at a level.
      // P5-027 staging ops (never for the autopilot): `{op: 'valve', id, open: true|false}` (opens it as a finished turn would:
      // its flood or its current; false shuts it again, its prompt back), `{op: 'flood', to, over}` (a rise to `to` m over the
      // floor at the pace of `over` s from dry), `{op: 'current', on}` (the flood current and its cues), `{op: 'phase', n}` (a
      // phase's hazards, as `arena:phase`), `{op: 'platforms'}` (back up), `{op: 'reset'}` (valves shut, current off, platforms
      // up; the water is `region('water', {level})`), `{op: 'valveCam', on}` (the valve camera; off is the framing check's
      // negative control). The read adds `hazards` (valves, level, current, phase 3's clock, the drops, counts, the slam).
      // P5-030: the storm (`{pin: 0..1 | null}` holds the lightning at a level; the read: level, flashes, thunder, lights).
      if (cmd === 'storm') {
        if (!storm) return { on: false };
        if ('pin' in a) storm.pin(typeof a['pin'] === 'number' ? a['pin'] : null);
        return { on: true, ...storm.info() };
      }
      if (cmd === 'arena') {
        const op = typeof a['op'] === 'string' ? a['op'] : null;
        if (op === 'valve' && typeof a['id'] === 'string' && VALVES.some((v) => v.id === a['id'])) {
          const id = a['id'];
          if (a['open'] === false) {
            hazards.valves[id] = 'shut';
            arena.setValveOpen(id, false);
            if (id === 'valve_b') hazards.setCurrent(false);
          } else {
            arena.setValveOpen(id, true);
            hazards.open(id, valvePos(id), 'debug');
          }
        } else if (op === 'flood' && typeof a['to'] === 'number') hazards.flood(a['to'], typeof a['over'] === 'number' ? a['over'] : ARENA_HAZ.low.over, 'debug');
        else if (op === 'current') hazards.setCurrent(a['on'] !== false);
        else if (op === 'phase' && typeof a['n'] === 'number') hazards.phase(a['n'], 'debug');
        else if (op === 'platforms') hazards.resetPlatforms();
        else if (op === 'reset') {
          hazards.reset();
          for (const v of VALVES) arena.setValveOpen(v.id, false);
        } else if (op === 'valveCam') valveCam = a['on'] !== false;
        if (typeof a['current'] === 'boolean') arena.water.current(a['current']);
        if ('pin' in a) {
          arenaPin = typeof a['pin'] === 'boolean' ? a['pin'] : null;
          if (arenaPin !== null) showArena(arenaPin);
        }
        const w = arena.water.info();
        return {
          center: [ARENA.cx, ARENA.cz],
          r: ARENA.r,
          levels: ARENA_WATER,
          water: w,
          currentZone: arenaCurrentZone(typeof a['level'] === 'number' ? a['level'] : Math.max(w.level, ARENA_WATER.low)),
          valves: VALVES.map((v) => {
            const it = arena.interactables.find((i) => i.id === v.id);
            return { id: v.id, label: v.label, prompt: it?.pos ?? null, radius: it?.radius ?? null, presses: w.presses[v.id] ?? 0, wheelTurn: +(arena.wheels.get(v.id)?.rotation.z ?? 0).toFixed(3) };
          }),
          platforms: PLATFORMS.map((p) => ({ id: p.id, top: p.top, y: +(arena.platforms.get(p.id)?.position.y ?? 0).toFixed(3), sink: p.sink })),
          gaps: platformGaps().map((g) => ({ ...g, gap: +g.gap.toFixed(3), rise: +g.rise.toFixed(3) })),
          // P5-028: what a fight bot needs of the room (the walkway, its span, the ramps' feet and tops, the current's lane).
          walk: { r0: RING_WALK.r0, r1: RING_WALK.r1, top: RING_WALK.top, a0: RING_WALK.a0, a1: RING_WALK.a1 },
          ramps: RAMPS.map((rp) => {
            const [fx, fz] = arenaPoint(rp.rIn - 0.35, rp.a);
            const [tx, tz] = arenaPoint(RING_WALK.r0 + 0.3, rp.a);
            return { id: rp.id, a: rp.a, foot: [+fx.toFixed(3), LOW_FLOOR_ARENA, +fz.toFixed(3)], top: [+tx.toFixed(3), RING_WALK.top, +tz.toFixed(3)] };
          }),
          lane: { min: [...ARENA_FLOW.min], max: [...ARENA_FLOW.max] },
          junk: JUNK_PILES.map((jp) => {
            const [x, z] = arenaPoint(jp.r, jp.a);
            return { id: jp.id, at: [+x.toFixed(3), LOW_FLOOR_ARENA, +z.toFixed(3)], r: 0.6 };
          }),
          cull: { shown: arenaShown, pin: arenaPin, camIn, camX: +camPos.x.toFixed(3), drawn: arena.drawn.length, reach: reachShown, fort: fortShown, showX: ARENA_CULL.showX, insideX: ARENA_CULL.insideX },
          hazards: { ...hazards.info(), numbers: ARENA_HAZ, valveCam, camReach: VALVE_CAM.reach, guide: lastGuide ? { ...lastGuide, yaw: +lastGuide.yaw.toFixed(3) } : null },
          wheels: VALVES.map((v) => ({ id: v.id, at: (() => {
            const [x, z] = arenaPoint(ARENA.r - 0.12, v.a);
            return [+x.toFixed(3), 0.8, +z.toFixed(3)];
          })() })),
        };
      }
      if (cmd === 'drainStage') {
        // `{gonzo: rise 0..1 | null, face, dive: true}`: Gonzo reared up in the water at gonzo_rise (the water hides him
        // below the rise), and the thief's dive rings at dive_spot from now.
        if ('gonzo' in a) {
          const rise = a['gonzo'];
          if (typeof rise === 'number') {
            // He looks at the landing's lip (where Haru stands in CH2_end) unless told otherwise.
            const look = Array.isArray(a['look']) ? (a['look'] as [number, number, number]) : ([0, LANDING.top + 0.08, LANDING.z0 + 0.15] as [number, number, number]);
            staging.placeGonzo({ x: GONZO.x, z: GONZO.z, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : GONZO.yaw, rise, look, ...(typeof a['face'] === 'string' ? { face: a['face'] } : {}) });
          } else staging.removeGonzo();
        }
        if (a['dive'] === true) water.dive(DIVE.x, DIVE.z, simT);
        else if (a['dive'] === false) water.dive(0, 0, -10);
        if (typeof a['light'] === 'number') staging.setLight(a['light']);
        return { gonzo: staging.gonzo?.info() ?? null, water: water.info() };
      }
      return undefined;
    },
    cutsceneStage: (args, o) => {
      // P5-034 (CH4_end): the storm (`lightning: true` one staged flash, `storm: 'fade'` quiets it, `'on'` gives it back)
      // and the arena's water (`water: 'still'`: the current and its cues off; `'low'`: held at the wade). The end (null) keeps a quieted storm and the
      // still water (the end beat and the results follow on that arena); a storm only flashed gets its schedule back.
      if (args === null) {
        if (storm && !((storm.info().staged?.quiet ?? 0) > 0)) storm.stage({ on: false });
      } else {
        if (args['lightning'] === true) storm?.stage({ flash: true, ...(o?.instant ? { instant: true } : {}) });
        if (args['storm'] === 'fade' || typeof args['storm'] === 'number') storm?.stage({ fade: typeof args['storm'] === 'number' ? args['storm'] : true, ...(o?.instant ? { instant: true } : {}) });
        else if (args['storm'] === 'on') storm?.stage({ on: false });
        if (args['water'] === 'still') hazards.setCurrent(false);
        // `water: 'low'`: the ring's water held at the wade (where phase 3's drain leaves it after the win: Gonzo lies half
        // out of it), whatever stood before (a debug start mid flood).
        if (args['water'] === 'low') {
          physApi?.bus.emit('water:rise', { hold: ARENA_WATER.low });
          hazards.setLevel(ARENA_WATER.low);
          hazards.holdGoal(ARENA_WATER.low);
        }
      }
      staging.stage(args, o);
    },
    dispose: () => {
      staging.dispose();
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      for (const g of reachGeos.values()) g.dispose();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      propKit.dispose();
    },
  };
}

export const stormDrains: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
