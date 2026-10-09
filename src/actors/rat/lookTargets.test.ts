import { describe, expect, it } from 'vitest';
import { LOOK_PICK, LookChooser } from './lookTargets';

describe('look targets: the objective (P2-057, GAME.md Rat anatomy "head turns toward points of interest")', () => {
  const rat = { pos: { x: 0, y: 0.05, z: 0 }, yaw: 0 };

  it('the head glances at the current objective within 2.5 m, ahead or to the side', () => {
    const c = new LookChooser();
    expect(c.pick(0, rat, [], [], 1, { x: 1, y: 0, z: 1.5 })?.kind).toBe('objective');
    expect(c.pick(0, rat, [], [], 1, { x: 0, y: 0, z: LOOK_PICK.objectiveRange + 0.2 })).toBeNull();
    // Straight behind: not looked at.
    expect(c.pick(0, rat, [], [], 1, { x: 0, y: 0, z: -1 })).toBeNull();
  });

  it('a sound and a guard win over the objective; the objective wins over an interactable', () => {
    const c = new LookChooser();
    const obj = { x: 0.5, y: 0, z: 1.5 };
    expect(c.pick(0, rat, [], [{ x: 0.2, y: 0, z: 0.5 }], 1, obj)?.kind).toBe('objective');
    expect(c.pick(0, rat, [{ x: -0.5, y: 0, z: 2 }], [], 1, obj)?.kind).toBe('guard');
    c.hear({ x: 0.4, y: 0, z: 0.8 }, 0);
    expect(c.pick(0.5, rat, [{ x: -0.5, y: 0, z: 2 }], [], 1, obj)?.kind).toBe('sound');
  });
});
