import { describe, expect, it } from 'vitest';
import { WHEEL_TURN } from '../../../actors/rat';
import { ARENA, arenaPolar, arenaPoint, onWalkSpan, RING_WALK, VALVE, VALVES, valvePrompt } from './arenaLayout';

/**
 * P5-096: the `wheel_turn` clip grips the wheel it was posed on (`WHEEL_TURN`): the arena's valve wheels must be that wheel
 * (hub height over the walkway, rim radius), and the spot Haru is drawn at while turning one (the wheel's plane less
 * `WHEEL_TURN.z`, toward the arena's middle) lies on the walkway, within the valve's reach of its prompt.
 */
describe('the arena valve wheels match the wheel turn clip (P5-096)', () => {
  it('hub height and rim radius are the clip wheel', () => {
    expect(VALVE.wheelY - RING_WALK.top).toBeCloseTo(WHEEL_TURN.hubY, 6);
    expect(VALVE.wheelR).toBeCloseTo(WHEEL_TURN.radius, 6);
  });
  for (const v of VALVES) {
    it(`${v.id}: the turn spot is on the walkway and in reach of the prompt`, () => {
      const r = ARENA.r - VALVE.wallOut - WHEEL_TURN.z;
      const [x, z] = arenaPoint(r, v.a);
      const p = arenaPolar(x, z);
      expect(p.r).toBeGreaterThan(RING_WALK.r0 + 0.1);
      expect(p.r).toBeLessThan(RING_WALK.r1 - 0.05);
      expect(onWalkSpan(p.a)).toBe(true);
      const q = valvePrompt(v);
      expect(Math.hypot(q[0] - x, q[2] - z)).toBeLessThan(VALVE.reach);
    });
  }
});
