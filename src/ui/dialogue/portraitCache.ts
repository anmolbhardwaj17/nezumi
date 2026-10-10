/**
 * P2-134: decoded portrait images by URL. The subtitle box shows a portrait box only once its image is decoded (an image the
 * browser is still fetching would draw an empty box for the first line of a session), and missions preload every portrait
 * they can show under their loading screen. The Image objects are kept, so the decoded pictures stay in memory.
 */
export type PortraitState = 'loading' | 'ready' | 'failed';

interface Entry {
  state: PortraitState;
  done: Promise<boolean>;
  img: unknown;
}

/** Fetches and decodes one image; resolves when it can be drawn, rejects when it cannot. Returns the kept image object. */
export type ImageDecoder = (url: string) => { img: unknown; done: Promise<void> };

/** The browser decoder: an Image, `decode()` where there is one, else its load event. */
export const browserDecoder: ImageDecoder = (url) => {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  const done =
    typeof img.decode === 'function'
      ? img.decode()
      : new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error(`portrait ${url} failed to load`));
        });
  return { img, done };
};

export class PortraitCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly decode: ImageDecoder = browserDecoder) {}

  /** Starts loading `url` (once); resolves true when it is decoded, false when it failed. */
  load(url: string): Promise<boolean> {
    const hit = this.entries.get(url);
    if (hit) return hit.done;
    const { img, done } = this.decode(url);
    const entry: Entry = { state: 'loading', img, done: Promise.resolve(false) };
    entry.done = done.then(
      () => {
        entry.state = 'ready';
        return true;
      },
      () => {
        entry.state = 'failed';
        return false;
      },
    );
    this.entries.set(url, entry);
    return entry.done;
  }

  /** Loads every url; resolves once all of them are decoded or failed, with how many are ready. */
  async preload(urls: readonly string[]): Promise<number> {
    const results = await Promise.all(urls.map((u) => this.load(u)));
    return results.filter(Boolean).length;
  }

  /** True when `url` is decoded and can be drawn this frame. */
  ready(url: string): boolean {
    return this.entries.get(url)?.state === 'ready';
  }

  state(url: string): PortraitState | null {
    return this.entries.get(url)?.state ?? null;
  }

  /** Debug: every url and its state. */
  describe(): Record<string, PortraitState> {
    const out: Record<string, PortraitState> = {};
    for (const [u, e] of this.entries) out[u] = e.state;
    return out;
  }
}
