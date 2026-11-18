import type { SoundLike } from './audioBus';

/** P7-357: how many decoded voice clips are kept (a clip is about 0.5 to 1 MB decoded), and how many download at once. */
export const VOICE_CACHE_MAX = 32;
export const VOICE_FETCHERS = 3;
/** A clip used or asked for this recently (ms) is never evicted, whatever the cap says (it may be playing). */
const KEEP_MS = 20000;

export type VoiceState = 'queued' | 'loading' | 'ready' | 'failed';


interface Entry {
  url: string;
  state: VoiceState;
  promise: Promise<SoundLike | null>;
  settle: (s: SoundLike | null) => void;
  snd: SoundLike | null;
  touched: number;
}

/**
 * P7-357: the voice clips of the line about to play, loaded ahead. Over a slow network a clip arrives after its caption, so the
 * mission's and the cutscene's clips are asked for before they are needed (a queue of `fetchers` at a time, urgent asks first).
 * The decoded clips are an LRU of at most `max` (the oldest idle ones are unloaded), so a long mission stays modest in memory.
 */
export class VoiceCache {
  private readonly entries = new Map<string, Entry>();
  private readonly queue: string[] = [];
  private active = 0;
  private evicted = 0;

  constructor(
    private readonly load: (url: string) => Promise<SoundLike | null>,
    private readonly max = VOICE_CACHE_MAX,
    private readonly fetchers = VOICE_FETCHERS,
    private readonly now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  ) {}

  private entry(url: string): Entry {
    let e = this.entries.get(url);
    if (!e) {
      let settle: (s: SoundLike | null) => void = () => undefined;
      const promise = new Promise<SoundLike | null>((r) => (settle = r));
      e = { url, state: 'queued', promise, settle, snd: null, touched: this.now() };
      this.entries.set(url, e);
    }
    return e;
  }

  /** True when the clip is decoded and plays at once. */
  ready(url: string): boolean {
    return this.entries.get(url)?.state === 'ready';
  }

  state(url: string): VoiceState | null {
    return this.entries.get(url)?.state ?? null;
  }

  /** The clip (loaded now if it was only queued: a line that starts needs it first). */
  get(url: string): Promise<SoundLike | null> {
    const e = this.entry(url);
    e.touched = this.now();
    if (e.state === 'queued') {
      const i = this.queue.indexOf(url);
      if (i >= 0) this.queue.splice(i, 1);
      this.start(e);
    }
    return e.promise;
  }

  /**
   * Asks for these clips ahead (`urgent`: before everything queued). Resolves when each is ready or failed. A clip already
   * here only has its use time refreshed, so the window of lines being played keeps its clips.
   */
  want(urls: readonly string[], urgent = false): Promise<void> {
    const waits: Array<Promise<unknown>> = [];
    const fresh: string[] = [];
    for (const url of urls) {
      const e = this.entry(url);
      e.touched = this.now();
      waits.push(e.promise);
      if (e.state === 'queued') {
        const i = this.queue.indexOf(url);
        if (i >= 0) this.queue.splice(i, 1);
        fresh.push(url);
      }
    }
    if (urgent) this.queue.unshift(...fresh);
    else this.queue.push(...fresh);
    this.pump();
    return Promise.all(waits).then(() => undefined);
  }

  private pump(): void {
    while (this.active < this.fetchers && this.queue.length > 0) {
      const url = this.queue.shift() as string;
      const e = this.entries.get(url);
      if (e && e.state === 'queued') this.start(e);
    }
  }

  private start(e: Entry): void {
    e.state = 'loading';
    this.active++;
    let p: Promise<SoundLike | null>;
    try {
      p = this.load(e.url).catch(() => null);
    } catch {
      p = Promise.resolve(null);
    }
    void p.then((snd) => {
      this.active--;
      e.snd = snd;
      e.state = snd ? 'ready' : 'failed';
      e.settle(snd);
      // A failed load is forgotten, so the next ask tries the network again (a dropped connection is not for ever).
      if (!snd && this.entries.get(e.url) === e) this.entries.delete(e.url);
      this.trim();
      this.pump();
    });
  }

  /** Unloads the oldest idle clips while more than `max` are decoded. */
  private trim(): void {
    const t = this.now();
    const ready = [...this.entries.values()].filter((e) => e.state === 'ready');
    let over = ready.length - this.max;
    if (over <= 0) return;
    ready.sort((a, b) => a.touched - b.touched);
    for (const e of ready) {
      if (over <= 0) break;
      if (t - e.touched < KEEP_MS) continue;
      try {
        e.snd?.unload();
      } catch {
        // already gone
      }
      this.entries.delete(e.url);
      this.evicted++;
      over--;
    }
  }

  stats(): { ready: number; loading: number; queued: number; evicted: number } {
    let ready = 0;
    let loading = 0;
    let queued = 0;
    for (const e of this.entries.values()) {
      if (e.state === 'ready') ready++;
      else if (e.state === 'loading') loading++;
      else if (e.state === 'queued') queued++;
    }
    return { ready, loading, queued, evicted: this.evicted };
  }
}
