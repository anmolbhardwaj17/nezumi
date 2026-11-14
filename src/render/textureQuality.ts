/**
 * P7-253 texture sampling quality per preset. One place for the anisotropic filtering every surface texture uses, so a
 * floor or wall seen at a grazing angle (the rat's eye is 3 cm off the ground) stays sharp instead of smearing into a
 * blur. Anisotropy costs no memory (it is a sampler setting), only some texture bandwidth on the surfaces that need it:
 * Low keeps the old 4, Medium takes 8, High 16, clamped to what the GPU allows (Apple M class: 16).
 *
 * `RenderSystem` sets it from the preset at start and on a preset change (before any region builds its textures);
 * texture makers read `texAnisotropy()` instead of a hard number. A texture made before a preset change keeps its old
 * value until it is made again (the registry refreshes its own live textures; region canvases follow on the next load).
 */
import type { QualityLevel } from './quality';

export const ANISOTROPY: Record<QualityLevel, number> = { low: 4, medium: 8, high: 16 };

let current = 4;
let level: QualityLevel = 'low';

/** `?texq=old` (A/B and perf compares): every preset as before P7-253 (anisotropy 4, no near detail). */
const OLD = ((): boolean => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).get('texq') === 'old';
  } catch {
    return false;
  }
})();

/** Sets the anisotropy for `level`, clamped to the GPU's maximum (0 or less when unknown: no clamp). Returns it. */
export function setTextureQuality(l: QualityLevel, gpuMax = 0): number {
  level = OLD ? 'low' : l;
  const want = ANISOTROPY[level];
  current = gpuMax > 0 ? Math.max(1, Math.min(want, gpuMax)) : want;
  return current;
}

/** The anisotropy new surface textures take now. */
export function texAnisotropy(): number {
  return current;
}

/** P7-253: near detail on grainy surfaces (detailTex.ts) is built on Medium and High; Low keeps its old programs. */
export function detailOn(): boolean {
  return level !== 'low';
}

/** At least `floor` (signs and heist props that always used 8), else the current anisotropy. */
export function texAnisotropyAtLeast(floor: number): number {
  return Math.max(floor, current);
}
