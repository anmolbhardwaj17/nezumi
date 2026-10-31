import { describe, expect, it } from 'vitest';
import { KICK_HINT, kickHintEvent, kickHintStep, newKickHint } from './kickHint';
import { OnceHints, onceHintKey } from '../../ui/hud/onceHint';

const DT = 1 / 60;
const run = (s: ReturnType<typeof newKickHint>, secs: number, inChimney = true): number => {
  let due = 0;
  for (let i = 0; i < Math.round(secs / DT); i++) if (kickHintStep(s, inChimney, DT)) due++;
  return due;
};

describe('chimney kick hint (P5-078)', () => {
  it('is due once, 3 s after the first jump in a chimney with a hop and no kick', () => {
    const s = newKickHint();
    run(s, 0.2);
    kickHintEvent(s, 'jump');
    expect(run(s, 0.5)).toBe(0);
    kickHintEvent(s, 'land');
    expect(run(s, KICK_HINT.after - 0.6)).toBe(0);
    expect(run(s, 0.2)).toBe(1);
    kickHintEvent(s, 'jump');
    kickHintEvent(s, 'land');
    expect(run(s, 10)).toBe(0);
  });

  it('never for a kick in the chimney, nor for jumps outside one, nor with no landing', () => {
    const a = newKickHint();
    run(a, 0.2);
    kickHintEvent(a, 'jump');
    kickHintEvent(a, 'kick');
    kickHintEvent(a, 'land');
    expect(run(a, 10)).toBe(0);
    const b = newKickHint();
    run(b, 0.2, false);
    kickHintEvent(b, 'jump');
    kickHintEvent(b, 'land');
    expect(run(b, 10, false)).toBe(0);
    const c = newKickHint();
    run(c, 0.2);
    kickHintEvent(c, 'jump');
    expect(run(c, 10)).toBe(0);
  });

  it('starts over after leaving the chimney', () => {
    const s = newKickHint();
    run(s, 0.2);
    kickHintEvent(s, 'jump');
    kickHintEvent(s, 'land');
    run(s, 2);
    expect(run(s, KICK_HINT.gone + 0.2, false)).toBe(0);
    expect(run(s, 5)).toBe(0);
    expect(s.clock).toBeNull();
  });
});

describe('one-time HUD hints (P5-078)', () => {
  it('shows for its time on the sim clock, and clears by id', () => {
    const h = new OnceHints();
    expect(onceHintKey('wall_kick_chain')).toBe('hint:wall_kick_chain');
    h.show('a', 'Press {jump}', 10, 7);
    expect(h.text(16.9)).toBe('Press {jump}');
    expect(h.text(17)).toBeNull();
    h.show('a', 'Press {jump}', 20, 7);
    h.clear('b');
    expect(h.text(21)).toBe('Press {jump}');
    h.clear('a');
    expect(h.text(21)).toBeNull();
  });
});
