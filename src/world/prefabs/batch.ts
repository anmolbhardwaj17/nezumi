import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ColliderDesc } from '../../physics/colliders';
import type { PropKit } from './propKit';
import { placementColliders, placementMatrix, type Placement } from './placement';
import { castsShadow, type PropMatId } from './propMats';
import { canVariantAt, shiftCanLabels } from './labelAtlas';

export interface BatchOptions {
  /** Square cell size (m) for culling: chunks never merge across cells, so far props still cull. Default 10. */
  cell?: number;
  /** A prefab with at least this many placements in one cell is instanced instead of merged. Default 4. */
  instanceMin?: number;
  /** Tag for the colliders of this batch (so a gate or crate set can be removed together). */
  tag?: string;
  /** World [x, z] where cell (0, 0) starts (default [0, 0]). A region that straddles the origin sets its min corner so one cell covers it. */
  origin?: [number, number];
}

export interface BatchStats {
  placements: number;
  /** Draw calls the batch costs per pass (shadow passes repeat the casters). */
  meshes: number;
  instancedMeshes: number;
  mergedMeshes: number;
  /** Draw calls if every part were its own mesh, which is what naive placement costs. */
  naiveMeshes: number;
  triangles: number;
  /** Triangles one shadow pass draws (casting instances and the casting members of merged meshes, P7-323). */
  shadowTriangles: number;
  colliders: number;
}

export interface BatchResult {
  group: THREE.Group;
  colliders: ColliderDesc[];
  stats: BatchStats;
  /** Frees the merged geometry this batch made (the prefab geometry belongs to the kit). */
  dispose(): void;
}

const cellKey = (x: number, z: number, cell: number, o: readonly [number, number]): string => `${Math.floor((x - o[0]) / cell)},${Math.floor((z - o[1]) / cell)}`;

function tintColors(geo: THREE.BufferGeometry, tint: THREE.Color): void {
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * tint.r, col.getY(i) * tint.g, col.getZ(i) * tint.b);
}

/**
 * P7-323: the index a merged mesh's shadow pass draws, without its `never` members (explicit `shadow: false` props), in
 * the merged geometry's vertex numbering (the parts in `geos` order, as `mergeGeometries` lays them). Null when every
 * member casts. A cut index instead of a split mesh: no extra draw, and the merged geometry (which the bake layout hash
 * reads) stays the same.
 */
export function shadowIndexOf(geos: readonly THREE.BufferGeometry[], never: readonly boolean[]): THREE.BufferAttribute | null {
  if (!never.some(Boolean)) return null;
  const out: number[] = [];
  let base = 0;
  geos.forEach((g, i) => {
    const n = g.getAttribute('position').count;
    if (!never[i]) {
      if (g.index) for (let k = 0; k < g.index.count; k++) out.push(g.index.getX(k) + base);
      else for (let k = 0; k < n; k++) out.push(k + base);
    }
    base += n;
  });
  return new THREE.BufferAttribute(base > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1);
}

/**
 * Draws `idx` in place of the mesh's own index (or none) in every shadow pass only. The main pass, the bake and the hash
 * see the full geometry. A mesh whose `idx` is empty still casts nothing.
 */
function useShadowIndex(mesh: THREE.Mesh, idx: THREE.BufferAttribute): void {
  if (idx.count === 0) {
    mesh.castShadow = false;
    return;
  }
  let own: THREE.BufferAttribute | null = null;
  mesh.userData['shadowIndex'] = idx;
  mesh.onBeforeShadow = (_r, _o, _c, _s, geo) => {
    own = geo.index;
    geo.index = idx;
  };
  mesh.onAfterShadow = (_r, _o, _c, _s, geo) => {
    geo.index = own;
  };
}

/**
 * Turns a list of placements into as few draw calls as possible. Repeated props (caps, cans, bricks) become one
 * InstancedMesh per prefab surface, per-instance tint through instance colour; everything else is merged into one
 * static mesh per (surface, cell), casting shadows when any member does. A region calls `place` for every prop, `build` once, and adds `group`.
 */
export class PropBatch {
  private readonly items: Placement[] = [];
  private readonly cell: number;
  private readonly instanceMin: number;
  private readonly tag: string | undefined;
  private readonly origin: [number, number];

  constructor(private readonly kit: PropKit, opts: BatchOptions = {}) {
    this.cell = opts.cell ?? 10;
    this.instanceMin = opts.instanceMin ?? 4;
    this.tag = opts.tag;
    this.origin = opts.origin ?? [0, 0];
  }

  place(p: Placement): this {
    this.kit.def(p.id); // fail early on a typo
    this.items.push(p);
    return this;
  }

  placeAll(list: readonly Placement[]): this {
    for (const p of list) this.place(p);
    return this;
  }

  get count(): number {
    return this.items.length;
  }

  /**
   * P7-098: builds every placed prefab's parts ahead (the kit caches them), ending a frame's share with `slice` after
   * about `budgetMs`, so a region built in the background does not make all its props in one frame. No `slice`: nothing
   * (`build` makes them as it goes).
   */
  async prebuild(slice: (() => Promise<void>) | undefined, budgetMs = 8): Promise<void> {
    if (!slice) return;
    let t = performance.now();
    for (const id of new Set(this.items.map((p) => p.id))) {
      const t1 = performance.now();
      await this.kit.prefabSliced(id, slice);
      // A prefab that gave the frame back between its parts and its merge starts the frame's share again.
      if (performance.now() - t1 > budgetMs) t = performance.now();
      if (performance.now() - t > budgetMs) {
        await slice();
        t = performance.now();
      }
    }
    await slice();
  }

  build(): BatchResult {
    const it = this.steps();
    for (let r = it.next(); ; r = it.next()) if (r.done) return r.value;
  }

  /**
   * P7-270: `build` spread over frames in a background build (a cutscene's look ahead): the same result, with `slice`
   * awaited whenever about `budgetMs` of merging has run. No `slice`: `build` at once.
   */
  async buildSliced(slice: (() => Promise<void>) | undefined, budgetMs = 8): Promise<BatchResult> {
    if (!slice) return this.build();
    const it = this.steps();
    let t = performance.now();
    for (let r = it.next(); ; r = it.next()) {
      if (r.done) return r.value;
      if (performance.now() - t > budgetMs) {
        await slice();
        t = performance.now();
      }
    }
  }

  /** The build, yielding after each prefab group and each merged mesh (a point where a background build may give the frame back). */
  private *steps(): Generator<void, BatchResult, void> {
    const group = new THREE.Group();
    group.name = 'props';
    const geos: THREE.BufferGeometry[] = [];
    const stats: BatchStats = { placements: this.items.length, meshes: 0, instancedMeshes: 0, mergedMeshes: 0, naiveMeshes: 0, triangles: 0, shadowTriangles: 0, colliders: 0 };

    // Group by (prefab, cell) to choose instancing, the rest by (surface, cell, shadow) for merging.
    const byPrefabCell = new Map<string, Placement[]>();
    for (const p of this.items) {
      const k = `${p.id}|${cellKey(p.pos[0], p.pos[2], this.cell, this.origin)}`;
      const list = byPrefabCell.get(k) ?? [];
      list.push(p);
      byPrefabCell.set(k, list);
    }
    const merged = new Map<string, { mat: PropMatId; cast: boolean; geos: THREE.BufferGeometry[]; never: boolean[] }>();
    const m = new THREE.Matrix4();
    const tint = new THREE.Color();

    for (const [key, list] of byPrefabCell) {
      const first = list[0];
      if (!first) continue;
      const built = this.kit.prefab(first.id);
      const cast = built.def.shadow ?? built.def.size[1] >= 0.1;
      // P7-323: an explicit `shadow: false` stays out of a merged mesh's shadow pass even when the mesh casts.
      const never = built.def.shadow === false;
      stats.naiveMeshes += list.length * built.geos.size;
      stats.triangles += list.length * built.triangles;
      if (list.length >= this.instanceMin) {
        for (const [mat, geo] of built.geos) {
          yield; // P7-442: one instanced surface at a time (a can's prints, a first material)
          // P7-257: a can's print carries each instance's design (`PropKit.instanced`), same draw count.
          const draw = this.kit.instanced(first.id, mat, geo, list.map((p) => p.pos));
          if (draw.owned) geos.push(draw.geo);
          const mesh = new THREE.InstancedMesh(draw.geo, draw.material, list.length);
          list.forEach((p, i) => {
            mesh.setMatrixAt(i, placementMatrix(p, m));
            mesh.setColorAt(i, tint.set(this.kit.tintOf(p.id, p.tint, mat) ?? 0xffffff));
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.castShadow = cast && castsShadow(mat);
          if (mesh.castShadow) stats.shadowTriangles += Math.floor((draw.geo.index?.count ?? draw.geo.getAttribute('position').count) / 3) * list.length;
          mesh.receiveShadow = true;
          mesh.name = `${first.id}:${mat}:x${list.length}`;
          // P2B-006: props get no per vertex bake (the file would be over its size limit, and the screen space AO shades them);
          // they shade the baked walls and floor around them.
          mesh.userData['bake'] = 'occluder';
          group.add(mesh);
          stats.instancedMeshes++;
        }
      } else {
        const cellId = key.slice(key.indexOf('|') + 1);
        let n = 0;
        for (const p of list) {
          // P7-448: a long cell of loose props clones a few at a time (a background build gives the frame back between).
          if (n++ > 0 && n % 4 === 1) yield;
          placementMatrix(p, m);
          for (const [mat, geo] of built.geos) {
            const g = geo.clone();
            g.applyMatrix4(m);
            const pt = this.kit.tintOf(p.id, p.tint, mat);
            if (pt !== undefined) tintColors(g, tint.set(pt));
            if (mat === 'label' && built.def.labelVariety) shiftCanLabels(g, canVariantAt(p.pos[0], p.pos[2]));
            const mk = `${mat}|${cellId}`;
            const slot = merged.get(mk) ?? { mat, cast: false, geos: [], never: [] };
            // One mesh per surface and cell: it casts if any prop in it does (default small props then ground themselves
            // too); `shadow: false` members are cut from its shadow pass (`shadowIndexOf`).
            slot.cast = slot.cast || cast;
            slot.geos.push(g);
            slot.never.push(never);
            merged.set(mk, slot);
          }
        }
      }
      yield;
    }
    for (const [mk, slot] of merged) {
      const shadowIdx = slot.cast && castsShadow(slot.mat) ? shadowIndexOf(slot.geos, slot.never) : null;
      const g = slot.geos.length === 1 ? (slot.geos[0] as THREE.BufferGeometry) : mergeGeometries(slot.geos, false);
      if (!g) throw new Error(`prop merge failed for ${mk}`);
      if (slot.geos.length > 1) slot.geos.forEach((x) => x.dispose());
      geos.push(g);
      // P7-442: a surface's first material (a procedural texture, a label atlas) after the merge, not in the same stretch.
      yield;
      const mesh = new THREE.Mesh(g, this.kit.material(slot.mat));
      mesh.castShadow = slot.cast && castsShadow(slot.mat);
      if (shadowIdx) useShadowIndex(mesh, shadowIdx);
      if (mesh.castShadow) stats.shadowTriangles += Math.floor(((shadowIdx ?? g.index)?.count ?? g.getAttribute('position').count) / 3);
      mesh.receiveShadow = true;
      mesh.name = `merged:${mk}`;
      mesh.userData['bake'] = 'occluder';
      group.add(mesh);
      stats.mergedMeshes++;
      yield;
    }
    stats.meshes = stats.instancedMeshes + stats.mergedMeshes;

    const colliders: ColliderDesc[] = [];
    for (const p of this.items) colliders.push(...placementColliders(p, this.tag ? { tag: this.tag } : {}, (id) => this.kit.def(id)));
    stats.colliders = colliders.length;

    return { group, colliders, stats, dispose: () => geos.forEach((g) => g.dispose()) };
  }
}
