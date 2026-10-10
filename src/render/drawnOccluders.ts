import * as THREE from 'three';

/**
 * Drawn occluders (P2-108): which drawn meshes sit on a line, fast enough to ask every frame. Physics colliders do not
 * cover every drawn thing (the bottle-cap shrine's torii, plate and omamori, a nest rim, a cloth), so the follow camera
 * also asks this index whether the line to the rat is blocked and turns the see-through dither on (occluderDither.ts).
 *
 * Built once per region from the static drawn meshes under the region root (opaque, visible; the rat, sprites, films and
 * skinned or instanced meshes are left out): every triangle in world space, binned into a uniform grid. A segment query
 * walks the grid cells along the segment (3D DDA) and tests only their triangles, a few microseconds where three's
 * Raycaster over the merged batches takes about 3 ms. Things that move after the load are not in it.
 */
export const DRAWN_OCCLUDERS = {
  /** Grid cell edge (m) and the most cells along one axis (a bigger region gets bigger cells). */
  cell: 0.25,
  maxDim: 160,
} as const;

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** True for a mesh material the index keeps (opaque and drawn, as `RegionRuntime.drawnOpaque`). */
function opaqueDrawn(m: THREE.Material | undefined): boolean {
  return !!m && m.visible !== false && !m.transparent && m.opacity >= 0.99 && m.depthWrite !== false;
}

export class DrawnOccluders {
  private constructor(
    /** Triangle corners in world space, 9 floats per triangle. */
    private readonly tris: Float32Array,
    private readonly origin: [number, number, number],
    private readonly size: number,
    private readonly dims: [number, number, number],
    /** Prefix offsets into `cellTris` per cell (length cells + 1). */
    private readonly cellStart: Uint32Array,
    private readonly cellTris: Uint32Array,
  ) {
    this.stamp = new Uint32Array(tris.length / 9);
  }

  /** Last query a triangle was tested in (each triangle once per query). */
  private readonly stamp: Uint32Array;
  private query = 0;

  get triangles(): number {
    return this.tris.length / 9;
  }

  /** Builds the index from the meshes under `root` (world matrices as they are now), skipping the `skip` subtrees. */
  static build(root: THREE.Object3D, skip: Array<THREE.Object3D | null | undefined> = []): DrawnOccluders {
    const skipSet = new Set(skip.filter((o): o is THREE.Object3D => !!o));
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D): void => {
      if (skipSet.has(o) || !o.visible) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh === true && !(o as THREE.SkinnedMesh).isSkinnedMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) {
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (opaqueDrawn(mat) && mesh.geometry.getAttribute('position')) meshes.push(mesh);
      }
      for (const c of o.children) visit(c);
    };
    visit(root);
    let count = 0;
    for (const m of meshes) {
      const g = m.geometry;
      const n = g.index ? g.index.count : g.getAttribute('position').count;
      count += Math.floor(n / 3);
    }
    const tris = new Float32Array(count * 9);
    const v = new THREE.Vector3();
    let t = 0;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const m of meshes) {
      const g = m.geometry;
      const pos = g.getAttribute('position');
      const idx = g.index;
      const n = Math.floor((idx ? idx.count : pos.count) / 3) * 3;
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
        const o = t * 3;
        tris[o] = v.x;
        tris[o + 1] = v.y;
        tris[o + 2] = v.z;
        if (v.x < (lo[0] as number)) lo[0] = v.x;
        if (v.y < (lo[1] as number)) lo[1] = v.y;
        if (v.z < (lo[2] as number)) lo[2] = v.z;
        if (v.x > (hi[0] as number)) hi[0] = v.x;
        if (v.y > (hi[1] as number)) hi[1] = v.y;
        if (v.z > (hi[2] as number)) hi[2] = v.z;
        t++;
      }
    }
    const nTri = t / 3;
    if (nTri === 0) return new DrawnOccluders(new Float32Array(0), [0, 0, 0], 1, [1, 1, 1], new Uint32Array(2), new Uint32Array(0));
    const ext = Math.max((hi[0] as number) - (lo[0] as number), (hi[1] as number) - (lo[1] as number), (hi[2] as number) - (lo[2] as number));
    const size = Math.max(DRAWN_OCCLUDERS.cell, ext / DRAWN_OCCLUDERS.maxDim);
    const origin: [number, number, number] = [(lo[0] as number) - 1e-3, (lo[1] as number) - 1e-3, (lo[2] as number) - 1e-3];
    const dims: [number, number, number] = [0, 1, 2].map((a) => Math.max(1, Math.ceil(((hi[a] as number) + 1e-3 - origin[a]!) / size))) as [number, number, number];
    const cells = dims[0] * dims[1] * dims[2];
    const cellOf = (x: number, a: number): number => Math.min(dims[a]! - 1, Math.max(0, Math.floor((x - origin[a]!) / size)));
    // Two passes (count, then fill): each triangle goes into every cell its bounding box touches.
    const counts = new Uint32Array(cells + 1);
    const span = (k: number, out: number[]): void => {
      const o = k * 9;
      for (let a = 0; a < 3; a++) {
        const p = tris[o + a] as number;
        const q = tris[o + 3 + a] as number;
        const r = tris[o + 6 + a] as number;
        out[a * 2] = cellOf(Math.min(p, q, r), a);
        out[a * 2 + 1] = cellOf(Math.max(p, q, r), a);
      }
    };
    const s = [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < nTri; k++) {
      span(k, s);
      for (let z = s[4]!; z <= s[5]!; z++) for (let y = s[2]!; y <= s[3]!; y++) for (let x = s[0]!; x <= s[1]!; x++) counts[x + dims[0] * (y + dims[1] * z)]!++;
    }
    const cellStart = new Uint32Array(cells + 1);
    for (let c = 0; c < cells; c++) cellStart[c + 1] = cellStart[c]! + counts[c]!;
    const fill = cellStart.slice(0, cells);
    const cellTris = new Uint32Array(cellStart[cells]!);
    for (let k = 0; k < nTri; k++) {
      span(k, s);
      for (let z = s[4]!; z <= s[5]!; z++) for (let y = s[2]!; y <= s[3]!; y++) for (let x = s[0]!; x <= s[1]!; x++) cellTris[fill[x + dims[0] * (y + dims[1] * z)]!++] = k;
    }
    return new DrawnOccluders(tris, origin, size, dims, cellStart, cellTris);
  }

  /**
   * Distance from `a` along the segment to `b` of the first drawn triangle it crosses (either side), or null when none
   * does before `b`.
   */
  segmentHit(a: Vec3Like, b: Vec3Like): number | null {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6 || this.tris.length === 0) return null;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    if (++this.query >= 0xffffffff) {
      this.stamp.fill(0);
      this.query = 1;
    }
    const [nx, ny, nz] = this.dims;
    const S = this.size;
    const o = this.origin;
    // Clip the segment to the grid box.
    let t0 = 0;
    let t1 = len;
    const start = [a.x, a.y, a.z];
    const dir = [ux, uy, uz];
    const ext = [nx * S, ny * S, nz * S];
    for (let k = 0; k < 3; k++) {
      const p = (start[k] as number) - o[k]!;
      const d = dir[k] as number;
      if (Math.abs(d) < 1e-12) {
        if (p < 0 || p > (ext[k] as number)) return null;
        continue;
      }
      let ta = -p / d;
      let tb = ((ext[k] as number) - p) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    const px = a.x + ux * t0 - o[0];
    const py = a.y + uy * t0 - o[1];
    const pz = a.z + uz * t0 - o[2];
    let cx = Math.min(nx - 1, Math.max(0, Math.floor(px / S)));
    let cy = Math.min(ny - 1, Math.max(0, Math.floor(py / S)));
    let cz = Math.min(nz - 1, Math.max(0, Math.floor(pz / S)));
    const stepX = ux > 0 ? 1 : -1;
    const stepY = uy > 0 ? 1 : -1;
    const stepZ = uz > 0 ? 1 : -1;
    const next = (c: number, p: number, u: number): number => (Math.abs(u) < 1e-12 ? Infinity : ((u > 0 ? (c + 1) * S : c * S) - p) / u);
    let tMaxX = t0 + next(cx, px, ux);
    let tMaxY = t0 + next(cy, py, uy);
    let tMaxZ = t0 + next(cz, pz, uz);
    const tDX = Math.abs(ux) < 1e-12 ? Infinity : S / Math.abs(ux);
    const tDY = Math.abs(uy) < 1e-12 ? Infinity : S / Math.abs(uy);
    const tDZ = Math.abs(uz) < 1e-12 ? Infinity : S / Math.abs(uz);
    let best: number | null = null;
    for (let guard = 0; guard < 4096; guard++) {
      const c = cx + nx * (cy + ny * cz);
      for (let i = this.cellStart[c]!; i < this.cellStart[c + 1]!; i++) {
        const k = this.cellTris[i]!;
        if (this.stamp[k] === this.query) continue;
        this.stamp[k] = this.query;
        const h = this.hitTri(k, a.x, a.y, a.z, ux, uy, uz, len);
        if (h !== null && (best === null || h < best)) best = h;
      }
      // A hit inside the cells walked so far is final.
      const tExit = Math.min(tMaxX, tMaxY, tMaxZ);
      if (best !== null && best <= tExit) return best;
      if (tExit > t1) break;
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        cx += stepX;
        tMaxX += tDX;
        if (cx < 0 || cx >= nx) break;
      } else if (tMaxY <= tMaxZ) {
        cy += stepY;
        tMaxY += tDY;
        if (cy < 0 || cy >= ny) break;
      } else {
        cz += stepZ;
        tMaxZ += tDZ;
        if (cz < 0 || cz >= nz) break;
      }
    }
    return best;
  }

  /** Möller-Trumbore, both faces: distance along the unit ray to triangle `k`, or null (not within [0, maxT]). */
  private hitTri(k: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number | null {
    const T = this.tris;
    const o = k * 9;
    const ax = T[o]!;
    const ay = T[o + 1]!;
    const az = T[o + 2]!;
    const e1x = T[o + 3]! - ax;
    const e1y = T[o + 4]! - ay;
    const e1z = T[o + 5]! - az;
    const e2x = T[o + 6]! - ax;
    const e2y = T[o + 7]! - ay;
    const e2z = T[o + 8]! - az;
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return null;
    const inv = 1 / det;
    const sx = ox - ax;
    const sy = oy - ay;
    const sz = oz - az;
    const u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) return null;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const w = (dx * qx + dy * qy + dz * qz) * inv;
    if (w < 0 || u + w > 1) return null;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return t >= 0 && t <= maxT ? t : null;
  }
}
