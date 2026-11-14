/**
 * P7-254: a standing rat's life that does not loop (every rat that stands idle: Haru, the cast, the clan, escorts).
 *
 * Anmol (2026-11-14): the old idle nodded the head up and down on fixed sines (a 2 Hz nod and a 9.7 s rise to sniff), the
 * same way every time, and in cutscenes the face kept bobbing. Now:
 *   - breathing lives in the body: a rise of the back (the spine arched on the inhale, the pelvis and the front spine bones
 *     tipped back by it, so the middle rises and the chest and the head keep their angle and place) and the flanks swelling (the fur shader,
 *     `RatModel.setBreath`). The rate and depth wander (slow value noise), a hold breathes slower and
 *     shallower, and now and then a sigh takes one slow deep breath;
 *   - the head is almost still: a tiny settle of slow noise (about 1 deg), nothing periodic;
 *   - idle beats on random gaps from a seeded stream: a long still hold, a sniff (the nose up, whiskers aflutter), an ear
 *     flick, a look aside, a weight shift, a whisker twitch, a sigh;
 *   - the owner fades the head and the beats out where the shot owns the head (`RatMotion.shot`: a cutscene, a line on
 *     screen) and under a look at (the P7-226 glance, a cutscene's look). Breathing stays.
 * No `Math.random`: a seeded stream and hashed noise, so a lockstep replay plays the same idle.
 */

/** Debug (negative control, `region('idleLife', {old: true})`): the idle before P7-254 (the head's sine nod and rise). */
export const idleDebug = { old: false };

/**
 * P7-293 debug (negative control, `region('idleCadence', {old: true})`): the idle cadence before P7-293, for rats (beats on
 * 1.6 to 5.5 s gaps, any kind again at once, one sniff clip the same every time, a groom every 14 s) and cats (a glance
 * every 5.5 s, ear and tail flicks every 3 to 6 s, the breath tipping the head).
 */
export const idleCadenceDebug = { old: false };

export const IDLE_LIFE = {
  breath: {
    /** Breaths per second at rest (a calm rat, read at play distance), wandering by `rateVar` either way on slow noise. */
    hz: 1.05,
    rateVar: 0.2,
    /** Depth range (share of the full breath), on slow noise. */
    depth: [0.65, 1.1] as const,
    /** Share of a breath that is the inhale (the exhale is slower). */
    inhale: 0.42,
    /**
     * The back's arch at a full breath (rad over the whole spine), the body's rise (m at scale 1), the flanks' swell (m).
     * P7-260 (the P7-254 verifier: a 1.8 mm back rise and a 1 mm flank swell did not read at the game camera): the arch is
     * 0.24 rad with the pelvis tipped back by `tip` of it and the front spine bones by the rest (`chestPitch`), so the chest
     * keeps its angle and the shoulders and head stay put (the whole tip lifted the skull 5 mm a breath: a nod under a
     * look at, Ginko's talk periodicity 0.55); no body rise. The flanks swell 3 mm (`RatModel.setBreath`).
     */
    flex: 0.24,
    bob: 0,
    flank: 0.003,
    tip: 0.3,
  },
  /** The head's settle: slow noise amplitudes (rad) for pitch, yaw and roll. */
  settle: { pitch: 0.014, yaw: 0.04, roll: 0.012 },
  /**
   * Gaps between beats (s), and the first beat after standing still. P7-293 (Anmol 2026-11-14, the same motion again and
   * again reads as a glitch): beats come rarer, and no kind of beat comes again within `repeat` s of the life clock (a
   * still hold may); before P7-293 the gaps were 1.6 to 5.5 s and the first 1.2 to 3.5 s with no repeat rule.
   */
  gap: [3.5, 9] as const,
  first: [2, 6] as const,
  repeat: 21,
  /** The shot's hold on the head eases in and out with this time constant (s). */
  shotTau: 0.3,
} as const;

export type IdleBeat = 'hold' | 'sniff' | 'earL' | 'earR' | 'look' | 'shift' | 'whisker' | 'sigh';

/** The cadence before P7-293 (`idleCadenceDebug.old`). */
const OLD_CADENCE = { gap: [1.6, 5.5] as const, first: [1.2, 3.5] as const };

/** Each beat's odds and length (s). */
export const BEATS: ReadonlyArray<{ kind: IdleBeat; w: number; dur: readonly [number, number] }> = [
  { kind: 'hold', w: 0.22, dur: [3, 6.5] },
  { kind: 'look', w: 0.17, dur: [1.6, 3] },
  { kind: 'earL', w: 0.09, dur: [0.32, 0.42] },
  { kind: 'earR', w: 0.09, dur: [0.32, 0.42] },
  { kind: 'whisker', w: 0.12, dur: [0.45, 0.8] },
  { kind: 'sniff', w: 0.13, dur: [1.2, 2.1] },
  { kind: 'shift', w: 0.11, dur: [2.4, 3.8] },
  { kind: 'sigh', w: 0.07, dur: [2.2, 2.8] },
];

/** A small seeded stream (mulberry32). */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash of an integer lattice point and a seed to [-1, 1]. */
function lattice(i: number, seed: number): number {
  let h = Math.imul(i ^ Math.imul(seed, 0x27d4eb2d), 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/** Smooth 1D value noise in [-1, 1] (no period: every lattice value is hashed). */
export function vnoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lattice(i, seed) * (1 - u) + lattice(i + 1, seed) * u;
}

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

/** A beat's envelope: eased in over `a`, held, eased out over `b` (s), at `t` of `dur`. */
function envelope(t: number, dur: number, a: number, b: number): number {
  if (t <= 0 || t >= dur) return 0;
  return Math.min(smooth(t / a), smooth((dur - t) / b));
}

/** The breath's shape over one cycle (0 at the bottom, 1 full): a quicker inhale, a slower exhale. */
export function breathShape(phase: number, inhale: number = IDLE_LIFE.breath.inhale): number {
  const p = phase - Math.floor(phase);
  return p < inhale ? smooth(p / inhale) : 1 - smooth((p - inhale) / (1 - inhale));
}

/** What the idle life adds this frame (all 0 at rest). Angles in rad, `bob` and `flank` in m at scale 1. */
export interface IdleLifeSample {
  /** 0..about 1.9: how far into a breath the chest is (depth included). */
  breath: number;
  /** The head's own motion (settle and beats), before the owner's head weight. */
  head: { pitch: number; yaw: number; roll: number };
  /** One ear's flick (rad, + back), by side. */
  ear: { l: number; r: number };
  /** Extra whisker spread (0..1). */
  whisker: number;
  /** Weight shift: the hips' roll (rad, + left side down). */
  shift: number;
  /** The beat on now (debug and the probe). */
  beat: IdleBeat | null;
  /** The beat's own size (0.6..1), side (-1 or 1) and length (s): the owner varies its clip by them (the sniff). */
  amt: number;
  side: number;
  dur: number;
}

/**
 * One rat's idle life: step it while the rat stands idle, read `sample()`. Seeded per rat, so two cast rats side by side
 * never breathe or flick in step.
 */
export class IdleMotion {
  private rand: () => number;
  /** Seconds of idle life lived (its noise clock). */
  private t = 0;
  /** The breath's phase (cycles) and the sigh's own phase. */
  private phase = 0;
  private beat: { kind: IdleBeat; t: number; dur: number; side: number; amt: number } | null = null;
  private nextIn: number;
  private readonly out: IdleLifeSample = { breath: 0, head: { pitch: 0, yaw: 0, roll: 0 }, ear: { l: 0, r: 0 }, whisker: 0, shift: 0, beat: null, amt: 0, side: 1, dur: 0 };
  /** P7-293: when each kind of beat last started (life clock s). */
  private readonly lastAt = new Map<IdleBeat, number>();

  constructor(readonly seed: number) {
    this.rand = stream(seed);
    this.nextIn = 0;
    this.reset();
  }

  /** A respawn or a teleport: the life starts again from its seed (bit for bit the same pose whatever came before). */
  reset(): void {
    this.rand = stream(this.seed);
    this.t = this.rand() * 100;
    this.phase = this.rand();
    this.beat = null;
    this.lastAt.clear();
    this.nextIn = this.between(idleCadenceDebug.old ? OLD_CADENCE.first : IDLE_LIFE.first);
  }

  private between(r: readonly [number, number]): number {
    return r[0] + (r[1] - r[0]) * this.rand();
  }

  /** The rat moved: the beat on now ends and the next comes a while after he stands again (the breath carries on). */
  interrupt(): void {
    this.beat = null;
    this.nextIn = this.between(idleCadenceDebug.old ? OLD_CADENCE.first : IDLE_LIFE.first);
  }

  /** The kinds free to start now: none again within `IDLE_LIFE.repeat` s of its last start (a still hold always is). */
  private free(kind: IdleBeat): boolean {
    if (kind === 'hold' || idleCadenceDebug.old) return true;
    const at = this.lastAt.get(kind);
    return at === undefined || this.t - at >= IDLE_LIFE.repeat;
  }

  private pickBeat(): void {
    const pool = BEATS.filter((b) => this.free(b.kind));
    let r = this.rand() * pool.reduce((s, b) => s + b.w, 0);
    let pick = pool[0] ?? (BEATS[0] as (typeof BEATS)[number]);
    for (const b of pool) {
      r -= b.w;
      if (r <= 0) {
        pick = b;
        break;
      }
    }
    this.lastAt.set(pick.kind, this.t);
    this.beat = { kind: pick.kind, t: 0, dur: this.between(pick.dur), side: this.rand() < 0.5 ? -1 : 1, amt: 0.6 + 0.4 * this.rand() };
  }

  step(dt: number): void {
    const h = Math.max(0, Math.min(dt, 0.1));
    this.t += h;
    const B = IDLE_LIFE.breath;
    const b = this.beat;
    // The rate wanders; a hold breathes slower, a sigh is one slow deep breath.
    let rate = B.hz * (1 + B.rateVar * (0.7 * vnoise(this.t * 0.09, this.seed + 11) + 0.3 * vnoise(this.t * 0.31, this.seed + 12)));
    if (b?.kind === 'hold') rate *= 0.82;
    if (b?.kind === 'sigh') rate = 1 / b.dur;
    this.phase += rate * h;
    if (b) {
      b.t += h;
      if (b.t >= b.dur) {
        this.beat = null;
        this.nextIn = this.between(idleCadenceDebug.old ? OLD_CADENCE.gap : IDLE_LIFE.gap);
      }
    } else {
      this.nextIn -= h;
      if (this.nextIn <= 0) {
        this.pickBeat();
        // A sigh starts on the bottom of a breath.
        if (this.beat?.kind === 'sigh') this.phase = Math.ceil(this.phase);
      }
    }
  }

  sample(): IdleLifeSample {
    const o = this.out;
    const t = this.t;
    const s = this.seed;
    const B = IDLE_LIFE.breath;
    const b = this.beat;
    const d = B.depth[0] + (B.depth[1] - B.depth[0]) * (0.5 + 0.5 * vnoise(t * 0.13, s + 21));
    let depth = d;
    if (b?.kind === 'hold') depth *= 0.7;
    if (b?.kind === 'sigh') depth = 1.8 * envelope(b.t, b.dur, 0.2, 0.2) + d * (1 - envelope(b.t, b.dur, 0.2, 0.2));
    o.breath = depth * breathShape(this.phase);
    // The settle: slow noise, quieter in a hold.
    const quiet = b?.kind === 'hold' ? 1 - 0.7 * envelope(b.t, b.dur, 0.6, 0.8) : 1;
    const S = IDLE_LIFE.settle;
    o.head.pitch = S.pitch * quiet * (0.7 * vnoise(t * 0.23, s + 31) + 0.3 * vnoise(t * 0.61, s + 32));
    o.head.yaw = S.yaw * quiet * (0.75 * vnoise(t * 0.11, s + 41) + 0.25 * vnoise(t * 0.37, s + 42));
    o.head.roll = S.roll * quiet * vnoise(t * 0.17, s + 51);
    o.ear.l = 0;
    o.ear.r = 0;
    o.whisker = 0;
    o.shift = 0;
    o.beat = b?.kind ?? null;
    o.amt = b?.amt ?? 0;
    o.side = b?.side ?? 1;
    o.dur = b?.dur ?? 0;
    if (!b) return o;
    const u = b.t / b.dur;
    switch (b.kind) {
      case 'sniff': {
        // The owner plays the `sniff` clip on this beat (the back arches, the nose comes up); here the whiskers flutter and
        // the head leans a little to one side.
        const e = envelope(b.t, b.dur, 0.35, 0.45);
        o.head.yaw += e * 0.06 * b.side;
        o.whisker += e * (0.25 + 0.2 * Math.sin(b.t * 2 * Math.PI * 9));
        break;
      }
      case 'earL':
      case 'earR': {
        // A flick: back fast, then home a little slower.
        const k = u < 0.3 ? smooth(u / 0.3) : 1 - smooth((u - 0.3) / 0.7);
        if (b.kind === 'earL') o.ear.l = 0.45 * b.amt * k;
        else o.ear.r = 0.45 * b.amt * k;
        break;
      }
      case 'look': {
        const e = envelope(b.t, b.dur, 0.45, 0.6);
        o.head.yaw += e * b.side * (0.22 + 0.2 * b.amt);
        o.head.pitch += e * 0.03 * (b.amt - 0.8);
        break;
      }
      case 'shift':
        o.shift = envelope(b.t, b.dur, 0.8, 0.9) * b.side * 0.035 * b.amt;
        break;
      case 'whisker': {
        const e = envelope(b.t, b.dur, 0.08, 0.2);
        o.whisker += e * (0.35 + 0.25 * Math.sin(b.t * 2 * Math.PI * 12));
        break;
      }
      default:
    }
    return o;
  }
}

/** A rat's idle seed from a name (its variant or cast name): rats of different names never share a stream. */
export function idleSeed(name: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
