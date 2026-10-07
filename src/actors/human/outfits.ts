import { BODY, type HumanVariant, type HumanVariantId } from './params';
import { type FinishedHuman, HumanParts, type LoftLevel, type PartGroup, type V3, ballGeo, boxGeo, cylGeo, loft, ringLoft } from './parts';
import { addHeldItem } from './items';
import { type BoneName, armChain, bone, flapChain, legChain, neckChain, torsoChain } from './skeleton';

/**
 * Chapter 1 look sheet, in code. Below the knee is where the detail goes (shoes, cuffs, hems); above it the shapes are
 * simple and faceted, with a plain head. Every outfit is built in the canonical rest pose (1.70 m, arms and legs straight
 * down); the model scales it to the variant's height.
 */

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

type Profile = ReadonlyArray<readonly [number, number, number]>;

/** Piecewise linear radius at height y from (y, rx, rz) rows sorted from top to bottom. */
function radiusAt(profile: Profile, y: number): [number, number] {
  const first = profile[0] as readonly [number, number, number];
  if (y >= first[0]) return [first[1], first[2]];
  for (let i = 0; i + 1 < profile.length; i++) {
    const a = profile[i] as readonly [number, number, number];
    const b = profile[i + 1] as readonly [number, number, number];
    if (y <= a[0] && y >= b[0]) {
      const t = (a[0] - y) / (a[0] - b[0] || 1);
      return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    }
  }
  const last = profile[profile.length - 1] as readonly [number, number, number];
  return [last[1], last[2]];
}

const LEG: Profile = [
  [0.97, 0.098, 0.108],
  [0.8, 0.088, 0.098],
  [0.62, 0.075, 0.085],
  [0.48, 0.066, 0.074],
  [0.3, 0.058, 0.062],
  [0.13, 0.06, 0.064],
];
const ARM: Profile = [
  [1.45, 0.053, 0.053],
  [1.36, 0.047, 0.049],
  [1.2, 0.041, 0.043],
  [1.12, 0.039, 0.041],
  [1.0, 0.036, 0.038],
  [0.88, 0.03, 0.033],
];
const TORSO: Profile = [
  [1.46, 0.07, 0.07],
  [1.42, 0.14, 0.09],
  [1.38, 0.178, 0.105],
  [1.28, 0.185, 0.112],
  [1.12, 0.16, 0.102],
  [1.0, 0.15, 0.096],
  [0.93, 0.158, 0.1],
];

/** Heights for a loft from y0 down to y1, with a level every `step` m so joints can blend. */
function levelsDown(y0: number, y1: number, step: number, make: (y: number) => LoftLevel): LoftLevel[] {
  const out: LoftLevel[] = [];
  const n = Math.max(1, Math.round((y0 - y1) / step));
  for (let i = 0; i <= n; i++) out.push(make(lerp(y0, y1, i / n)));
  return out;
}

export interface BodyOpts {
  trouser: number;
  /** Where the trouser leg ends (m above the floor). */
  hemY: number;
  /** Leg radius multiplier (0.8 tights, 1.15 baggy rain trousers) and extra flare at the hem. */
  legScale?: number;
  flare?: number;
  trouserGroup?: PartGroup;
  shirt: number;
  /** Sleeve ends at this height (0.88 is a full sleeve). */
  sleeveEnd: number;
  sleeve?: number;
  skin: number;
  /** Colour between the trouser hem and the shoe. */
  sock?: number;
  torsoScale?: number;
}

/** Legs, hips, torso, neck, head, arms and hands. Returns nothing; outfits add everything else. */
function body(P: HumanParts, o: BodyOpts): void {
  const ls = o.legScale ?? 1;
  const flare = o.flare ?? 1;
  const ts = o.torsoScale ?? 1;
  const tg = o.trouserGroup ?? 'matte';
  // Pelvis under the shirt and belt.
  P.add(tg, o.trouser, loft([{ y: 1.0, rx: 0.152 * ts, rz: 0.098 }, { y: 0.93, rx: 0.172 * ts, rz: 0.108 }, { y: 0.84, rx: 0.16, rz: 0.104 }], { n: 8, capTop: true }), bone('pelvis'));
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    P.add(
      tg,
      o.trouser,
      loft(
        levelsDown(0.97, o.hemY, 0.07, (y) => {
          const [rx, rz] = radiusAt(LEG, y);
          const fl = 1 + (flare - 1) * smooth((0.45 - y) / 0.35);
          return { y, rx: rx * ls * fl, rz: rz * ls * fl, cx };
        }),
        { n: 8, capBottom: true },
      ),
      legChain(side),
    );
    // Ankle between the hem and the shoe.
    P.add('matte', o.sock ?? o.skin, loft([{ y: o.hemY + 0.01, rx: 0.045, rz: 0.048, cx }, { y: 0.1, rx: 0.045, rz: 0.05, cx }], { n: 8 }), legChain(side));
    // Arm: sleeve, then skin.
    const ax = s * BODY.shoulderX;
    const sleeve = o.sleeve ?? o.shirt;
    const armLevels = (y0: number, y1: number): LoftLevel[] => levelsDown(y0, y1, 0.07, (y) => {
      const [rx, rz] = radiusAt(ARM, y);
      return { y, rx, rz, cx: ax };
    });
    P.add('matte', sleeve, loft(armLevels(1.45, Math.max(o.sleeveEnd, 0.88)), { n: 8, capTop: true, capBottom: o.sleeveEnd > 0.88 }), armChain(side));
    if (o.sleeveEnd > 0.88) P.add('matte', o.skin, loft(armLevels(o.sleeveEnd + 0.01, 0.88), { n: 8, capBottom: true }), armChain(side));
    // Hand: a mitten block with a thumb.
    P.add('matte', o.skin, boxGeo([0.052, 0.085, 0.034], [ax, 0.82, 0.004]), bone(side === 'L' ? 'handL' : 'handR'));
    P.add('matte', o.skin, boxGeo([0.014, 0.04, 0.02], [ax - s * 0.03, 0.83, 0.022]), bone(side === 'L' ? 'handL' : 'handR'));
  }
  // Torso (shirt), neck and head.
  P.add(
    'matte',
    o.shirt,
    loft(
      TORSO.map(([y, rx, rz]) => ({ y, rx: rx * (y > 1.2 ? ts : 1), rz })),
      { n: 8, capTop: true },
    ),
    torsoChain,
  );
  P.add('matte', o.skin, cylGeo(0.045, 0.05, 0.1, [0, 1.48, 0.0], [0, 0, 0], 8), neckChain);
  P.add('matte', o.skin, ballGeo([0.082, 0.103, 0.098], [0, 1.575, 0.008], 1), bone('head'));
  for (const s of [1, -1]) P.add('matte', o.skin, boxGeo([0.014, 0.042, 0.03], [s * 0.084, 1.572, 0.0]), bone('head'));
}

// ---------------------------------------------------------------------------------------------------------------------
// Shoes

interface ShoeSpec {
  len: number;
  halfW: number;
  sole: number;
  collar: number;
  upper: number;
  soleColor: number;
  group: PartGroup;
  soleGroup?: PartGroup;
  /** Heel and toe top profile multipliers (see STATIONS). */
  toe?: number;
}

/** Shoe stations along the length: position 0..1, half width factor, top height factor. */
const STATIONS: ReadonlyArray<readonly [number, number, number]> = [
  [0.0, 0.5, 0.55],
  [0.06, 0.78, 0.92],
  [0.22, 0.78, 1.0],
  [0.4, 0.74, 0.78],
  [0.58, 0.88, 0.58],
  [0.74, 1.0, 0.46],
  [0.9, 0.86, 0.36],
  [1.0, 0.5, 0.2],
];
const SHOE_BACK = -0.07;

/** Shoe station height at length position `t` (for items on top of the shoe). */
function shoeTop(sp: ShoeSpec, t: number): number {
  let i = 0;
  while (i + 2 < STATIONS.length && (STATIONS[i + 1] as readonly number[])[0] !== undefined && t > ((STATIONS[i + 1] as readonly number[])[0] as number)) i++;
  const a = STATIONS[i] as readonly [number, number, number];
  const b = STATIONS[i + 1] as readonly [number, number, number];
  const k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  return sp.sole + lerp(a[2], b[2], k) * sp.collar * (sp.toe ?? 1);
}

const shoeZ = (sp: ShoeSpec, t: number): number => SHOE_BACK + t * sp.len;

function shoe(P: HumanParts, side: 'L' | 'R', sp: ShoeSpec): void {
  const s = side === 'L' ? 1 : -1;
  const at: V3 = [s * BODY.hipHalf, 0, 0];
  const b = bone(side === 'L' ? 'footL' : 'footR');
  const soleSt = STATIONS.map(([t, w]) => {
    const hw = w * sp.halfW + 0.004;
    return { z: shoeZ(sp, t), ring: [[-hw, 0], [hw, 0], [hw, sp.sole], [-hw, sp.sole]] as Array<[number, number]> };
  });
  P.add(sp.soleGroup ?? 'matte', sp.soleColor, ringLoft(soleSt, at), b, 'shoe');
  const upSt = STATIONS.map(([t, w, h]) => {
    const hw = w * sp.halfW;
    const H = h * sp.collar * (sp.toe && t > 0.6 ? sp.toe : 1);
    const y0 = sp.sole;
    return {
      z: shoeZ(sp, t),
      ring: [[-hw, y0], [-hw, y0 + 0.55 * H], [-0.6 * hw, y0 + H], [0.6 * hw, y0 + H], [hw, y0 + 0.55 * H], [hw, y0]] as Array<[number, number]>,
    };
  });
  P.add(sp.group, sp.upper, ringLoft(upSt, at), b, 'shoe');
}

// ---------------------------------------------------------------------------------------------------------------------
// Heads

const HEAD_C: V3 = [0, 1.575, 0.008];

function hair(P: HumanParts, color: number, scale = 1): void {
  P.add('matte', color, ballGeo([0.088, 0.075 * scale, 0.106], [0, 1.625, -0.012], 1), bone('head'));
}

function band(P: HumanParts, color: number, y: number, h: number, grow = 0.006, group: PartGroup = 'matte'): void {
  const [rx, rz] = [0.082 + grow, 0.098 + grow];
  P.add(group, color, loft([{ y: y + h / 2, rx, rz, cz: 0.008 }, { y: y - h / 2, rx, rz, cz: 0.008 }], { n: 10 }), bone('head'));
}

// ---------------------------------------------------------------------------------------------------------------------
// Variants

function nightCook(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x1b1c20, hemY: 0.2, shirt: 0xbdbdb6, sleeveEnd: 1.17, skin: 0xd2a07e, sock: 0xdcdcd4 });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    // Trousers rolled once: a fat, lighter cuff with a turned up lining edge.
    P.add('matte', 0x2d2f35, loft([{ y: 0.25, rx: 0.074, rz: 0.078, cx }, { y: 0.17, rx: 0.074, rz: 0.078, cx }], { n: 8, capTop: true }), legChain(side));
    P.add('matte', 0x4a4d55, loft([{ y: 0.255, rx: 0.07, rz: 0.074, cx }, { y: 0.24, rx: 0.076, rz: 0.08, cx }], { n: 8 }), legChain(side));
    const sp: ShoeSpec = { len: 0.285, halfW: 0.05, sole: 0.034, collar: 0.04, upper: 0xd9d9d1, soleColor: 0xb8b8b0, group: 'matte', toe: 1.5 };
    shoe(P, side, sp);
    // Toe vent: three dark slots on the toe, and a heel strap.
    for (const dx of [-0.02, 0, 0.02]) P.add('matte', 0x2c3036, boxGeo([0.011, 0.004, 0.022], [cx + dx, shoeTop(sp, 0.8) + 0.001, shoeZ(sp, 0.8)]), bone(side === 'L' ? 'footL' : 'footR'));
    P.add('matte', 0xd2d2ca, boxGeo([0.105, 0.022, 0.008], [cx, 0.06, -0.066]), bone(side === 'L' ? 'footL' : 'footR'));
  }
  // Apron: white, from the chest to mid shin, in two halves that swing with the legs.
  const apron = (arc: [number, number], boneName: 'coatFL' | 'coatFR'): void => {
    const lv = [
      { y: 1.3, rx: 0.17, rz: 0.12 },
      { y: 1.1, rx: 0.176, rz: 0.125 },
      { y: 0.9, rx: 0.19, rz: 0.14 },
      { y: 0.62, rx: 0.2, rz: 0.125 },
      { y: 0.45, rx: 0.205, rz: 0.115 },
      { y: 0.29, rx: 0.21, rz: 0.11 },
    ];
    P.add('matte', 0xcfcdc4, loft(lv, { n: 3, arc }), flapChain(boneName, true));
  };
  apron([0, 0.8], 'coatFL');
  apron([-0.8, 0.8], 'coatFR');
  // Neck loop and waist tie, a towel tucked in at the left hip.
  P.add('matte', 0xcfcdc4, boxGeo([0.01, 0.2, 0.01], [0.07, 1.4, 0.07], [0.5, 0, 0.1]), bone('chest'));
  P.add('matte', 0xcfcdc4, boxGeo([0.01, 0.2, 0.01], [-0.07, 1.4, 0.07], [0.5, 0, -0.1]), bone('chest'));
  P.add('matte', 0xcfcdc4, boxGeo([0.3, 0.02, 0.012], [0, 0.99, 0.13]), bone('pelvis'));
  P.add('matte', 0xc4bda9, boxGeo([0.1, 0.3, 0.035], [0.17, 0.82, 0.11], [0.05, 0, 0.06]), bone('coatFL'));
  P.add('matte', 0x4d6f9a, boxGeo([0.1, 0.01, 0.036], [0.17, 0.7, 0.112], [0.05, 0, 0.06]), bone('coatFL'));
  hair(P, 0x15151a, 1);
  band(P, 0x24304f, 1.612, 0.036);
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function officer(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x1e2a55, hemY: 0.125, shirt: 0x8fa3c4, sleeveEnd: 1.17, skin: 0xcc9674 });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.275, halfW: 0.047, sole: 0.02, collar: 0.07, upper: 0x0c0c10, soleColor: 0x1c1b1d, group: 'gloss' };
    shoe(P, side, sp);
    // Polished toe cap: a lighter reflection streak on the toe and the heel counter (the street lamps do the rest).
    const fbo = bone(side === 'L' ? 'footL' : 'footR');
    P.add('gloss', 0x5f6272, boxGeo([0.034, 0.004, 0.05], [cx, shoeTop(sp, 0.86) + 0.001, shoeZ(sp, 0.86)], [-0.28, 0, 0]), fbo);
    P.add('gloss', 0x4a4c5a, boxGeo([0.05, 0.02, 0.004], [cx, 0.04, shoeZ(sp, 0.0) - 0.002]), fbo);
    // Thin light stripe down the outside seam, and a trouser break over the shoe.
    const stripe: LoftLevel[] = levelsDown(0.97, 0.14, 0.07, (y) => {
      const [rx, rz] = radiusAt(LEG, y);
      return { y, rx: rx + 0.003, rz: rz + 0.003, cx };
    });
    P.add('matte', 0xc3cce2, loft(stripe, { n: 1, arc: [s * (Math.PI / 2 - 0.07), 0.14 * s] }), legChain(side));
    for (let i = 0; i < 3; i++) P.add('matte', 0xa2a3aa, boxGeo([0.052, 0.004, 0.006], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.002, shoeZ(sp, 0.32 + i * 0.07)]), bone(side === 'L' ? 'footL' : 'footR'));
  }
  // Belt, holster and baton, tie, epaulettes.
  P.add('matte', 0x131316, loft([{ y: 1.02, rx: 0.157, rz: 0.1 }, { y: 0.97, rx: 0.16, rz: 0.103 }], { n: 8 }), bone('pelvis'));
  P.add('gloss', 0xb5b7bd, boxGeo([0.035, 0.03, 0.01], [0, 0.995, 0.103]), bone('pelvis'));
  P.add('matte', 0x1b1b1f, boxGeo([0.05, 0.16, 0.08], [-0.17, 0.9, 0.0]), bone('pelvis'));
  P.add('matte', 0x1b1b1f, cylGeo(0.016, 0.016, 0.32, [0.175, 0.86, -0.02], [0.1, 0, 0.05], 6), bone('pelvis'));
  P.add('matte', 0x161c3a, boxGeo([0.045, 0.22, 0.012], [0, 1.2, 0.116]), bone('chest'));
  for (const s of [1, -1]) P.add('matte', 0x1c2548, boxGeo([0.075, 0.012, 0.1], [s * 0.15, 1.46, 0.0]), bone('chest'));
  // Cap.
  hair(P, 0x2a2018, 0.55);
  P.add('matte', 0x1c2548, loft([{ y: 1.7, rx: 0.07, rz: 0.08, cz: 0.0 }, { y: 1.682, rx: 0.095, rz: 0.108, cz: 0.0 }, { y: 1.628, rx: 0.098, rz: 0.112, cz: 0.0 }], { n: 10, capTop: true }), bone('head'));
  band(P, 0xc9ced8, 1.64, 0.014, 0.012);
  P.add('gloss', 0x101426, boxGeo([0.15, 0.008, 0.06], [0, 1.633, 0.124], [0.1, 0, 0]), bone('head'));
  void v;
}

function mori(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x2c2a2c, hemY: 0.125, shirt: 0x6b645d, sleeveEnd: 0.88, skin: 0xc2906f, sleeve: 0x6b645d });
  for (const side of ['L', 'R'] as const) {
    const sp: ShoeSpec = { len: 0.27, halfW: 0.046, sole: 0.02, collar: 0.072, upper: 0x5c3a22, soleColor: 0x2b1d14, group: 'gloss', soleGroup: 'matte' };
    shoe(P, side, sp);
    const cx = side === 'L' ? BODY.hipHalf : -BODY.hipHalf;
    P.add('gloss', 0xa0683d, boxGeo([0.034, 0.004, 0.05], [cx, shoeTop(sp, 0.86) + 0.001, shoeZ(sp, 0.86)], [-0.28, 0, 0]), bone(side === 'L' ? 'footL' : 'footR'));
    for (let i = 0; i < 3; i++) P.add('matte', 0x1d140d, boxGeo([0.05, 0.004, 0.006], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.002, shoeZ(sp, 0.32 + i * 0.07)]), bone(side === 'L' ? 'footL' : 'footR'));
  }
  // Long grey brown coat: a body to the hip and four panels to mid calf that sway.
  const coat = 0x76695a;
  const coatDark = 0x5f554a;
  const panel = (arc: [number, number], bn: BoneName, c: number): void => {
    const lv = [
      { y: 0.97, rx: 0.17, rz: 0.113 },
      { y: 0.85, rx: 0.19, rz: 0.13 },
      { y: 0.7, rx: 0.215, rz: 0.15 },
      { y: 0.52, rx: 0.235, rz: 0.165 },
      { y: 0.4, rx: 0.245, rz: 0.17 },
      { y: 0.3, rx: 0.25, rz: 0.175 },
    ];
    P.add('matte', c, loft(lv, { n: 3, arc }), flapChain(bn));
  };
  panel([0.0, 1.45], 'coatFL', coat);
  panel([-1.45, 1.45], 'coatFR', coat);
  panel([Math.PI / 2 + 0.12, 1.35], 'coatBL', coatDark);
  panel([-Math.PI + 0.12, 1.35], 'coatBR', coatDark);
  // Hem band and lapels, collar turned up, buttons.
  for (const [arc, bn] of [[[0.0, 1.45], 'coatFL'], [[-1.45, 1.45], 'coatFR'], [[Math.PI / 2 + 0.12, 1.35], 'coatBL'], [[-Math.PI + 0.12, 1.35], 'coatBR']] as const) {
    P.add('matte', 0x4e453b, loft([{ y: 0.34, rx: 0.2475, rz: 0.1725 }, { y: 0.3, rx: 0.25, rz: 0.175 }], { n: 3, arc: [arc[0], arc[1]] }), flapChain(bn));
  }
  P.add('matte', 0x5a5046, boxGeo([0.05, 0.38, 0.012], [0.07, 1.17, 0.108], [0, 0, 0.12]), bone('chest'));
  P.add('matte', 0x5a5046, boxGeo([0.05, 0.38, 0.012], [-0.07, 1.17, 0.108], [0, 0, -0.12]), bone('chest'));
  P.add('matte', 0x5a5046, boxGeo([0.2, 0.06, 0.13], [0, 1.46, -0.005]), bone('chest'));
  for (let i = 0; i < 3; i++) P.add('gloss', 0x2a2420, cylGeo(0.01, 0.01, 0.006, [0.02, 1.2 - i * 0.12, 0.113], [Math.PI / 2, 0, 0], 6), bone(i === 0 ? 'chest' : 'spine'));
  // Fedora.
  hair(P, 0x8b8985, 0.5);
  P.add('matte', 0x3b3a38, loft([{ y: 1.7, rx: 0.07, rz: 0.08 }, { y: 1.69, rx: 0.096, rz: 0.108 }, { y: 1.63, rx: 0.098, rz: 0.112 }], { n: 10, capTop: true }), bone('head'));
  P.add('matte', 0x3b3a38, loft([{ y: 1.644, rx: 0.1, rz: 0.115 }, { y: 1.628, rx: 0.17, rz: 0.19 }, { y: 1.62, rx: 0.17, rz: 0.19 }], { n: 12, capBottom: true }), bone('head'));
  band(P, 0x1c1c1e, 1.652, 0.02, 0.016);
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function sweeper(P: HumanParts, v: HumanVariant): void {
  const yellow = 0xd9b535;
  body(P, { trouser: yellow, hemY: 0.34, legScale: 1.12, flare: 1.18, shirt: yellow, sleeveEnd: 0.88, sleeve: yellow, skin: 0xb98562, torsoScale: 1.08 });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    shoe(P, side, { len: 0.285, halfW: 0.05, sole: 0.032, collar: 0.08, upper: 0x2f7d3f, soleColor: 0x141414, group: 'gloss', soleGroup: 'matte' });
    // Boot shaft up to just under the trouser hem (it pokes out a little), with a rim.
    P.add('gloss', 0x2f7d3f, loft([{ y: 0.37, rx: 0.074, rz: 0.078, cx }, { y: 0.28, rx: 0.066, rz: 0.07, cx }, { y: 0.14, rx: 0.058, rz: 0.064, cx }, { y: 0.1, rx: 0.052, rz: 0.06, cx }], { n: 8, capTop: true }), legChain(side));
    P.add('gloss', 0x25652f, loft([{ y: 0.372, rx: 0.077, rz: 0.081, cx }, { y: 0.35, rx: 0.077, rz: 0.081, cx }], { n: 8 }), legChain(side));
  }
  // Rain jacket: collar, a front flap, rubber apron straps.
  P.add('matte', 0xc4a22b, boxGeo([0.2, 0.05, 0.14], [0, 1.45, -0.005]), bone('chest'));
  P.add('matte', 0xc4a22b, boxGeo([0.014, 0.4, 0.01], [0, 1.18, 0.112]), bone('chest'));
  P.add('matte', 0x6b6e72, boxGeo([0.16, 0.012, 0.012], [0, 0.99, 0.108]), bone('pelvis'));
  // Wide brim rain hat.
  hair(P, 0x3a3128, 0.45);
  P.add('matte', 0x2d6a3a, loft([{ y: 1.7, rx: 0.075, rz: 0.085 }, { y: 1.69, rx: 0.1, rz: 0.114 }, { y: 1.636, rx: 0.102, rz: 0.116 }], { n: 10, capTop: true }), bone('head'));
  P.add('matte', 0x2d6a3a, loft([{ y: 1.652, rx: 0.103, rz: 0.117 }, { y: 1.625, rx: 0.2, rz: 0.22 }, { y: 1.614, rx: 0.2, rz: 0.22 }], { n: 12, capBottom: true }), bone('head'));
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function shopkeeper(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x252b3d, hemY: 0.17, legScale: 1.02, shirt: 0x6c7b72, sleeveEnd: 1.14, skin: 0xd0a07e, sock: 0xe6e2d4 });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.275, halfW: 0.046, sole: 0.034, collar: 0.05, upper: 0xe6e2d4, soleColor: 0xa87a46, group: 'matte' };
    shoe(P, side, sp);
    // Wooden sandal: a darker edge, a thong strap across the instep and a toe post.
    P.add('matte', 0x6a4a28, ringLoft(
      [{ z: shoeZ(sp, 0.0), ring: [[-0.026, 0], [0.026, 0], [0.026, 0.006], [-0.026, 0.006]] }, { z: shoeZ(sp, 1.0), ring: [[-0.024, 0], [0.024, 0], [0.024, 0.006], [-0.024, 0.006]] }],
      [cx, -0.0, 0],
    ), bone(side === 'L' ? 'footL' : 'footR'));
    const top = shoeTop(sp, 0.5);
    P.add('matte', 0x4a2a22, boxGeo([0.1, 0.008, 0.022], [cx, top + 0.002, shoeZ(sp, 0.5)], [0.15, 0, 0]), bone(side === 'L' ? 'footL' : 'footR'));
    P.add('matte', 0x4a2a22, boxGeo([0.012, 0.03, 0.012], [cx, 0.042, shoeZ(sp, 0.9)], [0.3, 0, 0]), bone(side === 'L' ? 'footL' : 'footR'));
  }
  // Short apron over the trousers and a folded cloth at the waist.
  P.add('matte', 0x2d3b5a, loft([{ y: 1.0, rx: 0.17, rz: 0.115 }, { y: 0.8, rx: 0.19, rz: 0.13 }, { y: 0.56, rx: 0.2, rz: 0.125 }], { n: 3, arc: [-0.75, 1.5] }), flapChain('coatFR'));
  P.add('matte', 0x2d3b5a, boxGeo([0.3, 0.03, 0.014], [0, 0.99, 0.12]), bone('pelvis'));
  hair(P, 0x8a8a88, 1);
  band(P, 0xe9e6dc, 1.628, 0.034, 0.008);
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function jogger(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x15161a, hemY: 0.13, legScale: 0.82, shirt: 0xe06a2d, sleeveEnd: 1.3, skin: 0xa8774f, torsoScale: 0.95, sock: 0x15161a });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.28, halfW: 0.047, sole: 0.034, collar: 0.075, upper: 0xdedcd6, soleColor: 0xcdc7b6, group: 'matte' };
    shoe(P, side, sp);
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Dark outsole line, white laces, reflective side strips and heel tab (the third draw group).
    P.add('matte', 0x30343a, ringLoft([{ z: shoeZ(sp, 0.0), ring: [[-0.026, 0], [0.026, 0], [0.026, 0.007], [-0.026, 0.007]] }, { z: shoeZ(sp, 1.0), ring: [[-0.024, 0], [0.024, 0], [0.024, 0.007], [-0.024, 0.007]] }], [cx, 0, 0]), fb);
    for (let i = 0; i < 4; i++) P.add('matte', 0xdad9d4, boxGeo([0.05, 0.004, 0.007], [cx, shoeTop(sp, 0.36 + i * 0.06) + 0.002, shoeZ(sp, 0.36 + i * 0.06)]), fb);
    P.add('fx', 0xd8dfe8, boxGeo([0.005, 0.022, 0.1], [cx + s * 0.046, 0.062, 0.02], [0, 0, 0]), fb);
    P.add('fx', 0xd8dfe8, boxGeo([0.054, 0.03, 0.006], [cx, 0.058, -0.069]), fb);
    // Reflective stripe down the outside of each calf.
    const stripe: LoftLevel[] = levelsDown(0.5, 0.2, 0.06, (y) => {
      const [rx, rz] = radiusAt(LEG, y);
      return { y, rx: (rx + 0.003) * 0.82, rz: (rz + 0.003) * 0.82, cx };
    });
    P.add('fx', 0xd8dfe8, loft(stripe, { n: 1, arc: [s * (Math.PI / 2 - 0.1), 0.2 * s] }), legChain(side));
  }
  // Reflective bands on the top and a headband, small hip pouch, earbuds.
  P.add('fx', 0xd8dfe8, loft([{ y: 1.2, rx: 0.176, rz: 0.108 }, { y: 1.17, rx: 0.176, rz: 0.108 }], { n: 8 }), torsoChain);
  P.add('matte', 0x22252b, boxGeo([0.14, 0.08, 0.05], [0, 0.95, -0.1]), bone('pelvis'));
  hair(P, 0x14110f, 1);
  band(P, 0xd8dfe8, 1.628, 0.022, 0.007, 'fx');
  for (const s of [1, -1]) P.add('matte', 0xf0f0f0, boxGeo([0.014, 0.018, 0.018], [s * 0.092, 1.565, 0.01]), bone('head'));
  void v;
}

const OUTFITS: Record<HumanVariantId, (P: HumanParts, v: HumanVariant) => void> = {
  night_cook: nightCook,
  officer,
  mori,
  sweeper,
  shopkeeper,
  jogger,
};

/** Builds the skinned arrays of one variant (canonical rest pose, unscaled). */
export function buildHumanArrays(v: HumanVariant): FinishedHuman {
  const P = new HumanParts();
  OUTFITS[v.id](P, v);
  void HEAD_C;
  return P.finish();
}
