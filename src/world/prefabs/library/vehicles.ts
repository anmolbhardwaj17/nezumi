import * as THREE from 'three';
import { BIKE } from '../../../actors/human/bikeSpec';
import type { PartBuilder, V3 } from '../parts';
import { def, type ColliderSpec, type PrefabDef } from './types';

const HALF_PI = Math.PI / 2;
const WHITE = 0xdcdbd4;
const CHROME = 0xb4b9bf;
const RUBBER = 0x1c1c1e;

/** A round tube between two points (frame tubes, fork, stays). */
function tubeBetween(b: PartBuilder, mat: 'paint' | 'metal' | 'plastic', color: number, a: V3, c: V3, r: number, seg = 6): void {
  const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2), q, new THREE.Vector3(1, 1, 1)));
  b.add(mat, color, g);
}

/** A mudguard: an arc over the top of a wheel, in the plane of the wheel (YZ). */
function fender(b: PartBuilder, z: number, arc: number, zShift: number): void {
  const g = new THREE.TorusGeometry(BIKE.wheelR + 0.03, 0.011, 3, 10, arc);
  g.rotateZ(HALF_PI - arc / 2 + zShift);
  g.rotateY(HALF_PI);
  g.translate(0, BIKE.wheelR, z);
  b.add('paint', WHITE, g);
}

/** Wheel with its axle at (0, wheelR, z): tyre, rim, three crossing spoke pairs and a hub. Axle along x. */
function wheel(b: PartBuilder, z: number): void {
  const R = BIKE.wheelR;
  b.torus('rubber', RUBBER, R - 0.022, 0.02, { at: [0, R, z], rot: [0, HALF_PI, 0] }, 4, 16);
  b.torus('metal', CHROME, R - 0.05, 0.008, { at: [0, R, z], rot: [0, HALF_PI, 0] }, 3, 16);
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) b.box('metal', 0x9fa4aa, [0.004, (R - 0.05) * 2, 0.005], { at: [0, R, z], rot: [a, 0, 0] });
  b.cyl('metal', CHROME, 0.016, 0.016, 0.07, { at: [0, R, z], rot: [0, 0, HALF_PI] }, 6);
}

function frame(b: PartBuilder): void {
  const R = BIKE.wheelR;
  const bb: V3 = [0, BIKE.crank.y, BIKE.crank.z];
  const rear: V3 = [0, R, BIKE.rearZ];
  const front: V3 = [0, R, BIKE.frontZ];
  const head0: V3 = [0, 0.7, 0.4];
  const head1: V3 = [0, 0.97, 0.405];
  const seatTop: V3 = [0, 0.9, BIKE.saddle.z + 0.02];
  // Step through frame: head tube, one low down tube, seat tube, chain stays and seat stays, fork.
  tubeBetween(b, 'paint', WHITE, head0, head1, 0.022);
  tubeBetween(b, 'paint', WHITE, [0, 0.74, 0.39], [bb[0], bb[1] + 0.02, bb[2] + 0.02], 0.026);
  tubeBetween(b, 'paint', WHITE, [bb[0], bb[1], bb[2] - 0.01], seatTop, 0.022);
  for (const s of [-1, 1]) {
    tubeBetween(b, 'paint', WHITE, [s * 0.04, bb[1], bb[2] - 0.02], [s * 0.05, rear[1], rear[2]], 0.012);
    tubeBetween(b, 'paint', WHITE, [s * 0.03, 0.74, BIKE.saddle.z - 0.02], [s * 0.05, rear[1], rear[2]], 0.01);
    tubeBetween(b, 'paint', WHITE, [s * 0.03, 0.8, 0.395], [s * 0.05, front[1], front[2]], 0.013);
  }
  // Saddle and post.
  tubeBetween(b, 'metal', CHROME, seatTop, [0, BIKE.saddle.y - 0.02, BIKE.saddle.z], 0.014);
  b.box('plastic', 0x232326, [0.15, 0.045, 0.26], { at: [0, BIKE.saddle.y - 0.005, BIKE.saddle.z - 0.01], rot: [-0.05, 0, 0] });
  b.box('plastic', 0x232326, [0.09, 0.04, 0.09], { at: [0, BIKE.saddle.y + 0.0, BIKE.saddle.z - 0.15] });
  // Stem, handlebar with swept grips.
  tubeBetween(b, 'metal', CHROME, head1, [0, BIKE.grips.y - 0.01, 0.37], 0.014);
  b.box('metal', CHROME, [BIKE.gripX * 2, 0.02, 0.02], { at: [0, BIKE.grips.y, 0.37] });
  for (const s of [-1, 1]) {
    b.cyl('plastic', 0x1e1e20, 0.019, 0.019, 0.11, { at: [s * BIKE.gripX, BIKE.grips.y, BIKE.grips.z - 0.005], rot: [HALF_PI, 0, 0] }, 6);
    b.box('metal', 0xaeb2b8, [0.012, 0.012, 0.1], { at: [s * (BIKE.gripX - 0.02), BIKE.grips.y - 0.02, 0.39], rot: [0.55, 0, 0] });
  }
  // Fenders, bell.
  fender(b, BIKE.rearZ, 2.3, -0.2);
  fender(b, BIKE.frontZ, 2.0, 0.15);
  b.cyl('metal', CHROME, 0.022, 0.026, 0.02, { at: [0.12, BIKE.grips.y + 0.015, 0.37] }, 8);
  // Rear carrier.
  b.box('metal', 0xa9adb2, [0.14, 0.012, 0.22], { at: [0, 0.74, BIKE.rearZ + 0.02] });
  // Headlight on a bracket in front of the head tube: chrome housing, warm glowing lens.
  tubeBetween(b, 'metal', CHROME, [0, 0.9, 0.41], [0, BIKE.headlight.y, BIKE.headlight.z - 0.03], 0.008);
  b.cyl('metal', CHROME, 0.036, 0.04, 0.06, { at: [0, BIKE.headlight.y, BIKE.headlight.z], rot: [HALF_PI, 0, 0] }, 10);
  b.cyl('glow', 0xffe6b0, 0.03, 0.03, 0.006, { at: [0, BIKE.headlight.y, BIKE.headlight.z + 0.032], rot: [HALF_PI, 0, 0] }, 10);
  // Front basket: a wire frame, rails top and bottom with slats, on two struts from the handlebar.
  const k = BIKE.basket;
  const y0 = k.y0;
  const y1 = k.y1;
  const hx = k.halfX;
  const hz = k.halfZ;
  const zc = k.zCenter;
  const wire = 0x9aa1a8;
  for (const y of [y0, y1]) {
    for (const s of [-1, 1]) {
      b.box('metal', wire, [0.012, 0.012, hz * 2], { at: [s * hx, y, zc] });
      b.box('metal', wire, [hx * 2, 0.012, 0.012], { at: [0, y, zc + s * hz] });
    }
  }
  for (const s of [-1, 1]) for (const t of [-0.6, 0, 0.6]) {
    b.box('metal', wire, [0.008, y1 - y0, 0.008], { at: [s * hx, (y0 + y1) / 2, zc + t * hz] });
    b.box('metal', wire, [0.008, y1 - y0, 0.008], { at: [t * hx, (y0 + y1) / 2, zc + s * hz] });
  }
  for (const t of [-0.4, 0.4]) b.box('metal', wire, [0.008, 0.008, hz * 2], { at: [t * hx * 2, y0, zc] });
  for (const s of [-1, 1]) tubeBetween(b, 'metal', wire, [s * 0.1, BIKE.grips.y - 0.03, 0.4], [s * 0.1, y0 + 0.01, zc - hz + 0.02], 0.007);
}

function crank(b: PartBuilder): void {
  const cy = BIKE.crank.y;
  const cz = BIKE.crank.z;
  b.cyl('metal', CHROME, 0.075, 0.075, 0.012, { at: [0.045, cy, cz], rot: [0, 0, HALF_PI] }, 12);
  b.cyl('metal', CHROME, 0.02, 0.02, 0.1, { at: [0, cy, cz], rot: [0, 0, HALF_PI] }, 6);
  for (const s of [-1, 1]) {
    // Arm down for the left (+x) side and up for the right, as at crank angle 0 of `solveRide` (left pedal on top).
    const dir = s === 1 ? 1 : -1;
    b.box('metal', 0xaeb2b8, [0.014, BIKE.crankLen, 0.022], { at: [s * 0.06, cy + (dir * BIKE.crankLen) / 2, cz] });
    b.box('plastic', 0x1e1e20, [0.1, 0.02, 0.1], { at: [s * 0.1, cy + dir * BIKE.crankLen, cz] });
  }
}

const wheelCollider = (z: number): ColliderSpec => ({ shape: 'cylinder', pos: [0, BIKE.wheelR, z], halfHeight: 0.022, radius: BIKE.wheelR - 0.01, rot: [0, 0, HALF_PI] });

/** Tube as a rotated box collider between two points. */
function tubeBox(a: V3, c: V3, r: number): ColliderSpec {
  const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return { shape: 'box', pos: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], half: [r, len / 2, r], rot: [e.x, e.y, e.z] };
}

const bikeColliders = (stand: boolean): ColliderSpec[] => {
  const k = BIKE.basket;
  const out: ColliderSpec[] = [
    wheelCollider(BIKE.rearZ),
    wheelCollider(BIKE.frontZ),
    tubeBox([0, 0.74, 0.39], [0, BIKE.crank.y + 0.02, BIKE.crank.z + 0.02], 0.026),
    tubeBox([0, BIKE.crank.y, BIKE.crank.z], [0, 0.9, BIKE.saddle.z + 0.02], 0.024),
    tubeBox([0, 0.7, 0.4], [0, 0.97, 0.405], 0.024),
    { shape: 'box', pos: [0, BIKE.saddle.y, BIKE.saddle.z - 0.02], half: [0.075, 0.025, 0.14] },
    { shape: 'box', pos: [0, BIKE.grips.y, 0.37], half: [BIKE.gripX, 0.015, 0.03] },
    { shape: 'box', pos: [0, (k.y0 + k.y1) / 2, k.zCenter], half: [k.halfX, (k.y1 - k.y0) / 2, k.halfZ] },
  ];
  if (stand) out.push(tubeBox([0.045, BIKE.wheelR, BIKE.rearZ + 0.02], [0.08, 0.01, BIKE.rearZ + 0.17], 0.01));
  return out;
};

/** The ridden bicycle is built from these pieces (see `actors/human/bikeRig.ts`); they are not in the library. */
export const BICYCLE_PIECES: PrefabDef[] = [
  def({ id: 'bicycle_frame', label: 'bicycle frame', family: 'vehicle', size: [0.6, 1.07, 1.4], usedBy: ['shotengai'], build: frame }),
  def({ id: 'bicycle_wheel', label: 'bicycle wheel', family: 'vehicle', size: [0.05, 0.68, 0.68], usedBy: ['shotengai'], build: (b) => wheel(b, 0) }),
  def({ id: 'bicycle_crank', label: 'bicycle crank', family: 'vehicle', size: [0.3, 0.6, 0.2], usedBy: ['shotengai'], build: crank }),
];

export const VEHICLE_PREFABS: PrefabDef[] = [
  def({
    id: 'bicycle',
    label: 'white city bicycle on its kickstand',
    family: 'vehicle',
    size: [0.6, 1.07, 1.75],
    usedBy: ['shotengai', 'back_alley'],
    surface: 'metal',
    shadow: true,
    build(b) {
      frame(b);
      wheel(b, BIKE.rearZ);
      wheel(b, BIKE.frontZ);
      crank(b);
      // Kickstand down on the left of the rear wheel.
      tubeBetween(b, 'metal', 0x9ea3aa, [0.045, BIKE.wheelR, BIKE.rearZ + 0.02], [0.08, 0.008, BIKE.rearZ + 0.17], 0.01);
      b.box('plastic', 0x1e1e20, [0.04, 0.012, 0.05], { at: [0.08, 0.006, BIKE.rearZ + 0.17] });
    },
    colliders: () => bikeColliders(true),
  }),
];
