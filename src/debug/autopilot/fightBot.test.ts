import { describe, expect, it } from 'vitest';
import { arenaDodge, fightTick, type FightView, type RivalView } from './fightBot';

const rat = (o: Partial<RivalView> & { pos: [number, number, number] }): RivalView => ({ id: 'g', alive: true, phase: 'circle', attack: null, strikeIn: null, dist: null, ...o });
const view = (rivals: RivalView[], o: Partial<FightView> = {}): FightView => ({ pos: [0, 0, 0], yaw: 0, stamina: 1, act: 'none', sinceDodge: null, cameraYaw: 0, rivals, ...o });
const key = (r: RivalView): string => `${r.id}#1`;

describe('fight bot decisions (P3-014, input only)', () => {
  it('dodges straight back (no stick) just before a strike of a rat it faces, not earlier, never twice', () => {
    const early = fightTick(view([rat({ pos: [0, 0, 0.45], phase: 'windup', attack: 'bite', strikeIn: 0.25 })]), new Set(), key);
    expect(early.dodge).toBe(false);
    const now = fightTick(view([rat({ pos: [0, 0, 0.45], phase: 'windup', attack: 'bite', strikeIn: 0.1 })]), new Set(), key);
    expect(now.dodge).toBe(true);
    expect(now.move).toEqual([0, 0]);
    expect(fightTick(view([rat({ pos: [0, 0, 0.45], phase: 'windup', attack: 'bite', strikeIn: 0.05 })]), new Set(['g#1']), key).dodge).toBe(false);
  });

  it('a rat to the side: the dodge goes along the stick away from it', () => {
    const p = fightTick(view([rat({ pos: [0.45, 0, 0], phase: 'windup', attack: 'lunge', strikeIn: 0.1 })]), new Set(), key);
    expect(p.dodge).toBe(true);
    // Camera yaw 0: the rat is at +x (screen left), away is -x, the stick points right (+x axis of the stick is screen right).
    expect(Math.hypot(p.move[0], p.move[1])).toBeGreaterThan(0.9);
  });

  it('a windup out of its reach is not dodged (no stamina spent) and not walked into', () => {
    const p = fightTick(view([rat({ pos: [0, 0, 1.4], phase: 'windup', attack: 'lunge', strikeIn: 0.1 })]), new Set(), key);
    expect(p.dodge).toBe(false);
    expect(p.move).toEqual([0, 0]);
  });

  it('after the roll: lunges at a rat in front with stamina, waits while a strike still runs, skips without stamina', () => {
    const after = { sinceDodge: 0.05 };
    expect(fightTick(view([rat({ pos: [0, 0, 0.8], phase: 'recover' })], after), new Set(), key).attack).toBe(true);
    expect(fightTick(view([rat({ pos: [0, 0, 0.6], phase: 'strike' })], after), new Set(), key).attack).toBe(false);
    expect(fightTick(view([rat({ pos: [0, 0, 0.8], phase: 'recover' })], { ...after, stamina: 0.2 }), new Set(), key).attack).toBe(false);
  });

  it('turns to face a rat off to the side with a small push; stands when it faces it', () => {
    const side = fightTick(view([rat({ pos: [0.5, 0, 0.3] })]), new Set(), key);
    expect(side.why).toBe('face');
    expect(Math.hypot(side.move[0], side.move[1])).toBeLessThan(0.5);
    expect(fightTick(view([rat({ pos: [0, 0, 0.5] })]), new Set(), key).move).toEqual([0, 0]);
  });
});

describe('fight bot in a cramped room (P3-035)', () => {
  const arena = { min: [0, 0] as [number, number], max: [3, 2] as [number, number] };
  const base = { pos: [1.5, 0, 1] as [number, number, number], yaw: 0, stamina: 1, act: 'none', sinceDodge: null, cameraYaw: 0, rivals: [] };

  it('rolls straight back when there is room behind, sideways toward the open floor when a wall is behind', () => {
    // Striker to the north (+z) in the middle of the room: straight back south stays inside.
    expect(arenaDodge({ ...base, arena }, { id: 'g', pos: [1.5, 0, 1.5], alive: true, phase: 'windup', attack: 'bite', strikeIn: 0.05, dist: 0.5 })).toBe(null);
    // Against the south wall (z 0.2): straight back would roll out; a side roll (along x) stays in.
    const side = arenaDodge({ ...base, pos: [1.5, 0, 0.2], arena }, { id: 'g', pos: [1.5, 0, 0.7], alive: true, phase: 'windup', attack: 'bite', strikeIn: 0.05, dist: 0.5 });
    expect(side).not.toBe(null);
    expect(Math.abs(side?.[0] ?? 0)).toBeGreaterThan(0.6);
  });

  it('the tick presses the dodge with the side stick by a wall', () => {
    const rat = { id: 'g', pos: [1.5, 0, 0.7] as [number, number, number], alive: true, phase: 'windup', attack: 'bite', strikeIn: 0.05, dist: 0.5 };
    const p = fightTick({ ...base, pos: [1.5, 0, 0.2], arena, rivals: [rat] }, new Set(), (r) => r.id);
    expect(p.dodge).toBe(true);
    expect(Math.hypot(p.move[0], p.move[1])).toBeGreaterThan(0.9);
  });
});
