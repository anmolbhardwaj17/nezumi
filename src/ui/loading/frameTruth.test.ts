import { describe, expect, it } from 'vitest';
import { COVER_FULL, FrameTruthLog, coverOf, frameVerdict } from './frameTruth';

// P7-249: what each drawn frame showed around a load.
describe('frameTruth', () => {
  it('stacks cover opacities', () => {
    expect(coverOf([])).toBe(0);
    expect(coverOf([1, 0])).toBe(1);
    expect(coverOf([0.5, 0.5])).toBeCloseTo(0.75);
    expect(coverOf([Number.NaN, 2, -1])).toBe(1);
  });

  it('judges a frame', () => {
    expect(frameVerdict({ content: 'placeholder', finished: false, cover: COVER_FULL })).toBe('covered');
    expect(frameVerdict({ content: 'placeholder', finished: false, cover: 0.4 })).toBe('halfBuilt');
    expect(frameVerdict({ content: 'scene', finished: false, cover: 0 })).toBe('halfBuilt');
    expect(frameVerdict({ content: 'scene', finished: true, cover: 0.2 })).toBe('scene');
    expect(frameVerdict({ content: 'blank', finished: false, cover: 0 })).toBe('blank');
  });

  it('keeps a ring and judges frames since a time', () => {
    const log = new FrameTruthLog(3);
    log.note({ w: 1, content: 'blank', scene: 0, finished: false, cover: 0 });
    log.note({ w: 2, content: 'placeholder', scene: 1, finished: false, cover: 0.2 });
    log.note({ w: 3, content: 'placeholder', scene: 1, finished: false, cover: 1 });
    log.note({ w: 4, content: 'scene', scene: 2, finished: true, cover: 0 });
    expect(log.since().map((f) => f.w)).toEqual([2, 3, 4]);
    const j = log.judge(2);
    expect(j.counts).toEqual({ covered: 1, blank: 0, scene: 1, halfBuilt: 1 });
    expect(j.bad.map((f) => f.w)).toEqual([2]);
    expect(log.judge(3).bad).toEqual([]);
    log.clear();
    expect(log.since()).toEqual([]);
  });
});
