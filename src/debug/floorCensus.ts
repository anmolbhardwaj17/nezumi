import * as THREE from 'three';
import { candidates, labelOf, skipMaterial, type Candidate } from './surfaceQuality';
import { roughUniforms } from '../render/roughness';
import { envSpecWeight } from './floorSheen';

/**
 * P7-333 floor census (debug only, its own chunk: loaded by `region('floorCensus')`). Casts a grid of screen rays from the
 * current camera, keeps the hits on floors (world normal up), and lists each floor material's gloss setup: roughness (the
 * packed field's reference and the wet patch values), metalness, the environment map and its intensity, the wet spec, and
 * how much environment specular it returns at the mean view angle (`envSpecWeight`, three's DFG approximation times the
 * intensity). At rat eye the floor is seen at a grazing angle, where Fresnel lifts any env reflection: that number is the
 * one that tells a damp floor from a plastic one.
 */

export interface FloorCensusRow {
  material: string;
  meshes: string[];
  /** Share of the floor rays that hit it (0..1). */
  share: number;
  color: string;
  map: string | null;
  roughness: number;
  metalness: number;
  envMap: boolean;
  envMapIntensity: number;
  /** Packed roughness uniforms (null: the material's roughness is uniform). */
  packed: { ref: number; wet: number; mirror: number; dull: number } | null;
  wet: { dry: number; wet: number; envBoost: number; darken: number; cover: number | null } | null;
  /** Mean cos(view angle) over its hits (0 = grazing, 1 = straight down). */
  meanCosV: number;
  /** Mean roughness the shader uses on dry patches and on mirror patches (wet surfaces). */
  roughDry: number;
  roughMirror: number;
  /** Environment specular weight at meanCosV on the dry and mirror roughness, times envMapIntensity. */
  sheenDry: number;
  sheenMirror: number;
}

export interface FloorCensusResult {
  rays: number;
  floorRays: number;
  rows: FloorCensusRow[];
}

export function floorCensus(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, opts: { cols?: number; rows?: number; minUp?: number } = {}): FloorCensusResult {
  const cols = opts.cols ?? 48;
  const rows = opts.rows ?? 27;
  const minUp = opts.minUp ?? 0.8;
  camera.updateMatrixWorld(true);
  const cands = candidates(scene);
  const ray = new THREE.Raycaster();
  const lray = new THREE.Ray();
  const nm = new THREE.Matrix3();
  const fn = new THREE.Vector3();
  const hitW = new THREE.Vector3();
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  type Acc = { mat: THREE.MeshStandardMaterial; meshes: Set<string>; n: number; cos: number };
  const acc = new Map<THREE.Material, Acc>();
  let floorRays = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      ray.setFromCamera(new THREE.Vector2(((c + 0.5) / cols) * 2 - 1, 1 - ((r + 0.5) / rows) * 2), camera);
      let best: { cand: Candidate; k: number; dist: number; face: THREE.Face; mat: THREE.Material } | null = null;
      for (const cand of cands)
        for (let k = 0; k < cand.mats.length; k++) {
          const sp = cand.spheres[k]!;
          if (!ray.ray.intersectsSphere(sp)) continue;
          if (best && ray.ray.origin.distanceTo(sp.center) - sp.radius > best.dist) continue;
          lray.copy(ray.ray).applyMatrix4(cand.inv[k]!);
          const hit = cand.bvh.raycastFirst(lray, cand.side);
          if (!hit || !hit.face) continue;
          hitW.copy(hit.point).applyMatrix4(cand.mats[k]!);
          const dist = hitW.distanceTo(ray.ray.origin);
          if (dist < camera.near) continue;
          const mat = Array.isArray(cand.mesh.material) ? cand.mesh.material[hit.face.materialIndex] : cand.mesh.material;
          if (!mat || skipMaterial(mat)) continue;
          if (!best || dist < best.dist) best = { cand, k, dist, face: hit.face, mat };
        }
      if (!best) continue;
      nm.getNormalMatrix(best.cand.mats[best.k]!);
      fn.copy(best.face.normal).applyMatrix3(nm).normalize();
      if (fn.y < minUp) continue;
      const m = best.mat as THREE.MeshStandardMaterial;
      if (!m.isMeshStandardMaterial) continue;
      floorRays++;
      const point = ray.ray.at(best.dist, new THREE.Vector3());
      const cos = Math.max(0, fn.dot(camPos.clone().sub(point).normalize()));
      const a = acc.get(m) ?? { mat: m, meshes: new Set<string>(), n: 0, cos: 0 };
      a.n++;
      a.cos += cos;
      if (a.meshes.size < 4) a.meshes.add(labelOf(best.cand.mesh));
      acc.set(m, a);
    }
  const out: FloorCensusRow[] = [];
  for (const a of acc.values()) {
    const m = a.mat;
    const pu = roughUniforms(m);
    const w = m.userData['wet'] as { spec: { dryRoughness: number; wetRoughness: number; envBoost: number; darken: number; cover?: number } } | undefined;
    const meanCos = a.cos / a.n;
    const wet = pu ? pu.roughWet.value : 0;
    const dryEff = pu && wet > 0 ? lerp(m.roughness, Math.min(m.roughness, pu.roughDull.value), wet) : m.roughness;
    const mirror = pu && wet > 0 ? lerp(dryEff, Math.min(dryEff, pu.roughMirror.value), wet) : dryEff;
    const ei = m.envMap ? m.envMapIntensity : 0;
    out.push({
      material: m.name || m.type,
      meshes: [...a.meshes],
      share: Math.round((a.n / Math.max(1, floorRays)) * 1000) / 1000,
      color: `#${m.color.getHexString()}`,
      map: m.map?.name ?? null,
      roughness: r3(m.roughness),
      metalness: r3(m.metalness),
      envMap: !!m.envMap,
      envMapIntensity: r3(m.envMapIntensity),
      packed: pu ? { ref: r3(pu.roughRef.value), wet: r3(pu.roughWet.value), mirror: r3(pu.roughMirror.value), dull: r3(pu.roughDull.value) } : null,
      wet: w ? { dry: r3(w.spec.dryRoughness), wet: r3(w.spec.wetRoughness), envBoost: r3(w.spec.envBoost), darken: r3(w.spec.darken), cover: w.spec.cover ?? null } : null,
      meanCosV: r3(meanCos),
      roughDry: r3(dryEff),
      roughMirror: r3(mirror),
      sheenDry: r3(envSpecWeight(meanCos, dryEff, m.metalness) * ei),
      sheenMirror: r3(envSpecWeight(meanCos, mirror, m.metalness) * ei),
    });
  }
  out.sort((x, y) => y.share - x.share);
  return { rays: cols * rows, floorRays, rows: out };
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
