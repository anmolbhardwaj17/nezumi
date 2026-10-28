import { describe, expect, it } from 'vitest';
import { GOAL_RING_DROP, GOAL_RING_MAX, GOAL_RING_MIN, GoalRingFx, goalRingFloor, goalRingRadius } from './goalRing3d';

describe('goal ring (P4-057)', () => {
  it('lies on a floor close under the spot, none for a spot in the air', () => {
    expect(goalRingFloor(0.9, 0.9)).toBe(0.9);
    expect(goalRingFloor(0.9, 0.9 - GOAL_RING_DROP + 0.01)).toBeCloseTo(0.9 - GOAL_RING_DROP + 0.01);
    expect(goalRingFloor(1.6, 0)).toBeNull();
    expect(goalRingFloor(1.6, null)).toBeNull();
  });
  it('is as big as the spot, kept readable', () => {
    expect(goalRingRadius(0.35)).toBe(0.35);
    expect(goalRingRadius(0.05)).toBe(GOAL_RING_MIN);
    expect(goalRingRadius(3)).toBe(GOAL_RING_MAX);
  });
  it('draws at the spot on its floor and hides on null', () => {
    const fx = new GoalRingFx();
    fx.set({ pos: [1, 0.92, 2], radius: 0.3, floorY: 0.9 }, 0.4);
    expect(fx.last).toEqual({ visible: true, radius: 0.3, pos: [1, 0.9, 2] });
    expect(fx.object.position.y).toBeCloseTo(0.905);
    fx.set(null, 0);
    expect(fx.object.visible).toBe(false);
    fx.dispose();
  });
});
