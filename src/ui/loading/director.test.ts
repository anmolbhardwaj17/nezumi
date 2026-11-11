import { describe, expect, it } from 'vitest';
import type { LoadTrouble } from './watchdog';
import { HELD_CUT_IN_MS, LoadingDirector } from './director';
import type { LoadingView } from './loadingScreen';
import { LoadEstimator, QUIET_SHOW_AFTER_MS, SHOW_AFTER_MS } from './policy';
import { TipPicker } from './tips';

/** A view that records what the director asked of it (no DOM). */
function fakeView(): LoadingView & { shows: number[] } {
  let on = false;
  /** P4-071: a delayed show counts as hidden until its delay has passed. */
  let pendingUntil: number | null = null;
  const v = {
    root: null as unknown as HTMLElement,
    get visible() {
      return on && (pendingUntil === null || performance.now() >= pendingUntil);
    },
    get covering() {
      return v.visible;
    },
    shownAt: null as number | null,
    shows: [] as number[],
    show(_info: unknown, fadeMs: number, delayMs?: number) {
      const wasHidden = !v.visible;
      on = true;
      pendingUntil = wasHidden && delayMs ? performance.now() + delayMs : null;
      v.shownAt = 0;
      v.shows.push(fadeMs);
    },
    progress() {},
    async hide() {
      on = false;
      pendingUntil = null;
      v.shownAt = null;
    },
    tick() {},
    showTrouble() {},
    clearTrouble() {},
    confirmTrouble: () => false,
    describe: () => ({ tip: null, tipId: null }),
  };
  return v;
}

function director(estimator: LoadEstimator) {
  const view = fakeView();
  const fades: number[] = [];
  const troubles: LoadTrouble[] = [];
  const d = new LoadingDirector({
    view,
    fade: { to: async (o) => void fades.push(o) },
    tips: new TipPicker(),
    estimator,
    reducedMotion: () => true,
    travelInfo: (region) => ({ title: region, chapter: null }),
    onTrouble: (t) => void troubles.push(t),
  });
  return { d, view, fades, troubles };
}

describe('loading director decisions (P2-125)', () => {
  it('P2-113: a quiet checkpoint reload under the caught flow black shows no screen unless truly slow', async () => {
    const est = new LoadEstimator();
    est.record('ramen_kitchen', 1600); // cold: the warm reload is predicted at 400 ms (a normal load would show the screen)
    const { d, view } = director(est);
    expect(d.wouldShow('ramen_kitchen')).toBe(true);
    await d.run({ kind: 'mission', region: 'ramen_kitchen', title: 'K', chapter: null, quiet: true }, async (progress) => {
      const t0 = performance.now();
      while (performance.now() - t0 < SHOW_AFTER_MS + 5) {
        /* past the normal cut in, under the quiet one */
      }
      await progress(0.5, 'build');
    });
    expect(view.shows).toEqual([]);
    expect(d.last).toMatchObject({ quiet: true, predictedQuick: true, upfront: false, late: false, shown: false });
    // Predicted at the quiet limit or more (or never loaded) is truly slow: the screen goes up first.
    est.record('ramen_kitchen', QUIET_SHOW_AFTER_MS);
    await d.run({ kind: 'mission', region: 'ramen_kitchen', title: 'K', chapter: null, quiet: true }, async () => undefined);
    expect(d.last).toMatchObject({ quiet: true, upfront: true, shown: true });
  });

  it('P5-040: a quiet reload is never predicted slow from a cold load alone (a busy machine stretches the cold load)', async () => {
    const est = new LoadEstimator();
    est.record('ramen_kitchen', 9852); // cold, under load: its share predicts 2463 ms, over the quiet line
    expect(est.estimate('ramen_kitchen')).toBeGreaterThanOrEqual(QUIET_SHOW_AFTER_MS);
    expect(est.showsUpfrontQuiet('ramen_kitchen')).toBe(false);
    expect(est.showsUpfrontQuiet('den')).toBe(true); // never loaded: cold, always long
    const { d, view } = director(est);
    await d.run({ kind: 'mission', region: 'ramen_kitchen', title: 'K', chapter: null, quiet: true }, async (progress) => {
      await progress(0.5, 'build');
    });
    expect(view.shows).toEqual([]);
    expect(d.last).toMatchObject({ quiet: true, predictedQuick: true, upfront: false, shown: false });
    // A normal load with the same cold sample still shows the screen first.
    expect(d.wouldShow('ramen_kitchen')).toBe(false); // the run above recorded a quick warm load
    const est2 = new LoadEstimator();
    est2.record('ramen_kitchen', 9852);
    expect(est2.showsUpfront('ramen_kitchen')).toBe(true);
    // A measured warm reload at the quiet line or more predicts the next one slow.
    est2.record('ramen_kitchen', QUIET_SHOW_AFTER_MS + 100);
    expect(est2.showsUpfrontQuiet('ramen_kitchen')).toBe(true);
  });

  it('shows no screen for a load predicted quick, whatever the load then reports', async () => {
    const est = new LoadEstimator();
    est.record('test_room', 600); // cold: the next load is predicted at 150 ms
    const { d, view } = director(est);
    expect(d.wouldShow('test_room')).toBe(false);
    // The load reports two stages at once: it is not late, so the screen stays down.
    await d.run({ kind: 'mission', region: 'test_room', title: 'Test', chapter: null }, async (progress) => {
      await progress(0.5, 'build');
      await progress(1, 'warm');
    });
    expect(view.shows).toEqual([]);
    expect(d.last).toMatchObject({ predictedQuick: true, upfront: false, late: false, shown: false, estimateMs: 150 });
  });

  it('puts the screen up before a load predicted long (never loaded, or a slow cold load)', async () => {
    const est = new LoadEstimator();
    const { d, view } = director(est);
    await d.run({ kind: 'mission', region: 'den', title: 'Den', chapter: null }, async () => undefined);
    expect(view.shows.length).toBe(1);
    expect(d.last).toMatchObject({ predictedQuick: false, upfront: true, late: false, shown: true, estimateMs: null });
    // A cold load of 1.2 s predicts the warm one at 300 ms: still long, so the screen goes up first again.
    est.record('slow', 1200);
    await d.run({ kind: 'mission', region: 'slow', title: 'Slow', chapter: null }, async () => undefined);
    expect(d.last).toMatchObject({ predictedQuick: false, upfront: true, shown: true });
  });

  it('a quick prediction that runs past the threshold cuts the screen in at its next progress step', async () => {
    const est = new LoadEstimator();
    est.record('test_room', 600);
    const { d, view } = director(est);
    await d.run({ kind: 'travel', region: 'test_room', title: 'Test', chapter: null }, async (progress) => {
      const t0 = performance.now();
      while (performance.now() - t0 < SHOW_AFTER_MS + 5) {
        /* a long synchronous stage */
      }
      await progress(0.5, 'build');
    });
    expect(view.shows).toEqual([0]);
    expect(d.last).toMatchObject({ predictedQuick: true, upfront: false, late: true, shown: true });
  });

  it('P2-182: a quick walk holds the last frame instead of the black fade, and lets it go after the load', async () => {
    const est = new LoadEstimator();
    est.record('test_room', 600);
    est.record('test_room', 40); // warm and quick: no screen
    const view = fakeView();
    const fades: number[] = [];
    const calls: string[] = [];
    const d = new LoadingDirector({
      view,
      fade: { to: async (o) => void fades.push(o) },
      freeze: {
        active: false,
        hold: async () => (calls.push('hold'), true),
        release: async (ms) => void calls.push(`release ${ms}`),
      },
      tips: new TipPicker(),
      estimator: est,
      reducedMotion: () => false,
      travelInfo: (region) => ({ title: region, chapter: null }),
    });
    await d.run({ kind: 'travel', region: 'test_room', title: 'Test', chapter: null }, async () => void calls.push('load'));
    expect(calls).toEqual(['hold', 'load', 'release 240']);
    expect(fades).toEqual([]);
    expect(d.fadeApi.freeze).toBeDefined();
    // P4-071: the screen was only set to come in later: a quick load never shows it.
    expect(view.visible).toBe(false);
    expect(d.last?.shown).toBe(false);
  });

  it('P4-071: a quick walk that runs long brings the screen in over the held frame (set up before the load)', async () => {
    const est = new LoadEstimator();
    est.record('test_room', 600);
    est.record('test_room', 40);
    const view = fakeView();
    const d = new LoadingDirector({
      view,
      fade: { to: async () => undefined },
      freeze: { active: false, hold: async () => true, release: async () => undefined },
      tips: new TipPicker(),
      estimator: est,
      reducedMotion: () => false,
      travelInfo: (region) => ({ title: region, chapter: null }),
    });
    // A load that blocks past HELD_CUT_IN_MS with no progress step on the way (the main thread busy building).
    await d.run({ kind: 'travel', region: 'test_room', title: 'Test', chapter: null }, async () => {
      const t0 = performance.now();
      while (performance.now() - t0 < HELD_CUT_IN_MS + 40) {
        /* busy */
      }
    });
    expect(view.shows[0]).toBeGreaterThan(0);
    expect(d.last?.shown).toBe(true);
    expect(d.last?.late).toBe(true);
    expect(d.last?.predictedQuick).toBe(true);
  });

  it('P2-182: without a held frame (no frame drawn) the walk falls back to the black fade', async () => {
    const est = new LoadEstimator();
    est.record('test_room', 600);
    est.record('test_room', 40);
    const view = fakeView();
    const fades: number[] = [];
    const d = new LoadingDirector({
      view,
      fade: { to: async (o) => void fades.push(o) },
      freeze: { active: false, hold: async () => false, release: async () => undefined },
      tips: new TipPicker(),
      estimator: est,
      reducedMotion: () => false,
      travelInfo: (region) => ({ title: region, chapter: null }),
    });
    await d.run({ kind: 'travel', region: 'test_room', title: 'Test', chapter: null }, async () => undefined);
    expect(fades).toEqual([1, 0]);
  });
});

describe('P4-070: a load that throws never leaves a dead screen', () => {
  it('reports the failed load once with its stage (a stale page\'s missing chunk is marked), and the error still reaches the caller', async () => {
    const { d, troubles } = director(new LoadEstimator());
    const err = new TypeError('Failed to fetch dynamically imported module: http://x/assets/shotengai-DOlwkuIL.js');
    await expect(
      d.run({ kind: 'mission', region: 'shotengai', title: 'Golden Dragon', chapter: null }, async (progress) => {
        await progress(0.08, 'region');
        throw err;
      }),
    ).rejects.toBe(err);
    expect(troubles).toEqual([expect.objectContaining({ kind: 'error', stage: 'region', region: 'shotengai', chunk: true })]);
    // The story flow that catches the same error does not report it again; another error is reported.
    expect(d.reportError(err, { region: 'x', title: 'x' })).toBeNull();
    expect(d.reportError(new Error('boom'), { region: 'den', title: 'Den' })).toMatchObject({ stage: 'start', region: 'den', chunk: false });
    expect(troubles).toHaveLength(2);
    expect(d.watchdog.active).toBe(false);
  });

  it('a debug stall holds the load at its stage until released; a debug fail throws there', async () => {
    const { d, troubles } = director(new LoadEstimator());
    d.setDebugStall('build');
    let done = false;
    const p = d.run({ kind: 'mission', region: 'den', title: 'Den', chapter: null }, async (progress) => {
      await progress(0.08, 'region');
      await progress(0.25, 'build');
      done = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBe(false);
    expect(d.watchdog.describe()).toMatchObject({ stage: 'build' });
    d.setDebugStall(null);
    await p;
    expect(done).toBe(true);
    expect(d.watchdog.active).toBe(false);
    d.setDebugStall('region', 'Failed to fetch dynamically imported module: debug');
    await expect(d.run({ kind: 'mission', region: 'den', title: 'Den', chapter: null }, async (progress) => void (await progress(0.08, 'region')))).rejects.toThrow(/dynamically imported/);
    expect(troubles.at(-1)).toMatchObject({ kind: 'error', stage: 'region', chunk: true });
  });
});

describe('P7-175: a story change to the region already loaded', () => {
  function dipDirector(resident: string | null) {
    const view = fakeView();
    const fades: number[] = [];
    const est = new LoadEstimator();
    est.record('den', 1600);
    est.record('den', 320); // warm: predicted long enough for a normal load to show the screen
    const d = new LoadingDirector({
      view,
      fade: { to: async (o) => void fades.push(o) },
      tips: new TipPicker(),
      estimator: est,
      reducedMotion: () => true,
      travelInfo: (region) => ({ title: region, chapter: null }),
      residentRegion: () => resident,
    });
    return { d, view, fades };
  }

  it('dips to black instead of the loading screen and lifts the black after the reload', async () => {
    const { d, view, fades } = dipDirector('den');
    await d.cover({ region: 'den', title: 'Kitchen After Close', chapter: null }, { story: true });
    expect(view.shows).toEqual([]);
    expect(fades).toEqual([1]);
    expect(d.dipping).toBe(true);
    await d.run({ kind: 'mission', region: 'den', title: 'Kitchen After Close', chapter: null }, async (progress) => {
      await progress(0.5, 'build');
    });
    expect(view.shows).toEqual([]);
    expect(fades).toEqual([1, 0]);
    expect(d.dipping).toBe(false);
    expect(d.last).toMatchObject({ dip: true, shown: false, upfront: false, holdMs: 0 });
  });

  it('P7-208: holds the last frame instead of the black when it can, and lets it dissolve after the reload', async () => {
    const view = fakeView();
    const fades: number[] = [];
    const calls: string[] = [];
    const est = new LoadEstimator();
    est.record('den', 1600);
    est.record('den', 320);
    const d = new LoadingDirector({
      view,
      fade: { to: async (o) => void fades.push(o) },
      freeze: { active: false, hold: async () => (calls.push('hold'), true), release: async (ms) => void calls.push(`release ${ms}`) },
      tips: new TipPicker(),
      estimator: est,
      reducedMotion: () => false,
      travelInfo: (region) => ({ title: region, chapter: null }),
      residentRegion: () => 'den',
    });
    await d.cover({ region: 'den', title: 'M', chapter: null }, { story: true });
    expect(d.dipping).toBe(true);
    await d.run({ kind: 'mission', region: 'den', title: 'M', chapter: null }, async () => void calls.push('load'));
    expect(calls).toEqual(['hold', 'load', 'release 240']);
    expect(fades).toEqual([]);
    expect(d.dipping).toBe(false);
    expect(d.last).toMatchObject({ dip: true, shown: false });
  });

  it('shows the loading screen for another region, and always when forced (a chapter start)', async () => {
    const other = dipDirector('shotengai');
    await other.d.cover({ region: 'den', title: 'M', chapter: null }, { story: true });
    expect(other.view.shows.length).toBe(1);
    expect(other.fades).toEqual([]);
    const forced = dipDirector('den');
    await forced.d.cover({ region: 'den', title: 'M', chapter: null }, { story: true, force: true });
    expect(forced.view.shows.length).toBe(1);
    expect(forced.d.dipping).toBe(false);
  });

  it('dismiss lifts a dip that never got its load', async () => {
    const { d, fades } = dipDirector('den');
    await d.cover({ region: 'den', title: 'M', chapter: null }, { story: true });
    await d.dismiss();
    expect(fades).toEqual([1, 0]);
    expect(d.dipping).toBe(false);
  });
});
