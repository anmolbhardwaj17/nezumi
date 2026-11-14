import * as THREE from 'three';
import type { QualityLevel } from '../render/quality';

/**
 * P7-258: a cutscene's look ahead. During a shot the region of the next shot is built and made ready in the background
 * (`RegionRuntime.preloadAhead`), so the cut to it is a short swap under the black dip instead of a whole load. Two
 * regions are resident for that while: these are the rules that keep it inside the GPU memory budget.
 *   - `full`: built, programs compiled, textures and buffers uploaded (the swap skips its warm up). The second region's
 *     textures are on the GPU with the first's: only when both fit.
 *   - `programs`: built (CPU memory only), textures decoded, programs compiled and linked; nothing uploaded. The swap's
 *     warm up uploads, as the old cut did, so the GPU peak is the old cut's (measured P7-258: the same MB as the old cut).
 */
export type CutAheadMode = 'full' | 'programs';

export const CUT_AHEAD = {
  /**
   * GPU memory (textures and renderbuffers, MB, TECH.md "Performance budgets", judged at DPR 2) the two regions must fit
   * in while both are resident. Low has no budget of its own in TECH.md: it keeps Medium's.
   */
  budgetMB: { low: 256, medium: 256, high: 384 } as Record<QualityLevel, number>,
  /**
   * The least a story region's own GPU memory is taken to be for `full` (its textures, bake and probe data, reflection
   * cards and shadow map once uploaded): the scene texture estimate misses most of it. Measured P7-258 at DPR 2: a full
   * look ahead added 52 (back alley) to 97 MB (the arcade) on Medium.
   */
  regionMB: { low: 70, medium: 100, high: 130 } as Record<QualityLevel, number>,
  /** MB kept for the staging scene beside a `full` region (its environment map, its shadow map). */
  programsMB: 8,
  /** MB kept free under the budget for what the measure or the estimate misses. */
  marginMB: 4,
  /**
   * Bytes per drawing buffer pixel of the post stack's targets and the shared textures (the production estimate of what a
   * frame holds besides the scene's textures; the debug probe measures it instead). Measured P7-258 at DPR 1 and 2.
   */
  postBytesPerPx: { low: 12, medium: 40, high: 56 } as Record<QualityLevel, number>,
};

/** What a look ahead did (debug, `region('cutAhead')`). Times in wall ms from the ask. */
export interface CutAheadRecord {
  id: string;
  asked: number;
  /** The level it was built at (null: not built). */
  mode: CutAheadMode | null;
  /** Ms from the ask until it was built and ready, null while it is not (or never: skipped, dropped). */
  ready: number | null;
  /** Why it was not built (the memory check, off), or null. */
  skipped: string | null;
  /** GPU MB resident when it was last checked (measured with the debug probe, else estimated). */
  gpuMB: number | null;
  /** MB its own textures are taken to add while both regions are resident (`full`). */
  addMB: number | null;
  /** GPU MB measured once it was ready (debug probe only). */
  peakMB: number | null;
}

/** Pure: may `addMB` more come in now? `nowMB` resident, at preset `level`, with the margin. */
export function cutAheadFits(level: QualityLevel, nowMB: number, addMB: number): boolean {
  if (!Number.isFinite(nowMB) || !Number.isFinite(addMB)) return false;
  return nowMB + addMB + CUT_AHEAD.marginMB <= CUT_AHEAD.budgetMB[level];
}

/**
 * Pure: the look ahead's level. `regionAddMB` is what the next region's own textures take once uploaded (0 before it is
 * built: then `full` is never picked). `full` only when both regions fit the preset's GPU budget; else `programs`, which
 * adds no GPU memory over the old cut (the swap's warm up uploads, with the old region still resident, as before); none on
 * a Low preset on a device that says it has little memory (`lowMemory`: the built region waits in main memory).
 */
export function cutAheadPick(level: QualityLevel, nowMB: number, regionAddMB: number, o: { lowMemory?: boolean } = {}): CutAheadMode | null {
  if (regionAddMB > 0 && cutAheadFits(level, nowMB, regionAddMB + CUT_AHEAD.programsMB)) return 'full';
  if (level === 'low' && o.lowMemory) return null;
  return 'programs';
}

/** A device that reports 4 GB of memory or less (`navigator.deviceMemory`, Chromium only; unknown counts as enough). */
export function lowMemoryDevice(nav: { deviceMemory?: number } | undefined = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }) : undefined): boolean {
  const gb = nav?.deviceMemory;
  return typeof gb === 'number' && gb <= 4;
}

const MB = 1024 * 1024;

/** Bytes a texel of this texture takes on the GPU (an estimate: RGBA8 unless the type or format says otherwise). */
function texelBytes(t: THREE.Texture): number {
  const channels = t.format === THREE.RedFormat || t.format === THREE.AlphaFormat ? 1 : t.format === THREE.RGFormat ? 2 : 4;
  const per = t.type === THREE.FloatType ? 4 : t.type === THREE.HalfFloatType ? 2 : 1;
  return channels * per;
}

/** Pure (on the texture's fields): an estimate of the GPU bytes a texture takes once uploaded, mips included. */
export function textureBytes(t: THREE.Texture): number {
  const mips = (t as THREE.CompressedTexture).mipmaps;
  if ((t as THREE.CompressedTexture).isCompressedTexture && Array.isArray(mips)) {
    let b = 0;
    for (const m of mips) b += (m as { data?: ArrayBufferView }).data?.byteLength ?? 0;
    return b;
  }
  const imgs = Array.isArray(t.image) ? (t.image as unknown[]) : [t.image];
  let px = 0;
  for (const im of imgs) {
    const i = im as { width?: number; height?: number; depth?: number } | null | undefined;
    if (!i || !i.width || !i.height) continue;
    px += i.width * i.height * Math.max(1, i.depth ?? 1);
  }
  const mipped = t.generateMipmaps && t.minFilter !== THREE.NearestFilter && t.minFilter !== THREE.LinearFilter;
  return px * texelBytes(t) * (mipped ? 4 / 3 : 1);
}

/** Every texture the materials under `root` use. */
export function texturesOf(root: THREE.Object3D): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      for (const v of Object.values(m as unknown as Record<string, unknown>)) if (v && (v as THREE.Texture).isTexture) out.add(v as THREE.Texture);
      const u = (m as THREE.ShaderMaterial).uniforms;
      if (u) for (const k of Object.keys(u)) {
        const v = u[k]?.value as THREE.Texture | undefined;
        if (v && v.isTexture) out.add(v);
      }
    }
  });
  return out;
}

/** The MB the region under `root` adds next to `current` (its textures the current scene does not use already). */
export function cutAheadAddMB(root: THREE.Object3D, current: THREE.Object3D | null): number {
  const have = current ? texturesOf(current) : new Set<THREE.Texture>();
  const seen = new Set<unknown>();
  for (const t of have) seen.add(t.source ?? t);
  let b = 0;
  for (const t of texturesOf(root)) {
    const key = t.source ?? t;
    if (seen.has(key)) continue;
    seen.add(key);
    b += textureBytes(t);
  }
  return Math.round((b / MB) * 10) / 10;
}

/** The production estimate of what is resident now: the scene's textures plus the post stack's targets for the canvas. */
export function cutAheadBaseMB(scene: THREE.Object3D | null, renderer: { getDrawingBufferSize(v: THREE.Vector2): THREE.Vector2 } | null, level: QualityLevel = 'medium'): number {
  let b = 0;
  const seen = new Set<unknown>();
  if (scene) for (const t of texturesOf(scene)) {
    const key = t.source ?? t;
    if (seen.has(key)) continue;
    seen.add(key);
    b += textureBytes(t);
  }
  if (renderer) {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    b += s.x * s.y * CUT_AHEAD.postBytesPerPx[level];
  }
  return b / MB;
}
