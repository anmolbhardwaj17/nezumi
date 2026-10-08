import { def, type ColliderSpec, type PrefabDef } from '../library/types';
import { PartBuilder } from '../parts';
import { crackedBricks, culvert, gnawedHole, pipeGap, pit, roundTunnel, brokenVent, underGap, type OpeningShape } from './kit';

export * from './outline';
export * from './cut';
export { underGap, gnawedHole, pit, culvert, roundTunnel, pipeGap, brokenVent, crackedBricks, type OpeningShape } from './kit';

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
  size: [0.185, 0.178, 0.299],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.11, h: 0.125, chew: 0.006, bites: 3, biteR: 0.009, seed: 11, n: 56, lean: 0.08 },
    band: { w: 0.15, h: 0.16, spring: 0.075, chew: 0.014, bites: 4, biteR: 0.011, seed: 12 },
    bandMat: 'brick',
    bandColor: 0xc89a82,
    depth: 0.2,
    innerMat: 'concrete',
    innerColor: 0xb0a494,
    glow: 0x9a5a28,
    crumbs: PLASTER_CRUMBS,
    seed: 11,
  }),
});

/** A gnawed hole in a bare brick wall (the den): chewed mortar and broken brick at the edge, rubble tunnel. */
const HOLE_BRICK = reg({
  id: 'open_hole_brick',
  label: 'gnawed hole in a brick wall: chewed mortar, broken brick edge, rubble tunnel',
  family: 'masonry',
  mount: 'wall',
  size: [0.186, 0.153, 0.329],
  usedBy: ['den'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.12, h: 0.135, chew: 0.008, bites: 4, biteR: 0.011, seed: 21, n: 56, lean: -0.06 },
    depth: 0.22,
    innerMat: 'brick',
    innerColor: 0xd0b0a0,
    freshColor: 0xb8ad9c,
    rim: false,
    grooveMat: 'paint',
    grooveColor: 0x4a3226,
    glow: 0x8a4c1c,
    crumbs: BRICK_CRUMBS,
    seed: 21,
  }),
});

/** A hole chewed right through a board or a door (wood): fresh pale edges both sides, shavings on both floors. */
const HOLE_BOARD = reg({
  id: 'open_hole_board',
  label: 'hole gnawed through a wooden board, both sides',
  family: 'masonry',
  mount: 'wall',
  size: [0.141, 0.133, 0.234],
  usedBy: ['ramen_kitchen'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.1, h: 0.11, chew: 0.007, bites: 4, biteR: 0.01, seed: 31, n: 48, lean: 0.1 },
    depth: 0.03,
    through: true,
    innerMat: 'wood',
    innerColor: 0xb89a72,
    freshColor: 0xe2cfa6,
    grooveMat: 'paint',
    grooveColor: 0xd8c49a,
    crumbs: WOOD_CRUMBS,
    seed: 31,
  }),
});

/** A hole gnawed through a 20 cm partition (stealth_lab pocket): keeps a clear 12 x 9 cm squeeze. */
const HOLE_PARTITION = reg({
  id: 'open_hole_partition',
  label: 'hole gnawed through a 20 cm chipboard partition (12 x 9 cm clear)',
  family: 'masonry',
  mount: 'wall',
  size: [0.213, 0.135, 0.405],
  usedBy: ['den'],
  shadow: false,
  make: (b) => gnawedHole(b, {
    hole: { w: 0.15, h: 0.12, spring: 0.065, chew: 0.006, bites: 4, biteR: 0.009, seed: 41, n: 56, lean: 0.05 },
    depth: 0.2,
    through: true,
    innerMat: 'wood',
    innerColor: 0x9c8664,
    freshColor: 0xcdb98e,
    grooveMat: 'paint',
    grooveColor: 0xd2bf94,
    crumbs: WOOD_CRUMBS,
    seed: 41,
  }),
});

/** The round tunnel behind a wall hatch: rusty concrete pipe bending away, wet floor line, a cold light far in. */
const HATCH_TUNNEL = reg({
  id: 'open_hatch_tunnel',
  label: 'round tunnel behind a wall hatch, light far in',
  family: 'masonry',
  mount: 'wall',
  size: [0.242, 0.236, 0.42],
  usedBy: ['den'],
  shadow: false,
  make: (b) => roundTunnel(b, 0.118, 0.14, 0.42, { glow: 0x2a8a7a, backGlow: 0x2a6a62, backBias: [0.2, 0.3], seed: 51 }),
});

/** A brick culvert: voussoir ring with missing and cracked bricks, bars (one bent, one snapped), water running in. */
const CULVERT = reg({
  id: 'open_culvert',
  label: 'brick culvert with broken bars, water running in',
  family: 'masonry',
  mount: 'wall',
  size: [0.525, 0.379, 0.867],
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
  size: [0.194, 0.4, 0.396],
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
  size: [0.227, 0.212, 0.346],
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
  size: [0.871, 0.294, 0.447],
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

/** A low steel cabinet on levelling feet with the real detail under it (the under furniture kit on its own). */
const GAP_CABINET = reg({
  id: 'open_gap_cabinet',
  label: 'steel cabinet on feet: the gap under it with feet, coils, cord, dust bunnies, a lost coin',
  family: 'furniture',
  mount: 'free',
  size: [0.625, 0.513, 0.52],
  usedBy: ['ramen_kitchen'],
  shadow: true,
  make: (b) => {
    const gapH = 0.09;
    b.box('paint', 0x9aa0a6, [0.6, 0.41, 0.5], { at: [0, gapH + 0.205, 0] });
    b.box('paint', 0xb4bac0, [0.62, 0.02, 0.52], { at: [0, 0.5 + 0.01 - 0.01, 0] });
    b.box('paint', 0x14171b, [0.56, 0.012, 0.012], { at: [0, gapH - 0.006, 0.244] });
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
