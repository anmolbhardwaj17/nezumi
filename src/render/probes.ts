import * as THREE from 'three';
import type { RegionBuildHook } from '../world/region';
import { decodeProbes, probeCommand, probeGridFor, probeHash, probeKeyOf, PROBE_STRIDE, type ProbeFile, type ProbeGridSpec } from './probeData';
import { bakeSlot } from './bakeData';

/**
 * P2B-007 light probes for characters. Each region (and time of day) has a grid of ambient cubes (`probeData.ts`, baked by
 * `harness/bin/bakelight.mjs`). Every frame each character in the scene (the player rat, cast and clan rats, pups, humans)
 * samples the grid trilinearly at its body, smoothed over about 0.15 s, and its fur, skin and cloth shaders use the result
 * in place of the flat hemisphere ambient: the cube's sky visibility darkens the ambient under shelves and by walls, and its
 * bounce adds the local light's colour (warm in a lantern pool, cyan by the grate). The player's sample also scales and
 * tints the follow fill (`fillFromProbe`), because at night the fill lights the rat far more than any ambient.
 *
 * One sample per actor per frame on the CPU, no draw calls, no textures, no new programs (the term is in the actors' own
 * programs, weighted by `probeAmt`: 0 is exactly the old flat ambient). On every preset (P7-182); off with `?probes=0` and for a region or
 * time without a fresh probe file. Stealth never reads any of this: the light gem samples light sources (`systems/light.ts`),
 * and the follow fill is not one of them.
 */

/** How strongly the probes shade (render only). */
export const PROBE_LOOK = {
  /** Gain on the cube's bounce in the shaders (the vertex bake's is 30 x its own max; this is on the traced energy). */
  bounceGain: 6,
  /** Smoothing: the share of a step reached after `smoothSec` is `smoothShare`. */
  smoothSec: 0.15,
  smoothShare: 0.9,
  /** A jump further than this between two updates (a teleport, a respawn) snaps instead of easing (m). */
  snapDist: 0.6,
  /**
   * Follow fill: scale = clamp((E / ref)^fillPow, fillMin, fillMax), E the local light at the rat (lum, three's units: the
   * practicals' direct light at the probe plus `fillBounce` x the cube's mean bounce) and ref the region's typical E at rat
   * height (`ProbeGrid.ref`), so a region keeps its own overall fill and only the contrast inside it follows the probes.
   */
  fillPow: 1.5,
  fillMin: 0.7,
  fillMax: 1.6,
  /** Bounce weight in E (the mean of the cube's faces). */
  fillBounce: 3,
  /**
   * How much of the local colour shift (local light over the region's typical light, per channel) the fill and the rim take,
   * as an exponent. The fill takes less the brighter it is (down to `fillTintBright` x at `fillMax`): a bright fill stays
   * near the preset, so it never washes a room in one colour.
   */
  fillTint: 0.8,
  fillTintBright: 0.5,
  rimTint: 0.9,
  /** Largest per channel shift (and 1 / it the smallest), and the most saturation a shifted colour may reach (HSL). */
  shiftMax: 4,
  satMax: 0.75,
} as const;

// ---- Grid at runtime.

export interface ProbeGrid extends ProbeGridSpec {
  /** 24 floats per probe: 6 faces x (bounce R, G, B in three's units, AO). */
  faces: Float32Array;
  /** 3 floats per probe: direct R, G, B of the practicals (mean of the 6 faces). */
  direct: Float32Array;
  /** The region's typical local light at rat height (median E of the two lowest layers, `fillLight`). */
  ref: number;
  /** The region's typical light colour at rat height (light weighted mean of `fillLight`'s colour, lum 1, linear). */
  refColor: [number, number, number];
}

/** Decodes a file's quantized bytes (the same squares the tool used). */
export function gridFromFile(f: ProbeFile): ProbeGrid {
  const { header, bytes } = f;
  const n = header.dims[0] * header.dims[1] * header.dims[2];
  const faces = new Float32Array(n * 24);
  const direct = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = i * PROBE_STRIDE;
    for (let k = 0; k < 6; k++) {
      for (let c = 0; c < 3; c++) faces[i * 24 + k * 4 + c] = ((bytes[o + k * 4 + c] ?? 0) / 255) ** 2 * header.bounceMax;
      faces[i * 24 + k * 4 + 3] = (bytes[o + k * 4 + 3] ?? 255) / 255;
    }
    for (let c = 0; c < 3; c++) direct[i * 3 + c] = ((bytes[o + 24 + c] ?? 0) / 255) ** 2 * header.directMax;
  }
  const grid: ProbeGrid = { origin: header.origin, step: header.step, dims: header.dims, faces, direct, ref: 1, refColor: [1, 1, 1] };
  gridRef(grid);
  return grid;
}

/**
 * The region's typical light at rat height, over the two lowest layers: the median local light (`ref`) and the light
 * weighted mean colour (`refColor`). Sets both on the grid and returns `ref`. Pure.
 */
export function gridRef(g: ProbeGrid): number {
  const [nx, ny, nz] = g.dims;
  const vals: number[] = [];
  const s = probeSample();
  const rgb = new Float64Array(3);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let iz = 0; iz < nz; iz++)
    for (let iy = 0; iy < Math.min(2, ny); iy++)
      for (let ix = 0; ix < nx; ix++) {
        const pi = ix + nx * (iy + ny * iz);
        s.faces.set(g.faces.subarray(pi * 24, pi * 24 + 24));
        s.direct.set(g.direct.subarray(pi * 3, pi * 3 + 3));
        vals.push(fillLight(s, rgb));
        sr += rgb[0] as number;
        sg += rgb[1] as number;
        sb += rgb[2] as number;
      }
  vals.sort((a, b) => a - b);
  g.ref = Math.max(1e-3, vals[Math.floor(vals.length / 2)] ?? 1);
  const l = lum(sr, sg, sb);
  g.refColor = l > 1e-6 ? [sr / l, sg / l, sb / l] : [1, 1, 1];
  return g.ref;
}

/** A sampled (or smoothed) probe: the 6 faces and the direct light. */
export interface ProbeSample {
  faces: Float32Array;
  direct: Float32Array;
}

export function probeSample(): ProbeSample {
  const faces = new Float32Array(24);
  for (let k = 0; k < 6; k++) faces[k * 4 + 3] = 1;
  return { faces, direct: new Float32Array(3) };
}

const cornerW = new Float64Array(8);
const cornerI = new Int32Array(8);

/** Cell index and fraction along one axis, clamped to the grid (a point outside reads the edge; NaN reads probe 0). */
function axis(v: number, o: number, s: number, n: number, out: Float64Array, k: number): void {
  if (n <= 1 || !Number.isFinite(v) || !(s > 0)) {
    out[k] = 0;
    out[k + 1] = 0;
    return;
  }
  const f = Math.min(n - 1, Math.max(0, (v - o) / s));
  const i = Math.min(n - 2, Math.floor(f));
  out[k] = i;
  out[k + 1] = f - i;
}
const ax = new Float64Array(6);

/** Trilinear sample of the grid at a world point into `out`. Pure (module scratch only). */
export function sampleProbeGrid(g: ProbeGrid, x: number, y: number, z: number, out: ProbeSample): ProbeSample {
  const [nx, ny, nz] = g.dims;
  axis(x, g.origin[0], g.step[0], nx, ax, 0);
  axis(y, g.origin[1], g.step[1], ny, ax, 2);
  axis(z, g.origin[2], g.step[2], nz, ax, 4);
  const ix = ax[0] as number;
  const tx = ax[1] as number;
  const iy = ax[2] as number;
  const ty = ax[3] as number;
  const iz = ax[4] as number;
  const tz = ax[5] as number;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1;
    const dy = (c >> 1) & 1;
    const dz = (c >> 2) & 1;
    cornerW[c] = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
    cornerI[c] = Math.min(nx - 1, ix + dx) + nx * (Math.min(ny - 1, iy + dy) + ny * Math.min(nz - 1, iz + dz));
  }
  out.faces.fill(0);
  out.direct.fill(0);
  for (let c = 0; c < 8; c++) {
    const w = cornerW[c] as number;
    if (w === 0) continue;
    const pi = cornerI[c] as number;
    const fo = pi * 24;
    for (let j = 0; j < 24; j++) out.faces[j] = (out.faces[j] as number) + w * (g.faces[fo + j] as number);
    const d = pi * 3;
    for (let j = 0; j < 3; j++) out.direct[j] = (out.direct[j] as number) + w * (g.direct[d + j] as number);
  }
  return out;
}

/** Share of the way to a new value an eased sample moves in `dt` s (90% in 0.15 s). Pure. */
export function smoothShare(dt: number): number {
  if (!(dt > 0)) return 0;
  return 1 - Math.pow(1 - PROBE_LOOK.smoothShare, dt / PROBE_LOOK.smoothSec);
}

/** Eases `cur` toward `target` over `dt` seconds. Pure. */
export function smoothProbe(cur: ProbeSample, target: ProbeSample, dt: number): void {
  const k = smoothShare(dt);
  for (let j = 0; j < 24; j++) cur.faces[j] = (cur.faces[j] as number) + ((target.faces[j] as number) - (cur.faces[j] as number)) * k;
  for (let j = 0; j < 3; j++) cur.direct[j] = (cur.direct[j] as number) + ((target.direct[j] as number) - (cur.direct[j] as number)) * k;
}

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export interface FillProbe {
  /** Factor on the follow fill's intensity. */
  scale: number;
  /** The follow fill's colour (linear): the preset's, pulled toward the local light's hue. */
  color: THREE.Color;
  /** The follow rim's colour (linear): the region's rim, pulled toward the local light's hue (`rimTint`). */
  rimColor: THREE.Color;
  /** The local light level the scale came from (lum, three's units). */
  light: number;
}

export function fillProbe(): FillProbe {
  return { scale: 1, color: new THREE.Color(), rimColor: new THREE.Color(), light: 0 };
}

/** The local light a probe sample gives (lum, three's units), and its colour into `rgb` when given. Pure. */
export function fillLight(s: ProbeSample, rgb: Float64Array | null): number {
  let r = s.direct[0] as number;
  let g = s.direct[1] as number;
  let b = s.direct[2] as number;
  const kb = PROBE_LOOK.fillBounce / 6;
  for (let k = 0; k < 6; k++) {
    r += kb * (s.faces[k * 4] as number);
    g += kb * (s.faces[k * 4 + 1] as number);
    b += kb * (s.faces[k * 4 + 2] as number);
  }
  if (rgb) {
    rgb[0] = r;
    rgb[1] = g;
    rgb[2] = b;
  }
  return Math.max(0, lum(r, g, b));
}

const fillRgb = new Float64Array(3);
const shift = new THREE.Color();

/** Saturation of a linear colour as 1 - min / max (works for values over 1, unlike HSL). Pure. */
function sat(c: THREE.Color): number {
  const mx = Math.max(c.r, c.g, c.b);
  return mx > 1e-6 ? (mx - Math.min(c.r, c.g, c.b)) / mx : 0;
}

/**
 * `base` times `shift` per channel, brought back to `base`'s brightness, its saturation capped at `satMax` (or the base's
 * own, when that is higher: a shift never greys a saturated preset) by a blend toward grey (linear colours). Pure.
 */
function tinted(out: THREE.Color, base: THREE.Color, sh: THREE.Color, satMax: number): void {
  const cap = Math.max(satMax, sat(base));
  out.setRGB(base.r * sh.r, base.g * sh.g, base.b * sh.b);
  const bl = lum(base.r, base.g, base.b);
  const ol = lum(out.r, out.g, out.b);
  if (ol > 1e-6) out.multiplyScalar(bl / ol);
  if (sat(out) > cap) {
    const mx = Math.max(out.r, out.g, out.b);
    const mn = Math.min(out.r, out.g, out.b);
    const t = (cap * bl) / Math.max(1e-6, mx - mn - cap * (mx - bl));
    out.setRGB(bl + (out.r - bl) * t, bl + (out.g - bl) * t, bl + (out.b - bl) * t);
  }
}

/**
 * Follow fill and rim from the player's probe. The fill is brighter in a pool and dimmer in shadow, relative to the
 * region's typical light (`grid.ref`) and clamped inside the readability floor. Both lights shift their colour by how the
 * local light's colour differs from the region's typical light (`grid.refColor`): in the den, lit by warm candles, the
 * lantern pool stays warm and the cold culvert leak turns them cool; a region keeps its tuned look on average. The rim keeps
 * its intensity (the silhouette edge is a readability rule). Pure (module scratch only).
 */
export function fillFromProbe(s: ProbeSample, preset: THREE.Color, rimPreset: THREE.Color, grid: Pick<ProbeGrid, 'ref' | 'refColor'>, out: FillProbe = fillProbe()): FillProbe {
  const e = fillLight(s, fillRgb);
  const L = PROBE_LOOK;
  const ref = Math.max(1e-3, grid.ref);
  out.light = e;
  out.scale = Math.min(L.fillMax, Math.max(L.fillMin, Math.pow(e / ref, L.fillPow)));
  out.color.copy(preset);
  out.rimColor.copy(rimPreset);
  if (e > 1e-5) {
    // Per channel: the local light's colour over the region's typical one (both at lum 1), faded in over the darkest tenth
    // of the typical light (an unlit corner has no colour of its own).
    const k = Math.min(1, e / (0.1 * ref));
    const ratio = (c: number): number => Math.min(L.shiftMax, Math.max(1 / L.shiftMax, (fillRgb[c] as number) / e / (grid.refColor[c] ?? 1)));
    const bright = (out.scale - L.fillMin) / (L.fillMax - L.fillMin);
    const kf = L.fillTint * k * (1 - (1 - L.fillTintBright) * bright);
    shift.setRGB(ratio(0) ** kf, ratio(1) ** kf, ratio(2) ** kf);
    tinted(out.color, preset, shift, L.satMax);
    const kr = L.rimTint * k;
    shift.setRGB(ratio(0) ** kr, ratio(1) ** kr, ratio(2) ** kr);
    tinted(out.rimColor, rimPreset, shift, L.satMax);
  }
  return out;
}

// ---- Shader term (fur, skin, cloth). Goes right after `#include <lights_fragment_end>`.

export interface ProbeUniforms {
  /** 6 faces (+x, -x, +y, -y, +z, -z): bounce RGB times the gain, AO. */
  probeCube: THREE.IUniform<THREE.Vector4[]>;
  /** 0 = the old flat ambient, 1 = the probe's. */
  probeAmt: THREE.IUniform<number>;
}

export function probeUniforms(): ProbeUniforms {
  return { probeCube: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 1)) }, probeAmt: { value: 0 } };
}

export const PROBE_FRAG_DECL = '\nuniform vec4 probeCube[ 6 ];\nuniform float probeAmt;\n';
export const PROBE_FRAG_BODY = `
	vec3 nzPrN = inverseTransformDirection( normal, viewMatrix );
	vec3 nzPrN2 = nzPrN * nzPrN;
	vec4 nzPr = nzPrN2.x * ( nzPrN.x >= 0.0 ? probeCube[ 0 ] : probeCube[ 1 ] ) + nzPrN2.y * ( nzPrN.y >= 0.0 ? probeCube[ 2 ] : probeCube[ 3 ] ) + nzPrN2.z * ( nzPrN.z >= 0.0 ? probeCube[ 4 ] : probeCube[ 5 ] );
	float nzPrAo = mix( 1.0, nzPr.a, probeAmt );
	reflectedLight.indirectDiffuse *= nzPrAo;
	reflectedLight.indirectSpecular *= nzPrAo;
	reflectedLight.indirectDiffuse += probeAmt * nzPr.rgb * BRDF_Lambert( material.diffuseColor );`;

/**
 * Debug A/B only (`region('probes', {shader: false})`, the GPU cost check): leaves the term out of the actors' programs.
 * Normal play always compiles it in (one program per material either way); `probeAmt` 0 is the old flat ambient.
 */
let shaderTerm = true;
/** The probe term for an actor's `lights_fragment_end` patch, and its program key suffix. */
export const probeFragBody = (): string => (shaderTerm ? PROBE_FRAG_BODY : '');
export const probeProgramKey = (): string => (shaderTerm ? 'probe1' : 'noprobe');

/** Debug: the probe term in or out of every registered actor's programs (they recompile). Returns the new state. */
export function setProbeShader(on: boolean): boolean {
  if (on === shaderTerm) return on;
  shaderTerm = on;
  for (const a of actors) for (const m of a.materials) m.needsUpdate = true;
  return on;
}

// ---- Actors.

interface ProbeActor {
  object: THREE.Object3D;
  u: ProbeUniforms;
  materials: readonly THREE.Material[];
  /** Sample point over the object's origin (m): a rat's body, a human's hips. */
  lift: number;
  cur: ProbeSample;
  has: boolean;
  last: THREE.Vector3;
}

const actors = new Set<ProbeActor>();

/**
 * A character whose shaders use `u` (RatModel, HumanModel; `materials` are the ones patched, for the debug shader A/B).
 * Returns the unregister function (call it on dispose).
 */
export function registerProbeActor(object: THREE.Object3D, u: ProbeUniforms, lift: number, materials: readonly THREE.Material[] = []): () => void {
  const a: ProbeActor = { object, u, lift, materials, cur: probeSample(), has: false, last: new THREE.Vector3() };
  actors.add(a);
  return () => {
    actors.delete(a);
  };
}

function inScene(o: THREE.Object3D, scene: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (p === scene) return true;
    p = p.parent;
  }
  return false;
}

export interface ProbeStats {
  frames: number;
  /** Mean and worst CPU microseconds of `update` per frame (all actors). */
  usMean: number;
  usMax: number;
  /** Actors sampled in the last frame. */
  actors: number;
  registered: number;
}

/** Per region runtime: samples the grid at every character in the scene each frame and drives the follow fill. */
export class ProbeSystem {
  private grid: ProbeGrid | null = null;
  private readonly tmp = probeSample();
  private readonly at = new THREE.Vector3();
  private readonly fill: FillProbe = fillProbe();
  private wasOn = false;
  private sum = 0;
  private max = 0;
  private frames = 0;
  private lastActors = 0;
  /** Debug A/B (`region('probes', {on})`): null lets the grid and quality decide. */
  pinned: boolean | null = null;
  /** The player's smoothed sample of the last update (debug). */
  playerSample: ProbeSample | null = null;

  /**
   * One frame: `grid` is the current region's (null: none), `dt` the sim seconds since the last update, `player` the
   * player rat's model object (its sample drives the fill and the rim's hue), `on` the caller's switch (true on every preset since P7-182), `preset` and `rimPreset` the
   * look's fill and rim colours. Returns the fill, or null (the presets).
   */
  update(scene: THREE.Object3D, grid: ProbeGrid | null, dt: number, player: THREE.Object3D | null, on: boolean, preset: THREE.Color, rimPreset: THREE.Color): FillProbe | null {
    const t0 = performance.now();
    const live = !!grid && (this.pinned ?? on);
    if (grid !== this.grid) {
      this.grid = grid;
      for (const a of actors) a.has = false;
    }
    this.playerSample = null;
    if (!live || !grid) {
      if (this.wasOn) for (const a of actors) a.u.probeAmt.value = 0;
      this.wasOn = false;
      this.lastActors = 0;
      return null;
    }
    if (!this.wasOn) for (const a of actors) a.has = false;
    this.wasOn = true;
    let n = 0;
    let fill: FillProbe | null = null;
    for (const a of actors) {
      if (!inScene(a.object, scene)) continue;
      n++;
      a.object.getWorldPosition(this.at);
      this.at.y += a.lift;
      sampleProbeGrid(grid, this.at.x, this.at.y, this.at.z, this.tmp);
      if (!a.has || this.at.distanceToSquared(a.last) > PROBE_LOOK.snapDist * PROBE_LOOK.snapDist) {
        a.cur.faces.set(this.tmp.faces);
        a.cur.direct.set(this.tmp.direct);
        a.has = true;
      } else smoothProbe(a.cur, this.tmp, dt);
      a.last.copy(this.at);
      const cube = a.u.probeCube.value;
      for (let k = 0; k < 6; k++) {
        const o = k * 4;
        (cube[k] as THREE.Vector4).set((a.cur.faces[o] as number) * PROBE_LOOK.bounceGain, (a.cur.faces[o + 1] as number) * PROBE_LOOK.bounceGain, (a.cur.faces[o + 2] as number) * PROBE_LOOK.bounceGain, a.cur.faces[o + 3] as number);
      }
      a.u.probeAmt.value = 1;
      if (player && a.object === player) {
        fill = fillFromProbe(a.cur, preset, rimPreset, grid, this.fill);
        this.playerSample = a.cur;
      }
    }
    this.lastActors = n;
    const us = (performance.now() - t0) * 1000;
    this.sum += us;
    this.max = Math.max(this.max, us);
    this.frames++;
    return fill;
  }

  stats(reset = false): ProbeStats {
    const r1 = (v: number): number => Math.round(v * 10) / 10;
    const out = { frames: this.frames, usMean: r1(this.frames ? this.sum / this.frames : 0), usMax: r1(this.max), actors: this.lastActors, registered: actors.size };
    if (reset) {
      this.sum = 0;
      this.max = 0;
      this.frames = 0;
    }
    return out;
  }
}

// ---- Files and the build hook.

const FILES = import.meta.glob<string>('../data/probes/*.bin', { query: '?url', import: 'default', eager: true });

export function probeUrl(region: string, time: string): string | null {
  for (const [path, url] of Object.entries(FILES)) {
    const k = probeKeyOf(path);
    if (k && k.region === region && k.time === time) return url;
  }
  return null;
}

export interface ProbeStatus {
  region: string;
  time: string;
  state: 'applied' | 'off' | 'none' | 'stale' | 'error';
  reason?: string;
  /** The fresh build's probe hash (and the file's). */
  hash?: string;
  fileHash?: string;
  command?: string;
  dims?: [number, number, number];
  step?: [number, number, number];
  grid?: ProbeGrid;
  ms?: number;
}

const statuses = new WeakMap<THREE.Object3D, ProbeStatus>();

/** What the probe hook found for the region whose root this is (null: no hook ran). */
export function probeStatus(root: THREE.Object3D): ProbeStatus | null {
  return statuses.get(root) ?? null;
}

const files = new Map<string, Promise<ProbeFile>>();

async function inflate(buf: ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function loadProbeFile(url: string): Promise<ProbeFile> {
  let p = files.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`probe file ${url}: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(inflate)
      .then(decodeProbes);
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
}

/** `?probes=0` turns the probes off (A/B shots); the follow fill is then the preset's. */
export function readProbesOff(search: string): boolean {
  return new URLSearchParams(search).get('probes') === '0';
}

const sameSpec = (a: ProbeGridSpec, b: ProbeGridSpec): boolean => a.origin.every((v, i) => Math.abs(v - (b.origin[i] ?? NaN)) < 1e-6) && a.step.every((v, i) => Math.abs(v - (b.step[i] ?? NaN)) < 1e-6) && a.dims.every((v, i) => v === b.dims[i]);

/** Checks a decoded file against a fresh build. Pure three.js (the freshness test uses it in Node). */
export function checkProbeFile(root: THREE.Object3D, built: { colliders: Parameters<typeof probeGridFor>[1]; groundY: number }, file: ProbeFile, region: string, time: string): ProbeStatus {
  const spec = probeGridFor(region, built.colliders, built.groundY);
  if (!spec) return { region, time, state: 'none', reason: 'no colliders to place a grid' };
  const hash = probeHash(root, built.colliders, spec);
  const base: ProbeStatus = { region, time, state: 'stale', hash, fileHash: file.header.hash, command: probeCommand(region, time), dims: spec.dims, step: spec.step };
  if (hash !== file.header.hash || !sameSpec(spec, file.header)) return { ...base, reason: 'the region\'s colliders, lights or grid changed since the probe bake' };
  return { ...base, state: 'applied', grid: gridFromFile(file) };
}

/** The build hook (main.ts adds it): loads the region's probe file for its time of day and checks it is fresh. */
export function createProbeHook(search: string): RegionBuildHook {
  const off = readProbesOff(search);
  // P7-197: not in a ship build: there every file crosses the network, so each region loads only its own (the region
  // manager's background preload of the next region fetches it early); all of them at boot cost the first load 4 MB.
  if (!__SHIP__ && !off && typeof window !== 'undefined') {
    const prefetch = (): void => {
      for (const url of Object.values(FILES)) void loadProbeFile(url).catch(() => undefined);
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(prefetch, { timeout: 3000 });
    else setTimeout(prefetch, 500);
  }
  return async (job) => {
    // P4-026: the past era has its own files (`<region>.past_<time>.bin`).
    const time = bakeSlot(job.variant);
    const root = job.built.root;
    const t0 = performance.now();
    // The fresh build's hash is always recorded: the bake tool checks its own against it.
    const spec = probeGridFor(job.id, job.built.colliders, job.built.groundY);
    const hash = spec ? { hash: probeHash(root, job.built.colliders, spec) } : {};
    if (off) {
      statuses.set(root, { region: job.id, time, state: 'off', reason: '?probes=0', ...hash });
      return;
    }
    const url = probeUrl(job.id, time);
    if (!url) {
      statuses.set(root, { region: job.id, time, state: 'none', reason: `no probes for ${job.id} at ${time} (flat ambient)`, ...hash });
      return;
    }
    try {
      const file = await loadProbeFile(url);
      const s = checkProbeFile(root, job.built, file, job.id, time);
      s.ms = Math.round((performance.now() - t0) * 10) / 10;
      statuses.set(root, s);
    } catch (e) {
      statuses.set(root, { region: job.id, time, state: 'error', reason: String(e instanceof Error ? e.message : e) });
    }
  };
}
