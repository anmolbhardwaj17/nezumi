import { describe, expect, it } from 'vitest';
import { LANE_SNAP, LaneNav } from './laneNav';

describe('LaneNav (P3-034: a guard on a catwalk)', () => {
  const lane = new LaneNav([
    [23, 4.9, -2.6],
    [29, 4.9, -2.6],
    [37.6, 4.9, -2.6],
  ]);

  it('takes a point beside the walkway onto its middle line, at the walkway height', () => {
    expect(lane.closestPoint([31.8, 5.4, -0.6])).toEqual([31.8, 4.9, -2.6]);
    expect(lane.closestPoint([20, 4.9, -2.6])).toEqual([23, 4.9, -2.6]);
  });

  it('has no point for the arcade floor under the walkway or far off to the side', () => {
    expect(lane.closestPoint([30, 0, -2.6])).toBeNull();
    expect(lane.closestPoint([30, 4.9, -2.6 + LANE_SNAP.across + 0.5])).toBeNull();
  });

  it('paths run along the lane through its corners, both ways', () => {
    expect(lane.findPath([24, 4.9, -2.5], [36, 4.9, -2.7])).toEqual([
      [24, 4.9, -2.6],
      [29, 4.9, -2.6],
      [36, 4.9, -2.6],
    ]);
    expect(lane.findPath([36, 4.9, -2.6], [24, 4.9, -2.6])).toEqual([
      [36, 4.9, -2.6],
      [29, 4.9, -2.6],
      [24, 4.9, -2.6],
    ]);
    expect(lane.findPath([24, 0, -2.6], [36, 4.9, -2.6])).toBeNull();
    expect(lane.length).toBeCloseTo(14.6, 6);
  });
});
