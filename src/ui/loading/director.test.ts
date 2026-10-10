import { describe, expect, it } from 'vitest';
import { LoadingDirector } from './director';
import type { LoadingView } from './loadingScreen';
import { LoadEstimator, QUIET_SHOW_AFTER_MS, SHOW_AFTER_MS } from './policy';
import { TipPicker } from './tips';

/** A view that records what the director asked of it (no DOM). */
function fakeView(): LoadingView & { shows: number[] } {
  const v = {
    root: null as unknown as HTMLElement,
    visible: false,
    shownAt: null as number | null,
    shows: [] as number[],
    show(_info: unknown, fadeMs: number) {
      v.visible = true;
      v.shownAt = 0;
      v.shows.push(fadeMs);
    },
    progress() {},
    async hide() {
      v.visible = false;
      v.shownAt = null;
    },
    tick() {},
    describe: () => ({ tip: null, tipId: null }),
  };
  return v;
}

function director(estimator: LoadEstimator) {
  const view = fakeView();
  const fades: number[] = [];
  const d = new LoadingDirector({
    view,
    fade: { to: async (o) => void fades.push(o) },
    tips: new TipPicker(),
    estimator,
    reducedMotion: () => true,
    travelInfo: (region) => ({ title: region, chapter: null }),
  });
  return { d, view, fades };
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
});
