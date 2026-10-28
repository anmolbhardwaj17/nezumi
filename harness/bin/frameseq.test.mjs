import { describe, it, expect } from 'vitest';
import { judgeTicks, phaseAt, phaseClass, resample } from './frameseq.mjs';

// P4-071: the transition frame sequences (one frame every 150 ms) and their judge.
const T0 = 1_700_000_000;
const frame = (ms, black = false) => ({ t: T0 + ms / 1000, black });

describe('frameseq', () => {
  it('maps page phases to judge classes', () => {
    expect(phaseClass('loading')).toBe('loading');
    expect(phaseClass('results')).toBe('card');
    expect(phaseClass('card')).toBe('card');
    expect(phaseClass('beat')).toBe('play');
    expect(phaseClass('cutscene')).toBe('play');
    expect(phaseClass('play')).toBe('play');
  });

  it('finds the phase at a wall time', () => {
    const ph = [{ w: 1000, phase: 'play' }, { w: 2000, phase: 'beat' }, { w: 3000, phase: 'results' }];
    expect(phaseAt(ph, 500)).toBe('play');
    expect(phaseAt(ph, 2000)).toBe('beat');
    expect(phaseAt(ph, 2999)).toBe('beat');
    expect(phaseAt(ph, 9000)).toBe('results');
    expect(phaseAt([], 1)).toBe('play');
  });

  it('resamples to one tick every 150 ms with the frame on screen and its age', () => {
    const frames = [frame(0), frame(100), frame(400), frame(1000)];
    const ticks = resample(frames, T0 + 0.95, 150);
    expect(ticks.map((k) => k.ms)).toEqual([0, 150, 300, 450, 600, 750, 900]);
    expect(ticks.map((k) => k.index)).toEqual([0, 1, 1, 2, 2, 2, 2]);
    expect(ticks[2].staleMs).toBe(200);
    expect(ticks[5].staleMs).toBe(350);
  });

  it('passes a short dip to black and fails a long one outside the loading screen', () => {
    const short = resample([frame(0), frame(150, true), frame(450), frame(900)], T0 + 0.9, 150);
    expect(judgeTicks(short).longestBlackMs).toBe(300);
    expect(judgeTicks(short).ok).toBe(true);
    const long = resample([frame(0), frame(150, true), frame(250, true), frame(400, true), frame(550, true), frame(700, true), frame(900)], T0 + 0.9, 150);
    const j = judgeTicks(long);
    expect(j.ok).toBe(false);
    expect(j.longestBlackMs).toBe(750);
  });

  it('allows black and a still picture under the loading screen, a still card, and fails a frozen game', () => {
    const frames = [frame(0), frame(100, true), frame(1500), frame(1600), frame(2600)];
    const phases = [{ w: (T0 + 0.05) * 1000, phase: 'loading' }, { w: (T0 + 1.55) * 1000, phase: 'results' }, { w: (T0 + 2.58) * 1000, phase: 'play' }];
    const ok = judgeTicks(resample(frames, T0 + 2.6, 150, phases));
    expect(ok.ok).toBe(true);
    const frozenPhases = [{ w: (T0 + 0.05) * 1000, phase: 'loading' }, { w: (T0 + 1.55) * 1000, phase: 'play' }];
    const bad = judgeTicks(resample(frames, T0 + 2.6, 150, frozenPhases));
    expect(bad.ok).toBe(false);
    expect(bad.frozenMs).toBeGreaterThan(500);
    expect(bad.phases.map((p) => p.phase)).toEqual(['loading', 'play']);
  });
});
