import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from './types';
import { flipped, trimeshOf, type V3, type Xf } from '../parts';

const HALF_PI = Math.PI / 2;

/** Shelves, stools, an umbrella and the traps a kitchen sets for rats. */

/** A rounded rectangle centred on the origin (x by y), for extruded moulded parts. */
function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  s.absarc(x, y, r, 0, HALF_PI, false);
  s.absarc(-x, y, r, HALF_PI, Math.PI, false);
  s.absarc(-x, -y, r, Math.PI, HALF_PI * 3, false);
  s.absarc(x, -y, r, HALF_PI * 3, Math.PI * 2, false);
  return s;
}

/**
 * A flat moulded panel standing on y = 0, `w` wide across x and `h` tall, `t` thick (centred on z = 0), with a round
 * topped arch `aw` wide and `ah` high cut up from its foot.
 */
function archPanel(w: number, h: number, aw: number, ah: number, t: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const r = aw / 2;
  s.moveTo(-w / 2, 0);
  s.lineTo(-r, 0);
  s.lineTo(-r, ah - r);
  s.absarc(0, ah - r, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -t / 2);
  return g;
}

// --- umbrella: windblown, dome down, handle up. Eight panels, ribs, one snapped rib.
const UMBRELLA = { radius: 0.45, depth: 0.22, tilt: 0.16 } as const;
const umbrellaCap = (phiStart = 0, phiLength = Math.PI * 2, seg = 16): THREE.BufferGeometry => {
  const { radius, depth } = UMBRELLA;
  const halfAngle = 2 * Math.atan(depth / radius);
  const sphereR = radius / Math.sin(halfAngle);
  const g = new THREE.SphereGeometry(sphereR, seg, 6, phiStart, phiLength, 0, halfAngle);
  // Dome down: turn the cap over (a rotation keeps the winding) and put its lowest point on y = 0.
  g.rotateX(Math.PI);
  g.translate(0, sphereR, 0);
  return g;
};
const umbrellaXf = (): Xf => ({ at: [0, 0.012, 0], rot: [UMBRELLA.tilt, 0, 0.05] });

const ribPoints = (az: number, bend = 0): V3[] => {
  const pts: V3[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const r = UMBRELLA.radius * t;
    pts.push([Math.cos(az) * r, UMBRELLA.depth * t * t * 0.95 + bend * t * t, Math.sin(az) * r]);
  }
  return pts;
};

function shelfPieces(): { shelves: Array<{ y: number }>; posts: V3[] } {
  return { shelves: [0.12, 0.5, 0.88, 1.26, 1.64].map((y) => ({ y })), posts: [[-0.435, 0, -0.185], [0.435, 0, -0.185], [-0.435, 0, 0.185], [0.435, 0, 0.185]] };
}

export const FURNITURE_PREFABS: PrefabDef[] = [
  def({
    id: 'shelf_metal',
    label: 'steel shelving unit',
    family: 'furniture',
    size: [0.9, 1.8, 0.405],
    usedBy: ['konbini', 'koban', 'ramen_kitchen', 'kujo_facility', 'pachinko'],
    surface: 'metal',
    build(b) {
      const { shelves, posts } = shelfPieces();
      for (const p of posts) b.box('steel', 0xb9bdc4, [0.032, 1.8, 0.032], { at: [p[0], 0.9, p[2]] });
      for (const s of shelves) {
        b.box('steel', 0xc4c8ce, [0.9, 0.014, 0.4], { at: [0, s.y, 0] });
        b.box('steel', 0x9ea3ab, [0.9, 0.035, 0.008], { at: [0, s.y - 0.02, 0.196] });
        b.box('steel', 0x9ea3ab, [0.9, 0.035, 0.008], { at: [0, s.y - 0.02, -0.196] });
      }
      b.box('steel', 0x9ea3ab, [0.012, 1.0, 0.008], { at: [0, 0.9, -0.2], rot: [0, 0, 0.42] });
      b.box('steel', 0x9ea3ab, [0.012, 1.0, 0.008], { at: [0, 0.9, -0.2], rot: [0, 0, -0.42] });
    },
    colliders: () => {
      const { shelves, posts } = shelfPieces();
      return [
        ...shelves.map((s): ColliderSpec => ({ shape: 'box', pos: [0, s.y, 0], half: [0.45, 0.007, 0.2] })),
        ...posts.map((p): ColliderSpec => ({ shape: 'box', pos: [p[0], 0.9, p[2]], half: [0.016, 0.9, 0.016] })),
      ];
    },
  }),
  def({
    id: 'stool_round',
    label: 'round stool (seat 45 cm)',
    family: 'furniture',
    size: [0.36, 0.47, 0.36],
    usedBy: ['pachinko', 'gadoshita', 'ramen_kitchen', 'konbini'],
    surface: 'cloth',
    build(b) {
      b.cyl('paint', 0x7a1f1d, 0.17, 0.17, 0.05, { at: [0, 0.425, 0] }, 18);
      b.cyl('paint', 0x8c2623, 0.155, 0.17, 0.02, { at: [0, 0.46, 0] }, 18);
      b.torus('paint', 0x5f1816, 0.17, 0.008, { at: [0, 0.45, 0], rot: [HALF_PI, 0, 0] }, 5, 20);
      b.cyl('steel', 0xc0c4ca, 0.17, 0.17, 0.012, { at: [0, 0.39, 0] }, 18);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        b.cyl('steel', 0xc9cdd3, 0.011, 0.012, 0.4, { at: [Math.cos(a) * 0.14, 0.2, Math.sin(a) * 0.14], rot: [Math.sin(a) * 0.08, 0, -Math.cos(a) * 0.08] }, 8);
      }
      b.torus('steel', 0xc9cdd3, 0.14, 0.007, { at: [0, 0.2, 0], rot: [HALF_PI, 0, 0] }, 5, 20);
    },
    colliders: () => [
      { shape: 'cylinder', pos: [0, 0.44, 0], halfHeight: 0.06, radius: 0.17 },
      ...[0, 1, 2].map((i): ColliderSpec => {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        return { shape: 'cylinder', pos: [Math.cos(a) * 0.14, 0.2, Math.sin(a) * 0.14], halfHeight: 0.2, radius: 0.012 };
      }),
    ],
  }),
  def({
    // P7-246: a moulded bath stool: a rounded seat with a hand slot through it, its edges rounded, on four moulded
    // panels with arches (one plastic surface). Colliders: the seat and the panels' solid sides (the rat runs under).
    id: 'stool_bath',
    label: 'bathhouse plastic stool',
    family: 'furniture',
    size: [0.28, 0.2, 0.22],
    usedBy: ['sento'],
    surface: 'tile',
    shadow: true,
    build(b) {
      const y = 0xd2b438;
      const seat = roundedRect(0.272, 0.212, 0.045);
      const slot = new THREE.Path();
      slot.absarc(-0.03, 0, 0.013, HALF_PI, HALF_PI * 3, false);
      slot.absarc(0.03, 0, 0.013, -HALF_PI, HALF_PI, false);
      seat.holes.push(slot);
      const sg = new THREE.ExtrudeGeometry(seat, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 2 });
      sg.rotateX(-HALF_PI);
      b.add('plastic', y, sg, { at: [0, 0.182, 0] });
      // The panels: the short sides across z, the long sides between them across x, each with an arch the rat runs through.
      for (const s of [-1, 1]) {
        b.add('plastic', 0xc8aa32, archPanel(0.19, 0.178, 0.11, 0.095, 0.012), { at: [s * 0.115, 0, 0], rot: [0, HALF_PI, 0] });
        b.add('plastic', 0xc8aa32, archPanel(0.218, 0.178, 0.15, 0.1, 0.012), { at: [0, 0, s * 0.085] });
      }
    },
    colliders: () => [
      { shape: 'box', pos: [0, 0.189, 0], half: [0.14, 0.011, 0.11] },
      ...[-1, 1].flatMap((s): ColliderSpec[] => [
        { shape: 'box', pos: [s * 0.115, 0.089, -0.075], half: [0.006, 0.089, 0.02] },
        { shape: 'box', pos: [s * 0.115, 0.089, 0.075], half: [0.006, 0.089, 0.02] },
        { shape: 'box', pos: [s * 0.092, 0.089, -0.085], half: [0.017, 0.089, 0.006] },
        { shape: 'box', pos: [s * 0.092, 0.089, 0.085], half: [0.017, 0.089, 0.006] },
      ]),
    ],
  }),
  def({
    id: 'umbrella_open',
    label: 'windblown umbrella, dome down',
    family: 'furniture',
    size: [1.065, 1.028, 0.893],
    usedBy: ['storm_drains', 'konbini', 'shotengai', 'back_alley'],
    surface: 'cloth',
    build(b) {
      b.group(umbrellaXf(), () => {
        const panels = 8;
        for (let i = 0; i < panels; i++) {
          const start = (i / panels) * Math.PI * 2;
          const cap = umbrellaCap(start, Math.PI * 2 / panels, 3);
          const tone = i % 2 ? 0x3a4d86 : 0x46598f;
          b.add('cloth', tone, cap.clone());
          b.add('cloth', 0x2b3866, flipped(cap));
          cap.dispose();
        }
        for (let i = 0; i < panels; i++) {
          const az = (i / panels) * Math.PI * 2 + Math.PI / panels * 0;
          b.tube('steel', 0xb0b4ba, ribPoints(az, i === 3 ? 0.05 : 0), 0.0032, undefined, 4, 8);
        }
        b.tube('steel', 0xb0b4ba, [[0.46, UMBRELLA.depth + 0.01, 0.12], [0.58, UMBRELLA.depth + 0.07, 0.2], [0.62, UMBRELLA.depth + 0.15, 0.24]], 0.0032, undefined, 4, 6);
        b.cyl('steel', 0xc4c8ce, 0.007, 0.007, 0.95, { at: [0, 0.475, 0] }, 8);
        b.cyl('steel', 0x8a8e96, 0.017, 0.017, 0.03, { at: [0, 0.013, 0] }, 8);
        b.cyl('wood', 0x3a2a1e, 0.012, 0.012, 0.18, { at: [0, 0.86, 0] }, 8);
        b.tube('wood', 0x3a2a1e, [[0, 0.95, 0], [0.02, 1.0, 0], [0.07, 1.02, 0], [0.1, 0.98, 0]], 0.012, undefined, 6, 10);
      });
    },
    colliders: () => {
      const cap = umbrellaCap(0, Math.PI * 2, 16);
      const { vertices, indices } = trimeshOf(cap, umbrellaXf());
      cap.dispose();
      return [
        { shape: 'trimesh', vertices, indices },
        { shape: 'cylinder', pos: new THREE.Vector3(0, 0.5, 0).applyEuler(new THREE.Euler(UMBRELLA.tilt, 0, 0.05)).add(new THREE.Vector3(0, 0.012, 0)).toArray() as V3, halfHeight: 0.45, radius: 0.008, rot: [UMBRELLA.tilt, 0, 0.05] },
      ];
    },
  }),
  def({
    id: 'glue_trap',
    label: 'glue trap with a beetle',
    family: 'trap',
    size: [0.2, 0.022, 0.14],
    usedBy: ['ramen_kitchen', 'back_alley'],
    surface: 'cardboard',
    shadow: false,
    build(b) {
      b.box('cardboard', 0xf0e4cc, [0.2, 0.004, 0.14], { at: [0, 0.002, 0] });
      for (const sz of [-1, 1]) b.box('cardboard', 0xe4d6bb, [0.2, 0.014, 0.008], { at: [0, 0.007, sz * 0.066] });
      for (const sx of [-1, 1]) b.box('cardboard', 0xe4d6bb, [0.008, 0.014, 0.124], { at: [sx * 0.096, 0.007, 0] });
      b.box('glue', 0xd8c47c, [0.184, 0.01, 0.124], { at: [0, 0.009, 0] });
      b.sphere('rubber', 0x1c1814, 0.009, { at: [-0.03, 0.017, 0.02], scale: [1.4, 0.6, 1] }, 8);
      b.sphere('rubber', 0x1c1814, 0.005, { at: [-0.044, 0.016, 0.02], scale: [1, 0.7, 1] }, 6);
      for (let i = 0; i < 3; i++) b.cyl('rubber', 0x24201a, 0.0007, 0.0007, 0.016, { at: [-0.03 + i * 0.008, 0.016, 0.03], rot: [HALF_PI, 0, 0.6 + i * 0.4] }, 3);
      b.box('paint', 0xe8e0d0, [0.03, 0.0008, 0.02], { at: [0.05, 0.0145, -0.03], rot: [0, 0.4, 0] });
    },
  }),
  def({
    id: 'cage_trap',
    label: 'wire cage trap',
    family: 'trap',
    size: [0.32, 0.145, 0.125],
    usedBy: ['ramen_kitchen', 'kujo_facility', 'back_alley'],
    surface: 'metal',
    build(b) {
      const L = 0.32, W = 0.125, H = 0.145, w = 0.003;
      b.box('steel', 0xb4b8be, [L, 0.006, W], { at: [0, 0.003, 0] });
      for (let i = 0; i <= 15; i++) {
        const x = -L / 2 + (i / 15) * L;
        for (const sz of [-1, 1]) b.box('steel', 0xc4c8ce, [w, H, w], { at: [x, H / 2, sz * (W / 2 - w / 2)] });
      }
      for (const sz of [-1, 1]) for (const y of [0.04, 0.09, H - w / 2]) b.box('steel', 0xc4c8ce, [L, w, w], { at: [0, y, sz * (W / 2 - w / 2)] });
      for (let i = 0; i <= 6; i++) b.box('steel', 0xc4c8ce, [w, w, W], { at: [-L / 2 + 0.012 + i * ((L - 0.024) / 6), H - w / 2, 0] });
      for (let i = 0; i <= 5; i++) b.box('steel', 0xc4c8ce, [L, w, w], { at: [0, H - w / 2, -W / 2 + 0.012 + i * ((W - 0.024) / 5)] });
      for (let i = 0; i <= 5; i++) b.box('steel', 0xc4c8ce, [w, H, w], { at: [-L / 2 + w / 2, H / 2, -W / 2 + 0.012 + i * ((W - 0.024) / 5)] });
      b.box('steel', 0xc4c8ce, [w, w, W - 0.02], { at: [-L / 2 + w / 2, 0.07, 0] });
      b.box('steel', 0xa8acb2, [0.06, 0.003, 0.08], { at: [-0.07, 0.0075, 0], rot: [0, 0, 0.1] });
      b.box('paint', 0xe0b83a, [0.02, 0.012, 0.016], { at: [-0.13, 0.012, 0], rot: [0, 0.5, 0] });
      // The door end stays open: two hanging bars show where the door drops.
      for (const sz of [-0.03, 0.03]) b.box('steel', 0xc4c8ce, [w, 0.05, w], { at: [L / 2 - w / 2, H - 0.025, sz] });
    },
    colliders: () => [
      { shape: 'box', pos: [0, 0.1445, 0], half: [0.16, 0.0015, 0.0625] },
      { shape: 'box', pos: [0, 0.0725, 0.0615], half: [0.16, 0.0725, 0.0015] },
      { shape: 'box', pos: [0, 0.0725, -0.0615], half: [0.16, 0.0725, 0.0015] },
      { shape: 'box', pos: [-0.1585, 0.0725, 0], half: [0.0015, 0.0725, 0.0625] },
    ],
  }),
  def({
    id: 'snap_trap',
    label: 'snap trap, set',
    family: 'trap',
    size: [0.1, 0.037, 0.05],
    usedBy: ['ramen_kitchen', 'koban', 'kujo_facility'],
    surface: 'wood',
    shadow: false,
    build(b) {
      b.box('wood', 0xe8d8b8, [0.1, 0.012, 0.05], { at: [0, 0.006, 0] });
      b.box('metal', 0xb0b4ba, [0.003, 0.003, 0.042], { at: [0.03, 0.0135, 0] });
      b.box('metal', 0xb0b4ba, [0.06, 0.003, 0.003], { at: [0.0, 0.0135, 0.0205] });
      b.box('metal', 0xb0b4ba, [0.06, 0.003, 0.003], { at: [0.0, 0.0135, -0.0205] });
      b.box('metal', 0xb0b4ba, [0.003, 0.003, 0.042], { at: [-0.03, 0.0135, 0] });
      b.torus('metal', 0xaeb2b8, 0.006, 0.0012, { at: [-0.04, 0.0145, 0.014], rot: [0, 0, 0] }, 4, 10);
      b.torus('metal', 0xaeb2b8, 0.006, 0.0012, { at: [-0.04, 0.0145, -0.014] }, 4, 10);
      b.box('metal', 0xb0b4ba, [0.002, 0.026, 0.002], { at: [0.03, 0.025, 0.018], rot: [0, 0, 0.5] });
      b.box('metal', 0xa8acb2, [0.02, 0.0015, 0.02], { at: [-0.03, 0.0128, 0] });
      b.box('paint', 0xe0b83a, [0.011, 0.007, 0.011], { at: [-0.03, 0.0175, 0], rot: [0, 0.4, 0] });
    },
  }),
];
