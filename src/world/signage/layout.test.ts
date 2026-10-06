import { describe, expect, it } from 'vitest';
import { fitLines, fitText, glyphs } from './layout';

describe('signage layout', () => {
  it('splits kana and kanji into glyphs', () => {
    expect(glyphs('ラーメン')).toEqual(['ラ', 'ー', 'メ', 'ン']);
  });
  it('fits horizontal text by width or height, whichever is tighter', () => {
    expect(fitText('居酒屋', 300, 200, 'h').size).toBe(100);
    expect(fitText('居酒屋', 900, 200, 'h').size).toBe(200);
  });
  it('fits vertical text by cell height', () => {
    expect(fitText('パチンコ', 100, 500, 'v').size).toBe(100);
    expect(fitText('パチンコ', 400, 500, 'v').size).toBe(125);
  });
  it('shares height between stacked lines', () => {
    expect(fitLines(['特売', '酒'], 1000, 400)).toEqual([200, 200]);
  });
});
