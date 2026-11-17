import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../library/types';
import { PartBuilder } from '../parts';
import { crackedBricks, culvert, gnawedHole, pipeGap, pit, roundTunnel, brokenVent, underGap, wallFilm, type OpeningShape } from './kit';

export * from './outline';
export * from './cut';
export * from './floorPieces';
export { underGap, gnawedHole, pit, culvert, roundTunnel, pipeGap, brokenVent, crackedBricks, dustPatch, wallFilm, wallSpill, SILL_SINK, FLOOR_LIFT, type OpeningShape } from './kit';

/**
 * Opening prefabs (P2-048, VERIFY.md rubric 9). They live outside the prop library because they are not props: a wall
 * opening only makes sense with the wall cut by its outline (`openingShape(id).cut`, see cut.ts), and pits sit below the
 * floor. Regions register them on their PropKit (`kit.register(OPENING_PREFABS)`) and place them like any prefab:
 * origin on the floor at the middle of the opening, wall face at z = 0, room toward +z (a floor opening: centred on the
 * hole, surface at y = 0). `prefab_gallery` shows every one at rat height on its own cut wall and floor.
 */
export type OpeningMount = 'wall' | 'floor' | 'free';

export interface OpeningDef extends PrefabDef {
  mount: OpeningMount;
  /** For a wall opening: the height of its sill above the floor it stands on (0 for most). */
  sill?: number;
}

const PLASTER_CRUMBS: Array<['paint' | 'concrete', number]> = [['paint', 0xd6cfc0], ['paint', 0xc2baab], ['concrete', 0x9a5a44], ['paint', 0xddd6c8]];
const BRICK_CRUMBS: Array<['concrete', number]> = [['concrete', 0x9a5a44], ['concrete', 0xb4ab9c], ['concrete', 0x7a4636]];
const WOOD_CRUMBS: Array<['paint', number]> = [['paint', 0xe2cfa6], ['paint', 0xcdb68c], ['paint', 0xd8c49a]];

const mk = (d: Omit<OpeningDef, 'build'> & { make(b: PartBuilder): OpeningShape | void }): OpeningDef => {
  const { make, ...rest } = d;
  return { ...def({ ...rest, build: (b) => void make(b) }), mount: d.mount, ...(d.sill !== undefined ? { sill: d.sill } : {}) };
};

const MAKERS: Record<string, (b: PartBuilder) => OpeningShape | void> = {};
const reg = (d: Omit<OpeningDef, 'build'> & { make(b: PartBuilder): OpeningShape | void }): OpeningDef => {
  MAKERS[d.id] = d.make;
  return mk(d);
};

/** The classic cartoon mouse hole, grimy: chewed arch in plaster, a crumbled band of brick round it, a tunnel bending into the dark. */
const HOLE_PLASTER = reg({
  id: 'open_hole_plaster',
  label: 'gnawed mouse hole in a plastered wall: crumbled plaster, exposed brick, tunnel',
  family: 'masonry',
  mount: 'wall',
  size: [0.185, 0.178, 0.321],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.11, h: 0.125, chew: 0.006, bites: 3, biteR: 0.009, seed: 11, n: 56, lean: 0.08 },
    band: { w: 0.15, h: 0.16, spring: 0.075, chew: 0.014, bites: 4, biteR: 0.011, seed: 12 },
    bandMat: 'brick',
    bandColor: 0xc89a82,
    depth: 0.2,
    // Turns left (seen from the room): the follow camera in the kitchen looks in from that side, so the lit outer wall faces it.
    turn: -1,
    innerMat: 'concrete',
    innerColor: 0xb0a494,
    glow: 0x9a5a28,
    grooveColor: 0xd8c0a8,
    crumbs: PLASTER_CRUMBS,
    dust: 0x9a948a,
    seed: 11,
  }),
});

/** A gnawed hole in a bare brick wall (the den): chewed mortar and broken brick at the edge, rubble tunnel. */
const HOLE_BRICK = reg({
  id: 'open_hole_brick',
  label: 'gnawed hole in a brick wall: chewed mortar, broken brick edge, rubble tunnel',
  family: 'masonry',
  mount: 'wall',
  size: [0.191, 0.156, 0.341],
  usedBy: ['den'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.12, h: 0.135, chew: 0.008, bites: 4, biteR: 0.011, seed: 21, n: 56, lean: -0.06 },
    depth: 0.22,
    turn: -1,
    innerMat: 'brick',
    innerColor: 0xf4d6c4,
    freshColor: 0xc8a894,
    rim: false,
    grooveColor: 0xe0c8b4,
    ao: 0.72,
    glow: 0x8a4c1c,
    // The den corner is dark: a stronger warm spill makes the hole read from the follow camera (P2-048 attempt 2); P2-086:
    // the spill is the only light now (no glow plate), on the outer wall of the turn.
    spill: 0.85,
    spillWrap: 0.35,
    crumbs: BRICK_CRUMBS,
    dust: 0xb4a898,
    seed: 21,
  }),
});

/** A hole chewed right through a board or a door (wood): fresh pale edges both sides, shavings on both floors. */
const HOLE_BOARD = reg({
  id: 'open_hole_board',
  label: 'hole gnawed through a wooden board, both sides',
  family: 'masonry',
  mount: 'wall',
  size: [0.152, 0.137, 0.234],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.1, h: 0.11, chew: 0.007, bites: 4, biteR: 0.01, seed: 31, n: 48, lean: 0.1 },
    depth: 0.03,
    through: true,
    innerMat: 'wood',
    innerColor: 0xb89a72,
    freshColor: 0xc4ac84,
    grooveColor: 0xf0dcb4,
    crumbs: WOOD_CRUMBS,
    dust: 0x9a8c72,
    seed: 31,
  }),
});

/** A hole gnawed through a 20 cm partition (stealth_lab pocket): keeps a clear 12 x 9 cm squeeze. */
const HOLE_PARTITION = reg({
  id: 'open_hole_partition',
  label: 'hole gnawed through a 20 cm chipboard partition (12 x 9 cm clear)',
  family: 'masonry',
  mount: 'wall',
  size: [0.213, 0.142, 0.405],
  usedBy: ['den'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.15, h: 0.12, spring: 0.065, chew: 0.006, bites: 4, biteR: 0.009, seed: 41, n: 56, lean: 0.05 },
    depth: 0.2,
    through: true,
    // The cut edge of chipboard (P2-048 attempt 3: flat near black before): pale pressed chips, the concrete grain tinted.
    innerMat: 'concrete',
    innerColor: 0xf4c088,
    throughShade: 0.3,
    bounce: 0.22,
    freshColor: 0xcdb98e,
    grooveColor: 0xe8d4aa,
    crumbs: WOOD_CRUMBS,
    dust: 0x968a70,
    seed: 41,
  }),
});

/**
 * A round steel hatch in a brick wall and the tunnel behind it: corroded frame, the door swung open on its hinge, the
 * mortar round the frame chewed back, silt along the bottom, grit spilled under the lip, a cold haze far in.
 */
const HATCH_TUNNEL = reg({
  id: 'open_hatch_tunnel',
  label: 'round steel hatch, open, in a chewed brick wall: silted tunnel, cold light far in',
  family: 'masonry',
  mount: 'wall',
  size: [0.453, 0.333, 0.66],
  usedBy: ['den'],
  shadow: false,
  make: (b) => roundTunnel(b, 0.118, 0.14, 0.42, { backGlow: 0x2a6a62, turn: { dir: 1, straight: 0.17, radius: 0.21, angle: 1.25, tail: 0.04 }, seed: 51, hatch: true, silt: true }),
});

/** A brick culvert: voussoir ring with missing and cracked bricks, bars (one bent, one snapped), water running in. */
const CULVERT = reg({
  id: 'open_culvert',
  label: 'brick culvert with broken bars, water running in',
  family: 'masonry',
  mount: 'wall',
  size: [0.645, 0.379, 0.927],
  usedBy: ['den'],
  shadow: false,
  make: (b) => culvert(b, { w: 0.36, h: 0.3, depth: 0.75, water: 0.04, bars: 7, glow: 0x2a6a6a, backGlow: 0x3a6a64, seed: 61 }),
});

/** A pipe through a ragged hole: the gap round the pipe shows the dark wall inside. */
const PIPE_GAP = reg({
  id: 'open_pipe_gap',
  label: 'pipe through a ragged hole in the wall',
  family: 'masonry',
  mount: 'wall',
  size: [0.242, 0.393, 0.396],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => pipeGap(b, { r: 0.04, gap: 0.022, cy: 0.3, out: 0.12, seed: 71 }),
});

/** A broken wall vent: a missing and a hanging louvre, a dusty duct behind. */
const VENT_BROKEN = reg({
  id: 'open_vent_broken',
  label: 'broken wall vent: louvres missing and hanging, dusty duct',
  family: 'masonry',
  mount: 'wall',
  size: [0.244, 0.28, 0.396],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => brokenVent(b, { w: 0.2, h: 0.12, y0: 0.08, depth: 0.25, seed: 81 }),
});

/** Cracked bricks round a hole at the foot of a wall where two bricks fell out. */
const BRICKS_CRACKED = reg({
  id: 'open_bricks_cracked',
  label: 'cracked bricks, two fallen out at the foot of the wall',
  family: 'masonry',
  mount: 'wall',
  size: [0.76, 0.223, 0.449],
  usedBy: ['den'],
  shadow: false,
  make: (b) => crackedBricks(b, { seed: 91 }),
});

/** A street gutter pit under its grate: leaves, a can and butts on black water, slime down the walls. */
const GUTTER_PIT = reg({
  id: 'open_gutter_pit',
  label: 'street gutter pit with its grate (one bar bent, one missing)',
  family: 'utility',
  mount: 'floor',
  size: [0.692, 0.333, 0.252],
  usedBy: ['den'],
  shadow: false,
  make: (b) => pit(b, { w: 0.66, d: 0.22, depth: 0.32, theme: 'street', bars: 14, glow: null, seed: 101 }),
});

/** The kitchen floor drain pit: noodles and a chopstick on grey water, a warm glow from the pipe down to the den. */
const DRAIN_PIT = reg({
  id: 'open_drain_pit',
  label: 'kitchen floor drain pit with its grate, the den glowing far below',
  family: 'utility',
  mount: 'floor',
  size: [0.302, 0.313, 0.302],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => pit(b, { w: 0.27, d: 0.27, depth: 0.3, theme: 'kitchen', bars: 7, glow: 0x9a5a20, seed: 111 }),
});

/**
 * A low enamelled steel cabinet on levelling feet with the real detail under it (the under furniture kit on its own):
 * two doors with pressed panels and pull handles, a stainless worktop with a rolled front edge, a vent strip, a label,
 * scuffs and rust at the foot of the doors.
 */
const GAP_CABINET = reg({
  id: 'open_gap_cabinet',
  label: 'steel cabinet on feet: the gap under it with feet, coils, cord, dust bunnies, a lost coin',
  family: 'furniture',
  mount: 'free',
  size: [0.62, 0.568, 0.532],
  usedBy: ['ramen_kitchen'],
  shadow: true,
  make: (b) => {
    const gapH = 0.09;
    const top = 0.5;
    const bodyH = top - gapH;
    const ENAMEL = 0xc4d8dc;
    const fz = 0.25;
    // Carcass (its bottom is the only face on the gap's ceiling: nothing else may share that plane).
    b.box('enamel', ENAMEL, [0.6, bodyH, 0.48], { at: [0, gapH + bodyH / 2, -0.01] });
    // Stainless worktop with a rolled front edge and a little upstand at the back.
    b.box('steel', 0xd8dce0, [0.62, 0.016, 0.52], { at: [0, top + 0.008, 0.002] });
    b.cyl('steel', 0xc8ccd0, 0.009, 0.009, 0.62, { at: [0, top + 0.007, 0.262], rot: [0, 0, Math.PI / 2] }, 10);
    b.box('steel', 0xc8ccd0, [0.62, 0.05, 0.012], { at: [0, top + 0.04, -0.252] });
    // Two doors, each a pressed panel inside a flat border, a dark seam between them and round the edge.
    for (const sx of [-1, 1]) {
      const cx = sx * 0.1475;
      const df = b.parts.length;
      b.box('enamel', 0xd0e4e8, [0.287, bodyH - 0.03, 0.012], { at: [cx, gapH + 0.018 + (bodyH - 0.03) / 2, fz - 0.017] });
      b.box('enamel', 0xc8dce0, [0.23, bodyH - 0.1, 0.006], { at: [cx, gapH + 0.05 + (bodyH - 0.1) / 2, fz - 0.009] });
      // A little darker toward the floor where mops and boots hit it.
      b.shade(df, (_x, y) => 0.8 + 0.2 * Math.min(1, (y - gapH) / 0.2));
      // Pull handle on standoffs, near the middle seam.
      const hx = cx - sx * 0.11;
      b.box('steel', 0xc8ccd2, [0.012, 0.13, 0.012], { at: [hx, gapH + bodyH * 0.62, fz + 0.018] });
      for (const dy of [-0.055, 0.055]) b.cyl('steel', 0xb0b4ba, 0.004, 0.004, 0.02, { at: [hx, gapH + bodyH * 0.62 + dy, fz + 0.004], rot: [Math.PI / 2, 0, 0] }, 8);
      // Hinges on the outer edge.
      for (const y of [gapH + 0.06, top - 0.05]) b.cyl('enamel', 0x6a7478, 0.005, 0.005, 0.04, { at: [sx * 0.296, y, fz - 0.008] }, 8);
      // Rust blooming at the bottom corner and scuffs on the lower door.
      wallFilm(b, cx + sx * 0.09, gapH + 0.05, fz - 0.011, 0.07, 0.06, 0x6a3a1e);
      wallFilm(b, cx - sx * 0.02, gapH + 0.09, fz - 0.005, 0.16, 0.06, 0x3a3634);
    }
    b.box('rubber', 0x101214, [0.004, bodyH - 0.03, 0.006], { at: [0, gapH + 0.018 + (bodyH - 0.03) / 2, fz - 0.014] });
    // Keyhole, a vent strip on the left door, the maker's label and a paper tag.
    b.cyl('metal', 0x7c8088, 0.006, 0.006, 0.004, { at: [0.035, gapH + bodyH * 0.8, fz - 0.009], rot: [Math.PI / 2, 0, 0] }, 10);
    for (let k = 0; k < 6; k++) b.box('rubber', 0x1c2022, [0.12, 0.003, 0.004], { at: [-0.15, gapH + 0.05 + k * 0.009, fz - 0.007] });
    b.box('paint', 0xd8d2c0, [0.06, 0.022, 0.002], { at: [0.15, top - 0.04, fz - 0.005] });
    b.box('paint', 0xb83a2c, [0.05, 0.004, 0.0025], { at: [0.15, top - 0.034, fz - 0.005] });
    b.box('paper', 0xe8e0cc, [0.05, 0.065, 0.002], { at: [-0.19, gapH + bodyH * 0.72, fz - 0.004], rot: [0, 0, 0.08] });
    // The underside (P2-086: a uniform pure black band in the close shot): bounce light off the floor as an additive warm
    // haze facing down, brightest at the open front and fading in blotches toward the back, a grime film and a label.
    const under = new THREE.PlaneGeometry(0.58, 0.46, 8, 8);
    under.rotateX(Math.PI / 2);
    b.add('paper', 0xd8d0bc, new THREE.PlaneGeometry(0.06, 0.035).rotateX(Math.PI / 2), { at: [0.12, gapH - 0.0006, 0.12], rot: [0, 0.2, 0] });
    b.add('dust', 0x2e2a24, new THREE.PlaneGeometry(0.4, 0.3).rotateX(Math.PI / 2), { at: [-0.05, gapH - 0.0009, 0.02] });
    const uf = b.parts.length;
    b.add('haze', 0x6e665a, under, { at: [0, gapH - 0.0014, 0.0] });
    b.shade(uf, (x, _y, z) => (0.12 + 0.6 * Math.pow(Math.min(1, Math.max(0, (z + 0.23) / 0.46)), 1.6)) * (0.8 + 0.2 * Math.sin(x * 23 + z * 17)));
    underGap(b, { w: 0.58, back: -0.24, front: 0.24, h: gapH, coils: true, cable: true, coin: true, bunnies: 5, seed: 121 });
  },
  colliders: (): ColliderSpec[] => [{ shape: 'box', pos: [0, 0.09 + 0.205, 0], half: [0.3, 0.205, 0.25] }],
});

export const OPENING_PREFABS: readonly OpeningDef[] = [HOLE_PLASTER, HOLE_BRICK, HOLE_BOARD, HOLE_PARTITION, HATCH_TUNNEL, CULVERT, PIPE_GAP, VENT_BROKEN, BRICKS_CRACKED, GUTTER_PIT, DRAIN_PIT, GAP_CABINET];

const SHAPES = new Map<string, OpeningShape>();

/** The cut and clear outlines of an opening (built once on a scratch builder, geometry thrown away). */
export function openingShape(id: string): OpeningShape {
  const hit = SHAPES.get(id);
  if (hit) return hit;
  const make = MAKERS[id];
  if (!make) throw new Error(`unknown opening: ${id}`);
  const b = new PartBuilder();
  const shape = make(b);
  for (const p of b.parts) p.geo.dispose();
  if (!shape) throw new Error(`opening ${id} has no outline`);
  SHAPES.set(id, shape);
  return shape;
}

export const openingDef = (id: string): OpeningDef => {
  const d = OPENING_PREFABS.find((o) => o.id === id);
  if (!d) throw new Error(`unknown opening: ${id}`);
  return d;
};
