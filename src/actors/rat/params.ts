/**
 * Rat variant parameters. One mesh builder serves the player (Haru), the clan (Tetsu, Ginko, Kobu) and the Dobu-kai
 * (Gonzo, grunts) by changing these numbers. Colors are hex (sRGB). Sizes are multipliers of the base 0.2 m rat.
 */
export interface RatParams {
  id: string;
  /** Back and flank fur. */
  fur: number;
  /** Belly and chest fur. */
  belly: number;
  /** Ear lining, nose, paws. */
  skin: number;
  /** Tail skin. */
  tail: number;
  eye: number;
  /** Whole-rat scale (1 = 0.2 m nose to tail base). */
  scale: number;
  /** Chunkiness of the torso and head: 1 normal, above 1 fat, below 1 sleek. */
  build: number;
  /** Ear size multiplier (pups have oversized ears). */
  earSize: number;
  /** 0 = whole ears, 1 = a big bite out of the ear rim. */
  earDamage: number;
  /** Which ear is damaged. */
  earDamageSide: 'left' | 'right';
  /** Pale scar across the snout. */
  scar: boolean;
  /** One eye clouded over. */
  cloudyEye: 'left' | 'right' | null;
  goldTooth: boolean;
  /** Tail length multiplier. */
  tailLength: number;
  /** Seed for per-face fur variation. */
  seed: number;
}

const BASE: RatParams = {
  id: 'base',
  fur: 0x6e625c,
  belly: 0x9c9088,
  skin: 0xc98f8f,
  tail: 0xb8938c,
  eye: 0x07070a,
  scale: 1,
  build: 1,
  earSize: 1,
  earDamage: 0,
  earDamageSide: 'left',
  scar: false,
  cloudyEye: null,
  goldTooth: false,
  tailLength: 1,
  seed: 1,
};

/** Named variants. Silhouette features come from STORY.md and STYLE_BIBLE.md. */
export const RAT_VARIANTS = {
  /** Haru, the player: young brown-grey sewer rat, big ears, nicked left ear. */
  haru: { ...BASE, id: 'haru', fur: 0x6b5d54, belly: 0x9a8b7e, earSize: 1.1, earDamage: 0.28, earDamageSide: 'left', seed: 11 },
  /** Tetsu, the oyabun: old grey rat, torn right ear, scar across the snout, cloudy left eye. */
  tetsu: { ...BASE, id: 'tetsu', fur: 0x70757c, belly: 0xa5a8ac, skin: 0xb98b8c, build: 1.08, earDamage: 0.55, earDamageSide: 'right', scar: true, cloudyEye: 'left', scale: 1.1, seed: 23 },
  /** Ginko, the wakagashira: silver-white, sleek. */
  ginko: { ...BASE, id: 'ginko', fur: 0x9ba1ab, belly: 0xc9cdd3, skin: 0xe0a7a9, tail: 0xd9aeb0, build: 0.88, earSize: 1.05, seed: 37 },
  /** Gonzo, the Dobu-kai boss: huge, wet matted brown, gold tooth. */
  gonzo: { ...BASE, id: 'gonzo', fur: 0x5a4533, belly: 0x7d6650, skin: 0xa8766f, tail: 0x8f6c63, build: 1.3, earSize: 0.85, earDamage: 0.2, earDamageSide: 'right', goldTooth: true, scale: 1.55, scar: true, seed: 41 },
  /** Kobu: chubby pup, oversized ears. */
  kobu: { ...BASE, id: 'kobu', fur: 0x9a8576, belly: 0xc7b6a6, skin: 0xe0a3a3, tail: 0xd4a5a0, build: 1.22, earSize: 1.55, scale: 0.62, tailLength: 0.85, seed: 53 },
  /** Dobu-kai grunt: brown, bigger than Haru, scarred. */
  dobu: { ...BASE, id: 'dobu', fur: 0x5a4a35, belly: 0x7e6a52, skin: 0xa9786f, tail: 0x93706a, build: 1.12, earSize: 0.9, earDamage: 0.35, earDamageSide: 'left', scar: true, scale: 1.18, seed: 67 },
} as const satisfies Record<string, RatParams>;

export type RatVariantId = keyof typeof RAT_VARIANTS;

export const RAT_VARIANT_IDS = Object.keys(RAT_VARIANTS) as RatVariantId[];

export function isRatVariantId(id: string): id is RatVariantId {
  return id in RAT_VARIANTS;
}

/** Resolves a variant id or partial params to full params. */
export function resolveRatParams(v?: RatVariantId | Partial<RatParams>): RatParams {
  if (v === undefined) return { ...RAT_VARIANTS.haru };
  if (typeof v === 'string') return { ...RAT_VARIANTS[v] };
  return { ...RAT_VARIANTS.haru, ...v };
}
