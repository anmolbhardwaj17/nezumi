import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import { hashNoise, type PartBuilder, type V3 } from '../../prefabs/parts';
import { CHEST, LADDER, SHRINE, TETSU } from './layout';
import { buildNest } from './nest';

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

function shrineAndDais(b: PartBuilder): void {
  const { hx, hz, h } = SHRINE;
  // Dais: sewer brick base under an old wooden top, a lacquer red band between them (P2-066: 70 cm, the brick grew).
  const brickH = h - 0.1;
  b.box('brick', 0xe6d8cc, [hx * 2, brickH, hz * 2], { at: [0, brickH / 2, 0] });
  b.box('lacquer', 0xd8d0c8, [hx * 2 + 0.004, 0.012, hz * 2 + 0.004], { at: [0, brickH + 0.006, 0] });
  b.box('wood', 0xeadcc4, [hx * 2, 0.094, hz * 2], { at: [0, h - 0.047, 0] });
  // Shrine plate at the back, the torii in front of it, then the cap pile.
  const pz = -0.22;
  b.box('lacquer', 0xffffff, [0.34, 0.025, 0.18], { at: [0, h + 0.0125, pz] });
  for (const x of [-0.07, 0.07]) b.cyl('lacquer', RED, 0.008, 0.009, 0.16, { at: [x, h + 0.025 + 0.08, pz - 0.06] }, 8);
  b.box('lacquer', RED, [0.18, 0.012, 0.022], { at: [0, h + 0.025 + 0.166, pz - 0.06] });
  b.box('lacquer', 0x1c1816, [0.19, 0.005, 0.024], { at: [0, h + 0.025 + 0.174, pz - 0.06] });
  b.box('lacquer', RED, [0.15, 0.008, 0.014], { at: [0, h + 0.025 + 0.12, pz - 0.06] });
  // Omamori hanging from the crossbar: cord, red pouch, gold band and a bead.
  b.cyl('rubber', GOLD, 0.0008, 0.0008, 0.05, { at: [0, h + 0.025 + 0.095, pz - 0.05] }, 4);
  b.box('cloth', RED, [0.03, 0.042, 0.009], { at: [0, h + 0.025 + 0.055, pz - 0.05] });
  b.box('cloth', GOLD, [0.031, 0.006, 0.0095], { at: [0, h + 0.025 + 0.07, pz - 0.05] });
  b.sphere('metal', GOLD, 0.004, { at: [0, h + 0.025 + 0.03, pz - 0.05] }, 8);
  // Cap pile: rows of 5, 4, 3, 2 across two deep, in the shrine's colours.
  let n = 0;
  for (let lvl = 0; lvl < 4; lvl++) {
    const count = 5 - lvl;
    for (let i = 0; i < count; i++) {
      for (const dz of [-0.0145, 0.0145]) {
        const x = (i - (count - 1) / 2) * 0.028;
        cap(b, pick(CAP_COLORS, n++), [x, h + 0.025 + lvl * 0.0056, pz + 0.035 + dz]);
      }
    }
  }
  // An offering coin and a thimble of tea on the plate.
  b.cyl('metal', GOLD, 0.0115, 0.0115, 0.002, { at: [0.11, h + 0.026, pz + 0.05] }, 14);
  b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0055, 0.0212], [0.0078, 0.0188], [0.0085, 0.012], [0.0092, 0.0035], [0.0102, 0], [0.0098, 0.003], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [-0.11, h + 0.025, pz + 0.05] }, 12);
  // A stick of incense burning in the thimble.
  b.cyl('wood', 0xc9a46a, 0.0007, 0.0007, 0.05, { at: [-0.11, h + 0.025 + 0.03, pz + 0.05], rot: [0.08, 0, 0.1] }, 4);
  b.sphere('glow', 0xff7a3a, 0.0015, { at: [-0.1085, h + 0.025 + 0.057, pz + 0.0505] }, 5);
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
  size: [SHRINE.hx * 2 + 0.004, SHRINE.h + 0.201, 0.715],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: shrineAndDais,
  colliders: () => [box([SHRINE.hx, SHRINE.h / 2, SHRINE.hz], [0, SHRINE.h / 2, 0])],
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
        b.sphere('paint', k % 4 === 0 ? KNOB_BRASS : KNOB_WOOD, 0.0056, { at: [face + s * 0.006, y - 0.012, z] }, 8);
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
function chestStock(b: PartBuilder): void {
  const hx = CHEST.thickness / 2 - 0.004;
  const zl = -CHEST.length / 2 + 0.006;
  const zr = CHEST.length / 2 - 0.006;
  const H = CHEST_STOCK.h;
  // North: a slatted wooden tea crate, its slats and corner posts, a paper label and a twist of wire on the lid.
  const c0 = zl;
  const c1 = zl + 0.43;
  const cz = (c0 + c1) / 2;
  const cl = c1 - c0;
  b.box('wood', 0x9c7a52, [hx * 2 - 0.01, H - 0.006, cl - 0.01], { at: [0, (H - 0.006) / 2, cz] });
  for (let i = 0; i < 5; i++) {
    const y = 0.04 + i * ((H - 0.08) / 4);
    for (const s of [-1, 1]) b.box('wood', 0xb8946a, [0.008, 0.07, cl], { at: [s * (hx - 0.004), y, cz] });
  }
  for (const s of [-1, 1]) for (const t of [-1, 1]) b.box('wood', 0x6e5236, [0.016, H, 0.016], { at: [s * (hx - 0.008), H / 2, cz + t * (cl / 2 - 0.008)] });
  b.box('wood', 0xa98560, [hx * 2, 0.012, cl], { at: [0, H - 0.006, cz] });
  for (const s of [-1, 1]) b.box('paper', 0xe6dcc0, [0.002, 0.11, 0.16], { at: [s * (hx + 0.001), H * 0.55, cz + 0.04] });
  for (const s of [-1, 1]) b.box('paper', 0xb8423a, [0.0025, 0.03, 0.03], { at: [s * (hx + 0.0015), H * 0.55 + 0.03, cz - 0.02] });
  b.tube('metal', 0x8c8f94, [[-0.06, H + 0.002, cz - 0.1], [0, H + 0.004, cz - 0.08], [0.06, H + 0.002, cz - 0.11]], 0.0015, undefined, 4, 8);
  // Middle: two cardboard cartons, the upper one a little turned, brown tape over the top and a string tie.
  const m0 = c1 + 0.006;
  const m1 = m0 + 0.41;
  const mz = (m0 + m1) / 2;
  const ml = m1 - m0;
  const lowH = 0.3;
  b.box('cardboard', 0xc49a62, [hx * 2 - 0.004, lowH, ml], { at: [0, lowH / 2, mz] });
  b.box('cardboard', 0xb38a56, [hx * 2 - 0.012, H - lowH, ml - 0.012], { at: [0, lowH + (H - lowH) / 2, mz], rot: [0, 0.025, 0] });
  b.box('paper', 0x8a6a3e, [0.05, 0.003, ml - 0.01], { at: [0, H + 0.0015, mz], rot: [0, 0.025, 0] });
  for (const s of [-1, 1]) b.box('paper', 0x8a6a3e, [0.003, 0.06, 0.05], { at: [s * (hx - 0.004), H - 0.03, mz] });
  b.box('paper', 0x8a6a3e, [hx * 2 + 0.002, 0.05, 0.003], { at: [0, lowH - 0.02, m0 - 0.0005] });
  for (const s of [-1, 1]) b.box('cloth', 0xd8cfb8, [0.003, H + 0.004, 0.004], { at: [s * (hx - 0.002), H / 2, mz + 0.08] });
  b.box('cloth', 0xd8cfb8, [hx * 2, 0.004, 0.004], { at: [0, H + 0.002, mz + 0.08] });
  b.sphere('cloth', 0xd8cfb8, 0.009, { at: [0.02, H + 0.008, mz + 0.08] }, 6);
  // South: a bundle wrapped in an indigo furoshiki, its knot on top.
  const s0 = m1 + 0.006;
  const s1 = zr;
  const sz = (s0 + s1) / 2;
  const sl = s1 - s0;
  b.box('cloth', 0x2e3c5c, [hx * 2 - 0.006, H - 0.03, sl - 0.004], { at: [0, (H - 0.03) / 2, sz] });
  b.box('cloth', 0x34446a, [hx * 2 - 0.03, 0.03, sl - 0.03], { at: [0, H - 0.015, sz] });
  for (const s of [-1, 1]) b.box('cloth', 0xd6d0c0, [0.004, 0.08, 0.08], { at: [s * (hx - 0.002), H * 0.4, sz + 0.05], rot: [0.785, 0, 0] });
  b.sphere('cloth', 0x2a3654, 0.03, { at: [0, H + 0.004, sz], scale: [1.4, 0.6, 1] }, 8);
  for (const s of [-1, 1]) b.box('cloth', 0x2a3654, [0.05, 0.012, 0.022], { at: [s * 0.04, H + 0.006, sz], rot: [0, 0, s * 0.5] });
}

const chestStockDef = def({
  id: 'den_chest_stock',
  label: "Miso's stock stacked on the matchbox chest, up into the arch",
  family: 'furniture',
  size: [0.294, 0.581, 1.288],
  usedBy: ['den', 'M01'],
  surface: 'wood',
  shadow: true,
  modern: true,
  build: chestStock,
  colliders: () => [box([CHEST.thickness / 2, CHEST_STOCK.h / 2, CHEST.length / 2], [0, CHEST_STOCK.h / 2, 0])],
});

/** Obaa Miso's stove: a tin can with a vent, bottle-cap pot rests, a pot, a flue to the kitchen above, a chopping block. Wall at z = -0.28. */
function stove(b: PartBuilder): void {
  const sx = -0.08;
  const sz = -0.13;
  b.cyl('rust', 0xd6b896, 0.092, 0.095, 0.22, { at: [sx, 0.11, sz] }, 18);
  b.torus('steel', 0xa0a4ab, 0.093, 0.0045, { at: [sx, 0.218, sz], rot: [HALF_PI, 0, 0] }, 5, 18);
  b.torus('steel', 0x8c9098, 0.095, 0.0035, { at: [sx, 0.05, sz], rot: [HALF_PI, 0, 0] }, 5, 18);
  // Vent door at the front with the fire glowing behind it.
  b.box('rubber', 0x120e0c, [0.07, 0.075, 0.014], { at: [sx, 0.075, sz + 0.088] });
  b.box('glow', 0xff8a2a, [0.05, 0.034, 0.004], { at: [sx, 0.058, sz + 0.093] });
  b.box('steel', 0x9aa0a8, [0.082, 0.007, 0.012], { at: [sx, 0.118, sz + 0.09] });
  // Pot rests (three bottle caps) and the pot.
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4;
    cap(b, 0xb8bcc4, [sx + Math.cos(a) * 0.04, 0.22, sz + Math.sin(a) * 0.04]);
  }
  const outer: Array<[number, number]> = [[0, 0], [0.05, 0], [0.058, 0.012], [0.062, 0.08], [0.066, 0.088]];
  const inner: Array<[number, number]> = [[0.066, 0.088], [0.062, 0.084], [0.058, 0.014], [0, 0.014]];
  b.lathe('metal', 0x3a3a40, outer, { at: [sx, 0.2258, sz] }, 18);
  b.lathe('metal', 0x2c2c32, inner, { at: [sx, 0.2258, sz] }, 18);
  b.cyl('glue', 0xa8723a, 0.056, 0.056, 0.002, { at: [sx, 0.2258 + 0.068, sz] }, 18);
  b.torus('metal', 0x2c2c32, 0.012, 0.0022, { at: [sx + 0.074, 0.2258 + 0.07, sz], rot: [0, HALF_PI, 0] }, 4, 10);
  // Wooden spoon (a chopstick) resting in the pot.
  b.cyl('wood', 0xe0c88e, 0.0028, 0.0034, 0.13, { at: [sx + 0.02, 0.2258 + 0.1, sz - 0.01], rot: [0.5, 0, -0.4] }, 5);
  // Flue: up from the lid, a bend, then along the back wall to the ceiling.
  const flue: V3[] = [[sx - 0.02, 0.3, sz - 0.02], [sx - 0.02, 0.5, sz - 0.04], [sx - 0.02, 0.7, sz - 0.12], [sx - 0.02, 0.9, sz - 0.14], [sx - 0.02, 1.9, sz - 0.14]];
  b.tube('rust', 0xc8b49a, flue, 0.028, undefined, 8, 20);
  for (const y of [1.0, 1.5]) b.box('steel', 0x9aa0a8, [0.07, 0.016, 0.03], { at: [sx - 0.02, y, sz - 0.135] });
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
  b.sphere('glow', 0xbfeaff, 0.013, { at: [0.327, top + 0.29, -0.163] }, 8);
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

/** What stood in Denki's corner before he came: an old crate, a broken plank and a sack. */
function benchPast(b: PartBuilder): void {
  b.box('wood', 0xa08a68, [0.5, 0.3, 0.32], { at: [0, 0.15, 0] });
  for (const y of [0.1, 0.2]) b.box('wood', 0x7a6648, [0.504, 0.02, 0.324], { at: [0, y, 0] });
  b.box('wood', 0xb8a27e, [0.45, 0.012, 0.1], { at: [0.35, 0.18, 0.18], rot: [0, 0.4, 0.55] });
  b.sphere('burlap', 0xd8c090, 0.06, { at: [-0.4, 0.05, 0.1], scale: [1, 0.8, 0.9] }, 9);
  b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0078, 0.0188], [0.0092, 0.0035], [0.0102, 0], [0.0092, 0.012], [0.0085, 0.0205], [0, 0.024]], { at: [0.1, 0.3, 0] }, 10);
}

const benchPastDef = def({
  id: 'den_bench_past',
  label: 'old crate where the workbench will be',
  family: 'furniture',
  size: [1.009, 0.324, 0.464],
  usedBy: ['den'],
  surface: 'wood',
  shadow: true,
  build: benchPast,
  colliders: () => [box([0.25, 0.15, 0.16], [0, 0.15, 0])],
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

/** The wardrobe: two posts and a bar, hats and scarves on hangers, a steel mirror, sunglasses. Wall at z = -0.15. */
function wardrobe(b: PartBuilder): void {
  b.box('wood', 0xcab08a, [0.5, 0.04, 0.28], { at: [0, 0.02, 0] });
  for (const x of [-0.23, 0.23]) b.cyl('wood', 0xcab08a, 0.01, 0.012, 0.52, { at: [x, 0.3, -0.05] }, 6);
  b.cyl('wood', 0xe0c88e, 0.006, 0.006, 0.5, { at: [0, 0.54, -0.05], rot: [0, 0, HALF_PI] }, 6);
  const fabrics: Array<[number, number, number, number, number]> = [
    [-0.15, 0.4, 0x4a5a78, 0.05, 0.2],
    [-0.05, 0.43, 0x6a3a3a, 0.07, 0.16],
    [0.06, 0.38, 0x2a2418, 0.1, 0.2],
    [0.17, 0.43, 0x5a6a4a, 0.06, 0.16],
  ];
  for (const [x, y, col, w, h] of fabrics) {
    b.box('cloth', col, [w, h, 0.01], { at: [x, y, -0.05] });
    b.cyl('wood', 0xe0c88e, 0.002, 0.002, 0.05, { at: [x, y + h / 2 + 0.02, -0.05], rot: [0, 0, 0.7] }, 4);
  }
  b.box('cloth', GOLD, [0.1, 0.012, 0.011], { at: [0.06, 0.34, -0.05] });
  // Red bandana cone, fedora on a base peg, sunglasses on the plank.
  b.cyl('cloth', RED, 0.0, 0.045, 0.06, { at: [-0.2, 0.42, 0.0], scale: [1, 1, 0.3] }, 4);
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
  b.box('burlap', 0xd04a3a, [0.3, 0.006, 0.2], { at: [0, 0.003, 0.17] });
  b.box('burlap', 0x6a5440, [0.3, 0.0065, 0.016], { at: [0, 0.003, 0.09] });
  b.box('burlap', 0x6a5440, [0.3, 0.0065, 0.016], { at: [0, 0.003, 0.25] });
}

const hatchDef = def({
  id: 'den_hatch',
  label: 'red doormat in front of the round hatch',
  family: 'masonry',
  size: [0.3, 0.0065, 0.2],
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

/** A red paper lantern (clan colour), hung over the shop. Built y up from the bottom of the lantern; the region adds the cord. */
function lantern(b: PartBuilder): void {
  b.lathe('glow', 0xff5a3a, [[0.0, 0.0], [0.022, 0.0], [0.04, 0.012], [0.05, 0.04], [0.04, 0.07], [0.022, 0.082], [0.0, 0.082]], { at: [0, 0.006, 0] }, 12);
  for (const y of [0.0, 0.088]) b.cyl('lacquer', 0x1c1816, 0.024, 0.024, 0.008, { at: [0, y + 0.004, 0] }, 10);
  for (const [y, r] of [[0.02, 0.043], [0.045, 0.0505], [0.07, 0.043]] as const) b.torus('lacquer', 0x1c1816, r, 0.0016, { at: [0, y + 0.006, 0], rot: [HALF_PI, 0, 0] }, 4, 14);
}

const lanternDef = def({
  id: 'den_lantern',
  label: 'red paper lantern',
  family: 'small',
  size: [0.1, 0.096, 0.1],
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

export const DEN_PREFABS: PrefabDef[] = [shrineDef, chestDef, chestStockDef, stoveDef, pantryDef, stallDef, benchDef, benchPastDef, tetsuDef, wardrobeDef, hatchDef, nestDef, lanternDef, garlandDef];
