import * as THREE from 'three';

/**
 * P2B-110: a 1 px target three compiles for as if it were the screen. three picks the tone mapping and output colour space
 * of a program from the target: the screen (null) gets the renderer's (ACES, sRGB), any other target none and linear,
 * except a target marked `isXRRenderTarget`, which gets the renderer's tone mapping and its texture's colour space. Its
 * colour buffer is plain 8 bit RGBA (`internalFormat`, not the sRGB format three would pick for an sRGB texture), like the
 * canvas, so the driver's pipeline states match the screen's too. Only ever compiled and drawn into, never read.
 */
export function screenAlikeTarget(): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
  t.texture.internalFormat = 'RGBA8';
  (t as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  return t;
}
