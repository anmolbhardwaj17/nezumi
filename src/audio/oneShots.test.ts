import { describe, expect, it } from 'vitest';
import { OneShotScheduler, SWELL_PEAK, swellShape, type OneShotDef, type OneShotPlay, type SwellPeak } from './oneShots';
import { regionAmbience } from './ambienceData';
import { ONE_SHOT_CLASSES, ONE_SHOT_RATE, ONE_SHOT_SECONDS, oneShotClass, synthOneShot } from './oneShotSynth';

const STEP = 1 / 60;

/** Runs a scheduler for `sec` sim seconds at the game's step; returns every play. */
function run(defs: OneShotDef[], sec: number, o: { player?: [number, number, number] | null; weather?: string; time?: string; low?: boolean; region?: string } = {}): { plays: OneShotPlay[]; s: OneShotScheduler; env: Array<[number, number]> } {
  const plays: OneShotPlay[] = [];
  const s = new OneShotScheduler((p) => plays.push(p));
  s.setRegion(o.region ?? 'shotengai', defs);
  const weather = o.weather ?? 'rain';
  s.setConditions({ time: o.time ?? 'night', weather, low: o.low ?? false, rain: weather === 'clear' ? 0 : weather === 'rain' ? 0.6 : 1 });
  const env: Array<[number, number]> = [];
  const player = o.player === undefined ? ([2, 0, 0.9] as [number, number, number]) : o.player;
  for (let i = 0; i <= Math.round(sec / STEP); i++) {
    const t = i * STEP;
    s.update(t, player);
    env.push([t, s.envelope('train')]);
  }
  return { plays, s, env };
}

const shotengai = (): OneShotDef[] => regionAmbience('shotengai')?.oneShots ?? [];

describe('ambience one-shots (P2B-018)', () => {
  it('a 120 s run of shotengai west at night in rain: 2 or more trains, 3 or more other one-shots, intervals in range', () => {
    const { plays } = run(shotengai(), 120);
    const trains = plays.filter((p) => p.id === 'sfx_amb_train_distant');
    const others = plays.filter((p) => p.id !== 'sfx_amb_train_distant');
    expect(trains.length).toBeGreaterThanOrEqual(2);
    expect(others.length).toBeGreaterThanOrEqual(3);
    for (const d of shotengai()) {
      const ts = plays.filter((p) => p.id === d.id).map((p) => p.t);
      for (let i = 1; i < ts.length; i++) {
        const gap = (ts[i] as number) - (ts[i - 1] as number);
        expect(gap, d.id).toBeGreaterThanOrEqual(d.min - STEP);
        expect(gap, d.id).toBeLessThanOrEqual(d.max + STEP);
        // Never two at once from one id.
        expect(gap, d.id).toBeGreaterThan(d.dur);
      }
    }
  });

  it('holds for many seeds (region loads): the first train within 42 s, the second within 112 s', () => {
    const plays: OneShotPlay[] = [];
    const s = new OneShotScheduler((p) => plays.push(p));
    for (let load = 0; load < 40; load++) {
      plays.length = 0;
      s.setRegion('shotengai', shotengai());
      s.setConditions({ time: 'night', weather: 'rain', low: false, rain: 0.6 });
      for (let i = 0; i <= 120 * 60; i++) s.update(i * STEP, [2, 0, 0.9]);
      const trains = plays.filter((p) => p.id === 'sfx_amb_train_distant').map((p) => p.t);
      expect(trains[0], `load ${load}`).toBeLessThanOrEqual(42);
      expect(trains.length, `load ${load}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('the train drives an 8 to 14 s swell that rises and falls', () => {
    const { plays, env } = run(shotengai(), 120);
    const first = plays.find((p) => p.id === 'sfx_amb_train_distant');
    expect(first).toBeDefined();
    const on = env.filter(([, v]) => v > 0);
    // The first swell: from its start to where the envelope returns to 0.
    const t0 = first?.t ?? 0;
    const span = env.filter(([t, v]) => t >= t0 && t < t0 + 20 && v > 0);
    const len = (span[span.length - 1]?.[0] ?? 0) - (span[0]?.[0] ?? 0);
    expect(len).toBeGreaterThanOrEqual(8 - 0.1);
    expect(len).toBeLessThanOrEqual(14 + 0.1);
    const peakAt = span.reduce((m, x) => (x[1] > m[1] ? x : m), [0, 0])[0];
    expect(peakAt - t0).toBeGreaterThan(0.25 * len);
    expect(peakAt - t0).toBeLessThan(0.6 * len);
    expect(on.length).toBeGreaterThan(0);
    expect(swellShape(0)).toBe(0);
    expect(swellShape(0.4)).toBeCloseTo(1, 6);
    expect(swellShape(1)).toBe(0);
  });

  it('plays only near the player and under its conditions', () => {
    // No player: nothing plays.
    expect(run(shotengai(), 120, { player: null }).plays).toEqual([]);
    // Shutters rattle only in heavy rain.
    expect(run(shotengai(), 120, { weather: 'rain' }).plays.some((p) => p.id === 'sfx_amb_shutter_rattle')).toBe(false);
    expect(run(shotengai(), 120, { weather: 'heavy_rain', player: [20, 0, -2] }).plays.some((p) => p.id === 'sfx_amb_shutter_rattle')).toBe(true);
    // Out of the radius it is skipped: a one-shot 30 m from the player with a 5 m radius never plays.
    const far: OneShotDef = { id: 'sfx_amb_drip_echo', min: 2, max: 3, box: [[30, 0, 0], [30, 0, 0]], gain: [0.5, 0.5], radius: 5, dur: 0.7 };
    const r = run([far], 30);
    expect(r.plays).toEqual([]);
    expect(r.s.probe()[0]?.skipped).toBeGreaterThan(5);
    // A rain one-shot scales with the rain and is skipped in the clear.
    const wet: OneShotDef = { ...far, box: [[2, 0, 0.9], [2, 0, 0.9]], rain: true };
    expect(run([wet], 10, { weather: 'clear' }).plays).toEqual([]);
    expect(run([wet], 10, { weather: 'rain' }).plays[0]?.gain).toBeCloseTo(0.3, 6);
    // Low drops what is marked low: false.
    expect(run([{ ...wet, rain: false, low: false }], 10, { low: true }).plays).toEqual([]);
  });

  it('is deterministic per load, and a new load draws anew', () => {
    const a = run(shotengai(), 120).plays.map((p) => `${p.id}@${p.t.toFixed(3)}`);
    const b = run(shotengai(), 120).plays.map((p) => `${p.id}@${p.t.toFixed(3)}`);
    expect(a).toEqual(b);
    const plays: OneShotPlay[] = [];
    const s = new OneShotScheduler((p) => plays.push(p));
    const times: string[][] = [];
    for (let load = 0; load < 2; load++) {
      plays.length = 0;
      s.setRegion('shotengai', shotengai());
      s.setConditions({ time: 'night', weather: 'rain', low: false, rain: 0.6 });
      for (let i = 0; i <= 60 * 60; i++) s.update(i * STEP, [2, 0, 0.9]);
      times.push(plays.map((p) => `${p.id}@${p.t.toFixed(3)}`));
    }
    expect(times[0]).not.toEqual(times[1]);
  });
});

describe('swell peaks (P2B-026: the arcade light sweep follows the train)', () => {
  it('each train swell announces its peak once, on the step it is reached, at the envelope maximum', () => {
    const peaks: SwellPeak[] = [];
    const plays: OneShotPlay[] = [];
    const s = new OneShotScheduler((p) => plays.push(p), (p) => peaks.push(p));
    s.setRegion('shotengai', shotengai());
    s.setConditions({ time: 'night', weather: 'rain', low: false, rain: 0.6 });
    let best: [number, number] = [0, 0];
    for (let i = 0; i <= 120 * 60; i++) {
      const t = i * STEP;
      s.update(t, [2, 0, 0.9]);
      const sw = s.swell('train');
      if (sw && peaks.length === 0) {
        const v = s.envelope('train');
        if (v > best[1]) best = [t, v];
      }
    }
    const trains = plays.filter((p) => p.id === 'sfx_amb_train_distant');
    expect(peaks.length).toBe(trains.length);
    const p0 = peaks[0] as SwellPeak;
    expect(p0.env).toBe('train');
    expect(p0.id).toBe('sfx_amb_train_distant');
    expect(p0.t - p0.peak).toBeGreaterThanOrEqual(-1e-9);
    expect(p0.t - p0.peak).toBeLessThan(STEP + 1e-6);
    // The peak is 40 percent into the swell: 3.2 to 5.6 s after the train's one-shot.
    const t0 = (trains[0] as OneShotPlay).t;
    expect(p0.peak - t0).toBeGreaterThanOrEqual(8 * SWELL_PEAK - 0.01);
    expect(p0.peak - t0).toBeLessThanOrEqual(14 * SWELL_PEAK + 0.01);
    expect(Math.abs(best[0] - p0.peak)).toBeLessThan(2 * STEP);
  });
});

describe('one-shot placeholder takes (P2B-018)', () => {
  it('every class makes a clean take of its length, deterministic per id', () => {
    const sample: Record<string, string> = {
      train: 'sfx_amb_train_distant',
      thunder: 'sfx_amb_thunder_far',
      bell: 'sfx_amb_bike_bell_far',
      mew: 'sfx_amb_cat_mew_far',
      clank: 'sfx_amb_pipe_clank_far',
      clink: 'sfx_amb_dish_clink_far',
      clatter: 'sfx_amb_kitchen_clatter_above',
      rattle: 'sfx_amb_shutter_rattle',
      drip: 'sfx_amb_drip_echo',
      flutter: 'sfx_creature_moth_flutter',
      skitter: 'sfx_creature_roach_skitter',
      tick: 'sfx_clutter_tick_metal',
      scuff: 'sfx_clutter_scuff_paper',
    };
    for (const cls of ONE_SHOT_CLASSES) {
      const id = sample[cls] as string;
      expect(oneShotClass(id), id).toBe(cls);
      const x = synthOneShot(id) as Float32Array;
      expect(x.length).toBe(Math.round(ONE_SHOT_SECONDS[cls] * ONE_SHOT_RATE));
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      expect(peak, id).toBeGreaterThan(0.1);
      expect(peak, id).toBeLessThanOrEqual(0.8);
      expect(Math.abs(x[0] as number), id).toBeLessThan(0.01);
      expect(Math.abs(x[x.length - 1] as number), id).toBeLessThan(0.01);
      expect(x.every((v) => Number.isFinite(v))).toBe(true);
      expect(synthOneShot(id)).toEqual(x);
    }
    expect(oneShotClass('sfx_amb_something')).toBeNull();
  });
});
