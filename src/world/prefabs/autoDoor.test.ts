import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { AutoDoor, type AutoDoorSpec } from './autoDoor';

const SPEC: AutoDoorSpec = {
  id: 'test_door',
  outside: { min: [-1, 0], max: [1, 1.5] },
  inside: { min: [-0.8, -0.8], max: [0.8, 0] },
  line: { min: [-0.8, -0.1], max: [0.8, 0.12] },
  travel: 0.5,
  hold: 1.5,
  passable: 0.25,
};
const DT = 1 / 60;

function run(d: AutoDoor, sec: number, humans: Vec3Tuple[], rat: Vec3Tuple | null): Array<ReturnType<AutoDoor['step']>> {
  const out: Array<ReturnType<AutoDoor['step']>> = [];
  for (let i = 0; i < Math.round(sec / DT); i++) out.push(d.step(DT, humans, rat));
  return out;
}

describe('automatic sliding door (P3-023)', () => {
  it('stays shut for a rat outside, even pressed against the glass', () => {
    const d = new AutoDoor(SPEC);
    const steps = run(d, 3, [], [0, 0, 0.13]);
    expect(steps.every((s) => s.open === 0 && s.changed === null)).toBe(true);
    expect(d.passable).toBe(false);
    expect(d.opens).toBe(0);
  });

  it('opens for a walker in front, holds, then shuts once he has gone', () => {
    const d = new AutoDoor(SPEC);
    const walk = run(d, 1, [[0.3, 0, 1.0]], null);
    expect(walk.at(-1)?.open).toBe(1);
    expect(walk.filter((s) => s.changed === 'open')).toHaveLength(1);
    expect(walk.at(-1)?.by).toBe('human');
    // He walks off: it holds 1.5 s, then closes in 0.5 s.
    const gone = run(d, 1.4, [[5, 0, 3]], null);
    expect(gone.at(-1)?.open).toBe(1);
    const closing = run(d, 0.8, [[5, 0, 3]], null);
    expect(closing.at(-1)?.open).toBe(0);
    expect(closing.filter((s) => s.changed === 'shut')).toHaveLength(1);
    expect(d.opens).toBe(1);
  });

  it('a rat inside the vestibule opens it from inside (the mat switch)', () => {
    const d = new AutoDoor(SPEC);
    const s = run(d, 0.6, [], [0, 0, -0.4]);
    expect(s.at(-1)?.open).toBe(1);
    expect(s.at(-1)?.by).toBe('rat');
  });

  it('the safety beam keeps an open door from closing on a rat in the opening, but never opens a shut one', () => {
    const d = new AutoDoor(SPEC);
    run(d, 1, [[0.3, 0, 1.0]], null);
    // The walker has gone, the rat stands in the door line: it stays open past the hold.
    const held = run(d, 4, [], [0, 0, 0.05]);
    expect(held.at(-1)?.open).toBe(1);
    // The rat steps out into the arcade: it closes.
    const shut = run(d, 2.2, [], [0, 0, 0.6]);
    expect(shut.at(-1)?.open).toBe(0);
    // A shut door with a rat in the line stays shut.
    const still = run(d, 2, [], [0, 0, 0.05]);
    expect(still.every((x) => x.open === 0)).toBe(true);
  });

  it('the collider comes out only once the gap is wide enough and goes back before the panels meet', () => {
    const d = new AutoDoor(SPEC);
    const s = run(d, 0.6, [[0, 0, 1]], null);
    const i = s.findIndex((x) => x.changed === 'open');
    expect(i).toBeGreaterThan(0);
    expect(s[i]?.open ?? 0).toBeGreaterThanOrEqual(SPEC.passable);
    expect(s[i - 1]?.open ?? 1).toBeLessThan(SPEC.passable);
    const c = run(d, 2.5, [], null);
    const j = c.findIndex((x) => x.changed === 'shut');
    expect(c[j]?.open ?? 1).toBeLessThan(SPEC.passable);
    expect(c[j]?.open ?? 0).toBeGreaterThan(0);
  });
});
