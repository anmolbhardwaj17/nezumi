import { describe, expect, it } from 'vitest';
import { proximity, WakeMeter, WAKE_TUNING } from './wake';

describe('wake meter', () => {
  it('ignores noise outside its radius', () => {
    const m = new WakeMeter();
    expect(proximity(1.2, 1)).toBe(0);
    expect(m.hear('step', 1.2, 1)).toBeNull();
    expect(m.value).toBe(0);
  });

  it('a sneaking rat (0.28 m radius) never reaches a pup 0.4 m away', () => {
    const m = new WakeMeter();
    for (let i = 0; i < 200; i++) m.hear('step', 0.4, 0.28);
    expect(m.state).toBe('asleep');
    expect(m.value).toBe(0);
  });

  it('walking steps close to a pup stir it, then wake it', () => {
    const m = new WakeMeter();
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      const e = m.hear('step', 0.5, 1.12);
      if (e) seen.push(e);
      m.update(0.2);
    }
    expect(seen).toEqual(['stirred', 'woke']);
    expect(m.state).toBe('awake');
  });

  it('the meter decays and a stirred pup calms down', () => {
    const m = new WakeMeter();
    m.hear('squeak', 0.1, 5); // 0.7 close by: stirred
    expect(m.state).toBe('stirred');
    let calmed = false;
    for (let i = 0; i < 400 && !calmed; i++) calmed = m.update(0.05) === 'calmed';
    expect(calmed).toBe(true);
    expect(m.state).toBe('asleep');
  });

  it('a woken pup falls back asleep after its awake time with a primed meter', () => {
    const m = new WakeMeter();
    expect(m.hear('squeak', 0, 5)).toBe('stirred');
    expect(m.hear('knock', 0, 3)).toBe('woke');
    let again = false;
    for (let i = 0; i < 200 && !again; i++) again = m.update(0.1) === 'asleep_again';
    expect(again).toBe(true);
    expect(m.value).toBe(WAKE_TUNING.rewake);
    expect(m.state).toBe('asleep');
  });

  it('does not report new events while awake', () => {
    const m = new WakeMeter();
    m.hear('squeak', 0, 5);
    m.hear('squeak', 0, 5);
    expect(m.state).toBe('awake');
    expect(m.hear('squeak', 0, 5)).toBeNull();
  });
});
