import * as THREE from 'three';
import type { Cosmetic } from './ratModel';

/**
 * P5-016 the magnet charm in code (GAME.md "Chapter 4 systems": Magnet charm): Denki's little horseshoe magnet, red paint with
 * bare steel pole tips and a white paint stripe, lashed flat to the outside of Haru's right forearm with a twine strap round
 * its bend. One mesh with vertex colours (one draw call; the same program as the shield cap). Built in the arm gear frame
 * (`RatModel.setArmGear`): +y out from the leg, +z along the forearm toward the paw (the U opens toward the paw). Geometry is
 * built once per session and cloned per wearer.
 */
export const MAGNET_CHARM = {
  /** Centre line of the U: the bend's radius (m), the arms' straight length past the bend, the bar's radius. */
  bend: 0.0038,
  arm: 0.0062,
  bar: 0.0016,
  /** How long the bare steel tips are (m, at the open end). */
  tip: 0.0022,
  /** The white stripe: where it starts along each arm (m past the bend) and how long it is. */
  stripe: { at: 0.0018, len: 0.0009 },
  /** Lift of the bar's centre over the gear origin (m): it lies on the fur. */
  lift: 0.0016,
  /** The strap round the forearm at the bend (as the shield cap's: loop radius, thickness, where along z). */
  strap: { r: 0.0053, tube: 0.0008, at: -0.0028 },
} as const;

const COL = {
  red: new THREE.Color('#c42a1e'),
  steel: new THREE.Color('#c9ccd0'),
  white: new THREE.Color('#ece6d8'),
  twine: new THREE.Color('#7a5e3c'),
} as const;

let cached: THREE.BufferGeometry | null = null;

/** The U's centre line: from one tip, down its arm, round the bend (at -z) and up the other arm. Points and their arc length. */
function centreLine(): Array<{ p: THREE.Vector3; s: number; t: THREE.Vector3 }> {
  const C = MAGNET_CHARM;
  const y = C.lift;
  // The bend's middle is at z = -arm/2 so the charm is centred on the gear origin along the forearm.
  const zc = -C.arm / 2;
  const out: Array<{ p: THREE.Vector3; s: number; t: THREE.Vector3 }> = [];
  const armN = 6;
  const bendN = 14;
  let s = 0;
  const push = (p: THREE.Vector3, t: THREE.Vector3): void => {
    const last = out[out.length - 1];
    if (last) s += last.p.distanceTo(p);
    out.push({ p, s, t });
  };
  // Arm at +x: from its tip (z = zc + arm) down to the bend (z = zc).
  for (let i = 0; i <= armN; i++) push(new THREE.Vector3(C.bend, y, zc + C.arm * (1 - i / armN)), new THREE.Vector3(0, 0, -1));
  // The bend: a half circle through -z from +x to -x.
  for (let i = 1; i < bendN; i++) {
    const a = (i / bendN) * Math.PI;
    push(new THREE.Vector3(C.bend * Math.cos(a), y, zc - C.bend * Math.sin(a)), new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)).normalize());
  }
  for (let i = 0; i <= armN; i++) push(new THREE.Vector3(-C.bend, y, zc + C.arm * (i / armN)), new THREE.Vector3(0, 0, 1));
  return out;
}

function buildCharmGeometry(): THREE.BufferGeometry {
  const C = MAGNET_CHARM;
  const line = centreLine();
  const total = line[line.length - 1]?.s ?? 0;
  const R = 8;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const colorAt = (s: number): THREE.Color => {
    const fromEnd = Math.min(s, total - s);
    if (fromEnd < C.tip) return COL.steel;
    const past = fromEnd - C.tip;
    if (past >= C.stripe.at && past < C.stripe.at + C.stripe.len) return COL.white;
    return COL.red;
  };
  for (const { p, s, t } of line) {
    const side = new THREE.Vector3().crossVectors(t, up).normalize();
    const c = colorAt(s);
    for (let j = 0; j < R; j++) {
      const a = (j / R) * Math.PI * 2;
      // A slightly flattened bar (it lies on the leg): 0.8 of the radius across y.
      const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a) * 0.8);
      pos.push(p.x + n.x * C.bar, p.y + n.y * C.bar, p.z + n.z * C.bar);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < line.length - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * R + j;
      const b = i * R + ((j + 1) % R);
      const c = (i + 1) * R + j;
      const d = (i + 1) * R + ((j + 1) % R);
      idx.push(a, c, b, b, c, d);
    }
  }
  // Flat caps on the two pole faces (steel).
  for (const end of [0, line.length - 1]) {
    const e = line[end];
    if (!e) continue;
    const centre = pos.length / 3;
    pos.push(e.p.x, e.p.y, e.p.z);
    col.push(COL.steel.r, COL.steel.g, COL.steel.b);
    for (let j = 0; j < R; j++) {
      const a = end * R + j;
      const b = end * R + ((j + 1) % R);
      if (end === 0) idx.push(centre, b, a);
      else idx.push(centre, a, b);
    }
  }
  // The strap: a twine loop round the forearm (the +z axis) at the bend, the leg passing through it (as the shield cap's).
  const S = C.strap;
  const M = 20;
  const T = 6;
  const base = pos.length / 3;
  for (let j = 0; j <= M; j++) {
    const u = (j / M) * Math.PI * 2;
    const cx = Math.cos(u) * S.r;
    const cy = -0.0047 + Math.sin(u) * S.r;
    for (let i = 0; i <= T; i++) {
      const v = (i / T) * Math.PI * 2;
      const nx = Math.cos(u) * Math.cos(v);
      const ny = Math.sin(u) * Math.cos(v);
      pos.push(cx + nx * S.tube, cy + ny * S.tube, S.at + Math.sin(v) * S.tube);
      col.push(COL.twine.r, COL.twine.g, COL.twine.b);
    }
  }
  for (let j = 0; j < M; j++) {
    for (let i = 0; i < T; i++) {
      const a = base + j * (T + 1) + i;
      const b = base + (j + 1) * (T + 1) + i;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** A new magnet charm mesh (its own geometry clone and material): the arm gear on the right foreleg. */
export function makeMagnetCharm(): Cosmetic {
  cached ??= buildCharmGeometry();
  const geo = cached.clone();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'magnet_charm';
  mesh.castShadow = true;
  const object = new THREE.Group();
  object.name = 'gear:magnet_charm';
  object.add(mesh);
  return {
    object,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
