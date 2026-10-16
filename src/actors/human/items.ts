import * as THREE from 'three';
import { BODY, WRIST_Y, type ArmHold, type HeldItemId } from './params';
import { type HumanParts, type V3, ballGeo, boxGeo, cylBetween, cylGeo, loft, tubeGeo } from './parts';
import { bone } from './skeleton';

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

/** Mop: a long shaft from above the hand down to a string head lying on the floor in front of the cook. */
function mop(P: HumanParts, side: 'L' | 'R', f: HoldFrame): void {
  const g = f.grip;
  const head: V3 = [g[0] + 0.02, 0.03, g[2] + 0.5];
  const dir = new THREE.Vector3(g[0] - head[0], g[1] - head[1], g[2] - head[2]).normalize();
  const top = add3(g, [dir.x * 0.3, dir.y * 0.3, dir.z * 0.3]);
  add(P, side, f, 'matte', 0x9c7a4a, cylBetween(head, top, 0.012, 0.012, 12));
  // Holder block and the string head: strands fan out on the floor, longest at the front.
  add(P, side, f, 'matte', 0x6d737c, boxGeo([0.2, 0.03, 0.05], [head[0], 0.045, head[2]]));
  for (let i = 0; i < 9; i++) {
    const a = ((i - 4) / 4) * 0.55;
    const len = 0.2 - 0.02 * Math.abs(i - 4) * 0.5;
    const cx = head[0] + Math.sin(a) * len * 0.5 + (i - 4) * 0.02;
    const cz = head[2] + Math.cos(a) * len * 0.5 + 0.02;
    add(P, side, f, 'matte', i % 2 ? 0xa4a49c : 0x8d8d88, ballGeo([0.0095, 0.0075, len / 2], [cx, 0.009 + 0.002 * (i % 3), cz], 8, [0, a, 0]));
  }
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

/** Adds one held item to the hand of `side` for the given hold pose. */
export function addHeldItem(P: HumanParts, item: HeldItemId, side: 'L' | 'R', hold: ArmHold): void {
  const f = holdFrame(side, hold);
  switch (item) {
    case 'mop':
      mop(P, side, f);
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
  }
}
