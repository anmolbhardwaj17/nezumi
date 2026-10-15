import * as THREE from 'three';

/**
 * Splits a mesh until no triangle wider than `maxEdge / 4` has an edge longer than `maxEdge` (m), every attribute
 * interpolated (P2B-004 spike: the vertex density a per vertex bake needs on big walls and floors, and the option (c)
 * preview of a lightmap's detail). Thin slivers (pipes, ribs, cords) are left as they are unless a neighbour splits them.
 * Stops early when the vertex count passes `maxVerts`. The input is not changed.
 */

export function tessellate(src: THREE.BufferGeometry, maxEdge: number, maxVerts = 400_000): THREE.BufferGeometry {
  const g = src.clone();
  if (!g.index) {
    const n = g.getAttribute('position').count;
    g.setIndex(Array.from({ length: n }, (_, i) => i));
  }
  const names = Object.keys(g.attributes);
  const data: Record<string, { size: number; arr: number[] }> = {};
  for (const k of names) {
    const a = g.getAttribute(k) as THREE.BufferAttribute;
    const arr: number[] = [];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr.push(a.getComponent(i, c));
    data[k] = { size: a.itemSize, arr };
  }
  const posArr = (data['position'] as { arr: number[] }).arr;
  let idx = Array.from(g.index?.array ?? []);
  const edgeLen = (i: number, j: number): number => Math.hypot((posArr[i * 3] ?? 0) - (posArr[j * 3] ?? 0), (posArr[i * 3 + 1] ?? 0) - (posArr[j * 3 + 1] ?? 0), (posArr[i * 3 + 2] ?? 0) - (posArr[j * 3 + 2] ?? 0));
  // Conforming longest edge refinement (red-green): each too long triangle marks its longest edge; then a triangle with 1
  // marked edge bisects, 2 marked edges split in three, 3 split four ways, so neighbours always agree. Edges are keyed by
  // position, so hard edges (split vertices) refine the same on both sides and no T junction opens.
  const pk = (i: number): string => `${Math.round((posArr[i * 3] ?? 0) * 1e4)},${Math.round((posArr[i * 3 + 1] ?? 0) * 1e4)},${Math.round((posArr[i * 3 + 2] ?? 0) * 1e4)}`;
  const ek = (i: number, j: number): string => {
    const a = pk(i);
    const b = pk(j);
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  for (let pass = 0; pass < 16; pass++) {
    if (posArr.length / 3 > maxVerts) break;
    const marked = new Set<string>();
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] ?? 0;
      const b = idx[t + 1] ?? 0;
      const c = idx[t + 2] ?? 0;
      const lab = edgeLen(a, b);
      const lbc = edgeLen(b, c);
      const lca = edgeLen(c, a);
      const long = Math.max(lab, lbc, lca);
      if (long <= maxEdge) continue;
      // Slivers (pipes, ribs, cords, trim) keep their own density: only triangles wider than a quarter of the edge length
      // are split, so the vertex count follows surface area, not length.
      const ux = (posArr[b * 3] ?? 0) - (posArr[a * 3] ?? 0);
      const uy = (posArr[b * 3 + 1] ?? 0) - (posArr[a * 3 + 1] ?? 0);
      const uz = (posArr[b * 3 + 2] ?? 0) - (posArr[a * 3 + 2] ?? 0);
      const vx = (posArr[c * 3] ?? 0) - (posArr[a * 3] ?? 0);
      const vy = (posArr[c * 3 + 1] ?? 0) - (posArr[a * 3 + 1] ?? 0);
      const vz = (posArr[c * 3 + 2] ?? 0) - (posArr[a * 3 + 2] ?? 0);
      const twiceArea = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (twiceArea / long < maxEdge * 0.25) continue;
      marked.add(long === lab ? ek(a, b) : long === lbc ? ek(b, c) : ek(c, a));
    }
    if (!marked.size) break;
    const mids = new Map<string, number>();
    const mid = (i: number, j: number): number => {
      const key = i < j ? `${i}_${j}` : `${j}_${i}`;
      const have = mids.get(key);
      if (have !== undefined) return have;
      const nv = posArr.length / 3;
      for (const k of names) {
        const d = data[k] as { size: number; arr: number[] };
        for (let c = 0; c < d.size; c++) d.arr.push(((d.arr[i * d.size + c] ?? 0) + (d.arr[j * d.size + c] ?? 0)) / 2);
      }
      mids.set(key, nv);
      return nv;
    };
    const next: number[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] ?? 0;
      const b = idx[t + 1] ?? 0;
      const c = idx[t + 2] ?? 0;
      const mab = marked.has(ek(a, b));
      const mbc = marked.has(ek(b, c));
      const mca = marked.has(ek(c, a));
      if (mab && mbc && mca) {
        const ab = mid(a, b);
        const bc = mid(b, c);
        const ca = mid(c, a);
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      } else if (mab && mbc) {
        const m1 = mid(a, b);
        const m2 = mid(b, c);
        next.push(m1, b, m2, a, m1, m2, a, m2, c);
      } else if (mbc && mca) {
        const m1 = mid(b, c);
        const m2 = mid(c, a);
        next.push(m1, c, m2, b, m1, m2, b, m2, a);
      } else if (mca && mab) {
        const m1 = mid(c, a);
        const m2 = mid(a, b);
        next.push(m1, a, m2, c, m1, m2, c, m2, b);
      } else if (mab) {
        const m = mid(a, b);
        next.push(a, m, c, m, b, c);
      } else if (mbc) {
        const m = mid(b, c);
        next.push(a, b, m, a, m, c);
      } else if (mca) {
        const m = mid(c, a);
        next.push(a, b, m, m, b, c);
      } else next.push(a, b, c);
    }
    idx = next;
  }
  const out = new THREE.BufferGeometry();
  for (const k of names) {
    const d = data[k] as { size: number; arr: number[] };
    const srcAttr = g.getAttribute(k) as THREE.BufferAttribute;
    out.setAttribute(k, new THREE.BufferAttribute(new Float32Array(d.arr), d.size, srcAttr.normalized));
  }
  const nrm = out.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (nrm) {
    const v = new THREE.Vector3();
    for (let i = 0; i < nrm.count; i++) {
      v.fromBufferAttribute(nrm, i).normalize();
      nrm.setXYZ(i, v.x, v.y, v.z);
    }
  }
  out.setIndex(idx);
  g.dispose();
  return out;
}
