/**
 * Skin weight helpers for the rat rig (P2-051). Pure math on plain arrays, unit tested in Node.
 *
 * A body part (torso, a leg, the tail) is a chain of bones. A vertex gets a position `s` along the chain's centre line
 * (arc length of the closest point), and each joint of the chain hands the vertex over from the bone before it to the bone
 * after it with a smooth step `S_j(s)` of half width `w_j`. Bone k of the chain gets `S_k - S_{k+1}`, so the weights of a
 * chain always sum to 1, never go negative, and change slowly enough that a bent joint stretches the skin evenly instead of
 * creasing it. `smoothSkin` then relaxes the weights over the mesh edges, and `limitInfluences` keeps the 4 strongest.
 */

export type P3 = readonly [number, number, number];

export const MAX_INFLUENCES = 4;

export interface Joint {
  /** Position of the hand over along the chain line (m). */
  c: number;
  /** Half width of the hand over (m). */
  w: number;
  /** A straight ramp instead of a smooth step: the gentlest slope for its width (the spine uses it; the relax pass rounds the ends). */
  linear?: boolean;
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  if (e1 <= e0) return x < e0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Cumulative arc lengths of a polyline (first entry 0). */
export function polylineLengths(pts: readonly P3[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as P3;
    const b = pts[i] as P3;
    out.push((out[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return out;
}

/**
 * Arc length position of the point on the polyline closest to (x, y, z). Before the first point and past the last one the
 * end segments are extended, so `s` keeps growing (negative behind the start) instead of sticking at the ends.
 */
export function polylineParam(pts: readonly P3[], cum: readonly number[], x: number, y: number, z: number, soft = 0): number {
  if (soft > 0) return polylineParamSoft(pts, cum, x, y, z, soft);
  let best = Infinity;
  let bestS = 0;
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as P3;
    const b = pts[i + 1] as P3;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dy * dy + dz * dz || 1e-12;
    let t = ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / len2;
    const lo = i === 0 ? -Infinity : 0;
    const hi = i === n - 1 ? Infinity : 1;
    t = Math.min(hi, Math.max(lo, t));
    const qx = a[0] + dx * t - x;
    const qy = a[1] + dy * t - y;
    const qz = a[2] + dz * t - z;
    // Extension beyond an end only wins when the clamped segments do not reach (it is a line, not a segment).
    const d = qx * qx + qy * qy + qz * qz;
    if (d < best - 1e-14) {
      best = d;
      bestS = (cum[i] as number) + t * Math.sqrt(len2);
    }
  }
  return bestS;
}

/**
 * Like `polylineParam`, but continuous everywhere: on the inside of a bend the closest point jumps from one segment to the
 * next (a step of a few mm in `s` that would show as a crease); here every segment's projection counts, weighted by
 * exp(-(distance - nearest distance) / soft).
 */
export function polylineParamSoft(pts: readonly P3[], cum: readonly number[], x: number, y: number, z: number, soft: number): number {
  const n = pts.length - 1;
  const ds: number[] = [];
  const ss: number[] = [];
  let dMin = Infinity;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as P3;
    const b = pts[i + 1] as P3;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dy * dy + dz * dz || 1e-12;
    let t = ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / len2;
    t = Math.min(i === n - 1 ? Infinity : 1, Math.max(i === 0 ? -Infinity : 0, t));
    const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y, a[2] + dz * t - z);
    ds.push(d);
    ss.push((cum[i] as number) + t * Math.sqrt(len2));
    dMin = Math.min(dMin, d);
  }
  let sw = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.exp(-((ds[i] as number) - dMin) / soft);
    sw += w;
    acc += w * (ss[i] as number);
  }
  return acc / sw;
}

/** Weights of the `joints.length + 1` bones of a chain at position `s` (see the module comment). Sums to 1. */
export function chainShares(s: number, joints: readonly Joint[], out: number[] = []): number[] {
  out.length = joints.length + 1;
  let prev = 1;
  for (let j = 0; j < joints.length; j++) {
    const jt = joints[j] as Joint;
    const t = jt.linear ? Math.min(1, Math.max(0, (s - jt.c + jt.w) / (2 * jt.w || 1e-12))) : smoothstep(jt.c - jt.w, jt.c + jt.w, s);
    const S = Math.min(prev, t);
    out[j] = prev - S;
    prev = S;
  }
  out[joints.length] = prev;
  return out;
}

/**
 * The bone hierarchy as parent indices (-1 for the root). When a vertex has more than 4 influences the extra ones are not
 * dropped but handed to the kept bone nearest in the tree (a dropped spine2 share goes to spine3, its child), so the
 * vertex moves almost as it would with all of them and the switch between which four are kept leaves no visible step.
 */
export class BoneTree {
  readonly depth: Int32Array;
  constructor(readonly parent: ArrayLike<number>) {
    this.depth = new Int32Array(parent.length);
    for (let i = 0; i < parent.length; i++) {
      let d = 0;
      for (let p = parent[i] as number; p >= 0 && d < 256; p = parent[p] as number) d++;
      this.depth[i] = d;
    }
  }

  /** Steps between two bones through their nearest common ancestor. */
  distance(a: number, b: number): number {
    let x = a;
    let y = b;
    let d = 0;
    while (x !== y && d < 512) {
      if ((this.depth[x] ?? 0) >= (this.depth[y] ?? 0)) x = (this.parent[x] as number) ?? -1;
      else y = (this.parent[y] as number) ?? -1;
      d++;
      if (x < 0 || y < 0) return 1e6;
    }
    return d;
  }
}

/** A small bone -> weight map for one vertex. */
export class Influences {
  readonly bones: number[] = [];
  readonly weights: number[] = [];

  constructor(readonly tree?: BoneTree) {}

  clear(): this {
    this.bones.length = 0;
    this.weights.length = 0;
    return this;
  }

  add(bone: number, w: number): void {
    if (!(w > 0)) return;
    const i = this.bones.indexOf(bone);
    if (i >= 0) this.weights[i] = (this.weights[i] as number) + w;
    else {
      this.bones.push(bone);
      this.weights.push(w);
    }
  }

  /** Writes the 4 strongest, normalized to sum 1, into `index`/`weight` at vertex `v` (4 slots per vertex). */
  write(index: Uint16Array, weight: Float32Array, v: number, fallbackBone = 0): void {
    limitInfluences(this.bones, this.weights, index, weight, v, fallbackBone, this.tree);
  }
}

/** Keeps the 4 largest weights, renormalized, and writes them to slot `v`. Empty input gets `fallbackBone` at weight 1. */
export function limitInfluences(bones: readonly number[], weights: readonly number[], index: Uint16Array, weight: Float32Array, v: number, fallbackBone = 0, tree?: BoneTree): void {
  const order = weights.map((_, i) => i).sort((a, b) => (weights[b] as number) - (weights[a] as number));
  const k = Math.min(MAX_INFLUENCES, order.length);
  const kept: number[] = [];
  for (let i = 0; i < k; i++) kept.push(Math.max(0, weights[order[i] as number] as number));
  if (tree && order.length > k) {
    // Hand every dropped share to the nearest kept bone in the hierarchy (ties: the stronger one).
    for (let i = k; i < order.length; i++) {
      const b = bones[order[i] as number] as number;
      let best = 0;
      let bestD = Infinity;
      for (let j = 0; j < k; j++) {
        const d = tree.distance(b, bones[order[j] as number] as number);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      kept[best] = (kept[best] as number) + Math.max(0, weights[order[i] as number] as number);
    }
  }
  let sum = 0;
  for (let i = 0; i < k; i++) sum += kept[i] as number;
  for (let i = 0; i < MAX_INFLUENCES; i++) {
    if (i < k && sum > 0) {
      const o = order[i] as number;
      index[v * 4 + i] = bones[o] as number;
      weight[v * 4 + i] = (kept[i] as number) / sum;
    } else {
      index[v * 4 + i] = i === 0 && sum <= 0 ? fallbackBone : 0;
      weight[v * 4 + i] = i === 0 && sum <= 0 ? 1 : 0;
    }
  }
  // Fix the rounding so the four float32 weights sum to 1 within float precision.
  let s = 0;
  for (let i = 0; i < MAX_INFLUENCES; i++) s += weight[v * 4 + i] as number;
  if (s > 0) weight[v * 4] = (weight[v * 4] as number) + (1 - s);
}

/** Vertex neighbours from a triangle list (each vertex's distinct neighbours, flattened with offsets). */
export function vertexNeighbours(nVerts: number, index: ArrayLike<number>): { offsets: Uint32Array; list: Uint32Array } {
  const sets: Array<Set<number>> = Array.from({ length: nVerts }, () => new Set<number>());
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = index[t] as number;
    const b = index[t + 1] as number;
    const c = index[t + 2] as number;
    sets[a]?.add(b).add(c);
    sets[b]?.add(a).add(c);
    sets[c]?.add(a).add(b);
  }
  const offsets = new Uint32Array(nVerts + 1);
  for (let v = 0; v < nVerts; v++) offsets[v + 1] = (offsets[v] as number) + (sets[v] as Set<number>).size;
  const list = new Uint32Array(offsets[nVerts] as number);
  for (let v = 0; v < nVerts; v++) {
    let k = offsets[v] as number;
    for (const n of sets[v] as Set<number>) list[k++] = n;
  }
  return { offsets, list };
}

/**
 * Relaxes skin weights over the mesh: each pass mixes a vertex's weights with the mean of its neighbours' (`alpha` of the
 * mean), then keeps the 4 strongest. Removes the last hard steps (creases) left where two parts of the field meet.
 * `pinned(v)` vertices keep their weights.
 */
export function smoothSkin(
  index: ArrayLike<number>,
  skinIndex: Uint16Array,
  skinWeight: Float32Array,
  iterations: number,
  alpha = 0.5,
  pinned?: (v: number) => boolean,
  positions?: ArrayLike<number>,
  tree?: BoneTree,
): void {
  const n = skinIndex.length / 4;
  const nb = vertexNeighbours(n, index);
  const inf = new Influences(tree);
  // With positions, neighbours count by 1 / edge length: a sliver edge a fraction of a millimetre long gets the same
  // weights on both ends (it would otherwise stretch many times its own length in a bend).
  const nw = new Float32Array(nb.list.length).fill(1);
  if (positions) {
    for (let v = 0; v < n; v++) {
      for (let k = nb.offsets[v] as number; k < (nb.offsets[v + 1] as number); k++) {
        const u = nb.list[k] as number;
        const d = Math.hypot((positions[u * 3] as number) - (positions[v * 3] as number), (positions[u * 3 + 1] as number) - (positions[v * 3 + 1] as number), (positions[u * 3 + 2] as number) - (positions[v * 3 + 2] as number));
        nw[k] = 1 / Math.max(d, 1e-6);
      }
    }
  }
  for (let it = 0; it < iterations; it++) {
    const si = skinIndex.slice();
    const sw = skinWeight.slice();
    for (let v = 0; v < n; v++) {
      if (pinned?.(v)) continue;
      const o0 = nb.offsets[v] as number;
      const o1 = nb.offsets[v + 1] as number;
      if (o1 === o0) continue;
      inf.clear();
      for (let i = 0; i < 4; i++) inf.add(si[v * 4 + i] as number, (1 - alpha) * (sw[v * 4 + i] as number));
      let tot = 0;
      for (let k = o0; k < o1; k++) tot += nw[k] as number;
      for (let k = o0; k < o1; k++) {
        const u = nb.list[k] as number;
        const share = (alpha * (nw[k] as number)) / tot;
        for (let i = 0; i < 4; i++) inf.add(si[u * 4 + i] as number, share * (sw[u * 4 + i] as number));
      }
      inf.write(skinIndex, skinWeight, v, si[v * 4] as number);
    }
  }
}

/** One test bend: bone `bone` turns `angle` radians about the unit `axis` through `pivot` (model space). */
export interface Bend {
  pivot: P3;
  axis: P3;
  angle: number;
  /** 1 for every bone that moves with it (the bone and all its descendants), indexed by bone. */
  moves: Uint8Array;
}

/** Rotates p about the axis through the pivot (Rodrigues). */
function rotateAbout(px: number, py: number, pz: number, b: Bend, out: number[]): void {
  const x = px - b.pivot[0];
  const y = py - b.pivot[1];
  const z = pz - b.pivot[2];
  const [kx, ky, kz] = b.axis;
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  const dot = kx * x + ky * y + kz * z;
  out[0] = x * c + (ky * z - kz * y) * s + kx * dot * (1 - c) + b.pivot[0];
  out[1] = y * c + (kz * x - kx * z) * s + ky * dot * (1 - c) + b.pivot[1];
  out[2] = z * c + (kx * y - ky * x) * s + kz * dot * (1 - c) + b.pivot[2];
}

/** Skinned positions for one bend: v + M(v) (R v - v), where M(v) is the weight of the moving bones at v. */
export function bendPositions(positions: ArrayLike<number>, skinIndex: Uint16Array, skinWeight: Float32Array, b: Bend, out = new Float32Array(positions.length)): Float32Array {
  const n = positions.length / 3;
  const r = [0, 0, 0];
  for (let v = 0; v < n; v++) {
    let m = 0;
    for (let k = 0; k < 4; k++) if (b.moves[skinIndex[v * 4 + k] as number]) m += skinWeight[v * 4 + k] as number;
    const x = positions[v * 3] as number;
    const y = positions[v * 3 + 1] as number;
    const z = positions[v * 3 + 2] as number;
    if (m === 0) {
      out[v * 3] = x;
      out[v * 3 + 1] = y;
      out[v * 3 + 2] = z;
      continue;
    }
    rotateAbout(x, y, z, b, r);
    out[v * 3] = x + m * ((r[0] as number) - x);
    out[v * 3 + 1] = y + m * ((r[1] as number) - y);
    out[v * 3 + 2] = z + m * ((r[2] as number) - z);
  }
  return out;
}

/** Unique edges of a triangle list, as pairs. */
export function uniqueEdges(index: ArrayLike<number>, nVerts: number): Uint32Array {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) {
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
      const a = index[t + i] as number;
      const b = index[t + j] as number;
      const key = Math.min(a, b) * nVerts + Math.max(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(a, b);
    }
  }
  return Uint32Array.from(out);
}

/** Largest edge length ratio (bent / rest) over every bend, and how many edges exceed `limit`. */
export function worstStretch(positions: ArrayLike<number>, edges: Uint32Array, skinIndex: Uint16Array, skinWeight: Float32Array, bends: readonly Bend[], limit = 2): { worst: number; over: number } {
  let worst = 0;
  let over = 0;
  const bent = new Float32Array(positions.length);
  for (const b of bends) {
    bendPositions(positions, skinIndex, skinWeight, b, bent);
    for (let e = 0; e < edges.length; e += 2) {
      const r = edgeRatio(positions, bent, edges[e] as number, edges[e + 1] as number);
      if (r > worst) worst = r;
      if (r > limit) over++;
    }
  }
  return { worst, over };
}

function edgeRatio(rest: ArrayLike<number>, bent: ArrayLike<number>, a: number, b: number): number {
  const r0 = Math.hypot((rest[a * 3] as number) - (rest[b * 3] as number), (rest[a * 3 + 1] as number) - (rest[b * 3 + 1] as number), (rest[a * 3 + 2] as number) - (rest[b * 3 + 2] as number));
  if (r0 < 1e-7) return 1;
  const r1 = Math.hypot((bent[a * 3] as number) - (bent[b * 3] as number), (bent[a * 3 + 1] as number) - (bent[b * 3 + 1] as number), (bent[a * 3 + 2] as number) - (bent[b * 3 + 2] as number));
  return r1 / r0;
}

/**
 * Stretch relaxation (P2-051): under each test bend, every edge that stretches past `target` gets the weights of its two
 * ends pulled together (half way to their mean, then the 4 strongest kept). Repeats until no edge is over or `maxPasses`
 * runs out. It only touches the few creases the smooth weights still leave (where a leg meets the body, where the kept
 * four change), so the rest of the skin is unchanged. Returns the worst ratio left.
 */
export function relaxStretch(positions: ArrayLike<number>, edges: Uint32Array, skinIndex: Uint16Array, skinWeight: Float32Array, bends: readonly Bend[], target: number, maxPasses: number, tree?: BoneTree): number {
  const n = positions.length / 3;
  const ne = edges.length / 2;
  // Edges of each vertex, so a pass only re-measures what the last one changed.
  const deg = new Uint32Array(n + 1);
  for (let e = 0; e < ne; e++) {
    deg[(edges[e * 2] as number) + 1] = (deg[(edges[e * 2] as number) + 1] as number) + 1;
    deg[(edges[e * 2 + 1] as number) + 1] = (deg[(edges[e * 2 + 1] as number) + 1] as number) + 1;
  }
  for (let v = 0; v < n; v++) deg[v + 1] = (deg[v + 1] as number) + (deg[v] as number);
  const vEdges = new Uint32Array(ne * 2);
  const fill = deg.slice(0, n);
  for (let e = 0; e < ne; e++) {
    for (const v of [edges[e * 2] as number, edges[e * 2 + 1] as number]) vEdges[(fill[v] as number)++] = e;
  }
  const bent = bends.map((b) => bendPositions(positions, skinIndex, skinWeight, b));
  // Moving weight of every vertex in every bend: two ends with the same value move as one rigid (or shrinking) piece,
  // so only edges whose ends differ can stretch and need measuring.
  const moving = bends.map((b) => {
    const m = new Float32Array(n);
    for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) if (b.moves[skinIndex[v * 4 + k] as number]) m[v] = (m[v] as number) + (skinWeight[v * 4 + k] as number);
    return m;
  });
  const r = [0, 0, 0];
  const rebend = (v: number): void => {
    const x = positions[v * 3] as number;
    const y = positions[v * 3 + 1] as number;
    const z = positions[v * 3 + 2] as number;
    for (let i = 0; i < bends.length; i++) {
      const b = bends[i] as Bend;
      const out = bent[i] as Float32Array;
      let m = 0;
      for (let k = 0; k < 4; k++) if (b.moves[skinIndex[v * 4 + k] as number]) m += skinWeight[v * 4 + k] as number;
      (moving[i] as Float32Array)[v] = m;
      rotateAbout(x, y, z, b, r);
      out[v * 3] = x + m * ((r[0] as number) - x);
      out[v * 3 + 1] = y + m * ((r[1] as number) - y);
      out[v * 3 + 2] = z + m * ((r[2] as number) - z);
    }
  };
  const ratioOf = (e: number): number => {
    const a = edges[e * 2] as number;
    const b = edges[e * 2 + 1] as number;
    let w = 1;
    for (let i = 0; i < bent.length; i++) {
      const m = moving[i] as Float32Array;
      if (Math.abs((m[a] as number) - (m[b] as number)) < 1e-3) continue;
      w = Math.max(w, edgeRatio(positions, bent[i] as Float32Array, a, b));
    }
    return w;
  };
  const inf = new Influences(tree);
  const mix = new Influences(tree);
  const ia = new Uint16Array(4);
  const wa = new Float32Array(4);
  let check: number[] = Array.from({ length: ne }, (_, e) => e);
  let worst = 0;
  for (let pass = 0; pass < maxPasses && check.length > 0; pass++) {
    const bad: number[] = [];
    for (const e of check) if (ratioOf(e) > target) bad.push(e);
    if (bad.length === 0) break;
    const touched = new Set<number>();
    for (const e of bad) {
      const a = edges[e * 2] as number;
      const b = edges[e * 2 + 1] as number;
      inf.clear();
      for (let i = 0; i < 4; i++) {
        inf.add(skinIndex[a * 4 + i] as number, 0.5 * (skinWeight[a * 4 + i] as number));
        inf.add(skinIndex[b * 4 + i] as number, 0.5 * (skinWeight[b * 4 + i] as number));
      }
      inf.write(ia, wa, 0, skinIndex[a * 4] as number);
      // Both ends move half way to the shared mean.
      for (const v of [a, b]) {
        mix.clear();
        for (let i = 0; i < 4; i++) {
          mix.add(skinIndex[v * 4 + i] as number, 0.5 * (skinWeight[v * 4 + i] as number));
          mix.add(ia[i] as number, 0.5 * (wa[i] as number));
        }
        mix.write(skinIndex, skinWeight, v, skinIndex[v * 4] as number);
        touched.add(v);
      }
    }
    const next = new Set<number>();
    for (const v of touched) {
      rebend(v);
      for (let k = deg[v] as number; k < (deg[v + 1] as number); k++) next.add(vEdges[k] as number);
    }
    check = [...next];
  }
  for (let e = 0; e < ne; e++) worst = Math.max(worst, ratioOf(e));
  return worst;
}
