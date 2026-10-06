import data from '../../data/signage/words.json';

/** One curated signage word. Only text from this list may appear on in-game signs. */
export interface SignWord {
  jp: string;
  romaji: string;
  meaning: string;
  use: string;
}

export const WORDS: readonly SignWord[] = data.words;

const BY_JP = new Map<string, SignWord>(WORDS.map((w) => [w.jp, w]));

export function getWord(jp: string): SignWord | undefined {
  return BY_JP.get(jp);
}

export function isKnownWord(jp: string): boolean {
  return BY_JP.has(jp);
}

/** Every distinct character used by the word list (for font preloading and glyph coverage tests). */
export function wordListChars(): string {
  return [...new Set(WORDS.flatMap((w) => [...w.jp]))].join('');
}
