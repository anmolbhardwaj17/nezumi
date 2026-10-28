import { describe, expect, it } from 'vitest';
import { END_BEAT, endBeatTimes } from './endBeat';

// P4-071: the end beat's timing (the title after the camera starts or the black lifts, the card after the title reads).
describe('endBeatTimes', () => {
  it('plays the title while the camera eases, then the card', () => {
    const t = endBeatTimes({ fromBlack: false, reduced: false });
    expect(t.liftMs).toBe(0);
    expect(t.titleAt).toBe(END_BEAT.titleAtMs);
    expect(t.titleAt).toBeLessThan(END_BEAT.cameraMs);
    // The title is fully up for at least 0.9 s before the card starts to come in.
    expect(t.cardAt - (t.titleAt + t.titleIn)).toBeGreaterThanOrEqual(900);
    expect(t.cardAt).toBeGreaterThanOrEqual(END_BEAT.cameraMs);
    expect(t.end).toBe(t.cardAt + Math.max(t.cardIn, t.titleOut));
    // The whole beat stays short: the player is waiting for the card.
    expect(t.end).toBeLessThanOrEqual(2600);
  });

  it('from black waits for the black to lift before the title', () => {
    const t = endBeatTimes({ fromBlack: true, reduced: false });
    expect(t.liftMs).toBe(END_BEAT.fromBlackMs);
    expect(t.titleAt).toBeGreaterThanOrEqual(t.liftMs);
    expect(t.cardAt - (t.titleAt + t.titleIn)).toBeGreaterThanOrEqual(900);
    expect(t.end).toBeLessThanOrEqual(2700);
  });

  it('reduced motion cuts: no fades, a short hold', () => {
    const t = endBeatTimes({ fromBlack: true, reduced: true });
    expect(t.titleIn).toBe(0);
    expect(t.cardIn).toBe(0);
    expect(t.liftMs).toBe(0);
    expect(t.cardAt).toBe(END_BEAT.reducedHoldMs);
  });
});
