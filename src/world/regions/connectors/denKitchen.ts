import * as THREE from 'three';
import type { BuildContext, BuiltRegion, CameraPose, RegionHazard, RegionModule, RegionVariant } from '../../region';
import type { Practical } from '../../../render/materials';
import { practicalLevel } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import { addBakeFill, litMaterial, type BakeFill } from '../../../render/bakeData';
import type { BakeLookTweak } from '../../../render/bake';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import type { Placement } from '../../prefabs/placement';
import type { V3 } from '../../prefabs/parts';
import { castsShadow } from '../../prefabs/propMats';
import { ConnectorKit, bendPath, conduit, drainGrateExit, pathCapsules, pathNearest, pathPointAt, pipeEnd, pipeRun, solidGround, verticalClimb } from '../../prefabs/connectors/kit';
import { dripLandings, dripLook } from '../../connectors/drip';
import { BEND_R, CAVITY, CONNECTOR_ANCHORS, DRIP, DRIP_HIT, DRIP_SPEC, FOOTING, GRATE, LINE, LINE_Y, PIPE, PIPE_A, PIPE_C, SHELF, SLAB, STACK, STEP, TROUGH } from './denKitchenLayout';

/**
 * conn_den_kitchen (P2-076): the playable connector from the den's kitchen pipe up to the ramen kitchen's floor drain.
 * Layout and the walk in `denKitchenLayout.ts`; pieces from the connector kit. No guards; one drip to time.
 */

const ID = 'conn_den_kitchen';
/** Smoothstep from 0 to 1 over u in [0, 1]. */
const smooth01 = (u: number): number => {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
};
const HALF_PI = Math.PI / 2;
/** Colours of the light: warm den lantern light behind, the kitchen's cool fluorescent light ahead (the goal reads teal-white). */
const DEN_WARM = 0xc06a24;
const KITCHEN_COOL = 0x7fb8c8;

/**
 * P2B-023 connector look pass (render only, as the region passes P2B-019 to P2B-022: none of it reaches the light gem, the
 * probes' hash or the bake's layout hash). The pipe is dark teal (a teal grey liner tint, a teal shadow grade in
 * grades.json `conn_den_kitchen/night/*`), the den's warm light stays a small accent behind the start, and the kitchen's
 * cold light is the goal: a stronger glow down the drain pit and on the shelf (P7-092). Rebake after changing `bake` or a
 * fill: node harness/bin/bakelight.mjs conn_den_kitchen --time night.
 */
export const CONN_LOOK = {
  /** Night lift (render only; was 2.0): the teal liner and grade are darker than the old rust. */
  exposureBoost: 2.3,
  aoScale: 1.5,
  look: { envScale: 0.6, fogColor: 0x0a1a1c, vignette: 0.55 } satisfies RegionLook,
  bake: { bounceGain: 40, bouncePow: 2.6, aoPow: 2.8 } satisfies BakeLookTweak,
  /** Liner tint over the rust texture (was the kit's warm 0xf0d8c0) and the silt bed's. */
  liner: 0xa6c8cc,
  bed: 0x7a8682,
  /** The drain pit's haze, the kitchen ceiling seen through the bars and the pool on the shelf (P7-092: the exit reads). */
  exitGlow: 2.4,
  /** The kitchen's tube light seen down the pit (paler than the light's own colour, so the goal reads white-teal). */
  exitColor: 0xb4e2ee,
  pool: 0.8,
} as const;

/** P2B-023 bake fills (bake only: no gem, no probes, no GPU): teal cold spill a player reads the way by. */
const TEAL = 0x5fc8c0;

async function build(ctx: BuildContext, _variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const k = new ConnectorKit();
  const pb = k.pb;
  const propKit = new PropKit();
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];

  // ---- The pipe: from the den bend (behind the start) north, the bend east, past the fallen slab, into the cavity.
  const path = bendPath([-0.4, -0.3], HALF_PI, [{ len: 0.1 }, { turn: HALF_PI, radius: 0.3 }, { len: PIPE_A.z1 - PIPE_A.z0 }, { turn: -HALF_PI, radius: BEND_R }, { len: CAVITY.x0 - PIPE_C.x0 }]);
  pipeRun(k, {
    path,
    r: PIPE.r,
    cy: PIPE.cy,
    seed: 7,
    ceiling: PIPE.ceiling,
    halfWidth: PIPE.halfW,
    glow: [
      { end: 'start', color: DEN_WARM, peak: 0.5, reach: 1.1 },
      { end: 'end', color: KITCHEN_COOL, peak: 0.6, reach: 1.5 },
    ],
    color: CONN_LOOK.liner,
    bedColor: CONN_LOOK.bed,
    tag: 'pipe',
  });
  // The den end, round its bend: closed by the liner itself, dark (never a glow cap), and a plug so nobody walks out.
  {
    const end = path[0] as { p: [number, number] };
    const cap = new THREE.CircleGeometry(PIPE.r, 24);
    cap.rotateY(HALF_PI);
    const from = pb.parts.length;
    pb.add('pipe', 0x6a5444, cap, { at: [end.p[0], PIPE.cy, end.p[1]] });
    pb.shade(from, () => 0.45);
    k.solid([end.p[0] - 0.05, -0.05, end.p[1] - 0.2], [end.p[0] + 0.02, 0.35, end.p[1] + 0.2], 'rust', 0, { draw: false, tag: 'pipe_plug' });
  }
  // The broken end poking into the cavity.
  pipeEnd(k, { at: [CAVITY.x0 + 0.02, PIPE_C.z], yaw: HALF_PI, r: PIPE.r, cy: PIPE.cy, seed: 9 });

  await ctx.slice?.(); // P7-442: the first stretch of a background build was 54 ms on a phone at 4x
  // ---- The fallen slab past the bend: broken concrete wedged in the pipe, a 9 cm gap under it, rebar and rubble.
  {
    const cx = (SLAB.x0 + SLAB.x1) / 2;
    const len = SLAB.x1 - SLAB.x0;
    k.solid([SLAB.x0, SLAB.gap, PIPE_C.z - 0.15], [SLAB.x1, 0.34, PIPE_C.z + 0.15], 'concrete', 0, { draw: false, tag: 'slab', surface: 'concrete' });
    pb.box('concrete', 0x9a948a, [len, 0.16, 0.34], { at: [cx, SLAB.gap + 0.08, PIPE_C.z], rot: [0.06, 0, -0.05] });
    // Its broken underside: chunks hanging a little under the slab line (never into the 9 cm), and the rebar stubs.
    for (let i = 0; i < 9; i++) {
      const x = SLAB.x0 + 0.02 + (len - 0.04) * ((i * 0.37) % 1);
      const z = PIPE_C.z + (((i * 0.61) % 1) - 0.5) * 0.16;
      pb.box('concrete', [0x9a9488, 0xa8a094, 0x8c867a][i % 3] as number, [0.03, 0.012, 0.025], { at: [x, SLAB.gap + 0.008, z], rot: [0, i * 0.7, 0.1] });
    }
    for (const dz of [-0.07, 0.04]) pb.cyl('rust', 0x6a4632, 0.004, 0.004, 0.14, { at: [SLAB.x0 + 0.03, SLAB.gap + 0.1, PIPE_C.z + dz], rot: [0, 0, 1.2] }, 6);
    // Rubble and grit spilled both sides of the gap.
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1;
      const x = (side > 0 ? SLAB.x1 + 0.02 : SLAB.x0 - 0.02) + side * 0.12 * ((i * 0.43) % 1);
      const z = PIPE_C.z + (((i * 0.29) % 1) - 0.5) * 0.14;
      const c = 0.006 + 0.008 * ((i * 0.53) % 1);
      pb.box('concrete', [0x8c857a, 0x9a9286, 0x7a7468][i % 3] as number, [c * 1.3, c * 0.7, c], { at: [x, c * 0.35, z], rot: [0, i * 1.3, 0] });
    }
  }

  await ctx.slice?.(); // P7-442: the first stretch of a background build was 54 ms on a phone at 4x
  // ---- The cavity between the floors: brick walls, the footing, the trough, the step, the sooty slab overhead.
  const { x0, x1, z0, z1, ceiling } = CAVITY;
  const wallT = 0.12;
  // West wall, the pipe coming through it (the round hole patched with mortar round the pipe).
  {
    const pz = PIPE_C.z;
    const hr = PIPE.r + 0.03;
    k.solid([x0 - wallT, -0.1, z0], [x0, ceiling, pz - hr], 'wallbrick', 0xc0aa96, { surface: 'concrete', tag: 'wall_w' });
    k.solid([x0 - wallT, -0.1, pz + hr], [x0, ceiling, z1], 'wallbrick', 0xc0aa96, { surface: 'concrete', tag: 'wall_w' });
    k.solid([x0 - wallT, PIPE.cy + hr, pz - hr], [x0, ceiling, pz + hr], 'wallbrick', 0xc0aa96, { surface: 'concrete', tag: 'wall_w' });
    const patch = new THREE.Shape([new THREE.Vector2(-hr, -0.14), new THREE.Vector2(hr, -0.14), new THREE.Vector2(hr, hr), new THREE.Vector2(-hr, hr)]);
    const hole = new THREE.Path();
    hole.absarc(0, 0, PIPE.r + 0.013, 0, Math.PI * 2, true);
    patch.holes.push(hole);
    const g = new THREE.ShapeGeometry(patch, 16);
    g.rotateY(HALF_PI);
    pb.add('concrete', 0x8a8070, g, { at: [x0 + 0.002, PIPE.cy, pz] });
  }
  k.solid([x0 - wallT, -0.1, z0 - wallT], [x1 + wallT, ceiling, z0], 'wallbrick', 0xb8a492, { surface: 'concrete', tag: 'wall_s' });
  k.solid([x0 - wallT, -0.1, z1], [x1 + wallT, ceiling, z1 + wallT], 'wallbrick', 0xb8a492, { surface: 'concrete', tag: 'wall_n' });
  k.solid([x1, -0.1, z0], [x1 + wallT, ceiling, z1], 'wallbrick', 0xb0a090, { surface: 'concrete', tag: 'wall_e' });
  // Floor west of the footing (dirty concrete), the footing (brick), the trough (slimy blocks, greasy water), the step.
  k.solid([x0, -0.1, z0], [FOOTING.x0, 0, z1], 'oily', 0x9a9284, { surface: 'concrete', tag: 'floor' });
  k.solid([FOOTING.x0, -0.1, z0], [FOOTING.x1, FOOTING.top, z1], 'brick', 0xb4987e, { surface: 'concrete', tag: 'footing' });
  k.solid([TROUGH.x0, -0.2, z0], [TROUGH.x1, TROUGH.floor, z1], 'slime', 0xa8a496, { surface: 'concrete', tag: 'trough' });
  k.solid([STEP.x0, -0.1, z0], [STEP.x1, STEP.top, z1], 'oily', 0xa29a8c, { surface: 'concrete', tag: 'step' });
  {
    const water = new THREE.PlaneGeometry(TROUGH.x1 - TROUGH.x0 - 0.004, z1 - z0 - 0.004);
    water.rotateX(-HALF_PI);
    pb.add('glue', 0x34403a, water, { at: [(TROUGH.x0 + TROUGH.x1) / 2, TROUGH.water, (z0 + z1) / 2] });
  }
  // The shelf under the drain (an old timber board on two iron brackets) and the slab overhead with the drain's hole.
  k.solid([SHELF.x0, SHELF.top - 0.04, SHELF.z0], [SHELF.x1, SHELF.top, SHELF.z1], 'wood', 0x9a7e5e, { surface: 'wood', tag: 'shelf' });
  for (const bx of [SHELF.x0 + 0.06, SHELF.x1 - 0.08]) pb.box('steel', 0x5a5e62, [0.02, 0.16, 0.02], { at: [bx, SHELF.top - 0.12, SHELF.z1 - 0.06], rot: [0.6, 0, 0] });
  {
    const hw = GRATE.w / 2;
    const gx0 = GRATE.x - hw, gx1 = GRATE.x + hw, gz0 = GRATE.z - hw, gz1 = GRATE.z + hw;
    const top = ceiling + 0.06;
    k.solid([x0 - wallT, ceiling, z0 - wallT], [gx0, top, z1 + wallT], 'soot', 0x8a8780, { tag: 'slab' });
    k.solid([gx1, ceiling, z0 - wallT], [x1 + wallT, top, z1 + wallT], 'soot', 0x8a8780, { tag: 'slab' });
    k.solid([gx0, ceiling, z0 - wallT], [gx1, top, gz0], 'soot', 0x8a8780, { tag: 'slab' });
    k.solid([gx0, ceiling, gz1], [gx1, top, z1 + wallT], 'soot', 0x8a8780, { tag: 'slab' });
    drainGrateExit(k, { x: GRATE.x, z: GRATE.z, y: ceiling, w: GRATE.w, depth: GRATE.depth, light: CONN_LOOK.exitColor, seed: 13, glow: CONN_LOOK.exitGlow });
    // P2-171: the pool of kitchen light on the shelf under the grate, the size of the exit zone (`exitRadius` 0.35 m): a
    // player walks into the bright patch, and there the kitchen takes over. Additive haze on the board, kept on its top.
    {
      const pool = new THREE.PlaneGeometry(0.76, SHELF.z1 - SHELF.z0 - 0.012, 16, 6);
      pool.rotateX(-HALF_PI);
      const poolFrom = pb.parts.length;
      pb.add('haze', 0xcfe8f0, pool, { at: [GRATE.x, SHELF.top + 0.0025, (SHELF.z0 + SHELF.z1) / 2] });
      pb.shade(poolFrom, (px, _py, pz) => CONN_LOOK.pool * (1 - smooth01(Math.hypot(px - GRATE.x, (pz - GRATE.z) * 1.15) / 0.37)));
    }
    // The grate is a lid for the camera too: nothing goes up through the pit into the kitchen's floor.
    k.solid([gx0 - 0.05, ceiling + GRATE.depth - 0.012, gz0 - 0.05], [gx1 + 0.05, ceiling + GRATE.depth + 0.2, gz1 + 0.05], 'soot', 0, { draw: false, tag: 'grate_lid' });
  }

  await ctx.slice?.(); // P7-442: the first stretch of a background build was 54 ms on a phone at 4x
  // ---- The conduit over the trough (balance line), its brackets, and the leaking pipe overhead.
  conduit(k, { id: 'conduit', a: [LINE.x0, LINE_Y, LINE.z], b: [LINE.x1, LINE_Y, LINE.z], r: LINE.r, seed: 5 });
  {
    const y = DRIP.y + 0.045;
    pb.cyl('rust', 0xa88a74, 0.04, 0.04, x1 - x0, { at: [(x0 + x1) / 2, y, DRIP.z], rot: [0, 0, HALF_PI] }, 14);
    pb.cyl('rust', 0x7a5a46, 0.048, 0.048, 0.05, { at: [DRIP.x, y, DRIP.z], rot: [0, 0, HALF_PI] }, 14);
    // Mineral crust and a wet streak where the joint weeps.
    pb.sphere('concrete', 0xd8d4c4, 0.016, { at: [DRIP.x + 0.006, y - 0.04, DRIP.z], scale: [1.6, 0.6, 1.2] }, 8);
    for (const bx of [x0 + 0.25, x1 - 0.25]) pb.box('steel', 0x5a5e62, [0.02, 0.07, 0.02], { at: [bx, ceiling - 0.035, DRIP.z] });
  }
  // A cable bundle along the north wall and old junk: the cavity is a place, not a corridor.
  pb.tube('rubber', 0x2a2a2a, [[x0, 1.55, z1 - 0.04], [x0 + 0.5, 1.5, z1 - 0.04], [x0 + 1.0, 1.56, z1 - 0.04], [x1, 1.52, z1 - 0.04]], 0.012, undefined, 5, 16);
  pb.tube('rubber', 0x3a2a22, [[x0, 1.6, z1 - 0.06], [x0 + 0.6, 1.58, z1 - 0.06], [x0 + 1.3, 1.62, z1 - 0.06], [x1, 1.6, z1 - 0.06]], 0.009, undefined, 5, 16);

  // Signs of rats that came before: droppings by the line, claw scratches up the footing's face, a gnawed bottle cap.
  for (let i = 0; i < 9; i++) {
    const x = FOOTING.x1 - 0.05 - 0.07 * ((i * 0.37) % 1);
    const z = LINE.z - 0.06 + 0.12 * ((i * 0.71) % 1);
    pb.cyl('rubber', 0x241a14, 0.0024, 0.0024, 0.008, { at: [x, FOOTING.top + 0.0024, z], rot: [HALF_PI, i * 0.9, 0] }, 5);
  }
  for (let i = 0; i < 5; i++) {
    const g = new THREE.PlaneGeometry(0.004, 0.09 + 0.04 * ((i * 0.3) % 1));
    g.rotateY(-HALF_PI);
    pb.add('scratch', 0xd8c8b0, g, { at: [FOOTING.x0 - 0.002, FOOTING.top - 0.08, 2.18 + i * 0.03], rot: [0.12 * (i - 2), 0, 0] });
  }
  // Cobwebs in the top corners (soft grey films). P2-171: no spider's thread down from the slab any more: seen from the
  // shelf beyond the grate it read as a rope to climb out by (Anmol jumped at it).
  for (const [cx, cz, ry] of [[x0, z1, Math.PI * 0.75], [x1, z0, -Math.PI * 0.25], [x0, z0, Math.PI * 0.25]] as const) {
    const web = new THREE.CircleGeometry(0.16, 3, 0, Math.PI / 2);
    web.rotateX(Math.PI);
    pb.add('dust', 0xb8b4ac, web, { at: [cx, ceiling - 0.004, cz], rot: [0, ry, 0] });
  }

  // ---- The vent stack (pole) from the step to the shelf, and its exit onto the shelf under the drain.
  verticalClimb(k, {
    id: 'stack',
    foot: [STACK.x, STACK.foot, STACK.z],
    top: [STACK.x, STACK.top, STACK.z],
    drawTop: ceiling,
    r: STACK.r,
    wall: [1, 0],
    exit: [STACK.x - 0.03, SHELF.top, SHELF.z0 + 0.12],
    arc: { mid: Math.PI + 0.5, half: 1.1 },
    lagging: true,
    seed: 3,
  });
  // P2-171: claw scratches and a worn patch at the stack's foot (rats went up here), on the step's top.
  for (let i = 0; i < 4; i++) {
    const g = new THREE.PlaneGeometry(0.004, 0.05 + 0.02 * ((i * 0.37) % 1));
    g.rotateX(-HALF_PI);
    pb.add('scratch', 0xd8c8b0, g, { at: [STACK.x - 0.05 - 0.012 * i, STEP.top + 0.0015, STACK.z - 0.07], rot: [0, 0.5 + 0.15 * (i - 1.5), 0] });
  }

  // P7-098: a build in the background (a trip starting at the den's pipe) spreads over a few frames.
  await ctx.slice?.();

  // ---- Small things (the small-detail rule): in the pipe, on the cavity floor, the footing, the step and the shelf.
  const smalls: Placement[] = [
    { id: 'bottle_cap', pos: [0.05, 0.002, 0.95], yaw: 0.4, tint: 0xc04030 },
    { id: 'cigarette_butt', pos: [-0.04, 0.002, 1.35], yaw: 1.2 },
    { id: 'coin', pos: [0.03, 0.002, 1.75], yaw: 0.2 },
    { id: 'pull_tab', pos: [0.32, 0.002, 2.28], yaw: 2.1 },
    { id: 'rubber_band', pos: [0.66, 0.002, PIPE_C.z - 0.04], yaw: 0.6 },
    { id: 'cigarette_butt', pos: [x0 + 0.12, 0.002, 2.05], yaw: 2.4 },
    { id: 'paper_scrap', pos: [x0 + 0.2, 0.002, 2.8], yaw: 0.9 },
    { id: 'chopsticks', pos: [x0 + 0.14, 0.004, 2.62], yaw: 1.3 },
    { id: 'matchbox', pos: [x0 + 0.28, 0.002, 1.88], yaw: 0.3 },
    { id: 'bottle_cap', pos: [FOOTING.x0 + 0.14, FOOTING.top + 0.002, 2.6], yaw: 1.7, tint: 0xd8c040 },
    { id: 'coin', pos: [FOOTING.x0 + 0.1, FOOTING.top + 0.002, 1.95], yaw: 0.8 },
    { id: 'steel_ball', pos: [STEP.x0 + 0.15, STEP.top + 0.005, 2.0], yaw: 0 },
    { id: 'cigarette_butt', pos: [STEP.x0 + 0.07, STEP.top + 0.002, 2.9], yaw: 0.5 },
    { id: 'pull_tab', pos: [GRATE.x + 0.2, SHELF.top + 0.002, 2.84], yaw: 1.1 },
    { id: 'bottle_cap', pos: [STACK.x - 0.15, SHELF.top + 0.002, 2.98], yaw: 0.2, tint: 0x3a6ac0 },
    { id: 'brick', pos: [x0 + 0.1, 0, 2.9], yaw: 0.4 },
    { id: 'can_crushed', pos: [x0 + 0.22, 0, 1.92], yaw: 2.2 },
    { id: 'bottle_beer', pos: [STEP.x0 + 0.17, STEP.top + 0.03, 1.92], yaw: 0.3, rot: [HALF_PI, 0, 0] },
    { id: 'can_drink', pos: [x0 + 0.1, 0, 3.0], yaw: 0.9 },
    { id: 'paper_scrap', pos: [GRATE.x + 0.35, SHELF.top + 0.002, 3.0], yaw: 2.6 },
  ];
  k.props.push(...smalls);
  const batch = new PropBatch(propKit, { origin: [-1, -1], cell: 20 });
  batch.placeAll(k.props);
  // P7-313: the props built and merged over frames in the trip's background build (one 19 to 21 ms stretch with the decals).
  await batch.prebuild(ctx.slice);
  const props = await batch.buildSliced(ctx.slice);
  root.add(props.group);
  k.colliders.push(...props.colliders);
  disposers.push(() => props.dispose());

  // ---- Decals: grime, rust runs and water rings (delivered art).
  const decals = new DecalBatch(20, [-1, -1]);
  const d = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  const w = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall' });
  decals.addAll([
    d('decal_water_ring', x0 + 0.2, 0.002, 2.3, 0.4, 0.6),
    d('decal_grime_smudge', x0 + 0.15, 0.002, 2.65, 1.2, 0.35),
    d('decal_cigarette_butts', x0 + 0.26, 0.002, 2.12, 0.7, 0.5),
    d('decal_water_ring', STEP.x0 + 0.13, STEP.top + 0.002, 2.25, 1.0, 0.4),
    w('decal_rust_streak', x0 + 0.3, 1.2, z1 - 0.004, 0, 1.1),
  ]);
  await ctx.slice?.();
  const decalsBuilt = decals.build();
  await ctx.slice?.();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());

  // ---- The drip: a bead swelling at the joint, a falling drop, a splash on the conduit (drawn on the sim clock).
  const waterMat = new THREE.MeshStandardMaterial({ color: 0xb8d4d8, roughness: 0.05, metalness: 0, emissive: 0x24383c, emissiveIntensity: 0.35, transparent: true, opacity: 0.8 });
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), waterMat);
  const drop = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), waterMat);
  const splash = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0022, 4, 14), waterMat);
  splash.rotation.x = HALF_PI;
  for (const m of [bead, drop, splash]) {
    m.castShadow = false;
    m.visible = false;
    m.name = 'drip';
    root.add(m);
  }
  const dripTop = DRIP.y;
  const dripBottom = FOOTING.top + 0.004;
  let clock0: number | null = null;
  const drawDrip = (t: number): void => {
    if (clock0 === null) return;
    const look = dripLook(DRIP_SPEC, t - clock0);
    bead.visible = look.bead > 0.02;
    const s = 0.35 + 0.65 * Math.cbrt(look.bead);
    bead.scale.set(s, s * (1 + 0.5 * look.bead), s);
    bead.position.set(DRIP.x, dripTop - 0.006 * s, DRIP.z);
    drop.visible = look.fall !== null;
    if (look.fall !== null) {
      const f = look.fall * look.fall;
      drop.position.set(DRIP.x, dripTop + (dripBottom - dripTop) * f, DRIP.z);
      // A round drop that only stretches a little as it speeds up (P2-171: a long streak read as a line).
      drop.scale.set(1, 1 + 0.6 * look.fall, 1);
    }
    splash.visible = look.splash !== null;
    if (look.splash !== null) {
      const u = look.splash;
      splash.position.set(DRIP.x, dripBottom + 0.012 * (1 - u), DRIP.z);
      splash.scale.setScalar(0.6 + 1.6 * u);
    }
  };
  const hazard: RegionHazard = {
    id: 'drip',
    start: (t) => {
      clock0 = t;
    },
    strikes: (a, b) => (clock0 === null ? [] : dripLandings(DRIP_SPEC, a - clock0, b - clock0).map((l) => ({ pos: [DRIP.x, FOOTING.top, DRIP.z] as [number, number, number], n: l.n, last: l.last }))),
    hit: { min: [DRIP.x - DRIP_HIT.halfX, DRIP_HIT.y0, DRIP.z - DRIP_HIT.halfZ], max: [DRIP.x + DRIP_HIT.halfX, DRIP_HIT.y1, DRIP.z + DRIP_HIT.halfZ] },
    sfx: 'sfx_pipe_drip_plink',
    hitSfx: 'sfx_drip_splash',
  };

  // ---- Lights: the kitchen's light down the drain (the goal, cool white), a cool fill on the stack and shelf, a sliver
  // of blue street light through a vent in the north wall, the warm den light round the bend behind the start.
  const addPoint = (pos: V3, color: number, cd: number, dist: number, decay = 1.7): THREE.PointLight => {
    const l = new THREE.PointLight(color, cd, dist, decay);
    l.position.set(...pos);
    root.add(l);
    practicals.push({ light: l, lightBase: cd, minOn: 1 });
    return l;
  };
  const shaft = new THREE.SpotLight(0xd6ecff, 7, 3.4, 0.62, 0.7, 1.4);
  shaft.position.set(GRATE.x, ceiling + 0.28, GRATE.z);
  shaft.target.position.set(GRATE.x - 0.25, 0.3, GRATE.z - 0.45);
  shaft.castShadow = false;
  root.add(shaft, shaft.target);
  practicals.push({ light: shaft, lightBase: 7, minOn: 1 });
  addPoint([STACK.x - 0.3, 1.38, 2.5], 0xb8d8f0, 0.9, 1.7);
  // P2-171: a cool pool of light on the step round the stack's foot and up its lagging (the way on reads from the footing).
  {
    const l = new THREE.SpotLight(0xd2e8ff, 3.2, 2.2, 0.42, 0.75, 1.3);
    l.position.set(STACK.x - 0.42, 1.45, STACK.z - 0.62);
    l.target.position.set(STACK.x, 0.75, STACK.z - 0.02);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: 3.2, minOn: 1 });
  }
  addPoint([x0 + 0.45, 1.25, 2.75], 0x8aa6d8, 1.1, 2.3);
  addPoint([x0 + 0.35, 0.7, 2.15], 0xffb070, 0.45, 1.5);
  // In the pipe: the den's lantern light coming in behind the start (a narrow warm cone down the straight) and the
  // cavity's light leaking back round the east bend (a cool one). Spots, so the liner right by them is outside the cone.
  const addSpot = (pos: V3, at: V3, color: number, cd: number, angle: number, dist: number): THREE.SpotLight => {
    const l = new THREE.SpotLight(color, cd, dist, angle, 0.85, 1.3);
    l.position.set(...pos);
    l.target.position.set(...at);
    l.castShadow = false;
    root.add(l, l.target);
    practicals.push({ light: l, lightBase: cd, minOn: 1 });
    return l;
  };
  const denGlow = addSpot([-0.02, 0.17, -0.14], [0, 0.02, 1.6], 0xff9a40, 2.8, 0.4, 3.0);
  addSpot([0.14, 0.19, 2.24], [0, 0.03, 1.3], 0xb8d8e0, 0.35, 0.36, 1.6);
  // Emissive slits of the vent in the north wall (the source of the blue sliver).
  {
    const ventMat = new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0x6a8ab8, emissiveIntensity: 1.6, roughness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.012, 0.004), ventMat);
      slit.position.set(x0 + 0.45, 1.42 + i * 0.03, z1 - 0.002);
      root.add(slit);
      disposers.push(() => slit.geometry.dispose());
    }
    pb.box('steel', 0x4a4e52, [0.22, 0.14, 0.01], { at: [x0 + 0.45, 1.465, z1 - 0.006] });
    disposers.push(() => ventMat.dispose());
    practicals.push({ material: ventMat, emissiveBase: 1.6, minOn: 1 });
  }

  await ctx.slice?.();
  // ---- The ground everything lies in (colliders only): no free space round the pipe or behind the walls for the camera.
  const groundBoxes = solidGround(k, {
    min: [-1.6, -0.6, -1.4],
    max: [x1 + 1.2, ceiling + GRATE.depth + 1.0, z1 + 1.2],
    cell: 0.1,
    margin: 0.02,
    open: [
      ...pathCapsules(path, PIPE.cy, PIPE.r + 0.01),
      { kind: 'box', min: [x0, -0.12, z0], max: [x1, ceiling, z1] },
      { kind: 'box', min: [GRATE.x - GRATE.w / 2, ceiling - 0.01, GRATE.z - GRATE.w / 2], max: [GRATE.x + GRATE.w / 2, ceiling + GRATE.depth, GRATE.z + GRATE.w / 2] },
    ],
  });

  await ctx.slice?.();
  // ---- Merge the drawn parts by surface.
  const geos = pb.build();
  await ctx.slice?.(); // P7-442: the merge on a frame of its own, the materials after it
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && mat !== 'haze';
    m.receiveShadow = true;
    m.name = `conn_${mat}`;
    // P2B-023: every opaque lit surface is a bake target (the liner, the bed, the brick, the slab); overlays (haze, dust,
    // scratches), the water film and the glass beads are not.
    if (litMaterial(m.material) && !(m.material as THREE.Material).transparent && mat !== 'glue' && mat !== 'glass') m.userData['bake'] = 'target';
    root.add(m);
  }
  // P2B-023 bake fills: the kitchen's cold light leaking back round the east bend onto the slab and the squeeze (P7-092:
  // conn_up_slab read 0.078), a teal sheen down the straight, the drain pit and the shelf under it (the exit reads from
  // the cavity floor), and the footing's face under the conduit.
  const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
    [[SLAB.x1 + 0.12, 0.2, PIPE_C.z], { color: TEAL, intensity: 1.4, distance: 0.9, decay: 1.7 }],
    [[SLAB.x0 - 0.18, 0.18, PIPE_C.z], { color: TEAL, intensity: 0.8, distance: 0.7, decay: 1.7 }],
    [[0, 0.2, 1.3], { color: TEAL, intensity: 1.0, distance: 1.0, decay: 1.7 }],
    [[0, 0.2, 0.55], { color: TEAL, intensity: 0.7, distance: 0.8, decay: 1.7 }],
    [[GRATE.x, ceiling + 0.1, GRATE.z], { color: 0xcfeef2, intensity: 2.6, distance: 1.1, decay: 1.7 }],
    [[GRATE.x - 0.1, SHELF.top + 0.35, GRATE.z - 0.15], { color: 0xbfe6ee, intensity: 1.6, distance: 1.2, decay: 1.7 }],
    [[FOOTING.x0 - 0.3, 0.45, 2.4], { color: TEAL, intensity: 0.9, distance: 1.3, decay: 1.7 }],
  ];
  for (const [pos, fill] of fills) addBakeFill(root, pos, fill, 'conn_bake_fill');

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(CONNECTOR_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    pipe: pose([0, 0.14, 0.2], [0, 0.1, 1.6]),
    bend: pose([0.0, 0.13, 1.3], [0.3, 0.1, 2.3]),
    cavity: pose([x0 + 0.1, 0.45, 1.9], [x0 + 1.3, 0.8, 2.6]),
    stack: pose([STACK.x - 0.66, 0.9, 2.0], [STACK.x, 1.3, STACK.z]),
  };

  // The camera looks along the pipe the way the rat faces (tight framing has no auto follow, P2-076 `CAMERA.guide`).
  const cameraGuide = (f: [number, number, number], facing: number): number | null => {
    if (f[1] > PIPE.ceiling) return null;
    let best = Infinity;
    let yaw = 0;
    for (const q of path) {
      const d = (q.p[0] - f[0]) ** 2 + (q.p[1] - f[2]) ** 2;
      if (d < best) {
        best = d;
        yaw = q.yaw;
      }
    }
    // Along the shelf under the drain the camera looks along it too (west to the grate, or back east to the stack).
    const onShelf = f[1] > SHELF.top - 0.05 && f[2] > SHELF.z0 - 0.02 && f[0] > SHELF.x0;
    if (onShelf) yaw = Math.PI / 2;
    else if (best > 0.2 * 0.2 || f[0] > CAVITY.x0 - 0.05) return null;
    const back = yaw + Math.PI;
    const off = (a: number): number => Math.abs(Math.atan2(Math.sin(a - facing), Math.cos(a - facing)));
    return off(yaw) <= off(back) ? yaw : Math.atan2(Math.sin(back), Math.cos(back));
  };

  // P2-076 attempt 2: in the pipe (not the cavity): its axis here and the half width of the silt floor (the bed meets the
  // liner at sqrt(r^2 - cy^2) = 0.113 m off the axis).
  const floorHalf = Math.sqrt(PIPE.r * PIPE.r - PIPE.cy * PIPE.cy) - 0.006;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const tubeAt = (f: [number, number, number], behind?: { yaw: number; dist: number }): { yaw: number; halfWidth: number; side?: number; heading?: number; rail?: [number, number] } | null => {
    if (f[1] > PIPE.ceiling || f[0] > CAVITY.x0 + 0.02) return null;
    const near = pathNearest(path, f[0], f[2]);
    if (near.d > 0.2) return null;
    if (!behind) return { yaw: near.yaw, halfWidth: floorHalf, side: near.side };
    // P2-076 attempt 3: the pipe's direction nearest the camera's yaw, and the centre line point `dist` back from the rat
    // against it (the camera's spot). Off the far end of the den leg the point stops at the end; past the cavity end it
    // goes on straight (the cavity is open).
    const fwd = Math.cos(wrap(behind.yaw - near.yaw)) >= 0;
    const heading = fwd ? near.yaw : wrap(near.yaw + Math.PI);
    const s = Math.max(0, near.s + (fwd ? -behind.dist : behind.dist));
    return { yaw: near.yaw, halfWidth: floorHalf, side: near.side, heading, rail: pathPointAt(path, s) };
  };

  const update = (t: number, _dt: number, look: ResolvedLook): void => {
    drawDrip(t);
    // The den's lantern light flickers a little behind the start; the kitchen tube light is steady.
    denGlow.intensity = 2.8 * practicalLevel({ minOn: 1 }, look.lighting.practicals) * (0.9 + 0.1 * Math.sin(t * 5.3) * Math.sin(t * 2.1));
  };

  return {
    id: ID,
    root,
    colliders: k.colliders,
    anchors,
    cameraPoses,
    poles: k.poles,
    balanceLines: k.balanceLines,
    squeezeGaps: [{ id: 'slab_gap', a: [SLAB.x0 - 0.04, 0, PIPE_C.z], b: [SLAB.x1 + 0.04, 0, PIPE_C.z], height: SLAB.gap, width: 0.2 }],
    hazards: [hazard],
    // P2-171: what to do next at each place of the way up (the HUD's hint line; up trips only, the first box wins).
    hints: [
      { id: 'footing', min: [x0, -0.25, z0], max: [FOOTING.x0, 0.3, z1], text: '{jump} Jump at the ledge to grab it', toward: 'ramen_kitchen' },
      { id: 'trough', min: [TROUGH.x0, -0.25, z0], max: [TROUGH.x1, 0.3, z1], text: '{jump} Jump at the ledge to grab it', toward: 'ramen_kitchen' },
      { id: 'conduit', min: [FOOTING.x0, FOOTING.top - 0.08, z0], max: [STEP.x0, FOOTING.top + 0.35, z1], text: 'Cross the pipe when the drip stops', toward: 'ramen_kitchen' },
      { id: 'stack', min: [STEP.x0, STEP.top - 0.08, z0], max: [x1, STEP.top + 0.45, z1], text: '{move} Push into the vent pipe to climb', toward: 'ramen_kitchen' },
      { id: 'grate', min: [SHELF.x0, SHELF.top - 0.06, SHELF.z0 - 0.03], max: [SHELF.x1, SHELF.top + 0.4, SHELF.z1], text: '{move} Walk into the light to climb out', toward: 'ramen_kitchen' },
    ],
    cameraGuide,
    tubeAt,
    // P2B-018: the pipe's ambience (the kitchen through the grate, echoing drips, wind, a far clank) is in src/data/ambience.json.
    // P2B-013: the pipe: metallic, short pre-delay.
    reverb: 'pipe',
    indoor: true,
    env: 'interior',
    exposureBoost: CONN_LOOK.exposureBoost,
    aoScale: CONN_LOOK.aoScale,
    look: CONN_LOOK.look,
    bakeLook: CONN_LOOK.bake,
    practicals,
    shadow: { center: new THREE.Vector3(1.2, 0.5, 1.6), halfSize: 3, follow: true },
    groundY: 0,
    update,
    debugCommand: (cmd) => {
      if (cmd !== 'connectorLayout') return undefined;
      return { id: ID, groundBoxes, colliders: k.colliders.length, drip: { ...DRIP, spec: DRIP_SPEC, clock0 }, footing: FOOTING, line: { ...LINE, y: LINE_Y }, stack: STACK, shelf: SHELF, grate: GRATE, slab: SLAB, pipe: PIPE, smalls: smalls.length, drawn: [...geos.keys()] };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      bead.geometry.dispose();
      drop.geometry.dispose();
      splash.geometry.dispose();
      waterMat.dispose();
      propKit.dispose();
    },
  };
}

export const connDenKitchen: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
