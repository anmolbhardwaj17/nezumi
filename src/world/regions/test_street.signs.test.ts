import { describe, expect, it } from 'vitest';
import { isKnownWord } from '../signage/words';
import { TEST_STREET_SIGNS } from './test_street.signs';

describe('test_street signs', () => {
  it('has 8 or more signs, each using only word-list text', () => {
    expect(TEST_STREET_SIGNS.length).toBeGreaterThanOrEqual(8);
    for (const s of TEST_STREET_SIGNS) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
  });
  it('has unique ids', () => {
    expect(new Set(TEST_STREET_SIGNS.map((s) => s.id)).size).toBe(TEST_STREET_SIGNS.length);
  });
});
