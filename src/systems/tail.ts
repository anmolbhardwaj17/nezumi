import { hashSeed } from '../core/rng';

/**
 * P4-013 "Tail a human" (GAME.md "Chapter 3 systems"). Pure rules for following a walking human without being seen: the
 * tail meter's bands and its two fails, and the target's look-back schedule (he stops every 15 to 25 s and looks back, with
 * a 1 s tell first: he slows and turns his head).
 *
 *   green  Haru is 4 to 12 m from him and has seen him within the last 3 s.
 *   amber  farther than 12 m, not seen for 3 to 6 s, or closer than 4 m.
 *   red    farther than 16 m, not seen for over 6 s, or within 3 m in his view.
 *
 * Red for 5 s straight is the fail "Lost him"; his own detection meter reaching alert is the fail "Seen". The runtime glue
 * (`TailTracker`, region runtime) measures the distance, Haru's line of sight to him and whether Haru stands in his view.
 */
export const TAIL = {
  /** Green from `near` to `far` m. */
  near: 4,
  far: 12,
  /** Red past this distance (m). */
  lost: 16,
  /** Green needs a sight of him within this many seconds; amber up to `unseenRed`, red after. */
  unseenAmber: 3,
  unseenRed: 6,
  /** Red when Haru stands this close (m) in his view. */
  view: 3,
  /** Red this long (s, continuous) is the fail "Lost him". */
  failAfter: 5,
  /** Haru sees the target to this distance (m) when the line is clear. */
  sightRange: 30,
  /** Where on the target Haru looks (m over his feet: the chest) and from where (m over the rat's feet: the eyes). */
  aimHeight: 1.3,
  ratEye: 0.08,
  /**
   * The look-back schedule: walking `min` to `max` s (seeded per look) from the start (or the last look) to the next stop; the
   * last `tell` s of it are the tell (he slows to `tellSpeed` of his pace and turns his head up to `tellHead` rad over his
   * shoulder); then he stands and looks back for `look` s (turning round included), then turns and walks on.
   */
  lookBack: { min: 15, max: 25, tell: 1, look: 3.6, tellSpeed: 0.45, tellHead: 0.95 },
} as const;

export type TailBand = 'green' | 'amber' | 'red';
/** Why the meter is in its band: `ok` (green), `far`, `unseen`, `close` (amber), `lost`, `out_of_sight`, `in_view` (red). */
export type TailWhy = 'ok' | 'far' | 'unseen' | 'close' | 'lost' | 'out_of_sight' | 'in_view';
export type TailFail = 'lost' | 'seen';

/** What the tail sees this step: the flat distance to him (m), seconds since Haru last saw him, Haru inside his view. */
export interface TailSense {
  dist: number;
  unseen: number;
  /** Haru stands inside his central cone with a clear line from his eyes (only counts within `TAIL.view` m). */
  inView: boolean;
}

/** The band for one moment (red rules first, then amber). */
export function tailBand(s: TailSense): { band: TailBand; why: TailWhy } {
  if (s.dist > TAIL.lost) return { band: 'red', why: 'lost' };
  if (s.unseen > TAIL.unseenRed) return { band: 'red', why: 'out_of_sight' };
  if (s.inView && s.dist <= TAIL.view) return { band: 'red', why: 'in_view' };
  if (s.dist > TAIL.far) return { band: 'amber', why: 'far' };
  if (s.unseen > TAIL.unseenAmber) return { band: 'amber', why: 'unseen' };
  if (s.dist < TAIL.near) return { band: 'amber', why: 'close' };
  return { band: 'green', why: 'ok' };
}

export type TailEvent = { type: 'band'; from: TailBand; to: TailBand; why: TailWhy } | { type: 'fail'; why: TailFail };

/** One step's input for the meter. */
export interface TailInput {
  dist: number;
  /** Haru has a clear line to him (within `TAIL.sightRange`) this step. */
  sees: boolean;
  inView: boolean;
  /** His detection meter reached alert (the fail "Seen"). */
  targetAlert: boolean;
}

/**
 * The tail meter of one target. `step` keeps the time since Haru last saw him, the band and how long it has been red, and
 * fails once (`lost` after `TAIL.failAfter` s of red, `seen` when he went alert). `pause` holds everything (a hand over to the
 * next region: the target walks out of this one and the meter waits for him there).
 */
export class TailMeter {
  band: TailBand = 'green';
  why: TailWhy = 'ok';
  /** Seconds since Haru last saw him. */
  unseen = 0;
  /** Seconds red in a row. */
  redFor = 0;
  dist = 0;
  inView = false;
  failed: TailFail | null = null;
  paused = false;
  /** Seconds the meter ran (paused time not counted). */
  time = 0;

  step(dt: number, s: TailInput): TailEvent[] {
    if (this.failed || this.paused) return [];
    const out: TailEvent[] = [];
    this.time += dt;
    this.unseen = s.sees ? 0 : this.unseen + dt;
    this.dist = s.dist;
    this.inView = s.inView;
    const b = tailBand({ dist: s.dist, unseen: this.unseen, inView: s.inView });
    if (b.band !== this.band) out.push({ type: 'band', from: this.band, to: b.band, why: b.why });
    this.band = b.band;
    this.why = b.why;
    this.redFor = b.band === 'red' ? this.redFor + dt : 0;
    if (s.targetAlert) this.failed = 'seen';
    else if (this.redFor >= TAIL.failAfter - 1e-9) this.failed = 'lost';
    if (this.failed) out.push({ type: 'fail', why: this.failed });
    return out;
  }

  /** Seconds left before red fails (the HUD's countdown), or null while not red. */
  get failIn(): number | null {
    return this.band === 'red' && !this.failed ? Math.max(0, TAIL.failAfter - this.redFor) : null;
  }
}

/** The phase of the look-back schedule: walking on, the tell (slowing, the head turning), or stopped looking back. */
export type LookPhase = 'walk' | 'tell' | 'look';
export type LookEvent = { type: 'tell' | 'look' | 'resume'; index: number };

/** 0..1 from a seed and an index (a look's length is the same for the same seed and look, whatever ran before). */
const unit = (seed: number, k: number): number => (hashSeed(`lookback:${seed}:${k}`) % 100000) / 100000;

/**
 * The target's look-back schedule (pure, seeded): walk `interval(k)` s (15 to 25), the last `tell` s of it the tell, then
 * `look` s stopped looking back, then walk again. `hold` freezes it (he stopped for something else: a noise, a sighting).
 */
export class LookBackClock {
  phase: LookPhase = 'walk';
  /** Seconds in the current phase. */
  phaseT = 0;
  /** The look coming up (or running). */
  index = 0;
  hold = false;
  private readonly cfg: { min: number; max: number; tell: number; look: number };

  constructor(
    readonly seed: number,
    cfg: Partial<{ min: number; max: number; tell: number; look: number }> = {},
  ) {
    this.cfg = { min: cfg.min ?? TAIL.lookBack.min, max: cfg.max ?? TAIL.lookBack.max, tell: cfg.tell ?? TAIL.lookBack.tell, look: cfg.look ?? TAIL.lookBack.look };
  }

  /** Seconds of walking before look `k` stops him (the tell is the last `tell` s of it). */
  interval(k: number): number {
    return this.cfg.min + (this.cfg.max - this.cfg.min) * unit(this.seed, k);
  }

  /** 0..1 how far into the tell (0 outside it). */
  get tellAmount(): number {
    return this.phase === 'tell' ? Math.min(1, this.phaseT / this.cfg.tell) : 0;
  }

  /** Seconds until he stops for the next look (0 while he looks). */
  get untilLook(): number {
    if (this.phase === 'look') return 0;
    if (this.phase === 'tell') return Math.max(0, this.cfg.tell - this.phaseT);
    return Math.max(0, this.interval(this.index) - this.phaseT);
  }

  step(dt: number): LookEvent[] {
    if (this.hold) return [];
    const out: LookEvent[] = [];
    let left = dt;
    // At most a few phase changes in one step (a long dt from a test).
    for (let guard = 0; guard < 8 && left > 1e-12; guard++) {
      const span = this.phase === 'walk' ? this.interval(this.index) - this.cfg.tell : this.phase === 'tell' ? this.cfg.tell : this.cfg.look;
      const room = span - this.phaseT;
      if (left < room - 1e-12) {
        this.phaseT += left;
        break;
      }
      left -= Math.max(0, room);
      this.phaseT = 0;
      if (this.phase === 'walk') {
        this.phase = 'tell';
        out.push({ type: 'tell', index: this.index });
      } else if (this.phase === 'tell') {
        this.phase = 'look';
        out.push({ type: 'look', index: this.index });
      } else {
        this.phase = 'walk';
        out.push({ type: 'resume', index: this.index });
        this.index++;
      }
    }
    return out;
  }
}

/** The look-back seed of a target (his spawn id). */
export const lookBackSeed = (id: string): number => hashSeed(`tail:${id}`);
