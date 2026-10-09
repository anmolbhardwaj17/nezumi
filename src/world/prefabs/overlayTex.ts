import * as THREE from 'three';

/**
 * The alpha mask of the `dust` prop surface (P2-048): a soft blotchy falloff, opaque in the middle and gone at the
 * edge of the 0..1 UV square, so a dust film or grime streak never shows a polygon outline. Procedural (no asset):
 * it is a mask, not art. Green channel is what three reads for `alphaMap`.
 */
export function dustAlphaTexture(size = 128): THREE.DataTexture {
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
      const a = Math.max(0, Math.min(1, edge * edge * (0.15 + 0.6 * n * n)));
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
export function paintedMetalTextures(size = 256): { map: THREE.DataTexture; normal: THREE.DataTexture } {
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
    t.anisotropy = 4;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, 'painted_metal', true), normal: mk(nrm, 'painted_metal_n', false) };
}
