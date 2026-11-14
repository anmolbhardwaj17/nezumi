/**
 * P7-252: a small vertex light painter for backdrop geometry (the shotengai's street ends, the rooftops' city ring). It
 * collects unlit triangles and bakes light into their vertex colours once at build: an ambient, a sky term by how far a
 * face looks up, a sun by day, fake point lights with a soft falloff, street light rising up walls, grime noise, and a
 * depth veil toward the horizon colour. Drawn with an unlit `MeshBasicMaterial` (vertexColors), it costs no lights, no
 * bake, no probes and never enters a region's bake hash; lit points are HDR vertex colours over the bloom knee. `Glows`
 * collects additive quads (halos, pools, water streaks) over a radial texture (`haloPixels`). Pure: no scene state, no
 * randomness (hashes).
 */
import * as THREE from 'three';
import { hashUnit } from '../../render/flicker';

export type V3 = [number, number, number];
export type RGB = [number, number, number];

/** Linear RGB of an sRGB hex, times k (k over 1 makes an HDR lit point). */
export function lin(hex: number, k = 1): RGB {
  const c = new THREE.Color().setHex(hex);
  return [c.r * k, c.g * k, c.b * k];
}
export const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
export const add = (a: RGB, b: RGB): RGB => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const pmod = (a: number, n: number): number => ((a % n) + n) % n;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** A fake point light for the vertex bake: local position, linear colour times strength, reach (half strength at `r`). */
export interface FakeLight {
  p: V3;
  c: RGB;
  r: number;
}
/** The light an end's vertices are baked under. */
export interface PaintEnv {
  amb: RGB;
  /** Added in proportion to how far a face looks up. */
  sky: RGB;
  /** By day: the direction toward the sun (local, normalised) and its colour. */
  sun: { dir: V3; c: RGB } | null;
  lights: FakeLight[];
  /** Depth veil: past `near` the lit colour fades toward `color`, up to `max` at `far`. */
  veil: { color: RGB; near: number; far: number; max: number };
  /** The depth the veil reads (default the local d, `p[0]`; a ring round a region passes its distance from the centre). */
  depth?: (p: V3) => number;
  /** Street light rising up walls from `y`: `c` at the street, gone `h` above it (a city's glow on its lower floors). */
  ground?: { y: number; c: RGB; h: number };
}

export interface QuadOpts {
  /** HDR colour that ignores the light (a lit point). */
  emit?: RGB;
  /** Largest cell edge (m) when the quad is split for the light gradient; 0 keeps one quad. */
  cell?: number;
  /** Grime strength (vertex noise on the base colour), 0 to 1. */
  grime?: number;
  /**
   * P7-261: window atlas cells over the quad: [u at a, v at a, u at c, v at c] (bilinear over the quad's own corners), and
   * the window gain (`win`, 0 keeps the face plain). Stored in the `winUv` and `win` attributes (with the vertex's veil);
   * only a material that reads them shows windows (`skylineMaterial`).
   */
  uv?: [number, number, number, number];
  win?: number;
}

/**
 * Collects unlit, vertex coloured triangles in an end's local frame and shades each vertex once (`shade`). `tile` gives
 * planar world UVs (m per texture tile) for a material with a repeating map; without it the UVs stay 0.
 */
export class Painter {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  /** P7-261: window atlas uv and [gain, veil] per vertex (only written once a quad asks for windows). */
  readonly winUv: number[] = [];
  readonly win: number[] = [];
  private winOn = false;
  private cur: { uv: [number, number, number, number]; gain: number } | null = null;
  private curUv: Array<[number, number]> | null = null;
  constructor(
    private readonly env: PaintEnv,
    private readonly tile: [number, number] | null = null,
    private readonly seed = 1,
  ) {}

  get triangles(): number {
    return this.pos.length / 9;
  }

  /** The lit colour of a vertex at local p with outward normal n. */
  shade(base: RGB, p: V3, n: V3, grime = 0): RGB {
    const E = this.env;
    let light: RGB = add(E.amb, scale(E.sky, Math.max(0, n[1]) * 0.8 + 0.2 * (1 - Math.abs(n[1]))));
    if (E.sun) {
      const k = Math.max(0, n[0] * E.sun.dir[0] + n[1] * E.sun.dir[1] + n[2] * E.sun.dir[2]);
      light = add(light, scale(E.sun.c, k));
    }
    for (const L of E.lights) {
      const dx = L.p[0] - p[0];
      const dy = L.p[1] - p[1];
      const dz = L.p[2] - p[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > L.r * 4) continue;
      const lam = dist < 1e-4 ? 1 : Math.max(0, (n[0] * dx + n[1] * dy + n[2] * dz) / dist);
      const fall = 1 / (1 + (dist / L.r) * (dist / L.r));
      const edge = 1 - smooth(L.r * 2.5, L.r * 4, dist);
      light = add(light, scale(L.c, (0.15 + 0.85 * lam) * fall * edge));
    }
    if (E.ground) {
      const k = 1 - smooth(0, E.ground.h, p[1] - E.ground.y);
      if (k > 0) light = add(light, scale(E.ground.c, k * (0.4 + 0.6 * (1 - Math.max(0, n[1])))));
    }
    let c = mul(base, light);
    if (grime > 0) c = scale(c, 1 - grime * this.grimeAt(p, n));
    return this.veil(c, p);
  }

  private veil(c: RGB, p: V3): RGB {
    return mix(c, this.env.veil.color, this.veilAt(p));
  }

  /** How far the depth veil takes a point (0 to `veil.max`). */
  veilAt(p: V3): number {
    const V = this.env.veil;
    return V.max * smooth(V.near, V.far, this.env.depth ? this.env.depth(p) : p[0]);
  }

  /** 0..1 dirt: soft blotches plus rain streaks running down from window and ledge lines. */
  private grimeAt(p: V3, n: V3): number {
    const u = Math.abs(n[0]) > 0.5 ? p[2] : p[0];
    const v = p[1];
    const cell = (a: number, b: number): number => hashUnit(Math.floor(a) * 73 + Math.floor(b) * 151, this.seed);
    const vn = (a: number, b: number): number => {
      const ia = Math.floor(a);
      const ib = Math.floor(b);
      const fa = a - ia;
      const fb = b - ib;
      const sa = fa * fa * (3 - 2 * fa);
      const sb = fb * fb * (3 - 2 * fb);
      const top = cell(ia, ib + 1) + (cell(ia + 1, ib + 1) - cell(ia, ib + 1)) * sa;
      const bot = cell(ia, ib) + (cell(ia + 1, ib) - cell(ia, ib)) * sa;
      return bot + (top - bot) * sb;
    };
    const blot = vn(u / 1.7, v / 1.3);
    const streak = hashUnit(Math.floor(u / 0.45) * 31 + 7, this.seed + 3) * (0.5 + 0.5 * vn(u / 0.45, v / 3.1));
    return clamp01(0.55 * blot + 0.45 * streak);
  }

  private uvOf(p: V3, n: V3): [number, number] {
    if (!this.tile) return [0, 0];
    const [tw, th] = this.tile;
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (ax >= ay && ax >= az) return [p[2] / tw, p[1] / th];
    if (az >= ay) return [p[0] / tw, p[1] / th];
    return [p[2] / tw, p[0] / th];
  }

  private vert(p: V3, c: RGB, uv: [number, number], wuv: [number, number] | null): void {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c[0], c[1], c[2]);
    this.uv.push(uv[0], uv[1]);
    if (this.winOn) {
      this.winUv.push(wuv ? wuv[0] : 0, wuv ? wuv[1] : 0);
      this.win.push(wuv && this.cur ? this.cur.gain : 0, wuv ? this.veilAt(p) : 0);
    }
  }

  /** Turns the window attributes on (back fills every vertex so far with no windows). */
  private windowsOn(): void {
    if (this.winOn) return;
    this.winOn = true;
    const n = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      this.winUv.push(0, 0);
      this.win.push(0, 0);
    }
  }

  /** One triangle with explicit colours (wound to face `n`). */
  tri(a: V3, b: V3, c: V3, ca: RGB, cb: RGB, cc: RGB, n: V3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const gx = uy * vz - uz * vy;
    const gy = uz * vx - ux * vz;
    const gz = ux * vy - uy * vx;
    const flip = gx * n[0] + gy * n[1] + gz * n[2] < 0;
    const w = this.curUv;
    const wa = w ? (w[0] as [number, number]) : null;
    const wb = w ? (w[1] as [number, number]) : null;
    const wc = w ? (w[2] as [number, number]) : null;
    const list: Array<[V3, RGB, [number, number] | null]> = flip ? [[a, ca, wa], [c, cc, wc], [b, cb, wb]] : [[a, ca, wa], [b, cb, wb], [c, cc, wc]];
    for (const [p, col, wuv] of list) this.vert(p, col, this.uvOf(p, n), wuv);
  }

  /** A flat quad a b c d (in order round its edge) facing `n`, split into cells for the light, shaded per vertex. */
  quad(a: V3, b: V3, c: V3, d: V3, base: RGB, n: V3, o: QuadOpts = {}): void {
    const lenAB = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const lenAD = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const cell = o.cell ?? 0.8;
    const nu = cell > 0 ? Math.max(1, Math.min(48, Math.ceil(lenAB / cell))) : 1;
    const nv = cell > 0 ? Math.max(1, Math.min(48, Math.ceil(lenAD / cell))) : 1;
    const at = (u: number, v: number): V3 => {
      const p0: V3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      const p1: V3 = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u, d[2] + (c[2] - d[2]) * u];
      return [p0[0] + (p1[0] - p0[0]) * v, p0[1] + (p1[1] - p0[1]) * v, p0[2] + (p1[2] - p0[2]) * v];
    };
    const colAt = (p: V3): RGB => (o.emit ? this.veil(o.emit, p) : this.shade(base, p, n, o.grime ?? 0));
    const W = o.uv && (o.win ?? 0) > 0 ? o.uv : null;
    if (W) {
      this.windowsOn();
      this.cur = { uv: W, gain: o.win ?? 0 };
    }
    const wuv = (u: number, v: number): [number, number] => (W ? [W[0] + (W[2] - W[0]) * u, W[1] + (W[3] - W[1]) * v] : [0, 0]);
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const p00 = at(i / nu, j / nv);
        const p10 = at((i + 1) / nu, j / nv);
        const p11 = at((i + 1) / nu, (j + 1) / nv);
        const p01 = at(i / nu, (j + 1) / nv);
        const c00 = colAt(p00);
        const c10 = colAt(p10);
        const c11 = colAt(p11);
        const c01 = colAt(p01);
        if (W) this.curUv = [wuv(i / nu, j / nv), wuv((i + 1) / nu, j / nv), wuv((i + 1) / nu, (j + 1) / nv)];
        this.tri(p00, p10, p11, c00, c10, c11, n);
        if (W) this.curUv = [wuv(i / nu, j / nv), wuv((i + 1) / nu, (j + 1) / nv), wuv(i / nu, (j + 1) / nv)];
        this.tri(p00, p11, p01, c00, c11, c01, n);
      }
    }
    this.cur = null;
    this.curUv = null;
  }

  /**
   * An axis aligned box [d0,d1] x [y0,y1] x [s0,s1]. `faces`: f front (toward the arcade, -d), b back, t top, u under,
   * l left (-s), r right (+s). Top and sides take `side` (a darker base) when given.
   */
  box(min: V3, max: V3, base: RGB, faces = 'ftlr', o: QuadOpts & { side?: RGB; top?: RGB; sideCell?: number } = {}): void {
    const [d0, y0, s0] = min;
    const [d1, y1, s1] = max;
    const side = o.side ?? base;
    const top = o.top ?? base;
    const so: QuadOpts = { ...o, cell: o.sideCell ?? o.cell ?? 0.8 };
    if (faces.includes('f')) this.quad([d0, y0, s0], [d0, y0, s1], [d0, y1, s1], [d0, y1, s0], base, [-1, 0, 0], o);
    if (faces.includes('b')) this.quad([d1, y0, s1], [d1, y0, s0], [d1, y1, s0], [d1, y1, s1], base, [1, 0, 0], so);
    if (faces.includes('t')) this.quad([d0, y1, s0], [d0, y1, s1], [d1, y1, s1], [d1, y1, s0], top, [0, 1, 0], so);
    if (faces.includes('u')) this.quad([d0, y0, s1], [d0, y0, s0], [d1, y0, s0], [d1, y0, s1], side, [0, -1, 0], so);
    if (faces.includes('l')) this.quad([d1, y0, s0], [d0, y0, s0], [d0, y1, s0], [d1, y1, s0], side, [0, 0, -1], so);
    if (faces.includes('r')) this.quad([d0, y0, s1], [d1, y0, s1], [d1, y1, s1], [d0, y1, s1], side, [0, 0, 1], so);
  }

  /** An upright n sided prism (a pole, a lantern, a stool) from rings of [y, radius] round (d, s). */
  lathe(d: number, s: number, rings: Array<[number, number]>, base: RGB, sides = 8, o: { emit?: RGB[]; cap?: boolean } = {}): void {
    for (let k = 0; k + 1 < rings.length; k++) {
      const [ya, ra] = rings[k] as [number, number];
      const [yb, rb] = rings[k + 1] as [number, number];
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const n: V3 = [Math.cos(am), (ra - rb) / Math.max(0.01, Math.hypot(yb - ya, ra - rb)), Math.sin(am)];
        const p: V3[] = [
          [d + ra * Math.cos(a0), ya, s + ra * Math.sin(a0)],
          [d + ra * Math.cos(a1), ya, s + ra * Math.sin(a1)],
          [d + rb * Math.cos(a1), yb, s + rb * Math.sin(a1)],
          [d + rb * Math.cos(a0), yb, s + rb * Math.sin(a0)],
        ];
        const emit = o.emit?.[k];
        this.quad(p[0] as V3, p[1] as V3, p[2] as V3, p[3] as V3, base, n, { cell: 0, ...(emit ? { emit } : {}) });
      }
    }
    if (o.cap) {
      const [yt, rt] = rings[rings.length - 1] as [number, number];
      const c: V3 = [d, yt, s];
      const col = this.shade(base, c, [0, 1, 0]);
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        this.tri(c, [d + rt * Math.cos(a0), yt, s + rt * Math.sin(a0)], [d + rt * Math.cos(a1), yt, s + rt * Math.sin(a1)], col, col, col, [0, 1, 0]);
      }
    }
  }

  /** The geometry in world space for an end at `x0` facing `dir` (+1 east, -1 west). */
  geometry(x0: number, dir: 1 | -1): THREE.BufferGeometry {
    const pos = new Float32Array(this.pos.length);
    for (let i = 0; i < this.pos.length; i += 3) {
      pos[i] = x0 + dir * (this.pos[i] as number);
      pos[i + 1] = this.pos[i + 1] as number;
      pos[i + 2] = dir * (this.pos[i + 2] as number);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    if (this.winOn) {
      g.setAttribute('winUv', new THREE.BufferAttribute(new Float32Array(this.winUv), 2));
      g.setAttribute('win', new THREE.BufferAttribute(new Float32Array(this.win), 2));
    }
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Additive glow quads (halos round lit points, light spilled on the street): uv 0..1 over a radial texture. */
export class Glows {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  /** A halo of radius r facing the arcade (-d) at local p. */
  halo(p: V3, r: number, c: RGB): void {
    this.add([p[0], p[1] - r, p[2] - r], [p[0], p[1] - r, p[2] + r], [p[0], p[1] + r, p[2] + r], [p[0], p[1] + r, p[2] - r], c);
  }
  /** Any quad a b c d (uv 0,0 1,0 1,1 0,1 round it, or the atlas rect `uv` [u0, v0, u1, v1] of a glow atlas). */
  quad(a: V3, b: V3, c: V3, d: V3, col: RGB, uv?: [number, number, number, number]): void {
    this.add(a, b, c, d, col, uv);
  }
  /** A flat pool on the ground (y) over [d0,d1] x [s0,s1]. */
  pool(d0: number, d1: number, s0: number, s1: number, y: number, c: RGB): void {
    this.add([d1, y, s0], [d1, y, s1], [d0, y, s1], [d0, y, s0], c);
  }
  private add(a: V3, b: V3, c: V3, d: V3, col: RGB, r?: [number, number, number, number]): void {
    const uvs: Array<[number, number]> = r ? [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
    const ps = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = ps[i] as V3;
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(col[0], col[1], col[2]);
      const t = uvs[i] as [number, number];
      this.uv.push(t[0], t[1]);
    }
  }
  geometry(x0: number, dir: 1 | -1): THREE.BufferGeometry {
    const pos = new Float32Array(this.pos.length);
    for (let i = 0; i < this.pos.length; i += 3) {
      pos[i] = x0 + dir * (this.pos[i] as number);
      pos[i + 1] = this.pos[i + 1] as number;
      pos[i + 2] = dir * (this.pos[i + 2] as number);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** A soft radial glow, white in the middle, 0 at the rim (for additive halos). n x n. */
export function haloPixels(n = 32): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const v = Math.pow(1 - r, 2.2);
      const o = (y * n + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = Math.round(255 * v);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The 32 px halo texture `Glows` quads sample (linear, no mips). */
export function haloTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(haloPixels(), 32, 32, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
/** The additive, unlit, vertex coloured material for `Glows` (no depth write, no fog). */
export function glowMaterial(halo: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map: halo, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
}
