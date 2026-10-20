import { describe, expect, it } from 'vitest';
import type { GuardInfo } from '../../actors/ai/guard';
import { guardFacingAway, guardSees, guardState, squeak, wait } from './steps';
import { Pilot, type PilotDeps } from './runner';
import type { AutopilotDebug, Solution, World } from './types';
import type { MissionFacts } from '../../missions/runtime/mission';

const guardInfo = (over: Partial<GuardInfo> = {}): GuardInfo => ({
  id: 'cook',
  archetype: 'night_cook',
  pos: [0, 0, 0],
  yaw: 0,
  bodyYaw: 0,
  state: 'patrol',
  meter: 0,
  lastKnown: null,
  goal: null,
  sees: false,
  zone: 'none',
  blind: 'out_of_cone',
  rate: 0,
  cone: { half: 55, range: 8, periphHalf: 100, periphRange: 3 },
  stateTime: 0,
  age: 0,
  legs: 'idle',
  turn: 0,
  attack: 'none',
  attackT: 0,
  stompSpot: null,
  caught: false,
  lookUp: { left: 0, at: null },
  headPitch: 0,
  band: { down: 60, up: 20 },
  searchAt: null,
  searchSpots: [],
  beam: 0,
  flashlight: null,
  bike: null,
  away: false,
  ...over,
});

const world = (g: GuardInfo | null, pos: [number, number, number] | null = [0, 0, 3]): World =>
  ({ guard: (id: string) => (g && g.id === id ? g : null), pos: () => pos }) as unknown as World;

describe('guard predicates for waitUntil', () => {
  it('guardState matches any of the listed states and is false without a guard', () => {
    expect(guardState('cook', 'patrol')(world(guardInfo()))).toBe(true);
    expect(guardState('cook', 'suspicious', 'investigate')(world(guardInfo()))).toBe(false);
    expect(guardState('cook', 'suspicious', 'investigate')(world(guardInfo({ state: 'investigate' })))).toBe(true);
    expect(guardState('nobody', 'patrol')(world(guardInfo()))).toBe(false);
  });

  it('guardSees follows the sees flag', () => {
    expect(guardSees('cook')(world(guardInfo({ sees: true, zone: 'central' })))).toBe(true);
    expect(guardSees('cook')(world(guardInfo()))).toBe(false);
    expect(guardSees('cook')(world(null))).toBe(false);
  });

  it('guardFacingAway is true only when the rat is outside the peripheral cone', () => {
    // The rat is straight north (+z) of the guard.
    expect(guardFacingAway('cook')(world(guardInfo({ yaw: 0 })))).toBe(false);
    expect(guardFacingAway('cook')(world(guardInfo({ yaw: Math.PI / 2 })))).toBe(false); // 90 degrees: inside 100
    expect(guardFacingAway('cook')(world(guardInfo({ yaw: (110 * Math.PI) / 180 })))).toBe(true);
    // Wrap around: yaw -170 degrees is 170 degrees away from north.
    expect(guardFacingAway('cook')(world(guardInfo({ yaw: (-170 * Math.PI) / 180 })))).toBe(true);
    expect(guardFacingAway('cook')(world(guardInfo(), null))).toBe(false);
  });
});

describe('squeak step', () => {
  it('waits for the cooldown, then presses squeak through the input action only', async () => {
    let t = 0;
    let cooldown = 1.0;
    const calls: string[] = [];
    const dbg: AutopilotDebug = {
      input: (a, v) => void calls.push(`${a}=${JSON.stringify(v)}`),
      state: () => ({ scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: [0, 0, 0], hidden: false, detected: false, squeakCooldown: cooldown } }),
      events: () => [],
      region: () => null,
      mission: () => ({ id: 'X', title: 'X', status: 'running', objective: null, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }) as unknown as MissionFacts,
      timeScale: () => undefined,
      startMission: async () => undefined,
    };
    const deps: PilotDeps = {
      wall: () => t * 1000,
      sleep: async (ms) => {
        t += ms / 1000;
        cooldown = Math.max(0, cooldown - ms / 1000);
      },
    };
    const sol: Solution = { steps: [squeak(), wait(0.2)] };
    const r = await new Pilot(dbg, { timeoutMs: 60000 }, deps).run('X', sol);
    expect(r.reason ?? '').not.toMatch(/squeak/);
    const press = calls.indexOf('squeak=true');
    expect(press).toBeGreaterThan(-1);
    expect(calls[press + 1]).toBe('squeak=false');
    // Pressed after the cooldown ran out (at least a second of fake time had passed).
    expect(t).toBeGreaterThanOrEqual(1);
  });
});
