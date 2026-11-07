import type { Vec3Tuple } from '../core/events';

/**
 * P6-030 the tail hold (GAME.md "Chapter 5 systems", Boss: Shiro, phase 3). Pure: the window, the needle and its band, the stamina, Tetsu's help
 * and the two ends. No three, no game. `actors/boss/tailHoldRun.ts` joins it to Shiro, Haru and the HUD.
 *
 *   slip    Shiro goes over the lip. It ends when he hangs by his claws.
 *   window  `window` s for a press of `gadget`. A miss is no fail: he hauls back up (`replay`) and slips again. After `patient` misses the window
 *           waits for the press, so the slip never loops without a way on.
 *   fire    the line flies, `fire` s, then it holds.
 *   hold    keep `gadget` held (or the accessibility toggle latched) and the needle in the band. Stamina drains `drain` a second outside it and refills
 *           `refill` a second inside. A loose grip drains as outside does and stops the clock. At `tetsuAt` s of grip Tetsu takes the line (the band
 *           widens), at `pullAt` s Shiro comes up.
 *   pull    the pull up plays.
 *   drop    at 0 stamina Haru lets go: Shiro drops onto the sign frame and after `drop` s it all starts again.
 *
 * Every clock adds up the step's `dt`, the sim's, so a page at any time scale or in lockstep reads the same numbers. The gust is read on the region
 * clock by the caller and passed in.
 */
export const TAIL_HOLD = {
  /** The press's window (s). */
  window: 3,
  /** After this many missed windows the next one waits for the press. */
  patient: 3,
  /** The line's flight (s): `MOVE.thread.fire`'s feel at a longer throw. */
  fire: 0.25,
  /** The band's width (share of the track), Tetsu's help, and how long it takes to widen (s). */
  band: { start: 0.3, helped: 0.5, widen: 0.4 },
  /** Seconds of grip until Tetsu helps and until Shiro comes up. */
  tetsuAt: 8,
  pullAt: 12,
  /** Stamina a second: outside the band or a loose grip, and inside it. `low` starts the warning. */
  stamina: { drain: 1 / 8, refill: 1 / 24, low: 0.25 },
  /** The needle: full stick speed (track a second) and how fast it follows the stick (1/s): the stir step's weight. */
  needle: { start: 0.5, speed: 0.9, response: 9 },
  /**
   * What pulls it, track a second, always toward the lip (the right of the track): Shiro's `weight`, his scrabble `sway` at `swayHz`, and a gust at
   * full push `gust`. All of it together stays under a full stick (`needle.speed`), so a stick always wins.
   */
  pull: { weight: 0.05, sway: 0.03, swayHz: 0.38, gust: 0.62 },
  /** The let go's drop until the restart (s). */
  drop: 2.2,
} as const;

export type TailPhase = 'off' | 'slip' | 'window' | 'replay' | 'fire' | 'hold' | 'pull' | 'drop' | 'done';

/** What came of a step, in order. */
export type TailEventType = 'slip' | 'window' | 'missed' | 'fired' | 'caught' | 'tetsu' | 'stamina_low' | 'shiro_pulled_up' | 'let_go' | 'restart' | 'done';

export interface TailEvent {
  type: TailEventType;
  /** Seconds of grip so far. */
  held: number;
  stamina: number;
  misses: number;
  letGoes: number;
}

export interface TailInput {
  /** A fresh press of `gadget` this step. */
  press: boolean;
  /** `gadget` is down. */
  down: boolean;
  /** The accessibility setting: a press grips, a press lets the grip go. */
  toggle: boolean;
  /** The stick across, -1 to 1. */
  steer: number;
  /** The gust on the region clock: its push 0..1. */
  gust: number;
  /** Haru can act: a knock out or a cutscene holds the window's clock. */
  canAct: boolean;
  /** Shiro's own moves: he hangs by the claws now, he is back on the roof after a miss, the pull up is over. */
  hanging: boolean;
  back: boolean;
  up: boolean;
}

export const NO_TAIL_INPUT: TailInput = { press: false, down: false, toggle: false, steer: 0, gust: 0, canAct: true, hanging: false, back: false, up: false };

/** The pull on the needle (track a second) at `held` s of grip and a gust's push of `gust`. */
export function tailPull(held: number, gust: number): number {
  const P = TAIL_HOLD.pull;
  return P.weight + P.sway * Math.sin(held * P.swayHz * Math.PI * 2) + P.gust * Math.max(0, Math.min(1, gust));
}

/** The band's half width at `held` s of grip: it widens once Tetsu has the line. */
export function bandHalf(held: number): number {
  const B = TAIL_HOLD.band;
  const k = Math.max(0, Math.min(1, (held - TAIL_HOLD.tetsuAt) / B.widen));
  return (B.start + (B.helped - B.start) * k) / 2;
}

/** The state of one run. Call `start`, then `step` once a fixed step. */
export class TailHold {
  phase: TailPhase = 'off';
  /** Seconds in this phase. */
  t = 0;
  /** Seconds of grip. */
  held = 0;
  needle: number = TAIL_HOLD.needle.start;
  vel = 0;
  stamina = 1;
  misses = 0;
  letGoes = 0;
  gripped = false;
  private latched = false;
  private lowSaid = false;
  private helped = false;

  private ev(out: TailEvent[], type: TailEventType): void {
    out.push({ type, held: Number(this.held.toFixed(3)), stamina: Number(this.stamina.toFixed(3)), misses: this.misses, letGoes: this.letGoes });
  }

  private clearHold(): void {
    this.held = 0;
    this.needle = TAIL_HOLD.needle.start;
    this.vel = 0;
    this.stamina = 1;
    this.gripped = false;
    this.latched = false;
    this.lowSaid = false;
    this.helped = false;
  }

  /** The slip starts. Returns its event. */
  start(): TailEvent[] {
    const out: TailEvent[] = [];
    this.clearHold();
    this.misses = 0;
    this.letGoes = 0;
    this.phase = 'slip';
    this.t = 0;
    this.ev(out, 'slip');
    return out;
  }

  stop(): void {
    this.phase = 'off';
    this.t = 0;
    this.clearHold();
  }

  /** This window waits for the press: every miss before it replayed. */
  get patient(): boolean {
    return this.misses >= TAIL_HOLD.patient;
  }

  /** Seconds left of the window, null while it waits for the press or is not open. */
  get windowLeft(): number | null {
    if (this.phase !== 'window' || this.patient) return null;
    return Math.max(0, TAIL_HOLD.window - this.t);
  }

  get bandHalf(): number {
    return bandHalf(this.held);
  }

  get inside(): boolean {
    return Math.abs(this.needle - 0.5) <= this.bandHalf;
  }

  get tetsu(): boolean {
    return this.helped;
  }

  step(dt: number, input: TailInput): TailEvent[] {
    const out: TailEvent[] = [];
    switch (this.phase) {
      case 'slip':
        if (input.hanging) {
          this.phase = 'window';
          this.t = 0;
          this.ev(out, 'window');
          if (input.press && input.canAct) this.fire(out, input);
        }
        break;
      case 'window':
        if (input.press && input.canAct) {
          this.fire(out, input);
          break;
        }
        if (!input.canAct) break;
        this.t += dt;
        if (!this.patient && this.t >= TAIL_HOLD.window - 1e-9) {
          this.misses++;
          this.phase = 'replay';
          this.t = 0;
          this.ev(out, 'missed');
        }
        break;
      case 'replay':
        this.t += dt;
        if (input.back) {
          this.phase = 'slip';
          this.t = 0;
          this.ev(out, 'slip');
        }
        break;
      case 'fire':
        this.t += dt;
        this.grip(input);
        if (this.t >= TAIL_HOLD.fire - 1e-9) {
          this.phase = 'hold';
          this.t = 0;
          this.ev(out, 'caught');
        }
        break;
      case 'hold':
        this.stepHold(dt, input, out);
        break;
      case 'pull':
        this.t += dt;
        if (input.up) {
          this.phase = 'done';
          this.t = 0;
          this.ev(out, 'done');
        }
        break;
      case 'drop':
        this.t += dt;
        if (this.t >= TAIL_HOLD.drop - 1e-9) {
          this.clearHold();
          this.misses = 0;
          this.phase = 'slip';
          this.t = 0;
          this.ev(out, 'restart');
        }
        break;
      default:
        break;
    }
    return out;
  }

  private fire(out: TailEvent[], input: TailInput): void {
    this.phase = 'fire';
    this.t = 0;
    this.latched = true;
    this.gripped = input.toggle || input.down;
    this.ev(out, 'fired');
  }

  /** The grip this step: the button held, or the latch a press flips. */
  private grip(input: TailInput): void {
    if (input.toggle) {
      if (input.press) this.latched = !this.latched;
    } else this.latched = input.down;
    this.gripped = this.latched;
  }

  private stepHold(dt: number, input: TailInput, out: TailEvent[]): void {
    const N = TAIL_HOLD.needle;
    const S = TAIL_HOLD.stamina;
    this.t += dt;
    this.grip(input);
    if (this.gripped) this.held += dt;
    // The needle eases to the stick's speed and the pulls go on top: the same at any step length.
    const steer = Math.max(-1, Math.min(1, input.steer));
    this.vel += (steer * N.speed - this.vel) * Math.min(1, N.response * dt);
    this.needle += (this.vel + tailPull(this.t, input.gust)) * dt;
    if (this.needle < 0 || this.needle > 1) {
      this.needle = Math.max(0, Math.min(1, this.needle));
      this.vel = 0;
    }
    if (this.gripped && this.inside) this.stamina = Math.min(1, this.stamina + S.refill * dt);
    else this.stamina = Math.max(0, this.stamina - S.drain * dt);
    if (this.stamina > S.low) this.lowSaid = false;
    else if (!this.lowSaid) {
      this.lowSaid = true;
      this.ev(out, 'stamina_low');
    }
    if (!this.helped && this.held >= TAIL_HOLD.tetsuAt - 1e-9) {
      this.helped = true;
      this.ev(out, 'tetsu');
    }
    // A close run goes to the player: the pull up wins a step that also ran the stamina out.
    if (this.held >= TAIL_HOLD.pullAt - 1e-9) {
      this.phase = 'pull';
      this.t = 0;
      this.ev(out, 'shiro_pulled_up');
    } else if (this.stamina <= 0) {
      this.letGoes++;
      this.phase = 'drop';
      this.t = 0;
      this.ev(out, 'let_go');
    }
  }
}

/** The lip the line runs over: a floor edge whose top is `y`, `depth` m deep inward of `edge`, and `out` the way off the roof (x, z, unit). */
export interface TailLip {
  edge: Vec3Tuple;
  out: readonly [number, number];
  y: number;
  depth: number;
}

/**
 * The taut line from the paws `from` to the tail `to` over the lip: a straight run where it clears the lip by `r` m, else it bends on the lip's corners (a
 * line under load lies on the edge it goes over). The upper hull of the four points in the plane across the lip, so no segment goes under the lip's
 * top. Two to four points, `from` first.
 */
export function tautPath(from: Vec3Tuple, to: Vec3Tuple, lip: TailLip, r = 0.002): Vec3Tuple[] {
  const across = (p: Vec3Tuple): number => (p[0] - lip.edge[0]) * lip.out[0] + (p[2] - lip.edge[2]) * lip.out[1];
  const a = across(from);
  const b = across(to);
  const top = lip.y + r;
  const span = b - a;
  if (Math.abs(span) < 1e-6) return [[...from], [...to]];
  const pts: Vec3Tuple[] = [[...from]];
  const at = (s: number, y: number): Vec3Tuple => {
    const k = (s - a) / span;
    return [from[0] + (to[0] - from[0]) * k, y, from[2] + (to[2] - from[2]) * k];
  };
  const corners: Array<{ s: number; y: number }> = [
    { s: -lip.depth, y: top },
    { s: 0, y: top },
  ]
    .filter((c) => (c.s - a) * (c.s - b) < 0)
    .sort((p, q) => (p.s - q.s) * Math.sign(span));
  // Each kept point is the next corner the line must rise to from the last one.
  let s0 = a;
  let y0 = from[1];
  let rest = corners;
  for (;;) {
    let best = -1;
    let bestSlope = (to[1] - y0) / (b - s0);
    rest.forEach((c, i) => {
      const slope = (c.y - y0) / (c.s - s0);
      if ((slope - bestSlope) * Math.sign(span) > 1e-9) {
        best = i;
        bestSlope = slope;
      }
    });
    if (best < 0) break;
    const c = rest[best] as { s: number; y: number };
    pts.push(at(c.s, c.y));
    s0 = c.s;
    y0 = c.y;
    rest = rest.slice(best + 1);
  }
  pts.push([...to]);
  return pts;
}
