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
  /** Snout length multiplier (P2-052): pups short and blunt, lean rats long and pointed. */
  snout: number;
  /** Neck and nape thickness multiplier (Gonzo's bull neck). */
  neck: number;
  /** Haunch (hip muscle) size multiplier: the pear's wide end. */
  haunch: number;
  /** Seed for per-face fur variation. */
  seed: number;
}

const BASE: RatParams = {
  id: 'base',
  fur: 0x6e625c,
  belly: 0x867a70,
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
  snout: 1,
  neck: 1,
  haunch: 1,
  seed: 1,
};

/** Named variants. Silhouette features come from STORY.md and STYLE_BIBLE.md. */
export const RAT_VARIANTS = {
  /** Haru, the player: young brown-grey sewer rat, big ears, nicked left ear. */
  haru: { ...BASE, id: 'haru', fur: 0x6b5d54, belly: 0x8a7c70, earSize: 1.05, earDamage: 0.28, earDamageSide: 'left', seed: 11 },
  /** Tetsu, the oyabun: old grey rat, torn right ear, scar across the snout, cloudy left eye, a long bony face. */
  tetsu: { ...BASE, id: 'tetsu', fur: 0x5b5f66, belly: 0x84878b, skin: 0xa87b7c, build: 1.0, earSize: 1.12, earDamage: 0.62, earDamageSide: 'right', scar: true, cloudyEye: 'left', scale: 1.1, snout: 1.08, haunch: 0.94, seed: 23 },
  /** Ginko, the wakagashira: silver-white, sleek, a long fine snout. */
  ginko: { ...BASE, id: 'ginko', fur: 0x9aa0aa, belly: 0xb4b8be, skin: 0xe0a0a0, tail: 0xcfa3a4, build: 0.86, earSize: 0.88, snout: 1.1, seed: 37 },
  /** Gonzo, the Dobu-kai boss: huge, wet matted brown, gold tooth, a bull neck and heavy haunches. */
  gonzo: { ...BASE, id: 'gonzo', fur: 0x54402f, belly: 0x6a5441, skin: 0xa8766f, tail: 0x8f6c63, earSize: 0.95, earDamage: 0.2, earDamageSide: 'right', goldTooth: true, scale: 1.55, scar: true, snout: 0.94, neck: 1.3, haunch: 1.0, build: 1.2, seed: 41 },
  /** Kobu: chubby pup, oversized ears, a short blunt snout. */
  kobu: { ...BASE, id: 'kobu', fur: 0x8a7766, belly: 0xa8978a, skin: 0xe0a3a3, tail: 0xd4a5a0, build: 1.22, earSize: 1.25, scale: 0.62, tailLength: 0.92, snout: 0.78, seed: 53 },
  /** Dobu-kai grunt: brown, a little bigger than Haru but lean and rangy, scarred, a long mean snout. */
  dobu: { ...BASE, id: 'dobu', fur: 0x5a4a35, belly: 0x7e6a52, skin: 0xa9786f, tail: 0x93706a, build: 0.92, earSize: 0.9, earDamage: 0.45, earDamageSide: 'left', scar: true, scale: 1.18, snout: 1.12, haunch: 0.9, seed: 67 },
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
