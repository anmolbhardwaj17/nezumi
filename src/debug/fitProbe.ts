import * as THREE from 'three';
import { candidates, labelOf, skipMaterial } from './surfaceQuality';

/**
 * P7-187 fit shoot probes (debug only, its own chunk: loaded by `region('fitCoverage')` and `region('fitSpots')`).
 * The art fit shoot (`harness/verify/scripts/fit_shoot.js`) puts a camera on every texture and decal the art reviewer still
 * has "fit pending" and must prove each one is on screen: `fitCoverage` casts a grid of rays from the camera and returns the
 * share of the view each image id covers (a material's map name is the asset id); `fitSpots` lists where the ids are in the
 * built scene (decal instances by world position, textured meshes by world box) so a pose table can be written and checked.
 */

export interface FitCoverageRow {
  id: string;
  /** Share of the grid's rays whose first hit is this id (0..1). */
  share: number;
  /** Mean distance of those hits from the camera, metres. */
  dist: number;
}

const idOf = (m: THREE.Material | undefined): string | null => {
  const t = (m as THREE.MeshStandardMaterial | undefined)?.map;
  if (!t || !t.name) return null;
  return t.name.replace(/^placeholder:/, '').replace(/:normal$/, '');
};

export function fitCoverage(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, opts: { cols?: number; rows?: number } = {}): { rays: number; rows: FitCoverageRow[] } {
  const cols = opts.cols ?? 40;
  const rows = opts.rows ?? 24;
  camera.updateMatrixWorld(true);
  const cands = candidates(scene);
  const ray = new THREE.Raycaster();
  const lray = new THREE.Ray();
  const hitW = new THREE.Vector3();
  const acc = new Map<string, { n: number; d: number }>();
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      ray.setFromCamera(new THREE.Vector2(((c + 0.5) / cols) * 2 - 1, 1 - ((r + 0.5) / rows) * 2), camera);
      let best: { dist: number; id: string } | null = null;
      for (const cand of cands)
        for (let k = 0; k < cand.mats.length; k++) {
          const sp = cand.spheres[k]!;
          if (!ray.ray.intersectsSphere(sp)) continue;
          lray.copy(ray.ray).applyMatrix4(cand.inv[k]!);
          const hit = cand.bvh.raycastFirst(lray, cand.side);
          if (!hit || !hit.face) continue;
          hitW.copy(hit.point).applyMatrix4(cand.mats[k]!);
          const dist = hitW.distanceTo(ray.ray.origin);
          if (dist < camera.near) continue;
          const mat = Array.isArray(cand.mesh.material) ? cand.mesh.material[hit.face.materialIndex] : cand.mesh.material;
          if (!mat || skipMaterial(mat)) continue;
          if (best && dist >= best.dist) continue;
          best = { dist, id: idOf(mat) ?? `(${mat.name || mat.type})` };
        }
      if (!best) continue;
      const a = acc.get(best.id) ?? { n: 0, d: 0 };
      a.n++;
      a.d += best.dist;
      acc.set(best.id, a);
    }
  const out: FitCoverageRow[] = [...acc].map(([id, a]) => ({ id, share: Math.round((a.n / (cols * rows)) * 1000) / 1000, dist: Math.round((a.d / a.n) * 100) / 100 }));
  out.sort((x, y) => y.share - x.share);
  return { rays: cols * rows, rows: out };
}

export interface FitSpot {
  kind: 'decal' | 'mesh';
  label: string;
  /** Decal instance: its centre and the yaw of its plane; a mesh: its world box. */
  pos?: [number, number, number];
  size?: number;
  min?: [number, number, number];
  max?: [number, number, number];
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

export function fitSpots(scene: THREE.Object3D, ids: readonly string[]): Record<string, FitSpot[]> {
  const want = new Set(ids);
  const out: Record<string, FitSpot[]> = {};
  scene.updateMatrixWorld(true);
  const im = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  scene.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of ms) {
      const id = idOf(m);
      if (!id || !want.has(id)) continue;
      const list = (out[id] ??= []);
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        const inst = mesh as THREE.InstancedMesh;
        for (let i = 0; i < inst.count && list.length < 60; i++) {
          inst.getMatrixAt(i, im);
          im.premultiply(mesh.matrixWorld);
          im.decompose(v, new THREE.Quaternion(), s);
          list.push({ kind: 'decal', label: labelOf(mesh), pos: [r2(v.x), r2(v.y), r2(v.z)], size: r2(s.x) });
        }
      } else if (list.length < 60) {
        const b = new THREE.Box3().setFromObject(mesh);
        list.push({ kind: 'mesh', label: labelOf(mesh), min: [r2(b.min.x), r2(b.min.y), r2(b.min.z)], max: [r2(b.max.x), r2(b.max.y), r2(b.max.z)] });
      }
    }
  });
  return out;
}
