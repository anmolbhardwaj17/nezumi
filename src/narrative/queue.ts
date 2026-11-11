import { estimateSpeechSeconds } from '../audio/blip';
import { hasAnswer, isAnswer, LINE_GAP_SEC } from './dialogue';

/**
 * The `allowed` rule for a mission director's queue: a dialogue in `table` may start (or wait to start) only while one of
 * its objectives is current; others always. Also used per line for instruction lines (`instructionAllowed`).
 */
export const lineAllowed =
  (table: Readonly<Record<string, readonly string[]>>, current: () => string | null) =>
  (id: string): boolean => {
    const ok = table[id];
    if (!ok) return true;
    const c = current();
    return c !== null && ok.includes(c);
  };

/** The per line rule (P2-116): a line listed in `table` (an instruction) plays only while one of its objectives is current. */
export const instructionAllowed =
  (table: Readonly<Record<string, readonly string[]>>, current: () => string | null) =>
  (line: { id?: string }): boolean => {
    const ok = line.id ? table[line.id] : undefined;
    if (!ok) return true;
    const c = current();
    return c !== null && ok.includes(c);
  };

/**
 * P2-129: the objectives each dialogue gives an instruction for (its lines listed in an instruction table), by dialogue id.
 * `leadsNow(...)` turns it into the queue's `leads` rule: a dialogue that tells the player what to do under the current
 * objective.
 */
export function instructionDialogues(
  defs: ReadonlyArray<{ id: string; lines: ReadonlyArray<{ id?: string }> }>,
  table: Readonly<Record<string, readonly string[]>>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const d of defs) {
    const objs = new Set<string>();
    for (const l of d.lines) for (const o of (l.id ? table[l.id] : undefined) ?? []) objs.add(o);
    if (objs.size) out[d.id] = [...objs];
  }
  return out;
}

/** P2-129: the `leads` rule: dialogue `id` has an instruction line for the current objective. */
export const leadsNow =
  (byDialogue: Readonly<Record<string, readonly string[]>>, current: () => string | null) =>
  (id: string): boolean => {
    const c = current();
    return c !== null && (byDialogue[id]?.includes(c) ?? false);
  };

/** A line as the line filter sees it (P2-129 needs its length and speaker). */
export interface FilterLine {
  id?: string;
  text?: string;
  duration?: number;
  speaker?: string;
}

const secondsOf = (line: FilterLine): number => line.duration ?? estimateSpeechSeconds(line.text ?? '');

/**
 * P2-138: which objectives already got an instruction line. Feed it every line that shows (`dialogue:line`); an
 * instruction counts for every objective its table entry lists (as in `BeatPace`: M02_200 "Back to the drain" covers the
 * last scrap too). A new run of the director (a restart) starts with a fresh one, so a restarted beat is told again.
 */
export class GivenInstructions {
  private readonly lines = new Set<string>();

  constructor(private readonly table: Readonly<Record<string, readonly string[]>>) {}

  /** A line showed (null: a line without an id). */
  shown(lineId: string | null | undefined): void {
    if (lineId && this.table[lineId]) this.lines.add(lineId);
  }

  /** Some instruction line for `objective` has shown. */
  has(objective: string): boolean {
    for (const id of this.lines) if (this.table[id]?.includes(objective)) return true;
    return false;
  }
}

/** Seconds after the next beat starts that a leftover story line may still hold its instruction back (P2-129). */
export const BEAT_CLEAR_SLACK_SEC = 2.5;
/** An instruction for the current objective does not start when the rat will be done within this (it would only flash). */
export const INSTRUCTION_MIN_ETA_SEC = 1;

/** Options of `beatClear` (P2-138). */
export interface BeatClearOptions {
  /**
   * The current objective already got an instruction (`GivenInstructions.has`). Without it every instruction may be
   * skipped as "about to be done"; with it, only the ones after the beat's first.
   */
  given?: (objective: string) => boolean;
}

/**
 * P2-129: a line filter that keeps the next beat clear. A line that is not an instruction for the current objective does
 * not start when the player will finish the objective (`etaSec`, from `GoalEta`) while it would still be on screen more
 * than `slack` seconds into the next beat: the next beat's instruction would wait behind it. It is skipped, never cut.
 * A further instruction for the current objective is skipped only when the player is about to finish it anyway; the
 * beat's FIRST instruction is never skipped (P2-138, with `opts.given`): it may have waited behind a leftover line from
 * the beat before (M01_070 "Where else does a runner say thank you? Go." while the rat already runs for the drawer), and a
 * beat without its instruction is a pace violation. A question counts with its answer (the next line, by another
 * speaker): a question is never left hanging by the next beat.
 */
export const beatClear =
  (
    table: Readonly<Record<string, readonly string[]>>,
    current: () => string | null,
    etaSec: () => number,
    slack = BEAT_CLEAR_SLACK_SEC,
    /** The ETA that holds a story line back (`GoalEta.soon`: a short pause keeps the pace); default `etaSec`. */
    storyEtaSec: () => number = etaSec,
    opts: BeatClearOptions = {},
  ) =>
  (line: FilterLine, index = 0, lines: readonly FilterLine[] = []): boolean => {
    const c = current();
    if (line.id && c !== null && table[line.id]?.includes(c)) return (opts.given !== undefined && !opts.given(c)) || etaSec() >= INSTRUCTION_MIN_ETA_SEC;
    // The answer to a question that showed always plays (the pair was judged when the question started).
    if (isAnswer(lines, index)) return true;
    let seconds = secondsOf(line);
    const answer = lines[index + 1];
    if (answer && hasAnswer(lines, index)) seconds += LINE_GAP_SEC + secondsOf(answer);
    return seconds - slack <= storyEtaSec();
  };

/** Seconds a lead-in keeps free under the 3 s beat pace limit (the instruction after it starts by 2.75 s at the latest). */
export const LEAD_IN_MAX_SEC = 2.75;

/**
 * P2-129, flavour that fits: a story line placed before the current objective's first instruction in the same dialogue (a
 * lead-in, Ginko's "Not bad. Slippery." before "Pups ahead...") plays only when that instruction still starts within
 * `maxSec` of the objective start (`sinceStart`); otherwise it is skipped and the instruction plays at once. `current`
 * returns null for an objective whose pace is not judged (a mission's opening, where the story comes first).
 */
export const leadInFits =
  (
    table: Readonly<Record<string, readonly string[]>>,
    current: () => string | null,
    sinceStart: () => number,
    maxSec = LEAD_IN_MAX_SEC,
    /**
     * P3-045: the objective already got an instruction (`GivenInstructions.has`, an instruction listed for it shown during
     * the beat before, M16_020 for m16_gather). Its pace is kept, so a lead-in plays (M16_090 "Pups, up!" before M16_100).
     */
    opts: BeatClearOptions = {},
  ) =>
  (line: FilterLine, index = 0, lines: readonly FilterLine[] = []): boolean => {
    const c = current();
    if (c === null || (line.id && table[line.id]) || isAnswer(lines, index)) return true;
    if (opts.given?.(c)) return true;
    let wait = 0;
    for (let i = index; i < lines.length; i++) {
      const l = lines[i] as FilterLine;
      if (l.id && table[l.id]?.includes(c)) return sinceStart() + wait <= maxSec;
      wait += secondsOf(l) + LINE_GAP_SEC;
    }
    return true;
  };

/** Options of a mission director's queue (P2-129). */
export interface QueueRules {
  /**
   * The dialogue gives an instruction for the current objective (`leadsNow`). It plays first: our leftover dialogue from an
   * earlier beat (or one no longer allowed) finishes only the line on screen, then this one takes over and the leftover's
   * other lines are dropped. P2-116's urgent M02_search ("The fridge. Hide under it. Now." over leftover scraps chatter)
   * is one case of this rule.
   */
  leads?: (id: string) => boolean;
}

/** `DialogueQueue.dropBefore(DROP_ALL)` drops every waiting story line (fresh ones too); barks stay. */
export const DROP_ALL = Number.MAX_SAFE_INTEGER;

/** What the queue needs from the dialogue system. */
export interface QueuePlayer {
  /** `filter` is asked at each line boundary; a refused line is skipped (the line on screen always finishes). */
  play(id: string, filter?: (line: FilterLine, index: number, lines: readonly FilterLine[]) => boolean, opts?: { atLineEnd?: boolean; stillOk?: () => boolean }): Promise<boolean>;
  readonly active: boolean;
  /** The dialogue on screen (lets the queue cut only its own dialogue, never a talk objective's). */
  readonly currentId?: string | null;
  /** Stops the dialogue on screen at once (subtitle hidden). */
  stop?(): void;
}

interface Item {
  id: string;
  beat: number;
  /** Said since the last `step()` (P3-045): a reaction to what ended the beat, carried into the next one by `dropBefore`. */
  fresh?: boolean;
  /** An ambient line (a guard's state change shout): it can be replaced by a newer bark and never waits behind or cuts a story line. */
  bark?: boolean;
}

/**
 * Plays mission dialogues one after another instead of cutting each other off. A line about beat 2 is stale once the
 * player is on beat 4, so `dropBefore(beat)` throws away what is still waiting (the one on screen finishes). Barks are
 * ambient: a guard that changes state again cuts off his own earlier bark (a newer state makes the old line stale), but a
 * bark never talks over a story line and is dropped while one plays or waits.
 *
 * With an `allowed` rule (P2-116) a story dialogue may only start while one of its objectives is current: one that is no
 * longer allowed is dropped from the wait list (`prune`, also run by every `step`). A dialogue on screen is never cut mid
 * sentence: with a `lineOk` rule its instruction lines that went stale are skipped at their line boundary and its flavour
 * lines finish. Barks are never pruned, and a bark only ever replaces a bark of this queue's own that is on screen.
 *
 * P2-129, beat instructions on time: with a `leads` rule, a waiting dialogue that tells the player what to do now goes to
 * the front of the wait list, and our dialogue on screen from an earlier beat (or one no longer allowed) finishes only the
 * line on screen: the instruction takes over at that line end and the leftover's remaining lines are dropped.
 */
export class DialogueQueue {
  private readonly items: Item[] = [];
  private playing = false;
  /** The dialogue on screen was started by a bark. */
  private playingBark = false;
  private token = 0;
  /** Id of the dialogue this queue started last (the one on screen while `playing`). */
  private playingId: string | null = null;
  /** Beat of the dialogue this queue started last. */
  private playingBeat = 0;
  /** Ids played, oldest first (debug and tests). */
  readonly played: string[] = [];

  constructor(
    private readonly player: QueuePlayer,
    private readonly allowed?: (id: string) => boolean,
    private readonly lineOk?: (line: FilterLine, index: number, lines: readonly FilterLine[]) => boolean,
    private readonly rules: QueueRules = {},
  ) {}

  /** The dialogue on screen is not this queue's (another queue, a talk objective): never cut it. */
  private get othersOnScreen(): boolean {
    const cur = this.player.currentId;
    return this.player.active && cur !== undefined && cur !== null && cur !== this.playingId;
  }

  get busy(): boolean {
    return this.playing || this.player.active || this.items.length > 0;
  }

  get waiting(): string[] {
    return this.items.map((i) => i.id);
  }

  say(id: string, beat = 0): void {
    if (this.yielded) return;
    if (this.allowed && !this.allowed(id)) return;
    if (this.items.some((i) => i.id === id) || this.recent(id)) return;
    this.items.push({ id, beat, fresh: true });
  }

  /** A story line (not a bark) is on screen or waiting. */
  private get storyBusy(): boolean {
    return this.items.some((i) => !i.bark) || ((this.playing || this.player.active) && !this.playingBark);
  }

  /** The bark of this queue that waits or is on screen (null: none); the newest when one waits (P6-053). */
  get barkUp(): string | null {
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).bark) return (this.items[i] as Item).id;
    return this.playing && this.playingBark && !this.othersOnScreen ? this.playingId : null;
  }

  /**
   * An ambient line from a state change. It replaces any bark still waiting and cuts a bark that is on screen (the guard's
   * newest state matters most), but never a story line: then it is dropped. Returns whether it was accepted.
   */
  bark(id: string): boolean {
    if (this.yielded) return false;
    if (this.storyBusy || this.othersOnScreen) return false;
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).bark) this.items.splice(i, 1);
    this.items.push({ id, beat: Number.MAX_SAFE_INTEGER, bark: true });
    return true;
  }

  /**
   * A new beat starts: drops what still waits from earlier beats. A story line said since the last `step()` is not stale
   * (P3-045): it reacts to what just ended the beat (M16's fourth pup found as the gather beat completes, M17's tail lost),
   * so it is kept and carries the new beat (a later `dropBefore` or a takeover treats it as this beat's). `DROP_ALL`
   * (Number.MAX_SAFE_INTEGER) drops every waiting story line, fresh or not.
   */
  dropBefore(beat: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i] as Item;
      if (it.beat >= beat) continue;
      if (it.fresh && !it.bark && beat < DROP_ALL) it.beat = beat;
      else this.items.splice(i, 1);
    }
  }

  /**
   * Applies the `allowed` rule now (call it when the objective changes): drops waiting story dialogues it refuses. The
   * dialogue on screen keeps going; its stale instruction lines are skipped by the line filter.
   */
  prune(): void {
    const ok = this.allowed;
    if (!ok) return;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i] as Item;
      if (!it.bark && !ok(it.id)) this.items.splice(i, 1);
    }
  }

  /**
   * P7-190: a mission's outro takes the stage. Nothing that waits is said, and nothing new: a camera reaction raised in
   * the outro's first frames is dropped (the run's next script makes a new queue). Our dialogue on screen finishes its
   * sentence (story lines are never cut; the outro waits for it) but none of its later lines show.
   */
  yieldStage(): void {
    this.items.length = 0;
    this.yielded = true;
  }

  /** P7-190: `yieldStage` was called: the stage is the outro's for good. */
  private yielded = false;

  /** Forget everything waiting and stop treating the running one as ours (a scripted dialogue takes over). */
  clear(): void {
    this.items.length = 0;
    this.token++;
    this.playing = false;
    this.playingId = null;
  }

  /**
   * The rule of P2-129: `head` gives the instruction for the current objective and our story dialogue on screen is a
   * leftover (from an earlier beat, or no longer allowed). The head then takes over at the end of the line on screen; the
   * leftover's other lines are dropped. A dialogue on screen that itself still has an instruction for now keeps the stage.
   */
  private takesOver(head: Item | undefined): boolean {
    const leads = this.rules.leads;
    if (!leads || !head || head.bark || !leads(head.id)) return false;
    if (!this.playing || this.playingBark || this.othersOnScreen || !this.player.active || this.playingId === null) return false;
    if (leads(this.playingId)) return false;
    const stale = this.allowed ? !this.allowed(this.playingId) : false;
    return stale || this.playingBeat < head.beat;
  }

  /** Moves the first waiting story dialogue that `leads` to the front of the wait list (it plays before same beat flavour). */
  private leadFirst(): void {
    const leads = this.rules.leads;
    if (!leads) return;
    const i = this.items.findIndex((it) => !it.bark && leads(it.id));
    if (i > 0) this.items.unshift(...this.items.splice(i, 1));
  }

  /** Call every fixed step: starts the next dialogue when the stage is free. */
  step(): void {
    if (this.yielded) return;
    for (const it of this.items) it.fresh = false;
    this.prune();
    this.leadFirst();
    const head = this.items[0];
    if (this.takesOver(head)) return this.start(this.items.shift() as Item, true);
    // A bark may cut this queue's own bark on screen (checked by id: another queue's line may have replaced it); everything
    // else waits for a free stage.
    const ownBarkUp = this.playing && this.playingBark && !this.othersOnScreen;
    if ((this.playing || this.player.active) && !(head?.bark && ownBarkUp)) return;
    const next = this.items.shift();
    if (!next) return;
    this.start(next, false);
  }

  private start(next: Item, atLineEnd: boolean): void {
    this.playing = true;
    this.playingBark = next.bark === true;
    this.playingId = next.id;
    this.playingBeat = next.beat;
    const token = ++this.token;
    this.played.push(next.id);
    // P7-190: after `yieldStage` a story dialogue on screen shows no further line (its sentence on screen finishes).
    const own = this.lineOk;
    const filter = next.bark ? undefined : (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => !this.yielded && (!own || own(line, index, lines));
    // Loading the dialogue is async: if its objective ended in the same step, it is dropped before its first line (P2-116).
    const allowed = this.allowed;
    const stillOk = next.bark || !allowed ? undefined : (): boolean => allowed(next.id);
    void this.player.play(next.id, filter, { ...(atLineEnd ? { atLineEnd } : {}), ...(stillOk ? { stillOk } : {}) }).then(() => {
      if (token === this.token) this.playing = false;
    });
  }

  private recent(id: string): boolean {
    return this.played.at(-1) === id && this.playing;
  }
}
