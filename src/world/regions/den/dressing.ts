import * as THREE from 'three';
import { def, type PrefabDef } from '../../prefabs/library/types';
import { flipped, hashNoise, type PartBuilder, type V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { PropMatId } from '../../prefabs/propMats';
import { SMALL_PREFABS } from '../../prefabs/library/small';
import { DEN, SHELVES } from './layout';

/**
 * P7-281 small life on the den's hub floor and its upper brick (docs/environment_audit.md, Den): the east room's floor
 * between the pups' nests and Denki's bench, the middle room's floor by the drain and the north wall over the jar shelves
 * were wide bare grey. Dressed with the clan's rat scale things:
 *   - floor: an old tenugui patch (faded brown, indigo bands) with a thimble cup and a cap of seeds on it (the east room, before the bench), a torn
 *     seed bag spilling sunflower seeds into an upturned cap (by the bench's west end and by the middle room's drain bank),
 *     torn paper scraps with a thimble on its side and two sewing buttons (the middle room, the east room's south east
 *     corner), and loose library caps and receipt strips round them;
 *   - north wall: a hand drawn map of the street over the first jar shelf, a torn shop flyer over the second, a rag hung on
 *     a nail and a string of beads in a swag between two nails over the third, Denki's wiring sketch over his bench.
 * All of it is flat or under the rat's 2 cm step (no colliders), on the den's existing prop surfaces (no new draw), off every
 * anchor, walk, route, hide spot and nest (`dressing.test`), and present only (the past keeps its flood dressing).
 * No text: the papers carry pencil lines and colour blocks, never letters.
 */

const HALF_PI = Math.PI / 2;
const thimbleDef = SMALL_PREFABS.find((d) => d.id === 'thimble');
if (!thimbleDef) throw new Error('den dressing: library thimble missing');
const thimble = thimbleDef;
/** The library bottle cap's lathe profile (`bottle_cap` in library/small.ts), built here in a cap's own colour. */
const CAP_PROFILE: Array<[number, number]> = [[0, 0.0044], [0.0118, 0.0044], [0.0124, 0], [0.0134, 0], [0.0128, 0.0048], [0.0118, 0.0058], [0, 0.0058]];

/**
 * A sheet of paper in the XY plane facing +z, centred on the origin: `w` x `h`, its edges torn by `tear` (m, inward, per
 * side: left, right, bottom, top) and one corner (`curl`: 0 bottom left, 1 bottom right, 2 top right, 3 top left) lifted
 * `lift` m off the plane, so it is never a flat card. A back face goes with it (the lifted corner shows its underside).
 */
function sheetGeometry(w: number, h: number, seed: number, tear: [number, number, number, number], curl: number, lift: number): THREE.BufferGeometry {
  const sx = 8;
  const sy = 6;
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const corners: Array<[number, number]> = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const [cx, cy] = corners[curl] ?? corners[0]!;
  const reach = Math.min(w, h) * 0.55;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const n = (k: number): number => 0.35 + 0.65 * Math.abs(hashNoise(Math.round(x * 997), Math.round(y * 997), k, seed));
    if (Math.abs(x + w / 2) < 1e-6) x += tear[0] * n(1);
    if (Math.abs(x - w / 2) < 1e-6) x -= tear[1] * n(2);
    if (Math.abs(y + h / 2) < 1e-6) y += tear[2] * n(3);
    if (Math.abs(y - h / 2) < 1e-6) y -= tear[3] * n(4);
    const d = Math.hypot(x - cx, y - cy);
    const z = d < reach ? lift * (1 - d / reach) ** 2 : 0;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** A sheet and its back face (a shade darker), into `b` with transform `at`/`rot`. */
function sheet(b: PartBuilder, color: number, back: number, geo: THREE.BufferGeometry, at: V3, rot: V3 = [0, 0, 0]): void {
  const under = flipped(geo);
  b.add('paper', color, geo, { at, rot });
  b.add('paper', back, under, { at, rot });
}

/** A pencil (or ink) line on a sheet lying in the XY plane at `z`: from (x0, y0) to (x1, y1), `t` wide. */
function line(b: PartBuilder, color: number, x0: number, y0: number, x1: number, y1: number, z: number, t = 0.0016): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  b.box('paint', color, [len, t, 0.0004], { at: [(x0 + x1) / 2, (y0 + y1) / 2, z], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
}

/** A sunflower seed lying on the floor (origin under its middle): 12 mm long, dark with two pale stripes (or a pale one). */
function seed(b: PartBuilder, x: number, z: number, yaw: number, pale: boolean, tilt = 0): void {
  b.sphere('paint', pale ? 0xbab4a4 : 0x3a3632, 0.006, { at: [x, 0.0017, z], rot: [tilt, yaw, 0], scale: [0.48, 0.3, 1] }, 6);
  if (pale) return;
  for (const s of [-1, 1]) b.box('paint', 0xa49e90, [0.0007, 0.0006, 0.0075], { at: [x + Math.cos(yaw) * s * 0.0011, 0.0033, z - Math.sin(yaw) * s * 0.0011], rot: [0, yaw, 0] });
}

/** An empty husk: a split seed shell lying open (two thin halves). */
function husk(b: PartBuilder, x: number, z: number, yaw: number): void {
  for (const s of [-1, 1]) b.sphere('paint', 0x3a3632, 0.005, { at: [x + Math.cos(yaw) * s * 0.0028, 0.0008, z - Math.sin(yaw) * s * 0.0028], rot: [0, yaw, s * 0.5], scale: [0.4, 0.14, 1] }, 6);
}

/** An upturned bottle cap used as a bowl (its open side up), holding a few seeds. */
function capBowl(b: PartBuilder, x: number, z: number, color: number, seeds: number, k: number): void {
  // The library cap's lathe in this cap's colour, turned over: its 5.8 mm crown on the floor, the open side up.
  b.lathe('metal', color, CAP_PROFILE, { at: [x, 0.0058, z], rot: [Math.PI, 0, 0] }, 14);
  for (let i = 0; i < seeds; i++) {
    const a = i * 2.1 + k;
    b.sphere('paint', i % 3 === 2 ? 0xbab4a4 : 0x2e2b28, 0.0052, { at: [x + Math.cos(a) * 0.0045, 0.0025 + (i % 2) * 0.0018, z + Math.sin(a) * 0.0045], rot: [0.3, a, 0], scale: [0.48, 0.3, 1] }, 6);
  }
}

/** A four hole sewing button lying flat (origin under its middle). */
function button(b: PartBuilder, x: number, z: number, r: number, color: number): void {
  b.cyl('plastic', color, r, r, 0.0022, { at: [x, 0.0011, z] }, 14);
  b.torus('plastic', color, r * 0.82, 0.0006, { at: [x, 0.0022, z], rot: [HALF_PI, 0, 0] }, 4, 14);
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.cyl('rubber', 0x141414, r * 0.13, r * 0.13, 0.0004, { at: [x + dx * r * 0.27, 0.0022, z + dz * r * 0.27] }, 6);
}

// ---------------------------------------------------------------- floor pieces (origin on the floor)

/** The cloth patch's footprint (centred on the origin, along x and z) and its rest height over the floor. */
export const CLOTH_PATCH = { w: 0.23, d: 0.17, t: 0.0012 } as const;

/** The cloth's soft folds: height over its rest plane at (x, z), 0 to 2.8 mm, low along the edges where it meets the floor. */
function clothFold(x: number, z: number): number {
  const { w, d } = CLOTH_PATCH;
  const edge = Math.min(1, (w / 2 - Math.abs(x)) / 0.02, (d / 2 - Math.abs(z)) / 0.02);
  // Wrinkles 4 to 6 cm apart, running mostly across the cloth, and one long soft ridge.
  const wave = 0.45 + 0.3 * Math.sin(x * 125 + z * 38 + 0.6) + 0.2 * Math.sin(z * 150 - x * 55) + 0.15 * Math.sin(x * 30 + 1.1);
  return 0.0028 * Math.max(0, Math.min(1, wave)) * Math.max(0.2, edge);
}

/** A band of the cloth from x0 to x1 (the full depth), draped on `clothFold`, in `color`. */
function clothBand(b: PartBuilder, x0: number, x1: number, color: number): void {
  const { d, t } = CLOTH_PATCH;
  const sx = Math.max(2, Math.round((x1 - x0) / 0.008));
  const g = new THREE.PlaneGeometry(x1 - x0, d, sx, 18);
  g.rotateX(-HALF_PI);
  g.translate((x0 + x1) / 2, 0, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const { w } = CLOTH_PATCH;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let z = pos.getZ(i);
    // A worn, uneven outline: the long edges and the two ends wander a few millimetres.
    if (Math.abs(Math.abs(z) - d / 2) < 1e-6) z -= Math.sign(z) * 0.003 * Math.abs(hashNoise(Math.round(x * 500), Math.sign(z), 3, 19));
    if (Math.abs(Math.abs(x) - w / 2) < 1e-6) x -= Math.sign(x) * 0.004 * Math.abs(hashNoise(Math.round(z * 500), Math.sign(x), 4, 19));
    pos.setXYZ(i, x, t + clothFold(x, z), z);
  }
  g.computeVertexNormals();
  // P7-324: the folds' normals two thirds of the way back to up: the 8 mm wrinkles caught Denki's lamp in hard crinkled
  // glints that read as foil; the fold shade below carries the folds.
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const n = new THREE.Vector3();
  for (let i = 0; i < nrm.count; i++) {
    n.set(nrm.getX(i) * 0.35, nrm.getY(i) * 0.35 + 0.65, nrm.getZ(i) * 0.35).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  const from = b.parts.length;
  b.add('cloth', color, g);
  // The folds' shade in the cloth's colour (the troughs darker, the ridges lit): at rat scale the folds' own normals barely
  // move the light, so the cloth read as a flat card.
  b.shade(from, (_x, y) => 0.62 + 0.5 * Math.min(1, (y - t) / 0.0028));
}

/**
 * An old tenugui patch worn soft: a wrinkled sheet faded to a warm brown (not the blue of the runner) with the cloth's
 * woven bands near both ends (pale, a thin indigo line), frayed threads off one end and a folded corner; a thimble cup and
 * a cap of seeds stand on it (the pups' tea corner).
 */
function clothPatch(b: PartBuilder): void {
  const { w, d, t } = CLOTH_PATCH;
  const base = 0x6e5844;
  const pale = 0x8a8478;
  const indigo = 0x2c3244;
  const edges = [-w / 2, -w / 2 + 0.026, -w / 2 + 0.04, -w / 2 + 0.046, w / 2 - 0.046, w / 2 - 0.04, w / 2 - 0.026, w / 2];
  const colors = [base, pale, indigo, base, indigo, pale, base];
  for (let i = 0; i + 1 < edges.length; i++) clothBand(b, edges[i]!, edges[i + 1]!, colors[i]!);
  // The folded corner (north east): a triangle of the cloth turned back over itself, its faded underside up.
  const fold = new THREE.BufferGeometry();
  const c: V3 = [w / 2, 0, -d / 2];
  const k = 0.045;
  fold.setAttribute('position', new THREE.Float32BufferAttribute([c[0] - k, 0, c[2], c[0] - k * 0.62, 0, c[2] + k * 0.62, c[0] - 0.004, 0, c[2] + k], 3));
  fold.computeVertexNormals();
  b.add('cloth', 0x806a54, fold, { at: [0, t + 0.0036, 0] });
  // The fold's rounded crease along its long edge.
  b.cyl('cloth', 0x5e4c3a, 0.0022, 0.0022, Math.hypot(k - 0.004, k), { at: [c[0] - (k + 0.004) / 2, t + 0.0022, c[2] + k / 2], rot: [0, -Math.PI / 4, HALF_PI] }, 6);
  // Frayed threads off the west end.
  for (let i = 0; i < 9; i++) {
    const z = -d / 2 + 0.012 + i * (d - 0.024) / 8;
    const len = 0.008 + 0.006 * Math.abs(hashNoise(i, 4, 1, 9));
    b.box('cloth', 0x645040, [len, 0.0007, 0.0011], { at: [-w / 2 - len / 2 + 0.002, t + 0.0003, z], rot: [0, 0.25 * hashNoise(i, 2, 2, 9), 0] });
  }
  // The thimble cup standing on the cloth and a red cap of seeds beside it (sunk to the folds' height there).
  b.group({ at: [-0.03, t + clothFold(-0.03, -0.02) - 0.0004, -0.02] }, () => thimble.build(b));
  b.group({ at: [0.03, t + clothFold(0.03, 0.025) - 0.0004, 0.025] }, () => capBowl(b, 0, 0, 0xd8433a, 4, 0.4));
}

/** The torn seed bag's footprint (the bag and the spill round it). */
export const SEED_SPILL = { w: 0.17, d: 0.12 } as const;

/**
 * A small paper seed bag torn open on its side (brown kraft, a faded green print band, no letters) with sunflower seeds and
 * husks spilled out of it in a fan, and an upturned cap holding a few.
 */
function seedSpill(b: PartBuilder): void {
  // The bag: a flattened kraft pouch lying on its side (a soft pillow, 1.2 cm high, its sides pinched in), the crimped seal at
  // its closed end, a small green print and a pale window on its top; its torn mouth (+x) a ragged flap curling up.
  b.chamferBox('paper', 0x9a7c56, [0.07, 0.012, 0.05], 0.0055, { at: [-0.05, 0.006, 0] });
  b.chamferBox('paper', 0x8e7250, [0.05, 0.004, 0.042], 0.0018, { at: [-0.05, 0.0118, 0] });
  b.box('paper', 0x84694a, [0.01, 0.005, 0.052], { at: [-0.088, 0.0025, 0] });
  for (let k = 0; k < 6; k++) b.box('paper', 0x6e583a, [0.0014, 0.0054, 0.05], { at: [-0.0915 + k * 0.0016, 0.0027, 0] });
  b.box('paint', 0x5f7a4c, [0.02, 0.0004, 0.022], { at: [-0.06, 0.0141, 0.006] });
  b.box('paint', 0x2e2b28, [0.006, 0.0004, 0.004], { at: [-0.06, 0.0144, 0.006], rot: [0, 0.6, 0] });
  b.box('paint', 0xcdbd96, [0.012, 0.0004, 0.014], { at: [-0.038, 0.0141, -0.01] });
  const flap = sheetGeometry(0.026, 0.044, 23, [0.002, 0.009, 0.002, 0.002], 1, 0.008);
  sheet(b, 0xa98a62, 0x8e7452, flap, [-0.009, 0.0095, 0], [-HALF_PI + 0.35, 0, 0]);
  // The mouth's dark inside under the flap.
  b.box('paper', 0x3a2c1e, [0.004, 0.007, 0.04], { at: [-0.0145, 0.006, 0] });
  // The spill: seeds in a fan out of the mouth, a few husks, pale ones among the dark.
  for (let i = 0; i < 32; i++) {
    const a = -0.9 + (i / 31) * 1.8 + 0.15 * hashNoise(i, 1, 1, 31);
    const r = 0.006 + 0.07 * Math.abs(hashNoise(i, 2, 2, 31)) ** 1.4;
    const x = 0.0 + Math.cos(a) * r;
    const z = Math.sin(a) * r * 0.9;
    if (i % 7 === 6) husk(b, x, z, a * 3);
    else seed(b, x, z, a * 2.3 + i, i % 4 === 3, 0.1 * hashNoise(i, 3, 3, 31));
  }
  capBowl(b, 0.065, -0.035, 0x2e8a86, 5, 1.2);
}

/** The scraps' footprint. */
export const SCRAPS = { w: 0.2, d: 0.15 } as const;

/**
 * Two torn paper scraps, one over the other (a page from a notebook with ruled lines and a pencil doodle, a pale wrapper),
 * a thimble lying on its side and two sewing buttons.
 */
function scraps(b: PartBuilder): void {
  const page = sheetGeometry(0.12, 0.09, 41, [0.004, 0.012, 0.003, 0.002], 2, 0.009);
  sheet(b, 0xcac1aa, 0xaaa290, page, [-0.035, 0.0012, -0.01], [-HALF_PI, 0, 0.22]);
  // Ruled lines and a pencil doodle (a little round face: the pups'), on the page's flat part.
  b.group({ at: [-0.035, 0.0018, -0.01], rot: [-HALF_PI, 0, 0.22] }, () => {
    for (let k = 0; k < 4; k++) line(b, 0x8aa0b8, -0.05, -0.03 + k * 0.016, 0.02, -0.03 + k * 0.016, 0, 0.0008);
    b.torus('paint', 0x4a4844, 0.012, 0.0007, { at: [-0.022, 0.0, 0.0] }, 4, 16);
    for (const s of [-1, 1]) b.cyl('paint', 0x4a4844, 0.0012, 0.0012, 0.0004, { at: [-0.022 + s * 0.004, 0.003, 0], rot: [HALF_PI, 0, 0] }, 6);
    line(b, 0x4a4844, -0.027, -0.004, -0.017, -0.004, 0, 0.0009);
    for (const s of [-1, 1]) line(b, 0x4a4844, -0.022 + s * 0.008, 0.009, -0.022 + s * 0.014, 0.016, 0, 0.0009);
  });
  const wrap = sheetGeometry(0.075, 0.05, 43, [0.006, 0.003, 0.002, 0.005], 0, 0.006);
  sheet(b, 0xbcae86, 0x9c8f6c, wrap, [0.05, 0.0028, 0.03], [-HALF_PI, 0, -0.5]);
  b.group({ at: [0.05, 0.0034, 0.03], rot: [-HALF_PI, 0, -0.5] }, () => {
    b.box('paint', 0xb84a34, [0.07, 0.008, 0.0004], { at: [0, 0.012, 0] });
  });
  // A thimble on its side (its rim to +x) and two buttons.
  b.group({ at: [0.055, 0.0108, -0.045], rot: [0, 0.6, -HALF_PI] }, () => thimble.build(b));
  button(b, -0.07, 0.05, 0.0075, 0xd8cfb8);
  button(b, -0.045, 0.062, 0.006, 0x8a3a2e);
}

// ---------------------------------------------------------------- wall pieces (built facing +z, the wall at z = 0, origin at the foot)

/** A thumbtack into the wall at (x, y): a round plastic head on a short pin. */
function tack(b: PartBuilder, x: number, y: number, color: number, z = 0.0012): void {
  b.cyl('plastic', color, 0.0045, 0.005, 0.0035, { at: [x, y, z + 0.0018], rot: [HALF_PI, 0, 0] }, 10);
  b.sphere('plastic', color, 0.0028, { at: [x, y, z + 0.0042], scale: [1, 1, 0.6] }, 8);
}

/** A nail driven into the mortar at (x, y), leaning down a little: head out `out` from the wall. */
function nail(b: PartBuilder, x: number, y: number, out = 0.012): void {
  b.cyl('steel', 0x6a6c70, 0.0011, 0.0011, out, { at: [x, y, out / 2], rot: [HALF_PI - 0.12, 0, 0] }, 5);
  b.cyl('steel', 0x5c5e62, 0.0026, 0.0026, 0.0012, { at: [x, y + out * 0.06, out], rot: [HALF_PI - 0.12, 0, 0] }, 8);
}

export const WALL_MAP = { w: 0.25, h: 0.18 } as const;

/**
 * A hand drawn map of the street on an old sheet (no letters): the arcade's long street, the alleys off it, a winding red
 * route from the den's mark (a circle) to an X, tacked with two pins, its bottom right corner curling off the brick.
 */
function wallMap(b: PartBuilder): void {
  const { w, h } = WALL_MAP;
  const g = sheetGeometry(w, h, 61, [0.002, 0.003, 0.004, 0.002], 1, 0.012);
  sheet(b, 0xd6ccb4, 0xb4ab96, g, [0, h / 2, 0.0012]);
  const z = 0.0016;
  b.group({ at: [0, h / 2, 0] }, () => {
    const ink = 0x3c3a38;
    // The arcade street (two long lines), the alleys off it, the drain's line.
    line(b, ink, -0.1, 0.02, 0.1, 0.03, z);
    line(b, ink, -0.1, -0.005, 0.1, 0.005, z);
    for (const x of [-0.06, -0.015, 0.035]) line(b, ink, x, -0.005, x - 0.01, -0.06, z, 0.0012);
    line(b, ink, 0.07, 0.028, 0.075, 0.065, z, 0.0012);
    line(b, 0x5a7a9a, -0.105, -0.045, 0.02, -0.06, z, 0.0012);
    // The route in red pencil: short segments winding from the den's circle to the X.
    const route: Array<[number, number]> = [[-0.085, -0.035], [-0.065, -0.02], [-0.04, 0.008], [-0.01, 0.012], [0.02, 0.01], [0.05, 0.03], [0.072, 0.05]];
    for (let i = 0; i + 1 < route.length; i++) {
      const [x0, y0] = route[i]!;
      const [x1, y1] = route[i + 1]!;
      line(b, 0xb8322a, x0, y0, x1, y1, z + 0.0002, 0.0018);
    }
    b.torus('paint', 0xb8322a, 0.008, 0.0012, { at: [-0.088, -0.038, z + 0.0002] }, 4, 14);
    line(b, 0xb8322a, 0.064, 0.044, 0.08, 0.058, z + 0.0003, 0.0022);
    line(b, 0xb8322a, 0.064, 0.058, 0.08, 0.044, z + 0.0003, 0.0022);
    // A few hatch marks (the koban's corner, kept clear) and a small square (the ramen shop).
    for (let k = 0; k < 4; k++) line(b, ink, 0.088 + k * 0.004, -0.02, 0.092 + k * 0.004, -0.032, z, 0.0008);
    for (const [x0, y0, x1, y1] of [[-0.05, 0.04, -0.03, 0.04], [-0.03, 0.04, -0.03, 0.058], [-0.03, 0.058, -0.05, 0.058], [-0.05, 0.058, -0.05, 0.04]] as const) line(b, ink, x0, y0, x1, y1, z, 0.0012);
  });
  tack(b, -w / 2 + 0.015, h - 0.012, 0xd8433a);
  tack(b, w / 2 - 0.018, h - 0.014, 0xe0b040);
}

export const WALL_FLYER = { w: 0.15, h: 0.2 } as const;

/**
 * A torn human shop flyer (a sale flyer the clan brought down for the paper): a red band, a picture block, grey bars where
 * its print was, the bottom torn away; a strip of old tape at the top.
 */
function wallFlyer(b: PartBuilder): void {
  const { w, h } = WALL_FLYER;
  const g = sheetGeometry(w, h, 67, [0.002, 0.004, 0.022, 0.002], 0, 0.01);
  // The torn foot starts at least 7.7 mm up the sheet: drop it so the prefab's foot is y 0.
  const c = h / 2 - 0.0077;
  sheet(b, 0xe2ddd0, 0xc4bfb2, g, [0, c, 0.0012]);
  const z = 0.0016;
  b.group({ at: [0, c, 0] }, () => {
    b.box('paint', 0xc23a2c, [w - 0.012, 0.03, 0.0004], { at: [0, h / 2 - 0.022, z] });
    b.box('paint', 0xf0e2c8, [0.06, 0.008, 0.0004], { at: [-0.02, h / 2 - 0.022, z + 0.0002] });
    b.box('paint', 0x6a8494, [0.06, 0.05, 0.0004], { at: [-0.032, 0.022, z] });
    b.box('paint', 0xd8a040, [0.028, 0.028, 0.0004], { at: [-0.032, 0.022, z + 0.0002] });
    for (let k = 0; k < 4; k++) b.box('paint', 0x8a8680, [0.05 - (k % 2) * 0.014, 0.004, 0.0004], { at: [0.035 - (k % 2) * 0.007, 0.04 - k * 0.012, z] });
    for (let k = 0; k < 3; k++) b.box('paint', 0x8a8680, [0.1 - k * 0.02, 0.004, 0.0004], { at: [-0.01 - k * 0.01, -0.025 - k * 0.012, z] });
    b.box('paint', 0xc23a2c, [0.04, 0.012, 0.0004], { at: [0.04, -0.03, z] });
  });
  b.box('paper', 0xd8cc94, [0.045, 0.016, 0.0008], { at: [0.0, c + h / 2 - 0.004, 0.0024], rot: [0, 0, 0.1] });
}

export const WALL_SKETCH = { w: 0.2, h: 0.15 } as const;

/** Denki's wiring sketch on squared paper: a faint grid, a circuit in pencil (a battery, a switch, bulbs in a row), one nail. */
function wallSketch(b: PartBuilder): void {
  const { w, h } = WALL_SKETCH;
  const g = sheetGeometry(w, h, 71, [0.002, 0.002, 0.003, 0.002], 0, 0.011);
  // P7-303: an old warm grey sheet (it was a bright cool white card under Denki's lamp).
  sheet(b, 0xa49c86, 0x857e6c, g, [0, h / 2, 0.0012]);
  const z = 0.0016;
  b.group({ at: [0, h / 2, 0] }, () => {
    for (let k = -4; k <= 4; k++) line(b, 0x8a9296, k * 0.02, -h / 2 + 0.012, k * 0.02, h / 2 - 0.012, z - 0.0001, 0.0006);
    for (let k = -3; k <= 3; k++) line(b, 0x8a9296, -w / 2 + 0.012, k * 0.02, w / 2 - 0.012, k * 0.02, z - 0.0001, 0.0006);
    const ink = 0x34363c;
    // The loop.
    line(b, ink, -0.07, 0.04, 0.07, 0.04, z);
    line(b, ink, 0.07, 0.04, 0.07, -0.04, z);
    line(b, ink, 0.07, -0.04, -0.07, -0.04, z);
    line(b, ink, -0.07, -0.04, -0.07, 0.04, z);
    // A battery on the left side (long and short bars), a switch on the bottom, three bulbs (circles) on the top.
    line(b, ink, -0.082, 0.004, -0.058, 0.004, z + 0.0002, 0.0022);
    line(b, ink, -0.076, -0.004, -0.064, -0.004, z + 0.0002, 0.0022);
    line(b, ink, -0.01, -0.04, 0.012, -0.028, z + 0.0002);
    for (const x of [-0.035, 0.0, 0.035]) b.torus('paint', ink, 0.007, 0.0008, { at: [x, 0.04, z + 0.0002] }, 4, 14);
    // An arrow and a red ring round one bulb (the one that blew).
    b.torus('paint', 0xb8322a, 0.012, 0.0011, { at: [0.035, 0.04, z + 0.0004] }, 4, 16);
    line(b, 0xb8322a, 0.05, 0.015, 0.042, 0.028, z + 0.0004, 0.0012);
  });
  nail(b, 0, h - 0.012, 0.008);
}

export const BEAD_STRING = { span: 0.42, sag: 0.075 } as const;

/** A string of beads (wood, glass and painted ones) hung in a swag between two nails, its ends tied off round the nails. */
function beadString(b: PartBuilder): void {
  const { span, sag } = BEAD_STRING;
  const top = sag + 0.005;
  const pts: V3[] = [];
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([-span / 2 + t * span, top - sag * (1 - (2 * t - 1) ** 2), 0.007 + 0.002 * hashNoise(i, 1, 7)]);
  }
  b.tube('rubber', 0x3a2a22, pts, 0.0013, undefined, 4, 40);
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  // P7-303: bigger, paler beads (at 5 mm they vanished at game distance).
  const colors: Array<[PropMatId, number]> = [['wood', 0xb07a4a], ['glass', 0xe0b860], ['plastic', 0xd8402e], ['wood', 0x9a6a40], ['glass', 0x5ec0b8], ['plastic', 0xf0e8d8]];
  const beads = 13;
  for (let i = 0; i < beads; i++) {
    const p = curve.getPoint(0.08 + (i / (beads - 1)) * 0.84);
    const [mat, color] = colors[i % colors.length]!;
    const r = mat === 'wood' ? 0.0085 : 0.0072;
    b.sphere(mat, color, r, { at: [p.x, p.y, Math.max(p.z, r + 0.001)] }, 8);
  }
  for (const s of [-1, 1]) {
    nail(b, s * span / 2, top, 0.012);
    b.torus('rubber', 0x3a2a22, 0.0028, 0.0009, { at: [s * span / 2, top - 0.001, 0.007], rot: [HALF_PI, 0, 0] }, 4, 10);
  }
  // A tail of cord off the right nail.
  b.tube('rubber', 0x3a2a22, [[span / 2, top - 0.002, 0.007], [span / 2 + 0.006, top - 0.02, 0.006], [span / 2 + 0.004, top - 0.035, 0.005]], 0.0009, undefined, 4, 8);
}

export const NAIL_RAG = { w: 0.11, h: 0.17 } as const;

/** A rag folded over a nail: two hanging layers of faded checked cloth in soft folds, the nail's head over the fold. */
function nailRag(b: PartBuilder): void {
  const { w, h } = NAIL_RAG;
  const top = h - 0.004;
  /** The drape at a point of a layer: gathered to 45% of the width at the nail, open at the hem, in folds that deepen down. */
  const drape = (x: number, down: number): { x: number; z: number } => {
    const gather = 0.45 + 0.55 * Math.min(1, down * 1.4);
    const fold = 0.008 * (0.3 + 0.7 * down) * (0.5 + 0.5 * Math.sin(x * 150 + 0.4));
    return { x: x * gather + 0.003 * down * Math.sin(x * 40), z: fold };
  };
  // Two layers hang from the fold over the nail: the back one full length, the front one shorter, both in the same folds
  // (the front opens faster, so it never dips into the back one), the hems ragged. A plane per layer and its back face, the
  // folds' hollows shaded darker (their normals alone read as a flat board).
  for (const [layer, len, z0, color] of [[0, top, 0.003, 0x7e4c40], [1, top * 0.66, 0.0055, 0x8e5a4a]] as const) {
    const g = new THREE.PlaneGeometry(w, len, 14, 10);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i);
      const down = (len / 2 - y) / top;
      if (Math.abs(y + len / 2) < 1e-6) y += 0.01 * Math.abs(hashNoise(Math.round(pos.getX(i) * 997), layer, 5, 17));
      const d = drape(pos.getX(i), down);
      pos.setXYZ(i, d.x, y, d.z);
    }
    g.computeVertexNormals();
    const under = flipped(g);
    const at: V3 = [0, top - len / 2, z0];
    const from = b.parts.length;
    b.add('cloth', color, g, { at });
    b.shade(from, (_x, _y, z) => 0.5 + 0.7 * Math.min(1, Math.max(0, (z - z0) / 0.008)));
    b.add('cloth', color - 0x0a0806, under, { at });
    // A pale check stripe across the front layer, on its folds (the back one's is under it).
    if (!layer) continue;
    const sy = len * 0.2;
    const down = (len / 2 - sy) / top;
    for (let k = 0; k < 12; k++) {
      const x = -w / 2 + (k + 0.5) * (w / 12);
      const d = drape(x, down);
      b.box('cloth', 0xb4a48c, [(w / 12) * (0.45 + 0.55 * Math.min(1, down * 1.4)) + 0.0006, 0.007, 0.0006], { at: [d.x, at[1] + sy, z0 + d.z + 0.0007] });
    }
  }
  // The fold over the nail (a rounded, gathered top).
  b.cyl('cloth', 0x84503f, 0.0058, 0.0058, w * 0.48, { at: [0, top, 0.0062], rot: [0, 0, HALF_PI] }, 8);
  nail(b, 0, h + 0.002, 0.016);
}

export const DEN_DRESS_PREFABS: PrefabDef[] = [
  def({ id: 'den_cloth_patch', label: 'cloth patch with a thimble and seeds', family: 'small', size: [0.2415, 0.025, 0.1706], usedBy: ['den'], surface: 'cloth', shadow: false, modern: true, build: clothPatch }),
  def({ id: 'den_seed_spill', label: 'torn seed bag and spilled seeds', family: 'small', size: [0.1711, 0.017, 0.0865], usedBy: ['den'], surface: 'paper', shadow: false, modern: true, build: seedSpill }),
  def({ id: 'den_scraps', label: 'paper scraps, a thimble and buttons', family: 'small', size: [0.1937, 0.023, 0.1316], usedBy: ['den'], surface: 'paper', shadow: false, modern: true, build: scraps }),
  def({ id: 'den_wall_map', label: 'hand drawn street map', family: 'small', size: [0.2478, 0.1772, 0.0116], usedBy: ['den'], surface: 'paper', shadow: false, modern: true, build: wallMap }),
  def({ id: 'den_wall_flyer', label: 'torn shop flyer', family: 'small', size: [0.1472, 0.1979, 0.0079], usedBy: ['den'], surface: 'paper', shadow: false, modern: true, build: wallFlyer }),
  def({ id: 'den_wall_sketch', label: "Denki's wiring sketch", family: 'small', size: [0.1982, 0.1482, 0.0116], usedBy: ['den'], surface: 'paper', shadow: false, modern: true, build: wallSketch }),
  def({ id: 'den_bead_string', label: 'bead string on two nails', family: 'small', size: [0.4307, 0.0832, 0.0148], usedBy: ['den'], surface: 'cloth', shadow: false, modern: true, build: beadString }),
  def({ id: 'den_nail_rag', label: 'rag on a nail', family: 'small', size: [0.1149, 0.1756, 0.017], usedBy: ['den'], surface: 'cloth', shadow: false, modern: true, build: nailRag }),
];

/** Where the dressing lies (floor: x, z, yaw, the footprint's radius; wall: x along the north wall, y its foot). */
export const DEN_DRESS = {
  floor: [
    // The east room between the pups' nests and the bench (den_night_bench): the cloth patch, the seed bag by the bench's
    // west end; the middle room's drain bank (den_day_bridge): the seed bag, the scraps; the east room's south east corner.
    { id: 'den_cloth_patch', x: 3.66, z: -1.0, yaw: 0.25, r: 0.15 },
    { id: 'den_seed_spill', x: 3.02, z: -1.2, yaw: 2.6, r: 0.1 },
    { id: 'den_seed_spill', x: 0.27, z: 0.82, yaw: -0.7, r: 0.1 },
    { id: 'den_scraps', x: 0.22, z: 0.3, yaw: 1.1, r: 0.12 },
    { id: 'den_scraps', x: 4.52, z: 1.52, yaw: -2.2, r: 0.12 },
  ],
  /** Loose library pieces round them (no colliders: caps, receipt strips). */
  loose: [
    { id: 'bottle_cap', x: 3.3, z: -0.98, yaw: 0.3, tint: 0xe2382b },
    { id: 'bottle_cap', x: 3.95, z: -1.12, yaw: 1.4, tint: 0xd9b98a },
    { id: 'paper_scrap', x: 2.97, z: -0.92, yaw: 0.9, tint: 0xffffff },
    { id: 'bottle_cap', x: 0.08, z: 0.55, yaw: 2.0, tint: 0x2ee6d6 },
    { id: 'paper_scrap', x: 0.34, z: 0.55, yaw: -0.4, tint: 0xffffff },
    { id: 'bottle_cap', x: 4.38, z: 1.78, yaw: 0.8, tint: 0xff9e3d },
    { id: 'paper_scrap', x: 4.66, z: 1.25, yaw: 2.4, tint: 0xffffff },
  ],
  wall: [
    { id: 'den_wall_map', x: ((SHELVES[0].x0 + SHELVES[0].x1) / 2) - 0.02, y: 0.8 },
    { id: 'den_wall_flyer', x: (SHELVES[1].x0 + SHELVES[1].x1) / 2 + 0.06, y: 0.82 },
    { id: 'den_nail_rag', x: SHELVES[2].x0 + 0.12, y: 0.78 },
    { id: 'den_bead_string', x: SHELVES[2].x0 + 0.47, y: 0.98 },
    { id: 'den_wall_sketch', x: 3.52, y: 0.62 },
  ],
} as const;

/** The dressing's placements (present only). The wall is the north wall's face, z = DEN.z0. */
export function denDressing(): Placement[] {
  const out: Placement[] = [];
  for (const f of DEN_DRESS.floor) out.push({ id: f.id, pos: [f.x, 0, f.z], yaw: f.yaw });
  for (const l of DEN_DRESS.loose) out.push({ id: l.id, pos: [l.x, 0, l.z], yaw: l.yaw, tint: l.tint });
  for (const w of DEN_DRESS.wall) out.push({ id: w.id, pos: [w.x, w.y, DEN.z0], yaw: 0 });
  return out;
}
