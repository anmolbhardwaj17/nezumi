import { BODY, type HumanVariant, type HumanVariantId } from './params';
import { type FinishedHuman, HumanParts, type LoftLevel, type PartGroup, type V3, ballGeo, boxGeo, cylGeo, domeRing, lathe, loft, pchip, ringLoft, roundRectRing } from './parts';
import { addHeldItem } from './items';
import { armChain, bone, flapChain, legChain, neckChain, torsoChain } from './skeleton';

/**
 * Chapter 1 look sheet, in code. Smooth rounded forms everywhere (P2-036): lofts through ellipses with smooth normals,
 * lathed and rounded parts, ellipsoid joints. Shoes, hems and the held item stay the most detailed parts and the readable
 * identity. Every outfit is built in the canonical rest pose (1.70 m, arms and legs straight down); the model scales it
 * to the variant's height.
 */

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

type Profile = ReadonlyArray<readonly [number, number, number]>;

/** Smooth (y, rx, rz) profile: a function from height to the two radii. */
function profile(table: Profile): (y: number) => [number, number] {
  const rows = [...table].sort((a, b) => a[0] - b[0]);
  const ys = rows.map((r) => r[0]);
  const fx = pchip(ys, rows.map((r) => r[1]));
  const fz = pchip(ys, rows.map((r) => r[2]));
  return (y) => [fx(y), fz(y)];
}

const LEG = profile([
  [0.97, 0.098, 0.108],
  [0.8, 0.088, 0.098],
  [0.62, 0.076, 0.086],
  [0.5, 0.067, 0.075],
  [0.44, 0.063, 0.07],
  [0.37, 0.064, 0.069],
  [0.3, 0.058, 0.062],
  [0.13, 0.06, 0.064],
]);
const ARM = profile([
  [1.45, 0.053, 0.053],
  [1.36, 0.048, 0.05],
  [1.2, 0.042, 0.044],
  [1.12, 0.04, 0.042],
  [1.0, 0.036, 0.038],
  [0.88, 0.029, 0.032],
]);
const TORSO = profile([
  [1.465, 0.082, 0.074],
  [1.44, 0.108, 0.084],
  [1.41, 0.145, 0.095],
  [1.37, 0.174, 0.105],
  [1.28, 0.185, 0.113],
  [1.18, 0.168, 0.106],
  [1.08, 0.155, 0.1],
  [0.97, 0.152, 0.097],
  [0.93, 0.158, 0.1],
]);
/** Torso radii with the chest scale applied above 1.2 m (same rule everywhere a layer sits on the torso). */
const torsoAt = (y: number, ts = 1, grow = 0): [number, number] => {
  const [rx, rz] = TORSO(y);
  return [rx * (y > 1.2 ? ts : 1) + grow, rz + grow];
};

/** Skull profile (head loft, hair, hats and bands all sit on it). */
const SKULL_ROWS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1.672, 0.03, 0.036, -0.004],
  [1.662, 0.056, 0.066, -0.004],
  [1.64, 0.076, 0.088, -0.002],
  [1.61, 0.0825, 0.095, 0.0],
  [1.575, 0.081, 0.094, 0.004],
  [1.545, 0.07, 0.082, 0.008],
  [1.515, 0.058, 0.07, 0.01],
  [1.497, 0.046, 0.056, 0.01],
];
const skullAsc = [...SKULL_ROWS].sort((a, b) => a[0] - b[0]);
const skullX = pchip(skullAsc.map((r) => r[0]), skullAsc.map((r) => r[1]));
const skullZ = pchip(skullAsc.map((r) => r[0]), skullAsc.map((r) => r[2]));
const skullC = pchip(skullAsc.map((r) => r[0]), skullAsc.map((r) => r[3]));
const skullLevel = (y: number, grow = 0): LoftLevel => ({ y, rx: skullX(y) + grow, rz: skullZ(y) + grow, cz: skullC(y) });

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

const LEG_STEP = 0.035;
const LIMB_N = 20;

/** Legs, hips, torso, neck, head, arms and hands. Returns nothing; outfits add everything else. */
function body(P: HumanParts, o: BodyOpts): void {
  const ls = o.legScale ?? 1;
  const flare = o.flare ?? 1;
  const ts = o.torsoScale ?? 1;
  const tg = o.trouserGroup ?? 'matte';
  // Pelvis under the shirt and belt (its top hides inside the shirt).
  P.add(
    tg,
    o.trouser,
    loft(
      [
        { y: 1.02, rx: 0.144 * ts, rz: 0.092 },
        { y: 0.97, rx: 0.162 * ts, rz: 0.104 },
        { y: 0.92, rx: 0.172 * ts, rz: 0.11 },
        { y: 0.86, rx: 0.166, rz: 0.108 },
        { y: 0.82, rx: 0.15, rz: 0.1 },
      ],
      { n: 24, capTop: true, domeBottom: 0.03 },
    ),
    bone('pelvis'),
  );
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    P.add(
      tg,
      o.trouser,
      loft(
        levelsDown(0.97, o.hemY, LEG_STEP, (y) => {
          const [rx, rz] = LEG(y);
          const fl = 1 + (flare - 1) * smooth((0.45 - y) / 0.35);
          return { y, rx: rx * ls * fl, rz: rz * ls * fl, cx };
        }),
        { n: LIMB_N, step: 0, domeTop: 0.02, capBottom: true },
      ),
      legChain(side),
    );
    // Ankle between the hem and the shoe.
    P.add('matte', o.sock ?? o.skin, loft([{ y: o.hemY + 0.02, rx: 0.036, rz: 0.04, cx }, { y: 0.1, rx: 0.036, rz: 0.042, cx }, { y: 0.075, rx: 0.036, rz: 0.044, cx }], { n: 14, domeBottom: 0.01 }), legChain(side));
    // Shoulder ball, then the arm: sleeve, then skin.
    const ax = s * BODY.shoulderX;
    const sleeve = o.sleeve ?? o.shirt;
    P.add('matte', sleeve, ballGeo([0.054 * (ts > 1 ? 1.04 : 1), 0.058, 0.054], [ax * 0.95, 1.408, 0], 18), armChain(side));
    const armLevels = (y0: number, y1: number): LoftLevel[] =>
      levelsDown(y0, y1, LEG_STEP, (y) => {
        const [rx, rz] = ARM(y);
        return { y, rx, rz, cx: ax };
      });
    const sleeveEnd = Math.max(o.sleeveEnd, 0.88);
    P.add('matte', sleeve, loft(armLevels(1.44, sleeveEnd), { n: LIMB_N, step: 0, domeTop: 0.04, capBottom: o.sleeveEnd > 0.88, domeBottom: o.sleeveEnd > 0.88 ? 0 : 0.01 }), armChain(side));
    if (o.sleeveEnd > 0.88) P.add('matte', o.skin, loft(armLevels(o.sleeveEnd + 0.012, 0.88), { n: LIMB_N, step: 0, domeBottom: 0.012 }), armChain(side));
    // Hand: a soft palm, curled fingers and a thumb.
    const hb = bone(side === 'L' ? 'handL' : 'handR');
    P.add('matte', o.skin, ballGeo([0.027, 0.047, 0.02], [ax, 0.825, 0.004], 16), hb);
    P.add('matte', o.skin, ballGeo([0.025, 0.032, 0.0185], [ax, 0.79, 0.011], 16), hb);
    P.add('matte', o.skin, ballGeo([0.0105, 0.027, 0.0115], [ax - s * 0.027, 0.835, 0.02], 12, [0.35, 0, s * 0.2]), hb);
  }
  // Torso (shirt), neck and head.
  P.add(
    'matte',
    o.shirt,
    loft(
      levelsDown(1.465, 0.93, LEG_STEP, (y) => {
        const [rx, rz] = torsoAt(y, ts);
        return { y, rx, rz };
      }),
      { n: 26, step: 0, domeTop: 0.028, capBottom: true },
    ),
    torsoChain,
  );
  P.add('matte', o.skin, loft([{ y: 1.53, rx: 0.04, rz: 0.043, cz: -0.004 }, { y: 1.47, rx: 0.043, rz: 0.046, cz: -0.004 }, { y: 1.4, rx: 0.052, rz: 0.054 }], { n: 16, domeBottom: 0.01, capBottom: false }), neckChain);
  const head = bone('head');
  const skull = levelsDown(1.672, 1.497, 0.024, (y) => skullLevel(y));
  P.add('matte', o.skin, loft(skull, { n: 28, step: 0, domeTop: 0.008, domeBottom: 0.024 }), head);
  P.add('matte', o.skin, ballGeo([0.011, 0.016, 0.017], [0, 1.562, 0.099], 12), head);
  for (const s of [1, -1]) P.add('matte', o.skin, ballGeo([0.0085, 0.022, 0.016], [s * 0.082, 1.572, 0.0], 12, [0, 0, s * 0.12]), head);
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
  /** Toe box height multiplier (clogs and sandals sit high at the toe). */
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
const stT = STATIONS.map((s) => s[0]);
const shoeW = pchip(stT, STATIONS.map((s) => s[1]));
const shoeH = pchip(stT, STATIONS.map((s) => s[2]));
const SHOE_BACK = -0.07;

/** Rounded heel and toe: 1 along the shoe, falling to a small value at both ends (a quarter ellipse). */
function endRound(t: number): number {
  const r0 = 0.1;
  const r1 = 0.14;
  const f = t < r0 ? Math.sqrt(1 - (1 - t / r0) ** 2) : t > 1 - r1 ? Math.sqrt(1 - (1 - (1 - t) / r1) ** 2) : 1;
  return Math.max(f, 0.03);
}

const toeMul = (sp: ShoeSpec, t: number): number => 1 + ((sp.toe ?? 1) - 1) * smooth((t - 0.45) / 0.3);

/** Shoe station height at length position `t` (for items on top of the shoe). */
function shoeTop(sp: ShoeSpec, t: number): number {
  return sp.sole + shoeH(t) * sp.collar * toeMul(sp, t) * Math.sqrt(endRound(t));
}

const shoeZ = (sp: ShoeSpec, t: number): number => SHOE_BACK + t * sp.len;

const SHOE_K = 21;
const shoeTs = (): number[] => Array.from({ length: SHOE_K }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / (SHOE_K - 1)));

function shoe(P: HumanParts, side: 'L' | 'R', sp: ShoeSpec): void {
  const s = side === 'L' ? 1 : -1;
  const at: V3 = [s * BODY.hipHalf, 0, 0];
  const b = bone(side === 'L' ? 'footL' : 'footR');
  const ts = shoeTs();
  const soleSt = ts.map((t) => {
    const hw = (shoeW(t) * sp.halfW + 0.004) * endRound(t);
    return { z: shoeZ(sp, t), ring: roundRectRing(hw, 0, sp.sole, sp.sole * 0.5, 4) };
  });
  P.add(sp.soleGroup ?? 'matte', sp.soleColor, ringLoft(soleSt, at), b, 'shoe');
  const upSt = ts.map((t) => {
    const f = endRound(t);
    const hw = shoeW(t) * sp.halfW * f;
    const H = shoeH(t) * sp.collar * toeMul(sp, t) * Math.sqrt(f);
    return { z: shoeZ(sp, t), ring: domeRing(hw, sp.sole - 0.002, H + 0.002, 2.6, 22) };
  });
  P.add(sp.group, sp.upper, ringLoft(upSt, at), b, 'shoe');
}

/** A thin contrast band round the sole (midsole stripe) from height y0 to y1. */
function soleBand(P: HumanParts, side: 'L' | 'R', sp: ShoeSpec, color: number, y0: number, y1: number, group: PartGroup = 'matte'): void {
  const s = side === 'L' ? 1 : -1;
  const st = shoeTs().map((t) => {
    const hw = (shoeW(t) * sp.halfW + 0.0052) * endRound(t);
    return { z: shoeZ(sp, t), ring: roundRectRing(hw, y0, y1, (y1 - y0) * 0.45, 3) };
  });
  P.add(group, color, ringLoft(st, [s * BODY.hipHalf, 0, 0]), bone(side === 'L' ? 'footL' : 'footR'));
}

// ---------------------------------------------------------------------------------------------------------------------
// Heads, hats, panels

function hair(P: HumanParts, color: number, scale = 1): void {
  const top = 1.625 + 0.075 * scale;
  const mid = 1.655;
  P.add(
    'matte',
    color,
    loft(
      [
        { y: 1.592, rx: 0.0885, rz: 0.104, cz: -0.004 },
        { y: 1.62, rx: 0.088, rz: 0.103, cz: -0.009 },
        { y: mid, rx: 0.079, rz: 0.092, cz: -0.011 },
      ],
      { n: 28, step: 0.012, capBottom: true, domeTop: Math.max(0.006, top - mid) },
    ),
    bone('head'),
  );
}

/** A band round the head at height y (thickness h), standing `grow` m off the skull. */
function band(P: HumanParts, color: number, y: number, h: number, grow = 0.006, group: PartGroup = 'matte'): void {
  const lv = (yy: number, g: number): LoftLevel => skullLevel(yy, g);
  P.add(group, color, loft([lv(y + h / 2, grow * 0.7), lv(y + h * 0.25, grow), lv(y - h * 0.25, grow), lv(y - h / 2, grow * 0.7)], { n: 28, step: 0 }), bone('head'));
}

/** Brim: a thin disc that goes out along the top (dropping `drop` m), round the rim and back along the underside. */
function brim(P: HumanParts, color: number, yTop: number, rIn: number, rOut: number, thick: number, drop: number, zs: number): void {
  const pts: Array<[number, number]> = [];
  const k = 6;
  for (let i = 0; i <= k; i++) {
    const t = i / k;
    pts.push([lerp(rIn, rOut - thick * 0.6, t), yTop - drop * t * t]);
  }
  const yEdge = yTop - drop;
  pts.push([rOut - thick * 0.15, yEdge - thick * 0.2], [rOut, yEdge - thick * 0.5], [rOut - thick * 0.15, yEdge - thick * 0.8]);
  for (let i = k; i >= 0; i--) {
    const t = i / k;
    pts.push([lerp(rIn, rOut - thick * 0.6, t), yTop - drop * t * t - thick]);
  }
  P.add('matte', color, lathe(pts, { n: 30, zScale: zs, step: 0.012 }), bone('head'));
}

/** Cloth panel: an open arc with gentle folds that grow toward the hem. */
function panel(P: HumanParts, color: number, lv: LoftLevel[], arc: [number, number], bind: ReturnType<typeof flapChain>, amp: number, freq: number, phase = 0, n = 14, grow = 0): void {
  const fixed = grow ? lv.map((l) => ({ ...l, rx: l.rx + grow, rz: l.rz + grow })) : lv;
  P.add(
    'matte',
    color,
    loft(fixed, {
      arc,
      n,
      step: 0.045,
      radial: (a, t) => 1 + amp * smooth((t - 0.15) / 0.85) * Math.sin(a * freq + phase + t * 2.5),
    }),
    bind,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Variants

function nightCook(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x1b1c20, hemY: 0.2, shirt: 0xbdbdb6, sleeveEnd: 1.17, skin: 0xd2a07e, sock: 0xdcdcd4 });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Trousers rolled once: a fat, lighter cuff with a turned up lining edge.
    P.add('matte', 0x2d2f35, loft([{ y: 0.255, rx: 0.07, rz: 0.075, cx }, { y: 0.245, rx: 0.077, rz: 0.081, cx }, { y: 0.2, rx: 0.079, rz: 0.083, cx }, { y: 0.17, rx: 0.074, rz: 0.078, cx }], { n: LIMB_N, step: 0.01, capBottom: true }), legChain(side));
    P.add('matte', 0x4a4d55, loft([{ y: 0.262, rx: 0.066, rz: 0.07, cx }, { y: 0.252, rx: 0.075, rz: 0.08, cx }, { y: 0.244, rx: 0.077, rz: 0.081, cx }], { n: LIMB_N, step: 0 }), legChain(side));
    const sp: ShoeSpec = { len: 0.285, halfW: 0.05, sole: 0.034, collar: 0.04, upper: 0xd9d9d1, soleColor: 0xb8b8b0, group: 'matte', toe: 1.5 };
    shoe(P, side, sp);
    // Toe vent: three dark slots on the toe, and a heel strap.
    for (const dx of [-0.02, 0, 0.02]) P.add('matte', 0x2c3036, boxGeo([0.013, 0.006, 0.028], [cx + dx * 1.05, shoeTop(sp, 0.8) - 0.0005, shoeZ(sp, 0.8)]), fb);
    P.add('matte', 0xd2d2ca, boxGeo([0.1, 0.022, 0.008], [cx, 0.06, -0.064]), fb);
  }
  // Apron: white, from the chest to mid shin, in two halves that swing with the legs.
  const apron: LoftLevel[] = [
    { y: 1.31, rx: 0.17, rz: 0.12 },
    { y: 1.1, rx: 0.176, rz: 0.125 },
    { y: 0.9, rx: 0.19, rz: 0.14 },
    { y: 0.62, rx: 0.2, rz: 0.13 },
    { y: 0.45, rx: 0.205, rz: 0.12 },
    { y: 0.29, rx: 0.208, rz: 0.115 },
  ];
  panel(P, 0xcfcdc4, apron, [-0.03, 0.86], flapChain('coatFL', true), 0.012, 9, 0, 10, 0.002);
  panel(P, 0xcfcdc4, apron, [-0.83, 0.86], flapChain('coatFR', true), 0.012, 9, 1.3, 10);
  // Neck loop and waist tie, a towel tucked in at the left hip.
  P.add('matte', 0xcfcdc4, boxGeo([0.01, 0.2, 0.01], [0.07, 1.4, 0.07], [0.5, 0, 0.1]), bone('chest'));
  P.add('matte', 0xcfcdc4, boxGeo([0.01, 0.2, 0.01], [-0.07, 1.4, 0.07], [0.5, 0, -0.1]), bone('chest'));
  P.add('matte', 0xcfcdc4, boxGeo([0.3, 0.02, 0.012], [0, 0.99, 0.128]), bone('pelvis'));
  P.add('matte', 0xc4bda9, boxGeo([0.1, 0.3, 0.035], [0.17, 0.82, 0.113], [0.05, 0, 0.06], 0.012), bone('coatFL'));
  P.add('matte', 0x4d6f9a, boxGeo([0.1, 0.012, 0.037], [0.17, 0.7, 0.115], [0.05, 0, 0.06], 0.005), bone('coatFL'));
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
    P.add('gloss', 0x5f6272, boxGeo([0.034, 0.005, 0.05], [cx, shoeTop(sp, 0.8) + 0.0005, shoeZ(sp, 0.8)], [-0.28, 0, 0]), fbo);
    P.add('gloss', 0x4a4c5a, boxGeo([0.05, 0.02, 0.005], [cx, 0.04, shoeZ(sp, 0.0) - 0.001]), fbo);
    // Thin light stripe down the outside seam.
    const stripe: LoftLevel[] = levelsDown(0.97, 0.14, LEG_STEP, (y) => {
      const [rx, rz] = LEG(y);
      return { y, rx: rx + 0.0025, rz: rz + 0.0025, cx };
    });
    P.add('matte', 0xc3cce2, loft(stripe, { n: 2, arc: [s * (Math.PI / 2 - 0.07), 0.14 * s], step: 0 }), legChain(side));
    // Laces.
    for (let i = 0; i < 3; i++) P.add('matte', 0xa2a3aa, boxGeo([0.052, 0.005, 0.007], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.0005, shoeZ(sp, 0.32 + i * 0.07)]), fbo);
  }
  // Belt, holster and baton, tie, epaulettes.
  P.add('matte', 0x131316, loft([{ y: 1.03, rx: 0.152, rz: 0.098 }, { y: 1.015, rx: 0.16, rz: 0.104 }, { y: 0.985, rx: 0.163, rz: 0.107 }, { y: 0.97, rx: 0.164, rz: 0.108 }], { n: 26, step: 0 }), bone('pelvis'));
  P.add('gloss', 0xb5b7bd, boxGeo([0.035, 0.03, 0.01], [0, 1.0, 0.108], [0, 0, 0], 0.004), bone('pelvis'));
  P.add('matte', 0x1b1b1f, boxGeo([0.05, 0.16, 0.08], [-0.17, 0.9, 0.0], [0, 0, 0], 0.02), bone('pelvis'));
  P.add('matte', 0x1b1b1f, cylGeo(0.016, 0.016, 0.32, [0.175, 0.86, -0.02], [0.1, 0, 0.05], 10), bone('pelvis'));
  P.add('matte', 0x161c3a, boxGeo([0.045, 0.22, 0.014], [0, 1.2, 0.118], [0, 0, 0], 0.005), bone('chest'));
  for (const s of [1, -1]) P.add('matte', 0x1c2548, boxGeo([0.075, 0.014, 0.1], [s * 0.15, 1.455, 0.0], [0, 0, -s * 0.2], 0.006), bone('chest'));
  // Cap.
  hair(P, 0x2a2018, 0.55);
  P.add(
    'matte',
    0x1c2548,
    loft([{ y: 1.628, rx: 0.099, rz: 0.113 }, { y: 1.65, rx: 0.1, rz: 0.114 }, { y: 1.672, rx: 0.097, rz: 0.111 }, { y: 1.69, rx: 0.088, rz: 0.1 }], { n: 28, step: 0.012, capBottom: true, domeTop: 0.011 }),
    bone('head'),
  );
  band(P, 0xc9ced8, 1.641, 0.014, 0.012);
  P.add('gloss', 0x101426, boxGeo([0.15, 0.008, 0.06], [0, 1.633, 0.126], [0.1, 0, 0], 0.003), bone('head'));
  void v;
}

function mori(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x2c2a2c, hemY: 0.125, shirt: 0x76695a, sleeveEnd: 0.88, skin: 0xc2906f, sleeve: 0x6f6355 });
  for (const side of ['L', 'R'] as const) {
    const sp: ShoeSpec = { len: 0.27, halfW: 0.046, sole: 0.02, collar: 0.072, upper: 0x5c3a22, soleColor: 0x2b1d14, group: 'gloss', soleGroup: 'matte' };
    shoe(P, side, sp);
    const cx = side === 'L' ? BODY.hipHalf : -BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    P.add('gloss', 0xa0683d, boxGeo([0.034, 0.005, 0.05], [cx, shoeTop(sp, 0.8) + 0.0005, shoeZ(sp, 0.8)], [-0.28, 0, 0]), fb);
    for (let i = 0; i < 3; i++) P.add('matte', 0x1d140d, boxGeo([0.05, 0.005, 0.007], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.0005, shoeZ(sp, 0.32 + i * 0.07)]), fb);
  }
  // Long grey brown coat: a body to the hip and four panels to mid calf that drape and sway.
  const coat = 0x76695a;
  const coatDark = 0x6b6053;
  const lv: LoftLevel[] = [
    { y: 1.0, rx: 0.166, rz: 0.108 },
    { y: 0.9, rx: 0.186, rz: 0.125 },
    { y: 0.76, rx: 0.208, rz: 0.142 },
    { y: 0.58, rx: 0.228, rz: 0.158 },
    { y: 0.42, rx: 0.242, rz: 0.168 },
    { y: 0.3, rx: 0.25, rz: 0.175 },
  ];
  panel(P, coat, lv, [-0.03, 1.78], flapChain('coatFL', true), 0.014, 7, 0, 14);
  panel(P, coat, lv, [-1.75, 1.72], flapChain('coatFR', true), 0.014, 7, 2.1, 14, 0.002);
  panel(P, coatDark, lv, [Math.PI / 2 + 0.1, 1.32], flapChain('coatBL', true), 0.016, 6, 0.7, 12, 0.003);
  panel(P, coatDark, lv, [-Math.PI + 0.1, 1.32], flapChain('coatBR', true), 0.016, 6, 1.9, 12, 0.003);
  // Lapels, collar turned up, buttons, belt.
  P.add('matte', 0x5a5046, boxGeo([0.05, 0.38, 0.014], [0.075, 1.17, 0.108], [0, 0, 0.12], 0.006), bone('chest'));
  P.add('matte', 0x5a5046, boxGeo([0.05, 0.38, 0.014], [-0.075, 1.17, 0.108], [0, 0, -0.12], 0.006), bone('chest'));
  P.add('matte', 0x5a5046, loft([{ y: 1.5, rx: 0.088, rz: 0.075 }, { y: 1.46, rx: 0.104, rz: 0.085 }, { y: 1.42, rx: 0.12, rz: 0.095 }], { n: 20, step: 0, capBottom: true }), bone('chest'));
  for (let i = 0; i < 3; i++) P.add('gloss', 0x2a2420, cylGeo(0.011, 0.011, 0.007, [0.02, 1.2 - i * 0.12, 0.117], [Math.PI / 2, 0, 0], 12), bone(i === 0 ? 'chest' : 'spine'));
  // Fedora.
  hair(P, 0x8b8985, 0.5);
  P.add(
    'matte',
    0x3b3a38,
    loft(
      [{ y: 1.628, rx: 0.1, rz: 0.115 }, { y: 1.655, rx: 0.101, rz: 0.116 }, { y: 1.68, rx: 0.095, rz: 0.108 }],
      { n: 28, step: 0.012, capBottom: true, domeTop: 0.02, radial: (a, t) => 1 - 0.05 * t * Math.exp(-(Math.min(a, Math.PI * 2 - a) ** 2) * 6) },
    ),
    bone('head'),
  );
  brim(P, 0x3b3a38, 1.646, 0.098, 0.185, 0.005, 0.016, 1.12);
  band(P, 0x1c1c1e, 1.652, 0.022, 0.012);
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function sweeper(P: HumanParts, v: HumanVariant): void {
  const yellow = 0xd9b535;
  body(P, { trouser: yellow, hemY: 0.34, legScale: 1.12, flare: 1.18, shirt: yellow, sleeveEnd: 0.88, sleeve: yellow, skin: 0xb98562, torsoScale: 1.08 });
  for (const side of ['L', 'R'] as const) {
    const cx = (side === 'L' ? 1 : -1) * BODY.hipHalf;
    shoe(P, side, { len: 0.285, halfW: 0.05, sole: 0.032, collar: 0.08, upper: 0x2f7d3f, soleColor: 0x141414, group: 'gloss', soleGroup: 'matte' });
    // Boot shaft up to just under the trouser hem (it pokes out a little), with a rim.
    P.add('gloss', 0x2f7d3f, loft([{ y: 0.37, rx: 0.074, rz: 0.078, cx }, { y: 0.28, rx: 0.067, rz: 0.071, cx }, { y: 0.18, rx: 0.059, rz: 0.065, cx }, { y: 0.1, rx: 0.052, rz: 0.06, cx }, { y: 0.07, rx: 0.045, rz: 0.055, cx }], { n: 20, step: 0.03, domeBottom: 0.01, capTop: true }), legChain(side));
    P.add('gloss', 0x25652f, loft([{ y: 0.376, rx: 0.074, rz: 0.078, cx }, { y: 0.372, rx: 0.079, rz: 0.083, cx }, { y: 0.358, rx: 0.079, rz: 0.083, cx }, { y: 0.352, rx: 0.075, rz: 0.079, cx }], { n: 20, step: 0 }), legChain(side));
  }
  // Rain jacket: a standing collar, a front flap, rubber apron strap.
  P.add('matte', 0xc4a22b, loft([{ y: 1.5, rx: 0.092, rz: 0.076 }, { y: 1.465, rx: 0.108, rz: 0.088 }, { y: 1.42, rx: 0.13, rz: 0.1 }], { n: 22, step: 0, capBottom: true }), bone('chest'));
  P.add('matte', 0xc4a22b, boxGeo([0.016, 0.4, 0.012], [0, 1.18, 0.118], [0, 0, 0], 0.005), bone('chest'));
  P.add('matte', 0x6b6e72, boxGeo([0.16, 0.014, 0.014], [0, 0.99, 0.116], [0, 0, 0], 0.005), bone('pelvis'));
  // Wide brim rain hat.
  hair(P, 0x3a3128, 0.45);
  P.add(
    'matte',
    0x2d6a3a,
    loft([{ y: 1.63, rx: 0.103, rz: 0.117 }, { y: 1.655, rx: 0.103, rz: 0.117 }, { y: 1.68, rx: 0.095, rz: 0.108 }], { n: 28, step: 0.012, capBottom: true, domeTop: 0.02 }),
    bone('head'),
  );
  brim(P, 0x2d6a3a, 1.652, 0.102, 0.2, 0.006, 0.026, 1.1);
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function shopkeeper(P: HumanParts, v: HumanVariant): void {
  body(P, { trouser: 0x252b3d, hemY: 0.17, legScale: 1.02, shirt: 0x6c7b72, sleeveEnd: 1.14, skin: 0xd0a07e, sock: 0xe6e2d4 });
  for (const side of ['L', 'R'] as const) {
    const cx = (side === 'L' ? 1 : -1) * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    const sp: ShoeSpec = { len: 0.275, halfW: 0.046, sole: 0.034, collar: 0.05, upper: 0xe6e2d4, soleColor: 0xa87a46, group: 'matte' };
    shoe(P, side, sp);
    // Wooden sandal: a darker edge band round the sole, a thong strap across the instep and a toe post.
    soleBand(P, side, sp, 0x6a4a28, 0.0, 0.012);
    const top = shoeTop(sp, 0.5);
    P.add('matte', 0x4a2a22, boxGeo([0.1, 0.009, 0.022], [cx, top + 0.0015, shoeZ(sp, 0.5)], [0.15, 0, 0], 0.004), fb);
    P.add('matte', 0x4a2a22, boxGeo([0.013, 0.03, 0.013], [cx, 0.05, shoeZ(sp, 0.88)], [0.3, 0, 0], 0.005), fb);
  }
  // Short apron over the trousers and a folded cloth at the waist.
  panel(P, 0x2d3b5a, [{ y: 1.0, rx: 0.17, rz: 0.115 }, { y: 0.8, rx: 0.19, rz: 0.13 }, { y: 0.56, rx: 0.2, rz: 0.125 }], [-0.75, 1.5], flapChain('coatFR'), 0.01, 8, 0.4, 12, 0.002);
  P.add('matte', 0x2d3b5a, boxGeo([0.3, 0.03, 0.016], [0, 0.99, 0.124], [0, 0, 0], 0.007), bone('pelvis'));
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
    // Dark midsole line, white laces, reflective side strips and heel tab (the third draw group).
    soleBand(P, side, sp, 0x30343a, 0.012, 0.019);
    for (let i = 0; i < 4; i++) P.add('matte', 0xdad9d4, boxGeo([0.05, 0.005, 0.007], [cx, shoeTop(sp, 0.36 + i * 0.06) + 0.0005, shoeZ(sp, 0.36 + i * 0.06)]), fb);
    P.add('fx', 0xd8dfe8, boxGeo([0.006, 0.024, 0.1], [cx + s * 0.045, 0.066, 0.02], [0, 0, 0], 0.002), fb);
    P.add('fx', 0xd8dfe8, boxGeo([0.054, 0.03, 0.007], [cx, 0.064, -0.067], [0, 0, 0], 0.003), fb);
    // Reflective stripe down the outside of each calf.
    const stripe: LoftLevel[] = levelsDown(0.5, 0.2, 0.04, (y) => {
      const [rx, rz] = LEG(y);
      return { y, rx: (rx + 0.003) * 0.82, rz: (rz + 0.003) * 0.82, cx };
    });
    P.add('fx', 0xd8dfe8, loft(stripe, { n: 2, arc: [s * (Math.PI / 2 - 0.1), 0.2 * s], step: 0 }), legChain(side));
  }
  // Reflective band round the top (it follows the torso), small hip pouch, headband, earbuds.
  P.add(
    'fx',
    0xd8dfe8,
    loft(
      levelsDown(1.215, 1.165, 0.0125, (y) => {
        const [rx, rz] = torsoAt(y, 0.95, 0.004);
        return { y, rx, rz };
      }),
      { n: 26, step: 0 },
    ),
    torsoChain,
  );
  P.add('matte', 0x22252b, boxGeo([0.14, 0.08, 0.05], [0, 0.95, -0.108], [0, 0, 0], 0.02), bone('pelvis'));
  hair(P, 0x14110f, 1);
  band(P, 0xd8dfe8, 1.628, 0.022, 0.007, 'fx');
  for (const s of [1, -1]) P.add('matte', 0xf0f0f0, ballGeo([0.008, 0.01, 0.01], [s * 0.093, 1.563, 0.012], 10), bone('head'));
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

const cache = new Map<HumanVariantId, FinishedHuman>();

/** Builds the skinned arrays of one variant (canonical rest pose, unscaled). Cached per variant: the arrays are only read. */
export function buildHumanArrays(v: HumanVariant): FinishedHuman {
  const hit = cache.get(v.id);
  if (hit) return hit;
  const P = new HumanParts();
  OUTFITS[v.id](P, v);
  const out = P.finish();
  cache.set(v.id, out);
  return out;
}
