import * as THREE from 'three';
import { BODY, WRIST_Y, type ArmHold, type HeldItemId } from './params';
import { type HumanParts, type V3, ballGeo, boxGeo, cylBetween, cylGeo, loft, tubeGeo } from './parts';
import { bone, type Bind } from './skeleton';
import { neutralPose } from './gait';
import { PoseFrames, palmOf } from './poseFk';

/**
 * Held items. Each is authored where it sits in the arm's hold pose (model space, the human standing, the arm at its
 * `ArmHold`), then moved back into the bind pose of the hand bone, so the hand carries it while the arm moves. Items are
 * part of the body mesh and cost no draw call.
 */
export interface HoldFrame {
  /** Wrist and grip centre in the hold pose. */
  wrist: V3;
  grip: V3;
  /** World pitch of the forearm and hand (swing of the forearm from straight down, forward positive). */
  beta: number;
  side: 1 | -1;
}

export function holdFrame(side: 'L' | 'R', hold: ArmHold): HoldFrame {
  const s = side === 'L' ? 1 : -1;
  const ey = BODY.shoulderY - BODY.upperArm * Math.cos(hold.arm);
  const ez = BODY.upperArm * Math.sin(hold.arm);
  const beta = hold.arm + hold.elbow;
  const wy = ey - BODY.foreArm * Math.cos(beta);
  const wz = ez + BODY.foreArm * Math.sin(beta);
  const x = s * (BODY.shoulderX + 0.02 + 0.2 * Math.sin(hold.ab));
  return {
    wrist: [x, wy, wz],
    grip: [x, wy - BODY.hand * Math.cos(beta), wz + BODY.hand * Math.sin(beta)],
    beta,
    side: s,
  };
}

/** Moves a geometry authored in the hold pose into the hand's bind pose. */
function toRest(geo: THREE.BufferGeometry, f: HoldFrame): THREE.BufferGeometry {
  const wr = new THREE.Vector3(f.side * BODY.shoulderX, WRIST_Y, 0);
  const wh = new THREE.Vector3(f.wrist[0], f.wrist[1], f.wrist[2]);
  const m = new THREE.Matrix4()
    .makeTranslation(wr.x, wr.y, wr.z)
    .multiply(new THREE.Matrix4().makeRotationX(f.beta))
    .multiply(new THREE.Matrix4().makeTranslation(-wh.x, -wh.y, -wh.z));
  geo.applyMatrix4(m);
  geo.computeVertexNormals();
  return geo;
}

const add = (P: HumanParts, side: 'L' | 'R', f: HoldFrame, group: 'matte' | 'gloss' | 'fx', color: number, geo: THREE.BufferGeometry): void => {
  P.add(group, color, toRest(geo, f), bone(side === 'L' ? 'handL' : 'handR'));
};

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/**
 * P2B-118: the mop stands upright at the cook's right side, its head on the floor beside his right foot and a little ahead of
 * it, the shaft up through his fist to above the hip. The arm hold (`HUMAN_VARIANTS.night_cook.holdR`) keeps the hand at his
 * side, so nothing reaches out past his belly: a counter he faces or wipes no longer meets the mop, walking or standing.
 * Authored in the hold pose by real forward kinematics of the hand (`PoseFrames`): `holdFrame` ignores the abduction, and on a
 * 1.2 m shaft that put the head 0.9 m out to his left (the old hold crossed the hand over to the belly).
 */
export const MOP = {
  /** The hole of the fist in the hand's frame (m): in from the palm line toward the thumb side's fingers, below the knuckles. */
  hole: { inward: 0.017, down: 0.077 },
  /** The shaft leans forward at the top by this much (rad), part way to the line through the fist, and its foot a little out. */
  lean: 0.08,
  splay: 0.05,
  /** Head height (the holder's middle) and how far the shaft runs on above the fist. */
  headY: 0.05,
  above: 0.42,
  /** Strand length and the fan of their directions: angles from straight out (his right), positive toward the back. */
  strand: 0.12,
  fan: [-0.7, 1.45] as const,
} as const;

/** Where the fist, the head and the top of the shaft are in the hold pose (rig space), and the hand's hold to bind matrix. */
export function mopLayout(side: 'L' | 'R', hold: ArmHold): { grip: THREE.Vector3; head: THREE.Vector3; top: THREE.Vector3; toBind: THREE.Matrix4 } {
  const p = neutralPose();
  if (side === 'L') {
    p.armL = hold.arm;
    p.abL = hold.ab;
    p.elbowL = hold.elbow;
  } else {
    p.armR = hold.arm;
    p.abR = hold.ab;
    p.elbowR = hold.elbow;
  }
  const f = new PoseFrames().update(p);
  // Out is the hand's own side (+x is the human's left); the fingers curl in toward the body.
  const out = side === 'L' ? 1 : -1;
  const grip = palmOf(f, side, new THREE.Vector3(), new THREE.Vector3(-out * MOP.hole.inward, -MOP.hole.down, 0.004));
  const up = new THREE.Vector3(-out * MOP.splay, Math.cos(MOP.lean), Math.sin(MOP.lean)).normalize();
  const head = grip.clone().addScaledVector(up, -(grip.y - MOP.headY) / up.y);
  const top = grip.clone().addScaledVector(up, MOP.above);
  const hand = side === 'L' ? f.handL : f.handR;
  const rest = new PoseFrames().update(neutralPose());
  const bind = (side === 'L' ? rest.handL : rest.handR).clone();
  return { grip, head, top, toBind: bind.multiply(hand.clone().invert()) };
}

function mop(P: HumanParts, side: 'L' | 'R', hold: ArmHold): void {
  const { head, top, toBind } = mopLayout(side, hold);
  const put = (color: number, geo: THREE.BufferGeometry): void => {
    geo.applyMatrix4(toBind);
    geo.computeVertexNormals();
    P.add('matte', color, geo, bone(side === 'L' ? 'handL' : 'handR'));
  };
  const h: V3 = [head.x, head.y, head.z];
  put(0x9c7a4a, cylBetween([head.x, head.y + 0.01, head.z], [top.x, top.y, top.z], 0.012, 0.012, 12));
  // Holder block along the walk (its long side fore and aft, clear of his stride), and the string head splayed round it on the
  // floor: out to his side and back, none in toward his feet.
  const out = side === 'L' ? 1 : -1;
  put(0x6d737c, boxGeo([0.05, 0.03, 0.13], h));
  const n = 9;
  for (let i = 0; i < n; i++) {
    const th = MOP.fan[0] + ((MOP.fan[1] - MOP.fan[0]) * i) / (n - 1);
    const dx = out * Math.cos(th);
    const dz = -Math.sin(th);
    const len = MOP.strand * (0.85 + 0.15 * ((i * 7) % 3));
    const r0 = 0.03;
    const cx = head.x + dx * (r0 + len / 2);
    const cz = head.z + dz * (r0 + len / 2);
    put(i % 2 ? 0xa4a49c : 0x8d8d88, ballGeo([0.012, 0.009, len / 2], [cx, head.y - 0.037 + 0.002 * (i % 3), cz], 8, [0, Math.atan2(dx, dz), 0]));
  }
}

/**
 * P3-011: the hand of `side` in the hold pose by real forward kinematics (rig space): the palm, and the matrix that moves a
 * geometry authored there into the hand's bind frame (like `mopLayout`; `holdFrame` ignores the abduction).
 */
export function handLayout(side: 'L' | 'R', hold: ArmHold): { palm: THREE.Vector3; toBind: THREE.Matrix4 } {
  const p = neutralPose();
  if (side === 'L') {
    p.armL = hold.arm;
    p.abL = hold.ab;
    p.elbowL = hold.elbow;
  } else {
    p.armR = hold.arm;
    p.abR = hold.ab;
    p.elbowR = hold.elbow;
  }
  const f = new PoseFrames().update(p);
  const palm = palmOf(f, side, new THREE.Vector3());
  const hand = side === 'L' ? f.handL : f.handR;
  const rest = new PoseFrames().update(neutralPose());
  const bind = (side === 'L' ? rest.handL : rest.handR).clone();
  return { palm, toBind: bind.multiply(hand.clone().invert()) };
}

/** Pale blue of the pachinko ball boxes (`BALL_BOX` in world/balls/ballSet.ts), so a carried tray matches the ones on the floor. */
export const BALL_TRAY = { w: 0.1, h: 0.065, d: 0.15, color: 0x8cc4e6, rim: 0x7cb0d2, ball: 0xc8ccd4 } as const;

/**
 * P3-011: a ball tray carried by its back rim at the hip (pachinko staff): the fingers hook over the rim, the tray level and
 * pointing forward, a bed of steel balls in it. Authored level in the hold pose.
 */
function ballTray(P: HumanParts, side: 'L' | 'R', hold: ArmHold): void {
  const { palm, toBind } = handLayout(side, hold);
  const put = (group: 'matte' | 'gloss', color: number, geo: THREE.BufferGeometry, detail = 0): void => {
    geo.applyMatrix4(toBind);
    geo.computeVertexNormals();
    P.add(group, color, geo, bone(side === 'L' ? 'handL' : 'handR'), undefined, { detail });
  };
  const T = BALL_TRAY;
  const top = palm.y - 0.006;
  const c: V3 = [palm.x, top - T.h / 2, palm.z - 0.012 + T.d / 2];
  // The box (a little wider at the top), its rolled rim, and the bed of balls just under the rim.
  put('gloss', T.color, boxGeo([T.w, T.h, T.d], c, [0, 0, 0], 0.008));
  put('gloss', T.rim, boxGeo([T.w + 0.008, 0.008, T.d + 0.008], [c[0], top - 0.003, c[2]], [0, 0, 0], 0.0035));
  put('matte', 0x6c7078, boxGeo([T.w - 0.012, 0.004, T.d - 0.012], [c[0], top - 0.004, c[2]], [0, 0, 0], 0.0015));
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 5; j++) {
      const x = c[0] + (i - 1) * 0.026 + (j % 2) * 0.006;
      const z = c[2] - 0.05 + j * 0.025;
      put('gloss', T.ball, ballGeo([0.0055, 0.0055, 0.0055], [x, top - 0.0015, z], 6));
    }
  }
}

/** P3-011: a roll of banknotes in the fist (the bagman), a paper band round its middle, sticking out both sides of the hand. */
function cash(P: HumanParts, side: 'L' | 'R', hold: ArmHold): void {
  const { palm, toBind } = handLayout(side, hold);
  const put = (color: number, geo: THREE.BufferGeometry, detail = 0.4): void => {
    geo.applyMatrix4(toBind);
    geo.computeVertexNormals();
    P.add('matte', color, geo, bone(side === 'L' ? 'handL' : 'handR'), undefined, { detail });
  };
  const at: V3 = [palm.x, palm.y + 0.004, palm.z + 0.014];
  put(0xb8b49a, ballGeo([0.045, 0.017, 0.02], at, 12));
  put(0xa8a488, boxGeo([0.086, 0.026, 0.032], at, [0, 0, 0], 0.008));
  put(0x8a3a2a, boxGeo([0.014, 0.0275, 0.0335], at, [0, 0, 0], 0.004));
}

/** Flashlight in a fist, pointing forward and a little down, with a cold white beam. */
function flashlight(P: HumanParts, side: 'L' | 'R', f: HoldFrame): void {
  const g = f.grip;
  const d = new THREE.Vector3(0, -0.28, 0.96).normalize();
  const at = (t: number): V3 => [g[0] + d.x * t, g[1] + d.y * t, g[2] + d.z * t];
  add(P, side, f, 'gloss', 0x2a2d33, cylBetween(at(-0.09), at(0.07), 0.021, 0.021, 18));
  add(P, side, f, 'gloss', 0xb7bcc4, cylBetween(at(0.07), at(0.15), 0.03, 0.03, 18));
  const lens = at(0.152);
  // Beam: one open cone (P2B-023: was five nested cones of 10 sides, which read as hard bands in the M09 and finale close
  // ups), with rings every 0.3 m so the length fade is smooth. The vertex colour is the linear fade (1 at the lens, 0 at
  // the tip); `humanBeamMaterial` shapes it and fades the silhouette per pixel.
  const len = 2.6;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  const place = new THREE.Matrix4().compose(new THREE.Vector3(lens[0], lens[1], lens[2]), q, new THREE.Vector3(1, 1, 1));
  {
    const rings = 10;
    const beam = loft(
      Array.from({ length: rings }, (_, i) => {
        const y = (2 * i) / (rings - 1);
        const r = 0.03 + 0.295 * y;
        return { y, rx: r, rz: r };
      }),
      { n: 48, step: 0 },
    );
    beam.scale(1, len / 2, 1);
    beam.applyMatrix4(place);
    const pos = beam.getAttribute('position') as THREE.BufferAttribute;
    const col: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const dist = Math.hypot(pos.getX(i) - lens[0], pos.getY(i) - lens[1], pos.getZ(i) - lens[2]);
      const fade = Math.max(0, 1 - dist / len);
      col.push(fade, fade, fade);
    }
    beam.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    beam.computeVertexNormals();
    P.parts.push({ group: 'fx', geo: toRest(beam, f), color: new THREE.Color(0xffffff), bind: bone(side === 'L' ? 'handL' : 'handR'), detail: 0, crease: false });
  }
  add(P, side, f, 'gloss', 0xe8f2ff, cylBetween(at(0.148), at(0.154), 0.026, 0.026, 18));
}

/** Notebook held open in the other hand, tilted toward the face. */
function notebook(P: HumanParts, side: 'L' | 'R', f: HoldFrame): void {
  const g = f.grip;
  add(P, side, f, 'matte', 0x2d2a26, boxGeo([0.125, 0.17, 0.012], add3(g, [0, 0.03, 0.045]), [-0.55, 0, 0]));
  add(P, side, f, 'matte', 0xc6c1b0, boxGeo([0.115, 0.16, 0.008], add3(g, [0, 0.034, 0.05]), [-0.55, 0, 0]));
  add(P, side, f, 'matte', 0x30343a, boxGeo([0.004, 0.16, 0.01], add3(g, [0, 0.034, 0.05]), [-0.55, 0, 0]));
}

/**
 * P2-033: a spot on the notebook's page (the open face the notebook shows forward in its hold) in the hand socket's frame
 * (bone space, the bind pose, as `handMount`): `lift` m off the page, `along` m up the page from its middle. The rotation
 * turns an object lying in its own XZ plane (local +y up) flat onto the page, its +y out of the page. M09's wrapper lies here.
 */
export function notebookPageMount(side: 'L' | 'R', hold: ArmHold, lift = 0.006, along = 0): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  const f = holdFrame(side, hold);
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.55);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(tilt);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(tilt);
  const p = new THREE.Vector3(f.grip[0], f.grip[1] + 0.034, f.grip[2] + 0.054).addScaledVector(normal, lift).addScaledVector(up, along);
  // Hold pose to bind pose (`toRest`), then into the socket, which sits 4 cm below the wrist (the hand hanging down).
  const toBind = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), f.beta);
  const pos = p.sub(new THREE.Vector3(...f.wrist)).applyQuaternion(toBind).add(new THREE.Vector3(0, 0.04, 0));
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const quat = toBind.clone().multiply(tilt).multiply(flat);
  return { pos, quat };
}

/** A small cup of tea in a hand held near the chest. */
function cup(P: HumanParts, side: 'L' | 'R', f: HoldFrame): void {
  const g = f.grip;
  const c: V3 = add3(g, [0, 0.01, 0.045]);
  add(P, side, f, 'gloss', 0xe8e6de, cylGeo(0.036, 0.027, 0.07, c, [0, 0, 0], 22));
  add(P, side, f, 'gloss', 0x2a4f7a, cylGeo(0.0365, 0.0355, 0.012, add3(c, [0, 0.012, 0]), [0, 0, 0], 22));
  add(P, side, f, 'matte', 0x4a6a35, cylGeo(0.031, 0.031, 0.004, add3(c, [0, 0.03, 0]), [0, 0, 0], 22));
}

/** Hose: a brass nozzle in the hand and a green hose looping down and trailing on the floor behind. */
function hose(P: HumanParts, side: 'L' | 'R', f: HoldFrame): void {
  const g = f.grip;
  const d = new THREE.Vector3(0, -0.35, 0.94).normalize();
  const at = (t: number): V3 => [g[0] + d.x * t, g[1] + d.y * t, g[2] + d.z * t];
  add(P, side, f, 'gloss', 0xb09040, cylBetween(at(-0.02), at(0.17), 0.016, 0.022, 14));
  add(P, side, f, 'gloss', 0x2d6f3a, cylBetween(at(-0.12), at(0.0), 0.02, 0.02, 14));
  // The part of the hose that stays with the hand ...
  const x = g[0];
  const arm = tubeGeo(
    [at(-0.1), [x + 0.01, g[1] - 0.12, g[2] - 0.14], [x + 0.04, g[1] - 0.34, g[2] - 0.2], [x + 0.08, 0.2, g[2] - 0.24]],
    0.017,
    16,
    10,
  );
  add(P, side, f, 'matte', 0x2f8a40, arm);
  // ... and the part that lies on the floor and follows the body (bound to the root).
  const floor = tubeGeo(
    [
      [x + 0.08, 0.2, g[2] - 0.24],
      [x + 0.12, 0.022, g[2] - 0.3],
      [x + 0.4, 0.019, -0.15],
      [x + 0.32, 0.019, -0.7],
      [x + 0.0, 0.019, -1.15],
      [x - 0.25, 0.019, -1.7],
      [x - 0.1, 0.019, -2.3],
    ],
    0.019,
    36,
    8,
  );
  P.add('matte', 0x2f8a40, floor, bone('root'));
}

/**
 * P3-012: where a fist holds a straight thing (the sprayer's wand, a fluorescent tube) in the hold pose (rig space, real FK like
 * `mopLayout`): the hole of the fist, and the hold to bind matrix of the hand.
 */
function fistLayout(side: 'L' | 'R', hold: ArmHold): { grip: THREE.Vector3; beta: number; toBind: THREE.Matrix4 } {
  const p = neutralPose();
  if (side === 'L') {
    p.armL = hold.arm;
    p.abL = hold.ab;
    p.elbowL = hold.elbow;
  } else {
    p.armR = hold.arm;
    p.abR = hold.ab;
    p.elbowR = hold.elbow;
  }
  const f = new PoseFrames().update(p);
  const out = side === 'L' ? 1 : -1;
  const grip = palmOf(f, side, new THREE.Vector3(), new THREE.Vector3(-out * MOP.hole.inward, -MOP.hole.down, 0.004));
  const hand = side === 'L' ? f.handL : f.handR;
  const rest = new PoseFrames().update(neutralPose());
  const bind = (side === 'L' ? rest.handL : rest.handR).clone();
  return { grip, beta: hold.arm + hold.elbow, toBind: bind.multiply(hand.clone().invert()) };
}

/**
 * P3-012: the backpack sprayer's wand (the exterminator's right hand). In the hold pose it points `down` rad below level (the
 * lance hangs ahead of his shin while he walks); the spray pose lifts the forearm level, which turns it to about 40 degrees
 * down at the floor a metre ahead (`SPRAY` in gait.ts). A valve with a trigger in the fist, a thin steel lance, a nozzle,
 * and the hose from the valve's back end round behind his hip up to the tank (bound hand to spine, so it bends as the arm moves).
 */
export const WAND = { down: 1.25, valve: [-0.075, 0.055] as const, lance: 0.5, nozzle: 0.045, tank: [-0.12, 0.985, -0.255] as const } as const;

function sprayWand(P: HumanParts, side: 'L' | 'R', hold: ArmHold): void {
  const { grip, toBind } = fistLayout(side, hold);
  const hb = bone(side === 'L' ? 'handL' : 'handR');
  const put = (group: 'matte' | 'gloss', color: number, geo: THREE.BufferGeometry, detail = 0): void => {
    geo.applyMatrix4(toBind);
    geo.computeVertexNormals();
    P.add(group, color, geo, hb, undefined, { detail });
  };
  const d = new THREE.Vector3(0, -Math.sin(WAND.down), Math.cos(WAND.down));
  const at = (t: number): V3 => [grip.x + d.x * t, grip.y + d.y * t, grip.z + d.z * t];
  const [v0, v1] = WAND.valve;
  put('gloss', 0x1c1d20, cylBetween(at(v0), at(v1), 0.0145, 0.0145, 12));
  // Trigger lever under the valve, toward the fingers.
  put('gloss', 0x2e3036, boxGeo([0.012, 0.008, 0.06], add3(at(0.0), [0, -0.016, 0]), [WAND.down - 0.25, 0, 0], 0.003));
  put('gloss', 0xb4b8be, cylBetween(at(v1), at(v1 + WAND.lance), 0.0055, 0.005, 8));
  put('gloss', 0x16171a, cylBetween(at(v1 + WAND.lance), at(v1 + WAND.lance + WAND.nozzle), 0.0075, 0.0105, 10));
  // The hose, in the bind pose: from the valve's back end (moved into the hand's bind frame) behind the hip to the tank.
  const back = new THREE.Vector3(...at(v0 - 0.01)).applyMatrix4(toBind);
  const s = side === 'L' ? 1 : -1;
  const pts: V3[] = [
    [back.x, back.y, back.z],
    [back.x + s * 0.012, back.y + 0.05, back.z - 0.05],
    [s * 0.235, 0.94, -0.15],
    [s * 0.19, 0.975, -0.235],
    [s * Math.abs(WAND.tank[0]), WAND.tank[1], WAND.tank[2]],
  ];
  const bind: Bind = { chain: ['spine', side === 'L' ? 'handL' : 'handR'], ys: [0.915], blends: [0.035] };
  P.add('matte', 0x17181b, tubeGeo(pts, 0.0105, 20, 6), bind, undefined, { detail: 0.4 });
}

/** P3-012: a spare fluorescent tube hanging from the fist (the maintenance worker's left hand), its pins down by his shin. */
function lampTube(P: HumanParts, side: 'L' | 'R', hold: ArmHold): void {
  const { grip, beta, toBind } = fistLayout(side, hold);
  const hb = bone(side === 'L' ? 'handL' : 'handR');
  const put = (group: 'matte' | 'gloss', color: number, geo: THREE.BufferGeometry): void => {
    geo.applyMatrix4(toBind);
    geo.computeVertexNormals();
    P.add(group, color, geo, hb, undefined, { detail: 0 });
  };
  const d = new THREE.Vector3(0, -Math.cos(beta), Math.sin(beta));
  const at = (t: number): V3 => [grip.x + d.x * t, grip.y + d.y * t, grip.z + d.z * t];
  put('gloss', 0xe6ecee, cylBetween(at(-0.06), at(0.52), 0.0135, 0.0135, 14));
  for (const [a, b] of [[-0.085, -0.06], [0.52, 0.545]] as const) put('gloss', 0xa8acb2, cylBetween(at(a), at(b), 0.0142, 0.0142, 14));
  for (const sd of [-1, 1]) put('gloss', 0xc8ccd2, cylBetween(add3(at(0.545), [sd * 0.006, 0, 0]), add3(at(0.56), [sd * 0.006, 0, 0]), 0.0016, 0.0016, 5));
}

/**
 * P3-012: the housing of a lamp worn on the body (`HumanVariant.lamp`: the exterminator's chest torch, the maintenance worker's
 * headlamp): a body `len` m long behind the lens (radius `r`), a bezel and the bright lens, on the lamp's bone. Its drawn cone
 * is `HumanModel.lamp` (a plain mesh at the finished lens).
 */
export function bodyLamp(P: HumanParts, lamp: { bone: 'chest' | 'head'; lens: readonly [number, number, number]; dir: readonly [number, number, number] }, o: { body: number; len: number; r: number }): void {
  const b = bone(lamp.bone);
  const d = new THREE.Vector3(...lamp.dir).normalize();
  const L = new THREE.Vector3(...lamp.lens);
  const at = (t: number): V3 => [L.x + d.x * t, L.y + d.y * t, L.z + d.z * t];
  P.add('gloss', o.body, cylBetween(at(-o.len), at(-0.004), o.r * 0.92, o.r, 12), b, undefined, { detail: 0 });
  P.add('gloss', 0x9aa0a8, cylBetween(at(-0.012), at(-0.001), o.r * 1.08, o.r * 1.08, 12), b, undefined, { detail: 0 });
  P.add('gloss', 0xf2f4ee, cylBetween(at(-0.002), at(0.0005), o.r * 0.82, o.r * 0.82, 12), b, undefined, { detail: 0 });
}

/** Adds one held item to the hand of `side` for the given hold pose. */
export function addHeldItem(P: HumanParts, item: HeldItemId, side: 'L' | 'R', hold: ArmHold): void {
  const f = holdFrame(side, hold);
  switch (item) {
    case 'mop':
      mop(P, side, hold);
      break;
    case 'flashlight':
      flashlight(P, side, f);
      break;
    case 'notebook':
      notebook(P, side, f);
      break;
    case 'cup':
      cup(P, side, f);
      break;
    case 'hose':
      hose(P, side, f);
      break;
    case 'ball_tray':
      ballTray(P, side, hold);
      break;
    case 'cash':
      cash(P, side, hold);
      break;
    case 'spray_wand':
      sprayWand(P, side, hold);
      break;
    case 'lamp_tube':
      lampTube(P, side, hold);
      break;
  }
}
