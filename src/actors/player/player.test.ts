import { describe, expect, it } from 'vitest';
import { angleDelta, forwardOf, rightOf } from './player';

describe('player facing math', () => {
  it('yaw 0 faces +z and yaw PI faces -z', () => {
    expect(forwardOf(0)[1]).toBeCloseTo(1);
    expect(forwardOf(Math.PI)[1]).toBeCloseTo(-1);
    expect(forwardOf(Math.PI / 2)[0]).toBeCloseTo(1);
  });

  it('right is on the right of forward when seen from above', () => {
    // Facing -z (yaw PI), right is +x. Facing +z (yaw 0), right is -x.
    expect(rightOf(Math.PI)[0]).toBeCloseTo(1);
    expect(rightOf(0)[0]).toBeCloseTo(-1);
  });

  it('angleDelta takes the short way round', () => {
    expect(angleDelta(0.1, -0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
  });
});
