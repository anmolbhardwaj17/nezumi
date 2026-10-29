import { def, type PrefabDef } from './types';

const HALF_PI = Math.PI / 2;

/**
 * P5-005 floating platforms (GAME.md "Chapter 4 systems": Floating platforms): trash rafts 0.6 to 1.2 m across that float on
 * the storm drains' currents (`systems/rafts.ts`, `world/raftField.ts` drives them; the raft's deck top is the highest point
 * and is where the moving collider's top sits). Each is one or two surfaces, so a raft is one or two draw calls. They do not
 * cast shadows (a low thing on water; shadow passes count as draw calls).
 */
export const RAFT_PREFABS: PrefabDef[] = [
  def({
    id: 'raft_crate_lid',
    label: 'crate lid raft (upside down, floating)',
    family: 'container',
    size: [0.6, 0.09, 0.45],
    usedBy: ['storm_drains', 'M31', 'M36'],
    surface: 'wood',
    shadow: false,
    build(b) {
      // A blue plastic crate lid floating upside down: a flat deck with a skirt round it that holds the air.
      const W = 0.6;
      const D = 0.45;
      const H = 0.09;
      const deck = 0x4a769c;
      const skirt = 0x3c6386;
      b.box('plastic', deck, [W, 0.014, D], { at: [0, H - 0.007, 0] });
      for (const sz of [-1, 1]) b.box('plastic', skirt, [W, H - 0.014, 0.012], { at: [0, (H - 0.014) / 2, sz * (D / 2 - 0.006)] });
      for (const sx of [-1, 1]) b.box('plastic', skirt, [0.012, H - 0.014, D - 0.024], { at: [sx * (W / 2 - 0.006), (H - 0.014) / 2, 0] });
      // The lid's grid of slots (dark insets flush with the deck) and two hand holds at the ends.
      for (let i = 0; i < 5; i++)
        for (let k = 0; k < 3; k++) b.box('plastic', 0x22384c, [0.075, 0.0012, 0.028], { at: [-0.2 + i * 0.1, H - 0.0004, -0.12 + k * 0.12] });
      for (const sx of [-1, 1]) b.box('plastic', 0x1c2c3a, [0.03, 0.0012, 0.1], { at: [sx * 0.265, H - 0.0004, 0] });
      // A faded white label, a scuffed band and drain grime along the waterline.
      b.box('plastic', 0xd8d4c6, [0.07, 0.0012, 0.045], { at: [0.12, H - 0.0003, 0.17], rot: [0, 0.1, 0] });
      b.box('plastic', 0x5f7a86, [0.32, 0.0012, 0.05], { at: [-0.1, H - 0.0003, -0.2], rot: [0, -0.05, 0] });
      for (const sz of [-1, 1]) b.box('plastic', 0x34506a, [W - 0.01, 0.018, 0.0016], { at: [0, 0.015, sz * (D / 2 + 0.0008)] });
      for (const sx of [-1, 1]) b.box('plastic', 0x34506a, [0.0016, 0.018, D - 0.01], { at: [sx * (W / 2 + 0.0008), 0.015, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.045, 0], half: [0.3, 0.045, 0.225] }],
  }),
  def({
    id: 'raft_foam_block',
    label: 'styrofoam block raft (chipped, taped)',
    family: 'container',
    size: [0.7, 0.15, 0.5],
    usedBy: ['storm_drains', 'M31', 'M36'],
    surface: 'cardboard',
    shadow: false,
    build(b) {
      // A packing block of styrofoam: chipped at two corners (a lower step), a strip of brown tape round it, oily stains.
      const W = 0.7;
      const H = 0.15;
      const D = 0.5;
      b.box('styrofoam', 0xf0eee4, [W - 0.06, H, D], { at: [0.03, H / 2, 0] });
      b.box('styrofoam', 0xe6e2d4, [0.06, H, D - 0.07], { at: [-W / 2 + 0.03, H / 2, 0.035] });
      b.box('styrofoam', 0xd8d2c0, [0.06, H - 0.035, 0.07], { at: [-W / 2 + 0.03, (H - 0.035) / 2, -D / 2 + 0.035] });
      b.box('styrofoam', 0xdcd6c4, [0.05, H - 0.025, 0.05], { at: [W / 2 - 0.025, (H - 0.025) / 2, D / 2 - 0.025] });
      // Molded grooves across the top.
      for (const x of [-0.17, 0.0, 0.17]) b.box('styrofoam', 0xb8b2a2, [0.012, 0.0012, D - 0.08], { at: [x, H - 0.0004, 0] });
      // Tape: a band round the middle, proud by 1.5 mm on the sides, flush on the top.
      const tape = 0x9a7240;
      b.box('styrofoam', tape, [0.06, 0.0012, D], { at: [0.2, H - 0.0003, 0] });
      for (const sz of [-1, 1]) b.box('styrofoam', tape, [0.06, H - 0.004, 0.0015], { at: [0.2, H / 2, sz * (D / 2 + 0.00075)] });
      // The waterline grime.
      for (const sz of [-1, 1]) b.box('styrofoam', 0x6e6a58, [W - 0.07, 0.05, 0.0012], { at: [0.035, 0.035, sz * (D / 2 + 0.0004)] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.075, 0], half: [0.35, 0.075, 0.25] }],
  }),
  def({
    id: 'raft_bottle_bundle',
    label: 'bottle bundle raft (PET bottles under a board)',
    family: 'container',
    size: [1.0, 0.102, 0.5],
    usedBy: ['storm_drains', 'M31', 'M36'],
    surface: 'wood',
    shadow: false,
    build(b) {
      // Fifteen 1.5 l PET bottles lying in five rows of three, lashed under an old board with twine.
      const R = 0.045;
      const tints = [0x9cc8c0, 0xb4d4c8, 0x88b4b8, 0xc8dcc8, 0x7aa8a8];
      for (let row = 0; row < 5; row++) {
        const z = -0.2 + row * 0.1;
        for (let k = 0; k < 3; k++) {
          const flip = (row + k) % 2 === 0 ? 1 : -1;
          const x = -0.33 + k * 0.33;
          const tint = tints[(row * 3 + k) % tints.length] ?? 0x9cc8c0;
          b.cyl('plastic', tint, R, R, 0.24, { at: [x, R, z], rot: [0, 0, HALF_PI] }, 8);
          b.cyl('plastic', tint, 0.014, R, 0.05, { at: [x + flip * 0.145, R, z], rot: [0, 0, -flip * HALF_PI] }, 6);
          b.box('plastic', row % 2 ? 0x2a6aa8 : 0xe8e4d8, [0.014, 0.028, 0.028], { at: [x + flip * 0.175, R, z] });
          // The label band (an open sleeve).
          b.cyl('plastic', row % 2 ? 0xc84a32 : 0x3a7ac8, R + 0.001, R + 0.001, 0.08, { at: [x - flip * 0.03, R, z], rot: [0, 0, HALF_PI] }, 8, true);
        }
      }
      // The board on top (the deck) and its twine lashings down the sides.
      b.box('wood', 0xe0c49a, [0.92, 0.012, 0.42], { at: [0, 0.096, 0] });
      for (const x of [-0.33, 0.33]) {
        b.box('plastic', 0x8a7448, [0.008, 0.0012, 0.42], { at: [x, 0.1016, 0] });
        for (const sz of [-1, 1]) b.box('plastic', 0x8a7448, [0.008, 0.07, 0.0016], { at: [x, 0.06, sz * 0.2508] });
      }
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.051, 0], half: [0.5, 0.051, 0.25] }],
  }),
];
