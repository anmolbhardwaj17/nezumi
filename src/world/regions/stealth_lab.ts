import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { PropSpec } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import type { HideSpot } from '../../systems/hide';
import type { ActorSpawn } from '../../actors/ai/spawn';
import { addCarrierLights } from '../../actors/ai/carrierLights';
import type { CatSpawn } from '../../actors/cat/cat';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { holedSlab, openingShape, OPENING_PREFABS } from '../prefabs/openings';
import { lightMotionFor, quadCard, type LightMotionSet } from '../../render/lightMotion';
import { roarZone, trainZone, type RegionMaskingZone } from '../../systems/noiseWindows';
import { BallField } from '../balls/ballSet';
import { mergeStaticMeshes } from '../prefabs/mergeStatic';
import { BAIT_BOX, disposeBaitBox, makeBaitBox } from '../../actors/ai/baitBox';

/**
 * stealth_lab: the AI test room (a debug region, not in the story). 6 x 6 m, real meters, x east, z north:
 *
 *   rat start      (-2.5, -2.5) in the dark south west corner
 *   table          1.4 x 0.8 m in the middle, top at 0.76 m (the rat walks under it, the cook cannot)
 *   crate A        0.6 m cube south west of the table: stand behind it (west side) to squeak where the cook cannot see
 *   two lamp pools lamp A over the north middle, lamp B over the south middle; cut off at 3.3 m so the corners and the
 *                  west wall stay under the Hidden edge (0.25) of the light gem. Everything else is lit only by the
 *                  indoor ambient (0.195), so "dark" is real for the AI as well, not only on screen.
 *   dark wall      the west wall strip, from the start corner to the north west corner
 *   cloth tent     a hide spot in the north east corner (open at both ends, stand at `cloth_front`), and `under_table` under the table: the hide verb
 *                  (interact, prompt "Hide") tucks the rat in; moving or any action comes out
 *   squeeze gap    a 9 cm slot through a low partition into a closed pocket in the south east (the cook cannot follow)
 *   can            a knockable tin can on a 10 cm lacquer book on a steel drip tray south of crate A: jump onto the book and push the
 *                  can off its north edge (11.5 cm fall onto metal, a knock noise 1.4 times louder, heard by the cook at his south post)
 *   night_cook     patrols between cook_a and cook_b along the east side, looking around at each end
 *
 * Verification: scenarios stealth_lab_hide and stealth_lab_found (the hide verb), stealth_lab_sight, stealth_lab_lure, stealth_lab_alert and stealth_lab_escape (harness/verify/scripts) drive the
 * rat with `debug.input` only; the debug mission LAB (`missions/defs/LAB.ts`) runs on this region for the catch and Retry proof.
 */

export const LAB = {
  half: 3,
  wallHeight: 2.6,
  table: { min: [-0.7, -0.4] as [number, number], max: [0.7, 0.4] as [number, number], top: 0.72, thick: 0.04, leg: 0.05 },
  crateA: { min: [-1.5, -1.9] as [number, number], max: [-0.9, -1.3] as [number, number], h: 0.45 },
  tray: { min: [-1.7, -2.5] as [number, number], max: [-0.7, -1.9] as [number, number], h: 0.015 },
  crateB: { min: [2.35, 0.5] as [number, number], max: [2.9, 1.0] as [number, number], h: 0.35 },
  /** Closed pocket in the south east behind a 0.5 m high partition with a squeeze slot at x = 2.2. */
  pocket: { x0: 1.4, z1: -2.0, wall: 0.2, h: 0.5, gapX: 2.2, gapHalf: 0.06, gapH: 0.09 },
  lamps: [
    { id: 'lamp_a', pos: [-0.4, 1.9] as [number, number], height: 1.0, intensity: 5, distance: 3.3, color: 0xffc27a },
    { id: 'lamp_b', pos: [0.4, -1.8] as [number, number], height: 1.0, intensity: 5, distance: 3.3, color: 0xffc27a },
  ],
  book: { min: [-1.4, -2.3] as [number, number], max: [-1.0, -2.05] as [number, number], h: 0.1 },
  /** The can rests on top of the book near its north edge (x, z); it falls 11.5 cm onto the steel tray when the rat pushes it off. */
  can: { x: -1.2, z: -2.09 },
  /**
   * stealth_lab_cat (P2-023): a sleeping alley cat on a 0.3 m crate, near its north edge so the rat sees it from the floor,
   * 0.88 m from the squeeze slot's mouth (inside its 1.2 m pounce), with a lane 0.6 m north of it (z -0.55) to walk, sneak
   * and sprint past. No cook.
   */
  catCrate: { min: [1.55, -1.45] as [number, number], max: [2.05, -1.0] as [number, number], h: 0.3 },
  cat: { x: 1.8, z: -1.15, yaw: -1.9 },
  catLaneZ: -0.55,
  /**
   * stealth_lab_flashlight (P2-020): a patrol officer with a flashlight at a post north of the table facing the dark west
   * wall, looking around (his beam sweeps the wall strip from z -0.4 to 2.4); no cook. Scenario flashlight_lab.
   */
  torchPost: { x: 0.3, z: 1.2, yaw: -Math.PI / 2 },
  /**
   * stealth_lab_noise (P3-008): a train runs over the room (a scheduled masking zone over all of it: every 45 +- 5 s, a
   * 2 s warning, 6 s at 0.2). The cook stands still at `noisePost` facing the east wall; the sprint lane runs north along
   * x 0.1, 1.5 m west of him at its middle (z 1.2). A concrete pillar in the north west with a low crate beside it: two
   * shakeable cans on the crate fall in the shake. A light band runs along the north wall in each pass.
   */
  noisePost: { x: 1.6, z: 1.2, yaw: Math.PI / 2 },
  noiseLane: { x: 0.1, z0: 0.6, z1: 2.5 },
  pillar: { x: -2.1, z: 1.0, half: 0.15 },
  pillarCrate: { min: [-1.9, 0.75] as [number, number], max: [-1.45, 1.25] as [number, number], h: 0.3 },
  shakeCans: [
    { id: 'shake_can_a', x: -1.49, z: 0.88 },
    { id: 'shake_can_b', x: -1.49, z: 1.12 },
  ],
  /**
   * stealth_lab_cctv (P3-010): a CCTV camera on the north wall, the lens 2.2 m up and 0.2 m out from the wall at x 0.4,
   * facing south and sweeping +-45 degrees over the lamp A pool (which lies 4 to 60 degrees to its west). Its cable runs
   * down the wall and 0.5 m east along the foot of it into a junction box; the bite is under the camera (in its blind ring).
   * The cook stands still at his south post facing the south wall, the only human the camera can call. The rat waits in
   * the dark west of the pool (outside the sweep), crosses under the camera while it looks east, and slips east along the
   * north wall to the pass zone by the tent.
   */
  cctv: { x: 0.4, y: 2.2, z: 2.8, yaw: Math.PI },
  cctvWait: { x: -2.3, z: 1.6 },
  cctvPass: { x: 2.35, z: 2.55 },
  /**
   * stealth_lab_balls (P3-009, before the pachinko hall exists): the hall's roar masks the whole room (factor 0.35). A
   * 16 cm carton step in the west with a ball box (a pale blue plastic tray of 40 steel balls) at its south edge; the rat
   * starts north of it, hops up and pushes the box off the south edge: it spills south (noise 3 m). The staff stand-in
   * (the cook) stands still at `ballPost` facing east, 2.6 m from the spill: the roar hides the noise from his ears, but
   * the spill brings him over whatever the masking (he sweeps it 8 s from its north east side, looking south west, then
   * goes back). The rat waits in the dark north west (`ballHide`) meanwhile, then sneaks and runs across the balls.
   */
  ballStep: { min: [-2.45, -0.65] as [number, number], max: [-2.0, -0.1] as [number, number], h: 0.16 },
  ballBox: { x: -2.225, z: -0.569, yaw: Math.PI / 2 },
  ballStart: { x: -2.22, z: 0.55 },
  ballPost: { x: -0.3, z: 0.85, yaw: Math.PI / 2 },
  ballHide: { x: -2.6, z: 2.1 },
  /**
   * stealth_lab_staff (P3-011, the Chapter 2 humans before M11 places them): the ball lab's step, box and roar, with real
   * pachinko staff walking a loop round the table (`staffLoop`, north west, north east, south east, south west, waiting 1 s
   * at each); the bagman seated on a chair at the table's north side facing south, counting money (a cigarette box and
   * notes on the table); a customer who walks in from the south east and sits on a stool facing the east wall. The north
   * west and south west posts are within the spill's 3 m, so a box knocked over while he is there brings him to sweep.
   */
  staffLoop: [
    { id: 'staff_nw', x: -1.2, z: 1.75 },
    { id: 'staff_ne', x: 1.05, z: 1.75 },
    { id: 'staff_se', x: 1.05, z: -1.05 },
    { id: 'staff_sw', x: -0.5, z: -1.05 },
  ],
  /** Two low stand lamps of the staff variant: by the customer's stool, and by the south wall (on the staff sweeping the spill; the west strip the rat waits in stays dark). */
  staffLamps: [
    { id: 'lamp_c', pos: [2.75, -0.55] as [number, number], height: 1.0, intensity: 3.5, distance: 2.6, color: 0xffc27a },
    { id: 'lamp_d', pos: [-0.75, -2.55] as [number, number], height: 1.0, intensity: 3, distance: 2.2, color: 0xffc27a },
  ],
  bagmanChair: { x: 0, z: 0.78, seat: 0.5 },
  customerStart: { x: 2.55, z: -1.5 },
  customerAisle: { x: 1.95, z: -0.35 },
  customerStool: { x: 2.5, z: 0.05, seat: 0.47 },
  /**
   * stealth_lab_hazard (P3-007, scenario hazard_lab): one of each hazard volume. A clay charcoal grill (a konro) in lamp A's
   * pool with a heat zone round it (13 cm past its sides, 0.42 m up) and a column of grill smoke over it, tall enough to cut
   * the cook's sight line to the strip west of the lamp (`smokeRun`: he stands still at `hazardPost` facing west, 2.7 m
   * away). A standing gas cloud in the dimmer floor west of the table over a dented pest spray can (no drift, no end: the
   * lab's cloud; sprayed ones drift and thin). The rat starts at the west wall, south of the run.
   */
  grill: { x: 0.8, z: 1.55, w: 0.36, d: 0.22, h: 0.16 },
  heatPad: 0.13,
  heatTop: 0.42,
  smoke: { pos: [0.8, 0.62, 1.55] as [number, number, number], radii: [0.34, 0.62, 0.4] as [number, number, number] },
  gas: { pos: [-1.65, 0.22, 0.05] as [number, number, number], radius: 0.7 },
  sprayCan: { x: -1.7, z: 0.02, yaw: 0.7 },
  hazardPost: { x: 2.1, z: 1.55, yaw: -Math.PI / 2 },
  hazardStart: { x: -2.6, z: 0.9 },
  smokeRun: { x: -0.6, z0: 2.1, z1: 1.1 },
  /**
   * stealth_lab_pest (P3-012, scenario exterminator_spray): a Kujo exterminator with his chest torch at `pestPost` north of the
   * table facing the dark west wall (the flashlight officer's post). He kneels and lays a bait box there (it goes down at his
   * left, north of him), sprays a puff over it, then stands looking round, his beam sweeping the west strip. The rat starts in
   * the dark south west corner and sneaks north along the wall into the beam. A spent bait box and a torn glove wrapper by the
   * south wall (the small detail rule).
   */
  pestPost: { x: 0.3, z: 1.2, yaw: -Math.PI / 2 },
  /**
   * stealth_lab_shrine (P4-014, scenario priest_sweep): a strip of shrine gravel along the north wall (`gravel`, x1.8 loud) and the
   * shrine priest sweeping at `priestPost` south of the table facing east. The rat walks the gravel 3 m north of him (`gravelLane`)
   * and the tile 3 m west of him (`tileLane`, the control: tile is not heard that far).
   */
  gravel: { min: [-2.9, 1.2] as [number, number], max: [1.6, 2.05] as [number, number], h: 0.012 },
  priestPost: { x: 1.0, z: -1.28, yaw: Math.PI / 2 },
  gravelLane: { z: 1.72, x0: -1.6, x1: 1.5 },
  tileLane: { x: -2.0, z0: -0.35, z1: -2.0 },
  /**
   * stealth_lab_sleeper (P4-015, scenario sleeper_lab): a changing room bench in the north west with a bather dozing on it (facing
   * south), the attendant scrubbing the east tile lane between `mopN` and `mopS`. Lanes: the walk 0.6 m east of the sleeper
   * (`stirLane`, past the bench's end), the sprint 1.8 m east of him (`sprintLane`), and a spot in lamp A's pool in front of him.
   */
  bench: { min: [-2.45, 2.28] as [number, number], max: [-1.6, 2.68] as [number, number], seat: 0.42 },
  sleeperAt: { x: -2.02, z: 2.47, yaw: Math.PI },
  stirLane: { x: -1.42, z0: 2.85, z1: 1.15 },
  sprintLane: { x: -0.22, z0: 2.8, z1: 0.75 },
  seenSpot: { x: -1.15, z: 1.45 },
  mopN: { x: 1.7, z: 1.25 },
  mopS: { x: 1.7, z: -1.1 },
  /**
   * stealth_lab_hazmat (P6-013, scenario hazmat_lab): a Kujo hazmat staff at `hazmatPost` in the north east corner facing the east
   * wall (no crate A, no cloth tent: the diagonal to the south west corner is clear). The behind lane runs north along x 1.75,
   * 0.6 m behind his back at its closest; a cool facility lamp lights the south west corner (`hazmatFar`), 7 m from his post on
   * the diagonal (the far sight check turns him to face it). Gas canisters by the west wall, a clipboard and a box of folded suits
   * by the north wall (the small detail rule).
   */
  hazmatPost: { x: 2.35, z: 2.35, yaw: Math.PI / 2, faceFar: (-3 * Math.PI) / 4 },
  hazmatLane: { x: 1.75, z0: 0.6, z1: 2.85 },
  hazmatFar: { x: -2.6, z: -2.6 },
  hazmatLamps: [{ id: 'lamp_h', pos: [-2.2, -2.2] as [number, number], height: 1.0, intensity: 5, distance: 3.3, color: 0xdfe6f2 }],
  canisters: [
    { x: -2.78, z: 0.75 },
    { x: -2.76, z: 1.02 },
  ],
} as const;

interface Visual {
  size: [number, number, number];
  pos: [number, number, number];
  mat: THREE.Material;
  /** Collider and nav obstacle only; something else draws it (the gnawed partition slab). */
  hidden?: boolean;
  nav: 'floor' | 'obstacle';
}

async function build(_ctx: BuildContext, opts: { cat?: boolean; flashlight?: boolean; noise?: boolean; cctv?: boolean; balls?: boolean; staff?: boolean; hazard?: boolean; pest?: boolean; shrine?: boolean; sleeper?: boolean; hazmat?: boolean } = {}): Promise<BuiltRegion> {
  const root = new THREE.Group();
  const id = opts.hazmat ? 'stealth_lab_hazmat' : opts.shrine ? 'stealth_lab_shrine' : opts.sleeper ? 'stealth_lab_sleeper' : opts.pest ? 'stealth_lab_pest' : opts.cat ? 'stealth_lab_cat' : opts.flashlight ? 'stealth_lab_flashlight' : opts.noise ? 'stealth_lab_noise' : opts.cctv ? 'stealth_lab_cctv' : opts.staff ? 'stealth_lab_staff' : opts.balls ? 'stealth_lab_balls' : opts.hazard ? 'stealth_lab_hazard' : 'stealth_lab';
  root.name = id;
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const visuals: Visual[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const H = LAB.half;

  const floorMat = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false });
  const wallMat = kit.surface({ color: 0x7d858f, roughness: 0.92 });
  const woodMat = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xd9b48a });
  const cardboard = kit.surface({ texture: 'tex_cardboard', wet: false });
  const partitionMat = kit.surface({ color: 0x6f8397, roughness: 0.85 });

  const addBox = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, nav: Visual['nav'] = 'obstacle', surface: 'tile' | 'wood' | 'cardboard' | 'concrete' | 'gravel' = 'wood'): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
    visuals.push({ size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], mat, nav });
  };

  // Floor (top at y = 0, tile: loud) and four walls.
  addBox([-H, -0.3, -H], [H, 0, H], floorMat, 'floor', 'floor', 'tile');
  addBox([-H - 0.1, 0, -H - 0.1], [H + 0.1, LAB.wallHeight, -H], wallMat, 'wall_s', 'obstacle', 'concrete');
  addBox([-H - 0.1, 0, H], [H + 0.1, LAB.wallHeight, H + 0.1], wallMat, 'wall_n', 'obstacle', 'concrete');
  addBox([-H - 0.1, 0, -H], [-H, LAB.wallHeight, H], wallMat, 'wall_w', 'obstacle', 'concrete');
  addBox([H, 0, -H], [H + 0.1, LAB.wallHeight, H], wallMat, 'wall_e', 'obstacle', 'concrete');

  // Table: top plus four legs (the rat walks under; the top blocks lamp rays, so under it is dark).
  const T = LAB.table;
  addBox([T.min[0], T.top - T.thick, T.min[1]], [T.max[0], T.top, T.max[1]], woodMat, 'table_top');
  for (const [lx, lz] of [[T.min[0], T.min[1]], [T.max[0] - T.leg, T.min[1]], [T.min[0], T.max[1] - T.leg], [T.max[0] - T.leg, T.max[1] - T.leg]] as Array<[number, number]>) {
    addBox([lx, 0, lz], [lx + T.leg, T.top - T.thick, lz + T.leg], woodMat, 'table_leg');
  }
  const A = LAB.crateA;
  // P6-013: the hazmat lab leaves crate A out (it stood on the staff's diagonal sight line to the far corner).
  if (!opts.hazmat) addBox([A.min[0], 0, A.min[1]], [A.max[0], A.h, A.max[1]], cardboard, 'crate_a', 'obstacle', 'cardboard');
  // A steel drip tray in front of crate A (1.5 cm high, walked over by the rat and the cook): a knock on metal is louder (x 1.4).
  const trayMat = kit.surface({ texture: 'tex_steel_brushed', wet: false, metalness: 0.2, roughness: 0.65 });
  const TR = LAB.tray;
  colliders.push(boxFromBounds([TR.min[0], 0, TR.min[1]], [TR.max[0], TR.h, TR.max[1]], { tag: 'tray', surface: 'metal' }));
  const trayGeo = tiledBox(TR.max[0] - TR.min[0], TR.h, TR.max[1] - TR.min[1], tileForMaterial(trayMat));
  geos.push(trayGeo);
  const tray = new THREE.Mesh(trayGeo, trayMat);
  tray.position.set((TR.min[0] + TR.max[0]) / 2, TR.h / 2, (TR.min[1] + TR.max[1]) / 2);
  tray.castShadow = true;
  tray.receiveShadow = true;
  root.add(tray);
  // A thick lacquer book on the tray: the rat jumps onto it (10 cm) and pushes the can off its far edge.
  const BK = LAB.book;
  const bookMat = kit.surface({ texture: 'tex_red_lacquer', wet: false });
  colliders.push(boxFromBounds([BK.min[0], TR.h, BK.min[1]], [BK.max[0], TR.h + BK.h, BK.max[1]], { tag: 'book', surface: 'wood' }));
  const bookGeo = tiledBox(BK.max[0] - BK.min[0], BK.h, BK.max[1] - BK.min[1], tileForMaterial(bookMat));
  geos.push(bookGeo);
  const book = new THREE.Mesh(bookGeo, bookMat);
  book.position.set((BK.min[0] + BK.max[0]) / 2, TR.h + BK.h / 2, (BK.min[1] + BK.max[1]) / 2);
  book.castShadow = true;
  book.receiveShadow = true;
  root.add(book);
  const B = LAB.crateB;
  addBox([B.min[0], 0, B.min[1]], [B.max[0], B.h, B.max[1]], cardboard, 'crate_b', 'obstacle', 'cardboard');
  if (opts.cat) {
    const C = LAB.catCrate;
    addBox([C.min[0], 0, C.min[1]], [C.max[0], C.h, C.max[1]], cardboard, 'cat_crate', 'obstacle', 'cardboard');
  }
  if (opts.noise) {
    // P3-008: a viaduct pillar (concrete, full height) and a low crate against it for the cans the shake drops.
    const PL = LAB.pillar;
    addBox([PL.x - PL.half, 0, PL.z - PL.half], [PL.x + PL.half, LAB.wallHeight, PL.z + PL.half], kit.surface({ color: 0x8a8f96, roughness: 0.95 }), 'pillar', 'obstacle', 'concrete');
    const PC = LAB.pillarCrate;
    addBox([PC.min[0], 0, PC.min[1]], [PC.max[0], PC.h, PC.max[1]], cardboard, 'pillar_crate', 'obstacle', 'cardboard');
  }
  if (opts.balls) {
    // P3-009: the low wooden step the ball box stands on.
    const BS = LAB.ballStep;
    addBox([BS.min[0], 0, BS.min[1]], [BS.max[0], BS.h, BS.max[1]], cardboard, 'ball_step', 'obstacle', 'cardboard');
  }

  let hazardData: Pick<BuiltRegion, 'heatZones' | 'smokeVolumes' | 'gasClouds'> = {};
  if (opts.hazard) hazardData = buildHazardProps(root, kit, colliders, geos);

  // Pocket partition: along z = -2.0 from x0 to the east wall with a 12 x 9 cm slot, and along x0 down to the south wall.
  const P = LAB.pocket;
  const zA = P.z1 - P.wall;
  // The slot is a hole gnawed through the chipboard (P2-048, `open_hole_partition`): the three boxes stay as colliders and
  // nav obstacles (hidden), the visible partition is one slab with the gnawed outline cut through it.
  const firstPartition = visuals.length;
  addBox([P.x0, 0, zA], [P.gapX - P.gapHalf, P.h, P.z1], partitionMat, 'pocket_w1');
  addBox([P.gapX + P.gapHalf, 0, zA], [H, P.h, P.z1], partitionMat, 'pocket_w2');
  addBox([P.gapX - P.gapHalf, P.gapH, zA], [P.gapX + P.gapHalf, P.h, P.z1], partitionMat, 'pocket_lintel');
  for (let i = firstPartition; i < visuals.length; i++) (visuals[i] as Visual).hidden = true;
  const partitionGeo = holedSlab({ facing: '+z', face: P.z1, s0: P.x0, s1: H, t0: -0.03, t1: P.h, depth: P.wall, tile: tileForMaterial(partitionMat), holes: [{ s: P.gapX, t: 0, outline: openingShape('open_hole_partition').cut }] });
  geos.push(partitionGeo);
  const partition = new THREE.Mesh(partitionGeo, partitionMat);
  partition.castShadow = true;
  partition.receiveShadow = true;
  root.add(partition);
  const openKit = new PropKit().register(OPENING_PREFABS);
  const hole = openKit.object('open_hole_partition');
  hole.position.set(P.gapX, 0, P.z1);
  root.add(hole);
  addBox([P.x0 - P.wall, 0, -H], [P.x0, P.h, P.z1], partitionMat, 'pocket_w3');
  const squeezeGaps: SqueezeGap[] = [{ id: 'pocket_gap', a: [P.gapX, 0, P.z1 + 0.04], b: [P.gapX, 0, zA - 0.04], height: P.gapH, width: P.gapHalf * 2 }];

  // P4-014: the shrine gravel strip (a thin layer on the tile, walkable, the loudest floor).
  if (opts.shrine) {
    const G = LAB.gravel;
    addBox([G.min[0], 0, G.min[1]], [G.max[0], G.h, G.max[1]], kit.surface({ texture: 'tex_gravel_shrine', wet: false }), 'gravel', 'floor', 'gravel');
  }
  // P4-015: the changing room bench (slats on two legs; the seat is one collider).
  if (opts.sleeper) {
    const BN = LAB.bench;
    const benchWood = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xc89a6a });
    addBox([BN.min[0], BN.seat - 0.035, BN.min[1]], [BN.max[0], BN.seat, BN.max[1]], benchWood, 'bench_seat');
    addBox([BN.min[0] + 0.04, 0, BN.min[1] + 0.05], [BN.min[0] + 0.1, BN.seat - 0.035, BN.max[1] - 0.05], benchWood, 'bench_leg_w');
    addBox([BN.max[0] - 0.1, 0, BN.min[1] + 0.05], [BN.max[0] - 0.04, BN.seat - 0.035, BN.max[1] - 0.05], benchWood, 'bench_leg_e');
  }

  const navSources: THREE.Mesh[] = [];
  for (const v of visuals) {
    const g = tiledBox(v.size[0], v.size[1], v.size[2], tileForMaterial(v.mat));
    geos.push(g);
    const m = new THREE.Mesh(g, v.mat);
    m.userData['nav'] = v.nav;
    m.position.set(...v.pos);
    // Big flat walls skimmed by the key light show acne; everything else casts.
    m.castShadow = v.size[1] < LAB.wallHeight;
    m.receiveShadow = true;
    if (v.hidden) m.visible = false;
    root.add(m);
    navSources.push(m);
  }

  // ---- Lamps: a stand lamp with a hood, one point light each (a real light source for the light gem and the AI).
  const ironMat = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  for (const L of opts.staff ? [...LAB.lamps, ...LAB.staffLamps] : opts.hazmat ? [...LAB.lamps, ...LAB.hazmatLamps] : LAB.lamps) {
    const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: L.color, emissiveIntensity: 3 }));
    const base = new THREE.CylinderGeometry(0.07, 0.08, 0.02, 14);
    const pole = new THREE.CylinderGeometry(0.008, 0.008, L.height, 8);
    const hood = new THREE.ConeGeometry(0.1, 0.08, 14, 1, true);
    const bulb = new THREE.SphereGeometry(0.03, 10, 8);
    geos.push(base, pole, hood, bulb);
    const g = new THREE.Group();
    g.position.set(L.pos[0], 0, L.pos[1]);
    const b = new THREE.Mesh(base, ironMat);
    b.position.y = 0.01;
    const p = new THREE.Mesh(pole, ironMat);
    p.position.y = L.height / 2;
    const h = new THREE.Mesh(hood, new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }));
    kit.track(h.material as THREE.Material);
    h.position.y = L.height + 0.02;
    const bu = new THREE.Mesh(bulb, bulbMat);
    bu.position.y = L.height - 0.01;
    const light = new THREE.PointLight(L.color, L.intensity, L.distance, 1.7);
    light.position.set(0, L.height - 0.04, 0);
    light.name = L.id;
    g.add(b, p, h, bu, light);
    root.add(g);
    practicals.push({ light, lightBase: L.intensity, material: bulbMat, emissiveBase: 3, minOn: 0.9 });
    colliders.push({ shape: 'cylinder', pos: [L.pos[0], 0.01, L.pos[1]], halfHeight: 0.01, radius: 0.07, tag: L.id });
  }

  // ---- Cloth tent (hide spot) in the north east corner: a sheet over two shoeboxes, open at the ends.
  const clothMat = kit.surface({ color: 0xd9bde6, roughness: 1, emissive: 0x7a5a96, emissiveIntensity: 1 });
  (clothMat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  const clothGeo = new THREE.BufferGeometry();
  const cx = 2.0;
  const cz = 2.15;
  // A tent 0.5 m long (z) and 0.34 m wide (x), 0.2 m ridge, built from two slopes. It stands 0.9 m from the cook's north post (cook_b), so the cook looks straight at it.
  const v = new Float32Array([
    cx - 0.17, 0, cz - 0.25, cx, 0.2, cz - 0.25, cx, 0.2, cz + 0.25, cx - 0.17, 0, cz + 0.25,
    cx + 0.17, 0, cz - 0.25, cx + 0.17, 0, cz + 0.25,
  ]);
  clothGeo.setAttribute('position', new THREE.BufferAttribute(v, 3));
  clothGeo.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2]);
  clothGeo.computeVertexNormals();
  geos.push(clothGeo);
  const cloth = new THREE.Mesh(clothGeo, clothMat);
  cloth.castShadow = true;
  cloth.receiveShadow = true;
  // P6-013: no tent in the hazmat lab (the staff's post is beside its spot).
  if (!opts.hazmat) root.add(cloth);
  const hideSpots: HideSpot[] = [
    ...(opts.hazmat ? [] : [{ id: 'cloth_tent', kind: 'cloth' as const, pos: [cx, 0, cz] as [number, number, number], radius: 0.22 }]),
    { id: 'under_table', kind: 'under', pos: [0, 0, 0], radius: 0.5 },
  ];

  // ---- The knockable can at the south wall.
  const props: PropSpec[] = [];
  const tinMat = kit.surface({ color: 0xc8c2b0, roughness: 0.35, metalness: 0.6 });
  const canGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 14);
  geos.push(canGeo);
  const canMesh = new THREE.Mesh(canGeo, tinMat);
  canMesh.castShadow = true;
  props.push({ id: 'can', shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [LAB.can.x, LAB.tray.h + LAB.book.h + 0.042, LAB.can.z], mass: 0.05, mesh: canMesh });
  if (opts.noise) {
    for (const c of LAB.shakeCans) {
      const m = new THREE.Mesh(canGeo, tinMat);
      m.castShadow = true;
      props.push({ id: c.id, shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [c.x, LAB.pillarCrate.h + 0.042, c.z], mass: 0.05, mesh: m, shakeable: true });
    }
  }

  // P3-009: the ball box on the step and the field its balls spill into (one instanced draw).
  let balls: BallField | undefined;
  if (opts.balls) {
    const BB = LAB.ballBox;
    balls = new BallField({ seed: id, boxes: [{ id: 'ball_box', pos: [BB.x, LAB.ballStep.h, BB.z], yaw: BB.yaw }] });
    props.push(...balls.props);
    root.add(balls.mesh);
  }

  // ---- Small things within 2 m of the rat: bottle caps, a chopstick wrapper, a coin.
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  const wrapGeo = new THREE.BoxGeometry(0.08, 0.002, 0.02);
  geos.push(capGeo, wrapGeo);
  const metal = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const paper = kit.surface({ color: 0xe6dcc6, roughness: 0.95 });
  for (const [x, z] of [[-2.2, -2.0], [-1.7, 1.4], [0.2, 1.4], [1.2, 0.9], [-0.3, -2.4]] as Array<[number, number]>) {
    const m = new THREE.Mesh(capGeo, metal);
    m.position.set(x, 0.005, z);
    m.castShadow = true;
    root.add(m);
  }
  for (const [x, z, r] of [[-2.0, -2.7, 0.4], [0.5, 2.5, 1.1], [1.0, -0.3, 2.0]] as Array<[number, number, number]>) {
    const m = new THREE.Mesh(wrapGeo, paper);
    m.position.set(x, 0.002, z);
    m.rotation.y = r;
    root.add(m);
  }

  const anchors: BuiltRegion['anchors'] = {
    start: { pos: new THREE.Vector3(-2.5, 0, -2.5), yaw: 0 },
    // The cook's posts (east side) and where he starts.
    cook_a: { pos: new THREE.Vector3(0.95, 0, -1.3), yaw: -Math.PI / 2 },
    cook_b: { pos: new THREE.Vector3(1.5, 0, 1.4), yaw: -Math.PI / 2 },
    // Helpers for scripts and shots.
    far_corner: { pos: new THREE.Vector3(-2.5, 0, 2.5), yaw: 0 },
    squeak_spot: { pos: new THREE.Vector3(-1.85, 0, -1.6), yaw: 0 },
    can_spot: { pos: new THREE.Vector3(LAB.can.x, LAB.tray.h + LAB.book.h, LAB.can.z), yaw: 0 },
    can_approach: { pos: new THREE.Vector3(LAB.can.x, 0, LAB.book.min[1] - 0.35), yaw: 0 },
    pool_a: { pos: new THREE.Vector3(LAB.lamps[0].pos[0], 0, LAB.lamps[0].pos[1]), yaw: 0 },
    pool_b: { pos: new THREE.Vector3(LAB.lamps[1].pos[0], 0, LAB.lamps[1].pos[1]), yaw: 0 },
    hide_cloth: { pos: new THREE.Vector3(cx, 0, cz), yaw: 0 },
    // Where to stand at the open south end of the tent (the Hide prompt shows within 0.34 m of its middle), facing in.
    cloth_front: { pos: new THREE.Vector3(cx, 0, cz - 0.31), yaw: 0 },
    under_table: { pos: new THREE.Vector3(0, 0, 0), yaw: 0 },
    pocket_in: { pos: new THREE.Vector3(P.gapX, 0, zA - 0.4), yaw: Math.PI },
    pocket_out: { pos: new THREE.Vector3(P.gapX, 0, P.z1 + 0.4), yaw: 0 },
  };
  if (opts.cat) {
    // The cat's lane (0.6 m north of it) and its crate top.
    anchors['cat_lane_w'] = { pos: new THREE.Vector3(0.35, 0, LAB.catLaneZ), yaw: Math.PI / 2 };
    anchors['cat_lane_e'] = { pos: new THREE.Vector3(2.8, 0, LAB.catLaneZ), yaw: -Math.PI / 2 };
    anchors['cat_spot'] = { pos: new THREE.Vector3(LAB.cat.x, LAB.catCrate.h, LAB.cat.z), yaw: LAB.cat.yaw };
  }

  if (opts.flashlight) anchors['torch_post'] = { pos: new THREE.Vector3(LAB.torchPost.x, 0, LAB.torchPost.z), yaw: LAB.torchPost.yaw };
  if (opts.shrine) {
    anchors['priest_post'] = { pos: new THREE.Vector3(LAB.priestPost.x, 0, LAB.priestPost.z), yaw: LAB.priestPost.yaw };
    anchors['gravel_w'] = { pos: new THREE.Vector3(LAB.gravelLane.x0, LAB.gravel.h, LAB.gravelLane.z), yaw: Math.PI / 2 };
    anchors['gravel_e'] = { pos: new THREE.Vector3(LAB.gravelLane.x1, LAB.gravel.h, LAB.gravelLane.z), yaw: -Math.PI / 2 };
    anchors['tile_n'] = { pos: new THREE.Vector3(LAB.tileLane.x, 0, LAB.tileLane.z0), yaw: Math.PI };
    anchors['tile_s'] = { pos: new THREE.Vector3(LAB.tileLane.x, 0, LAB.tileLane.z1), yaw: 0 };
  }
  if (opts.sleeper) {
    anchors['sleeper_bench'] = { pos: new THREE.Vector3(LAB.sleeperAt.x, 0, LAB.sleeperAt.z), yaw: LAB.sleeperAt.yaw };
    anchors['stir_n'] = { pos: new THREE.Vector3(LAB.stirLane.x, 0, LAB.stirLane.z0), yaw: Math.PI };
    anchors['stir_s'] = { pos: new THREE.Vector3(LAB.stirLane.x, 0, LAB.stirLane.z1), yaw: 0 };
    anchors['sprint_n'] = { pos: new THREE.Vector3(LAB.sprintLane.x, 0, LAB.sprintLane.z0), yaw: Math.PI };
    anchors['sprint_s'] = { pos: new THREE.Vector3(LAB.sprintLane.x, 0, LAB.sprintLane.z1), yaw: 0 };
    anchors['seen_spot'] = { pos: new THREE.Vector3(LAB.seenSpot.x, 0, LAB.seenSpot.z), yaw: 0 };
    anchors['mop_n'] = { pos: new THREE.Vector3(LAB.mopN.x, 0, LAB.mopN.z), yaw: 0 };
    anchors['mop_s'] = { pos: new THREE.Vector3(LAB.mopS.x, 0, LAB.mopS.z), yaw: Math.PI };
  }
  if (opts.hazmat) {
    const H2 = LAB.hazmatPost;
    anchors['hazmat_post'] = { pos: new THREE.Vector3(H2.x, 0, H2.z), yaw: H2.yaw };
    anchors['hazmat_lane_s'] = { pos: new THREE.Vector3(LAB.hazmatLane.x, 0, LAB.hazmatLane.z0), yaw: 0 };
    anchors['hazmat_lane_n'] = { pos: new THREE.Vector3(LAB.hazmatLane.x, 0, LAB.hazmatLane.z1), yaw: Math.PI };
    anchors['hazmat_far'] = { pos: new THREE.Vector3(LAB.hazmatFar.x, 0, LAB.hazmatFar.z), yaw: Math.PI / 4 };
    buildHazmatProps(root, kit, colliders, geos);
  }
  let pestBox: THREE.Mesh | null = null;
  if (opts.pest) {
    anchors['pest_post'] = { pos: new THREE.Vector3(LAB.pestPost.x, 0, LAB.pestPost.z), yaw: LAB.pestPost.yaw };
    // An old bait box, knocked on its side by the south wall, and a torn glove packet beside it.
    pestBox = makeBaitBox('bait_box:old');
    pestBox.position.set(-0.9, BAIT_BOX.d / 2, -2.86);
    pestBox.rotation.set(Math.PI / 2, 0.3, 0);
    root.add(pestBox);
    const packet = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.003, 0.05), kit.surface({ color: 0x3f7fa6, roughness: 0.6 }));
    geos.push(packet.geometry);
    packet.position.set(-0.68, 0.0015, -2.78);
    packet.rotation.y = 0.9;
    root.add(packet);
  }
  if (opts.noise) {
    anchors['noise_post'] = { pos: new THREE.Vector3(LAB.noisePost.x, 0, LAB.noisePost.z), yaw: LAB.noisePost.yaw };
    anchors['lane_s'] = { pos: new THREE.Vector3(LAB.noiseLane.x, 0, LAB.noiseLane.z0), yaw: 0 };
    anchors['lane_n'] = { pos: new THREE.Vector3(LAB.noiseLane.x, 0, LAB.noiseLane.z1), yaw: 0 };
    anchors['pillar'] = { pos: new THREE.Vector3(LAB.pillar.x, 0, LAB.pillar.z), yaw: 0 };
  }
  if (opts.balls) {
    anchors['start'] = { pos: new THREE.Vector3(LAB.ballStart.x, 0, LAB.ballStart.z), yaw: Math.PI };
    anchors['ball_post'] = { pos: new THREE.Vector3(LAB.ballPost.x, 0, LAB.ballPost.z), yaw: LAB.ballPost.yaw };
    anchors['ball_box'] = { pos: new THREE.Vector3(LAB.ballBox.x, LAB.ballStep.h, LAB.ballBox.z), yaw: 0 };
    anchors['ball_hide'] = { pos: new THREE.Vector3(LAB.ballHide.x, 0, LAB.ballHide.z), yaw: Math.PI };
    // Two loose balls from an older spill under the step's west edge (the small detail rule; not part of the field).
    const ballGeo = new THREE.IcosahedronGeometry(0.0055, 1);
    geos.push(ballGeo);
    for (const [x, z] of [[-2.49, -0.31], [-2.53, -0.18]] as Array<[number, number]>) {
      const m = new THREE.Mesh(ballGeo, metal);
      m.position.set(x, 0.0055, z);
      root.add(m);
    }
  }
  if (opts.cctv) {
    const C = LAB.cctv;
    anchors['cctv'] = { pos: new THREE.Vector3(C.x, C.y, C.z), yaw: C.yaw };
    anchors['cctv_wait'] = { pos: new THREE.Vector3(LAB.cctvWait.x, 0, LAB.cctvWait.z), yaw: Math.PI / 2 };
    anchors['cctv_under'] = { pos: new THREE.Vector3(C.x + 0.05, 0, C.z - 0.33), yaw: 0 };
    anchors['cctv_pass'] = { pos: new THREE.Vector3(LAB.cctvPass.x, 0, LAB.cctvPass.z), yaw: Math.PI / 2 };
    // Small things by the camera's cable (the small detail rule): a cable tie offcut and two screws by the junction box.
    const tieGeo = new THREE.BoxGeometry(0.05, 0.002, 0.004);
    const screwGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.012, 6);
    geos.push(tieGeo, screwGeo);
    const tie = new THREE.Mesh(tieGeo, kit.surface({ color: 0xe8e4da, roughness: 0.7 }));
    tie.position.set(C.x + 0.32, 0.001, C.z + 0.05);
    tie.rotation.y = 0.6;
    root.add(tie);
    for (const [x, z, r] of [[C.x + 0.62, C.z + 0.08, 0.3], [C.x + 0.2, C.z - 0.1, 1.9]] as Array<[number, number, number]>) {
      const sc = new THREE.Mesh(screwGeo, metal);
      sc.position.set(x, 0.003, z);
      sc.rotation.set(Math.PI / 2, 0, r);
      root.add(sc);
    }
  }
  if (opts.hazard) {
    anchors['start'] = { pos: new THREE.Vector3(LAB.hazardStart.x, 0, LAB.hazardStart.z), yaw: Math.PI / 2 };
    anchors['hazard_post'] = { pos: new THREE.Vector3(LAB.hazardPost.x, 0, LAB.hazardPost.z), yaw: LAB.hazardPost.yaw };
    anchors['smoke_run_n'] = { pos: new THREE.Vector3(LAB.smokeRun.x, 0, LAB.smokeRun.z0), yaw: Math.PI };
    anchors['smoke_run_s'] = { pos: new THREE.Vector3(LAB.smokeRun.x, 0, LAB.smokeRun.z1), yaw: Math.PI };
    anchors['gas_out'] = { pos: new THREE.Vector3(LAB.gas.pos[0] + 1.05, 0, LAB.gas.pos[2]), yaw: -Math.PI / 2 };
    anchors['gas_in'] = { pos: new THREE.Vector3(LAB.gas.pos[0] + 0.1, 0, LAB.gas.pos[2] + 0.12), yaw: -Math.PI / 2 };
    anchors['heat_out'] = { pos: new THREE.Vector3(LAB.grill.x - 0.05, 0, LAB.grill.z - LAB.grill.d / 2 - 0.5), yaw: 0 };
    anchors['grill'] = { pos: new THREE.Vector3(LAB.grill.x, 0, LAB.grill.z), yaw: 0 };
  }
  if (opts.staff) {
    for (const p of LAB.staffLoop) anchors[p.id] = { pos: new THREE.Vector3(p.x, 0, p.z), yaw: 0 };
    const BC = LAB.bagmanChair;
    anchors['bagman_chair'] = { pos: new THREE.Vector3(BC.x, 0, BC.z), yaw: Math.PI };
    anchors['customer_start'] = { pos: new THREE.Vector3(LAB.customerStart.x, 0, LAB.customerStart.z), yaw: 0 };
    anchors['customer_aisle'] = { pos: new THREE.Vector3(LAB.customerAisle.x, 0, LAB.customerAisle.z), yaw: 0 };
    const CS = LAB.customerStool;
    anchors['customer_stool'] = { pos: new THREE.Vector3(CS.x, 0, CS.z), yaw: Math.PI / 2 };
    // The bagman's chair (seat, column, base, backrest) and the customer's stool: colliders, not nav obstacles (each man stands
    // on his own seat's spot), and on the table by the bagman a cigarette box and bundles of notes.
    const black = kit.surface({ color: 0x202024, roughness: 0.6 });
    const red = kit.surface({ color: 0x8a2a26, roughness: 0.55 });
    const steel = kit.surface({ color: 0x8a8c92, roughness: 0.35, metalness: 0.5 });
    const notes = kit.surface({ color: 0xb8b49a, roughness: 0.85 });
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0): void => {
      geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
    };
    mesh(new THREE.CylinderGeometry(0.22, 0.21, 0.07, 24), black, BC.x, BC.seat - 0.035, BC.z);
    mesh(new THREE.CylinderGeometry(0.025, 0.025, BC.seat - 0.1, 10), steel, BC.x, (BC.seat - 0.07) / 2 + 0.04, BC.z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      mesh(new THREE.BoxGeometry(0.03, 0.025, 0.28), black, BC.x + Math.sin(a) * 0.14, 0.05, BC.z + Math.cos(a) * 0.14, 0, a);
    }
    mesh(new THREE.BoxGeometry(0.44, 0.46, 0.07), black, BC.x, BC.seat + 0.35, BC.z + 0.3, 0.12);
    colliders.push({ shape: 'cylinder', pos: [BC.x, BC.seat / 2, BC.z], halfHeight: BC.seat / 2, radius: 0.22, tag: 'bagman_chair', surface: 'cloth' });
    colliders.push(boxFromBounds([BC.x - 0.22, BC.seat, BC.z + 0.25], [BC.x + 0.22, BC.seat + 0.58, BC.z + 0.35], { tag: 'bagman_chair_back', surface: 'cloth' }));
    mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.05, 20), red, CS.x, CS.seat - 0.025, CS.z);
    mesh(new THREE.CylinderGeometry(0.02, 0.02, CS.seat - 0.05, 8), steel, CS.x, (CS.seat - 0.05) / 2, CS.z);
    mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.02, 20), steel, CS.x, 0.01, CS.z);
    colliders.push({ shape: 'cylinder', pos: [CS.x, CS.seat / 2, CS.z], halfHeight: CS.seat / 2, radius: 0.17, tag: 'customer_stool', surface: 'cloth' });
    const T = LAB.table;
    const cig = openKit.object('cigarette_box');
    cig.position.set(BC.x - 0.3, T.top, T.max[1] - 0.18);
    cig.rotation.y = Math.PI + 0.3;
    root.add(cig);
    for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(0.16, 0.014, 0.075), notes, BC.x + 0.3 + (i % 2) * 0.012, T.top + 0.007 + Math.floor(i / 2) * 0.015, T.max[1] - 0.15 - (i % 2) * 0.09, 0, (i % 3) * 0.08);
  }
  // P2-020: the officer's flashlight borrows this carrier light (built here so the load's warm up compiles it).
  if (opts.flashlight || opts.pest) addCarrierLights(root, 1, { shown: true });
  const actors: ActorSpawn[] = opts.cat ? [] : opts.hazmat ? [
    // P6-013: a Kujo hazmat staff at his post facing the east wall (the scenario turns him to face the far corner later).
    { id: 'kujo', archetype: 'kujo_staff', at: 'hazmat_post', route: [{ anchor: 'hazmat_post', wait: 9999, look: false, yaw: LAB.hazmatPost.yaw }] },
  ] : opts.shrine ? [
    // P4-014: the shrine priest sweeping at his post facing east (both hands on the bamboo broom).
    { id: 'priest', archetype: 'priest', at: 'priest_post', route: [{ anchor: 'priest_post', wait: 9999, look: false, yaw: LAB.priestPost.yaw, work: 'sweep' }] },
  ] : opts.sleeper ? [
    // P4-015: a bather asleep on the bench; the attendant scrubbing the east lane, 4 s at each end.
    { id: 'bather', archetype: 'bather', at: 'sleeper_bench', sleep: { seat: LAB.bench.seat, footZ: 0.4 } },
    { id: 'attendant', archetype: 'attendant', at: 'mop_n', route: [{ anchor: 'mop_n', wait: 6, look: false, yaw: 0, work: 'sweep' }, { anchor: 'mop_s', wait: 6, look: false, yaw: Math.PI, work: 'sweep' }] },
  ] : opts.pest ? [
    // P3-012: the exterminator lays a bait box and sprays it at his post, then stands looking round (his chest torch on).
    {
      id: 'exterminator',
      archetype: 'exterminator',
      at: 'pest_post',
      route: [{ anchor: 'pest_post', wait: 9999, look: true, yaw: LAB.pestPost.yaw, work: 'bait' }],
      flashlight: true,
    },
  ] : opts.hazard ? [
    // P3-007: the cook stands still facing west across the grill smoke (the smoke cover check).
    { id: 'cook', archetype: 'night_cook', at: 'hazard_post', route: [{ anchor: 'hazard_post', wait: 9999, look: false, yaw: LAB.hazardPost.yaw }] },
  ] : opts.staff ? [
    // P3-011: pachinko staff on a loop round the table, the bagman counting at the table, a customer walking in to his stool.
    {
      id: 'staff',
      archetype: 'staff',
      at: 'staff_nw',
      mode: 'loop',
      route: LAB.staffLoop.map((p) => ({ anchor: p.id, wait: 1, look: false })),
    },
    { id: 'bagman', archetype: 'bagman', at: 'bagman_chair', seat: { at: 'bagman_chair', seat: LAB.bagmanChair.seat, counter: LAB.table.top, footZ: 0.36, handZ: 0.42, count: true } },
    {
      id: 'customer',
      archetype: 'customer',
      at: 'customer_start',
      mode: 'loop',
      route: [{ anchor: 'customer_aisle', wait: 0.3, look: false }, { anchor: 'customer_stool', wait: 99999, look: false, yaw: Math.PI / 2 }],
      seat: { at: 'customer_stool', seat: LAB.customerStool.seat, counter: 0.8, footZ: 0.3, handZ: 0.3 },
    },
  ] : opts.balls ? [
    // The staff stand-in: the cook without his mop (he sweeps with the broom).
    { id: 'cook', archetype: 'night_cook', at: 'ball_post', bareHands: true, route: [{ anchor: 'ball_post', wait: 9999, look: false, yaw: LAB.ballPost.yaw }] },
  ] : opts.cctv ? [
    { id: 'cook', archetype: 'night_cook', at: 'cook_a', route: [{ anchor: 'cook_a', wait: 9999, look: false, yaw: Math.PI }] },
    { kind: 'camera', id: 'cctv', at: 'cctv', cable: { side: -1, run: 0.5 }, passed: { at: 'cctv_pass', radius: 0.4 } },
  ] : opts.noise ? [
    {
      id: 'cook',
      archetype: 'night_cook',
      at: 'noise_post',
      route: [{ anchor: 'noise_post', wait: 9999, look: false, yaw: LAB.noisePost.yaw }],
    },
  ] : opts.flashlight ? [
    {
      id: 'officer',
      archetype: 'officer',
      at: 'torch_post',
      route: [{ anchor: 'torch_post', wait: 30, look: true, yaw: LAB.torchPost.yaw }],
      flashlight: true,
    },
  ] : [
    {
      id: 'cook',
      archetype: 'night_cook',
      at: 'cook_b',
      route: [
        { anchor: 'cook_b', wait: 5, look: true, yaw: -Math.PI / 2 },
        { anchor: 'cook_a', wait: 5, look: true, yaw: -Math.PI / 2 },
      ],
    },
  ];

  const cats: CatSpawn[] = opts.cat ? [{ id: 'cat', at: [LAB.cat.x, LAB.catCrate.h, LAB.cat.z], yaw: LAB.cat.yaw }] : [];

  // P3-008: the train over the noise lab: one scheduled zone over the whole room, the first window 20 s after the load
  // (scripts seek the region clock), the shake drops the cans by the pillar every pass (chance 1 here, 0.5 by default).
  let masking: RegionMaskingZone[] | undefined;
  let motion: LightMotionSet | undefined;
  // P3-009: the pachinko roar over the whole ball lab (a constant zone): the spill still brings the staff.
  if (opts.balls) masking = [roarZone({ center: [0, 1, 0], radius: 6 })];
  if (opts.noise) {
    masking = [trainZone({ center: [0, 1, 0], radius: 6, seed: 'stealth_lab_noise', first: 20, shake: { pillars: [[LAB.pillar.x, 0, LAB.pillar.z]], chance: 1 } })];
    // The light band: the train's lit windows thrown along the north wall (and the west wall) through the sleepers.
    motion = lightMotionFor(root);
    const y0 = 0.9;
    const y1 = 2.5;
    const geo = quadCard([
      { o: [-H, y0, H - 0.012], a: [2 * H, 0, 0], b: [0, y1 - y0, 0] },
      { o: [-H + 0.012, y0, -H], a: [0, 0, 2 * H], b: [0, y1 - y0, 0] },
    ]);
    const band = { from: H + 3, to: -H - 3, half: 2.2, period: 0.9, duty: 0.45, y: [y0, y1] as [number, number] };
    motion.addSweep({
      id: 'train_band',
      kind: 'train',
      mode: 'band',
      geometry: geo,
      color: 0xcfe2ff,
      gain: 0.16,
      window: { zone: 'train_overhead' },
      band,
      focus: (u) => [band.from + (band.to - band.from) * u, 1.7, H],
      focusRadius: 1.5,
    });
  }

  return {
    id,
    root,
    colliders,
    navSources,
    anchors,
    indoor: true,
    // The cat variant reflects a room, not the street neon (a grey coat showed the neon's teal in its shadows).
    ...(opts.cat ? { env: 'interior' as const } : {}),
    cameraPoses: {
      overview: { pos: [-2.6, 3.4, -2.8], target: [0.4, 0, 0.2] },
      top: { pos: [0, 7.5, 0.01], target: [0, 0, 0] },
      rat_view: { pos: [-2.3, 0.2, -2.2], target: [0, 0.4, 0] },
      cook_view: { pos: [2.6, 0.5, -0.2], target: [1.5, 0.5, 1.4] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    squeezeGaps,
    hideSpots,
    props,
    actors,
    cats,
    ...(balls ? { balls } : {}),
    ...hazardData,
    // P3-012: the exterminator sprays gas: build the haze at the load.
    ...(opts.pest ? { gasReady: true } : {}),
    ...(masking ? { masking } : {}),
    ...(motion
      ? {
          lightMotion: motion,
          update: (t: number) => motion?.update(t),
          // The rumble builds in the warning and peaks in the window (`window:<zone>` follows the noise window).
          ambience: [{ id: 'sfx_amb_train_rumble' as const, pos: [0, 2.6, 0] as [number, number, number], radius: 20, bed: true, gain: 0.8, env: 'window:train_overhead' }],
        }
      : {}),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      openKit.dispose();
      balls?.dispose();
      if (pestBox) disposeBaitBox(pestBox);
    },
  };
}

export const stealthLab: RegionModule = {
  id: 'stealth_lab',
  build: (ctx) => build(ctx),
};

/** The stealth lab with a patrol officer holding a flashlight and no cook (P2-020, scenario flashlight_lab). */
export const stealthLabFlashlight: RegionModule = {
  id: 'stealth_lab_flashlight',
  build: (ctx) => build(ctx, { flashlight: true }),
};

/** The stealth lab with a sleeping alley cat on a crate and no cook (P2-023, scenario stealth_lab_cat, mission CATLAB). */
/** P3-008: the stealth lab under a train line: a scheduled masking zone, a still cook, a pillar with shakeable cans (scenario noise_window_lab). */
export const stealthLabNoise: RegionModule = {
  id: 'stealth_lab_noise',
  build: (ctx) => build(ctx, { noise: true }),
};

/** P3-010: the stealth lab with a CCTV camera on the north wall over lamp A and a still cook (scenario cctv_lab). */
export const stealthLabCctv: RegionModule = {
  id: 'stealth_lab_cctv',
  build: (ctx) => build(ctx, { cctv: true }),
};

/** P3-009: the stealth lab under the pachinko roar with a ball box on a low step and a still staff stand-in (scenario ball_lab). */
export const stealthLabBalls: RegionModule = {
  id: 'stealth_lab_balls',
  build: (ctx) => build(ctx, { balls: true }),
};

/** P3-011: the ball lab with the Chapter 2 humans: staff on a loop, the bagman counting at the table, a customer walking in (scenario human_staff_patrol). */
export const stealthLabStaff: RegionModule = {
  id: 'stealth_lab_staff',
  build: (ctx) => build(ctx, { balls: true, staff: true }),
};

/** P3-012: the stealth lab with a Kujo exterminator: he lays a bait box and sprays it, his chest torch sweeps the west wall (scenario exterminator_spray). */
export const stealthLabPest: RegionModule = {
  id: 'stealth_lab_pest',
  build: (ctx) => build(ctx, { pest: true }),
};

/** P3-007: the stealth lab with one of each hazard volume (a charcoal grill's heat and smoke, a standing gas cloud) and a still cook (scenario hazard_lab). */
export const stealthLabShrine: RegionModule = {
  id: 'stealth_lab_shrine',
  build: (ctx) => build(ctx, { shrine: true }),
};

export const stealthLabSleeper: RegionModule = {
  id: 'stealth_lab_sleeper',
  build: (ctx) => build(ctx, { sleeper: true }),
};

export const stealthLabHazard: RegionModule = {
  id: 'stealth_lab_hazard',
  build: (ctx) => build(ctx, { hazard: true }),
};

/** P6-013: the stealth lab with a Kujo hazmat staff in the north east corner and a lit far corner (scenario hazmat_lab). */
export const stealthLabHazmat: RegionModule = {
  id: 'stealth_lab_hazmat',
  build: (ctx) => build(ctx, { hazmat: true }),
};

/**
 * P6-013: the hazmat lab's props (the Kujo facility's look, the small detail rule): two gas canisters by the west wall (green, a
 * yellow hazard band, a valve), a clipboard on the floor and a box of folded white suits by the north wall.
 */
function buildHazmatProps(root: THREE.Group, kit: SurfaceKit, colliders: ColliderDesc[], geos: THREE.BufferGeometry[]): void {
  const body = kit.surface({ color: 0x3e6a4e, roughness: 0.5, metalness: 0.3 });
  const band = kit.surface({ color: 0xc8a020, roughness: 0.6 });
  const steel = kit.surface({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.7 });
  const cyl = new THREE.CylinderGeometry(0.085, 0.085, 0.86, 18);
  const top = new THREE.SphereGeometry(0.085, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const ring = new THREE.CylinderGeometry(0.087, 0.087, 0.06, 18);
  const valve = new THREE.CylinderGeometry(0.022, 0.026, 0.08, 10);
  geos.push(cyl, top, ring, valve);
  for (const c of LAB.canisters) {
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    const m = new THREE.Mesh(cyl, body);
    m.position.y = 0.43;
    const t = new THREE.Mesh(top, body);
    t.position.y = 0.86;
    const b = new THREE.Mesh(ring, band);
    b.position.y = 0.7;
    const v = new THREE.Mesh(valve, steel);
    v.position.y = 0.97;
    for (const o of [m, t, b, v]) {
      o.castShadow = true;
      o.receiveShadow = true;
      g.add(o);
    }
    root.add(g);
    colliders.push({ shape: 'cylinder', pos: [c.x, 0.47, c.z], halfHeight: 0.47, radius: 0.085, tag: 'canister', surface: 'metal' });
  }
  // A clipboard face up on the floor (a sheet on a brown board, the steel clip), near the north wall.
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.006, 0.31), kit.surface({ color: 0x6a4a2c, roughness: 0.8 }));
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.002, 0.26), kit.surface({ color: 0xd0cfc6, roughness: 0.95 }));
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.03), steel);
  geos.push(board.geometry, sheet.geometry, clip.geometry);
  const cb = new THREE.Group();
  cb.position.set(-1.7, 0, 2.55);
  cb.rotation.y = 0.5;
  board.position.y = 0.003;
  sheet.position.set(0, 0.007, -0.01);
  clip.position.set(0, 0.012, 0.14);
  cb.add(board, sheet, clip);
  root.add(cb);
  // A box of folded white suits against the north wall (open, the top suit's fold showing).
  const box = kit.surface({ texture: 'tex_cardboard', wet: false });
  const bx = { min: [-1.15, 2.6] as [number, number], max: [-0.65, 2.95] as [number, number], h: 0.28 };
  const bg = tiledBox(bx.max[0] - bx.min[0], bx.h, bx.max[1] - bx.min[1], tileForMaterial(box));
  geos.push(bg);
  const bm = new THREE.Mesh(bg, box);
  bm.position.set((bx.min[0] + bx.max[0]) / 2, bx.h / 2, (bx.min[1] + bx.max[1]) / 2);
  bm.castShadow = true;
  bm.receiveShadow = true;
  root.add(bm);
  colliders.push(boxFromBounds([bx.min[0], 0, bx.min[1]], [bx.max[0], bx.h, bx.max[1]], { tag: 'suit_box', surface: 'cardboard' }));
  const suit = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.26), kit.surface({ color: 0xc8cbc6, roughness: 0.9 }));
  geos.push(suit.geometry);
  suit.position.set((bx.min[0] + bx.max[0]) / 2, bx.h + 0.012, (bx.min[1] + bx.max[1]) / 2);
  suit.rotation.y = 0.08;
  suit.castShadow = true;
  root.add(suit);
}

/**
 * P3-007: the hazard lab's props: a clay konro (charcoal grill) with a steel grate, glowing coals (emissive only, no light) and
 * two skewers, ash and a dropped skewer on the floor round it; a dented pest spray can on its side under the gas cloud with
 * a damp ring round its nozzle. Returns the region's heat zone, smoke volume and standing gas cloud.
 */
function buildHazardProps(root: THREE.Group, kit: SurfaceKit, colliders: ColliderDesc[], geos: THREE.BufferGeometry[]): Pick<BuiltRegion, 'heatZones' | 'smokeVolumes' | 'gasClouds'> {
  const G = LAB.grill;
  // Every piece is static: merged by material at the end (P2-119 `mergeStaticMeshes`), a handful of draws for the lot.
  const parts: THREE.Mesh[] = [];
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, shadow = true): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = shadow;
    m.receiveShadow = true;
    root.add(m);
    parts.push(m);
    return m;
  };
  // Pale clay, a little warm from the coals inside (it faces away from lamp A: unlit it read as a black box).
  const clay = kit.surface({ color: 0xd8bc98, roughness: 0.95, emissive: 0x5a3a24, emissiveIntensity: 0.6 });
  const clayDark = kit.surface({ color: 0x6b5141, roughness: 0.95 });
  const steel = kit.surface({ color: 0x5d6168, roughness: 0.5, metalness: 0.5 });
  const ash = kit.track(new THREE.MeshStandardMaterial({ color: 0x1e1b19, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }));
  const coal = kit.track(new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.9, emissive: 0xff5a1a, emissiveIntensity: 1.4 }));
  const ember = kit.track(new THREE.MeshStandardMaterial({ color: 0x241a16, roughness: 0.9, emissive: 0xff7a2a, emissiveIntensity: 0.6 }));
  const bamboo = kit.surface({ color: 0xc8b083, roughness: 0.8 });
  const wall = 0.025;
  // The clay box: four walls (the front one with a low draught vent), a floor, a dark rim on top.
  const y0 = 0;
  mesh(new THREE.BoxGeometry(G.w, 0.02, G.d), clay, G.x, y0 + 0.01, G.z);
  mesh(new THREE.BoxGeometry(G.w, G.h, wall), clay, G.x, G.h / 2, G.z + G.d / 2 - wall / 2);
  mesh(new THREE.BoxGeometry(wall, G.h, G.d - 2 * wall), clay, G.x - G.w / 2 + wall / 2, G.h / 2, G.z);
  mesh(new THREE.BoxGeometry(wall, G.h, G.d - 2 * wall), clay, G.x + G.w / 2 - wall / 2, G.h / 2, G.z);
  // Front (south) wall in three parts round a 9 x 4 cm vent the coals glow through.
  const vw = 0.09;
  const vh = 0.04;
  const vy = 0.03;
  const fz = G.z - G.d / 2 + wall / 2;
  mesh(new THREE.BoxGeometry((G.w - vw) / 2, G.h, wall), clay, G.x - (G.w + vw) / 4, G.h / 2, fz);
  mesh(new THREE.BoxGeometry((G.w - vw) / 2, G.h, wall), clay, G.x + (G.w + vw) / 4, G.h / 2, fz);
  mesh(new THREE.BoxGeometry(vw, vy, wall), clay, G.x, vy / 2, fz);
  mesh(new THREE.BoxGeometry(vw, G.h - vy - vh, wall), clay, G.x, vy + vh + (G.h - vy - vh) / 2, fz);
  // The glow behind the vent and the bed of coals just under the grate.
  mesh(new THREE.BoxGeometry(vw - 0.01, vh - 0.006, 0.01), ember, G.x, vy + vh / 2, fz + wall / 2 + 0.006, 0, 0, 0, false);
  mesh(new THREE.BoxGeometry(G.w - 2 * wall - 0.01, 0.025, G.d - 2 * wall - 0.01), coal, G.x, G.h - 0.035, G.z, 0, 0, 0, false);
  // A dark rim round the top and the steel grate (bars along z).
  for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.012, 0.012, G.d + 0.004), clayDark, G.x + sx * (G.w / 2 - 0.006), G.h + 0.006, G.z);
  for (const sz of [-1, 1]) mesh(new THREE.BoxGeometry(G.w + 0.004, 0.012, 0.012), clayDark, G.x, G.h + 0.006, G.z + sz * (G.d / 2 - 0.006));
  const bar = new THREE.CylinderGeometry(0.0022, 0.0022, G.d - 0.02, 6);
  geos.push(bar);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(bar, steel);
    m.position.set(G.x - G.w / 2 + 0.03 + i * ((G.w - 0.06) / 8), G.h + 0.004, G.z);
    m.rotation.x = Math.PI / 2;
    root.add(m);
    parts.push(m);
  }
  // Two yakitori skewers across the grate, one dropped on the floor in front with ash round the grill's feet.
  const stick = new THREE.CylinderGeometry(0.0018, 0.0018, 0.2, 5);
  const piece = new THREE.BoxGeometry(0.016, 0.014, 0.016);
  const meat = kit.surface({ color: 0x7a4126, roughness: 0.7 });
  for (const [dz, ry] of [[-0.04, 0.05], [0.035, -0.08]] as Array<[number, number]>) {
    mesh(stick, bamboo, G.x, G.h + 0.012, G.z + dz, 0, ry, Math.PI / 2);
    for (let k = 0; k < 4; k++) mesh(piece, meat, G.x - 0.045 + k * 0.03, G.h + 0.016, G.z + dz + Math.sin(ry) * (k - 1.5) * 0.03, 0, k * 0.4);
  }
  mesh(stick, bamboo, G.x - 0.22, 0.002, G.z - 0.26, 0, 0.9, Math.PI / 2);
  // A grey smear of ash in front of the vent (an irregular disc, see-through at its rim) and black crumbs of charcoal.
  const ashGeo = new THREE.CircleGeometry(0.12, 20);
  const ap = ashGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 1; i < ap.count; i++) {
    const k = 0.7 + 0.3 * Math.sin(i * 2.7) * Math.cos(i * 1.3);
    ap.setXY(i, ap.getX(i) * k, ap.getY(i) * k);
  }
  ashGeo.rotateX(-Math.PI / 2);
  const ashMesh = mesh(ashGeo, ash, G.x - 0.02, 0.0015, G.z - G.d / 2 - 0.07, 0, 0, 0, false);
  ashMesh.scale.set(1.6, 1, 0.8);
  ashMesh.receiveShadow = false;
  const char = kit.surface({ color: 0x141210, roughness: 1 });
  const lump = new THREE.DodecahedronGeometry(0.008, 0);
  for (const [dx, dz] of [[-0.06, -0.17], [0.05, -0.2], [0.11, -0.16], [-0.12, -0.21]] as Array<[number, number]>) mesh(lump, char, G.x + dx, 0.005, G.z + dz, dx * 11, dz * 5);
  const crumb = new THREE.DodecahedronGeometry(0.006, 0);
  for (const [dx, dz] of [[-0.24, -0.18], [0.25, -0.2], [0.27, 0.12], [-0.05, -0.25], [0.1, 0.24]] as Array<[number, number]>) mesh(crumb, clayDark, G.x + dx, 0.004, G.z + dz, dx * 9, dz * 7);
  colliders.push(boxFromBounds([G.x - G.w / 2, 0, G.z - G.d / 2], [G.x + G.w / 2, G.h + 0.012, G.z + G.d / 2], { tag: 'grill', surface: 'concrete' }));

  // The dented spray can on its side (red body, a white band, a black cap and nozzle) with a damp ring of residue.
  const S = LAB.sprayCan;
  const can = new THREE.Group();
  can.position.set(S.x, 0.028, S.z);
  can.rotation.y = S.yaw;
  const red = kit.surface({ color: 0x9a2a22, roughness: 0.4, metalness: 0.4 });
  const white = kit.surface({ color: 0xd8d4c8, roughness: 0.5 });
  const black = kit.surface({ color: 0x1c1c1e, roughness: 0.6 });
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, z: number, sx = 1): void => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = z;
    m.scale.x = sx;
    m.castShadow = true;
    can.add(m);
    parts.push(m);
  };
  part(new THREE.CylinderGeometry(0.028, 0.028, 0.085, 16), red, -0.012, 0.92);
  part(new THREE.CylinderGeometry(0.0285, 0.0285, 0.03, 16), white, 0.045, 0.92);
  part(new THREE.CylinderGeometry(0.022, 0.028, 0.012, 16), red, 0.066);
  part(new THREE.CylinderGeometry(0.008, 0.01, 0.014, 10), black, 0.079);
  root.add(can);
  const damp = kit.track(new THREE.MeshStandardMaterial({ color: 0x2c3326, roughness: 0.35, transparent: true, opacity: 0.45, depthWrite: false }));
  const dampGeo = new THREE.CircleGeometry(0.07, 16);
  dampGeo.rotateX(-Math.PI / 2);
  const d = mesh(dampGeo, damp, S.x + Math.sin(S.yaw) * 0.1, 0.0012, S.z + Math.cos(S.yaw) * 0.1, 0, 0, 0, false);
  d.scale.set(1.3, 1, 0.8);
  d.castShadow = false;

  geos.push(...mergeStaticMeshes(root, parts, 'hazard_props').geos);
  const pad = LAB.heatPad;
  return {
    heatZones: [
      {
        id: 'grill_heat',
        min: [G.x - G.w / 2 - pad, 0, G.z - G.d / 2 - pad],
        max: [G.x + G.w / 2 + pad, LAB.heatTop, G.z + G.d / 2 + pad],
        cue: { min: [G.x - G.w / 2 + 0.03, G.h, G.z - G.d / 2 + 0.03], max: [G.x + G.w / 2 - 0.03, G.h + 0.02, G.z + G.d / 2 - 0.03] },
      },
    ],
    smokeVolumes: [{ id: 'grill_smoke', pos: [...LAB.smoke.pos], radii: [...LAB.smoke.radii] }],
    gasClouds: [{ id: 'lab_gas', pos: [...LAB.gas.pos], radius: LAB.gas.radius, life: Infinity, standing: true, source: 'region' }],
  };
}

export const stealthLabCat: RegionModule = {
  id: 'stealth_lab_cat',
  build: (ctx) => build(ctx, { cat: true }),
};
