import data from './expressions.json';

/**
 * Rat face presets (P2-073), as data (`expressions.json`). A preset is a set of face channels (lids, brows, ears,
 * whiskers, nose, pupils, a little head tilt); `resolvePreset(variant, name)` gives every channel of a preset for one rat
 * (neutral, then the preset, then the variant's own preset changes, then its offsets). Pure: no three.
 */

/** P5-025: `snarl`, `laugh` and `pain` are Gonzo's (the boss fight), usable on any rat. */
export const FACE_PRESETS = ['neutral', 'curious', 'determined', 'suspicious', 'scared', 'surprised', 'angry', 'sad', 'smug', 'sleepy', 'snarl', 'laugh', 'pain'] as const;
export type FacePreset = (typeof FACE_PRESETS)[number];

export const FACE_CHANNELS = [
  'lidUpper',
  'lidLower',
  'lidTilt',
  'lidSkew',
  'browRaise',
  'browTilt',
  'browSkew',
  'earBack',
  'earFlat',
  'whiskerFwd',
  'whiskerSpread',
  'whiskerTwitch',
  'noseTwitch',
  'noseWrinkle',
  'pupil',
  'gazeUp',
  'headTilt',
  'headPitch',
  'smile',
  'nervous',
] as const;
export type FaceChannel = (typeof FACE_CHANNELS)[number];
export type FaceChannels = Record<FaceChannel, number>;

export interface BlinkSpec {
  /** Calm interval between blinks (s, uniform between min and max). */
  min: number;
  max: number;
  /** Blink duration multiplier (1 normal, Tetsu's slow old blink about 1.8). */
  speed: number;
  /** Chance that a blink is a double blink. */
  double: number;
}

interface VariantFace {
  offset?: Partial<FaceChannels>;
  presets?: Partial<Record<FacePreset, Partial<FaceChannels>>>;
  blink?: Partial<BlinkSpec>;
}

const RANGES = data.channels as Record<FaceChannel, [number, number]>;
const NEUTRAL = data.neutral as FaceChannels;
const PRESETS = data.presets as Record<FacePreset, Partial<FaceChannels>>;
const VARIANTS = data.variants as Record<string, VariantFace>;
const BLINK_DEFAULT: BlinkSpec = { min: 2, max: 6, speed: 1, double: 0.2 };
/** Lid openings take the variant offset as a share of the opening (a shut lid stays shut, a wide one widens less). */
const RELATIVE: ReadonlySet<FaceChannel> = new Set(['lidUpper', 'lidLower']);

export function channelRange(c: FaceChannel): [number, number] {
  return RANGES[c];
}

export function isFacePreset(name: string): name is FacePreset {
  return (FACE_PRESETS as readonly string[]).includes(name);
}

export function emptyChannels(): FaceChannels {
  const out = {} as FaceChannels;
  for (const c of FACE_CHANNELS) out[c] = 0;
  return out;
}

const cache = new Map<string, FaceChannels>();

/** Every channel of `preset` for this rat variant (unknown variants use Haru's face), clamped to the channel ranges. */
export function resolvePreset(variant: string, preset: FacePreset): FaceChannels {
  const key = `${variant}|${preset}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const v = VARIANTS[variant] ?? VARIANTS['haru'] ?? {};
  const out = { ...NEUTRAL, ...PRESETS[preset], ...(v.presets?.[preset] ?? {}) } as FaceChannels;
  for (const c of FACE_CHANNELS) {
    const off = v.offset?.[c] ?? 0;
    let x = out[c] ?? 0;
    x = RELATIVE.has(c) ? x * (1 + off) : x + off;
    const [lo, hi] = RANGES[c];
    out[c] = Math.min(hi, Math.max(lo, x));
  }
  cache.set(key, out);
  return out;
}

/** The blink timing of a variant. */
export function blinkSpec(variant: string): BlinkSpec {
  const v = VARIANTS[variant] ?? VARIANTS['haru'];
  return { ...BLINK_DEFAULT, ...(v?.blink ?? {}) };
}

/** Variant ids that have face data. */
export function faceVariants(): string[] {
  return Object.keys(VARIANTS);
}
