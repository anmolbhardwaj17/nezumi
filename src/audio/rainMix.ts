/**
 * P7-355: rain sits under dialogue. Every rain layer (a loop flagged `rain` in ambience.json or with a rain or storm id) is
 * scaled by one base trim, the layers playing together are capped, and all of them duck while a voice line plays.
 *
 * Measured (ffmpeg ebur128; `rainMix.test.ts` writes the table when RAIN_TABLE names a file): a placeholder rain loop is -18.7 LUFS at gain 1, a voice
 * file about -20 LUFS (all 2366 lines). At the default volumes (ambience 0.7, master 0.8) a voice plays at about -22 LUFS and
 * a rain loop at gain g at -23.7 + 20 log10(g) LUFS. Stacked storm layers (typhoon rain, rain on the sheet roof, the dock
 * door, the boat's deck) used to add to -17 LUFS and over: louder than the talk.
 */

/** LUFS of a placeholder rain loop at gain 1 and of a delivered voice line, before the volume sliders. */
export const RAIN_LOOP_LUFS = -18.7;
export const VOICE_LUFS = -20;
/** Default ambience and master volumes (the sliders), and the voice channel: the factor the sliders put on each. */
export const DEFAULT_AMBIENCE_VOLUME = 0.7;
export const DEFAULT_MASTER_VOLUME = 0.8;
export const DEFAULT_VOICE_VOLUME = 1;

/** Every rain layer plays at this fraction of its authored gain (-4.4 dB). */
export const RAIN_TRIM = 0.6;
/**
 * The power sum of all rain layers heard together (each after the trim, distance and fades) never goes over this: with the
 * placeholders and the default volumes that is -27 LUFS, 5 dB under a voice line (-22 LUFS). A storm stays the loudest rain.
 */
export const RAIN_STACK_CAP = 0.7;
/** While a voice line plays the rain ducks this much (dB), over `attack` s down and `release` s back up. */
export const RAIN_DUCK = { db: -9, attack: 0.25, release: 1.2 } as const;

/** A rain layer: flagged `rain` in the data, or a rain, storm-on-iron or harbor-storm id (never a neon buzz that only says storm). */
export function isRainLayer(id: string, flagged = false): boolean {
  return flagged || /(^|_)rain(_|$)|storm_on_iron|harbor_storm|typhoon_rain/.test(id);
}

/** The scale (0..1) that keeps the power sum of the given heard levels (already trimmed) under the cap. */
export function rainStackScale(levels: readonly number[], cap = RAIN_STACK_CAP): number {
  let p = 0;
  for (const l of levels) p += l * l;
  const sum = Math.sqrt(p);
  return sum > cap ? cap / sum : 1;
}

const dB = (lin: number): number => 20 * Math.log10(Math.max(1e-6, lin));

/** The LUFS a rain layer sum `sum` (linear, before the volume sliders) plays at, with placeholders. */
export function rainLufs(sum: number, ambience = DEFAULT_AMBIENCE_VOLUME, master = DEFAULT_MASTER_VOLUME): number {
  return RAIN_LOOP_LUFS + dB(sum * ambience * master);
}

/** The LUFS of a voice line at the default sliders. */
export function voiceLufs(voice = DEFAULT_VOICE_VOLUME, master = DEFAULT_MASTER_VOLUME): number {
  return VOICE_LUFS + dB(voice * master);
}
