import { describe, expect, it } from 'vitest';
import { BALANCE_SWAY, lineAt, lineGround, lineLength, lineTop, projectLine, resetSway, stepSway, swayOffset, type BalanceLine } from './balance';
import { findBalance, newBalance, stepBalance } from '../actors/player/balance';
import { MOVE } from '../actors/player/moveTuning';

const wire = (): BalanceLine => ({ id: 'w', points: [[0, 0.6, 0], [4, 0.6, 0]], radius: 0.002, surface: 'metal' });
const rope = (): BalanceLine => ({
  id: 'r',
  points: Array.from({ length: 9 }, (_, i) => [i / 2, 0.6 - 0.04 * 4 * (i / 8) * (1 - i / 8), 0] as [number, number, number]),
  radius: 0.006,
  surface: 'cloth',
  slack: 0.03,
});

describe('balance line geometry (P2-061)', () => {
  it('measures, samples and projects a polyline', () => {
    const w = wire();
    expect(lineLength(w)).toBeCloseTo(4, 9);
    const at = lineAt(w, 1.5);
    expect(at.pos).toEqual([1.5, 0.6, 0]);
    expect(at.heading).toBeCloseTo(Math.PI / 2, 9);
    // +x tangent: its left is -z.
    expect(projectLine(w, 2, -0.05).side).toBeCloseTo(0.05, 9);
    expect(projectLine(w, 2, 0.05).side).toBeCloseTo(-0.05, 9);
    expect(projectLine(w, -0.1, 0).inside).toBe(false);
    expect(projectLine(w, 4.1, 0).inside).toBe(false);
    expect(projectLine(w, 3.9, 0).inside).toBe(true);
    expect(lineTop(w, 2)[1]).toBeCloseTo(0.602, 9);
  });

  it('gives the feet the round top of the line and nothing past reach', () => {
    const p: BalanceLine = { id: 'p', points: [[0, 0.4, 0], [4, 0.4, 0]], radius: 0.03, surface: 'metal' };
    const top = lineGround(p, 1, 0, 1);
    expect(top?.y).toBeCloseTo(0.43, 6);
    const side = lineGround(p, 1, 0.01, 1);
    expect(side!.y).toBeLessThan(0.43);
    expect(side!.y).toBeGreaterThan(0.42);
    expect(lineGround(p, 1, 0.06, 1)).toBeNull();
    expect(lineGround(p, 1, 0, 0.2)).toBeNull();
    // Beside a thin wire the foot stands at its centre height, gripping its side.
    expect(lineGround(wire(), 1, 0.006, 1)?.y).toBeCloseTo(0.6, 9);
  });

  it('a slack rope sways at most 3 cm, only under the rat, and a respawn stills it', () => {
    const r = rope();
    let most = 0;
    for (let i = 0; i < 600; i++) {
      stepSway(r, 1 / 60, { speed: 1.4, walk: 0.8 });
      for (const s of [0.5, 2, 3.5]) most = Math.max(most, Math.abs(swayOffset(r, s)));
    }
    expect(most).toBeGreaterThan(0.02);
    expect(most).toBeLessThanOrEqual(BALANCE_SWAY.max + 1e-9);
    for (let i = 0; i < 600; i++) stepSway(r, 1 / 60, null);
    expect(r.sway?.amp ?? 0).toBeLessThan(1e-3);
    stepSway(r, 1 / 60, { speed: 0.8, walk: 0.8 });
    resetSway([r]);
    expect(r.sway).toEqual({ amp: 0, phase: 0 });
    expect(swayOffset(wire(), 2)).toBe(0);
  });
});

describe('balance mode rules (P2-061)', () => {
  it('snaps a landing within 0.07 m sideways and 0.05 m over the top, not further', () => {
    const lines = [wire()];
    expect(findBalance(lines, [2, 0.65, 0.06], { kind: 'land', vyStep: 0 })).not.toBeNull();
    expect(findBalance(lines, [2, 0.65, 0.08], { kind: 'land', vyStep: 0 })).toBeNull();
    expect(findBalance(lines, [2, 0.66, 0], { kind: 'land', vyStep: 0 })).toBeNull();
    // A fast fall would step over the window: the next step's height counts too.
    expect(findBalance(lines, [2, 0.7, 0], { kind: 'land', vyStep: -0.07 })).not.toBeNull();
    expect(findBalance(lines, [2, 0.56, 0], { kind: 'land', vyStep: 0 })).toBeNull();
  });

  it('walks onto a line only along it, and at an end only onto it', () => {
    const lines = [wire()];
    expect(findBalance(lines, [0.05, 0.6, 0], { kind: 'walk', dir: [1, 0] })).not.toBeNull();
    expect(findBalance(lines, [0.05, 0.6, 0], { kind: 'walk', dir: [-1, 0] })).toBeNull();
    expect(findBalance(lines, [2, 0.6, 0], { kind: 'walk', dir: [0, 1] })).toBeNull();
    expect(findBalance(lines, [2, 0.6, 0], { kind: 'walk', dir: null })).toBeNull();
    // A floor 3 cm under a low line does not climb onto it.
    expect(findBalance(lines, [2, 0.57, 0], { kind: 'walk', dir: [1, 0] })).toBeNull();
  });

  it('runs at the balance speeds, holds within 70 degrees, steps off after 0.5 s across', () => {
    const w = wire();
    const st = newBalance({ line: w, s: 0.2, side: 0, dy: 0 }, [0.2, 0.602, 0], Math.PI / 2);
    const run = (dir: [number, number] | null, style: 'walk' | 'sprint' | 'sneak', n: number): { off: number; end: boolean } => {
      let last = { off: 0, end: false };
      for (let i = 0; i < n; i++) last = stepBalance(st, { dir, mag: 1, style, speedMul: 1 }, 1 / 60);
      return last;
    };
    run([1, 0], 'walk', 60);
    expect(st.v).toBeCloseTo(MOVE.balance.walk, 6);
    // 69 degrees off still runs along it.
    const a = (69 * Math.PI) / 180;
    run([Math.cos(a), Math.sin(a)], 'sprint', 60);
    expect(st.v).toBeCloseTo(MOVE.balance.sprint, 6);
    run([Math.cos(a), Math.sin(a)], 'sneak', 60);
    expect(st.v).toBeCloseTo(MOVE.balance.sneak, 6);
    // 90 degrees across: stops, and steps off to that side once 0.5 s is up (+z is the right of a +x line).
    expect(run([0, 1], 'walk', 29).off).toBe(0);
    expect(run([0, 1], 'walk', 1).off).toBe(-1);
    // The lean follows the stick across the line: 45 degrees to the right leans about 5 degrees right.
    const st2 = newBalance({ line: w, s: 1, side: 0, dy: 0 }, [1, 0.602, 0], Math.PI / 2);
    let sum = 0;
    for (let i = 0; i < 240; i++) {
      stepBalance(st2, { dir: [Math.SQRT1_2, Math.SQRT1_2], mag: 1, style: 'walk', speedMul: 1 }, 1 / 60);
      if (i >= 120) sum += st2.lean;
    }
    expect((sum / 120) * (180 / Math.PI)).toBeCloseTo(-5, 0);
  });

  it('turns round on the line: stops, turns in place, then goes the other way', () => {
    const w = wire();
    const st = newBalance({ line: w, s: 2, side: 0, dy: 0 }, [2, 0.602, 0], Math.PI / 2);
    for (let i = 0; i < 60; i++) stepBalance(st, { dir: [1, 0], mag: 1, style: 'walk', speedMul: 1 }, 1 / 60);
    for (let i = 0; i < 90; i++) stepBalance(st, { dir: [-1, 0], mag: 1, style: 'walk', speedMul: 1 }, 1 / 60);
    expect(st.v).toBeLessThan(-0.5);
    expect(Math.cos(st.facing - -Math.PI / 2)).toBeGreaterThan(0.99);
  });
});
