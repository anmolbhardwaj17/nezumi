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
