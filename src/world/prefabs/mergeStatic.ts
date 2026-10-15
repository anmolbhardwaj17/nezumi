import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merge static meshes by material (P2-119). A region's hand built pieces (walls, ribs, pipe rings, bolts, straps, cords,
 * grate bars) are one draw call each; this bakes every listed mesh's transform relative to `into` and merges the ones that
 * share a material, shadow flags, render order and vertex layout into one mesh per group, removing the originals.
 * The look is unchanged: same geometry, same material, same shadow flags. What changes: a merged mesh is culled as a
 * whole (its triangles are drawn even when only one piece is in view), and its sort point for transparency is the group's
 * centre. Meshes that move, blink or get swapped later must not be listed.
 *
 * Original geometries are disposed (double dispose is harmless). The merged geometries are returned for the caller's
 * dispose list. A group of one is left as it is.
 */
export interface MergeStaticResult {
  /** Meshes added under `into`. */
  meshes: THREE.Mesh[];
  /** Their geometries (the caller disposes them with the region). */
  geos: THREE.BufferGeometry[];
  /** How many listed meshes were merged away (draw calls saved = removed - meshes.length). */
  removed: number;
}

function layoutKey(g: THREE.BufferGeometry): string {
  return Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const a = g.getAttribute(k);
      return `${k}${a.itemSize}${a.normalized ? 'n' : ''}`;
    })
    .join(',');
}

function mergeable(m: THREE.Mesh): boolean {
  if (!m.isMesh || Array.isArray(m.material)) return false;
  if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return false;
  if (Object.keys(m.geometry.morphAttributes).length > 0) return false;
  // A mesh with its own onBeforeRender (a Reflector) is not plain geometry.
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeRender')) return false;
  return m.visible;
}

/** Group key for one mesh: material, shadow flags, render order, culling and vertex layout. */
export function mergeKey(m: THREE.Mesh): string {
  const mat = m.material as THREE.Material;
  return `${mat.uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${m.renderOrder}|${m.frustumCulled ? 1 : 0}|${layoutKey(m.geometry)}`;
}

export function mergeStaticMeshes(into: THREE.Object3D, meshes: readonly THREE.Mesh[], name = 'static'): MergeStaticResult {
  into.updateMatrixWorld(true);
  const toInto = new THREE.Matrix4().copy(into.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();
  for (const m of meshes) {
    if (!mergeable(m)) continue;
    const k = mergeKey(m);
    const list = groups.get(k);
    if (list) list.push(m);
    else groups.set(k, [m]);
  }
  const out: MergeStaticResult = { meshes: [], geos: [], removed: 0 };
  const rel = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) {
      // P2B-006: a listed mesh never moves, merged or not: it gets the region's baked light (`src/render/bake.ts`).
      for (const m of list) m.userData['bake'] = 'target';
      continue;
    }
    const parts: THREE.BufferGeometry[] = [];
    for (const m of list) {
      rel.multiplyMatrices(toInto, m.matrixWorld);
      const g = m.geometry.clone();
      g.applyMatrix4(rel);
      if (!g.index) {
        const n = g.getAttribute('position').count;
        const idx = new Array<number>(n);
        for (let i = 0; i < n; i++) idx[i] = i;
        g.setIndex(idx);
      }
      g.clearGroups();
      parts.push(g);
    }
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!merged) continue;
    const first = list[0] as THREE.Mesh;
    const mm = new THREE.Mesh(merged, first.material);
    mm.name = `${name}:${(first.material as THREE.Material).name || (first.material as THREE.Material).type}:x${list.length}`;
    mm.castShadow = first.castShadow;
    mm.receiveShadow = first.receiveShadow;
    mm.renderOrder = first.renderOrder;
    mm.frustumCulled = first.frustumCulled;
    mm.matrixAutoUpdate = false;
    mm.updateMatrix();
    mm.userData['bake'] = 'target';
    into.add(mm);
    for (const m of list) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    out.meshes.push(mm);
    out.geos.push(merged);
    out.removed += list.length;
  }
  return out;
}
