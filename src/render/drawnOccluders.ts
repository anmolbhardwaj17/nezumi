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
    /** Which mesh each triangle came from (an index into `names`), for debug answers. */
    private readonly owner: Uint16Array = new Uint16Array(tris.length / 9),
    private readonly names: string[] = [],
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
    const owner = new Uint16Array(nTri);
    const names: string[] = [];
    {
      let k = 0;
      for (const [mi, m] of meshes.entries()) {
        const g = m.geometry;
        const n = Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3);
        names.push(`${m.name || m.type}/${m.parent?.name ?? ''}`);
        owner.fill(Math.min(mi, 0xffff), k, k + n);
        k += n;
      }
    }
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
    return new DrawnOccluders(tris, origin, size, dims, cellStart, cellTris, owner, names);
  }

  /**
   * Distance from `a` along the segment to `b` of the first drawn triangle it crosses (either side), or null when none
   * does before `b`.
   */
  segmentHit(a: Vec3Like, b: Vec3Like): number | null {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    // P7-346: not Math.hypot (its arguments make garbage on every call; the camera asks this many times a frame).
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-6 || this.tris.length === 0) return null;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    if (++this.query >= 0xffffffff) {
      this.stamp.fill(0);
      this.query = 1;
    }
    // P7-346: no arrays or closures per call (the camera asks this many times a frame).
    const nx = this.dims[0]!;
    const ny = this.dims[1]!;
    const nz = this.dims[2]!;
    const S = this.size;
    const o = this.origin;
    // Clip the segment to the grid box.
    clipT[0] = 0;
    clipT[1] = len;
    if (!clipAxis(a.x - o[0]!, ux, nx * S) || !clipAxis(a.y - o[1]!, uy, ny * S) || !clipAxis(a.z - o[2]!, uz, nz * S)) return null;
    const t0 = clipT[0]!;
    const t1 = clipT[1]!;
    const px = a.x + ux * t0 - o[0];
    const py = a.y + uy * t0 - o[1];
    const pz = a.z + uz * t0 - o[2];
    let cx = Math.min(nx - 1, Math.max(0, Math.floor(px / S)));
    let cy = Math.min(ny - 1, Math.max(0, Math.floor(py / S)));
    let cz = Math.min(nz - 1, Math.max(0, Math.floor(pz / S)));
    const stepX = ux > 0 ? 1 : -1;
    const stepY = uy > 0 ? 1 : -1;
    const stepZ = uz > 0 ? 1 : -1;
    let tMaxX = t0 + nextCell(cx, px, ux, S);
    let tMaxY = t0 + nextCell(cy, py, uy, S);
    let tMaxZ = t0 + nextCell(cz, pz, uz, S);
    const tDX = Math.abs(ux) < 1e-12 ? Infinity : S / Math.abs(ux);
    const tDY = Math.abs(uy) < 1e-12 ? Infinity : S / Math.abs(uy);
    const tDZ = Math.abs(uz) < 1e-12 ? Infinity : S / Math.abs(uz);
    let best = Infinity;
    for (let guard = 0; guard < 4096; guard++) {
      const c = cx + nx * (cy + ny * cz);
      for (let i = this.cellStart[c]!; i < this.cellStart[c + 1]!; i++) {
        const k = this.cellTris[i]!;
        if (this.stamp[k] === this.query) continue;
        this.stamp[k] = this.query;
        // P7-442: the hit distance comes back in `hitT` (a returned double, or a number or null, made garbage per hit).
        if (this.hitTri(k, a.x, a.y, a.z, ux, uy, uz, len) && this.hitT < best) best = this.hitT;
      }
      // A hit inside the cells walked so far is final.
      const tExit = Math.min(tMaxX, tMaxY, tMaxZ);
      if (best <= tExit) return best;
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
    return best === Infinity ? null : best;
  }

  /**
   * P2-157: true when a drawn triangle comes within `r` of `p` (the camera's near plane would cut it: the view shows the
   * inside of the thing). Tests only the triangles of the cells the sphere's box touches.
   */
  sphereTouches(p: Vec3Like, r: number): boolean {
    return this.touchedBy(p, r) !== null;
  }

  /** The name of a drawn mesh with a triangle within `r` of `p` (mesh name / parent name), or null (debug, `cameraInfo`). */
  touchedBy(p: Vec3Like, r: number): string | null {
    if (this.tris.length === 0) return null;
    if (++this.query >= 0xffffffff) {
      this.stamp.fill(0);
      this.query = 1;
    }
    // P7-442: no closures or destructured arrays per call (the camera asks this every frame).
    const nx = this.dims[0]!;
    const ny = this.dims[1]!;
    const nz = this.dims[2]!;
    const S = this.size;
    const o = this.origin;
    const x0 = Math.max(0, Math.floor((p.x - r - o[0]!) / S));
    const x1 = Math.min(nx - 1, Math.floor((p.x + r - o[0]!) / S));
    const y0 = Math.max(0, Math.floor((p.y - r - o[1]!) / S));
    const y1 = Math.min(ny - 1, Math.floor((p.y + r - o[1]!) / S));
    const z0 = Math.max(0, Math.floor((p.z - r - o[2]!) / S));
    const z1 = Math.min(nz - 1, Math.floor((p.z + r - o[2]!) / S));
    const r2 = r * r;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const c = cx + nx * (cy + ny * cz);
          for (let i = this.cellStart[c]!; i < this.cellStart[c + 1]!; i++) {
            const k = this.cellTris[i]!;
            if (this.stamp[k] === this.query) continue;
            this.stamp[k] = this.query;
            if (this.triNear(k, p.x, p.y, p.z, r2)) return this.names[this.owner[k]!] ?? '?';
          }
        }
      }
    }
    return null;
  }

  /** True when triangle `k` comes within sqrt(`r2`) of (px, py, pz) (Ericson, closest point on a triangle; P7-442: a boolean, no double returned per triangle). */
  private triNear(k: number, px: number, py: number, pz: number, r2: number): boolean {
    const T = this.tris;
    const o = k * 9;
    const ax = T[o]!, ay = T[o + 1]!, az = T[o + 2]!;
    const bx = T[o + 3]!, by = T[o + 4]!, bz = T[o + 5]!;
    const cx = T[o + 6]!, cy = T[o + 7]!, cz = T[o + 8]!;
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz;
    const d2a = acx * apx + acy * apy + acz * apz;
    if (d1 <= 0 && d2a <= 0) return dist2(px, py, pz, ax, ay, az) <= r2;
    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz;
    const d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) return dist2(px, py, pz, bx, by, bz) <= r2;
    const vc = d1 * d4 - d3 * d2a;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3);
      return dist2(px, py, pz, ax + abx * v, ay + aby * v, az + abz * v) <= r2;
    }
    const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
    const d5 = abx * cpx + aby * cpy + abz * cpz;
    const d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return dist2(px, py, pz, cx, cy, cz) <= r2;
    const vb = d5 * d2a - d1 * d6;
    if (vb <= 0 && d2a >= 0 && d6 <= 0) {
      const w = d2a / (d2a - d6);
      return dist2(px, py, pz, ax + acx * w, ay + acy * w, az + acz * w) <= r2;
    }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      return dist2(px, py, pz, bx + (cx - bx) * w, by + (cy - by) * w, bz + (cz - bz) * w) <= r2;
    }
    const den = 1 / (va + vb + vc);
    const v = vb * den;
    const w = vc * den;
    return dist2(px, py, pz, ax + abx * v + acx * w, ay + aby * v + acy * w, az + abz * v + acz * w) <= r2;
  }

  /** Möller-Trumbore, both faces: distance along the unit ray to triangle `k`, or null (not within [0, maxT]). */
  /** The distance of the last `hitTri` hit. */
  private hitT = 0;

  /** P7-442: true when the segment crosses triangle `k` within `maxT` (the distance in `hitT`). */
  private hitTri(k: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): boolean {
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
    if (Math.abs(det) < 1e-12) return false;
    const inv = 1 / det;
    const sx = ox - ax;
    const sy = oy - ay;
    const sz = oz - az;
    const u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) return false;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const w = (dx * qx + dy * qy + dz * qz) * inv;
    if (w < 0 || u + w > 1) return false;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t < 0 || t > maxT) return false;
    this.hitT = t;
    return true;
  }
}

/** The segment's clipped span [t0, t1] (a typed array: a module `let` holding a double allocates on every write). */
/** Squared distance between two points (P7-442: a module function, not a closure made per triangle test). */
function dist2(px: number, py: number, pz: number, qx: number, qy: number, qz: number): number {
  const dx = px - qx;
  const dy = py - qy;
  const dz = pz - qz;
  return dx * dx + dy * dy + dz * dz;
}

const clipT = new Float64Array(2);
/** One axis of the segment against the grid box [0, ext] (p relative to the grid origin): narrows clipT; false when it misses. */
function clipAxis(p: number, d: number, ext: number): boolean {
  if (Math.abs(d) < 1e-12) return p >= 0 && p <= ext;
  const ta = -p / d;
  const tb = (ext - p) / d;
  clipT[0] = Math.max(clipT[0]!, ta < tb ? ta : tb);
  clipT[1] = Math.min(clipT[1]!, ta < tb ? tb : ta);
  return clipT[0]! <= clipT[1]!;
}

/** Distance along the ray to the next cell boundary on one axis (DDA). */
function nextCell(c: number, p: number, u: number, S: number): number {
  return Math.abs(u) < 1e-12 ? Infinity : ((u > 0 ? (c + 1) * S : c * S) - p) / u;
}
