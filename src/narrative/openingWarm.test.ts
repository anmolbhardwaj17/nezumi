import { describe, expect, it } from 'vitest';
import { createOpeningWarm, OPENING_WARM_DELAY_MS, OPENING_WARM_STALL_MS, OPENING_WARM_WAIT_MS, openingWarmWanted } from './openingWarm';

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
  /** Advances in small steps (a poll loop sees each one). */
  run: (ms: number, step?: number) => Promise<void>;
} {
  let t = 0;
  const timers: Array<{ at: number; r: () => void }> = [];
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return {
    now: () => t,
    wait: (ms) => new Promise<void>((r) => timers.push({ at: t + ms, r })),
    run: async (ms, step = 50) => {
      for (let done = 0; done < ms; done += step) {
        t += Math.min(step, ms - done);
        for (const x of timers.splice(0)) {
          if (x.at <= t) x.r();
          else timers.push(x);
        }
        await flush();
      }
    },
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
  it('with no progress signal, a warm that never ends is dropped at the cap', async () => {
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
    await c.run(OPENING_WARM_WAIT_MS - 1000);
    expect(dropped).toBe(0);
    await c.run(2000);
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

/**
 * P7-399: the cap path. A warm is the same work as New Game's cold load (the build and the warm up of the same region), so a
 * player who presses New Game while it runs must never wait longer than a cold load would take. Model: a cold load takes
 * COLD ms of work; the warm started earlier and does the same work, beating as it goes (on a slow machine both are slow).
 */
describe('openingWarm cap path (P7-399)', () => {
  /** Runs a title warm of `warmMs` (beating every 100 ms unless `stallAt`), presses New Game `pressAt` ms into it. */
  async function scenario(o: { warmMs: number; pressAt: number; stallAt?: number; nearlyDoneAfter?: number; signal?: boolean }) {
    const c = clock();
    let beats = 0;
    let dropped = 0;
    let warmStart = 0;
    let finish: (ok: boolean) => void = () => undefined;
    const w = createOpeningWarm({
      wanted: () => true,
      preload: () => {
        warmStart = c.now();
        return new Promise<boolean>((res) => (finish = res));
      },
      dropAhead: () => void dropped++,
      wait: c.wait,
      now: c.now,
      ...(o.signal === false ? {} : { progress: () => beats }),
      ...(o.nearlyDoneAfter !== undefined ? { nearlyDone: () => c.now() - warmStart >= (o.nearlyDoneAfter ?? 0) } : {}),
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    await c.advance(OPENING_WARM_DELAY_MS + 1);
    // The warm's own clock: it beats every 100 ms of work, stops beating at `stallAt` (a hang), finishes at `warmMs`.
    let worked = 0;
    const work = async (ms: number): Promise<void> => {
      for (let i = 0; i < ms; i += 100) {
        await c.run(100);
        if (o.stallAt === undefined || worked < o.stallAt) {
          worked += 100;
          beats++;
          if (worked >= o.warmMs) finish(true);
        }
      }
    };
    await work(o.pressAt);
    const pressed = c.now();
    let result: boolean | null = null;
    void w.take().then((r) => (result = r));
    for (let i = 0; i < 1200 && result === null; i++) await work(100);
    return { result, dropped, waited: c.now() - pressed, state: w.describe().state };
  }

  it('a slow warm that keeps making progress is waited for, never dropped, and is never slower than a cold load', async () => {
    // A slow machine: the region's build and warm up take 30 s (a cold load there takes as long: the same work). New Game
    // 2 s into it waits the 28 s left (the old 15 s cap dropped it and loaded cold: 15 s lost plus the full 30 s).
    const cold = 30000;
    const r = await scenario({ warmMs: cold, pressAt: 2000 });
    expect(r.result).toBe(true);
    expect(r.dropped).toBe(0);
    expect(r.state).toBe('used');
    expect(r.waited).toBeLessThanOrEqual(cold);
    expect(r.waited).toBeGreaterThan(OPENING_WARM_WAIT_MS); // longer than any fixed cap, as it beats
  });
  it('a warm that stalls (no progress) is dropped after the stall window, not a fixed cap', async () => {
    const r = await scenario({ warmMs: 30000, pressAt: 2000, stallAt: 3000 });
    expect(r.result).toBe(false);
    expect(r.dropped).toBe(1);
    expect(r.state).toBe('dropped');
    // Given up about OPENING_WARM_STALL_MS after its last beat (one poll late at most), well under the old 15 s.
    expect(r.waited).toBeLessThanOrEqual(1000 + OPENING_WARM_STALL_MS + 500);
    expect(r.waited).toBeGreaterThanOrEqual(OPENING_WARM_STALL_MS);
  });
  it('a nearly done warm is never dropped, even through a long quiet stretch', async () => {
    // Built at 2.5 s (only the warm up left), then quiet for the rest of the run (two minutes): never dropped. A true hang
    // there is the loading watchdog's (its stuck panel after 20 s), not a second cold build beside it.
    const c = await scenario({ warmMs: 3000, pressAt: 2000, stallAt: 2500, nearlyDoneAfter: 2500 });
    expect(c.dropped).toBe(0);
    expect(c.result).toBe(null); // still waiting
  });
  it('a hidden tab never counts toward a stall', async () => {
    const c = clock();
    let dropped = 0;
    let hidden = true;
    let finish: (ok: boolean) => void = () => undefined;
    const w = createOpeningWarm({
      wanted: () => true,
      preload: () => new Promise<boolean>((res) => (finish = res)),
      dropAhead: () => void dropped++,
      wait: c.wait,
      now: c.now,
      progress: () => 0,
      idle: () => hidden,
    });
    w.start(
      async () => 'shotengai',
      () => true,
    );
    await c.advance(OPENING_WARM_DELAY_MS + 1);
    const took = w.take();
    await c.run(OPENING_WARM_STALL_MS * 3);
    expect(dropped).toBe(0);
    hidden = false;
    finish(true);
    await c.run(500);
    expect(await took).toBe(true);
  });
});
