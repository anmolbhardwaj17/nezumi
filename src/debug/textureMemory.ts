/**
 * Debug only: estimates resident GPU texture memory (TECH.md budget: textures under 256 MB).
 * `renderer.info.memory.textures` is a count, so this hooks the WebGL2 context calls that allocate and free texture
 * storage and adds up width x height x depth x bytes per pixel for every live level. Render targets (post stack,
 * planar reflection, shadow maps, PMREM environments) are textures too, so they are included. Renderbuffers
 * (depth and multisample attachments) are not textures and are reported separately.
 * `installTextureMemory()` must run before the renderer creates its context's first texture (installRegistry.ts).
 */

const GL = {
  TEXTURE_2D: 0x0de1,
  TEXTURE_3D: 0x806f,
  TEXTURE_CUBE_MAP: 0x8513,
  TEXTURE_CUBE_FIRST: 0x8515,
  TEXTURE_CUBE_LAST: 0x851a,
  TEXTURE_2D_ARRAY: 0x8c1a,
  TEXTURE0: 0x84c0,
} as const;

/** Bytes per pixel of sized internal formats. RGB8 is counted as 4 (drivers pad it). */
const SIZED_BPP: Record<number, number> = {
  0x8229: 1, 0x8f94: 1, 0x8231: 1, 0x8232: 1, // R8, R8_SNORM, R8I, R8UI
  0x822b: 2, 0x8f95: 2, // RG8
  0x8051: 4, 0x8c41: 4, // RGB8, SRGB8
  0x8058: 4, 0x8c43: 4, 0x8f97: 4, 0x8d7c: 4, // RGBA8, SRGB8_ALPHA8, RGBA8_SNORM, RGBA8UI
  0x8d62: 2, 0x8056: 2, 0x8057: 2, // RGB565, RGBA4, RGB5_A1
  0x8059: 4, // RGB10_A2
  0x822d: 2, 0x822f: 4, 0x881b: 8, 0x881a: 8, // R16F, RG16F, RGB16F, RGBA16F
  0x8233: 2, 0x8234: 2, // R16I, R16UI
  0x822e: 4, 0x8230: 8, 0x8815: 16, 0x8814: 16, // R32F, RG32F, RGB32F, RGBA32F
  0x8235: 4, 0x8236: 4, 0x8d70: 16, // R32I, R32UI, RGBA32UI
  0x8c3a: 4, 0x8c3d: 4, // R11F_G11F_B10F, RGB9_E5
  0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8cad: 8, // depth formats
  0x8d48: 1, 0x8d46: 1, // STENCIL_INDEX8
  // P7-198: block compressed formats (texStorage2D allocates them; bytes per texel of a 4 x 4 block).
  0x83f0: 0.5, 0x83f1: 0.5, 0x8c4c: 0.5, 0x8c4d: 0.5, // BC1 (S3TC DXT1) and its sRGB forms
  0x83f2: 1, 0x83f3: 1, 0x8c4e: 1, 0x8c4f: 1, // BC2, BC3 (DXT3, DXT5) and sRGB
  0x8e8c: 1, 0x8e8d: 1, // BC7 (BPTC) and sRGB
  0x93b0: 1, 0x93d0: 1, // ASTC 4x4 and sRGB
  0x8d64: 0.5, 0x9274: 0.5, 0x9275: 0.5, 0x9276: 0.5, 0x9277: 0.5, // ETC1, ETC2 RGB8 and sRGB, punch through alpha
  0x9278: 1, 0x9279: 1, // ETC2 RGBA8 EAC and sRGB
};

const CHANNELS: Record<number, number> = {
  0x1908: 4, 0x1907: 3, 0x8227: 2, 0x1903: 1, 0x1909: 1, 0x1906: 1, 0x190a: 2, 0x1902: 1, 0x84f9: 4,
};

const TYPE_BYTES: Record<number, number> = { 0x1401: 1, 0x1400: 1, 0x1403: 2, 0x1402: 2, 0x140b: 2, 0x1406: 4, 0x1405: 4, 0x1404: 4 };
/** Packed types hold a whole pixel in one value. */
const PACKED_BYTES: Record<number, number> = { 0x8033: 2, 0x8034: 2, 0x8363: 2, 0x84fa: 4, 0x8368: 4, 0x8c3b: 4, 0x8dad: 8 };

/** Bytes per pixel for an internal format, using `format` and `type` when the internal format is unsized (RGBA, RGB). */
export function bytesPerPixel(internalFormat: number, format?: number, type?: number): number {
  const sized = SIZED_BPP[internalFormat];
  if (sized !== undefined) return sized;
  if (type !== undefined && PACKED_BYTES[type] !== undefined) return PACKED_BYTES[type];
  const ch = CHANNELS[format ?? internalFormat] ?? CHANNELS[internalFormat] ?? 4;
  const t = type !== undefined ? (TYPE_BYTES[type] ?? 1) : 1;
  const bytes = ch * t;
  return bytes === 3 ? 4 : bytes;
}

/** Total bytes of `levels` mip levels starting at w x h x d, with `layers` array layers or cube faces (d halves only for 3D). */
export function mipChainBytes(w: number, h: number, d: number, bpp: number, levels: number, layers = 1, halveDepth = false): number {
  let total = 0;
  let cw = w;
  let ch = h;
  let cd = d;
  for (let l = 0; l < levels; l++) {
    total += cw * ch * cd * bpp * layers;
    cw = Math.max(1, cw >> 1);
    ch = Math.max(1, ch >> 1);
    if (halveDepth) cd = Math.max(1, cd >> 1);
  }
  return total;
}

/** Number of levels in a full mip chain. */
export function fullLevels(w: number, h: number, d = 1): number {
  return 1 + Math.floor(Math.log2(Math.max(w, h, d, 1)));
}

interface TexRec {
  /** `${face}:${level}` to bytes. */
  levels: Map<string, number>;
  w: number;
  h: number;
  d: number;
  bpp: number;
  target: number;
}

interface CtxState {
  unit: number;
  bound: Map<string, WebGLTexture>;
  rb: WebGLRenderbuffer | null;
}

const MB = 1024 * 1024;
const textures = new Map<WebGLTexture, TexRec>();
const renderbuffers = new Map<WebGLRenderbuffer, number>();
const ctxStates = new WeakMap<object, CtxState>();
let installed = false;

const stateOf = (gl: object): CtxState => {
  let s = ctxStates.get(gl);
  if (!s) ctxStates.set(gl, (s = { unit: 0, bound: new Map(), rb: null }));
  return s;
};

const isFace = (t: number): boolean => t >= GL.TEXTURE_CUBE_FIRST && t <= GL.TEXTURE_CUBE_LAST;
const bindTarget = (t: number): number => (isFace(t) ? GL.TEXTURE_CUBE_MAP : t);

function recFor(gl: object, target: number): TexRec | undefined {
  const s = stateOf(gl);
  const tex = s.bound.get(`${s.unit}:${bindTarget(target)}`);
  if (!tex) return undefined;
  let rec = textures.get(tex);
  if (!rec) textures.set(tex, (rec = { levels: new Map(), w: 0, h: 0, d: 1, bpp: 4, target: bindTarget(target) }));
  return rec;
}

function setLevel(rec: TexRec, target: number, level: number, w: number, h: number, d: number, bpp: number): void {
  const face = isFace(target) ? target - GL.TEXTURE_CUBE_FIRST : 0;
  rec.levels.set(`${face}:${level}`, w * h * d * bpp);
  if (level === 0) {
    rec.w = w;
    rec.h = h;
    rec.d = d;
    rec.bpp = bpp;
  }
}

function allocStorage(rec: TexRec, target: number, levels: number, w: number, h: number, d: number, bpp: number): void {
  const faces = bindTarget(target) === GL.TEXTURE_CUBE_MAP ? 6 : 1;
  const is3d = target === GL.TEXTURE_3D;
  rec.levels.clear();
  let cw = w;
  let ch = h;
  let cd = d;
  for (let l = 0; l < levels; l++) {
    for (let f = 0; f < faces; f++) rec.levels.set(`${f}:${l}`, cw * ch * cd * bpp);
    cw = Math.max(1, cw >> 1);
    ch = Math.max(1, ch >> 1);
    if (is3d) cd = Math.max(1, cd >> 1);
  }
  rec.w = w;
  rec.h = h;
  rec.d = d;
  rec.bpp = bpp;
}

type Src = { naturalWidth?: number; videoWidth?: number; width?: number; naturalHeight?: number; videoHeight?: number; height?: number };
const srcSize = (s: Src): [number, number] => [s.naturalWidth || s.videoWidth || s.width || 0, s.naturalHeight || s.videoHeight || s.height || 0];

export function installTextureMemory(): void {
  if (installed || typeof WebGL2RenderingContext === 'undefined') return;
  installed = true;
  const P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: number[]) => unknown>;
  const wrap = (name: string, after: (gl: object, args: ArrayLike<unknown>, result: unknown) => void): void => {
    const orig = P[name];
    if (!orig) return;
    P[name] = function (this: object, ...args: number[]): unknown {
      const r = orig.apply(this, args);
      try {
        after(this, args, r);
      } catch {
        /* never let the probe break rendering */
      }
      return r;
    };
  };
  const n = (v: unknown): number => v as number;

  wrap('activeTexture', (gl, a) => void (stateOf(gl).unit = n(a[0]) - GL.TEXTURE0));
  wrap('bindTexture', (gl, a) => {
    const s = stateOf(gl);
    const key = `${s.unit}:${n(a[0])}`;
    if (a[1]) s.bound.set(key, a[1] as WebGLTexture);
    else s.bound.delete(key);
  });
  wrap('deleteTexture', (gl, a) => {
    textures.delete(a[0] as WebGLTexture);
    for (const [k, t] of stateOf(gl).bound) if (t === a[0]) stateOf(gl).bound.delete(k);
  });
  wrap('texImage2D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (!rec) return;
    if (a.length >= 9) setLevel(rec, n(a[0]), n(a[1]), n(a[3]), n(a[4]), 1, bytesPerPixel(n(a[2]), n(a[6]), n(a[7])));
    else {
      const [w, h] = srcSize(a[5] as Src);
      setLevel(rec, n(a[0]), n(a[1]), w, h, 1, bytesPerPixel(n(a[2]), n(a[3]), n(a[4])));
    }
  });
  wrap('texImage3D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (rec) setLevel(rec, n(a[0]), n(a[1]), n(a[3]), n(a[4]), n(a[5]), bytesPerPixel(n(a[2]), n(a[7]), n(a[8])));
  });
  wrap('texStorage2D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (rec) allocStorage(rec, n(a[0]), n(a[1]), n(a[3]), n(a[4]), 1, bytesPerPixel(n(a[2])));
  });
  wrap('texStorage3D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (rec) allocStorage(rec, n(a[0]), n(a[1]), n(a[3]), n(a[4]), n(a[5]), bytesPerPixel(n(a[2])));
  });
  wrap('compressedTexImage2D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (!rec) return;
    const size = typeof a[6] === 'number' ? (a[6] as number) : ((a[6] as ArrayBufferView | undefined)?.byteLength ?? 0);
    const w = n(a[3]);
    const h = n(a[4]);
    setLevel(rec, n(a[0]), n(a[1]), w, h, 1, w * h > 0 ? size / (w * h) : 1);
  });
  wrap('copyTexImage2D', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (rec) setLevel(rec, n(a[0]), n(a[1]), n(a[5]), n(a[6]), 1, bytesPerPixel(n(a[2])));
  });
  wrap('generateMipmap', (gl, a) => {
    const rec = recFor(gl, n(a[0]));
    if (!rec || rec.w === 0) return;
    const faces = rec.target === GL.TEXTURE_CUBE_MAP ? 6 : 1;
    const is3d = rec.target === GL.TEXTURE_3D;
    let cw = rec.w;
    let ch = rec.h;
    let cd = rec.d;
    for (let l = 0; l < fullLevels(rec.w, rec.h, is3d ? rec.d : 1); l++) {
      for (let f = 0; f < faces; f++) rec.levels.set(`${f}:${l}`, cw * ch * cd * rec.bpp);
      cw = Math.max(1, cw >> 1);
      ch = Math.max(1, ch >> 1);
      if (is3d) cd = Math.max(1, cd >> 1);
    }
  });
  wrap('bindRenderbuffer', (gl, a) => void (stateOf(gl).rb = (a[1] as WebGLRenderbuffer | null) ?? null));
  wrap('renderbufferStorage', (gl, a) => {
    const rb = stateOf(gl).rb;
    if (rb) renderbuffers.set(rb, n(a[2]) * n(a[3]) * bytesPerPixel(n(a[1])));
  });
  wrap('renderbufferStorageMultisample', (gl, a) => {
    const rb = stateOf(gl).rb;
    if (rb) renderbuffers.set(rb, n(a[3]) * n(a[4]) * bytesPerPixel(n(a[2])) * Math.max(1, n(a[1])));
  });
  wrap('deleteRenderbuffer', (_gl, a) => void renderbuffers.delete(a[0] as WebGLRenderbuffer));
}

export interface TextureMemoryReport {
  /** Estimated resident texture MB (all levels, render targets included), or -1 when the probe is not installed. */
  textureMB: number;
  /** Live GL texture objects that have storage. */
  glTextures: number;
  /** Renderbuffer MB (depth and multisample attachments), not part of textureMB. */
  renderbufferMB: number;
  /** The biggest textures, `MB WxH` (five unless asked for more). */
  top: string[];
  /** Renderbuffers, `MB` each, biggest first (only when `topN` asks for more than five). */
  renderbuffers?: string[];
}

export function textureMemory(topN = 5): TextureMemoryReport {
  if (!installed) return { textureMB: -1, glTextures: 0, renderbufferMB: -1, top: [] };
  let total = 0;
  let count = 0;
  const sizes: Array<{ mb: number; label: string }> = [];
  for (const rec of textures.values()) {
    let b = 0;
    for (const v of rec.levels.values()) b += v;
    if (b === 0) continue;
    total += b;
    count++;
    sizes.push({ mb: b / MB, label: `${(b / MB).toFixed(1)} MB ${rec.w}x${rec.h}${rec.d > 1 ? 'x' + rec.d : ''}` });
  }
  let rbTotal = 0;
  for (const v of renderbuffers.values()) rbTotal += v;
  sizes.sort((a, b) => b.mb - a.mb);
  return {
    textureMB: Math.round((total / MB) * 10) / 10,
    glTextures: count,
    renderbufferMB: Math.round((rbTotal / MB) * 10) / 10,
    top: sizes.slice(0, topN).map((s) => s.label),
    ...(topN > 5 ? { renderbuffers: [...renderbuffers.values()].sort((a, b) => b - a).map((v) => `${(v / MB).toFixed(1)} MB`) } : {}),
  };
}
