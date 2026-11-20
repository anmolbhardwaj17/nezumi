import * as THREE from 'three';
import { BODY } from './params';
import { type HumanParts, type LoftLevel, type PartGroup, type Shade, type V3, ballGeo, loft, pchip } from './parts';
import { armChain, bone, legChain, neckChain, torsoChain } from './skeleton';

/**
 * The sculpted body under every outfit (P2-037): torso with a trapezius slope and shoulder, belly and waist by build, arms
 * with a deltoid, forearm and slight elbow, hands with fingers, legs with knees and calves, a neck and a head with brow,
 * nose, cheekbones, lips, chin and ears. Eyes, brows, mouth lines and age are painted by the shader (face.ts).
 */

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export type Profile = ReadonlyArray<readonly [number, number, number]>;

/** Smooth (y, rx, rz) profile: a function from height to the two radii. */
export function profile(table: Profile): (y: number) => [number, number] {
  const rows = [...table].sort((a, b) => a[0] - b[0]);
  const ys = rows.map((r) => r[0]);
  const fx = pchip(ys, rows.map((r) => r[1]));
  const fz = pchip(ys, rows.map((r) => r[2]));
  return (y) => [fx(y), fz(y)];
}

export interface Build {
  /** Shoulder width, chest depth, belly (0 to 1), waist, hip, neck and arm girth multipliers. */
  sh: number;
  chest: number;
  belly: number;
  waist: number;
  hip: number;
  neck: number;
  arm: number;
}

export const BUILD: Build = { sh: 1, chest: 1, belly: 0, waist: 1, hip: 1, neck: 1, arm: 1 };

/** Torso radii (rx, rz) at height y for a build, `grow` m off the surface (collars, belts, bands sit on it). */
export function torsoFn(b: Build): (y: number, grow?: number) => [number, number] {
  const f = profile([
    [1.47, 0.068 * b.neck, 0.064 * b.neck],
    [1.448, 0.1, 0.078],
    [1.425, 0.146 * b.sh, 0.092],
    [1.395, 0.19 * b.sh, 0.102 * b.chest],
    [1.35, 0.198 * b.sh, 0.108 * b.chest],
    [1.29, 0.186 * b.sh, 0.11 * b.chest],
    [1.22, 0.171 * lerp(1, b.sh, 0.5), 0.106 * b.chest + b.belly * 0.004],
    [1.15, 0.158 * b.waist, 0.102 + b.belly * 0.02],
    [1.08, 0.152 * b.waist + b.belly * 0.012, 0.1 + b.belly * 0.05],
    [1.01, 0.154 * b.waist + b.belly * 0.012, 0.1 + b.belly * 0.045],
    [0.96, 0.16 * b.hip, 0.103 + b.belly * 0.03],
    [0.92, 0.166 * b.hip, 0.105 + b.belly * 0.015],
  ]);
  return (y, grow = 0) => {
    const [rx, rz] = f(y);
    return [rx + grow, rz + grow];
  };
}

/** Heights for a loft from y0 down to y1, with a level every `step` m so joints can blend. */
export function levelsDown(y0: number, y1: number, step: number, make: (y: number) => LoftLevel): LoftLevel[] {
  const out: LoftLevel[] = [];
  const n = Math.max(1, Math.round((y0 - y1) / step));
  for (let i = 0; i <= n; i++) out.push(make(lerp(y0, y1, i / n)));
  return out;
}

/** Levels at given heights (kept above y1; y1 itself is added). */
export function levelsAt(ys: readonly number[], y1: number, make: (y: number) => LoftLevel): LoftLevel[] {
  const out = ys.filter((y) => y > y1 + 0.012).map(make);
  out.push(make(y1));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Head and face geometry

/** Skull profile (head loft, hair, hats and bands all sit on it): y, rx, rz, cz. */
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
export const skullLevel = (y: number, grow = 0): LoftLevel => ({ y, rx: skullX(y) + grow, rz: skullZ(y) + grow, cz: skullC(y) });

export interface HeadSpec {
  /** Jaw width multiplier and chin forward (m), at y below 1.55. */
  jaw: number;
  chin: number;
  /** Brow ridge, nose size, cheekbone, lip fullness multipliers. */
  brow: number;
  nose: number;
  cheek: number;
  lips: number;
  /** Ear size multiplier and how much the cheeks sink (age, 0..1). */
  ear: number;
  hollow: number;
  /** Neck girth multiplier. */
  neck: number;
}

export const HEAD: HeadSpec = { jaw: 1, chin: 0, brow: 1, nose: 1, cheek: 1, lips: 1, ear: 1, hollow: 0, neck: 1 };

/** Skin colour helpers: slightly warmer and darker versions for lips, nostrils and ears. */
const tint = (hex: number, k: number, warm = 0): number => {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * k * (1 + warm));
  c.g = Math.min(1, c.g * k * (1 - warm * 0.6));
  c.b = Math.min(1, c.b * k * (1 - warm * 0.6));
  return c.getHex();
};

export function head(P: HumanParts, skin: number, h: HeadSpec): void {
  const hd = bone('head');
  const jawW = (y: number): number => lerp(1, h.jaw, smooth((1.56 - y) / 0.05));
  // Skull with the face painted onto it (detail 2). Cheeks sink a little with age.
  const rows = (y: number): LoftLevel => {
    const l = skullLevel(y);
    const hollow = 1 - h.hollow * 0.07 * Math.exp(-(((y - 1.54) / 0.02) ** 2));
    const brow = 0.0055 * h.brow * Math.exp(-(((y - 1.601) / 0.008) ** 2));
    const chin = y < 1.512 ? h.chin * smooth((1.512 - y) / 0.015) * 0.5 : 0;
    return { ...l, rx: l.rx * jawW(y) * hollow, cz: (l.cz ?? 0) + chin + brow * 0.6, rz: l.rz + chin + brow * 0.4 };
  };
  // Features are displacements of the skull surface (nose, lips, chin) blended into the face, not pasted balls: a smooth
  // bump per feature in (x, y), applied through the loft's radial function on a ring that is fine enough (54 around).
  const ys = [1.672, 1.652, 1.632, 1.614, 1.603, 1.594, 1.586, 1.578, 1.57, 1.562, 1.555, 1.549, 1.5435, 1.538, 1.5325, 1.5275, 1.5225, 1.5175, 1.5125, 1.5075, 1.5025, 1.497];
  const noseP = pchip([1.52, 1.531, 1.538, 1.5445, 1.551, 1.559, 1.57, 1.586, 1.6], [0, 0.0045, 0.0155, 0.0225, 0.0195, 0.0135, 0.008, 0.0025, 0]);
  const noseW = pchip([1.52, 1.535, 1.5445, 1.552, 1.565, 1.59, 1.6], [0.009, 0.012, 0.0165, 0.0115, 0.0085, 0.0095, 0.0095]);
  const bump = (y: number, c: number, w: number): number => Math.exp(-(((y - c) / w) ** 2));
  const disp = (x: number, y: number): number => {
    const n = h.nose;
    let d = n * noseP(y) * Math.exp(-((x / noseW(y)) ** 2));
    // Nostril wings: two soft side bumps at the base of the nose, and the dip between the tip and the lip.
    for (const sx of [1, -1]) d += n * 0.0042 * bump(y, 1.5425, 0.0042) * Math.exp(-(((x - sx * 0.0115 * n) / 0.0058) ** 2));
    d -= 0.0016 * bump(y, 1.5335, 0.0028) * Math.exp(-((x / 0.012) ** 2));
    // Lips: the upper one a little fuller toward the middle, the lower one rounder, with a groove at the mouth line.
    const lw = 0.0165 * h.lips;
    d += 0.0032 * h.lips * bump(y, 1.5252, 0.0034) * Math.exp(-((x / lw) ** 4));
    d += 0.0036 * h.lips * bump(y, 1.5135, 0.0036) * Math.exp(-((x / (lw * 0.9)) ** 4));
    d -= 0.0014 * bump(y, 1.5195, 0.0013) * Math.exp(-((x / (lw * 1.1)) ** 4));
    // Chin: a broad round bump, and the dip under the lower lip.
    d += 0.0058 * bump(y, 1.5035, 0.0085) * Math.exp(-((x / 0.0215) ** 2));
    d -= 0.0016 * bump(y, 1.5085, 0.003) * Math.exp(-((x / 0.014) ** 2));
    return d;
  };
  const lvls = ys.map(rows);
  const yAt = (t: number): number => {
    const f = Math.min(1, Math.max(0, t)) * (ys.length - 1);
    const i = Math.min(ys.length - 2, Math.floor(f));
    return (ys[i] as number) + ((ys[i + 1] as number) - (ys[i] as number)) * (f - i);
  };
  P.add(
    'matte',
    skin,
    loft(lvls, {
      n: 54,
      step: 0,
      domeTop: 0.008,
      domeBottom: 0.024,
      domeN: 3,
      radial: (a, t) => {
        const y = yAt(t);
        if (y > 1.605 || y < 1.495) return 1;
        const af = Math.abs(((a + Math.PI) % (Math.PI * 2)) - Math.PI);
        if (af > 1.1) return 1;
        const l = rows(y);
        const x = l.rx * Math.sin(a);
        const r = Math.hypot(x, l.rz * Math.cos(a));
        return 1 + disp(x, y) / Math.max(r, 0.02);
      },
    }),
    hd,
    undefined,
    { detail: 2 },
  );
  const sk = (c: number, k = 1, w = 0): number => tint(c, k, w);
  // Ears.
  for (const s of [1, -1]) {
    P.add('matte', sk(skin, 0.96, 0.05), ballGeo([0.0085 * h.ear, 0.024 * h.ear, 0.0175 * h.ear], [s * 0.0815, 1.572, -0.002], 9, [0, 0, s * 0.1]), hd, undefined, { detail: 0.3 });
    P.add('matte', sk(skin, 0.8, 0.12), ballGeo([0.005 * h.ear, 0.014 * h.ear, 0.009 * h.ear], [s * 0.0845, 1.573, 0.0015], 8, [0, 0, s * 0.1]), hd, undefined, { detail: 0.3 });
  }
  // Neck: with a throat and the jaw shadow. It ends inside the shirt collar.
  const nk = h.neck;
  P.add(
    'matte',
    skin,
    loft([{ y: 1.54, rx: 0.039 * nk, rz: 0.042 * nk, cz: -0.006 }, { y: 1.5, rx: 0.042 * nk, rz: 0.045 * nk, cz: -0.004 }, { y: 1.46, rx: 0.046 * nk, rz: 0.048 * nk }, { y: 1.4, rx: 0.056 * nk, rz: 0.058 * nk }], { n: 16, step: 0.04, domeBottom: 0.01, capBottom: false, domeN: 3 }),
    neckChain,
    undefined,
    { detail: 0.3, shade: (p, n, c) => { if (p.y > 1.495 && n.y > 0.2) c.multiplyScalar(0.8); } },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Arms and hands

const ARM_ROWS: Profile = [
  [1.41, 0.046, 0.05],
  [1.37, 0.058, 0.059],
  [1.3, 0.05, 0.053],
  [1.22, 0.044, 0.047],
  [1.15, 0.041, 0.044],
  [1.12, 0.04, 0.043],
  [1.08, 0.043, 0.046],
  [1.02, 0.039, 0.041],
  [0.95, 0.031, 0.034],
  [0.9, 0.027, 0.029],
  [0.88, 0.026, 0.028],
];
const ARM = profile(ARM_ROWS);
export const armBend = pchip([0.88, 0.95, 1.12, 1.3, 1.41], [0.0, 0.004, 0.011, 0.002, 0.0]);

/** Arm radii at y for an arm girth multiplier. */
export const armAt = (y: number, g = 1): [number, number] => {
  const [rx, rz] = ARM(y);
  const k = y < 1.2 ? lerp(1, g, smooth((1.2 - y) / 0.15) * 0.5 + 0.5) : g;
  return [rx * k, rz * k];
};

export const ARM_YS = [1.395, 1.365, 1.335, 1.29, 1.23, 1.17, 1.135, 1.105, 1.07, 1.02, 0.97, 0.92, 0.88];

/** Extra levels above the arm's own top: the deltoid runs up the trapezius slope toward the neck. */
export const SHOULDER_TOP_YS = [1.446, 1.432, 1.416];

const SH_Y0 = 1.372;

/**
 * One sleeve level of the arm with its shoulder (P2-041). Below the shoulder it is the plain arm tube. Above y 1.372 the
 * outer edge follows a steady slope from the arm's outer edge toward the neck, never below the torso edge, so the torso
 * slope flows into the upper arm in one line (no ball cap sitting beside the torso and no gap at the armpit); the inner
 * edge sinks into the torso. `s` is +1 for the left arm (+x). `k` is the sleeve looseness.
 */
export function shoulderLevel(b: Build, s: number, y: number, k: number): LoftLevel {
  const ax = BODY.shoulderX;
  const T = torsoFn(b);
  const nat = (yy: number): { cx: number; rx: number; rz: number } => {
    // Muscle girth fades out toward the shoulder joint, which stays about the same width for every build.
    const [rx, rz] = armAt(yy, lerp(b.arm, 1, 0.65 * smooth((yy - 1.25) / 0.12)));
    const top = smooth((1.4 - yy) / 0.04);
    const kk = lerp(1, k, top);
    return { cx: ax - 0.034 * (1 - smooth((1.372 - Math.min(yy, 1.372)) / 0.05)), rx: rx * kk, rz: rz * kk };
  };
  if (y <= SH_Y0) {
    const a = nat(y);
    return { y, rx: a.rx, rz: a.rz, cx: s * a.cx, cz: armBend(y) };
  }
  const a0 = nat(SH_Y0);
  const o0 = a0.cx + a0.rx;
  // The outer edge follows the torso's own trapezius curve, standing off it by the arm's overhang (capped at 4 cm) that
  // fades to 8 mm at the top, so the sleeve never rises above or beside the clavicle line (P2-041 attempt 2).
  const over0 = Math.min(0.04, Math.max(0.01, o0 - T(SH_Y0)[0]));
  const t = smooth((y - SH_Y0) / 0.07);
  const edge = T(y)[0] + lerp(over0, 0.008, t);
  const rxAt = Math.min(nat(Math.min(y, 1.4)).rx, a0.rx);
  const width = Math.min(2 * rxAt * lerp(1, 0.5, t), 2 * (edge - 0.02));
  const rz = lerp(a0.rz, 0.066, t);
  return { y, rx: width / 2, rz, cx: s * (edge - width / 2), cz: lerp(armBend(1.372), 0, t) };
}

export interface HandSpec {
  /** 0 relaxed, 1 fist. */
  curl: number;
  /** Skin colour and a thumb that points forward (a held grip) or lies along the hand. */
  skin: number;
  scale?: number;
}

/** A hand in the bind pose: the palm faces the thigh, fingers hang down. `ax` is the arm's x. */
export function hand(P: HumanParts, side: 'L' | 'R', ax: number, o: HandSpec): void {
  const s = side === 'L' ? 1 : -1;
  const hb = bone(side === 'L' ? 'handL' : 'handR');
  const sc = o.scale ?? 1;
  const c = o.curl;
  const sk = (k: number): number => tint(o.skin, k, 0);
  // Palm and the back of the hand.
  P.add('matte', o.skin, ballGeo([0.0165 * sc, 0.043 * sc, 0.0365 * sc], [ax + s * 0.001, 0.835, 0.003], 12), hb, undefined, { detail: 0.3 });
  P.add('matte', o.skin, ballGeo([0.0135 * sc, 0.016 * sc, 0.034 * sc], [ax + s * 0.0035, 0.795, 0.004], 10), hb, undefined, { detail: 0.3 });
  // Fingers: two segments each, curling toward the palm (inward).
  const fing: ReadonlyArray<readonly [number, number, number]> = [
    [-0.0285, 0.027, 0.02],
    [-0.0095, 0.031, 0.022],
    [0.0095, 0.029, 0.021],
    [0.0275, 0.023, 0.017],
  ];
  for (const [zz, l1, l2] of fing) {
    const z = zz * (1 - 0.3 * Math.min(1, c));
    const a1 = (0.18 + c * 0.75) * 1;
    const top: V3 = [ax - s * 0.001, 0.797, z];
    if (c < 0.5) {
      // Relaxed: one slightly curved finger.
      const a = a1 + 0.35 + c * 0.5;
      const d: V3 = [-s * Math.sin(a), -Math.cos(a), 0];
      const L = l1 + l2;
      P.add('matte', o.skin, ballGeo([0.0086 * sc, L * 1.0, 0.0094 * sc], [top[0] + d[0] * L, top[1] + d[1] * L, z], 8, [0, 0, -s * a]), hb, undefined, { detail: 0.3 });
      continue;
    }
    const a2 = a1 + 0.25 + c * 0.9;
    const d1: V3 = [-s * Math.sin(a1), -Math.cos(a1), 0];
    const mid1: V3 = [top[0] + d1[0] * l1, top[1] + d1[1] * l1, z];
    const end1: V3 = [top[0] + d1[0] * l1 * 2, top[1] + d1[1] * l1 * 2, z];
    P.add('matte', o.skin, ballGeo([0.0072 * sc, l1 * 1.08, 0.0082 * sc], mid1, 8, [0, 0, -s * a1]), hb, undefined, { detail: 0.3 });
    const d2: V3 = [-s * Math.sin(a2), -Math.cos(a2), 0];
    const mid2: V3 = [end1[0] + d2[0] * l2, end1[1] + d2[1] * l2, z];
    P.add('matte', sk(0.97), ballGeo([0.0064 * sc, l2 * 1.1, 0.0074 * sc], mid2, 8, [0, 0, -s * a2]), hb, undefined, { detail: 0.3 });
  }
  // Thumb: from the base of the palm, forward and down; folded over the fingers in a fist.
  const ta = 0.35 + c * 0.5;
  P.add('matte', o.skin, ballGeo([0.0095 * sc, 0.027 * sc, 0.0105 * sc], [ax - s * (0.012 + c * 0.004), 0.822 - c * 0.012, 0.037 + c * 0.004 - c * 0.012], 10, [0.3 - c * 0.5, 0, -s * ta]), hb, undefined, { detail: 0.3 });
  P.add('matte', sk(0.97), ballGeo([0.0082 * sc, 0.02 * sc, 0.0092 * sc], [ax - s * (0.019 + c * 0.003), 0.793 - c * 0.012, 0.04 + c * 0.006 - c * 0.014], 8, [0.3 - c * 0.5, 0, -s * (ta + 0.2)]), hb, undefined, { detail: 0.3 });
}

// ---------------------------------------------------------------------------------------------------------------------
// The whole body

export interface BodyOpts {
  trouser: number;
  /** Where the trouser leg ends (m above the floor). */
  hemY: number;
  /** Leg radius multiplier (0.8 tights, 1.15 baggy rain trousers) and extra flare at the hem. */
  legScale?: number;
  /** Trouser leg radius at the hem (rx, rz), blending in below the knee; default follows the leg. */
  hem?: [number, number];
  /** Full override of the trouser radii above the hem. */
  legRows?: Profile;
  trouserGroup?: PartGroup;
  shirt: number;
  /** Sleeve ends at this height (0.88 is a full sleeve). */
  sleeveEnd: number;
  sleeve?: number;
  /** Sleeve looseness (1 fits the arm). */
  sleeveLoose?: number;
  skin: number;
  /** Colour between the trouser hem and the shoe. */
  sock?: number;
  /** P3-012: gloved hands in this colour (the exterminator's rubber gloves); default bare skin. */
  glove?: number;
  /** P3-012: false leaves out the ankle between the hem and the shoe (it is inside a boot shaft that reaches over the hem). */
  ankle?: boolean;
  build?: Partial<Build>;
  head?: Partial<HeadSpec>;
  curl?: { L: number; R: number };
  /** Torso, sleeves and trousers wrinkle at joints. */
  cloth?: boolean;
  shirtGroup?: PartGroup;
  /** Vertex colour shading and grain strength of the shirt (torso and sleeves) and of the trousers (stains, dirt). */
  shirtShade?: Shade;
  shirtDetail?: number;
  trouserShade?: Shade;
  trouserDetail?: number;
  /** P7-170: a wet or rubber sheen 0..1 on the shirt and sleeves, and on the trousers (`PartOpts.sheen`). */
  shirtSheen?: number;
  trouserSheen?: number;
}

const LEG_ROWS: Profile = [
  [0.99, 0.082, 0.09],
  [0.93, 0.097, 0.108],
  [0.85, 0.099, 0.11],
  [0.75, 0.09, 0.1],
  [0.6, 0.077, 0.088],
  [0.5, 0.07, 0.079],
  [0.47, 0.069, 0.079],
  [0.4, 0.068, 0.074],
  [0.33, 0.065, 0.075],
  [0.24, 0.054, 0.058],
  [0.15, 0.046, 0.05],
  [0.1, 0.043, 0.047],
];
const LEG = profile(LEG_ROWS);
const LEG_YS = [0.99, 0.93, 0.87, 0.8, 0.72, 0.64, 0.57, 0.52, 0.485, 0.455, 0.42, 0.37, 0.32, 0.27, 0.22, 0.17, 0.13];
export const legAt = (y: number): [number, number] => LEG(y);

export interface BodyOut {
  torso: (y: number, grow?: number) => [number, number];
  build: Build;
  head: HeadSpec;
}

/** Legs, hips, torso, neck, head, arms and hands. Outfits add everything else. */
export function body(P: HumanParts, o: BodyOpts): BodyOut {
  const b: Build = { ...BUILD, ...o.build };
  const hs: HeadSpec = { ...HEAD, ...o.head };
  const T = torsoFn(b);
  const ls = o.legScale ?? 1;
  const tg = o.trouserGroup ?? 'matte';
  const sg = o.shirtGroup ?? 'matte';
  const cloth = o.cloth !== false;
  const rows = o.legRows ? profile(o.legRows) : null;
  // Pelvis under the shirt and belt: waist, hips and the crotch curve so the legs leave it smoothly.
  P.add(
    tg,
    o.trouser,
    loft(
      [
        { y: 1.04, rx: T(1.04)[0] * 0.98, rz: T(1.04)[1] * 0.98 },
        { y: 0.97, rx: 0.164 * b.hip, rz: 0.105 + b.belly * 0.03 },
        { y: 0.91, rx: 0.186 * b.hip, rz: 0.114 + b.belly * 0.012 },
        { y: 0.85, rx: 0.176 * b.hip, rz: 0.112 },
        { y: 0.8, rx: 0.145, rz: 0.1 },
      ],
      { n: 24, capTop: true, domeBottom: 0.03, domeN: 3 },
    ),
    // P4-044: skinned like the shirt over it (pure pelvis below 0.94): on the pelvis alone its waist poked through the shirt's
    // back when a seated man bent his spine.
    torsoChain,
    undefined,
    { crease: cloth, shade: o.trouserShade, detail: o.trouserDetail, sheen: o.trouserSheen },
  );
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const legLevels = levelsAt(LEG_YS, o.hemY, (y) => {
      let [rx, rz] = rows ? rows(y) : LEG(y);
      if (!rows) {
        rx *= ls;
        rz *= ls;
        if (o.hem) {
          const t = smooth((0.5 - y) / 0.28);
          rx = lerp(rx, o.hem[0], t);
          rz = lerp(rz, o.hem[1], t);
        }
      }
      const knee = Math.exp(-(((y - 0.47) / 0.04) ** 2));
      return { y, rx, rz, cx, cz: 0.006 * knee * (ls < 1 ? 1 : 0.5) };
    });
    P.add(tg, o.trouser, loft(legLevels, { n: 18, step: 0.05, domeTop: 0.02, capBottom: true, domeN: 3 }), legChain(side), undefined, { crease: cloth, shade: o.trouserShade, detail: o.trouserDetail, sheen: o.trouserSheen });
    // Ankle between the hem and the shoe.
    if (o.ankle !== false) P.add('matte', o.sock ?? o.skin, loft([{ y: o.hemY + 0.02, rx: 0.036, rz: 0.04, cx }, { y: 0.1, rx: 0.035, rz: 0.041, cx }, { y: 0.075, rx: 0.036, rz: 0.044, cx }], { n: 14, domeBottom: 0.01 }), legChain(side), undefined, { detail: 0.3 });
    // Arm: sleeve first, then skin below the sleeve.
    const ax = s * BODY.shoulderX;
    const sleeve = o.sleeve ?? o.shirt;
    const loose = o.sleeveLoose ?? 1.1;
    const armLv = (ys: readonly number[], k: number): LoftLevel[] => ys.map((y) => shoulderLevel(b, s, y, k));
    const sleeveEnd = Math.max(o.sleeveEnd, 0.88);
    const sleeveYs = [...SHOULDER_TOP_YS, ...ARM_YS].filter((y) => y > sleeveEnd + 0.012);
    P.add(sg === 'gloss' ? 'gloss' : 'matte', sleeve, loft(armLv([...sleeveYs, sleeveEnd], loose), { n: 16, step: 0.05, domeTop: 0.014, domeN: 3, capBottom: o.sleeveEnd > 0.88, domeBottom: o.sleeveEnd > 0.88 ? 0 : 0.01 }), armChain(side), undefined, { crease: cloth, shade: o.shirtShade, detail: o.shirtDetail, sheen: o.shirtSheen });
    if (o.sleeveEnd > 0.88) {
      const skinYs = ARM_YS.filter((y) => y < o.sleeveEnd);
      P.add('matte', o.skin, loft(armLv([o.sleeveEnd + 0.012, ...skinYs], 1), { n: 16, step: 0.05, domeBottom: 0.012, domeN: 3 }), armChain(side), undefined, { detail: 0.3 });
    }
    hand(P, side, ax, { curl: (o.curl ?? { L: 0.15, R: 0.15 })[side], skin: o.glove ?? o.skin });
  }
  // Torso (shirt).
  const tl = levelsDown(1.47, 0.93, 0.045, (y) => {
    const [rx, rz] = T(y);
    return { y, rx, rz };
  });
  P.add(sg, o.shirt, loft(tl, { n: 26, step: 0, domeTop: 0.028, domeN: 3, capBottom: true }), torsoChain, undefined, { crease: cloth, shade: o.shirtShade, detail: o.shirtDetail, sheen: o.shirtSheen });
  head(P, o.skin, { ...hs, neck: hs.neck * b.neck });
  return { torso: T, build: b, head: hs };
}
