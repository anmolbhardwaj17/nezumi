import { describe, expect, it } from 'vitest';
import { GLANCE, GlanceClock, countingSenses, glanceAt, glanceSeed } from './glance';
import { ARCHETYPES } from './tuning';

// P3-011: the bagman's counting rhythm is a pure seeded schedule: eyes on the cash for 7 to 9.5 s, a glance up for 2 to 3 s (P5-074).
describe('glance schedule (P3-011)', () => {
  it('is deterministic: the same seed gives the same windows, another seed others', () => {
    const a = new GlanceClock(glanceSeed('bagman')).windowsUntil(120);
    const b = new GlanceClock(glanceSeed('bagman')).windowsUntil(120);
    const c = new GlanceClock(glanceSeed('bagman_2')).windowsUntil(120);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(10);
    expect(a.map((w) => w.start)).not.toEqual(c.map((w) => w.start).slice(0, a.length));
    expect(glanceSeed('bagman')).toBe(glanceSeed('bagman'));
  });

  it('counts first, then alternates: every gap and every glance within its range, in order', () => {
    const ws = new GlanceClock(glanceSeed('bagman')).windowsUntil(300);
    let end = 0;
    for (const w of ws) {
      const gap = w.start - end;
      expect(gap).toBeGreaterThanOrEqual(GLANCE.count[0] - 1e-9);
      expect(gap).toBeLessThanOrEqual(GLANCE.count[1] + 1e-9);
      expect(w.end - w.start).toBeGreaterThanOrEqual(GLANCE.up[0] - 1e-9);
      expect(w.end - w.start).toBeLessThanOrEqual(GLANCE.up[1] + 1e-9);
      end = w.end;
    }
    // He spends most of his time counting (the rat's chance), and looks up every few seconds (the risk).
    const up = ws.reduce((s, w) => s + (w.end - w.start), 0);
    expect(up / end).toBeGreaterThan(0.15);
    expect(up / end).toBeLessThan(0.35);
    expect(glanceAt(0, glanceSeed('bagman')).up).toBe(false);
  });

  it('a clock read forward, backward or fresh agrees at every time', () => {
    const seed = glanceSeed('bagman');
    const clock = new GlanceClock(seed);
    const ts: number[] = [];
    for (let t = 0; t < 60; t += 0.37) ts.push(t);
    const forward = ts.map((t) => clock.at(t));
    const backward = [...ts].reverse().map((t) => clock.at(t)).reverse();
    const fresh = ts.map((t) => glanceAt(t, seed));
    expect(backward).toEqual(forward);
    expect(fresh).toEqual(forward);
  });

  it('the head lift eases in and out over GLANCE.ease and is 1 in the middle of a glance', () => {
    const clock = new GlanceClock(glanceSeed('bagman'));
    const w = clock.window(0);
    expect(clock.at(w.start - 0.01).lift).toBe(0);
    expect(clock.at(w.start + GLANCE.ease / 2).lift).toBeGreaterThan(0.3);
    expect(clock.at(w.start + GLANCE.ease / 2).lift).toBeLessThan(0.7);
    expect(clock.at((w.start + w.end) / 2).lift).toBeCloseTo(1, 6);
    expect(clock.at(w.end - 0.001).lift).toBeLessThan(0.05);
    expect(clock.at(w.end + 0.01).up).toBe(false);
  });

  it('counting senses are a narrow short cone with a slow fill; the table row keeps peripheral wider than central', () => {
    const base = ARCHETYPES.bagman;
    const c = countingSenses(base);
    expect(c.visionHalfAngleDeg).toBeLessThan(base.visionHalfAngleDeg * 0.5);
    expect(c.visionRange).toBeLessThan(base.visionRange * 0.5);
    expect(c.fillRate).toBeLessThan(base.fillRate * 0.5);
    expect(c.peripheralHalfAngleDeg).toBeGreaterThan(c.visionHalfAngleDeg);
    expect(c.eyeHeight).toBe(base.eyeHeight);
  });
});
