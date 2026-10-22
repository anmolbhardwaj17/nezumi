import { KITTEN_RIG, LOAF_RIG, SHIRO_RIG, standRig, type CatRigDef } from './catRig';

/**
 * P4-008: the cat looks. `tabby` is the sleeping alley cat (P2-023, the loaf rig, unchanged). `shiro` is the hunter of
 * Chapter 3 (STORY.md cast: pure white, a bobbed tail, one notched ear, a red collar with a small brass bell stuffed
 * silent with paper) and `kit_shiro` is him as a kitten in the flashbacks (a tiny white fluffball, a bell on a red
 * string). Both stand on the standing rig (`standRig`), so they walk, run and leap (`catGait.ts`, `catWalker.ts`).
 * Colours are sRGB hex; the model converts them.
 */
export type CatLook = 'tabby' | 'shiro' | 'kit_shiro';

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
  /** What hangs round the neck. */
  collar: 'none' | 'collar_bell' | 'string_bell';
  /** Fur sheen toward the outline (the tabby's 0.9; white fur keeps it low or the rim clips). */
  sheen: number;
  /** Extra fluff: a soft lift of the outline (m) for the kitten's fluffball look. */
  fluff: number;
  /** Mesh cell factor on `CAT_CELL` (the kitten is drawn at 0.42: a coarser grid keeps it under budget and still smooth). */
  cell: number;
  /** How open the eyes are at rest (1 wide; Shiro's are calm and half lidded, the portrait's cold stare). */
  eyeOpen: number;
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
    // Cold pale ice blue (the portrait), a grey blue rim.
    iris: [
      [0.456, 0.644, 0.716],
      [0.159, 0.292, 0.366],
    ],
    eye: 1,
    notch: 1,
    collar: 'collar_bell',
    sheen: 0.35,
    fluff: 0,
    cell: 1,
    eyeOpen: 0.7,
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
    // Grey green kitten eyes (the portrait).
    iris: [
      [0.392, 0.509, 0.445],
      [0.122, 0.209, 0.188],
    ],
    eye: 1.18,
    notch: 0,
    collar: 'string_bell',
    sheen: 0.35,
    fluff: 0.006,
    cell: 1.3,
    eyeOpen: 1,
  },
};

export const catLook = (id: CatLook = 'tabby'): CatLookDef => CAT_LOOKS[id];
