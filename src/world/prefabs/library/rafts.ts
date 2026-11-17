import * as THREE from 'three';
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
      // P7-304: a moulded blue crate lid floating upside down (its inside up): a skirt with rounded corners and vertical
      // ribs outside, a rim round the top and a grid of stiffening ribs over a recessed deck, all one 'plastic' surface.
      // The rib tops and rim are the highest point (H), where the raft's collider top sits.
      const W = 0.6;
      const D = 0.45;
      const H = 0.09;
      const T = 0.012;
      const skirt = 0x4b7aa3;
      const rib = 0x6a95ba;
      const cell = 0x3b6489;
      const rad = 0.022;
      // The skirt: four walls between rounded corner posts, a little darker toward the waterline.
      const f0 = b.parts.length;
      b.box('plastic', skirt, [W - 2 * rad, H - 0.004, T], { at: [0, (H - 0.004) / 2, D / 2 - T / 2] });
      b.box('plastic', skirt, [W - 2 * rad, H - 0.004, T], { at: [0, (H - 0.004) / 2, -D / 2 + T / 2] });
      b.box('plastic', skirt, [T, H - 0.004, D - 2 * rad], { at: [W / 2 - T / 2, (H - 0.004) / 2, 0] });
      b.box('plastic', skirt, [T, H - 0.004, D - 2 * rad], { at: [-W / 2 + T / 2, (H - 0.004) / 2, 0] });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl('plastic', skirt, rad, rad, H - 0.004, { at: [sx * (W / 2 - rad), (H - 0.004) / 2, sz * (D / 2 - rad)] }, 8);
      b.shade(f0, (_x, y) => 0.72 + 0.28 * Math.min(1, y / (H * 0.7)));
      // Vertical ribs down the outside of the skirt and a ledge band round it at mid height.
      for (const sz of [-1, 1]) for (let i = 0; i < 5; i++) b.box('plastic', 0x45719a, [0.008, H - 0.02, 0.005], { at: [-0.2 + i * 0.1, (H - 0.02) / 2 + 0.006, sz * (D / 2 + 0.0025)] });
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) b.box('plastic', 0x45719a, [0.005, H - 0.02, 0.008], { at: [sx * (W / 2 + 0.0025), (H - 0.02) / 2 + 0.006, -0.12 + i * 0.12] });
      b.box('plastic', 0x5584ad, [W - 2 * rad, 0.008, 0.007], { at: [0, H - 0.026, D / 2 + 0.0035] });
      b.box('plastic', 0x5584ad, [W - 2 * rad, 0.008, 0.007], { at: [0, H - 0.026, -D / 2 - 0.0035] });
      // The rim: a flat lip round the top, the inside edge rounded.
      b.bevelBox('plastic', rib, [W - 0.004, 0.006, 0.026], { axis: 'x', r: [0, 0, 0.003, 0.003], seg: 1 }, { at: [0, H - 0.003, D / 2 - 0.013] });
      b.bevelBox('plastic', rib, [W - 0.004, 0.006, 0.026], { axis: 'x', r: [0, 0, 0.003, 0.003], seg: 1 }, { at: [0, H - 0.003, -D / 2 + 0.013] });
      b.box('plastic', rib, [0.026, 0.006, D - 0.052], { at: [W / 2 - 0.013, H - 0.003, 0] });
      b.box('plastic', rib, [0.026, 0.006, D - 0.052], { at: [-W / 2 + 0.013, H - 0.003, 0] });
      // The recessed deck (the lid's inside face) 9 mm under the rim, and the stiffening ribs over it.
      b.box('plastic', cell, [W - 0.05, 0.006, D - 0.05], { at: [0, H - 0.012, 0] });
      for (let i = 1; i < 6; i++) b.box('plastic', rib, [0.007, 0.009, D - 0.05], { at: [-W / 2 + 0.025 + i * ((W - 0.05) / 6), H - 0.0045, 0] });
      for (let k = 1; k < 4; k++) b.box('plastic', rib, [W - 0.05, 0.009, 0.007], { at: [0, H - 0.0045, -D / 2 + 0.025 + k * ((D - 0.05) / 4)] });
      // A boss where the ribs cross in the middle (the moulding's sprue) and the two hand holds through the rim.
      b.cyl('plastic', rib, 0.016, 0.016, 0.009, { at: [0, H - 0.0045, 0] }, 10);
      for (const sx of [-1, 1]) b.box('plastic', 0x1c2c3a, [0.012, 0.0012, 0.09], { at: [sx * (W / 2 - 0.013), H + 0.0002, 0] });
      // A torn white label in one cell, drain grime along the waterline and a pale scuff on the rim.
      b.box('plastic', 0xd8d4c6, [0.06, 0.0012, 0.04], { at: [0.135, H - 0.0085, 0.11], rot: [0, 0.1, 0] });
      for (const sz of [-1, 1]) b.box('plastic', 0x3d5c58, [W - 2 * rad, 0.012, 0.0016], { at: [0, 0.006, sz * (D / 2 + 0.0058)] });
      for (const sx of [-1, 1]) b.box('plastic', 0x3d5c58, [0.0016, 0.012, D - 2 * rad], { at: [sx * (W / 2 + 0.0058), 0.006, 0] });
      b.box('plastic', 0x9cb6c8, [0.18, 0.0012, 0.012], { at: [-0.12, H + 0.0002, D / 2 - 0.013] });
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
      // P7-304: a white packing block of expanded foam (matte 'paper' white; the styrofoam texture's stains read as
      // concrete): a body with soft edges, four moulded corner pads on top with channels between them, one corner broken
      // off in crumbly lumps, a strip of brown tape, a faint wet grey line at the waterline.
      const W = 0.7;
      const H = 0.15;
      const D = 0.5;
      const P = 0.014; // pad height over the body
      const HB = H - P;
      const white = 0xe6e4da;
      const f0 = b.parts.length;
      b.chamferBox('paper', white, [W - 0.06, HB, D], 0.01, { at: [0.03, HB / 2, 0] });
      b.chamferBox('paper', 0xe0ddd2, [0.06, HB, D - 0.07], 0.008, { at: [-W / 2 + 0.03, HB / 2, 0.035] });
      // The broken corner: a lower step and crumbly lumps where the foam snapped.
      b.chamferBox('paper', 0xe6e3d9, [0.06, HB - 0.04, 0.07], 0.006, { at: [-W / 2 + 0.03, (HB - 0.04) / 2, -D / 2 + 0.035] });
      for (const [x, y, z, r, sx, sy, sz] of [
        [-0.318, 0.1, -0.205, 0.018, 1.2, 0.8, 1],
        [-0.295, 0.098, -0.228, 0.014, 1, 0.7, 1.3],
        [-0.33, 0.085, -0.232, 0.012, 1, 1, 1],
      ] as Array<[number, number, number, number, number, number, number]>) b.add('paper', 0xe9e6dc, new THREE.IcosahedronGeometry(r, 0), { at: [x, y, z], scale: [sx, sy, sz] });
      b.chamferBox('paper', 0xe2ded2, [0.05, HB - 0.025, 0.05], 0.006, { at: [W / 2 - 0.025, (HB - 0.025) / 2, D / 2 - 0.025] });
      b.shade(f0, (_x, y) => 0.8 + 0.2 * Math.min(1, y / (H * 0.6)));
      // The moulded pads: four raised blocks with rounded tops, a channel 4 cm wide between them each way.
      for (const [x, z, w, d] of [
        [-0.16, -0.12, 0.26, 0.17],
        [0.18, -0.12, 0.26, 0.17],
        [-0.16, 0.12, 0.26, 0.17],
        [0.18, 0.12, 0.26, 0.17],
      ] as Array<[number, number, number, number]>) b.chamferBox('paper', 0xebe9e1, [w, P + 0.004, d], 0.006, { at: [x, HB + (P - 0.004) / 2, z] });
      // Bead seams on the pads (faint moulding lines).
      for (const x of [-0.2, -0.12, 0.14, 0.24]) for (const z of [-0.12, 0.12]) b.box('paper', 0xdcd8cc, [0.002, 0.0008, 0.15], { at: [x, H + 0.0002, z] });
      // Tape: a band across the top (over the pads and down into the channel) and down both long sides.
      const tape = 0x9a7240;
      b.box('paper', tape, [0.05, 0.0012, 0.17], { at: [0.2, H + 0.0004, -0.12] });
      b.box('paper', tape, [0.05, 0.0012, 0.17], { at: [0.2, H + 0.0004, 0.12] });
      b.box('paper', 0x8a6436, [0.05, 0.0012, 0.07], { at: [0.2, HB + 0.0004, 0] });
      for (const sz of [-1, 1]) b.box('paper', tape, [0.05, HB - 0.006, 0.0015], { at: [0.2, HB / 2 + 0.002, sz * (D / 2 + 0.00075)] });
      // The waterline: a faint wet grey band, a few specks of drain muck on the top.
      for (const sz of [-1, 1]) b.box('paper', 0xb4b6aa, [W - 0.08, 0.03, 0.0012], { at: [0.035, 0.016, sz * (D / 2 + 0.0004)] });
      b.box('paper', 0xb4b6aa, [0.0012, 0.03, D - 0.08], { at: [W / 2 + 0.0004, 0.016, -0.02] });
      for (const [x, z, r] of [[-0.1, -0.06, 0.4], [0.05, 0.19, 1.1], [0.27, -0.03, 2.0]] as Array<[number, number, number]>) b.box('paper', 0x7a7666, [0.014, 0.0008, 0.006], { at: [x, H + 0.0003, z], rot: [0, r, 0] });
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
