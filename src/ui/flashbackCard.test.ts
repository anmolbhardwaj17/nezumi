import { describe, expect, it } from 'vitest';
import ch3 from '../data/dialogue/CH3.json';
import { Image_IDS } from '../assets/ids.generated';
import { isKnownWord } from '../world/signage/words';
import { speakerName } from './dialogue/subtitles';
import { portraitIdFor } from './dialogue/portraits';
import { FLASHBACK_CARD } from './flashbackCard';

describe('flashback presentation (P4-010)', () => {
  it('the card says what CH3.json cards.flashback says, its kanji from the word list', () => {
    const card = (ch3 as { cards: { flashback: { id: string; en: string; ja: string } } }).cards.flashback;
    expect(FLASHBACK_CARD.id).toBe(card.id);
    expect(FLASHBACK_CARD.en).toBe(card.en);
    expect(FLASHBACK_CARD.ja).toBe(card.ja);
    expect(isKnownWord(card.ja)).toBe(true);
    expect((Image_IDS as readonly string[]).includes(FLASHBACK_CARD.keyart)).toBe(true);
  });

  it('young Tetsu is named Young Tetsu with his own portrait; old Tetsu narrates as Tetsu', () => {
    expect(speakerName('young_tetsu')).toBe('Young Tetsu');
    expect(speakerName('tetsu')).toBe('Tetsu');
    expect(portraitIdFor('young_tetsu')).toBe('portrait_young_tetsu');
    expect(portraitIdFor('tetsu')).toBe('portrait_tetsu');
  });
});
