import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Climbable } from '../../../systems/climb';
import type { BalanceLine } from '../../../systems/balance';
import type { SwingCord } from '../../../systems/swing';
import type { HookPoint, ZipLine } from '../../../systems/threadLine';
import type { SlidePath } from '../../../systems/slide';
import type { Launcher } from '../../../systems/launcher';
import { spoonLauncherAt, SPOON_LAUNCHER } from '../../prefabs/spoonLauncher';
import type { Practical } from '../../../render/materials';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionPhysicsApi } from '../../region';
import type { RegionVariant } from '../../../render/look';
import type { GustZone } from '../../../systems/gusts';
import { WindGeometry, WindSet } from '../../../render/wind';
import { addWindPiece } from '../../prefabs/windCloth';
import type { Interactable } from '../../../systems/interact';
import { SurfaceKit, tileForMaterial, tiledBox } from '../../prefabs/geom';
import { createRng, hashSeed, rngInt, rngRange } from '../../../core/rng';
import {
  BALANCE,
  BALANCE_LINES,
  balancePoints,
  balanceTop,
  BROOM,
  coursePoles,
  CHIMNEY,
  CLOSE_POSES,
  CORD,
  COUNTER,
  DROP_TOWER,
  GAP_SET,
  JUMP_WALL,
  LEDGES,
  LOOK_UP,
  PADS,
  POLE,
  ROOM,
  RUN_LANE,
  SINGLE_WALL,
  SLALOM,
  SLIDES,
  SPOON,
  slidePoints,
  SPAR,
  PROOF_ANCHORS,
  SNAG,
  SNAG_ANCHORS,
  STATIONS,
  STATION_GROUPS,
  STEP_BOXES,
  REAR_CRATE,
  TIGHT,
  THREAD,
  WET_LANE,
  STEAM_BOOTH,
  GNAW_STATION,
  GUST_STATION,
  gustWirePoints,
  SWIM_POOL,
  STEP_Z,
  WIRE_BELL,
  type Vec3,
} from './layout';
import { TrainingDummy } from '../../../systems/fight';
import type { Gnawable } from '../../../systems/gnaw';
import type { SmokeVolume } from '../../../systems/hazards';
import type { SteamEmitter } from '../../prefabs/steam';
import type { FlowZone } from '../../../systems/water';
import { MOVE } from '../../../actors/player/moveTuning';

/**
 * move_course (debug region, not story): the movement test hall of TECH.md "Movement feel". Every station is plain tile
 * and steel geometry in real meters with 0.1 m height marks, a named anchor `s_<id>` and two review cameras
 * (`<id>_side`, `<id>_three_quarter`). Layout and numbers are in ./layout.ts. Measured by the `move_feel` scenario
 * (harness/verify/scripts/move_feel.js) through `debug.input` and the read only probe `region('moveMetrics')`.
 * `region('courseInfo')` lists the stations.
 */

type Paint = 'dark' | 'red' | 'yellow' | 'white';

interface Bucket {
  mat: THREE.Material;
  cast: boolean;
  geos: THREE.BufferGeometry[];
}

class CourseBuilder {
  readonly root = new THREE.Group();
  readonly kit = new SurfaceKit();
  readonly colliders: ColliderDesc[] = [];
  readonly practicals: Practical[] = [];
  /** Geometries owned by the region (merged meshes, instanced units), disposed in `dispose`. */
  readonly owned: THREE.BufferGeometry[] = [];
  private readonly buckets = new Map<string, Bucket>();
  private readonly marks: Record<Paint, THREE.Matrix4[]> = { dark: [], red: [], yellow: [], white: [] };
  /** Box footprints (x0, z0, x1, z1, top) used to keep floor details off solid things. */
  readonly solids: Array<[number, number, number, number, number]> = [];

  private bucket(key: string, mat: THREE.Material, cast: boolean): Bucket {
    let b = this.buckets.get(key);
    if (!b) {
      b = { mat, cast, geos: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  /** Adds a world placed geometry to the merged mesh of `mat` (the builder disposes it after merging). */
  geo(g: THREE.BufferGeometry, mat: THREE.Material, cast = true): void {
    this.bucket(`${mat.uuid}|${cast ? 1 : 0}`, mat, cast).geos.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  }

  /** An axis aligned box: collider (unless `collide` is false) plus visual. */
  box(min: Vec3, max: Vec3, mat: THREE.Material, o: { surface?: Surface; tag?: string; collide?: boolean; cast?: boolean } = {}): void {
    if (o.collide !== false) {
      this.colliders.push(boxFromBounds(min, max, { ...(o.tag ? { tag: o.tag } : {}), surface: o.surface ?? 'metal' }));
      this.solids.push([min[0], min[2], max[0], max[2], max[1]]);
    }
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    this.geo(g, mat, o.cast !== false);
  }

  /** A box rotated about the x axis by `pitch` (a tilted gutter plate), centred at `c`, with local size `size`. */
  tiltedBox(c: Vec3, size: Vec3, pitch: number, mat: THREE.Material, o: { surface?: Surface; tag?: string; collide?: boolean } = {}): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    if (o.collide !== false) {
      this.colliders.push({ shape: 'box', pos: c, half: [size[0] / 2, size[1] / 2, size[2] / 2], rot: [q.x, q.y, q.z, q.w], surface: o.surface ?? 'metal', ...(o.tag ? { tag: o.tag } : {}) });
    }
    const g = tiledBox(size[0], size[1], size[2], tileForMaterial(mat));
    g.applyQuaternion(q);
    g.translate(...c);
    this.geo(g, mat);
  }

  /** A round bar from `a` to `b` (wire, rope, pipe, pole, broom handle, rail); `collide` adds a cylinder collider. */
  bar(a: Vec3, b: Vec3, r: number, mat: THREE.Material, o: { surface?: Surface; tag?: string; collide?: boolean; segments?: number; draw?: boolean } = {}): void {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const mid = va.clone().add(vb).multiplyScalar(0.5);
    if (o.collide !== false) {
      this.colliders.push({ shape: 'cylinder', pos: [mid.x, mid.y, mid.z], halfHeight: len / 2, radius: r, rot: [q.x, q.y, q.z, q.w], surface: o.surface ?? 'metal', ...(o.tag ? { tag: o.tag } : {}) });
    }
    if (o.draw === false) return;
    const g = new THREE.CylinderGeometry(r, r, len, o.segments ?? (r < 0.01 ? 6 : 14), 1);
    g.applyQuaternion(q);
    g.translate(mid.x, mid.y, mid.z);
    this.geo(g, mat);
  }

  /** A painted mark (no collider): a thin box centred at `c` with size `s`. */
  mark(c: Vec3, s: Vec3, paint: Paint): void {
    this.marks[paint].push(new THREE.Matrix4().compose(new THREE.Vector3(...c), new THREE.Quaternion(), new THREE.Vector3(...s)));
  }

  /**
   * 0.1 m height marks on a vertical face: a column of ticks at (x, z) on the face plane, sticking out along `normal`.
   * Every 0.1 m short, every 0.5 m longer, every 1 m long and red. Above 1.2 m only the 0.5 m marks.
   */
  heightMarks(x: number, z: number, normal: [number, number], h: number, o: { from?: number } = {}): void {
    const along: [number, number] = [-normal[1], normal[0]];
    const steps = Math.floor(h / 0.1 + 1e-6);
    for (let k = Math.max(1, Math.round((o.from ?? 0) / 0.1)); k <= steps; k++) {
      const y = k * 0.1;
      const big = k % 10 === 0;
      const half = k % 5 === 0;
      if (y > 1.2 + 1e-6 && !half) continue;
      const len = big ? 0.16 : half ? 0.1 : 0.05;
      const sx = Math.abs(along[0]) * len + Math.abs(normal[0]) * 0.004;
      const sz = Math.abs(along[1]) * len + Math.abs(normal[1]) * 0.004;
      this.mark([x + normal[0] * 0.002 + along[0] * len * 0.5, y, z + normal[1] * 0.002 + along[1] * len * 0.5], [sx, 0.008, sz], big ? 'red' : 'dark');
    }
  }

  /** A yellow edge band along the top front edge of a box face (station tops read from rat height). */
  topBand(min: Vec3, max: Vec3, face: '-z' | '+z' | '+x' | '-x'): void {
    const y = max[1] - 0.008;
    if (face === '-z') this.mark([(min[0] + max[0]) / 2, y, min[2] - 0.002], [max[0] - min[0], 0.016, 0.004], 'yellow');
    else if (face === '+z') this.mark([(min[0] + max[0]) / 2, y, max[2] + 0.002], [max[0] - min[0], 0.016, 0.004], 'yellow');
    else if (face === '+x') this.mark([max[0] + 0.002, y, (min[2] + max[2]) / 2], [0.004, 0.016, max[2] - min[2]], 'yellow');
    else this.mark([min[0] - 0.002, y, (min[2] + max[2]) / 2], [0.004, 0.016, max[2] - min[2]], 'yellow');
  }

  finish(paints: Record<Paint, THREE.Material>): void {
    for (const b of this.buckets.values()) {
      if (b.geos.length === 0) continue;
      const merged = b.geos.length === 1 ? (b.geos[0] as THREE.BufferGeometry) : mergeGeometries(b.geos, false);
      if (b.geos.length > 1) for (const g of b.geos) g.dispose();
      if (!merged) continue;
      this.owned.push(merged);
      const m = new THREE.Mesh(merged, b.mat);
      m.castShadow = b.cast;
      m.receiveShadow = true;
      this.root.add(m);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.owned.push(unit);
    for (const [paint, list] of Object.entries(this.marks) as Array<[Paint, THREE.Matrix4[]]>) {
      if (list.length === 0) continue;
      const im = new THREE.InstancedMesh(unit, paints[paint], list.length);
      list.forEach((mx, i) => im.setMatrixAt(i, mx));
      im.instanceMatrix.needsUpdate = true;
      im.receiveShadow = true;
      im.name = `marks_${paint}`;
      this.root.add(im);
    }
  }
}

/** Small loose things for the small-detail rule: instanced bottle caps, coins, screws, paper scraps and cigarette butts. */
function details(b: CourseBuilder, kit: SurfaceKit): void {
  const spots: Array<[number, number, number]> = [];
  // A seeded scatter over the whole hall floor (they have no colliders, so they never change a measurement)...
  const rng = createRng(hashSeed('move_course_details'));
  for (let i = 0; i < 260; i++) spots.push([rngRange(rng, ROOM.x0 + 0.2, ROOM.x1 - 0.2), rngRange(rng, ROOM.z0 + 0.2, ROOM.z1 - 0.2), rngInt(rng, 0, 996)]);
  // ...a row along both sides of the run lane, and a few around every station anchor.
  for (let z = -1.0; z < RUN_LANE.z1; z += 0.55) for (const sx of [-1, 1]) spots.push([RUN_LANE.x + sx * (RUN_LANE.halfWidth + 0.12 + rngRange(rng, 0, 0.25)), z + rngRange(rng, -0.2, 0.2), rngInt(rng, 0, 996)]);
  for (const st of STATIONS) {
    const [ax, , az] = st.anchor.pos;
    const f: [number, number] = [Math.sin(st.anchor.yaw), Math.cos(st.anchor.yaw)];
    const r: [number, number] = [-f[1], f[0]];
    const elevated = st.anchor.pos[1] > 0.05;
    const offs: Array<[number, number]> = elevated ? [[0.55, -0.3], [-0.6, -0.45], [0.75, 0.25]] : [[0.42, -0.25], [-0.5, -0.35], [0.62, 0.22], [-0.38, 0.3]];
    offs.forEach(([lr, fb], i) => {
      const x = ax + r[0] * lr + f[0] * fb;
      const z = az + r[1] * lr + f[1] * fb;
      spots.push([x, z, (i * 7 + Math.round(ax * 13 + az * 29)) % 997]);
    });
  }
  // Keep them off solids, off the run lane and inside the room.
  const free = spots.filter(([x, z]) => {
    if (Math.abs(x - RUN_LANE.x) < RUN_LANE.halfWidth + 0.08) return false;
    // Keep the landing pads and the drop tower's landing strip clean so landings read.
    if (x > PADS.deck.x0 - 0.05 && x < PADS.deck.x1 + 0.05 && z > PADS.z0 - 0.05 && z < PADS.z1 + 0.05) return false;
    if (x > DROP_TOWER.x1 && x < DROP_TOWER.x1 + 1.6 && z > -0.7 && z < 5.9) return false;
    // And the slalom strip (P2-107), so the weave reads on plain tile.
    if (x > SLALOM.start[0] - 0.3 && x < (SLALOM.posts[SLALOM.posts.length - 1] as number) + 2.5 && Math.abs(z - SLALOM.z) < 0.75) return false;
    // And the snag lane (P2-089): nothing but the three obstacles on the run line.
    if (x > (SNAG.items[0].x as number) - SNAG.runup - 0.3 && x < (SNAG.items[SNAG.items.length - 1]?.x ?? 0) + 1.2 && Math.abs(z - SNAG.z) < 0.3) return false;
    // P4-004: the wet lane, the steam booth's duckboard and the gnaw plank stay clean (the slip and the pages read).
    if (x > WET_LANE.x0 - 0.1 && x < WET_LANE.x1 + 0.1 && Math.abs(z - WET_LANE.z) < WET_LANE.halfWidth + 0.12) return false;
    if (x > STEAM_BOOTH.x0 - 0.1 && x < STEAM_BOOTH.x1 + 0.15 && z > STEAM_BOOTH.z0 - 0.15 && z < STEAM_BOOTH.z1 + 0.1) return false;
    if (x > GNAW_STATION.plank.x0 - 0.2 && x < GNAW_STATION.plank.x1 + 0.2 && z > GNAW_STATION.plank.z0 - 0.35 && z < GNAW_STATION.plank.z1 + 0.15) return false;
    // P4-012: the swim pool's floor (seen through the water and the glass) stays clean.
    if (x > SWIM_POOL.x0 - 0.15 && x < SWIM_POOL.step.x1 + 0.1 && z > SWIM_POOL.z0 - 0.2 && z < SWIM_POOL.z1 + 0.15) return false;
    if (x < ROOM.x0 + 0.1 || x > ROOM.x1 - 0.1 || z < ROOM.z0 + 0.1 || z > ROOM.z1 - 0.1) return false;
    return !b.solids.some(([x0, z0, x1, z1, top]) => top > 0.004 && x > x0 - 0.04 && x < x1 + 0.04 && z > z0 - 0.04 && z < z1 + 0.04);
  });
  const kinds: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; y: number; lie?: boolean }> = [
    { geo: new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), mat: kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 }), y: 0.004 },
    { geo: new THREE.CylinderGeometry(0.011, 0.011, 0.002, 14), mat: kit.surface({ color: 0xd0b04a, roughness: 0.35, metalness: 0.8 }), y: 0.001 },
    { geo: new THREE.BoxGeometry(0.07, 0.0015, 0.018), mat: kit.surface({ color: 0xe6dcc6, roughness: 0.95 }), y: 0.001 },
    { geo: new THREE.CylinderGeometry(0.003, 0.003, 0.028, 6), mat: kit.surface({ color: 0xe8e0d0, roughness: 0.9 }), y: 0.003, lie: true },
    { geo: new THREE.CylinderGeometry(0.0025, 0.0025, 0.02, 6), mat: kit.surface({ color: 0x3a3f46, roughness: 0.5, metalness: 0.7 }), y: 0.0025, lie: true },
  ];
  const per: Array<Array<[number, number, number]>> = kinds.map(() => []);
  free.forEach((s, i) => per[i % kinds.length]?.push(s));
  kinds.forEach((k, ki) => {
    b.owned.push(k.geo);
    const list = per[ki] ?? [];
    if (list.length === 0) return;
    const im = new THREE.InstancedMesh(k.geo, k.mat, list.length);
    list.forEach(([x, z, seed], i) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(k.lie ? Math.PI / 2 : 0, (seed % 360) * (Math.PI / 180), 0, 'YXZ'));
      im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, k.y, z), q, new THREE.Vector3(1, 1, 1)));
    });
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    im.receiveShadow = true;
    im.name = 'details';
    b.root.add(im);
  });
}

async function build(_ctx: BuildContext, variant?: RegionVariant): Promise<BuiltRegion> {
  const b = new CourseBuilder();
  b.root.name = 'move_course';
  const kit = b.kit;

  // ---- Materials: tile floor, painted concrete walls, brushed steel stations, a few wood, cloth and cardboard surfaces.
  const floor = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false });
  const wall = kit.surface({ color: 0x7d858f, roughness: 0.92 });
  const ceiling = kit.surface({ color: 0x2c3138, roughness: 0.95 });
  // Brushed steel only on round bars and boards; big station faces are painted sheet metal so the marks read from rat height.
  const steel = kit.surface({ texture: 'tex_steel_brushed', wet: false, metalness: 0.25, roughness: 0.55, tint: 0xdde1e6 });
  const plate = kit.surface({ color: 0xaab4be, roughness: 0.8, metalness: 0.08 });
  // P2-064: galvanised sheet for the gutter and the rail (the brushed steel texture read as wood grain down a slope).
  const galv = kit.surface({ color: 0xb4bbc2, roughness: 0.42, metalness: 0.55 });
  // Matte: the rig's follow lights sit a few cm from the rat, a glossy face beside it shows their hot spot.
  const painted = kit.surface({ color: 0x8c9a92, roughness: 0.92, metalness: 0 });
  const wood = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xd9b48a });
  const cardboard = kit.surface({ texture: 'tex_cardboard', wet: false });
  const cloth = kit.surface({ color: 0x9fb2c9, roughness: 1 });
  const towel = kit.surface({ color: 0xd9d3c6, roughness: 1, emissive: 0x2a2620, emissiveIntensity: 0.6 });
  const towelStripe = kit.surface({ color: 0xb8352c, roughness: 1 });
  const rope = kit.surface({ color: 0xc9a46a, roughness: 1 });
  const wire = kit.surface({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.8 });
  const iron = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  const bristle = kit.surface({ color: 0x9c7a3c, roughness: 1 });
  const lacquer = kit.surface({ texture: 'tex_red_lacquer', wet: false });
  const paints: Record<Paint, THREE.Material> = {
    dark: kit.surface({ color: 0x1d2126, roughness: 0.8 }),
    red: kit.surface({ color: 0xc8352b, roughness: 0.7 }),
    yellow: kit.surface({ color: 0xe0b23a, roughness: 0.7 }),
    white: kit.surface({ color: 0xe8e6df, roughness: 0.8 }),
  };
  const teal = kit.surface({ color: 0x0b2f2c, emissive: 0x2ee6d6, emissiveIntensity: 1.2, roughness: 0.5 });

  // ---- Room: tile floor, four walls, a ceiling (a tall test hall for the 6.5 m tower).
  const R = ROOM;
  b.box([R.x0, -0.3, R.z0], [R.x1, 0, R.z1], floor, { surface: 'tile', tag: 'floor', cast: false });
  // P4-004: the wet lane is its own floor collider (`wet: true`), its top half a millimetre over the hall's floor so the ground
  // ray finds it first; the hall's floor collider stays exactly as it was (every other station measures the same).
  b.colliders.push(boxFromBounds([WET_LANE.x0, -0.01, WET_LANE.z - WET_LANE.halfWidth], [WET_LANE.x1, WET_LANE.top, WET_LANE.z + WET_LANE.halfWidth], { surface: 'tile', tag: 'wet_lane', wet: true }));
  b.box([R.x0 - 0.2, 0, R.z0 - 0.2], [R.x1 + 0.2, R.wallHeight, R.z0], wall, { surface: 'concrete', tag: 'wall', cast: false });
  b.box([R.x0 - 0.2, 0, R.z1], [R.x1 + 0.2, R.wallHeight, R.z1 + 0.2], wall, { surface: 'concrete', tag: 'wall', cast: false });
  b.box([R.x0 - 0.2, 0, R.z0], [R.x0, R.wallHeight, R.z1], wall, { surface: 'concrete', tag: 'wall', cast: false });
  b.box([R.x1, 0, R.z0], [R.x1 + 0.2, R.wallHeight, R.z1], wall, { surface: 'concrete', tag: 'wall', cast: false });
  b.box([R.x0 - 0.2, R.wallHeight, R.z0 - 0.2], [R.x1 + 0.2, R.wallHeight + 0.1, R.z1 + 0.2], ceiling, { collide: false, cast: false });
  // A skirting band so the wall foot reads at rat height.
  for (const [min, max] of [
    [[R.x0, 0, R.z0], [R.x1, 0.12, R.z0 + 0.012]],
    [[R.x0, 0, R.z1 - 0.012], [R.x1, 0.12, R.z1]],
    [[R.x0, 0, R.z0], [R.x0 + 0.012, 0.12, R.z1]],
    [[R.x1 - 0.012, 0, R.z0], [R.x1, 0.12, R.z1]],
  ] as Array<[Vec3, Vec3]>) b.box(min, max, iron, { collide: false, cast: false });

  // ---- Run lane: two edge lines, a stripe across every metre of the 8 m marked part (yellow at 0 and 8), 0.1 m ticks
  // along the east edge, and matching metre marks on the west wall for side shots.
  const L = RUN_LANE;
  for (const sx of [-1, 1]) b.mark([L.x + sx * L.halfWidth, 0.001, (L.z0 + L.z1) / 2], [0.02, 0.002, L.z1 - L.z0], 'white');
  for (let m = L.marked[0]; m <= L.marked[1]; m++) {
    b.mark([L.x, 0.0012, m], [L.halfWidth * 2, 0.0024, m === L.marked[0] || m === L.marked[1] ? 0.04 : 0.02], m === L.marked[0] || m === L.marked[1] ? 'yellow' : 'dark');
    b.mark([R.x0 + 0.003, 0.3, m], [0.006, 0.36, 0.02], m % 4 === 0 ? 'red' : 'dark');
  }
  for (let k = 1; k < (L.marked[1] - L.marked[0]) * 10; k++) {
    if (k % 10 === 0) continue;
    b.mark([L.x + L.halfWidth - 0.04, 0.0012, L.marked[0] + k * 0.1], [k % 5 === 0 ? 0.1 : 0.05, 0.0024, 0.008], 'dark');
  }

  // ---- Jump wall: a steel plate with two columns of 0.1 m marks either side of where the rat stands.
  const J = JUMP_WALL;
  b.box([J.x0, 0, J.z0], [J.x1, J.h, J.z1], plate, { tag: 'jump_wall' });
  b.box([J.x0 - 0.05, 0, J.z0 - 0.05], [J.x0, J.h, J.z1 + 0.05], iron, { tag: 'jump_wall_frame' });
  b.box([J.x1, 0, J.z0 - 0.05], [J.x1 + 0.05, J.h, J.z1 + 0.05], iron, { tag: 'jump_wall_frame' });
  b.heightMarks(-5.42, J.z0, [0, -1], J.h);
  b.heightMarks(-4.98, J.z0, [0, -1], J.h);
  b.heightMarks(J.x0 + 0.03, J.z0, [0, -1], J.h);

  // ---- Step boxes (0.5, 0.72, 0.86, 0.9 m): steel with marks up the front and a yellow top band.
  for (const s of STEP_BOXES) {
    const min: Vec3 = [s.x - STEP_Z.half, 0, STEP_Z.z0];
    const max: Vec3 = [s.x + STEP_Z.half, s.h, STEP_Z.z1];
    b.box(min, max, plate, { tag: s.id });
    b.heightMarks(s.x - STEP_Z.half + 0.01, STEP_Z.z0, [0, -1], s.h);
    b.topBand(min, max, '-z');
  }

  // ---- Gap set: three deck lanes 0.3 m high, run up 3 m, gaps 1.0, 1.6, 2.2 m, landing decks 2.5 m; edge bands on both sides of each gap.
  const G = GAP_SET;
  for (const l of G.lanes) {
    const x0 = l.x - G.halfWidth;
    const x1 = l.x + G.halfWidth;
    b.box([x0, 0, G.runup[0]], [x1, G.deck, G.runup[1]], painted, { tag: l.id });
    const z0 = G.runup[1] + l.gap;
    b.box([x0, 0, z0], [x1, G.deck, z0 + G.landing], painted, { tag: l.id });
    b.mark([l.x, G.deck - 0.008, G.runup[1] + 0.002], [x1 - x0, 0.016, 0.004], 'yellow');
    b.mark([l.x, G.deck - 0.008, z0 - 0.002], [x1 - x0, 0.016, 0.004], 'yellow');
    b.mark([l.x, G.deck + 0.001, G.runup[1] - 0.03], [x1 - x0, 0.002, 0.04], 'yellow');
    // Half metre stripes on the pit floor so the gap length reads.
    for (let d = 0.5; d < l.gap - 0.01; d += 0.5) b.mark([l.x, 0.0012, G.runup[1] + d], [x1 - x0 - 0.1, 0.0024, 0.015], 'dark');
    b.heightMarks(x1 - 0.02, G.runup[1], [0, 1], G.deck);
  }

  // ---- Drop tower: steel pillars 0.2 to 6.5 m, marks up the east face, a yellow band at the walk off edge.
  const D = DROP_TOWER;
  for (const p of D.pillars) {
    const min: Vec3 = [D.x0, 0, p.z - D.half];
    const max: Vec3 = [D.x1, p.h, p.z + D.half];
    b.box(min, max, p.h > 1.5 ? painted : plate, { tag: p.id });
    b.heightMarks(D.x1, p.z - D.half + 0.01, [1, 0], p.h);
    b.topBand(min, max, '+x');
  }

  // ---- Ledges at 0.60, 0.64, 0.68 m (0.10, 0.14, 0.18 above the 0.5 m full jump).
  for (const l of LEDGES.blocks) {
    const min: Vec3 = [l.x - LEDGES.half, 0, LEDGES.z0];
    const max: Vec3 = [l.x + LEDGES.half, l.h, LEDGES.z1];
    b.box(min, max, painted, { tag: l.id });
    b.heightMarks(l.x - LEDGES.half + 0.01, LEDGES.z0, [0, -1], l.h);
    b.heightMarks(l.x + LEDGES.half - 0.17, LEDGES.z0, [0, -1], l.h);
    b.topBand(min, max, '-z');
  }

  // ---- Wall kick: chimney (two 1.2 m walls, 0.45 m between the inner faces) and a single 1.5 m wall.
  const C = CHIMNEY;
  b.box([C.inner[0] - C.thick, 0, C.z0], [C.inner[0], C.h, C.z1], plate, { tag: 'chimney' });
  b.box([C.inner[1], 0, C.z0], [C.inner[1] + C.thick, C.h, C.z1], plate, { tag: 'chimney' });
  b.heightMarks(C.inner[0], C.z0 + 0.02, [1, 0], C.h);
  b.heightMarks(C.inner[1], C.z1 - 0.02, [-1, 0], C.h);
  const S = SINGLE_WALL;
  b.box([S.x0, 0, S.z0], [S.x1, S.h, S.z1], plate, { tag: 'single_wall' });
  b.heightMarks((S.x0 + S.x1) / 2 - 0.08, S.z0, [0, -1], S.h);

  // ---- Balance lines (P2-061), each 4 m from a 0.25 m start platform to an end platform at its top: wire, slack rope,
  // chopstick bridge, pipe. `balanceLines` carries their centre lines; the rope's drawn tube sways with the line.
  const B = BALANCE;
  const P = B.platform;
  const platform = (x0: number, z: number, top: number, tag: string): void => {
    b.box([x0, 0, z - P / 2], [x0 + P, top, z + P / 2], painted, { tag });
    b.topBand([x0, 0, z - P / 2], [x0 + P, top, z + P / 2], '-z');
  };
  platform(B.startX - P, B.wire.z, B.wire.y, 'wire_start');
  platform(B.startX + B.wire.length, B.wire.z, B.wire.y, 'wire_end');
  {
    const [w0, w1] = balancePoints('wire') as [Vec3, Vec3];
    b.bar(w0, w1, B.wire.radius, wire, { tag: 'wire' });
  }
  b.heightMarks(B.startX - P + 0.01, B.wire.z - P / 2, [0, -1], B.wire.y);
  // P2-158: a brass bell beside the wire's far end, rung from the wire (interact while balancing).
  const WB = WIRE_BELL;
  const brass = kit.surface({ color: 0xc9a443, roughness: 0.35, metalness: 0.75 });
  b.bar([WB.x, B.wire.y, WB.z], [WB.x, B.wire.y + WB.post, WB.z], 0.0025, iron, { tag: 'wire_bell_post' });
  const bell = new THREE.Group();
  bell.name = 'wire_bell';
  bell.position.set(WB.x, B.wire.y + WB.post, WB.z);
  {
    // A cup open at the bottom (a lathe profile), a knob on top and a clapper bead under the rim.
    const prof = [
      [0.0, WB.r * 0.95],
      [WB.r * 0.45, WB.r * 0.9],
      [WB.r * 0.8, WB.r * 0.45],
      [WB.r * 0.95, -WB.r * 0.25],
      [WB.r * 1.15, -WB.r * 0.7],
      [WB.r * 1.05, -WB.r * 0.75],
    ].map(([x, y]) => new THREE.Vector2(x, (y as number) - WB.r * 0.95));
    const cup = new THREE.LatheGeometry(prof, 20);
    const knob = new THREE.SphereGeometry(WB.r * 0.3, 10, 8);
    const clapper = new THREE.SphereGeometry(WB.r * 0.28, 10, 8);
    b.owned.push(cup, knob, clapper);
    const cupMesh = new THREE.Mesh(cup, brass);
    cupMesh.material.side = THREE.DoubleSide;
    const knobMesh = new THREE.Mesh(knob, brass);
    knobMesh.position.y = WB.r * 0.15;
    const clapMesh = new THREE.Mesh(clapper, iron);
    clapMesh.position.y = -WB.r * 1.55;
    for (const m of [cupMesh, knobMesh, clapMesh]) {
      m.castShadow = true;
      bell.add(m);
    }
    // The bell hangs from the post's top (pivot at the knob).
    bell.position.y += WB.r * 1.9;
  }
  b.root.add(bell);
  let bellRings = 0;
  let bellRing = -1;
  let bellAsk = false;
  let api: RegionPhysicsApi | null = null;
  const interactables: Interactable[] = [
    {
      id: 'wire_bell',
      kind: 'generic',
      pos: [WB.x, B.wire.y + WB.post, WB.z],
      radius: WB.reach,
      prompt: 'Ring',
      use: () => {
        bellRings++;
        bellAsk = true;
        api?.bus.emit('sfx:play', { id: 'sfx_small_bell_ring', pos: [WB.x, B.wire.y + WB.post, WB.z] });
      },
    },
  ];
  const swingBell = (simTime: number): void => {
    if (bellAsk) {
      bellAsk = false;
      bellRing = simTime;
    }
    const t = bellRing < 0 ? Infinity : simTime - bellRing;
    bell.rotation.x = t < WB.swing ? 0.45 * Math.exp(-3 * t) * Math.sin(t * 22) : 0;
  };
  platform(B.startX - P, B.rope.z, B.rope.y, 'rope_start');
  platform(B.startX + B.rope.length, B.rope.z, B.rope.y, 'rope_end');
  const ropePts = balancePoints('rope');
  // The rope's colliders: four straight pieces along its parabola (they do not sway; the sway is 3 cm at most).
  for (let i = 0; i < 4; i++) b.bar(ropePts[i * 4] as Vec3, ropePts[i * 4 + 4] as Vec3, B.rope.radius, rope, { tag: 'rope', surface: 'cloth', draw: false });
  // Chopstick bridge: 0.4 m chopsticks end to end, alternately red lacquer and plain wood, each joint on a narrow rest.
  {
    const C = B.chopstick;
    const pts = balancePoints('chopstick');
    b.box([B.startX - P, 0, C.z - P / 2], [B.startX, C.y, C.z + P / 2], painted, { tag: 'chopstick_start' });
    b.box([B.startX + C.length, 0, C.z - P / 2], [B.startX + C.length + P, C.y, C.z + P / 2], painted, { tag: 'chopstick_end' });
    for (let i = 1; i < pts.length - 1; i++) {
      const x = (pts[i] as Vec3)[0];
      b.box([x - C.rest / 2, 0, C.z - C.rest / 2], [x + C.rest / 2, C.y, C.z + C.rest / 2], lacquer, { tag: 'chopstick_rest', surface: 'wood' });
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a0 = pts[i] as Vec3;
      const a1 = pts[i + 1] as Vec3;
      // A hair short at each end so the butted chopsticks read as separate pieces.
      b.bar([a0[0] + 0.003, a0[1], a0[2]], [a1[0] - 0.003, a1[1], a1[2]], C.radius, i % 2 === 0 ? wood : lacquer, { tag: 'chopstick', surface: 'wood' });
    }
  }
  // Pipe on brackets, from its start platform to its end platform.
  platform(B.startX - P, B.pipe.z, B.pipe.y + B.pipe.radius, 'pipe_start');
  platform(B.startX + B.pipe.length, B.pipe.z, B.pipe.y + B.pipe.radius, 'pipe_end');
  {
    const [p0, p1] = balancePoints('pipe') as [Vec3, Vec3];
    b.bar(p0, p1, B.pipe.radius, steel, { tag: 'pipe' });
  }
  for (const x of [B.startX + 0.7, B.startX + 2.0, B.startX + 3.3]) b.box([x - 0.02, 0, B.pipe.z - 0.02], [x + 0.02, B.pipe.y - B.pipe.radius, B.pipe.z + 0.02], iron, { tag: 'pipe_bracket' });
  const balanceLines: BalanceLine[] = [
    { id: 'wire', points: balancePoints('wire'), radius: B.wire.radius, surface: 'metal' },
    { id: 'rope', points: ropePts, radius: B.rope.radius, surface: 'cloth', slack: B.rope.slack, sway: { amp: 0, phase: 0 } },
    { id: 'chopstick', points: balancePoints('chopstick'), radius: B.chopstick.radius, surface: 'wood' },
    { id: 'pipe', points: balancePoints('pipe'), radius: B.pipe.radius, surface: 'metal' },
  ];
  const ropeLine = balanceLines[1] as BalanceLine;
  // The drawn rope: a tube along the parabola whose vertices follow the line's sway (`update`).
  const ropeTube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ropePts.map((q) => new THREE.Vector3(...q))), 96, B.rope.radius, 6, false);
  b.owned.push(ropeTube);
  const ropeRest = Float32Array.from((ropeTube.getAttribute('position') as THREE.BufferAttribute).array as ArrayLike<number>);
  const ropeMesh = new THREE.Mesh(ropeTube, rope);
  ropeMesh.castShadow = true;
  ropeMesh.receiveShadow = true;
  ropeMesh.name = 'balance_rope';
  b.root.add(ropeMesh);
  let ropeDrawn = 0;
  const drawRope = (): void => {
    const off = ropeLine.sway ? ropeLine.sway.amp * Math.sin(ropeLine.sway.phase) : 0;
    if (Math.abs(off - ropeDrawn) < 1e-5) return;
    ropeDrawn = off;
    const pos = ropeTube.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const x0 = (ropePts[0] as Vec3)[0];
    const span = (ropePts[ropePts.length - 1] as Vec3)[0] - x0;
    for (let i = 0; i < pos.count; i++) {
      const u = Math.max(0, Math.min(1, ((ropeRest[i * 3] as number) - x0) / span));
      // Left of the rope's +x tangent is -z: the same sideways offset the player stands on (`swayOffset`).
      arr[i * 3 + 2] = (ropeRest[i * 3 + 2] as number) - off * Math.sin(Math.PI * u);
    }
    pos.needsUpdate = true;
  };

  // ---- Slalom (P2-107): four steel posts with a yellow band and a dark foot ring, a dashed dark line on the floor along
  // the post line so the weave reads against it from above.
  for (const [i, x] of SLALOM.posts.entries()) {
    b.bar([x, 0, SLALOM.z], [x, SLALOM.h, SLALOM.z], SLALOM.r, steel, { tag: `slalom_post_${i + 1}` });
    b.bar([x, SLALOM.h - 0.05, SLALOM.z], [x, SLALOM.h - 0.02, SLALOM.z], SLALOM.r + 0.0015, paints.yellow, { collide: false });
    b.bar([x, 0, SLALOM.z], [x, 0.006, SLALOM.z], 0.035, iron, { collide: false });
  }
  for (let x = SLALOM.start[0] + 0.4; x < (SLALOM.posts[SLALOM.posts.length - 1] as number) + 1.6; x += 0.3) b.mark([x, 0.0012, SLALOM.z], [0.15, 0.0024, 0.012], 'dark');

  // ---- Snag lane (P2-089): a round steel post, a square steel shelf leg and a wooden table leg, each with a yellow band,
  // and a dashed dark line on the run line.
  for (const it of SNAG.items) {
    const tag = it.id;
    if (it.shape === 'round') {
      b.bar([it.x, 0, SNAG.z], [it.x, it.h, SNAG.z], it.half, steel, { tag });
      b.bar([it.x, it.h - 0.05, SNAG.z], [it.x, it.h - 0.02, SNAG.z], it.half + 0.0015, paints.yellow, { collide: false });
    } else {
      const mat = it.id === 'snag_table' ? wood : steel;
      b.box([it.x - it.half, 0, SNAG.z - it.half], [it.x + it.half, it.h, SNAG.z + it.half], mat, { tag });
      b.box([it.x - it.half - 0.0015, it.h - 0.05, SNAG.z - it.half - 0.0015], [it.x + it.half + 0.0015, it.h - 0.02, SNAG.z + it.half + 0.0015], paints.yellow, { collide: false });
    }
  }
  for (let x = (SNAG.items[0].x as number) - SNAG.runup; x < (SNAG.items[SNAG.items.length - 1]?.x ?? 0) + 0.9; x += 0.3) b.mark([x, 0.0012, SNAG.z], [0.15, 0.0024, 0.012], 'dark');

  // ---- Pole (1.2 m steel) on a base plate, and a broom leaning on a cabinet.
  b.bar([POLE.x, 0, POLE.z], [POLE.x, POLE.h, POLE.z], POLE.radius, steel, { tag: 'pole' });
  b.box([POLE.x - 0.07, 0, POLE.z - 0.07], [POLE.x + 0.07, 0.008, POLE.z + 0.07], iron, { tag: 'pole_base' });
  const Bm = BROOM;
  b.box([Bm.cabinet.x0, 0, Bm.cabinet.z0], [Bm.cabinet.x1, Bm.cabinet.h, Bm.cabinet.z1], wood, { tag: 'cabinet', surface: 'wood' });
  b.heightMarks(Bm.cabinet.x0 + 0.02, Bm.cabinet.z0, [0, -1], Bm.cabinet.h);
  b.bar(Bm.foot, Bm.top, Bm.radius, wood, { tag: 'broom', surface: 'wood' });
  b.box([Bm.foot[0] - 0.12, 0, Bm.foot[2] - 0.035], [Bm.foot[0] + 0.12, 0.07, Bm.foot[2] + 0.035], bristle, { tag: 'broom_head', surface: 'cloth' });

  // ---- Landing pads below a 0.51 m deck: tile, metal, wood, cloth, cardboard (1 cm thick).
  const Pd = PADS;
  b.box([Pd.deck.x0, 0, Pd.deck.z0], [Pd.deck.x1, Pd.deck.h, Pd.deck.z1], plate, { tag: 'pad_deck' });
  b.topBand([Pd.deck.x0, 0, Pd.deck.z0], [Pd.deck.x1, Pd.deck.h, Pd.deck.z1 + 0.0], '-z');
  b.heightMarks(Pd.deck.x1 - 0.01, Pd.deck.z1, [0, 1], Pd.deck.h);
  const padMat: Record<string, THREE.Material> = { tile: floor, metal: steel, wood, cloth, cardboard };
  for (const p of Pd.list) {
    b.box([p.x - Pd.half, 0, Pd.z0], [p.x + Pd.half, Pd.h, Pd.z1], padMat[p.surface] ?? floor, { tag: p.id, surface: p.surface as Surface });
    b.mark([p.x, Pd.deck.h - 0.008, Pd.deck.z1 + 0.002], [0.4, 0.016, 0.004], p.surface === 'metal' ? 'red' : 'white');
  }

  // ---- Gutter and rail slides (25 degrees, 2 m) from 0.85 m start blocks.
  const Sl = SLIDES;
  const dirZ = Math.cos(Sl.angle);
  const dirY = -Math.sin(Sl.angle);
  const nY = Math.cos(Sl.angle);
  const nZ = Math.sin(Sl.angle);
  for (const [x, tag] of [[Sl.gutter.x, 'gutter_block'], [Sl.rail.x, 'rail_block']] as Array<[number, string]>) {
    b.box([x - Sl.block / 2, 0, Sl.z0 - Sl.block], [x + Sl.block / 2, Sl.top, Sl.z0], painted, { tag });
    b.heightMarks(x - Sl.block / 2, Sl.z0 - 0.02, [-1, 0], Sl.top);
    b.topBand([x - Sl.block / 2, 0, Sl.z0 - Sl.block], [x + Sl.block / 2, Sl.top, Sl.z0], '-x');
  }
  {
    const mid: Vec3 = [Sl.gutter.x, Sl.top + (dirY * Sl.length) / 2, Sl.z0 + (dirZ * Sl.length) / 2];
    const plate = 0.01;
    const w = Sl.gutter.inner;
    b.tiltedBox([mid[0], mid[1] - nY * plate * 0.5, mid[2] - nZ * plate * 0.5], [w + 2 * Sl.gutter.wall * 0.25, plate, Sl.length], Sl.angle, galv, { tag: 'gutter' });
    for (const s of [-1, 1]) {
      const h = Sl.gutter.wall;
      b.tiltedBox([mid[0] + s * (w / 2 + 0.003), mid[1] + nY * h * 0.5, mid[2] + nZ * h * 0.5], [0.006, h, Sl.length], Sl.angle, galv, { tag: 'gutter' });
    }
    const top: Vec3 = [Sl.rail.x, Sl.top - Sl.rail.radius, Sl.z0];
    const bot: Vec3 = [Sl.rail.x, Sl.top - Sl.rail.radius + dirY * Sl.length, Sl.z0 + dirZ * Sl.length];
    b.bar(top, bot, Sl.rail.radius, galv, { tag: 'rail' });
  }
  // P2-064: the lines the feet ride down them (the gutter's channel floor along its middle, the rail's top).
  const slides: SlidePath[] = [
    { id: 'gutter', points: slidePoints(Sl.gutter.x), width: Sl.gutter.inner, surface: 'metal', kind: 'gutter' },
    { id: 'rail', points: slidePoints(Sl.rail.x), width: 0, surface: 'metal', kind: 'rail' },
  ];

  // ---- Counter (0.9 m) with a towel down its front (a real climbable), and a spoon launcher beside it.
  const Co = COUNTER;
  b.box([Co.x0, 0, Co.z0], [Co.x1, Co.h - 0.03, Co.z1], painted, { tag: 'counter', surface: 'wood' });
  b.box([Co.x0 - 0.02, Co.h - 0.03, Co.z0 - 0.02], [Co.x1 + 0.02, Co.h, Co.z1], wood, { tag: 'counter_top', surface: 'wood' });
  b.heightMarks(Co.x1 - 0.18, Co.z0, [0, -1], Co.h - 0.04);
  b.box([Co.towel.x - Co.towel.half, 0.02, Co.z0 - 0.026], [Co.towel.x + Co.towel.half, Co.h, Co.z0 - 0.02], towel, { collide: false });
  b.box([Co.towel.x - Co.towel.half, Co.h, Co.z0 - 0.026], [Co.towel.x + Co.towel.half, Co.h + 0.006, Co.z0 + 0.09], towel, { collide: false });
  for (const y of [0.18, 0.22, 0.7]) b.box([Co.towel.x - Co.towel.half, y, Co.z0 - 0.028], [Co.towel.x + Co.towel.half, y + 0.018, Co.z0 - 0.026], towelStripe, { collide: false });
  const climbables: Climbable[] = [{ id: 'towel', kind: 'cloth', base: [Co.towel.x, 0, Co.z0 - 0.026], normal: [0, -1], halfWidth: Co.towel.half, height: Co.h }];
  // P2-064: the spoon launcher on the edge of its block, pointing at the counter. The runtime draws it (`LauncherView`) and
  // flips it when it fires; the region adds its colliders and the launcher.
  const spoon = spoonLauncherAt('spoon', [SPOON.x, 0, SPOON.hingeZ], 0);
  b.colliders.push(...spoon.colliders);
  const launchers: Launcher[] = [spoon.launcher];

  // ---- Cord swing: two 0.6 m decks 1.8 m apart, a beam at 1.5 m on two posts, a 0.6 m cord with a knot.
  const Cd = CORD;
  b.box([Cd.deckA.x0, 0, Cd.z0], [Cd.deckA.x1, Cd.deck, Cd.z1], painted, { tag: 'cord_deck_a' });
  b.box([Cd.deckB.x0, 0, Cd.z0], [Cd.deckB.x1, Cd.deck, Cd.z1], painted, { tag: 'cord_deck_b' });
  b.topBand([Cd.deckA.x0, 0, Cd.z0], [Cd.deckA.x1, Cd.deck, Cd.z1], '+x');
  b.topBand([Cd.deckB.x0, 0, Cd.z0], [Cd.deckB.x1, Cd.deck, Cd.z1], '-x');
  b.heightMarks(Cd.deckA.x1, Cd.z0 + 0.02, [1, 0], Cd.deck);
  const [px, py, pz] = Cd.pivot;
  // P2-063: a gallows: one post on the south side and the beam out over the pivot, so a side view from the north sees
  // the whole swing (two posts in line with the pivot hid it).
  b.box([px - 0.02, py, Cd.z0 - 0.1], [px + 0.02, py + 0.04, pz + 0.1], iron, { tag: 'cord_beam' });
  b.box([px - 0.02, 0, Cd.z0 - 0.1], [px + 0.02, py, Cd.z0 - 0.06], iron, { tag: 'cord_post' });
  // The cord itself is `swingCords` (P2-063): the runtime draws it (bending round the rat that holds it).
  const swingCords: SwingCord[] = [{ id: 'course_cord', pivot: [px, py, pz], length: Cd.length, surface: 'cloth', radius: 0.003, color: 0xc9a46a }];
  for (let d = 0.5; d < Cd.deckB.x0 - Cd.deckA.x1 - 0.01; d += 0.5) b.mark([Cd.deckA.x1 + d, 0.0012, (Cd.z0 + Cd.z1) / 2], [0.015, 0.0024, Cd.z1 - Cd.z0 - 0.1], 'dark');

  // ---- Thread-Line (P3-017): two 0.6 m decks over a 2.5 m gap under a beam with two hooks, and a 4 m zip line from a
  // 1.2 m platform. The hooks and the line are `hooks` and `zipLines`: the runtime draws them (screw eyes with red tags).
  const Th = THREAD;
  b.box([Th.x - Th.half, 0, Th.deckA.z0], [Th.x + Th.half, Th.deck, Th.deckA.z1], painted, { tag: 'hook_deck_a' });
  b.box([Th.x - Th.half, 0, Th.deckB.z0], [Th.x + Th.half, Th.deck, Th.deckB.z1], painted, { tag: 'hook_deck_b' });
  b.topBand([Th.x - Th.half, 0, Th.deckA.z0], [Th.x + Th.half, Th.deck, Th.deckA.z1], '+z');
  b.topBand([Th.x - Th.half, 0, Th.deckB.z0], [Th.x + Th.half, Th.deck, Th.deckB.z1], '-z');
  b.heightMarks(Th.x - Th.half + 0.02, Th.deckA.z1, [0, 1], Th.deck);
  b.heightMarks(Th.x - Th.half, Th.deckB.z0 + 0.3, [-1, 0], Th.deck);
  {
    const Bm = Th.beam;
    b.box([Th.x - 0.02, Bm.y, Bm.z0 - 0.02], [Th.x + 0.02, Bm.y + 0.04, Bm.z1 + 0.02], iron, { tag: 'hook_beam' });
    for (const z of [Bm.z0, Bm.z1]) {
      b.box([Bm.postX - 0.02, 0, z - 0.02], [Bm.postX + 0.02, Bm.y + 0.04, z + 0.02], iron, { tag: 'hook_post' });
      b.box([Th.x + 0.02, Bm.y, z - 0.02], [Bm.postX - 0.02, Bm.y + 0.04, z + 0.02], iron, { tag: 'hook_arm' });
    }
    for (let d = 0.5; d < Th.deckB.z0 - Th.deckA.z1 - 0.01; d += 0.5) b.mark([Th.x, 0.0012, Th.deckA.z1 + d], [Th.half * 2 - 0.1, 0.0024, 0.015], 'dark');
  }
  const hooks: HookPoint[] = Th.hooks.map((h) => ({ id: h.id, point: [Th.x, Th.hookY, h.z] as Vec3, facing: [0, 0] as [number, number] }));
  const Zp = Th.zip;
  {
    const P = Zp.platform;
    b.box([P.x0, 0, P.z0], [P.x1, P.h, P.z1], painted, { tag: 'zip_platform' });
    b.heightMarks(P.x0, P.z1 - 0.08, [-1, 0], P.h);
    b.topBand([P.x0, 0, P.z0], [P.x1, P.h, P.z1], '-x');
    // The high post stands on the platform's south edge (the line leaves its north face); the low end hooks onto an arm
    // out from a post east of the line, so the rat dropping off the end flies under it.
    b.box([Zp.x - 0.02, P.h, Zp.from[2] - 0.04], [Zp.x + 0.02, Zp.from[1] + 0.05, Zp.from[2]], iron, { tag: 'zip_post_high' });
    b.box([Zp.lowPostX - 0.02, 0, Zp.to[2] - 0.02], [Zp.lowPostX + 0.02, Zp.to[1] + 0.03, Zp.to[2] + 0.02], iron, { tag: 'zip_post_low' });
    b.box([Zp.x - 0.012, Zp.to[1] - 0.012, Zp.to[2] - 0.015], [Zp.lowPostX - 0.02, Zp.to[1] + 0.018, Zp.to[2] + 0.015], iron, { tag: 'zip_arm' });
  }
  const zipLines: ZipLine[] = [{ id: 'course_zip', points: [[...Zp.from], [...Zp.to]], radius: Zp.radius, surface: 'metal', color: 0x9aa1a8 }];

  // ---- Guard look up: a steel shelf with boards at 0.7, 1.4 and 2.1 m, the cook's spot 1.0 m in front (a teal ring).
  const Lu = LOOK_UP;
  for (const [x, z] of [[Lu.x0, Lu.z0], [Lu.x1 - 0.03, Lu.z0], [Lu.x0, Lu.z1 - 0.03], [Lu.x1 - 0.03, Lu.z1 - 0.03]] as Array<[number, number]>) {
    b.box([x, 0, z], [x + 0.03, (Lu.boards[2] as number) + 0.02, z + 0.03], iron, { tag: 'shelf_post' });
  }
  for (const y of Lu.boards) b.box([Lu.x0, y - 0.02, Lu.z0], [Lu.x1, y, Lu.z1], steel, { tag: 'shelf_board' });
  // A painted ruler board beside the shelf carries its height marks.
  b.box([Lu.x0 - 0.2, 0, Lu.z0], [Lu.x0 - 0.02, (Lu.boards[2] as number) + 0.05, Lu.z0 + 0.012], painted, { tag: 'shelf_ruler' });
  b.heightMarks(Lu.x0 - 0.19, Lu.z0, [0, -1], Lu.boards[2] as number);
  {
    const ring = new THREE.RingGeometry(0.16, 0.2, 32);
    ring.rotateX(-Math.PI / 2);
    ring.translate(Lu.cook[0], 0.0015, Lu.cook[2]);
    b.geo(ring, teal, false);
  }

  // ---- Sparring corner (P3-013): a stuffed burlap sack on a wooden cap, tied at the neck with twine and a red rag tag, a
  // fight target (`fightTargets`) with a cloth collider. Its own group (not merged): it wobbles about its base when hit.
  const dummy = new TrainingDummy({ id: 'spar_dummy', pos: [SPAR.x, 0, SPAR.dummy.z], radius: SPAR.dummy.radius, height: SPAR.dummy.height });
  const dummyRoot = new THREE.Group();
  dummyRoot.name = 'spar_dummy';
  dummyRoot.position.set(SPAR.x, 0, SPAR.dummy.z);
  {
    const Dm = SPAR.dummy;
    const burlap = kit.surface({ texture: 'tex_burlap_climb', wet: false, tint: 0xe2cfa6 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material): void => {
      b.owned.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      dummyRoot.add(mesh);
    };
    const cap = new THREE.CylinderGeometry(Dm.radius + 0.006, Dm.radius + 0.008, 0.008, 24);
    cap.translate(0, 0.004, 0);
    add(cap, wood);
    // The sack: a lathe profile, fat at the belly, pinched at the tie, the gathered top flaring out above it.
    const prof = [[0.001, 0.008], [0.036, 0.009], [0.043, 0.022], [Dm.radius, 0.042], [0.042, 0.066], [0.031, 0.082], [0.017, 0.09], [0.015, 0.095], [0.021, 0.103], [0.026, 0.11], [0.02, 0.112], [0.001, 0.106]].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(prof, 22), burlap);
    const tie = new THREE.TorusGeometry(0.0172, 0.0028, 6, 20);
    tie.rotateX(Math.PI / 2);
    tie.translate(0, 0.0905, 0);
    add(tie, rope);
    // The twine's loose ends and a red rag tied on, hanging down the front (toward the rat's start).
    const end = new THREE.CylinderGeometry(0.0016, 0.0016, 0.022, 5);
    end.rotateX(0.5);
    end.translate(0.004, 0.081, -0.022);
    add(end, rope);
    const rag = new THREE.BoxGeometry(0.014, 0.026, 0.002);
    rag.rotateX(0.12);
    rag.translate(-0.008, 0.074, -0.0335);
    add(rag, towelStripe);
    b.root.add(dummyRoot);
    b.colliders.push({ shape: 'cylinder', pos: [SPAR.x, Dm.height / 2, SPAR.dummy.z], halfHeight: Dm.height / 2, radius: Dm.radius, surface: 'cloth', tag: 'spar_dummy' });
    b.solids.push([SPAR.x - 0.06, SPAR.dummy.z - 0.06, SPAR.x + 0.06, SPAR.dummy.z + 0.06, Dm.height]);
    // A painted ring round the sack and a stripe on the floor from each start toward it.
    const ring = new THREE.RingGeometry(0.075, 0.085, 32);
    ring.rotateX(-Math.PI / 2);
    ring.translate(SPAR.x, 0.0012, SPAR.dummy.z);
    b.geo(ring, paints.yellow, false);
  }
  let dummyT: number | null = null;
  const dummyAxis = new THREE.Vector3();
  const stepDummy = (simTime: number): void => {
    const dt = dummyT === null ? 0 : Math.min(0.1, Math.max(0, simTime - dummyT));
    dummyT = simTime;
    dummy.step(dt);
    const w = dummy.tilt();
    dummyAxis.set(w.dir[1], 0, -w.dir[0]);
    if (dummyAxis.lengthSq() < 1e-9) dummyAxis.set(1, 0, 0);
    dummyRoot.quaternion.setFromAxisAngle(dummyAxis.normalize(), w.angle);
  };

  // ---- Start marks: a yellow bar at every station anchor (on its floor or platform).
  for (const st of STATIONS) {
    const [x, y, z] = st.anchor.pos;
    const f: [number, number] = [Math.sin(st.anchor.yaw), Math.cos(st.anchor.yaw)];
    b.mark([x - f[0] * 0.12, y + 0.0012, z - f[1] * 0.12], [Math.abs(f[1]) * 0.12 + Math.abs(f[0]) * 0.012, 0.0024, Math.abs(f[0]) * 0.12 + Math.abs(f[1]) * 0.012], 'yellow');
  }

  details(b, kit);

  // ---- Lights: ten warm pendant lamps hanging from the ceiling, one per station cluster.
  const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: 0xffb061, emissiveIntensity: 3 }));
  // Each lamp hangs on the camera side of the faces it lights (the measuring faces of the south row face south, the drop
  // tower faces east, the pads face north), so the marks read in the side and three quarter poses.
  const lamps: Array<{ pos: Vec3; color?: number; intensity?: number }> = [
    { pos: [-6.4, 2.4, -0.3] },
    { pos: [-6.6, 2.4, 7.0] },
    { pos: [-1.6, 2.4, -0.3] },
    { pos: [3.2, 2.4, 2.2] },
    { pos: [7.0, 2.4, 3.0] },
    { pos: [-1.6, 2.4, 3.2] },
    { pos: [-0.4, 2.4, 10.6] },
    { pos: [4.4, 2.4, 10.6] },
    // The open follow floor at the south end (P2-059).
    { pos: [-3.2, 2.4, -4.6] },
    { pos: [3.4, 2.4, -4.6] },
    // P2-065: the look up station's rat stands in full light on the 2.1 m shelf (TECH.md "Look up check").
    { pos: [LOOK_UP.rat[0], 2.75, LOOK_UP.rat[2] - 0.45] },
    // P3-017: the zip line's slide (the deck lamp at x 7.0 lights the hook station).
    { pos: [7.7, 2.4, 7.6] },
  ];
  for (const lp of lamps) {
    const [x, y, z] = lp.pos;
    b.bar([x, y + 0.08, z], [x, ROOM.wallHeight, z], 0.004, iron, { collide: false });
    const shade = new THREE.ConeGeometry(0.16, 0.12, 16, 1, true);
    shade.translate(x, y + 0.04, z);
    b.geo(shade, iron);
    const bulb = new THREE.SphereGeometry(0.035, 10, 8);
    bulb.translate(x, y - 0.01, z);
    const mat = bulbMat;
    b.geo(bulb, mat, false);
    const intensity = lp.intensity ?? 9;
    const light = new THREE.PointLight(lp.color ?? 0xffc27a, intensity, 9, 1.5);
    light.position.set(x, y - 0.06, z);
    light.name = `lamp_${x}_${z}`;
    b.root.add(light);
    b.practicals.push({ light, lightBase: intensity, material: mat, emissiveBase: 3, minOn: 0.9 });
  }
  // ---- Tight spaces (P2-071): a half buried drain pipe and a low board with a 12 cm crawl gap under it.
  {
    const P = TIGHT.pipe;
    const len = P.x1 - P.x0;
    const rust = kit.surface({ texture: 'tex_metal_rust', wet: false, tint: 0xd8c8b4 });
    rust.side = THREE.DoubleSide;
    const tile = tileForMaterial(rust);
    const tube = new THREE.CylinderGeometry(P.r, P.r, len, 28, 1, true);
    const uv = tube.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 2 * Math.PI * P.r) / tile, (uv.getY(i) * len) / tile);
    tube.rotateZ(Math.PI / 2);
    tube.translate((P.x0 + P.x1) / 2, P.cy, P.z);
    b.geo(tube, rust);
    // Lips at both mouths so the pipe has a wall thickness, and a dark silt floor inside.
    for (const x of [P.x0, P.x1]) {
      const lip = new THREE.RingGeometry(P.r, P.r + 0.012, 28);
      lip.rotateY(Math.PI / 2);
      lip.translate(x, P.cy, P.z);
      b.geo(lip, rust);
    }
    const silt = kit.surface({ color: 0x3a3428, roughness: 0.95 });
    b.box([P.x0, 0, P.z - 0.06], [P.x1, 0.002, P.z + 0.06], silt, { collide: false, cast: false });
    // Colliders: thin plates tangent to the circle, over the part above the floor.
    const n = 14;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const cy = P.cy + Math.cos(a) * (P.r + P.wall / 2);
      const cz = P.z + Math.sin(a) * (P.r + P.wall / 2);
      if (cy + P.r * 0.25 < 0) continue;
      const chord = 2 * (P.r + P.wall) * Math.tan(Math.PI / n) + 0.004;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
      b.colliders.push({ shape: 'box', pos: [(P.x0 + P.x1) / 2, cy, cz], half: [len / 2, P.wall / 2, chord / 2], rot: [q.x, q.y, q.z, q.w], surface: 'metal', tag: 'tight_pipe' });
    }
    const G = TIGHT.gap;
    b.box([G.x0, G.under, G.z0], [G.x1, G.under + G.board, G.z1], wood, { surface: 'wood', tag: 'tight_gap_board' });
    for (const x of [G.x0 + 0.02, G.x1 - 0.04]) for (const z of [G.z0 + 0.02, G.z1 - 0.04]) b.box([x, 0, z], [x + 0.02, G.under, z + 0.02], wood, { surface: 'wood', tag: 'tight_gap_leg' });
  }

  // ---- Rear up (P2-056): a 0.12 m cardboard crate in front of the rat and a painted mark on the floor behind it.
  {
    const R2 = REAR_CRATE;
    b.box([R2.x - R2.crate.half, 0, R2.crate.z0], [R2.x + R2.crate.half, R2.crate.h, R2.crate.z1], cardboard, { surface: 'cardboard', tag: 'rear_crate' });
    b.box([R2.x - R2.mark.half, 0, R2.mark.z0], [R2.x + R2.mark.half, 0.003, R2.mark.z1], paints.yellow, { collide: false, cast: false });
    b.box([R2.x - R2.mark.half * 0.5, 0.003, R2.mark.z0 + (R2.mark.z1 - R2.mark.z0) * 0.25], [R2.x + R2.mark.half * 0.5, 0.004, R2.mark.z1 - (R2.mark.z1 - R2.mark.z0) * 0.25], paints.red, { collide: false, cast: false });
  }

  // ---- P4-004 Chapter 3 stations: the wet tile lane, the steam booth, the slow gnaw pages.
  const ch3 = chapter3Stations(b, kit, { wood, iron, paints });
  // ---- P4-005 the gust station: a deck, a 3 m wire over a gap, a far deck, one gust zone, a laundry line that snaps.
  const gust = gustStation(b, kit, { painted, wire, iron, rope }, variant?.weather ?? 'clear');
  balanceLines.push(gust.line);
  // ---- P4-012 the swim pool: 0.3 m of water, a 0.12 m glass edge, 0.2 m walls, a current along the north wall.
  const swim = swimPool(b, kit, { iron, paints });

  (iron as THREE.MeshStandardMaterial).side = THREE.DoubleSide;

  b.finish(paints);

  // ---- Anchors and poses.
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: new THREE.Vector3(...STATIONS[0]!.anchor.pos), yaw: STATIONS[0]!.anchor.yaw },
    cook_spot: { pos: new THREE.Vector3(...LOOK_UP.cook), yaw: 0 },
    // P4-005: on the gust wire 0.3 m out from the deck, facing east along it (a respawn within 2 cm starts on the line).
    s_gust_wire: { pos: new THREE.Vector3(GUST_STATION.wire.x0 + GUST_STATION.wireStart, GUST_STATION.h + 2 * GUST_STATION.wire.radius, GUST_STATION.z), yaw: Math.PI / 2 },
    // P4-012: floating on the swim pool's lane facing west (a respawn in water this deep starts swimming), and in the current.
    s_swim_pool: { pos: new THREE.Vector3(SWIM_POOL.start, SWIM_POOL.surface - MOVE.swim.float, SWIM_POOL.lane), yaw: -Math.PI / 2 },
    s_swim_current: { pos: new THREE.Vector3(SWIM_POOL.currentStart[0], SWIM_POOL.surface - MOVE.swim.float, SWIM_POOL.currentStart[1]), yaw: Math.PI },
    // P4-004: the steam booth's guard (spawned by steam_lab only), facing west into the booth.
    steam_guard: { pos: new THREE.Vector3(...STEAM_BOOTH.guard), yaw: -Math.PI / 2 },
    tight_pipe: { pos: new THREE.Vector3(TIGHT.pipe.x0 - TIGHT.approach, 0, TIGHT.pipe.z), yaw: Math.PI / 2 },
    tight_gap: { pos: new THREE.Vector3(TIGHT.gap.x0 - TIGHT.approach, 0, (TIGHT.gap.z0 + TIGHT.gap.z1) / 2), yaw: Math.PI / 2 },
    // On the 0.9 m counter top, 0.35 m from its open south edge, facing it (P2-092 walk off camera, move_seq_camera_counter).
    s_counter_edge: { pos: new THREE.Vector3(-0.5, COUNTER.h, COUNTER.z0 + 0.35), yaw: Math.PI },
    // P2-064: standing in the spoon's bowl (its pad), facing along the throw at the counter.
    s_spoon_pad: { pos: new THREE.Vector3(SPOON.x, SPOON_LAUNCHER.pad.top, SPOON.hingeZ + SPOON_LAUNCHER.pad.z), yaw: 0 },
  };
  const cameraPoses: Record<string, CameraPose> = {
    overview: { pos: [-8.0, 3.6, -1.6], target: [0.5, 0, 6.5] },
    overview_east: { pos: [8.6, 3.2, -1.6], target: [1.0, 0.4, 6.0] },
    ...CLOSE_POSES,
  };
  for (const [name, a] of Object.entries({ ...PROOF_ANCHORS, ...SNAG_ANCHORS })) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw };
  // P2-061: standing on each balance line, `BALANCE.onLine` m along it, facing along it.
  for (const id of BALANCE_LINES) {
    const z = BALANCE[id].z;
    anchors[`on_${id}`] = { pos: new THREE.Vector3(BALANCE.startX + BALANCE.onLine, balanceTop(id), z), yaw: Math.PI / 2 };
  }
  for (const st of STATIONS) {
    anchors[`s_${st.id}`] = { pos: new THREE.Vector3(...st.anchor.pos), yaw: st.anchor.yaw };
    cameraPoses[`${st.id}_side`] = st.side;
    cameraPoses[`${st.id}_three_quarter`] = st.three_quarter;
  }

  const courseInfo = (): unknown => ({
    stations: STATIONS.map((s) => ({ id: s.id, what: s.what, anchor: `s_${s.id}`, pos: s.anchor.pos, yaw: s.anchor.yaw, poses: [`${s.id}_side`, `${s.id}_three_quarter`] })),
    groups: STATION_GROUPS,
    numbers: { SPAR, SLALOM, SNAG, RUN_LANE, JUMP_WALL, STEP_BOXES, GAP_SET, DROP_TOWER, LEDGES, PADS, SLIDES, COUNTER, CORD, LOOK_UP, WIRE_BELL, THREAD, SPOON, spoonPad: spoon.launcher.pad, WET_LANE, STEAM_BOOTH, GNAW_STATION, GUST_STATION, SWIM_POOL },
    pages: ch3.pageState(),
    bellRings,
  });

  return {
    id: 'move_course',
    root: b.root,
    colliders: b.colliders,
    anchors,
    cameraPoses,
    climbables,
    poles: coursePoles(),
    balanceLines,
    swingCords,
    hooks,
    zipLines,
    slides,
    launchers,
    fightTargets: [dummy],
    interactables,
    gnawables: ch3.gnawables,
    smokeVolumes: ch3.smokeVolumes,
    steam: ch3.steam,
    gusts: [gust.zone],
    wind: gust.wind,
    water: swim.zones,
    onPhysics: (a) => {
      api = a;
    },
    practicals: b.practicals,
    indoor: true,
    env: 'interior',
    shadow: { center: new THREE.Vector3(0, 0, 6), halfSize: 5, follow: true },
    groundY: 0,
    debugCommand: (cmd) => (cmd === 'courseInfo' ? courseInfo() : undefined),
    // The rope's sway is stepped by the player on the sim clock; the drawn tube follows it each frame.
    update: (simTime) => {
      drawRope();
      swingBell(simTime);
      stepDummy(simTime);
      gust.wind.update(simTime);
    },
    dispose: () => {
      for (const g of b.owned) g.dispose();
      kit.dispose();
    },
  };
}

/** A flat irregular blob (a puddle) in the xz plane at height y: a jittered circle, seeded. */
function blob(x: number, z: number, rx: number, rz: number, y: number, seed: number): THREE.BufferGeometry {
  const n = 18;
  const rng = createRng(hashSeed(`blob_${seed}`));
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.78 + rngRange(rng, 0, 0.3);
    pts.push(new THREE.Vector2(Math.cos(a) * rx * k, Math.sin(a) * rz * k));
  }
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts));
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/**
 * P4-004 (GAME.md "Chapter 3 systems"): the wet tile lane (pale bath tile under a water film with puddles, a caution
 * A-frame, the 0.4 m landing block), the steam booth (a tiled alcove, a slatted duckboard, a bucket, a vent, two steam
 * volumes on one swell and thin cycle) and the slow gnaw plank with two delicate old pages. Colliders, the region's
 * gnawables, smoke (steam) volumes and steam wisps; the pages' looks change when one comes free or tears.
 */
function chapter3Stations(
  b: CourseBuilder,
  kit: SurfaceKit,
  m: { wood: THREE.Material; iron: THREE.Material; paints: Record<Paint, THREE.Material> },
): { gnawables: Gnawable[]; smokeVolumes: SmokeVolume[]; steam: SteamEmitter[]; pageState: () => Record<string, string> } {
  const W = WET_LANE;
  const lz0 = W.z - W.halfWidth;
  const lz1 = W.z + W.halfWidth;
  // Sento tile: pale blue grey squares (the kitchen tile texture tinted), glossy with water (its packed roughness field
  // scaled down: `roughness` over the texture's own), standing puddles that mirror the room, and a blue painted edge so the
  // lane reads from rat height. The lane is opaque: transparent films dim their own highlights.
  const bathTile = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false, tint: 0xb9d0d6 });
  const wetTile = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false, tint: 0xa9c2c9 });
  wetTile.roughness = 0.14;
  const pool = kit.track(new THREE.MeshStandardMaterial({ color: 0x5f7780, roughness: 0.05, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  // Pale cypress (hinoki) for the duckboard, the bucket and the gnaw plank: the hall's old wood reads black that low.
  const hinoki = kit.surface({ color: 0xc9a77e, roughness: 0.82 });
  const edge = kit.surface({ color: 0x2f6f8f, roughness: 0.6 });
  const caution = kit.surface({ color: 0xe8c23a, roughness: 0.55 });
  {
    const tile = new THREE.PlaneGeometry(W.x1 - W.x0, lz1 - lz0);
    tile.rotateX(-Math.PI / 2);
    const uv = tile.getAttribute('uv') as THREE.BufferAttribute;
    const tm = tileForMaterial(bathTile);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (W.x1 - W.x0)) / tm, (uv.getY(i) * (lz1 - lz0)) / tm);
    tile.translate((W.x0 + W.x1) / 2, W.top + 0.0003, W.z);
    b.geo(tile, wetTile, false);
    const rng = createRng(hashSeed('wet_lane_puddles'));
    for (let i = 0; i < 9; i++) {
      const x = W.x0 + 0.6 + (i / 8) * (W.x1 - W.x0 - 1.0) + rngRange(rng, -0.15, 0.15);
      const z = W.z + rngRange(rng, -0.18, 0.18);
      b.geo(blob(x, z, rngRange(rng, 0.08, 0.2), rngRange(rng, 0.06, 0.13), W.top + 0.0013, i), pool, false);
    }
    // The painted edge lines either side.
    for (const z of [lz0, lz1]) b.box([W.x0, 0, z - 0.012], [W.x1, 0.002, z + 0.012], edge, { collide: false, cast: false });
    // The landing block: tiled, 0.4 m, a yellow band at its east top edge.
    const D = W.drop;
    b.box([D.x0, 0, W.z - D.half], [D.x1, D.h, W.z + D.half], bathTile, { surface: 'tile', tag: 'wet_drop' });
    b.topBand([D.x0, 0, W.z - D.half], [D.x1, D.h, W.z + D.half], '-x');
    b.heightMarks(D.x0 + 0.02, W.z - D.half, [0, -1], D.h);
    // A yellow caution A-frame beside the lane's start (no words: a pictogram stripe).
    const ax = -6.35;
    const az = lz0 - 0.2;
    b.colliders.push(boxFromBounds([ax - 0.07, 0, az - 0.05], [ax + 0.07, 0.24, az + 0.05], { surface: 'wood', tag: 'wet_sign' }));
    b.solids.push([ax - 0.07, az - 0.05, ax + 0.07, az + 0.05, 0.24]);
    for (const sgn of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.13, 0.25, 0.006);
      // The two boards lean together at the top (an A), spread 5 cm at the floor.
      g.rotateX(-sgn * 0.2);
      g.translate(ax, 0.122, az + sgn * 0.025);
      b.geo(g, caution);
      // The slipping figure: a head, a body leaning back, a leg kicked up, the floor line under it (no words).
      const onBoard = (g2: THREE.BufferGeometry, y: number): void => {
        g2.rotateX(-sgn * 0.2);
        // The board's outer face at height y (it leans in toward the top), 1 mm proud of it.
        g2.translate(ax, y, az + sgn * (0.025 - (y - 0.122) * Math.sin(0.2) + 0.0042));
        b.geo(g2, m.paints.dark);
      };
      const head = new THREE.CylinderGeometry(0.009, 0.009, 0.002, 12);
      head.rotateX(Math.PI / 2);
      head.translate(0.02, 0, 0);
      onBoard(head, 0.19);
      const body = new THREE.BoxGeometry(0.008, 0.045, 0.002);
      body.rotateZ(-0.55);
      body.translate(0.006, 0, 0);
      onBoard(body, 0.158);
      const leg = new THREE.BoxGeometry(0.007, 0.034, 0.002);
      leg.rotateZ(1.1);
      leg.translate(-0.022, 0, 0);
      onBoard(leg, 0.142);
      const line = new THREE.BoxGeometry(0.08, 0.005, 0.002);
      onBoard(line, 0.118);
    }
  }

  // ---- The steam booth.
  const B = STEAM_BOOTH;
  const boothTile = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false, tint: 0xc4dde2 });
  b.box([B.x0, 0, B.z1 - B.wall], [B.x1, B.h, B.z1], boothTile, { surface: 'tile', tag: 'booth_wall' });
  b.box([B.x0, 0, B.z0], [B.x0 + B.wall, B.h, B.z1 - B.wall], boothTile, { surface: 'tile', tag: 'booth_wall' });
  // Wooden caps on the wall tops (the booth is open above: the hall's lamps light the duckboard).
  b.box([B.x0 - 0.01, B.h, B.z1 - B.wall - 0.01], [B.x1 + 0.01, B.h + 0.025, B.z1 + 0.01], hinoki, { collide: false });
  b.box([B.x0 - 0.01, B.h, B.z0 - 0.01], [B.x0 + B.wall + 0.01, B.h + 0.025, B.z1 - B.wall - 0.01], hinoki, { collide: false });
  // The duckboard: a 1.5 cm collider under slats with dark gaps between them.
  b.colliders.push(boxFromBounds([B.x0 + B.wall, 0, B.z0], [B.x1, B.board, B.z1 - B.wall], { surface: 'wood', tag: 'duckboard' }));
  b.solids.push([B.x0 + B.wall, B.z0, B.x1, B.z1 - B.wall, B.board]);
  b.box([B.x0 + B.wall, 0, B.z0], [B.x1, B.board - 0.006, B.z1 - B.wall], m.paints.dark, { collide: false, cast: false });
  for (let x = B.x0 + B.wall + 0.01; x + 0.05 <= B.x1; x += 0.065) b.box([x, B.board - 0.006, B.z0 + 0.01], [x + 0.05, B.board, B.z1 - B.wall - 0.01], hinoki, { collide: false });
  for (const z of [B.z0 + 0.06, (B.z0 + B.z1) / 2, B.z1 - B.wall - 0.08]) b.box([B.x0 + B.wall, B.board - 0.012, z], [B.x1, B.board - 0.006, z + 0.03], hinoki, { collide: false, cast: false });
  // A wooden bucket (oke) with an iron hoop in the back corner, and the vent pipe the steam comes from.
  {
    const K = B.bucket;
    b.colliders.push({ shape: 'cylinder', pos: [K.x, B.board + K.h / 2, K.z], halfHeight: K.h / 2, radius: K.r, surface: 'wood', tag: 'booth_bucket' });
    const tub = new THREE.CylinderGeometry(K.r, K.r * 0.88, K.h, 20, 1, true);
    tub.translate(K.x, B.board + K.h / 2, K.z);
    b.geo(tub, hinoki);
    const bottom = new THREE.CircleGeometry(K.r * 0.9, 20);
    bottom.rotateX(-Math.PI / 2);
    bottom.translate(K.x, B.board + 0.012, K.z);
    b.geo(bottom, m.paints.dark, false);
    for (const y of [0.025, K.h - 0.025]) {
      const hoop = new THREE.TorusGeometry(K.r * (y < 0.05 ? 0.9 : 0.99) + 0.002, 0.0025, 6, 24);
      hoop.rotateX(Math.PI / 2);
      hoop.translate(K.x, B.board + y, K.z);
      b.geo(hoop, m.iron);
    }
    b.bar([B.x0 + 0.12, B.board, B.z1 - 0.1], [B.x0 + 0.12, 0.22, B.z1 - 0.1], 0.02, m.iron, { tag: 'booth_vent', surface: 'metal' });
  }
  const smokeVolumes: SmokeVolume[] = B.volumes.map((v) => ({ id: v.id, pos: [...v.pos], radii: [...v.radii], steam: { ...B.cycle }, view: { opacity: 1 } }));
  const steam: SteamEmitter[] = [{ id: 'booth_vent', pos: [B.x0 + 0.12, 0.23, B.z1 - 0.1], count: 10, period: 3.4, rise: 0.75, drift: [0.12, 0, -0.06], spread: 0.05, size: [0.07, 0.34], opacity: 0.32, albedo: 0xe2e6e8 }];

  // ---- The slow gnaw plank: two old pages, each held by a pebble at its far end.
  const G = GNAW_STATION;
  b.box([G.plank.x0, 0, G.plank.z0], [G.plank.x1, G.plank.h, G.plank.z1], hinoki, { surface: 'wood', tag: 'gnaw_plank' });
  const paper = kit.surface({ color: 0xd9ccaa, roughness: 0.95, emissive: 0x221d12, emissiveIntensity: 0.5 });
  const ink = kit.surface({ color: 0x7a6c5a, roughness: 0.9 });
  const pebble = kit.surface({ color: 0x6d6a66, roughness: 0.8 });
  const [pw, pl] = G.page;
  const pageZ = G.z;
  const looks = new Map<string, { whole: THREE.Group; free: THREE.Group; torn: THREE.Group }>();
  const state: Record<string, string> = {};
  const sheet = (w: number, l: number, lines: number): THREE.Group => {
    const g = new THREE.Group();
    const s = new THREE.BoxGeometry(w, 0.0012, l);
    b.owned.push(s);
    const mesh = new THREE.Mesh(s, paper);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    // Faded lines of handwriting (no letters: a page seen from rat height), ragged lengths, set a little to the left.
    const lens = [0.7, 0.55, 0.66, 0.42, 0.62, 0.5, 0.68];
    for (let i = 0; i < lines; i++) {
      const k = lens[i % lens.length] as number;
      const ln = new THREE.BoxGeometry(w * k, 0.0004, 0.0018);
      ln.translate(-w * (0.78 - k) * 0.5, 0.0008, -l / 2 + 0.02 + i * ((l - 0.04) / Math.max(1, lines - 1)));
      b.owned.push(ln);
      const lm = new THREE.Mesh(ln, ink);
      lm.receiveShadow = true;
      g.add(lm);
    }
    return g;
  };
  const gnawables: Gnawable[] = [];
  for (const pg of G.pages) {
    const top = G.plank.h + 0.0006;
    const whole = sheet(pw, pl, 7);
    whole.position.set(pg.x, top, pageZ);
    const rock = new THREE.SphereGeometry(0.016, 10, 8);
    rock.scale(1.2, 0.7, 1);
    rock.translate(pg.x + 0.01, top + 0.011, pageZ + pl / 2 - 0.012);
    b.geo(rock, pebble);
    // Come free whole: the page lies loose on the floor in front of the plank. Torn: two ragged halves.
    const free = sheet(pw, pl, 7);
    free.position.set(pg.x - 0.03, 0.0006, pageZ - pl / 2 - 0.04);
    free.rotation.y = 0.35;
    free.visible = false;
    const torn = new THREE.Group();
    const halfA = sheet(pw * 0.55, pl * 0.9, 4);
    halfA.position.set(pg.x - 0.06, 0.0006, pageZ - pl / 2 - 0.05);
    halfA.rotation.y = 0.7;
    const halfB = sheet(pw * 0.5, pl * 0.75, 3);
    halfB.position.set(pg.x + 0.015, top, pageZ + 0.02);
    halfB.rotation.y = -0.25;
    torn.add(halfA, halfB);
    torn.visible = false;
    b.root.add(whole, free, torn);
    looks.set(pg.id, { whole, free, torn });
    state[pg.id] = 'whole';
    gnawables.push({
      id: pg.id,
      kind: 'paper',
      delicate: true,
      pos: [pg.x, top + 0.002, pageZ - pl / 2 + 0.006],
      time: 4,
      onDone: (o) => {
        const l = looks.get(pg.id);
        if (!l) return;
        const torn = o?.torn === true;
        l.whole.visible = false;
        l.free.visible = !torn;
        l.torn.visible = torn;
        state[pg.id] = torn ? 'torn' : 'free';
      },
    });
  }
  return {
    gnawables,
    smokeVolumes,
    steam,
    pageState: () => ({ ...state }),
  };
}

export const moveCourse: RegionModule = {
  id: 'move_course',
  build: (ctx, variant) => build(ctx, variant),
};

/**
 * P4-005 (GAME.md "Chapter 3 systems": Wind gusts): the gust station between the landing pads and the cord's decks. A 0.5 m painted deck, a 3 m
 * wire over the gap to a small far deck (a balance line), the gust zone over both (blowing north, from 0.3 m up), and a
 * laundry line on two iron posts south of the wire whose cloth snaps in each gust's warning and leans with the push (its own
 * `WindSet`: the hall's own wind is nearly still, the gust boost does the work).
 */
function gustStation(
  b: CourseBuilder,
  kit: SurfaceKit,
  m: { painted: THREE.Material; wire: THREE.Material; iron: THREE.Material; rope: THREE.Material },
  weather: string,
): { line: BalanceLine; zone: GustZone; wind: WindSet } {
  const G = GUST_STATION;
  const D = G.deck;
  b.box([D.x0, 0, D.z0], [D.x1, G.h, D.z1], m.painted, { tag: 'gust_deck', surface: 'metal' });
  b.topBand([D.x0, 0, D.z0], [D.x1, G.h, D.z1], '+z');
  b.topBand([D.x0, 0, D.z0], [D.x1, G.h, D.z1], '+x');
  // Ticks every 0.1 m up the north face (the top's own 0.5 m tick would sit on the yellow edge band).
  b.heightMarks(D.x1 - 0.12, D.z1, [0, 1], G.h - 0.05);
  const F = G.far;
  b.box([F.x0, 0, F.z0], [F.x1, G.h, F.z1], m.painted, { tag: 'gust_far', surface: 'metal' });
  b.topBand([F.x0, 0, F.z0], [F.x1, G.h, F.z1], '+z');
  b.topBand([F.x0, 0, F.z0], [F.x1, G.h, F.z1], '-x');
  const [w0, w1] = gustWirePoints();
  b.bar(w0, w1, G.wire.radius, m.wire, { tag: 'gust_wire' });
  // The laundry line: two iron posts on the hall floor south of the wire, a cotton line between them (no colliders: the
  // rat never reaches it from the wire), three pieces pegged on it.
  const L = G.laundry;
  for (const [x, z] of L.posts) {
    b.bar([x, 0, z], [x, L.top, z], 0.009, m.iron, { tag: 'gust_laundry_post' });
    b.box([x - 0.05, 0, z - 0.05], [x + 0.05, 0.02, z + 0.05], m.iron, { collide: false });
  }
  const p0 = L.posts[0] as [number, number];
  const p1 = L.posts[1] as [number, number];
  b.bar([p0[0], L.line, p0[1]], [p1[0], L.line, p1[1]], L.r, m.rope, { collide: false });
  const wind = new WindSet('move_course', weather);
  const wg = new WindGeometry();
  // Pieces hang from the line's underside in the x y plane; they swing toward the gust's direction (north, +z).
  const [xa, xb, xc] = L.pieces;
  const pieces: Array<{ id: string; x: number; w: number; drop: number; color: number; trim: number; k: number }> = [
    { id: 'gust_towel', x: xa, w: 0.3, drop: 0.36, color: 0xd8d2c4, trim: 0xb8352c, k: 0.85 },
    { id: 'gust_tenugui', x: xb, w: 0.18, drop: 0.3, color: 0x3a6fa8, trim: 0xe8e2d4, k: 1.15 },
    { id: 'gust_shirt', x: xc, w: 0.34, drop: 0.32, color: 0xe2b04a, trim: 0x8a5a1c, k: 1.0 },
  ];
  const lineZ = p0[1];
  const top = L.line - L.r - 0.002;
  pieces.forEach((pc, i) => {
    addWindPiece(
      wg,
      pc.id,
      'laundry',
      { at: [pc.x, top, lineZ] },
      { pivot: [0, 0, 0], axis: [0, 0, pc.k], phase: 0.4 + i * 1.7 },
      (pb) => {
        pb.box('cloth', pc.color, [pc.w, pc.drop, 0.008], { at: [0, -pc.drop / 2, 0] });
        // A stripe near the hem and the folded top over the line.
        pb.box('cloth', pc.trim, [pc.w, 0.025, 0.009], { at: [0, -pc.drop + 0.05, 0] });
        pb.box('cloth', pc.color, [pc.w, 0.03, 0.012], { at: [0, -0.012, 0.001] });
      },
    );
  });
  const mat = kit.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, emissive: 0x1a1612, emissiveIntensity: 0.5 }));
  mat.name = 'gust_laundry';
  const mesh = wind.addMesh(wg, mat, 'wind_gust_laundry', false);
  if (mesh) b.root.add(mesh);
  // Pegs over each piece's corners (still: in the batch).
  for (const pc of pieces) for (const sx of [-1, 1]) b.box([pc.x + sx * (pc.w / 2 - 0.02) - 0.006, L.line - 0.012, lineZ - 0.007], [pc.x + sx * (pc.w / 2 - 0.02) + 0.006, L.line + 0.016, lineZ + 0.007], m.painted, { collide: false });
  const line: BalanceLine = { id: 'gust_wire', points: [w0, w1], radius: G.wire.radius, surface: 'metal' };
  const zone: GustZone = { id: 'gust_station', min: [...G.zone.min], max: [...G.zone.max], dir: [...G.zone.dir], sfx: 'sfx_gust_whistle', dust: G.h };
  return { line, zone, wind };
}

/**
 * P4-012 swim pool (`SWIM_POOL`): a tiled tank on the hall floor holding 0.3 m of water. Walls: south at the low height (0.12 m
 * over the water, a steel coping, a glass window whose lower part is tinted like the water, so the side camera sees the
 * waterline across the rat), north and west at the high height (0.2 m over), the east deck at the low height with a 0.21 m
 * step east of it. Colliders are whole wall boxes (the glass is solid). The water is one transparent sheet (double sided:
 * the side camera sits just over it); pale streaks and a yellow arrow on the north coping mark the current. Returns the flow
 * zones: the pool (still) and the current along the north wall (east, 0.3 m/s).
 */
function swimPool(b: CourseBuilder, kit: SurfaceKit, m: { iron: THREE.Material; paints: Record<Paint, THREE.Material> }): { zones: FlowZone[] } {
  const P = SWIM_POOL;
  const W = P.wall;
  const tile = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false, tint: 0xb9d0d6 });
  const tileWet = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false, tint: 0x9fb9c0 });
  tileWet.roughness = 0.75;
  const steel = kit.surface({ color: 0x9aa3ab, roughness: 0.35, metalness: 0.7 });
  // Walls: one collider each (the full box), drawn in tile; the south wall's window is glass between two tiled piers.
  b.box([P.x0 - W, 0, P.z1], [P.x1, P.high, P.z1 + W], tile, { surface: 'tile', tag: 'swim_wall_north' });
  const SW = P.south;
  b.box([P.x0 - W, 0, P.z0 - SW], [P.x0, P.high, P.z1], tile, { surface: 'tile', tag: 'swim_wall_west' });
  b.colliders.push(boxFromBounds([P.x0, 0, P.z0 - SW], [P.x1, P.low, P.z0], { surface: 'tile', tag: 'swim_wall_south' }));
  b.solids.push([P.x0, P.z0 - SW, P.x1, P.z0, P.low]);
  const G = P.glass;
  b.box([P.x0, 0, P.z0 - SW], [G.x0, P.low - 0.012, P.z0], tile, { collide: false });
  b.box([G.x1, 0, P.z0 - SW], [P.x1, P.low - 0.012, P.z0], tile, { collide: false });
  // The glass: a 12 mm pane at the wall's outer face; below the waterline tinted like the water, clear over it.
  const under = kit.track(new THREE.MeshStandardMaterial({ color: 0x2f6a72, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }));
  const clear = kit.track(new THREE.MeshStandardMaterial({ color: 0xcfe6ea, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.1, depthWrite: false }));
  // The window is a hole through the thick wall with the pane at its outer face and a tiled sill under the coping.
  const paneZ = P.z0 - SW + 0.006;
  for (const [y0, y1, mat] of [[0.0, P.surface, under], [P.surface, P.low - 0.012, clear]] as Array<[number, number, THREE.Material]>) {
    const g = new THREE.BoxGeometry(G.x1 - G.x0, y1 - y0, 0.012);
    g.translate((G.x0 + G.x1) / 2, (y0 + y1) / 2, paneZ);
    const mesh = new THREE.Mesh(g, mat);
    mesh.renderOrder = 3;
    b.owned.push(g);
    b.root.add(mesh);
  }
  // Steel frame round the window and the coping along the whole south wall.
  b.box([G.x0 - 0.012, 0, P.z0 - SW], [G.x0, P.low - 0.012, P.z0 - SW + 0.016], steel, { collide: false });
  b.box([G.x1, 0, P.z0 - SW], [G.x1 + 0.012, P.low - 0.012, P.z0 - SW + 0.016], steel, { collide: false });
  // Inside the window the wall's thickness shows as a short tiled reveal at each side.
  b.box([G.x0, 0, P.z0 - SW + 0.012], [G.x0 + 0.01, P.low - 0.012, P.z0], tile, { collide: false });
  b.box([G.x1 - 0.01, 0, P.z0 - SW + 0.012], [G.x1, P.low - 0.012, P.z0], tile, { collide: false });
  b.box([P.x0, P.low - 0.012, P.z0 - SW - 0.004], [P.x1, P.low, P.z0 + 0.004], steel, { collide: false });
  b.topBand([P.x0, 0, P.z0 - SW], [P.x1, P.low, P.z0], '+z');
  // The east deck (the low height, the way in) and its step; yellow bands on the edges a rat reads.
  b.box([P.deck.x0, 0, P.z0 - SW], [P.deck.x1, P.low, P.z1 + W], tile, { surface: 'tile', tag: 'swim_deck' });
  b.topBand([P.deck.x0, 0, P.z0 - SW], [P.deck.x1, P.low, P.z1 + W], '-x');
  const S = P.step;
  b.box([S.x0, 0, S.z0], [S.x1, S.h, S.z1], tile, { surface: 'tile', tag: 'swim_step' });
  b.topBand([S.x0, 0, S.z0], [S.x1, S.h, S.z1], '+x');
  b.heightMarks(P.deck.x1, P.z0 - SW + 0.05, [1, 0], P.low);
  // The tank's floor: wet tile seen through the water (no collider: the hall floor holds the rat).
  {
    const g = new THREE.PlaneGeometry(P.x1 - P.x0, P.z1 - P.z0);
    g.rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const tm = tileForMaterial(tileWet);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (P.x1 - P.x0)) / tm, (uv.getY(i) * (P.z1 - P.z0)) / tm);
    g.translate((P.x0 + P.x1) / 2, 0.0015, (P.z0 + P.z1) / 2);
    b.geo(g, tileWet, false);
  }
  // The water: one sheet at the surface, dark blue green and half clear, seen from both sides.
  const waterMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x1e4a52, roughness: 0.06, metalness: 0.15, emissive: 0x0f3a40, emissiveIntensity: 0.25, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  {
    const g = new THREE.PlaneGeometry(P.x1 - P.x0, P.z1 - P.z0);
    g.rotateX(-Math.PI / 2);
    g.translate((P.x0 + P.x1) / 2, P.surface, (P.z0 + P.z1) / 2);
    const water = new THREE.Mesh(g, waterMat);
    water.name = 'swim_pool_water';
    water.renderOrder = 2;
    b.owned.push(g);
    b.root.add(water);
  }
  // The current: pale streaks on the surface along it, and a yellow arrow on the north coping pointing downstream (east).
  const C = P.current;
  const foam = kit.track(new THREE.MeshBasicMaterial({ color: 0xd8eef0, transparent: true, opacity: 0.32, depthWrite: false }));
  const rng = createRng(hashSeed('swim_current'));
  for (let i = 0; i < 9; i++) {
    const len = rngRange(rng, 0.12, 0.3);
    const x = C.x0 + 0.1 + (i / 8) * (C.x1 - C.x0 - 0.35) + rngRange(rng, -0.05, 0.05);
    const z = rngRange(rng, C.z0 + 0.04, C.z1 - 0.04);
    const g = new THREE.PlaneGeometry(len, 0.006);
    g.rotateX(-Math.PI / 2);
    g.translate(x + len / 2, P.surface + 0.0008, z);
    const mesh = new THREE.Mesh(g, foam);
    mesh.renderOrder = 3;
    b.owned.push(g);
    b.root.add(mesh);
  }
  for (const x of [-7.3, -6.3]) {
    b.mark([x, P.high + 0.0012, P.z1 + W / 2], [0.16, 0.0024, 0.018], 'yellow');
    for (const sz of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.06, 0.0024, 0.014);
      g.rotateY(sz * 0.6);
      g.translate(x + 0.06, P.high + 0.0012, P.z1 + W / 2 + sz * 0.016);
      b.geo(g, m.paints.yellow, false);
    }
  }
  const zones: FlowZone[] = [
    { id: 'swim_pool', shape: { kind: 'box', min: [P.x0, P.z0], max: [P.x1, P.z1] }, floorY: 0, depth: P.surface, dir: [1, 0], strength: 0 },
    { id: 'swim_current', shape: { kind: 'box', min: [C.x0, C.z0], max: [C.x1, C.z1] }, floorY: 0, depth: P.surface, dir: [1, 0], strength: C.strength },
  ];
  return { zones };
}
