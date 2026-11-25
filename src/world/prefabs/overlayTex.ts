import * as THREE from 'three';
import { texAnisotropy } from '../../render/textureQuality';

/**
 * The alpha mask of the `dust` prop surface (P2-048): a soft blotchy falloff, opaque in the middle and gone at the
 * edge of the 0..1 UV square, so a dust film or grime streak never shows a polygon outline. Procedural (no asset):
 * it is a mask, not art. Green channel is what three reads for `alphaMap`.
 */
export function dustAlphaTexture(size = 128, o: { base?: number; noise?: number } = {}): THREE.DataTexture {
  const base = o.base ?? 0.15;
  const amount = o.noise ?? 0.6;
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number): number => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const value = (x: number, y: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size, y = (j + 0.5) / size;
      const r = Math.hypot(x - 0.5, y - 0.5) * 2;
      const n = 0.55 * value(x * 6, y * 6) + 0.3 * value(x * 14 + 3, y * 14 + 7) + 0.15 * value(x * 31, y * 31);
      // Falloff from the middle, broken up by the noise (blotchy, thinner in patches), always 0 at the square's edge.
      const edge = Math.min(1, Math.max(0, (1 - r) / 0.55));
      const a = Math.max(0, Math.min(1, edge * edge * (base + amount * n * n)));
      const k = (j * size + i) * 4;
      const byte = Math.round(a * 255);
      data[k] = byte;
      data[k + 1] = byte;
      data[k + 2] = byte;
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.name = 'dust_alpha';
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Tileable value noise on a `period` lattice, [0, 1]. */
function periodicNoise(period: number, seed: number): (x: number, y: number) => number {
  const lat = new Float32Array(period * period);
  let h = seed * 2654435761;
  for (let i = 0; i < lat.length; i++) {
    h = (h ^ (h >>> 13)) * 1274126177;
    h = (h ^ (h >>> 16)) >>> 0;
    lat[i] = (h % 10007) / 10007;
  }
  const at = (ix: number, iy: number): number => lat[(((iy % period) + period) % period) * period + (((ix % period) + period) % period)] as number;
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/**
 * Painted sheet metal (the `enamel` prop surface, P2-048 attempt 3): the brushed steel grain read as wooden slats under
 * warm kitchen light, so painted metal gets its own look. A cool, nearly flat grey with a soft mottle, a very fine
 * orange peel, and a few tiny chips; low contrast (about +-6 %), so the part's vertex colour carries it. Returns the
 * colour map and a matching faint normal map (the orange peel), both seamless. Procedural: no asset needed for paint.
 */
function makePaintedMetalTextures(size: number): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const mottle = periodicNoise(4, 11);
  const mottle2 = periodicNoise(9, 23);
  const peel = periodicNoise(64, 37);
  const peel2 = periodicNoise(128, 41);
  const chips = periodicNoise(32, 53);
  const height = new Float32Array(size * size);
  const col = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      const m = 0.6 * mottle(u * 4, v * 4) + 0.4 * mottle2(u * 9, v * 9);
      const p = 0.6 * peel(u * 64, v * 64) + 0.4 * peel2(u * 128, v * 128);
      height[j * size + i] = p;
      // Chips: rare small spots where the paint flaked (a little darker), from the top of a noise field.
      const c = Math.max(0, (chips(u * 32, v * 32) - 0.86) / 0.14);
      const k = 0.95 + 0.06 * (m - 0.5) + 0.02 * (p - 0.5) - 0.1 * c;
      const o = (j * size + i) * 4;
      col[o] = Math.round(255 * Math.min(1, k * 0.94));
      col[o + 1] = Math.round(255 * Math.min(1, k * 0.96));
      col[o + 2] = Math.round(255 * Math.min(1, k * 0.98));
      col[o + 3] = 255;
    }
  }
  const nrm = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const hx = (height[j * size + ((i + 1) % size)] as number) - (height[j * size + ((i - 1 + size) % size)] as number);
      const hy = (height[((j + 1) % size) * size + i] as number) - (height[((j - 1 + size) % size) * size + i] as number);
      const nx = -hx * 2, ny = -hy * 2, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (j * size + i) * 4;
      nrm[o] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
      nrm[o + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
      nrm[o + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      nrm[o + 3] = 255;
    }
  }
  const mk = (data: Uint8Array, name: string, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = name;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = texAnisotropy();
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, 'painted_metal', true), normal: mk(nrm, 'painted_metal_n', false) };
}

/**
 * Fired clay (the `clay` prop surface, P2-086): the face of one loose brick, no mortar lines (a wall brick texture
 * tiled over a single fallen brick showed joints across it). A blotchy firing mottle, fine sand grain, dark iron specks,
 * pale lime grains and small pits; low contrast so the part's vertex colour (the brick's red) carries it. Returns the
 * colour map and a matching normal map (pits and grain), both seamless. Procedural like the painted metal.
 */
function makeClayBrickTextures(size: number): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const mottle = periodicNoise(3, 61);
  const mottle2 = periodicNoise(8, 67);
  const grain = periodicNoise(96, 71);
  const grain2 = periodicNoise(192, 73);
  const specks = periodicNoise(48, 79);
  const lime = periodicNoise(40, 83);
  const pits = periodicNoise(24, 89);
  const height = new Float32Array(size * size);
  const col = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      const m = 0.6 * mottle(u * 3, v * 3) + 0.4 * mottle2(u * 8, v * 8);
      const g = 0.55 * grain(u * 96, v * 96) + 0.45 * grain2(u * 192, v * 192);
      const sp = Math.max(0, (specks(u * 48, v * 48) - 0.8) / 0.2);
      const li = Math.max(0, (lime(u * 40, v * 40) - 0.86) / 0.14);
      const pit = Math.max(0, (pits(u * 24, v * 24) - 0.82) / 0.18);
      height[j * size + i] = 0.5 * g - 1.2 * pit * pit;
      // As dark on average as the concrete texture the wall's bricks used before (about 0.33 sRGB, a little brighter for the fine grain), so the vertex colour
      // gives the same brick red and a fallen brick sits in the room's light like the ones still in the wall.
      const k = 0.42 + 0.09 * (m - 0.5) + 0.06 * (g - 0.5) - 0.14 * sp - 0.12 * pit;
      const o = (j * size + i) * 4;
      // Lime grains: pale and less red; the rest takes the vertex colour.
      col[o] = Math.round(255 * Math.min(1, Math.max(0, k + 0.05 * li)));
      col[o + 1] = Math.round(255 * Math.min(1, Math.max(0, k * 0.97 + 0.14 * li)));
      col[o + 2] = Math.round(255 * Math.min(1, Math.max(0, k * 0.95 + 0.16 * li)));
      col[o + 3] = 255;
    }
  }
  const nrm = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const hx = (height[j * size + ((i + 1) % size)] as number) - (height[j * size + ((i - 1 + size) % size)] as number);
      const hy = (height[((j + 1) % size) * size + i] as number) - (height[((j - 1 + size) % size) * size + i] as number);
      const nx = -hx * 1.5, ny = -hy * 1.5, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (j * size + i) * 4;
      nrm[o] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
      nrm[o + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
      nrm[o + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      nrm[o + 3] = 255;
    }
  }
  const mk = (data: Uint8Array, name: string, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = name;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = texAnisotropy();
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, 'clay_brick', true), normal: mk(nrm, 'clay_brick_n', false) };
}

/**
 * Shredded receipt paper (the `shreds` prop surface, P2-114): a seamless tile of thin curled paper strips piled at random
 * angles, each with a soft shadow on the strips under it, faint till print on a few and dark gaps between them. Light
 * cream on average (the part's vertex colour tints it warm), with a normal map from the pile height so every strip edge
 * catches the candle light. Procedural like the painted metal: no asset needed for a pile of strips.
 */
function makeShreddedPaperTextures(size: number): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  let seed = 977;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const n = size * size;
  const height = new Float32Array(n);
  // P2-114 attempt 2: low contrast (gaps 0.62, strips 0.8 to 0.94, soft shadows): dark gaps between bright strips read as noodles.
  const lum = new Float32Array(n).fill(0.62);
  const tint = new Float32Array(n * 3).fill(1);
  const wrap = (v: number): number => ((Math.round(v) % size) + size) % size;
  const strips = Math.round((size * size) / 900);
  for (let s = 0; s < strips; s++) {
    const layer = (s + 1) / strips;
    const w = size * (0.034 + rnd() * 0.016);
    const len = size * (0.45 + rnd() * 0.5);
    let x = rnd() * size;
    let y = rnd() * size;
    let th = rnd() * Math.PI * 2;
    // Nearly straight flat ribbons (shredder cuts); strongly curled ones read as noodles.
    const bend = (rnd() - 0.5) * (0.9 / size);
    const bright = 0.8 + rnd() * 0.14;
    // Mostly white till rolls, a few pink and blue carbon copies.
    const kind = rnd();
    const tr = kind < 0.08 ? 1.0 : kind < 0.14 ? 0.86 : 1.0;
    const tg = kind < 0.08 ? 0.88 : kind < 0.14 ? 0.93 : 0.98;
    const tb = kind < 0.08 ? 0.86 : kind < 0.14 ? 1.0 : 0.92;
    const printed = rnd() < 0.5;
    const steps = Math.ceil(len * 2);
    for (let k = 0; k < steps; k++) {
      const dx = Math.cos(th);
      const dy = Math.sin(th);
      const along = k / steps;
      for (let t = -w / 2 - 2; t <= w / 2 + 2; t += 0.5) {
        const px = wrap(x - dy * t);
        const py = wrap(y + dx * t);
        const o = py * size + px;
        const edge = Math.abs(t) - w / 2;
        if (edge > 0) {
          // A soft shadow round the strip on what lies under it.
          if ((height[o] as number) < layer) lum[o] = (lum[o] as number) * (0.93 + 0.03 * edge);
          continue;
        }
        if ((height[o] as number) > layer) continue;
        // Flat paper (a rounded strip read as noodles): one tone, a thin darker cut edge, print as short grey dashes.
        const across = 1 - (2 * Math.abs(t)) / w;
        let l = bright * (w / 2 - Math.abs(t) < 1 ? 0.9 : 1);
        if (printed && Math.abs(t) < w * 0.3 && Math.floor(along * 40 + (t > 0 ? 0.5 : 0)) % 3 === 0 && Math.floor(along * 40 * 3) % 2 === 0) l *= 0.82;
        height[o] = layer + 0.02 * across;
        lum[o] = l;
        tint[o * 3] = tr;
        tint[o * 3 + 1] = tg;
        tint[o * 3 + 2] = tb;
      }
      x += dx * 0.5;
      y += dy * 0.5;
      th += bend * 0.5;
    }
  }
  const col = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const l = lum[i] as number;
    col[i * 4] = Math.round(255 * Math.min(1, l * (tint[i * 3] as number)));
    col[i * 4 + 1] = Math.round(255 * Math.min(1, l * (tint[i * 3 + 1] as number)));
    col[i * 4 + 2] = Math.round(255 * Math.min(1, l * (tint[i * 3 + 2] as number)));
    col[i * 4 + 3] = 255;
  }
  const nrm = new Uint8Array(n * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const hx = (height[j * size + ((i + 1) % size)] as number) - (height[j * size + ((i - 1 + size) % size)] as number);
      const hy = (height[((j + 1) % size) * size + i] as number) - (height[((j - 1 + size) % size) * size + i] as number);
      const nx = -hx * 2, ny = -hy * 2, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (j * size + i) * 4;
      nrm[o] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
      nrm[o + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
      nrm[o + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      nrm[o + 3] = 255;
    }
  }
  const mk = (data: Uint8Array, name: string, srgb: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.name = name;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = texAnisotropy();
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, 'shredded_paper', true), normal: mk(nrm, 'shredded_paper_n', false) };
}

/**
 * P7-442: the procedural prop textures are made once a page. Each was 25 to 45 ms of pixel loops (100 to 170 ms on a phone
 * at 4x, in one stretch of a region's background build, and 50 MB of garbage over a trip loop); every region's kit made
 * its own. The pixels are kept (about 0.5 MB a kind) and each kit gets its own textures over them (the kit disposes its
 * textures; the arrays stay).
 */
const pixelMemo = new Map<string, { map: THREE.DataTexture; normal: THREE.DataTexture }>();
function retexture(src: THREE.DataTexture): THREE.DataTexture {
  const img = src.image as { data: Uint8Array; width: number; height: number };
  const t = new THREE.DataTexture(img.data, img.width, img.height, THREE.RGBAFormat);
  t.name = src.name;
  t.wrapS = src.wrapS;
  t.wrapT = src.wrapT;
  t.magFilter = src.magFilter;
  t.minFilter = src.minFilter;
  t.generateMipmaps = src.generateMipmaps;
  t.anisotropy = texAnisotropy();
  t.colorSpace = src.colorSpace;
  t.needsUpdate = true;
  return t;
}
function memoTextures(key: string, size: number, make: (size: number) => { map: THREE.DataTexture; normal: THREE.DataTexture }): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const k = `${key}:${size}`;
  let made = pixelMemo.get(k);
  if (!made) {
    made = make(size);
    pixelMemo.set(k, made);
  }
  return { map: retexture(made.map), normal: retexture(made.normal) };
}

/** Painted sheet metal (`makePaintedMetalTextures`), its pixels made once a page (P7-442). */
export function paintedMetalTextures(size = 256): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  return memoTextures('painted_metal', size, makePaintedMetalTextures);
}
/** Fired clay (`makeClayBrickTextures`), its pixels made once a page (P7-442). */
export function clayBrickTextures(size = 256): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  return memoTextures('clay_brick', size, makeClayBrickTextures);
}
/** Shredded receipt paper (`makeShreddedPaperTextures`), its pixels made once a page (P7-442). */
export function shreddedPaperTextures(size = 256): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  return memoTextures('shredded_paper', size, makeShreddedPaperTextures);
}

/**
 * P7-442: makes the procedural prop texture pixels not made yet, `slice` between kinds: run under a loading screen, so the
 * first background build that needs one (a trip's next region) does not make it in one 60 to 170 ms stretch on a phone.
 */
export async function warmPropPixels(slice: () => Promise<void>, size = 256): Promise<void> {
  const kinds: Array<[string, (size: number) => { map: THREE.DataTexture; normal: THREE.DataTexture }]> = [
    ['painted_metal', makePaintedMetalTextures],
    ['clay_brick', makeClayBrickTextures],
    ['shredded_paper', makeShreddedPaperTextures],
  ];
  for (const [key, make] of kinds) {
    const k = `${key}:${size}`;
    if (pixelMemo.has(k)) continue;
    pixelMemo.set(k, make(size));
    await slice();
  }
}
