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
   * P6-065: the almond opening on the eye lens (`cat_eye_v6`), in the lens's own unit coordinates: half width (x), top and
   * bottom heights (y), the outer corner's tilt up (deg) and how round the ends are (the `pow` of the lid curves: 1 pointed,
   * 0.5 round). Wider than `eyeOpen` lifts the top lid.
   */
  almond: { w: number; top: number; bot: number; tilt: number; pow: number };
  /** P6-065: the slit pupil's width factor (1 as P4-054; Shiro's calm slit is thin). */
  slit?: number;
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
  /**
   * P4-054 (attempt 2): how far the eye's front stands out of the face (m at eye size 1; `EYE.proud` when absent).
   * The kitten's eyes sit nearly flush, set into the head, so no glossy ball bulges out at the sides.
   */
  eyeProud?: number;
  /**
   * P6-065: the iris's limbal ring: where its dark edge band starts and ends (physical radius in the lens) and how dark it
   * goes. Default (0.62, 0.98, 0.55).
   */
  irisRim?: [number, number, number];
  /** P4-054 (attempt 2): round pupil radius on the eye sphere at pupil 1 (0.36 when absent; the kitten's big soft pupils). */
  pupilR?: number;
  /** P4-054 (attempt 2): the iris centre shifted toward the nose (eye sphere units), so eyes turned out with the face look ahead. */
  irisIn?: number;
  /** P4-054 (attempt 2): a second small catch light (the kitten's portrait); the fibres and lid shade are in every iris since P6-065. */
  irisSoft?: number;
  /** P4-054 (attempt 2): the eye's roughness (0.07 when absent); the kitten's soft eye keeps the sky off its edge. */
  eyeRough?: number;
  /** P6-064: the ruff on the front of the neck (0 or absent none): Shiro's and the market cat's full chest fur. */
  bib?: number;
  /**
   * P6-077: the coat of real fur locks (`catFur.ts`): factors on the zones' lock length and width. Absent on the loaf tabby.
   * P7-166: `crown` scales the fur on the top of the head and the cheeks (1 when absent): the kitten's fluffy head.
   */
  fur?: { len: number; width: number; crown?: number };
  /** P6-077: the dark liner's width round the eye opening, a factor (1 when absent). */
  liner?: number;
}

/**
 * P4-054: head shape factors on the P4-008 head primitives of a standing cat. `skull` scales the cranium (width, height,
 * depth), `cheek` the cheek bones' width, `brow` a ridge over the eyes (0 none), `muzzle` the muzzle, whisker pads and chin,
 * `nose` the nose leather. P6-077: no jowls or fur made of bulges: the width low on the face is the coat's locks.
 */
export interface CatHeadShape {
  skull: [number, number, number];
  cheek: number;
  brow: number;
  muzzle: number;
  nose: number;
  /** P6-065: a heavy ridge over each eye (scale, replaces the single brow), the nose bridge, the eye socket dent (scales, 0 or absent none). */
  browPair?: number;
  bridge?: number;
  socket?: number;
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
  almond: { w: 0.95, top: 0.74, bot: 0.6, tilt: 12, pow: 0.8 },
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
    // Cold pale ice blue (the portrait), a grey blue rim: blue enough that it never reads as a white eye.
    iris: [
      [0.26, 0.44, 0.66],
      [0.13, 0.26, 0.42],
    ],
    eye: 1.02,
    notch: 1,
    collar: 'collar_bell',
    sheen: 0.35,
    fluff: 0,
    cell: 1.4,
    eyeOpen: 0.7,
    almond: { w: 0.97, top: 0.5, bot: 0.82, tilt: 12, pow: 0.6 },
    liner: 1.4,
    slit: 0.38,
    eyeProud: -0.0001,
    pupilRound: 0,
    glint: 0.09,
    head: { skull: [1.06, 0.9, 0.96], cheek: 1.08, brow: 1, muzzle: 0.94, nose: 0.92, browPair: 0.6, bridge: 1, socket: 0.55 },
    ghost: 0.03,
    bib: 1,
    fur: { len: 1, width: 1 },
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
    // Grey green kitten eyes (the portrait): a full iris, deep enough that it never reads as a pale ring round the pupil.
    iris: [
      [0.34, 0.42, 0.43],
      [0.13, 0.2, 0.21],
    ],
    eye: 1.0,
    notch: 0,
    collar: 'string_bell',
    sheen: 0.35,
    fluff: 0.003,
    cell: 1.34,
    eyeOpen: 1,
    almond: { w: 0.96, top: 0.86, bot: 0.84, tilt: 8, pow: 0.62 },
    pupilRound: 1,
    eyeProud: 0.0004,
    glint: 0.16,
    head: { skull: [1.06, 0.96, 0.97], cheek: 1.04, brow: 0, muzzle: 0.86, nose: 0.62, bridge: 0.7, socket: 0.85 },
    irisRim: [0.58, 0.97, 0.72],
    pupilR: 0.46,
    irisIn: 0.12,
    eyeRough: 0.28,
    liner: 1.6,
    fur: { len: 0.82, width: 0.9, crown: 1.45 },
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
    eye: 1.06,
    notch: -1,
    collar: 'apron_strap',
    sheen: 0.5,
    fluff: 0,
    cell: 1.22,
    eyeOpen: 0.7,
    almond: { w: 0.97, top: 0.74, bot: 0.77, tilt: 15, pow: 0.75 },
    slit: 0.8,
    eyeProud: -0.0004,
    pupilRound: 0,
    glint: 0.08,
    stripe: 0x3a1a0a,
    head: { skull: [1.04, 0.9, 1], cheek: 1.14, brow: 1.2, muzzle: 1, nose: 0.9, browPair: 0.85, bridge: 1, socket: 1 },
    bib: 1.15,
    fur: { len: 0.8, width: 1 },
  },
};

export const catLook = (id: CatLook = 'tabby'): CatLookDef => CAT_LOOKS[id];
