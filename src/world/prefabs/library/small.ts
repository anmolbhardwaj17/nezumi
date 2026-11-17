import * as THREE from 'three';
import { def, type PrefabDef } from './types';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hashNoise, pointsOf, type PartBuilder, type V3 } from '../parts';
import { buildSpoonBase, buildSpoonLever, SPOON_LAUNCHER } from '../spoonLauncher';
import { buildCan, crushedWrap } from './cans';
import { LABEL_ATLAS, labelBox, labelQuad, type LabelRect } from '../labelAtlas';

const HALF_PI = Math.PI / 2;

/**
 * Rat scale things: everything here is between 3 mm and 25 cm. These are what the small-detail scatter drops within
 * 2 m of the rat. Parts meant to be tinted per instance (caps, cans, coins, rubber bands) are built in near white.
 */
// Lathe profiles: three turns the profile so a segment going up faces outward and one going inward faces up, so a
// shell is drawn bottom to top on the outside and top to bottom on the inside (see knowledge.md).
const bowlOuter: Array<[number, number]> = [[0, 0], [0.034, 0], [0.037, 0.006], [0.064, 0.03], [0.082, 0.068], [0.085, 0.075], [0.082, 0.075]];
const bowlInner: Array<[number, number]> = [[0.082, 0.075], [0.079, 0.069], [0.061, 0.036], [0.03, 0.011], [0, 0.011]];

export const SMALL_PREFABS: PrefabDef[] = [
  def({
    id: 'bottle_cap',
    label: 'bottle cap',
    family: 'small',
    size: [0.027, 0.006, 0.027],
    usedBy: ['den', 'shotengai', 'back_alley', 'gadoshita', 'storm_drains', 'sento'],
    surface: 'metal',
    shadow: false,
    build(b) {
      b.lathe('metal', 0xe0e0e0, [[0, 0.0044], [0.0118, 0.0044], [0.0124, 0], [0.0134, 0], [0.0128, 0.0048], [0.0118, 0.0058], [0, 0.0058]], undefined, 14);
    },
  }),
  def({
    // P7-241: a printed wrap from the shared label atlas (design 0, twice round), a domed foot, the necked shoulder, a
    // rolled rim, the recessed lid with its score line, and a pull tab with a finger hole. P7-257: each placement shows
    // one of the 8 designs (`labelVariety`); a placement tint is ignored.
    id: 'can_drink',
    label: 'drink can',
    family: 'small',
    size: [0.066, 0.127, 0.066],
    usedBy: ['shotengai', 'back_alley', 'gadoshita', 'konbini', 'storm_drains'],
    surface: 'metal',
    shadow: true,
    labelVariety: true,
    build(b) {
      buildCan(b, LABEL_ATLAS.cans[0] as LabelRect);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.062, 0], halfHeight: 0.062, radius: 0.0325 }],
  }),
  def({
    // P7-241: a can stepped on: the printed body folded flat in the middle (design 5), its two ends tilted.
    id: 'can_crushed',
    label: 'crushed can',
    family: 'small',
    size: [0.133, 0.042, 0.104],
    usedBy: ['shotengai', 'back_alley', 'storm_drains'],
    surface: 'metal',
    shadow: false,
    labelVariety: true,
    build(b) {
      b.add('label', 0xffffff, crushedWrap(LABEL_ATLAS.cans[5] as LabelRect), { at: [0, 0.019, 0], rot: [0, 0.3, 0] });
      b.cyl('metal', 0xc8c8c8, 0.029, 0.029, 0.008, { at: [-0.052, 0.018, 0.012], rot: [0.2, 0.3, HALF_PI], scale: [0.5, 1, 1.2] }, 10);
      b.cyl('metal', 0xc8c8c8, 0.029, 0.029, 0.008, { at: [0.054, 0.02, -0.01], rot: [-0.2, 0.3, HALF_PI], scale: [0.7, 1, 1.1] }, 10);
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.019, 0], half: [0.052, 0.019, 0.033], rot: [0, 0.3, 0] }],
  }),
  def({
    id: 'bottle_beer',
    label: 'beer bottle',
    family: 'small',
    size: [0.064, 0.26, 0.066],
    usedBy: ['gadoshita', 'back_alley', 'shotengai', 'storm_drains'],
    surface: 'tile',
    shadow: true,
    build(b) {
      b.lathe('glass', 0x4d2c12, [[0, 0], [0.03, 0], [0.0325, 0.005], [0.0325, 0.135], [0.03, 0.15], [0.018, 0.18], [0.0135, 0.2], [0.0135, 0.245], [0.0152, 0.25], [0.0152, 0.254], [0, 0.254]], undefined, 14);
      b.cyl('paint', 0xe4d8b8, 0.0328, 0.0328, 0.07, { at: [0, 0.085, 0] }, 14);
      b.cyl('paint', 0xb0281c, 0.033, 0.033, 0.012, { at: [0, 0.085, 0] }, 14);
      b.cyl('paint', 0xc8b888, 0.0275, 0.0275, 0.028, { at: [0, 0.17, 0] }, 14);
      b.cyl('metal', 0xd4d4d4, 0.0158, 0.0158, 0.007, { at: [0, 0.2565, 0] }, 12);
    },
    colliders: () => [
      { shape: 'cylinder', pos: [0, 0.075, 0], halfHeight: 0.075, radius: 0.0325 },
      { shape: 'cylinder', pos: [0, 0.205, 0], halfHeight: 0.055, radius: 0.0145 },
    ],
  }),
  def({
    // P2-064: the spoon launcher at rest (a serving spoon on the edge of a block, its handle under an iron weight). Regions
    // place it with `spoonLauncherAt` and `BuiltRegion.launchers`; the runtime draws the live one and flips it.
    id: 'spoon_launcher',
    label: 'spoon launcher, a serving spoon on the edge of a block',
    family: 'small',
    size: [0.127, 0.13, 0.356],
    usedBy: ['rooftops', 'M22'],
    surface: 'metal',
    // The live launcher (`LauncherView`) casts its own shadows; the batched copy stays out of the shadow passes like the
    // other small things (it would turn the gallery's merged metal and wood meshes into shadow casters).
    shadow: false,
    build(b) {
      buildSpoonBase(b);
      b.group({ at: [0, SPOON_LAUNCHER.block.h, 0] }, () => buildSpoonLever(b));
    },
    colliders: () => {
      const S = SPOON_LAUNCHER;
      const B = S.block;
      return [
        { shape: 'box', pos: [0, B.h / 2, -B.depth / 2], half: [B.half, B.h / 2, B.depth / 2] },
        { shape: 'box', pos: [0, S.pad.top - 0.004, S.pad.z], half: [S.pad.half[0], 0.004, S.pad.half[1]] },
      ];
    },
  }),
  def({
    id: 'chopsticks',
    label: 'chopsticks, one in a paper sleeve',
    family: 'small',
    size: [0.234, 0.008, 0.03],
    usedBy: ['ramen_kitchen', 'den', 'shotengai', 'gadoshita', 'back_alley'],
    surface: 'wood',
    shadow: false,
    build(b) {
      b.cyl('wood', 0xeedcb4, 0.0028, 0.0038, 0.23, { at: [0, 0.0038, 0], rot: [0, 0, HALF_PI] }, 4);
      b.cyl('wood', 0xe4d2a8, 0.0028, 0.0038, 0.23, { at: [0.004, 0.0038, 0.015], rot: [0, 0.07, HALF_PI] }, 4);
      b.box('paper', 0xe8e0d0, [0.045, 0.0016, 0.022], { at: [0.07, 0.0058, 0.0075], rot: [0, 0.04, 0] });
      b.box('paint', 0xb0281c, [0.045, 0.0004, 0.004], { at: [0.07, 0.0067, 0.0075], rot: [0, 0.04, 0] });
    },
  }),
  def({
    // P3-027: a dropped yakitori skewer, bare bamboo with a charred pointed tip and a scrap of meat left by the grip.
    id: 'yakitori_skewer',
    label: 'yakitori skewer',
    family: 'small',
    size: [0.15, 0.006, 0.009],
    usedBy: ['gadoshita'],
    surface: 'wood',
    shadow: false,
    build(b) {
      b.cyl('wood', 0xd8c49a, 0.0018, 0.0018, 0.13, { at: [-0.01, 0.0018, 0], rot: [0, 0, HALF_PI] }, 5);
      b.cyl('wood', 0x3a2416, 0.0018, 0.0004, 0.02, { at: [0.065, 0.0018, 0], rot: [0, 0, -HALF_PI] }, 5);
      b.box('wood', 0x6a3620, [0.01, 0.006, 0.0065], { at: [0.045, 0.003, 0], rot: [0, 0.3, 0] });
    },
  }),
  def({
    id: 'bowl_ramen',
    label: 'ramen bowl',
    family: 'small',
    size: [0.17, 0.075, 0.17],
    usedBy: ['ramen_kitchen', 'gadoshita'],
    surface: 'tile',
    shadow: false,
    build(b) {
      b.lathe('lacquer', 0xc8c0b8, bowlOuter, undefined, 20);
      b.lathe('paint', 0xe6dcc4, bowlInner, undefined, 20);
      b.cyl('glue', 0xa86a2a, 0.071, 0.071, 0.002, { at: [0, 0.049, 0] }, 20);
      b.cyl('paint', 0xf0eadc, 0.017, 0.017, 0.004, { at: [0.025, 0.052, 0.02] }, 12);
      b.torus('paint', 0xd05a78, 0.007, 0.0014, { at: [0.025, 0.0545, 0.02], rot: [HALF_PI, 0, 0] }, 4, 10);
      for (let i = 0; i < 4; i++) b.cyl('paint', 0x6a9a4a, 0.003, 0.003, 0.0016, { at: [-0.03 + i * 0.012, 0.0525, -0.025 + (i % 2) * 0.012] }, 8);
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(new THREE.LatheGeometry(bowlOuter.map(([r, y]) => new THREE.Vector2(r, y)), 14)) }],
  }),
  def({
    id: 'matchbox',
    label: 'matchbox, drawer pulled out',
    family: 'small',
    size: [0.085, 0.016, 0.036],
    usedBy: ['den', 'back_alley', 'gadoshita', 'M01'],
    surface: 'cardboard',
    shadow: false,
    build(b) {
      b.box('paint', 0xa82a1e, [0.053, 0.015, 0.036], { at: [-0.0085, 0.0075, 0] });
      b.box('paint', 0x3a2420, [0.053, 0.0006, 0.008], { at: [-0.0085, 0.0153, 0.012] });
      b.box('cardboard', 0xe2d4b8, [0.04, 0.011, 0.032], { at: [0.03, 0.0055, 0] });
      for (let i = 0; i < 5; i++) {
        const z = -0.012 + i * 0.006;
        b.box('wood', 0xe8d4a4, [0.034, 0.0018, 0.0018], { at: [0.03, 0.0098, z] });
        b.sphere('paint', 0xb0281c, 0.0027, { at: [0.0155, 0.0098, z] }, 6);
      }
    },
  }),
  def({
    id: 'candle_stub',
    label: 'candle stub, lit',
    family: 'small',
    size: [0.056, 0.069, 0.056],
    usedBy: ['den', 'inari_shrine', 'kurosawa_hq'],
    surface: 'cloth',
    shadow: false,
    build(b) {
      b.cyl('wax', 0xe8dcc4, 0.026, 0.028, 0.004, { at: [0, 0.002, 0] }, 12);
      b.cyl('wax', 0xeee2cc, 0.014, 0.016, 0.042, { at: [0, 0.025, 0] }, 12);
      b.cyl('wax', 0xe4d8c0, 0.0155, 0.0105, 0.006, { at: [0, 0.048, 0] }, 12);
      for (let i = 0; i < 3; i++) b.sphere('wax', 0xeee2cc, 0.004, { at: [Math.cos(i * 2.2) * 0.0155, 0.03 - i * 0.008, Math.sin(i * 2.2) * 0.0155], scale: [1, 2.4, 1] }, 6);
      b.cyl('rubber', 0x1c1814, 0.0008, 0.0008, 0.009, { at: [0, 0.0535, 0] }, 4);
      b.sphere('glow', 0xffb347, 0.0045, { at: [0, 0.0595, 0], scale: [1, 2.2, 1] }, 7);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.023, 0], halfHeight: 0.023, radius: 0.016 }],
  }),
  def({
    id: 'paper_ball',
    label: 'crumpled receipt',
    family: 'small',
    size: [0.04, 0.032, 0.037],
    usedBy: ['den', 'shotengai', 'back_alley', 'konbini', 'koban'],
    surface: 'paper',
    shadow: false,
    build(b) {
      // P2-128: a soft crumpled ball (welded and smooth shaded); the flat shaded icosahedron read as a faceted pebble.
      const ico = new THREE.IcosahedronGeometry(0.018, 2);
      ico.deleteAttribute('normal');
      ico.deleteAttribute('uv');
      const g = mergeVertices(ico);
      ico.dispose();
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const k = 1 + hashNoise(Math.round(x * 900), Math.round(y * 900), Math.round(z * 900), 7) * 0.12;
        pos.setXYZ(i, x * k, Math.max(-0.014, y * k * 0.95) + 0.0145, z * k);
      }
      g.computeVertexNormals();
      b.add('paper', 0xcfc6b4, g);
      b.box('paint', 0x6a655c, [0.011, 0.0004, 0.002], { at: [0.004, 0.0299, 0.002], rot: [0, 0.5, 0.2] });
    },
  }),
  def({
    id: 'paper_scrap',
    label: 'curled receipt strip',
    family: 'small',
    size: [0.038, 0.019, 0.137],
    usedBy: ['den', 'shotengai', 'back_alley', 'konbini'],
    surface: 'paper',
    shadow: false,
    build(b) {
      // Eight short slabs stepping through a gentle curl: a real strip, never a flat quad.
      for (let i = 0; i < 8; i++) {
        const t = i / 7;
        const curl = Math.max(0, t - 0.55) * 1.8;
        b.box('paper', 0xeae2d2, [0.034, 0.0008, 0.0175], { at: [Math.sin(t * 2) * 0.004, 0.0012 + curl * 0.012 + Math.max(0, t - 0.55) * 0.003, -0.0612 + t * 0.122], rot: [-curl, 0, 0.02 * Math.sin(i)] });
      }
      for (let i = 0; i < 5; i++) b.box('paint', 0x686258, [0.022 - (i % 2) * 0.007, 0.0004, 0.0016], { at: [-0.002, 0.0017, -0.05 + i * 0.012], rot: [0, 0, 0.02] });
    },
  }),
  def({
    id: 'coin',
    label: 'coin',
    family: 'small',
    size: [0.023, 0.002, 0.023],
    usedBy: ['shotengai', 'den', 'pachinko', 'back_alley'],
    surface: 'metal',
    shadow: false,
    build(b) {
      b.cyl('metal', 0xe6e6e6, 0.0115, 0.0115, 0.0015, { at: [0, 0.00075, 0] }, 16);
      b.cyl('metal', 0xbcbcbc, 0.0092, 0.0092, 0.0018, { at: [0, 0.00085, 0] }, 16);
    },
  }),
  def({
    id: 'coin_stack',
    label: 'stack of coins',
    family: 'small',
    size: [0.025, 0.012, 0.025],
    usedBy: ['den', 'pachinko', 'shotengai'],
    surface: 'metal',
    shadow: false,
    build(b) {
      for (let i = 0; i < 7; i++) b.cyl('metal', i % 3 === 1 ? 0xd8b04a : 0xdfe3ea, 0.0115, 0.0115, 0.0015, { at: [Math.sin(i * 2.3) * 0.0012, 0.00075 + i * 0.0016, Math.cos(i * 1.7) * 0.0012] }, 14);
    },
  }),
  def({
    id: 'cigarette_butt',
    label: 'cigarette butt',
    family: 'small',
    size: [0.036, 0.009, 0.01],
    usedBy: ['shotengai', 'back_alley', 'gadoshita', 'koban', 'pachinko'],
    surface: 'paper',
    shadow: false,
    build(b) {
      b.cyl('paper', 0xc9955c, 0.0042, 0.0042, 0.016, { at: [-0.01, 0.0042, 0], rot: [0, 0, HALF_PI] }, 8);
      b.cyl('paper', 0xe8e0d0, 0.0039, 0.0039, 0.012, { at: [0.004, 0.0042, 0], rot: [0, 0, HALF_PI] }, 8);
      b.cyl('paper', 0x58534a, 0.004, 0.0034, 0.005, { at: [0.0125, 0.0042, 0], rot: [0, 0, HALF_PI] }, 8);
      b.cyl('paper', 0x2c2a26, 0.0031, 0.0031, 0.0014, { at: [0.0157, 0.0042, 0], rot: [0, 0, HALF_PI] }, 8);
    },
  }),
  def({
    id: 'leaf_dry',
    label: 'dry leaf (blown up onto the roofs)',
    family: 'small',
    size: [0.061, 0.009, 0.04],
    usedBy: ['rooftops'],
    surface: 'paper',
    shadow: false,
    build(b) {
      // A dry zelkova leaf: seven short slabs along its midrib, widest a third of the way, both ends curled up a little, a
      // darker midrib and a stalk. Never a flat quad.
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const w = 0.032 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) + 0.004;
        const lift = 0.004 * (Math.max(0, 0.25 - t) * 4 + Math.max(0, t - 0.7) * 3.3);
        b.box('paper', i % 2 ? 0x8a5a2c : 0x94642e, [0.0085, 0.0007, w], { at: [-0.026 + t * 0.05, 0.001 + lift, 0.0015 * Math.sin(t * 3)], rot: [0.05 * Math.sin(i * 1.3), 0, (t - 0.5) * 0.35] });
        // The two halves fold up along the midrib a little (a dry leaf cups).
        for (const sd of [-1, 1]) b.box('paper', 0x7e5228, [0.0085, 0.0006, w * 0.3], { at: [-0.026 + t * 0.05, 0.0018 + lift, sd * w * 0.42], rot: [sd * 0.35, 0, (t - 0.5) * 0.35] });
      }
      b.box('paper', 0x5a3a1c, [0.05, 0.0006, 0.0014], { at: [-0.001, 0.0016, 0], rot: [0, 0, 0.02] });
      b.cyl('wood', 0x4a3018, 0.0007, 0.0006, 0.009, { at: [0.0285, 0.0028, 0.0], rot: [0, 0, HALF_PI + 0.3] }, 4);
    },
  }),
  def({
    id: 'thimble',
    label: 'thimble (a rat cup)',
    family: 'small',
    size: [0.022, 0.024, 0.022],
    usedBy: ['den'],
    surface: 'metal',
    shadow: false,
    build(b) {
      b.lathe('metal', 0xd4d4dc, [[0, 0.0216], [0.0055, 0.0212], [0.0078, 0.0188], [0.0085, 0.012], [0.0092, 0.0035], [0.0098, 0.001], [0.0102, 0], [0.0108, 0], [0.0098, 0.003], [0.0092, 0.012], [0.0085, 0.0205], [0.0058, 0.0236], [0, 0.024]], undefined, 14);
      b.torus('metal', 0xb8b8c2, 0.0102, 0.0013, { at: [0, 0.0022, 0], rot: [HALF_PI, 0, 0] }, 4, 14);
      for (let row = 0; row < 2; row++) for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + row * 0.35, y = 0.009 + row * 0.0065, r = 0.0092 - row * 0.0004;
        b.box('metal', 0x888a92, [0.0016, 0.0016, 0.0016], { at: [Math.cos(a) * r, y, Math.sin(a) * r], rot: [0, -a, 0.6] });
      }
    },
  }),
  def({
    id: 'led_beads',
    label: 'LED bead string',
    family: 'small',
    modern: true,
    size: [0.291, 0.01, 0.074],
    usedBy: ['den'],
    surface: 'cloth',
    shadow: false,
    build(b) {
      const path = (): V3[] => [-0.14, -0.08, -0.02, 0.04, 0.1, 0.15].map((x, i) => [x, 0.0012, Math.sin(i * 1.4) * 0.035] as V3);
      b.tube('rubber', 0x181a1f, path(), 0.0009, undefined, 4, 20);
      const colors = [0xff3d8b, 0x2ee6d6, 0xffb347, 0x7dff6a];
      const curve = new THREE.CatmullRomCurve3(path().map((p) => new THREE.Vector3(...p)));
      for (let i = 0; i < 8; i++) {
        const p = curve.getPoint((i + 0.5) / 8);
        b.cyl('plastic', 0xe8e8e8, 0.0042, 0.0042, 0.003, { at: [p.x, 0.0016, p.z] }, 8);
        b.sphere('glow', colors[i % colors.length] ?? 0xffffff, 0.0042, { at: [p.x, 0.0058, p.z] }, 6);
      }
    },
  }),
  def({
    id: 'sushi_mat',
    label: 'bamboo sushi mat',
    family: 'small',
    size: [0.24, 0.01, 0.24],
    usedBy: ['den'],
    surface: 'cloth',
    shadow: false,
    build(b) {
      for (let i = 0; i < 24; i++) b.box('bamboo', i % 3 === 0 ? 0xe8dcb4 : 0xffffff, [0.0095, 0.006, 0.24], { at: [-0.1175 + i * 0.01, 0.003, 0], rot: [0, 0, i > 20 ? (i - 20) * 0.06 : 0] });
      for (const x of [-0.06, 0.06]) b.box('cloth', 0xe8e0d0, [0.0035, 0.0018, 0.24], { at: [x, 0.0069, 0] });
      b.box('cloth', 0xe8e0d0, [0.24, 0.0018, 0.0035], { at: [0, 0.0069, 0.11] });
    },
  }),
  def({
    id: 'rubber_band',
    label: 'rubber band',
    family: 'small',
    size: [0.044, 0.007, 0.039],
    usedBy: ['den', 'shotengai', 'back_alley', 'koban', 'konbini'],
    surface: 'cloth',
    shadow: false,
    build(b) {
      b.torus('rubber', 0xe0c08c, 0.02, 0.0018, { at: [0, 0.0018, 0], rot: [HALF_PI, 0, 0], scale: [1, 0.9, 1] }, 5, 20);
      b.torus('rubber', 0xe0c08c, 0.0188, 0.0016, { at: [0.0015, 0.0044, 0.0008], rot: [HALF_PI + 0.1, 0, 0.1], scale: [0.7, 0.7, 1] }, 5, 16);
    },
  }),
  def({
    id: 'pull_tab',
    label: 'can pull tab',
    family: 'small',
    size: [0.017, 0.002, 0.032],
    usedBy: ['storm_drains', 'shotengai', 'back_alley'],
    surface: 'metal',
    shadow: false,
    build(b) {
      b.torus('metal', 0xe0e0e0, 0.0075, 0.0012, { at: [0, 0.0012, 0.0075], rot: [HALF_PI, 0, 0], scale: [1, 1, 1] }, 4, 14);
      b.cyl('metal', 0xd6d6d6, 0.0058, 0.0058, 0.0014, { at: [0, 0.0007, -0.0105] }, 10);
      b.box('metal', 0xd0d0d0, [0.005, 0.0014, 0.01], { at: [0, 0.0007, -0.002] });
      b.cyl('paint', 0x40434a, 0.002, 0.002, 0.0016, { at: [0, 0.0016, -0.0105] }, 6);
    },
  }),
  def({
    // P7-302: a disposable lighter lying on its side: a rounded body (the placement tint is its colour, `tintSurfaces`),
    // a printed sticker from the label atlas, the dark top collar, a chrome hood with vent slots round the burner, the
    // ridged steel spark wheel between two ears, and the gas lever.
    id: 'lighter',
    label: 'disposable lighter',
    family: 'small',
    size: [0.084, 0.0145, 0.024],
    usedBy: ['storm_drains', 'back_alley', 'gadoshita', 'M01'],
    surface: 'tile',
    shadow: false,
    tintSurfaces: ['plastic'],
    build(b) {
      buildLighter(b);
    },
  }),
  def({
    // P3-011: the bagman's cigarette box on his desk (M11's drop: the capsule goes in it while he counts money). A flip top
    // pack standing up, the lid open back, gold foil and three filters showing. No writing on it (no invented text).
    id: 'cigarette_box',
    label: 'cigarette box, flip top open',
    family: 'small',
    size: [0.056, 0.085, 0.043],
    usedBy: ['pachinko', 'M11'],
    surface: 'cardboard',
    shadow: true,
    build(b) {
      // P7-241: the printed pack from the label atlas (an invented crest, a red foot band, a gold line; no writing).
      const A = LABEL_ATLAS;
      const faces = { front: A.packFront, back: A.packFront, side: A.packSide, top: A.packTop, bottom: A.packSide };
      // The body is the front's lower 70%: its rect starts under the lid's chevron.
      const body = { ...A.packFront, y: A.packFront.y + 20, h: A.packFront.h - 20 };
      const bodySide = { ...A.packSide, y: A.packSide.y + 20, h: A.packSide.h - 20 };
      labelBox(b, [0.055, 0.07, 0.022], { front: body, back: body, side: bodySide, top: A.packTop, bottom: bodySide }, { at: [0, 0.035, 0] });
      // Labels cast no shadow: a plain core just inside the printed body casts the pack's.
      b.box('paint', 0x806050, [0.053, 0.068, 0.02], { at: [0, 0.035, 0] });
      // Inner collar of foil standing a little above the cut, and three filters.
      b.box('metal', 0xd8c890, [0.05, 0.008, 0.019], { at: [0, 0.073, 0] });
      for (let i = 0; i < 3; i++) b.cyl('paint', 0xd09a5a, 0.0039, 0.0039, 0.012, { at: [-0.014 + i * 0.014, 0.077, 0.002 - (i % 2) * 0.004] }, 8);
      // The lid, hinged at the back of the top and folded back and down: its outer face shows the chevron.
      const lidFace = { ...A.packFront, h: 20 };
      const lidSide = { ...A.packSide, h: 20 };
      labelBox(b, [0.055, 0.022, 0.017], { ...faces, front: lidFace, back: lidFace, side: lidSide }, { at: [0, 0.074, -0.0185], rot: [-1.85, 0, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.035, 0], half: [0.0275, 0.035, 0.011] }],
  }),
  def({
    // P3-025: a player's ball cup (the scoop a pachinko player moves balls with), amber plastic, heaped with steel balls.
    // Left on the ball tray ledges and knocked over on the carpet by the stools. P7-302: a foot ring, a ribbed grip band,
    // a rolled rim, the inside wall, and a heap of balls standing proud of the rim.
    id: 'ball_cup',
    label: 'pachinko ball cup',
    family: 'small',
    size: [0.067, 0.083, 0.067],
    usedBy: ['pachinko'],
    surface: 'tile',
    shadow: true,
    build(b) {
      buildBallCup(b);
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.038, 0], half: [0.026, 0.038, 0.026] }],
  }),
  def({
    id: 'steel_ball',
    label: 'pachinko ball',
    family: 'small',
    size: [0.011, 0.011, 0.011],
    usedBy: ['pachinko'],
    surface: 'metal',
    shadow: false,
    build(b) {
      b.sphere('metal', 0xdadde4, 0.0055, { at: [0, 0.0055, 0] }, 8);
    },
  }),
];

/** P7-302: the lighter, lying on a broad face, its top end toward +x (8.4 x 2.4 x 1.45 cm). */
function buildLighter(b: PartBuilder): void {
  const T = 0.0135;
  // The body: rounded long edges, near white so the placement tint is its colour.
  b.bevelBox('plastic', 0xf4f4f4, [0.058, T, 0.0235], { axis: 'x', r: 0.0042, seg: 2 }, { at: [-0.013, T / 2, 0] });
  // The printed sticker on the upper face.
  labelQuad(b, LABEL_ATLAS.lighter, 0.04, 0.0128, { at: [-0.0155, T + 0.0002, 0], rot: [-HALF_PI, 0, 0] });
  // The dark top collar the hood sits on.
  b.bevelBox('paint', 0x2a2a2e, [0.005, T - 0.001, 0.0225], { axis: 'x', r: 0.0038, seg: 2 }, { at: [0.0185, T / 2, 0] });
  // The chrome hood round the burner (front half of the width), its vent slots on the upper face, the burner nozzle.
  b.bevelBox('metal', 0xd4d6da, [0.017, T - 0.0015, 0.0125], { axis: 'x', r: 0.0025 }, { at: [0.0295, T / 2, 0.0048] });
  for (let i = 0; i < 3; i++) b.box('paint', 0x18181a, [0.0018, 0.0003, 0.006], { at: [0.0255 + i * 0.0035, T - 0.0006, 0.0048] });
  b.cyl('steel', 0x8c9096, 0.0018, 0.0018, 0.003, { at: [0.0388, T / 2, 0.0055], rot: [0, 0, HALF_PI] }, 8);
  // The spark wheel (axle across the thickness) between two ears, ridged rim from 14 flat sides.
  b.cyl('steel', 0x9ea2a8, 0.0052, 0.0052, 0.0068, { at: [0.0315, T / 2, -0.0055] }, 14);
  for (const s of [-1, 1]) b.cyl('metal', 0xc8cace, 0.0026, 0.0026, 0.0012, { at: [0.0315, T / 2 + s * 0.0042, -0.0055] }, 10);
  b.box('metal', 0xc0c2c6, [0.012, 0.0009, 0.004], { at: [0.0255, T - 0.0009, -0.0055] });
  b.box('metal', 0xc0c2c6, [0.012, 0.0009, 0.004], { at: [0.0255, 0.0009, -0.0055] });
  // The gas lever under the wheel.
  b.bevelBox('paint', 0x2a2a2e, [0.005, T - 0.004, 0.009], { axis: 'y', r: 0.0015 }, { at: [0.0235, T / 2, -0.0062] });
}

/** P7-302: the ball cup (6.7 cm across, 7.7 cm tall to the rim). */
function buildBallCup(b: PartBuilder): void {
  const amber = 0xd8a838;
  b.lathe('plastic', amber, [[0, 0.001], [0.024, 0.001], [0.0255, 0], [0.0268, 0.0015], [0.027, 0.006], [0.0262, 0.008], [0.0315, 0.068], [0.0332, 0.071], [0.0336, 0.075], [0.0328, 0.0775], [0.0312, 0.0772], [0.0296, 0.072], [0.024, 0.009], [0, 0.009]], undefined, 16);
  // The grip: twelve upright ribs low on the body.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 0.0287;
    b.box('plastic', 0xc89a30, [0.0022, 0.026, 0.003], { at: [Math.cos(a) * r, 0.03, Math.sin(a) * r], rot: [0, -a, -0.088] });
  }
  // The heap: a bed of steel just under the rim and balls standing proud of it.
  b.cyl('metal', 0xaeb2ba, 0.0296, 0.0296, 0.004, { at: [0, 0.07, 0] }, 14);
  const balls: Array<[number, number, number]> = [
    [0, 0.0815, 0], [0.0105, 0.0785, 0.002], [-0.0095, 0.0785, 0.0065], [0.003, 0.0785, -0.0108], [-0.0085, 0.078, -0.0075],
    [0.0085, 0.078, 0.0095], [0.02, 0.0745, -0.006], [-0.0195, 0.0745, 0.002], [0.006, 0.0745, 0.02], [-0.004, 0.0745, -0.021], [0.016, 0.0745, 0.0145], [-0.0145, 0.0745, -0.0165],
  ];
  for (const [x, y, z] of balls) b.add('metal', 0xdadde4, new THREE.SphereGeometry(0.0055, 6, 5), { at: [x, y, z] });
}
