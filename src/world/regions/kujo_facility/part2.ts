import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import type { BuildContext, RegionPhysicsApi } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import { beltSpeed } from '../../../systems/facility';
import { RENDER_CULL } from '../../../render/bakeData';
import { hashUnit } from '../../../render/flicker';
import type { Practical } from '../../../render/materials';
import { AutoDoor, type AutoDoorSpec } from '../../prefabs/autoDoor';
import { buildConveyor, type ConveyorView } from '../../prefabs/facilityKit';
import type { SurfaceKit } from '../../prefabs/geom';
import type { V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { FacilitySet } from '../../facility/facilitySet';
import { headsFor } from '../../sprinklerRain';
import { writeStatic } from '../koban/monitorStatic';
import {
  APRON,
  BELT,
  BUNDLE_RUN,
  CEIL,
  CURTAIN_AT,
  DESK,
  DOCK_LINE,
  DOCK_POSTS,
  DRUM,
  EVAC_ROUTE,
  GUARD,
  GUARD_X,
  HALL,
  HALL_DOOR,
  HALL_STACKS,
  HATCH,
  LEVELLER,
  OFFICE,
  PLANT,
  RACK_TOP,
  RAIN_ROOMS,
  ROLL_DOOR,
  SERVICE_DOOR,
  SLOT,
  STAND,
  STAND_POLE,
  STEP_HI,
  STEP_LO,
  VALVE,
  VESTIBULE,
  W_N,
  WALL,
  YARD,
  type HallStack,
} from './layout';

/** The north builder (`n`: the hall, the dock, the yard) and the office builder (`o`: the office and the service corridor) are culled by camera. */
export type Part2Level = 'n' | 'o' | 'h';

/** What `index.ts` lends the part 2 build: its helpers and the shared materials. */
export interface KujoKit {
  ctx: BuildContext;
  root: THREE.Group;
  kit: SurfaceKit;
  colliders: ColliderDesc[];
  practicals: Practical[];
  geosOwn: THREE.BufferGeometry[];
  live: boolean;
  shadowsOn: boolean;
  box(min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o?: { cast?: boolean; nav?: 'floor' | 'obstacle' }): THREE.Mesh;
  col(min: V3, max: V3, tag: string, surface: Surface): void;
  cylCol(a: V3, b: V3, r: number, tag: string, surface: Surface): void;
  pbox(lv: Part2Level, mat: PropMatId, color: number, min: V3, max: V3, rot?: V3): void;
  pcyl(lv: Part2Level, mat: PropMatId, color: number, a: V3, c: V3, r: number, seg?: number, r2?: number): void;
  psph(lv: Part2Level, mat: PropMatId, color: number, at: V3, r: number, seg?: number, scale?: V3): void;
  place(id: string, x: number, y: number, z: number, ry?: number, s?: number): THREE.Object3D;
  mats: { cabinetPaint: THREE.Material; darkSteel: THREE.Material; frameSteel: THREE.Material; concrete: THREE.Material };
  onCages(instant: boolean): void;
}

export interface Part2 {
  set: FacilitySet;
  conveyor: ConveyorView;
  /** Per frame: the belt, the rain, the door's panel, the office's screens; the camera says which rooms draw. */
  update(simTime: number, dt: number, camera: THREE.Vector3 | null): void;
  /** P6-022: the office's feed shows Tetsu's trolley rolling out of the cage room for `TROLLEY_FEED.seconds` of sim time (M44's start). */
  rollOut(on: boolean): void;
  /** The storm's lightning level on the yard's sky (render only). */
  flash(level: number): void;
  onPhysics(api: RegionPhysicsApi): void;
  step(dt: number, humans: readonly Vec3Tuple[], rat: Vec3Tuple | null): void;
  /** Marks the two builders' merged meshes for the camera cull. */
  adopt(north: readonly THREE.Mesh[], office: readonly THREE.Mesh[]): void;
  info(): Record<string, unknown>;
  dispose(): void;
}

const HALL_DOOR_ID = 'kujo_hall_door';
const FAR: [number, number] = [-99, -99];
const DOOR_Z = W_N.z1 + 0.02;

/** The staff's door: walkers on either side open it; `inside` is nowhere, so a rat never does (it may slip through behind a man). */
const HALL_DOOR_SPEC: AutoDoorSpec = {
  id: HALL_DOOR_ID,
  outside: { min: [HALL_DOOR.x0 - 0.5, W_N.z0 - 1.1], max: [HALL_DOOR.x1 + 0.5, W_N.z1 + 1.1] },
  inside: { min: FAR, max: FAR },
  line: { min: [HALL_DOOR.x0, W_N.z0 - 0.1], max: [HALL_DOOR.x1, W_N.z1 + 0.1] },
  travel: 0.55,
  hold: 1.4,
  passable: 0.75,
};

/** The office's wall of monitors: 2 by 3 screens over the desk, the stand's two; which cell of the atlas each one shows. */
const SCREEN = { w: 0.44, h: 0.3, ys: [1.08, 1.46] as const, zs: [7.72, 8.24, 8.76] as const } as const;
const ATLAS = { w: 192, h: 128, cols: 2, rows: 2 } as const;

/**
 * P6-020: one still of the cage room as a cold CCTV feed (no text: STYLE_BIBLE "No text on the monitors"): a wide high lens down an
 * aisle, racks of cage fronts in three tiers either side, the wet floor, a tube overhead, a rat sat in a cell or two. Traced per pixel
 * into a box 2 wide and 2 tall; `view` moves the lens along the aisle's width.
 */
function drawFeed(px: Uint8Array, cx: number, cy: number, w: number, h: number, view: number): void {
  const camX = -0.45 + 0.3 * view;
  const camY = 0.55;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rx = (x / w - 0.5) * 1.5 - camX * 0.12;
      const ry = (y / h - 0.5) * 1.0 - 0.16;
      // The first surface: a side rack (x +-1), the floor (y -1), the roof (y +1).
      const tx = rx === 0 ? 1e6 : ((rx > 0 ? 1 : -1) - camX) / rx;
      const ty = ry === 0 ? 1e6 : ((ry > 0 ? 1 : -1) - camY) / ry;
      const d = Math.min(tx, ty);
      let v: number;
      if (tx < ty) {
        const py = camY + ry * tx;
        const tier = Math.floor(((py + 1) / 2) * 3);
        const cell = Math.floor(tx * 2.2);
        const fy = ((py + 1) / 2) * 3 - tier;
        const fz = tx * 2.2 - cell;
        const bar = fy < 0.1 || fz < 0.1 ? 150 : 52 + ((x * 7) % 5 < 1 ? 22 : 0);
        const rat = (cell * 7 + tier * 3) % 11 === 3 && fy > 0.2 && fy < 0.6 && fz > 0.3 && fz < 0.75 ? 105 : 0;
        v = Math.max(bar, rat);
      } else if (ry < 0) {
        // The wet floor: a drain's line down the aisle, the tube's long smear.
        const px0 = camX + rx * ty;
        v = 62 + 62 * Math.exp(-px0 * px0 * 9) + (Math.abs(px0) < 0.03 ? 40 : 0);
      } else {
        const px0 = camX + rx * ty;
        const tube = Math.abs(px0) < 0.12 && ty * 0.7 % 1 < 0.55 ? 210 : 34;
        v = tube;
      }
      // Far is lost in the haze; scan lines; the lens's corners fall off.
      const k = Math.min(1, d / 9);
      v = v * (1 - k) + 40 * k;
      const edge = 1 - 0.5 * Math.pow(Math.abs(x / w - 0.5) * 2, 3);
      v = v * edge * (y % 2 === 0 ? 1 : 0.84);
      const i = ((cy + (h - 1 - y)) * ATLAS.w + (cx + x)) * 4;
      px[i] = v * 0.74;
      px[i + 1] = v;
      px[i + 2] = v * 0.94;
      px[i + 3] = 255;
    }
  }
}

/** P6-022: M44's opening feed: a white suit wheeling a cart with a small cage across the aisle's cell, right to left, gone by `seconds`. */
export const TROLLEY_FEED = { seconds: 34, fps: 10, cells: [0, 3] as const } as const;

/** The cart at `k` (0..1) over a clean feed cell: the suit behind it, the cage on it. Same cold tint as `drawFeed`, no text. */
function drawTrolley(px: Uint8Array, cx: number, cy: number, w: number, h: number, k: number): void {
  const put = (x: number, y: number, v: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = ((cy + (h - 1 - y)) * ATLAS.w + (cx + x)) * 4;
    px[i] = v * 0.74;
    px[i + 1] = v;
    px[i + 2] = v * 0.94;
  };
  const rect = (x0: number, y0: number, rw: number, rh: number, v: number): void => {
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) put(x, y, v);
  };
  const scale = 0.9;
  const x = Math.round(w * (0.58 - k * 1.1));
  const floor = Math.round(h * 0.78);
  const cw = Math.round(30 * scale);
  // The cart's bed and wheels, the cage's wire on it (bright, the only moving thing in the picture), the man pushing.
  rect(x, floor - 5, cw, 3, 196);
  rect(x + 2, floor - 2, 3, 3, 40);
  rect(x + cw - 5, floor - 2, 3, 3, 40);
  for (let gx = 0; gx <= 22; gx += 4) rect(x + 2 + gx, floor - 19, 1, 14, 214);
  rect(x + 2, floor - 19, 23, 1, 214);
  rect(x + 2, floor - 12, 23, 1, 150);
  rect(x + cw + 3, floor - 34, 9, 18, 236);
  rect(x + cw + 4, floor - 41, 7, 7, 244);
  rect(x + cw + 4, floor - 16, 3, 16, 214);
  rect(x + cw + 8, floor - 16, 3, 16, 214);
  rect(x + cw - 2, floor - 27, 6, 2, 214);
}

/** P6-020: the storm sky over the yard: a dark cloud deck, paler toward the town's lights on the horizon (rendered once, 128 by 64). */
function makeYardSky(): THREE.DataTexture {
  const w = 128;
  const h = 64;
  const px = new Uint8Array(w * h * 4);
  const noise = (x: number, y: number): number => {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const u = x - fx;
    const v = y - fy;
    const n = (a: number, b: number): number => hashUnit(a * 57 + b * 131, 4470);
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    return (n(fx, fy) * (1 - su) + n(fx + 1, fy) * su) * (1 - sv) + (n(fx, fy + 1) * (1 - su) + n(fx + 1, fy + 1) * su) * sv;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const up = y / (h - 1);
      const cloud = 0.6 * noise(x / 16, y / 7) + 0.4 * noise(x / 6, y / 3);
      const lift = Math.pow(1 - up, 2.4);
      const v = 0.05 + 0.13 * lift + 0.09 * cloud * (1 - up * 0.5);
      const i = (y * w + x) * 4;
      px[i] = Math.min(255, 255 * v * 0.86);
      px[i + 1] = Math.min(255, 255 * v);
      px[i + 2] = Math.min(255, 255 * v * 1.18);
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function makeFeedAtlas(): { tex: THREE.DataTexture; px: Uint8Array } {
  const px = new Uint8Array(ATLAS.w * ATLAS.h * 4);
  const w = ATLAS.w / ATLAS.cols;
  const h = ATLAS.h / ATLAS.rows;
  for (let i = 0; i < ATLAS.cols * ATLAS.rows; i++) drawFeed(px, (i % ATLAS.cols) * w, Math.floor(i / ATLAS.cols) * h, w, h, i);
  const tex = new THREE.DataTexture(px, ATLAS.w, ATLAS.h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, px };
}

export function buildPart2(K: KujoKit): Part2 {
  const { root, kit, colliders, box, col, cylCol, pbox, pcyl, psph, place, mats, ctx } = K;
  const H = CEIL;

  // ---- The machines (P6-018 kit): the bundle and the wheel draw with the office's rooms, the rain stays in the scene.
  const machines = new THREE.Group();
  machines.name = 'kujo_machines';
  root.add(machines);
  const heads = RAIN_ROOMS.flatMap((r) => headsFor(r, r.id === 'office' ? 2.0 : 2.6));
  const set = new FacilitySet(machines, kit, colliders, {
    bundle: BUNDLE_RUN,
    valve: VALVE,
    rooms: RAIN_ROOMS,
    evac: { route: EVAC_ROUTE, posts: DOCK_POSTS },
    staff: (g) => g.archetype === 'kujo_staff',
    streaks: Math.round(ctx.quality.rainStreaks * 0.8),
    streaksFor: (q) => Math.round(q.rainStreaks * 0.8),
    heads,
    live: K.live,
    onCages: (instant) => K.onCages(instant),
  });
  root.add(set.rain.object);
  // A real head under the roof wherever the rain starts: a drop pipe, a deflector.
  for (const h of heads) {
    pcyl('h', 'metal', 0xa8aeb2, [h.pos[0], H - 0.07, h.pos[2]], [h.pos[0], H, h.pos[2]], 0.012, 6, 0.016);
    pcyl('h', 'metal', 0xa8aeb2, [h.pos[0], H - 0.078, h.pos[2]], [h.pos[0], H - 0.072, h.pos[2]], 0.03, 8);
  }

  // ---- The belt: through the hatch in the north wall, its strip curtain filling the hatch (the guard rail runs through it too).
  const belts = new THREE.Group();
  belts.name = 'kujo_belts';
  root.add(belts);
  const conveyor = buildConveyor(belts, kit, colliders, BELT, 0, { curtain: CURTAIN_AT, curtainBar: HATCH.top - 0.04 - BELT.top, curtainHalf: (HATCH.x1 - HATCH.x0) / 2 - 0.02 });
  // The hatch's steel frame on the hall's side.
  pbox('n', 'metal', 0x6c767c, [HATCH.x0 - 0.05, 0, W_N.z1], [HATCH.x0, HATCH.top + 0.05, W_N.z1 + 0.02]);
  pbox('n', 'metal', 0x6c767c, [HATCH.x1, 0, W_N.z1], [HATCH.x1 + 0.05, HATCH.top + 0.05, W_N.z1 + 0.02]);
  pbox('n', 'metal', 0x6c767c, [HATCH.x0, HATCH.top, W_N.z1], [HATCH.x1, HATCH.top + 0.05, W_N.z1 + 0.02]);
  // The guard rail: a flat steel top on posts (route D). Posts every 1.2 m, solid to the floor; the rail's underside clears a rat.
  box([GUARD.x0, GUARD.y0, GUARD.z0], [GUARD.x1, GUARD.top, GUARD.z1], mats.frameSteel, 'belt_guard', 'metal');
  for (let z = GUARD.z0 + 0.1; z < GUARD.z1; z += 1.2) {
    if (Math.abs(z - (W_N.z0 + W_N.z1) / 2) < 0.2) continue;
    pbox('n', 'metal', 0x6c767c, [GUARD_X - 0.02, 0, z - 0.02], [GUARD_X + 0.02, GUARD.y0, z + 0.02]);
    pbox('n', 'metal', 0x4a5258, [GUARD_X - 0.05, 0, z - 0.05], [GUARD_X + 0.05, 0.008, z + 0.05]);
    col([GUARD_X - 0.02, 0, z - 0.02], [GUARD_X + 0.02, GUARD.y0, z + 0.02], 'guard_post', 'metal');
  }
  // The stop plate on the guard's north end, a motor box at the belt's foot.
  pbox('n', 'paint', 0xc8a820, [GUARD.x0 - 0.004, GUARD.y0 - 0.04, GUARD.z1], [GUARD.x1 + 0.004, GUARD.top, GUARD.z1 + 0.01]);
  pbox('n', 'paint', 0x4a6a8a, [16.46, 0, 15.3], [16.84, 0.32, 15.84]);
  pbox('n', 'metal', 0x2e3438, [16.5, 0.08, 15.3 - 0.004], [16.8, 0.26, 15.3]);
  pcyl('n', 'rubber', 0x2a2e33, [16.65, 0.3, 15.55], [16.65, 0.6, 15.55], 0.012, 6);
  col([16.46, 0, 15.3], [16.84, 0.32, 15.84], 'belt_motor', 'metal');

  // ---- The cartons and pallets (painted: a textured prop mat costs 11 MB here).
  const pallet = (s: HallStack): void => {
    const c = 0x8e8068;
    for (const z of [s.z0 + 0.05, (s.z0 + s.z1) / 2, s.z1 - 0.05]) pbox('n', 'paint', c, [s.x0, 0.01, z - 0.045], [s.x1, 0.115, z + 0.045]);
    for (let x = s.x0 + 0.04; x < s.x1; x += 0.16) pbox('n', 'paint', 0x9a8c74, [x, 0.115, s.z0], [x + 0.1, 0.14, s.z1]);
  };
  const stack = (s: HallStack): void => {
    pallet(s);
    const n = Math.max(1, Math.round((s.top - 0.14) / 0.4));
    const h = (s.top - 0.14) / n;
    for (let k = 0; k < n; k++) {
      const y = 0.14 + k * h;
      const inset = 0.02 + (k % 2) * 0.012;
      const mx = (s.x0 + s.x1) / 2 + (k % 2 === 0 ? 0.03 : -0.02);
      const shade = k % 2 === 0 ? s.color : s.color - 0x0a0a0a;
      pbox('n', 'paint', shade, [s.x0 + inset, y, s.z0 + inset], [mx - 0.004, y + h - 0.004, s.z1 - inset]);
      pbox('n', 'paint', shade + 0x060606, [mx + 0.004, y, s.z0 + inset], [s.x1 - inset, y + h - 0.004, s.z1 - inset]);
      pbox('n', 'paper', 0xe8e4d8, [s.x0 + 0.12, y + h * 0.4, s.z1 - inset], [s.x0 + 0.3, y + h * 0.7, s.z1 - inset + 0.003]);
    }
    // Two straps over the lot.
    for (const z of [s.z0 + 0.25, s.z1 - 0.25]) pbox('n', 'plastic', 0x30383e, [s.x0 + 0.012, s.top - 0.002, z - 0.012], [s.x1 - 0.012, s.top + 0.002, z + 0.012]);
    colliders.push(boxFromBounds([s.x0, 0, s.z0], [s.x1, s.top, s.z1], { tag: 'hall_stack', surface: 'cardboard' }));
  };
  // P7-285: a stack marked `drums` is a pallet of sealed drums, built (with its collider) by `dressing.ts`.
  for (const s of HALL_STACKS) if (!s.drums) stack(s);
  const drum = (x: number, z: number, color: number): void => {
    pcyl('n', 'plastic', color, [x, 0, z], [x, 0.88, z], 0.28, 18);
    for (const y of [0.3, 0.6]) pcyl('n', 'plastic', color - 0x060a0e, [x, y - 0.015, z], [x, y + 0.015, z], 0.285, 18);
    colliders.push({ shape: 'cylinder', pos: [x, 0.45, z], halfHeight: 0.45, radius: 0.285, tag: 'hall_drum', surface: 'metal' });
  };
  drum(10.2, 19.4, 0x2a5a9a);
  drum(10.8, 19.55, 0x2a5a9a);
  drum(24.3, 16.6, 0x3e6a4e);

  // ---- The hall's floor paint: the belt's walkway lines, the dock's yellow line and its hatching.
  const line = (min: V3, max: V3): void => pbox('n', 'paint', 0xc8a820, min, max);
  line([HALL.x0 + 0.1, 0, DOCK_LINE - 0.05], [HALL.x1 - 0.1, 0.002, DOCK_LINE + 0.05]);
  for (const x of [16.62, 17.8]) line([x - 0.03, 0, W_N.z1 + 0.1], [x + 0.03, 0.002, 16.3]);
  for (let k = 0; k < 7; k++) pbox('n', 'paint', k % 2 === 0 ? 0xc8a820 : 0x20242a, [ROLL_DOOR.x0 + (k * (ROLL_DOOR.x1 - ROLL_DOOR.x0)) / 7, 0, 19.86], [ROLL_DOOR.x0 + ((k + 1) * (ROLL_DOOR.x1 - ROLL_DOOR.x0)) / 7, 0.002, 19.98]);

  // ---- The roll door, rolled up: the drum in its hood, the guide channels, the bumpers on the jambs.
  const zd = HALL.z1 - 0.2;
  pcyl('n', 'metal', 0x5a646c, [ROLL_DOOR.x0 - 0.1, ROLL_DOOR.top + 0.3, zd], [ROLL_DOOR.x1 + 0.1, ROLL_DOOR.top + 0.3, zd], 0.2, 16);
  pbox('n', 'paint', 0x4a5258, [ROLL_DOOR.x0 - 0.16, ROLL_DOOR.top + 0.06, zd - 0.24], [ROLL_DOOR.x1 + 0.16, ROLL_DOOR.top + 0.56, zd - 0.2]);
  pbox('n', 'metal', 0x2c3236, [ROLL_DOOR.x0, ROLL_DOOR.top - 0.02, HALL.z1 - 0.02], [ROLL_DOOR.x1, ROLL_DOOR.top + 0.03, HALL.z1 + 0.02]);
  for (const x of [ROLL_DOOR.x0, ROLL_DOOR.x1]) {
    const s = x === ROLL_DOOR.x0 ? -1 : 1;
    pbox('n', 'metal', 0x6c767c, [Math.min(x, x + s * 0.09), 0, HALL.z1 - 0.1], [Math.max(x, x + s * 0.09), ROLL_DOOR.top + 0.1, HALL.z1]);
    for (let k = 0; k < 6; k++) pbox('n', 'paint', k % 2 === 0 ? 0xc8a820 : 0x20242a, [Math.min(x, x + s * 0.09) + 0.002, k * 0.2, HALL.z1 - 0.104], [Math.max(x, x + s * 0.09) - 0.002, (k + 1) * 0.2, HALL.z1 - 0.1]);
    pbox('n', 'rubber', 0x24282c, [Math.min(x, x + s * 0.12), 0, HALL.z1 - 0.02], [Math.max(x, x + s * 0.12), 0.5, HALL.z1 + WALL + 0.02]);
  }

  // ---- The apron under its canopy, the dock lip: a steel edge and the leveller folded up (it keeps a rat off the drop).
  box([APRON.x0, -0.2, APRON.z0 + WALL], [APRON.x1, 0, APRON.z1], mats.concrete, 'floor_apron', 'concrete', { nav: 'floor' });
  box([APRON.x0 - 0.2, APRON.canopy, APRON.z0], [APRON.x1 + 0.2, APRON.canopy + 0.16, APRON.z1 + 0.5], mats.darkSteel, 'dock_canopy', 'metal');
  box([APRON.x0 - WALL, 0, APRON.z0], [APRON.x0, APRON.canopy, APRON.z1], mats.concrete, 'dock_cheek_w', 'concrete', { nav: 'obstacle' });
  box([APRON.x1, 0, APRON.z0], [APRON.x1 + WALL, APRON.canopy, APRON.z1], mats.concrete, 'dock_cheek_e', 'concrete', { nav: 'obstacle' });
  box([APRON.x0, 0, LEVELLER.z0], [APRON.x1, LEVELLER.top, LEVELLER.z1], mats.frameSteel, 'dock_leveller', 'metal', { cast: true, nav: 'obstacle' });
  for (let k = 0; k < 8; k++) pbox('n', 'paint', k % 2 === 0 ? 0xc8a820 : 0x20242a, [APRON.x0 + (k * (APRON.x1 - APRON.x0)) / 8, 0, LEVELLER.z0 - 0.1], [APRON.x0 + ((k + 1) * (APRON.x1 - APRON.x0)) / 8, 0.002, LEVELLER.z0 - 0.01]);
  for (const x of [15.9, 17.2, 18.5]) pbox('n', 'rubber', 0x24282c, [x - 0.14, 0.12, LEVELLER.z1], [x + 0.14, 0.42, LEVELLER.z1 + 0.05]);
  // The yard under the lip (never reached): wet tarmac, a fence, stacked containers against the sky, far lamps.
  pbox('n', 'paint', 0x1a2026, [APRON.x0 - 9, YARD.y - 0.02, APRON.z1], [APRON.x1 + 9, YARD.y, YARD.z1]);
  pbox('n', 'paint', 0x262c32, [APRON.x0 - 9, YARD.y, APRON.z1], [APRON.x1 + 9, 0, APRON.z1 + 0.02]);
  // Flat far shapes: `glow` holds a dull, even tone in the dark, where a lit paint would drop to black.
  for (const [x0, x1, y0, y1, c] of [[7, 12.6, YARD.y, 1.5, 0x18222a], [13.2, 18.8, YARD.y, 1.5, 0x20282e], [13.4, 17.6, 1.5, 4.1, 0x161e26], [19.6, 25.4, YARD.y, 1.5, 0x1a2430]] as const) {
    pbox('n', 'glow', c, [x0, y0, 30.0], [x1, y1, 32.4]);
    for (let x = x0 + 0.5; x < x1; x += 0.6) pbox('n', 'glow', c + 0x060606, [x, y0 + 0.06, 29.98], [x + 0.2, y1 - 0.06, 30.0]);
  }
  for (let x = 6; x < 28; x += 2.4) pcyl('n', 'glow', 0x2a3438, [x, YARD.y, 27.4], [x, 0.9, 27.4], 0.03, 6);
  pbox('n', 'glow', 0x2a3438, [6, 0.86, 27.38], [27, 0.9, 27.42]);
  for (const [x, y] of [[10.2, 3.2], [24.6, 2.6], [16.4, 5.0]] as const) psph('n', 'glow', 0xcfe0ff, [x, y, 32.5], 0.09, 8);
  const skyTex = makeYardSky();
  const skyMat = kit.track(new THREE.MeshBasicMaterial({ map: skyTex, fog: false }));
  const skyGeo = new THREE.PlaneGeometry(44, 16);
  skyGeo.rotateY(Math.PI);
  K.geosOwn.push(skyGeo);
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.name = 'kujo_yard_sky';
  sky.position.set(17.2, 5.0, YARD.z1);
  sky.userData['reflectCard'] = false;
  root.add(sky);
  // The leveller's edge: a hazard band along its top, two hinge lugs at its foot.
  for (let k = 0; k < 12; k++) pbox('n', 'paint', k % 2 === 0 ? 0xc8a820 : 0x20242a, [APRON.x0 + (k * (APRON.x1 - APRON.x0)) / 12, LEVELLER.top - 0.1, LEVELLER.z0 - 0.004], [APRON.x0 + ((k + 1) * (APRON.x1 - APRON.x0)) / 12, LEVELLER.top - 0.02, LEVELLER.z0]);
  for (const x of [16.1, 18.3]) pbox('n', 'metal', 0x4a5258, [x - 0.12, 0, LEVELLER.z0 - 0.05], [x + 0.12, 0.07, LEVELLER.z0]);

  // ---- The vestibule: the staff's way out, a closed steel front door, suits on a rail, boots on a rack.
  box([VESTIBULE.x0, 0, 12.4], [VESTIBULE.x0 + 0.04, 2.1, 13.4], mats.cabinetPaint, 'front_door', null);
  pbox('n', 'metal', 0xa8b2b8, [VESTIBULE.x0 + 0.04, 1.0, 13.2], [VESTIBULE.x0 + 0.08, 1.06, 13.32]);
  pcyl('n', 'metal', 0x9aa4aa, [8.0, 1.75, 14.28], [8.9, 1.75, 14.28], 0.012, 6);
  for (const x of [8.15, 8.45, 8.75]) {
    pbox('n', 'cloth', 0xc8c030, [x - 0.11, 0.55, 14.2], [x + 0.11, 1.68, 14.36]);
    pbox('n', 'rubber', 0x2a2e33, [x - 0.08, 0, 14.22], [x + 0.08, 0.1, 14.36]);
  }

  // ---- Up the wall to the tray: route C's crates against R4, the cable drum on R4's end.
  box([STEP_LO.x0, 0, STEP_LO.z0], [STEP_LO.x1, STEP_LO.top, STEP_LO.z1], kit.surface({ color: 0x4a6a8a, roughness: 0.6 }), 'crate_c_lo', 'wood', { cast: true });
  box([STEP_HI.x0, 0, STEP_HI.z0], [STEP_HI.x1, STEP_HI.top, STEP_HI.z1], kit.surface({ color: 0x3a5a7a, roughness: 0.6 }), 'crate_c_hi', 'wood', { cast: true });
  for (const c of [STEP_LO, STEP_HI]) {
    pbox('n', 'plastic', 0x2c3e52, [c.x0 - 0.004, c.top - 0.05, c.z0 - 0.004], [c.x1 + 0.004, c.top - 0.03, c.z1 + 0.004]);
    pbox('n', 'plastic', 0x2c3e52, [c.x0 - 0.004, 0, c.z0 - 0.004], [c.x1 + 0.004, 0.03, c.z1 + 0.004]);
  }
  pcyl('h', 'paint', 0x3a4a5a, [DRUM.x0 + 0.02, RACK_TOP, (DRUM.z0 + DRUM.z1) / 2], [DRUM.x1 - 0.02, RACK_TOP, (DRUM.z0 + DRUM.z1) / 2], 0.002, 6);
  box([DRUM.x0, RACK_TOP, DRUM.z0], [DRUM.x1, DRUM.top, DRUM.z1], kit.surface({ color: 0x5a646c, roughness: 0.6, metalness: 0.3 }), 'cable_drum', 'metal', { cast: true });

  // ---- The security office: the desk over the bundle, the wall of monitors, the stand, a filing cabinet, a chair.
  box([DESK.x0, DESK.top - 0.03, DESK.z0], [DESK.x1, DESK.top, DESK.z1], mats.cabinetPaint, 'office_desk', 'wood');
  for (const z of [DESK.z0, DESK.z1 - 0.03]) box([DESK.x0, 0, z], [DESK.x1 - 0.03, DESK.top - 0.03, z + 0.03], mats.cabinetPaint, 'office_desk_end', 'metal');
  pbox('o', 'metal', 0x4a5258, [DESK.x0, DESK.top - 0.1, DESK.z0 + 0.03], [DESK.x0 + 0.02, DESK.top - 0.03, DESK.z1 - 0.03]);
  // On the desk: a keyboard, a mug, a clipboard, a phone, loose sheets.
  pbox('o', 'plastic', 0x24282c, [9.5, DESK.top, 8.2], [9.68, DESK.top + 0.02, 8.68]);
  for (let k = 0; k < 7; k++) pbox('o', 'plastic', 0x3a4046, [9.52, DESK.top + 0.02, 8.23 + k * 0.062], [9.66, DESK.top + 0.024, 8.28 + k * 0.062]);
  pcyl('o', 'enamel', 0xd8dcdc, [9.62, DESK.top, 7.82], [9.62, DESK.top + 0.09, 7.82], 0.04, 12);
  pbox('o', 'plastic', 0x30363c, [9.45, DESK.top, 9.1], [9.68, DESK.top + 0.05, 9.32]);
  pbox('o', 'paper', 0xeceae2, [9.6, DESK.top, 7.35], [9.82, DESK.top + 0.004, 7.66], [0, 0.2, 0]);
  pbox('o', 'paint', 0x6b4a2c, [9.28, DESK.top, 7.42], [9.52, DESK.top + 0.006, 7.72]);
  // The filing cabinet in the corner, its drawers' fronts and handles.
  box([OFFICE.x0 + 0.02, 0, 10.4], [9.75, 1.32, 10.98], mats.cabinetPaint, 'office_cabinet', 'metal', { cast: true });
  for (let k = 0; k < 4; k++) {
    pbox('o', 'paint', 0xb4bec4, [9.75, 0.06 + k * 0.32, 10.44], [9.758, 0.34 + k * 0.32, 10.94]);
    pbox('o', 'metal', 0x8a9298, [9.758, 0.2 + k * 0.32, 10.62], [9.77, 0.22 + k * 0.32, 10.76]);
  }
  // The chair (its seat out of the rat's way on a five star foot), a waste bin, a wall clock with no numerals, a fan heater's cord.
  pcyl('o', 'metal', 0x4a5258, [10.45, 0.05, 8.4], [10.45, 0.44, 8.4], 0.022, 8);
  pcyl('o', 'cloth', 0x30383e, [10.45, 0.44, 8.4], [10.45, 0.5, 8.4], 0.2, 16);
  pbox('o', 'cloth', 0x30383e, [10.62, 0.52, 8.22], [10.67, 0.98, 8.58], [0, 0, 0.1]);
  for (let k = 0; k < 5; k++) {
    const a = (k * Math.PI * 2) / 5;
    pbox('o', 'metal', 0x4a5258, [10.45 - 0.2, 0.05, 8.4 - 0.016], [10.45 + 0.2, 0.08, 8.4 + 0.016], [0, a, 0]);
  }
  cylCol([10.45, 0, 8.4], [10.45, 0.1, 8.4], 0.03, 'office_chair', 'metal');
  pcyl('o', 'plastic', 0x4a5258, [10.4, 0, 10.7], [10.4, 0.3, 10.7], 0.12, 14, 0.14);
  colliders.push({ shape: 'cylinder', pos: [10.4, 0.15, 10.7], halfHeight: 0.15, radius: 0.14, tag: 'office_bin', surface: 'metal' });
  pcyl('o', 'paint', 0xe6e8e8, [12.2, 2.1, W_N.z0 - 0.03], [12.2, 2.1, W_N.z0], 0.14, 20);
  pbox('o', 'metal', 0x202428, [12.195, 2.1, W_N.z0 - 0.034], [12.205, 2.2, W_N.z0 - 0.03]);
  pbox('o', 'metal', 0x202428, [12.2, 2.095, W_N.z0 - 0.034], [12.28, 2.105, W_N.z0 - 0.03]);
  // The screens: one merged quad list on the atlas, a practical's glow; black housings and a rail on the west wall.
  const { tex: feedTex, px: feedPx } = makeFeedAtlas();
  const feedMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x060c0e, emissive: 0xffffff, emissiveMap: feedTex, emissiveIntensity: 1.25, roughness: 0.25 }));
  K.practicals.push({ material: feedMat, emissiveBase: 1.25, minOn: 1 });
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  let cell = 0;
  const screen = (c: V3, u: V3, n: V3, w: number, h: number): void => {
    const base = pos.length / 3;
    const cu = (cell % ATLAS.cols) / ATLAS.cols;
    const cv = (Math.floor(cell / ATLAS.cols) % ATLAS.rows) / ATLAS.rows;
    cell = (cell + 1) % (ATLAS.cols * ATLAS.rows);
    for (const [su, sv] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const) {
      pos.push(c[0] + u[0] * su * w, c[1] + sv * h, c[2] + u[2] * su * w);
      nor.push(n[0], n[1], n[2]);
      uvs.push(cu + (su + 0.5) / ATLAS.cols, cv + (sv + 0.5) / ATLAS.rows);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const xs = OFFICE.x0 + 0.075;
  for (const y of SCREEN.ys) {
    for (const z of SCREEN.zs) {
      pbox('o', 'plastic', 0x20262a, [OFFICE.x0 + 0.01, y - SCREEN.h / 2 - 0.02, z - SCREEN.w / 2 - 0.015], [xs - 0.002, y + SCREEN.h / 2 + 0.02, z + SCREEN.w / 2 + 0.015]);
      screen([xs, y, z], [0, 0, -1], [1, 0, 0], SCREEN.w, SCREEN.h);
    }
  }
  pbox('o', 'metal', 0x4a5258, [OFFICE.x0, 1.27, 7.4], [OFFICE.x0 + 0.02, 1.3, 9.1]);
  // A fat cable run down from the wall of monitors behind the desk to the bundle's junction box.
  pcyl('o', 'rubber', 0x2a2e33, [OFFICE.x0 + 0.015, 0.1, 8.1], [OFFICE.x0 + 0.015, 0.9, 8.1], 0.009, 6);
  // The stand: top shelf (route C's landing), post and foot plate (the pole), a strut to the wall, its two screens under the shelf.
  box([STAND.x0, STAND.top - 0.02, STAND.z0], [STAND.x1, STAND.top, STAND.z1], mats.frameSteel, 'stand_shelf', 'metal');
  pcyl('o', 'metal', 0x6c767c, [STAND_POLE.x, 0, STAND_POLE.z], [STAND_POLE.x, STAND_POLE.top, STAND_POLE.z], STAND_POLE.r, 10);
  pbox('o', 'metal', 0x4a5258, [STAND_POLE.x - 0.16, 0, STAND_POLE.z - 0.16], [STAND_POLE.x + 0.16, 0.012, STAND_POLE.z + 0.16]);
  // P6-017's rule for a pole: thinner than it is drawn, the rat comes off its foot beside it.
  cylCol([STAND_POLE.x, 0, STAND_POLE.z], [STAND_POLE.x, STAND_POLE.top, STAND_POLE.z], 0.006, 'monitor_stand', 'metal');
  // The post's braces to the shelf: a V on each side of the rat's line (P6-054: a bar straight to the shelf ran through him on the climb).
  for (const s of [-1, 1]) {
    pcyl('o', 'metal', 0x6c767c, [STAND_POLE.x, STAND.top - 0.03, STAND_POLE.z + s * 0.018], [STAND.x0 + 0.03, STAND.top - 0.03, STAND_POLE.z + s * 0.12], 0.008, 6);
    pcyl('o', 'metal', 0x6c767c, [STAND_POLE.x, 1.44, STAND_POLE.z + s * 0.018], [STAND.x0 + 0.03, STAND.top - 0.03, STAND_POLE.z + s * 0.12], 0.008, 6);
  }
  pbox('o', 'metal', 0x6c767c, [STAND.x1 - 0.03, 0, 10.36], [STAND.x1, STAND.top - 0.02, 10.4]);
  pbox('o', 'plastic', 0x20262a, [STAND.x0 + 0.02, 1.0, STAND.z0 + 0.02], [STAND.x1 - 0.02, 1.34, STAND.z0 + 0.1]);
  screen([(STAND.x0 + STAND.x1) / 2, 1.17, STAND.z0 + 0.016], [1, 0, 0], [0, 0, -1], 0.38, 0.28);
  // The screens' mesh (its own winding faces its normal), and a door leaf stood open against the wall.
  const screenGeo = new THREE.BufferGeometry();
  screenGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  screenGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  screenGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  screenGeo.setIndex(idx);
  K.geosOwn.push(screenGeo);
  const screens = new THREE.Mesh(screenGeo, feedMat);
  screens.name = 'kujo_office_screens';
  screens.userData['reflectCard'] = false;
  feedMat.side = THREE.DoubleSide;
  machines.add(screens);

  // ---- The service corridor: the sprinkler riser and its branch under the roof, a pressure gauge, a pump tank, the pipe racks.
  const pipe = (a: V3, b: V3, r: number, color = 0x9c362a): void => pcyl('o', 'enamel', color, a, b, r, 10);
  const wy = 1.62;
  pipe([10.6, 0, PLANT.z0 + 0.09], [10.6, H - 0.2, PLANT.z0 + 0.09], 0.05);
  pipe([10.6, H - 0.2, PLANT.z0 + 0.09], [14.8, H - 0.2, PLANT.z0 + 0.09], 0.04);
  pipe([12.03, 2.0, PLANT.z0 + 0.032], [12.03, H - 0.2, PLANT.z0 + 0.032], 0.03);
  for (const z of [0.5, 1.4, 2.3]) pipe([9.3, H - 0.55, z], [14.9, H - 0.55, z], 0.02, 0x6c767c);
  for (const x of [10.6]) for (const y of [0.9, wy]) pcyl('o', 'metal', 0x5a5e62, [x, y - 0.02, PLANT.z0 + 0.09], [x, y + 0.02, PLANT.z0 + 0.09], 0.062, 10);
  pcyl('o', 'metal', 0xc8ccc8, [11.4, 1.3, PLANT.z0 + 0.008], [11.4, 1.3, PLANT.z0 + 0.03], 0.075, 16);
  pcyl('o', 'paint', 0xe8e8e0, [11.4, 1.3, PLANT.z0 + 0.03], [11.4, 1.3, PLANT.z0 + 0.034], 0.066, 16);
  pbox('o', 'metal', 0x202428, [11.396, 1.3, PLANT.z0 + 0.034], [11.404, 1.36, PLANT.z0 + 0.037]);
  pcyl('o', 'enamel', 0x4a6a8a, [9.9, 0, 2.1], [9.9, 1.5, 2.1], 0.4, 20);
  psph('o', 'enamel', 0x4a6a8a, [9.9, 1.5, 2.1], 0.4, 14, [1, 0.45, 1]);
  pcyl('o', 'metal', 0x6c767c, [9.9, 1.6, 2.1], [9.9, H - 0.55, 2.1], 0.03, 8);
  colliders.push({ shape: 'cylinder', pos: [9.9, 0.8, 2.1], halfHeight: 0.8, radius: 0.4, tag: 'plant_tank', surface: 'metal' });
  box([13.1, 0, PLANT.z0 + 0.02], [14.4, 0.7, PLANT.z0 + 0.6], mats.cabinetPaint, 'plant_pump', 'metal', { cast: true });
  pbox('o', 'metal', 0x2e3438, [13.25, 0.15, PLANT.z0 + 0.6], [14.25, 0.55, PLANT.z0 + 0.604]);
  for (let k = 0; k < 5; k++) pbox('o', 'metal', 0x6c767c, [13.3, 0.2 + k * 0.07, PLANT.z0 + 0.604], [14.2, 0.215 + k * 0.07, PLANT.z0 + 0.61]);

  // ---- The doors off the corridor's east end: a steel frame and the leaf stood open.
  for (const [zw, leaf] of [[OFFICE.z0, 1], [PLANT.z1, -1]] as const) {
    const lv = 'o' as const;
    const zo = leaf > 0 ? zw : zw - 0.03;
    pbox(lv, 'metal', 0x9aa4aa, [SERVICE_DOOR.x0 - 0.05, 0, zo], [SERVICE_DOOR.x0, SERVICE_DOOR.h, zo + 0.03]);
    pbox(lv, 'metal', 0x9aa4aa, [SERVICE_DOOR.x1, 0, zo], [SERVICE_DOOR.x1 + 0.05, SERVICE_DOOR.h, zo + 0.03]);
    pbox(lv, 'metal', 0x9aa4aa, [SERVICE_DOOR.x0 - 0.05, SERVICE_DOOR.h, zo], [SERVICE_DOOR.x1 + 0.05, SERVICE_DOOR.h + 0.05, zo + 0.03]);
    const zL = leaf > 0 ? zw + 0.03 : zw - 0.03 - (SERVICE_DOOR.x1 - SERVICE_DOOR.x0);
    box([SERVICE_DOOR.x1 + 0.0, 0.01, zL], [SERVICE_DOOR.x1 + 0.04, SERVICE_DOOR.h - 0.02, zL + (SERVICE_DOOR.x1 - SERVICE_DOOR.x0)], mats.cabinetPaint, 'service_door_leaf', 'metal');
  }
  // The conduit bracket over the floor slot and the slot's dark frame on both faces of the wall.
  for (const z of [W_N.z0 - 0.012, W_N.z1]) {
    pbox('o', 'metal', 0x4a5258, [SLOT.x0 - 0.02, SLOT.h, z], [SLOT.x1 + 0.02, SLOT.h + 0.02, z + 0.012]);
    pbox('o', 'metal', 0x4a5258, [SLOT.x0 - 0.02, 0, z], [SLOT.x0, SLOT.h, z + 0.012]);
    pbox('o', 'metal', 0x4a5258, [SLOT.x1, 0, z], [SLOT.x1 + 0.02, SLOT.h, z + 0.012]);
  }
  pcyl('o', 'metal', 0x6c767c, [SLOT.x0 + 0.1, SLOT.h + 0.02, W_N.z0 - 0.02], [SLOT.x0 + 0.1, 1.0, W_N.z0 - 0.02], 0.012, 6);

  // ---- The staff's sliding door (a runtime collider: walkers go through it, the navmesh keeps its way).
  const leafW = HALL_DOOR.x1 - HALL_DOOR.x0;
  const leafGeo = new THREE.BoxGeometry(leafW, HALL_DOOR.h, 0.04);
  K.geosOwn.push(leafGeo);
  const leaf = new THREE.Mesh(leafGeo, mats.cabinetPaint);
  leaf.name = 'kujo_hall_door';
  leaf.position.set((HALL_DOOR.x0 + HALL_DOOR.x1) / 2, HALL_DOOR.h / 2, DOOR_Z);
  leaf.castShadow = K.shadowsOn;
  leaf.receiveShadow = true;
  root.add(leaf);
  pbox('n', 'metal', 0x9aa4aa, [HALL_DOOR.x0 - 1.0, HALL_DOOR.h, W_N.z1], [HALL_DOOR.x1 + 0.06, HALL_DOOR.h + 0.08, W_N.z1 + 0.05]);
  pbox('n', 'metal', 0x9aa4aa, [HALL_DOOR.x1, 0, W_N.z1], [HALL_DOOR.x1 + 0.06, HALL_DOOR.h, W_N.z1 + 0.05]);
  const doorColliders: ColliderDesc[] = [boxFromBounds([HALL_DOOR.x0, 0, DOOR_Z - 0.03], [HALL_DOOR.x1, HALL_DOOR.h, DOOR_Z + 0.03], { tag: HALL_DOOR_ID, surface: 'metal' })];
  const door = new AutoDoor(HALL_DOOR_SPEC);
  let api: RegionPhysicsApi | null = null;
  let doorBy: string | null = null;

  // ---- Small things where a rat looks: the floor views' rule (a small prop within 2 m).
  place('paper_scrap', 11.2, 0, 7.3, 0.7);
  place('rubber_band', 13.0, 0, 9.8, 1.4);
  place('paper_ball', 10.1, 0, 9.9, 0.4);
  place('cable_coil', 14.3, 0, 7.1, 2.1);
  place('paper_scrap', 11.2, 0, 1.5, 1.1);
  place('rubber_band', 12.9, 0, 2.2, 0.3);
  place('cable_coil', 14.6, 0, 1.9, 0.9);
  place('paper_scrap', 14.0, 0, 12.7, 0.5);
  place('rubber_band', 14.4, 0, 15.3, 1.8);
  place('paper_scrap', 18.6, 0, 14.2, 2.2);
  place('rubber_band', 16.4, 0, 12.2, 0.9);
  place('paper_ball', 19.8, 0, 16.4, 1.3);
  place('paper_scrap', 23.4, 0, 12.9, 0.3);
  place('rubber_band', 21.9, 0, 12.4, 1.6);
  place('paper_scrap', 16.4, 0, 18.2, 0.8);
  place('rubber_band', 18.5, 0, 18.7, 2.0);
  place('paper_scrap', 17.8, 0, 20.9, 1.0);
  place('rubber_band', 16.1, 0, 9.6, 0.4);
  place('paper_scrap', 19.2, RACK_TOP, 10.55, 1.2);
  place('rubber_band', 14.7, STAND.top, 10.45, 0.6);

  // ---- The office's feed goes to snow when its cameras fog (the koban's static, `camera:blind`).
  let blind = false;
  let frame = -1;
  /** P6-022: M44's opening feed: the clean cells, the time it started (sim s), its frame. */
  const clean = feedPx.slice();
  let roll: { from: number | null; frame: number } | null = null;
  let northCull: readonly THREE.Mesh[] = [];
  let officeCull: readonly THREE.Mesh[] = [];
  let northOn = true;
  let officeOn = true;
  const showNorth = (on: boolean): void => {
    if (on === northOn) return;
    northOn = on;
    for (const m of northCull) m.visible = on;
    belts.visible = on;
    leaf.visible = on;
  };
  const showOffice = (on: boolean): void => {
    if (on === officeOn) return;
    officeOn = on;
    for (const m of officeCull) m.visible = on;
    machines.visible = on;
  };
  for (const o of [belts, machines, leaf]) o.userData[RENDER_CULL] = true;
  let feet: Vec3Tuple | null = null;

  return {
    set,
    conveyor,
    update(simTime, dt, camera) {
      set.update(simTime, dt);
      conveyor.update(simTime, feet, dt);
      leaf.position.x = (HALL_DOOR.x0 + HALL_DOOR.x1) / 2 - door.open * (leafW - 0.04);
      if (camera) {
        // The walls hide these rooms from the rest: a merged builder draws whole, so each goes with its rooms.
        showNorth(camera.z > 11 || (camera.z > 6.5 && camera.x > CAGES_WEST));
        showOffice(camera.x > 9.1 && camera.x < 16.6 && camera.z < 11.2);
        if (blind && officeOn) {
          const f = Math.floor(simTime * 12);
          if (f !== frame) {
            frame = f;
            writeStatic(feedPx, ATLAS.w, ATLAS.h, f);
            feedTex.needsUpdate = true;
          }
        } else if (roll && !blind && officeOn) {
          roll.from ??= simTime;
          const k = (simTime - roll.from) / TROLLEY_FEED.seconds;
          const f = Math.floor((simTime - roll.from) * TROLLEY_FEED.fps);
          if (f !== roll.frame) {
            roll.frame = f;
            feedPx.set(clean);
            if (k >= 1) roll = null;
            else {
              const cw = ATLAS.w / ATLAS.cols;
              const ch = ATLAS.h / ATLAS.rows;
              for (const c of TROLLEY_FEED.cells) drawTrolley(feedPx, (c % ATLAS.cols) * cw, Math.floor(c / ATLAS.cols) * ch, cw, ch, k);
            }
            feedTex.needsUpdate = true;
          }
        }
      }
    },
    rollOut(on) {
      roll = on ? { from: null, frame: -1 } : null;
      if (!on) {
        feedPx.set(clean);
        feedTex.needsUpdate = true;
      }
    },
    flash(level) {
      skyMat.color.setScalar(1 + level * 5);
    },
    onPhysics(a) {
      api = a;
      set.onPhysics(a);
      door.reset();
      a.addStatics(doorColliders);
      a.bus.on('camera:blind', (e) => {
        if (e.feed === 'sprinklers') blind = true;
      });
    },
    step(dt, humans, rat) {
      feet = rat;
      set.step(dt, rat);
      const s = door.step(dt, humans, rat);
      if (s.changed && api) {
        if (s.changed === 'open') api.removeStatics(HALL_DOOR_ID);
        else api.addStatics(doorColliders);
        doorBy = s.by;
        api.bus.emit('world:door', { id: HALL_DOOR_ID, open: s.changed === 'open', by: s.by ?? 'none', pos: [leaf.position.x, 1, DOOR_Z] });
      }
    },
    adopt(north, office) {
      northCull = north;
      officeCull = office;
      for (const m of [...north, ...office]) m.userData[RENDER_CULL] = true;
    },
    info: () => ({ conveyor: { id: BELT.id, a: BELT.a, b: BELT.b, top: BELT.top, halfWidth: BELT.halfWidth, speed: beltSpeed(BELT), rubber: Number(conveyor.offset().toFixed(3)) }, door: { open: Number(door.open.toFixed(3)), passable: door.passable, by: doorBy, opens: door.opens }, feedBlind: blind, drawn: { north: northOn, office: officeOn } }),
    dispose() {
      conveyor.dispose();
      set.dispose();
      feedTex.dispose();
      skyTex.dispose();
    },
  };
}

/** The camera's x past which the north aisle can see the belt's head (the cage room's west wall, a door's width in). */
const CAGES_WEST = 15.0;
