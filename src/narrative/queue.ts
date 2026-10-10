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

/** What the queue needs from the dialogue system. */
export interface QueuePlayer {
  /** `filter` is asked at each line boundary; a refused line is skipped (the line on screen always finishes). */
  play(id: string, filter?: (line: { id?: string }, index: number) => boolean, opts?: { atLineEnd?: boolean; stillOk?: () => boolean }): Promise<boolean>;
  readonly active: boolean;
  /** The dialogue on screen (lets the queue cut only its own dialogue, never a talk objective's). */
  readonly currentId?: string | null;
  /** Stops the dialogue on screen at once (subtitle hidden). */
  stop?(): void;
}

interface Item {
  id: string;
  beat: number;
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
 */
export class DialogueQueue {
  private readonly items: Item[] = [];
  private playing = false;
  /** The dialogue on screen was started by a bark. */
  private playingBark = false;
  private token = 0;
  /** Id of the dialogue this queue started last (the one on screen while `playing`). */
  private playingId: string | null = null;
  /** Ids played, oldest first (debug and tests). */
  readonly played: string[] = [];

  constructor(
    private readonly player: QueuePlayer,
    private readonly allowed?: (id: string) => boolean,
    private readonly lineOk?: (line: { id?: string }) => boolean,
    /**
     * Dialogues that jump ahead of leftover flavour (P2-116 attempt 3: M02_search when the hide beat starts): when one waits
     * and our dialogue on screen is stale, it takes over at the end of the line on screen. Others wait for the whole
     * stale dialogue (a question keeps its answer).
     */
    private readonly urgent?: (id: string) => boolean,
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
    if (this.allowed && !this.allowed(id)) return;
    if (this.items.some((i) => i.id === id) || this.recent(id)) return;
    this.items.push({ id, beat });
  }

  /** A story line (not a bark) is on screen or waiting. */
  private get storyBusy(): boolean {
    return this.items.some((i) => !i.bark) || ((this.playing || this.player.active) && !this.playingBark);
  }

  /**
   * An ambient line from a state change. It replaces any bark still waiting and cuts a bark that is on screen (the guard's
   * newest state matters most), but never a story line: then it is dropped. Returns whether it was accepted.
   */
  bark(id: string): boolean {
    if (this.storyBusy || this.othersOnScreen) return false;
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).bark) this.items.splice(i, 1);
    this.items.push({ id, beat: Number.MAX_SAFE_INTEGER, bark: true });
    return true;
  }

  dropBefore(beat: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).beat < beat) this.items.splice(i, 1);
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

  /** Forget everything waiting and stop treating the running one as ours (a scripted dialogue takes over). */
  clear(): void {
    this.items.length = 0;
    this.token++;
    this.playing = false;
    this.playingId = null;
  }

  /**
   * Our story dialogue on screen is stale (the `allowed` rule refuses it now) while an urgent story dialogue waits: the
   * waiting one takes over at the end of the line on screen (P2-116: "the fridge, hide" never waits behind leftover
   * scraps flavour). The line on screen still finishes.
   */
  private staleOnScreen(head: Item | undefined): boolean {
    const ok = this.allowed;
    if (!ok || !head || head.bark || !this.urgent?.(head.id) || !this.playing || this.playingBark || this.othersOnScreen || !this.player.active) return false;
    return this.playingId !== null && !ok(this.playingId);
  }

  /** Call every fixed step: starts the next dialogue when the stage is free. */
  step(): void {
    this.prune();
    const head = this.items[0];
    if (this.staleOnScreen(head)) return this.start(this.items.shift() as Item, true);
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
    const token = ++this.token;
    this.played.push(next.id);
    const filter = !next.bark && this.lineOk ? this.lineOk : undefined;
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
