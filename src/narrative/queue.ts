/** What the queue needs from the dialogue system. */
export interface QueuePlayer {
  play(id: string): Promise<boolean>;
  readonly active: boolean;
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
 */
export class DialogueQueue {
  private readonly items: Item[] = [];
  private playing = false;
  /** The dialogue on screen was started by a bark. */
  private playingBark = false;
  private token = 0;
  /** Ids played, oldest first (debug and tests). */
  readonly played: string[] = [];

  constructor(private readonly player: QueuePlayer) {}

  get busy(): boolean {
    return this.playing || this.player.active || this.items.length > 0;
  }

  get waiting(): string[] {
    return this.items.map((i) => i.id);
  }

  say(id: string, beat = 0): void {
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

  /** Forget everything waiting and stop treating the running one as ours (a scripted dialogue takes over). */
  clear(): void {
    this.items.length = 0;
    this.token++;
    this.playing = false;
  }

  /** Call every fixed step: starts the next dialogue when the stage is free. */
  step(): void {
    const head = this.items[0];
    // A bark may cut the bark on screen; everything else waits for a free stage.
    if ((this.playing || this.player.active) && !(head?.bark && this.playingBark)) return;
    const next = this.items.shift();
    if (!next) return;
    this.playing = true;
    this.playingBark = next.bark === true;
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
