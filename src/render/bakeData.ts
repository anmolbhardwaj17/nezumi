import * as THREE from 'three';

/**
 * P2B-006 baked light, the pure half: which meshes a region bakes, the layout hash that ties a bake file to the geometry it
 * was traced on, and the file container. No DOM, no GPU: the runtime (`bake.ts`), the bake tool (`bakeTrace.ts` driven by
 * `harness/bin/bakelight.mjs`) and the freshness test (`bakeFiles.test.ts`, the region built in Node) all use it, so all
 * three agree on the targets, their order and the hash.
 *
 * Targets are the meshes a region marks `userData.bake = 'target'`: everything `mergeStaticMeshes` was given (walls,
 * floors, vault, ribs, pipes, merged or left alone). `PropBatch` meshes (merged and instanced props) are marked
 * `'occluder'`: they shade the bake (contact shadows on the floor round them) but get none themselves (their vertices would
 * put the file over its size limit; the screen space AO shades them). Water, doors, actors, physics props and anything
 * that moves are never listed, so they are neither baked nor occluders.
 */

/** File format version (part of the hash: a new layout of the data makes old files stale). */
export const BAKE_VERSION = 2;

/** How a bake is traced. Changing a number here changes the hash, so every file must be baked again. */
export const BAKE_PARAMS = {
  /** Cosine rays per vertex (AO and one bounce). */
  rays: 48,
  /** AO reach (m): a hit closer than this occludes, fading to nothing at the radius. */
  aoRadius: 0.3,
  /** Bounce reach (m): hits further away add no bounce. */
  far: 2.5,
  /** Soft knee on each light's irradiance at a bounce surface (three's units; a 1.5 cd candle at 1 m is about 1.5). */
  bounceKnee: 1.0,
  /**
   * The bounce takes its light's hue (the bouncing surface's albedo luminance, not its colour): STYLE_BIBLE practicals
   * spill their own colour, warm by the sodium lamps and lanterns, cyan by the cold lamps, even off red brick.
   */
  lightHue: true,
  /**
   * Shadow rays stop this far short of a light (m), as the probes' (`PROBE_PARAMS.lightClear`): a light inside its own
   * fixture (the den's paper lanterns, the stove's vent) still lights the floor under it. P2B-019: it was 0.02, and the
   * lantern over Haru's nest shaded its own pool's bounce with its paper body.
   */
  lightClear: 0.2,
  /** Wide triangles are split to this edge length first (`tessellate.ts`, the base density). */
  tess: 0.5,
  /**
   * Then, round by round, a triangle is split again (its longest edge) where the bake changes across it: AO range over its
   * corners and centre above `aoTol`, or the bounce (sqrt scale) above `bounceTol`, down to edges of `minEdge`. Contact
   * shadows and light edges get the density, open floor and wall stay coarse.
   */
  minEdge: 0.08,
  aoTol: 0.07,
  bounceTol: 0.06,
  maxRounds: 10,
  /** At most this many triangles more than the region drew before (base density plus every round), worst error first. */
  maxAddedTriangles: 20_000,
} as const;

/** Largest committed bake file (gzip), bytes. */
export const BAKE_FILE_MAX = 400 * 1024;

export interface BakeMeshInfo {
  name: string;
  /** Vertex count after the splits (what the data holds for this mesh). */
  verts: number;
  /** Split passes recorded for this mesh (base density, then the bake's own rounds). */
  passes: number;
}

export interface BakeHeader {
  v: number;
  region: string;
  time: string;
  /** Layout hash of the build the bake was traced on (`layoutHash`). */
  hash: string;
  rays: number;
  aoRadius: number;
  far: number;
  tess: number;
  /** RGB in the file is sqrt(bounce / bounceMax); the shader squares it back. */
  bounceMax: number;
  meshes: BakeMeshInfo[];
  verts: number;
  /** The command that made it (shown by the stale test). */
  command: string;
  lights?: number;
}

/**
 * P2B-104 bake fill: a light that only the vertex bake sees. It is no `THREE.Light` (no GPU cost, never in the light gem's
 * `collectRegionLights`, never in the character probes): a plain marker under the region root whose direct diffuse light
 * (shadow rays through the bake's occluders, three's falloff, no specular) is written into the baked vertices of the static
 * meshes, scaled so it renders like a real point light of the same numbers. Use it for a soft motivated spill a player
 * needs to read a dark corner (the light round an opening) where a real light would move the stealth light or cost every
 * lit pixel. Statics only: props and characters do not get it.
 */
export interface BakeFill {
  color: number;
  /** Candela, as a `THREE.PointLight` (the colour times this, diffuse only). */
  intensity: number;
  /** Cutoff (m), as a `THREE.PointLight.distance` (0 = none). */
  distance: number;
  /** As a `THREE.PointLight.decay`. */
  decay: number;
}

const FILL_KEY = 'bakeFill';

/** Adds a bake fill marker at `pos` (root space) under `root` and returns it. */
export function addBakeFill(root: THREE.Object3D, pos: readonly [number, number, number], fill: BakeFill, name = 'bake_fill'): THREE.Object3D {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(pos[0], pos[1], pos[2]);
  o.userData[FILL_KEY] = { ...fill };
  root.add(o);
  return o;
}

/** The bake fill of a marker object, or null. */
export function bakeFillOf(o: THREE.Object3D): BakeFill | null {
  const f = o.userData?.[FILL_KEY] as BakeFill | undefined;
  return f && typeof f.intensity === 'number' ? f : null;
}

/**
 * P4-026: the slot of a bake or probe file: the time of day in the present (`den.night.bin`), `past_<time>` in the past era
 * (`den.past_night.bin`: the flashback builds drop and add props, so their layout is their own).
 */
export function bakeSlot(v: { time: string; era?: string }): string {
  return v.era === 'past' ? `past_${v.time}` : v.time;
}

/** The time and era a slot was baked at (the inverse of `bakeSlot`). */
export function slotVariant(slot: string): { time: string; era: 'present' | 'past' } {
  const m = /^past_([a-z]+)$/.exec(slot);
  return m ? { time: m[1] as string, era: 'past' } : { time: slot, era: 'present' };
}

/** The bake tool's command line for a region and slot. */
export function bakeCommand(region: string, slot: string): string {
  const v = slotVariant(slot);
  return `node harness/bin/bakelight.mjs ${region} --time ${v.time}${v.era === 'past' ? ' --era past' : ''}`;
}

/**
 * P5-049: `userData[RENDER_CULL]` marks a drawable a region hides only to save draws (the storm drains' reach while the
 * camera is in the entrance chamber). It is part of the layout all the same: the bake, the probes and the layout hash read
 * it as shown, so a trace or a hash taken while it is hidden is the same as one taken while it is shown.
 */
export const RENDER_CULL = 'renderCull';

/** False when `o` or a parent below `stop` is hidden (a render cull's hiding does not count). */
export function shownForTrace(o: THREE.Object3D, stop: THREE.Object3D | null): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== stop; p = p.parent) if (!p.visible && p.userData[RENDER_CULL] !== true) return false;
  return true;
}

function worldVisible(o: THREE.Object3D, root: THREE.Object3D): boolean {
  return shownForTrace(o, root.parent);
}

/** True for a material the bake patches (it has the lit `reflectedLight` terms). */
export function litMaterial(m: THREE.Material | null | undefined): boolean {
  const x = m as (THREE.Material & Record<string, unknown>) | null | undefined;
  return !!x && (x['isMeshStandardMaterial'] === true || x['isMeshLambertMaterial'] === true || x['isMeshPhongMaterial'] === true);
}

/**
 * P2B-021: a target's own base density (m, `userData.bakeTess`), else `BAKE_PARAMS.tess`. A region marks surfaces the rat
 * never sees up close (the arcade's upper walls, the street past its ends) coarser, so a long region stays inside the
 * bake's triangle budget. Only a set value goes into the layout hash, so regions that set none keep their hash.
 */
export function bakeTessOf(m: THREE.Object3D): number {
  const t = m.userData['bakeTess'];
  return typeof t === 'number' && t > 0 ? t : BAKE_PARAMS.tess;
}

/**
 * P5-056: a target's own share of the bake's triangle budget (`userData.bakeBudget = {group, max}`), or null. Every target
 * of a group adds at most `max` triangles together (base density plus refine rounds, worst error first), inside the
 * region's `BAKE_PARAMS.maxAddedTriangles`. A long region caps the parts the rat crosses at speed so their bake does not
 * cost more GPU than its cap, without coarser base density (a coarse base on a floor leaves only AO corner vertices).
 * Only a set value goes into the layout hash.
 */
export interface BakeBudget {
  group: string;
  max: number;
}
export function bakeBudgetOf(m: THREE.Object3D): BakeBudget | null {
  const b = m.userData['bakeBudget'] as Partial<BakeBudget> | undefined;
  return b && typeof b.group === 'string' && typeof b.max === 'number' && b.max >= 0 ? { group: b.group, max: Math.floor(b.max) } : null;
}

/** The meshes of `root` the bake writes to, in scene graph order (the order of the data in the file). */
export function bakeTargets(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData['bake'] !== 'target') return;
    if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(m.material) || !litMaterial(m.material)) return;
    if (!m.geometry.getAttribute('position') || !m.geometry.getAttribute('normal')) return;
    if (!worldVisible(m, root)) return;
    out.push(m);
  });
  return out;
}

/** Targets plus the instanced batch meshes, opaque and shown: what the bake's rays can hit. */
export function bakeOccluders(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const tag = m.userData?.['bake'];
    if (!m.isMesh || (tag !== 'target' && tag !== 'occluder')) return;
    if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!mat || (mat.transparent && mat.opacity < 0.6) || mat.blending === THREE.AdditiveBlending || !mat.depthWrite) return;
    if (!worldVisible(m, root)) return;
    out.push(m);
  });
  return out;
}

// ---- Layout hash: two 32 bit multiply-xor streams over integers (positions in mm, normals in hundredths, indices).

class Hasher {
  a = 0x811c9dc5 | 0;
  b = 0x5bd1e995 | 0;
  int(v: number): void {
    const x = v | 0;
    this.a = Math.imul(this.a ^ x, 0x01000193);
    this.b = Math.imul(this.b ^ x, 0x85ebca6b) ^ (this.b >>> 13);
  }
  str(s: string): void {
    this.int(s.length);
    for (let i = 0; i < s.length; i++) this.int(s.charCodeAt(i));
  }
  hex(): string {
    return (this.a >>> 0).toString(16).padStart(8, '0') + (this.b >>> 0).toString(16).padStart(8, '0');
  }
}

/** Plain values of an attribute (a copy only when interleaved or normalized). */
function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): ArrayLike<number> {
  if (!(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && !a.normalized) return (a as THREE.BufferAttribute).array as ArrayLike<number>;
  const out = new Float64Array(a.count * a.itemSize);
  for (let i = 0, o = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[o++] = a.getComponent(i, c);
  return out;
}

export interface BakeLayout {
  hash: string;
  targets: THREE.Mesh[];
  /** Vertices before tessellation (a size hint). */
  verts: number;
}

/**
 * The layout hash of a freshly built region: every target's geometry (positions to 1 mm and normals in the root's space,
 * indices), every occluder's counts, placement and every 16th vertex, and every light's place and reach, plus the bake
 * parameters. A geometry or light change makes it differ, so
 * the runtime ignores a stale file and the freshness test fails. Never hashes what a region's update changes (light
 * intensity and colour, visibility toggles of dynamic meshes).
 */
export function layoutHash(root: THREE.Object3D): BakeLayout {
  const h = new Hasher();
  h.int(BAKE_VERSION);
  h.int(Math.round(BAKE_PARAMS.tess * 1000));
  h.int(BAKE_PARAMS.rays);
  h.int(Math.round(BAKE_PARAMS.aoRadius * 1000));
  h.int(Math.round(BAKE_PARAMS.far * 1000));
  h.int(Math.round(BAKE_PARAMS.minEdge * 1000));
  h.int(Math.round(BAKE_PARAMS.bounceKnee * 1000));
  h.int(BAKE_PARAMS.lightHue ? 1 : 0);
  h.int(Math.round(BAKE_PARAMS.aoTol * 1000));
  h.int(Math.round(BAKE_PARAMS.bounceTol * 1000));
  h.int(BAKE_PARAMS.maxRounds);
  h.int(BAKE_PARAMS.maxAddedTriangles);
  h.int(Math.round(BAKE_PARAMS.lightClear * 1000));
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const nm = new THREE.Matrix3();
  const e = m.elements;
  const targets = bakeTargets(root);
  let verts = 0;
  for (const t of targets) {
    m.multiplyMatrices(toRoot, t.matrixWorld);
    nm.getNormalMatrix(m);
    const ne = nm.elements;
    const g = t.geometry;
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    h.int(pos.count);
    h.int(g.index ? g.index.count : -1);
    if (typeof t.userData['bakeTess'] === 'number') h.int(7_000_000 + Math.round(bakeTessOf(t) * 1000));
    const budget = bakeBudgetOf(t);
    if (budget) {
      h.str(budget.group);
      h.int(8_000_000 + budget.max);
    }
    verts += pos.count;
    const P = plain(pos);
    const N = plain(nrm);
    const [e0, e1, e2, , e4, e5, e6, , e8, e9, e10, , e12, e13, e14] = e as unknown as number[];
    const [n0, n1, n2, n3, n4, n5, n6, n7, n8] = ne as unknown as number[];
    // Hand inlined (the hash runs at every load of a baked region: 150k vertices in a few ms).
    let ha = h.a;
    let hb = h.b;
    for (let i = 0; i < pos.count * 3; i += 3) {
      const x = P[i] as number;
      const y = P[i + 1] as number;
      const z = P[i + 2] as number;
      const nx = N[i] as number;
      const ny = N[i + 1] as number;
      const nz = N[i + 2] as number;
      const q0 = Math.round(((e0 as number) * x + (e4 as number) * y + (e8 as number) * z + (e12 as number)) * 1000) | 0;
      const q1 = Math.round(((e1 as number) * x + (e5 as number) * y + (e9 as number) * z + (e13 as number)) * 1000) | 0;
      const q2 = Math.round(((e2 as number) * x + (e6 as number) * y + (e10 as number) * z + (e14 as number)) * 1000) | 0;
      const q3 = Math.round(((n0 as number) * nx + (n3 as number) * ny + (n6 as number) * nz) * 100) | 0;
      const q4 = Math.round(((n1 as number) * nx + (n4 as number) * ny + (n7 as number) * nz) * 100) | 0;
      const q5 = Math.round(((n2 as number) * nx + (n5 as number) * ny + (n8 as number) * nz) * 100) | 0;
      ha = Math.imul(ha ^ q0, 0x01000193);
      ha = Math.imul(ha ^ q1, 0x01000193);
      ha = Math.imul(ha ^ q2, 0x01000193);
      ha = Math.imul(ha ^ q3, 0x01000193);
      ha = Math.imul(ha ^ q4, 0x01000193);
      ha = Math.imul(ha ^ q5, 0x01000193);
      hb = Math.imul(hb ^ (q0 + q1 * 31 + q2 * 961), 0x85ebca6b) ^ (hb >>> 13);
      hb = Math.imul(hb ^ (q3 + q4 * 257 + q5 * 65537), 0x85ebca6b) ^ (hb >>> 13);
    }
    if (g.index) {
      const I = g.index.array as ArrayLike<number>;
      for (let i = 0; i < I.length; i++) {
        const v = I[i] as number;
        ha = Math.imul(ha ^ v, 0x01000193);
        hb = Math.imul(hb ^ v, 0x85ebca6b) ^ (hb >>> 13);
      }
    }
    h.a = ha;
    h.b = hb;
  }
  // Occluders (props) shade the bake: their counts, every 16th vertex and their instance matrices go in too (cheap).
  const im = new THREE.Matrix4();
  for (const o of bakeOccluders(root)) {
    if (o.userData['bake'] !== 'occluder') continue;
    m.multiplyMatrices(toRoot, o.matrixWorld);
    const pos = o.geometry.getAttribute('position');
    const P = plain(pos);
    h.int(pos.count);
    h.int(o.geometry.index ? o.geometry.index.count : -1);
    const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh) : null;
    if (inst) {
      h.int(inst.count);
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, im);
        im.premultiply(m);
        for (const v of im.elements) h.int(Math.round(v * 1000));
      }
    } else for (const v of m.elements) h.int(Math.round(v * 1000));
    for (let i = 0; i < pos.count * 3; i += 48) {
      h.int(Math.round((P[i] as number) * 1000));
      h.int(Math.round((P[i + 1] as number) * 1000));
      h.int(Math.round((P[i + 2] as number) * 1000));
    }
  }
  const p = new THREE.Vector3();
  root.traverse((o) => {
    const l = o as THREE.PointLight;
    if (!l.isLight || !((l as THREE.PointLight).isPointLight || (l as unknown as THREE.SpotLight).isSpotLight)) return;
    // P6-016: a runtime view's render only light (a gas chamber's lamp) joins the root after the build's hash.
    if (l.userData['noBakeHash'] === true) return;
    l.getWorldPosition(p).applyMatrix4(toRoot);
    h.str(l.type);
    h.int(Math.round(p.x * 1000));
    h.int(Math.round(p.y * 1000));
    h.int(Math.round(p.z * 1000));
    h.int(Math.round(l.distance * 1000));
  });
  // P2B-104 bake fills: nothing changes them at runtime, so their colour and intensity go in too.
  root.traverse((o) => {
    const f = bakeFillOf(o);
    if (!f) return;
    o.getWorldPosition(p).applyMatrix4(toRoot);
    h.str('fill');
    h.int(Math.round(p.x * 1000));
    h.int(Math.round(p.y * 1000));
    h.int(Math.round(p.z * 1000));
    h.int(f.color);
    h.int(Math.round(f.intensity * 1000));
    h.int(Math.round(f.distance * 1000));
    h.int(Math.round(f.decay * 1000));
  });
  return { hash: h.hex(), targets, verts };
}

// ---- Container: "NZBK", u32 header length, JSON header, u32 split stream length, the split stream, then the vertex data
// as four delta coded planes (R, G, B, A). Planes and deltas let gzip find the long smooth runs; the file on disk is this
// container gzipped (the bake tool writes it, the runtime inflates it with DecompressionStream).
//
// Split stream (varints): per target mesh the number of passes; per pass the number of splits, then each split as
// zigzag(triangle index - previous) * 8 + edge mask (`Refiner.replay`).

const MAGIC = [0x4e, 0x5a, 0x42, 0x4b];

/** Per mesh, per pass: pairs of (triangle index, edge mask), as `Refiner.passes` records them. */
export type BakeSplits = number[][][];

function pushVarint(out: number[], v: number): void {
  let x = v;
  while (x >= 128) {
    out.push((x % 128) + 128);
    x = Math.floor(x / 128);
  }
  out.push(x);
}

export function encodeSplits(splits: BakeSplits): Uint8Array {
  const out: number[] = [];
  for (const passes of splits) {
    pushVarint(out, passes.length);
    for (const pass of passes) {
      pushVarint(out, pass.length / 2);
      let prev = 0;
      for (let k = 0; k + 1 < pass.length; k += 2) {
        const t = pass[k] ?? 0;
        const d = t - prev;
        prev = t;
        pushVarint(out, (d >= 0 ? d * 2 : -d * 2 - 1) * 8 + (pass[k + 1] ?? 0));
      }
    }
  }
  return new Uint8Array(out);
}

export function decodeSplits(bytes: Uint8Array, meshes: number): Int32Array[][] {
  let o = 0;
  const read = (): number => {
    let v = 0;
    let mul = 1;
    for (;;) {
      const b = bytes[o++];
      if (b === undefined) throw new Error('split stream ends early');
      v += (b & 127) * mul;
      if (b < 128) return v;
      mul *= 128;
    }
  };
  const out: Int32Array[][] = [];
  for (let m = 0; m < meshes; m++) {
    const passes: Int32Array[] = [];
    const np = read();
    for (let p = 0; p < np; p++) {
      const n = read();
      const pass = new Int32Array(n * 2);
      let prev = 0;
      for (let k = 0; k < n; k++) {
        const v = read();
        const mask = v % 8;
        const z = (v - mask) / 8;
        const d = z % 2 === 0 ? z / 2 : -(z + 1) / 2;
        prev += d;
        pass[k * 2] = prev;
        pass[k * 2 + 1] = mask;
      }
      passes.push(pass);
    }
    out.push(passes);
  }
  if (o !== bytes.length) throw new Error(`split stream has ${bytes.length - o} bytes left over`);
  return out;
}

export interface BakeFile {
  header: BakeHeader;
  /** Per target, per pass: (triangle index, edge mask) pairs. */
  splits: Int32Array[][];
  /** Interleaved RGBA8 per vertex, every target in order. */
  rgba: Uint8Array;
}

/** `rgba` is interleaved RGBA8 per vertex (all targets in order). */
export function encodeBake(header: BakeHeader, splits: BakeSplits, rgba: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const sp = encodeSplits(splits);
  const n = rgba.length / 4;
  const out = new Uint8Array(12 + json.length + sp.length + rgba.length);
  const dv = new DataView(out.buffer);
  out.set(MAGIC, 0);
  dv.setUint32(4, json.length, true);
  out.set(json, 8);
  dv.setUint32(8 + json.length, sp.length, true);
  out.set(sp, 12 + json.length);
  let o = 12 + json.length + sp.length;
  for (let c = 0; c < 4; c++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const v = rgba[i * 4 + c] ?? 0;
      out[o++] = (v - prev) & 255;
      prev = v;
    }
  }
  return out;
}

export function decodeBake(bytes: Uint8Array): BakeFile {
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) throw new Error('not a bake file');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len))) as BakeHeader;
  if (header.v !== BAKE_VERSION) throw new Error(`bake file version ${header.v}, the game reads ${BAKE_VERSION}`);
  const spLen = dv.getUint32(8 + len, true);
  const splits = decodeSplits(bytes.subarray(12 + len, 12 + len + spLen), header.meshes.length);
  const body = bytes.subarray(12 + len + spLen);
  const n = body.length / 4;
  if (n !== header.verts) throw new Error(`bake file holds ${n} vertices, header says ${header.verts}`);
  const rgba = new Uint8Array(body.length);
  let o = 0;
  for (let c = 0; c < 4; c++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      prev = (prev + (body[o++] ?? 0)) & 255;
      rgba[i * 4 + c] = prev;
    }
  }
  return { header, splits, rgba };
}

/** `<region>.<time>` of a bake file path (`src/data/bake/den.night.bin`), or null. */
export function bakeKeyOf(path: string): { region: string; time: string } | null {
  const m = /([a-z0-9_]+)\.([a-z_]+)\.bin$/.exec(path);
  return m ? { region: m[1] as string, time: m[2] as string } : null;
}
