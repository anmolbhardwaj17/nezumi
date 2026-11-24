import { describe, expect, it } from 'vitest';
import { isChunkLoadError, LoadWatchdog, MAX_TICK_MS, STALL_MS, stageLabel } from './watchdog';

const INFO = { region: 'shotengai', title: 'Golden Dragon' };
/** Ticks every 500 ms from `t0` to `t1` (inclusive), returning every trouble reported. */
function run(w: LoadWatchdog, t0: number, t1: number, o: { hidden?: boolean; paused?: boolean } = {}): ReturnType<LoadWatchdog['tick']>[] {
  const out = [];
  for (let t = t0; t <= t1; t += 500) {
    const r = w.tick(t, o);
    if (r) out.push(r);
  }
  return out;
}

describe('P4-070 load watchdog', () => {
  it('reports a stage stuck for 20 s once, naming the stage and the load', () => {
    const w = new LoadWatchdog();
    w.begin(INFO, 'cover', 0);
    w.stage('region', 1000);
    expect(run(w, 1500, 1000 + STALL_MS - 500)).toEqual([]);
    const r = run(w, 1000 + STALL_MS, 60_000);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'stall', stage: 'region', region: 'shotengai', title: 'Golden Dragon' });
    expect(r[0]!.stageMs).toBeGreaterThanOrEqual(STALL_MS);
  });

  it('a load that keeps reaching stages never stalls; each stage gets its own 20 s', () => {
    const w = new LoadWatchdog();
    w.begin(INFO, 'cover', 0);
    expect(run(w, 500, 15_000)).toEqual([]);
    w.stage('region', 15_000);
    expect(run(w, 15_500, 30_000)).toEqual([]);
    w.stage('world', 30_000);
    expect(run(w, 30_500, 45_000)).toEqual([]);
    w.end();
    expect(run(w, 45_500, 90_000)).toEqual([]);
  });

  it('time in a hidden tab, a sleep gap or a paused screen does not count', () => {
    const w = new LoadWatchdog();
    w.begin(INFO, 'region', 0);
    expect(run(w, 500, 60_000, { hidden: true })).toEqual([]);
    expect(run(w, 60_500, 120_000, { paused: true })).toEqual([]);
    // One tick after a long gap (the laptop slept): the gap is not visible time.
    expect(w.tick(120_000 + MAX_TICK_MS + 10_000)).toBeNull();
    expect(w.describe()?.['stageMs']).toBeLessThan(1000);
  });

  it('an error names the stage it stopped at and tells a missing build chunk apart', () => {
    const w = new LoadWatchdog();
    w.begin(INFO, 'cover', 0);
    w.stage('region', 100);
    const e = w.error(new TypeError('Failed to fetch dynamically imported module: http://x/assets/shotengai-DOlwkuIL.js'), INFO);
    expect(e).toMatchObject({ kind: 'error', stage: 'region', region: 'shotengai', chunk: true });
    expect(new LoadWatchdog().error(new Error('unknown region: nowhere'), INFO)).toMatchObject({ stage: 'start', chunk: false, error: 'unknown region: nowhere' });
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError('x is undefined')).toBe(false);
  });

  it('labels stages in plain words', () => {
    expect(stageLabel('region')).toBe('loading the place');
    expect(stageLabel('build')).toBe('building the place');
    expect(stageLabel('compile')).toBe('preparing the scene');
    expect(stageLabel('world')).toBe('setting up the world');
    expect(stageLabel('portraits_x')).toBe('portraits x');
  });
});
