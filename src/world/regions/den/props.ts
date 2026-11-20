import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import { flipped, hashNoise, type PartBuilder, type V3 } from '../../prefabs/parts';
import { CHEST, LADDER, SHRINE, TETSU } from './layout';
import { buildNest } from './nest';
import { DEN_DRESS_PREFABS } from './dressing';
import { LABEL_ATLAS, labelQuad, labelWrap } from '../../prefabs/labelAtlas';

/**
 * Den only props: the shrine dais, Miso's stove, pantry and stall, Denki's bench, Tetsu's tatami and the rest. Same
 * rules as the shared library (real meters, origin on the floor, parts merged per surface), registered into the den's
 * PropKit with `kit.register(DEN_PREFABS)`. Everything that hangs on a wall is built facing +z with the wall at z = 0
 * (or at the back edge) so a placement yaw turns it onto any wall.
 */
const HALF_PI = Math.PI / 2;
const CAP_PROFILE: Array<[number, number]> = [[0, 0.0044], [0.0118, 0.0044], [0.0124, 0], [0.0134, 0], [0.0128, 0.0048], [0.0118, 0.0058], [0, 0.0058]];
const CAP_COLORS = [0xe2382b, 0xd9b98a, 0x2ee6d6, 0xc0c4cc, 0xff9e3d, 0x5e7a4c, 0xe8e0d0];
const RED = 0xe2382b;
const GOLD = 0xd9a93a;
const KNOB_BRASS = 0xa8823f;
const KNOB_WOOD = 0x7a5536;

const pick = <T>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length] as T;

const box = (half: V3, pos: V3, rot?: V3): ColliderSpec => ({ shape: 'box', pos, half, ...(rot ? { rot } : {}) });

/** A bottle cap in the shrine pile. */
function cap(b: PartBuilder, color: number, at: V3, rot?: V3): void {
  b.lathe('metal', color, CAP_PROFILE, { at, ...(rot ? { rot } : {}) }, 12);
}

/**
 * P7-244: what stands on the dais top (meters over the dais, z from the dais centre; the back edge is -SHRINE.hz).
 * P7-303: the hokora grew (19 x 8.5 x 20 cm, was 14 x 6 x 15) so it reads over the dais' edge from the floor and the hub
 * camera; the torii and the offering stand moved forward to make room. The candle spools stay put (their stubs collide).
 */
export const SHRINE_TOP = {
  step: 0.05,
  hokora: { w: 0.19, d: 0.085, body: 0.2 },
  toriiZ: -0.225,
  stand: 0.04,
  standZ: -0.14,
  candleX: 0.21,
  candleZ: -0.22,
  /** The spools' height: the candle stubs stand on them. */
  candleY: 0.09,
} as const;

/** Kohaku (red and white) shrine curtain stripes, P7-303. */
const MAKU_RED = 0x9a2a22;
const MAKU_WHITE = 0xcfc4b2;

/**
 * P7-303: a cloth hung in pleats, in the XY plane facing +z, top edge at y = 0, from x0 to x1: `drop` m deep, pleats `pitch`
 * m apart up to `amp` deep, the hem swagged up toward the tie points every `swag` m. One stripe of the curtain per call
 * (a stripe is one colour), the pleat hollows shaded into the vertex colours (cloth at rat scale reads as a board without).
 */
function pleatStripe(b: PartBuilder, color: number, x0: number, x1: number, drop: number, pitch: number, amp: number, swag: number, at: V3): void {
  const g = new THREE.PlaneGeometry(x1 - x0, drop, 6, 5);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const fold = (x: number): number => Math.sin((x / pitch) * Math.PI * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (x0 + x1) / 2;
    const down = (drop / 2 - pos.getY(i)) / drop;
    const lift = swag > 0 ? 0.22 * drop * (1 - Math.abs(Math.sin((x / swag) * Math.PI))) * down : 0;
    pos.setXYZ(i, x, -down * drop + lift, amp * (0.35 + 0.65 * down) * (0.5 + 0.5 * fold(x)));
  }
  g.computeVertexNormals();
  const from = b.parts.length;
  b.add('cloth', color, g, { at });
  b.shade(from, (x) => 0.62 + 0.45 * (0.5 + 0.5 * fold(x - at[0])));
}

function shrineAndDais(b: PartBuilder): void {
  const { hx, hz, h } = SHRINE;
  // Dais: sewer brick base under an old wooden top, a lacquer red band between them (P2-066: 70 cm, the brick grew).
  const brickH = h - 0.1;
  b.box('brick', 0xe6d8cc, [hx * 2, brickH, hz * 2], { at: [0, brickH / 2, 0] });
  b.box('lacquer', 0xd8d0c8, [hx * 2 + 0.004, 0.012, hz * 2 + 0.004], { at: [0, brickH + 0.006, 0] });
  b.box('wood', 0xeadcc4, [hx * 2, 0.094, hz * 2], { at: [0, h - 0.047, 0] });
  // P7-303: the brick block framed in old cedar: corner posts up to the lacquer band and a plinth board along the front,
  // so the dais reads as built furniture, not a lump of wall.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', 0xd8b888, [0.036, brickH, 0.036], { at: [sx * (hx - 0.004), brickH / 2, sz * (hz - 0.004)] });
  for (const sx of [-1, 1]) b.box('wood', 0xb8986c, [hx - 0.09, 0.036, 0.008], { at: [sx * (hx + 0.09) / 2, 0.018, hz + 0.002] });
  // P7-303: a red and white curtain (maku) hung in swags under the wooden top along the front, left and right of the
  // chopstick ladder (its rails stand at x +-5 cm), a straw cord along its top and a red tassel at every tie.
  const curtainZ = hz + 0.004;
  const capY = brickH - 0.002;
  for (const s of [-1, 1]) {
    const inner = 0.085;
    const outer = hx - 0.004;
    const n = 8;
    const sw = (outer - inner) / n;
    for (let k = 0; k < n; k++) {
      const a = s * (inner + k * sw);
      const c = s * (inner + (k + 1) * sw);
      pleatStripe(b, k % 2 ? MAKU_WHITE : MAKU_RED, Math.min(a, c), Math.max(a, c), 0.105, sw / 1.5, 0.006, (outer - inner) / 2, [0, capY, curtainZ]);
    }
    const ropePts: V3[] = [];
    for (let k = 0; k <= 8; k++) {
      const x = s * (inner + ((outer - inner) * k) / 8);
      ropePts.push([x, capY + 0.002 - 0.004 * Math.sin((k / 8) * Math.PI * 2) ** 2, curtainZ + 0.006]);
    }
    b.tube('straw', 0xe6d2a0, ropePts, 0.0045, undefined, 6, 24);
    for (const t of [0, 0.5, 1]) {
      const x = s * (inner + (outer - inner) * t);
      b.sphere('cloth', MAKU_RED, 0.006, { at: [x, capY - 0.004, curtainZ + 0.008] }, 7);
      b.cyl('cloth', 0xc8342a, 0.0035, 0.007, 0.03, { at: [x, capY - 0.024, curtainZ + 0.008] }, 7);
    }
  }
  // P7-244 (audit row 12): the shrine rises over the dais' edge so it reads from the floor and the hub camera: a little
  // cedar hokora on a step against the back, the torii in front of it, the offerings on a raised white stand, and the
  // candle pair up on two thread spools (the candles are `candle_stub` placements at `SHRINE_TOP.candleY`).
  const T = SHRINE_TOP;
  const hz0 = -SHRINE.hz + 0.004;
  b.box('wood', 0xcdb08a, [T.hokora.w + 0.06, T.step, T.hokora.d + 0.012], { at: [0, h + T.step / 2, hz0 + (T.hokora.d + 0.012) / 2] });
  b.box('wood', 0xbfa07a, [T.hokora.w * 0.6, T.step * 0.5, 0.02], { at: [0, h + T.step * 0.25, hz0 + T.hokora.d + 0.022] });
  b.group({ at: [0, h + T.step, hz0 + 0.006 + T.hokora.d / 2] }, () => {
    const { w, d, body } = T.hokora;
    // P7-303: pale cedar walls, a dark sanctum behind two lattice doors swung open, the round gold mirror on its stand
    // inside, a zigzag of white paper over the doorway and a straw rope with paper streamers across the front.
    b.box('wood', 0xf0dcb8, [w, body, d], { at: [0, body / 2, 0] });
    const door = { w: w / 2 - 0.016, h: body - 0.05 };
    b.box('wood', 0x2a1e16, [door.w * 2, door.h, 0.004], { at: [0, 0.02 + door.h / 2, d / 2 + 0.0005] });
    for (const x of [-1, 1]) b.box('wood', 0x9a7450, [0.016, body, 0.008], { at: [x * (w / 2 - 0.008), body / 2, d / 2 + 0.003] });
    b.box('wood', 0x9a7450, [w, 0.02, 0.008], { at: [0, body - 0.01, d / 2 + 0.003] });
    b.box('wood', 0x9a7450, [w + 0.012, 0.02, 0.012], { at: [0, 0.01, d / 2 + 0.003] });
    b.cyl('wood', 0x7a5a3a, 0.006, 0.008, 0.035, { at: [0, 0.0375, d / 2 - 0.006] }, 8);
    b.cyl('paint', GOLD, 0.03, 0.03, 0.004, { at: [0, 0.085, d / 2 - 0.004], rot: [HALF_PI, 0, 0] }, 18);
    b.torus('paint', 0x7a5a2a, 0.031, 0.0025, { at: [0, 0.085, d / 2 - 0.002] }, 4, 18);
    for (const s of [-1, 1]) {
      // A lattice door, hinged on the frame's front and swung open flat against the front wall (163 degrees): clear of
      // the torii's lintels just in front.
      b.group({ at: [s * (w / 2 - 0.016), 0.02, d / 2 + 0.01], rot: [0, s * 2.85, 0] }, () => {
        const cx = -s * door.w / 2;
        for (const x of [0, -s * door.w]) b.box('wood', 0x8a6444, [0.007, door.h, 0.006], { at: [x - s * 0.0035 * (x === 0 ? 1 : -1), door.h / 2, 0] });
        for (const y of [0.0035, door.h - 0.0035, door.h / 2]) b.box('wood', 0x8a6444, [door.w, 0.007, 0.006], { at: [cx, y, 0] });
        for (let k = 1; k <= 2; k++) b.box('wood', 0xa07a56, [0.003, door.h, 0.003], { at: [cx - s * (door.w / 2 - (k * door.w) / 3), door.h / 2, 0] });
        for (let k = 1; k <= 5; k++) if (k !== 3) b.box('wood', 0xa07a56, [door.w, 0.003, 0.003], { at: [cx, (k * door.h) / 6, 0] });
        b.sphere('metal', GOLD, 0.003, { at: [-s * (door.w - 0.008), door.h / 2, 0.004] }, 6);
      });
    }
    for (let i = 0; i < 4; i++) b.box('paper', 0xf6f2e8, [0.012, 0.016, 0.002], { at: [(i % 2 ? 1 : -1) * 0.004, body - 0.032 - i * 0.013, d / 2 + 0.009], rot: [0, 0, (i % 2 ? 1 : -1) * 0.5] });
    // The straw rope across the front under the eave, sagging, with three paper streamers (shide) hanging from it.
    const rope: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      rope.push([-w / 2 - 0.004 + t * (w + 0.008), body - 0.004 - 0.014 * Math.sin(t * Math.PI), d / 2 + 0.014]);
    }
    b.tube('straw', 0xead6a4, rope, 0.0042, undefined, 6, 18);
    for (const x of [-0.055, 0, 0.055]) {
      const ry = body - 0.004 - 0.014 * Math.sin(((x + w / 2 + 0.004) / (w + 0.008)) * Math.PI);
      for (let k = 0; k < 3; k++) b.box('paper', 0xfaf6ec, [0.009, 0.012, 0.0012], { at: [x + (k % 2 ? 0.0035 : -0.0035), ry - 0.009 - k * 0.0105, d / 2 + 0.015], rot: [0, 0, (k % 2 ? 1 : -1) * 0.45] });
    }
    // Gabled roof: two verdigris copper boards over the ridge, deep eaves out past the body on every side, a dark ridge
    // beam with gold caps at its ends.
    const ry = body + 0.002;
    const slope = 0.5;
    const half = w / 2 + 0.035;
    const run = half / Math.cos(slope);
    const from = b.parts.length;
    for (const x of [-1, 1]) b.box('paintOld', 0x4a7262, [run, 0.009, d + 0.065], { at: [x * half / 2, ry + Math.tan(slope) * half / 2, 0], rot: [0, 0, -x * slope] });
    b.shade(from, (_x, y) => 0.7 + 0.3 * Math.min(1, Math.max(0, (y - ry) / (Math.tan(slope) * half))));
    for (const x of [-1, 1]) b.box('wood', 0x4a3424, [run, 0.006, 0.006], { at: [x * half / 2, ry + Math.tan(slope) * half / 2 - 0.006, (d + 0.065) / 2 - 0.003], rot: [0, 0, -x * slope] });
    b.box('wood', 0x3a2a20, [0.014, 0.012, d + 0.07], { at: [0, ry + Math.tan(slope) * half + 0.003, 0] });
    for (const z of [-1, 1]) b.box('paint', GOLD, [0.016, 0.014, 0.004], { at: [0, ry + Math.tan(slope) * half + 0.003, z * (d + 0.074) / 2] });
  });
  // The torii in front of the hokora, standing on the dais (P7-303: 24 cm, its lintel's ends turned up).
  const pz = T.toriiZ;
  const th = 0.235;
  for (const x of [-0.1, 0.1]) {
    b.cyl('lacquer', RED, 0.009, 0.011, th, { at: [x, h + th / 2, pz] }, 10);
    b.cyl('lacquer', 0x1c1816, 0.013, 0.013, 0.014, { at: [x, h + 0.007, pz] }, 10);
  }
  b.box('lacquer', RED, [0.25, 0.014, 0.024], { at: [0, h + th - 0.007, pz] });
  b.box('lacquer', 0x1c1816, [0.25, 0.007, 0.028], { at: [0, h + th + 0.0035, pz] });
  for (const x of [-1, 1]) b.box('lacquer', 0x1c1816, [0.03, 0.007, 0.028], { at: [x * 0.137, h + th + 0.007, pz], rot: [0, 0, x * 0.32] });
  b.box('lacquer', RED, [0.23, 0.01, 0.016], { at: [0, h + th - 0.055, pz] });
  b.box('lacquer', RED, [0.014, 0.04, 0.012], { at: [0, h + th - 0.032, pz] });
  // Omamori hanging from the crossbar: cord, red pouch, gold band and a bead.
  b.cyl('rubber', GOLD, 0.0008, 0.0008, 0.05, { at: [0.05, h + th - 0.08, pz + 0.01] }, 4);
  b.box('cloth', RED, [0.03, 0.042, 0.009], { at: [0.05, h + th - 0.12, pz + 0.01] });
  b.box('cloth', GOLD, [0.031, 0.006, 0.0095], { at: [0.05, h + th - 0.105, pz + 0.01] });
  b.sphere('metal', GOLD, 0.004, { at: [0.05, h + th - 0.145, pz + 0.01] }, 8);
  // P7-303: the offering cloth on the dais under the stand: white with a red border, lying in soft creases.
  {
    const cw = 0.4;
    const cd = 0.17;
    const g = new THREE.PlaneGeometry(cw, cd, 12, 6);
    g.rotateX(-HALF_PI);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const crease = (x: number, z: number): number => 0.0012 * (0.5 + 0.5 * Math.sin(x * 61 + z * 23)) * (0.5 + 0.5 * Math.cos(z * 47));
    for (let i = 0; i < pos.count; i++) pos.setY(i, crease(pos.getX(i), pos.getZ(i)));
    g.computeVertexNormals();
    const from = b.parts.length;
    b.add('cloth', 0xb02a22, g.clone(), { at: [0, h + 0.0012, T.standZ] });
    b.add('cloth', 0xf2ece0, g.clone().scale(0.84, 1, 0.7), { at: [0, h + 0.0022, T.standZ] });
    g.dispose();
    b.shade(from, (_x, y) => 0.8 + 0.25 * Math.min(1, Math.max(0, (y - h - 0.001) / 0.0024)));
  }
  // The offering stand: a white lacquer tray on a low plinth, the cap pile on it (rows of 5, 4, 3, 2, two deep), an offering
  // coin, a thimble of tea with a stick of incense burning in it and (P7-303) two mikan on a white dish.
  const sy = h + T.stand;
  const sz0 = T.standZ;
  b.box('lacquer', 0xd8d0c4, [0.34, 0.012, 0.13], { at: [0, sy - 0.006, sz0] });
  b.box('wood', 0xd8c8a8, [0.3, T.stand - 0.012 - 0.003, 0.11], { at: [0, h + 0.003 + (T.stand - 0.015) / 2, sz0] });
  let n = 0;
  for (let lvl = 0; lvl < 4; lvl++) {
    const count = 5 - lvl;
    for (let i = 0; i < count; i++) {
      for (const dz of [-0.0145, 0.0145]) {
        const x = (i - (count - 1) / 2) * 0.028;
        cap(b, pick(CAP_COLORS, n++), [x, sy + lvl * 0.0056, sz0 - 0.012 + dz]);
      }
    }
  }
  b.cyl('metal', GOLD, 0.0115, 0.0115, 0.002, { at: [0.0, sy + 0.001, sz0 + 0.046] }, 14);
  b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0055, 0.0212], [0.0078, 0.0188], [0.0085, 0.012], [0.0092, 0.0035], [0.0102, 0], [0.0098, 0.003], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [-0.12, sy, sz0 + 0.03] }, 12);
  b.cyl('wood', 0xc9a46a, 0.0007, 0.0007, 0.05, { at: [-0.12, sy + 0.03, sz0 + 0.03], rot: [0.08, 0, 0.1] }, 4);
  b.sphere('glow', 0xff7a3a, 0.0015, { at: [-0.1185, sy + 0.057, sz0 + 0.0305] }, 5);
  b.cyl('paint', 0xf4f0e8, 0.026, 0.02, 0.006, { at: [0.12, sy + 0.003, sz0 + 0.025] }, 14);
  for (const [dx, dz] of [[-0.009, 0.004], [0.01, -0.005]] as const) {
    b.sphere('paint', 0xf08a1e, 0.0135, { at: [0.12 + dx, sy + 0.006 + 0.012, sz0 + 0.025 + dz], scale: [1, 0.85, 1] }, 10);
    b.cyl('wood', 0x4a6a2a, 0.0015, 0.0015, 0.003, { at: [0.12 + dx, sy + 0.006 + 0.0235, sz0 + 0.025 + dz] }, 4);
  }
  // The candle pair's stands: two wooden thread spools, red thread wound on them.
  for (const x of [-T.candleX, T.candleX]) {
    for (const y of [0.004, T.candleY - 0.004]) b.cyl('wood', 0xd8bc90, 0.03, 0.03, 0.008, { at: [x, h + y, T.candleZ] }, 10);
    b.cyl('cloth', 0xb8322a, 0.021, 0.021, T.candleY - 0.016, { at: [x, h + T.candleY / 2, T.candleZ] }, 10);
  }
  // The chopstick ladder on the south face: two rails (chopsticks lashed end to end), a rung every 4.7 cm, red thread at
  // every crossing and round the lashings.
  const lz = LADDER.faceZ - SHRINE.cz + 0.0055;
  for (const x of [-0.05, 0.05]) b.cyl('wood', 0xe0c88e, 0.0036, 0.0046, h + 0.01, { at: [x, (h + 0.01) / 2, lz] }, 6);
  for (const x of [-0.05, 0.05]) b.cyl('cloth', RED, 0.0052, 0.0052, 0.012, { at: [x, h * 0.5, lz] }, 6);
  const rungs = Math.floor((h - 0.04) / 0.047) + 1;
  for (let i = 0; i < rungs; i++) {
    const y = 0.04 + i * 0.047;
    b.cyl('wood', 0xe8d4a4, 0.0026, 0.0026, 0.108, { at: [0, y, lz + 0.0035], rot: [0, 0, HALF_PI] }, 6);
    for (const x of [-0.05, 0.05]) b.sphere('cloth', RED, 0.0048, { at: [x, y, lz + 0.0035], scale: [1, 1.2, 1] }, 6);
  }
}

const shrineDef = def({
  id: 'den_shrine',
  label: 'bottle-cap shrine on its dais, with the chopstick ladder',
  family: 'masonry',
  size: [SHRINE.hx * 2 + 0.004, SHRINE.h + 0.333, 0.73],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: shrineAndDais,
  colliders: () => {
    // The hokora and its step stand solid against the back (the rat's goal is the dais' middle, 0.3 m in front).
    const T = SHRINE_TOP;
    const d = T.hokora.d + 0.012;
    const top = T.step + T.hokora.body;
    return [box([SHRINE.hx, SHRINE.h / 2, SHRINE.hz], [0, SHRINE.h / 2, 0]), box([T.hokora.w / 2 + 0.03, top / 2, d / 2], [0, SHRINE.h + top / 2, -SHRINE.hz + 0.004 + d / 2])];
  },
});

/** Matchbox drawer chest, thickness along x, length along z; one drawer slot in the bottom row is empty: the squeeze. */
function drawerChest(b: PartBuilder): void {
  const cells = 10;
  const rows = 6;
  const w = CHEST.length / cells;
  const rowH = 0.07;
  // The bottom row is deeper (CHEST.row0) so the empty slot fits the crawling rat; the rows above are 7 cm.
  const rowY = (r: number): number => (r === 0 ? CHEST.row0 / 2 : CHEST.row0 + (r - 1) * rowH + rowH / 2);
  const rowHt = (r: number): number => (r === 0 ? CHEST.row0 : rowH);
  const stackH = CHEST.row0 + (rows - 1) * rowH;
  const gapCell = Math.round((CHEST.gapZ - CHEST.cz + CHEST.length / 2 - w / 2) / w);
  const tints = [0xffffff, 0xeadcc0, 0xd8c9ad, 0xf0e4c8];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cells; c++) {
      if (r === 0 && c === gapCell) continue;
      const z = -CHEST.length / 2 + w / 2 + c * w;
      const y = rowY(r);
      const k = r * cells + c;
      const slide = (hashNoise(c, r, 1) * 0.5 + 0.5) * 0.026;
      const side = hashNoise(c, r, 2) > 0 ? 1 : -1;
      const cx = slide * side;
      b.box('cardboard', pick(tints, k), [0.27, rowHt(r) - 0.008, w - 0.012], { at: [cx, y, z] });
      // Both faces show a label plate and a bead knob so the chest reads from either room.
      for (const s of [-1, 1]) {
        const face = cx + s * 0.135;
        b.box('paper', k % 3 === 0 ? 0xeadfc2 : 0xdcd0b0, [0.003, 0.026, w * 0.55], { at: [face + s * 0.0015, y + 0.006, z] });
        // Matte knobs (P2-072): worn brass on every fourth drawer, turned wood on the rest. Painted, not metal, so the
        // reflection environment cannot put a chrome rainbow rim on them.
        // P7-247: a short tapered peg (6 sides, 20 triangles) in place of an 80 triangle sphere: the same 11 mm bead from the
        // follow camera, the chest's 118 knobs under 2.4k triangles.
        b.cyl('paint', k % 4 === 0 ? KNOB_BRASS : KNOB_WOOD, 0.0044, 0.0056, 0.009, { at: [face + s * 0.0045, y - 0.012, z], rot: [0, 0, -s * HALF_PI] }, 6);
      }
    }
  }
  // A dark carcass behind the drawers above the bottom row (P2-114): the 8 mm gaps between rows showed the far room's
  // teal sign as a bright line through the chest.
  b.box('cardboard', 0x2a2118, [0.2, stackH - CHEST.row0 - 0.004, CHEST.length - 0.014], { at: [0, CHEST.row0 + (stackH - CHEST.row0) / 2, 0] });
  // Gap slot: two thin cardboard cheeks so the tunnel reads as an empty drawer slot.
  const gz = CHEST.gapZ - CHEST.cz;
  const from = b.parts.length;
  for (const s of [-1, 1]) b.box('cardboard', 0xcbb99a, [CHEST.thickness, CHEST.row0 - 0.004, 0.004], { at: [0, CHEST.row0 / 2, gz + s * (CHEST.gapW / 2 + 0.002)] });
  // Inside the slot (P2-048, a real gap with real detail): the bare underside of the drawer above, the drawer runners along
  // the floor edges, a coin and a matchstick lost in it, all darker toward the middle (baked AO). Nothing over 3 mm sits
  // on the 12 cm crawl path.
  b.box('cardboard', 0x9a8a6c, [CHEST.thickness - 0.004, 0.003, CHEST.gapW], { at: [0, CHEST.row0 - 0.0035, gz] });
  for (const s of [-1, 1]) b.box('wood', 0xb89a72, [CHEST.thickness, 0.003, 0.006], { at: [0, 0.0015, gz + s * (CHEST.gapW / 2 - 0.003)] });
  b.cyl('metal', 0xd9a93a, 0.0115, 0.0115, 0.0016, { at: [0.04, 0.0008, gz + 0.025] }, 14);
  b.box('wood', 0xe0c88e, [0.045, 0.0022, 0.0022], { at: [-0.06, 0.0011, gz - 0.03], rot: [0, 0.7, 0] });
  b.box('paint', 0x6a2a20, [0.004, 0.0035, 0.0035], { at: [-0.082, 0.0018, gz - 0.044], rot: [0, 0.7, 0] });
  b.shade(from, (x, y) => 0.45 + 0.55 * Math.min(1, Math.abs(x) / (CHEST.thickness / 2)) * (1 - 0.25 * Math.min(1, y / CHEST.row0)));
  // Gnawed edges at both mouths: pale torn cardboard fibres along the slot's top edge and chewed corners of the cheeks,
  // cardboard crumbs on the floor outside.
  for (const s of [-1, 1]) {
    const fx = s * (CHEST.thickness / 2 + 0.001);
    for (let i = 0; i < 9; i++) {
      const zz = gz - CHEST.gapW / 2 + 0.008 + (i / 8) * (CHEST.gapW - 0.016);
      const len = 0.002 + 0.003 * (hashNoise(i, s, 31) * 0.5 + 0.5);
      b.box('cardboard', 0xe8dcc0, [0.002, len, 0.0035], { at: [fx, CHEST.row0 - 0.004 - len / 2 + 0.002, zz], rot: [hashNoise(i, s, 32) * 0.4, 0, 0] });
    }
    for (const c of [-1, 1]) b.box('cardboard', 0xe2d4b4, [0.006, 0.02, 0.006], { at: [fx, 0.03 + 0.03 * (c + 1), gz + c * (CHEST.gapW / 2 + 0.002)], rot: [0.4 * c, 0, 0] });
    for (let i = 0; i < 10; i++) {
      const zz = gz + (hashNoise(i, s, 33) * 0.5) * CHEST.gapW * 1.6;
      const xx = s * (CHEST.thickness / 2 + 0.012 + 0.05 * (hashNoise(i, s, 34) * 0.5 + 0.5));
      const r = 0.002 + 0.0025 * (hashNoise(i, s, 35) * 0.5 + 0.5);
      // Keep the crumbs off the crawl line itself (|z - gz| < 3 cm): they would look run over.
      if (Math.abs(zz - gz) < 0.03) continue;
      b.box('cardboard', i % 2 ? 0xd6c6a2 : 0xbfae8c, [r * 2, r * 0.6, r * 1.6], { at: [xx, r * 0.3, zz], rot: [0, hashNoise(i, s, 36) * 3, 0] });
    }
  }
  // Carcass: end boards, a top plank with a lip, and a plinth.
  for (const s of [-1, 1]) b.box('wood', 0xbfa888, [CHEST.thickness, stackH, 0.016], { at: [0, stackH / 2, s * (CHEST.length / 2 - 0.008)] });
  b.box('wood', 0xcdb999, [CHEST.thickness + 0.012, 0.03, CHEST.length + 0.012], { at: [0, stackH + 0.015, 0] });
  // A pulled out spare drawer lying on the west side floor.
  b.box('cardboard', 0xdccfae, [0.24, 0.05, 0.11], { at: [-0.36, 0.025, -0.45], rot: [0, 0.5, 0] });
  b.box('paper', 0xe4d8b8, [0.12, 0.002, 0.08], { at: [-0.36, 0.051, -0.45], rot: [0, 0.5, 0] });
  // Tea things on top: Miso's thimble cups.
  for (let i = 0; i < 3; i++) {
    b.lathe('metal', pick([0xd4d4dc, 0xd9a93a, 0xc0c4cc], i), [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [-0.04 + i * 0.03, stackH + 0.03, -0.3 + i * 0.03] }, 10);
  }
}

const chestDef = def({
  id: 'den_chest',
  label: 'matchbox drawer chest with one empty slot',
  family: 'furniture',
  size: [0.663, 0.498, 1.312],
  usedBy: ['den', 'M01'],
  surface: 'wood',
  shadow: true,
  build: drawerChest,
  colliders: () => {
    const gz = CHEST.gapZ - CHEST.cz;
    const gl = gz - CHEST.gapW / 2;
    const gr = gz + CHEST.gapW / 2;
    const hx = CHEST.thickness / 2;
    const h = CHEST.height;
    const zl = -CHEST.length / 2;
    const zr = CHEST.length / 2;
    return [
      box([hx, h / 2, (gl - zl) / 2], [0, h / 2, (gl + zl) / 2]),
      box([hx, h / 2, (zr - gr) / 2], [0, h / 2, (zr + gr) / 2]),
      box([hx, (h - CHEST.gapH) / 2, CHEST.gapW / 2], [0, CHEST.gapH + (h - CHEST.gapH) / 2, gz]),
    ];
  },
});

/**
 * P4-059: Miso's stock stacked on the matchbox chest, up into the pier arch (present era only). The chest top (0.474 m) was in
 * reach of a full jump, so a rat could hop over the chest and skip the drawer slot (M01's squeeze). The stack fills the chest
 * top up to 1.04 m, over the double jump and grab (0.86 m), so the slot is the only way through; the brick arch still shows
 * above it. Origin on the chest top (placed at CHEST.height), thickness along x, length along z.
 */
export const CHEST_STOCK = { h: 0.566 } as const;
/**
 * P7-244 (audit row 11): the stock as real goods, each printed side on the shared label atlas (`label` surface, one more
 * draw a batch cell, no shadow). North: two kraft cartons tied with twine. Middle: a square tin with a burlap sack slumped
 * on it. South: a wooden tea chest with its lid pushed ajar, a pickle jar and a can on the lid. Under 900 triangles.
 */
function chestStock(b: PartBuilder): void {
  const hx = CHEST.thickness / 2 - 0.004;
  const zl = -CHEST.length / 2 + 0.006;
  const zr = CHEST.length / 2 - 0.006;
  const H = CHEST_STOCK.h;
  const A = LABEL_ATLAS;
  const KRAFT = 0xfff0d6;
  const TWINE = 0xeee4c8;
  const TAPE = 0xa07a46;
  /** A print on both room faces (+x and -x), 1 mm proud of a face at `fx`. */
  const sides = (rect: Parameters<typeof labelQuad>[1], w: number, h: number, fx: number, y: number, z: number, yaw = 0): void => {
    for (const s of [-1, 1]) labelQuad(b, rect, w, h, { at: [s * (fx + 0.001), y, z], rot: [0, s * HALF_PI + yaw, 0] });
  };

  // ---- North: two kraft cartons, the upper one a little turned, a tape seam and twine both ways.
  const n0 = zl;
  const n1 = zl + 0.42;
  const nz = (n0 + n1) / 2;
  const nl = n1 - n0;
  const lowH = 0.3;
  b.bevelBox('cardboard', KRAFT, [hx * 2 - 0.004, lowH, nl - 0.004], { axis: 'z', r: 0.006 }, { at: [0, lowH / 2, nz] });
  sides(A.carton, 0.3, 0.225, hx - 0.002, lowH * 0.5, nz - 0.02);
  const upH = H - lowH - 0.004;
  const upYaw = 0.035;
  b.group({ at: [0, lowH + 0.002, nz + 0.005], rot: [0, upYaw, 0] }, () => {
    const w = hx * 2 - 0.022;
    const l = nl - 0.04;
    b.bevelBox('cardboard', 0xf2dcb8, [w, upH, l], { axis: 'z', r: 0.006 }, { at: [0, upH / 2, 0] });
    for (const s of [-1, 1]) labelQuad(b, A.carton, 0.26, 0.195, { at: [s * (w / 2 + 0.001), upH * 0.48, 0.01], rot: [0, s * HALF_PI, 0] });
    // The flaps' tape seam along the top and down both ends.
    b.box('paper', TAPE, [0.05, 0.002, l + 0.002], { at: [0, upH + 0.001, 0] });
    for (const s of [-1, 1]) b.box('paper', TAPE, [0.05, 0.07, 0.002], { at: [0, upH - 0.035, s * (l / 2 + 0.001)] });
    // Twine: once round the long way, once round the short way, a knot where they cross.
    b.box('cloth', TWINE, [0.004, 0.004, l + 0.006], { at: [0.06, upH + 0.003, 0] });
    for (const s of [-1, 1]) b.box('cloth', TWINE, [0.004, upH, 0.004], { at: [0.06, upH / 2, s * (l / 2 + 0.003)] });
    b.box('cloth', TWINE, [w + 0.006, 0.004, 0.004], { at: [0, upH + 0.003, -0.05] });
    for (const s of [-1, 1]) b.box('cloth', TWINE, [0.004, upH, 0.004], { at: [s * (w / 2 + 0.003), upH / 2, -0.05] });
    b.box('cloth', TWINE, [0.012, 0.008, 0.012], { at: [0.06, upH + 0.006, -0.05], rot: [0, 0.6, 0] });
  });

  // ---- Middle: a square tin (rolled rim, a capped spout, its paper label) with a burlap sack slumped on top.
  const m0 = n1 + 0.008;
  const m1 = m0 + 0.36;
  const mz = (m0 + m1) / 2;
  const tinH = 0.33;
  const tinW = 0.25;
  b.bevelBox('paint', 0xc9ccd0, [tinW, tinH, 0.3], { axis: 'y', r: 0.012 }, { at: [0, tinH / 2, mz] });
  b.box('paint', 0xb2b6bc, [tinW + 0.006, 0.008, 0.306], { at: [0, tinH - 0.004, mz] });
  b.box('paint', 0xb2b6bc, [tinW + 0.004, 0.006, 0.304], { at: [0, 0.003, mz] });
  sides(A.tin, 0.22, 0.11, tinW / 2, tinH * 0.52, mz);
  b.cyl('paint', 0xb2b6bc, 0.016, 0.018, 0.02, { at: [-0.075, tinH + 0.01, m1 - 0.05] }, 6);
  b.cyl('paint', 0xb83a2e, 0.019, 0.019, 0.012, { at: [-0.075, tinH + 0.026, m1 - 0.05] }, 6);
  // The sack: a slumped burlap mound, its neck tied with twine and the ear of cloth over the knot.
  b.sphere('burlap', 0xdcc296, 0.12, { at: [0.008, tinH + 0.09, mz - 0.01], scale: [1.08, 0.95, 1.3] }, 8);
  b.cyl('burlap', 0xd2b88a, 0.026, 0.05, 0.05, { at: [0.012, tinH + 0.2, mz - 0.03] }, 7);
  b.torus('cloth', TWINE, 0.027, 0.004, { at: [0.012, tinH + 0.217, mz - 0.03], rot: [HALF_PI, 0, 0] }, 3, 8);
  b.cyl('burlap', 0xd8be90, 0.04, 0.022, 0.03, { at: [0.012, tinH + 0.235, mz - 0.03], rot: [0.25, 0, 0.15] }, 7);

  // ---- South: a wooden tea chest, battens on its corners, its paper label, the lid pushed ajar (the dark inside shows);
  // a pickle jar and a can stand on the lid's closed end.
  const s0 = m1 + 0.008;
  const s1 = zr;
  const sz = (s0 + s1) / 2;
  const sl = s1 - s0;
  const chH = 0.4;
  b.box('paint', 0xc8a072, [hx * 2 - 0.006, chH, sl - 0.006], { at: [0, chH / 2, sz] });
  for (const s of [-1, 1]) for (const t of [-1, 1]) b.box('wood', 0xd8b890, [0.012, chH, 0.02], { at: [s * (hx - 0.004), chH / 2, sz + t * (sl / 2 - 0.01)] });
  sides(A.teaChest, 0.18, 0.09, hx - 0.003, chH * 0.5, sz);
  // The dark inside at the north end, where the lid has slid off.
  b.box('paint', 0x1c1612, [hx * 2 - 0.03, 0.002, 0.038], { at: [0, chH + 0.001, s0 + 0.025] });
  const lidZ = sz + 0.03;
  b.box('paint', 0xbc9468, [hx * 2 - 0.004, 0.014, sl - 0.03], { at: [0.006, chH + 0.009, lidZ], rot: [0, 0.03, 0] });
  for (const t of [-1, 1]) b.box('wood', 0xd8b890, [hx * 2 - 0.02, 0.008, 0.016], { at: [0.006, chH + 0.02, lidZ + t * (sl / 2 - 0.05)], rot: [0, 0.03, 0] });
  // Pickle jar (glass, a red cap, its label round the middle) and a can beside it.
  const top = chH + 0.016;
  const jx = -0.035;
  const jz = s1 - 0.12;
  b.lathe('glass', 0x9a4a3a, [[0, 0], [0.05, 0], [0.056, 0.012], [0.056, 0.11], [0.044, 0.124], [0.036, 0.13], [0, 0.13]], { at: [jx, top, jz] }, 10);
  labelWrap(b, A.jars.chili, 0.0565, top + 0.035, top + 0.085, { at: [jx, 0, jz] }, 10, 2);
  b.cyl('paint', 0xb83a2e, 0.039, 0.039, 0.022, { at: [jx, top + 0.141, jz] }, 10);
  b.cyl('metal', 0xc0c4cc, 0.033, 0.033, 0.095, { at: [0.07, top + 0.0475, s1 - 0.21] }, 10);
  labelWrap(b, A.cans[3] as Parameters<typeof labelWrap>[1], 0.0335, top + 0.012, top + 0.085, { at: [0.07, 0, s1 - 0.21] }, 10, 2);
}

const chestStockDef = def({
  id: 'den_chest_stock',
  label: "Miso's stock stacked on the matchbox chest, up into the arch",
  family: 'furniture',
  size: [0.305, 0.59, 1.31],
  usedBy: ['den', 'M01'],
  surface: 'wood',
  shadow: true,
  modern: true,
  build: chestStock,
  colliders: () => [box([CHEST.thickness / 2, CHEST_STOCK.h / 2, CHEST.length / 2], [0, CHEST_STOCK.h / 2, 0])],
});

/**
 * Obaa Miso's stove: a big tin can (P7-303: its faded paint label still on it, not a black box) with a fire door swung
 * open on the coals, a ring burner glowing under a dented copper kettle on three bottle-cap rests, a flue out of the can's
 * back up the wall to the kitchen above, and a chopping block. Wall at z = -0.28.
 */
function stove(b: PartBuilder): void {
  const sx = -0.08;
  const sz = -0.13;
  const R = 0.093;
  const top = 0.22;
  // The can: pale tin, a printed band of faded red and cream round its middle, soot darker toward the top, rolled rims.
  let from = b.parts.length;
  b.cyl('enamel', 0xa8a092, R - 0.001, R + 0.002, top, { at: [sx, top / 2, sz] }, 20);
  b.cyl('paint', 0x9a4632, R + 0.0012, R + 0.0018, 0.07, { at: [sx, 0.15, sz] }, 20);
  b.cyl('paint', 0xc8bc9e, R + 0.0016, R + 0.002, 0.014, { at: [sx, 0.15, sz] }, 20);
  // Soot up the top, rust and grime round the foot, streaks down the sides (an old can, not a new tin).
  b.shade(from, (x, y, z) => (0.95 - 0.4 * Math.max(0, (y - 0.12) / 0.1) - 0.25 * Math.max(0, 1 - y / 0.04)) * (0.82 + 0.18 * (0.5 + 0.5 * Math.sin(Math.atan2(z - sz, x - sx) * 7 + y * 30))));
  for (const y of [0.05, 0.1, 0.19]) b.torus('steel', 0xa0a4ab, R + 0.002, 0.0028, { at: [sx, y, sz], rot: [HALF_PI, 0, 0] }, 5, 20);
  b.torus('steel', 0x8c9098, R, 0.0045, { at: [sx, top - 0.002, sz], rot: [HALF_PI, 0, 0] }, 5, 20);
  // The fire door: a dark iron frame round the mouth, the coals glowing in it (brighter at their middle), little flames
  // licking up, the door swung open on its left hinge.
  const fz = sz + R;
  b.box('rust', 0x3a2c24, [0.082, 0.07, 0.012], { at: [sx, 0.07, fz - 0.004] });
  for (const y of [-1, 1]) b.box('rust', 0x5a463a, [0.082, 0.009, 0.006], { at: [sx, 0.07 + y * 0.0305, fz + 0.004] });
  for (const x of [-1, 1]) b.box('rust', 0x5a463a, [0.009, 0.07, 0.006], { at: [sx + x * 0.0365, 0.07, fz + 0.004] });
  from = b.parts.length;
  b.box('glow', 0xb83c0e, [0.064, 0.052, 0.002], { at: [sx, 0.068, fz + 0.0025] });
  b.shade(from, (x, y) => 0.45 + 0.55 * (1 - Math.min(1, Math.hypot((x - sx) / 0.032, (y - 0.058) / 0.03))));
  for (const [dx, hgt] of [[-0.018, 0.022], [0, 0.03], [0.016, 0.02]] as const) b.cyl('glow', 0xd8661a, 0, 0.007, hgt, { at: [sx + dx, 0.05 + hgt / 2, fz + 0.0065], scale: [1, 1, 0.4] }, 6);
  for (const [dx, dy] of [[-0.02, 0.048], [0.004, 0.046], [0.022, 0.05]] as const) b.sphere('glow', 0xc8400e, 0.006, { at: [sx + dx, dy, fz + 0.006], scale: [1.3, 0.7, 0.5] }, 6);
  b.group({ at: [sx - 0.041, 0.07, fz + 0.006], rot: [0, -1.9, 0] }, () => {
    b.box('rust', 0x7a6050, [0.072, 0.062, 0.005], { at: [0.036, 0, 0] });
    for (const y of [-0.012, 0, 0.012]) b.box('rust', 0x3a2c24, [0.04, 0.004, 0.003], { at: [0.036, y, 0.003] });
    b.cyl('steel', 0x8c9098, 0.004, 0.004, 0.012, { at: [0.066, 0, 0.006], rot: [HALF_PI, 0, 0] }, 6);
  });
  for (const y of [0.05, 0.09]) b.cyl('steel', 0x6a6e74, 0.004, 0.004, 0.014, { at: [sx - 0.041, y, fz + 0.006] }, 6);
  // The top: a dark plate with a ring burner glowing round its middle, little flame tips round the ring, three pot
  // rests (bottle caps) standing on it.
  b.cyl('rust', 0x4a3a30, R - 0.004, R - 0.004, 0.004, { at: [sx, top + 0.001, sz] }, 20);
  b.torus('glow', 0xff8a30, 0.042, 0.0045, { at: [sx, top + 0.004, sz], rot: [HALF_PI, 0, 0] }, 5, 20);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.cyl('glow', i % 2 ? 0xffc060 : 0x7ab8ff, 0, 0.004, 0.012, { at: [sx + Math.cos(a) * 0.042, top + 0.011, sz + Math.sin(a) * 0.042] }, 5);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4;
    cap(b, 0xb8bcc4, [sx + Math.cos(a) * 0.062, top + 0.003, sz + Math.sin(a) * 0.062]);
  }
  // The kettle: a dented copper belly on the rests, a domed lid with a black knob, a spout up the front right, a wire
  // bail with a wrapped grip over the top.
  const ky = top + 0.009;
  from = b.parts.length;
  b.lathe('metal', 0xc8845a, [[0, 0], [0.05, 0], [0.06, 0.008], [0.066, 0.028], [0.062, 0.048], [0.048, 0.064], [0.03, 0.07], [0.028, 0.072], [0, 0.072]], { at: [sx, ky, sz] }, 20);
  b.shade(from, (x, y, z) => 0.82 + 0.25 * Math.min(1, (y - ky) / 0.05) - 0.12 * (0.5 + 0.5 * Math.sin((x - sx) * 140 + (z - sz) * 90)));
  b.lathe('metal', 0xb87a52, [[0.031, 0], [0.026, 0.008], [0.012, 0.014], [0, 0.015]], { at: [sx, ky + 0.07, sz] }, 16);
  b.sphere('rubber', 0x1c1a18, 0.0065, { at: [sx, ky + 0.088, sz], scale: [1, 0.8, 1] }, 8);
  b.tube('metal', 0xc07a50, [[sx + 0.045, ky + 0.02, sz + 0.03], [sx + 0.07, ky + 0.04, sz + 0.046], [sx + 0.085, ky + 0.07, sz + 0.055], [sx + 0.092, ky + 0.084, sz + 0.06]], 0.0062, undefined, 7, 10);
  b.torus('metal', 0xa86a44, 0.0062, 0.0014, { at: [sx + 0.092, ky + 0.084, sz + 0.06], rot: [HALF_PI - 0.6, 0, 0.5] }, 4, 10);
  b.add('steel', 0x9aa0a8, new THREE.TorusGeometry(0.061, 0.0018, 4, 16, Math.PI), { at: [sx, ky + 0.05, sz], rot: [0, 0.6, 0] });
  b.cyl('rubber', 0x2a2420, 0.004, 0.004, 0.04, { at: [sx, ky + 0.111, sz], rot: [0, 0.6, HALF_PI] }, 6);
  // Flue: out of the can's back, a bend, then up the back wall to the ceiling, a collar and two wall brackets.
  const flue: V3[] = [[sx + 0.03, 0.17, sz - 0.07], [sx + 0.03, 0.17, sz - 0.11], [sx + 0.02, 0.24, sz - 0.14], [sx + 0.02, 0.5, sz - 0.14], [sx + 0.02, 1.9, sz - 0.14]];
  b.tube('rust', 0xc8b49a, flue, 0.026, undefined, 8, 20);
  b.cyl('steel', 0x8c9098, 0.03, 0.03, 0.02, { at: [sx + 0.02, 0.4, sz - 0.14] }, 10);
  for (const y of [1.0, 1.5]) b.box('steel', 0x9aa0a8, [0.07, 0.016, 0.03], { at: [sx + 0.02, y, sz - 0.135] });
  // Chopping block with a rice ball, a knife and a bowl.
  b.box('wood', 0xcbb08e, [0.19, 0.1, 0.2], { at: [0.14, 0.05, -0.05] });
  b.sphere('paint', 0xf2eee2, 0.024, { at: [0.12, 0.124, -0.07], scale: [1, 0.9, 1] }, 10);
  b.box('paint', 0x1a1a1a, [0.012, 0.0016, 0.012], { at: [0.12, 0.1085, -0.07] });
  b.box('steel', 0xc8ccd2, [0.1, 0.002, 0.016], { at: [0.16, 0.101, 0.03], rot: [0, 0.4, 0] });
  b.box('wood', 0x3a2a1e, [0.05, 0.008, 0.014], { at: [0.2, 0.103, 0.065], rot: [0, 0.4, 0] });
}

const stoveDef = def({
  id: 'den_stove',
  label: "Obaa Miso's tin-can stove and kitchen corner",
  family: 'furniture',
  size: [0.413, 1.9, 0.384],
  usedBy: ['den'],
  surface: 'metal',
  shadow: true,
  build: stove,
  colliders: () => [
    { shape: 'cylinder', pos: [-0.08, 0.11, -0.13], halfHeight: 0.11, radius: 0.095 },
    box([0.095, 0.05, 0.1], [0.14, 0.05, -0.05]),
  ],
});

/** Pantry shelf: sacks, jars, thimble cups, tins and a little stack of matchbox drawers. Wall at z = -0.12. */
function pantry(b: PartBuilder): void {
  // 34 cm wide (P2-048): at 50 cm its left post ran through the kitchen pipe's mouth and its right end hung over the trench.
  const w = 0.34;
  const d = 0.2;
  const zc = -0.02;
  for (const s of [-1, 1]) b.box('wood', 0xc4ad8c, [0.016, 0.53, d], { at: [s * (w / 2 - 0.008), 0.265, zc] });
  for (const y of [0.007, 0.175, 0.345, 0.52]) b.box('wood', 0xd2bd9c, [w, 0.014, d], { at: [0, y, zc] });
  // Lower shelf: two tied burlap sacks.
  for (let i = 0; i < 2; i++) {
    b.sphere('burlap', 0xe0c898, 0.055, { at: [-0.07 + i * 0.14, 0.014 + 0.045, zc + 0.01], scale: [1, 0.85, 0.9] }, 9);
    b.cyl('cloth', 0x7a5a38, 0.01, 0.014, 0.012, { at: [-0.07 + i * 0.14, 0.014 + 0.095, zc + 0.01] }, 6);
  }
  // Middle shelf: jars with caps, thimble cups.
  for (let i = 0; i < 3; i++) {
    const x = -0.13 + i * 0.07;
    b.lathe('glass', pick([0x6a8a5a, 0x9a6a3a, 0x7a8aa0, 0xa0583a], i), [[0, 0], [0.026, 0], [0.03, 0.01], [0.03, 0.06], [0.02, 0.07], [0.016, 0.082], [0, 0.082]], { at: [x, 0.182, zc] }, 10);
    cap(b, pick(CAP_COLORS, i + 2), [x, 0.182 + 0.082, zc]);
  }
  for (let i = 0; i < 2; i++) b.lathe('metal', pick([0xd4d4dc, 0xd9a93a], i), [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [0.08 + i * 0.04, 0.182, zc + 0.05] }, 10);
  // Top-mid shelf: a stack of matchbox drawers (2 x 2) and a tin.
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      const slide = (c + r) % 2 === 0 ? 0.012 : 0;
      b.box('cardboard', pick([0xffffff, 0xe8dcc0], r + c), [0.074, 0.03, 0.058 + slide], { at: [-0.11 + c * 0.076, 0.352 + 0.015 + r * 0.031, zc + 0.04 + slide / 2] });
      b.sphere('metal', 0xb8bcc4, 0.0045, { at: [-0.11 + c * 0.076, 0.352 + 0.015 + r * 0.031, zc + 0.07 + slide] }, 6);
    }
  }
  b.cyl('metal', 0xc8c2b0, 0.04, 0.04, 0.06, { at: [0.09, 0.352 + 0.03, zc] }, 14);
  b.cyl('paint', 0xb0281c, 0.0405, 0.0405, 0.022, { at: [0.09, 0.352 + 0.03, zc] }, 14);
  // Top shelf: dried fish on a string and an oil bottle, at the back of the west end (P2-066: the rat climbs onto the east
  // half and runs on along the wall shelves).
  b.lathe('glass', 0xc8a24a, [[0, 0], [0.018, 0], [0.02, 0.01], [0.02, 0.07], [0.009, 0.1], [0.009, 0.13], [0, 0.13]], { at: [-0.13, 0.527, zc - 0.06] }, 10);
  b.sphere('paper', 0xb8a888, 0.03, { at: [-0.075, 0.527 + 0.008, zc - 0.07], scale: [1.4, 0.3, 0.5] }, 8);
}

const pantryDef = def({
  id: 'den_pantry',
  label: "Miso's pantry shelf",
  family: 'furniture',
  size: [0.34, 0.657, 0.2],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: pantry,
  colliders: () => [box([0.17, 0.265, 0.1], [0, 0.265, -0.02])],
});

/** Miso's shop stall: a counter on side boards with a cloth skirt (hiding room under it), a striped awning on chopstick poles. Wall at z = +0.2, front faces -z. */
function stall(b: PartBuilder): void {
  for (const s of [-1, 1]) b.box('wood', 0xbfa27a, [0.025, 0.14, 0.4], { at: [s * 0.3875, 0.07, 0] });
  b.box('wood', 0xcdb28a, [0.8, 0.03, 0.4], { at: [0, 0.155, 0] });
  b.box('wood', 0xa88a64, [0.82, 0.014, 0.02], { at: [0, 0.178, -0.195] });
  // The skirt and the awning's valance sway in the den's draught: the region builds them into its wind mesh (`stallCloth`,
  // P2B-027).
  // Awning on four chopstick poles: seven stripes tilted toward the front.
  for (const x of [-0.39, 0.39]) {
    b.cyl('wood', 0xe0c88e, 0.005, 0.006, 0.5, { at: [x, 0.43, -0.19] }, 5);
    b.cyl('wood', 0xe0c88e, 0.005, 0.006, 0.6, { at: [x, 0.48, 0.17] }, 5);
  }
  b.group({ at: [0, 0.72, -0.01], rot: [-0.12, 0, 0] }, () => {
    for (let i = 0; i < 8; i++) b.box('cloth', i % 2 === 0 ? 0xb8281f : 0xe6dcc0, [0.11, 0.008, 0.4], { at: [-0.385 + i * 0.11, 0, 0] });
  });
  // Goods on the counter: coin stacks, a tray of beads, a row of caps, thimble cups, a tied bundle.
  for (let i = 0; i < 4; i++) for (let k = 0; k < 2 + (i % 3); k++) b.cyl('metal', pick([0xdfe3ea, 0xd8b04a], i), 0.0115, 0.0115, 0.0022, { at: [-0.3 + i * 0.026, 0.17 + k * 0.0022 + 0.0011, -0.1] }, 12);
  b.box('lacquer', 0xffffff, [0.14, 0.012, 0.09], { at: [-0.1, 0.176, -0.06] });
  for (let i = 0; i < 12; i++) b.sphere('plastic', pick([0xff3d8b, 0x2ee6d6, 0xffb347, 0xe8e0d0], i), 0.006, { at: [-0.15 + (i % 6) * 0.0115, 0.19, -0.085 + Math.floor(i / 6) * 0.025] }, 6);
  for (let i = 0; i < 6; i++) cap(b, pick(CAP_COLORS, i), [0.12 + (i % 3) * 0.03, 0.17, -0.09 + Math.floor(i / 3) * 0.03]);
  for (let i = 0; i < 3; i++) b.lathe('metal', pick([0xd4d4dc, 0xd9a93a, 0xc0c4cc], i), [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [0.28 + (i - 1) * 0.0, 0.17, -0.02 + i * 0.03] }, 10);
  b.sphere('burlap', 0xd8c090, 0.035, { at: [0.0, 0.17 + 0.03, 0.08], scale: [1, 0.8, 0.9] }, 9);
  b.box('paper', 0xe8e0d0, [0.07, 0.002, 0.05], { at: [0.18, 0.1715, 0.05], rot: [0, 0.3, 0] });
}

/** One swaying piece of the stall's cloth, in the stall's coordinates (P2B-027). */
export interface StallCloth {
  id: string;
  build: (b: PartBuilder) => void;
  pivot: V3;
  /** Swing direction x stiffness. */
  axis: V3;
  oneSided: boolean;
}

/**
 * The stall's skirt (seven overlapping indigo strips hanging from the counter's front edge, ragged at the hem, P2-135) and
 * the awning's scalloped valance (eight stripes), each strip its own piece hinged at its top.
 */
export function stallCloth(): StallCloth[] {
  const out: StallCloth[] = [];
  for (let i = 0; i < 7; i++) {
    const h = 0.13 - (hashNoise(i, 3, 5) * 0.5 + 0.5) * 0.03;
    const sway = hashNoise(i, 3, 6) * 0.12;
    const x = -0.36 + i * 0.12;
    const z = -0.21 - (i % 2) * 0.003;
    out.push({
      id: `stall_skirt_${i}`,
      pivot: [x, 0.14, z],
      axis: [0, 0, -0.8],
      oneSided: false,
      build: (b) => {
        b.box('cloth', pick([0x3d5786, 0x4a6496, 0x34497a], i), [0.126, h, 0.004], { at: [x, 0.14 - h / 2, z], rot: [0.04 + sway * 0.3, sway, 0] });
      },
    });
  }
  // A pale sewn band along the top of the skirt, so it reads as cloth hung from the counter (still: it is sewn on).
  out.push({ id: 'stall_band', pivot: [0, 0.14, -0.214], axis: [0, 0, 0], oneSided: false, build: (b) => b.box('cloth', 0xcfc4a8, [0.8, 0.012, 0.005], { at: [0, 0.132, -0.214] }) });
  // The awning's valance: on the awning's tilted frame (0.72 up, 1 cm back, tipped 0.12 rad toward the front).
  const a = -0.12;
  const frame = (v: V3): V3 => [v[0], 0.72 + v[1] * Math.cos(a) - v[2] * Math.sin(a), -0.01 + v[1] * Math.sin(a) + v[2] * Math.cos(a)];
  for (let i = 0; i < 8; i++) {
    const col = i % 2 === 0 ? 0xb8281f : 0xe6dcc0;
    const x = -0.385 + i * 0.11;
    out.push({
      id: `stall_valance_${i}`,
      pivot: frame([x, -0.005, -0.2]),
      axis: [0, 0, -0.6],
      oneSided: true,
      build: (b) => b.group({ at: [0, 0.72, -0.01], rot: [a, 0, 0] }, () => b.box('cloth', col, [0.11, 0.05, 0.004], { at: [x, -0.03, -0.2] })),
    });
  }
  return out;
}

const stallDef = def({
  id: 'den_stall',
  label: "Miso's shop stall",
  family: 'furniture',
  size: [0.88, 0.78, 0.412],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: stall,
  colliders: () => [box([0.0125, 0.07, 0.19], [-0.3875, 0.07, 0]), box([0.0125, 0.07, 0.19], [0.3875, 0.07, 0]), box([0.4, 0.015, 0.2], [0, 0.155, 0])],
});

/** Denki's workbench on two brick piles: circuit board, wire spools, thimble cups of wire, a lamp with a cold white bulb. */
function bench(b: PartBuilder): void {
  for (const s of [-1, 1]) b.box('brick', 0xe0d2c4, [0.14, 0.2, 0.36], { at: [s * 0.42, 0.1, 0] });
  b.box('wood', 0xcdb28a, [1.0, 0.03, 0.4], { at: [0, 0.215, 0] });
  const top = 0.23;
  // Circuit board with parts.
  b.box('plastic', 0x2f6b4a, [0.12, 0.005, 0.08], { at: [-0.26, top + 0.0025, 0.03], rot: [0, 0.2, 0] });
  for (let i = 0; i < 6; i++) b.cyl('metal', pick([0xb8bcc4, 0x3a3a40, 0xb87333], i), 0.004, 0.004, 0.012, { at: [-0.3 + i * 0.016, top + 0.011, 0.03 + Math.sin(i) * 0.02] }, 6);
  b.sphere('glow', 0xff4a3a, 0.0025, { at: [-0.22, top + 0.008, 0.05] }, 5);
  // Wire spools.
  for (let i = 0; i < 2; i++) {
    b.cyl('metal', pick([0xb87333, 0x4a8ad0], i), 0.028, 0.028, 0.034, { at: [-0.05 + i * 0.07, top + 0.017, 0.09] }, 12);
    for (const dy of [0, 0.034]) b.cyl('plastic', 0x1c1c20, 0.034, 0.034, 0.003, { at: [-0.05 + i * 0.07, top + dy + 0.0015, 0.09] }, 12);
  }
  // Thimble cups holding bits of wire.
  for (let i = 0; i < 3; i++) {
    const x = 0.12 + i * 0.04;
    b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [x, top, -0.08] }, 10);
    for (let k = 0; k < 3; k++) b.cyl('rubber', pick([0xff3d8b, 0x2ee6d6, 0xffb347], i + k), 0.0009, 0.0009, 0.03, { at: [x + (k - 1) * 0.003, top + 0.034, -0.08], rot: [(k - 1) * 0.25, 0, (k - 1) * 0.2] }, 4);
  }
  // Bench lamp: disc base, bent wire arm, cone head, cold bulb. P2-066: at the back and up high, off the front strip the rat
  // runs along to the LED string, its bulb 0.3 m over the top (closer, its light burnt a rat on the bench white).
  b.cyl('steel', 0x6a6e76, 0.03, 0.032, 0.008, { at: [0.4, top + 0.004, -0.13] }, 12);
  b.tube('steel', 0x8c9098, [[0.4, top + 0.008, -0.13], [0.4, top + 0.17, -0.13], [0.37, top + 0.28, -0.15], [0.335, top + 0.31, -0.16]], 0.0028, undefined, 5, 14);
  b.cyl('paint', 0x23282e, 0.006, 0.03, 0.045, { at: [0.32, top + 0.305, -0.165], rot: [0, 0, 0.9] }, 12);
  b.sphere('glow', 0xfff0dc, 0.013, { at: [0.327, top + 0.29, -0.163] }, 8);
  // A chewed cable end and a half built gadget (tin with wires).
  b.cyl('metal', 0xc8c2b0, 0.03, 0.03, 0.025, { at: [0.12, top + 0.0125, 0.1] }, 12);
  // (P2-066: the cable's end stays off the front 9 cm strip, where the rat runs to the LED string.)
  b.tube('rubber', 0x181a1f, [[0.12, top + 0.025, 0.1], [0.16, top + 0.06, 0.1], [0.2, top + 0.02, 0.09], [0.3, top + 0.003, 0.08]], 0.0022, undefined, 5, 14);
}

const benchDef = def({
  id: 'den_bench',
  label: "Denki's workbench",
  family: 'furniture',
  size: [1.0, 0.554, 0.4],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  modern: true,
  build: bench,
  colliders: () => [box([0.07, 0.1, 0.18], [-0.42, 0.1, 0]), box([0.07, 0.1, 0.18], [0.42, 0.1, 0]), box([0.5, 0.015, 0.2], [0, 0.215, 0])],
});

/** The past bench's numbers: a plank on two crates, its top at the flood island height (`denIslands`, 0.3). */
export const BENCH_PAST = { top: 0.3, plank: [1.0, 0.024, 0.26] as V3, crate: [0.24, 0.276, 0.3] as V3, crateX: 0.36 } as const;
/**
 * What stood in Denki's corner before he came. P7-244 (audit row 12): a worn plank bench on two slatted crates (it was a
 * box and a stick), a sack and a thimble cup by it. The plank's top is the past flood island (0.3 m).
 */
function benchPast(b: PartBuilder): void {
  const { top, plank, crate, crateX } = BENCH_PAST;
  const [cw, ch, cd] = crate;
  for (const s of [-1, 1]) {
    const cx = s * crateX;
    // A crate on its end: four corner posts, three slats a side, a dark inside between them.
    b.box('wood', 0x3a2c20, [cw - 0.03, ch - 0.02, cd - 0.03], { at: [cx, ch / 2, 0] });
    for (const u of [-1, 1]) for (const v of [-1, 1]) b.box('wood', 0xd8c0a0, [0.022, ch, 0.022], { at: [cx + u * (cw / 2 - 0.011), ch / 2, v * (cd / 2 - 0.011)] });
    for (let k = 0; k < 3; k++) {
      const y = 0.03 + k * ((ch - 0.06) / 2);
      for (const v of [-1, 1]) b.box('wood', k === 1 ? 0xf4e2c4 : 0xe8d4b4, [cw, 0.05, 0.012], { at: [cx, y, v * (cd / 2 - 0.006)], rot: [0, 0, hashNoise(k, s, 41) * 0.02] });
      for (const u of [-1, 1]) b.box('wood', 0xe8d4b4, [0.012, 0.05, cd - 0.024], { at: [cx + u * (cw / 2 - 0.006), y, 0] });
    }
  }
  // The plank: worn grey brown, a split near one end, two nail heads over each crate.
  const [pw, ph, pd] = plank;
  b.box('wood', 0xfff0d8, [pw, ph, pd], { at: [0.01, top - ph / 2, 0.01], rot: [0, 0.02, 0] });
  b.box('wood', 0x4a3a2a, [0.12, 0.002, 0.004], { at: [0.42, top + 0.0005, 0.06], rot: [0, 0.1, 0] });
  for (const s of [-1, 1]) for (const v of [-1, 1]) b.cyl('metal', 0x6a6460, 0.005, 0.005, 0.002, { at: [s * crateX + 0.01, top + 0.001, v * 0.08] }, 6);
  // A sack slumped against the west crate and a thimble cup left on the plank.
  b.sphere('burlap', 0xd8c090, 0.06, { at: [-0.56, 0.05, 0.08], scale: [1, 0.8, 0.9] }, 9);
  b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [0.12, top, -0.05] }, 10);
}

const benchPastDef = def({
  id: 'den_bench_past',
  label: 'plank bench on two crates where the workbench will be',
  family: 'furniture',
  size: [1.132, 0.324, 0.3],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: benchPast,
  colliders: () => {
    const { top, plank, crate, crateX } = BENCH_PAST;
    // The plank's collider is 8 cm deep (the drawn plank is 2.4 cm): a rat walking a 2.4 cm slab between the crates sank
    // through it to the floor (headless M28 cheese route). The 20 cm under it stays open for the hide spot.
    const deep = 0.08;
    return [
      box([plank[0] / 2, deep / 2, plank[2] / 2], [0, top - deep / 2, 0]),
      ...[-1, 1].map((s) => box([crate[0] / 2, (crate[1]) / 2, crate[2] / 2], [s * crateX, crate[1] / 2, 0])),
    ];
  },
});

/** Tetsu's raised tatami: a wooden dais, the mat with its cloth border, a sushi mat rolled as a cushion, a tea tray and a folded haori; a ramp plank up. */
function tetsuMat(b: PartBuilder): void {
  const { hx, hz, top } = TETSU;
  b.box('wood', 0xbfa888, [hx * 2, 0.06, hz * 2], { at: [0, 0.03, 0] });
  // P2B-019 attempt 2: a slightly older, darker straw (was 0xf0ead8) under the brighter den exposure (talk two-shot cap 0.25).
  b.box('tatami', 0xd6cdb8, [hx * 2 - 0.1, 0.015, hz * 2 - 0.1], { at: [0, 0.0675, 0] });
  const bw = 0.05;
  const y = 0.0675;
  b.box('cloth', 0x1d2a22, [hx * 2 - 0.1, 0.0162, 0.012], { at: [0, y, -(hz - 0.05) + 0.006] });
  b.box('cloth', 0x1d2a22, [hx * 2 - 0.1, 0.0162, 0.012], { at: [0, y, hz - 0.05 - 0.006] });
  b.box('cloth', 0x1d2a22, [0.012, 0.0162, hz * 2 - 0.1], { at: [-(hx - bw) + 0.006, y, 0] });
  b.box('cloth', 0x1d2a22, [0.012, 0.0162, hz * 2 - 0.1], { at: [hx - bw - 0.006, y, 0] });
  // Sushi mat rolled up as a pillow, tied with two cords.
  b.cyl('bamboo', 0xffffff, 0.034, 0.034, 0.24, { at: [0.32, top + 0.034, -0.14], rot: [HALF_PI, 0, 0.12] }, 14);
  for (const dz of [-0.06, 0.06]) b.torus('cloth', 0xc83a2a, 0.035, 0.0018, { at: [0.32 + dz * 0.12, top + 0.034, -0.14 + dz], rot: [0, 0.12, 0] }, 4, 14);
  // Tea tray with a kettle and two thimble cups.
  b.box('lacquer', 0xffffff, [0.14, 0.012, 0.09], { at: [-0.3, top + 0.006, -0.18] });
  b.lathe('metal', 0x2c2c32, [[0, 0], [0.026, 0], [0.03, 0.012], [0.03, 0.035], [0.018, 0.048], [0.008, 0.052], [0, 0.052]], { at: [-0.34, top + 0.012, -0.18] }, 12);
  b.tube('metal', 0x2c2c32, [[-0.31, top + 0.034, -0.18], [-0.285, top + 0.05, -0.18], [-0.29, top + 0.025, -0.18]], 0.0025, undefined, 4, 10);
  for (let i = 0; i < 2; i++) b.lathe('metal', pick([0xd4d4dc, 0xd9a93a], i), [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [-0.25 + i * 0.03, top + 0.012, -0.17 + i * 0.02] }, 10);
  // Folded haori (a silk tea bag): dark cloth, gold stitching.
  b.box('cloth', 0x2a2418, [0.14, 0.022, 0.1], { at: [0.05, top + 0.011, 0.16], rot: [0, 0.15, 0] });
  b.box('cloth', GOLD, [0.14, 0.0235, 0.006], { at: [0.05, top + 0.011, 0.16], rot: [0, 0.15, 0] });
  // Ramp: a plank leaning on the west edge.
  const rise = top;
  const len = 0.42;
  b.box('wood', 0xcab08a, [len, 0.012, 0.26], { at: [-hx - (len / 2) * Math.cos(Math.asin(rise / len)) + 0.01, rise / 2 + 0.002, 0.02], rot: [0, 0, Math.asin(rise / len)] });
}

const tetsuDef = def({
  id: 'den_tetsu_mat',
  label: "Tetsu's raised tatami with a ramp plank",
  family: 'furniture',
  size: [1.504, 0.149, 0.7],
  usedBy: ['den'],
  surface: 'cloth',
  shadow: true,
  build: tetsuMat,
  colliders: () => {
    const len = 0.42;
    const a = Math.asin(TETSU.top / len);
    return [
      box([TETSU.hx, TETSU.top / 2, TETSU.hz], [0, TETSU.top / 2, 0]),
      box([len / 2, 0.006, 0.13], [-TETSU.hx - (len / 2) * Math.cos(a) + 0.01, TETSU.top / 2 + 0.002, 0.02], [0, 0, a]),
    ];
  },
});

/** P7-303: the wardrobe rail's height and depth (its hangers hook over it). */
const RAIL = { y: 0.54, z: -0.05 } as const;

/**
 * P7-303: a garment on a hanger from the wardrobe rail, centred on x: a wooden hanger hooked over the rail by a wire hook,
 * the cloth a front and a back layer pinched together at the sides, hanging from the hanger's shoulders in vertical folds
 * that deepen toward a flared hem, the folds' hollows shaded (flat cloth reads as a card at rat scale). `bands` are
 * stripes across it (an obi, a hem band) that follow the folds; `sleeves` hang two from the shoulders.
 */
function garment(b: PartBuilder, x: number, w: number, h: number, color: number, seed: number, opts: { bands?: Array<[number, number, number]>; sleeves?: boolean; trim?: boolean } = {}): void {
  const shoulder = RAIL.y - 0.02;
  const slope = 0.012;
  const pitch = w / (2.5 + (seed % 2));
  const fold = (u: number): number => Math.sin((u / pitch) * Math.PI * 2 + seed);
  /** The cloth surface at (u across, down 0..1), for the front (+1) or back (-1) layer. */
  const at = (u: number, down: number, side: number): V3 => {
    const edge = Math.min(1, Math.abs(u) / (w / 2));
    const flare = 1 + 0.14 * down ** 1.4;
    const y = shoulder + 0.003 - slope * edge * (1 - down) - down * h + 0.004 * down * Math.sin(u * 90 + seed);
    const z = side * 0.0045 * (1 - edge ** 4) * (1 - 0.4 * down) + 0.0055 * (0.25 + 0.75 * down) * fold(u);
    return [x + u * flare, y, RAIL.z + z];
  };
  const layer = (side: number, u0: number, u1: number, d0: number, d1: number, col: number, lift = 0, mat: 'cloth' | 'trim' = 'cloth'): void => {
    const g = new THREE.PlaneGeometry(1, 1, 10, 8);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = u0 + (pos.getX(i) + 0.5) * (u1 - u0);
      const down = d0 + (0.5 - pos.getY(i)) * (d1 - d0);
      const p = at(u, down, side);
      pos.setXYZ(i, p[0], p[1], p[2] + side * lift);
    }
    g.computeVertexNormals();
    const geo = side > 0 ? g : flipped(g);
    if (geo !== g) g.dispose(); // flipped makes a copy: the plane is a temporary (region_leak counts every geometry)
    const from = b.parts.length;
    b.add(mat, col, geo);
    // P7-326: a shallower fold shade (0.45 floor to 0.6): in the den's dim west corner the deep folds read as black.
    b.shade(from, (px, py) => (0.6 + 0.55 * (0.5 + 0.5 * fold((px - x) / 1.07))) * (0.82 + 0.23 * Math.min(1, (shoulder - py) / h)));
  };
  for (const side of [1, -1]) {
    layer(side, -w / 2, w / 2, 0, 1, color);
    // The inside faces (seen up the hem from a rat's eye), a shade darker.
    const g = new THREE.PlaneGeometry(1, 1, 10, 4);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const p = at(-w / 2 + (pos.getX(i) + 0.5) * w, 0.6 + (0.5 - pos.getY(i)) * 0.4, side);
      pos.setXYZ(i, p[0], p[1], p[2] - side * 0.0004);
    }
    g.computeVertexNormals();
    const inner = side > 0 ? flipped(g) : g;
    if (inner !== g) g.dispose();
    b.add('cloth', new THREE.Color(color).multiplyScalar(0.65).getHex(), inner);
  }
  for (const [d0, d1, col] of opts.bands ?? []) for (const side of [1, -1]) layer(side, -w / 2 - 0.0005, w / 2 + 0.0005, d0, d1, col, 0.0007, opts.trim ? 'trim' : 'cloth');
  if (opts.sleeves) {
    for (const s of [-1, 1]) {
      const top = at(s * w / 2, 0.02, 1);
      const len = h * 0.62;
      const from = b.parts.length;
      b.cyl('cloth', color, 0.009, 0.012, len, { at: [top[0] + s * 0.006, top[1] - len / 2, RAIL.z], rot: [0, 0, s * 0.08] }, 8);
      b.shade(from, (_px, py) => 0.7 + 0.35 * Math.min(1, (top[1] - py) / len));
      b.cyl('cloth', new THREE.Color(color).multiplyScalar(0.7).getHex(), 0.0125, 0.0125, 0.008, { at: [top[0] + s * (0.006 + len * 0.04), top[1] - len + 0.004, RAIL.z], rot: [0, 0, s * 0.08] }, 8);
    }
  }
  // The hanger: a shallow wooden arch along the shoulders, the neck, and a wire hook over the rail.
  for (const s of [-1, 1]) b.cyl('wood', 0xb08a5a, 0.0026, 0.0026, w / 2 + 0.004, { at: [x + s * (w / 4 + 0.002), shoulder - slope / 2 + 0.002, RAIL.z], rot: [0, 0, s * (HALF_PI - Math.atan2(slope, w / 2))] }, 6);
  const neckTop = RAIL.y - 0.0085;
  b.cyl('metal', 0xb8bcc4, 0.0012, 0.0012, neckTop - shoulder, { at: [x, (neckTop + shoulder) / 2, RAIL.z] }, 4);
  b.add('metal', 0xb8bcc4, new THREE.TorusGeometry(0.0085, 0.0012, 4, 14, Math.PI * 1.65), { at: [x, RAIL.y, RAIL.z], rot: [0, HALF_PI, -HALF_PI] });
}

/**
 * P7-303: a scarf hung over the rail at x: two lengths of soft cloth down the front and back, round over the rail, a twist
 * of fold down each length, a fringe on both ends.
 */
function railScarf(b: PartBuilder, x: number, w: number, front: number, back: number, color: number, fringe: number, seed: number): void {
  const r = 0.0085;
  const total = front + back + Math.PI * r;
  const g = new THREE.PlaneGeometry(w, total, 4, 28);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const path = (t: number): [number, number] => {
    if (t < front) return [RAIL.y - (front - t), r];
    if (t < front + Math.PI * r) {
      const a = (t - front) / r;
      return [RAIL.y + Math.sin(a) * r, Math.cos(a) * r];
    }
    return [RAIL.y - (t - front - Math.PI * r), -r];
  };
  for (let i = 0; i < pos.count; i++) {
    const t = total / 2 - pos.getY(i);
    const [y, z] = path(t);
    const hang = Math.max(0, Math.abs(y - RAIL.y) / Math.max(front, back));
    const u = pos.getX(i);
    const wave = 0.004 * hang * Math.sin((u / w) * Math.PI * 2 + seed + t * 30);
    pos.setXYZ(i, x + u * (1 - 0.25 * (1 - hang)), y, RAIL.z + z + Math.sign(z) * wave);
  }
  g.computeVertexNormals();
  const from = b.parts.length;
  // The plane maps mirrored on the front length, so its flipped copy is the outside of the whole scarf.
  b.add('cloth', new THREE.Color(color).multiplyScalar(0.7).getHex(), g);
  b.add('cloth', color, flipped(g));
  b.shade(from, (px, py) => 0.62 + 0.45 * (0.5 + 0.5 * Math.sin(((px - x) / w) * Math.PI * 2 + seed + py * 40)));
  for (const [len, side] of [[front, 1], [back, -1]] as const) {
    for (let k = 0; k < 5; k++) b.box('cloth', fringe, [0.0018, 0.012, 0.0015], { at: [x - w * 0.4 + (k * w * 0.8) / 4, RAIL.y - len - 0.006, RAIL.z + side * r] });
  }
}

/** The wardrobe: two posts and a rail, the clan's clothes on hangers and two scarves over the rail, a steel mirror, a fedora and sunglasses. Wall at z = -0.15. */
function wardrobe(b: PartBuilder): void {
  b.box('wood', 0xcab08a, [0.5, 0.04, 0.28], { at: [0, 0.02, 0] });
  for (const x of [-0.23, 0.23]) b.cyl('wood', 0xcab08a, 0.01, 0.012, 0.52, { at: [x, 0.3, RAIL.z] }, 6);
  b.cyl('wood', 0xe0c88e, 0.006, 0.006, 0.5, { at: [0, RAIL.y, RAIL.z], rot: [0, 0, HALF_PI] }, 6);
  for (const x of [-0.23, 0.23]) b.sphere('wood', 0xb89a70, 0.012, { at: [x, RAIL.y + 0.012, RAIL.z] }, 8);
  // P7-303 (was flat cards): a red bandana and a maroon scarf over the rail, an indigo haori with sleeves, a black coat
  // with a gold obi, a moss green shirt with a pale hem band, each on its own hanger.
  // P7-326: paler cloth (the west corner is the den's dimmest: the old dyes read as dark blots at normal distance), and the
  // coat's gold obi and the shirt's pale hem are woven trim that keeps its colour (`trim`, unlit under 1).
  railScarf(b, -0.198, 0.03, 0.13, 0.09, 0xdc4a3a, 0xeed8ba, 1);
  garment(b, -0.115, 0.068, 0.17, 0x6e86bc, 2, { sleeves: true, bands: [[0.9, 0.96, 0x44527a]] });
  railScarf(b, -0.03, 0.032, 0.17, 0.12, 0xb24e46, 0x6a2c26, 4);
  garment(b, 0.048, 0.088, 0.2, 0x403f46, 5, { bands: [[0.3, 0.38, GOLD]], trim: true });
  garment(b, 0.157, 0.062, 0.15, 0x86a068, 6, { bands: [[0.86, 0.92, 0xd8ccae]], trim: true });
  // Fedora on a base peg, sunglasses on the plank.
  b.cyl('cloth', 0x2a2a30, 0.03, 0.032, 0.036, { at: [0.15, 0.058, 0.07] }, 12);
  b.cyl('cloth', 0x2a2a30, 0.056, 0.056, 0.004, { at: [0.15, 0.042, 0.07] }, 14);
  b.cyl('cloth', 0xc83a2a, 0.0325, 0.0325, 0.008, { at: [0.15, 0.062, 0.07] }, 12);
  for (const x of [-0.012, 0.012]) b.cyl('plastic', 0x0e0e12, 0.011, 0.011, 0.003, { at: [-0.12 + x, 0.045, 0.08], rot: [HALF_PI, 0, 0] }, 10);
  b.box('metal', 0xd9a93a, [0.012, 0.0015, 0.0015], { at: [-0.12, 0.045, 0.08] });
  // A small steel mirror leaning on the wall.
  b.cyl('steel', 0xdfe3ea, 0.075, 0.075, 0.006, { at: [0.0, 0.2, -0.14], rot: [HALF_PI + 0.12, 0, 0] }, 20);
  b.torus('metal', GOLD, 0.075, 0.004, { at: [0.0, 0.2, -0.135], rot: [0.12, 0, 0] }, 5, 20);
}

const wardrobeDef = def({
  id: 'den_wardrobe',
  label: "the clan's wardrobe",
  family: 'furniture',
  size: [0.5, 0.56, 0.292],
  usedBy: ['den'],
  surface: 'wood',
  shadow: false,
  build: wardrobe,
  colliders: () => [{ shape: 'cylinder', pos: [-0.23, 0.26, -0.05], halfHeight: 0.26, radius: 0.012 }, { shape: 'cylinder', pos: [0.23, 0.26, -0.05], halfHeight: 0.26, radius: 0.012 }],
});

/**
 * The doormat in front of the hatch Ginko waits at. The hatch itself (corroded frame, the door ajar on its hinge, the
 * chewed mortar round it) is part of the `open_hatch_tunnel` opening prefab (P2-048 attempt 2). Wall at z = 0.
 */
function hatch(b: PartBuilder): void {
  // A woven mat (the burlap weave, P2-048 attempt 3: flat cloth read as a plain red slab in the hatch close up).
  // P7-303: still read as a slab: now a thick woven mat with a bound edge, two pale woven bands, a worn and grubby middle
  // where the clan wipes its paws, and fringes of loose threads off both short ends. It lies on the soft route's towel
  // (`SOFT_ROUTE.towel`, 8 mm), which covered it and its border showed through.
  const w = 0.3;
  const d = 0.2;
  const zc = 0.17;
  const t = 0.004;
  let from = b.parts.length;
  b.box('burlap', 0xc0503e, [w - 0.02, t, d - 0.02], { at: [0, t / 2, zc] });
  b.shade(from, (x, _y, z) => 0.62 + 0.4 * Math.min(1, Math.hypot(x / (w * 0.32), (z - zc) / (d * 0.3)) ** 1.5));
  // The bound edge: a rolled border of dark cloth round all four sides, a little proud of the weave.
  from = b.parts.length;
  for (const s of [-1, 1]) {
    b.cyl('cloth', 0x5a3a2c, 0.0035, 0.0035, w, { at: [0, 0.0035, zc + s * (d / 2 - 0.004)], rot: [0, 0, HALF_PI] }, 6);
    b.cyl('cloth', 0x5a3a2c, 0.0035, 0.0035, d - 0.008, { at: [s * (w / 2 - 0.004), 0.0035, zc], rot: [HALF_PI, 0, 0] }, 6);
  }
  b.shade(from, (_x, y) => 0.7 + 0.5 * Math.min(1, y / 0.006));
  // Two pale woven bands across the short way.
  for (const x of [-0.09, 0.09]) b.box('burlap', 0xe0c8a0, [0.018, 0.0012, d - 0.024], { at: [x, t + 0.0005, zc] });
  // Fringes: loose threads off both short ends, splayed a little.
  for (const s of [-1, 1]) {
    for (let k = 0; k < 13; k++) {
      const z = zc - d / 2 + 0.012 + (k / 12) * (d - 0.024);
      const len = 0.014 + 0.006 * (hashNoise(k, s, 3) * 0.5 + 0.5);
      b.box('cloth', 0xd8b890, [len, 0.0016, 0.0022], { at: [s * (w / 2 + len / 2 - 0.002), 0.0012, z], rot: [0, hashNoise(k, s, 4) * 0.35, 0] });
    }
  }
  // Grit and a few dry paw prints on the worn middle.
  for (let k = 0; k < 4; k++) {
    const x = -0.05 + k * 0.035;
    const z = zc + (k % 2 ? 0.02 : -0.015);
    for (const [dx, dz, r] of [[0, 0, 0.006], [-0.006, -0.009, 0.0025], [0, -0.011, 0.0025], [0.006, -0.009, 0.0025]] as const) {
      b.cyl('burlap', 0x6a3a2c, r, r, 0.0006, { at: [x + dx, t + 0.0003, z + dz] }, 8);
    }
  }
}

const hatchDef = def({
  id: 'den_hatch',
  label: 'red woven doormat in front of the round hatch (the hatch is open_hatch_tunnel)',
  family: 'masonry',
  size: [0.335, 0.007, 0.2],
  usedBy: ['den', 'M01'],
  surface: 'cloth',
  shadow: false,
  build: hatch,
});

const nestDef = def({
  id: 'den_nest',
  label: 'receipt nest',
  family: 'small',
  size: [0.62, 0.06, 0.62],
  usedBy: ['den'],
  surface: 'cloth',
  shadow: false,
  // P2-114: a soft smooth mound of shredded receipts with a low rim (nest.ts). No collider (soft, the rat walks into it).
  build: buildNest,
});

/**
 * A red paper lantern (clan colour), hung over the shop. Built y up from the bottom of the lantern; the region adds the cord.
 * P7-244 (audit row 12): a round paper body with six thin ribs showing through it as dark rings, the paper dimmer toward
 * the black lacquer caps, a wire bail on the top cap, and the glow 20 percent lower (it was close to blowing out).
 */
export const LANTERN = { glow: 0.8, ribs: 6, y0: 0.009, y1: 0.087 } as const;
function lantern(b: PartBuilder): void {
  const { y0, y1 } = LANTERN;
  const radius = (t: number): number => 0.024 + 0.026 * Math.sin(Math.PI * t) ** 0.8;
  const profile: Array<[number, number]> = [];
  for (let i = 0; i <= 8; i++) profile.push([radius(i / 8), (y1 - y0) * (i / 8)]);
  const paper = new THREE.Color(0xff5a3a).multiplyScalar(LANTERN.glow).getHex();
  const from = b.parts.length;
  b.lathe('glow', paper, profile, { at: [0, y0, 0] }, 12);
  // The paper is thinner over the middle: brighter there, dimmer where it gathers at the caps.
  b.shade(from, (_x, y) => 0.72 + 0.28 * Math.sin(Math.PI * Math.min(1, Math.max(0, (y - y0) / (y1 - y0)))));
  // Ribs: thin bamboo hoops inside the paper, seen as dark rings (same 12 facets as the body, so they sit just proud).
  const rib = new THREE.Color(0x5a1a0c).getHex();
  for (let i = 1; i <= LANTERN.ribs; i++) {
    const t = i / (LANTERN.ribs + 1);
    b.torus('glow', rib, radius(t) + 0.0007, 0.0011, { at: [0, y0 + (y1 - y0) * t, 0], rot: [HALF_PI, 0, 0] }, 3, 12);
  }
  // Caps: black lacquer rings top and bottom, a wire bail over the top one.
  b.cyl('lacquer', 0x1c1816, 0.027, 0.027, 0.01, { at: [0, 0.005, 0] }, 10);
  b.cyl('lacquer', 0x1c1816, 0.027, 0.027, 0.01, { at: [0, y1 + 0.004, 0] }, 10);
  b.torus('metal', 0x2c2a28, 0.008, 0.0012, { at: [0, y1 + 0.009, 0] }, 3, 8);
}

const lanternDef = def({
  id: 'den_lantern',
  label: 'red paper lantern',
  family: 'small',
  size: [0.104, 0.105, 0.104],
  usedBy: ['den'],
  surface: 'cloth',
  shadow: false,
  build: lantern,
});

/** Denki's LED bead garland: a sagging black wire strung over the east room with coloured beads. Beads hang to y = 0; the wire's ends are 15 cm higher. */
function garland(b: PartBuilder): void {
  const pts: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push([-0.8 + t * 1.6, 0.016 + 0.14 * (2 * t - 1) ** 2, hashNoise(i, 1, 9) * 0.01]);
  }
  b.tube('rubber', 0x181a1f, pts, 0.0016, undefined, 4, 36);
  const colors = [0xff3d8b, 0x2ee6d6, 0xffb347, 0x7dff6a];
  for (let i = 1; i < 12; i++) {
    const p = pts[i] as V3;
    b.cyl('plastic', 0xe8e8e8, 0.0042, 0.0042, 0.004, { at: [p[0], p[1] - 0.003, p[2]] }, 8);
    b.sphere('glow', pick(colors, i), 0.0058, { at: [p[0], p[1] - 0.009, p[2]] }, 6);
  }
}

const garlandDef = def({
  id: 'den_led_garland',
  label: "Denki's LED bead garland",
  family: 'small',
  size: [1.601, 0.156, 0.025],
  usedBy: ['den'],
  surface: 'cloth',
  shadow: false,
  modern: true,
  build: garland,
});

// P7-281: the hub floor and upper brick dressing (`dressing.ts`).
export const DEN_PREFABS: PrefabDef[] = [shrineDef, chestDef, chestStockDef, stoveDef, pantryDef, stallDef, benchDef, benchPastDef, tetsuDef, wardrobeDef, hatchDef, nestDef, lanternDef, garlandDef, ...DEN_DRESS_PREFABS];
