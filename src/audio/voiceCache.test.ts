import { describe, expect, it, vi } from 'vitest';
import type { SoundLike } from './audioBus';
import { VoiceCache } from './voiceCache';

const snd = (): SoundLike => ({ play: vi.fn(), stop: vi.fn(), volume: vi.fn(), duration: () => 2, loop: vi.fn(), once: vi.fn(), unload: vi.fn() });

function rig(max = 3, fetchers = 2) {
  const pending = new Map<string, (s: SoundLike | null) => void>();
  const started: string[] = [];
  let t = 0;
  const cache = new VoiceCache(
    (url) => {
      started.push(url);
      return new Promise((r) => pending.set(url, r));
    },
    max,
    fetchers,
    () => t,
  );
  const finish = async (url: string, s: SoundLike | null = snd()): Promise<SoundLike | null> => {
    pending.get(url)?.(s);
    await Promise.resolve();
    await Promise.resolve();
    return s;
  };
  return { cache, started, finish, advance: (ms: number) => void (t += ms) };
}

describe('VoiceCache', () => {
  it('downloads at most `fetchers` clips at once and starts the next when one finishes', async () => {
    const { cache, started, finish } = rig(10, 2);
    void cache.want(['a', 'b', 'c']);
    expect(started).toEqual(['a', 'b']);
    await finish('a');
    expect(started).toEqual(['a', 'b', 'c']);
    expect(cache.ready('a')).toBe(true);
    expect(cache.ready('b')).toBe(false);
  });

  it('an urgent ask goes first and a get starts a queued clip at once', async () => {
    const { cache, started } = rig(10, 1);
    void cache.want(['a', 'b', 'c']);
    void cache.want(['d'], true);
    void cache.get('c');
    expect(started).toEqual(['a', 'c']);
  });

  it('unloads the oldest idle clips over the cap, never a recent one, and forgets a failed load', async () => {
    const { cache, finish, advance } = rig(2, 5);
    const sounds: Record<string, SoundLike | null> = {};
    for (const u of ['a', 'b', 'c']) {
      void cache.want([u]);
      advance(30000);
      sounds[u] = await finish(u);
    }
    expect(cache.ready('a')).toBe(false);
    expect(sounds.a?.unload).toHaveBeenCalled();
    expect(cache.ready('b') && cache.ready('c')).toBe(true);
    void cache.want(['x']);
    await finish('x', null);
    expect(cache.state('x')).toBeNull();
    // all recent: nothing is unloaded under the cap's feet
    const r = rig(1, 5);
    void r.cache.want(['p', 'q']);
    await r.finish('p');
    await r.finish('q');
    expect(r.cache.ready('p') && r.cache.ready('q')).toBe(true);
  });
});
