import * as THREE from 'three';
import type { RegionBuildHook } from '../world/region';
import type { QualityPreset } from './quality';
import { bakeCommand, bakeKeyOf, bakeSlot, decodeBake, layoutHash, litMaterial, type BakeFile } from './bakeData';
import { Refiner } from './tessellate';
import { atlasLayoutOk, atlasTexture, buildBakeAtlas, type AtlasTarget, type BakeAtlas } from './bakeAtlas';

/**
 * P2B-006 baked light at runtime: a region build hook (`RegionRuntime.addBuildHook`) that loads the region's bake file for
 * the time of day (`src/data/bake/<region>.<time>.bin`, gzip), checks its layout hash against the fresh build, splits the
 * targets' triangles as the bake tool did (`tessellate.ts` `Refiner`) and puts the data on them as a normalized RGBA8 vertex
 * attribute `bakeLight` (RGB = sqrt(bounce / max), A = AO). The splits are the file's own (the tool records each pass; the
 * runtime replays them without measuring anything), so the build pays only for the new vertices. Every material a bake
 * target draws with is patched in place (one program variant per patched material: no new draw call or texture) to
 * multiply its indirect light by the AO, its direct diffuse a little (`BAKE_LOOK.directAo`, the soft contact shadows), and
 * to add the bounce. Meshes that share a patched material but have no bake (instanced props, decals) get a neutral
 * attribute (no AO, no bounce); P5-085: a lit material no target uses stays plain (it would look the same).
 *
 * P7-145: big flat targets do not draw their splits. The split geometry and its values are rasterized once into a region
 * atlas (`bakeAtlas.ts`) and those targets draw their own unsplit triangles with a `bakeUv` attribute; their materials
 * read the same values from the texture (`bakeAtlas` material flag, program key suffix `a`). The splits' edges cost quad
 * shading on heavy surfaces at a grazing angle (0.06 to 0.18 ms on High). `ATLAS_PICK` says which materials go.
 *
 * Off on Low, with `?bake=0` (A/B shots) and for a time of day or era without a matching file (AO only). P4-026: a file is
 * keyed by its slot (`bakeSlot`: the time, or `past_<time>` in the flashback era). A stale file
 * (the layout changed since the bake) is ignored; `npm test` fails with the command to bake it again. Weather never
 * changes the bake. Nothing here feeds the light gem: `systems/light.ts` samples light sources, never vertex data.
 */

/** How strongly the baked data shades (render only). */
export const BAKE_LOOK = {
  /** Share of the AO applied to direct diffuse light (point lights here cast no shadows, so contact shade comes from this). */
  directAo: 1.0,
  /**
   * Gain on the bounce, times the file's max (P2B-006 tuning in the den at night: below about 20 the colour of a lamp's
   * spill does not read at rat height; 40 lifts the floor by a candle too much).
   */
  bounceGain: 30,
  /** AO contrast: the shader uses AO to this power (contact shade reads at night without darkening open floor). */
  aoPow: 2.0,
  /**
   * Bounce curve: the file holds s = sqrt(bounce / max); the shader adds max x gain x s^bouncePow. 2 is the traced energy;
   * lower lifts the faint bounce far from a lamp (a coloured local ambient) without burning the walls beside it.
   */
  bouncePow: 1.4,
} as const;

/** A region's own bake look (P2B-019 look passes): any `BAKE_LOOK` number laid over the defaults (render only). */
export type BakeLookTweak = Partial<Record<keyof typeof BAKE_LOOK, number>>;

const FILES = import.meta.glob<string>('../data/bake/*.bin', { query: '?url', import: 'default', eager: true });

/** URL of the bake file for a region and time, or null. */
export function bakeUrl(region: string, time: string): string | null {
  for (const [path, url] of Object.entries(FILES)) {
    const k = bakeKeyOf(path);
    if (k && k.region === region && k.time === time) return url;
  }
  return null;
}

/** `?bake=0` turns the bake off (A/B shots). */
export function readBakeOff(search: string): boolean {
  return new URLSearchParams(search).get('bake') === '0';
}

/**
 * The bake is built on every preset (P7-182: its bounce and AO are part of a region's exposure and colour, so Low without it
 * read up to 0.13 darker in the sento). The patch costs Low little at its pixel ratio of 1. `quality` stays for callers.
 */
export function bakeOnFor(quality: QualityPreset): boolean {
  return quality.post;
}

export interface BakeUniforms {
  bakeAmt: THREE.IUniform<number>;
  bakeBounce: THREE.IUniform<number>;
  bakeDirect: THREE.IUniform<number>;
  /** Vertex shader exponents (`bakeCurve`): x on the AO, y on the bounce. */
  bakePowV: THREE.IUniform<THREE.Vector2>;
  /** Whole powers the fragment shader finishes with (1, 2 or 3; `bakeCurve`): x the AO, y the bounce. */
  bakeK: THREE.IUniform<THREE.Vector2>;
  /** P7-145: the region's bake atlas (`bakeAtlas.ts`), read by the materials whose targets went to it; null without one. */
  bakeTex: THREE.IUniform<THREE.Texture | null>;
}

/**
 * P7-145: big flat targets read their bake from an atlas instead of split geometry (`bakeAtlas.ts`: the splits' edges cost
 * quad shading on heavy surfaces). `?bakeatlas=0` (A/B) or `applyBake(..., {atlas: false})` keeps every target split.
 */
export let BAKE_ATLAS_ON = true;
/** Debug A/B: the atlas on or off for the next apply (`region('bake', {op: 'remove'})` then `reapply`). */
export function setBakeAtlasOn(on: boolean): void {
  BAKE_ATLAS_ON = on;
}
/**
 * Which targets go to the atlas: at most this many input triangles each; a material goes when its targets' splits add at
 * least `minAdded` triangles and at least `minShare` of the triangles they had (the splits are where the cost is; a
 * detailed, barely split surface would only fill the atlas with small charts).
 */
export const ATLAS_PICK = { maxInputTris: 4096, minAdded: 64, minShare: 0.5 } as const;

/**
 * P5-081: how the AO and bounce curves (`aoPow`, `bouncePow`) are split between the shaders. The fragment shader used to
 * take both pows per pixel (8 transcendentals, about 0.1 ms on the High perf views). Now the vertex shader takes
 * x^(p / k) and the fragment shader multiplies the interpolated value by itself to the whole power k = round(p) in 1..3,
 * so x^p at every vertex as before, and between vertices the curve bends almost as the per pixel pow did (p / k is near 1,
 * so the interpolated value is nearly linear in x). Plain vertex pows (k = 1) brightened AO gradients across big
 * triangles visibly (worst case 0.25 of AO at p 2); this split's worst case is 0.06 at p 2.4 and exact at whole p.
 */
export function bakeCurve(p: number): { v: number; k: number } {
  const k = Math.min(3, Math.max(1, Math.round(p)));
  return { v: p / k, k };
}

export interface BakeStatus {
  region: string;
  time: string;
  state: 'applied' | 'off' | 'low' | 'none' | 'stale' | 'mismatch' | 'error';
  reason?: string;
  hash?: string;
  fileHash?: string;
  command?: string;
  meshes?: number;
  verts?: number;
  addedTriangles?: number;
  materials?: number;
  neutral?: number;
  /** Wall ms: file fetch and inflate (async), then the synchronous work on the build (hash, split, attributes, patch). */
  ms?: { load: number; hash: number; tess: number; apply: number; sync: number };
  bounceMax?: number;
  /** P7-145: the atlas, when one was made: size, targets and charts in it, texels used, how much it was coarsened to fit. */
  atlas?: { width: number; height: number; targets: number; charts: number; used: number; coarsen: number; ms: number };
  uniforms?: BakeUniforms;
  /** Only with `?bakeab=1` (bakecheck.mjs): what `removeBake` needs to put the build back as it was. */
  restore?: BakeRestore;
}

interface BakeRestore {
  geos: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry }>;
  mats: THREE.Material[];
  neutral: THREE.BufferGeometry[];
  file: BakeFile;
  look?: BakeLookTweak;
  atlas?: boolean;
  atlasSkip?: false | readonly string[];
}

const statuses = new WeakMap<THREE.Object3D, BakeStatus>();

/**
 * Debug A/B on one page (`region('bake', {op: 'remove'})`, then `{op: 'reapply'}`; needs `?bakeab=1`): puts the original
 * geometry and materials back (the programs recompile), so the GPU cost of the bake is measured against the same page and
 * frame (`harness/bin/bakecheck.mjs`). Returns false when there is nothing to remove.
 */
export function removeBake(root: THREE.Object3D): boolean {
  const s = statuses.get(root);
  const r = s?.restore;
  if (!s || !r || s.state !== 'applied') return false;
  for (const { mesh, geo } of r.geos) {
    const baked = mesh.geometry;
    mesh.geometry = geo;
    baked.dispose();
  }
  for (const g of r.neutral) {
    g.deleteAttribute('bakeLight');
    g.deleteAttribute('bakeUv');
  }
  s.uniforms?.bakeTex.value?.dispose();
  for (const m of r.mats) {
    m.userData['bakeOff'] = true;
    m.needsUpdate = true;
  }
  statuses.set(root, { region: s.region, time: s.time, state: 'off', reason: 'removed (debug A/B)', hash: s.hash, restore: r });
  return true;
}

const swapped = new WeakMap<THREE.Mesh, THREE.BufferGeometry>();
/**
 * Debug A/B per mesh (P5-056; `{op: 'swap', match, original}`, needs `?bakeab=1`): the targets whose name holds `match`
 * draw their original geometry (`original: true`; no bake attribute, so no AO there) or their baked one again, the
 * materials kept. Where a region's bake cost is, mesh by mesh. Returns the names swapped.
 */
export function swapBakeGeometry(root: THREE.Object3D, match: string, original: boolean): string[] {
  const r = statuses.get(root)?.restore;
  if (!r || statuses.get(root)?.state !== 'applied') return [];
  const out: string[] = [];
  for (const { mesh, geo } of r.geos) {
    if (!mesh.name.includes(match)) continue;
    const baked = swapped.get(mesh);
    if (original && !baked) {
      swapped.set(mesh, mesh.geometry);
      mesh.geometry = geo;
    } else if (!original && baked) {
      mesh.geometry = baked;
      swapped.delete(mesh);
    } else continue;
    out.push(mesh.name);
  }
  return out;
}

/**
 * Debug A/B (`{op: 'shader', on, match}`, needs `?bakeab=1`): only the material patch off or on, the split geometry kept.
 * With `match` (P5-059; `a|b` for several), only the materials of the targets whose name holds it (where the cost is).
 */
export function setBakeShader(root: THREE.Object3D, on: boolean, match = ''): boolean {
  const r = statuses.get(root)?.restore;
  if (!r) return false;
  let only: Set<THREE.Material> | null = null;
  if (match) {
    only = new Set();
    const parts = match.split('|');
    for (const { mesh } of r.geos) if (parts.some((p) => mesh.name.includes(p))) for (const x of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) only.add(x);
  }
  for (const m of r.mats) {
    if (only && !only.has(m)) continue;
    m.userData['bakeOff'] = !on;
    m.needsUpdate = true;
  }
  return true;
}

/** Debug A/B: applies the bake again after `removeBake` (same file, kept originals). */
export async function reapplyBake(root: THREE.Object3D): Promise<BakeStatus | null> {
  const s = statuses.get(root);
  if (!s?.restore || s.state !== 'off') return null;
  const st = await applyBake(root, s.restore.file, s.time, s.region, { keepOriginals: true, ...(s.restore.look ? { look: s.restore.look } : {}), ...(s.restore.atlas !== undefined ? { atlas: s.restore.atlas } : {}), ...(s.restore.atlasSkip !== undefined ? { atlasSkip: s.restore.atlasSkip } : {}) });
  statuses.set(root, st);
  return st;
}

/** What the hook did to the region whose root this is (debug `region('bake')`). */
export function bakeStatus(root: THREE.Object3D): BakeStatus | null {
  return statuses.get(root) ?? null;
}

/**
 * Debug tuning: the look numbers of an applied bake (`region('bake', {look: {directAo, bounceGain, aoPow}})`). No recompile,
 * except when a curve's whole power k changes (a compile time define, P5-085): then the region's patched materials rebuild.
 */
export function setBakeLook(root: THREE.Object3D, look: Partial<Record<keyof typeof BAKE_LOOK, number>>, bounceMax: number): boolean {
  const s = statuses.get(root);
  if (!s?.uniforms) return false;
  const key = bakeProgramKey(s.uniforms);
  if (look.directAo !== undefined) s.uniforms.bakeDirect.value = look.directAo;
  if (look.aoPow !== undefined) {
    const c = bakeCurve(look.aoPow);
    s.uniforms.bakePowV.value.x = c.v;
    s.uniforms.bakeK.value.x = c.k;
  }
  if (look.bouncePow !== undefined) {
    const c = bakeCurve(look.bouncePow);
    s.uniforms.bakePowV.value.y = c.v;
    s.uniforms.bakeK.value.y = c.k;
  }
  if (look.bounceGain !== undefined) s.uniforms.bakeBounce.value = bounceMax * look.bounceGain;
  if (bakeProgramKey(s.uniforms) !== key) {
    const u = s.uniforms;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (x.userData['bakeUniforms'] === u) x.needsUpdate = true;
    });
  }
  return true;
}

/**
 * Debug probe: the baked vertices within `r` of `at` (root space) with their AO and bounce bytes, nearest first (at most
 * `max`). `region('bake', {op: 'sample', at, r})`.
 */
export function sampleBake(root: THREE.Object3D, at: [number, number, number], r: number, max = 24): Array<{ mesh: string; pos: [number, number, number]; ao: number; rgb: [number, number, number] }> {
  const out: Array<{ mesh: string; pos: [number, number, number]; ao: number; rgb: [number, number, number]; d: number }> = [];
  const p = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData['bake'] !== 'target') return;
    const bl = m.geometry.getAttribute('bakeLight') as THREE.BufferAttribute | undefined;
    if (!bl || bl.array === neutralBytes.subarray(0, bl.array.length)) return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const d = Math.hypot(p.x - at[0], p.y - at[1], p.z - at[2]);
      if (d > r) continue;
      const a = bl.array as Uint8Array;
      const r3 = (v: number): number => Math.round(v * 1000) / 1000;
      out.push({ mesh: m.name, pos: [r3(p.x), r3(p.y), r3(p.z)], ao: r3((a[i * 4 + 3] ?? 255) / 255), rgb: [a[i * 4] ?? 0, a[i * 4 + 1] ?? 0, a[i * 4 + 2] ?? 0], d });
    }
  });
  out.sort((x, y) => x.d - y.d);
  return out.slice(0, max).map(({ d: _d, ...rest }) => rest);
}

/**
 * Debug, read only (P5-056): every bake target with its triangles now and before the split (kept with `?bakeab=1`), and
 * whether `camera`'s frustum holds its bounds, most added first: where a region's bake triangles go. `region('bake', {op: 'meshes'})`.
 */
export function bakeMeshStats(root: THREE.Object3D, camera: THREE.Camera | null): Array<{ mesh: string; tris: number; before: number | null; inView: boolean | null }> {
  const before = new Map<THREE.Mesh, number>();
  for (const { mesh, geo } of statuses.get(root)?.restore?.geos ?? []) before.set(mesh, triCount(geo));
  let frustum: THREE.Frustum | null = null;
  if (camera) {
    camera.updateMatrixWorld();
    frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }
  root.updateMatrixWorld(true);
  const out: Array<{ mesh: string; tris: number; before: number | null; inView: boolean | null }> = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData['bake'] !== 'target') return;
    out.push({ mesh: m.name, tris: triCount(m.geometry), before: before.get(m) ?? null, inView: frustum ? frustum.intersectsObject(m) : null });
  });
  out.sort((a, b) => b.tris - (b.before ?? b.tris) - (a.tris - (a.before ?? a.tris)));
  return out;
}

function triCount(g: THREE.BufferGeometry): number {
  return Math.floor(Math.min(g.index ? g.index.count : g.getAttribute('position').count, g.drawRange.count) / 3);
}

/** Fades the applied bake (1 = on, 0 = as if there was none; no recompile). Returns false when nothing is applied. */
export function setBakeAmount(root: THREE.Object3D, k: number): boolean {
  const s = statuses.get(root);
  if (!s?.uniforms) return false;
  s.uniforms.bakeAmt.value = Math.max(0, Math.min(1, k));
  return true;
}

const files = new Map<string, Promise<BakeFile>>();

async function inflate(buf: ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Fetches and decodes a bake file once per page (a checkpoint reload reuses it). */
export function loadBakeFile(url: string): Promise<BakeFile> {
  let p = files.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`bake file ${url}: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(inflate)
      .then(decodeBake);
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
}

// ---- Material patch.
// P4-023: the varying is clamped before every pow. A vertex baked to exactly 0 next to a lit one interpolates to a tiny
// negative on some edge pixels (GPU rounding); pow of a negative is NaN (Metal: exp2(y * log2(x))), and one NaN pixel
// spreads through the bloom's mip chain into a hard black rectangle (the inari_shrine gate pose).

// P5-081: the pows run per vertex (on the 0..1 bytes, never negative); the fragment shader only multiplies, so a tiny
// negative from interpolation can no longer make a NaN, but it is still clamped (a cube of a negative stays negative).

// P5-085: what the patch costs per pixel is mostly the varying and how the driver's compiler lays out the whole shader
// around it, not the patch's own math (paired A/B on one page, High, against the plain programs). Three changes, each
// measured in the den, pachinko and storm_drains: the varying is read at the top of the shader (`BAKE_FRAG_EARLY`,
// before `normal_fragment_begin`: its interpolation overlaps the lighting instead of stalling the end), the whole powers k
// are compile time (`#define BAKE_KA`/`BAKE_KB`, part of the program key) instead of picked per pixel with step and mix,
// and only the materials a bake target draws with are patched (`applyBake`). Keep the clamp to 0..1 on the whole vec4:
// with max(x, 0), or with the uniform scales folded into the vertex value, storm_drains cost about 0.3 ms more (the
// compiler's choice, not the op count).
const VERT_DECL = 'attribute vec4 bakeLight;\nvarying vec4 vBakeLight;\nuniform vec2 bakePowV;\n';
export const BAKE_VERT_BODY = '\n\tvBakeLight = vec4( pow( bakeLight.rgb, vec3( bakePowV.y ) ), pow( bakeLight.a, bakePowV.x ) );';
const FRAG_DECL = 'varying vec4 vBakeLight;\nuniform float bakeAmt;\nuniform float bakeBounce;\nuniform float bakeDirect;\n';
/** Where the varying is read (early); a shader without this chunk reads it right before the body instead. */
export const BAKE_FRAG_EARLY_AT = '#include <normal_fragment_begin>';
export const BAKE_FRAG_EARLY = '\tvec4 bakeV = clamp( vBakeLight, 0.0, 1.0 );\n';
export const BAKE_FRAG_BODY = `
\tfloat bakeAoP = bakeV.a;
\tvec3 bakeBn = bakeV.rgb;
#if BAKE_KA > 1
\tbakeAoP *= bakeV.a;
#endif
#if BAKE_KA > 2
\tbakeAoP *= bakeV.a;
#endif
#if BAKE_KB > 1
\tbakeBn *= bakeV.rgb;
#endif
#if BAKE_KB > 2
\tbakeBn *= bakeV.rgb;
#endif
\tfloat bakeAo = mix( 1.0, bakeAoP, bakeAmt );
\treflectedLight.indirectDiffuse *= bakeAo;
\treflectedLight.indirectSpecular *= bakeAo;
\treflectedLight.directDiffuse *= mix( 1.0, bakeAo, bakeDirect );
\treflectedLight.indirectDiffuse += bakeBn * ( bakeBounce * bakeAmt ) * BRDF_Lambert( material.diffuseColor );`;

// P7-145: the atlas variant (`bakeAtlas.ts`): the same values from a texture at the vertex's atlas coordinate (rgb stored as
// sqrt, squared here), the target drawn with its unsplit triangles.
const VERT_DECL_ATLAS = 'attribute vec2 bakeUv;\nvarying vec2 vBakeUv;\n';
export const BAKE_VERT_BODY_ATLAS = '\n\tvBakeUv = bakeUv;';
const FRAG_DECL_ATLAS = 'varying vec2 vBakeUv;\nuniform sampler2D bakeTex;\nuniform float bakeAmt;\nuniform float bakeBounce;\nuniform float bakeDirect;\n';
export const BAKE_FRAG_EARLY_ATLAS = '\tvec4 bakeV = texture2D( bakeTex, vBakeUv );\n\tbakeV.rgb *= bakeV.rgb;\n';
/** The patched fragment shader: declarations, the early read of the varying (or the atlas) and the body after the lights. */
export function patchBakeFragment(fs: string, defines: string, atlas = false): string {
  const early = fs.includes(BAKE_FRAG_EARLY_AT);
  const read = atlas ? BAKE_FRAG_EARLY_ATLAS : BAKE_FRAG_EARLY;
  let out = fs.replace('#include <common>', `#include <common>\n${defines}${atlas ? FRAG_DECL_ATLAS : FRAG_DECL}`);
  if (early) out = out.replace(BAKE_FRAG_EARLY_AT, `${read}${BAKE_FRAG_EARLY_AT}`);
  return out.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${early ? '' : read}${BAKE_FRAG_BODY}`);
}

/** The patched vertex shader (the varying, or the atlas coordinate). */
export function patchBakeVertex(vs: string, atlas = false): string {
  return vs.replace('#include <common>', `#include <common>\n${atlas ? VERT_DECL_ATLAS : VERT_DECL}`).replace('#include <begin_vertex>', `#include <begin_vertex>${atlas ? BAKE_VERT_BODY_ATLAS : BAKE_VERT_BODY}`);
}
/** Program cache key prefix: the same patched code everywhere, so regions with the same whole powers share programs (uniforms are per material). */
export const BAKE_PROGRAM_KEY = 'bake3';

/** The compile time defines of a bake patch: the whole powers of its curves (`bakeCurve` k, 1..3). */
export function bakeDefines(u: BakeUniforms): string {
  const k = (x: number): number => Math.min(3, Math.max(1, Math.round(x)));
  return `#define BAKE_KA ${k(u.bakeK.value.x)}\n#define BAKE_KB ${k(u.bakeK.value.y)}\n`;
}

/** The program key of a patched material: the patch plus its whole powers. */
export function bakeProgramKey(u: BakeUniforms): string {
  return `${BAKE_PROGRAM_KEY}k${Math.round(u.bakeK.value.x)}${Math.round(u.bakeK.value.y)}`;
}

const patched = new WeakSet<THREE.Material>();

/** Patches one lit material in place (idempotent). Chains whatever patch it already has. */
export function patchBakeMaterial(m: THREE.Material, u: BakeUniforms): boolean {
  if (!litMaterial(m)) return false;
  // Uniforms live on the material (a debug remove and reapply swaps them); `bakeOff` (debug A/B only) compiles it plain.
  m.userData['bakeUniforms'] = u;
  if (patched.has(m)) {
    if (m.userData['bakeOff'] === true) {
      m.userData['bakeOff'] = false;
      m.needsUpdate = true;
      return true;
    }
    return false;
  }
  patched.add(m);
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    if (this.userData['bakeOff'] === true) return;
    Object.assign(shader.uniforms, this.userData['bakeUniforms'] as BakeUniforms);
    const atlas = this.userData['bakeAtlas'] === true;
    shader.vertexShader = patchBakeVertex(shader.vertexShader, atlas);
    shader.fragmentShader = patchBakeFragment(shader.fragmentShader, bakeDefines(this.userData['bakeUniforms'] as BakeUniforms), atlas);
  };
  m.customProgramCacheKey = function () {
    return this.userData['bakeOff'] === true ? prevKey.call(this) : `${prevKey.call(this)}|${bakeProgramKey(this.userData['bakeUniforms'] as BakeUniforms)}${this.userData['bakeAtlas'] === true ? 'a' : ''}`;
  };
  m.needsUpdate = true;
  return true;
}

/** A geometry that shares `g`'s buffers (attributes, index), so a new attribute on it leaves `g` alone. */
function shareGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  out.name = g.name;
  for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a);
  if (g.index) out.setIndex(g.index);
  for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
  out.setDrawRange(g.drawRange.start, g.drawRange.count);
  return out;
}

let neutralBytes = new Uint8Array(0);
/** A (0, 0, 0, 255) per vertex attribute: no bounce, no AO. Views of one shared array. */
function neutralAttribute(count: number): THREE.BufferAttribute {
  if (neutralBytes.length < count * 4) {
    neutralBytes = new Uint8Array(Math.max(count * 4, neutralBytes.length * 2, 4096));
    for (let i = 3; i < neutralBytes.length; i += 4) neutralBytes[i] = 255;
  }
  return new THREE.BufferAttribute(neutralBytes.subarray(0, count * 4), 4, true);
}

let neutralUv = new Float32Array(0);
/** P7-145: a `bakeUv` per vertex pointing into the atlas's neutral block (no bounce, no AO). Views of one shared array. */
function neutralUvAttribute(count: number): THREE.BufferAttribute {
  if (neutralUv.length < count * 2) {
    neutralUv = new Float32Array(Math.max(count * 2, neutralUv.length * 2, 4096));
    // The neutral block is texels 0..3 at the origin; its centre (2, 2) over the atlas size is set per atlas below, so
    // here a coordinate of 0 (texel 0's corner, clamped: the block's value) is enough.
    neutralUv.fill(0);
  }
  return new THREE.BufferAttribute(neutralUv.subarray(0, count * 2), 2);
}

/**
 * Applies a decoded bake file to a fresh build. Returns the status (applied, or why not). Pure three.js: also runs in
 * Node (the freshness test checks a file applies to the region built there). `slice` (a background build, P7-098) ends the
 * frame's share of the work whenever about 4 ms were spent, so a connector trip never carries the whole bake in one frame;
 * `ms` counts the work only, not the waits.
 */
export async function applyBake(root: THREE.Object3D, file: BakeFile, time: string, region: string, opts: { keepOriginals?: boolean; slice?: () => Promise<void>; look?: BakeLookTweak; atlas?: boolean; atlasSkip?: false | readonly string[] } = {}): Promise<BakeStatus> {
  let since = performance.now();
  let waited = 0;
  const t0 = since;
  const yieldIfLong = async (): Promise<void> => {
    if (!opts.slice || performance.now() - since < 4) return;
    const w0 = performance.now();
    await opts.slice();
    since = performance.now();
    waited += since - w0;
  };
  const restore: BakeRestore | null = opts.keepOriginals ? { geos: [], mats: [], neutral: [], file, ...(opts.look ? { look: opts.look } : {}), ...(opts.atlas !== undefined ? { atlas: opts.atlas } : {}), ...(opts.atlasSkip !== undefined ? { atlasSkip: opts.atlasSkip } : {}) } : null;
  const layout = layoutHash(root);
  const tHash = performance.now();
  await yieldIfLong();
  const base: BakeStatus = { region, time, state: 'stale', hash: layout.hash, fileHash: file.header.hash, command: bakeCommand(region, time) };
  if (layout.hash !== file.header.hash) return { ...base, reason: 'the layout changed since the bake' };
  if (layout.targets.length !== file.header.meshes.length) return { ...base, state: 'mismatch', reason: `${layout.targets.length} targets, the file has ${file.header.meshes.length}` };
  // Split first, repeating the bake tool's passes (nothing changes until every mesh matches the file).
  const geos: THREE.BufferGeometry[] = [];
  /** P7-145: per target, the split triangles' input triangles (for the atlas), or null when it was not split. */
  const origins: Array<number[] | null> = [];
  for (const [i, t] of layout.targets.entries()) {
    const passes = file.splits[i] ?? [];
    let g: THREE.BufferGeometry;
    if (passes.length) {
      const r = new Refiner(t.geometry).trackOrigin();
      for (const pass of passes) r.replay(pass);
      g = r.build();
      origins.push(r.origin);
    } else {
      g = shareGeometry(t.geometry);
      origins.push(null);
    }
    const want = file.header.meshes[i]?.verts ?? -1;
    if (g.getAttribute('position').count !== want) {
      for (const x of geos) x.dispose();
      g.dispose();
      return { ...base, state: 'mismatch', reason: `mesh ${i} (${t.name}) has ${g.getAttribute('position').count} vertices after the split, the file ${want}` };
    }
    geos.push(g);
    await yieldIfLong();
  }
  const tri = (x: THREE.BufferGeometry): number => (x.index ? x.index.count : x.getAttribute('position').count) / 3;
  const tTess = performance.now();
  const waitedBeforeApply = waited;
  const look = { ...BAKE_LOOK, ...(opts.look ?? {}) };
  const ao = bakeCurve(look.aoPow);
  const bn = bakeCurve(look.bouncePow);
  const u: BakeUniforms = { bakeAmt: { value: 1 }, bakeBounce: { value: file.header.bounceMax * look.bounceGain }, bakeDirect: { value: look.directAo }, bakePowV: { value: new THREE.Vector2(ao.v, bn.v) }, bakeK: { value: new THREE.Vector2(ao.k, bn.k) }, bakeTex: { value: null } };
  const mats = (m: THREE.Mesh): THREE.Material[] => (Array.isArray(m.material) ? m.material : [m.material]);
  // P7-145: the targets whose light goes to the atlas (`bakeAtlas.ts`): split enough to matter, a plain layout, and every
  // target of their material too (a material reads its bake one way: from the atlas or from the vertices).
  const vertexOffset: number[] = [];
  const vertexCount: number[] = [];
  {
    let o = 0;
    for (const g of geos) {
      vertexOffset.push(o);
      vertexCount.push(g.getAttribute('position').count);
      o += g.getAttribute('position').count;
    }
  }
  const atlasOn = opts.atlas ?? BAKE_ATLAS_ON;
  // A target can go to the atlas when it draws one material with a plain layout and not too many triangles of its own;
  // a material goes when every target that draws it can, and its targets' splits add enough triangles to matter.
  const skip = opts.atlasSkip;
  const skipped = (n: string): boolean => skip === false || (!!skip && skip.some((x) => n.includes(x)));
  const fits = layout.targets.map((t) => atlasOn && !skipped(t.name) && !Array.isArray(t.material) && atlasLayoutOk(t.geometry) && tri(t.geometry) <= ATLAS_PICK.maxInputTris);
  const matOk = new Map<THREE.Material, boolean>();
  const matAdded = new Map<THREE.Material, number>();
  for (const [i, t] of layout.targets.entries())
    for (const x of mats(t)) {
      matOk.set(x, (matOk.get(x) ?? true) && !!fits[i]);
      matAdded.set(x, (matAdded.get(x) ?? 0) + tri(geos[i] as THREE.BufferGeometry) - tri(t.geometry));
    }
  const matInput = new Map<THREE.Material, number>();
  for (const t of layout.targets) for (const x of mats(t)) matInput.set(x, (matInput.get(x) ?? 0) + tri(t.geometry));
  for (const [x, ok] of matOk) {
    const add = matAdded.get(x) ?? 0;
    if (ok && (add < ATLAS_PICK.minAdded || add < (matInput.get(x) ?? 0) * ATLAS_PICK.minShare)) matOk.set(x, false);
  }
  const toAtlas = layout.targets.map((t, i) => !!fits[i] && mats(t).every((x) => matOk.get(x) === true));
  let atlas: BakeAtlas | null = null;
  const tAtlas0 = performance.now();
  const waitedBeforeAtlas = waited;
  if (toAtlas.some(Boolean)) {
    const items: AtlasTarget[] = [];
    for (const [i, t] of layout.targets.entries()) {
      if (!toAtlas[i]) continue;
      const g = geos[i] as THREE.BufferGeometry;
      const n = g.getAttribute('position').count;
      const off0 = vertexOffset[i] ?? 0;
      const values = new Float32Array(n * 4);
      for (let k = 0; k < n; k++) {
        for (let ch = 0; ch < 3; ch++) values[k * 4 + ch] = Math.pow((file.rgba[(off0 + k) * 4 + ch] ?? 0) / 255, bn.v);
        values[k * 4 + 3] = Math.pow((file.rgba[(off0 + k) * 4 + 3] ?? 0) / 255, ao.v);
      }
      // An unsplit target (no passes) is its own split: every triangle its own origin.
      const origin = origins[i] ?? Array.from({ length: tri(g) }, (_, k) => k);
      items.push({ orig: t.geometry, split: g, origin, values });
    }
    atlas = await buildBakeAtlas(items, { yieldIfLong });
    if (atlas) {
      let k = 0;
      for (const [i] of layout.targets.entries()) {
        if (!toAtlas[i]) continue;
        (geos[i] as THREE.BufferGeometry).dispose();
        geos[i] = atlas.geos[k++] as THREE.BufferGeometry;
      }
      u.bakeTex.value = atlasTexture(atlas);
    } else for (let i = 0; i < toAtlas.length; i++) toAtlas[i] = false;
  }
  const tAtlas = performance.now() - tAtlas0 - (waited - waitedBeforeAtlas);
  // Who else draws each geometry (an old geometry is only freed when the target was its one user).
  const users = new Map<THREE.BufferGeometry, number>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) users.set(m.geometry, (users.get(m.geometry) ?? 0) + 1);
  });
  let off = 0;
  let added = 0;
  for (const [i, t] of layout.targets.entries()) {
    const g = geos[i] as THREE.BufferGeometry;
    const n = vertexCount[i] ?? 0;
    if (!toAtlas[i]) g.setAttribute('bakeLight', new THREE.BufferAttribute(file.rgba.subarray(off * 4, (off + n) * 4), 4, true));
    off += n;
    const old = t.geometry;
    added += tri(g) - tri(old);
    g.boundingBox = old.boundingBox ? old.boundingBox.clone() : null;
    g.boundingSphere = old.boundingSphere ? old.boundingSphere.clone() : null;
    if (!g.boundingSphere) g.computeBoundingSphere();
    t.geometry = g;
    if (restore) restore.geos.push({ mesh: t, geo: old });
    else if ((users.get(old) ?? 0) <= 1) old.dispose();
  }
  let materials = 0;
  let neutral = 0;
  // P5-085: only the materials a bake target draws with. Another mesh that shares one gets the neutral attribute below;
  // a material no target uses stays plain (a neutral bake is no AO and no bounce, so it looks the same, and its meshes
  // skip the varying: big prop batches and the family's rats in the den).
  const targetMats = new Set<THREE.Material>();
  for (const t of layout.targets) for (const x of mats(t)) targetMats.add(x);
  for (const x of targetMats) {
    const viaAtlas = atlas !== null && matOk.get(x) === true;
    if (x.userData['bakeAtlas'] !== viaAtlas) {
      x.userData['bakeAtlas'] = viaAtlas;
      x.needsUpdate = true;
    }
    if (!patchBakeMaterial(x, u)) continue;
    materials++;
    restore?.mats.push(x);
  }
  const targetSet = new Set<THREE.Object3D>(layout.targets);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || targetSet.has(m)) return;
    const ms = mats(m).filter((x) => patched.has(x) && x.userData['bakeUniforms'] === u);
    if (!ms.length) return;
    let did = false;
    if (ms.some((x) => x.userData['bakeAtlas'] !== true) && !m.geometry.getAttribute('bakeLight')) {
      m.geometry.setAttribute('bakeLight', neutralAttribute(m.geometry.getAttribute('position').count));
      did = true;
    }
    if (ms.some((x) => x.userData['bakeAtlas'] === true) && !m.geometry.getAttribute('bakeUv')) {
      m.geometry.setAttribute('bakeUv', neutralUvAttribute(m.geometry.getAttribute('position').count));
      did = true;
    }
    if (!did) return;
    restore?.neutral.push(m.geometry);
    neutral++;
  });
  const t1 = performance.now();
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  return {
    ...base,
    state: 'applied',
    meshes: geos.length,
    verts: off,
    addedTriangles: added,
    materials,
    neutral,
    ...(atlas ? { atlas: { width: atlas.width, height: atlas.height, targets: toAtlas.filter(Boolean).length, charts: atlas.charts, used: atlas.used, coarsen: atlas.coarsen, ms: Math.round(tAtlas * 10) / 10 } } : {}),
    bounceMax: file.header.bounceMax,
    uniforms: u,
    ...(restore ? { restore } : {}),
    ms: { load: 0, hash: r1(tHash - t0), tess: r1(tTess - tHash - waitedBeforeApply), apply: r1(t1 - tTess), sync: r1(t1 - t0 - waited) },
  };
}

/** The build hook (main.ts adds it). `quality` is read at each build; `search` is the page's query string. */
export function createBakeHook(quality: () => QualityPreset, search: string): RegionBuildHook {
  const urlOff = readBakeOff(search);
  // The bake tool's page (?bake=0&bakehash=1) records the layout hash of each fresh build to check its own against.
  const wantHash = new URLSearchParams(search).get('bakehash') === '1';
  const keepOriginals = new URLSearchParams(search).get('bakeab') === '1';
  // P7-145: `?bakeatlas=0` keeps every target on split geometry (the atlas A/B).
  if (new URLSearchParams(search).get('bakeatlas') === '0') setBakeAtlasOn(false);
  // The files are small (about 130 KB a region and time): fetch and inflate them while the page is idle, so a region build
  // does not wait on the network (`loadBakeFile` keeps one promise per file).
  // P7-197: not in a ship build: there every file crosses the network, so each region loads only its own (the region
  // manager's background preload of the next region fetches it early); all of them at boot cost the first load 4 MB.
  if (!__SHIP__ && !urlOff && typeof window !== 'undefined') {
    const prefetch = (): void => {
      for (const url of Object.values(FILES)) void loadBakeFile(url).catch(() => undefined);
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(prefetch, { timeout: 3000 });
    else setTimeout(prefetch, 500);
  }
  return async (job) => {
    // P4-026: the past era has its own files (`<region>.past_<time>.bin`).
    const time = bakeSlot(job.variant);
    const root = job.built.root;
    const record = (s: BakeStatus): void => {
      statuses.set(root, s);
    };
    if (urlOff) return record({ region: job.id, time, state: 'off', reason: '?bake=0', ...(wantHash ? { hash: layoutHash(root).hash } : {}) });
    if (!bakeOnFor(quality())) return record({ region: job.id, time, state: 'low', reason: 'no bake without a post stack' });
    const url = bakeUrl(job.id, time);
    if (!url) return record({ region: job.id, time, state: 'none', reason: `no bake for ${job.id} at ${time} (AO only)` });
    const tl = performance.now();
    let file: BakeFile;
    try {
      file = await loadBakeFile(url);
    } catch (e) {
      return record({ region: job.id, time, state: 'error', reason: String(e instanceof Error ? e.message : e) });
    }
    const load = Math.round((performance.now() - tl) * 10) / 10;
    if (job.background) await job.slice();
    const s = await applyBake(root, file, time, job.id, { keepOriginals, ...(job.background ? { slice: job.slice } : {}), ...(job.built.bakeLook ? { look: job.built.bakeLook } : {}), ...(job.built.bakeAtlasSkip !== undefined ? { atlasSkip: job.built.bakeAtlasSkip } : {}) });
    if (s.ms) s.ms.load = load;
    record(s);
  };
}

