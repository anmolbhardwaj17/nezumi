import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BODY, type HumanVariant, type HumanVariantId } from './params';
import { type FinishOpts, type FinishedHuman, HumanParts, bend, type LoftLevel, type PartGroup, type V3, type Shade, ballGeo, boxGeo, cylBetween, cylGeo, domeRing, loft, pchip, ringLoft, roundRectRing, tubeGeo } from './parts';
import { WAND, addHeldItem, bodyLamp } from './items';
import { armChain, bone, flapChain, legChain, longFlapChain, type Bind } from './skeleton';
import { type BodyOpts, type BodyOut, armAt, armBend, body, legAt, lerp, levelsDown, shoulderLevel, skullLevel, smooth } from './body';
import { torsoChain, neckChain } from './skeleton';

/**
 * Chapter 1 look sheet and Anmol's six character sheets (portrait_human_*), in code (P2-037). `body.ts` sculpts the shared
 * body (torso, arms, hands with fingers, legs, a head with brow, nose, cheekbones, lips; the face itself is painted by
 * the shader, see face.ts). This file dresses it: collars, buttons, pockets, belts, aprons, hair and hats, shoes with
 * laces and treads, and shades the cloth (soft creases and stains in vertex colour). Shoes, hems and the held item stay
 * the most detailed parts and the identity from rat height. Every outfit is built in the canonical rest pose (1.70 m,
 * arms and legs straight down); the model scales it to the variant's height.
 */

type Rot = V3;
const Z0: Rot = [0, 0, 0];

/** z of the torso surface at x and height y (the torso is an ellipse per level), `grow` m proud of it. */
const onTorso = (B: BodyOut, x: number, y: number, grow = 0): number => {
  const [rx, rz] = B.torso(y);
  return rz * Math.sqrt(Math.max(0.0001, 1 - Math.min(0.97, (x / rx) ** 2))) + grow;
};

/** Height of the sleeve's shoulder surface at |x| (m), for things that sit on the shoulder (epaulettes). */
function shoulderTop(B: BodyOut, x: number, loose: number): number {
  for (let y = 1.454; y > 1.372; y -= 0.002) {
    const l = shoulderLevel(B.build, 1, y, loose);
    if (x >= (l.cx ?? 0) - l.rx && x <= (l.cx ?? 0) + l.rx) return y;
  }
  return 1.4;
}

/** Cheap value noise for vertex colour stains. */
const h3 = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise3 = (x: number, y: number, z: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const fz = smooth(z - zi);
  const m = (a: number, b: number, t: number): number => a + (b - a) * t;
  return m(
    m(m(h3(xi, yi, zi), h3(xi + 1, yi, zi), fx), m(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), fx), fy),
    m(m(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), fx), m(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), fx), fy),
    fz,
  );
};

/** Vertex colour dirt: darker toward the bottom (`low`), and noisy patches in `patch` colour. */
const dirt =
  (low: number, k = 0.3, patch?: { color: number; amount: number; scale: number; seed?: number }): Shade =>
  (p, _n, c) => {
    if (low > 0) c.multiplyScalar(1 - k * smooth((low - p.y) / 0.3));
    if (patch) {
      const n = noise3(p.x * patch.scale + (patch.seed ?? 0), p.y * patch.scale, p.z * patch.scale) * 0.7 + noise3(p.x * patch.scale * 2.7, p.y * patch.scale * 2.7, p.z * patch.scale * 2.7) * 0.3;
      c.lerp(new THREE.Color(patch.color), patch.amount * smooth((n - 0.5) / 0.15));
    }
  };

const dark = (hex: number, k: number): number => {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return c.getHex();
};

const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** A thin flat bar from a to b (belts, straps, collar edges), thickness t, width w, rotated to lie on a surface facing +z. */
function strap(P: HumanParts, color: number, a: V3, b: V3, w: number, t: number, bd: ReturnType<typeof bone>, group: PartGroup = 'matte'): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  P.add(group, color, boxGeo([w, len, t], mid(a, b), [e.x, e.y, e.z], t * 0.45), bd);
}

/** A small round button or stud. */
const button = (P: HumanParts, color: number, at: V3, bd: ReturnType<typeof bone>, r = 0.0072, group: PartGroup = 'gloss'): void => {
  P.add(group, color, ballGeo([r, r, r * 0.55], at, 8), bd, undefined, { detail: 0 });
};

/**
 * Hair: one cap over the skull whose lower edge follows a hairline per angle (forehead, temples, in front of the ear, over
 * the ear, the nape). The part of the cap under the hairline is pulled inside the skull, so the edge is soft and any head
 * shape works. Strand ridges ripple over the crown. `spikes` are cones standing out of the cap.
 */
interface HairSpec {
  color: number;
  /** Crown height above the skull top and how far the crown stands off the skull. */
  crown: number;
  volume: number;
  /** Hairline height at the forehead, in front of the ear (sideburn), over the ear and at the nape. */
  front: number;
  sideburn: number;
  ear: number;
  nape: number;
  /** Ridge amplitude of the strands and how many (around the head). */
  ridge?: number;
  ridges?: number;
  /** Spikes: [x, y, z, length, radius]: they point away from the head centre (up and out). */
  spikes?: ReadonlyArray<readonly [number, number, number, number, number]>;
  grow?: number;
  /** Segments around the head (default 36); a hat hides most of it. */
  n?: number;
}

function hair(P: HumanParts, h: HairSpec): void {
  const g = h.grow ?? 0.005;
  const hd = bone('head');
  const line = pchip([0, 0.55, 0.95, 1.25, 1.5, 1.8, 2.3, Math.PI], [h.front, h.front - 0.002, h.front - 0.012, h.sideburn, h.ear, h.ear, h.nape + 0.02, h.nape]);
  const yTop = 1.668;
  const lo = Math.min(h.nape, h.ear, h.sideburn) - 0.012;
  const levels: LoftLevel[] = [];
  const nLv = Math.round((yTop - lo) / 0.011);
  for (let i = 0; i <= nLv; i++) {
    const y = yTop - ((yTop - lo) * i) / nLv;
    const up = smooth((y - 1.6) / 0.07);
    levels.push(skullLevel(y, g + h.volume * up));
  }
  const rid = h.ridge ?? 0.0;
  const rn = h.ridges ?? 9;
  P.add(
    'matte',
    h.color,
    loft(levels, {
      n: h.n ?? 36,
      step: 0,
      capBottom: false,
      domeTop: Math.max(0.006, 0.005 + h.crown),
      domeN: 3,
      radial: (a, t) => {
        const y = yTop - (yTop - lo) * t;
        const af = Math.abs(((a + Math.PI) % (Math.PI * 2)) - Math.PI);
        const hl = line(af);
        // Inside the skull below the hairline (a soft edge over 1 cm).
        const edge = smooth((y - (hl - 0.008)) / 0.011);
        const k = 0.74 + 0.26 * edge;
        return k * (1 + rid * Math.sin(a * rn) * smooth((y - 1.62) / 0.04));
      },
    }),
    hd,
    undefined,
    { detail: 0.4 },
  );
  for (const sp of h.spikes ?? []) {
    const d = new THREE.Vector3(sp[0] * 7, 1, sp[2] * 7).normalize();
    const base: V3 = [sp[0], sp[1], sp[2]];
    const tip: V3 = [base[0] + d.x * sp[3], base[1] + d.y * sp[3] + 0.0, base[2] + d.z * sp[3]];
    P.add('matte', h.color, cylBetween(base, tip, sp[4], 0.0015, 6), hd, undefined, { detail: 0.4 });
  }
}

/** A band round the head at height y (thickness h), standing `grow` m off the skull. */
function band(P: HumanParts, color: number, y: number, h: number, grow = 0.006, group: PartGroup = 'matte'): void {
  const lv = (yy: number, g: number): LoftLevel => skullLevel(yy, g);
  P.add(group, color, loft([lv(y + h / 2, grow * 0.7), lv(y + h * 0.25, grow), lv(y - h * 0.25, grow), lv(y - h / 2, grow * 0.7)], { n: 30, step: 0 }), bone('head'));
}

/** Cloth panel: an open arc with gentle folds that grow toward the hem. */
function panel(P: HumanParts, color: number, lv: LoftLevel[], arc: [number, number], bind: Bind, amp: number, freq: number, phase = 0, n = 14, grow = 0, shade?: Shade, detail = 1, sheen = 0): void {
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
    undefined,
    { shade, detail, sheen },
  );
}

/** A rolled cuff round an arm: a fat ring at height y with a rounded profile, in `color`. */
function rolledCuff(P: HumanParts, side: 'L' | 'R', y: number, color: number, B: BodyOut, loose: number, thick = 0.05, group: PartGroup = 'matte'): void {
  const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
  const at = (yy: number, grow: number): LoftLevel => {
    const [rx, rz] = armAt(yy, B.build.arm);
    return { y: yy, rx: rx * loose + grow, rz: rz * loose + grow, cx: ax, cz: armBend(yy) };
  };
  const h = thick / 2;
  P.add(group, color, loft([at(y + h, 0.003), at(y + h * 0.7, 0.014), at(y - h * 0.4, 0.017), at(y - h, 0.008)], { n: 20, step: 0.006 }), armChain(side), undefined, { detail: 1 });
}

/** A rolled trouser cuff round a leg at height y. */
function legCuff(P: HumanParts, side: 'L' | 'R', y: number, rx: number, rz: number, color: number, thick = 0.05, flare = 0.012): void {
  const cx = (side === 'L' ? 1 : -1) * BODY.hipHalf;
  const h = thick / 2;
  P.add('matte', color, loft([{ y: y + h, rx: rx + 0.002, rz: rz + 0.002, cx }, { y: y + h * 0.6, rx: rx + flare, rz: rz + flare, cx }, { y: y - h * 0.5, rx: rx + flare * 1.2, rz: rz + flare * 1.2, cx }, { y: y - h, rx: rx + flare * 0.5, rz: rz + flare * 0.5, cx }], { n: 22, step: 0.006, capBottom: true }), legChain(side));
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
  /** No sole slab (sandals and geta carry their own). */
  noSole?: boolean;
  /** Dark shade of the upper near the sole (dirt, wet). */
  scuff?: number;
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

const SHOE_K = 17;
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
  if (!sp.noSole) P.add(sp.soleGroup ?? 'matte', sp.soleColor, ringLoft(soleSt, at), b, 'shoe', { detail: sp.soleGroup === 'gloss' ? 0 : 0.5 });
  const upSt = ts.map((t) => {
    const f = endRound(t);
    const hw = shoeW(t) * sp.halfW * f;
    const H = shoeH(t) * sp.collar * toeMul(sp, t) * Math.sqrt(f);
    return { z: shoeZ(sp, t), ring: domeRing(hw, sp.sole - 0.002, H + 0.002, 2.6, 22) };
  });
  P.add(sp.group, sp.upper, ringLoft(upSt, at), b, 'shoe', { detail: sp.group === 'gloss' ? 0 : 0.6, shade: sp.scuff ? (p, _n, c) => { c.multiplyScalar(1 - sp.scuff! * smooth((0.06 - p.y) / 0.05)); } : undefined });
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
// Shared dressing

/** An open shirt or jacket collar: a band round the back of the neck and two flaps lying on the chest. */
function collar(P: HumanParts, B: BodyOut, color: number, o: { y?: number; size?: number; stand?: number; open?: number } = {}): void {
  const y = o.y ?? 1.43;
  const k = o.size ?? 1;
  const stand = o.stand ?? 0.03;
  const open = o.open ?? 0.55;
  const bd = bone('chest');
  P.add(
    'matte',
    color,
    loft(
      [
        { y: y + 0.07 + stand, rx: 0.06 + 0.004 * k, rz: 0.06, cz: -0.006 },
        { y: y + 0.045, rx: 0.07 * k, rz: 0.068 * k, cz: -0.004 },
        { y: y + 0.01, rx: 0.104 * k, rz: 0.088 * k },
        { y: y - 0.012, rx: 0.12 * k, rz: 0.096 * k },
      ],
      { arc: [open, Math.PI * 2 - open * 2], n: 24, step: 0.01 },
    ),
    bd,
    undefined,
    { detail: 1 },
  );
  for (const s of [1, -1]) {
    const x = s * 0.056 * k;
    P.add('matte', color, boxGeo([0.052 * k, 0.05 * k, 0.0075], [x, y - 0.002, onTorso(B, x, y, 0.004)], [-0.62, 0, s * 0.5], 0.0032), bd, undefined, { detail: 1 });
  }
}

/** A row of round buttons down the front. */
function buttons(P: HumanParts, B: BodyOut, color: number, x: number, ys: readonly number[], r = 0.0072, group: PartGroup = 'gloss'): void {
  for (const y of ys) button(P, color, [x, y, onTorso(B, x, y, 0.002)], bone(y > 1.2 ? 'chest' : 'spine'), r, group);
}

/** A patch pocket with a stitched edge (a slightly darker thin frame). */
function patchPocket(P: HumanParts, B: BodyOut, color: number, x: number, y: number, w: number, h: number, flap = 0): void {
  const z = onTorso(B, x, y, 0.003);
  const bd = bone(y > 1.2 ? 'chest' : 'spine');
  P.add('matte', dark(color, 0.82), boxGeo([w + 0.006, h + 0.006, 0.006], [x, y, z], [-0.08, 0, 0], 0.0025), bd);
  P.add('matte', color, boxGeo([w, h, 0.0085], [x, y, z + 0.0012], [-0.08, 0, 0], 0.003), bd, undefined, { detail: 1 });
  if (flap > 0) P.add('matte', color, boxGeo([w + 0.004, flap, 0.0105], [x, y + h / 2 - flap * 0.2, z + 0.003], [-0.12, 0, 0], 0.0035), bd, undefined, { detail: 1 });
}

// ---------------------------------------------------------------------------------------------------------------------
// Variants

function nightCook(P: HumanParts, v: HumanVariant): void {
  const skin = 0xd2a07e;
  const jacket = 0xb2aea2;
  const apronC = 0xaeaa9e;
  const B = body(P, {
    trouser: 0x1d1d22,
    hemY: 0.2,
    legScale: 1.1,
    hem: [0.084, 0.09],
    shirt: jacket,
    sleeveEnd: 1.2,
    sleeveLoose: 1.15,
    skin,
    sock: 0xdcdcd4,
    build: { sh: 1.16, chest: 1.2, belly: 1.3, waist: 1.22, hip: 1.12, neck: 1.25, arm: 1.38 },
    head: { jaw: 1.14, chin: -0.002, brow: 1.2, nose: 1.1, cheek: 1.12, lips: 1.1, neck: 1.0 },
    curl: { L: 0.85, R: 0.8 },
    shirtShade: dirt(1.3, 0.12, { color: 0xb5a98a, amount: 0.25, scale: 14 }),
    trouserShade: dirt(0.5, 0.2),
  });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Trousers rolled once: a fat, lighter cuff with a turned up lining edge.
    legCuff(P, side, 0.215, 0.083, 0.088, 0x2f3138, 0.06, 0.012);
    P.add('matte', 0x555961, loft([{ y: 0.25, rx: 0.082, rz: 0.087, cx }, { y: 0.246, rx: 0.088, rz: 0.093, cx }, { y: 0.238, rx: 0.092, rz: 0.097, cx }], { n: 22, step: 0 }), legChain(side));
    const sp: ShoeSpec = { len: 0.285, halfW: 0.05, sole: 0.034, collar: 0.04, upper: 0xdad8cf, soleColor: 0xb8b8b0, group: 'matte', toe: 1.5, scuff: 0.25 };
    shoe(P, side, sp);
    // Rubber clog: toe vent holes on top and the side, a heel strap with a rivet.
    for (const dx of [-0.02, 0, 0.02]) P.add('matte', 0x2c3036, boxGeo([0.013, 0.006, 0.026], [cx + dx * 1.05, shoeTop(sp, 0.8) - 0.0005, shoeZ(sp, 0.8)], Z0), fb, undefined, { detail: 0 });
    for (const dz of [-0.03, 0, 0.03]) P.add('matte', 0x2c3036, ballGeo([0.0035, 0.0075, 0.0075], [cx + s * 0.047, 0.05, shoeZ(sp, 0.72) + dz], 8), fb, undefined, { detail: 0 });
    P.add('matte', 0xd0d0c8, loft([{ y: 0.075, rx: 0.052, rz: 0.04, cx, cz: -0.04 }, { y: 0.05, rx: 0.054, rz: 0.04, cx, cz: -0.04 }], { n: 16, step: 0, arc: [Math.PI * 0.55, Math.PI * 0.9] }), fb);
    P.add('gloss', 0x8a8d92, ballGeo([0.004, 0.004, 0.0025], [cx + s * 0.049, 0.062, -0.052], 6), fb, undefined, { detail: 0 });
  }
  // Collared jacket: open collar over a dark tee, a chest pocket and buttons.
  P.add('matte', 0x45454c, ballGeo([0.02, 0.022, 0.005], [0, 1.405, onTorso(B, 0, 1.405) - 0.0005], 10), bone('chest'), undefined, { detail: 0.6 });
  collar(P, B, jacket, { y: 1.43, size: 1.1, stand: 0.012, open: 0.5 });
  patchPocket(P, B, jacket, 0.082, 1.255, 0.055, 0.06);
  strap(P, dark(jacket, 0.8), [0, 1.34, onTorso(B, 0, 1.34, 0.002)], [0, 1.1, onTorso(B, 0, 1.1, 0.002)], 0.012, 0.004, bone('spine'));
  buttons(P, B, 0xe4dfd0, 0, [1.3, 1.22, 1.14], 0.0068, 'matte');
  // Waist apron: white, from the belt to mid shin, in two halves that swing with the legs; stained and dirtier at the hem.
  const Tt = B.torso;
  const apron: LoftLevel[] = [
    { y: 1.1, rx: Tt(1.1)[0] + 0.012, rz: Tt(1.1)[1] + 0.016 },
    { y: 1.0, rx: 0.19, rz: 0.158 },
    { y: 0.9, rx: 0.2, rz: 0.155 },
    { y: 0.62, rx: 0.206, rz: 0.165 },
    { y: 0.45, rx: 0.21, rz: 0.17 },
    { y: 0.29, rx: 0.212, rz: 0.172 },
  ];
  const apronShade = dirt(0.7, 0.18);
  panel(P, apronC, apron, [-0.3, 1.15], flapChain('coatFL', true), 0.014, 9, 0, 14, 0.003, apronShade, 1.35);
  panel(P, apronC, apron, [-0.85, 1.15], flapChain('coatFR', true), 0.014, 9, 1.3, 14, 0, apronShade, 1.35);
  // Waist tie round the belly, a knot at the front and two tails.
  P.add('matte', apronC, loft(levelsDown(1.11, 1.045, 0.014, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.024, rz: rz + 0.026 }; }), { n: 28, step: 0 }), bone('spine'), undefined, { detail: 1.2 });
  const kz = Tt(1.075)[1] + 0.034;
  P.add('matte', apronC, ballGeo([0.02, 0.016, 0.014], [-0.05, 1.07, kz], 10), bone('spine'));
  P.add('matte', apronC, ballGeo([0.011, 0.07, 0.006], [-0.06, 0.995, kz - 0.006], 8, [0.1, 0, 0.1]), bone('coatFR'));
  P.add('matte', apronC, ballGeo([0.011, 0.055, 0.006], [-0.035, 1.0, kz - 0.006], 8, [0.1, 0, -0.15]), bone('coatFR'));
  // Grey towel tucked in at the left hip, on its own bone (P2B-031: he takes it in his left hand to wipe a counter).
  P.add('matte', 0x8e8d8c, ballGeo([0.045, 0.1, 0.01], [0.17, 0.92, 0.12], 12, [0.05, 0.1, 0.12]), bone('towel'), undefined, { detail: 1.4, shade: dirt(1.0, 0.25) });
  P.add('matte', 0x76797c, ballGeo([0.04, 0.01, 0.011], [0.172, 0.82, 0.121], 10, [0.05, 0.1, 0.12]), bone('towel'));
  // Hair and the white towel headband (knotted at the side, with two tails).
  hair(P, { color: 0x15151a, crown: 0.026, volume: 0.007, front: 1.636, sideburn: 1.64, ear: 1.636, nape: 1.615 });
  band(P, 0xe2ded2, 1.634, 0.026, 0.0125);
  P.add('matte', 0xe2ded2, ballGeo([0.016, 0.014, 0.014], [0.093, 1.632, -0.02], 10), bone('head'));
  P.add('matte', 0xe2ded2, ballGeo([0.008, 0.04, 0.005], [0.104, 1.606, -0.04], 8, [0.15, 0.2, -0.4]), bone('head'));
  P.add('matte', 0xd8d4c8, ballGeo([0.008, 0.032, 0.005], [0.088, 1.61, -0.06], 8, [0.3, 0.3, -0.1]), bone('head'));
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function officer(P: HumanParts, v: HumanVariant): void {
  const navy = 0x141d42;
  const navyLight = 0x1d2a58;
  const B = body(P, {
    trouser: 0x1e2a55,
    hemY: 0.125,
    hem: [0.074, 0.085],
    shirt: navy,
    sleeveEnd: 0.945,
    sleeveLoose: 1.09,
    skin: 0xcc9674,
    build: { sh: 1.14, chest: 1.1, waist: 0.95, hip: 1.0, neck: 1.1, arm: 1.12 },
    head: { jaw: 1.1, chin: 0.003, brow: 1.1, nose: 1.05, cheek: 1.08, lips: 0.95, neck: 1.0 },
    curl: { L: 0.45, R: 0.45 },
    shirtShade: dirt(0, 0),
  });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.275, halfW: 0.047, sole: 0.02, collar: 0.07, upper: 0x0c0c10, soleColor: 0x1c1b1d, group: 'gloss' };
    shoe(P, side, sp);
    const fbo = bone(side === 'L' ? 'footL' : 'footR');
    // Polished toe cap and heel counter, a welt line round the sole, laces.
    P.add('gloss', 0x5f6272, boxGeo([0.034, 0.005, 0.05], [cx, shoeTop(sp, 0.8) + 0.0005, shoeZ(sp, 0.8)], [-0.28, 0, 0]), fbo, undefined, { detail: 0 });
    P.add('gloss', 0x4a4c5a, boxGeo([0.05, 0.02, 0.005], [cx, 0.04, shoeZ(sp, 0.0) - 0.001]), fbo, undefined, { detail: 0 });
    soleBand(P, side, sp, 0x2a2a2e, 0.018, 0.026, 'gloss');
    for (let i = 0; i < 3; i++) P.add('matte', 0xa2a3aa, boxGeo([0.052, 0.005, 0.007], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.0005, shoeZ(sp, 0.32 + i * 0.07)]), fbo, undefined, { detail: 0 });
    // Thin light stripe down the outside seam, trouser creases at the knee and a break over the shoe.
    const stripe: LoftLevel[] = levelsDown(0.99, 0.14, 0.04, (y) => {
      const [rx, rz] = legAt(y);
      const hem = smooth((0.5 - y) / 0.28);
      return { y, rx: lerp(rx, 0.074, hem) + 0.0028, rz: lerp(rz, 0.085, hem) + 0.0028, cx };
    });
    P.add('matte', 0xc3cce2, loft(stripe, { n: 2, arc: [s * (Math.PI / 2 - 0.07), 0.14 * s], step: 0 }), legChain(side), undefined, { detail: 0.3 });
    legCuff(P, side, 0.135, 0.074, 0.085, 0x1e2a55, 0.02, 0.004);
  }
  // Jacket skirt over the hips, belt with a buckle, pouches and a holster, baton.
  const Tt = B.torso;
  P.add('matte', navy, loft([{ y: 1.06, rx: Tt(1.06)[0] + 0.006, rz: Tt(1.06)[1] + 0.006 }, { y: 0.98, rx: 0.176, rz: 0.114 }, { y: 0.9, rx: 0.19, rz: 0.124 }, { y: 0.84, rx: 0.194, rz: 0.13 }], { n: 28, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true });
  P.add('gloss', 0x151519, loft(levelsDown(1.06, 0.995, 0.0135, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.018, rz: rz + 0.02 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0xc0c3c9, boxGeo([0.04, 0.034, 0.008], [0, 1.027, Tt(1.027)[1] + 0.022], Z0, 0.004), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x121216, boxGeo([0.03, 0.022, 0.006], [0, 1.027, Tt(1.027)[1] + 0.027], Z0, 0.003), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1b1f, boxGeo([0.05, 0.16, 0.085], [-0.185, 0.93, 0.0], Z0, 0.02), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1b1f, boxGeo([0.04, 0.075, 0.06], [0.178, 0.99, 0.03], Z0, 0.014), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1b1f, boxGeo([0.035, 0.07, 0.05], [0.12, 0.99, 0.085], Z0, 0.012), bone('pelvis'), undefined, { detail: 0 });
  P.add('matte', 0x1b1b1f, cylGeo(0.015, 0.015, 0.3, [0.19, 0.86, -0.03], [0.08, 0, 0.05], 10), bone('pelvis'), undefined, { detail: 0 });
  // White shirt and black tie between the lapels; lapels, collar, pockets with brass buttons, the cross strap.
  P.add('matte', 0x9a9aa8, ballGeo([0.015, 0.04, 0.006], [0, 1.395, onTorso(B, 0, 1.395) - 0.002], 10), bone('chest'), undefined, { detail: 0.6 });
  collar(P, B, 0xb0b0bc, { y: 1.44, size: 0.62, stand: 0.012, open: 0.55 });
  P.add('matte', navyLight, loft([{ y: 1.52, rx: 0.07, rz: 0.066, cz: -0.004 }, { y: 1.47, rx: 0.088, rz: 0.078 }, { y: 1.42, rx: 0.13, rz: 0.098 }], { arc: [0.7, Math.PI * 2 - 1.4], n: 22, step: 0.01 }), bone('chest'), undefined, { detail: 1 });
  strap(P, 0x14141a, [0, 1.44, onTorso(B, 0, 1.44, 0.004)], [0, 1.22, onTorso(B, 0, 1.22, 0.004)], 0.02, 0.006, bone('chest'));
  P.add('matte', 0x14141a, ballGeo([0.011, 0.01, 0.008], [0, 1.445, onTorso(B, 0, 1.445, 0.006)], 8), bone('chest'));
  for (const s of [1, -1]) {
    const x = s * 0.074;
    P.add('matte', navyLight, boxGeo([0.044, 0.11, 0.009], [x, 1.375, onTorso(B, x, 1.375, 0.004)], [-0.1, 0, s * 0.5], 0.003), bone('chest'), undefined, { detail: 1 });
    const px = s * 0.092;
    patchPocket(P, B, navy, px, 1.255, 0.064, 0.058, 0.026);
    button(P, 0xc9a24a, [px, 1.272, onTorso(B, px, 1.272, 0.008)], bone('chest'), 0.0058);
    // Epaulettes lie on the shoulder slope (centre on the sleeve top, tilted to the slope), with a brass stud.
    const ex = 0.158;
    const y0 = shoulderTop(B, ex - 0.035, 1.09);
    const y1 = shoulderTop(B, ex + 0.035, 1.09);
    const tilt = Math.atan2(y1 - y0, 0.07);
    const ey = (y0 + y1) / 2 + 0.002;
    P.add('matte', navyLight, boxGeo([0.075, 0.012, 0.1], [s * ex, ey, 0.0], [0, 0, s * tilt], 0.005), bone('chest'), undefined, { detail: 1 });
    button(P, 0xc9a24a, [s * (ex + 0.012), ey + 0.007 - tilt * 0.012, 0.03], bone('chest'), 0.0055);
  }
  buttons(P, B, 0xc9a24a, 0, [1.31, 1.23, 1.15, 1.07], 0.0075);
  // The cross strap follows the curve of the chest in three pieces (one straight bar would sink into the jacket and only its
  // top end would poke out as a black block).
  for (let i = 0; i < 3; i++) {
    const pt = (k: number): V3 => {
      const x = lerp(-0.115, 0.12, k);
      const y = lerp(1.41, 1.07, k);
      return [x, y, onTorso(B, x, y, 0.008)];
    };
    strap(P, 0x131318, pt(i / 3), pt((i + 1) / 3 + 0.01), 0.03, 0.009, bone('chest'), 'gloss');
  }
  // Cuffs: a white shirt cuff and a jacket cuff strap with a stud.
  for (const side of ['L', 'R'] as const) {
    const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
    const at = (y: number, g: number): LoftLevel => { const [rx, rz] = armAt(y, B.build.arm); return { y, rx: rx * 1.03 + g, rz: rz * 1.03 + g, cx: ax, cz: armBend(y) }; };
    P.add('matte', 0xe8e8ef, loft([at(0.958, 0.0), at(0.944, 0.004), at(0.915, 0.004), at(0.9, 0.0)], { n: 18, step: 0 }), armChain(side), undefined, { detail: 0.6 });
    P.add('matte', navy, loft([{ ...at(1.0, 0), rx: at(1.0, 0).rx * 1.07 + 0.006, rz: at(1.0, 0).rz * 1.07 + 0.006 }, { ...at(0.972, 0), rx: at(0.972, 0).rx * 1.08 + 0.009, rz: at(0.972, 0).rz * 1.08 + 0.009 }, { ...at(0.95, 0), rx: at(0.95, 0).rx * 1.08 + 0.006, rz: at(0.95, 0).rz * 1.08 + 0.006 }], { n: 18, step: 0 }), armChain(side), undefined, { detail: 1 });
    button(P, 0xc9a24a, [ax + (side === 'L' ? 1 : -1) * 0.052, 0.975, 0.01], armChain(side), 0.0055);
  }
  // Cap with a flared top, band, glossy peak and a badge.
  hair(P, { color: 0x1a1410, crown: 0.0, volume: -0.002, front: 1.64, sideburn: 1.572, ear: 1.598, nape: 1.545, grow: 0.004, n: 24 });
  P.add(
    'matte',
    navy,
    loft([{ y: 1.628, rx: 0.099, rz: 0.113 }, { y: 1.648, rx: 0.1, rz: 0.114 }, { y: 1.668, rx: 0.103, rz: 0.118 }, { y: 1.685, rx: 0.112, rz: 0.126 }, { y: 1.69, rx: 0.114, rz: 0.128 }], { n: 32, step: 0.008, capBottom: true, domeTop: 0.006 }),
    bone('head'),
    undefined,
    { detail: 1 },
  );
  P.add('matte', 0x151c3a, loft([{ y: 1.662, rx: 0.1, rz: 0.115 }, { y: 1.646, rx: 0.1, rz: 0.115 }, { y: 1.63, rx: 0.099, rz: 0.113 }], { n: 32, step: 0 }), bone('head'));
  band(P, 0xc9ced8, 1.641, 0.012, 0.012);
  P.add('gloss', 0x0d1120, ballGeo([0.058, 0.0026, 0.04], [0, 1.633, 0.14], 14, [0.16, 0, 0]), bone('head'), undefined, { detail: 0 });
  P.add('gloss', 0xc9a24a, ballGeo([0.011, 0.012, 0.005], [0, 1.664, 0.1215], 10, [-0.12, 0, 0]), bone('head'), undefined, { detail: 0 });
  P.add('gloss', 0x151a30, ballGeo([0.0062, 0.0068, 0.0055], [0, 1.664, 0.1225], 8), bone('head'), undefined, { detail: 0 });
  void v;
}

function mori(P: HumanParts, v: HumanVariant): void {
  const coat = 0x64543f;
  const coatDark = 0x594b3a;
  const skin = 0xc2906f;
  const B = body(P, {
    trouser: 0x27262b,
    hemY: 0.125,
    hem: [0.074, 0.084],
    shirt: coat,
    sleeve: coat,
    sleeveEnd: 0.88,
    sleeveLoose: 1.16,
    skin,
    build: { sh: 0.94, chest: 0.92, waist: 0.86, hip: 0.92, neck: 0.9, arm: 0.88 },
    head: { jaw: 0.96, chin: -0.002, brow: 1.0, nose: 1.12, cheek: 0.92, lips: 0.88, ear: 1.05, hollow: 1, neck: 0.95 },
    curl: { L: 0.45, R: 0.75 },
    shirtShade: dirt(1.1, 0.1),
    shirtDetail: 1.2,
    trouserShade: dirt(0.5, 0.15),
  });
  for (const side of ['L', 'R'] as const) {
    const sp: ShoeSpec = { len: 0.27, halfW: 0.046, sole: 0.02, collar: 0.072, upper: 0x5c3a22, soleColor: 0x2b1d14, group: 'gloss', soleGroup: 'matte' };
    shoe(P, side, sp);
    const cx = side === 'L' ? BODY.hipHalf : -BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    P.add('gloss', 0xa0683d, boxGeo([0.034, 0.005, 0.05], [cx, shoeTop(sp, 0.8) + 0.0005, shoeZ(sp, 0.8)], [-0.28, 0, 0]), fb, undefined, { detail: 0 });
    soleBand(P, side, sp, 0x1f150e, 0.014, 0.022, 'matte');
    for (let i = 0; i < 3; i++) P.add('matte', 0x1d140d, boxGeo([0.05, 0.005, 0.007], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.0005, shoeZ(sp, 0.32 + i * 0.07)]), fb, undefined, { detail: 0 });
    legCuff(P, side, 0.135, 0.074, 0.084, 0x27262b, 0.025, 0.006);
  }
  // Long coat: a body to the hip and four panels to mid calf that drape and sway. The front is open on a dark waistcoat belt.
  const lv: LoftLevel[] = [
    { y: 1.0, rx: 0.182, rz: 0.128 },
    { y: 0.9, rx: 0.2, rz: 0.142 },
    { y: 0.76, rx: 0.218, rz: 0.152 },
    { y: 0.58, rx: 0.232, rz: 0.16 },
    { y: 0.42, rx: 0.246, rz: 0.17 },
    { y: 0.3, rx: 0.254, rz: 0.176 },
  ];
  const coatShade = dirt(0.9, 0.15);
  panel(P, coat, lv, [0.3, 1.46], longFlapChain('coatFL'), 0.02, 7, 0, 14, 0, coatShade, 1.2);
  panel(P, coat, lv, [-1.76, 1.46], longFlapChain('coatFR'), 0.02, 7, 2.1, 14, 0.002, coatShade, 1.2);
  panel(P, coatDark, lv, [Math.PI / 2 + 0.1, 1.32], longFlapChain('coatBL'), 0.022, 6, 0.7, 12, 0.003, coatShade, 1.2);
  panel(P, coatDark, lv, [-Math.PI + 0.1, 1.32], longFlapChain('coatBR'), 0.022, 6, 1.9, 12, 0.003, coatShade, 1.2);
  // Belt of the trousers between the panels, with a buckle.
  P.add('matte', 0x4a3426, loft(levelsDown(1.06, 0.99, 0.0175, (y) => { const [rx, rz] = B.torso(y); return { y, rx: rx + 0.004, rz: rz + 0.004 }; }), { n: 26, step: 0 }), bone('pelvis'), undefined, { detail: 0.4 });
  P.add('gloss', 0x9a9a98, boxGeo([0.03, 0.026, 0.008], [0, 1.025, B.torso(1.025)[1] + 0.008], Z0, 0.004), bone('pelvis'), undefined, { detail: 0 });
  // Shirt and a loose dark tie in the V of the coat, big lapels, the collar turned up, two brown buttons, cuff straps.
  P.add('matte', 0x8c8474, ballGeo([0.024, 0.04, 0.007], [0, 1.375, onTorso(B, 0, 1.375) - 0.002], 10), bone('chest'), undefined, { detail: 0.8 });
  // The tie starts well below the chin (the head is bowed over the notebook): a knot at the collar line, then the blade.
  strap(P, 0x101012, [0.004, 1.395, onTorso(B, 0, 1.395, 0.004)], [-0.012, 1.14, onTorso(B, 0, 1.14, 0.004)], 0.022, 0.007, bone('chest'));
  P.add('matte', 0x17171a, ballGeo([0.012, 0.011, 0.008], [0.004, 1.398, onTorso(B, 0, 1.398, 0.006)], 8), bone('chest'));
  P.add('matte', 0x17171a, ballGeo([0.016, 0.01, 0.007], [-0.012, 1.14, onTorso(B, 0, 1.14, 0.005)], 8), bone('chest'));
  for (const s of [1, -1]) {
    const x = s * 0.092;
    P.add('matte', 0x5e5348, boxGeo([0.058, 0.16, 0.012], [x, 1.34, onTorso(B, x, 1.34, 0.005)], [-0.1, 0, s * 0.45], 0.004), bone('chest'), undefined, { detail: 1.2 });
  }
  P.add(
    'matte',
    0x65594c,
    loft([{ y: 1.405, rx: 0.138, rz: 0.108 }, { y: 1.465, rx: 0.112, rz: 0.094 }, { y: 1.49, rx: 0.104, rz: 0.096, cz: -0.01 }, { y: 1.505, rx: 0.1, rz: 0.094, cz: -0.012 }], { arc: [0.9, Math.PI * 2 - 1.8], n: 24, step: 0.012 }),
    bone('chest'),
    undefined,
    { detail: 1.4 },
  );
  P.add('matte', 0x65594c, boxGeo([0.075, 0.11, 0.012], [0.07, 1.455, onTorso(B, 0.07, 1.455, 0.003)], [-0.5, 0.2, 0.45], 0.005), bone('chest'), undefined, { detail: 1.2 });
  P.add('matte', 0x65594c, boxGeo([0.075, 0.11, 0.012], [-0.07, 1.455, onTorso(B, -0.07, 1.455, 0.003)], [-0.5, -0.2, -0.45], 0.005), bone('chest'), undefined, { detail: 1.2 });
  for (const y of [1.2, 1.1]) button(P, 0x2a2018, [-0.05, y, onTorso(B, -0.05, y, 0.003)], bone('chest'), 0.0105, 'gloss');
  strap(P, 0x6e6254, [-0.16, 1.2, onTorso(B, -0.16, 1.2) - 0.02], [-0.14, 1.05, onTorso(B, -0.14, 1.05) - 0.03], 0.02, 0.006, bone('spine'));
  for (const side of ['L', 'R'] as const) {
    const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
    const s = side === 'L' ? 1 : -1;
    const at = (y: number): LoftLevel => { const [rx, rz] = armAt(y, B.build.arm); return { y, rx: rx * 1.16 + 0.011, rz: rz * 1.16 + 0.011, cx: ax, cz: armBend(y) }; };
    P.add('matte', coat, loft([at(0.99), at(0.96), at(0.93)], { n: 18, step: 0 }), armChain(side), undefined, { detail: 1.3 });
    P.add('matte', 0x5e5348, boxGeo([0.03, 0.02, 0.008], [ax + s * 0.0, 0.965, armAt(0.965, 0.92)[1] * 1.2 + 0.012], Z0, 0.003), armChain(side));
    button(P, 0x2a2018, [ax + s * 0.001, 0.965, armAt(0.965, 0.92)[1] * 1.2 + 0.018], armChain(side), 0.0068, 'gloss');
  }
  // Hair: swept back, grey, with a lock falling on the forehead. No hat (the character sheet shows none).
  hair(P, { color: 0x6c6a68, crown: 0.022, volume: 0.008, front: 1.632, sideburn: 1.578, ear: 1.598, nape: 1.56, ridge: 0.035, ridges: 11, grow: 0.006 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function sweeper(P: HumanParts, v: HumanVariant): void {
  const yellow = 0xa27a10;
  const yellowDark = 0x84620c;
  const skin = 0xb98562;
  const B = body(P, {
    trouser: yellow,
    hemY: 0.34,
    legRows: [
      [0.99, 0.095, 0.1],
      [0.93, 0.115, 0.122],
      [0.85, 0.122, 0.128],
      [0.72, 0.118, 0.122],
      [0.56, 0.108, 0.112],
      [0.47, 0.104, 0.11],
      [0.4, 0.102, 0.108],
      [0.34, 0.1, 0.106],
    ],
    shirt: yellow,
    sleeve: yellow,
    sleeveEnd: 1.2,
    sleeveLoose: 1.22,
    skin,
    build: { sh: 1.22, chest: 1.22, belly: 0.7, waist: 1.2, hip: 1.15, neck: 1.2, arm: 1.5 },
    head: { jaw: 1.14, chin: 0.0, brow: 1.1, nose: 1.15, cheek: 1.1, lips: 1.05, hollow: 0.2, neck: 1.1 },
    curl: { L: 0.55, R: 0.75 },
    shirtShade: dirt(1.3, 0.12),
    trouserShade: dirt(0.7, 0.2),
    shirtDetail: 1.25,
    trouserDetail: 1.25,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.29, halfW: 0.052, sole: 0.034, collar: 0.08, upper: 0x2f7d3f, soleColor: 0x161616, group: 'gloss', soleGroup: 'matte', scuff: 0.3 };
    shoe(P, side, sp);
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Boot shaft up to under the trouser hem (it pokes out), with a flared rim and a thick lugged sole edge.
    P.add('gloss', 0x2f7d3f, loft([{ y: 0.39, rx: 0.08, rz: 0.084, cx }, { y: 0.3, rx: 0.07, rz: 0.075, cx }, { y: 0.2, rx: 0.061, rz: 0.067, cx }, { y: 0.1, rx: 0.053, rz: 0.062, cx }, { y: 0.07, rx: 0.046, rz: 0.057, cx }], { n: 18, step: 0.04, domeBottom: 0.01, capTop: true }), legChain(side), undefined, { detail: 0 });
    P.add('gloss', 0x25652f, loft([{ y: 0.396, rx: 0.08, rz: 0.084, cx }, { y: 0.392, rx: 0.085, rz: 0.089, cx }, { y: 0.376, rx: 0.085, rz: 0.089, cx }, { y: 0.37, rx: 0.081, rz: 0.085, cx }], { n: 22, step: 0 }), legChain(side), undefined, { detail: 0 });
    soleBand(P, side, sp, 0x1d1d1d, 0.0, 0.016, 'matte');
    for (let i = 0; i < 3; i++) {
      const t = 0.18 + i * 0.3;
      for (const sd of [-1, 1]) P.add('matte', 0x101010, boxGeo([0.008, 0.02, 0.016], [cx + sd * (shoeW(t) * sp.halfW + 0.004) * endRound(t), 0.012, shoeZ(sp, t)], Z0, 0.003), fb, undefined, { detail: 0 });
    }
    // Trousers bunch over the boots: a baggy gathered cuff.
    legCuff(P, side, 0.355, 0.1, 0.106, yellowDark, 0.05, 0.016);
  }
  // Rain jacket to the hip, hood bunched at the neck with drawstrings, zip, flap pockets with snaps.
  P.add('matte', yellow, loft([{ y: 1.08, rx: Tt(1.08)[0] + 0.01, rz: Tt(1.08)[1] + 0.01 }, { y: 1.0, rx: 0.2, rz: 0.14 }, { y: 0.92, rx: 0.218, rz: 0.15 }, { y: 0.85, rx: 0.222, rz: 0.152 }], { n: 28, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1.5, shade: dirt(1.0, 0.2, { color: 0x8a6a14, amount: 0.3, scale: 12, seed: 7 }) });
  P.add('matte', yellowDark, loft([{ y: 0.855, rx: 0.222, rz: 0.152 }, { y: 0.84, rx: 0.224, rz: 0.154 }, { y: 0.825, rx: 0.222, rz: 0.152 }], { n: 28, step: 0 }), bone('pelvis'));
  P.add('matte', yellow, loft([{ y: 1.43, rx: 0.1, rz: 0.088, cz: -0.012 }, { y: 1.47, rx: 0.115, rz: 0.1, cz: -0.02 }, { y: 1.52, rx: 0.09, rz: 0.088, cz: -0.012 }], { arc: [0.4, Math.PI * 2 - 0.8], n: 24, step: 0.01 }), bone('chest'), undefined, { detail: 1.3 });
  P.add('matte', yellow, ballGeo([0.09, 0.052, 0.058], [0, 1.465, -0.074], 16, [0.35, 0, 0]), bone('chest'), undefined, { detail: 1.3 });
  P.add('matte', yellowDark, ballGeo([0.075, 0.03, 0.04], [0, 1.45, -0.095], 14, [0.5, 0, 0]), bone('chest'), undefined, { detail: 1.3 });
  for (const s of [1, -1]) {
    P.add('matte', 0x6e5a14, ballGeo([0.0035, 0.02, 0.0035], [s * 0.035, 1.35, onTorso(B, s * 0.035, 1.35, 0.009)], 6), bone('chest'), undefined, { detail: 0 });
    P.add('matte', 0xcfcabc, ballGeo([0.0035, 0.016, 0.0035], [s * 0.04, 1.3, onTorso(B, s * 0.04, 1.3, 0.012)], 6), bone('chest'), undefined, { detail: 0 });
  }
  P.add('matte', 0x141414, boxGeo([0.006, 0.36, 0.007], [0, 1.18, onTorso(B, 0, 1.18, 0.005)], Z0, 0.002), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x8a8c8e, boxGeo([0.016, 0.02, 0.01], [0, 1.362, onTorso(B, 0, 1.362, 0.007)], Z0, 0.003), bone('chest'), undefined, { detail: 0 });
  for (const s of [1, -1]) {
    const x = s * 0.115;
    const z = onTorso(B, x, 1.1, 0.004);
    P.add('matte', yellowDark, boxGeo([0.085, 0.07, 0.012], [x, 1.1, z], [-0.1, 0, 0], 0.004), bone('spine'), undefined, { detail: 1.5 });
    P.add('matte', yellow, boxGeo([0.09, 0.036, 0.016], [x, 1.125, z + 0.003], [-0.16, 0, 0], 0.005), bone('spine'), undefined, { detail: 1.5 });
    button(P, 0x8a8c8e, [x, 1.112, z + 0.012], bone('spine'), 0.0075);
    // Rolled sleeve.
    rolledCuff(P, s === 1 ? 'L' : 'R', 1.215, yellowDark, B, 1.22, 0.06);
  }
  // Rubber strap with a buckle at the waist.
  P.add('matte', 0x5c5f63, boxGeo([0.1, 0.016, 0.012], [0, 0.99, onTorso(B, 0, 0.99, 0.03)], Z0, 0.005), bone('pelvis'));
  // Hair: short, grey, with sideburns; no hat (the character sheet shows a hood, bunched behind the neck).
  hair(P, { color: 0x9a9894, crown: 0.026, volume: 0.005, front: 1.636, sideburn: 1.58, ear: 1.6, nape: 1.545, ridge: 0.02, ridges: 10 });
  // Hose coil over the left forearm (the fist rests on the hip over it): a helix of three turns round the arm.
  const coil: V3[] = [];
  for (let i = 0; i <= 30; i++) {
    const a = (i / 30) * Math.PI * 6 + 0.6;
    coil.push([BODY.shoulderX + 0.108 * Math.cos(a), 1.05 - 0.115 * (i / 30), 0.108 * Math.sin(a)]);
  }
  P.add('matte', 0x23643a, tubeGeo(coil, 0.0135, 54, 6), armChain('L'), undefined, { detail: 0.6 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function shopkeeper(P: HumanParts, v: HumanVariant): void {
  const jinbei = 0x262a36;
  const skin = 0xd0a07e;
  const B = body(P, {
    trouser: 0x2a2d3b,
    hemY: 0.17,
    legRows: [
      [0.99, 0.092, 0.098],
      [0.93, 0.112, 0.118],
      [0.85, 0.12, 0.124],
      [0.72, 0.114, 0.114],
      [0.58, 0.104, 0.1],
      [0.47, 0.095, 0.092],
      [0.36, 0.085, 0.082],
      [0.25, 0.073, 0.072],
      [0.17, 0.068, 0.07],
    ],
    shirt: jinbei,
    sleeve: jinbei,
    sleeveEnd: 1.18,
    sleeveLoose: 1.14,
    skin,
    sock: skin,
    build: { sh: 0.86, chest: 0.84, waist: 0.88, hip: 0.92, neck: 0.85, arm: 0.84 },
    head: { jaw: 0.86, chin: 0.002, brow: 1.0, nose: 1.0, cheek: 0.9, lips: 0.8, ear: 1.2, hollow: 1, neck: 0.85 },
    curl: { L: 0.85, R: 0.95 },
    shirtShade: dirt(1.3, 0.1),
    shirtDetail: 1.2,
    trouserShade: dirt(0.7, 0.12),
    trouserDetail: 1.1,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Bare foot on a wooden geta: a plank on two teeth, a thong strap and toes.
    const sp: ShoeSpec = { len: 0.27, halfW: 0.04, sole: 0.036, collar: 0.036, upper: skin, soleColor: 0x6a4a28, group: 'matte', noSole: true };
    shoe(P, side, sp);
    P.add('matte', 0x7a5a34, boxGeo([0.1, 0.014, 0.275], [cx, 0.029, 0.065], Z0, 0.005), fb, 'shoe', { detail: 0.8 });
    P.add('matte', 0x5a3e22, boxGeo([0.1, 0.024, 0.03], [cx, 0.012, -0.012], Z0, 0.006), fb, undefined, { detail: 0.8 });
    P.add('matte', 0x5a3e22, boxGeo([0.1, 0.024, 0.03], [cx, 0.012, 0.16], Z0, 0.006), fb, undefined, { detail: 0.8 });
    for (const [i, w] of [0.0125, 0.0105, 0.0095, 0.0088, 0.008].entries()) P.add('matte', skin, ballGeo([w, 0.0075, 0.0135 - i * 0.0007], [cx - s * 0.0335 + s * i * 0.0148, 0.046, shoeZ(sp, 0.99) + 0.003 - i * 0.002], 8), fb, undefined, { detail: 0.3 });
    P.add('matte', 0x1d1c24, boxGeo([0.1, 0.007, 0.02], [cx, shoeTop(sp, 0.42) + 0.0015, shoeZ(sp, 0.42)], [0.12, 0, 0], 0.003), fb, undefined, { detail: 0.6 });
    P.add('matte', 0x1d1c24, boxGeo([0.008, 0.026, 0.008], [cx, 0.05, shoeZ(sp, 0.82)], [0.5, 0, 0], 0.003), fb, undefined, { detail: 0.6 });
    legCuff(P, side, 0.19, 0.068, 0.07, 0x34374a, 0.03, 0.012);
  }
  // Jinbei top: crossed collars (left over right), a white undershirt and chest in the V, a sash with a knot and two tails.
  P.add('matte', 0xa89f8e, ballGeo([0.014, 0.03, 0.006], [0, 1.4, onTorso(B, 0, 1.4) - 0.002], 10), bone('chest'), undefined, { detail: 1 });
  
  const A: V3 = [0.075, 1.455, onTorso(B, 0.075, 1.455, 0.005)];
  const A2: V3 = [-0.045, 1.09, onTorso(B, -0.045, 1.09, 0.005)];
  const Bp: V3 = [-0.075, 1.455, onTorso(B, -0.075, 1.455, 0.004)];
  const B2: V3 = [0.05, 1.09, onTorso(B, 0.05, 1.09, 0.004)];
  strap(P, 0x383d52, Bp, B2, 0.04, 0.008, bone('chest'));
  strap(P, 0x30354a, A, A2, 0.042, 0.011, bone('chest'));
  P.add('matte', jinbei, loft([{ y: 1.5, rx: 0.062, rz: 0.06, cz: -0.006 }, { y: 1.46, rx: 0.078, rz: 0.072 }, { y: 1.42, rx: 0.12, rz: 0.09 }], { arc: [0.9, Math.PI * 2 - 1.8], n: 22, step: 0.01 }), bone('chest'), undefined, { detail: 1.4 });
  // Jacket skirt to the hip, and the brown sash.
  P.add('matte', jinbei, loft([{ y: 1.06, rx: Tt(1.06)[0] + 0.008, rz: Tt(1.06)[1] + 0.008 }, { y: 0.96, rx: 0.17, rz: 0.112 }, { y: 0.88, rx: 0.19, rz: 0.12 }, { y: 0.82, rx: 0.192, rz: 0.124 }], { n: 26, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1.6, shade: dirt(0.9, 0.12, { color: 0x6a4a2a, amount: 0.5, scale: 9, seed: 4 }) });
  P.add('matte', 0x6e4c2c, loft(levelsDown(1.11, 1.01, 0.0167, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.02, rz: rz + 0.022 }; }), { n: 26, step: 0 }), bone('spine'), undefined, { detail: 1.3 });
  const kz = Tt(1.06)[1] + 0.03;
  P.add('matte', 0x6e4c2c, ballGeo([0.021, 0.019, 0.016], [0.07, 1.06, kz], 10), bone('spine'), undefined, { detail: 1.3 });
  P.add('matte', 0x6e4c2c, ballGeo([0.01, 0.075, 0.006], [0.082, 0.98, kz - 0.006], 8, [0.1, 0, 0.12]), bone('coatFL'), undefined, { detail: 1.3 });
  P.add('matte', 0x6e4c2c, ballGeo([0.01, 0.06, 0.006], [0.058, 0.99, kz - 0.006], 8, [0.1, 0, -0.1]), bone('coatFL'), undefined, { detail: 1.3 });
  // Short apron under the sash: brown, stained.
  panel(P, 0x6a4a2c, [{ y: 1.02, rx: 0.17, rz: 0.12 }, { y: 0.9, rx: 0.19, rz: 0.134 }, { y: 0.72, rx: 0.2, rz: 0.14 }, { y: 0.56, rx: 0.2, rz: 0.14 }], [-0.7, 1.4], flapChain('coatFR'), 0.012, 8, 0.4, 12, 0.003, dirt(0.8, 0.2), 1.15);
  // White lining of the rolled sleeves.
  for (const side of ['L', 'R'] as const) rolledCuff(P, side, 1.205, 0xd9d1bf, B, 1.14, 0.05);
  // Hair swept back, white eyebrows and moustache are painted; a white towel headband.
  hair(P, { color: 0xdedcd6, crown: 0.022, volume: 0.01, front: 1.638, sideburn: 1.58, ear: 1.595, nape: 1.5, ridge: 0.04, ridges: 12, grow: 0.006 });
  band(P, 0xeae7dc, 1.632, 0.03, 0.01);
  P.add('matte', 0xeae7dc, ballGeo([0.015, 0.013, 0.013], [-0.092, 1.63, 0.0], 10), bone('head'));
  P.add('matte', 0xeae7dc, ballGeo([0.007, 0.03, 0.005], [-0.1, 1.605, -0.015], 8, [0.1, 0, 0.4]), bone('head'));
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function jogger(P: HumanParts, v: HumanVariant): void {
  const tee = 0xe8651f;
  const skin = 0xa8774f;
  const B = body(P, {
    trouser: 0x131419,
    hemY: 0.13,
    legScale: 0.84,
    shirt: tee,
    sleeve: tee,
    sleeveEnd: 1.3,
    sleeveLoose: 1.06,
    skin,
    sock: 0x131419,
    build: { sh: 1.04, chest: 1.0, waist: 0.88, hip: 0.92, neck: 1.0, arm: 1.12 },
    head: { jaw: 1.04, chin: 0.003, brow: 1.0, nose: 1.0, cheek: 1.05, lips: 1.0, neck: 0.95 },
    curl: { L: 1.0, R: 1.0 },
    shirtShade: dirt(0, 0),
    shirtDetail: 1.0,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const sp: ShoeSpec = { len: 0.28, halfW: 0.047, sole: 0.034, collar: 0.075, upper: 0xe4e2dc, soleColor: 0xd6d0be, group: 'matte' };
    shoe(P, side, sp);
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Dark midsole line, laces, orange overlays, a heel tab, reflective side strips (the third draw group).
    soleBand(P, side, sp, 0x30343a, 0.012, 0.019);
    for (let i = 0; i < 5; i++) P.add('matte', 0xdad9d4, boxGeo([0.05, 0.005, 0.007], [cx, shoeTop(sp, 0.34 + i * 0.055) + 0.0005, shoeZ(sp, 0.34 + i * 0.055)]), fb, undefined, { detail: 0 });
    P.add('matte', 0xe8651f, boxGeo([0.006, 0.026, 0.09], [cx + s * 0.044, 0.062, 0.02], [0, 0, 0], 0.002), fb, undefined, { detail: 0 });
    P.add('matte', 0x23252b, ballGeo([0.03, 0.02, 0.026], [cx, shoeTop(sp, 0.86) - 0.004, shoeZ(sp, 0.86)], 12), fb, undefined, { detail: 0 });
    P.add('fx', 0xd8dfe8, boxGeo([0.006, 0.024, 0.1], [cx + s * 0.0455, 0.066, 0.02], Z0, 0.002), fb, undefined, { detail: 0 });
    P.add('fx', 0xd8dfe8, boxGeo([0.054, 0.03, 0.007], [cx, 0.064, -0.067], Z0, 0.003), fb, undefined, { detail: 0 });
    // Tight ankle cuff of the leggings.
    legCuff(P, side, 0.15, 0.047, 0.051, 0x1d1f26, 0.02, 0.003);
    // Reflective strips down the outside of each leg: a long diagonal on the thigh and a calf stripe.
    const stripe: LoftLevel[] = levelsDown(0.52, 0.2, 0.04, (y) => {
      const [rx, rz] = legAt(y);
      return { y, rx: (rx + 0.003) * 0.84, rz: (rz + 0.003) * 0.84, cx };
    });
    P.add('fx', 0xd8dfe8, loft(stripe, { n: 2, arc: [s * (Math.PI / 2 - 0.1), 0.2 * s], step: 0 }), legChain(side), undefined, { detail: 0 });
    const thigh: LoftLevel[] = levelsDown(0.84, 0.6, 0.04, (y) => {
      const [rx, rz] = legAt(y);
      return { y, rx: (rx + 0.003) * 0.84, rz: (rz + 0.003) * 0.84, cx };
    });
    P.add('fx', 0xd8dfe8, loft(thigh, { n: 2, arc: [s * (Math.PI / 2 - 0.55), 0.18 * s], step: 0 }), legChain(side), undefined, { detail: 0 });
  }
  // T-shirt: crew collar, raglan seams, hem flaring over the leggings, short sleeves with hems.
  P.add('matte', 0xc34e14, loft(levelsDown(1.478, 1.452, 0.0087, (y) => { const [rx, rz] = Tt(Math.min(y, 1.47)); return { y, rx: rx * (y > 1.47 ? 0.97 : 1) + 0.007, rz: rz * (y > 1.47 ? 0.97 : 1) + 0.008 }; }), { n: 26, step: 0 }), bone('chest'), undefined, { detail: 1 });
  P.add('matte', tee, loft([{ y: 1.06, rx: Tt(1.06)[0] + 0.006, rz: Tt(1.06)[1] + 0.006 }, { y: 1.0, rx: 0.17, rz: 0.108 }, { y: 0.95, rx: 0.176, rz: 0.114 }, { y: 0.92, rx: 0.178, rz: 0.116 }], { n: 26, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1 });
  for (const side of ['L', 'R'] as const) {
    const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
    const s = side === 'L' ? 1 : -1;
    const at = (y: number, g: number): LoftLevel => { const [rx, rz] = armAt(y, B.build.arm); return { y, rx: rx * 1.06 + g, rz: rz * 1.06 + g, cx: ax, cz: armBend(y) }; };
    P.add('matte', 0xc34e14, loft([at(1.325, 0.001), at(1.31, 0.004), at(1.29, 0.003)], { n: 20, step: 0 }), armChain(side), undefined, { detail: 1 });
    // Raglan seam from collar to underarm.
    strap(P, 0xc34e14, [s * 0.07, 1.46, onTorso(B, s * 0.07, 1.46, 0.003)], [s * 0.145, 1.3, onTorso(B, s * 0.145, 1.3, 0.003)], 0.006, 0.004, bone('chest'));
    // Smart watch on the left wrist, band and face.
    if (side === 'L') {
      const [rx, rz] = armAt(0.9, B.build.arm);
      P.add('matte', 0x1a1b1f, loft([{ y: 0.925, rx: rx + 0.004, rz: rz + 0.004, cx: ax }, { y: 0.9, rx: rx + 0.006, rz: rz + 0.006, cx: ax }, { y: 0.885, rx: rx + 0.004, rz: rz + 0.004, cx: ax }], { n: 16, step: 0 }), armChain(side), undefined, { detail: 0 });
      P.add('gloss', 0x0d0e12, boxGeo([0.014, 0.034, 0.034], [ax + 0.03, 0.905, 0.0], [0, 0, 0], 0.006), armChain(side), undefined, { detail: 0 });
    }
  }
  P.add('fx', 0xd8dfe8, loft(levelsDown(0.965, 0.945, 0.01, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.014, rz: rz + 0.016 }; }), { n: 26, step: 0 }), bone('pelvis'), undefined, { detail: 0 });
  P.add('matte', 0x22252b, boxGeo([0.14, 0.08, 0.05], [0, 0.95, -0.112], Z0, 0.02), bone('pelvis'));
  // Hair: dark, swept up with a topknot, short sides; no headband in the sheet. Earbuds.
  hair(P, { color: 0x15110f, crown: 0.01, volume: 0.005, front: 1.638, sideburn: 1.585, ear: 1.605, nape: 1.55, ridge: 0.02, ridges: 10 });
  P.add('matte', 0x15110f, ballGeo([0.024, 0.022, 0.024], [0, 1.678, -0.05], 12), bone('head'), undefined, { detail: 0.4 });
  P.add('matte', 0x15110f, ballGeo([0.011, 0.026, 0.011], [0.02, 1.672, -0.035], 8, [0.2, 0, -0.4]), bone('head'), undefined, { detail: 0.4 });
  void v;
}

// ---------------------------------------------------------------------------------------------------------------------
// P3-011 Chapter 2: the Golden Dragon's people

/** A cuff of one colour round the wrist (shirt cuff, watch band), at heights y0..y1, `grow` m proud of the arm. */
function wristBand(P: HumanParts, B: BodyOut, side: 'L' | 'R', y0: number, y1: number, color: number, grow: number, loose = 1.03, group: PartGroup = 'matte', detail = 0.6): void {
  const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
  const at = (y: number, g: number): LoftLevel => {
    const [rx, rz] = armAt(y, B.build.arm);
    return { y, rx: rx * loose + g, rz: rz * loose + g, cx: ax, cz: armBend(y) };
  };
  P.add(group, color, loft([at(y1, grow * 0.5), at(y1 - 0.004, grow), at(y0 + 0.004, grow), at(y0, grow * 0.5)], { n: 18, step: 0 }), armChain(side), undefined, { detail });
}

function staff(P: HumanParts, v: HumanVariant): void {
  const shirt = 0xc2c2bc;
  const vest = 0x17171b;
  const skin = 0xcf9f7c;
  const B = body(P, {
    trouser: 0x16161b,
    hemY: 0.125,
    hem: [0.072, 0.082],
    shirt,
    sleeveEnd: 0.95,
    sleeveLoose: 1.1,
    skin,
    build: { sh: 1.02, chest: 0.98, belly: 0.8, waist: 0.9, hip: 0.94, neck: 0.98, arm: 1.0 },
    head: { jaw: 1.0, chin: 0.002, brow: 1.02, nose: 1.0, cheek: 1.0, lips: 0.95, neck: 0.98 },
    curl: { L: 0.35, R: 0.85 },
    shirtShade: dirt(0, 0, { color: 0xc4c2b8, amount: 0.25, scale: 11, seed: 3 }),
    trouserShade: dirt(0.4, 0.12),
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Plain black work shoes: a polished toe, laces, a welt.
    const sp: ShoeSpec = { len: 0.27, halfW: 0.046, sole: 0.02, collar: 0.068, upper: 0x101014, soleColor: 0x1d1c1f, group: 'gloss' };
    shoe(P, side, sp);
    P.add('gloss', 0x50525e, boxGeo([0.032, 0.005, 0.045], [cx, shoeTop(sp, 0.8) + 0.0005, shoeZ(sp, 0.8)], [-0.28, 0, 0]), fb, undefined, { detail: 0 });
    soleBand(P, side, sp, 0x2a2a2e, 0.016, 0.023, 'gloss');
    for (let i = 0; i < 3; i++) P.add('matte', 0x2c2c32, boxGeo([0.048, 0.005, 0.007], [cx, shoeTop(sp, 0.32 + i * 0.07) + 0.0005, shoeZ(sp, 0.32 + i * 0.07)]), fb, undefined, { detail: 0 });
    legCuff(P, side, 0.135, 0.072, 0.082, 0x16161b, 0.02, 0.004);
    // White shirt cuff at the wrist with a button.
    wristBand(P, B, side, 0.9, 0.952, 0xcacac4, 0.004, 1.04, 'matte', 0.4);
    button(P, 0xf0f0ea, [s * BODY.shoulderX + s * 0.046, 0.925, 0.012], armChain(side), 0.0042, 'gloss');
  }
  // Black vest over the shirt: closed from the belt to the lowest button, open in a V above it (the shirt and the bow tie
  // show), a little proud of the shirt, the back plain.
  const vestLv = (y: number, g: number): LoftLevel => {
    const [rx, rz] = Tt(y);
    return { y, rx: rx + g, rz: rz + g };
  };
  // The V: bands whose front gap follows the piping line (half width 6.2 cm at the top to 0.6 cm at the lowest button).
  const vBands = 5;
  for (let i = 0; i < vBands; i++) {
    const ya = lerp(1.4, 1.2, i / vBands);
    const yb = lerp(1.4, 1.2, (i + 1) / vBands);
    const k = (i + 0.5) / vBands;
    const x = lerp(0.062, 0.006, k);
    const a = Math.asin(Math.min(0.9, x / (Tt(lerp(ya, yb, 0.5))[0] + 0.008)));
    P.add('matte', vest, loft([vestLv(ya + 0.002, 0.006 + 0.002 * (i / vBands)), vestLv(yb - 0.002, 0.006 + 0.002 * ((i + 1) / vBands))], { arc: [a, Math.PI * 2 - 2 * a], n: 26, step: 0 }), bone('chest'), undefined, { crease: true, detail: 1.1 });
  }
  P.add('matte', vest, loft([vestLv(1.205, 0.008), vestLv(1.12, 0.009), vestLv(1.04, 0.01), vestLv(0.975, 0.012), { y: 0.955, rx: Tt(0.975)[0] + 0.016, rz: Tt(0.975)[1] + 0.018 }], { n: 26, step: 0.02, capBottom: false }), bone('spine'), undefined, { crease: true, detail: 1.1 });
  // The V's two edges (a thin lighter piping), the buttons and the welt pockets.
  for (const sd of [1, -1]) {
    for (let i = 0; i < 2; i++) {
      const pt = (k: number): V3 => {
        const x = sd * lerp(0.062, 0.006, k);
        const y = lerp(1.4, 1.205, k);
        return [x, y, onTorso(B, x, y, 0.011)];
      };
      strap(P, 0x2a2a30, pt(i / 2), pt((i + 1) / 2 + 0.02), 0.006, 0.003, bone('chest'));
    }
    const px = sd * 0.085;
    strap(P, 0x2a2a30, [px - 0.026, 1.06, onTorso(B, px - 0.026, 1.06, 0.012)], [px + 0.026, 1.06, onTorso(B, px + 0.026, 1.06, 0.012)], 0.005, 0.003, bone('spine'));
  }
  buttons(P, B, 0x3a3a40, 0, [1.17, 1.11, 1.05], 0.0055);
  // The collar closed round the neck, the bow tie under the chin, a name badge on the vest (no text: a gold bar).
  collar(P, B, 0xcacac4, { y: 1.43, size: 0.66, stand: 0.022, open: 0.22 });
  const bz = onTorso(B, 0, 1.432, 0.016);
  P.add('gloss', 0x0e0e10, ballGeo([0.026, 0.0135, 0.0075], [0.024, 1.434, bz - 0.002], 10, [0, 0.12, 0.08]), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x0e0e10, ballGeo([0.026, 0.0135, 0.0075], [-0.024, 1.434, bz - 0.002], 10, [0, -0.12, -0.08]), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x1a1a1e, ballGeo([0.0085, 0.009, 0.0075], [0, 1.434, bz + 0.002], 8), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0xc9a24a, boxGeo([0.05, 0.014, 0.004], [0.088, 1.29, onTorso(B, 0.088, 1.29, 0.011)], [-0.12, 0.25, 0], 0.0015), bone('chest'), undefined, { detail: 0 });
  P.add('matte', 0xf0eee6, boxGeo([0.044, 0.008, 0.0035], [0.088, 1.29, onTorso(B, 0.088, 1.29, 0.0128)], [-0.12, 0.25, 0], 0.001), bone('chest'), undefined, { detail: 0 });
  // A black belt under the vest's hem.
  P.add('gloss', 0x101012, loft(levelsDown(0.99, 0.955, 0.0175, (y) => { const [rx, rz] = Tt(Math.max(y, 0.97)); return { y, rx: rx + 0.006, rz: rz + 0.007 }; }), { n: 26, step: 0 }), bone('pelvis'), undefined, { detail: 0 });
  // Neat short black hair with a side part.
  hair(P, { color: 0x121010, crown: 0.018, volume: 0.006, front: 1.64, sideburn: 1.585, ear: 1.6, nape: 1.55, ridge: 0.025, ridges: 13, grow: 0.005 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function bagman(P: HumanParts, v: HumanVariant): void {
  const pattern = dirt(0, 0, { color: 0xa07a28, amount: 0.7, scale: 75, seed: 5 });
  const suit = 0x6a32a0;
  const suitDark = 0x52267e;
  const shirt = 0x221c14;
  const gold = 0xc9a03a;
  const skin = 0xc48e68;
  const B = body(P, {
    trouser: 0x1d1b30,
    hemY: 0.13,
    legScale: 1.14,
    hem: [0.082, 0.09],
    shirt,
    sleeve: suit,
    sleeveEnd: 0.94,
    sleeveLoose: 1.2,
    skin,
    build: { sh: 1.22, chest: 1.26, belly: 1.55, waist: 1.4, hip: 1.2, neck: 1.35, arm: 1.42 },
    head: { jaw: 1.24, chin: -0.004, brow: 1.15, nose: 1.12, cheek: 1.2, lips: 1.08, ear: 1.05, neck: 1.2 },
    curl: { L: 0.9, R: 0.6 },
    // The loud shirt: gold paisley patches on black, on the torso only (the body's sleeves are the jacket's).
    shirtShade: (p, n, c, ...rest) => {
      if (Math.abs(p.x) < 0.17 && p.y > 0.9) pattern(p, n, c, ...rest);
    },
    shirtDetail: 0.8,
    trouserShade: dirt(0.45, 0.12),
    trouserDetail: 1.1,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Pointed black and white spectator shoes: a black toe cap and heel, a white saddle over the laces.
    const sp: ShoeSpec = { len: 0.285, halfW: 0.047, sole: 0.02, collar: 0.066, upper: 0x0e0e12, soleColor: 0x1a1a1c, group: 'gloss' };
    shoe(P, side, sp);
    for (let i = 0; i < 4; i++) {
      const t = 0.3 + i * 0.07;
      P.add('matte', 0xe2e0d8, boxGeo([shoeW(t) * sp.halfW * 2 * endRound(t) - 0.006, 0.008, 0.07], [cx, shoeTop(sp, t) - 0.0035, shoeZ(sp, t)], [-0.2 + i * 0.12, 0, 0], 0.003), fb, undefined, { detail: 0 });
    }
    for (let i = 0; i < 3; i++) P.add('matte', 0x1c1c20, boxGeo([0.044, 0.004, 0.006], [cx, shoeTop(sp, 0.34 + i * 0.06) + 0.004, shoeZ(sp, 0.34 + i * 0.06)]), fb, undefined, { detail: 0 });
    soleBand(P, side, sp, 0x2c2c30, 0.016, 0.023, 'gloss');
    legCuff(P, side, 0.14, 0.082, 0.09, 0x1d1b30, 0.022, 0.006);
    // Shirt cuffs out of the jacket sleeves (the pattern shirt), a gold watch on the right wrist.
    wristBand(P, B, side, 0.93, 0.95, 0x3a3020, 0.006, 1.2, 'matte', 0.8);
    if (side === 'R') wristBand(P, B, side, 0.9, 0.914, gold, 0.004, 1.0, 'gloss', 0);
    // The jacket cuff's three buttons.
    for (let i = 0; i < 2; i++) button(P, 0x2a1438, [s * BODY.shoulderX + s * 0.058, 0.97 + i * 0.02, -0.02], armChain(side), 0.004, 'gloss');
  }
  // The suit jacket over the shirt, open at the front: the upper body with a wide V (lapels lie on it), the skirt over the
  // belly and hips hanging open, a vent at the back.
  const jl = (y: number, g: number): LoftLevel => {
    const [rx, rz] = Tt(Math.min(1.47, Math.max(0.93, y)));
    return { y, rx: rx + g, rz: rz + g };
  };
  const jShade = dirt(0.95, 0.12, { color: 0x7a3aa8, amount: 0.35, scale: 7, seed: 11 });
  P.add('matte', suit, loft([jl(1.465, 0.01), jl(1.42, 0.013), jl(1.36, 0.014), jl(1.3, 0.015), jl(1.24, 0.016)], { arc: [0.66, Math.PI * 2 - 1.32], n: 28, step: 0.02 }), bone('chest'), undefined, { crease: true, detail: 1.1, shade: jShade });
  P.add('matte', suit, loft([jl(1.245, 0.016), jl(1.16, 0.018), jl(1.08, 0.02), jl(1.0, 0.022), { y: 0.92, rx: 0.205 * 1.2 + 0.03, rz: 0.15 * 1.1 + 0.03 }, { y: 0.84, rx: 0.205 * 1.2 + 0.034, rz: 0.15 * 1.1 + 0.032 }], { arc: [0.5, Math.PI * 2 - 1.0], n: 28, step: 0.03 }), bone('spine'), undefined, { crease: true, detail: 1.1, shade: jShade });
  // Lapels: two wide strips down the V, the collar round the back of the neck.
  for (const sd of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      const pt = (k: number): V3 => {
        const x = sd * lerp(0.075, 0.11, k);
        const y = lerp(1.44, 1.18, k);
        return [x, y, onTorso(B, x, y, 0.021)];
      };
      strap(P, suitDark, pt(i / 3), pt((i + 1) / 3 + 0.02), 0.05 - i * 0.008, 0.008, bone('chest'), 'matte');
    }
    // A flap pocket on each side of the skirt.
    const px = sd * 0.15;
    P.add('matte', suitDark, boxGeo([0.085, 0.022, 0.01], [px, 1.02, onTorso(B, px, 1.02, 0.026)], [-0.25, sd * 0.35, 0], 0.004), bone('spine'), undefined, { detail: 1 });
  }
  P.add('matte', suitDark, loft([{ y: 1.52, rx: 0.08, rz: 0.075, cz: -0.006 }, { y: 1.48, rx: 0.098, rz: 0.088 }, { y: 1.44, rx: 0.135, rz: 0.11 }], { arc: [1.0, Math.PI * 2 - 2.0], n: 24, step: 0.01 }), bone('chest'), undefined, { detail: 1 });
  button(P, 0x2a1438, [-0.13, 1.14, onTorso(B, -0.13, 1.14, 0.024)], bone('spine'), 0.009, 'gloss');
  // The open collar of the shirt, a gold chain on the chest, the belt with a gold buckle between the jacket's fronts.
  collar(P, B, shirt, { y: 1.43, size: 1.2, stand: 0.01, open: 0.72 });
  const chain: V3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = -0.95 + (1.9 * i) / 16;
    const x = Math.sin(a) * 0.072;
    const y = 1.455 - 0.07 * Math.cos(a * 0.9) ** 2 + 0.0 * a;
    chain.push([x, y, onTorso(B, x, y, 0.006)]);
  }
  P.add('gloss', gold, tubeGeo(chain, 0.0035, 32, 6), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x141016, loft(levelsDown(1.04, 0.995, 0.0225, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.007, rz: rz + 0.009 }; }), { n: 30, step: 0 }), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', gold, boxGeo([0.05, 0.034, 0.008], [0, 1.018, Tt(1.018)[1] + 0.014], [0.1, 0, 0], 0.004), bone('pelvis'), undefined, { detail: 0 });
  // Thin slicked back black hair (ridges combed back).
  hair(P, { color: 0x0e0c0b, crown: 0.026, volume: 0.004, front: 1.646, sideburn: 1.585, ear: 1.6, nape: 1.56, ridge: 0.03, ridges: 16, grow: 0.004 });
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function customer(P: HumanParts, v: HumanVariant): void {
  const jacket = 0x6b6656;
  const jacketDark = 0x57523f;
  const shirt = 0x2f6a72;
  const skin = 0xc69470;
  const B = body(P, {
    trouser: 0x4e4a40,
    hemY: 0.13,
    legScale: 1.06,
    hem: [0.078, 0.086],
    shirt: jacket,
    sleeveEnd: 0.94,
    sleeveLoose: 1.16,
    skin,
    sock: 0x2a2a2e,
    build: { sh: 1.0, chest: 1.0, belly: 1.15, waist: 1.08, hip: 1.02, neck: 1.0, arm: 1.05 },
    head: { jaw: 1.04, chin: 0.0, brow: 1.05, nose: 1.08, cheek: 1.04, lips: 1.0, hollow: 0.5, neck: 1.0 },
    curl: { L: 0.5, R: 0.5 },
    shirtShade: dirt(1.0, 0.1, { color: 0x5c5848, amount: 0.3, scale: 9, seed: 2 }),
    shirtDetail: 1.2,
    trouserShade: dirt(0.5, 0.15),
    trouserDetail: 1.2,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Worn brown slip on loafers with a strap over the instep.
    const sp: ShoeSpec = { len: 0.275, halfW: 0.047, sole: 0.022, collar: 0.055, upper: 0x4a3220, soleColor: 0x24180f, group: 'matte', scuff: 0.25 };
    shoe(P, side, sp);
    P.add('matte', 0x3a2618, boxGeo([0.07, 0.008, 0.016], [cx, shoeTop(sp, 0.52) + 0.001, shoeZ(sp, 0.52)], [-0.3, 0, 0], 0.003), fb, undefined, { detail: 0.6 });
    soleBand(P, side, sp, 0x1a120c, 0.016, 0.024);
    legCuff(P, side, 0.14, 0.078, 0.086, 0x4e4a40, 0.03, 0.006);
    // The blouson's knit cuffs.
    wristBand(P, B, side, 0.925, 0.965, jacketDark, 0.008, 1.1, 'matte', 1.2);
  }
  // A zip blouson to the waist with a knit band, open at the neck on a teal shirt collar; a zip and two slash pockets.
  P.add('matte', jacketDark, loft(levelsDown(0.99, 0.95, 0.02, (y) => { const [rx, rz] = Tt(0.97); return { y, rx: rx + 0.012, rz: rz + 0.014 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 1.3 });
  P.add('matte', jacket, loft(levelsDown(1.0, 0.975, 0.0125, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.009, rz: rz + 0.01 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 1.3 });
  collar(P, B, shirt, { y: 1.425, size: 0.85, stand: 0.008, open: 0.55 });
  P.add('matte', jacketDark, loft([{ y: 1.5, rx: 0.07, rz: 0.068, cz: -0.006 }, { y: 1.47, rx: 0.088, rz: 0.08 }, { y: 1.43, rx: 0.12, rz: 0.098 }], { arc: [0.75, Math.PI * 2 - 1.5], n: 24, step: 0.01 }), bone('chest'), undefined, { detail: 1.2 });
  P.add('matte', shirt, ballGeo([0.024, 0.04, 0.006], [0, 1.38, onTorso(B, 0, 1.38) - 0.002], 10), bone('chest'), undefined, { detail: 0.8 });
  P.add('matte', 0x26241e, boxGeo([0.006, 0.38, 0.006], [0, 1.16, onTorso(B, 0, 1.16, 0.004)], Z0, 0.002), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x9a9890, boxGeo([0.012, 0.02, 0.008], [0, 1.352, onTorso(B, 0, 1.352, 0.007)], Z0, 0.003), bone('chest'), undefined, { detail: 0 });
  for (const sd of [1, -1]) {
    const px = sd * 0.12;
    strap(P, jacketDark, [px - sd * 0.01, 1.13, onTorso(B, px, 1.13, 0.005)], [px + sd * 0.02, 1.04, onTorso(B, px + sd * 0.02, 1.04, 0.006)], 0.008, 0.004, bone('spine'));
  }
  // A folded racing paper sticking out of the right pocket of the trousers (no text).
  P.add('matte', 0xd8d2c0, boxGeo([0.02, 0.1, 0.07], [-0.19, 0.93, 0.0], [0.1, 0.2, -0.12], 0.004), bone('pelvis'), undefined, { detail: 1.2 });
  // Thinning hair, grey at the temples, a high forehead.
  hair(P, { color: 0x3a3632, crown: 0.025, volume: 0.004, front: 1.655, sideburn: 1.58, ear: 1.598, nape: 1.55, ridge: 0.02, ridges: 11, grow: 0.004 });
  void v;
}

/** P3-012: a black rubber glove cuff over the sleeve, flared at the top (the exterminator). */
function gloveCuff(P: HumanParts, B: BodyOut, side: 'L' | 'R', color: number, loose: number, group: PartGroup = 'gloss'): void {
  const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
  // Over the sleeve at the top (`loose`), tapering to fit the wrist.
  const at = (y: number, g: number): LoftLevel => {
    const [rx, rz] = armAt(y, B.build.arm);
    const k = lerp(1.02, loose, smooth((y - 0.875) / 0.13));
    return { y, rx: rx * k + g, rz: rz * k + g, cx: ax, cz: armBend(y) };
  };
  P.add(group, color, loft([at(1.03, 0.006), at(1.018, 0.009), at(0.99, 0.006), at(0.93, 0.003), at(0.875, 0.002), at(0.862, 0.0)], { n: 14, step: 0 }), armChain(side), undefined, { detail: 0 });
}

/**
 * P7-170 (portrait_human_kujo_staff): a thick rubber gauntlet that reads soft, not as a stiff tube: wide and bunched over the
 * sleeve under the tape, slack folds that wander round the forearm (lumpy, a little off centre level to level), snug at the wrist.
 * The folds are shaded darker in their valleys; satin rubber (matte with a sheen), so the rim lights give a soft sheen, no hot line.
 */
function softGauntlet(P: HumanParts, B: BodyOut, side: 'L' | 'R', color: number): void {
  const s = side === 'L' ? 1 : -1;
  const ax = s * BODY.shoulderX;
  // [y, loose (x the arm), extra (m), wobble x, wobble z]: the top tucked under the tape, the slack folds, the wrist.
  const rows: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [1.032, 1.14, 0.003, 0, 0],
    [1.015, 1.16, 0.005, 0, 0],
    [0.995, 1.17, 0.006, 0, 0],
    [0.98, 1.25, 0.011, -0.002, 0.002],
    [0.964, 1.2, 0.007, 0.001, -0.001],
    [0.947, 1.23, 0.01, 0.002, 0.003],
    [0.93, 1.15, 0.006, -0.001, 0.001],
    [0.913, 1.15, 0.009, -0.002, -0.002],
    [0.897, 1.08, 0.005, 0.001, 0.001],
    [0.882, 1.07, 0.006, 0.001, 0.002],
    [0.868, 1.04, 0.003, 0, 0],
    [0.858, 1.02, 0.001, 0, 0],
  ];
  const lv: LoftLevel[] = rows.map(([y, k, g, wx, wz]) => {
    const [rx, rz] = armAt(y, B.build.arm);
    return { y, rx: rx * k + g, rz: rz * k + g, cx: ax + s * wx, cz: armBend(y) + wz };
  });
  // Slack folds: a few broad lumps round the arm that turn with height (never one even ring).
  const radial = (a: number, t: number): number => 1 + (0.03 * Math.sin(a * 3 + t * 7 + s) + 0.022 * Math.sin(a * 5 - t * 11)) * smooth((t - 0.15) / 0.2) * smooth((0.95 - t) / 0.25);
  const shade: Shade = (p, _n, c) => {
    const a = Math.atan2(p.x - ax, p.z);
    const fold = Math.sin(p.y * 330 + Math.sin(a * 2 + s) * 2.2);
    c.multiplyScalar(1 - 0.28 * smooth((fold - 0.2) / 0.8) * smooth((p.y - 0.87) / 0.04));
  };
  P.add('matte', color, loft(lv, { n: 18, step: 0, radial }), armChain(side), undefined, { detail: 0.3, shade, sheen: 0.5 });
}

/**
 * P3-012: a flat strap (webbing) along a path over the body: `w` wide and `t` thick, its face turned out from `inner(p)` (a
 * point inside the body under each path point), a box section swept along a Catmull-Rom curve through the points.
 */
function ribbon(points: V3[], inner: (p: THREE.Vector3) => THREE.Vector3, w: number, t: number, seg = 24): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const pos: number[] = [];
  const idx: number[] = [];
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const p = curve.getPointAt(u);
    curve.getTangentAt(u, tan);
    const out = p.clone().sub(inner(p));
    out.addScaledVector(tan, -out.dot(tan)).normalize();
    side.crossVectors(tan, out).normalize();
    for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
      const v = p.clone().addScaledVector(side, (a * w) / 2).addScaledVector(out, b * t);
      pos.push(v.x, v.y, v.z);
    }
    if (i === 0) continue;
    const b0 = (i - 1) * 4;
    const b1 = i * 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(b0 + k, b1 + k, b1 + k2, b0 + k, b1 + k2, b0 + k2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * P6-013: the Kujo suit (the exterminator's body, decisions 2026-11-04 art call 2, shared by the exterminator, the hazmat staff and
 * the dock worker): a bulky coverall bloused over rubber boot shafts (`covers`: white disposable covers over the feet, else plain
 * rubber boots), gloved hands with a flared cuff over the sleeve.
 */
interface KujoSuit {
  suit: number;
  /** Where the coverall blouses over the boot tops. */
  cuff: number;
  shade: Shade;
  skin: number;
  glove: number;
  boot: number;
  bootRim: number;
  covers: boolean;
  head?: BodyOpts['head'];
  /** Where the sleeve ends (default 0.88, the wrist): 0.95 ends it inside the glove's cuff, so it never shows below the cuff. */
  sleeveEnd?: number;
  /** P6-050: a top (shirt and sleeves) in another colour than the legs (the dock worker's coat over his waders), its own shade. */
  top?: number;
  topShade?: Shade;
  /** P6-050: the glove cuff's finish (default gloss rubber; cloth work gloves are matte) and the boot sole's colour. */
  gloveGroup?: PartGroup;
  /** No rubber gauntlet over the sleeve (short work gloves under the sleeve's end). */
  noCuff?: boolean;
  sole?: number;
  build?: Partial<BodyOpts['build']>;
  /** P7-170: a wet sheen on the top (the dock worker's slicker) and on the suit's legs (his rubber waders). */
  topSheen?: number;
  suitSheen?: number;
  /** P7-170: soft rubber gauntlets (folds, bunched at the wrist) instead of the exterminator's smooth flared cuff. */
  softCuff?: boolean;
}

function kujoSuit(P: HumanParts, k: KujoSuit): BodyOut {
  const B = body(P, {
    trouser: k.suit,
    hemY: 0.36,
    legRows: [
      [0.99, 0.1, 0.104],
      [0.93, 0.122, 0.126],
      [0.85, 0.128, 0.132],
      [0.72, 0.122, 0.126],
      [0.56, 0.112, 0.116],
      [0.47, 0.108, 0.112],
      [0.4, 0.106, 0.11],
      [0.36, 0.104, 0.108],
    ],
    shirt: k.top ?? k.suit,
    sleeve: k.top ?? k.suit,
    sleeveEnd: k.sleeveEnd ?? 0.88,
    sleeveLoose: 1.18,
    skin: k.skin,
    glove: k.glove,
    ankle: false,
    build: { sh: 1.2, chest: 1.22, belly: 0.9, waist: 1.24, hip: 1.18, neck: 1.25, arm: 1.45, ...k.build },
    head: k.head ?? { jaw: 1.12, chin: 0.0, brow: 1.1, nose: 1.0, cheek: 1.08, lips: 0.95, neck: 1.2 },
    curl: { L: 0.55, R: 0.92 },
    shirtShade: k.topShade ?? k.shade,
    shirtDetail: 1.35,
    trouserShade: k.shade,
    trouserDetail: 1.35,
    shirtSheen: k.topSheen,
    trouserSheen: k.suitSheen,
  });
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    // White disposable boot covers over the feet (crinkled, gathered round the ankle), or the rubber boot's own foot; the boot
    // shaft above.
    const sp: ShoeSpec = k.covers
      ? { len: 0.295, halfW: 0.054, sole: 0.026, collar: 0.084, upper: 0xdedfda, soleColor: 0xc8c9c4, group: 'matte', scuff: 0.18 }
      : { len: 0.295, halfW: 0.054, sole: 0.03, collar: 0.084, upper: k.boot, soleColor: k.sole ?? 0x0c0c0d, group: 'gloss', scuff: 0.25 };
    shoe(P, side, sp);
    P.add('gloss', k.boot, loft([{ y: 0.41, rx: 0.079, rz: 0.083, cx }, { y: 0.3, rx: 0.069, rz: 0.074, cx }, { y: 0.2, rx: 0.06, rz: 0.066, cx }, { y: 0.12, rx: 0.053, rz: 0.062, cx }, { y: 0.09, rx: 0.05, rz: 0.06, cx }], { n: 18, step: 0.04, capTop: true }), legChain(side), undefined, { detail: 0 });
    P.add('gloss', k.bootRim, loft([{ y: 0.416, rx: 0.079, rz: 0.083, cx }, { y: 0.412, rx: 0.084, rz: 0.088, cx }, { y: 0.396, rx: 0.084, rz: 0.088, cx }, { y: 0.39, rx: 0.08, rz: 0.084, cx }], { n: 22, step: 0 }), legChain(side), undefined, { detail: 0 });
    // The cover's elastic top bunched round the shaft.
    if (k.covers) P.add('matte', 0xe6e7e2, loft([{ y: 0.15, rx: 0.056, rz: 0.065, cx }, { y: 0.135, rx: 0.064, rz: 0.074, cx }, { y: 0.115, rx: 0.066, rz: 0.08, cx, cz: 0.012 }, { y: 0.1, rx: 0.062, rz: 0.084, cx, cz: 0.022 }], { n: 22, step: 0, radial: (a) => 1 + 0.07 * Math.sin(a * 11) }), legChain(side), undefined, { detail: 1.6 });
    // The coverall bloused over the boot tops.
    legCuff(P, side, 0.38, 0.104, 0.108, k.cuff, 0.055, 0.016);
    if (k.softCuff) softGauntlet(P, B, side, k.glove);
    else if (!k.noCuff) gloveCuff(P, B, side, k.glove, 1.18, k.gloveGroup);
  }
  return B;
}

/** P6-013: the coverall's stand collar and the zip down the front (the exterminator, the hazmat staff). */
function kujoFront(P: HumanParts, B: BodyOut, suit: number, zip: number, sheen = 0): void {
  const Tt = B.torso;
  P.add('matte', suit, loft([{ y: 1.43, rx: 0.1, rz: 0.09, cz: -0.012 }, { y: 1.47, rx: 0.106, rz: 0.098, cz: -0.016 }, { y: 1.5, rx: 0.098, rz: 0.094, cz: -0.014 }], { arc: [0.3, Math.PI * 2 - 0.6], n: 24, step: 0.01 }), bone('chest'), undefined, { detail: 1.3, sheen });
  P.add('matte', zip, loft(levelsDown(1.42, 1.05, 0.04, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.003, rz: rz + 0.003 }; }), { n: 2, arc: [-0.025, 0.05], step: 0 }), torsoChain, undefined, { detail: 0 });
}

/** P6-013: the Kujo emblem on the left chest (a red disc in a dark ring, no lettering). */
function kujoEmblem(P: HumanParts, B: BodyOut): void {
  P.add('gloss', 0x2a2a2c, ballGeo([0.024, 0.024, 0.004], [-0.1, 1.31, onTorso(B, -0.1, 1.31, 0.004)], 14, [-0.1, -0.35, 0]), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0xa8302a, ballGeo([0.017, 0.017, 0.004], [-0.1, 1.31, onTorso(B, -0.1, 1.31, 0.0065)], 14, [-0.1, -0.35, 0]), bone('chest'), undefined, { detail: 0 });
}

/**
 * P6-013: a hood up round the face: closed over the crown, open from the brow down at the front (`open` rad wide), a collar
 * round the neck below; `hg` m off the skull (the exterminator's 0.012 sits close, a hazmat hood is roomier).
 */
function kujoHood(P: HumanParts, color: number, hg: number, open = 2.0, detail = 1.2): void {
  const hd = bone('head');
  const dg = hg - 0.012;
  P.add('matte', color, loft([skullLevel(1.64, hg), skullLevel(1.668, hg)], { n: 22, step: 0, domeTop: 0.012, domeN: 3 }), hd, undefined, { detail });
  P.add('matte', color, loft([skullLevel(1.645, hg), skullLevel(1.61, hg + 0.002), skullLevel(1.575, hg + 0.004), skullLevel(1.54, hg + 0.006), skullLevel(1.51, hg + 0.01), { y: 1.49, rx: 0.07 + dg, rz: 0.078 + dg, cz: -0.004 }], { arc: [open / 2, Math.PI * 2 - open], n: 20, step: 0.015 }), hd, undefined, { detail });
  P.add('matte', color, loft([{ y: 1.5, rx: 0.074 + dg, rz: 0.08 + dg, cz: -0.01 }, { y: 1.47, rx: 0.088 + dg, rz: 0.088 + dg, cz: -0.012 }, { y: 1.44, rx: 0.106 + dg, rz: 0.098 + dg, cz: -0.012 }], { arc: [0.7, Math.PI * 2 - 1.4], n: 20, step: 0.015 }), neckChain, undefined, { detail });
}

/**
 * P3-012 (portrait_human_exterminator, STORY Chapter 2): a Kujo Pest Control exterminator. A pale coverall with a faint print
 * (`tex_exterminator_suit_print` is the art request; the vertex colour print stands in for it), the hood up under a cap,
 * round goggles and a respirator with two filters, black rubber gloves, black rubber boots in white disposable covers, a
 * backpack sprayer (tank, cap, straps, pump lever) with the wand in his right hand, a torch clipped on the left strap.
 */
function exterminator(P: HumanParts, v: HumanVariant): void {
  const suit = 0xcfcbb0;
  const suitDark = 0xb2ae92;
  const rubber = 0x151618;
  const webbing = 0x1d1e21;
  const print = dirt(1.15, 0.12, { color: 0xc4b76a, amount: 0.08, scale: 46, seed: 9 });
  const B = kujoSuit(P, { suit, cuff: suitDark, shade: print, skin: 0xc49270, glove: rubber, boot: rubber, bootRim: 0x0e0f10, covers: true });
  const Tt = B.torso;
  // Coverall: a stand collar, the zip, a chest emblem (a red disc in a dark ring, no lettering), a webbing belt with a buckle.
  kujoFront(P, B, suit, 0x5c5a4c);
  kujoEmblem(P, B);
  P.add('matte', webbing, loft(levelsDown(1.045, 1.0, 0.0225, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.01, rz: rz + 0.012 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 0.3 });
  P.add('gloss', 0x3a3c40, boxGeo([0.05, 0.04, 0.012], [0, 1.022, Tt(1.022)[1] + 0.018], Z0, 0.004), bone('pelvis'), undefined, { detail: 0 });
  // The backpack sprayer: a yellow tank on his back (cap, a dark base ring), two shoulder straps over the top and down the front.
  const back = Tt(1.2)[1];
  const tz = -(back + 0.012 + 0.1);
  P.add('gloss', 0xc8a83a, cylGeo(0.098, 0.104, 0.44, [0, 1.2, tz], Z0, 22), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1c1f, cylGeo(0.106, 0.106, 0.03, [0, 0.995, tz], Z0, 22), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1c1f, cylGeo(0.042, 0.046, 0.034, [0, 1.435, tz + 0.02], Z0, 16), bone('chest'), undefined, { detail: 0 });
  // The pump lever down his left side to the hip, its handle forward.
  P.add('gloss', 0x2a2c30, cylBetween([0.115, 1.02, tz + 0.06], [0.215, 0.96, -0.02], 0.009, 0.009, 8), bone('spine'), undefined, { detail: 0 });
  P.add('gloss', 0x1b1c1f, cylBetween([0.215, 0.96, -0.02], [0.225, 0.955, 0.06], 0.014, 0.014, 10), bone('spine'), undefined, { detail: 0 });
  const lamp = v.lamp;
  // Each strap from the tank's top, over the shoulder (on the trapezius) and down the front to under the arm, one flat ribbon.
  for (const s of [1, -1]) {
    const pts: V3[] = [[s * 0.11, 1.38, -(back + 0.004)], [s * 0.115, 1.44, -0.085]];
    const top = shoulderTop(B, 0.115, 1.0);
    pts.push([s * 0.115, top + 0.004, -0.02], [s * 0.115, top - 0.004, 0.04]);
    for (const k of [0, 0.25, 0.5, 0.75, 1]) {
      const xx = s * lerp(0.115, 0.165, k);
      const y = lerp(1.42, 1.07, k);
      pts.push([xx, y, onTorso(B, xx, y, 0.002)]);
    }
    P.add('matte', webbing, ribbon(pts, (p) => new THREE.Vector3(p.x * 0.5, Math.min(p.y, 1.36), 0), 0.036, 0.007, 30), bone('chest'), undefined, { detail: 0.3 });
  }
  // The torch clipped on the left strap (the lamp: housing, lens and the drawn cone); a clip behind it.
  if (lamp) {
    bodyLamp(P, lamp, { body: 0x2e3034, len: 0.06, r: 0.021 });
    P.add('gloss', 0x2e3034, boxGeo([0.03, 0.05, 0.03], [lamp.lens[0], lamp.lens[1] + 0.03, onTorso(B, lamp.lens[0], lamp.lens[1] + 0.03, 0.02)], Z0, 0.006), bone('chest'), undefined, { detail: 0 });
  }
  // The hood up round the face (closed over the crown, open from the brow down), the cap over it, the goggles and the mask.
  const hd = bone('head');
  const hg = 0.012;
  kujoHood(P, suit, hg);
  // Cap: a crown over the hood, a band and a stiff brim.
  P.add('matte', 0xbfb889, loft([{ y: 1.625, rx: 0.1, rz: 0.112 }, { y: 1.65, rx: 0.1, rz: 0.112 }, { y: 1.672, rx: 0.094, rz: 0.105 }, { y: 1.688, rx: 0.074, rz: 0.084 }], { n: 22, step: 0.015, capBottom: true, domeTop: 0.012, domeN: 3 }), hd, undefined, { detail: 1.2 });
  P.add('matte', 0xb3ab7c, ballGeo([0.064, 0.0045, 0.05], [0, 1.628, 0.132], 14, [0.18, 0, 0]), hd, undefined, { detail: 1 });
  // Goggles: two round housings with dark lenses, a bridge, the strap round the hood.
  band(P, webbing, 1.592, 0.014, hg + 0.006);
  for (const s of [1, -1]) {
    const x = s * 0.033;
    P.add('gloss', 0x3a3c40, cylBetween([x, 1.592, 0.084], [x, 1.592, 0.108], 0.0215, 0.0205, 14), hd, undefined, { detail: 0 });
    P.add('gloss', 0x0d1218, cylBetween([x, 1.592, 0.107], [x, 1.592, 0.1095], 0.0175, 0.0175, 14), hd, undefined, { detail: 0 });
  }
  P.add('gloss', 0x3a3c40, boxGeo([0.022, 0.008, 0.01], [0, 1.594, 0.101], Z0, 0.003), hd, undefined, { detail: 0 });
  // The respirator over the nose and mouth: a rubber half mask, a front valve, two round filters out at the cheeks.
  P.add('gloss', 0x2a2c30, ballGeo([0.046, 0.043, 0.036], [0, 1.53, 0.088], 14), hd, undefined, { detail: 0 });
  P.add('gloss', 0x1b1c1f, cylBetween([0, 1.518, 0.118], [0, 1.514, 0.13], 0.015, 0.0125, 12), hd, undefined, { detail: 0 });
  for (const s of [1, -1]) {
    P.add('gloss', 0x8a8e94, cylBetween([s * 0.038, 1.524, 0.104], [s * 0.066, 1.52, 0.124], 0.024, 0.024, 12), hd, undefined, { detail: 0 });
    P.add('gloss', 0x3a3c40, cylBetween([s * 0.066, 1.52, 0.124], [s * 0.069, 1.5197, 0.1262], 0.02, 0.02, 12), hd, undefined, { detail: 0 });
  }
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  void WAND;
}

/**
 * P6-013, matched to portrait_human_kujo_staff in P6-050 (Chapter 5): Kujo facility and boat staff. The exterminator's body
 * (decisions 2026-11-04 art call 2) in a white hazmat suit: a yellow tape line down the front, yellow tape round the glove tops and
 * the ankles, an elastic waist; a roomy hood whose face opening is framed in yellow (the clear face shield's rim),
 * the face seen through it over a dark half mask with one large round filter; thick grey rubber gloves, black rubber boots; a blue
 * ID card on a reel on the right chest, a radio pouch on the right hip. Bare hands.
 */
function kujoStaff(P: HumanParts, v: HumanVariant): void {
  // White cloth stays at 0xd0 or under (human_lab's fill blooms brighter whites). Tape is matte (gloss tape catches the rim lights).
  const suit = 0xc8cbc6;
  const suitDark = 0xaeb2ac;
  const tape = 0xc49a1e;
  const rubber = 0x141517;
  const shade = dirt(1.1, 0.12, { color: 0xb4b8ac, amount: 0.14, scale: 30, seed: 4 });
  const B = kujoSuit(P, { suit, cuff: suitDark, shade, skin: 0xc49270, glove: 0x55595e, boot: rubber, bootRim: 0x0e0f10, covers: false, sleeveEnd: 0.95, softCuff: true });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    // Yellow tape round each glove top, sealing it to the sleeve, and round the suit gathered over each boot.
    wristBand(P, B, side, 0.992, 1.036, tape, 0.011, 1.18, 'matte', 0.5);
    const cx = (side === 'L' ? 1 : -1) * BODY.hipHalf;
    P.add('matte', tape, loft([{ y: 0.404, rx: 0.118, rz: 0.122, cx }, { y: 0.4, rx: 0.1235, rz: 0.1275, cx }, { y: 0.384, rx: 0.1245, rz: 0.1285, cx }, { y: 0.38, rx: 0.12, rz: 0.124, cx }], { n: 22, step: 0 }), legChain(side), undefined, { detail: 0.4 });
  }
  // The stand collar, the zip under a yellow tape line down the front, the elastic waist gathered (no belt).
  kujoFront(P, B, suit, tape);
  P.add('matte', tape, loft(levelsDown(1.43, 1.0, 0.04, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.006, rz: rz + 0.006 }; }), { n: 3, arc: [-0.055, 0.11], step: 0 }), torsoChain, undefined, { detail: 0.4 });
  P.add('matte', suitDark, loft(levelsDown(1.04, 1.015, 0.0125, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.006, rz: rz + 0.007 }; }), { n: 28, step: 0, radial: (a) => 1 + 0.012 * Math.sin(a * 23) }), bone('pelvis'), undefined, { shade, detail: 1 });
  // The ID card on the right chest: a blue holder, a pale card window, the black reel clipped above it and its cord.
  const idX = -0.1;
  const idYaw = -0.35;
  P.add('gloss', 0x1b1c1f, cylBetween([idX, 1.34, onTorso(B, idX, 1.34, 0.003)], [idX, 1.34, onTorso(B, idX, 1.34, 0.013)], 0.012, 0.012, 12), bone('chest'), undefined, { detail: 0 });
  P.add('matte', 0x2a2a2c, cylBetween([idX, 1.33, onTorso(B, idX, 1.33, 0.011)], [idX, 1.312, onTorso(B, idX, 1.312, 0.011)], 0.0018, 0.0018, 5), bone('chest'), undefined, { detail: 0 });
  P.add('gloss', 0x2f62b4, boxGeo([0.052, 0.074, 0.006], [idX, 1.27, onTorso(B, idX, 1.27, 0.008)], [-0.08, idYaw, 0], 0.004), bone('chest'), undefined, { detail: 0 });
  P.add('matte', 0xa8b8c8, boxGeo([0.038, 0.048, 0.004], [idX, 1.264, onTorso(B, idX, 1.264, 0.0115)], [-0.08, idYaw, 0], 0.002), bone('chest'), undefined, { detail: 0 });
  // A pocket on the right thigh with a yellow pull tab.
  {
    // The suit's leg is about 0.123 m wide at this height (kujoSuit's legRows).
    const x = -BODY.hipHalf - 0.123;
    const y = 0.74;
    P.add('matte', suitDark, boxGeo([0.014, 0.13, 0.09], [x, y, 0.0], [0, 0, 0.04], 0.004), legChain('R'), undefined, { shade, detail: 1 });
    P.add('matte', tape, boxGeo([0.008, 0.026, 0.012], [x - 0.009, y + 0.05, 0.03], [0, 0, 0.04], 0.002), legChain('R'), undefined, { detail: 0 });
  }
  // The radio pouch on the right hip: a black pouch, the yellow radio's face showing at the top.
  const px = -0.185;
  const pz = onTorso(B, px, 1.0, 0.026);
  P.add('matte', 0x1b1c1f, boxGeo([0.05, 0.075, 0.04], [px, 0.99, pz], [0, -0.75, 0], 0.008), bone('pelvis'), undefined, { detail: 0.6 });
  P.add('gloss', tape, boxGeo([0.034, 0.03, 0.03], [px, 1.035, pz], [0, -0.75, 0], 0.005), bone('pelvis'), undefined, { detail: 0 });
  // The hood, roomier than the exterminator's, its face opening framed by the shield's yellow rim.
  const hg = 0.02;
  const open = 2.1;
  kujoHood(P, suit, hg, open);
  const hd = bone('head');
  const at = (y: number, g: number, a: number): V3 => {
    const l = skullLevel(y, g);
    return [l.rx * Math.sin(a), y, (l.cz ?? 0) + l.rz * Math.cos(a)];
  };
  const e = open / 2 - 0.04;
  const rim: V3[] = [];
  for (const [y, g] of [[1.49, 0.04], [1.51, 0.034], [1.54, 0.03], [1.575, 0.028], [1.61, 0.026]] as const) rim.push(at(y, g, -e));
  for (let i = 0; i <= 8; i++) rim.push(at(1.637, 0.026, -e + (2 * e * i) / 8));
  for (const [y, g] of [[1.61, 0.026], [1.575, 0.028], [1.54, 0.03], [1.51, 0.034], [1.49, 0.04]] as const) rim.push(at(y, g, e));
  // Under the chin, in front of the hood's collar, back to the start.
  rim.push([0.05, 1.468, 0.098], [0, 1.462, 0.106], [-0.05, 1.468, 0.098], at(1.49, 0.04, -e));
  P.add('matte', tape, tubeGeo(rim, 0.0055, 60, 6), hd, undefined, { detail: 0 });
  // P7-170: the clear shield inside the rim (the `glass` third draw, see `HumanVariant.fx`): its edges tucked under the rim, bowed
  // out in front of the nose; the mask's filter comes through it at the bottom.
  {
    const e2 = e + 0.03;
    const gl = (y: number, g: number): LoftLevel => skullLevel(y, g);
    const bow = (a: number): number => 1 + 0.12 * Math.cos(a) ** 2;
    P.add('fx', 0xc4d0d6, loft([gl(1.636, 0.026), gl(1.61, 0.026), gl(1.575, 0.028), gl(1.54, 0.03), gl(1.51, 0.034), gl(1.484, 0.04)], { arc: [-e2, 2 * e2], n: 16, step: 0.012, radial: bow }), hd, undefined, { detail: 0 });
  }
  // His dark hair at the forehead, under the hood's edge (the face shows through the clear shield).
  band(P, 0x1a1512, 1.628, 0.02, 0.006);
  // The half mask over the nose and mouth: a dark rubber shell, one large round filter at the front with a yellow rim and a grille.
  P.add('gloss', 0x26282b, ballGeo([0.05, 0.046, 0.042], [0, 1.528, 0.092], 16), hd, undefined, { detail: 0 });
  P.add('gloss', 0x1e1f22, cylBetween([0, 1.512, 0.118], [0, 1.506, 0.146], 0.034, 0.034, 18), hd, undefined, { detail: 0 });
  P.add('matte', tape, cylBetween([0, 1.506, 0.145], [0, 1.5055, 0.151], 0.036, 0.036, 18), hd, undefined, { detail: 0 });
  P.add('matte', 0x111214, cylBetween([0, 1.5055, 0.15], [0, 1.5052, 0.1525], 0.027, 0.027, 18), hd, undefined, { detail: 0 });
  void v;
}

/**
 * P6-013, matched to portrait_human_dock_worker in P6-050 (Chapter 5): a heavyset dock worker on the Kujo boat's pier. The same body
 * (decisions 2026-11-04 art call 2): a yellow rain slicker worn open to the knee (big collar, snaps, flap pockets) over navy rubber
 * bib waders (brass buckles on the bib) and a navy shirt, the hood up over a white hard hat, grey work gloves, black rubber boots
 * on tan soles, a coil of rope over the left shoulder. A weathered face with a goatee. Bare hands.
 */
function dockWorker(P: HumanParts, v: HumanVariant): void {
  // P7-170: a little more saturated than P6-050's 0xae7f1c, so the harbor's wet darkening and warm lamps keep it yellow, not tan.
  const yellow = 0xbc8a12;
  const yellowDark = 0x98700e;
  const navy = 0x262b44;
  const navyDark = 0x1c2034;
  const brass = 0x9a7a3a;
  const coatShade = dirt(1.0, 0.2, { color: 0x6a5a22, amount: 0.22, scale: 11, seed: 17 });
  const navyShade = dirt(0.9, 0.12, { color: 0x3a4058, amount: 0.15, scale: 14, seed: 23 });
  const B = kujoSuit(P, {
    suit: navy,
    cuff: navyDark,
    shade: navyShade,
    top: yellow,
    topShade: coatShade,
    skin: 0xae7654,
    glove: 0x8a8780,
    gloveGroup: 'matte',
    noCuff: true,
    boot: 0x1a1b1d,
    bootRim: 0x0e0f10,
    sole: 0x8a6a44,
    covers: false,
    sleeveEnd: 0.9,
    topSheen: SLICKER_SHEEN,
    suitSheen: WADER_SHEEN,
    build: { belly: 1.0, waist: 1.3, chest: 1.26 },
    head: { jaw: 1.18, chin: 0.004, brow: 1.15, nose: 1.1, cheek: 1.14, lips: 0.9, hollow: 0.2, neck: 1.25 },
  });
  const Tt = B.torso;
  // Short grey work glove cuffs inside the coat's sleeve ends.
  for (const side of ['L', 'R'] as const) wristBand(P, B, side, 0.868, 0.912, 0x7f7c74, 0.006, 1.08, 'matte', 1.2);
  // The coat open at the front: the navy bib (and the shirt above it) between the coat's two front edges, the big collar.
  const bibArc = 0.3;
  P.add('matte', navy, loft(levelsDown(1.44, 0.97, 0.04, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.004, rz: rz + 0.004 }; }), { n: 6, arc: [-bibArc, bibArc * 2], step: 0 }), torsoChain, undefined, { shade: navyShade, detail: 1, sheen: WADER_SHEEN });
  for (const s of [1, -1]) {
    const a0 = s === 1 ? bibArc - 0.02 : -bibArc - 0.06;
    P.add('matte', yellow, loft(levelsDown(1.43, 1.04, 0.04, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.009, rz: rz + 0.009 }; }), { n: 3, arc: [a0, 0.08], step: 0 }), torsoChain, undefined, { shade: coatShade, detail: 1, sheen: SLICKER_SHEEN });
    // The bib's brass buckles at its top corners, the straps up under the coat.
    const bx = s * 0.04;
    strap(P, navyDark, [bx, 1.34, onTorso(B, bx, 1.34, 0.006)], [s * 0.05, 1.43, onTorso(B, s * 0.05, 1.43, 0.006)], 0.02, 0.004, bone('chest'));
    P.add('gloss', brass, boxGeo([0.024, 0.02, 0.006], [bx, 1.335, onTorso(B, bx, 1.335, 0.009)], [-0.05, s * 0.2, 0], 0.003), bone('chest'), undefined, { detail: 0 });
  }
  kujoFront(P, B, yellow, navyDark, SLICKER_SHEEN);
  // Snaps down the coat's left front edge.
  for (const y of [1.36, 1.26, 1.16, 1.08]) button(P, brass, [0.066, y, onTorso(B, 0.066, y, 0.011)], y > 1.2 ? bone('chest') : bone('spine'), 0.0058);
  // The coat's skirt to the knee in four panels that swing with the thighs, open at the front over the waders, a vent at the back.
  const skirt = (y: number, g: number, x: number, z: number): LoftLevel => {
    const [rx, rz] = Tt(Math.min(1.06, Math.max(0.95, y)));
    return { y, rx: Math.max(rx + g, x), rz: Math.max(rz + g, z) };
  };
  const lv: LoftLevel[] = [skirt(1.06, 0.01, 0, 0), skirt(0.98, 0.016, 0.226, 0.152), skirt(0.9, 0.02, 0.246, 0.166), skirt(0.78, 0.022, 0.256, 0.176), skirt(0.66, 0.024, 0.264, 0.182), skirt(0.55, 0.024, 0.272, 0.188)];
  panel(P, yellow, lv, [0.3, 1.46], longFlapChain('coatFL'), 0.016, 7, 0, 14, 0, coatShade, 1.2, SLICKER_SHEEN);
  panel(P, yellow, lv, [-1.76, 1.46], longFlapChain('coatFR'), 0.016, 7, 2.1, 14, 0.002, coatShade, 1.2, SLICKER_SHEEN);
  panel(P, yellowDark, lv, [Math.PI / 2 + 0.1, 1.38], longFlapChain('coatBL'), 0.018, 6, 0.7, 12, 0.003, coatShade, 1.2, SLICKER_SHEEN);
  panel(P, yellowDark, lv, [-Math.PI + 0.04, 1.38], longFlapChain('coatBR'), 0.018, 6, 1.9, 12, 0.004, coatShade, 1.2, SLICKER_SHEEN);
  // A big flap pocket on each front panel.
  for (const s of [1, -1]) {
    const a = s * 0.78;
    const y = 0.87;
    const rx = 0.25;
    const rz = 0.17;
    const yaw = Math.atan2(Math.sin(a) / rx, Math.cos(a) / rz);
    const out = 0.012;
    const pos = (yy: number, d: number): V3 => [(rx + d) * Math.sin(a), yy, (rz + d) * Math.cos(a)];
    const chain = longFlapChain(s === 1 ? 'coatFL' : 'coatFR');
    P.add('matte', yellow, boxGeo([0.11, 0.12, 0.008], pos(y, out), [0, yaw, 0], 0.004), chain, undefined, { shade: coatShade, detail: 1.2, sheen: SLICKER_SHEEN });
    P.add('matte', yellowDark, boxGeo([0.118, 0.034, 0.01], pos(y + 0.064, out + 0.004), [0.12, yaw, 0], 0.004), chain, undefined, { detail: 1, sheen: SLICKER_SHEEN });
  }
  // P7-170: the coil of rope hung on his right shoulder and down his chest (as in the portrait), clear of the coat.
  ropeCoil(P, B, [0x8a6440, 0x76532f, 0x926c46, 0x6f4e2c, 0x84603c, 0x7c5834]);
  // Dark hair under the hat, the white hard hat (shell, ridge, a front peak), the hood up over it, the drawcord toggles.
  hair(P, { color: 0x221c18, crown: 0.0, volume: -0.002, front: 1.632, sideburn: 1.574, ear: 1.6, nape: 1.545, grow: 0.004, n: 24 });
  const hd = bone('head');
  // Matte: a gloss shell and peak caught the lab's rim lights as hot spots.
  P.add('matte', 0xcfccc2, loft([{ y: 1.622, rx: 0.104, rz: 0.118 }, { y: 1.652, rx: 0.104, rz: 0.118 }, { y: 1.674, rx: 0.093, rz: 0.106 }, { y: 1.688, rx: 0.07, rz: 0.08 }], { n: 26, step: 0.012, capBottom: true, domeTop: 0.008, domeN: 3 }), hd, undefined, { detail: 0 });
  P.add('matte', 0xc6c3b8, loft([{ y: 1.628, rx: 0.106, rz: 0.12 }, { y: 1.62, rx: 0.114, rz: 0.142, cz: 0.012 }, { y: 1.614, rx: 0.116, rz: 0.15, cz: 0.016 }, { y: 1.611, rx: 0.11, rz: 0.144, cz: 0.014 }], { n: 16, arc: [-1.15, 2.3], step: 0 }), hd, undefined, { detail: 0 });
  const hood = (y: number, rx: number, rz: number, cz = 0): LoftLevel => ({ y, rx, rz, cz });
  P.add('matte', yellow, loft([hood(1.672, 0.118, 0.13), hood(1.692, 0.1, 0.112)], { n: 22, step: 0, domeTop: 0.022, domeN: 3 }), hd, undefined, { shade: coatShade, detail: 1.2, sheen: SLICKER_SHEEN });
  P.add('matte', yellow, loft([hood(1.676, 0.118, 0.13), hood(1.645, 0.126, 0.138), hood(1.612, 0.13, 0.142), hood(1.58, 0.122, 0.132), hood(1.545, 0.11, 0.118, 0.004), hood(1.515, 0.1, 0.108, 0.002), hood(1.5, 0.098, 0.106, -0.006)], { arc: [1.2, Math.PI * 2 - 2.4], n: 22, step: 0.015 }), hd, undefined, { shade: coatShade, detail: 1.2, sheen: SLICKER_SHEEN });
  P.add('matte', yellow, loft([hood(1.505, 0.1, 0.106, -0.008), hood(1.47, 0.12, 0.118, -0.012), hood(1.44, 0.138, 0.128, -0.012)], { arc: [0.7, Math.PI * 2 - 1.4], n: 20, step: 0.015 }), neckChain, undefined, { detail: 1.2, sheen: SLICKER_SHEEN });
  for (const s2 of [1, -1]) {
    P.add('matte', 0x2a2a2c, cylBetween([s2 * 0.07, 1.505, 0.075], [s2 * 0.072, 1.455, 0.098], 0.0022, 0.0022, 5), hd, undefined, { detail: 0 });
    P.add('gloss', 0x1b1c1f, cylBetween([s2 * 0.072, 1.458, 0.097], [s2 * 0.073, 1.44, 0.104], 0.006, 0.006, 8), hd, undefined, { detail: 0 });
  }
  void v;
}

/** P7-170: the dock worker's wet slicker and rubber waders (`PartOpts.sheen`): shiny run-off streaks, never one even plastic shine. */
const SLICKER_SHEEN = 0.85;
const WADER_SHEEN = 0.55;

/**
 * P7-170: a laid rope (three strands): a closed tube through `points` whose surface bulges along three strands twisting down
 * the rope (one strand crossing every `pitch` m along any line), the grooves shaded darker by a per vertex colour. The twist
 * is matched to the loop's length so the seam closes.
 */
function ropeGeo(points: V3[], r: number, seg: number, pitch: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), true);
  const radial = 6;
  const t = new THREE.TubeGeometry(curve, seg, r, radial, true);
  const pos = t.getAttribute('position') as THREE.BufferAttribute;
  const turns = Math.max(1, Math.round(curve.getLength() / pitch));
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let j = 0; j <= seg; j++) {
    const u = j / seg;
    curve.getPointAt(u % 1, c);
    for (let k = 0; k <= radial; k++) {
      const i = j * (radial + 1) + k;
      const w = Math.cos(3 * (k / radial) * Math.PI * 2 - Math.PI * 2 * turns * u);
      v.fromBufferAttribute(pos, i).sub(c).multiplyScalar(1 + 0.13 * w);
      pos.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
      const f = 0.8 + 0.2 * w;
      col[i * 3] = f;
      col[i * 3 + 1] = f;
      col[i * 3 + 2] = f;
    }
  }
  t.setAttribute('color', new THREE.BufferAttribute(col, 3));
  t.deleteAttribute('normal');
  t.deleteAttribute('uv');
  const g = mergeVertices(t, 1e-6);
  t.dispose();
  g.computeVertexNormals();
  return g;
}

/**
 * P7-170 (portrait_human_dock_worker): a coil of thick rope hung on the right shoulder, as in the portrait: each loop goes over
 * the shoulder by the collar and hangs down the front of the right chest to the belly, between the chest's middle and the arm (so
 * the swinging arm stays clear). The loops are bunched where they hang from the shoulder and fan out below (turned a little each
 * way, each one stacked further off the coat), so the holes and the dark gaps between them show: separate turns of laid rope.
 */
function ropeCoil(P: HumanParts, B: BodyOut, colors: readonly number[]): void {
  const Tt = B.torso;
  const r = 0.012;
  const top = new THREE.Vector3(-0.112, 1.49, -0.006);
  const n = colors.length;
  // The coat's front at (x, y): the torso ellipse plus the coat's thickness.
  const front = (x: number, y: number): number => {
    const [rx, rz] = Tt(Math.min(1.44, Math.max(0.95, y)));
    return rz * Math.sqrt(Math.max(0.04, 1 - Math.min(0.96, (x / (rx + 0.012)) ** 2))) + 0.012;
  };
  for (let k = 0; k < n; k++) {
    const f = n > 1 ? k / (n - 1) : 0;
    const fan = (f - 0.5) * 0.3 + (k % 2 ? 0.035 : -0.025);
    const hw = 0.094 + 0.007 * (k % 3);
    const hh = 0.165 + 0.01 * k;
    const off = 0.026 + k * 1.3 * r;
    const pts: V3[] = [];
    const N = 26;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      // In the loop's own plane: from the top (a = 0) round to the bottom (a = pi); then turned about the top by `fan`.
      const lu = hw * Math.sin(a) * (0.75 + 0.25 * (1 - Math.cos(a)) / 2);
      const lv = -hh * (1 - Math.cos(a));
      const x = top.x + lu * Math.cos(fan) - lv * Math.sin(fan);
      const y = top.y + lu * Math.sin(fan) + lv * Math.cos(fan);
      // Hanging down the front, stacked off the coat (a little more at the bottom, where the loops sag out); over the shoulder at the top.
      const hang = front(x, y) + off * (0.8 + 0.4 * smooth((1.38 - y) / 0.3));
      const over = smooth((y - 1.415) / 0.06);
      pts.push([x, y, lerp(hang, top.z + (k - n / 2) * 0.006, over)]);
    }
    P.add('matte', colors[k] as number, ropeGeo(pts, r, 40, 0.1), torsoChain, undefined, { detail: 0.5 });
  }
}

/**
 * P3-012, shared in P6-050: a coil (cable, rope) slung over the left shoulder and across to the right hip: three loose turns round
 * the torso, each `r` thick, the first `clear` m off the torso (more over a coat).
 */
function shoulderCoil(P: HumanParts, B: BodyOut, colors: readonly number[], r: number, clear: number, gap = 0.008): void {
  const Tt = B.torso;
  const c = new THREE.Vector3(-0.025, 1.235, 0);
  const sh = new THREE.Vector3(0.12, 1.456, 0);
  const u = sh.clone().sub(c);
  const R1 = u.length();
  u.normalize();
  for (let k = 0; k < colors.length; k++) {
    const pts: V3[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const p = c.clone().addScaledVector(u, Math.cos(a) * (R1 + gap * k));
      const y = p.y;
      const [rx, rz] = Tt(Math.min(1.47, Math.max(0.93, y)));
      const side = Math.sin(a);
      const rr = Math.max(0.06, rz * Math.sqrt(Math.max(0.05, 1 - Math.min(0.95, (p.x / (rx + 0.02)) ** 2)))) + clear + gap * 0.875 * k;
      pts.push([p.x, y + gap * 0.5 * k, side * rr]);
    }
    P.add('matte', colors[k] as number, tubeGeo(pts, r, 44, 5), torsoChain, undefined, { detail: 0.5 });
  }
}

/**
 * P3-012 (portrait_human_maintenance, STORY Chapter 2, M18): the arcade roof maintenance worker. Faded blue overalls with oil
 * stains, rolled sleeves, grey work gloves, a tool belt (pouches, screwdriver handles, a tape measure, a carabiner), a coil of
 * cable slung over his left shoulder and across his body, brown work boots, a white hard hat with a headlamp on an elastic
 * band (his carried light), and a spare fluorescent tube in his left hand.
 */
function maintenanceWorker(P: HumanParts, v: HumanVariant): void {
  const blue = 0x30558f;
  const blueDark = 0x274674;
  const skin = 0xae7653;
  const oil = { color: 0x3a3428, amount: 0.5, scale: 9, seed: 13 };
  const B = body(P, {
    trouser: blue,
    hemY: 0.15,
    hem: [0.08, 0.09],
    legScale: 1.1,
    shirt: blue,
    sleeve: blue,
    sleeveEnd: 1.01,
    sleeveLoose: 1.18,
    skin,
    glove: 0x8f8a80,
    build: { sh: 1.02, chest: 0.92, belly: 0.55, waist: 0.88, hip: 0.92, neck: 0.95, arm: 0.94 },
    head: { jaw: 1.1, chin: 0.004, brow: 1.1, nose: 1.1, cheek: 1.1, lips: 0.9, hollow: 0.8, neck: 0.95 },
    curl: { L: 0.92, R: 0.45 },
    shirtShade: dirt(1.25, 0.16, oil),
    shirtDetail: 1.4,
    trouserShade: dirt(0.8, 0.22, { ...oil, seed: 21 }),
    trouserDetail: 1.4,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Brown leather work boots: a high padded collar, laces up the front, a thick lugged sole.
    const sp: ShoeSpec = { len: 0.29, halfW: 0.05, sole: 0.03, collar: 0.1, upper: 0x4c3624, soleColor: 0x1c1610, group: 'matte', scuff: 0.35 };
    shoe(P, side, sp);
    for (let i = 0; i < 4; i++) P.add('matte', 0x2a1e14, boxGeo([0.05, 0.005, 0.007], [cx, shoeTop(sp, 0.26 + i * 0.065) + 0.0005, shoeZ(sp, 0.26 + i * 0.065)], [-0.15 - i * 0.05, 0, 0]), fb, undefined, { detail: 0 });
    P.add('matte', 0x5a4330, boxGeo([0.06, 0.012, 0.05], [cx, shoeTop(sp, 0.92) - 0.004, shoeZ(sp, 0.92)], [-0.4, 0, 0], 0.005), fb, undefined, { detail: 0.6 });
    legCuff(P, side, 0.16, 0.08, 0.09, blueDark, 0.03, 0.008);
    // Sleeves rolled to the forearm; grey glove cuffs at the wrist.
    rolledCuff(P, side, 1.02, blueDark, B, 1.18, 0.05);
    wristBand(P, B, side, 0.875, 0.915, 0x7f7a70, 0.006, 1.06, 'matte', 1.2);
  }
  // Overalls: collar, a dark tee at the neck, two chest pockets with flaps, the front placket with buttons, knee patches.
  P.add('matte', 0x23252b, ballGeo([0.026, 0.03, 0.005], [0, 1.418, onTorso(B, 0, 1.418) - 0.003], 10), bone('chest'), undefined, { detail: 0.6 });
  collar(P, B, blue, { y: 1.43, size: 0.95, stand: 0.02, open: 0.6 });
  for (const s of [1, -1]) {
    const px = s * 0.09;
    patchPocket(P, B, blue, px, 1.27, 0.07, 0.075, 0.028);
    button(P, 0x8a8c90, [px, 1.297, onTorso(B, px, 1.297, 0.011)], bone('chest'), 0.005);
  }
  P.add('matte', blueDark, boxGeo([0.022, 0.32, 0.007], [0, 1.2, onTorso(B, 0, 1.2, 0.003)], Z0, 0.003), bone('chest'), undefined, { detail: 1 });
  buttons(P, B, 0x8a8c90, 0, [1.33, 1.24, 1.15], 0.0055);
  // Tool belt: brown leather, a steel buckle, a canvas pouch on each hip with handles in it, a tape measure, a carabiner.
  P.add('matte', 0x4a3424, loft(levelsDown(1.04, 0.995, 0.0225, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.008, rz: rz + 0.01 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 0.8 });
  P.add('gloss', 0x9a9c9e, boxGeo([0.045, 0.036, 0.008], [0, 1.018, Tt(1.018)[1] + 0.014], Z0, 0.003), bone('pelvis'), undefined, { detail: 0 });
  for (const s of [1, -1]) {
    const x = s * 0.15;
    const z = onTorso(B, x, 0.98, 0.03);
    const yaw = s * 0.55;
    P.add('matte', 0x5a5234, boxGeo([0.085, 0.1, 0.035], [x, 0.955, z], [0, yaw, 0], 0.008), bone('pelvis'), undefined, { detail: 1.4 });
    const tops: Array<[number, number, number]> = s === 1 ? [[-0.018, 0xb02a22, 0.05], [0.006, 0xd8a820, 0.045], [0.026, 0xb02a22, 0.04]] : [[-0.02, 0x2a5aa0, 0.045], [0.012, 0x8a8c90, 0.06]];
    for (const [dx, col, h] of tops) {
      const px = x + dx * Math.cos(yaw);
      const pz = z - dx * Math.sin(yaw);
      P.add('gloss', col, cylGeo(0.0075, 0.0085, h, [px, 1.005 + h / 2 - 0.01, pz], Z0, 8), bone('pelvis'), undefined, { detail: 0 });
    }
  }
  P.add('gloss', 0xd8661c, cylGeo(0.028, 0.028, 0.03, [0.085, 0.965, Tt(0.97)[1] + 0.03], [Math.PI / 2, 0, 0], 16), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x2a2a2c, cylGeo(0.012, 0.012, 0.032, [0.085, 0.965, Tt(0.97)[1] + 0.032], [Math.PI / 2, 0, 0], 10), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0xb0b4b8, tubeGeo([[-0.075, 1.0, Tt(1.0)[1] + 0.02], [-0.082, 0.96, Tt(0.97)[1] + 0.03], [-0.07, 0.94, Tt(0.96)[1] + 0.028], [-0.064, 0.975, Tt(0.98)[1] + 0.024]], 0.0028, 14, 5), bone('pelvis'), undefined, { detail: 0 });
  // The coil of cable over his left shoulder and across to his right hip: three loose turns round the torso.
  shoulderCoil(P, B, [0x202022, 0x2a2a2c, 0x202022], 0.0085, 0.016);
  P.add('matte', 0xc8641c, cylBetween([-0.13, 1.11, onTorso(B, -0.13, 1.11, 0.02)], [-0.12, 1.07, onTorso(B, -0.12, 1.07, 0.024)], 0.006, 0.006, 6), torsoChain, undefined, { detail: 0 });
  // Grey hair under the hard hat, the hat (a white shell, a ridge, the brim), the headlamp band round it and the lamp.
  hair(P, { color: 0x8a8680, crown: 0.0, volume: -0.002, front: 1.642, sideburn: 1.574, ear: 1.6, nape: 1.545, grow: 0.004, n: 24 });
  const hd = bone('head');
  P.add('gloss', 0xdcd9cf, loft([{ y: 1.622, rx: 0.106, rz: 0.12 }, { y: 1.652, rx: 0.106, rz: 0.12 }, { y: 1.676, rx: 0.095, rz: 0.108 }, { y: 1.69, rx: 0.07, rz: 0.08 }], { n: 26, step: 0.012, capBottom: true, domeTop: 0.008, domeN: 3 }), hd, undefined, { detail: 0 });
  P.add('gloss', 0xd2cfc4, loft([{ y: 1.628, rx: 0.108, rz: 0.122 }, { y: 1.62, rx: 0.124, rz: 0.146, cz: 0.012 }, { y: 1.614, rx: 0.126, rz: 0.15, cz: 0.014 }, { y: 1.611, rx: 0.12, rz: 0.144, cz: 0.012 }], { n: 26, step: 0 }), hd, undefined, { detail: 0 });
  P.add('gloss', 0xd2cfc4, boxGeo([0.016, 0.01, 0.17], [0, 1.69, 0.0], Z0, 0.004), hd, undefined, { detail: 0 });
  P.add('matte', 0x1b1b1e, loft([{ y: 1.66, rx: 0.108, rz: 0.122 }, { y: 1.656, rx: 0.111, rz: 0.125 }, { y: 1.642, rx: 0.111, rz: 0.125 }, { y: 1.638, rx: 0.108, rz: 0.122 }], { n: 26, step: 0 }), hd, undefined, { detail: 0.3 });
  P.add('gloss', 0x1b1b1e, boxGeo([0.045, 0.03, 0.022], [0, 1.65, -0.13], Z0, 0.006), hd, undefined, { detail: 0 });
  if (v.lamp) {
    P.add('gloss', 0x2a2b2e, boxGeo([0.05, 0.032, 0.02], [0, v.lamp.lens[1] + 0.006, 0.13], Z0, 0.007), hd, undefined, { detail: 0 });
    bodyLamp(P, v.lamp, { body: 0x2a2b2e, len: 0.028, r: 0.0145 });
  }
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

// ---------------------------------------------------------------------------------------------------------------------
// P4-014 and P4-015: Chapter 3 humans (portrait_human_priest, _old_cook, _dogcatcher, _attendant, _bather; Mori at the bath).

/** A kimono style front: two crossed collar bands (left over right) from the back of the neck down to the waist, and the under collar in the V. */
function crossCollar(P: HumanParts, B: BodyOut, color: number, under: number, o: { y0?: number; y1?: number; w?: number; t?: number; open?: number } = {}): void {
  const y0 = o.y0 ?? 1.455;
  const y1 = o.y1 ?? 1.1;
  const w = o.w ?? 0.04;
  const t = o.t ?? 0.009;
  const x0 = o.open ?? 0.075;
  // The under collar (a band round the neck) shows in the V.
  P.add('matte', under, loft([{ y: 1.5, rx: 0.066, rz: 0.064, cz: -0.006 }, { y: 1.465, rx: 0.08, rz: 0.075 }, { y: 1.43, rx: 0.112, rz: 0.09 }], { arc: [0.6, Math.PI * 2 - 1.2], n: 22, step: 0.01 }), bone('chest'), undefined, { detail: 1 });
  P.add('matte', under, ballGeo([0.02, 0.05, 0.006], [0, 1.39, onTorso(B, 0, 1.39) - 0.001], 10), bone('chest'), undefined, { detail: 0.8 });
  // Right panel under, then the left over it (crossing to his right hip), on the torso's curve in two pieces each.
  const run = (from: number, to: number, c: number, grow: number): void => {
    const pt = (k: number): V3 => {
      const x = lerp(from, to, k);
      const y = lerp(y0, y1, k);
      return [x, y, onTorso(B, x, y, grow)];
    };
    strap(P, c, pt(0), pt(0.52), w, t, bone('chest'));
    strap(P, c, pt(0.48), pt(1), w, t, bone(y1 > 1.2 ? 'chest' : 'spine'));
  };
  run(-x0, 0.06, dark(color, 0.94), 0.004);
  run(x0, -0.07, color, 0.009);
  P.add('matte', color, loft([{ y: 1.5, rx: 0.07, rz: 0.068, cz: -0.008 }, { y: 1.47, rx: 0.084, rz: 0.078, cz: -0.004 }, { y: 1.43, rx: 0.122, rz: 0.094 }], { arc: [0.95, Math.PI * 2 - 1.9], n: 22, step: 0.01 }), bone('chest'), undefined, { detail: 1.2 });
}

/** A wide kimono sleeve: a deep loft along the arm from `y0` to the cuff at `y1`, hanging below the forearm (bound to the arm). */
function wideSleeve(P: HumanParts, B: BodyOut, side: 'L' | 'R', color: number, y0: number, y1: number, deep: number, shade?: Shade): void {
  const ax = (side === 'L' ? 1 : -1) * BODY.shoulderX;
  const lv: LoftLevel[] = [];
  for (let i = 0; i <= 6; i++) {
    const y = lerp(y0, y1, i / 6);
    const [rx, rz] = armAt(y, B.build.arm);
    const k = smooth((y0 - y) / 0.12) * (1 - 0.3 * smooth((y1 + 0.05 - y) / 0.05));
    lv.push({ y, rx: rx * 1.25 + 0.012, rz: rz * 1.25 + 0.012 + deep * k, cx: ax, cz: armBend(y) - deep * 0.25 * k });
  }
  P.add('matte', color, loft(lv, { n: 16, step: 0.05, capBottom: false }), armChain(side), undefined, { crease: true, shade, detail: 1.1 });
}

/** Bare feet in flat bath slippers: the foot (with toes), a plastic sole slab and a wide strap over the instep. */
function bathSlippers(P: HumanParts, skin: number, color: number): void {
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    const sp: ShoeSpec = { len: 0.262, halfW: 0.043, sole: 0.026, collar: 0.04, upper: skin, soleColor: color, group: 'matte', noSole: true };
    shoe(P, side, sp);
    P.add('gloss', color, boxGeo([0.108, 0.02, 0.29], [cx, 0.01, 0.068], Z0, 0.008), fb, 'shoe', { detail: 0 });
    P.add('gloss', dark(color, 0.85), loft([{ y: 0.075, rx: 0.058, rz: 0.05, cx, cz: 0.1 }, { y: 0.03, rx: 0.06, rz: 0.054, cx, cz: 0.1 }], { n: 18, step: 0, arc: [-1.45, 2.9] }), fb, undefined, { detail: 0 });
    for (const [i, w] of [0.0125, 0.0105, 0.0095, 0.0088, 0.008].entries()) P.add('matte', skin, ballGeo([w, 0.0075, 0.0135 - i * 0.0007], [cx - s * 0.0335 + s * i * 0.0148, 0.031, shoeZ(sp, 0.99) + 0.002 - i * 0.002], 8), fb, undefined, { detail: 0.3 });
  }
}

/**
 * A towel wrapped from the waist to the knee (bathers, Mori at the bath). It is built like loose shorts so it follows the thighs
 * walking and sitting: a wrap over the hips, a loose terry tube round each thigh to the hem, and the towel's front overlap as two
 * panels over the front of the thighs (they lie along the thighs when he sits), with the rolled top edge and the tucked end at his
 * left hip. Nothing under it ever shows: the hips are cloth, and the tubes overlap between the legs.
 */
function towelWrap(P: HumanParts, B: BodyOut, color: number, hem: number, legScale = 1): void {
  const Tt = B.torso;
  const top = 1.05;
  const sh = dirt(0.35, 0.05);
  const terry = (a: number, t: number): number => 1 + 0.01 * Math.sin(a * 29) + 0.018 * smooth(t) * Math.sin(a * 5 + t * 3);
  // P4-044: the wrap's top follows the lower back like the torso under it (on the pelvis alone it stood off the back as a tub's
  // rim when he slumped); the front overlap the same above the belt.
  const waist = torsoChain;
  const overlap = (flap: 'coatFL' | 'coatFR'): Bind => ({ chain: ['spine', 'pelvis', flap], ys: [BODY.spineY, BODY.hipY + 0.03], blends: [0.06, 0.06] });
  // Hips: from the waist to the top of the thighs.
  P.add('matte', color, loft([{ y: top, rx: Tt(top)[0] + 0.014, rz: Tt(top)[1] + 0.016 }, { y: 0.96, rx: 0.176 * B.build.hip + 0.016, rz: Tt(0.97)[1] + 0.02 }, { y: 0.88, rx: 0.19 * B.build.hip + 0.018, rz: 0.124 + B.build.belly * 0.012 }, { y: 0.8, rx: 0.17 * B.build.hip + 0.02, rz: 0.118 }], { n: 28, step: 0.03, capBottom: true, radial: terry }), waist, undefined, { shade: sh, detail: 0.9 });
  // A loose tube round each thigh to the hem.
  for (const side of ['L', 'R'] as const) {
    const cx = (side === 'L' ? 1 : -1) * BODY.hipHalf;
    // P4-044: it starts at the top of the body's thigh (0.99) snug over it and loosens below, so a seated man's thigh never shows
    // between the hip wrap and the tube (it started at 0.94, under the thigh's top).
    const lv = levelsDown(1.0, hem, 0.06, (y) => {
      const [rx, rz] = legAt(y);
      const g = smooth((1.0 - y) / 0.08);
      const k = lerp(1.02, 1.22 + 0.12 * smooth((0.75 - y) / 0.25), g);
      const pad = lerp(0.006, 0.016, g);
      // Loose over the front of the thigh, snug at the back (under the thigh when he sits: a loose back sank through the seat).
      const front = rz * legScale * k + pad;
      const back = rz * legScale * lerp(1.02, 1.06, g) + 0.006;
      return { y, rx: rx * legScale * k + pad, rz: (front + back) / 2, cz: (front - back) / 2, cx: cx * (1 + 0.15 * smooth((0.85 - y) / 0.3)) };
    });
    P.add('matte', color, loft(lv, { n: 20, step: 0.05, radial: terry }), legChain(side), undefined, { shade: sh, detail: 0.9 });
    // A thick rolled hem.
    const [hx, hz] = legAt(hem);
    const k = 1.34;
    const hf = hz * legScale * k + 0.016;
    const hb = hz * legScale * 1.06 + 0.006;
    const hr = { rx: hx * legScale * k + 0.016, rz: (hf + hb) / 2, cz: (hf - hb) / 2, cx: cx * 1.15 };
    P.add('matte', dark(color, 0.97), loft([{ y: hem + 0.012, rx: hr.rx + 0.003, rz: hr.rz + 0.003, cz: hr.cz, cx: hr.cx }, { y: hem, rx: hr.rx + 0.007, rz: hr.rz + 0.007, cz: hr.cz, cx: hr.cx }, { y: hem - 0.008, rx: hr.rx + 0.002, rz: hr.rz + 0.002, cz: hr.cz, cx: hr.cx }], { n: 20, step: 0 }), legChain(side), undefined, { shade: sh, detail: 0.9 });
  }
  // The overlap down the front, over both thighs: it follows each thigh (it lies along them when he sits).
  const front: LoftLevel[] = [
    { y: top, rx: Tt(top)[0] + 0.02, rz: Tt(top)[1] + 0.024 },
    { y: 0.92, rx: 0.2 * B.build.hip + 0.02, rz: Tt(0.95)[1] + 0.03 },
    { y: 0.75, rx: 0.2 * B.build.hip + 0.025, rz: 0.15 + B.build.belly * 0.01 },
    { y: hem + 0.02, rx: 0.2 * B.build.hip + 0.025, rz: 0.15 + B.build.belly * 0.006 },
  ];
  P.add('matte', color, loft(front, { arc: [-0.05, 0.85], n: 10, step: 0.05, radial: terry }), overlap('coatFL'), undefined, { shade: sh, detail: 0.9 });
  P.add('matte', dark(color, 0.97), loft(front.map((l) => ({ ...l, rx: l.rx - 0.004, rz: l.rz - 0.004 })), { arc: [-0.8, 0.85], n: 10, step: 0.05, radial: terry }), overlap('coatFR'), undefined, { shade: sh, detail: 0.9 });
  // The rolled top edge, and the tucked end at his left hip.
  P.add('matte', color, loft(levelsDown(top + 0.012, top - 0.018, 0.01, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.026, rz: rz + 0.03 }; }), { n: 28, step: 0, radial: terry }), waist, undefined, { shade: sh, detail: 0.9 });
  const tz = Tt(1.0)[1];
  P.add('matte', dark(color, 0.95), boxGeo([0.06, 0.12, 0.012], [0.12, 0.99, tz + 0.035], [-0.05, 0.6, 0.1], 0.005), waist, undefined, { shade: sh, detail: 0.9 });
}

/** A small towel over one shoulder (bathers): a strip lying over the shoulder, hanging down the chest and the back. */
function shoulderTowel(P: HumanParts, B: BodyOut, side: 'L' | 'R', color: number): void {
  const s = side === 'L' ? 1 : -1;
  const x = s * 0.115;
  // P4-044: the shoulder is the same both sides (shoulderTop measures the left: for a right shoulder towel it found nothing and
  // fell back to 1.4, under the shoulder's skin, so only slivers of the strip showed).
  const top = shoulderTop(B, Math.abs(x), 1.0) + 0.008;
  const zf = onTorso(B, x, 1.3, 0.012);
  const zb = -onTorso(B, x, 1.3, 0.012);
  const pts: V3[] = [[x, 1.1, onTorso(B, x, 1.1, 0.014)], [x, 1.32, zf + 0.004], [x, top - 0.02, 0.06], [x, top, 0], [x, top - 0.02, -0.06], [x, 1.3, zb - 0.004], [x, 1.14, -onTorso(B, x, 1.14, 0.014)]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as V3;
    const b = pts[i + 1] as V3;
    const c = mid(a, b);
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const rx = Math.atan2(d.z, d.y);
    // P4-044: skinned like the torso under it (a strip on a single bone stood off the back as white slivers when he slumped).
    P.add('matte', color, boxGeo([0.1, len + 0.012, 0.012], c, [rx, 0, 0], 0.005), torsoChain, undefined, { detail: 0.9, shade: dirt(0.3, 0.05) });
  }
}

function priest(P: HumanParts, v: HumanVariant): void {
  const white = 0xc2bfb6;
  const blue = 0x7590b8;
  const blueDark = 0x6680a6;
  const skin = 0xc99a76;
  const B = body(P, {
    trouser: blue,
    hemY: 0.13,
    legRows: [
      [0.99, 0.11, 0.112],
      [0.9, 0.13, 0.13],
      [0.75, 0.13, 0.13],
      [0.55, 0.125, 0.125],
      [0.35, 0.12, 0.12],
      [0.2, 0.115, 0.115],
      [0.13, 0.112, 0.112],
    ],
    shirt: white,
    sleeve: white,
    sleeveEnd: 0.92,
    sleeveLoose: 1.3,
    skin,
    sock: white,
    build: { sh: 0.92, chest: 0.9, waist: 0.9, hip: 0.95, neck: 0.9, arm: 0.88 },
    head: { jaw: 0.92, chin: 0.004, brow: 1.0, nose: 1.08, cheek: 0.95, lips: 0.85, ear: 1.05, hollow: 0.5, neck: 0.9 },
    curl: { L: 0.55, R: 0.9 },
    shirtShade: dirt(0.6, 0.08, { color: 0xc8c2b0, amount: 0.25, scale: 11 }),
    shirtDetail: 1.2,
    trouserShade: dirt(0.5, 0.1),
    trouserDetail: 1.2,
  });
  const Tt = B.torso;
  // White tabi on wooden geta (a plank on two teeth, a dark thong).
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    const sp: ShoeSpec = { len: 0.265, halfW: 0.042, sole: 0.04, collar: 0.05, upper: white, soleColor: 0x6a4a28, group: 'matte', noSole: true };
    shoe(P, side, sp);
    P.add('matte', 0x8a6a40, boxGeo([0.1, 0.016, 0.27], [cx, 0.032, 0.063], Z0, 0.005), fb, 'shoe', { detail: 0.8 });
    P.add('matte', 0x5a3e22, boxGeo([0.1, 0.026, 0.03], [cx, 0.013, -0.012], Z0, 0.006), fb, undefined, { detail: 0.8 });
    P.add('matte', 0x5a3e22, boxGeo([0.1, 0.026, 0.03], [cx, 0.013, 0.155], Z0, 0.006), fb, undefined, { detail: 0.8 });
    // The tabi's split toe, and the thong.
    P.add('matte', 0xcfcdc6, boxGeo([0.004, 0.022, 0.03], [cx - s * 0.012, shoeTop(sp, 0.92) - 0.012, shoeZ(sp, 0.92)], Z0, 0.0015), fb, undefined, { detail: 0 });
    P.add('matte', 0x23202a, boxGeo([0.1, 0.008, 0.02], [cx, shoeTop(sp, 0.44) + 0.0015, shoeZ(sp, 0.44)], [0.12, 0, 0], 0.003), fb, undefined, { detail: 0.6 });
  }
  // Hakama: four pleated panels from the waist to just over the ankles (they swing with the legs), the ties round the waist with a
  // flat bow at the front, and the stiff back board.
  const lv: LoftLevel[] = [
    { y: 1.07, rx: Tt(1.07)[0] + 0.016, rz: Tt(1.07)[1] + 0.02 },
    { y: 0.95, rx: 0.2, rz: 0.15 },
    { y: 0.75, rx: 0.226, rz: 0.168 },
    { y: 0.5, rx: 0.245, rz: 0.182 },
    { y: 0.3, rx: 0.256, rz: 0.19 },
    { y: 0.16, rx: 0.262, rz: 0.194 },
  ];
  const pleats = dirt(0.6, 0.1);
  const pleat = (arc: [number, number], flap: 'coatFL' | 'coatFR' | 'coatBL' | 'coatBR', c: number, phase: number, grow: number): void => {
    const fixed = lv.map((l) => ({ ...l, rx: l.rx + grow, rz: l.rz + grow }));
    P.add('matte', c, loft(fixed, { arc, n: 15, step: 0.065, radial: (a, t) => 1 + (0.012 + 0.03 * smooth(t)) * Math.abs(Math.sin(a * 6 + phase)) }), longFlapChain(flap), undefined, { shade: pleats, detail: 1.2, crease: true });
  };
  pleat([0.02, 1.62], 'coatFL', blue, 0, 0.002);
  pleat([-1.64, 1.62], 'coatFR', blue, 0.7, 0);
  pleat([1.5, 1.68], 'coatBL', blueDark, 0.3, 0.003);
  pleat([-3.18, 1.68], 'coatBR', blueDark, 1.1, 0.005);
  P.add('matte', blue, loft(levelsDown(1.1, 1.045, 0.014, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.022, rz: rz + 0.026 }; }), { n: 28, step: 0 }), bone('spine'), undefined, { detail: 1.2 });
  const kz = Tt(1.075)[1] + 0.034;
  P.add('matte', blueDark, boxGeo([0.1, 0.03, 0.016], [0, 1.072, kz], [0, 0, 0], 0.006), bone('spine'), undefined, { detail: 1.2 });
  P.add('matte', blueDark, boxGeo([0.022, 0.08, 0.014], [-0.012, 1.04, kz + 0.002], [0.1, 0, 0.25], 0.005), bone('spine'), undefined, { detail: 1.2 });
  P.add('matte', blueDark, boxGeo([0.022, 0.08, 0.014], [0.014, 1.04, kz + 0.002], [0.1, 0, -0.25], 0.005), bone('spine'), undefined, { detail: 1.2 });
  P.add('matte', blueDark, boxGeo([0.16, 0.09, 0.016], [0, 1.08, -(Tt(1.08)[1] + 0.03)], [0.12, 0, 0], 0.008), bone('spine'), undefined, { detail: 1 });
  // Hakui: the crossed white collar and the deep sleeves.
  crossCollar(P, B, white, 0xf4f2ec, { y1: 1.1 });
  for (const side of ['L', 'R'] as const) wideSleeve(P, B, side, white, 1.24, 0.93, 0.07, dirt(0.5, 0.06));
  // Hair tied back under the eboshi: black, short at the sides; the tall black lacquered eboshi, a white chin cord.
  hair(P, { color: 0x15110f, crown: 0.0, volume: -0.002, front: 1.64, sideburn: 1.575, ear: 1.6, nape: 1.55, grow: 0.004, n: 24 });
  const hd = bone('head');
  P.add('matte', 0x121214, loft([
    { y: 1.62, rx: 0.098, rz: 0.112, cz: -0.008 },
    { y: 1.68, rx: 0.094, rz: 0.11, cz: -0.012 },
    { y: 1.76, rx: 0.08, rz: 0.1, cz: -0.022 },
    { y: 1.83, rx: 0.06, rz: 0.086, cz: -0.036 },
    { y: 1.87, rx: 0.036, rz: 0.06, cz: -0.046 },
  ], { n: 22, step: 0.02, capBottom: true, domeTop: 0.012, domeN: 3, radial: (a, t) => 1 + 0.025 * t * Math.sin(a * 2 + 1.2) }), hd, undefined, { detail: 0.2 });
  for (const sd of [1, -1]) P.add('matte', 0xe6e2d6, cylBetween([sd * 0.088, 1.625, 0.02], [sd * 0.062, 1.485, 0.045], 0.0025, 0.0025, 5), hd, undefined, { detail: 0 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function oldCook(P: HumanParts, v: HumanVariant): void {
  const samue = 0x34343a;
  const apronC = 0xc9bfa6;
  const skin = 0xb98a66;
  const B = body(P, {
    trouser: 0x1a1a1e,
    hemY: 0.17,
    legScale: 1.14,
    hem: [0.086, 0.092],
    shirt: samue,
    sleeve: samue,
    sleeveEnd: 1.13,
    sleeveLoose: 1.2,
    skin,
    sock: 0x1c1c20,
    build: { sh: 1.12, chest: 1.18, belly: 1.25, waist: 1.25, hip: 1.12, neck: 1.25, arm: 1.32 },
    head: { jaw: 1.16, chin: -0.003, brow: 1.22, nose: 1.15, cheek: 1.12, lips: 1.0, ear: 1.15, hollow: 0.4, neck: 1.05 },
    curl: { L: 0.75, R: 0.85 },
    shirtShade: dirt(1.2, 0.14),
    shirtDetail: 1.3,
    trouserShade: dirt(0.6, 0.15),
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    const fb = bone(side === 'L' ? 'footL' : 'footR');
    // Old white kitchen clogs, scuffed.
    const sp: ShoeSpec = { len: 0.28, halfW: 0.05, sole: 0.034, collar: 0.045, upper: 0xd8d4c8, soleColor: 0xb4b0a4, group: 'matte', toe: 1.4, scuff: 0.4 };
    shoe(P, side, sp);
    P.add('matte', 0xcac6ba, loft([{ y: 0.078, rx: 0.052, rz: 0.04, cx, cz: -0.04 }, { y: 0.05, rx: 0.054, rz: 0.04, cx, cz: -0.04 }], { n: 16, step: 0, arc: [Math.PI * 0.55, Math.PI * 0.9] }), fb);
    legCuff(P, side, 0.19, 0.086, 0.092, 0x26262c, 0.04, 0.01);
    rolledCuff(P, side, 1.125, 0x4a4a52, B, 1.2, 0.055);
  }
  // Samue: the crossed dark collar over a white undershirt, a tie at the side.
  crossCollar(P, B, samue, 0xd8d4c8, { y1: 1.12, w: 0.038, open: 0.07 });
  P.add('matte', samue, loft([{ y: 1.08, rx: Tt(1.08)[0] + 0.008, rz: Tt(1.08)[1] + 0.008 }, { y: 0.98, rx: 0.19, rz: 0.13 }, { y: 0.9, rx: 0.205, rz: 0.135 }], { n: 26, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1.3 });
  // The long apron: from the chest to below the knee in two halves, heavily stained, a cord round the neck and the waist ties.
  const apron: LoftLevel[] = [
    { y: 1.3, rx: Tt(1.3)[0] + 0.018, rz: Tt(1.3)[1] + 0.02 },
    { y: 1.2, rx: Tt(1.2)[0] + 0.018, rz: Tt(1.2)[1] + 0.02 },
    { y: 1.05, rx: Tt(1.05)[0] + 0.016, rz: Tt(1.05)[1] + 0.022 },
    { y: 0.9, rx: 0.215, rz: 0.17 },
    { y: 0.62, rx: 0.222, rz: 0.178 },
    { y: 0.4, rx: 0.226, rz: 0.182 },
  ];
  const old = dirt(1.1, 0.2, { color: 0x9a7a4a, amount: 0.32, scale: 8, seed: 31 });
  panel(P, apronC, apron, [-0.25, 1.1], flapChain('coatFL', true), 0.014, 9, 0, 14, 0.003, old, 1.3);
  panel(P, apronC, apron, [-0.85, 1.1], flapChain('coatFR', true), 0.014, 9, 1.3, 14, 0, old, 1.3);
  P.add('matte', apronC, loft(levelsDown(1.1, 1.06, 0.01, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.026, rz: rz + 0.03 }; }), { n: 28, step: 0 }), bone('spine'), undefined, { detail: 1.4, shade: old });
  for (const sd of [1, -1]) strap(P, dark(apronC, 0.85), [sd * 0.085, 1.45, onTorso(B, sd * 0.085, 1.45, 0.012)], [sd * 0.14, 1.31, onTorso(B, sd * 0.14, 1.31, 0.02)], 0.012, 0.004, bone('chest'));
  const kz = -(Tt(1.08)[1] + 0.03);
  P.add('matte', apronC, ballGeo([0.022, 0.017, 0.015], [0.02, 1.08, kz], 10), bone('spine'), undefined, { shade: old });
  P.add('matte', apronC, ballGeo([0.011, 0.08, 0.006], [0.03, 0.99, kz - 0.004], 8, [-0.1, 0, 0.15]), bone('pelvis'), undefined, { shade: old });
  // A grey towel tucked in at his left hip on the towel bone (the wipe idle takes it).
  P.add('matte', 0x8a8580, ballGeo([0.045, 0.1, 0.01], [0.17, 0.92, 0.12], 12, [0.05, 0.1, 0.12]), bone('towel'), undefined, { detail: 1.4, shade: dirt(1.0, 0.25) });
  // Grey hair, the twisted white headband knotted at his right temple with two short tails.
  hair(P, { color: 0x8e8a84, crown: 0.012, volume: 0.004, front: 1.634, sideburn: 1.585, ear: 1.6, nape: 1.55, ridge: 0.03, ridges: 13, grow: 0.005, n: 28 });
  band(P, 0xece8dc, 1.628, 0.03, 0.013);
  P.add('matte', 0xece8dc, loft([{ y: 1.643, rx: 0.11, rz: 0.125 }, { y: 1.628, rx: 0.115, rz: 0.13 }, { y: 1.613, rx: 0.11, rz: 0.125 }], { n: 30, step: 0, radial: (a) => 1 + 0.035 * Math.sin(a * 14) }), bone('head'), undefined, { detail: 0.6 });
  P.add('matte', 0xece8dc, ballGeo([0.017, 0.015, 0.015], [-0.098, 1.628, 0.035], 10), bone('head'));
  P.add('matte', 0xe2ded2, ballGeo([0.008, 0.035, 0.006], [-0.11, 1.6, 0.05], 8, [0.2, 0.2, 0.5]), bone('head'));
  P.add('matte', 0xe2ded2, ballGeo([0.008, 0.03, 0.006], [-0.106, 1.6, 0.02], 8, [-0.2, 0.3, 0.3]), bone('head'));
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function dogcatcher(P: HumanParts, v: HumanVariant): void {
  const olive = 0x4c5234;
  const oliveDark = 0x3e4329;
  const leather = 0x141414;
  const skin = 0xb28462;
  const B = body(P, {
    trouser: olive,
    hemY: 0.42,
    legRows: [
      [0.99, 0.092, 0.1],
      [0.92, 0.112, 0.118],
      [0.8, 0.116, 0.12],
      [0.66, 0.1, 0.106],
      [0.52, 0.084, 0.092],
      [0.42, 0.074, 0.08],
    ],
    shirt: olive,
    sleeve: olive,
    sleeveEnd: 0.88,
    sleeveLoose: 1.1,
    skin,
    glove: leather,
    ankle: false,
    build: { sh: 1.04, chest: 0.94, belly: 0.0, waist: 0.88, hip: 0.92, neck: 0.95, arm: 0.95 },
    head: { jaw: 0.94, chin: 0.004, brow: 1.15, nose: 1.15, cheek: 1.05, lips: 0.85, ear: 1.1, hollow: 1.0, neck: 0.95 },
    curl: { L: 0.6, R: 0.92 },
    shirtShade: dirt(1.1, 0.12),
    shirtDetail: 1.25,
    trouserShade: dirt(0.9, 0.14),
    trouserDetail: 1.2,
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    // Tall black leather boots to under the knee, the breeches bloused over their tops.
    const sp: ShoeSpec = { len: 0.285, halfW: 0.048, sole: 0.026, collar: 0.08, upper: 0x161616, soleColor: 0x0c0c0c, group: 'gloss', soleGroup: 'matte', scuff: 0.25 };
    shoe(P, side, sp);
    soleBand(P, side, sp, 0x0e0e0e, 0.014, 0.022, 'matte');
    P.add('gloss', 0x181818, loft([{ y: 0.46, rx: 0.068, rz: 0.074, cx }, { y: 0.36, rx: 0.06, rz: 0.066, cx }, { y: 0.24, rx: 0.052, rz: 0.06, cx }, { y: 0.13, rx: 0.048, rz: 0.058, cx }, { y: 0.09, rx: 0.046, rz: 0.058, cx }], { n: 18, step: 0.04, capTop: true }), legChain(side), undefined, { detail: 0 });
    legCuff(P, side, 0.45, 0.076, 0.082, oliveDark, 0.05, 0.014);
    gloveCuff(P, B, side, leather, 1.12);
  }
  // Uniform jacket to the hip with a belt and buckle, a pouch, four buttons, two chest pockets, a stand collar with patches.
  P.add('matte', olive, loft([{ y: 1.06, rx: Tt(1.06)[0] + 0.006, rz: Tt(1.06)[1] + 0.006 }, { y: 0.98, rx: 0.176, rz: 0.114 }, { y: 0.9, rx: 0.19, rz: 0.124 }, { y: 0.84, rx: 0.194, rz: 0.13 }], { n: 28, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1.25 });
  P.add('gloss', 0x2a1e14, loft(levelsDown(1.06, 1.0, 0.012, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.016, rz: rz + 0.018 }; }), { n: 28, step: 0 }), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x9a8a5a, boxGeo([0.04, 0.034, 0.008], [0, 1.03, Tt(1.03)[1] + 0.022], Z0, 0.004), bone('pelvis'), undefined, { detail: 0 });
  P.add('gloss', 0x2a1e14, boxGeo([0.07, 0.08, 0.035], [0.15, 0.98, 0.07], [0, 0.5, 0], 0.01), bone('pelvis'), undefined, { detail: 0.4 });
  buttons(P, B, 0x8a7a4a, 0, [1.36, 1.27, 1.18, 1.09], 0.0068);
  for (const sd of [1, -1]) {
    const px = sd * 0.09;
    patchPocket(P, B, oliveDark, px, 1.27, 0.066, 0.064, 0.026);
    button(P, 0x8a7a4a, [px, 1.292, onTorso(B, px, 1.292, 0.01)], bone('chest'), 0.0052);
  }
  P.add('matte', oliveDark, loft([{ y: 1.43, rx: 0.098, rz: 0.088, cz: -0.01 }, { y: 1.48, rx: 0.084, rz: 0.08, cz: -0.012 }, { y: 1.5, rx: 0.08, rz: 0.077, cz: -0.012 }], { arc: [0.25, Math.PI * 2 - 0.5], n: 24, step: 0.01 }), bone('chest'), undefined, { detail: 1.2 });
  // Short hair under a peaked cap (olive crown, dark band, a black peak, a dull badge).
  hair(P, { color: 0x14110e, crown: 0.0, volume: -0.002, front: 1.64, sideburn: 1.57, ear: 1.6, nape: 1.545, grow: 0.004, n: 24 });
  P.add('matte', olive, loft([{ y: 1.628, rx: 0.099, rz: 0.113 }, { y: 1.648, rx: 0.1, rz: 0.114 }, { y: 1.668, rx: 0.106, rz: 0.12 }, { y: 1.684, rx: 0.112, rz: 0.128 }, { y: 1.69, rx: 0.113, rz: 0.129 }], { n: 32, step: 0.008, capBottom: true, domeTop: 0.006 }), bone('head'), undefined, { detail: 1.1 });
  P.add('matte', 0x22241a, loft([{ y: 1.66, rx: 0.1, rz: 0.115 }, { y: 1.645, rx: 0.1, rz: 0.115 }, { y: 1.63, rx: 0.099, rz: 0.113 }], { n: 32, step: 0 }), bone('head'));
  P.add('gloss', 0x0d0d0e, ballGeo([0.058, 0.0026, 0.042], [0, 1.632, 0.14], 14, [0.18, 0, 0]), bone('head'), undefined, { detail: 0 });
  P.add('gloss', 0x9a8a5a, ballGeo([0.012, 0.012, 0.005], [0, 1.664, 0.1215], 10, [-0.12, 0, 0]), bone('head'), undefined, { detail: 0 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function attendant(P: HumanParts, v: HumanVariant): void {
  const green = 0x6f8a58;
  const greenDark = 0x5c744a;
  const apronC = 0xd4d2c8;
  const skin = 0xe0b494;
  const B = body(P, {
    trouser: greenDark,
    hemY: 0.3,
    legRows: [
      [0.99, 0.1, 0.108],
      [0.9, 0.118, 0.122],
      [0.75, 0.112, 0.116],
      [0.55, 0.098, 0.102],
      [0.4, 0.088, 0.09],
      [0.3, 0.078, 0.082],
    ],
    shirt: green,
    sleeve: green,
    sleeveEnd: 1.06,
    sleeveLoose: 1.28,
    skin,
    ankle: false,
    build: { sh: 0.84, chest: 0.92, belly: 0.0, waist: 0.8, hip: 1.02, neck: 0.78, arm: 0.78 },
    head: { jaw: 0.84, chin: 0.004, brow: 0.82, nose: 0.86, cheek: 0.98, lips: 1.05, ear: 0.92, hollow: 0, neck: 0.8 },
    curl: { L: 0.55, R: 0.9 },
    shirtShade: dirt(0.9, 0.1),
    shirtDetail: 1.2,
    trouserShade: dirt(0.7, 0.12),
  });
  const Tt = B.torso;
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const cx = s * BODY.hipHalf;
    // Short white rubber boots for the wet tiles, the monpe gathered into their tops.
    const sp: ShoeSpec = { len: 0.26, halfW: 0.044, sole: 0.024, collar: 0.08, upper: 0xe6e8e6, soleColor: 0x9a9c9a, group: 'gloss', soleGroup: 'matte', scuff: 0.12 };
    shoe(P, side, sp);
    P.add('gloss', 0xe2e4e2, loft([{ y: 0.33, rx: 0.07, rz: 0.075, cx }, { y: 0.24, rx: 0.06, rz: 0.066, cx }, { y: 0.15, rx: 0.05, rz: 0.06, cx }, { y: 0.09, rx: 0.046, rz: 0.058, cx }], { n: 18, step: 0.04, capTop: true }), legChain(side), undefined, { detail: 0 });
    P.add('gloss', 0xd2d4d2, loft([{ y: 0.336, rx: 0.07, rz: 0.075, cx }, { y: 0.333, rx: 0.075, rz: 0.08, cx }, { y: 0.318, rx: 0.075, rz: 0.08, cx }, { y: 0.312, rx: 0.071, rz: 0.076, cx }], { n: 20, step: 0 }), legChain(side), undefined, { detail: 0 });
    legCuff(P, side, 0.33, 0.078, 0.082, greenDark, 0.05, 0.014);
    // Sleeves held back to the forearm by a cord (tasuki), a white cuff.
    rolledCuff(P, side, 1.06, 0xd6d8c8, B, 1.28, 0.045);
  }
  // Kimono top: the crossed collar, the jacket skirt to the hip.
  crossCollar(P, B, green, 0xf2f0e8, { y1: 1.16, w: 0.034, open: 0.064 });
  P.add('matte', green, loft([{ y: 1.06, rx: Tt(1.06)[0] + 0.008, rz: Tt(1.06)[1] + 0.008 }, { y: 0.96, rx: 0.18, rz: 0.12 }, { y: 0.86, rx: 0.2, rz: 0.13 }], { n: 26, step: 0.02, capBottom: true }), bone('pelvis'), undefined, { crease: true, detail: 1.2 });
  // White apron from the chest to the knee (a bib on a neck strap), the waist ties and a bow at the back.
  const apron: LoftLevel[] = [
    { y: 1.34, rx: Tt(1.34)[0] + 0.008, rz: Tt(1.34)[1] + 0.012 },
    { y: 1.2, rx: Tt(1.2)[0] + 0.01, rz: Tt(1.2)[1] + 0.014 },
    { y: 1.06, rx: Tt(1.06)[0] + 0.016, rz: Tt(1.06)[1] + 0.02 },
    { y: 0.9, rx: 0.212, rz: 0.15 },
    { y: 0.7, rx: 0.218, rz: 0.156 },
    { y: 0.52, rx: 0.222, rz: 0.16 },
  ];
  const wet = dirt(0.6, 0.1, { color: 0xb8b8a8, amount: 0.25, scale: 10, seed: 5 });
  panel(P, apronC, apron, [-0.2, 0.95], flapChain('coatFL', true), 0.012, 8, 0, 14, 0.003, wet, 1.2);
  panel(P, apronC, apron, [-0.75, 0.95], flapChain('coatFR', true), 0.012, 8, 1.1, 14, 0, wet, 1.2);
  P.add('matte', apronC, loft(levelsDown(1.11, 1.075, 0.01, (y) => { const [rx, rz] = Tt(y); return { y, rx: rx + 0.024, rz: rz + 0.028 }; }), { n: 28, step: 0 }), bone('spine'), undefined, { detail: 1.2 });
  for (const sd of [1, -1]) strap(P, apronC, [sd * 0.07, 1.46, onTorso(B, sd * 0.07, 1.46, 0.006)], [sd * 0.12, 1.33, onTorso(B, sd * 0.12, 1.33, 0.014)], 0.012, 0.004, bone('chest'));
  const kz = -(Tt(1.09)[1] + 0.03);
  P.add('matte', apronC, ballGeo([0.03, 0.02, 0.014], [0, 1.09, kz], 10), bone('spine'));
  for (const sd of [1, -1]) P.add('matte', apronC, ballGeo([0.012, 0.07, 0.006], [sd * 0.025, 1.02, kz - 0.004], 8, [-0.1, 0, sd * 0.25]), bone('pelvis'));
  // Hair: dark, drawn back into a bun with a pin.
  hair(P, { color: 0x1a1513, crown: 0.02, volume: 0.008, front: 1.638, sideburn: 1.6, ear: 1.6, nape: 1.53, ridge: 0.02, ridges: 16, grow: 0.006 });
  P.add('matte', 0x1a1513, ballGeo([0.042, 0.04, 0.036], [0, 1.66, -0.12], 14), bone('head'), undefined, { detail: 0.4 });
  P.add('gloss', 0x8a3a2a, cylBetween([-0.05, 1.672, -0.125], [0.055, 1.69, -0.118], 0.0028, 0.0028, 6), bone('head'), undefined, { detail: 0 });
  if (v.holdR?.item) addHeldItem(P, v.holdR.item, 'R', v.holdR.pose);
}

function bather(P: HumanParts, v: HumanVariant): void {
  const skin = 0xe2a68e;
  const towel = 0xc0bcb0;
  const B = body(P, {
    trouser: skin,
    hemY: 0.1,
    legScale: 1.12,
    shirt: skin,
    sleeve: skin,
    sleeveEnd: 0.88,
    sleeveLoose: 1.0,
    skin,
    cloth: false,
    build: { sh: 1.08, chest: 1.18, belly: 1.6, waist: 1.42, hip: 1.18, neck: 1.25, arm: 1.2 },
    head: { jaw: 1.18, chin: -0.004, brow: 1.0, nose: 1.1, cheek: 1.25, lips: 1.05, ear: 1.15, hollow: 0, neck: 1.15 },
    curl: { L: 0.6, R: 0.5 },
    shirtShade: dirt(0.25, 0.06, { color: 0xd88870, amount: 0.25, scale: 6, seed: 2 }),
    shirtDetail: 0.4,
    trouserShade: dirt(0.2, 0.05),
    trouserDetail: 0.35,
  });
  bathSlippers(P, skin, 0x2e5aa8);
  towelWrap(P, B, towel, 0.5, 1.12);
  shoulderTowel(P, B, 'R', 0xcfccc2);
  // Bald on top, a fringe of grey round the sides and the back.
  const hd = bone('head');
  P.add('matte', 0x8a847c, loft([1.62, 1.6, 1.58, 1.56, 1.545].map((y) => ({ ...skullLevel(y, 0.004), rx: skullLevel(y).rx + 0.004 })), { arc: [Math.PI * 0.42, Math.PI * 1.16], n: 22, step: 0, radial: (a) => 1 + 0.012 * Math.sin(a * 19) }), hd, undefined, { detail: 0.6 });
  if (v.holdL?.item) addHeldItem(P, v.holdL.item, 'L', v.holdL.pose);
}

function moriBath(P: HumanParts, v: HumanVariant): void {
  const skin = 0xc89a7c;
  const B = body(P, {
    trouser: skin,
    hemY: 0.1,
    shirt: skin,
    sleeve: skin,
    sleeveEnd: 0.88,
    sleeveLoose: 1.0,
    skin,
    cloth: false,
    build: { sh: 0.94, chest: 0.92, belly: 0.3, waist: 0.9, hip: 0.92, neck: 0.9, arm: 0.86 },
    head: { jaw: 0.96, chin: -0.002, brow: 1.0, nose: 1.12, cheek: 0.92, lips: 0.88, ear: 1.05, hollow: 1, neck: 0.95 },
    curl: { L: 0.4, R: 0.4 },
    shirtShade: dirt(0.25, 0.06, { color: 0xb07a60, amount: 0.2, scale: 6, seed: 3 }),
    shirtDetail: 0.4,
    trouserShade: dirt(0.2, 0.05),
    trouserDetail: 0.35,
  });
  bathSlippers(P, skin, 0x6a4a2e);
  // The sento's thin blue checked towel round his waist, a white one over his left shoulder.
  towelWrap(P, B, 0xb8c2ce, 0.52);
  shoulderTowel(P, B, 'L', 0xcfccc2);
  hair(P, { color: 0x6c6a68, crown: 0.018, volume: 0.004, front: 1.632, sideburn: 1.578, ear: 1.598, nape: 1.56, ridge: 0.04, ridges: 11, grow: 0.004 });
  void v;
}

const OUTFITS: Record<HumanVariantId, (P: HumanParts, v: HumanVariant) => void> = {
  night_cook: nightCook,
  officer,
  mori,
  sweeper,
  shopkeeper,
  jogger,
  staff,
  bagman,
  customer,
  exterminator,
  maintenance_worker: maintenanceWorker,
  priest,
  old_cook: oldCook,
  dogcatcher,
  attendant,
  bather,
  mori_bath: moriBath,
  kujo_staff: kujoStaff,
  dock_worker: dockWorker,
};

/** Posture and head size per variant: the cook stocky, Mori hunched over his notebook, the shopkeeper stooped. */
const FINISH: Record<HumanVariantId, FinishOpts> = {
  night_cook: { headScale: 1.2, stoop: 0.0 },
  officer: { headScale: 1.18, stoop: -0.004 },
  mori: { headScale: 1.18, stoop: 0.03, headPitch: 0.2 },
  sweeper: { headScale: 1.2, stoop: 0.015, headPitch: 0.04 },
  shopkeeper: { headScale: 1.2, stoop: 0.09, headPitch: 0.18 },
  jogger: { headScale: 1.16, stoop: 0.012 },
  staff: { headScale: 1.17, stoop: -0.002 },
  bagman: { headScale: 1.22, stoop: -0.006 },
  customer: { headScale: 1.18, stoop: 0.015, headPitch: 0.02 },
  exterminator: { headScale: 1.16, stoop: 0.012 },
  maintenance_worker: { headScale: 1.17, stoop: 0.02, headPitch: 0.03 },
  priest: { headScale: 1.16, stoop: 0.0 },
  old_cook: { headScale: 1.22, stoop: 0.03, headPitch: 0.05 },
  dogcatcher: { headScale: 1.17, stoop: 0.01, headPitch: 0.03 },
  attendant: { headScale: 1.14, stoop: 0.0 },
  bather: { headScale: 1.22, stoop: 0.01 },
  mori_bath: { headScale: 1.18, stoop: 0.03, headPitch: 0.12 },
  kujo_staff: { headScale: 1.16, stoop: 0.012 },
  dock_worker: { headScale: 1.18, stoop: 0.02, headPitch: 0.03 },
};

const cache = new Map<string, FinishedHuman>();

/**
 * Builds the skinned arrays of one variant (canonical rest pose, unscaled). Cached per variant (and per `key`: P2-034's bare
 * handed cook is the same variant without its mop): the arrays are only read.
 */
export function buildHumanArrays(v: HumanVariant, key: string = v.id): FinishedHuman {
  const hit = cache.get(key);
  if (hit) return hit;
  const P = new HumanParts();
  OUTFITS[v.id](P, v);
  const out = P.finish(FINISH[v.id]);
  cache.set(key, out);
  return out;
}

/** P7-313: true when the arrays under `key` are built (`humanShapeAhead`). */
export const hasHumanArrays = (key: string): boolean => cache.has(key);

/** P7-313: takes arrays a worker built (`humanShapeWorker.ts`) into the page's cache; the main thread's own build wins. */
export function adoptHumanArrays(key: string, arrays: FinishedHuman): void {
  if (!cache.has(key)) cache.set(key, arrays);
}

/**
 * P3-012: where a variant's worn lamp (`HumanVariant.lamp`) ends up on the finished body: the lens and the beam direction in the
 * rest pose after the head scale, head pitch and stoop of `FINISH` (the same bend the mesh gets), canonical 1.70 m units. The
 * guard mounts the real carried light here on the lamp's bone. Null without a lamp.
 */
export function lampMount(v: HumanVariant): { bone: 'chest' | 'head'; pos: THREE.Vector3; dir: THREE.Vector3 } | null {
  const l = v.lamp;
  if (!l) return null;
  const fo = FINISH[v.id];
  const b = bone(l.bone);
  const a = new THREE.Vector3(...l.lens);
  const d = new THREE.Vector3(...l.dir).normalize();
  const tip = a.clone().addScaledVector(d, 0.1);
  const n = new THREE.Vector3(0, 1, 0);
  bend(a, n.clone(), b, fo);
  bend(tip, n.clone(), b, fo);
  return { bone: l.bone, pos: a, dir: tip.sub(a).normalize() };
}
