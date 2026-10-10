import { describe, expect, it } from 'vitest';
import { ringOnFloor } from './noiseRing3d';

describe('ringOnFloor (P2-131)', () => {
  it('keeps the ring on the floor at full strength while the rat stands or steps', () => {
    expect(ringOnFloor(0, 0)).toEqual({ y: 0, fade: 1 });
    expect(ringOnFloor(0.42, 0.4)).toEqual({ y: 0.4, fade: 1 }); // on a ledge, 2 cm over its top
  });

  it('stays on the floor under a jump and fades as the rat rises; gone at a full jump', () => {
    const tap = ringOnFloor(0.2, 0); // a tap jump's peak
    expect(tap.y).toBe(0);
    expect(tap.fade).toBeGreaterThan(0);
    expect(tap.fade).toBeLessThan(0.5);
    expect(ringOnFloor(0.5, 0)).toEqual({ y: 0, fade: 0 }); // a full jump's peak
    expect(ringOnFloor(0.1, 0).fade).toBeGreaterThan(ringOnFloor(0.2, 0).fade);
  });

  it('hides the ring when there is no floor under the rat (a drop)', () => {
    expect(ringOnFloor(1, null).fade).toBe(0);
  });
});
