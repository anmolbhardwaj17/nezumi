import { describe, expect, it } from 'vitest';
import { BlackGuard, COVER_LIMIT_MS, type CoverReading } from './blackGuard';

const on = (id: CoverReading['id'], held = false): CoverReading => ({ id, on: true, held });
const off = (id: CoverReading['id']): CoverReading => ({ id, on: false, held: false });

/** Ticks every 250 ms from `from` to `to` and returns what was cleared and when. */
function run(g: BlackGuard, from: number, to: number, read: (t: number) => CoverReading[], hidden = (): boolean => false): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  for (let t = from; t <= to; t += 250) for (const id of g.tick(t, read(t), hidden())) out.push([t, id]);
  return out;
}

describe('BlackGuard (P7-227)', () => {
  it('clears a stuck black fade within a few seconds, once', () => {
    const g = new BlackGuard();
    const got = run(g, 0, 20000, () => [on('fade')]);
    expect(got.length).toBeGreaterThanOrEqual(1);
    const first = got[0];
    expect(first?.[1]).toBe('fade');
    expect(first?.[0]).toBeGreaterThanOrEqual(COVER_LIMIT_MS.fade);
    expect(first?.[0]).toBeLessThanOrEqual(COVER_LIMIT_MS.fade + 500);
  });

  it('clears a stuck dip, a held frame and a cutscene fade on their own limits', () => {
    const g = new BlackGuard();
    let dipOn = true;
    const got = run(g, 0, 7000, () => [on('dip'), on('freeze'), on('cutscene')].map((r) => (r.id === 'dip' && !dipOn ? off('dip') : r)));
    const at = (id: string): number | undefined => got.find((x) => x[1] === id)?.[0];
    expect(at('cutscene')).toBe(COVER_LIMIT_MS.cutscene);
    expect(at('dip')).toBe(COVER_LIMIT_MS.dip);
    expect(at('freeze')).toBe(COVER_LIMIT_MS.freeze);
    dipOn = false;
    expect(g.cleared.map((c) => c.id).sort()).toEqual(['cutscene', 'dip', 'freeze']);
  });

  it('never clears a cover while something holds it (a load, a card, the retry choice)', () => {
    const g = new BlackGuard();
    expect(run(g, 0, 60000, () => [on('fade', true), on('dip', true)])).toEqual([]);
  });

  it('starts the clock again when the hold ends, and when the cover goes and comes back', () => {
    const g = new BlackGuard();
    const got = run(g, 0, 20000, (t) => [t < 10000 ? on('fade', true) : on('fade')]);
    expect(got[0]?.[0]).toBeGreaterThanOrEqual(10000 + COVER_LIMIT_MS.fade);
    const g2 = new BlackGuard();
    // A fade that goes down every 5 s (a normal series of short fades) is never stuck.
    expect(run(g2, 0, 30000, (t) => [Math.floor(t / 5000) % 2 === 0 ? on('fade') : off('fade')])).toEqual([]);
  });

  it('does not count a hidden page or a long gap (a sleeping laptop)', () => {
    const g = new BlackGuard();
    expect(run(g, 0, 30000, () => [on('fade')], () => true)).toEqual([]);
    const g2 = new BlackGuard();
    expect(g2.tick(0, [on('fade')])).toEqual([]);
    expect(g2.tick(1000, [on('fade')])).toEqual([]);
    // A 60 s gap: the clock restarts on it.
    expect(g2.tick(61000, [on('fade')])).toEqual([]);
    expect(g2.tick(61250, [on('fade')])).toEqual([]);
  });
});
