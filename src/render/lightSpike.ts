import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { N8AOPostPass } from 'n8ao';
import { EffectPass, NormalPass, SSAOEffect, type Pass } from 'postprocessing';
import type { PostStack } from './post';
import { patchOccluderMaterial } from './occluderDither';
import { tessellate } from './tessellate';

/**
 * P2B-004 lighting spike (debug only). Never imported by game code: `region('lightSpike', {op, ...})` loads it on demand
 * and `harness/bin/lightspike.mjs` drives it. It puts each candidate method on the live region so its GPU cost, build
 * time, memory and file size can be measured on the same frame:
 *
 *  - `ao`: screen-space AO in the post stack, `kind` 'n8ao' (N8AOPostPass, depth only) or 'pmndrs' (SSAOEffect with a
 *    NormalPass), `half` for half resolution, 'off' to remove it.
 *  - `bake`: AO and one bounce of the region's practical lights per vertex of the merged static meshes, traced with
 *    three-mesh-bvh through every opaque mesh, stored as a normalized RGBA8 attribute and applied to the indirect light.
 *    `tess` (m) first splits those meshes to that edge length (the detail a lightmap with that texel would give: the
 *    option (c) preview). `unbake` restores the meshes.
 *  - `probes`: a grid of ambient cubes (6 faces of AO plus bounce) over the region, sampled at the rat each frame and
 *    applied to the fur's indirect light. `unprobes` removes it.
 *  - `lightmap`: the numbers of option (c) estimated from the baked surface area.
 *  - `export`: the quantized bake and probe data (base64) for file size checks.
 *
 * Nothing here feeds the light gem: `systems/light.ts` samples the light sources, never materials or vertex data.
 */
export interface SpikeCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  root: THREE.Object3D;
  rat: THREE.SkinnedMesh | null;
  post: PostStack | null;
  region: string;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

// ---- Tracer: one BVH over every opaque mesh of the region, with a per vertex albedo and the region's lights.

interface SpikeLight {
  pos: THREE.Vector3;
  col: THREE.Vector3;
  cutoff: number;
  decay: number;
  /** Spot: direction the cone points, cos of the cone and of the penumbra start. */
  spot: { dir: THREE.Vector3; coneCos: number; penCos: number } | null;
  /** Directional: unit vector toward the light. */
  sun: THREE.Vector3 | null;
}

interface Tracer {
  root: THREE.Object3D;
  bvh: MeshBVH;
  albedo: Float32Array;
  lights: SpikeLight[];
  bounds: THREE.Box3;
  triangles: number;
  buildMs: number;
  cache: Map<number, THREE.Vector3>;
  rays: number;
}

let tracer: Tracer | null = null;

function worldVisible(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

const texAvg = new Map<string, THREE.Color>();
function textureAverage(tex: THREE.Texture): THREE.Color {
  const hit = texAvg.get(tex.uuid);
  if (hit) return hit;
  const out = new THREE.Color(0.5, 0.5, 0.5);
  const img = tex.image as CanvasImageSource | { data?: unknown } | null;
  try {
    if (img && !(img as { data?: unknown }).data) {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(img as CanvasImageSource, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data;
        let r = 0;
        let gg = 0;
        let b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i] ?? 0;
          gg += d[i + 1] ?? 0;
          b += d[i + 2] ?? 0;
        }
        const n = (d.length / 4) * 255;
        out.setRGB(r / n, gg / n, b / n, tex.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace);
      }
    }
  } catch {
    /* a texture we cannot read: grey */
  }
  texAvg.set(tex.uuid, out);
  return out;
}

function albedoOf(m: THREE.Material): THREE.Color {
  const x = m as THREE.MeshStandardMaterial;
  if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial || (m as THREE.ShaderMaterial).isShaderMaterial) return new THREE.Color(0, 0, 0);
  const c = x.color ? x.color.clone() : new THREE.Color(0.5, 0.5, 0.5);
  if (x.map) c.multiply(textureAverage(x.map));
  return c;
}

function isOccluder(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return false;
  const mat = Array.isArray(m.material) ? m.material[0] : m.material;
  if (!mat) return false;
  if (mat.transparent && mat.opacity < 0.6) return false;
  if (mat.blending === THREE.AdditiveBlending || !mat.depthWrite) return false;
  return worldVisible(m);
}

function collectLights(scene: THREE.Scene, rat: THREE.Object3D | null): SpikeLight[] {
  const out: SpikeLight[] = [];
  const underRat = (o: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === rat) return true;
    return false;
  };
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const l = o as THREE.Light;
    if (!l.isLight || !worldVisible(l) || l.intensity <= 0 || underRat(l)) return;
    const col = new THREE.Vector3(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    const pos = l.getWorldPosition(new THREE.Vector3());
    const pl = l as THREE.PointLight;
    if ((l as THREE.PointLight).isPointLight || (l as THREE.SpotLight).isSpotLight) {
      // Follow fill and rim (decay 1.625 marker, lightingRig.ts) light only the rat: not a world source.
      if (Math.abs(pl.decay - 1.625) < 1e-6) return;
      let spot: SpikeLight['spot'] = null;
      const sl = l as THREE.SpotLight;
      if (sl.isSpotLight) {
        const tgt = sl.target.getWorldPosition(new THREE.Vector3());
        spot = { dir: tgt.sub(pos).normalize(), coneCos: Math.cos(sl.angle), penCos: Math.cos(sl.angle * (1 - sl.penumbra)) };
      }
      out.push({ pos, col, cutoff: pl.distance, decay: pl.decay, spot, sun: null });
    } else if ((l as THREE.DirectionalLight).isDirectionalLight) {
      const dl = l as THREE.DirectionalLight;
      const sun = pos.clone().sub(dl.target.getWorldPosition(new THREE.Vector3())).normalize();
      out.push({ pos, col, cutoff: 0, decay: 0, spot: null, sun });
    }
  });
  return out;
}

function buildTracer(ctx: SpikeCtx): Tracer {
  if (tracer && tracer.root === ctx.root) return tracer;
  const t0 = performance.now();
  ctx.root.updateMatrixWorld(true);
  const parts: Array<{ mesh: THREE.Mesh; matrix: THREE.Matrix4 }> = [];
  let nv = 0;
  let ni = 0;
  ctx.root.traverse((o) => {
    if (!isOccluder(o)) return;
    const g = o.geometry;
    const pos = g.getAttribute('position');
    if (!pos) return;
    const count = g.index ? g.index.count : pos.count;
    const im = o as THREE.InstancedMesh;
    const inst = im.isInstancedMesh ? im.count : 1;
    for (let i = 0; i < inst; i++) {
      const matrix = new THREE.Matrix4();
      if (im.isInstancedMesh) {
        im.getMatrixAt(i, matrix);
        matrix.premultiply(o.matrixWorld);
      } else matrix.copy(o.matrixWorld);
      parts.push({ mesh: o, matrix });
      nv += pos.count;
      ni += count - (count % 3);
    }
  });
  const P = new Float32Array(nv * 3);
  const A = new Float32Array(nv * 3);
  const I = new Uint32Array(ni);
  const v = new THREE.Vector3();
  let vo = 0;
  let io = 0;
  for (const { mesh, matrix } of parts) {
    const g = mesh.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const mat = Array.isArray(mesh.material) ? (mesh.material[0] as THREE.Material) : mesh.material;
    const alb = albedoOf(mat);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      P[(vo + i) * 3] = v.x;
      P[(vo + i) * 3 + 1] = v.y;
      P[(vo + i) * 3 + 2] = v.z;
      A[(vo + i) * 3] = alb.r;
      A[(vo + i) * 3 + 1] = alb.g;
      A[(vo + i) * 3 + 2] = alb.b;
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
  tracer = {
    root: ctx.root,
    bvh,
    albedo: A,
    lights: collectLights(ctx.scene, ctx.rat),
    bounds: geo.boundingBox ?? new THREE.Box3(),
    triangles: ni / 3,
    buildMs: performance.now() - t0,
    cache: new Map(),
    rays: 0,
  };
  return tracer;
}

// ---- Sampling.

/** Cosine weighted directions in tangent space (z up), Hammersley points: deterministic, stratified. */
function cosineSet(n: number): Float32Array {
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
function directAt(t: Tracer, p: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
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
    if (occluded(t, from, L, dist - 0.02)) continue;
    e.x += l.col.x * fall * ndl;
    e.y += l.col.y * fall * ndl;
    e.z += l.col.z * fall * ndl;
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
 * AO and one bounce at `p` around `n`: `rays` cosine rays (rotated by `spin` round the normal), occlusion within
 * `radius` (linear fade), bounce from every front face hit within `far`. `floorsOccludeNot`: up facing hits below the
 * point do not occlude (character probes: the floor is already the hemisphere's ground colour).
 */
function gather(t: Tracer, set: Float32Array, p: THREE.Vector3, n: THREE.Vector3, spin: number, radius: number, far: number, floorsOccludeNot: boolean): GatherOut {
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
    bounce.x += e.x * (t.albedo[vi] ?? 0);
    bounce.y += e.y * (t.albedo[vi + 1] ?? 0);
    bounce.z += e.z * (t.albedo[vi + 2] ?? 0);
  }
  return { ao: Math.max(0, 1 - occ / nr), bounce: bounce.divideScalar(nr), inside: inside / nr };
}

// ---- Option (b): vertex bake on the merged static meshes.

interface BakeState {
  meshes: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }>;
  data: Uint8Array;
  bounceMax: number;
  uniforms: { spikeBounceMax: THREE.IUniform<number>; spikeAoAmt: THREE.IUniform<number>; spikeBounceAmt: THREE.IUniform<number> };
  clones: Map<THREE.Material, THREE.Material>;
}
let bake: BakeState | null = null;

function patchBaked(src: THREE.Material, u: BakeState['uniforms'], clones: Map<THREE.Material, THREE.Material>): THREE.Material {
  const have = clones.get(src);
  if (have) return have;
  const m = src.clone();
  clones.set(src, m);
  const lit = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial;
  if (!lit) return m;
  m.onBeforeCompile = (sh): void => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 spikeBake;\nvarying vec4 vSpikeBake;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpikeBake = spikeBake;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSpikeBake;\nuniform float spikeBounceMax;\nuniform float spikeAoAmt;\nuniform float spikeBounceAmt;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float spkAo = mix(1.0, vSpikeBake.a, spikeAoAmt);
        reflectedLight.indirectDiffuse *= spkAo;
        reflectedLight.indirectSpecular *= spkAo;
        reflectedLight.indirectDiffuse += vSpikeBake.rgb * vSpikeBake.rgb * spikeBounceMax * spikeBounceAmt * BRDF_Lambert(material.diffuseColor);`,
      );
  };
  m.customProgramCacheKey = (): string => 'spike_bake_v1';
  patchOccluderMaterial(m);
  return m;
}

function doBake(ctx: SpikeCtx, a: Record<string, unknown>): unknown {
  undoBake();
  const t = buildTracer(ctx);
  const rays = Math.max(4, Math.min(256, Number(a['rays'] ?? 24)));
  const radius = Number(a['aoRadius'] ?? 0.3);
  const far = Number(a['far'] ?? 2.5);
  const tess = Number(a['tess'] ?? 0);
  // Default: every static lit opaque mesh of the region (walls, floor, merged statics, prop batches); `match` narrows it
  // by name (e.g. `^den_static:` for the merged statics alone). Water, puddles and instanced or skinned meshes are left out.
  const match = a['match'] ? new RegExp(String(a['match'])) : null;
  const lit = (mm: THREE.Material): boolean => (mm as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mm as THREE.MeshLambertMaterial).isMeshLambertMaterial || (mm as THREE.MeshPhongMaterial).isMeshPhongMaterial;
  const set = cosineSet(rays);
  const targets: THREE.Mesh[] = [];
  ctx.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!isOccluder(m) || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (match ? !match.test(m.name) : /puddle|water|flood|rain|splash/i.test(m.name)) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (mat && lit(mat) && m.geometry.getAttribute('normal')) targets.push(m);
  });
  const t0 = performance.now();
  const raysBefore = t.rays;
  let tessMs = 0;
  let verts = 0;
  let area = 0;
  let triangles = 0;
  const per: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry; vals: Float32Array }> = [];
  let bounceMax = 1e-4;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  for (const mesh of targets) {
    // Always a copy: geometry can be shared between meshes, and each mesh gets its own baked values.
    let geo = mesh.geometry.clone();
    if (tess > 0) {
      const ts = performance.now();
      const plain = geo;
      geo = tessellate(plain, tess);
      plain.dispose();
      tessMs += performance.now() - ts;
    }
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!nrm) continue;
    nm.getNormalMatrix(mesh.matrixWorld);
    const vals = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
      const g = gather(t, set, p, n, (i * 2.399963) % (2 * Math.PI), radius, far, false);
      vals[i * 4] = g.bounce.x;
      vals[i * 4 + 1] = g.bounce.y;
      vals[i * 4 + 2] = g.bounce.z;
      vals[i * 4 + 3] = g.ao;
      bounceMax = Math.max(bounceMax, g.bounce.x, g.bounce.y, g.bounce.z);
    }
    const idx = geo.index;
    const tc = idx ? idx.count / 3 : pos.count / 3;
    triangles += tc;
    for (let k = 0; k < tc; k++) {
      const ia = idx ? idx.getX(k * 3) : k * 3;
      const ib = idx ? idx.getX(k * 3 + 1) : k * 3 + 1;
      const ic = idx ? idx.getX(k * 3 + 2) : k * 3 + 2;
      const va = new THREE.Vector3().fromBufferAttribute(pos, ia).applyMatrix4(mesh.matrixWorld);
      const vb = new THREE.Vector3().fromBufferAttribute(pos, ib).applyMatrix4(mesh.matrixWorld);
      const vc = new THREE.Vector3().fromBufferAttribute(pos, ic).applyMatrix4(mesh.matrixWorld);
      area += vb.sub(va).cross(vc.sub(va)).length() / 2;
    }
    verts += pos.count;
    per.push({ mesh, geo, vals });
  }
  const bakeMs = performance.now() - t0 - tessMs;
  // Quantize: RGB = sqrt(bounce / max) (more steps in the darks), A = AO. 4 bytes a vertex.
  const t1 = performance.now();
  const data = new Uint8Array(verts * 4);
  const u = { spikeBounceMax: { value: bounceMax }, spikeAoAmt: { value: Number(a['aoAmt'] ?? 1) }, spikeBounceAmt: { value: Number(a['bounceAmt'] ?? 1) } };
  const clones = new Map<THREE.Material, THREE.Material>();
  const state: BakeState = { meshes: [], data, bounceMax, uniforms: u, clones };
  let off = 0;
  for (const { mesh, geo, vals } of per) {
    const count = vals.length / 4;
    const q = data.subarray(off * 4, (off + count) * 4);
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 3; c++) q[i * 4 + c] = Math.round(Math.sqrt(Math.max(0, (vals[i * 4 + c] ?? 0) / bounceMax)) * 255);
      q[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, vals[i * 4 + 3] ?? 1)) * 255);
    }
    off += count;
    const target = geo;
    target.setAttribute('spikeBake', new THREE.BufferAttribute(q, 4, true));
    state.meshes.push({ mesh, geo: mesh.geometry, mat: mesh.material });
    mesh.geometry = target;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => patchBaked(m, u, clones)) : patchBaked(mesh.material, u, clones);
  }
  const applyMs = performance.now() - t1;
  bake = state;
  return {
    meshes: per.length,
    verts,
    triangles,
    areaM2: r2(area),
    rays,
    aoRadius: radius,
    tess,
    tessMs: Math.round(tessMs),
    tracer: { triangles: t.triangles, buildMs: Math.round(t.buildMs), lights: t.lights.length },
    bakeMs: Math.round(bakeMs),
    raysCast: t.rays - raysBefore,
    applyMs: r2(applyMs),
    bytes: data.byteLength,
    bounceMax: r2(bounceMax),
    meanAo: r2(per.reduce((s, x) => s + x.vals.reduce((ss, v, i) => (i % 4 === 3 ? ss + v : ss), 0), 0) / Math.max(1, verts)),
  };
}

function undoBake(): void {
  if (!bake) return;
  for (const { mesh, geo, mat } of bake.meshes) {
    const baked = mesh.geometry;
    mesh.geometry = geo;
    mesh.material = mat;
    if (baked !== geo) baked.dispose();
  }
  for (const m of bake.clones.values()) m.dispose();
  bake = null;
}

// ---- Option (d): probe grid of ambient cubes for the rat.

interface ProbeState {
  origin: THREE.Vector3;
  step: THREE.Vector3;
  dims: [number, number, number];
  /** 6 faces x RGBA (bounce RGB, AO) per probe, float. */
  vals: Float32Array;
  data: Uint8Array;
  bounceMax: number;
  uniform: THREE.IUniform<THREE.Vector4[]>;
  mat: THREE.Material;
  prev: { obc: THREE.Material['onBeforeCompile']; key: THREE.Material['customProgramCacheKey'] };
  raf: number;
  sampleMs: number;
  samples: number;
}
let probes: ProbeState | null = null;

const FACES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

function sampleProbes(s: ProbeState, at: THREE.Vector3, out: THREE.Vector4[]): void {
  const [nx, ny, nz] = s.dims;
  const fx = Math.min(nx - 1.001, Math.max(0, (at.x - s.origin.x) / s.step.x));
  const fy = Math.min(ny - 1.001, Math.max(0, (at.y - s.origin.y) / s.step.y));
  const fz = Math.min(nz - 1.001, Math.max(0, (at.z - s.origin.z) / s.step.z));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const ty = fy - iy;
  const tz = fz - iz;
  for (const v of out) v.set(0, 0, 0, 0);
  for (let c = 0; c < 8; c++) {
    const dx = c & 1;
    const dy = (c >> 1) & 1;
    const dz = (c >> 2) & 1;
    const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
    const pi = (ix + dx) + nx * ((iy + dy) + ny * (iz + dz));
    for (let f = 0; f < 6; f++) {
      const o = (pi * 6 + f) * 4;
      (out[f] as THREE.Vector4).x += w * (s.vals[o] ?? 0);
      (out[f] as THREE.Vector4).y += w * (s.vals[o + 1] ?? 0);
      (out[f] as THREE.Vector4).z += w * (s.vals[o + 2] ?? 0);
      (out[f] as THREE.Vector4).w += w * (s.vals[o + 3] ?? 1);
    }
  }
}

function doProbes(ctx: SpikeCtx, a: Record<string, unknown>): unknown {
  undoProbes();
  if (!ctx.rat) return { error: 'no rat' };
  const t = buildTracer(ctx);
  const rays = Math.max(4, Math.min(256, Number(a['rays'] ?? 32)));
  const sxz = Number(a['spacing'] ?? 0.5);
  const sy = Number(a['spacingY'] ?? 0.25);
  const yMax = Number(a['yMax'] ?? 1.3);
  const radius = Number(a['aoRadius'] ?? 0.5);
  const b = t.bounds;
  const origin = new THREE.Vector3(b.min.x + 0.1, Math.max(b.min.y, 0) + 0.05, b.min.z + 0.1);
  const dims: [number, number, number] = [Math.max(2, Math.ceil((b.max.x - 0.1 - origin.x) / sxz) + 1), Math.max(2, Math.ceil((Math.min(b.max.y, yMax) - origin.y) / sy) + 1), Math.max(2, Math.ceil((b.max.z - 0.1 - origin.z) / sxz) + 1)];
  const count = dims[0] * dims[1] * dims[2];
  const vals = new Float32Array(count * 24);
  const bad = new Uint8Array(count);
  const set = cosineSet(rays);
  const t0 = performance.now();
  const raysBefore = t.rays;
  const p = new THREE.Vector3();
  let bounceMax = 1e-4;
  for (let iz = 0; iz < dims[2]; iz++)
    for (let iy = 0; iy < dims[1]; iy++)
      for (let ix = 0; ix < dims[0]; ix++) {
        const pi = ix + dims[0] * (iy + dims[1] * iz);
        p.set(origin.x + ix * sxz, origin.y + iy * sy, origin.z + iz * sxz);
        let inside = 0;
        FACES.forEach((n, f) => {
          const g = gather(t, set, p, n, pi * 0.618 + f, radius, 3, true);
          inside += g.inside;
          const o = (pi * 6 + f) * 4;
          vals[o] = g.bounce.x;
          vals[o + 1] = g.bounce.y;
          vals[o + 2] = g.bounce.z;
          vals[o + 3] = g.ao;
          bounceMax = Math.max(bounceMax, g.bounce.x, g.bounce.y, g.bounce.z);
        });
        if (inside / 6 > 0.3) bad[pi] = 1;
      }
  // Probes inside solid geometry take the mean of their valid neighbours (a few rounds).
  let invalid = 0;
  for (let i = 0; i < count; i++) invalid += bad[i] ?? 0;
  for (let round = 0; round < 4; round++) {
    for (let iz = 0; iz < dims[2]; iz++)
      for (let iy = 0; iy < dims[1]; iy++)
        for (let ix = 0; ix < dims[0]; ix++) {
          const pi = ix + dims[0] * (iy + dims[1] * iz);
          if (!bad[pi]) continue;
          const acc = new Float32Array(24);
          let k = 0;
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
            const x = ix + dx;
            const y = iy + dy;
            const z = iz + dz;
            if (x < 0 || y < 0 || z < 0 || x >= dims[0] || y >= dims[1] || z >= dims[2]) continue;
            const q = x + dims[0] * (y + dims[1] * z);
            if (bad[q]) continue;
            for (let j = 0; j < 24; j++) acc[j] = (acc[j] ?? 0) + (vals[q * 24 + j] ?? 0);
            k++;
          }
          if (!k) continue;
          for (let j = 0; j < 24; j++) vals[pi * 24 + j] = (acc[j] ?? 0) / k;
          bad[pi] = 0;
        }
  }
  const bakeMs = performance.now() - t0;
  const data = new Uint8Array(count * 24);
  for (let i = 0; i < count * 6; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(Math.sqrt(Math.max(0, (vals[i * 4 + c] ?? 0) / bounceMax)) * 255);
    data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, vals[i * 4 + 3] ?? 1)) * 255);
  }
  // Runtime uses the quantized values, as a shipped file would.
  for (let i = 0; i < count * 6; i++) {
    for (let c = 0; c < 3; c++) vals[i * 4 + c] = ((data[i * 4 + c] ?? 0) / 255) ** 2 * bounceMax;
    vals[i * 4 + 3] = (data[i * 4 + 3] ?? 255) / 255;
  }
  const mats = Array.isArray(ctx.rat.material) ? ctx.rat.material : [ctx.rat.material];
  const mat = mats[0] as THREE.Material;
  const uniform: THREE.IUniform<THREE.Vector4[]> = { value: FACES.map(() => new THREE.Vector4(0, 0, 0, 1)) };
  const prev = { obc: mat.onBeforeCompile, key: mat.customProgramCacheKey };
  mat.onBeforeCompile = function (sh, r): void {
    prev.obc.call(this, sh, r);
    sh.uniforms['spikeProbe'] = uniform;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 spikeProbe[6];')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 spkN = inverseTransformDirection(normal, viewMatrix);
        vec3 spkN2 = spkN * spkN;
        vec4 spkP = spkN2.x * (spkN.x >= 0.0 ? spikeProbe[0] : spikeProbe[1]) + spkN2.y * (spkN.y >= 0.0 ? spikeProbe[2] : spikeProbe[3]) + spkN2.z * (spkN.z >= 0.0 ? spikeProbe[4] : spikeProbe[5]);
        reflectedLight.indirectDiffuse *= spkP.a;
        reflectedLight.indirectSpecular *= spkP.a;
        reflectedLight.indirectDiffuse += spkP.rgb * BRDF_Lambert(material.diffuseColor);`,
      );
  };
  mat.customProgramCacheKey = function (): string {
    return `${prev.key.call(this)}|spike_probe_v1`;
  };
  mat.needsUpdate = true;
  const state: ProbeState = { origin, step: new THREE.Vector3(sxz, sy, sxz), dims, vals, data, bounceMax, uniform, mat, prev, raf: 0, sampleMs: 0, samples: 0 };
  const at = new THREE.Vector3();
  const rat = ctx.rat;
  const tick = (): void => {
    if (probes !== state) return;
    const s0 = performance.now();
    rat.getWorldPosition(at);
    at.y += 0.05;
    sampleProbes(state, at, uniform.value);
    state.sampleMs += performance.now() - s0;
    state.samples++;
    state.raf = requestAnimationFrame(tick);
  };
  probes = state;
  tick();
  return { probes: count, dims, invalid, rays, spacing: [sxz, sy], aoRadius: radius, bakeMs: Math.round(bakeMs), raysCast: t.rays - raysBefore, bytes: data.byteLength, bounceMax: r2(bounceMax), tracer: { triangles: t.triangles, buildMs: Math.round(t.buildMs), lights: t.lights.length } };
}

function undoProbes(): void {
  if (!probes) return;
  cancelAnimationFrame(probes.raf);
  probes.mat.onBeforeCompile = probes.prev.obc;
  probes.mat.customProgramCacheKey = probes.prev.key;
  probes.mat.needsUpdate = true;
  probes = null;
}

// ---- Option (a): screen-space AO in the post stack.

/**
 * What a lean N8AO would cost (spike measurement only): the stock post pass composites into its own full resolution HDR
 * target and then copies that into the composer's output buffer, and keeps the AO history in RGBA16F. Here the composite
 * goes straight to the output buffer (no copy, the own target freed) and the history is RGBA8.
 */
function leanN8ao(p: N8AOPostPass): void {
  const x = p as unknown as {
    outputTargetInternal: THREE.WebGLRenderTarget;
    accumulationRenderTarget: THREE.WebGLRenderTarget;
    copyQuad: { material: { uniforms: Record<string, { value: unknown }> }; render(r: THREE.WebGLRenderer): void };
    render(r: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget, dt?: number, mask?: boolean): void;
  };
  x.outputTargetInternal.dispose();
  x.accumulationRenderTarget.texture.type = THREE.UnsignedByteType;
  x.accumulationRenderTarget.dispose();
  x.copyQuad = { material: { uniforms: { tDiffuse: { value: null } } }, render: () => undefined };
  const render = x.render.bind(p);
  x.render = (r, input, output, dt, mask): void => {
    x.outputTargetInternal = output;
    render(r, input, output, dt, mask);
  };
}

let aoKind = 'off';
function doAo(ctx: SpikeCtx, a: Record<string, unknown>): unknown {
  const post = ctx.post;
  if (!post) return { error: 'no post stack on this preset' };
  const kind = String(a['kind'] ?? 'off');
  const half = a['half'] === true;
  const t0 = performance.now();
  const size = ctx.renderer.getDrawingBufferSize(new THREE.Vector2());
  let passes: Pass[] = [];
  if (kind === 'n8ao') {
    const p = new N8AOPostPass(ctx.scene, ctx.camera, size.x, size.y);
    p.setQualityMode((String(a['quality'] ?? 'Medium')) as 'Medium');
    p.configuration.aoRadius = Number(a['radius'] ?? 0.08);
    p.configuration.distanceFalloff = Number(a['falloff'] ?? 0.5);
    p.configuration.intensity = Number(a['intensity'] ?? 1.5);
    p.configuration.halfRes = half;
    p.configuration.gammaCorrection = false;
    p.configuration.transparencyAware = false;
    if (a['lean'] === true) leanN8ao(p);
    passes = [p];
  } else if (kind === 'pmndrs') {
    const normal = new NormalPass(ctx.scene, ctx.camera, { resolutionScale: half ? 0.5 : 1 });
    const ssao = new SSAOEffect(ctx.camera, normal.texture, {
      worldDistanceThreshold: 6,
      worldDistanceFalloff: 1,
      worldProximityThreshold: 0.15,
      worldProximityFalloff: 0.05,
      radius: 0.06,
      intensity: Number(a['intensity'] ?? 2),
      samples: 9,
      rings: 7,
      luminanceInfluence: 0.5,
      resolutionScale: half ? 0.5 : 1,
    });
    passes = [normal, new EffectPass(ctx.camera, ssao)];
  }
  post.debugSpikePasses(passes);
  if (kind === 'n8ao' && a['lean'] === true) {
    // The composer answers a pass that needs depth with three depth textures (input, output and a "stable" copy blitted
    // after the render pass each frame). The AO only needs the render pass's own depth: read it directly, drop the other two.
    const c = post.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget; outputBuffer: THREE.WebGLRenderTarget; depthRenderTarget: THREE.WebGLRenderTarget | null };
    c.outputBuffer.depthTexture?.dispose();
    c.outputBuffer.depthTexture = null;
    c.outputBuffer.depthBuffer = false;
    c.outputBuffer.dispose();
    c.depthRenderTarget?.dispose();
    c.depthRenderTarget = null;
    const depth = c.inputBuffer.depthTexture;
    if (depth) for (const p of passes) p.setDepthTexture(depth);
  }
  aoKind = passes.length ? `${kind}${half ? '_half' : ''}` : 'off';
  return { ao: aoKind, createMs: r2(performance.now() - t0), size: [size.x, size.y] };
}

// ---- Option (c): lightmap atlas estimate from the baked surface.

function lightmapEstimate(a: Record<string, unknown>, areaM2: number, msPerRay: number): unknown {
  const texel = Number(a['texel'] ?? 0.025);
  const pack = 0.65;
  const texels = areaM2 / (texel * texel) / pack;
  const edge = 2 ** Math.ceil(Math.log2(Math.sqrt(texels)));
  const rays = Number(a['rays'] ?? 24);
  return {
    texel,
    texels: Math.round(texels),
    atlas: `${edge}x${edge}`,
    gpuMB_rgba16f: r2((edge * edge * 8 * 4) / 3 / 1048576),
    gpuMB_rgbm8: r2((edge * edge * 4 * 4) / 3 / 1048576),
    fileMB_est: r2((texels * 1.2) / 1048576),
    bakeS_est: r2((texels * rays * 1.6 * msPerRay) / 1000),
  };
}

let lastBake: { areaM2: number; msPerRay: number } | null = null;

export async function lightSpike(ctx: SpikeCtx, a: Record<string, unknown>): Promise<unknown> {
  const op = String(a['op'] ?? 'state');
  if (op === 'ao') return doAo(ctx, a);
  if (op === 'bake') {
    const r = doBake(ctx, a) as { areaM2: number; bakeMs: number; raysCast: number };
    lastBake = { areaM2: r.areaM2, msPerRay: r.bakeMs / Math.max(1, r.raysCast) };
    return r;
  }
  if (op === 'unbake') {
    undoBake();
    return true;
  }
  if (op === 'probes') return doProbes(ctx, a);
  if (op === 'unprobes') {
    undoProbes();
    return true;
  }
  if (op === 'probeStats') return probes ? { samples: probes.samples, usPerSample: r2((probes.sampleMs / Math.max(1, probes.samples)) * 1000) } : null;
  if (op === 'lightmap') return lastBake ? lightmapEstimate(a, lastBake.areaM2, lastBake.msPerRay) : { error: 'bake first' };
  if (op === 'export') {
    const b64 = (u: Uint8Array | undefined): string | null => {
      if (!u) return null;
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    return { bake: b64(bake?.data), probes: b64(probes?.data) };
  }
  if (op === 'reset') {
    undoBake();
    undoProbes();
    doAo(ctx, { kind: 'off' });
    tracer = null;
    return true;
  }
  return { ao: aoKind, bake: !!bake, probes: !!probes };
}
