import * as THREE from 'three';

/**
 * `?actorlod=0`: every actor LOD of P7-417 / P7-391 off (shadow indices, far levels, the rat and human frustum culling), for
 * an A/B in one build.
 */
const ACTOR_LOD_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).get('actorlod') === '0';

/**
 * P7-417 / P7-391: a coarser index over a mesh's OWN vertices by vertex clustering. Every vertex falls in a grid cell
 * (`cell` m) and a normal bucket (the sign of its strongest normal axis, so the two faces of a thin sheet such as an ear
 * never merge into one cluster); each cluster keeps the one vertex nearest its mean, and a triangle stays only when its three
 * corners land in three different clusters. The vertex buffer, its skin weights and colours stay as they are: a skinned
 * mesh can swap this index in for a pass (the shadow pass, a far camera) without a second geometry or draw.
 *
 * A pure function (tested in lodIndex.test.ts). `start` / `count` pick a range of the source index (a geometry group).
 */
export interface ClusterOpts {
  /** Grid cell edge in the vertex units (m). */
  cell: number;
  /** First index entry of the range (default 0). */
  start?: number;
  /** Index entries in the range (default to the end). */
  count?: number;
  /** Vertex normals (3 per vertex): a normal bucket splits clusters across thin sheets. Without, position only. */
  normals?: ArrayLike<number>;
  /**
   * P7-445: a small integer per vertex (`partKeys`): vertices of different keys never share a cluster, so a layer over
   * another (a cap over the hair, a collar over the neck) keeps its own vertices. Without, one key.
   */
  keys?: ArrayLike<number>;
}

/**
 * P7-445: one key per vertex from its colour (each channel in `levels` steps) and an optional second attribute's first
 * component (`extra`, `stride` numbers a vertex, rounded): the human far level's layers. A cap 3 mm over the hair has the
 * same normal bucket and grid cell as the hair under it, so without keys a cluster's one vertex was the hair's or the cap's
 * by chance and the far officer's cap showed holes of skin and hair (lod_far look proof, Medium).
 */
export function partKeys(colors: ArrayLike<number>, levels = 8, extra?: ArrayLike<number>, stride = 1): Uint16Array {
  const n = Math.floor(colors.length / 3);
  const out = new Uint16Array(n);
  const ids = new Map<number, number>();
  const q = (x: number): number => Math.max(0, Math.min(levels - 1, Math.floor(x * levels)));
  for (let v = 0; v < n; v++) {
    const e = extra ? Math.round(extra[v * stride] as number) + 1 : 0;
    const raw = ((e * levels + q(colors[v * 3] as number)) * levels + q(colors[v * 3 + 1] as number)) * levels + q(colors[v * 3 + 2] as number);
    let id = ids.get(raw);
    if (id === undefined) {
      id = ids.size;
      ids.set(raw, id);
    }
    out[v] = id;
  }
  return out;
}

function bucketOf(normals: ArrayLike<number> | undefined, v: number): number {
  if (!normals) return 0;
  const x = normals[v * 3] as number;
  const y = normals[v * 3 + 1] as number;
  const z = normals[v * 3 + 2] as number;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1;
  if (ay >= az) return y >= 0 ? 2 : 3;
  return z >= 0 ? 4 : 5;
}

/** The clustered triangle list (vertex numbers of the source buffer), in source order. */
export function clusterIndex(position: ArrayLike<number>, index: ArrayLike<number>, opts: ClusterOpts): Uint32Array {
  const { cell, normals, keys } = opts;
  let nk = 1;
  if (keys) for (let i = 0; i < keys.length; i++) nk = Math.max(nk, (keys[i] as number) + 1);
  const start = opts.start ?? 0;
  const end = Math.min(index.length, start + (opts.count ?? index.length));
  const inv = 1 / cell;
  // Grid bounds of the range first, so a cluster key is one exact integer (no string keys: 3x faster on a 26k vertex rat).
  let lx = Infinity, ly = Infinity, lz = Infinity, hx = -Infinity, hy = -Infinity, hz = -Infinity;
  for (let i = start; i < end; i++) {
    const v = index[i] as number;
    const x = Math.floor((position[v * 3] as number) * inv);
    const y = Math.floor((position[v * 3 + 1] as number) * inv);
    const z = Math.floor((position[v * 3 + 2] as number) * inv);
    if (x < lx) lx = x;
    if (x > hx) hx = x;
    if (y < ly) ly = y;
    if (y > hy) hy = y;
    if (z < lz) lz = z;
    if (z > hz) hz = z;
  }
  const ny = hy - ly + 1;
  const nz = hz - lz + 1;
  const clusterOfKey = new Map<number, number>();
  const vertCluster = new Map<number, number>();
  const sums: number[] = [];
  for (let i = start; i < end; i++) {
    const v = index[i] as number;
    if (vertCluster.has(v)) continue;
    const x = position[v * 3] as number;
    const y = position[v * 3 + 1] as number;
    const z = position[v * 3 + 2] as number;
    const key = ((((Math.floor(x * inv) - lx) * ny + (Math.floor(y * inv) - ly)) * nz + (Math.floor(z * inv) - lz)) * 6 + bucketOf(normals, v)) * nk + (keys ? (keys[v] as number) : 0);
    let c = clusterOfKey.get(key);
    if (c === undefined) {
      c = clusterOfKey.size;
      clusterOfKey.set(key, c);
      sums.push(0, 0, 0, 0);
    }
    vertCluster.set(v, c);
    sums[c * 4] = (sums[c * 4] as number) + x;
    sums[c * 4 + 1] = (sums[c * 4 + 1] as number) + y;
    sums[c * 4 + 2] = (sums[c * 4 + 2] as number) + z;
    sums[c * 4 + 3] = (sums[c * 4 + 3] as number) + 1;
  }
  // The representative: the member nearest the cluster's mean (a vertex on the real surface, not a point inside it).
  const rep = new Int32Array(clusterOfKey.size).fill(-1);
  const best = new Float64Array(clusterOfKey.size).fill(Infinity);
  for (const [v, c] of vertCluster) {
    const n = sums[c * 4 + 3] as number;
    const dx = (position[v * 3] as number) - (sums[c * 4] as number) / n;
    const dy = (position[v * 3 + 1] as number) - (sums[c * 4 + 1] as number) / n;
    const dz = (position[v * 3 + 2] as number) - (sums[c * 4 + 2] as number) / n;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < (best[c] as number)) {
      best[c] = d;
      rep[c] = v;
    }
  }
  const out: number[] = [];
  const seen = new Set<number>();
  const nc = clusterOfKey.size;
  for (let i = start; i + 2 < end; i += 3) {
    const a = vertCluster.get(index[i] as number) as number;
    const b = vertCluster.get(index[i + 1] as number) as number;
    const c = vertCluster.get(index[i + 2] as number) as number;
    if (a === b || b === c || a === c) continue;
    // Two source triangles that collapse onto the same three clusters (same winding) draw once.
    const lo = Math.min(a, b, c);
    const key = lo === a ? (a * nc + b) * nc + c : lo === b ? (b * nc + c) * nc + a : (c * nc + a) * nc + b;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rep[a] as number, rep[b] as number, rep[c] as number);
  }
  return Uint32Array.from(out);
}

/**
 * Draws `idx` (a clustered index over the mesh's own vertices) in place of the mesh's index in every shadow pass. With
 * geometry groups (a multi material mesh), the first group draws the whole of `idx` and the others draw nothing there;
 * the main pass, raycasts and probes see the full geometry. Replaces the mesh's own shadow hooks.
 */
export function useShadowLod(mesh: THREE.Mesh, idx: THREE.BufferAttribute): void {
  if (ACTOR_LOD_OFF) return;
  let own: THREE.BufferAttribute | null = null;
  let gStart = 0;
  let gCount = 0;
  type Range = { start: number; count: number };
  mesh.onBeforeShadow = (_r, _o, _c, _s, geo, _m, g): void => {
    // three's typings call this argument a Group; it is the geometry group (or null).
    const group = g as unknown as Range | null;
    own = geo.index;
    geo.index = idx;
    if (group) {
      gStart = group.start;
      gCount = group.count;
      if (group === (geo.groups[0] as Range | undefined)) {
        group.start = 0;
        group.count = idx.count;
      } else group.count = -1; // the renderer skips a negative range
    }
  };
  mesh.onAfterShadow = (_r, _o, _c, _s, geo, _m, g): void => {
    const group = g as unknown as Range | null;
    geo.index = own;
    if (group) {
      group.start = gStart;
      group.count = gCount;
    }
  };
}

const shadowIdxCache = new WeakMap<object, THREE.BufferAttribute>();

/**
 * The clustered shadow index of a mesh's geometry over all its groups (`cell` in geometry units), cached on `key` (the
 * cached shape or arrays the geometry was made from, so every actor of one shape shares one GPU buffer).
 */
export function shadowLodIndexFor(key: object, geo: THREE.BufferGeometry, cell: number): THREE.BufferAttribute | null {
  let a = shadowIdxCache.get(key);
  if (!a) {
    const pos = geo.getAttribute('position');
    if (!pos) return null;
    // A non indexed geometry clusters its own vertex order (each triangle its three vertices).
    const idx = geo.getIndex()?.array ?? Uint32Array.from({ length: pos.count }, (_, i) => i);
    const first = geo.groups[0];
    const start = first ? Math.min(...geo.groups.map((g) => g.start)) : 0;
    const end = first ? Math.max(...geo.groups.map((g) => g.start + g.count)) : idx.length;
    a = new THREE.BufferAttribute(clusterIndex(pos.array, idx, { cell, start, count: end - start, normals: geo.getAttribute('normal')?.array }), 1);
    shadowIdxCache.set(key, a);
  }
  return a;
}

/** A coarser draw of one geometry: one index over its own vertices and each group's range in it (same group order). */
export interface LodLevel {
  index: THREE.BufferAttribute;
  groups: Array<{ start: number; count: number }>;
}

/**
 * Clusters each geometry group on its own (`cell` in geometry units), so a group's material keeps its own triangles;
 * groups listed in `keep` (an eye group) are copied whole. Without groups, the whole index is one range.
 */
export function clusterLevel(geo: THREE.BufferGeometry, cell: number, keep: readonly number[] = [], keys?: ArrayLike<number>): LodLevel | null {
  const pos = geo.getAttribute('position');
  const src = geo.getIndex()?.array;
  if (!pos || !src) return null;
  const normals = geo.getAttribute('normal')?.array;
  const ranges = geo.groups.length ? geo.groups.map((g) => ({ start: g.start, count: g.count })) : [{ start: 0, count: src.length }];
  const parts: Uint32Array[] = [];
  const groups: LodLevel['groups'] = [];
  let at = 0;
  ranges.forEach((r, i) => {
    const part = keep.includes(i) ? Uint32Array.from(Array.prototype.slice.call(src, r.start, r.start + r.count) as number[]) : clusterIndex(pos.array, src, { cell, start: r.start, count: r.count, normals, ...(keys ? { keys } : {}) });
    parts.push(part);
    groups.push({ start: at, count: part.length });
    at += part.length;
  });
  const all = new Uint32Array(at);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  return { index: new THREE.BufferAttribute(all, 1), groups };
}

const lodTmp = new THREE.Vector3();

/**
 * P7-445: the far level's switch band (m). A mesh goes far past `far + LOD_BAND / 2` and comes back whole under
 * `far - LOD_BAND / 2`, so a camera hovering at the switch distance (the rat idling or turning 10 m from a guard) never
 * flips the level frame to frame.
 */
export const LOD_BAND = 0.6;

/** P7-445: the far or whole choice with its band (pure, tested): `was` the level drawn last. */
export function farLevelNow(dist: number, far: number, was: boolean): boolean {
  if (!Number.isFinite(far)) return false;
  return was ? dist > far - LOD_BAND / 2 : dist > far + LOD_BAND / 2;
}

/**
 * Draws `level` in place of the full geometry in any pass whose camera is more than `far` m from the mesh (`far` read
 * each draw, so a quality preset can change it; Infinity keeps the full mesh), with a switch band (`LOD_BAND`). Shadow
 * passes keep their own hooks.
 */
export function useDistanceLod(mesh: THREE.Mesh, level: LodLevel, far: () => number): void {
  if (ACTOR_LOD_OFF) return;
  let own: THREE.BufferAttribute | null = null;
  let gStart = 0;
  let gCount = 0;
  let swapped = false;
  let wasFar = false;
  type Range = { start: number; count: number };
  mesh.onBeforeRender = (_r, _s, camera, geo, _m, g): void => {
    swapped = false;
    mesh.getWorldPosition(lodTmp);
    wasFar = farLevelNow(lodTmp.distanceTo(camera.getWorldPosition(LOD_CAM)), far(), wasFar);
    if (!wasFar) return;
    const group = g as unknown as Range | null;
    own = geo.index;
    geo.index = level.index;
    swapped = true;
    if (group) {
      gStart = group.start;
      gCount = group.count;
      const k = geo.groups.indexOf(group as THREE.GeometryGroup);
      const r = level.groups[k];
      group.start = r ? r.start : 0;
      group.count = r ? r.count : -1;
    }
  };
  mesh.onAfterRender = (_r, _s, _c, geo, _m, g): void => {
    if (!swapped) return;
    geo.index = own;
    const group = g as unknown as Range | null;
    if (group) {
      group.start = gStart;
      group.count = gCount;
    }
    swapped = false;
  };
}
const LOD_CAM = new THREE.Vector3();

/**
 * P7-417: actors' far detail levels (`useDistanceLod`) are for the Low and Medium triangle budget (600k a frame); High keeps
 * every actor whole. The render system sets the level once at boot (the quality is fixed for a page).
 */
let actorLodOn = true;
/** True unless `?actorlod=0`: actors are frustum culled by their padded rest sphere. */
export function actorCulling(): boolean {
  return !ACTOR_LOD_OFF;
}
export function setActorLodQuality(level: 'low' | 'medium' | 'high'): void {
  actorLodOn = level !== 'high';
}
/**
 * The shadow index grid for an actor: `high` on High (2048 px shadow map, a 5 mm texel), `lowMedium` on Low and Medium
 * (512 and 1024 px maps over the same box: a 1 to 2 cm texel).
 */
export function actorShadowCell(high: number, lowMedium: number): number {
  return actorLodOn ? lowMedium : high;
}
/** `far` m on Low and Medium, never (Infinity) on High. */
export function actorLodFar(far: number): number {
  return actorLodOn ? far : Infinity;
}
