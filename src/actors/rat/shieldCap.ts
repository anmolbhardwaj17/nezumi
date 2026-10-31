import * as THREE from 'three';
import type { Cosmetic } from './ratModel';

/**
 * P5-012 the bottle-cap shield in code (GAME.md "Chapter 4 systems": Bottle-cap shield): a crimped crown cap (red paint, a
 * cream ring, a silver skirt with 21 flutes, a cork liner inside) lashed to the outside of Haru's left forearm with a
 * twine strap. One mesh with vertex colours (one draw call). Built in the arm gear frame (`RatModel.setArmGear`): +y is the
 * painted face, out from the leg; +z runs along the forearm toward the paw. Geometry is built once per session and cloned
 * per wearer, so disposing a wearer's copy never touches the cached one.
 */
export const SHIELD_CAP = {
  /** Radius of the cap's face (m): a 22 mm cap, a buckler on a 0.2 m rat. */
  r: 0.011,
  /** Height of the skirt (m). */
  h: 0.0042,
  /** Flutes round the skirt (a crown cap has 21) and how far they push the skirt in and out (share of the radius). */
  flutes: 21,
  crimp: 0.05,
  /** The strap: a twine loop round the forearm (radius and thickness, m) at the cap's middle, just under it. */
  strap: { r: 0.0047, tube: 0.0008, at: -0.0006 },
} as const;

const COL = {
  red: new THREE.Color('#b0261d'),
  cream: new THREE.Color('#e6d8b8'),
  silver: new THREE.Color('#b8b4a8'),
  edge: new THREE.Color('#8e8a80'),
  liner: new THREE.Color('#5c4a36'),
  twine: new THREE.Color('#7a5e3c'),
} as const;

/** The lathe profile: radius (share of `r`), height (m), colour, how much the flutes push it (0 none, 1 full). */
const PROFILE: ReadonlyArray<readonly [number, number, THREE.Color, number]> = [
  [0, SHIELD_CAP.h, COL.red, 0],
  [0.58, SHIELD_CAP.h, COL.red, 0],
  [0.6, SHIELD_CAP.h, COL.cream, 0],
  [0.72, SHIELD_CAP.h, COL.cream, 0],
  [0.74, SHIELD_CAP.h, COL.red, 0],
  [0.9, SHIELD_CAP.h, COL.red, 0],
  [0.97, SHIELD_CAP.h - 0.0005, COL.silver, 0.15],
  [1.0, SHIELD_CAP.h - 0.0013, COL.silver, 0.35],
  [1.04, SHIELD_CAP.h * 0.45, COL.silver, 0.8],
  [1.08, 0, COL.edge, 1],
  [1.0, 0.0003, COL.edge, 1],
  [0.94, 0.0007, COL.liner, 0.2],
  [0, 0.0007, COL.liner, 0],
];

let cached: THREE.BufferGeometry | null = null;

function buildCapGeometry(): THREE.BufferGeometry {
  const N = SHIELD_CAP.flutes * 4;
  const R = SHIELD_CAP.r;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rows = PROFILE.length;
  for (let j = 0; j <= N; j++) {
    const phi = (j / N) * Math.PI * 2;
    const flute = Math.cos(SHIELD_CAP.flutes * phi);
    for (const [k, y, c, crimp] of PROFILE) {
      const r = k * R * (1 + SHIELD_CAP.crimp * crimp * flute);
      pos.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < rows - 1; i++) {
      const a = j * rows + i;
      const b = (j + 1) * rows + i;
      // Outward faces: the profile runs out over the top, down the skirt and back in under it.
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // The strap: a twine loop round the forearm (the +z axis) just under the cap, the leg passing through it.
  const S = SHIELD_CAP.strap;
  const M = 20;
  const T = 6;
  const base = pos.length / 3;
  for (let j = 0; j <= M; j++) {
    const u = (j / M) * Math.PI * 2;
    // Centre of the loop: the forearm's axis is SHIELD_CAP.strap.r under the cap's open side.
    const cx = Math.cos(u) * S.r;
    const cy = -S.r + Math.sin(u) * S.r;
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

/** A new shield cap for one wearer (`RatModel.setArmGear`). */
export function makeShieldCap(): Cosmetic {
  cached ??= buildCapGeometry();
  const geo = cached.clone();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'shield_cap';
  mesh.castShadow = true;
  const object = new THREE.Group();
  object.name = 'gear:bottlecap_shield';
  object.add(mesh);
  return {
    object,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
