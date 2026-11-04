import { describe, expect, it } from 'vitest';
import type { NezumiApi } from '../api';
import { runFightBot } from './index';

/**
 * P5-106: `debug.fightBot` runs on its own whole step clock (`runClock` over `debug.clock().steps`), not the page's sim time
 * (`clock().t`, a float sum of 1/60 s steps). A fake page: one rat out of reach (the bot waits), the page clock either fresh
 * or 515.37 s in. The run's sim time and its stop step must be the same: before P5-106 `sim` was `t - t0`: 0.5166666666666666
 * on a fresh page, 0.5166666666661968 515 s in (a timeout or a `>= x` test on it could fall a step apart).
 */
function fakePage(startSteps: number): NezumiApi['debug'] {
  let t = 0;
  let steps = 0;
  const tick = (): void => {
    t += 1 / 60;
    steps++;
  };
  for (let i = 0; i < startSteps; i++) tick();
  const rats = [{ id: 'g', pos: [0, 0, 5] as [number, number, number], alive: true, phase: 'circle', attack: null, strikeIn: null, dist: 5, mode: 'fight' }];
  const d = {
    input: () => undefined,
    state: () => ({ scene: 'test', region: 'r', fps: 60, player: { pos: [0, 0, 0], yaw: 0, stamina: 1, health: { pips: 3, max: 3 }, combat: { act: 'none', t: 0, sinceDodge: null } } }),
    events: () => [],
    region: (cmd: string) => (cmd === 'rivals' ? { rats } : cmd === 'cameraYaw' ? 0 : null),
    mission: () => ({ status: 'idle' }),
    timeScale: () => undefined,
    startMission: async () => undefined,
    ui: () => null,
    audio: () => null,
    clock: () => ({ t, steps, frame: steps, paused: false, lockstep: true, scale: 1 }),
    frames: async (n: number) => {
      for (let i = 0; i < n; i++) tick();
      return { t, steps };
    },
  };
  return d as unknown as NezumiApi['debug'];
}

describe('P5-106 debug.fightBot counts whole steps from its own start', () => {
  it('stops on the same step with the same sim time on a fresh page and 515.37 s into one', async () => {
    const a = await runFightBot(fakePage(0), { timeout: 0.5 });
    const b = await runFightBot(fakePage(Math.round(515.37 * 60)), { timeout: 0.5 });
    const why = `fresh: sim ${a.sim} ${a.reason}; late: sim ${b.sim} ${b.reason}`;
    expect(a.ok, why).toBe(false);
    expect(a.sim, why).toBe(31 / 60);
    expect(b.sim, why).toBe(a.sim);
    expect(b.log, why).toEqual(a.log);
  });
});
