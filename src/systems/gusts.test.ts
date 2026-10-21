import { describe, expect, it } from 'vitest';
import { GUST, gustAt, gustLevelAt, gustMaskingZone, gustMaskId, gustSchedule, gustSeek, gustStateAt, Gusts, lineGust, type GustZone } from './gusts';
import { clockFor, NoiseWindows } from './noiseWindows';
import { maskingAt } from '../actors/ai/hearing';
import { newBalance, stepBalance, type BalanceState } from '../actors/player/balance';
import type { BalanceLine } from './balance';

/** P4-005 wind gusts (GAME.md "Chapter 3 systems": Wind gusts): the schedule, the push, the lean and the masking. */
const zone = (o: Partial<GustZone> = {}): GustZone => ({ id: 'roof_gap', min: [0, 0, 0], max: [4, 2, 2], dir: [0, 1], ...o });

describe('gust schedule', () => {
  it('is deterministic from its seed: 6 to 9 s between gusts, a 1.0 s warning, 2.0 s of push', () => {
    const a = clockFor(gustSchedule(zone({ seed: 'roof_a' })));
    const b = clockFor(gustSchedule(zone({ id: 'other', seed: 'roof_a' })));
    const c = clockFor(gustSchedule(zone({ seed: 'roof_c' })));
    const starts = (k: ReturnType<typeof clockFor>): number[] => Array.from({ length: 40 }, (_, i) => k.startOf(i));
    expect(starts(a)).toEqual(starts(b));
    expect(starts(a)).not.toEqual(starts(c));
    const sa = starts(a);
    const gaps = sa.slice(1).map((t, i) => t - (sa[i] as number));
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(6 - 1e-9);
      expect(g).toBeLessThanOrEqual(9 + 1e-9);
    }
    // The jitter is used: the gaps spread over most of the range.
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(1.5);
    for (let k = 0; k < 10; k++) {
      const w = a.windowOf(k);
      expect(w.start - w.warning).toBeCloseTo(GUST.warning, 9);
      expect(w.end - w.start).toBeCloseTo(GUST.window, 9);
    }
    expect(GUST.warning).toBe(1.0);
    expect(GUST.window).toBe(2.0);
  });

  it('phases: quiet, then the warning 1.0 s before the push, then 2.0 s of push, then quiet', () => {
    const z = zone();
    const s0 = gustSeek(z, 0, 'gust');
    expect(gustSeek(z, 0, 'warning')).toBeCloseTo(s0 - 1.0, 9);
    expect(gustStateAt(z, s0 - 1.05).phase).toBe('quiet');
    expect(gustStateAt(z, s0 - 0.95).phase).toBe('warning');
    expect(gustStateAt(z, s0 - 0.5).warn).toBeCloseTo(0.5, 6);
    expect(gustStateAt(z, s0 + 0.01).phase).toBe('gust');
    expect(gustStateAt(z, s0 + 1.0).level).toBe(1);
    expect(gustStateAt(z, s0 + 1.99).phase).toBe('gust');
    expect(gustStateAt(z, s0 + 2.01).phase).toBe('quiet');
  });
});

describe('gust push', () => {
  it('is 0.6 m/s along the zone direction in the push, nothing in the warning, nothing outside the box', () => {
    const z = zone({ dir: [3, 4] });
    const s0 = gustSeek(z, 0, 'gust');
    const mid = gustAt([z], [2, 1, 1], s0 + 1);
    expect(mid?.phase).toBe('gust');
    expect(Math.hypot(...(mid?.push ?? [0, 0]))).toBeCloseTo(0.6, 9);
    expect(mid?.push[0]).toBeCloseTo(0.36, 9);
    expect(mid?.push[1]).toBeCloseTo(0.48, 9);
    expect(gustAt([z], [2, 1, 1], s0 - 0.5)?.push).toEqual([0, 0]);
    expect(gustAt([z], [2, 1, 1], s0 - 0.5)?.phase).toBe('warning');
    expect(gustAt([z], [5, 1, 1], s0 + 1)).toBeNull();
    expect(gustAt([z], [2, -0.1, 1], s0 + 1)).toBeNull();
    // Eased in and out over GUST.ramp at the push's ends.
    expect(gustAt([z], [2, 1, 1], s0 + GUST.ramp / 2)?.level).toBeCloseTo(0.5, 6);
    expect(gustAt([z], [2, 1, 1], s0 + 2 - GUST.ramp / 2)?.level).toBeCloseTo(0.5, 6);
  });

  it('the views: the cloth snaps through the warning and leans in the push, fading out 6 m from the box', () => {
    const z = zone();
    const s0 = gustSeek(z, 0, 'gust');
    expect(gustLevelAt([z], [2, 1, 1], s0 - 2).snap).toBe(0);
    expect(gustLevelAt([z], [2, 1, 1], s0 - 0.95).snap).toBeGreaterThan(0.5);
    expect(gustLevelAt([z], [2, 1, 1], s0 + 1).gust).toBe(1);
    expect(gustLevelAt([z], [2, 1, 5], s0 + 1).gust).toBeCloseTo(0.5, 6);
    expect(gustLevelAt([z], [2, 1, 9], s0 + 1).gust).toBe(0);
  });

  it('Gusts reports each phase change once', () => {
    const z = zone();
    const g = new Gusts([z]);
    const s0 = gustSeek(z, 0, 'gust');
    const seen: string[] = [];
    for (let t = 0; t < s0 + 3; t += 1 / 60) for (const c of g.changes(t)) seen.push(`${c.from}>${c.to}`);
    expect(seen).toEqual(['quiet>warning', 'warning>gust', 'gust>quiet']);
  });
});

describe('gust masking', () => {
  it('masks noise to 0.5 for the push only (a scheduled masking zone on the region clock)', () => {
    const z = zone();
    const m = gustMaskingZone(z);
    expect(m.id).toBe(gustMaskId(z));
    expect(m.factor).toBe(0.5);
    const nw = new NoiseWindows([m]);
    expect(nw.scheduled).toBe(true);
    const s0 = gustSeek(z, 0, 'gust');
    const at: [number, number, number] = [2, 1, 1];
    nw.setClock(s0 - 0.5);
    expect(maskingAt(nw.zonesNow(), at)).toBe(1);
    nw.setClock(s0 + 0.05);
    expect(maskingAt(nw.zonesNow(), at)).toBe(0.5);
    nw.setClock(s0 + 1.95);
    expect(maskingAt(nw.zonesNow(), at)).toBe(0.5);
    nw.setClock(s0 + 2.05);
    expect(maskingAt(nw.zonesNow(), at)).toBe(1);
    // Every corner of the box is inside the masking sphere.
    nw.setClock(s0 + 1);
    for (const x of [0, 4]) for (const y of [0, 2]) for (const zz of [0, 2]) expect(maskingAt(nw.zonesNow(), [x, y, zz])).toBe(0.5);
  });
});

describe('gust on a balance line', () => {
  it('lean and tip numbers: 0.32 rad downwind uncountered, a gallop tips at 3.5/s, a walk at 0.68/s, sneak and still drain', () => {
    const base = { sprint: 1.4, walk: 0.8 };
    const walk = lineGust({ ...base, left: 0.6, stickLeft: 0, speed: 0.8, style: 'walk' });
    expect(walk.lean).toBeCloseTo(0.32, 9);
    expect(walk.tip).toBeCloseTo(0.68, 9);
    const gallop = lineGust({ ...base, left: -0.6, stickLeft: 0.7, speed: 1.4, style: 'sprint' });
    expect(gallop.gallop).toBe(true);
    expect(gallop.tip).toBeCloseTo(3.5, 9);
    expect(gallop.lean).toBeLessThan(0);
    const countered = lineGust({ ...base, left: 0.6, stickLeft: -0.5, speed: 0.8, style: 'walk' });
    expect(countered.counter).toBe(1);
    expect(countered.tip).toBe(-GUST.tipDrain);
    expect(countered.lean).toBeCloseTo(0.32 * 0.25, 9);
    expect(lineGust({ ...base, left: 0.6, stickLeft: 0, speed: 0.35, style: 'sneak' }).tip).toBe(-GUST.tipDrain);
    expect(lineGust({ ...base, left: 0.6, stickLeft: 0, speed: 0, style: 'walk' }).tip).toBe(-GUST.tipDrain);
    expect(lineGust({ ...base, left: 0, stickLeft: 0, speed: 1.4, style: 'sprint' })).toEqual({ lean: 0, tip: -GUST.tipDrain, counter: 0, gallop: false });
  });

  // A 6 m wire along +x; the gust blows north (+z). The rat faces +x, so north is its right (+x is the left of a rat
  // facing +z): a downwind lean and a throw are to the right (negative).
  const line: BalanceLine = { id: 'w', points: [[0, 0.5, 0], [6, 0.5, 0]], radius: 0.002, surface: 'metal' };
  const fresh = (): BalanceState => newBalance({ line, s: 0.5, side: 0, dy: 0 }, [0.5, 0.504, 0], Math.PI / 2);
  /** Steps the rat along the line for `sec` s in a full gust; the step it was thrown off (s), or null. */
  const ride = (style: 'sneak' | 'walk' | 'sprint', o: { sec?: number; stick?: [number, number] | null; v0?: number } = {}): { thrown: number | null; off: number; lean: number; st: BalanceState } => {
    const st = fresh();
    st.v = o.v0 ?? 0;
    const dir = o.stick === undefined ? ([1, 0] as [number, number]) : o.stick;
    let lean = 0;
    for (let i = 0; i < Math.round((o.sec ?? 2) * 60); i++) {
      const r = stepBalance(st, { dir, mag: dir ? 1 : 0, style, speedMul: 1, gust: [0, 0.6] }, 1 / 60);
      lean = Math.min(lean, st.lean);
      if (r.off !== 0) return { thrown: (i + 1) / 60, off: r.off, lean, st };
    }
    return { thrown: null, off: 0, lean, st };
  };

  it('a galloping rat is thrown off downwind, a sneaking or still rat holds the whole gust', () => {
    const g = ride('sprint', { v0: 1.4 });
    expect(g.thrown).not.toBeNull();
    expect(g.thrown as number).toBeLessThan(0.4);
    expect(g.off).toBe(-1); // north: the line's right, downwind
    const sneak = ride('sneak');
    expect(sneak.thrown).toBeNull();
    // The lean still shows (downwind, to the rat's right).
    expect(sneak.lean).toBeLessThan(-0.25);
    expect(ride('walk', { stick: null }).thrown).toBeNull();
  });

  it('a walk must lean into the wind: uncountered it is thrown off after about 1.5 s, countered it holds', () => {
    const plain = ride('walk');
    expect(plain.thrown).not.toBeNull();
    expect(plain.thrown as number).toBeGreaterThan(1.3);
    expect(plain.thrown as number).toBeLessThan(1.7);
    // The stick 35 degrees off the line toward the south (into the wind): still a walk along it, a full counter.
    const a = (35 * Math.PI) / 180;
    const countered = ride('walk', { stick: [Math.cos(a), -Math.sin(a)] });
    expect(countered.thrown).toBeNull();
    expect(countered.st.s).toBeGreaterThan(1.5);
  });
});
