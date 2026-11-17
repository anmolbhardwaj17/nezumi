import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from './types';
import { trimeshOf, type V3, type Xf } from '../parts';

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
/** P7-304: lifted onto its tip (the ferrule under the apex, 3.3 cm long) so the tip meets the floor. */
const umbrellaXf = (): Xf => ({ at: [0, 0.034, 0], rot: [UMBRELLA.tilt, 0, 0.05] });

const ribPoints = (az: number, bend = 0): V3[] => {
  const pts: V3[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const r = UMBRELLA.radius * t;
    pts.push([Math.cos(az) * r, UMBRELLA.depth * t * t * 0.95 + bend * t * t, Math.sin(az) * r]);
  }
  return pts;
};

/** The canopy's height over its apex at radius `r` (a sphere through the rim, as `umbrellaCap`). */
const canopyY = (r: number): number => {
  const { radius, depth } = UMBRELLA;
  const sphereR = radius / Math.sin(2 * Math.atan(depth / radius));
  return sphereR - Math.sqrt(Math.max(0, sphereR * sphereR - r * r));
};

/**
 * P7-304: one gore (the cloth between two ribs) as its own facets: straight across between the ribs with a little billow,
 * and a scalloped hem (pulled in between the rib tips), so the eight panels and the rib lines read from outside the bowl
 * (the smooth sphere cap read as a flat dark bowl). `outer` faces down and out (the side a rat sees), else up into the bowl.
 */
function goreGeometry(az0: number, az1: number, outer: boolean, lift = 0): THREE.BufferGeometry {
  const NT = 5;
  const NS = 3;
  const R = UMBRELLA.radius;
  const pos: number[] = [];
  for (let i = 0; i <= NT; i++) {
    for (let k = 0; k <= NS; k++) {
      const s = k / NS;
      const hem = 1 - 0.075 * Math.sin(Math.PI * s);
      const t = (i / NT) * hem;
      const r = R * t;
      const a0: V3 = [Math.cos(az0) * r, canopyY(r), Math.sin(az0) * r];
      const a1: V3 = [Math.cos(az1) * r, canopyY(r), Math.sin(az1) * r];
      // Across the gore the cloth runs straight from rib to rib, bellied 6 mm out between them.
      const billow = 0.006 * Math.sin(Math.PI * s) * Math.min(1, t * 2);
      const am = (az0 + az1) / 2;
      pos.push(
        a0[0] + (a1[0] - a0[0]) * s + Math.cos(am) * billow * 0.45,
        a0[1] + (a1[1] - a0[1]) * s - billow + lift,
        a0[2] + (a1[2] - a0[2]) * s + Math.sin(am) * billow * 0.45,
      );
    }
  }
  const idx: number[] = [];
  const at = (i: number, k: number): number => i * (NS + 1) + k;
  for (let i = 0; i < NT; i++) {
    for (let k = 0; k < NS; k++) {
      const a = at(i, k), b = at(i + 1, k), c = at(i, k + 1), d = at(i + 1, k + 1);
      if (outer) idx.push(a, b, c, c, b, d);
      else idx.push(a, c, b, c, d, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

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
        // P7-304: eight faceted gores in two blues, paler outside (the side a rat sees, lit only from below and the side),
        // each a little darker at the apex; ribs and stretchers inside, black rib tips past the scalloped hem, the top
        // cap and the metal tip (ferrule) under the apex that the umbrella rests on, the runner on the shaft. Still only
        // cloth, steel and wood (three draws): the black plastic bits are dark 'wood'.
        const panels = 8;
        const step = (Math.PI * 2) / panels;
        for (let i = 0; i < panels; i++) {
          const f = b.parts.length;
          b.add('cloth', i % 2 ? 0x92a6da : 0xa6b6e6, goreGeometry(i * step, (i + 1) * step, true));
          b.add('cloth', i % 2 ? 0x2f3d70 : 0x37467a, goreGeometry(i * step, (i + 1) * step, false, 0.002));
          b.shade(f, (x, _y, z) => 0.78 + 0.22 * Math.min(1, Math.hypot(x, z) / (UMBRELLA.radius * 0.6)));
        }
        for (let i = 0; i < panels; i++) {
          const az = i * step;
          const pts = ribPoints(az).map(([x, , z]): V3 => [x, canopyY(Math.hypot(x, z)) + 0.005, z]);
          b.tube('steel', 0xb0b4ba, pts, 0.0032, undefined, 3, 5);
          // Outside, the seam over the rib: a pale stitched ridge, so the panels read from under the bowl.
          b.tube('cloth', 0xa2b2e0, ribPoints(az).slice(1).map(([x, , z]): V3 => [x, canopyY(Math.hypot(x, z)) - 0.0015, z]), 0.0022, undefined, 3, 4);
          // The rib tip: a black plastic cap 1.4 cm past the hem, along the rib (rib 0 snapped: its cap is on the broken end).
          const r1 = UMBRELLA.radius;
          const r2 = r1 + 0.014;
          if (i !== 0) b.tube('wood', 0x15171a, [[Math.cos(az) * (r1 - 0.004), canopyY(r1), Math.sin(az) * (r1 - 0.004)], [Math.cos(az) * r2, canopyY(r1) + 0.009, Math.sin(az) * r2]], 0.0045, undefined, 5, 1);
          // The stretcher from the runner up the shaft to the rib's middle.
          const rm = UMBRELLA.radius * 0.5;
          b.tube('steel', 0x9ea2a8, [[Math.cos(az) * 0.012, 0.15, Math.sin(az) * 0.012], [Math.cos(az) * rm, canopyY(rm) + 0.006, Math.sin(az) * rm]], 0.0022, undefined, 4, 1);
        }
        // Rib 0 snapped in the wind: its last section bends up and out from the hem, the tip cap on its end.
        const y0 = canopyY(UMBRELLA.radius) + 0.004;
        const snap: V3[] = [[0.44, y0, 0], [0.5, y0 + 0.04, 0.05], [0.56, y0 + 0.1, 0.13], [0.6, y0 + 0.15, 0.2]];
        b.tube('steel', 0xb0b4ba, snap, 0.0032, undefined, 4, 6);
        b.tube('wood', 0x15171a, [[0.597, y0 + 0.145, 0.193], [0.606, y0 + 0.158, 0.21]], 0.0045, undefined, 5, 1);
        b.cyl('steel', 0xc4c8ce, 0.007, 0.007, 0.95, { at: [0, 0.475, 0] }, 8);
        b.cyl('wood', 0x1c1f24, 0.013, 0.011, 0.035, { at: [0, 0.15, 0] }, 10);
        // Outside the apex: the black top cap over the gores' meeting point and the tip below it.
        b.cyl('wood', 0x1c1f24, 0.02, 0.014, 0.012, { at: [0, -0.004, 0] }, 12);
        b.cyl('steel', 0xc4c8ce, 0.0035, 0.006, 0.02, { at: [0, -0.019, 0] }, 8);
        b.sphere('steel', 0xc4c8ce, 0.0038, { at: [0, -0.029, 0] }, 8);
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
        { shape: 'cylinder', pos: new THREE.Vector3(0, 0.5, 0).applyEuler(new THREE.Euler(UMBRELLA.tilt, 0, 0.05)).add(new THREE.Vector3(0, umbrellaXf().at?.[1] ?? 0, 0)).toArray() as V3, halfHeight: 0.45, radius: 0.008, rot: [UMBRELLA.tilt, 0, 0.05] },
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
