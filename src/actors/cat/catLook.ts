import { KITTEN_RIG, LOAF_RIG, MARKET_RIG, SHIRO_RIG, standRig, type CatRigDef } from './catRig';

/**
 * P4-008: the cat looks. `tabby` is the sleeping alley cat (P2-023, the loaf rig, unchanged). `shiro` is the hunter of
 * Chapter 3 (STORY.md cast: pure white, a bobbed tail, one notched ear, a red collar with a small brass bell stuffed
 * silent with paper) and `kit_shiro` is him as a kitten in the flashbacks (a tiny white fluffball, a bell on a red
 * string). Both stand on the standing rig (`standRig`), so they walk, run and leap (`catGait.ts`, `catWalker.ts`).
 * Colours are sRGB hex; the model converts them.
 */
export type CatLook = 'tabby' | 'shiro' | 'kit_shiro' | 'market';

export interface CatLookDef {
  id: CatLook;
  rig: CatRigDef;
  /** The model's scale (cat space is about a 0.5 m adult; the kitten is drawn at 0.42 of it). */
  scale: number;
  /** P4-011: the gaits' stride lengths times this (a kitten's short legs take short quick steps). Default 1. */
  stride?: number;
  coat: number;
  coatWarm: number;
  belly: number;
  muzzle: number;
  nose: number;
  innerEar: number;
  paw: number;
  /** Tabby stripes drawn (only the alley cat). */
  stripes: boolean;
  /** Iris centre and rim colours (linear rgb, as the eye shader mixes them). */
  iris: [[number, number, number], [number, number, number]];
  /** Eye size factor on top of the head scale (a kitten's eyes are bigger still). */
  eye: number;
  /** One ear notched (+1 his left, -1 his right, 0 none). */
  notch: 0 | 1 | -1;
  /** What hangs round the neck. P5-022: `apron_strap`, the market cat's strip of a fishmonger's indigo apron, knotted. */
  collar: 'none' | 'collar_bell' | 'string_bell' | 'apron_strap';
  /** Fur sheen toward the outline (the tabby's 0.9; white fur keeps it low or the rim clips). */
  sheen: number;
  /** Extra fluff: a soft lift of the outline (m) for the kitten's fluffball look. */
  fluff: number;
  /** Mesh cell factor on `CAT_CELL` (the kitten is drawn at 0.42: a coarser grid keeps it under budget and still smooth). */
  cell: number;
  /** How open the eyes are at rest (1 wide; Shiro's are calm and half lidded, the portrait's cold stare). */
  eyeOpen: number;
  /**
   * P4-054: the calm upper lid drawn over the eye (eye sphere height of its edge, 1 or more none; Shiro's heavy lid covers
   * the top of the iris) and its tilt (positive: lower toward the nose, the portraits' stern look). Opening the eyes past
   * `eyeOpen` lifts it.
   */
  lid: number;
  lidTilt: number;
  /** P4-054: pupil shape, 0 a slit, 1 round (the kitten's big round pupils). */
  pupilRound: number;
  /** P4-054: catch light radius on the eye sphere (0 none). */
  glint: number;
  /** P4-054: the tabby stripe colour (sRGB; the alley cat's dark grey when absent). */
  stripe?: number;
  /** P4-054: the skull, cheeks, muzzle and nose of a standing cat (factors on the P4-008 head). */
  head?: CatHeadShape;
  /** P4-054: faint grey ghost tabby marks on a plain head (0 none; Shiro's portrait shows them). */
  ghost?: number;
  /** P4-054: a fluffy pom on the tail's end (radius at head scale 1, m; 0 none): Shiro's bob in the key art. */
  pom?: number;
  /**
   * P4-054 (attempt 2): how far the eye's front stands out of the face (m at eye size 1; `EYE.proud` 0.0034 when absent).
   * The kitten's eyes sit nearly flush, set into the head, so no glossy ball bulges out at the sides.
   */
  eyeProud?: number;
  /**
   * P4-054 (attempt 2): the iris drawn on the eye sphere: where its dark edge band starts and ends (eye sphere radius; the
   * P4-008 0.66 to 0.8 when absent) and how dark the band and the eye past it go (0.75). The kitten's iris fills the eye
   * to a thin dark edge (the portrait), never a thick ring round a small iris.
   */
  irisRim?: [number, number, number];
  /** P4-054 (attempt 2): round pupil radius on the eye sphere at pupil 1 (0.36 when absent; the kitten's big soft pupils). */
  pupilR?: number;
  /** P4-054 (attempt 2): the iris centre shifted toward the nose (eye sphere units), so eyes turned out with the face look ahead. */
  irisIn?: number;
  /** P4-054 (attempt 2): the kitten's painted iris: faint radial fibres, the lid's shade over its top, a second small catch light. */
  irisSoft?: number;
  /** P4-054 (attempt 2): past this radius from the iris centre the eye is drawn as fur (a round opening; absent none). */
  eyeSocket?: number;
  /** P4-054 (attempt 2): the eye's roughness (0.07 when absent); the kitten's soft eye keeps the sky off its edge. */
  eyeRough?: number;
  /** P6-064: the ruff on the front of the neck (0 or absent none): Shiro's and the market cat's full chest fur. */
  bib?: number;
}

/**
 * P4-054: head shape factors on the P4-008 head primitives of a standing cat. `skull` scales the cranium (width, height,
 * depth), `cheek` the cheek width and how far out they sit, `jowl` adds low full jowls beside the muzzle (0 none: a tom's
 * and Shiro's broad lower face), `brow` a ridge over the eyes (0 none), `muzzle` the muzzle, whisker pads and chin, `nose`
 * the nose leather.
 */
export interface CatHeadShape {
  skull: [number, number, number];
  cheek: number;
  jowl: number;
  brow: number;
  muzzle: number;
  nose: number;
  /**
   * P4-054 (attempt 2): fur tufts out of the cheeks and jaw (0 or absent none; 1 the kitten's portrait): pointed fur edges
   * that taper the face below the eyes, so the head is not a plain ball.
   */
  ruff?: number;
}

const BASE_TABBY: Omit<CatLookDef, 'id' | 'rig' | 'scale'> = {
  coat: 0x6c6e73,
  coatWarm: 0x75736f,
  belly: 0xa9a69e,
  muzzle: 0xcdc8be,
  nose: 0xb98382,
  innerEar: 0xa88482,
  paw: 0x8b8b8b,
  stripes: true,
  iris: [
    [0.6, 0.7, 0.13],
    [0.22, 0.42, 0.07],
  ],
  eye: 1,
  notch: 0,
  collar: 'none',
  sheen: 0.9,
  fluff: 0,
  cell: 1,
  eyeOpen: 1,
  lid: 2,
  lidTilt: 0,
  pupilRound: 0,
  glint: 0,
};

export const CAT_LOOKS: Record<CatLook, CatLookDef> = {
  tabby: { id: 'tabby', rig: LOAF_RIG, scale: 1, ...BASE_TABBY },
  // White, never pure: a warm off white coat with cooler shade colours, so lit fur stays under the clip and the shading
  // reads (STYLE_BIBLE: Shiro is white and the brightest shape; the day shot is measured for clipped white).
  shiro: {
    id: 'shiro',
    rig: standRig(SHIRO_RIG),
    scale: 1,
    coat: 0xd9d6cf,
    coatWarm: 0xdedad2,
    belly: 0xd2cfc9,
    muzzle: 0xe0ddd6,
    nose: 0xd59a98,
    innerEar: 0xd49c98,
    paw: 0xd0ccc4,
    stripes: false,
    // Cold pale ice blue (the portrait: near white), a grey blue rim.
    iris: [
      [0.6, 0.75, 0.84],
      [0.26, 0.4, 0.5],
    ],
    eye: 1,
    notch: 1,
    collar: 'collar_bell',
    sheen: 0.35,
    fluff: 0,
    cell: 1,
    eyeOpen: 0.7,
    lid: 0.2,
    lidTilt: 0.4,
    pupilRound: 0,
    glint: 0.09,
    head: { skull: [1.06, 0.86, 0.92], cheek: 1.1, jowl: 0.8, brow: 1, muzzle: 1.1, nose: 1 },
    pom: 0.04,
    ghost: 0.14,
    bib: 1,
  },
  kit_shiro: {
    id: 'kit_shiro',
    rig: standRig(KITTEN_RIG),
    scale: 0.42,
    stride: 0.72,
    coat: 0xdcd8d0,
    coatWarm: 0xe0dbd2,
    belly: 0xd8d3cb,
    muzzle: 0xe2ded7,
    nose: 0xe0a3a2,
    innerEar: 0xdda4a0,
    paw: 0xd6d1c9,
    stripes: false,
    // Soft grey blue kitten eyes (the portrait): pale at the pupil, a deeper grey blue toward a thin dark edge.
    iris: [
      [0.46, 0.55, 0.6],
      [0.2, 0.27, 0.32],
    ],
    eye: 1.14,
    notch: 0,
    collar: 'string_bell',
    sheen: 0.35,
    fluff: 0.006,
    cell: 1.15,
    eyeOpen: 1,
    lid: 0.94,
    lidTilt: 0,
    pupilRound: 1,
    glint: 0.15,
    head: { skull: [1.08, 0.96, 0.97], cheek: 1.02, jowl: 0, brow: 0, muzzle: 0.8, nose: 0.6, ruff: 1.15 },
    pom: 0.022,
    eyeProud: 0.0011,
    irisRim: [0.8, 0.9, 0.85],
    pupilR: 0.38,
    irisIn: 0.16,
    eyeRough: 0.28,
    eyeSocket: 0.97,
    irisSoft: 1,
  },
  // P4-054: the fish market's cat (portrait_market_cat): a heavy orange tabby tom, cream muzzle and chest, amber eyes
  // under a heavy grumpy lid, his right ear torn, a full tail. P5-022: the hired market cat wears the strap of a fishmonger's
  // indigo apron knotted round his neck (the Dobu-kai pay him in fish).
  market: {
    id: 'market',
    rig: standRig(MARKET_RIG),
    scale: 1,
    coat: 0xa9622c,
    coatWarm: 0xb46c33,
    belly: 0xd9c19a,
    muzzle: 0xe2cfaa,
    nose: 0xb87068,
    innerEar: 0xb98680,
    paw: 0xd9c19a,
    stripes: true,
    iris: [
      [0.75, 0.48, 0.06],
      [0.42, 0.2, 0.02],
    ],
    eye: 1,
    notch: -1,
    collar: 'apron_strap',
    sheen: 0.5,
    fluff: 0,
    cell: 1.08,
    eyeOpen: 0.7,
    lid: 0.12,
    lidTilt: 0.42,
    pupilRound: 0,
    glint: 0.08,
    stripe: 0x3a1a0a,
    head: { skull: [1.06, 0.9, 1], cheek: 1.2, jowl: 1.25, brow: 1.2, muzzle: 1.15, nose: 0.9 },
    bib: 1.15,
  },
};

export const catLook = (id: CatLook = 'tabby'): CatLookDef => CAT_LOOKS[id];
