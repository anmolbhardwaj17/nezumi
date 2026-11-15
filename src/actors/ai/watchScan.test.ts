import { describe, expect, it } from 'vitest';
import { HumanAnimator } from '../human/animator';
import { HumanModel } from '../human/humanModel';
import { GlanceClock, GLANCE } from './glance';
import { SCAN, WatchScan, scanCues, sweepAt, type ScanEvent } from './watchScan';

/** Drives a WatchScan over a seeded glance schedule, as the guard does (head lift eased the same way). */
function run(seconds: number, seed = 7, dt = 1 / 60): { events: Array<ScanEvent & { t: number }>; yaw: number[]; beat: number[]; clock: GlanceClock } {
  const clock = new GlanceClock(seed);
  const scan = new WatchScan();
  const events: Array<ScanEvent & { t: number }> = [];
  const yaw: number[] = [];
  const beat: number[] = [];
  let lift = 0;
  for (let t = 0; t < seconds; t += dt) {
    const g = clock.at(t);
    lift += ((g.lift) - lift) * (1 - Math.exp(-12 * dt));
    const why = g.up || lift >= 0.5 ? 'glance' : null;
    const left = Math.max(0, (g.up ? g.window.end : g.window.start) - t);
    for (const e of scan.step(dt, { calm: true, why, left, lift, window: g.window.index })) events.push({ ...e, t });
    yaw.push(scan.yaw);
    beat.push(scan.beatW);
  }
  return { events, yaw, beat, clock };
}

describe('watch scan (P7-294)', () => {
  it('a beat before each glance, then the look, then the release, in order', () => {
    const { events, clock } = run(40);
    const wins = clock.windowsUntil(38);
    for (const w of wins) {
      const b = events.find((e) => e.type === 'beat' && e.t >= w.start - SCAN.beat - 0.05 && e.t <= w.start);
      const l = events.find((e) => e.type === 'look' && Math.abs(e.t - w.start) < 0.05);
      const r = events.find((e) => e.type === 'release' && e.t > w.start && e.t < w.end + 0.6);
      expect(b, `beat before ${w.start}`).toBeTruthy();
      expect(l, `look at ${w.start}`).toBeTruthy();
      expect(r, `release after ${w.end}`).toBeTruthy();
      expect(w.start - (b?.t ?? 0)).toBeGreaterThan(SCAN.beat - 0.1);
    }
    // One beat per glance, never more.
    expect(events.filter((e) => e.type === 'beat' && e.t < 38 - SCAN.beat).length).toBe(wins.filter((w) => w.start < 38 - SCAN.beat).length);
  });

  it('the sweep goes both ways inside the look and stays well inside his cone', () => {
    const { yaw } = run(30);
    expect(Math.max(...yaw)).toBeGreaterThan(0.2);
    expect(Math.min(...yaw)).toBeLessThan(-0.2);
    expect(Math.max(...yaw.map(Math.abs))).toBeLessThanOrEqual(SCAN.sweep + 1e-6);
    expect(SCAN.sweep).toBeLessThan((55 * Math.PI) / 180 / 2);
    expect(sweepAt(0, 2.5, 1)).toBeCloseTo(0);
    expect(sweepAt(0.625, 2.5, 1)).toBeCloseTo(1);
    expect(sweepAt(1.875, 2.5, 1)).toBeCloseTo(-1);
  });

  it('a heard noise starts a look with no beat; off calm ends it with no release', () => {
    const scan = new WatchScan();
    for (let i = 0; i < 60; i++) scan.step(1 / 60, { calm: true, why: null, left: 5, lift: 0, window: 0 });
    const e = scan.step(1 / 60, { calm: true, why: 'heard', left: 4, lift: 0.2, window: 0 });
    expect(e).toEqual([{ type: 'look', why: 'heard' }]);
    expect(scan.step(1 / 60, null)).toEqual([]);
    expect(scan.phase).toBe('off');
  });

  it('cues: a cough at the beat, the murmur and the swell at the look, the release', () => {
    expect(scanCues({ type: 'beat' }).map((c) => c.id)).toEqual(['sfx_watcher_cough']);
    expect(scanCues({ type: 'look', why: 'glance' }).map((c) => c.id)).toEqual(['sfx_watcher_hm_murmur', 'sfx_watcher_tension_rise']);
    expect(scanCues({ type: 'release' }).map((c) => c.id)).toEqual(['sfx_watcher_tension_release']);
  });

  it('the sweep is drawn on the pose but the gaze the senses use is unchanged (detection numbers stay the same)', () => {
    const a = new HumanAnimator(new HumanModel('bagman'), 0.4);
    const b = new HumanAnimator(new HumanModel('bagman'), 0.4);
    const base = { state: 'sit' as const, seat: 0.5, counter: 0.72, footZ: 0.36, handZ: 0.42 };
    const gazeSum = (x: HumanAnimator): number => x.pose.pelvisYaw + x.pose.spineYaw + x.pose.chestYaw + x.pose.headYaw - x.scanYaw;
    for (let i = 0; i < 120; i++) {
      const lift = Math.min(1, i / 30);
      const yaw = SCAN.sweep * Math.sin(i / 20);
      a.update(1 / 60, { ...base, count: lift });
      b.update(1 / 60, { ...base, count: lift, scan: { yaw, beat: 0, tall: lift } });
      expect(gazeSum(b)).toBeCloseTo(gazeSum(a), 9);
      if (Math.abs(yaw) > 0.1) expect(Math.abs(b.pose.headYaw - a.pose.headYaw)).toBeGreaterThan(0.04);
    }
    expect(GLANCE.up[0]).toBeGreaterThan(SCAN.beat);
  });
});
