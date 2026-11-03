import { describe, expect, it } from 'vitest';
import { HOLD, HoldUse, type Interactable } from './interact';

const valve = (log: string[], seconds = 3): Interactable => ({
  id: 'valve_a',
  kind: 'generic',
  pos: [0, 0.6, 0],
  radius: 0.42,
  prompt: 'Hold to turn',
  hold: {
    seconds,
    start: () => log.push('start'),
    step: (k) => log.push(`step ${k.toFixed(3)}`),
    cancel: (k) => log.push(`cancel ${k.toFixed(3)}`),
  },
});

describe('P5-027 hold to use (a valve wheel)', () => {
  const dt = 1 / 60;
  it('runs to done after exactly its seconds of interact held on the same focus', () => {
    const log: string[] = [];
    const h = new HoldUse();
    const it = valve(log);
    expect(h.begin(it, [0, 0.6, 0])?.kind).toBe('start');
    let done = -1;
    for (let i = 1; i <= 200; i++) {
      const ev = h.step(dt, true, 'valve_a', [0, 0.6, 0]);
      if (ev?.kind === 'done') {
        done = i;
        break;
      }
    }
    // 3 s at 60 steps a second: the 180th step finishes it (not one step early).
    expect(done).toBe(180);
    expect(h.active).toBe(false);
    expect(log[0]).toBe('start');
    expect(log[log.length - 1]).toBe('step 1.000');
  });

  it('a let go, the focus moving off or the feet moving cancel it, and the next hold starts from 0', () => {
    for (const how of ['release', 'focus', 'move'] as const) {
      const log: string[] = [];
      const h = new HoldUse();
      const it = valve(log);
      h.begin(it, [0, 0.6, 0]);
      for (let i = 0; i < 90; i++) h.step(dt, true, 'valve_a', [0, 0.6, 0]);
      expect(h.k).toBeCloseTo(0.5, 3);
      const ev = how === 'release' ? h.step(dt, false, 'valve_a', [0, 0.6, 0]) : how === 'focus' ? h.step(dt, true, null, [0, 0.6, 0]) : h.step(dt, true, 'valve_a', [HOLD.moveCancel + 0.01, 0.6, 0]);
      expect(ev?.kind, how).toBe('cancel');
      expect(ev?.k, how).toBeCloseTo(0.5, 3);
      expect(log[log.length - 1], how).toBe('cancel 0.500');
      expect(h.active).toBe(false);
      expect(h.k).toBe(0);
      h.begin(it, [0, 0.6, 0]);
      h.step(dt, true, 'valve_a', [0, 0.6, 0]);
      expect(h.k).toBeCloseTo(dt / 3, 6);
    }
  });

  it('a small shuffle of the feet (under the cancel distance) keeps the hold', () => {
    const h = new HoldUse();
    h.begin(valve([]), [0, 0.6, 0]);
    expect(h.step(dt, true, 'valve_a', [HOLD.moveCancel - 0.02, 0.6, 0])?.kind).toBe('step');
  });

  it('an interactable without a hold does not start one', () => {
    const h = new HoldUse();
    expect(h.begin({ id: 'x', kind: 'lever', pos: [0, 0, 0], radius: 0.3, prompt: 'Pull' }, [0, 0, 0])).toBeNull();
    expect(h.active).toBe(false);
  });
});
