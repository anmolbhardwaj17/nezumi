/** Quality presets (TECH.md performance section). Pure data, no DOM except `readQualityLevel`. */
export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualityPreset {
  level: QualityLevel;
  /** Upper bound for devicePixelRatio. */
  pixelRatioCap: number;
  /**
   * Upper bound for drawing buffer pixels (width x height x ratio squared). The post stack's full resolution targets scale
   * with it, so this keeps texture memory inside the budget (TECH.md) in a big window: at the reference window
   * (1280 x 720 CSS, devicePixelRatio 2) it does nothing, in a 1728 x 1117 window it lowers the ratio a little.
   */
  maxPixels: number;
  /** Key-light shadow map edge in px. */
  shadowMapSize: number;
  /** Post stack (bloom, grade, vignette, SMAA). Low = tone mapping only, straight to screen. */
  post: boolean;
  smaa: boolean;
  /** Planar reflection on hero puddles (high only; cheap env-map reflection otherwise). */
  planarPuddles: boolean;
  /** Capacity of the rain streak and splash instance buffers. */
  rainStreaks: number;
  rainSplashes: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { level: 'low', pixelRatioCap: 1, maxPixels: Infinity, shadowMapSize: 512, post: false, smaa: false, planarPuddles: false, rainStreaks: 700, rainSplashes: 160 },
  medium: { level: 'medium', pixelRatioCap: 1.5, maxPixels: 3.2e6, shadowMapSize: 1024, post: true, smaa: true, planarPuddles: false, rainStreaks: 2200, rainSplashes: 420 },
  high: { level: 'high', pixelRatioCap: 2, maxPixels: 6.2e6, shadowMapSize: 2048, post: true, smaa: true, planarPuddles: true, rainStreaks: 4200, rainSplashes: 800 },
};

/** The renderer pixel ratio for a window of `cssW` x `cssH` CSS pixels on a display with `devicePixelRatio`. */
export function effectivePixelRatio(devicePixelRatio: number, preset: QualityPreset, cssW: number, cssH: number): number {
  const byCap = Math.min(devicePixelRatio, preset.pixelRatioCap);
  const area = Math.max(1, cssW * cssH);
  return Math.max(1, Math.min(byCap, Math.sqrt(preset.maxPixels / area)));
}

export function isQualityLevel(v: unknown): v is QualityLevel {
  return v === 'low' || v === 'medium' || v === 'high';
}

/** Order: `?quality=` URL param, then localStorage `nezumi.quality`, then medium. Never throws. */
export function readQualityLevel(search: string, storage?: { getItem(k: string): string | null }): QualityLevel {
  const fromUrl = new URLSearchParams(search).get('quality');
  if (isQualityLevel(fromUrl)) return fromUrl;
  try {
    const stored = storage?.getItem('nezumi.quality');
    if (isQualityLevel(stored)) return stored;
  } catch {
    /* private window: ignore */
  }
  return 'medium';
}
