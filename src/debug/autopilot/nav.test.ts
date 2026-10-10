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
  it('StuckWatch counts a precise goto closing its last centimetres as progress (P2-146)', () => {
    // A tol 0.03 goto that overshoots and comes back a little closer each pass, 2 s apart (the old 5 cm rule: stuck at 12 s).
    const seq = [0.09, 0.055, 0.042, 0.035, 0.032, 0.031, 0.0305];
    const old = new StuckWatch(5, 0.05);
    const w = new StuckWatch(5, 0.05, 0.03);
    let oldStuck = false;
    seq.forEach((d, i) => {
      oldStuck = old.update(d, i * 2) || oldStuck;
      expect(w.update(d, i * 2)).toBe(false);
    });
    expect(oldStuck).toBe(true);
    // Far out the full 5 cm still applies; a rat that stops closing in is still stuck after the window.
    expect(new StuckWatch(5, 0.05, 0.03).gain()).toBe(0.05);
    expect(w.update(0.0305, 13.2)).toBe(true);
  });
});
