/**
 * P7-335: on a phone the HUD's notices (a toast, the checkpoint save mark) show one at a time: a notice that comes while
 * another is up waits its turn instead of stacking a second box over the game. Pure: the HUD says when it is busy and shows
 * what `next` hands back. Desktop and tablet never queue (they show at once, as before).
 */
export type Notice<T> = { key: string; item: T };

export class NoticeQueue<T> {
  private readonly items: Notice<T>[] = [];

  constructor(private readonly max = 3) {}

  /** Queues a notice. The same key as one already waiting replaces it (a second "Checkpoint" is the same news). */
  push(key: string, item: T): void {
    const at = this.items.findIndex((n) => n.key === key);
    if (at >= 0) this.items.splice(at, 1);
    this.items.push({ key, item });
    // The oldest goes when too many wait: news that old is stale.
    while (this.items.length > this.max) this.items.shift();
  }

  /** The next notice to show when nothing is up (`busy` false), else null. */
  next(busy: boolean): T | null {
    if (busy) return null;
    return this.items.shift()?.item ?? null;
  }

  /** Drops a waiting notice by its key (a save mark that a fail or restart made old news). */
  remove(key: string): void {
    const at = this.items.findIndex((n) => n.key === key);
    if (at >= 0) this.items.splice(at, 1);
  }

  clear(): void {
    this.items.length = 0;
  }

  get length(): number {
    return this.items.length;
  }
}
