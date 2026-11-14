import * as THREE from 'three';
import type { V3, PartBuilder } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import type { Surface } from '../../../systems/noise';
import { HALF_PI, HUT, PARAPET, ROOF_A, ROOF_B, ROOF_C, ROOFTOPS_PUDDLES, STAND } from './layout';

/**
 * P7-276 the rooftops' small things (docs/environment_audit.md, Rooftops richness): the parapets were long, bare, clean
 * bands of concrete at rat height and roofs B and C open floors. Dressed along the parapets' feet (conduit on clips, a
 * galvanised water pipe on stand offs, scuppers with their lead aprons and rust runs, tar repairs, dry tide rings where the
 * rain stands), the stair hut's smoking corner (a stool, a can ashtray, a broom, a yellow bucket, a meter box, its pour
 * joints and tie holes), roof B's plant pots on the east coping and a potting corner, a green hose by the tank, a blue
 * tarp held down by bricks on roof C, bird droppings round the antenna and the tank. Colour at rat height: the blue tarp,
 * the yellow bucket and grip sleeves, the green pots, hose and broom.
 *
 * Mostly render only (parts on the region's builders, decals): nothing stands out over 0.35 m on a gap face, none of it near
 * the cable bridge (z 10) or the crossing board (z 12.8). The few solids (the stool, the bucket, the broom's head, the
 * detergent bottle, the potting corner, the hose coil, the tarp's heap) have colliders and a hole in the cat nav
 * (`DRESS_HOLES`, `catNav.ts`), off every route and mission path (`m22Routes`, `m50Routes`, `rooftops_routes.js`).
 */

export type DressLvl = 'a' | 'b' | 's';

export interface DressOut {
  pbox(lv: DressLvl, mat: PropMatId, color: number, min: V3, max: V3): void;
  pcyl(lv: DressLvl, mat: PropMatId, color: number, a: V3, b: V3, r: number, seg?: number): void;
  psph(lv: DressLvl, mat: PropMatId, color: number, at: V3, r: number, seg?: number): void;
  /** The builders with their floors at world y 0 (roofs A, C, D) and roof B's (local y = world y - ROOF_B.y). */
  pa: PartBuilder;
  pbB: PartBuilder;
  col(min: V3, max: V3, tag: string, surface?: Surface): void;
  place: Placement[];
  smalls: Placement[];
  decals: DecalPlacement[];
}

type R2 = { min: [number, number]; max: [number, number] };
const rect = (x0: number, z0: number, x1: number, z1: number): R2 => ({ min: [x0, z0], max: [x1, z1] });

/** The stair hut's smoking corner north of its door, the yellow bucket at its south east corner. */
export const HUT_CORNER = { stool: [3.12, 7.12] as const, broom: { x: 3.0, z: 7.47 }, bucket: { x: 2.98, z: 4.83, r: 0.13, h: 0.26 } } as const;
/** Roof B: the potting corner on the open floor and the green hose coiled by the tank stand. */
export const POTTING = { x0: 12.15, x1: 12.85, z0: 2.35, z1: 2.95 } as const;
export const HOSE = { x: 12.68, z: 6.5, r: 0.16 } as const;
/** Roof C: the blue tarp over a heap of old boards, held down by bricks. */
export const TARP = { x0: 21.05, x1: 22.15, z0: 4.2, z1: 5.25, h: 0.22 } as const;
/** Roof A: the empty detergent bottle by the crate stair. */
export const BOTTLE = { x: 2.42, z: 10.72, r: 0.055, h: 0.21 } as const;

/** The cat nav's holes for the dressing's solids, per roof floor. */
export const DRESS_HOLES: { a: R2[]; b: R2[]; c: R2[] } = {
  a: [
    rect(HUT.x1, 6.85, 3.32, HUT.z1 + 0.02),
    rect(HUT_CORNER.bucket.x - 0.15, HUT_CORNER.bucket.z - 0.15, HUT_CORNER.bucket.x + 0.15, HUT.z0),
    rect(BOTTLE.x - 0.08, BOTTLE.z - 0.08, BOTTLE.x + 0.08, BOTTLE.z + 0.08),
  ],
  b: [rect(POTTING.x0, POTTING.z0, POTTING.x1, POTTING.z1), rect(HOSE.x - HOSE.r, STAND.z0 - 0.04, STAND.x0 + 0.1, HOSE.z + HOSE.r)],
  c: [rect(TARP.x0 - 0.06, TARP.z0 - 0.06, TARP.x1 + 0.06, TARP.z1 + 0.06)],
};

/** Scuppers: [level, the face's axis ('x': a face along x at z = face), the face's inner coordinate, along, inward sign, floor y, already cut]. */
type Scupper = readonly [DressLvl, 'x' | 'z', number, number, 1 | -1, number, boolean];
const T = PARAPET.t;
export const SCUPPERS: ReadonlyArray<Scupper> = [
  // The four cut in P7-177 (south faces): roof A twice, roof B, roof C.
  ['a', 'x', T, 7.6, 1, 0, true],
  ['a', 'x', T, 3.2, 1, 0, true],
  ['b', 'x', T, 14.2, 1, ROOF_B.y, true],
  ['a', 'x', T, 21.0, 1, 0, true],
  // P7-276: roof A's north (under the canopy) and east (onto roof B), roof C's north and east (over the gap).
  ['a', 'x', ROOF_A.z1 - T, 3.0, -1, 0, false],
  ['a', 'z', ROOF_A.x1 - T, 6.4, -1, 0, false],
  ['a', 'x', ROOF_C.z1 - T, 20.4, -1, 0, false],
  ['a', 'z', ROOF_C.x1 - T, 4.0, -1, 0, false],
];

/** Builds the dressing; returns the pieces drawn (`region('rooftopsDress')`). */
export function dressRooftops(o: DressOut, v: { dry: boolean }): number {
  let n = 0;
  const box = (lv: DressLvl, mat: PropMatId, color: number, min: V3, max: V3): void => {
    o.pbox(lv, mat, color, [Math.min(min[0], max[0]), Math.min(min[1], max[1]), Math.min(min[2], max[2])], [Math.max(min[0], max[0]), Math.max(min[1], max[1]), Math.max(min[2], max[2])]);
    n++;
  };
  const cyl = (lv: DressLvl, mat: PropMatId, color: number, a: V3, b: V3, r: number, seg = 8): void => {
    o.pcyl(lv, mat, color, a, b, r, seg);
    n++;
  };
  const sph = (lv: DressLvl, mat: PropMatId, color: number, at: V3, r: number, seg = 8): void => {
    o.psph(lv, mat, color, at, r, seg);
    n++;
  };
  const dg = (id: string, x: number, y: number, z: number, yaw: number, scale: number, extra: Partial<DecalPlacement> = {}): void => {
    o.decals.push({ id, pos: [x, y + 0.002, z], yaw, scale, orient: 'ground', ...extra });
  };
  /**
   * A dry tide mark where water stood (`size` m across): two faint rings, the last puddle's and a smaller older one off
   * centre, so it never reads as one drawn circle.
   */
  const tide = (x: number, y: number, z: number, seed: number, size: number): void => {
    const s = size / 0.09;
    dg('decal_water_ring', x, y, z, seed, s, { tint: 0xc8c0b0, opacity: 0.26 });
    dg('decal_water_ring', x + 0.06 * Math.sin(seed * 3.1) * size, y, z + 0.06 * Math.cos(seed * 2.3) * size, seed + 2.2, s * 0.72, { tint: 0xc8c0b0, opacity: 0.2 });
  };
  /** A point `d` metres in from a parapet's inner face (`axis` 'x': the face runs along x at z = `face`). */
  const at = (axis: 'x' | 'z', face: number, inward: number, u: number, y: number, d: number): V3 => (axis === 'x' ? [u, y, face + inward * d] : [face + inward * d, y, u]);
  const fbox = (lv: DressLvl, mat: PropMatId, color: number, axis: 'x' | 'z', face: number, inward: number, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number): void =>
    box(lv, mat, color, at(axis, face, inward, u0, y0, d0), at(axis, face, inward, u1, y1, d1));

  // ---- Conduit at the parapets' feet: grey PVC on saddle clips every half metre, into a pull box where it ends.
  const CONDUIT = 0x8e918c;
  const conduit = (lv: DressLvl, axis: 'x' | 'z', face: number, inward: number, u0: number, u1: number, y0: number, box0 = false, box1 = false): void => {
    const r = 0.011;
    const y = y0 + 0.24;
    const d = 0.016 + r;
    cyl(lv, 'paint', CONDUIT, at(axis, face, inward, u0, y, d), at(axis, face, inward, u1, y, d), r, 6);
    const lo = Math.min(u0, u1);
    const hi = Math.max(u0, u1);
    for (let u = lo + 0.25; u < hi - 0.1; u += 0.5) fbox(lv, 'paint', 0x7a7c78, axis, face, inward, u - 0.009, u + 0.009, y - r - 0.004, y + r + 0.004, 0, d + r + 0.003);
    for (const [u, on] of [[u0, box0], [u1, box1]] as const) {
      if (!on) continue;
      fbox(lv, 'paint', 0x9a9c96, axis, face, inward, u - 0.07, u + 0.07, y - 0.07, y + 0.06, 0, 0.055);
      fbox(lv, 'paint', 0x7e807a, axis, face, inward, u - 0.06, u + 0.06, y - 0.06, y + 0.05, 0.055, 0.058);
    }
  };
  // ---- A galvanised water pipe on stand offs a hand off the floor (pale paint: metal reads black under the day sky).
  const GALV = 0xb4b8b2;
  const pipe = (lv: DressLvl, axis: 'x' | 'z', face: number, inward: number, u0: number, u1: number, y0: number, first = 0.35): void => {
    const r = 0.018;
    const y = y0 + 0.12;
    const d = 0.05 + r;
    cyl(lv, 'paint', GALV, at(axis, face, inward, u0, y, d), at(axis, face, inward, u1, y, d), r, 8);
    const lo = Math.min(u0, u1);
    const hi = Math.max(u0, u1);
    for (let u = lo + first; u < hi - 0.15; u += 0.8) {
      fbox(lv, 'paint', 0x8a8c88, axis, face, inward, u - 0.02, u + 0.02, y0, y - r, d - 0.025, d + 0.025);
      fbox(lv, 'paint', 0x9a9c98, axis, face, inward, u - 0.012, u + 0.012, y - r - 0.004, y + r + 0.004, d - r - 0.004, d + r + 0.004);
    }
  };

  // Roof A: south (round the ladder's gap into the outdoor unit), west up to the hut, east north of the break, north under
  // the canopy; the water pipe from the units round the south east corner to a valve by the blocks.
  conduit('a', 'z', T, 1, T + 0.027, HUT.z0 - 0.005, 0);
  conduit('a', 'x', T, 1, T + 0.027, 1.66, 0);
  sph('a', 'paint', CONDUIT, [T + 0.027, 0.24, T + 0.027], 0.013, 6);
  conduit('a', 'x', T, 1, 2.34, 4.26, 0, false, true);
  // The conduit's flexible tail from the pull box into the first unit's side.
  cyl('a', 'rubber', 0x3a3c3e, [4.33, 0.22, 0.27], [4.41, 0.3, 0.32], 0.009, 5);
  conduit('a', 'z', ROOF_A.x1 - T, -1, 4.6, 8.9, 0, false, true);
  conduit('a', 'x', ROOF_A.z1 - T, -1, 1.05, 5.15, 0, true, false);
  pipe('a', 'x', T, 1, 6.45, ROOF_A.x1 - T - 0.068, 0, 0.5);
  pipe('a', 'z', ROOF_A.x1 - T, -1, T + 0.068, 3.25, 0);
  sph('a', 'paint', GALV, [ROOF_A.x1 - T - 0.068, 0.12, T + 0.068], 0.022, 8);
  {
    // The valve at the pipe's end: a body, a stem, a red hand wheel (a spot of colour by route B's blocks).
    const x = ROOF_A.x1 - T - 0.068;
    const z = 3.25;
    sph('a', 'paint', 0x8a8c86, [x, 0.12, z], 0.03, 8);
    cyl('a', 'paint', 0x8a8c86, [x, 0.12, z], [x, 0.2, z], 0.008, 5);
    o.pa.torus('paint', 0xc0322a, 0.035, 0.006, { at: [x, 0.205, z], rot: [HALF_PI, 0, 0] }, 4, 14);
    n++;
    box('a', 'paint', 0xc0322a, [x - 0.035, 0.202, z - 0.004], [x + 0.035, 0.208, z + 0.004]);
  }
  // Roof B: along the south foot east of the unit, up the east foot to the stand.
  conduit('b', 'x', T, 1, 11.1, 15.2, ROOF_B.y);
  pipe('b', 'z', ROOF_B.x1 - T, -1, 0.4, 5.6, ROOF_B.y);
  // Roof C: the south foot (clear of the drum), the west foot (stops 1.2 m short of the cable), the east foot (clear of
  // the board's break), the north foot (clear of the board).
  conduit('a', 'x', T, 1, ROOF_C.x0 + T + 0.12, 22.15, 0);
  conduit('a', 'z', ROOF_C.x0 + T, 1, 0.4, 8.8, 0, false, true);
  conduit('a', 'z', ROOF_C.x1 - T, -1, 1.4, 8.6, 0);
  conduit('a', 'x', ROOF_C.z1 - T, -1, 19.0, 21.8, 0, true, false);

  // ---- Scuppers: a slot through the parapet's foot, a galvanised flashing frame round it, a lead apron on the roof, the
  // rust run down the outside, a dry tide ring in front (dry looks only).
  for (const [lv, axis, face, u, inward, y0, cut] of SCUPPERS) {
    if (!cut) fbox(lv, 'paint', 0x2a2826, axis, face, inward, u - 0.08, u + 0.08, y0, y0 + 0.07, -0.003, 0.002);
    fbox(lv, 'paint', 0x9a9c98, axis, face, inward, u - 0.1, u + 0.1, y0 + 0.07, y0 + 0.086, 0, 0.005);
    for (const s of [-1, 1]) fbox(lv, 'paint', 0x9a9c98, axis, face, inward, u + s * 0.08, u + s * 0.1, y0, y0 + 0.07, 0, 0.005);
    fbox(lv, 'paint', 0x60625e, axis, face, inward, u - 0.13, u + 0.13, y0, y0 + 0.003, 0, 0.2);
    const ring = at(axis, face, inward, u, y0, 0.38);
    if (v.dry) tide(ring[0], y0, ring[2], u * 1.7, 0.5);
    if (!cut) {
      // The rust run on the outer face (the cut ones have theirs from P7-177).
      const out = at(axis, face, inward, u, y0 - 0.25, -T - 0.004);
      const yaw = axis === 'x' ? (inward > 0 ? Math.PI : 0) : inward > 0 ? -HALF_PI : HALF_PI;
      o.decals.push({ id: 'decal_rust_streak', pos: out, yaw, scale: 1.2, orient: 'wall', tint: 0x6a5a4a, opacity: 0.45 });
    }
  }

  // ---- Tar repairs along the parapets' feet (the art is delivered), roof A and roof C.
  for (const [x, z, yaw, s] of [
    [0.55, 2.5, HALF_PI, 0.9],
    [8.42, 6.0, 1.4, 0.8],
    [2.4, 13.35, 0.2, 0.85],
    [0.5, 8.7, 1.8, 0.7],
    [5.9, 0.62, 0.1, 0.7],
    [18.98, 6.1, 1.6, 0.9],
    [23.0, 8.8, 1.3, 0.75],
    [21.4, 13.38, 0.4, 0.7],
    [19.7, 0.55, 2.9, 0.8],
  ] as const)
    dg('decal_roof_tar_patch', x, 0, z, yaw, s);
  // Dry tide rings where the rain stands (every dry look; in the rain its puddles lie there).
  if (v.dry) {
    for (const p of ROOFTOPS_PUDDLES.top) if (p.x < ROOF_C.x1) tide(p.x, 0, p.z, p.seed, (p.rx + p.rz) * 0.6);
    for (const p of ROOFTOPS_PUDDLES.b) tide(p.x, ROOF_B.y, p.z, p.seed, (p.rx + p.rz) * 0.6);
  }

  // ---- Bird droppings round the antenna's plinth (and on it), under the tank's stand and on its lid, on roof C's west
  // coping well north of the cable, on the machine room roof's edge.
  for (const [x, y, z, yaw, s] of [
    [21.0, 0, 10.05, 0.4, 0.5],
    [21.95, 0, 10.95, 2.1, 0.4],
    [20.75, 0, 11.3, 1.2, 0.35],
    [21.55, 0.14, 10.42, 0.8, 0.28],
    [21.1, 0.14, 10.85, 2.6, 0.24],
    [12.78, ROOF_B.y, 7.0, 1.5, 0.4],
    [15.1, ROOF_B.y, 5.55, 0.3, 0.35],
    [14.1, ROOF_B.y, 5.75, 2.2, 0.3],
    [14.45, STAND.top + 1.4, 7.95, 0.9, 0.3],
    [ROOF_C.x0 + T / 2, 0.9, 12.4, 0.0, 0.22],
    // The machine room roof's east edge by the cable's start (the crows perch there; flat, the cable stays clear).
    [15.22, STAND.top + 1.4, 9.35, 1.1, 0.3],
    [15.28, STAND.top + 1.4, 10.72, 2.4, 0.26],
  ] as const)
    dg('decal_bird_dropping_roof', x, y, z, yaw, s);

  // ---- The stair hut: pour joints round its faces, tie holes, a frame round its door, a second meter box north of the
  // door, weather stains under the roof's edge.
  {
    const H = HUT;
    const JOINT = 0x8e8a82;
    const HOLE = 0x4e4c48;
    for (const y of [0.85, 1.7]) {
      box('a', 'paint', JOINT, [H.x0 + 0.02, y, H.z0 - 0.003], [H.x1, y + 0.012, H.z0]);
      for (const [z0, z1] of [[H.z0, H.door.z0 - 0.06], [H.door.z1 + 0.06, H.z1]] as const) box('a', 'paint', JOINT, [H.x1, y, z0], [H.x1 + 0.003, y + 0.012, z1]);
      for (const [x0, x1] of y > 1.2 ? ([[H.x0 + 0.02, 0.98], [1.82, H.x1]] as const) : ([[H.x0 + 0.02, H.x1]] as const)) box('a', 'paint', JOINT, [x0, y, H.z1], [x1, y + 0.012, H.z1 + 0.003]);
    }
    const tie = (p: V3, axis: 'x' | 'z', out: number): void => {
      if (axis === 'z') box('a', 'paint', HOLE, [p[0] - 0.011, p[1] - 0.011, p[2]], [p[0] + 0.011, p[1] + 0.011, p[2] + out * 0.002]);
      else box('a', 'paint', HOLE, [p[0], p[1] - 0.011, p[2] - 0.011], [p[0] + out * 0.002, p[1] + 0.011, p[2] + 0.011]);
    };
    for (const y of [0.42, 1.27, 2.12]) {
      for (const x of [0.5, 1.1, 1.7, 2.45]) if (!(x > 1.8 && x < 2.4 && y > 1.0 && y < 1.7)) tie([x, y, H.z0], 'z', -1);
      for (const z of [5.35, 7.25]) if (!(z > 7.0 && y > 1.1 && y < 1.7)) tie([H.x1, y, z], 'x', 1);
      for (const x of [0.5, 2.3]) tie([x, y, H.z1], 'z', 1);
    }
    // The door's steel frame.
    for (const [z0, z1] of [[H.door.z0 - 0.045, H.door.z0], [H.door.z1, H.door.z1 + 0.045]] as const) box('a', 'enamel', 0x55625c, [H.x1, 0.0, z0], [H.x1 + 0.025, H.door.h + 0.045, z1]);
    box('a', 'enamel', 0x55625c, [H.x1, H.door.h, H.door.z0 - 0.045], [H.x1 + 0.025, H.door.h + 0.045, H.door.z1 + 0.045]);
    // The meter box north of the door (a grey steel cabinet, its window, a seal, a conduit up into the roof slab).
    box('a', 'enamel', 0x9ea4a2, [H.x1, 1.2, 7.05], [H.x1 + 0.07, 1.62, 7.35]);
    box('a', 'enamel', 0x8a908e, [H.x1 + 0.07, 1.22, 7.06], [H.x1 + 0.075, 1.6, 7.34]);
    box('a', 'glass', 0x5a6870, [H.x1 + 0.075, 1.42, 7.12], [H.x1 + 0.078, 1.54, 7.28]);
    box('a', 'paint', 0xd8c050, [H.x1 + 0.075, 1.3, 7.27], [H.x1 + 0.078, 1.34, 7.31]);
    cyl('a', 'paint', CONDUIT, [H.x1 + 0.035, 1.62, 7.2], [H.x1 + 0.035, H.h, 7.2], 0.014, 6);
    for (const y of [1.9, 2.25]) box('a', 'paint', 0x7a7c78, [H.x1, y, 7.18], [H.x1 + 0.055, y + 0.02, 7.22]);
    o.decals.push(
      { id: 'decal_wall_water_stain', pos: [0.75, 1.95, H.z0 - 0.004], yaw: Math.PI, scale: 0.55, orient: 'wall', tint: 0x8a8478, opacity: 0.34 },
      { id: 'decal_wall_water_stain', pos: [H.x1 + 0.004, 1.95, 5.3], yaw: HALF_PI, scale: 0.5, orient: 'wall', tint: 0x8a8478, opacity: 0.3 },
      { id: 'decal_rust_streak', pos: [H.x1 + 0.005, 1.0, 7.2], yaw: HALF_PI, scale: 0.6, orient: 'wall', tint: 0x7a6a5a, opacity: 0.35 },
    );
  }
  // ---- The smoking corner north of the door: a red stool with a can ashtray on it, butts round it, a green broom leaning
  // head down on the wall; the yellow bucket (a rag over its rim) at the hut's south east corner.
  {
    const [sx, sz] = HUT_CORNER.stool;
    o.place.push({ id: 'stool_round', pos: [sx, 0, sz], yaw: 0.4 });
    // The can ashtray on the seat: a coffee can, its label band, sand, butts standing in it.
    const cx = sx - 0.05;
    const cz = sz + 0.04;
    const seat = 0.47;
    cyl('a', 'paint', 0xb8bcbc, [cx, seat, cz], [cx, seat + 0.1, cz], 0.037, 12);
    cyl('a', 'paint', 0x2a5a9a, [cx, seat + 0.025, cz], [cx, seat + 0.075, cz], 0.0375, 12);
    cyl('a', 'paint', 0xb8ac94, [cx, seat + 0.093, cz], [cx, seat + 0.095, cz], 0.034, 10);
    for (const [dx, dz, lean] of [[0.012, 0.01, 0.2], [-0.014, 0.004, -0.3], [0.002, -0.016, 0.1], [-0.006, 0.018, 0.4]] as const)
      cyl('a', 'paint', 0xe8e0cc, [cx + dx, seat + 0.09, cz + dz], [cx + dx + lean * 0.02, seat + 0.118, cz + dz + 0.006], 0.0035, 5);
    for (const [x, z, yaw] of [[3.34, 6.9, 0.4], [3.38, 7.45, 2.1], [3.24, 7.36, 1.2], [3.05, 6.86, 2.8]] as const) o.smalls.push({ id: 'cigarette_butt', pos: [x, 0, z], yaw });
    // The broom: a green plastic head on the floor tipped against the wall, its grey handle up the wall.
    const B = HUT_CORNER.broom;
    const top: V3 = [HUT.x1 + 0.012, 1.24, B.z];
    const foot: V3 = [B.x - 0.02, 0.1, B.z];
    cyl('a', 'paint', 0xa8aca8, foot, top, 0.011, 6);
    cyl('a', 'paint', 0x3e8a4e, [top[0], top[1] - 0.06, B.z], [top[0] + 0.004, top[1] + 0.01, B.z], 0.013, 6);
    const tilt = Math.atan2(top[0] - foot[0], top[1] - foot[1]);
    o.pa.box('paint', 0x3e8a4e, [0.05, 0.05, 0.26], { at: [B.x - 0.012, 0.085, B.z], rot: [0, 0, tilt] });
    o.pa.box('paint', 0x2f7a3e, [0.04, 0.07, 0.25], { at: [B.x + 0.004, 0.035, B.z], rot: [0, 0, tilt * 0.6] });
    n += 2;
    o.col([B.x - 0.05, 0, B.z - 0.13], [B.x + 0.04, 0.11, B.z + 0.13], 'hut_broom', 'wood');
    // The bucket: yellow plastic, its rim, a wire handle down, a grey rag over the rim.
    const K = HUT_CORNER.bucket;
    o.pa.cyl('paint', 0xe0b428, K.r, K.r - 0.025, K.h, { at: [K.x, K.h / 2 + 0.005, K.z] }, 16, true);
    o.pa.cyl('paint', 0xc89c20, K.r - 0.03, K.r - 0.03, 0.004, { at: [K.x, 0.03, K.z] }, 12);
    o.pa.torus('paint', 0xd4a822, K.r - 0.002, 0.008, { at: [K.x, K.h + 0.002, K.z], rot: [HALF_PI, 0, 0] }, 5, 22);
    o.pa.tube('metal', 0x8a8e90, [[K.x - K.r, K.h - 0.03, K.z], [K.x - K.r * 0.7, K.h - 0.13, K.z + 0.08], [K.x, K.h - 0.17, K.z + K.r + 0.01], [K.x + K.r * 0.7, K.h - 0.13, K.z + 0.08], [K.x + K.r, K.h - 0.03, K.z]], 0.003, undefined, 3, 10);
    o.pa.box('cloth', 0x8a8e94, [0.14, 0.005, 0.12], { at: [K.x + K.r - 0.03, K.h + 0.006, K.z - 0.02], rot: [0, 0.3, 0] });
    o.pa.box('cloth', 0x7e8288, [0.11, 0.1, 0.005], { at: [K.x + K.r + 0.006, K.h - 0.045, K.z - 0.03], rot: [0, 0.3 + HALF_PI, 0.06] });
    n += 6;
    o.col([K.x - K.r, 0, K.z - K.r], [K.x + K.r, K.h + 0.005, K.z + K.r], 'hut_bucket', 'wood');
  }

  // ---- Roof A under the canopy: an empty blue detergent bottle by the crate stair, dropped clothes pegs.
  {
    const Bt = BOTTLE;
    o.pa.cyl('paint', 0x3a7ac8, Bt.r, Bt.r, Bt.h - 0.04, { at: [Bt.x, (Bt.h - 0.04) / 2, Bt.z] }, 12);
    o.pa.cyl('paint', 0x3a7ac8, Bt.r * 0.45, Bt.r, 0.025, { at: [Bt.x, Bt.h - 0.04 + 0.0125, Bt.z] }, 12);
    o.pa.cyl('paint', 0xf0f0ea, Bt.r * 0.45, Bt.r * 0.45, 0.018, { at: [Bt.x, Bt.h - 0.006, Bt.z] }, 10);
    o.pa.cyl('paint', 0xf2f0e8, Bt.r + 0.001, Bt.r + 0.001, 0.07, { at: [Bt.x, 0.08, Bt.z] }, 12);
    n += 4;
    o.col([Bt.x - Bt.r, 0, Bt.z - Bt.r], [Bt.x + Bt.r, Bt.h, Bt.z + Bt.r], 'detergent_bottle', 'wood');
    for (const [x, z, yaw, c] of [[2.62, 10.35, 0.4, 0x5ab0d8], [3.62, 9.85, 1.9, 0xe8a040], [4.3, 10.25, 2.6, 0x5ab0d8]] as const) {
      o.pa.box('plastic', c, [0.05, 0.008, 0.011], { at: [x, 0.004, z], rot: [0, yaw, 0] });
      n++;
    }
  }

  // ---- Roof B: plant pots on the east coping (green and orange plastic, dead stems, one living tuft), the potting corner on
  // the open floor (nested pots, a soil bag, a trowel), the green hose coiled by the stand from a tap on its leg.
  {
    const cy = ROOF_B.y + 1.0;
    const cx = ROOF_B.x1 - T / 2;
    for (const [z, r, h, c, live] of [[1.25, 0.085, 0.15, 0x4a8a48, false], [1.62, 0.07, 0.12, 0xd07a3a, false], [2.45, 0.095, 0.17, 0x5a9a52, true]] as const) {
      cyl('b', 'paint', c, [cx, cy, z], [cx, cy + h, z], r, 12);
      cyl('b', 'paint', c, [cx, cy + h - 0.015, z], [cx, cy + h, z], r + 0.008, 12);
      cyl('b', 'paint', 0x3a2e24, [cx, cy + h - 0.012, z], [cx, cy + h - 0.008, z], r - 0.004, 10);
      if (live) {
        sph('b', 'paint', 0x5e8a46, [cx, cy + h + 0.05, z], r * 0.9, 7);
        sph('b', 'paint', 0x6e9a50, [cx + 0.03, cy + h + 0.1, z - 0.02], r * 0.6, 6);
      } else
        for (let k = 0; k < 4; k++) {
          const a = k * 1.7 + z;
          cyl('b', 'paint', 0x8a7a58, [cx + 0.01 * Math.cos(a), cy + h - 0.01, z + 0.01 * Math.sin(a)], [cx + 0.05 * Math.cos(a), cy + h + 0.14 + 0.05 * (k % 2), z + 0.05 * Math.sin(a)], 0.0025, 4);
        }
      o.col([cx - r, cy, z - r], [cx + r, cy + h, z + r], 'coping_pot', 'wood');
    }
    // The potting corner: a stack of nested green pots, a white soil bag slumped by them, a trowel on the bag.
    const P = POTTING;
    const px = P.x0 + 0.17;
    const pz = P.z0 + 0.2;
    // Nested pots: each a tapered pot with its rolled rim, each sitting a little proud of the one under it.
    for (let k = 0; k < 4; k++) {
      const c = k === 2 ? 0x3a3c3a : 0x4a8a48;
      const y = k * 0.034;
      o.pbB.cyl('paint', c, 0.105, 0.078, 0.14, { at: [px + 0.004 * k, y + 0.07, pz - 0.003 * k] }, 14, true);
      o.pbB.torus('paint', c, 0.106, 0.007, { at: [px + 0.004 * k, y + 0.138, pz - 0.003 * k], rot: [HALF_PI, 0, 0] }, 4, 18);
      n += 2;
    }
    // The soil bag slumped by them (a pillow, its printed band), a red handled trowel on it.
    o.pbB.sphere('paint', 0xdcd8cc, 1, { at: [P.x0 + 0.47, 0.062, P.z0 + 0.32], rot: [0, 0.35, 0.04], scale: [0.23, 0.07, 0.16] }, 12);
    o.pbB.box('paint', 0x5a8a3a, [0.24, 0.004, 0.09], { at: [P.x0 + 0.47, 0.128, P.z0 + 0.32], rot: [0, 0.35, 0] });
    o.pbB.box('paint', 0xc0322a, [0.12, 0.012, 0.03], { at: [P.x0 + 0.5, 0.138, P.z0 + 0.25], rot: [0, 1.2, 0] });
    o.pbB.box('metal', 0xb0b4b8, [0.1, 0.004, 0.05], { at: [P.x0 + 0.58, 0.134, P.z0 + 0.33], rot: [0, 1.2, 0] });
    n += 4;
    o.col([P.x0 + 0.05, ROOF_B.y, P.z0 + 0.08], [P.x0 + 0.29, ROOF_B.y + 0.25, P.z0 + 0.32], 'potting_stack', 'wood');
    o.col([P.x0 + 0.26, ROOF_B.y, P.z0 + 0.14], [P.x1 - 0.02, ROOF_B.y + 0.13, P.z1 - 0.06], 'soil_bag', 'cloth');
    // The hose: three green turns on the floor, the end up to a brass tap on a riser by the stand's south west leg.
    const Hs = HOSE;
    for (let i = 0; i < 3; i++) o.pbB.torus('paint', 0x3a9a4a, Hs.r - i * 0.022, 0.011, { at: [Hs.x, 0.011 + (i === 1 ? 0.016 : 0), Hs.z], rot: [HALF_PI, 0, 0] }, 5, 22);
    n += 3;
    const tx = STAND.x0 - 0.15;
    const tz = STAND.z0 + 0.05;
    cyl('b', 'paint', GALV, [tx, ROOF_B.y, tz], [tx, ROOF_B.y + 0.48, tz], 0.016, 8);
    cyl('b', 'paint', 0xc8a050, [tx, ROOF_B.y + 0.42, tz], [tx - 0.06, ROOF_B.y + 0.42, tz], 0.012, 6);
    box('b', 'paint', 0xc0322a, [tx - 0.012, ROOF_B.y + 0.44, tz - 0.03], [tx + 0.012, ROOF_B.y + 0.452, tz + 0.03]);
    o.pbB.tube('paint', 0x3a9a4a, [[tx - 0.06, 0.42, tz], [tx - 0.09, 0.3, tz + 0.03], [tx - 0.12, 0.06, tz + 0.12], [Hs.x + 0.08, 0.012, Hs.z - Hs.r + 0.02]], 0.011, undefined, 5, 14);
    n++;
    o.col([Hs.x - Hs.r - 0.01, ROOF_B.y, Hs.z - Hs.r - 0.01], [Hs.x + Hs.r + 0.01, ROOF_B.y + 0.045, Hs.z + Hs.r + 0.01], 'hose_coil', 'cloth');
    o.col([tx - 0.02, ROOF_B.y, tz - 0.02], [tx + 0.02, ROOF_B.y + 0.48, tz + 0.02], 'hose_tap', 'metal');
  }

  // ---- Roof C: the blue tarp over a heap of old boards, its edges down on the tar, bricks on its corners and edges.
  {
    const P = TARP;
    const w = P.x1 - P.x0;
    const d = P.z1 - P.z0;
    const cx = (P.x0 + P.x1) / 2;
    const cz = (P.z0 + P.z1) / 2;
    // One draped sheet over the heap (lumpy top, folds down its sides, a hem flat on the tar round it).
    o.pa.add('paint', 0x2f6cb4, tarpGeometry(w, d, P.h), { at: [cx, 0, cz] });
    // Eyelets along the hem, a pale crease across the top.
    for (const [x, z] of [[P.x0 + 0.04, P.z0 + 0.04], [P.x1 - 0.04, P.z0 + 0.04], [P.x0 + 0.04, P.z1 - 0.04], [P.x1 - 0.04, P.z1 - 0.04], [cx, P.z0 + 0.04], [cx, P.z1 - 0.04]] as const)
      o.pa.cyl('metal', 0xc8ccd0, 0.008, 0.008, 0.006, { at: [x, 0.005, z] }, 8);
    n += 7;
    for (const [x, z, yaw, y] of [[P.x0 + 0.06, P.z0 + 0.07, 0.3, 0], [P.x1 - 0.07, P.z0 + 0.06, 1.2, 0], [P.x1 - 0.06, P.z1 - 0.08, 2.0, 0], [P.x0 + 0.08, P.z1 - 0.06, 0.8, 0], [cx + 0.05, cz - 0.1, 0.5, 0.196], [cx - 0.3, P.z1 - 0.05, 1.6, 0]] as const) {
      o.pa.chamferBox('clay', 0xe8826a, [0.21, 0.06, 0.1], 0.006, { at: [x, y + 0.03, z], rot: [0, yaw, 0] });
      n++;
    }
    o.col([P.x0, 0, P.z0], [P.x1, P.h, P.z1], 'tarp_heap', 'cloth');
  }
  return n;
}

/**
 * The tarp as one draped sheet (local, centred, floor at y 0): flat and a little lumpy over the heap of boards under it,
 * falling in folds down its sides to a hem lying on the roof round it. Pure (tests).
 */
export function tarpGeometry(w: number, d: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d, 26, 22);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes['position'] as THREE.BufferAttribute;
  const ss = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    // A rounded box distance (0 in the middle, 1 at the hem's edge).
    const e = (Math.abs(x / (w / 2)) ** 5 + Math.abs(z / (d / 2)) ** 5) ** 0.2;
    const fall = 1 - ss(0.55, 0.86, e);
    const lumps = 0.9 + 0.07 * Math.sin(x * 9 + 1.3) * Math.cos(z * 7 - 0.4) + 0.05 * Math.sin(x * 21 + z * 13);
    const folds = 0.018 * Math.sin(Math.atan2(z, x) * 11) * ss(0.5, 0.75, e) * fall;
    p.setY(i, Math.max(0.004, h * fall * lumps + folds));
  }
  g.computeVertexNormals();
  return g;
}
