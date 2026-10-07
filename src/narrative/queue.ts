/** What the queue needs from the dialogue system. */
export interface QueuePlayer {
  play(id: string): Promise<boolean>;
  readonly active: boolean;
}

interface Item {
  id: string;
  beat: number;
}

/**
 * Plays mission dialogues one after another instead of cutting each other off. A line about beat 2 is stale once the
 * player is on beat 4, so `dropBefore(beat)` throws away what is still waiting (the one on screen finishes). Barks are
 * ambient: they only play when nothing else is playing or waiting.
 */
export class DialogueQueue {
  private readonly items: Item[] = [];
  private playing = false;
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

  /** Plays only when the stage is empty. Returns whether it was accepted. */
  bark(id: string): boolean {
    if (this.busy) return false;
    this.items.push({ id, beat: Number.MAX_SAFE_INTEGER });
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
    if (this.playing || this.player.active) return;
    const next = this.items.shift();
    if (!next) return;
    this.playing = true;
    const token = this.token;
    this.played.push(next.id);
    void this.player.play(next.id).then(() => {
      if (token === this.token) this.playing = false;
    });
  }

  private recent(id: string): boolean {
    return this.played.at(-1) === id && this.playing;
  }
}
