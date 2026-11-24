import * as THREE from 'three';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * P7-198: KTX2 (Basis Universal) textures, transcoded in workers to the GPU's own block format (ASTC, BC7, BC1/BC3 or
 * ETC2): 0.5 to 1 byte per texel on the GPU instead of 4 for an RGBA8 upload of the webp. The transcoder (basis_transcoder
 * .js and .wasm from three's libs) is found by KTX2Loader through `new URL(..., import.meta.url)`, which Vite emits as
 * hashed assets. Loaded on demand: the loader module and its wasm are fetched only when the first KTX2 texture is.
 */

/** The WebGL extensions of the block formats a Basis file can become. With none, KTX2 would transcode to RGBA8: no gain. */
export const COMPRESSED_EXTS = ['WEBGL_compressed_texture_astc', 'EXT_texture_compression_bptc', 'WEBGL_compressed_texture_s3tc', 'WEBGL_compressed_texture_etc'] as const;

/** True when the renderer's GPU takes at least one block format KTX2 can transcode to. */
export function hasCompressedFormat(renderer: THREE.WebGLRenderer): boolean {
  return COMPRESSED_EXTS.some((e) => renderer.extensions.has(e));
}

/** Readable names of three's compressed formats (the debug probe lists which one the GPU got). */
const FORMAT_NAMES: Record<number, string> = {
  [THREE.RGBA_ASTC_4x4_Format]: 'ASTC_4x4',
  [THREE.RGBA_BPTC_Format]: 'BC7',
  [THREE.RGB_S3TC_DXT1_Format]: 'BC1',
  [THREE.RGBA_S3TC_DXT1_Format]: 'BC1A',
  [THREE.RGBA_S3TC_DXT5_Format]: 'BC3',
  [THREE.RGB_ETC1_Format]: 'ETC1',
  [THREE.RGB_ETC2_Format]: 'ETC2',
  [THREE.RGBA_ETC2_EAC_Format]: 'ETC2_EAC',
  [THREE.RGBAFormat]: 'RGBA8',
};
export const formatName = (f: number): string => FORMAT_NAMES[f] ?? `0x${f.toString(16)}`;

export class Ktx2Source {
  private constructor(private readonly loader: KTX2Loader) {}

  /** A loader for this renderer, or null when its GPU has no block format to transcode to. */
  static async create(renderer: THREE.WebGLRenderer): Promise<Ktx2Source | null> {
    if (!hasCompressedFormat(renderer)) return null;
    const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js');
    const loader = new KTX2Loader();
    loader.setWorkerLimit(3);
    loader.detectSupport(renderer);
    return new Ktx2Source(loader);
  }

  /** Fetches and transcodes a .ktx2 file (rejects on any failure; the caller then falls back to the webp). */
  async load(url: string): Promise<THREE.CompressedTexture> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    return new Promise<THREE.CompressedTexture>((resolve, reject) => {
      this.loader.parse(buf, (t) => resolve(t as THREE.CompressedTexture), (e) => reject(e instanceof Error ? e : new Error(String(e))));
    });
  }
}
