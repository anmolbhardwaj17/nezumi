import * as THREE from 'three';
import { hashNoise } from '../../prefabs/parts';
import { grainTexture } from '../../../render/detailTex';
import { softenMap } from '../../../render/mapSoften';
import { texAnisotropy } from '../../../render/textureQuality';

/**
 * Damp patches on the den floor (P2-128): soft dark wet stains on the concrete where water seeps in (wall bases, the
 * trench, under the grate drip, round the stove). They replace the delivered grime splats on the floor, which read as
 * dried vomit next to the painted title (a pale tan rim round dark blobs). A patch only darkens the floor and makes it
 * a little glossier: no colour of its own, a soft noisy edge, darker pools inside. One instanced draw call.
 */
export interface DampPatch {
  x: number;
  z: number;
  /** Half extents (m) along the patch's own x and z. */
  rx: number;
  rz: number;
  yaw: number;
}

/** Alpha of the patch at (u, v) in [-1, 1]^2 (1 = full damp), `seed` picks the edge noise. Pure, tested. */
export function dampAlpha(u: number, v: number, seed = 0): number {
  const r = Math.hypot(u, v);
  const a = Math.atan2(v, u);
  // A ragged, wandering edge: three octaves of value noise round the ring.
  const edge = 0.72 + 0.12 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 7 + seed * 1.7) + 0.05 * fbm(u * 3 + seed, v * 3);
  const t = (edge - r) / 0.28;
  if (t <= 0) return 0;
  const body = Math.min(1, t) ** 1.6;
  // Darker pools inside (water sits in low spots of the slab).
  const pool = 0.75 + 0.25 * Math.max(0, fbm(u * 2.2 + 7 + seed, v * 2.2 - 3));
  return Math.max(0, Math.min(1, body * pool));
}

function fbm(x: number, y: number): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < 3; o++) {
    s += amp * smoothNoise(x * f, y * f);
    amp *= 0.5;
    f *= 2.1;
  }
  return s;
}

function smoothNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number): number => hashNoise(xi + i, yi + j, 0, 41);
  return (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sy) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sy;
}

/** A 128 px alpha texture of one patch (the green channel is the alpha map). */
export function dampTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const a = dampAlpha((i / (size - 1)) * 2 - 1, (j / (size - 1)) * 2 - 1, 1.3);
      const o = (j * size + i) * 4;
      const g = Math.round(a * 255);
      data[o] = g;
      data[o + 1] = g;
      data[o + 2] = g;
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.name = 'den_damp_patch';
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** P7-333: damp concrete, a soft sheen (the candles still glint on it), not a glossy film. */
export const DAMP_ROUGHNESS = 0.5;

/** P7-264: grain repeats across one patch (a patch is 0.25 to 0.9 m) and how much of it shows in the alpha. */
export const DAMP_GRAIN = { repeat: 3, strength: 0.6 } as const;

/** Builds the patches as one instanced mesh on the floor (y 1.2 mm, under the decals at 1.5 mm). */
export function buildDampPatches(patches: readonly DampPatch[]): { mesh: THREE.InstancedMesh; dispose(): void } {
  const tex = dampTexture();
  // Wet concrete: darker (multiplied by the alpha blend toward a deep cool grey) and glossier, so the candles glint on it.
  // P2-128 attempt 2: 0.62 opacity and roughness 0.38 barely showed; the floor still read clean.
  // P7-333: roughness 0.3 to DAMP_ROUGHNESS: at 0.3 the stove and candles laid a plastic glare over every patch near them.
  const mat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: DAMP_ROUGHNESS, metalness: 0, transparent: true, opacity: 0.72, alphaMap: tex, depthWrite: false });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  mat.name = 'den_damp';
  // P7-264: the film read as a flat dark fill close up: the shared grain (no texture MB) mottles its alpha, so the wet
  // concrete shows wetter and drier specks inside a patch (`softenMap` alpha; the colour is near black, so only alpha shows).
  const grain = grainTexture().clone();
  grain.name = 'den_damp_grain';
  grain.anisotropy = texAnisotropy();
  grain.repeat.set(DAMP_GRAIN.repeat, DAMP_GRAIN.repeat);
  mat.map = grain;
  softenMap(mat, { mean: 0.5, strength: DAMP_GRAIN.strength, min: 0.45, max: 1.35, mono: true, alpha: true });
  const geo = new THREE.PlaneGeometry(2, 2);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, patches.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  patches.forEach((p, i) => {
    q.setFromAxisAngle(up, p.yaw);
    m.compose(new THREE.Vector3(p.x, 0.0012, p.z), q, new THREE.Vector3(p.rx, 1, p.rz));
    mesh.setMatrixAt(i, m);
  });
  mesh.count = patches.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  mesh.name = `den:damp:x${patches.length}`;
  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
      tex.dispose();
      grain.dispose();
    },
  };
}
