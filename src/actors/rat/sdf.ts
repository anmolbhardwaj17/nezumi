/**
 * Signed distance fields and a surface nets mesher, pure math (no three.js) so it is unit tested in Node. The rat body
 * is built as a smooth union of ellipsoids and round cones, then meshed once per variant: the joints blend like clay
 * and the shading normals come from the field gradient, so nothing looks faceted.
 */

export type V3 = readonly [number, number, number];

/** A distance function: negative inside, positive outside, roughly in meters. */
export type Sdf = (x: number, y: number, z: number) => number;

/** Ellipsoid at `c` with radii `r` (an approximation that is exact on the surface and good near it). */
export function ellipsoid(c: V3, r: V3): Sdf {
  const ix = 1 / r[0];
  const iy = 1 / r[1];
  const iz = 1 / r[2];
  const rmin = Math.min(r[0], r[1], r[2]);
  return (x, y, z) => {
    const px = x - c[0];
    const py = y - c[1];
    const pz = z - c[2];
    const qx = px * ix;
    const qy = py * iy;
    const qz = pz * iz;
    const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    const k1 = Math.sqrt(qx * qx * ix * ix + qy * qy * iy * iy + qz * qz * iz * iz);
    if (k1 < 1e-12) return -rmin;
    return (k0 * (k0 - 1)) / k1;
  };
}

/** Round cone: a capsule from `a` (radius `ra`) to `b` (radius `rb`) that tapers smoothly. */
export function roundCone(a: V3, b: V3, ra: number, rb: number): Sdf {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x, y, z) => {
    const pax = x - a[0];
    const pay = y - a[1];
    const paz = z - a[2];
    const yy = pax * bx + pay * by + paz * bz;
    const zz = yy - l2;
    const ux = pax * l2 - bx * yy;
    const uy = pay * l2 - by * yy;
    const uz = paz * l2 - bz * yy;
    const x2 = ux * ux + uy * uy + uz * uz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}

/** Polynomial smooth minimum: a union whose seam is rounded over about `k` meters. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Polynomial smooth maximum (a smooth intersection or subtraction). */
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

export interface MeshArrays {
  /** xyz, one vertex per surface cell. */
  positions: Float32Array;
  /** Unit normals from the field gradient. */
  normals: Float32Array;
  indices: Uint32Array;
}

export interface PolygonizeOpts {
  min: V3;
  max: V3;
  /** Cell size (m). */
  cell: number;
  /** Share of the field distance that is trusted when leaping along a sample line (0.55 default). */
  safe?: number;
}

/**
 * Surface nets on a regular grid. Each line of samples leaps over stretches the distance proves are empty or solid, so
 * the cost follows the surface area, not the volume. Vertices are projected onto the surface
 * and their normals come from the field gradient (tetrahedron samples).
 */
export function polygonize(f: Sdf, o: PolygonizeOpts): MeshArrays {
  const h = o.cell;
  const nx = Math.ceil((o.max[0] - o.min[0]) / h);
  const ny = Math.ceil((o.max[1] - o.min[1]) / h);
  const nz = Math.ceil((o.max[2] - o.min[2]) / h);
  const sx = nx + 1;
  const sy = ny + 1;
  const sz = nz + 1;
  const val = new Float32Array(sx * sy * sz);
  const gi = (i: number, j: number, k: number): number => (k * sy + j) * sx + i;
  const px = (i: number): number => o.min[0] + i * h;
  const py = (j: number): number => o.min[1] + j * h;
  const pz = (k: number): number => o.min[2] + k * h;

  // Sample along z lines and leap over stretches that the distance proves are empty or solid (sphere tracing on a grid).
  const SAFE = o.safe ?? 0.55;
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      let k = 0;
      while (k < sz) {
        const d = f(px(i), py(j), pz(k));
        val[gi(i, j, k)] = d;
        const skip = Math.floor((Math.abs(d) * SAFE) / h);
        if (skip > 1) {
          const fill = d > 0 ? 1 : -1;
          const end = Math.min(sz - 1, k + skip - 1);
          for (let q = k + 1; q <= end; q++) val[gi(i, j, q)] = fill;
          k = end + 1;
        } else k++;
      }
    }
  }

  // One vertex per cell that the surface crosses.
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corner = (i: number, j: number, k: number): number => val[gi(i, j, k)] as number;
  const EDGES: Array<[number, number]> = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const cv = new Float64Array(8);
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = corner(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
          cv[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let ax = 0;
        let ay = 0;
        let az = 0;
        let n = 0;
        for (const [a, b] of EDGES) {
          const va = cv[a] as number;
          const vb = cv[b] as number;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          ax += (a & 1) + t * ((b & 1) - (a & 1));
          ay += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          az += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
          n++;
        }
        cellVert[(k * ny + j) * nx + i] = pos.length / 3;
        pos.push(px(i) + (ax / n) * h, py(j) + (ay / n) * h, pz(k) + (az / n) * h);
      }
    }
  }

  // Project each vertex onto the surface (one Newton step) and take the field gradient as its normal.
  const vc = pos.length / 3;
  const positions = new Float32Array(vc * 3);
  const normals = new Float32Array(vc * 3);
  const e = h * 0.35;
  for (let v = 0; v < vc; v++) {
    let x = pos[v * 3] as number;
    let y = pos[v * 3 + 1] as number;
    let z = pos[v * 3 + 2] as number;
    // Tetrahedron technique: four samples give the gradient.
    const a = f(x + e, y - e, z - e);
    const b = f(x - e, y - e, z + e);
    const c = f(x - e, y + e, z - e);
    const d4 = f(x + e, y + e, z + e);
    let gx = a - b - c + d4;
    let gy = -a - b + c + d4;
    let gz = -a + b - c + d4;
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l;
    gy /= l;
    gz /= l;
    const d = (a + b + c + d4) / 4;
    const step = Math.max(-h * 0.7, Math.min(h * 0.7, d));
    x -= gx * step;
    y -= gy * step;
    z -= gz * step;
    positions[v * 3] = x;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z;
    normals[v * 3] = gx;
    normals[v * 3 + 1] = gy;
    normals[v * 3 + 2] = gz;
  }

  // Quads: every grid edge with a sign change joins the four cells around it.
  const idx: number[] = [];
  const cellAt = (i: number, j: number, k: number): number => (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (cellVert[(k * ny + j) * nx + i] as number));
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 0; k <= nz; k++) {
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const inside = corner(i, j, k) < 0;
        // x edge (i, j, k) to (i + 1, j, k): cells around it share (i, j-1..j, k-1..k)
        if (i < nx) {
          const other = corner(i + 1, j, k) < 0;
          if (inside !== other) quad(cellAt(i, j - 1, k - 1), cellAt(i, j, k - 1), cellAt(i, j, k), cellAt(i, j - 1, k), !inside);
        }
        if (j < ny) {
          const other = corner(i, j + 1, k) < 0;
          if (inside !== other) quad(cellAt(i - 1, j, k - 1), cellAt(i - 1, j, k), cellAt(i, j, k), cellAt(i, j, k - 1), !inside);
        }
        if (k < nz) {
          const other = corner(i, j, k + 1) < 0;
          if (inside !== other) quad(cellAt(i - 1, j - 1, k), cellAt(i, j - 1, k), cellAt(i, j, k), cellAt(i - 1, j, k), !inside);
        }
      }
    }
  }

  // Wind every triangle to agree with the field gradient (outward).
  const indices = new Uint32Array(idx);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] as number;
    const b = indices[t + 1] as number;
    const c = indices[t + 2] as number;
    const ux = (positions[b * 3] as number) - (positions[a * 3] as number);
    const uy = (positions[b * 3 + 1] as number) - (positions[a * 3 + 1] as number);
    const uz = (positions[b * 3 + 2] as number) - (positions[a * 3 + 2] as number);
    const wx = (positions[c * 3] as number) - (positions[a * 3] as number);
    const wy = (positions[c * 3 + 1] as number) - (positions[a * 3 + 1] as number);
    const wz = (positions[c * 3 + 2] as number) - (positions[a * 3 + 2] as number);
    const nxv = uy * wz - uz * wy;
    const nyv = uz * wx - ux * wz;
    const nzv = ux * wy - uy * wx;
    const dot =
      nxv * ((normals[a * 3] as number) + (normals[b * 3] as number) + (normals[c * 3] as number)) +
      nyv * ((normals[a * 3 + 1] as number) + (normals[b * 3 + 1] as number) + (normals[c * 3 + 1] as number)) +
      nzv * ((normals[a * 3 + 2] as number) + (normals[b * 3 + 2] as number) + (normals[c * 3 + 2] as number));
    if (dot < 0) {
      indices[t + 1] = c;
      indices[t + 2] = b;
    }
  }
  return { positions, normals, indices };
}
