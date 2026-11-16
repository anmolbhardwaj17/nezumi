import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { Guard, type GuardEnv } from './guard';
import { resolveSpawn } from './spawn';

// P7-320 / P7-321: a guard walking into a rat only counts it when his shoe can reach it: no collider between his shoe and
// the rat, no ceiling within 25 cm over the rat (a slot, under a cabinet).
const anchor = (name: string): { pos: [number, number, number]; yaw: number } | null => (name === 'a' ? { pos: [0, 0, 0], yaw: 0 } : null);

function guardAt(): Guard {
  const { spawn } = resolveSpawn({ id: 'cook', archetype: 'night_cook', at: 'a' }, anchor);
  if (!spawn) throw new Error('spawn did not resolve');
  return new Guard(spawn, new EventBus<GameEvents>(), null, null);
}

function blocked(g: Guard, rat: Vec3Tuple, occluded: GuardEnv['occluded']): boolean {
  const env: GuardEnv = { player: () => null, light: () => 0, occluded, masking: () => [] };
  return (g as unknown as { shoeBlocked(rat: Vec3Tuple, env: GuardEnv): boolean }).shoeBlocked(rat, env);
}

describe('shoeBlocked (P7-320)', () => {
  it('is clear in the open, blocked by a collider at shoe height, blocked under a low ceiling', () => {
    const g = guardAt();
    const rat: Vec3Tuple = [0.4, 0, 0];
    expect(blocked(g, rat, () => false)).toBe(false);
    // A wall between his shoe (10 cm up at his feet) and the rat (6 cm up).
    expect(blocked(g, rat, (from, to) => from[1] > 0.09 && to[1] < 0.07)).toBe(true);
    // A cabinet's bottom over the rat: the ray from the rat up 25 cm hits it.
    expect(blocked(g, rat, (from, to) => from[1] < 0.07 && to[1] > 0.2)).toBe(true);
    g.dispose();
  });
});
