/** Quality presets (TECH.md performance section). Pure data, no DOM except `readQualityLevel`. */
export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualityPreset {
  level: QualityLevel;
  /** Upper bound for devicePixelRatio. */
  pixelRatioCap: number;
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
  low: { level: 'low', pixelRatioCap: 1, shadowMapSize: 512, post: false, smaa: false, planarPuddles: false, rainStreaks: 700, rainSplashes: 160 },
  medium: { level: 'medium', pixelRatioCap: 1.5, shadowMapSize: 1024, post: true, smaa: true, planarPuddles: false, rainStreaks: 2200, rainSplashes: 420 },
  high: { level: 'high', pixelRatioCap: 2, shadowMapSize: 2048, post: true, smaa: true, planarPuddles: true, rainStreaks: 4200, rainSplashes: 800 },
};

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
