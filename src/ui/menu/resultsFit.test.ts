import { describe, expect, it } from 'vitest';
import { resultsLevel, resultsShort, resultsStack, textScaleOf } from './resultsFit';

describe('results fit (P7-422, P7-411)', () => {
  it('stacks the cards under the panel only on an upright narrow window with cards', () => {
    expect(resultsStack({ w: 390, h: 844, k: 1, cards: 3 })).toBe(true);
    expect(resultsStack({ w: 390, h: 844, k: 1, cards: 0 })).toBe(false);
    expect(resultsStack({ w: 844, h: 390, k: 1.5, cards: 3 })).toBe(false);
    expect(resultsStack({ w: 820, h: 1180, k: 1, cards: 2 })).toBe(false);
    expect(resultsStack({ w: 820, h: 1180, k: 1.5, cards: 2 })).toBe(true);
  });
  it('takes the short layout on a phone on its side, else the first measured layout that fits', () => {
    expect(resultsShort({ w: 844, h: 390, k: 1, cards: 3 })).toBe(true);
    expect(resultsShort({ w: 844, h: 390, k: 1.5, cards: 3 })).toBe(true);
    expect(resultsShort({ w: 1280, h: 720, k: 1.5, cards: 3 })).toBe(false);
    expect(resultsLevel({ w: 844, h: 390, k: 1, cards: 3 }, null, null)).toBe(2);
    expect(resultsLevel({ w: 1280, h: 720, k: 1, cards: 3 }, false, null)).toBe(0);
    expect(resultsLevel({ w: 1280, h: 720, k: 1.5, cards: 3 }, true, false)).toBe(1);
    expect(resultsLevel({ w: 390, h: 844, k: 1.5, cards: 3 }, true, true)).toBe(2);
  });
  it('reads the text scale from data-ui-text', () => {
    expect(textScaleOf({ dataset: {} })).toBe(1);
    expect(textScaleOf({ dataset: { uiText: '150' } })).toBe(1.5);
    expect(textScaleOf({ dataset: { uiText: 'x' } })).toBe(1);
  });
});
