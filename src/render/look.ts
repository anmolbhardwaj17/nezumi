/**
 * The "look": lighting preset per time of day (STYLE_BIBLE) combined with weather and era into one resolved
 * description the render system applies. Pure data and math so vitest can cover it.
 */
export type TimeOfDay = 'night' | 'dusk' | 'dawn' | 'day';
export type Weather = 'clear' | 'rain' | 'heavy_rain' | 'storm' | 'fog';
export type Era = 'present' | 'past';

export interface RegionVariant {
  time: TimeOfDay;
  weather: Weather;
  era: Era;
}

export const DEFAULT_VARIANT: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };

export const TIMES: readonly TimeOfDay[] = ['night', 'dusk', 'dawn', 'day'];
export const WEATHERS: readonly Weather[] = ['clear', 'rain', 'heavy_rain', 'storm', 'fog'];

export const isTime = (v: unknown): v is TimeOfDay => TIMES.includes(v as TimeOfDay);
export const isWeather = (v: unknown): v is Weather => WEATHERS.includes(v as Weather);

/** Parses loose input (debug API, URL) into a full variant; unknown values fall back to the base. */
export function parseVariant(input: Record<string, string> | undefined, base: RegionVariant = DEFAULT_VARIANT): RegionVariant {
  const t = input?.time;
  const w = input?.weather;
  const e = input?.era;
  return {
    time: isTime(t) ? t : base.time,
    weather: isWeather(w) ? w : base.weather,
    era: e === 'past' || e === 'present' ? e : base.era,
  };
}

/**
 * P4-076: the variant an explicit region load asks for. Time and weather carry over from the last load when the input does
 * not name them, but the era never does: a load that does not say `era: 'past'` is the present (a debug or mission load
 * after a flashback kept the sepia otherwise). A load with no input at all (a connector trip, a link) keeps everything,
 * the era too (M24 walks from the past kitchen into the past alley).
 */
export function loadVariant(input: Record<string, string> | undefined, last: RegionVariant): RegionVariant {
  if (input === undefined) return parseVariant(undefined, last);
  return parseVariant(input, { ...last, era: 'present' });
}

/**
 * P2B-023 cutscene look limits: a cutscene shot uses its region's own look and grade, plus at most these render only
 * lifts (`ShotDef.exposure`, `ShotDef.grade` gain, `ShotDef.key`), so a shot never reads more than about 20 percent
 * brighter than gameplay in the same place (measured: verify script p2b023_cuts, the shot against its `__base` frame).
 */
export const CUT_EXPOSURE_MAX = 1.2;
/** Largest grade lift gain a cutscene shot may use (each channel). */
export const CUT_GAIN_MAX = 1.2;
/** Largest factor on the follow fill when a cutscene shot aims it at its subject as a key light. */
export const CUT_KEY_MAX = 3;
/** P7-269: how far a shot's key may swing off the camera side (`ShotDef.key.side`, radians). */
export const CUT_KEY_SIDE_MAX = 1.6;

export interface LightingPreset {
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  /** FogExp2 density per meter. */
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  /** Direction the key light comes FROM. */
  keyElevationDeg: number;
  keyAzimuthDeg: number;
  exposure: number;
  /** Intensity of the procedural neon environment map used for reflections. */
  envIntensity: number;
  /** Scale of practical lights and emissive signs (0 = off, 1 = full). */
  practicals: number;
  bloomIntensity: number;
  bloomThreshold: number;
  /** Vignette darkness 0..1. */
  vignette: number;
  /** Colour saturation after tone mapping (1 = unchanged). */
  saturation: number;
  /**
   * Readability floor (STYLE_BIBLE): a soft light that follows the rat so it, the floor near it and the next step are
   * always visible, with no visible source. `fillIntensity` is a point light behind the rat on the camera side, `rimIntensity`
   * a cool light on the far side of it (edge light). Intensities are candela; 0 = off (daylight needs none).
   */
  fillColor: number;
  fillIntensity: number;
  rimColor: number;
  rimIntensity: number;
  /**
   * P2B-019: reach of the follow fill (m, its point light `distance`; default 4). A region's look pass shortens it so the
   * fill lights the rat and the floor round it but no longer lifts the walls across the room (render only).
   */
  fillDistance?: number;
  /**
   * P3-025: factor on the follow fill under the camera's tunnel framing (a low ceiling over the rat: the fill drops to 7 cm
   * over the feet; default 1). A tin duct with a pale floor took a hard white pool from it (render only).
   */
  tunnelFill?: number;
}

export const LIGHTING_PRESETS: Record<TimeOfDay, LightingPreset> = {
  night: {
    skyTop: 0x0d1424, skyHorizon: 0x26344f, fogColor: 0x131c2e, fogDensity: 0.075,
    hemiSky: 0x4a5a85, hemiGround: 0x1a2030, hemiIntensity: 1.0,
    keyColor: 0x7f96c8, keyIntensity: 0.9, keyElevationDeg: 48, keyAzimuthDeg: 50,
    exposure: 0.95, envIntensity: 0.9, practicals: 1,
    bloomIntensity: 0.85, bloomThreshold: 1.05, vignette: 0.55, saturation: 1.05,
    // P7-230 base look rule: the follow fill (an invisible light on the rat and the floor round it) is near white in every
    // region (was the peach 0xffd9b0, which painted every rat and floor orange); warm colour belongs to the lamps.
    fillColor: 0xf0e8e0, fillIntensity: 0.5, rimColor: 0x6fd6ff, rimIntensity: 0.18,
  },
  dusk: {
    skyTop: 0x1a1a3a, skyHorizon: 0xd9602f, fogColor: 0x2c2a3c, fogDensity: 0.05, // P7-230: a violet slate haze (was mauve 0x3a2638, which tinted every dusk frame pink)
    hemiSky: 0x8a6ab0, hemiGround: 0x2a1f2c, hemiIntensity: 1.3,
    // P7-230: a softer sun orange (was 0xff8a4a): a raking low sun turned whole walls one orange.
    keyColor: 0xffa070, keyIntensity: 3.2, keyElevationDeg: 18, keyAzimuthDeg: 40,
    exposure: 1.0, envIntensity: 0.9, practicals: 0.7,
    bloomIntensity: 0.7, bloomThreshold: 1.0, vignette: 0.45, saturation: 1.05,
    fillColor: 0xffc79a, fillIntensity: 0.25, rimColor: 0x8fb0ff, rimIntensity: 0.15,
  },
  dawn: {
    skyTop: 0x1f2d47, skyHorizon: 0xb8c4d0, fogColor: 0x7d8da3, fogDensity: 0.07,
    hemiSky: 0x7f95b8, hemiGround: 0x2c3340, hemiIntensity: 1.0,
    keyColor: 0xffc58a, keyIntensity: 1.8, keyElevationDeg: 10, keyAzimuthDeg: 60,
    exposure: 1.0, envIntensity: 0.7, practicals: 0.25,
    bloomIntensity: 0.5, bloomThreshold: 0.9, vignette: 0.4, saturation: 0.9,
    fillColor: 0xdfe6ff, fillIntensity: 0.2, rimColor: 0xbfd0ff, rimIntensity: 0.1,
  },
  day: {
    skyTop: 0xa5b0ba, skyHorizon: 0xb9c3cc, fogColor: 0xb4bec8, fogDensity: 0.03,
    hemiSky: 0xc5ced6, hemiGround: 0x6a6f76, hemiIntensity: 2.9,
    keyColor: 0xe9eef2, keyIntensity: 2.4, keyElevationDeg: 60, keyAzimuthDeg: 35,
    exposure: 1.4, envIntensity: 0.25, practicals: 0,
    bloomIntensity: 0.18, bloomThreshold: 1.1, vignette: 0.28, saturation: 0.72,
    fillColor: 0xffffff, fillIntensity: 0, rimColor: 0xffffff, rimIntensity: 0,
  },
};

export interface WeatherPreset {
  /** 0 = no rain; 1 = full rain; above 1 = heavy (more streaks, slanted). */
  rain: number;
  wetness: number;
  fogMul: number;
  /** Wind strength 0..1 (rain slant, cloth sway). */
  wind: number;
  lightning: boolean;
}

export const WEATHER_PRESETS: Record<Weather, WeatherPreset> = {
  clear: { rain: 0, wetness: 0.35, fogMul: 1, wind: 0.1, lightning: false },
  rain: { rain: 0.6, wetness: 1, fogMul: 1.2, wind: 0.25, lightning: false },
  heavy_rain: { rain: 1, wetness: 1, fogMul: 1.5, wind: 0.5, lightning: false },
  storm: { rain: 1, wetness: 1, fogMul: 1.7, wind: 0.9, lightning: true },
  fog: { rain: 0, wetness: 0.7, fogMul: 4.5, wind: 0.05, lightning: false },
};

export interface ResolvedLook {
  variant: RegionVariant;
  lighting: LightingPreset;
  wetness: number;
  rain: number;
  wind: number;
  lightning: boolean;
  /** Flashback grade: sepia LUT, grain, gate weave. */
  flashback: boolean;
  grain: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * P4-026: the flashback's own readability lights (render only, like every follow light). The sepia flattens the frame, so
 * the rat needs a soft warm fill and a pale edge to stay a shape on the floor, by day too (P4-010 verifier: the past den's
 * east room was murky with none).
 */
export const FLASHBACK_LIGHTS = {
  day: { fill: 0.45, rim: 0.2, fillColor: 0xffe2bc, rimColor: 0xfff0d8 },
  night: { fill: 0.6, rim: 0.3, fillColor: 0xffd9b0, rimColor: 0xfff0d8 },
} as const;

/**
 * Combines time, weather and era. P4-026: a flashback (era past) keeps its mission's time of day (M24 is a rainy day, M28
 * the flood night) under the sepia grade: by day the day light with the lamps off, by night (and dusk, dawn) the night's
 * lamps and practicals. Both get the flashback's softer bloom, closer vignette, grain and readability lights.
 */
export function resolveLook(variant: RegionVariant): ResolvedLook {
  const flashback = variant.era === 'past';
  const baseTime: TimeOfDay = variant.time;
  const l = { ...LIGHTING_PRESETS[baseTime] };
  const w = WEATHER_PRESETS[variant.weather];
  l.fogDensity *= w.fogMul;
  if (variant.weather !== 'clear' && variant.weather !== 'fog') {
    // Rain darkens the sky and flattens the key light.
    const k = variant.weather === 'rain' ? 0.8 : 0.65;
    l.keyIntensity *= k;
    l.hemiIntensity *= lerp(1, 0.9, w.rain);
  }
  if (variant.weather === 'fog') l.keyIntensity *= 0.6;
  if (flashback) {
    const fl = baseTime === 'day' ? FLASHBACK_LIGHTS.day : FLASHBACK_LIGHTS.night;
    l.bloomIntensity = 0.3;
    l.vignette = 0.7;
    if (baseTime === 'day') {
      l.practicals = 0;
      l.exposure = 1.7;
    }
    l.fillColor = fl.fillColor;
    l.fillIntensity = fl.fill;
    l.rimColor = fl.rimColor;
    l.rimIntensity = fl.rim;
  }
  return {
    variant,
    lighting: l,
    wetness: flashback ? Math.min(w.wetness, 0.3) : w.wetness * (baseTime === 'day' ? 0.75 : 1),
    rain: w.rain,
    wind: w.wind,
    lightning: w.lightning,
    flashback,
    grain: flashback ? 0.22 : 0,
  };
}

/**
 * P2B-019: a region's own render only look numbers (its look pass), applied after `indoorLook` and the exposure boost on
 * night, dusk and dawn looks (never by day or in the flashback). Nothing here may reach what the light gem reads
 * (`ambientFromLook`: the hemisphere's sky colour and intensity, the key; the practicals' level), so there is no field for
 * those: a region darkens its flat ambient through the environment map and the hemisphere's ground colour instead.
 */
export interface RegionLook {
  /** Factor on `envIntensity` (the environment map's diffuse and specular light on every surface). */
  envScale?: number;
  /** Hemisphere ground colour (the bounce under every downward face). */
  hemiGround?: number;
  /** P6-025: the sky dome's colours (the storm over a region with an open sky). */
  skyTop?: number;
  skyHorizon?: number;
  /** Fog colour and a factor on its density. */
  fogColor?: number;
  fogScale?: number;
  /** Factors on the bloom intensity and the follow fill (render aids only), and the vignette darkness. */
  bloomScale?: number;
  fillScale?: number;
  /**
   * P7-229: the follow fill's colour (render only; the probes still shift it toward the local light). The night preset's
   * peach fill turned a rat in a warm room the room's own orange; `BASE_LOOK` in `baseLook.ts` holds the calm one.
   */
  fillColor?: number;
  vignette?: number;
  /** Reach of the follow fill in meters (`LightingPreset.fillDistance`): shorter keeps the walls in their own falloff. */
  fillReach?: number;
  /** P3-025: factor on the follow fill under the camera's tunnel framing (`LightingPreset.tunnelFill`, render only). */
  tunnelFill?: number;
  /**
   * P2B-021: where the key light comes FROM (degrees). The gem reads the key's colour and intensity only, never its
   * direction, so a region may slant it (the arcade's low dawn sun through the roof glass).
   */
  keyElevationDeg?: number;
  keyAzimuthDeg?: number;
  /** P2B-021: a factor on the exposure for one time or weather (render only; `BuiltRegion.exposureBoost` is the region's). */
  exposureScale?: number;
  /**
   * P5-008: the wetness the region's wet materials take in this look (render only: the weather's own wetness otherwise). A
   * place that is wet whatever the weather (the storm drains' brick and quays) sets it in its clear layer. The gem never
   * reads it; puddles and the High SSR follow it only in a region with `wetFloor`.
   */
  wetness?: number;
  /** P2B-021: layers for one time of day, then for one weather, laid over the region's base numbers in that order. */
  times?: Partial<Record<TimeOfDay, RegionLookLayer>>;
  weathers?: Partial<Record<Weather, RegionLookLayer>>;
  /**
   * P4-026: the flashback's own layer per time of day (render only). The base numbers, time and weather layers are tuned
   * for the present and never apply in the past era; only this one does (the alley's deep canyon by a rainy sepia day).
   */
  past?: Partial<Record<TimeOfDay, RegionLookLayer>>;
}

/** One time or weather layer of a `RegionLook` (no nested layers). */
export type RegionLookLayer = Omit<RegionLook, 'times' | 'weathers' | 'past'>;

/** P2B-021: the region look in force for a variant: the base numbers, then its time's layer, then its weather's (pure). */
export function regionLookFor(r: RegionLook, variant: Pick<RegionVariant, 'time' | 'weather'>): RegionLookLayer {
  const { times, weathers, past: _past, ...base } = r;
  return { ...base, ...(times?.[variant.time] ?? {}), ...(weathers?.[variant.weather] ?? {}) };
}

/**
 * The look with a region's `RegionLook` laid over it (pure; a flashback look takes only the region's `past` layer for its
 * time, P4-026, or comes back unchanged). Day comes back unchanged
 * too unless the region gives an explicit `times.day` layer (P4-020: the rooftops are the first day exterior); then only
 * that layer applies, never the base numbers or a weather layer tuned for the night.
 */
export function applyRegionLook(look: ResolvedLook, r: RegionLook | undefined): ResolvedLook {
  if (!r) return look;
  if (look.flashback) {
    const layer = r.past?.[look.variant.time];
    if (!layer) return look;
    r = layer;
  } else if (look.variant.time === 'day') {
    const day = r.times?.day;
    if (!day) return look;
    r = day;
  } else r = regionLookFor(r, look.variant);
  const l = { ...look.lighting };
  if (r.envScale !== undefined) l.envIntensity *= r.envScale;
  if (r.hemiGround !== undefined) l.hemiGround = r.hemiGround;
  if (r.skyTop !== undefined) l.skyTop = r.skyTop;
  if (r.skyHorizon !== undefined) l.skyHorizon = r.skyHorizon;
  if (r.fogColor !== undefined) l.fogColor = r.fogColor;
  if (r.fogScale !== undefined) l.fogDensity *= r.fogScale;
  if (r.bloomScale !== undefined) l.bloomIntensity *= r.bloomScale;
  if (r.fillScale !== undefined) l.fillIntensity *= r.fillScale;
  if (r.fillColor !== undefined) l.fillColor = r.fillColor;
  if (r.vignette !== undefined) l.vignette = r.vignette;
  if (r.fillReach !== undefined) l.fillDistance = r.fillReach;
  if (r.tunnelFill !== undefined) l.tunnelFill = r.tunnelFill;
  if (r.keyElevationDeg !== undefined) l.keyElevationDeg = r.keyElevationDeg;
  if (r.keyAzimuthDeg !== undefined) l.keyAzimuthDeg = r.keyAzimuthDeg;
  if (r.exposureScale !== undefined) l.exposure *= r.exposureScale;
  return r.wetness !== undefined ? { ...look, lighting: l, wetness: Math.min(1, Math.max(0, r.wetness)) } : { ...look, lighting: l };
}

/**
 * P3-025: a region's ambient (hemisphere) light at night, dusk and dawn times `k` (`BuiltRegion.ambientScale`). The light
 * gem reads it (`ambientFromLook`): a region sets it with its lamps, never in a look pass. Day and the flashback keep theirs.
 * Pure.
 */
export function scaleAmbient(look: ResolvedLook, k: number | undefined): ResolvedLook {
  if (k === undefined || k === 1 || look.variant.time === 'day' || look.flashback) return look;
  return { ...look, lighting: { ...look.lighting, hemiIntensity: look.lighting.hemiIntensity * k } };
}

/**
 * Windowless interiors (the den under the arcade): no rain inside, no daylight flood and no moonlight shaft. The look keeps its
 * time and weather for the wet materials and the mood, but the light comes from the room: a dim overhead key, a lower
 * ambient by day, practicals that never switch fully off (candles burn in the daytime too) and the readability lights kept
 * on in every look. Pure, so the mapping is unit tested.
 */
export function indoorLook(look: ResolvedLook): ResolvedLook {
  const l = { ...look.lighting };
  // P4-026: a night flashback is lit like the night (its lamps and candles); only a day flashback is a bright look.
  const bright = look.variant.time === 'day';
  l.keyElevationDeg = 80;
  l.keyIntensity = Math.min(l.keyIntensity, bright ? 0.7 : 1.15);
  l.hemiIntensity = look.flashback && bright ? l.hemiIntensity * 0.8 : bright ? l.hemiIntensity * 0.55 : l.hemiIntensity * 1.6;
  // The vault and every downward face would be black against a dark ground colour: a cool bounce from the floor lifts them.
  l.hemiGround = 0x34405a;
  l.exposure = bright ? Math.min(l.exposure, 1.0) : l.exposure;
  l.practicals = Math.max(l.practicals, 0.9);
  l.envIntensity *= 1.1;
  l.fogDensity = Math.min(l.fogDensity, 0.06);
  if (bright) {
    l.fogColor = 0x2b2822;
    l.vignette = Math.min(l.vignette, 0.5);
    l.envIntensity = Math.max(l.envIntensity, 1.4);
  }
  // A day indoors borrows the night's follow lights; a day flashback keeps its own warm sepia pair (P4-026).
  if (bright && !look.flashback) {
    l.fillColor = LIGHTING_PRESETS.night.fillColor;
    l.fillIntensity = LIGHTING_PRESETS.night.fillIntensity;
    l.rimColor = LIGHTING_PRESETS.night.rimColor;
    l.rimIntensity = LIGHTING_PRESETS.night.rimIntensity;
  }
  l.fillIntensity = Math.max(l.fillIntensity, 1.0);
  return { ...look, lighting: l, rain: 0, lightning: false };
}
