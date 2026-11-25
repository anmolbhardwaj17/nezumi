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
  /** Pupil (and the old bead eye) colour. */
  eye: number;
  /** Iris ring colour (P2-073): a barely visible dark brown ring round the pupil; never red, orange or amber (Anmol). */
  iris: number;
  /** Eye size multiplier (P2-073: Kobu's big pup eyes). */
  eyeSize: number;
  /** Brow tuft size multiplier (P2-073: Gonzo's heavy brows) and its colour (0 = a darker shade of the fur). */
  browSize: number;
  browColor: number;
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
  /** Flour dust 0..1 (P2-141, Obaa Miso): pale blotches on the crown, snout, chest and forelegs. */
  flour: number;
  /** Singed whiskers 0..1 (P2-025, Denki): shorter, kinked whiskers with burnt dark tips. */
  whiskerSinge: number;
  /**
   * P7-169: an old rat's grizzle 0..1: silver white hairs frosting the muzzle, the cheeks, round the eyes and over the crown
   * and nape (dense at the snout, ticked further back), so the face reads old against a darker coat.
   */
  grizzle?: number;
  /**
   * P7-169: an elder's bearing (pose only, never the mesh): standing still the back stoops in a hump, the head hangs low and
   * the idle breathes slower (`ELDER` in animator.ts). Tetsu after the ending.
   */
  elder?: boolean;
  /**
   * P7-216: a silver coat 0..1 (Ginko as the oyabun): a cool steel cast with dark ticked guard hairs over the pale coat, and
   * cool lock tips instead of the warm agouti gold (`RatModel` fur shader), so the coat reads silver, not white, in warm light.
   */
  silver?: number;
  /**
   * P7-147: a soaked, matted coat 0..1 (Gonzo, portrait_gonzo and keyart_m40_gonzo_defeated): the locks clump with deeper gaps,
   * the warm agouti tips go dull and the fur turns glossy (lower roughness, a wet sheen) in any weather.
   */
  wet?: number;
  /**
   * P7-393: the share of the neck0 joint's turn the neck socket follows (0, the default: it stays on the last spine bone).
   * Gonzo's heavy chain sits on his thick neck, so it turns with a lowered head instead of standing off the throat.
   */
  neckFollow?: number;
  /** P7-216: a string bracelet round the left wrist, this colour (Ginko's red string, STORY.md cast). Built by `RatModel`. */
  bracelet?: number;
  /** Seed for per-face fur variation. */
  seed: number;
  /**
   * P6-019: the low detail body (a prisoner of the mass escort): a coarser mesh and no whiskers, at most 15k triangles and 2 draw
   * calls. The rig, the sockets and the numbers are the same. Default: the full rat (up to 60k triangles, 3 draw calls).
   */
  detail?: 'low';
}

const BASE: RatParams = {
  id: 'base',
  fur: 0x6e625c,
  belly: 0x867a70,
  skin: 0xc98f8f,
  tail: 0xb8938c,
  eye: 0x07070a,
  iris: 0x24160e,
  eyeSize: 1,
  browSize: 1,
  browColor: 0,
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
  flour: 0,
  whiskerSinge: 0,
  seed: 1,
};

/** Named variants. Silhouette features come from STORY.md and STYLE_BIBLE.md. */
export const RAT_VARIANTS = {
  /** Haru, the player: young warm brown sewer rat (P2-128: warmer, like the title art), big ears, nicked left ear. */
  haru: { ...BASE, id: 'haru', fur: 0x705444, belly: 0x977f6e, earSize: 1.05, earDamage: 0.28, earDamageSide: 'left', iris: 0x24160e, seed: 11 },
  /** Tetsu, the oyabun: old grey rat, torn right ear, scar across the snout, cloudy left eye, a long bony face. */
  tetsu: { ...BASE, id: 'tetsu', fur: 0x5b5f66, belly: 0x84878b, skin: 0xa87b7c, build: 1.0, earSize: 1.12, earDamage: 0.62, earDamageSide: 'right', scar: true, cloudyEye: 'left', scale: 1.1, snout: 1.08, haunch: 0.94, iris: 0x24160e, browSize: 1.25, browColor: 0x74787e, seed: 23 },
  /**
   * P7-169: Tetsu home after the cages (CH5_end and the post game den): the same rat (torn right ear, scar, cloudy left eye)
   * thinner and older. A darker charcoal coat so the frosted face stands out (and so he never reads as Ginko's silver), a
   * grizzled white muzzle and crown, big white brows, and the elder's stoop and slow breathing (`elder`).
   */
  tetsu_elder: { ...BASE, id: 'tetsu_elder', fur: 0x303236, belly: 0x56585c, skin: 0xa87b7c, tail: 0xa08a86, build: 0.92, earSize: 1.12, earDamage: 0.62, earDamageSide: 'right', scar: true, cloudyEye: 'left', scale: 1.1, snout: 1.08, haunch: 0.88, iris: 0x24160e, browSize: 1.7, browColor: 0xece8e0, grizzle: 1, elder: true, seed: 23 },
  /** Ginko, the wakagashira: silver-white, sleek, a long fine snout. */
  ginko: { ...BASE, id: 'ginko', fur: 0x9aa0aa, belly: 0xb4b8be, skin: 0xe0a0a0, tail: 0xcfa3a4, build: 0.86, earSize: 0.88, snout: 1.1, iris: 0x24160e, eyeSize: 0.95, browSize: 0.8, browColor: 0xd6d8dc, bracelet: 0xb3232c, seed: 37 },
  /**
   * P7-216: Ginko as the oyabun (CH5_end and the post game den): the same rat and the same shape (her haori cut fits), the
   * coat a cooler, darker silver with dark ticked guard hairs and cool lock tips (`silver`), so she reads silver, not white,
   * at the ceremony's distance and the bent pin earring stands out against her fur.
   */
  ginko_oyabun: { ...BASE, id: 'ginko_oyabun', fur: 0x6f7988, belly: 0xa9b0ba, skin: 0xe0a0a0, tail: 0xcfa3a4, build: 0.86, earSize: 0.88, snout: 1.1, iris: 0x24160e, eyeSize: 0.95, browSize: 0.8, browColor: 0xd6d8dc, silver: 1, bracelet: 0xb3232c, seed: 37 },
  /** Gonzo, the Dobu-kai boss: huge (P7-147: twice Haru's length), wet matted dark brown, gold tooth, a bull neck and heavy haunches. */
  gonzo: { ...BASE, id: 'gonzo', fur: 0x26180c, belly: 0x3f2b1b, skin: 0xa8766f, tail: 0x856560, earSize: 0.95, earDamage: 0.2, earDamageSide: 'right', goldTooth: true, scale: 2.0, wet: 0.85, neckFollow: 0.6, scar: true, snout: 0.94, neck: 1.3, haunch: 1.0, build: 1.2, iris: 0x24160e, browSize: 1.7, browColor: 0x2e2218, seed: 41 },
  /** Kobu: chubby pup, oversized ears, a short blunt snout. */
  kobu: { ...BASE, id: 'kobu', fur: 0x8a7766, belly: 0xa8978a, skin: 0xe0a3a3, tail: 0xd4a5a0, build: 1.22, earSize: 1.25, scale: 0.62, tailLength: 0.92, snout: 0.78, iris: 0x24160e, eyeSize: 1.32, browSize: 0.9, seed: 53 },
  /**
   * Obaa Miso (P2-141), the clan grandmother and cook (STORY.md cast): round and old, a warm grey coat gone pale at the
   * muzzle, white brows, a short soft snout, heavy and low (build 1.34, wide haunches), flour dust on the crown, snout, chest
   * and forelegs. Her napkin apron and watch crystal spectacles are cosmetics (`VARIANT_OUTFITS` in cosmetics.ts).
   */
  miso: { ...BASE, id: 'miso', fur: 0x6b6661, belly: 0xb3aba0, skin: 0xd9a3a0, tail: 0xc9a6a0, build: 1.34, scale: 0.94, earSize: 1.0, snout: 0.8, neck: 1.12, haunch: 1.14, tailLength: 0.94, iris: 0x24160e, browSize: 1.45, browColor: 0xece6dc, flour: 1, seed: 71 },
  /**
   * Denki (P2-025, STORY.md cast, portrait_denki): the clan's mouse tinkerer. Small (0.6 of a rat), a tan back and crown with
   * a white face, chest and forelegs (the flour blotches give the white patches), big round pink ears, big eyes, a short
   * snout, a long thin tail and singed whiskers. His LED bead on a head strap is his outfit (`VARIANT_OUTFITS`).
   */
  denki: { ...BASE, id: 'denki', fur: 0x9a6a3e, belly: 0xefe8dc, skin: 0xe8a0a0, tail: 0xd8aaa4, build: 0.9, scale: 0.6, earSize: 1.5, snout: 0.86, eyeSize: 1.3, tailLength: 1.02, haunch: 0.94, iris: 0x24160e, browSize: 0.85, browColor: 0xe8e0d0, flour: 1, whiskerSinge: 1, seed: 83 },
  /**
   * Young Tetsu (P4-010, portrait_young_tetsu): Tetsu thirty years ago, the player in the flashbacks (M24, M28, `playAs`).
   * Sleek and dark: a charcoal grey back with a paler grey belly and muzzle, both ears whole, no scar, both eyes clear; long
   * and lean (build 0.88, a long snout, light haunches), a little bigger than Haru. Same rig, moves and numbers as Haru.
   */
  young_tetsu: { ...BASE, id: 'young_tetsu', fur: 0x37383c, belly: 0x6c6a68, skin: 0xb98584, tail: 0xae8d88, build: 0.88, scale: 1.04, earSize: 1.08, earDamage: 0, snout: 1.07, neck: 0.96, haunch: 0.92, tailLength: 1.0, iris: 0x24160e, browSize: 1.05, browColor: 0x5e6066, seed: 29 },
  /** Dobu-kai grunt: brown, a little bigger than Haru but lean and rangy, scarred, a long mean snout. */
  dobu: { ...BASE, id: 'dobu', fur: 0x5a4a35, belly: 0x7e6a52, skin: 0xa9786f, tail: 0x93706a, build: 0.92, earSize: 0.9, earDamage: 0.45, earDamageSide: 'left', scar: true, scale: 1.18, snout: 1.12, haunch: 0.9, iris: 0x24160e, browSize: 1.15, seed: 67 },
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
