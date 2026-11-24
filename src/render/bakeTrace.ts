import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { BAKE_PARAMS, BAKE_VERSION, bakeBudgetOf, bakeCommand, bakeFillOf, bakeTessOf, bakeOccluders, layoutHash, shownForTrace, type BakeHeader, type BakeSplits } from './bakeData';
import { BAKE_LOOK, type BakeLookTweak } from './bake';
import { Refiner } from './tessellate';
import { practicalLevel, type Practical } from './materials';
import { PROBE_PARAMS, PROBE_STRIDE, PROBE_VERSION, probeCommand, probeGridFor, probeHash, type ProbeHeader } from './probeData';

/**
 * P2B-006 bake tracer (the P2B-004 spike's tracer, shared): cosine rays through a `three-mesh-bvh` of a region's opaque
 * static meshes give each vertex AO and one bounce of the region's practical lights (shadow rays, a 4 cm irradiance
 * cache). Only the bake tool runs it (`region('bake', {op: 'compute'})`, driven by `harness/bin/bakelight.mjs`), in its
 * own chunk: normal play never loads it or three-mesh-bvh. Nothing here feeds the light gem.
 */

export interface TraceLight {
  pos: THREE.Vector3;
  col: THREE.Vector3;
  cutoff: number;
  decay: number;
  /** Spot: direction the cone points, cos of the cone and of the penumbra start. */
  spot: { dir: THREE.Vector3; coneCos: number; penCos: number } | null;
  /** Directional: unit vector toward the light. */
  sun: THREE.Vector3 | null;
  /** P2B-104 bake fill (`addBakeFill`): direct light written into the vertex bake only; it never bounces and probes skip it. */
  fill?: boolean;
}

export interface Tracer {
  bvh: MeshBVH;
  /** Linear albedo per tracer vertex (read through `face.a`: the BVH reorders the index, not the vertices). */
  albedo: Float32Array;
  lights: TraceLight[];
  bounds: THREE.Box3;
  triangles: number;
  buildMs: number;
  cache: Map<number, THREE.Vector3>;
  rays: number;
  /** Per light soft knee on the irradiance a bounce surface gets (0 = linear, the spike). */
  knee: number;
  /** Bounce colour from the light only (albedo luminance), not the bouncing surface's colour (the bake's look; the spike: false). */
  lightHue: boolean;
  /**
   * Shadow rays stop this far short of the light (m): `BAKE_PARAMS.lightClear` for the vertex bake, `PROBE_PARAMS.lightClear`
   * for the probes (both 0.2 since P2B-019), so a light inside its own fixture (the den's paper lanterns) still lights the
   * floor under it.
   */
  lightClear: number;
}

const texAvg = new Map<string, THREE.Color>();
/** Mean colour of a texture (8 x 8 downsample of an image, or the mean of a DataTexture's bytes); grey when unreadable. */
export function textureAverage(tex: THREE.Texture): THREE.Color {
  const hit = texAvg.get(tex.uuid);
  if (hit) return hit;
  const out = new THREE.Color(0.5, 0.5, 0.5);
  const space = tex.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  // P7-198: a KTX2 texture has no pixels on the CPU; the registry gives it an 8 x 8 thumbnail of the colour map.
  const img = ((tex.userData['thumb'] as unknown) ?? tex.image) as (CanvasImageSource & { data?: ArrayLike<number>; width?: number; height?: number }) | null;
  try {
    if (img && img.data && img.width && img.height) {
      const d = img.data;
      const step = Math.max(1, Math.floor(d.length / 4 / 4096));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let i = 0; i < d.length; i += 4 * step) {
        r += d[i] ?? 0;
        g += d[i + 1] ?? 0;
        b += d[i + 2] ?? 0;
        n++;
      }
      if (n) out.setRGB(r / n / 255, g / n / 255, b / n / 255, space);
    } else if (img && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i] ?? 0;
          g += d[i + 1] ?? 0;
          b += d[i + 2] ?? 0;
        }
        const n = (d.length / 4) * 255;
        out.setRGB(r / n, g / n, b / n, space);
      }
    }
  } catch {
    /* a texture we cannot read: grey */
  }
  texAvg.set(tex.uuid, out);
  return out;
}

/** Diffuse albedo of a material (colour times the mean of its map); unlit and shader materials reflect nothing. */
export function albedoOf(m: THREE.Material): THREE.Color {
  const x = m as THREE.MeshStandardMaterial;
  if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial || (m as THREE.ShaderMaterial).isShaderMaterial) return new THREE.Color(0, 0, 0);
  const c = x.color ? x.color.clone() : new THREE.Color(0.5, 0.5, 0.5);
  if (x.map) c.multiply(textureAverage(x.map));
  if ((x as THREE.MeshStandardMaterial).metalness > 0.5) c.multiplyScalar(1 - x.metalness);
  return c;
}

/** One BVH over `meshes` (instanced meshes once per instance), with a per vertex albedo (material x vertex x instance colour). */
export function buildTracer(meshes: readonly THREE.Mesh[], lights: TraceLight[], toRoot = new THREE.Matrix4()): Tracer {
  const t0 = performance.now();
  const parts: Array<{ mesh: THREE.Mesh; matrix: THREE.Matrix4; tint: THREE.Color | null }> = [];
  let nv = 0;
  let ni = 0;
  for (const o of meshes) {
    const g = o.geometry;
    const pos = g.getAttribute('position');
    if (!pos) continue;
    const count = g.index ? g.index.count : pos.count;
    const im = o as THREE.InstancedMesh;
    const inst = im.isInstancedMesh ? im.count : 1;
    for (let i = 0; i < inst; i++) {
      const matrix = new THREE.Matrix4();
      let tint: THREE.Color | null = null;
      if (im.isInstancedMesh) {
        im.getMatrixAt(i, matrix);
        matrix.premultiply(o.matrixWorld);
        if (im.instanceColor) {
          tint = new THREE.Color();
          im.getColorAt(i, tint);
        }
      } else matrix.copy(o.matrixWorld);
      matrix.premultiply(toRoot);
      parts.push({ mesh: o, matrix, tint });
      nv += pos.count;
      ni += count - (count % 3);
    }
  }
  const P = new Float32Array(nv * 3);
  const A = new Float32Array(nv * 3);
  const I = new Uint32Array(ni);
  const v = new THREE.Vector3();
  let vo = 0;
  let io = 0;
  for (const { mesh, matrix, tint } of parts) {
    const g = mesh.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const mat = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const alb = albedoOf(mat);
    if (tint) alb.multiply(tint);
    const vc = (mat as THREE.MeshStandardMaterial).vertexColors ? (g.getAttribute('color') as THREE.BufferAttribute | undefined) : undefined;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      const o = (vo + i) * 3;
      P[o] = v.x;
      P[o + 1] = v.y;
      P[o + 2] = v.z;
      A[o] = alb.r * (vc ? vc.getX(i) : 1);
      A[o + 1] = alb.g * (vc ? vc.getY(i) : 1);
      A[o + 2] = alb.b * (vc ? vc.getZ(i) : 1);
    }
    const count = g.index ? g.index.count : pos.count;
    const n = count - (count % 3);
    for (let k = 0; k < n; k++) I[io + k] = vo + (g.index ? g.index.getX(k) : k);
    vo += pos.count;
    io += n;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setIndex(new THREE.BufferAttribute(I, 1));
  const bvh = new MeshBVH(geo, { maxLeafSize: 8 });
  geo.computeBoundingBox();
  return { bvh, albedo: A, lights, bounds: geo.boundingBox ?? new THREE.Box3(), triangles: ni / 3, buildMs: performance.now() - t0, cache: new Map(), rays: 0, knee: 0, lightHue: false, lightClear: 0.02 };
}

/** Cosine weighted directions in tangent space (z up), Hammersley points: deterministic, stratified. */
export function cosineSet(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let bits = i;
    bits = ((bits << 16) | (bits >>> 16)) >>> 0;
    bits = (((bits & 0x55555555) << 1) | ((bits & 0xaaaaaaaa) >>> 1)) >>> 0;
    bits = (((bits & 0x33333333) << 2) | ((bits & 0xcccccccc) >>> 2)) >>> 0;
    bits = (((bits & 0x0f0f0f0f) << 4) | ((bits & 0xf0f0f0f0) >>> 4)) >>> 0;
    bits = (((bits & 0x00ff00ff) << 8) | ((bits & 0xff00ff00) >>> 8)) >>> 0;
    const u = (i + 0.5) / n;
    const w = bits / 4294967296;
    const r = Math.sqrt(u);
    const phi = 2 * Math.PI * w;
    out[i * 3] = r * Math.cos(phi);
    out[i * 3 + 1] = r * Math.sin(phi);
    out[i * 3 + 2] = Math.sqrt(Math.max(0, 1 - u));
  }
  return out;
}

const ray = new THREE.Ray();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

function occluded(t: Tracer, from: THREE.Vector3, dir: THREE.Vector3, far: number): boolean {
  ray.origin.copy(from);
  ray.direction.copy(dir);
  t.rays++;
  return t.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far) !== null;
}

/** Direct irradiance (three's units: colour x intensity x falloff x cos) at a point with normal n, with shadow rays. Cached per 4 cm cell and normal axis. */
export function directAt(t: Tracer, p: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
  const ax = Math.abs(n.x) > Math.abs(n.y) ? (Math.abs(n.x) > Math.abs(n.z) ? (n.x > 0 ? 0 : 1) : n.z > 0 ? 4 : 5) : Math.abs(n.y) > Math.abs(n.z) ? (n.y > 0 ? 2 : 3) : n.z > 0 ? 4 : 5;
  const key = ((Math.floor((p.x + 60) / 0.04) * 4096 + Math.floor((p.y + 60) / 0.04)) * 4096 + Math.floor((p.z + 60) / 0.04)) * 8 + ax;
  const hit = t.cache.get(key);
  if (hit) return hit;
  const e = new THREE.Vector3();
  const from = tmpA.copy(p).addScaledVector(n, 0.003);
  for (const l of t.lights) {
    let ndl: number;
    let fall = 1;
    let dist = 30;
    const L = tmpB;
    if (l.sun) {
      L.copy(l.sun);
      ndl = n.dot(L);
    } else {
      L.copy(l.pos).sub(p);
      dist = L.length();
      if (l.cutoff > 0 && dist >= l.cutoff) continue;
      L.divideScalar(dist);
      ndl = n.dot(L);
      if (ndl <= 0) continue;
      fall = 1 / Math.max(Math.pow(dist, l.decay), 0.01);
      if (l.cutoff > 0) fall *= Math.pow(Math.min(1, Math.max(0, 1 - Math.pow(dist / l.cutoff, 4))), 2);
      if (l.spot) {
        const c = -L.dot(l.spot.dir);
        const x = Math.min(1, Math.max(0, (c - l.spot.coneCos) / Math.max(1e-4, l.spot.penCos - l.spot.coneCos)));
        fall *= x * x * (3 - 2 * x);
      }
    }
    if (ndl <= 0 || fall <= 1e-4) continue;
    if (occluded(t, from, L, dist - t.lightClear)) continue;
    // Soft knee per light (P2B-006): a surface a hand's width from a candle would otherwise outshine every other bounce in
    // the room by a hundred times; compressed, a dim cold source (a grate, a culvert leak) still tints its corner.
    let k = 1;
    if (t.knee > 0) {
      const lum = (0.2126 * l.col.x + 0.7152 * l.col.y + 0.0722 * l.col.z) * fall * ndl;
      k = t.knee / (t.knee + lum);
    }
    e.x += l.col.x * fall * ndl * k;
    e.y += l.col.y * fall * ndl * k;
    e.z += l.col.z * fall * ndl * k;
  }
  t.cache.set(key, e);
  return e;
}

export interface GatherOut {
  ao: number;
  bounce: THREE.Vector3;
  /** Share of rays that hit a back face (the point is inside something). */
  inside: number;
}

/**
 * AO and one bounce at `p` around `n`: the cosine `set` (rotated by `spin` round the normal), occlusion within `radius`
 * (linear fade), bounce from every front face hit within `far`. `floorsOccludeNot`: up facing hits below the point do not
 * occlude (character probes: the floor is already the hemisphere's ground colour).
 */
export function gather(t: Tracer, set: Float32Array, p: THREE.Vector3, n: THREE.Vector3, spin: number, radius: number, far: number, floorsOccludeNot: boolean): GatherOut {
  const nr = set.length / 3;
  const up = Math.abs(n.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tx = new THREE.Vector3().crossVectors(up, n).normalize();
  const ty = new THREE.Vector3().crossVectors(n, tx);
  const cs = Math.cos(spin);
  const sn = Math.sin(spin);
  const origin = new THREE.Vector3().copy(p).addScaledVector(n, 0.003);
  const dir = new THREE.Vector3();
  const hn = new THREE.Vector3();
  const bounce = new THREE.Vector3();
  let occ = 0;
  let inside = 0;
  for (let i = 0; i < nr; i++) {
    const a = set[i * 3] ?? 0;
    const b = set[i * 3 + 1] ?? 0;
    const c = set[i * 3 + 2] ?? 1;
    const x = a * cs - b * sn;
    const y = a * sn + b * cs;
    dir.set(0, 0, 0).addScaledVector(tx, x).addScaledVector(ty, y).addScaledVector(n, c).normalize();
    ray.origin.copy(origin);
    ray.direction.copy(dir);
    t.rays++;
    const h = t.bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
    if (!h || !h.face) continue;
    hn.copy(h.face.normal);
    const back = hn.dot(dir) > 0;
    if (back) {
      inside++;
      occ += 1;
      continue;
    }
    const floorBelow = floorsOccludeNot && hn.y > 0.7 && h.point.y < p.y;
    if (!floorBelow && h.distance < radius) occ += 1 - h.distance / radius;
    const e = directAt(t, h.point, hn);
    const vi = h.face.a * 3;
    const ar = t.albedo[vi] ?? 0;
    const ag = t.albedo[vi + 1] ?? 0;
    const ab = t.albedo[vi + 2] ?? 0;
    if (t.lightHue) {
      // The bounce keeps its light's colour (warm by a candle, cyan by a cold lamp); the surface it came off only dims it.
      const l = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
      bounce.x += e.x * l;
      bounce.y += e.y * l;
      bounce.z += e.z * l;
    } else {
      bounce.x += e.x * ar;
      bounce.y += e.y * ag;
      bounce.z += e.z * ab;
    }
  }
  return { ao: Math.max(0, 1 - occ / nr), bounce: bounce.divideScalar(nr), inside: inside / nr };
}

/** A spin angle from a position (1 mm grid): vertices at the same place get the same rays, so coplanar meshes meet without a seam. */
export function spinAt(x: number, y: number, z: number): number {
  let h = 0x9e3779b9;
  for (const v of [Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)]) {
    h = Math.imul(h ^ (v | 0), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return ((h >>> 0) / 4294967296) * 2 * Math.PI;
}

/**
 * The region's practical lights for a bake (point and spot lights under `root`, shown, not the follow fill or rim). A light
 * that belongs to a practical uses its base level for the look (`practicalLevel`), never the flicker of the moment, so a
 * rebake of the same build writes the same file. Other lights use their current intensity. P4-021: a light with
 * `userData.bakeSkip` is left out (a lamp inside a small closed room, whose bounce on top of its live light burned the
 * plaster white).
 */
export function regionTraceLights(root: THREE.Object3D, practicals: readonly Practical[], practicalScale: number): TraceLight[] {
  const base = new Map<THREE.Light, number>();
  for (const p of practicals) if (p.light && p.lightBase !== undefined) base.set(p.light, p.lightBase * practicalLevel(p, practicalScale));
  const out: TraceLight[] = [];
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    const l = o as THREE.PointLight;
    if (!l.isLight || l.userData['bakeSkip'] === true) return;
    for (let p: THREE.Object3D | null = l; p && p !== root.parent; p = p.parent) if (!p.visible) return;
    const isPoint = (l as THREE.PointLight).isPointLight;
    const sl = l as unknown as THREE.SpotLight;
    if (!isPoint && !sl.isSpotLight) return;
    // Follow fill and rim (decay 1.625 marker, lightingRig.ts) light only the rat.
    if (Math.abs(l.decay - 1.625) < 1e-6) return;
    const intensity = base.get(l) ?? l.intensity;
    if (intensity <= 0) return;
    const col = new THREE.Vector3(l.color.r, l.color.g, l.color.b).multiplyScalar(intensity);
    const pos = l.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot);
    let spot: TraceLight['spot'] = null;
    if (sl.isSpotLight) {
      const tgt = sl.target.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot);
      spot = { dir: tgt.sub(pos).normalize(), coneCos: Math.cos(sl.angle), penCos: Math.cos(sl.angle * (1 - sl.penumbra)) };
    }
    out.push({ pos, col, cutoff: l.distance, decay: l.decay, spot, sun: null });
  });
  // P2B-104 bake fills (markers, not lights): only the vertex bake uses them.
  root.traverse((o) => {
    const f = bakeFillOf(o);
    if (!f || f.intensity <= 0) return;
    const c = new THREE.Color(f.color);
    const col = new THREE.Vector3(c.r, c.g, c.b).multiplyScalar(f.intensity);
    out.push({ pos: o.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot), col, cutoff: f.distance, decay: f.decay, spot: null, sun: null, fill: true });
  });
  return out;
}

export interface ComputeOut {
  header: BakeHeader;
  splits: BakeSplits;
  rgba: Uint8Array;
  stats: { tracerTriangles: number; tracerMs: number; rays: number; bakeMs: number; meanAo: number; lights: number; addedTriangles: number; rounds: number };
}

/** Per vertex bake values while tracing: bounce RGB, AO, and whether the vertex is covered (inside or under something). */
class Values {
  v = new Float32Array(4096 * 4);
  /** P2B-104: the bake fills' direct irradiance per vertex (RGB, three's units), kept apart from the bounce. */
  f = new Float32Array(4096 * 3);
  covered = new Uint8Array(4096);
  n = 0;
  push(g: GatherOut, fill: THREE.Vector3 | null): void {
    if ((this.n + 1) * 4 > this.v.length) {
      const nv = new Float32Array(this.v.length * 2);
      nv.set(this.v);
      this.v = nv;
      const nf = new Float32Array(this.f.length * 2);
      nf.set(this.f);
      this.f = nf;
      const nc = new Uint8Array(this.covered.length * 2);
      nc.set(this.covered);
      this.covered = nc;
    }
    const o = this.n * 4;
    this.v[o] = g.bounce.x;
    this.v[o + 1] = g.bounce.y;
    this.v[o + 2] = g.bounce.z;
    this.v[o + 3] = g.ao;
    const q = this.n * 3;
    this.f[q] = fill ? fill.x : 0;
    this.f[q + 1] = fill ? fill.y : 0;
    this.f[q + 2] = fill ? fill.z : 0;
    this.covered[this.n] = g.inside > 0.25 || g.ao < 0.05 ? 1 : 0;
    this.n++;
  }
}

/**
 * P2B-104: the file value that renders a fill's irradiance `e` like a real light. The shader adds
 * bounceMax x gain x (v / bounceMax)^(pow / 2) x albedo / pi, a real light adds e x albedo / pi, so
 * v = bounceMax x (e / (bounceMax x gain))^(2 / pow).
 */
export function fillValue(e: number, bounceMax: number, look: BakeLookTweak = {}): number {
  if (e <= 0 || bounceMax <= 0) return 0;
  // P2B-019: with the region's own bake look (`BuiltRegion.bakeLook`), so a fill still renders like a light of its irradiance.
  const gain = look.bounceGain ?? BAKE_LOOK.bounceGain;
  const pow = look.bouncePow ?? BAKE_LOOK.bouncePow;
  return bounceMax * Math.pow(e / (bounceMax * gain), 2 / pow);
}

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Gives covered vertices the mean of their uncovered neighbours (AO x 0.8), spreading a few rings inward. */
function fillCovered(idx: readonly number[], vals: Values): void {
  const V = vals.v;
  const done = new Uint8Array(vals.n);
  for (let i = 0; i < vals.n; i++) done[i] = vals.covered[i] ? 0 : 1;
  for (let ring = 0; ring < 4; ring++) {
    const acc = new Float32Array(vals.n * 4);
    const accF = new Float32Array(vals.n * 3);
    const cnt = new Uint16Array(vals.n);
    for (let t = 0; t + 2 < idx.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const i = idx[t + e] ?? 0;
        if (done[i]) continue;
        for (let f = 1; f < 3; f++) {
          const j = idx[t + ((e + f) % 3)] ?? 0;
          if (!done[j]) continue;
          for (let c = 0; c < 4; c++) acc[i * 4 + c] = (acc[i * 4 + c] ?? 0) + (V[j * 4 + c] ?? 0);
          for (let c = 0; c < 3; c++) accF[i * 3 + c] = (accF[i * 3 + c] ?? 0) + (vals.f[j * 3 + c] ?? 0);
          cnt[i] = (cnt[i] ?? 0) + 1;
        }
      }
    }
    let any = false;
    for (let i = 0; i < vals.n; i++) {
      const k = cnt[i] ?? 0;
      if (done[i] || !k) continue;
      for (let c = 0; c < 3; c++) V[i * 4 + c] = (acc[i * 4 + c] ?? 0) / k;
      for (let c = 0; c < 3; c++) vals.f[i * 3 + c] = (accF[i * 3 + c] ?? 0) / k;
      V[i * 4 + 3] = ((acc[i * 4 + 3] ?? 0) / k) * 0.8;
      done[i] = 2;
      any = true;
    }
    for (let i = 0; i < vals.n; i++) if (done[i] === 2) done[i] = 1;
    if (!any) break;
  }
}

/**
 * Bakes every target of a freshly built region (`bakeTargets`). Each mesh is split to the base density (`BAKE_PARAMS.tess`)
 * and traced; then, round by round, triangles the bake changes across are split again and their new vertices traced
 * (adaptive: contact shadows and light edges get vertices, flat open areas do not). Every split pass is recorded so the
 * runtime repeats it exactly (`Refiner.replay`). Values are quantized to RGBA8 (RGB = sqrt(bounce / max), A = AO).
 */
export async function computeBake(root: THREE.Object3D, lights: TraceLight[], meta: { region: string; time: string }, onProgress?: (k: number) => Promise<void> | void, look: BakeLookTweak = {}): Promise<ComputeOut> {
  const layout = layoutHash(root);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const tracer = buildTracer(bakeOccluders(root), lights.filter((l) => !l.fill), toRoot);
  // P2B-104 bake fills: direct light at the vertex itself (shadow rays, no knee, no bounce), through the same BVH.
  const fills = lights.filter((l) => l.fill);
  const fillTracer: Tracer | null = fills.length ? { ...tracer, lights: fills, cache: new Map(), knee: 0, lightHue: false } : null;
  tracer.knee = BAKE_PARAMS.bounceKnee;
  tracer.lightHue = BAKE_PARAMS.lightHue;
  tracer.lightClear = BAKE_PARAMS.lightClear;
  const set = cosineSet(BAKE_PARAMS.rays);
  const t0 = performance.now();
  const per: Array<{ name: string; vals: Values; passes: number[][] }> = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const nm = new THREE.Matrix3();
  let verts = 0;
  let aoSum = 0;
  let added = 0;
  let rounds = 0;
  let bounceRef = 1e-4;
  const trace = (r: Refiner, vals: Values, from: number): void => {
    const P = r.positions;
    const N = r.attribute('normal') as Float64Array;
    for (let i = from; i < r.vertexCount; i++) {
      p.set(P[i * 3] ?? 0, P[i * 3 + 1] ?? 0, P[i * 3 + 2] ?? 0).applyMatrix4(m);
      n.set(N[i * 3] ?? 0, N[i * 3 + 1] ?? 0, N[i * 3 + 2] ?? 1).applyMatrix3(nm).normalize();
      const g = gather(tracer, set, p, n, spinAt(p.x, p.y, p.z), BAKE_PARAMS.aoRadius, BAKE_PARAMS.far, false);
      vals.push(g, fillTracer ? directAt(fillTracer, p, n).clone() : null);
    }
  };
  // The AO a triangle's middle really has (big triangles only: a small prop in the middle of a wide floor triangle).
  const centreAo = (r: Refiner, a: number, b: number, c: number): number => {
    const P = r.positions;
    const N = r.attribute('normal') as Float64Array;
    p.set(((P[a * 3] ?? 0) + (P[b * 3] ?? 0) + (P[c * 3] ?? 0)) / 3, ((P[a * 3 + 1] ?? 0) + (P[b * 3 + 1] ?? 0) + (P[c * 3 + 1] ?? 0)) / 3, ((P[a * 3 + 2] ?? 0) + (P[b * 3 + 2] ?? 0) + (P[c * 3 + 2] ?? 0)) / 3).applyMatrix4(m);
    n.set((N[a * 3] ?? 0) + (N[b * 3] ?? 0) + (N[c * 3] ?? 0), (N[a * 3 + 1] ?? 0) + (N[b * 3 + 1] ?? 0) + (N[c * 3 + 1] ?? 0), (N[a * 3 + 2] ?? 0) + (N[b * 3 + 2] ?? 0) + (N[c * 3 + 2] ?? 0)).applyMatrix3(nm).normalize();
    return gather(tracer, set, p, n, spinAt(p.x, p.y, p.z), BAKE_PARAMS.aoRadius, BAKE_PARAMS.far, false).ao;
  };
  const minEdge2 = BAKE_PARAMS.minEdge * BAKE_PARAMS.minEdge;
  const e2 = new Float64Array(3);
  // Base density for every target, traced.
  const work: Array<{ mesh: THREE.Mesh; r: Refiner; vals: Values; tri0: number; m: THREE.Matrix4; nm: THREE.Matrix3 }> = [];
  for (const [k, mesh] of layout.targets.entries()) {
    m.multiplyMatrices(toRoot, mesh.matrixWorld);
    nm.getNormalMatrix(m);
    const r = new Refiner(mesh.geometry).record();
    const tri0 = r.triangleCount;
    while (r.passWide(bakeTessOf(mesh))) {
      /* base density */
    }
    const vals = new Values();
    trace(r, vals, 0);
    for (let i = 0; i < vals.n; i++) if (!vals.covered[i]) bounceRef = Math.max(bounceRef, lum(vals.v[i * 4] ?? 0, vals.v[i * 4 + 1] ?? 0, vals.v[i * 4 + 2] ?? 0));
    work.push({ mesh, r, vals, tri0, m: m.clone(), nm: nm.clone() });
    await onProgress?.((k + 1) / layout.targets.length / 2);
  }
  added = work.reduce((s0, w) => s0 + w.r.triangleCount - w.tri0, 0);
  // P5-056: the targets' own group budgets (`bakeBudgetOf`): what each group has added so far.
  const budgets = work.map((w) => bakeBudgetOf(w.mesh));
  const groupAdded = new Map<string, number>();
  for (const [wi, w] of work.entries()) {
    const b = budgets[wi];
    if (b) groupAdded.set(b.group, (groupAdded.get(b.group) ?? 0) + w.r.triangleCount - w.tri0);
  }
  // Rounds: every triangle the bake changes across is a candidate (score: the change times its size); the worst go first
  // until the triangle budget is spent. A bisection adds one triangle, plus about one more for its neighbour.
  for (let round = 0; round < BAKE_PARAMS.maxRounds; round++) {
    const cands: Array<{ w: number; t: number; score: number }> = [];
    for (const [wi, w] of work.entries()) {
      m.copy(w.m);
      nm.copy(w.nm);
      const r = w.r;
      const vals = w.vals;
      const P = r.positions;
      const idx = r.idx;
      const V = vals.v;
      const F = vals.f;
      const s = (i: number): number => Math.sqrt((lum(V[i * 4] ?? 0, V[i * 4 + 1] ?? 0, V[i * 4 + 2] ?? 0) + fillValue(lum(F[i * 3] ?? 0, F[i * 3 + 1] ?? 0, F[i * 3 + 2] ?? 0), bounceRef, look)) / bounceRef);
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] ?? 0;
        const b = idx[t + 1] ?? 0;
        const c = idx[t + 2] ?? 0;
        if (vals.covered[a] && vals.covered[b] && vals.covered[c]) continue;
        const d = (i: number, j: number): number => ((P[i * 3] ?? 0) - (P[j * 3] ?? 0)) ** 2 + ((P[i * 3 + 1] ?? 0) - (P[j * 3 + 1] ?? 0)) ** 2 + ((P[i * 3 + 2] ?? 0) - (P[j * 3 + 2] ?? 0)) ** 2;
        e2[0] = d(a, b);
        e2[1] = d(b, c);
        e2[2] = d(c, a);
        const long2 = Math.max(e2[0] ?? 0, e2[1] ?? 0, e2[2] ?? 0);
        if (long2 <= minEdge2) continue;
        const aoA = V[a * 4 + 3] ?? 1;
        const aoB = V[b * 4 + 3] ?? 1;
        const aoC = V[c * 4 + 3] ?? 1;
        let err = (Math.max(aoA, aoB, aoC) - Math.min(aoA, aoB, aoC)) / BAKE_PARAMS.aoTol;
        const sa = s(a);
        const sb = s(b);
        const sc = s(c);
        err = Math.max(err, (Math.max(sa, sb, sc) - Math.min(sa, sb, sc)) / BAKE_PARAMS.bounceTol);
        if (err <= 1 && round === 0 && long2 > 0.15 * 0.15) err = Math.abs(centreAo(r, a, b, c) - (aoA + aoB + aoC) / 3) / BAKE_PARAMS.aoTol;
        if (err <= 1) continue;
        // What the rat's camera sees most: the floor and the lower walls go first, the vault last.
        const me = m.elements;
        const y = ((me[1] ?? 0) * ((P[a * 3] ?? 0) + (P[b * 3] ?? 0) + (P[c * 3] ?? 0)) + (me[5] ?? 1) * ((P[a * 3 + 1] ?? 0) + (P[b * 3 + 1] ?? 0) + (P[c * 3 + 1] ?? 0)) + (me[9] ?? 0) * ((P[a * 3 + 2] ?? 0) + (P[b * 3 + 2] ?? 0) + (P[c * 3 + 2] ?? 0))) / 3 + (me[13] ?? 0);
        cands.push({ w: wi, t: t / 3, score: err * Math.sqrt(long2) * (y < 0.8 ? 1 : 0.35) });
      }
    }
    const room = Math.floor((BAKE_PARAMS.maxAddedTriangles - added) / 2.2);
    if (!cands.length || room <= 0) break;
    cands.sort((x, y) => y.score - x.score || x.w - y.w || x.t - y.t);
    // A group past its budget takes no more (its room is counted like the region's: about 2.2 triangles a bisection).
    const groupRoom = new Map<string, number>();
    for (const b of budgets) if (b && !groupRoom.has(b.group)) groupRoom.set(b.group, Math.floor((b.max - (groupAdded.get(b.group) ?? 0)) / 2.2));
    const take: typeof cands = [];
    for (const c of cands) {
      if (take.length >= room) break;
      const b = budgets[c.w];
      if (b) {
        const left = groupRoom.get(b.group) ?? 0;
        if (left <= 0) continue;
        groupRoom.set(b.group, left - 1);
      }
      take.push(c);
    }
    if (!take.length) break;
    rounds = round + 1;
    for (const [wi, w] of work.entries()) {
      const list = take.filter((c) => c.w === wi).map((c) => c.t).sort((x, y) => x - y);
      if (!list.length) continue;
      m.copy(w.m);
      nm.copy(w.nm);
      const before = w.r.vertexCount;
      const triBefore = w.r.triangleCount;
      w.r.passMarked(list);
      added += w.r.triangleCount - triBefore;
      const b = budgets[wi];
      if (b) groupAdded.set(b.group, (groupAdded.get(b.group) ?? 0) + w.r.triangleCount - triBefore);
      trace(w.r, w.vals, before);
    }
    await onProgress?.(0.5 + (round + 1) / BAKE_PARAMS.maxRounds / 2);
  }
  // Covered vertices (under a prop's foot, inside a wall) are never seen, but their AO of zero would bleed along every
  // triangle edge into the visible floor as dark spikes: they take the mean of their visible neighbours instead, a little
  // darker (the floor right under a rim is in its shade).
  for (const w of work) fillCovered(w.r.idx, w.vals);
  for (const w of work) {
    for (let i = 0; i < w.vals.n; i++) aoSum += w.vals.v[i * 4 + 3] ?? 1;
    verts += w.vals.n;
    per.push({ name: w.mesh.name, vals: w.vals, passes: w.r.passes ?? [] });
  }
  let bounceMax = 1e-4;
  for (const { vals } of per) for (let i = 0; i < vals.n * 4; i++) if (i % 4 !== 3) bounceMax = Math.max(bounceMax, vals.v[i] ?? 0);
  bounceMax = Math.round(bounceMax * 1e4) / 1e4;
  const rgba = new Uint8Array(verts * 4);
  let o = 0;
  for (const { vals } of per) {
    const V = vals.v;
    const F = vals.f;
    for (let i = 0, q = 0; i < vals.n * 4; i += 4, q += 3) {
      // The bounce alone sets bounceMax (a fill never rescales the rest of the room); a fill on top clamps at it.
      for (let c = 0; c < 3; c++) rgba[o + c] = Math.round(Math.min(1, Math.sqrt(Math.max(0, ((V[i + c] ?? 0) + fillValue(F[q + c] ?? 0, bounceMax, look)) / bounceMax))) * 255);
      rgba[o + 3] = Math.round(Math.min(1, Math.max(0, V[i + 3] ?? 1)) * 255);
      o += 4;
    }
  }
  const bakeMs = Math.round(performance.now() - t0);
  const header: BakeHeader = {
    v: BAKE_VERSION,
    region: meta.region,
    time: meta.time,
    hash: layout.hash,
    rays: BAKE_PARAMS.rays,
    aoRadius: BAKE_PARAMS.aoRadius,
    far: BAKE_PARAMS.far,
    tess: BAKE_PARAMS.tess,
    bounceMax,
    meshes: per.map((x) => ({ name: x.name, verts: x.vals.n, passes: x.passes.length })),
    verts,
    command: bakeCommand(meta.region, meta.time),
    lights: lights.length,
  };
  return {
    header,
    splits: per.map((x) => x.passes),
    rgba,
    stats: { tracerTriangles: tracer.triangles, tracerMs: Math.round(tracer.buildMs), rays: tracer.rays, bakeMs, meanAo: verts ? Math.round((aoSum / verts) * 1000) / 1000 : 1, lights: lights.length, addedTriangles: added, rounds },
  };
}

// ---- P2B-007 character probes: a grid of ambient cubes over the region (`probeData.ts`), traced with the same rays.

/** Opaque, shown, non skinned meshes of a region (whatever is tagged or not): what a probe's rays can hit. */
export function probeOccluders(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (/puddle|water|flood|rain|splash|drip|haze|glow|beam|steam|smoke|mote|cone/i.test(m.name)) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!mat || (mat.transparent && mat.opacity < 0.6) || mat.blending === THREE.AdditiveBlending || !mat.depthWrite || !mat.visible) return;
    if (!m.geometry.getAttribute('position')) return;
    if (!shownForTrace(m, root.parent)) return;
    out.push(m);
  });
  return out;
}

const pdL = new THREE.Vector3();
const pdFrom = new THREE.Vector3();
const pdOut = new THREE.Vector3();

/**
 * Direct light of the practicals at a probe (three's units, soft kneed per light like `directAt`), where a light the shadow
 * ray finds blocked still gives `floor` of its light: the game draws these point lights without shadows, so a character
 * behind a wall from a lamp is still lit by it, only less than in its open pool. Not cached (one call per probe face).
 */
export function probeDirect(t: Tracer, p: THREE.Vector3, n: THREE.Vector3, floor: number): THREE.Vector3 {
  const e = pdOut.set(0, 0, 0);
  const from = pdFrom.copy(p).addScaledVector(n, 0.003);
  for (const l of t.lights) {
    let ndl: number;
    let fall = 1;
    let dist = 30;
    const L = pdL;
    if (l.sun) {
      L.copy(l.sun);
      ndl = n.dot(L);
    } else {
      L.copy(l.pos).sub(p);
      dist = L.length();
      if (l.cutoff > 0 && dist >= l.cutoff) continue;
      L.divideScalar(dist);
      ndl = n.dot(L);
      fall = 1 / Math.max(Math.pow(dist, l.decay), 0.01);
      if (l.cutoff > 0) fall *= Math.pow(Math.min(1, Math.max(0, 1 - Math.pow(dist / l.cutoff, 4))), 2);
      if (l.spot) {
        const c = -L.dot(l.spot.dir);
        const x = Math.min(1, Math.max(0, (c - l.spot.coneCos) / Math.max(1e-4, l.spot.penCos - l.spot.coneCos)));
        fall *= x * x * (3 - 2 * x);
      }
    }
    if (ndl <= 0 || fall <= 1e-4) continue;
    const vis = occluded(t, from, L, dist - t.lightClear) ? floor : 1;
    let k = 1;
    if (t.knee > 0) k = t.knee / (t.knee + lum(l.col.x, l.col.y, l.col.z) * fall * ndl);
    e.x += l.col.x * fall * ndl * k * vis;
    e.y += l.col.y * fall * ndl * k * vis;
    e.z += l.col.z * fall * ndl * k * vis;
  }
  return e;
}

export interface ProbeComputeOut {
  header: ProbeHeader;
  bytes: Uint8Array;
  stats: { probes: number; filled: number; occluders: number; tracerTriangles: number; tracerMs: number; rays: number; bakeMs: number; lights: number };
}

const PROBE_FACES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

/**
 * Traces the probe grid of a freshly built region: per probe, per cube face, AO (floors under the probe do not occlude:
 * the hemisphere's ground colour is already that bounce) and one bounce of the practicals in their own hue, plus the direct
 * light of the practicals at the probe (the mean over the faces, shadow rays). Probes inside solid geometry take the mean of
 * their free neighbours. Quantized as the file stores it (sqrt of the share of the max).
 */
export async function computeProbes(
  root: THREE.Object3D,
  built: { colliders: Parameters<typeof probeGridFor>[1]; groundY: number },
  lights: TraceLight[],
  meta: { region: string; time: string },
  onProgress?: (k: number) => Promise<void> | void,
): Promise<ProbeComputeOut> {
  const spec = probeGridFor(meta.region, built.colliders, built.groundY);
  if (!spec) throw new Error(`${meta.region} has no colliders to place a probe grid`);
  const hash = probeHash(root, built.colliders, spec);
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const occ = probeOccluders(root);
  const tracer = buildTracer(occ, lights.filter((l) => !l.fill), toRoot);
  tracer.knee = PROBE_PARAMS.knee;
  tracer.lightHue = true;
  tracer.lightClear = PROBE_PARAMS.lightClear;
  const set = cosineSet(PROBE_PARAMS.rays);
  const [nx, ny, nz] = spec.dims;
  const count = nx * ny * nz;
  const faces = new Float32Array(count * 24);
  const direct = new Float32Array(count * 3);
  const bad = new Uint8Array(count);
  const p = new THREE.Vector3();
  const t0 = performance.now();
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++)
      for (let ix = 0; ix < nx; ix++) {
        const pi = ix + nx * (iy + ny * iz);
        p.set(spec.origin[0] + ix * spec.step[0], spec.origin[1] + iy * spec.step[1], spec.origin[2] + iz * spec.step[2]);
        let inside = 0;
        for (const [f, n] of PROBE_FACES.entries()) {
          const g = gather(tracer, set, p, n, spinAt(p.x, p.y, p.z) + f, PROBE_PARAMS.aoRadius, PROBE_PARAMS.far, true);
          inside += g.inside;
          const o = (pi * 6 + f) * 4;
          faces[o] = g.bounce.x;
          faces[o + 1] = g.bounce.y;
          faces[o + 2] = g.bounce.z;
          faces[o + 3] = g.ao;
          const d = probeDirect(tracer, p, n, PROBE_PARAMS.shadowFloor);
          direct[pi * 3] = (direct[pi * 3] ?? 0) + d.x / 6;
          direct[pi * 3 + 1] = (direct[pi * 3 + 1] ?? 0) + d.y / 6;
          direct[pi * 3 + 2] = (direct[pi * 3 + 2] ?? 0) + d.z / 6;
        }
        if (inside / 6 > 0.3) bad[pi] = 1;
      }
    await onProgress?.((iz + 1) / nz);
  }
  // Probes inside solid geometry (a wall, a crate) take the mean of their free neighbours, a few rings inward.
  let filled = 0;
  for (let i = 0; i < count; i++) filled += bad[i] ?? 0;
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
  for (let round = 0; round < 6; round++) {
    let any = false;
    const next = bad.slice();
    for (let iz = 0; iz < nz; iz++)
      for (let iy = 0; iy < ny; iy++)
        for (let ix = 0; ix < nx; ix++) {
          const pi = ix + nx * (iy + ny * iz);
          if (!bad[pi]) continue;
          const acc = new Float32Array(27);
          let k = 0;
          for (const [dx, dy, dz] of N6) {
            const x = ix + dx;
            const y = iy + dy;
            const z = iz + dz;
            if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
            const q = x + nx * (y + ny * z);
            if (bad[q]) continue;
            for (let j = 0; j < 24; j++) acc[j] = (acc[j] ?? 0) + (faces[q * 24 + j] ?? 0);
            for (let j = 0; j < 3; j++) acc[24 + j] = (acc[24 + j] ?? 0) + (direct[q * 3 + j] ?? 0);
            k++;
          }
          if (!k) continue;
          for (let j = 0; j < 24; j++) faces[pi * 24 + j] = (acc[j] ?? 0) / k;
          for (let j = 0; j < 3; j++) direct[pi * 3 + j] = (acc[24 + j] ?? 0) / k;
          next[pi] = 0;
          any = true;
        }
    bad.set(next);
    if (!any) break;
  }
  let bounceMax = 1e-4;
  let directMax = 1e-4;
  for (let i = 0; i < count * 24; i++) if (i % 4 !== 3) bounceMax = Math.max(bounceMax, faces[i] ?? 0);
  for (let i = 0; i < count * 3; i++) directMax = Math.max(directMax, direct[i] ?? 0);
  bounceMax = Math.round(bounceMax * 1e4) / 1e4;
  directMax = Math.round(directMax * 1e4) / 1e4;
  const bytes = new Uint8Array(count * PROBE_STRIDE);
  const q = (v: number, max: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, v / max))) * 255);
  for (let i = 0; i < count; i++) {
    const o = i * PROBE_STRIDE;
    for (let f = 0; f < 6; f++) {
      for (let c = 0; c < 3; c++) bytes[o + f * 4 + c] = q(faces[(i * 6 + f) * 4 + c] ?? 0, bounceMax);
      bytes[o + f * 4 + 3] = Math.round(Math.min(1, Math.max(0, faces[(i * 6 + f) * 4 + 3] ?? 1)) * 255);
    }
    for (let c = 0; c < 3; c++) bytes[o + 24 + c] = q(direct[i * 3 + c] ?? 0, directMax);
  }
  const header: ProbeHeader = {
    v: PROBE_VERSION,
    region: meta.region,
    time: meta.time,
    hash,
    origin: spec.origin,
    step: spec.step,
    dims: spec.dims,
    bounceMax,
    directMax,
    rays: PROBE_PARAMS.rays,
    filled,
    command: probeCommand(meta.region, meta.time),
    lights: tracer.lights.length,
  };
  return { header, bytes, stats: { probes: count, filled, occluders: occ.length, tracerTriangles: tracer.triangles, tracerMs: Math.round(tracer.buildMs), rays: tracer.rays, bakeMs: Math.round(performance.now() - t0), lights: tracer.lights.length } };
}
