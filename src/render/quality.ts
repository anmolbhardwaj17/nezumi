/** Quality presets (TECH.md performance section). Pure data, no DOM except `readQualityLevel`. */
export type QualityLevel = 'low' | 'medium' | 'high';

/**
 * Screen space AO (P2B-005, TECH "Lighting standard (P2B)"): `off` builds no AO target at all, `half` runs the AO at half
 * the drawing buffer's width and height, `full` at full resolution. No preset uses `full` (it cost 4.0 ms on High in the
 * P2B-004 spike for detail an 8 cm radius does not show); it stays an allowed value for a debug `?ao=full`.
 */
export type AoMode = 'off' | 'half' | 'full';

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
  /**
   * P2B-025 particle caps per region, siblings of the rain's: drip instances (falling drops, splash rings, trickles), steam
   * puffs (one soft sprite pool a region) and drops on the camera lens (heavy rain and storm; Low has no post stack: 0).
   * Low stays at most 30 percent of High (quality.test.ts).
   */
  dripDrops: number;
  steamPuffs: number;
  lensDrops: number;
  /**
   * P2B-028: the share of each region's authored small creatures (moths at the lamps, cockroaches) drawn: High 1, Medium
   * 0.6, Low 0.2 (`creatureCount` in src/world/creatures/creatures.ts).
   */
  creatureShare: number;
  /** Screen space AO resolution (P2B-005). Needs `post`. */
  ao: AoMode;
  /**
   * AO strength: the exponent on the AO term (N8AO's `intensity`). Tuned so the mean luminance of the look proof poses
   * drops by at most 0.02 and the drawn rat by at most 5 percent (TECH "Lighting standard (P2B)").
   */
  aoIntensity: number;
  /**
   * Wet surface reflections (P2B-009): `ssr` half resolution screen space reflections on wet materials (needs the AO's half
   * depth; the planar hero puddles stay), `cards` the reflection cards under emissive signs, lamps and vending machines,
   * `none` nothing beyond the environment map.
   */
  reflections: ReflectionMode;
  /**
   * P2B-032 glare on bright lamps and the low sun (`src/render/glare.ts`, needs the AO's scene depth): `full` core, halo,
   * streak and faint lens ghosts, up to 3 sources (High); `soft` a fainter core and halo, no streak or ghosts, 2 sources
   * (Medium); `off` none (Low: no post stack).
   */
  glare: GlareMode;
}

export type GlareMode = 'off' | 'soft' | 'full';

export type ReflectionMode = 'none' | 'cards' | 'ssr';

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { level: 'low', pixelRatioCap: 1, maxPixels: Infinity, shadowMapSize: 512, post: false, smaa: false, planarPuddles: false, rainStreaks: 700, rainSplashes: 160, dripDrops: 12, steamPuffs: 24, lensDrops: 0, creatureShare: 0.2, ao: 'off', aoIntensity: 0, reflections: 'none', glare: 'off' },
  medium: { level: 'medium', pixelRatioCap: 1.5, maxPixels: 3.2e6, shadowMapSize: 1024, post: true, smaa: true, planarPuddles: false, rainStreaks: 2200, rainSplashes: 420, dripDrops: 32, steamPuffs: 64, lensDrops: 6, creatureShare: 0.6, ao: 'half', aoIntensity: 1.3, reflections: 'cards', glare: 'soft' },
  high: { level: 'high', pixelRatioCap: 2, maxPixels: 6.2e6, shadowMapSize: 2048, post: true, smaa: true, planarPuddles: true, rainStreaks: 4200, rainSplashes: 800, dripDrops: 48, steamPuffs: 96, lensDrops: 8, creatureShare: 1, ao: 'half', aoIntensity: 1.3, reflections: 'ssr', glare: 'full' },
};

/** P2B-025: every particle cap of a preset by name (the rain's, the drips', the steam's, the lens drops'). */
export const PARTICLE_CAPS = ['rainStreaks', 'rainSplashes', 'dripDrops', 'steamPuffs', 'lensDrops'] as const;
export type ParticleCap = (typeof PARTICLE_CAPS)[number];

export function isAoMode(v: unknown): v is AoMode {
  return v === 'off' || v === 'half' || v === 'full';
}

/** `?ao=off|half|full` (debug and look proofs: `ao=off` is the no AO comparison set), else null (the preset decides). */
export function readAoOverride(search: string): AoMode | null {
  const v = new URLSearchParams(search).get('ao');
  return isAoMode(v) ? v : null;
}

/** The AO a preset builds: the override if one is given, never without the post stack. */
export function aoModeFor(preset: QualityPreset, override: AoMode | null = null): AoMode {
  if (!preset.post) return 'off';
  return override ?? preset.ao;
}

/**
 * The renderer pixel ratio for a window of `cssW` x `cssH` CSS pixels on a display with `devicePixelRatio`. `scale`
 * (P2B-003, `renderScaleFor`) lowers it for one place (never under 1).
 */
export function effectivePixelRatio(devicePixelRatio: number, preset: QualityPreset, cssW: number, cssH: number, scale = 1): number {
  const byCap = Math.min(devicePixelRatio, preset.pixelRatioCap);
  const area = Math.max(1, cssW * cssH);
  return Math.max(1, Math.min(byCap, Math.sqrt(preset.maxPixels / area)) * scale);
}

/** P2B-003: a render scale for one preset while a place asks for it (the den hub on High), else 1. */
let scaled: { level: QualityLevel; k: number } | null = null;

/** Draws `level` at `k` of its pixel ratio until the remover runs (RenderSystem picks it up on the next frame). */
export function scaleRender(level: QualityLevel, k: number): () => void {
  const mine = { level, k: Math.min(1, Math.max(0.5, k)) };
  scaled = mine;
  return () => {
    if (scaled === mine) scaled = null;
  };
}

/** The render scale for `level` now (1 unless `scaleRender` asked for less). */
export function renderScaleFor(level: QualityLevel): number {
  return scaled && scaled.level === level ? scaled.k : 1;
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
