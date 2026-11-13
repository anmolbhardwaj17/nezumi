import type { HintsMode } from '../../core/settings';

/**
 * P6-002 less text on screen. Pure rules for the objective card's hint line, on the sim clock; `stepHintDirector.ts` feeds them.
 *
 * Chapter 1 teaches, so it (and every non story mission) keeps its full text and hint up, as Full does for every mission.
 * Smart, from Chapter 2 on: the card shows the goal alone. The method hint comes up when the step first starts (once per save),
 * again after `RETURN_AFTER` s with no progress since it went, and again when the rat comes back to a step it was caught at. A hint the script
 * swaps in (`host.setHint`) is news and always shows. A shown hint fades after its hold, or once its action is done: every
 * `{action}` it names was used, or the step's count went up. Off shows no hint and no tip.
 * After `TIP_AFTER_CATCHES` catches at one step Ginko says the step's tip (and again every two more). This is help, not easier
 * tuning: nothing here changes the game.
 */

/** How long a hint stays up (sim s). A hint that names a control waits longer for the player to try it. */
export const HINT_HOLD = 9;
export const HINT_HOLD_CONTROL = 16;
/** Seconds with no progress before the hint comes back (P6-002 brief). */
export const RETURN_AFTER = 20;
/** A hint stays at least this long, so one already held key does not blink it away. */
export const HINT_MIN_UP = 2;
/** A step's first show waits this long at most for the line on screen to end (the line usually says the method). */
export const QUIET_WAIT = 4;
/** Getting this much closer to the marker than ever before counts as progress (m). */
export const PROGRESS_METERS = 0.75;
export const TIP_AFTER_CATCHES = 2;
export const TIP_MAX = 110;

export type HintWhy = 'always' | 'first' | 'return' | 'catch' | 'script';
export type HintFade = 'time' | 'used' | 'count';

export interface StepSample {
  now: number;
  /** The current step, or null with none. */
  stepId: string | null;
  /** The step's hint right now (a script's override included), or null. */
  hint: string | null;
  mode: HintsMode;
  /** Chapter 1 and non story missions: the hint stays up in Smart too. */
  fuller: boolean;
  /** No line is on screen. */
  quiet: boolean;
  /** The step's count, or null when it has none. */
  have: number | null;
  /** Metres to the step's marker, or null with no marker. */
  distance: number | null;
  region: string | null;
}

export interface HintState {
  up: boolean;
  why: HintWhy | null;
  /** Why the last hint on this step went down. */
  faded: HintFade | null;
}

/** Remembers which steps showed their first hint, across runs (the save's `eventsSeen`). */
export interface SeenSteps {
  has(stepId: string): boolean;
  add(stepId: string): void;
}

/** The `{action}` tokens of a hint, in order (`{hold}` is a word, not an action). */
export function hintActions(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).filter((a) => a !== 'hold');
}

/**
 * The goal part of a step's text: the words before its first ": " or ". ". Only a step with a hint is cut, so no method is lost
 * for good, and a head of one word stays whole.
 */
export function goalLine(text: string, hasHint: boolean): string {
  if (!hasHint) return text;
  const head = /^(.+?)(?:: |\. )/.exec(text)?.[1];
  return head && head.includes(' ') ? head : text;
}

interface Step {
  key: string;
  stepId: string;
  actions: string[];
  enteredAt: number;
  /** A show waiting for quiet. */
  pending: HintWhy | null;
  up: boolean;
  why: HintWhy | null;
  faded: HintFade | null;
  upSince: number;
  until: number;
  /** The no progress clock starts here. */
  idleFrom: number;
  best: number | null;
  have: number | null;
  region: string | null;
  used: Set<string>;
}

export class StepHintRule {
  private cur: Step | null = null;
  private readonly catchesAt = new Map<string, number>();
  /** Steps with a catch whose hint has not come back yet. */
  private readonly caughtHere = new Set<string>();
  private readonly tipSaidAt = new Map<string, number>();

  constructor(private readonly seen: SeenSteps) {}

  /** A new mission: catches count per mission. */
  reset(): void {
    this.cur = null;
    this.catchesAt.clear();
    this.caughtHere.clear();
    this.tipSaidAt.clear();
  }

  /** The rat was caught (or fell, or ran out of time) at `stepId`. The step's next start brings its hint back. */
  noteCatch(stepId: string): void {
    this.catchesAt.set(stepId, (this.catchesAt.get(stepId) ?? 0) + 1);
    this.caughtHere.add(stepId);
    if (this.cur?.stepId === stepId) this.cur = null;
  }

  catches(stepId: string): number {
    return this.catchesAt.get(stepId) ?? 0;
  }

  /** Is a tip due at `stepId`? At 2 catches, 4, 6 and so on, once each. */
  tipDue(stepId: string): boolean {
    const n = this.catches(stepId);
    return n >= TIP_AFTER_CATCHES && n % TIP_AFTER_CATCHES === 0 && this.tipSaidAt.get(stepId) !== n;
  }

  tipSaid(stepId: string): void {
    this.tipSaidAt.set(stepId, this.catches(stepId));
  }

  /** The actions of a hint that is up and not done yet: the director watches only these. */
  get watching(): string[] {
    const c = this.cur;
    return c?.up ? c.actions.filter((a) => !c.used.has(a)) : [];
  }

  /** The player used `action` while its hint is up. */
  noteUsed(action: string): void {
    this.cur?.used.add(action);
  }

  update(s: StepSample): HintState {
    if (s.stepId === null) {
      this.cur = null;
      return { up: false, why: null, faded: null };
    }
    const text = s.hint ?? '';
    const key = `${s.stepId}|${text}`;
    if (this.cur?.key !== key) this.cur = this.enter(s, key, text);
    const c = this.cur;
    if (text === '') return { up: false, why: null, faded: null };
    const counted = this.track(c, s);
    if (s.mode === 'off') return { up: false, why: null, faded: null };
    if (s.mode === 'full' || s.fuller) return { up: true, why: 'always', faded: null };
    if (c.up) this.maybeFade(c, s.now, counted);
    else this.maybeShow(c, s);
    return { up: c.up, why: c.why, faded: c.faded };
  }

  private enter(s: StepSample, key: string, text: string): Step {
    const stepId = s.stepId as string;
    const swapped = this.cur?.stepId === stepId;
    const caught = this.caughtHere.delete(stepId);
    const pending: HintWhy | null = caught ? 'catch' : swapped ? 'script' : this.seen.has(stepId) ? null : 'first';
    return {
      key,
      stepId,
      actions: hintActions(text),
      enteredAt: s.now,
      pending,
      up: false,
      why: null,
      faded: null,
      upSince: 0,
      until: 0,
      idleFrom: s.now,
      best: s.distance,
      have: s.have,
      region: s.region,
      used: new Set(),
    };
  }

  /** Moves the no progress clock; returns whether the step's count went up. */
  private track(c: Step, s: StepSample): boolean {
    const counted = s.have !== null && c.have !== null && s.have > c.have;
    c.have = s.have;
    let moved = false;
    if (s.region !== c.region) {
      c.region = s.region;
      c.best = s.distance;
      moved = true;
    } else if (s.distance !== null) {
      if (c.best === null) c.best = s.distance;
      else if (s.distance <= c.best - PROGRESS_METERS) {
        c.best = s.distance;
        moved = true;
      }
    }
    if (moved || counted) c.idleFrom = Math.max(c.idleFrom, s.now);
    return counted;
  }

  private maybeFade(c: Step, now: number, counted: boolean): void {
    const done = c.actions.length > 0 && c.actions.every((a) => c.used.has(a));
    const fade: HintFade | null = now - c.upSince >= HINT_MIN_UP && (done || counted) ? (done ? 'used' : 'count') : now >= c.until ? 'time' : null;
    if (!fade) return;
    c.up = false;
    c.faded = fade;
    // The 20 s count from the moment the card is clear, so a hint never leaves only to come straight back.
    c.idleFrom = Math.max(c.idleFrom, now);
  }

  private maybeShow(c: Step, s: StepSample): void {
    if (c.pending) {
      if (!s.quiet && s.now - c.enteredAt < QUIET_WAIT) return;
      this.show(c, c.pending, s.now);
      c.pending = null;
    } else if (s.quiet && s.now - c.idleFrom >= RETURN_AFTER) {
      this.show(c, 'return', s.now);
    }
  }

  private show(c: Step, why: HintWhy, now: number): void {
    c.up = true;
    c.why = why;
    c.faded = null;
    c.upSince = now;
    c.until = now + (c.actions.length > 0 ? HINT_HOLD_CONTROL : HINT_HOLD);
    c.used.clear();
    this.seen.add(c.stepId);
  }
}
