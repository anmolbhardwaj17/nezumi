import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { SqueezeGap } from '../../systems/squeeze';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { holedSlab, openingShape, OPENING_PREFABS } from '../prefabs/openings';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { addSentryLamps } from '../../actors/dobu/sentryLamp';
import type { RivalSpec } from '../../actors/dobu/rival';
import type { Vec3Tuple } from '../../core/events';

/**
 * camp_lab (P5-006, a debug region, not in the story): a Dobu-kai camp in a storm drain chamber, where the camp stealth is
 * built and tested (GAME.md "Chapter 4 systems", Dobu-kai camp stealth). 13 x 7.2 m, real meters, x east, z north, the wet
 * concrete floor at y 0, sewer brick walls, a concrete ceiling at 2.6 m. Haru's way runs west to east:
 *
 *   start        the west end (`start`, facing east), on the lane at z -0.6.
 *   tower_a      a lookout tower of five stacked milk crates and a sodden plank (1.53 m) on the north side; its sentry faces
 *                south and keeps its lighter lamp on the lane (a small sweep): the pool is crossed in a flicker gap.
 *   tower_b      a four crate tower (1.23 m) on the south side; its sentry faces north onto the lane with a wider sweep.
 *                `wait_a` and `wait_b` are the dark spots before each pool.
 *   patrol       a long crate block in the east half (0.55 m: a wall to a Dobu-kai rat) that a patrol pair walks round
 *                (`campSpawns` patrol_a leads, patrol_b a body behind), corners SW (2.4, -1.5), SE (4.8, -1.5), NE, NW.
 *   hide crate   a crate south west of the loop (`hide`, the spot behind it on the south strip at z -2.6).
 *   slot         the east partition (x 5.3) with one gnawed squeeze slot at z -2.6 (`camp_gap`, 9 x 12 cm): Haru crawls
 *                through to the `goal` pocket; a Dobu-kai rat is too big (`too_big`) and waits at the mouth.
 *
 * The camp (two sentries, the pair) is `campSpawns`, spawned by `region('camp', {op: 'spawn'})` or a mission, never by the
 * load. Two sentry lamp lights are pooled under the root. Scenarios camp_lab and camp_lab_whistle (`camp_lab.js`).
 */
export const CAMP_LAB = {
  /** The room: west and east walls (x), the half depth (z). */
  x0: -7.5,
  x1: 7.7,
  hz: 3.6,
  wallHeight: 2.6,
  lane: -0.6,
  strip: -2.6,
  start: [-6.9, 0, -0.6] as Vec3Tuple,
  /** Towers: the crate stack's middle (x, z), crates, the sentry's feet on the deck's front edge and its heading. */
  towers: [
    { id: 'tower_a', x: -3.6, z: 2.75, crates: 5, sentry: [-3.6, 2.5] as [number, number], yaw: Math.PI, sweep: 0.05, period: 7, aim: 3.1, seed: 'tower_a' },
    { id: 'tower_b', x: -0.6, z: -3.35, crates: 4, sentry: [-0.6, -3.1] as [number, number], yaw: 0, sweep: 0.06, period: 9, aim: 2.5, seed: 'tower_b' },
  ],
  crate: { w: 0.4, h: 0.3 },
  deck: { t: 0.03, w: 0.56, front: 0.06, back: 0.5 },
  block: { min: [2.9, -0.9] as [number, number], max: [4.3, 0.9] as [number, number], h: 0.55 },
  hide: { min: [1.6, -2.2] as [number, number], max: [2.1, -1.8] as [number, number], h: 0.42 },
  patrol: [
    [2.4, 0, -1.5],
    [4.8, 0, -1.5],
    [4.8, 0, 1.5],
    [2.4, 0, 1.5],
  ] as Vec3Tuple[],
  partition: { x: 5.3, wall: 0.18, gapZ: -2.6, gapHalf: 0.06, gapH: 0.09 },
  lamps: [
    // Storm lanterns hung over the patrol's north leg and by the west wall, a candle stub by the start, the goal's teal work
    // light past the slot.
    { id: 'lantern_n', pos: [3.6, 1.25, 1.85] as Vec3Tuple, intensity: 4.5, distance: 4.6, color: 0xffb46a },
    { id: 'candle_start', pos: [-6.7, 0.12, 0.35] as Vec3Tuple, intensity: 1.2, distance: 2.4, color: 0xffa050 },
    { id: 'lantern_w', pos: [-5.7, 1.1, 1.9] as Vec3Tuple, intensity: 3.0, distance: 4.0, color: 0xffb070 },
    { id: 'lantern_s', pos: [3.4, 1.1, -3.3] as Vec3Tuple, intensity: 1.8, distance: 3.0, color: 0xffb070 },
    // A candle lantern on the block (the pair walks round it) and a storm lantern on the north wall by tower_a.
    { id: 'lantern_block', pos: [3.6, 0.66, 0.0] as Vec3Tuple, intensity: 2.6, distance: 3.2, color: 0xffa858, stand: true },
    { id: 'lantern_a', pos: [-2.7, 1.3, 3.4] as Vec3Tuple, intensity: 3.0, distance: 3.4, color: 0xffb070 },
    // Over the pair's west leg: lights the block's west end and the hide crate's far side, not the strip behind it.
    { id: 'lantern_c', pos: [1.9, 1.2, 0.3] as Vec3Tuple, intensity: 2.6, distance: 3.0, color: 0xffb46a },
    { id: 'goal_light', pos: [5.9, 0.6, -2.6] as Vec3Tuple, intensity: 2.0, distance: 2.6, color: 0x7fe0d4 },
  ],
  /** Street light through two ceiling grates (cold pools): over the start's north side and the patrol's north east. */
  grates: [
    { id: 'grate_w', pos: [-6.0, 2.4] as [number, number], cd: 7, dist: 4.0, angle: 0.55, color: 0xa8d2ff },
    { id: 'grate_e', pos: [3.6, 2.2] as [number, number], cd: 6, dist: 4.0, angle: 0.55, color: 0xa8d2ff },
  ],
  exposureBoost: 2.2,
  /**
   * P5-011 sneak takedown (scenarios takedown_lab and move_seq_takedown). `pace`: a pacing grunt walks east and west south of
   * the block line (z -2.0) between `a` (0.75 m east of the hide crate) and `b`, with a `pause` s look at each end; Haru waits
   * at `wait` behind the hide crate's west face (the crate is between him and the pacer all the way). `station`: the frame
   * sequence's spot by the west lantern (Haru `rat`, the grunt `grunt` facing east, its back to him, 0.4 m off).
   */
  takedown: {
    pace: { a: [2.85, 0, -2.0] as Vec3Tuple, b: [4.45, 0, -2.0] as Vec3Tuple, pause: 6 },
    wait: [1.32, 0, -2.0] as Vec3Tuple,
    station: { rat: [-5.62, 0, 0.94] as Vec3Tuple, grunt: [-5.22, 0, 1.0] as Vec3Tuple },
  },
  /** The render only cold fills (x, z) under the ceiling. */
  fills: [
    [-3.2, 0.0],
    [0.9, -2.5],
    [4.4, 1.6],
  ] as Array<[number, number]>,
} as const;

/** The slot through the east partition: mouths 4 cm outside each face (P2-048 rule). */
export function campGap(): SqueezeGap {
  const P = CAMP_LAB.partition;
  return { id: 'camp_gap', a: [P.x - 0.04, 0, P.gapZ], b: [P.x + P.wall + 0.04, 0, P.gapZ], height: P.gapH, width: P.gapHalf * 2 };
}

/** The tower's deck top (m). */
export const towerTop = (crates: number): number => crates * CAMP_LAB.crate.h + CAMP_LAB.deck.t;

/** The camp: the two sentries on their towers and the patrol pair round the block. */
export function campLabSpawns(): RivalSpec[] {
  const out: RivalSpec[] = [];
  for (const t of CAMP_LAB.towers) {
    out.push({ id: `sentry_${t.id.slice(-1)}`, kind: 'sentry', group: 'camp', at: [t.sentry[0], towerTop(t.crates), t.sentry[1]], yaw: t.yaw, sentry: { sweep: t.sweep, period: t.period, aim: t.aim, seed: t.seed, floorY: 0 } });
  }
  out.push({ id: 'patrol_a', kind: 'grunt', group: 'camp', at: [...(CAMP_LAB.patrol[0] as Vec3Tuple)], yaw: Math.PI / 2, route: { points: CAMP_LAB.patrol, start: 0.9 } });
  out.push({ id: 'patrol_b', kind: 'grunt', group: 'camp', at: [...(CAMP_LAB.patrol[0] as Vec3Tuple)], yaw: Math.PI / 2, pair: { lead: 'patrol_a' } });
  return out;
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'camp_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const X0 = CAMP_LAB.x0;
  const X1 = CAMP_LAB.x1;
  const HZ = CAMP_LAB.hz;
  const W = CAMP_LAB.wallHeight;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; hidden?: boolean; collider?: boolean } = {}): void => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    if (o.hidden) return;
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    root.add(m);
  };

  const floorMat = kit.surface({ texture: 'tex_concrete_wet', wet: true });
  const wallMat = kit.surface({ texture: 'tex_sewer_brick_wet', wet: true });
  box([X0, -0.3, -HZ], [X1, 0, HZ], floorMat, 'floor', 'concrete', { cast: false });
  box([X0 - 0.12, 0, -HZ - 0.12], [X1 + 0.12, W, -HZ], wallMat, 'wall_s', 'concrete', { cast: false });
  box([X0 - 0.12, 0, HZ], [X1 + 0.12, W, HZ + 0.12], wallMat, 'wall_n', 'concrete', { cast: false });
  box([X0 - 0.12, 0, -HZ], [X0, W, HZ], wallMat, 'wall_w', 'concrete', { cast: false });
  box([X1, 0, -HZ], [X1 + 0.12, W, HZ], wallMat, 'wall_e', 'concrete', { cast: false });
  box([X0 - 0.12, W, -HZ - 0.12], [X1 + 0.12, W + 0.15, HZ + 0.12], kit.surface({ texture: 'tex_concrete_soot', wet: false }), 'ceiling', 'concrete', { cast: false });
  // A slime line along the foot of the walls (the water mark of the drain).
  const slime = kit.surface({ texture: 'tex_drain_slime', wet: true });
  box([X0, 0, HZ - 0.02], [X1, 0.16, HZ], slime, 'slime_n', 'concrete', { cast: false, collider: false });
  box([X0, 0, -HZ], [X1, 0.16, -HZ + 0.02], slime, 'slime_s', 'concrete', { cast: false, collider: false });

  // ---- The towers: stacked milk crates, a sodden plank deck on top (the sentry stands on its front edge).
  const crateMat = kit.surface({ texture: 'tex_plastic_crate', wet: false, tint: 0x9fb0a2 });
  const crateMatB = kit.surface({ texture: 'tex_plastic_crate', wet: false, tint: 0xb89a7c });
  const plank = kit.surface({ texture: 'tex_plank_sodden', wet: true });
  const C = CAMP_LAB.crate;
  const D = CAMP_LAB.deck;
  for (const t of CAMP_LAB.towers) {
    const half = C.w / 2;
    for (let i = 0; i < t.crates; i++) {
      // Each crate a little off true (stacked by rats).
      const jx = ((i * 37 + t.crates * 11) % 7) * 0.004 - 0.012;
      const jz = ((i * 53 + 5) % 5) * 0.004 - 0.008;
      box([t.x - half + jx, i * C.h, t.z - half + jz], [t.x + half + jx, (i + 1) * C.h - 0.004, t.z + half + jz], i % 2 ? crateMatB : crateMat, `${t.id}_crate`, 'wood', { collider: false });
    }
    colliders.push(boxFromBounds([t.x - half, 0, t.z - half], [t.x + half, t.crates * C.h, t.z + half], { tag: t.id, surface: 'wood' }));
    // The deck: from `front` beyond the sentry's feet to `back` behind them, along its heading.
    const fz = Math.cos(t.yaw);
    const zA = t.sentry[1] + fz * D.front;
    const zB = t.sentry[1] - fz * D.back;
    const top = towerTop(t.crates);
    box([t.x - D.w / 2, top - D.t, Math.min(zA, zB)], [t.x + D.w / 2, top, Math.max(zA, zB)], plank, `${t.id}_deck`, 'wood');
  }

  // ---- The patrol block (crates and boxes, 0.55 m) and the hide crate.
  const B = CAMP_LAB.block;
  const card = kit.surface({ texture: 'tex_cardboard', wet: false, tint: 0xf2dcc0 });
  const wood = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xf0cfa0 });
  colliders.push(boxFromBounds([B.min[0], 0, B.min[1]], [B.max[0], B.h, B.max[1]], { tag: 'block', surface: 'wood' }));
  const bw = (B.max[0] - B.min[0]) / 3;
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 2; k++) {
      const z0 = B.min[1] + k * (B.max[1] - B.min[1]) / 2;
      const z1 = z0 + (B.max[1] - B.min[1]) / 2;
      const h = B.h - ((i + k) % 2) * 0.05;
      box([B.min[0] + i * bw + 0.01, 0, z0 + 0.01], [B.min[0] + (i + 1) * bw - 0.01, h, z1 - 0.01], (i + k) % 2 ? card : wood, 'block_part', 'wood', { collider: false });
    }
  }
  const H = CAMP_LAB.hide;
  box([H.min[0], 0, H.min[1]], [H.max[0], H.h, H.max[1]], kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xe8c79a }), 'hide_crate', 'wood');

  // ---- The east partition with its gnawed slot (seen from the camp, facing -x).
  const P = CAMP_LAB.partition;
  const brick = kit.surface({ texture: 'tex_sewer_brick_wet', wet: true, tint: 0xd8c8b8 });
  const x1 = P.x + P.wall;
  box([P.x, 0, -HZ], [x1, W, P.gapZ - P.gapHalf], brick, 'part_s', 'concrete', { hidden: true });
  box([P.x, 0, P.gapZ + P.gapHalf], [x1, W, HZ], brick, 'part_n', 'concrete', { hidden: true });
  box([P.x, P.gapH, P.gapZ - P.gapHalf], [x1, W, P.gapZ + P.gapHalf], brick, 'part_lintel', 'concrete', { hidden: true });
  const slab = holedSlab({ facing: '-x', face: P.x, s0: -HZ, s1: HZ, t0: -0.03, t1: W, depth: P.wall, tile: tileForMaterial(brick), holes: [{ s: P.gapZ, t: 0, outline: openingShape('open_hole_partition').cut }] });
  geos.push(slab);
  const partition = new THREE.Mesh(slab, brick);
  partition.castShadow = true;
  partition.receiveShadow = true;
  root.add(partition);
  const openKit = new PropKit().register(OPENING_PREFABS);
  const hole = openKit.object('open_hole_partition');
  hole.position.set(P.x, 0, P.gapZ);
  hole.rotation.y = -Math.PI / 2;
  root.add(hole);
  const squeezeGaps: SqueezeGap[] = [campGap()];

  // ---- Lights: storm lanterns and a candle stub (warm pools), the goal's teal work light.
  const ironMat = kit.surface({ color: 0x22262c, roughness: 0.55, metalness: 0.6 });
  const glassGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.09, 12);
  const capGeo = new THREE.ConeGeometry(0.05, 0.04, 12);
  const candleGeo = new THREE.CylinderGeometry(0.012, 0.013, 0.07, 10);
  const wireGeo = new THREE.CylinderGeometry(0.002, 0.002, 1, 4);
  geos.push(glassGeo, capGeo, candleGeo, wireGeo);
  for (const L of CAMP_LAB.lamps) {
    const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: L.color, emissiveIntensity: 2.6, roughness: 0.5 }));
    const g = new THREE.Group();
    g.position.set(L.pos[0], L.pos[1], L.pos[2]);
    if ('stand' in L && L.stand) {
      // A storm lantern standing on the block: the glass and its cap, no wire.
      const gl = new THREE.Mesh(glassGeo, bulbMat);
      const cp = new THREE.Mesh(capGeo, ironMat);
      cp.position.y = 0.065;
      g.add(gl, cp);
    } else if (L.id === 'candle_start') {
      const c = new THREE.Mesh(candleGeo, kit.surface({ color: 0xe8dcc0, roughness: 0.8 }));
      c.position.y = -0.085;
      const flameG = new THREE.SphereGeometry(0.008, 8, 6);
      geos.push(flameG);
      const fl = new THREE.Mesh(flameG, bulbMat);
      fl.scale.set(0.8, 1.6, 0.8);
      fl.position.y = -0.04;
      g.add(c, fl);
    } else {
      const gl = new THREE.Mesh(glassGeo, bulbMat);
      const cp = new THREE.Mesh(capGeo, ironMat);
      cp.position.y = 0.065;
      const wire = new THREE.Mesh(wireGeo, ironMat);
      const up = W - L.pos[1];
      wire.scale.y = up;
      wire.position.y = up / 2 + 0.08;
      g.add(gl, cp, wire);
    }
    const light = new THREE.PointLight(L.color, L.intensity, L.distance, 1.6);
    light.name = L.id;
    g.add(light);
    root.add(g);
    practicals.push({ light, lightBase: L.intensity, material: bulbMat, emissiveBase: 2.6, minOn: 0.9 });
  }
  // A dim cold fill high under the ceiling (render only, `noLight`: the stealth light never reads it, like the drains' cut
  // fill): the crates' and towers' faces turned away from every lantern read as wood in the dark, not as holes.
  for (const [x, z] of CAMP_LAB.fills) {
    const f = new THREE.PointLight(0x8fb4d8, 4.0, 7.5, 1.0);
    f.position.set(x, W - 0.3, z);
    f.name = 'camp_fill';
    f.userData['noLight'] = true;
    root.add(f);
  }
  // The two sentry lamps (their spot lights are driven by the sentries).
  addSentryLamps(root, CAMP_LAB.towers.length);
  // Ceiling grates: a bar grille glowing faintly with the street light above, a cold spot light down through each.
  const grilleMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x1a1d22, emissive: 0x9ec8ff, emissiveIntensity: 0.55, roughness: 0.6 }));
  const barMat = kit.surface({ color: 0x15171b, roughness: 0.5, metalness: 0.7 });
  const grilleGeo = new THREE.PlaneGeometry(0.5, 0.5);
  const barGeo = new THREE.BoxGeometry(0.5, 0.02, 0.025);
  geos.push(grilleGeo, barGeo);
  for (const G of CAMP_LAB.grates) {
    const pane = new THREE.Mesh(grilleGeo, grilleMat);
    pane.rotation.x = Math.PI / 2;
    pane.position.set(G.pos[0], W - 0.002, G.pos[1]);
    root.add(pane);
    for (let k = -2; k <= 2; k++) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(G.pos[0], W - 0.012, G.pos[1] + k * 0.1);
      root.add(bar);
    }
    const l = new THREE.SpotLight(G.color, G.cd, G.dist, G.angle, 0.6, 1.4);
    l.name = G.id;
    l.position.set(G.pos[0], W - 0.05, G.pos[1]);
    l.target.position.set(G.pos[0], 0, G.pos[1] - 0.2);
    root.add(l, l.target);
  }

  // ---- Small things (the small detail rule): bottle caps, a skewer stick, cigarette butts, chewed wrappers, a crushed can
  // by the block, olive paw marks (the Dobu-kai were here), scraps of foil.
  const capG = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  const stickG = new THREE.CylinderGeometry(0.0022, 0.0022, 0.16, 5);
  const foilG = new THREE.IcosahedronGeometry(0.018, 0);
  const canG = new THREE.CylinderGeometry(0.033, 0.033, 0.05, 14);
  geos.push(capG, stickG, foilG, canG);
  const metal = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const redCap = kit.surface({ color: 0xa8322a, roughness: 0.45, metalness: 0.4 });
  const bamboo = kit.surface({ color: 0xc9b07a, roughness: 0.7 });
  const foil = kit.surface({ color: 0xd8d8d0, roughness: 0.3, metalness: 0.9 });
  const canMat = kit.surface({ color: 0x8a2a24, roughness: 0.4, metalness: 0.7 });
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): void => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.setScalar(s);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  };
  for (const [x, z, red] of [[-5.1, -1.1, 0], [-4.3, 0.2, 1], [-3.3, -1.5, 0], [-1.2, -1.4, 1], [0.7, -0.1, 0], [1.4, -2.9, 1], [2.6, -2.2, 0], [4.9, -2.1, 1], [5.0, -3.1, 0], [-0.6, 1.6, 0]] as Array<[number, number, number]>) put(capG, red ? redCap : metal, x, 0.005, z);
  for (const [x, z, r] of [[-4.8, -1.4, 0.5], [0.9, -1.9, 2.1], [4.95, -2.9, 1.2]] as Array<[number, number, number]>) put(stickG, bamboo, x, 0.002, z, Math.PI / 2, r);
  for (const [x, z] of [[-2.2, 2.3], [0.5, -2.8], [4.3, -2.3]] as Array<[number, number]>) put(foilG, foil, x, 0.012, z, 0.3, x, 0.2, 1);
  put(canG, canMat, 2.15, 0.033, -1.05, Math.PI / 2, 0.4, 0);
  put(canG, canMat, -2.15, 0.025, 2.35, Math.PI / 2, 1.9, 0);
  const decals = new DecalBatch(14, [X0, -HZ]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_cigarette_butts', -2.3, 2.2, 0.3, 0.45),
    d('decal_cigarette_butts', 0.4, -2.75, 1.4, 0.4),
    d('decal_olive_paw_marks', 3.2, -1.5, 0.0, 0.6),
    d('decal_olive_paw_marks', 1.8, 0.4, 1.57, 0.55),
    d('decal_chewed_wrapper', 1.6, -2.75, 0.8, 0.4),
    d('decal_puddle_oil', -1.4, -0.4, 0.4, 0.9),
    d('decal_puddle_oil', 3.6, -2.7, 1.9, 0.8),
    d('decal_grime_smudge', -5.0, 0.8, 1.0, 0.7),
    d('decal_skewer_sticks', 4.6, 2.3, 2.4, 0.5),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const v = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  const lane = CAMP_LAB.lane;
  const strip = CAMP_LAB.strip;
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(CAMP_LAB.start), yaw: Math.PI / 2 },
    // The dark spots before each lamp pool, and past them.
    // (Measured: pool A lights x -4.35 to -3.05 of the lane, pool B -1.05 to 0.0, each swept about 0.15 m either way.)
    wait_a: { pos: v([-4.75, 0, lane]), yaw: Math.PI / 2 },
    past_a: { pos: v([-2.55, 0, lane]), yaw: Math.PI / 2 },
    wait_b: { pos: v([-1.35, 0, lane]), yaw: Math.PI / 2 },
    past_b: { pos: v([0.5, 0, lane]), yaw: Math.PI / 2 },
    // Behind the hide crate (south of it, on the strip), then east along the strip to the slot.
    hide: { pos: v([1.85, 0, strip]), yaw: Math.PI / 2 },
    gap_mouth: { pos: v(campGap().a), yaw: Math.PI / 2 },
    goal: { pos: v([6.2, 0, strip]), yaw: Math.PI / 2 },
    tower_a: { pos: v([CAMP_LAB.towers[0].sentry[0], towerTop(CAMP_LAB.towers[0].crates), CAMP_LAB.towers[0].sentry[1]]), yaw: Math.PI },
    tower_b: { pos: v([CAMP_LAB.towers[1].sentry[0], towerTop(CAMP_LAB.towers[1].crates), CAMP_LAB.towers[1].sentry[1]]), yaw: 0 },
    patrol_sw: { pos: v(CAMP_LAB.patrol[0] as Vec3Tuple), yaw: Math.PI / 2 },
    // P5-011: the takedown frame sequence's station (Haru behind the grunt) and the pacing lab's wait spot.
    s_takedown: { pos: v(CAMP_LAB.takedown.station.rat), yaw: Math.PI / 2 },
    td_wait: { pos: v(CAMP_LAB.takedown.wait), yaw: Math.PI / 2 },
    // P5-012: the shield's frame sequence (move_seq_block): Haru on the takedown spot, a grunt 0.42 m in front facing him.
    s_block: { pos: v(CAMP_LAB.takedown.station.rat), yaw: Math.PI / 2 },
  };

  return {
    id: 'camp_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    indoor: true,
    env: 'interior',
    // Render only (the gem never reads it): enough environment light that the crates' unlit faces read as wood, not holes.
    look: { envScale: 1.8, hemiGround: 0x3a3026, fogColor: 0x08151a, vignette: 0.45, fillReach: 2.0 },
    cameraPoses: {
      overview: { pos: [-7.0, 2.3, -3.2], target: [-0.5, 0, 0.2] },
      towers: { pos: [-6.3, 0.35, -1.5], target: [-2.0, 0.6, 0.0] },
      patrol: { pos: [0.6, 0.4, -3.2], target: [3.4, 0.2, -0.6] },
      // P5-011 the takedown station: the bite from the grunt's front right (north east: its face and nape, Haru's head coming down over its neck), and a three quarter from behind left.
      takedown_side: { pos: [-4.86, 0.13, 1.22], target: [-5.2, 0.05, 0.95] },
      takedown_three_quarter: { pos: [-5.5, 0.36, 0.5], target: [-5.2, 0.04, 0.96] },
      takedown_pace: { pos: [2.25, 0.3, -2.8], target: [2.88, 0.03, -2.02] },
      // P5-012 the shield station: a profile of the pair from Haru's left (the cap's side), and a three quarter from his front left.
      block_side: { pos: [-5.43, 0.1, 0.42], target: [-5.43, 0.05, 0.94] },
      block_three_quarter: { pos: [-5.3, 0.17, 0.6], target: [-5.6, 0.05, 0.94] },
    },
    practicals,
    exposureBoost: CAMP_LAB.exposureBoost,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 7.5, follow: true },
    groundY: 0,
    squeezeGaps,
    ratNav: { min: [X0, -HZ], max: [X1, HZ] },
    campSpawns: campLabSpawns(),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      openKit.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const campLab: RegionModule = {
  id: 'camp_lab',
  build: (ctx) => build(ctx),
};
