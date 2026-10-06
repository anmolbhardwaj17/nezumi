import { describe, expect, it } from 'vitest';
import { dist2d, moveAxis, StuckWatch } from './nav';

describe('moveAxis', () => {
  it('maps world directions to camera relative axes (yaw 0 looks along +z, right is -x)', () => {
    const f = moveAxis(0, 1, 0);
    expect(f[0]).toBeCloseTo(0);
    expect(f[1]).toBeCloseTo(1);
    const r = moveAxis(-1, 0, 0);
    expect(r[0]).toBeCloseTo(1);
    expect(r[1]).toBeCloseTo(0);
  });
  it('rotates with the camera yaw', () => {
    // Camera turned to look along +x: forward is +x.
    const a = moveAxis(1, 0, Math.PI / 2);
    expect(a[0]).toBeCloseTo(0);
    expect(a[1]).toBeCloseTo(1);
  });
  it('returns zero for no direction and unit length otherwise', () => {
    expect(moveAxis(0, 0, 1)).toEqual([0, 0]);
    const a = moveAxis(3, 4, 0.7);
    expect(Math.hypot(a[0], a[1])).toBeCloseTo(1);
  });
});

describe('helpers', () => {
  it('dist2d ignores height', () => {
    expect(dist2d([0, 5, 0], 3, 4)).toBeCloseTo(5);
  });
  it('StuckWatch reports no progress after the window', () => {
    const w = new StuckWatch(2, 0.05);
    expect(w.update(3, 0)).toBe(false);
    expect(w.update(2.5, 1)).toBe(false);
    expect(w.update(2.49, 2)).toBe(false);
    expect(w.update(2.49, 3.4)).toBe(true);
  });
});
