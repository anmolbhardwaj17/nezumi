import { describe, expect, it } from 'vitest';
import { cardKeyart, chapterInfo, COMPLETE_KEYART, MISSION_KEYART, missionCardChapter } from './chapters';
import { KEYART_FRAMES } from '../ui/keyartFit';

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
  it('every complete card art is framed, so its box keeps the painting ratio (P7-250)', () => {
    for (const id of Object.values(COMPLETE_KEYART)) expect(KEYART_FRAMES[id], id).toBeDefined();
  });
  it('a chapter with no complete art keeps its own', () => {
    const ch2 = chapterInfo(2);
    if (!ch2) return;
    expect(cardKeyart(ch2, 'complete', () => true)).toBe(ch2.keyart);
  });
});

describe('P7-215 mission card art', () => {
  it('each mission with its own key art shows it on its card, framed', () => {
    for (const m of ['M20', 'M23', 'M30', 'M38', 'M40', 'M44', 'M46', 'M50']) {
      const art = MISSION_KEYART[m];
      expect(art, m).toBeDefined();
      expect(missionCardChapter(m)?.keyart).toBe(art);
      expect(KEYART_FRAMES[art as string], `${m} ${art} has a frame`).toBeDefined();
    }
  });
});
