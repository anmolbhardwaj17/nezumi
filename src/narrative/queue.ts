/** The `allowed` rule for a mission director's queue: dialogues in `table` only while one of their objectives is current; others always. */
export const lineAllowed =
  (table: Readonly<Record<string, readonly string[]>>, current: () => string | null) =>
  (id: string): boolean => {
    const ok = table[id];
    if (!ok) return true;
    const c = current();
    return c !== null && ok.includes(c);
  };

/** What the queue needs from the dialogue system. */
export interface QueuePlayer {
  play(id: string): Promise<boolean>;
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
 * With an `allowed` rule (P2-116: a line that tells the player what to do plays only while its objective is active) a
 * story dialogue that is no longer allowed is dropped from the wait list and cut off if it is on screen (`prune`, also run
 * by every `step`). Barks are never pruned.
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
  /** Ids cut off on screen by `prune` (debug and tests). */
  readonly cut: string[] = [];

  constructor(
    private readonly player: QueuePlayer,
    private readonly allowed?: (id: string) => boolean,
  ) {}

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
    if (this.storyBusy) return false;
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).bark) this.items.splice(i, 1);
    this.items.push({ id, beat: Number.MAX_SAFE_INTEGER, bark: true });
    return true;
  }

  dropBefore(beat: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) if ((this.items[i] as Item).beat < beat) this.items.splice(i, 1);
  }

  /**
   * Applies the `allowed` rule now (call it when the objective changes, so not one more line of a stale dialogue shows):
   * drops waiting story dialogues it refuses and cuts the story dialogue on screen if it is refused.
   */
  prune(): void {
    const ok = this.allowed;
    if (!ok) return;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i] as Item;
      if (!it.bark && !ok(it.id)) this.items.splice(i, 1);
    }
    const id = this.playingId;
    if (!this.playing || this.playingBark || id === null || ok(id)) return;
    // Only our own dialogue: a talk objective may have replaced it on screen already.
    if (this.player.currentId === id && this.player.active) this.player.stop?.();
    this.cut.push(id);
    this.token++;
    this.playing = false;
    this.playingId = null;
  }

  /** Forget everything waiting and stop treating the running one as ours (a scripted dialogue takes over). */
  clear(): void {
    this.items.length = 0;
    this.token++;
    this.playing = false;
    this.playingId = null;
  }

  /** Call every fixed step: starts the next dialogue when the stage is free. */
  step(): void {
    this.prune();
    const head = this.items[0];
    // A bark may cut the bark on screen; everything else waits for a free stage.
    if ((this.playing || this.player.active) && !(head?.bark && this.playingBark)) return;
    const next = this.items.shift();
    if (!next) return;
    this.playing = true;
    this.playingBark = next.bark === true;
    this.playingId = next.id;
    const token = ++this.token;
    this.played.push(next.id);
    void this.player.play(next.id).then(() => {
      if (token === this.token) this.playing = false;
    });
  }

  private recent(id: string): boolean {
    return this.played.at(-1) === id && this.playing;
  }
}
