import type { Vec3Tuple } from '../core/events';

/**
 * P5-011 sneak takedown (GAME.md "Chapter 4 systems": Sneak takedown). Pure rules shared by Haru (`player.ts`, `combat.ts`)
 * and the Dobu-kai rats (`actors/dobu/rival.ts`):
 *
 * - who may be taken down (`takedownCheck`): `attack` while sneaking within `range` m (feet to the rat's centre) of a rat
 *   that is unaware or suspicious (never investigating or alert), inside `arc` rad of its back, and that can be taken down
 *   at all (a camp grunt on its business; not a sentry on a tower, not a boss, not one already down or fighting);
 * - where Haru bites from (`biteSpot`): beside the rat's shoulder on the side he comes from, his heading `side` rad off the
 *   rat's heading, his snout tip (`reach` m ahead of his feet) on the rat's nape (`nape` m ahead of its feet, scaled);
 * - the stun (`TakedownStun`): `stun` s down (slumped), the stir tell over its last `stir` s (event `grunt_waking`), then it
 *   wakes dazed and searches (the camp act `search`, `search` s).
 *
 * The act is `attack` (no new button), costs no stamina, and is a `noise` m scuffle times the floor's loudness.
 */
export const TAKEDOWN = {
  /**
   * Feet to the rat's centre (m): the prompt shows and the press springs from the same `range` (P7-348: it used to be 0.8
   * for the prompt and 0.5 for the bite, so a press under the prompt threw a plain bite). The spring covers it (`speed` x `step`).
   */
  range: 0.8,
  /** Half angle (rad) round the rat's back (70 degrees). */
  arc: (70 * Math.PI) / 180,
  /** Seconds down, the stir tell's last seconds, the dazed search after it, the dazed sway at the wake. */
  stun: 30,
  stir: 3,
  search: 6,
  dazed: 2.5,
  /** The scuffle's hearing radius on a loudness 1 floor (m). */
  noise: 0.4,
  /**
   * Haru's act: `time` s in all; he springs to the bite spot over `step` s (eased, at most `speed` m/s), the jaws close at
   * `hitAt` s (the bite lands when his snout is within `tol` m of the nape), he lets go at `release` s.
   */
  time: 0.62,
  step: 0.2,
  speed: 4.5,
  hitAt: 0.22,
  release: 0.46,
  tol: 0.09,
  /** Haru's heading off the rat's at the bite (rad, toward the rat's middle) and his snout ahead of his feet (m). */
  side: (58 * Math.PI) / 180,
  reach: 0.135,
  /** The nape: ahead of the rat's feet and over them (m at scale 1, the rig's neck top). */
  nape: { fwd: 0.052, up: 0.068 },
  /** Seconds the rat is held still from the spring to the bite (it never walks out of the jaws). */
  seize: 0.4,
} as const;

/** The detection states (the shared meter's names). */
export type TakedownState = 'unaware' | 'suspicious' | 'investigating' | 'alert';

/** What Haru reads of a rat for a takedown (`FightTarget.takedown`). */
export interface TakedownSubject {
  id: string;
  /** Feet (world m) and heading (rad, yaw 0 faces +z). */
  pos: Vec3Tuple;
  yaw: number;
  scale: number;
  state: TakedownState;
  /** It can be taken down at all now (a camp grunt on its business: not a sentry, a boss, down or fighting). */
  can: boolean;
}

export interface TakedownCheck {
  ok: boolean;
  /** Feet to its centre (m, floor plane), and the angle (rad) between its back and the way to Haru. */
  dist: number;
  back: number;
  why: 'ok' | 'cannot' | 'alert' | 'aware' | 'far' | 'front' | 'level';
}

const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Is a takedown on `s` open for Haru's feet `feet` (within `range` m)? The one check the prompt and the press both read. */
export function takedownCheck(feet: Vec3Tuple, s: TakedownSubject, range: number = TAKEDOWN.range): TakedownCheck {
  const dx = feet[0] - s.pos[0];
  const dz = feet[2] - s.pos[2];
  const dist = Math.hypot(dx, dz);
  // The rat's back points along -forward: the angle between it and the way from the rat to Haru.
  const back = dist < 1e-6 ? 0 : Math.abs(wrapPi(Math.atan2(dx, dz) - (s.yaw + Math.PI)));
  const out = (why: TakedownCheck['why']): TakedownCheck => ({ ok: why === 'ok', dist, back, why });
  if (!s.can) return out('cannot');
  if (s.state === 'alert') return out('alert');
  if (s.state === 'investigating') return out('aware');
  if (Math.abs(feet[1] - s.pos[1]) > 0.15) return out('level');
  if (dist > range + 1e-9) return out('far');
  if (back > TAKEDOWN.arc + 1e-9) return out('front');
  return out('ok');
}

/** The nearest rat a takedown is open on (within `range`), or null. */
export function pickTakedown(feet: Vec3Tuple, subjects: readonly TakedownSubject[], range: number = TAKEDOWN.range): TakedownSubject | null {
  let best: TakedownSubject | null = null;
  let bd = Infinity;
  for (const s of subjects) {
    const c = takedownCheck(feet, s, range);
    if (!c.ok || c.dist >= bd) continue;
    bd = c.dist;
    best = s;
  }
  return best;
}

/** The rat's nape (world m): the top of its neck. */
export function napePoint(s: Pick<TakedownSubject, 'pos' | 'yaw' | 'scale'>): Vec3Tuple {
  const N = TAKEDOWN.nape;
  return [s.pos[0] + Math.sin(s.yaw) * N.fwd * s.scale, s.pos[1] + N.up * s.scale, s.pos[2] + Math.cos(s.yaw) * N.fwd * s.scale];
}

/**
 * Where Haru's feet go for the bite and his heading there: beside the rat's shoulder on his side of it (the rat's right
 * when he is straight behind it), angled `side` rad in toward its neck, his snout tip (`reach` x `haruScale` ahead) on the
 * nape. He never stands on the rat's back.
 */
export function biteSpot(feet: Vec3Tuple, s: Pick<TakedownSubject, 'pos' | 'yaw' | 'scale'>, haruScale = 1): { spot: Vec3Tuple; yaw: number; side: 1 | -1 } {
  const f: [number, number] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  // The rat's right in the world (yaw 0 faces +z, +x is its left).
  const r: [number, number] = [-Math.cos(s.yaw), Math.sin(s.yaw)];
  const lat = (feet[0] - s.pos[0]) * r[0] + (feet[2] - s.pos[2]) * r[1];
  const side: 1 | -1 = lat < -0.02 ? -1 : 1;
  const b = TAKEDOWN.side;
  // Heading: the rat's own, turned toward its middle from his side.
  const d: [number, number] = [f[0] * Math.cos(b) - side * r[0] * Math.sin(b), f[1] * Math.cos(b) - side * r[1] * Math.sin(b)];
  const n = napePoint(s);
  const L = TAKEDOWN.reach * haruScale;
  return { spot: [n[0] - d[0] * L, s.pos[1], n[2] - d[1] * L], yaw: Math.atan2(d[0], d[1]), side };
}

/** Haru's snout tip on the floor plane (world x, z) for feet and a heading. */
export function snoutAt(feet: Vec3Tuple, yaw: number, haruScale = 1): [number, number] {
  const L = TAKEDOWN.reach * haruScale;
  return [feet[0] + Math.sin(yaw) * L, feet[2] + Math.cos(yaw) * L];
}

/** The scuffle's radius on a floor of loudness `loud` (times the preset's noise). */
export const takedownNoise = (loud: number): number => TAKEDOWN.noise * loud;

export type StunPhase = 'down' | 'stir' | 'woke';

/**
 * A taken down rat's clock: `down` for `stun - stir` s, the stir tell for the last `stir` s, then `woke`. `step` returns the
 * change on that step (`stir` once, then `wake` once), else null.
 */
export class TakedownStun {
  t = 0;
  phase: StunPhase = 'down';

  constructor(readonly length: number = TAKEDOWN.stun) {}

  get left(): number {
    return Math.max(0, this.length - this.t);
  }

  step(dt: number): 'stir' | 'wake' | null {
    if (this.phase === 'woke') return null;
    this.t += dt;
    if (this.t >= this.length - 1e-9) {
      this.phase = 'woke';
      return 'wake';
    }
    if (this.phase === 'down' && this.t >= this.length - TAKEDOWN.stir - 1e-9) {
      this.phase = 'stir';
      return 'stir';
    }
    return null;
  }
}
