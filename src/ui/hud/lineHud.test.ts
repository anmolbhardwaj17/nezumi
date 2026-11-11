import { describe, expect, it } from 'vitest';
import { parsePromptText } from '../glyphs/promptText';
import { LINE_ROWS, lineHudMode } from './lineHud';

describe('line strip (P7-172)', () => {
  it('shows on a swing cord or hook and on a zip line only', () => {
    expect(lineHudMode('swing')).toBe('swing');
    expect(lineHudMode('zip')).toBe('zip');
    for (const m of ['ground', 'air', 'climb', 'hang', null, undefined]) expect(lineHudMode(m)).toBeNull();
  });

  it('names the real controls of the swing (stick pumps, sprint up, sneak down, jump lets go) with glyph tokens', () => {
    const actions = (text: string): string[] => parsePromptText(text).flatMap((p) => ('action' in p ? [p.action] : []));
    expect(LINE_ROWS.swing.map((r) => [r.id, actions(r.text)])).toEqual([
      ['pump', ['move']],
      ['up', ['sprint']],
      ['down', ['sneak']],
      ['release', ['jump']],
    ]);
    expect(LINE_ROWS.zip.map((r) => actions(r.text))).toEqual([['jump']]);
  });
});
