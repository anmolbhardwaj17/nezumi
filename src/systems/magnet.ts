import type { Vec3Tuple } from '../core/events';

/**
 * P5-016 the magnet charm (GAME.md "Chapter 4 systems", Magnet charm). Pure rules: which pullable the `gadget` button would
 * pull now (range, in front, a clear line that may pass a grille the item fits through), why a press does nothing, where
 * the item lands (the mouth, a marked drop, or the feet when the mouth filled meanwhile), its 0.6 s arc and the two clinks.
 * No three, no physics: the player (`player.ts` `magnetStep`) casts the line and moves the item; unit tested in magnet.test.ts.
 */

/** The gadget id of the magnet charm (items.json `gadgets`). */
export const MAGNET_ID = 'magnet_charm';

export type PullKind = 'key' | 'coin' | 'pin' | 'capsule';

export const MAGNET = {
  /** Reach (m) from the mouth to the item's middle, and with Denki's Stronger pull (`magnet_strong`, items.json). */
  range: 3,
  strongRange: 4.5,
  /** Closer than this (m) an item is under the nose: picked up by mouth, not pulled. */
  minDist: 0.2,
  /** Half angle (rad) of the cone in front of the rat (on the floor plane) an item must be in. */
  front: 1.05,
  /** Seconds the item flies along its arc. */
  pull: 0.6,
  /** Hearing radius (m) of the clink when the item snaps loose and when it lands (flat: metal on metal, any floor). */
  noise: 2.0,
  /** Where the line starts: the mouth, `fwd` m ahead of the feet and `up` m over them (times the rat's scale). */
  mouth: { fwd: 0.12, up: 0.05 },
  /** The line stops this short of the item's middle (m): the item's own body is not in the way. */
  short: 0.015,
  /** The arc's top over the straight line (m): `base` plus `perM` a meter of flight, at most `max`. */
  arc: { base: 0.04, perM: 0.05, max: 0.2 },
  /** An item passes a grille whose gap is at least its size plus this (m). */
  slack: 0.001,
  /** The thinnest cross section of each kind (m): what must fit a grille's gap edge on. */
  size: { key: 0.003, coin: 0.002, pin: 0.0012, capsule: 0.008 } as Record<PullKind, number>,
  /** A grille's depth the line steps over before looking on (m), when the grille does not give its own. */
  grilleDepth: 0.02,
} as const;

/**
 * A pullable in a region (`BuiltRegion.pullables`): a carryable prop of small metal. `id` is its prop's id in the region's
 * `props` (the live body gives where it lies; `point` is where it was placed). `grille`: the grille in front of it (its
 * collider's tag and the gap between its bars): the line passes it when the item fits. `drop`: a marked drop it flies to
 * instead of the mouth (its middle, world m).
 */
export interface Pullable {
  id: string;
  point: Vec3Tuple;
  kind: PullKind;
  /** Thinnest cross section (m), default `MAGNET.size[kind]` (a big bunch of keys is 2.5 cm). */
  size?: number;
  grille?: { tag: string; gap: number; depth?: number };
  drop?: Vec3Tuple;
  /** The prompt, default "Pull <kind>". */
  prompt?: string;
}

/** What one solid thing the line crosses is: a grille's gap (m), or null for a solid (a wall, a shelf, a locker door). */
export type Crossing = number | null;

export const itemSize = (p: Pick<Pullable, 'kind' | 'size'>): number => p.size ?? MAGNET.size[p.kind];

/** The item fits a grille with gap `gap` (m) edge on. */
export const fitsGap = (size: number, gap: number): boolean => size + MAGNET.slack <= gap + 1e-9;

/** The line's verdict over what it crosses: clear, through a grille the item fits, or blocked. */
export function lineVerdict(crossings: readonly Crossing[], size: number): 'clear' | 'grille' | 'blocked' {
  let grille = false;
  for (const c of crossings) {
    if (c === null || !fitsGap(size, c)) return 'blocked';
    grille = true;
  }
  return grille ? 'grille' : 'clear';
}

/** The pull range on this upgrade state (m). */
export const pullRange = (strong: boolean): number => (strong ? MAGNET.strongRange : MAGNET.range);

/** The mouth (the line's start) for feet at `feet` facing `facing` (rad, 0 faces +z), rat scale `scale`. */
export function mouthPoint(feet: Vec3Tuple, facing: number, scale = 1): Vec3Tuple {
  const m = MAGNET.mouth;
  return [feet[0] + Math.sin(facing) * m.fwd * scale, feet[1] + m.up * scale, feet[2] + Math.cos(facing) * m.fwd * scale];
}

export interface PullTarget {
  pull: Pullable;
  /** Where the item lies now (world m, its middle). */
  at: Vec3Tuple;
}

export interface PullAim extends PullTarget {
  /** Mouth to the item (m). */
  dist: number;
  via: 'clear' | 'grille';
}

/** Why a press finds nothing to pull. */
export type PullRefusal = 'swimming' | 'carrying' | 'busy' | 'out_of_range' | 'blocked' | 'none';

/** In front of the rat: within the cone on the floor plane (an item right under the mouth counts). */
function inFront(from: Vec3Tuple, at: Vec3Tuple, facing: number): { ok: boolean; along: number } {
  const dx = at[0] - from[0];
  const dz = at[2] - from[2];
  const dh = Math.hypot(dx, dz);
  if (dh < 0.05) return { ok: true, along: 1 };
  const along = (dx * Math.sin(facing) + dz * Math.cos(facing)) / dh;
  return { ok: along >= Math.cos(MAGNET.front) - 1e-9, along };
}

/**
 * The item the gadget would pull from the mouth at `from` facing `facing`: within `range`, in front, and a line that is
 * clear or passes only grilles it fits (`cross` lists what the straight line to it crosses). The nearest one most in
 * front wins; the line is only cast for candidates in that order.
 */
export function selectPull(targets: readonly PullTarget[], from: Vec3Tuple, facing: number, range: number, cross: (t: PullTarget) => readonly Crossing[]): PullAim | null {
  const cands: Array<PullTarget & { dist: number; score: number }> = [];
  for (const t of targets) {
    const dist = Math.hypot(t.at[0] - from[0], t.at[1] - from[1], t.at[2] - from[2]);
    if (dist > range + 1e-9 || dist < MAGNET.minDist) continue;
    const f = inFront(from, t.at, facing);
    if (!f.ok) continue;
    cands.push({ ...t, dist, score: dist * (1.5 - 0.5 * f.along) });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const c of cands) {
    const v = lineVerdict(cross(c), itemSize(c.pull));
    if (v !== 'blocked') return { pull: c.pull, at: c.at, dist: c.dist, via: v };
  }
  return null;
}

/**
 * Why a press now pulls nothing: swimming, a full mouth, a verb under way (not standing or on a balance line, a pull in
 * flight), the nearest item in front out of range, every one in range blocked, or none in front at all.
 */
export function pullRefusal(s: { swimming: boolean; carrying: boolean; free: boolean }, targets: readonly PullTarget[], from: Vec3Tuple, facing: number, range: number, cross: (t: PullTarget) => readonly Crossing[]): PullRefusal | null {
  if (s.swimming) return 'swimming';
  if (s.carrying) return 'carrying';
  if (!s.free) return 'busy';
  if (selectPull(targets, from, facing, range, cross)) return null;
  let inRange = false;
  let ahead = false;
  for (const t of targets) {
    const dist = Math.hypot(t.at[0] - from[0], t.at[1] - from[1], t.at[2] - from[2]);
    if (!inFront(from, t.at, facing).ok || dist < MAGNET.minDist) continue;
    ahead = true;
    if (dist <= range + 1e-9) inRange = true;
  }
  return inRange ? 'blocked' : ahead ? 'out_of_range' : 'none';
}

/** Where a pull ends: in the mouth, at the item's marked drop, or at the feet (the mouth filled or Haru swam meanwhile). */
export function landingFor(p: Pick<Pullable, 'drop'>, mouthFree: boolean): 'mouth' | 'drop' | 'feet' {
  if (p.drop) return 'drop';
  return mouthFree ? 'mouth' : 'feet';
}

/** The arc's top over the straight line for a flight of `dist` m. */
export const arcHeight = (dist: number): number => Math.min(MAGNET.arc.max, MAGNET.arc.base + MAGNET.arc.perM * dist);

/** Share of the way along the flight at time share `u` (0..1): the pull speeds up as the item nears the magnet. */
export const pullEase = (u: number): number => {
  const k = Math.min(1, Math.max(0, u));
  return 0.35 * k + 0.65 * k * k;
};

/**
 * The item's middle at time share `u` (0..1) of a flight from `from` to `to`: along the straight line (eased), lifted by a
 * hump that starts once it is `flatTo` of the way (past a grille it went through straight) and is 0 at both ends.
 */
export function arcPoint(from: Vec3Tuple, to: Vec3Tuple, u: number, flatTo = 0): Vec3Tuple {
  const s = pullEase(u);
  const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const f = Math.min(0.9, Math.max(0, flatTo));
  const w = s <= f ? 0 : (s - f) / (1 - f);
  const lift = arcHeight(d) * 4 * w * (1 - w);
  return [from[0] + (to[0] - from[0]) * s, from[1] + (to[1] - from[1]) * s + lift, from[2] + (to[2] - from[2]) * s];
}

/** The two clinks of a pull: when it snaps loose (where the item lay) and when it lands, each `MAGNET.noise` m. */
export function pullNoises(from: Vec3Tuple, landAt: Vec3Tuple): Array<{ t: number; pos: Vec3Tuple; radius: number; phase: 'start' | 'land' }> {
  return [
    { t: 0, pos: from, radius: MAGNET.noise, phase: 'start' },
    { t: MAGNET.pull, pos: landAt, radius: MAGNET.noise, phase: 'land' },
  ];
}

/** The prompt over an item ("Pull key"). */
export const pullPrompt = (p: Pick<Pullable, 'kind' | 'prompt'>): string => p.prompt ?? `Pull ${p.kind}`;

/**
 * P5-012 and P5-016: the one gadget slot (the Thread-Line, the shield or the magnet). The gadget button acts for the magnet
 * only while the magnet is in the slot; the shield's block only while the shield is.
 */
export const magnetArmed = (slot: string | null): boolean => slot === MAGNET_ID;
