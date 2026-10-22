import { isKnownWord } from '../world/signage/words';
import type { TextCard } from './chapterCard';

/** The card's Japanese line (CH3.json `cards.flashback.ja`); drawn only while the signage word list knows it. */
const FLASHBACK_JA = '三十年前';

/**
 * P4-010: the "Thirty years ago" card at the start of a flashback (a mission in the `past` era: M24, M28), in the chapter
 * card style with a sepia tint (`.kind-flashback` in styles.css). The words are CH3.json `cards.flashback` (kept here so the
 * main bundle does not pull the chapter's dialogue file; `flashbackCard.test.ts` keeps the two equal). The art is
 * `keyart_flashback` (the ink placeholder until Anmol's file arrives).
 */
export const FLASHBACK_CARD: TextCard = {
  id: 'CH3_card_flashback',
  kicker: '',
  ja: isKnownWord(FLASHBACK_JA) ? FLASHBACK_JA : null,
  en: 'Thirty years ago',
  keyart: 'keyart_flashback',
  cls: 'kind-flashback',
};
