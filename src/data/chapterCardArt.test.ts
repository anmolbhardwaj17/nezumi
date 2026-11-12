import { describe, expect, it } from 'vitest';
import { cardKeyart, chapterInfo, COMPLETE_KEYART } from './chapters';

describe('P7-191 chapter complete card art', () => {
  const ch1 = chapterInfo(1);
  it('Chapter 1 complete has its own art id, used once its file is delivered', () => {
    expect(ch1).not.toBeNull();
    if (!ch1) return;
    expect(COMPLETE_KEYART[1]).toBe('keyart_ch1_complete');
    expect(cardKeyart(ch1, 'complete', () => true)).toBe('keyart_ch1_complete');
    expect(cardKeyart(ch1, 'complete', () => false)).toBe('keyart_chapter1');
    expect(cardKeyart(ch1, 'start', () => true)).toBe('keyart_chapter1');
  });
  it('a chapter with no complete art keeps its own', () => {
    const ch2 = chapterInfo(2);
    if (!ch2) return;
    expect(cardKeyart(ch2, 'complete', () => true)).toBe(ch2.keyart);
  });
});
