import { describe, expect, it } from 'vitest';
import { createOpeningWarm, openingWarmWanted } from './openingWarm';

describe('openingWarmWanted (P7-397)', () => {
  const base = {
    automated: false,
    query: null,
    hasProgress: false,
    introDue: true,
  };
  it('warms a fresh save on a player page', () => {
    expect(openingWarmWanted(base)).toBe(true);
  });
  it('never on a save with progress or when the intro is seen', () => {
    expect(openingWarmWanted({ ...base, hasProgress: true })).toBe(false);
    expect(openingWarmWanted({ ...base, introDue: false })).toBe(false);
  });
  it('automated pages only with titlewarm=1; titlewarm=0 turns it off', () => {
    expect(openingWarmWanted({ ...base, automated: true })).toBe(false);
    expect(openingWarmWanted({ ...base, automated: true, query: '1' })).toBe(true);
    expect(openingWarmWanted({ ...base, query: '0' })).toBe(false);
  });
});

/** A manual clock: `wait` resolves when `advance` passes its time. */
function clock(): {
  now: () => number;
  wait: (ms: number) => Promise<void>;
  advance: (ms: number) => Promise<void>;
} {
  let t = 0;
  const timers: Array<{ at: number; r: () => void }> = [];
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return {
    now: () => t,
    wait: (ms) => new Promise<void>((r) => timers.push({ at: t + ms, r })),
    advance: async (ms) => {
      t += ms;
      for (const x of timers.splice(0)) {
        if (x.at <= t) x.r();
        else timers.push(x);
      }
      await flush();
    },
  };
}

describe('createOpeningWarm (P7-397)', () => {
  it('warms after the delay and New Game takes the ready region', async () => {
    const c = clock();
    const asked: string[] = [];
    let finish: (ok: boolean) => void = () => undefined;
    const w = createOpeningWarm({
      wanted: () => true,
      preload: (r) => (asked.push(r), new Promise<boolean>((res) => (finish = res))),
      dropAhead: () => undefined,
      wait: c.wait,
      now: c.now,
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    expect(w.describe().state).toBe('waiting');
    await c.advance(1300);
    expect(asked).toEqual(['shotengai']);
    expect(w.describe().state).toBe('warming');
    finish(true);
    await c.advance(0);
    expect(w.describe().state).toBe('ready');
    expect(await w.take()).toBe(true);
    expect(w.describe().state).toBe('used');
  });
  it('New Game before the warm starts loads the region itself (no warm)', async () => {
    const c = clock();
    let asked = 0;
    const w = createOpeningWarm({
      wanted: () => true,
      preload: async () => (asked++, true),
      dropAhead: () => undefined,
      wait: c.wait,
      now: c.now,
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    expect(await w.take()).toBe(false);
    await c.advance(2000);
    expect(asked).toBe(0);
    expect(w.describe().state).toBe('none');
  });
  it('a stalled warm is dropped at the cap', async () => {
    const c = clock();
    let dropped = 0;
    const w = createOpeningWarm({
      wanted: () => true,
      preload: () => new Promise<boolean>(() => undefined),
      dropAhead: () => void dropped++,
      wait: c.wait,
      now: c.now,
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    await c.advance(1300);
    const took = w.take();
    await c.advance(16000);
    expect(await took).toBe(false);
    expect(dropped).toBe(1);
    expect(w.describe().state).toBe('dropped');
  });
  it('not wanted: never starts', async () => {
    const c = clock();
    const w = createOpeningWarm({
      wanted: () => false,
      preload: async () => true,
      dropAhead: () => undefined,
      wait: c.wait,
      now: c.now,
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    expect(w.describe().state).toBe('off');
    expect(await w.take()).toBe(false);
  });
});
