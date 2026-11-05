import * as THREE from 'three';
import type { ColliderDesc } from '../physics/colliders';
import { bakeCommand } from './bakeData';

/**
 * P2B-007 character light probes, the pure half: where a region's probe grid sits, the hash that ties a probe file to the
 * build it was traced on, and the file container. No DOM, no GPU: the runtime (`probes.ts`), the bake tool (`bakeTrace.ts`
 * `computeProbes`, driven by `harness/bin/bakelight.mjs`) and the freshness test (`probeFiles.test.ts`, the region built in
 * Node) all use it.
 *
 * A grid is an ambient cube per probe: 6 faces (+x, -x, +y, -y, +z, -z) of one bounce of the region's practical lights
 * (RGB, the light's own hue) and the sky visibility (AO), plus the direct light of the practicals at the probe (RGB, the
 * mean over the 6 faces, shadow rays), which scales and tints the follow fill. Files live beside the vertex bake as
 * `src/data/probes/<region>.<time>.bin` (gzip): regions without a vertex bake yet (the kitchen, the street, the alley)
 * still get probes for the humans there.
 */

/** File format version (part of the hash). */
export const PROBE_VERSION = 1;

/** How probes are traced. Changing a number changes the hash, so every probe file must be baked again. */
export const PROBE_PARAMS = {
  /** Cosine rays per cube face. */
  rays: 32,
  /** AO reach (m): a character's ambient is shaded by things within this, fading to nothing at the radius. */
  aoRadius: 0.5,
  /** Bounce reach (m). */
  far: 3,
  /** Soft knee on each light's irradiance (the vertex bake's: a probe beside a candle does not outshine the room). */
  knee: 1.0,
  /** Shadow rays to a light stop this far short of it (m): a lantern's own paper body does not shade its pool. */
  lightClear: 0.2,
  /**
   * Share of a light's direct light a probe keeps when its shadow ray is blocked: the game draws practicals without shadows,
   * so a character behind a wall from a lamp is still lit by it, only less than in its pool (the cold leak behind the den's
   * culvert bars still tints the trench in front of them).
   */
  shadowFloor: 0.35,
  /** Lowest probe layer over the region's ground (m): a rat's body centre. */
  lift: 0.05,
  /** Highest probe layer over the ground (m): a human's chest. */
  top: 1.8,
  /** Most probes in one grid: a bigger box spreads them wider (`probeGridFor`). */
  maxProbes: 6000,
} as const;

/** Grid spacing per region, [horizontal, vertical] m. Rat hubs and rooms get a finer grid; the default is the brief's. */
export const PROBE_SPACING: Record<string, readonly [number, number]> = {
  den: [0.5, 0.25],
  ramen_kitchen: [0.5, 0.25],
  // P2B-023: the den kitchen pipe is 0.33 m across; a probe every 0.25 m puts samples inside it and on the shelf.
  conn_den_kitchen: [0.25, 0.2],
  // P5-013: the sento to the storm drains pipe is 0.4 m across: as the den kitchen pipe.
  conn_sento_drains: [0.25, 0.2],
  // P5-018: the koban exit vent's duct to the alley is 0.4 m across: as the den kitchen pipe.
  conn_koban_alley: [0.25, 0.2],
  // P3-028: the storm drains' entrance chamber (4.8 m across, the rat on a landing and a 24 cm ledge).
  storm_drains: [0.5, 0.25],
};
export const PROBE_SPACING_DEFAULT: readonly [number, number] = [1.0, 0.5];
/**
 * P5-026: regions allowed more probes than `PROBE_PARAMS.maxProbes` (a long region whose rat scale rooms must keep their fine
 * grid): the storm drains run from the entrance chamber through the reach and the fortress to Gonzo's 14 m arena.
 */
export const PROBE_MAX: Record<string, number> = { storm_drains: 26_000 };

/** Largest committed probe file (gzip), bytes. */
export const PROBE_FILE_MAX = 160 * 1024;

/** Bytes per probe in the file: 6 faces x RGBA (sqrt bounce, AO), then direct RGB and a spare byte. */
export const PROBE_STRIDE = 28;

export interface ProbeGridSpec {
  /** World position of probe (0, 0, 0). */
  origin: [number, number, number];
  /** Spacing (m) along x, y, z. */
  step: [number, number, number];
  /** Probes along x, y, z (each at least 1). */
  dims: [number, number, number];
}

/** Axis aligned bounds of a region's solid colliders (sensors left out). Pure. */
export function colliderBounds(colliders: readonly ColliderDesc[]): THREE.Box3 {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (const c of colliders) {
    if (c.sensor) continue;
    if (c.shape === 'box') {
      if (c.rot) q.set(c.rot[0], c.rot[1], c.rot[2], c.rot[3]);
      else q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw ?? 0);
      for (let k = 0; k < 8; k++) {
        p.set(k & 1 ? c.half[0] : -c.half[0], k & 2 ? c.half[1] : -c.half[1], k & 4 ? c.half[2] : -c.half[2]).applyQuaternion(q);
        box.expandByPoint(p.set(p.x + c.pos[0], p.y + c.pos[1], p.z + c.pos[2]));
      }
    } else if (c.shape === 'cylinder') {
      const r = c.rot ? Math.max(c.radius, c.halfHeight) : c.radius;
      const h = c.rot ? r : c.halfHeight;
      box.expandByPoint(p.set(c.pos[0] - r, c.pos[1] - h, c.pos[2] - r));
      box.expandByPoint(p.set(c.pos[0] + r, c.pos[1] + h, c.pos[2] + r));
    } else {
      const pts = c.shape === 'convex' ? c.points : c.vertices;
      for (let i = 0; i + 2 < pts.length; i += 3) box.expandByPoint(p.set(pts[i] ?? 0, pts[i + 1] ?? 0, pts[i + 2] ?? 0));
    }
  }
  return box;
}

/**
 * The probe grid of a region: its collider box in x and z (a probe every `spacing`), from `PROBE_PARAMS.lift` to
 * `PROBE_PARAMS.top` over the ground. A box too big for `maxProbes` spreads the probes wider. Pure.
 */
export function probeGridFor(region: string, colliders: readonly ColliderDesc[], groundY: number): ProbeGridSpec | null {
  const b = colliderBounds(colliders);
  if (b.isEmpty()) return null;
  const [h0, v] = PROBE_SPACING[region] ?? PROBE_SPACING_DEFAULT;
  const round = (x: number): number => Math.round(x * 1000) / 1000;
  const x0 = round(b.min.x);
  const z0 = round(b.min.z);
  const y0 = round(groundY + PROBE_PARAMS.lift);
  const ny = Math.max(1, Math.floor((PROBE_PARAMS.top - PROBE_PARAMS.lift) / v + 1e-6) + 1);
  let h = h0;
  for (;;) {
    const nx = Math.max(1, Math.ceil((b.max.x - x0) / h - 1e-6) + 1);
    const nz = Math.max(1, Math.ceil((b.max.z - z0) / h - 1e-6) + 1);
    if (nx * ny * nz <= (PROBE_MAX[region] ?? PROBE_PARAMS.maxProbes) || h > 1000) return { origin: [x0, y0, z0], step: [h, v, h], dims: [nx, ny, nz] };
    h = round(h * 1.25);
  }
}

// ---- Hash: the grid, the region's solid colliders (to 1 cm) and its lights (place and reach), plus the parameters. A
// change to the solid layout or a light's place makes the file stale; visual only props, light colour and intensity do not.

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

export function probeHash(root: THREE.Object3D, colliders: readonly ColliderDesc[], spec: ProbeGridSpec): string {
  const h = new Hasher();
  h.int(PROBE_VERSION);
  for (const v of [PROBE_PARAMS.rays, PROBE_PARAMS.aoRadius, PROBE_PARAMS.far, PROBE_PARAMS.knee, PROBE_PARAMS.lightClear, PROBE_PARAMS.shadowFloor, PROBE_PARAMS.lift, PROBE_PARAMS.top]) h.int(Math.round(v * 1000));
  for (const v of [...spec.origin, ...spec.step]) h.int(Math.round(v * 1000));
  for (const v of spec.dims) h.int(v);
  const cm = (v: number): void => h.int(Math.round(v * 100));
  for (const c of colliders) {
    if (c.sensor) continue;
    h.str(c.shape);
    if (c.shape === 'box') {
      c.pos.forEach(cm);
      c.half.forEach(cm);
      if (c.rot) c.rot.forEach((v) => h.int(Math.round(v * 1000)));
      else h.int(Math.round((c.yaw ?? 0) * 1000));
    } else if (c.shape === 'cylinder') {
      c.pos.forEach(cm);
      cm(c.halfHeight);
      cm(c.radius);
      if (c.rot) c.rot.forEach((v) => h.int(Math.round(v * 1000)));
    } else {
      const pts = c.shape === 'convex' ? c.points : c.vertices;
      h.int(pts.length);
      for (let i = 0; i < pts.length; i += 3) cm(pts[i] ?? 0);
    }
  }
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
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
  return h.hex();
}

/** The probe bake's command line for a region and slot (`bakeSlot`: `past_night` adds `--era past`). */
export function probeCommand(region: string, slot: string): string {
  return `${bakeCommand(region, slot)} --probes-only`;
}

export interface ProbeHeader {
  v: number;
  region: string;
  time: string;
  hash: string;
  origin: [number, number, number];
  step: [number, number, number];
  dims: [number, number, number];
  /** Face RGB in the file is sqrt(bounce / bounceMax). */
  bounceMax: number;
  /** Direct RGB in the file is sqrt(direct / directMax). */
  directMax: number;
  rays: number;
  /** Probes traced inside solid geometry, filled from their neighbours. */
  filled: number;
  command: string;
  lights?: number;
}

// ---- Container: "NZPR", u32 header length, JSON header, then the probe bytes as PROBE_STRIDE delta coded planes (one
// plane per byte of the stride, so gzip finds the smooth runs). The file on disk is this container gzipped.

const MAGIC = [0x4e, 0x5a, 0x50, 0x52];

export interface ProbeFile {
  header: ProbeHeader;
  /** PROBE_STRIDE bytes per probe, x fastest, then y, then z. */
  bytes: Uint8Array;
}

export function encodeProbes(header: ProbeHeader, bytes: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const n = bytes.length / PROBE_STRIDE;
  const out = new Uint8Array(8 + json.length + bytes.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  let o = 8 + json.length;
  for (let c = 0; c < PROBE_STRIDE; c++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const v = bytes[i * PROBE_STRIDE + c] ?? 0;
      out[o++] = (v - prev) & 255;
      prev = v;
    }
  }
  return out;
}

export function decodeProbes(data: Uint8Array): ProbeFile {
  for (let i = 0; i < 4; i++) if (data[i] !== MAGIC[i]) throw new Error('not a probe file');
  const len = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + len))) as ProbeHeader;
  if (header.v !== PROBE_VERSION) throw new Error(`probe file version ${header.v}, the game reads ${PROBE_VERSION}`);
  const body = data.subarray(8 + len);
  const n = header.dims[0] * header.dims[1] * header.dims[2];
  if (body.length !== n * PROBE_STRIDE) throw new Error(`probe file holds ${body.length} bytes, ${n} probes need ${n * PROBE_STRIDE}`);
  const bytes = new Uint8Array(body.length);
  let o = 0;
  for (let c = 0; c < PROBE_STRIDE; c++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      prev = (prev + (body[o++] ?? 0)) & 255;
      bytes[i * PROBE_STRIDE + c] = prev;
    }
  }
  return { header, bytes };
}

/** `<region>.<time>` of a probe file path (`src/data/probes/den.night.bin`), or null. */
export function probeKeyOf(path: string): { region: string; time: string } | null {
  const m = /([a-z0-9_]+)\.([a-z_]+)\.bin$/.exec(path);
  return m ? { region: m[1] as string, time: m[2] as string } : null;
}
