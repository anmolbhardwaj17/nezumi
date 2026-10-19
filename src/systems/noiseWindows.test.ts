import { describe, expect, it } from 'vitest';
import { hear, maskingAt, type MaskingZone } from '../actors/ai/hearing';
import { NoiseWindows, ScheduleClock, TRAIN_OVERHEAD, bandPass, roarZone, rumbleEnvelope, scheduleAt, shakeFalls, trainZone } from './noiseWindows';

describe('noise window schedule (P3-008)', () => {
  it('over 10 minutes every interval stays within 45 +- 5 s, each window is 6 s and the warning starts 2 s ahead', () => {
    const c = new ScheduleClock(TRAIN_OVERHEAD);
    const ws = c.windowsIn(0, 600);
    expect(ws.length).toBeGreaterThanOrEqual(12);
    expect(ws.length).toBeLessThanOrEqual(15);
    for (let i = 1; i < ws.length; i++) {
      const gap = ws[i]!.start - ws[i - 1]!.start;
      expect(gap).toBeGreaterThanOrEqual(40);
      expect(gap).toBeLessThanOrEqual(50);
    }
    const gaps = ws.slice(1).map((w, i) => w.start - ws[i]!.start);
    // Jittered, not a fixed beat.
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(2);
    for (const w of ws) {
      expect(w.start - w.warning).toBeCloseTo(2, 9);
      expect(w.end - w.start).toBeCloseTo(6, 9);
    }
  });

  it('phases follow the times: quiet, warning 2 s ahead, window, quiet', () => {
    const w = new ScheduleClock(TRAIN_OVERHEAD).windowOf(3);
    expect(scheduleAt(TRAIN_OVERHEAD, w.warning - 0.01).phase).toBe('quiet');
    expect(scheduleAt(TRAIN_OVERHEAD, w.warning + 0.01).phase).toBe('warning');
    expect(scheduleAt(TRAIN_OVERHEAD, w.start - 0.01).phase).toBe('warning');
    expect(scheduleAt(TRAIN_OVERHEAD, w.start + 0.01).phase).toBe('window');
    expect(scheduleAt(TRAIN_OVERHEAD, w.end - 0.01).phase).toBe('window');
    expect(scheduleAt(TRAIN_OVERHEAD, w.end + 0.01).phase).toBe('quiet');
    expect(scheduleAt(TRAIN_OVERHEAD, w.start + 1).current.index).toBe(3);
    expect(scheduleAt(TRAIN_OVERHEAD, w.start + 1).next.index).toBe(4);
  });

  it('is deterministic for a seed, and another seed draws other times', () => {
    const a = new ScheduleClock(TRAIN_OVERHEAD).windowsIn(0, 600).map((w) => w.start);
    const b = new ScheduleClock({ ...TRAIN_OVERHEAD }).windowsIn(0, 600).map((w) => w.start);
    const c = new ScheduleClock({ ...TRAIN_OVERHEAD, seed: 'other_line' }).windowsIn(0, 600).map((w) => w.start);
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
    // A clock asked out of order gives the same answers.
    const d = new ScheduleClock(TRAIN_OVERHEAD);
    expect(d.at(500).current.start).toBe(new ScheduleClock(TRAIN_OVERHEAD).at(500).current.start);
    expect(d.at(10).phase).toBe(new ScheduleClock(TRAIN_OVERHEAD).at(10).phase);
  });

  it('maskingAt with a scheduled zone masks only inside a window; a constant zone always', () => {
    const train = trainZone({ center: [0, 0, 0], radius: 5 });
    const w = new ScheduleClock(train.schedule!).windowOf(2);
    const roar: MaskingZone = roarZone({ center: [20, 0, 0], radius: 4 });
    const zones = [train, roar];
    expect(maskingAt(zones, [1, 0, 1], w.start + 3)).toBeCloseTo(0.2, 9);
    expect(maskingAt(zones, [1, 0, 1], w.warning + 0.5)).toBe(1);
    expect(maskingAt(zones, [1, 0, 1], w.end + 1)).toBe(1);
    // Without a time a scheduled zone never masks (callers pass the resolved zones).
    expect(maskingAt(zones, [1, 0, 1])).toBe(1);
    // Outside the zone nothing masks, even in a window.
    expect(maskingAt(zones, [9, 0, 0], w.start + 3)).toBe(1);
    // The roar is constant.
    expect(maskingAt(zones, [21, 0, 0])).toBeCloseTo(0.35, 9);
    expect(maskingAt(zones, [21, 0, 0], w.warning)).toBeCloseTo(0.35, 9);
  });

  it('a sprint 1.5 m from a guard is unheard in a window and heard outside it', () => {
    const nw = new NoiseWindows([trainZone({ center: [0, 0, 0], radius: 5 })]);
    const w = new ScheduleClock(nw.zones[0]!.schedule!).windowOf(1);
    const sprint = { kind: 'step' as const, pos: [1.5, 0, 0] as [number, number, number], radius: 2.2, lure: false };
    const guard = { archetype: 'night_cook' as const, pos: [0, 0, 0] as [number, number, number] };
    nw.setClock(w.start + 2);
    expect(hear(sprint, guard, nw.zonesNow()).heard).toBe(false);
    nw.setClock(w.end + 5);
    expect(hear(sprint, guard, nw.zonesNow()).heard).toBe(true);
  });

  it('the runtime reports each phase change once, in order', () => {
    const nw = new NoiseWindows([trainZone({ center: [0, 0, 0], radius: 5 }), roarZone({ center: [9, 0, 0], radius: 3 })]);
    const seen: string[] = [];
    for (let i = 0; i < 120 * 60; i++) for (const c of nw.step(1 / 60)) seen.push(`${c.from}>${c.to}`);
    expect(seen.slice(0, 3)).toEqual(['quiet>warning', 'warning>window', 'window>quiet']);
    expect(seen.length % 3).toBe(0);
    expect(seen.length / 3).toBeGreaterThanOrEqual(2);
    // The roar is always in the resolved list; the train only in a window.
    expect(nw.zonesNow().map((z) => z.id)).toContain('pachinko_roar');
    const probe = nw.probe();
    expect(probe.zones[0]!.next!.start).toBeGreaterThan(probe.clock);
    expect(probe.zones[1]!.factorNow).toBeCloseTo(0.35, 9);
  });

  it('the rumble builds through the warning, is full in the window and fades after; the band spans warning and window', () => {
    const s = TRAIN_OVERHEAD;
    const w = new ScheduleClock(s).windowOf(1);
    expect(rumbleEnvelope(s, w.warning - 1)).toBe(0);
    const a = rumbleEnvelope(s, w.warning + 0.5);
    const b = rumbleEnvelope(s, w.warning + 1.5);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(rumbleEnvelope(s, w.start + 1)).toBe(1);
    expect(rumbleEnvelope(s, w.end + 0.5)).toBeGreaterThan(0);
    expect(rumbleEnvelope(s, w.end + 2)).toBe(0);
    expect(bandPass(s, w.warning - 0.1)).toBeNull();
    expect(bandPass(s, w.warning + 1)).toEqual({ elapsed: expect.closeTo(1, 6), dur: 8 });
    expect(bandPass(s, w.end + 0.1)).toBeNull();
  });

  it('a shake drops only props within 1 m of a pillar, seeded per window, pushed away from the pillar', () => {
    const shake = { pillars: [[0, 0, 0] as [number, number, number]], chance: 1 };
    const props = [
      { id: 'near', pos: [0.6, 0.5, 0] as [number, number, number] },
      { id: 'far', pos: [1.6, 0.5, 0] as [number, number, number] },
    ];
    const f = shakeFalls(shake, props, 0, 'lab');
    expect(f.map((x) => x.id)).toEqual(['near']);
    expect(f[0]!.dir[0]).toBeCloseTo(1, 6);
    const half = { ...shake, chance: 0.5 };
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, pos: [0.5, 0, 0] as [number, number, number] }));
    const n = shakeFalls(half, many, 3, 'lab').length;
    expect(n).toBeGreaterThan(8);
    expect(n).toBeLessThan(32);
    expect(shakeFalls(half, many, 3, 'lab')).toEqual(shakeFalls(half, many, 3, 'lab'));
  });
});
