import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { rooftops } from '../../world/regions/rooftops/index';
import { ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import { stormDrains } from '../../world/regions/storm_drains/index';
import { LEDGE, STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import type { BuiltRegion } from '../../world/region';
import type { AutopilotDebug, Step } from '../../debug/autopilot/types';
import type { MissionFacts } from '../runtime/mission';
import { Pilot } from '../../debug/autopilot/runner';
import { wait, waitUntil } from '../../debug/autopilot/steps';
import { driveRoute, type DriveOptions } from './headless';
import { routeC } from './m27Routes';
import { outflowToQuay } from './m38Routes';

/**
 * P5-106: a mission solution plays the same at any start time. The bot's clock (`Pilot.simNow`) counts whole steps from its
 * own start, so the same route on the same frame timings must give the same trace, step for step, whether the mission clock
 * reads 0 or 515.37 s (a bot that starts late in a mission: a slow boot, a checkpoint) when it starts. Headless with the real
 * Pilot and player on the region's colliders. The trace is the feet at every fixed step (full float precision) and the bot's
 * step log; it FAILS at the first step that differs.
 */
vi.setConfig({ testTimeout: 400_000 });
let roofs: BuiltRegion;
let drains: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  roofs = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'dusk', weather: 'clear', era: 'present' });
  drains = await stormDrains.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

const START_TIMES = [0, 515.37] as const;

interface Replay {
  ok: boolean;
  feet: string[];
  steps: string[];
  reason: string | undefined;
}

async function play(route: () => Step[], o: Omit<DriveOptions, 'clock0' | 'probe'>, clock0: number): Promise<Replay> {
  const feet: string[] = [];
  const c = await driveRoute(route(), { ...o, clock0, probe: (p) => void feet.push(p.snapshot().pos.join(',')) });
  // The step log's times are the mission clock's (whole seconds): drop them, keep what the bot did.
  return { ok: c.r.ok, feet, steps: (c.r.steps ?? []).map((s) => s.replace(/^-?\d+ /, '')), reason: c.r.reason };
}

/** The first step where two traces differ (-1: none) and both rows there. */
function firstDiff(a: Replay, b: Replay): { at: number; a: string; b: string } {
  const n = Math.max(a.feet.length, b.feet.length);
  for (let i = 0; i < n; i++) if (a.feet[i] !== b.feet[i]) return { at: i, a: a.feet[i] ?? 'end', b: b.feet[i] ?? 'end' };
  return { at: -1, a: '', b: '' };
}

async function replayAt(name: string, route: () => Step[], o: Omit<DriveOptions, 'clock0' | 'probe'>): Promise<void> {
  const [a, b] = [await play(route, o, START_TIMES[0]), await play(route, o, START_TIMES[1])];
  const d = firstDiff(a, b);
  const why = `${name} seed ${o.seed} x${o.scale}/${o.maxFrameMs} ms: start ${START_TIMES[0]} ok ${a.ok} ${a.reason ?? ''} ${a.feet.length} steps; start ${START_TIMES[1]} ok ${b.ok} ${b.reason ?? ''} ${b.feet.length} steps; first diff at step ${d.at} (${d.a} vs ${d.b})`;
  expect(a.ok, why).toBe(true);
  expect(b.ok, why).toBe(true);
  expect(a.feet.length, why).toBeGreaterThan(100);
  expect(d.at, why).toBe(-1);
  expect(b.steps, why).toEqual(a.steps);
  expect(b.feet.length, why).toBe(a.feet.length);
}

describe('P5-106 a mission solution replays the same at two start times (headless)', () => {
  it("M27 east route C (the board, the canyon lines, the paced double jump onto Mori's sill)", async () => {
    const s = ROOFTOPS_ALL_ANCHORS['antenna'];
    if (!s) throw new Error('no antenna anchor');
    for (const [scale, frame, seed] of [[4, 100, 2701], [2, 60, 2703]] as const) {
      await replayAt('M27 routeC', routeC, { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed, scale, maxFrameMs: frame });
    }
  });

  it('M38 outflow pipe mouth to the south quay (the P5-109 leg)', async () => {
    const start: Vec3Tuple = [0.92, LEDGE.top, -6.9];
    for (const [scale, frame, seed] of [[4, 150, 10901], [4, 40, 10902]] as const) {
      await replayAt('M38 outflowToQuay', outflowToQuay, { region: drains, anchors: { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS }, start, yaw: -Math.PI / 2, seed, scale, maxFrameMs: frame });
    }
  });
});

/**
 * The same proof on the bot's own clock, one fixed step a control tick (a lockstep page at time scale 1, as the fight and the
 * paced steps run): a solution of waits, the step count each one took. The mission clock is a float sum of 1/60 s steps from
 * where it stood when the bot started, so before P5-106 (`simNow` read it raw) the counts came out
 * 7,12,18,30,... from 0 but 7,13,19,31,... from 2.9 or 515.37 s (and 72 against 73 for the last at 2.9); now every start
 * gives 6,13,18,30,60,15,24,42,55,73.
 */
describe('P5-106 the bot clock counts whole steps from its own start', () => {
  const WAITS = [0.1, 0.2, 0.3, 0.5, 1, 0.25, 0.4, 0.7, 0.9, 1.2];
  async function counts(clock0: number): Promise<number[]> {
    let elapsed = clock0;
    let steps = 0;
    let wall = 0;
    let last = 0;
    const out: number[] = [];
    const facts = (): MissionFacts => ({ id: 'X', title: 'X', status: 'running', objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as MissionFacts;
    const dbg: AutopilotDebug = {
      input: () => undefined,
      state: () => ({ scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: [0, 0, 0], hidden: false, detected: false, mode: 'ground' } }),
      events: () => [],
      region: () => null,
      mission: () => facts(),
      timeScale: () => undefined,
      startMission: async () => undefined,
    };
    const mark = waitUntil('mark', () => {
      out.push(steps - last);
      last = steps;
      return true;
    });
    const sol = { steps: [mark, ...WAITS.flatMap((s) => [wait(s), mark])] };
    const deps = {
      wall: () => wall,
      sleep: async () => {
        wall += 1000 / 60;
        elapsed += 1 / 60;
        steps++;
      },
    };
    const r = await new Pilot(dbg, { timeScale: 1 }, deps).run('X', sol);
    if (!r.ok && !/mission ended|complete/.test(r.reason ?? '')) throw new Error(r.reason);
    return out.slice(1);
  }

  it('gives the same step count for every wait at mission clocks 0, 2.9 and 515.37 s', async () => {
    const a = await counts(0);
    const b = await counts(2.9);
    const c = await counts(515.37);
    const why = `from 0: ${a.join(',')}; from 2.9: ${b.join(',')}; from 515.37: ${c.join(',')}`;
    expect(a.length, why).toBe(WAITS.length);
    expect(b, why).toEqual(a);
    expect(c, why).toEqual(a);
    expect(a, why).toEqual([6, 13, 18, 30, 60, 15, 24, 42, 55, 73]);
  });
});
