import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { WORDS, getWord, isKnownWord, wordListChars } from './words';

/** Reads the set of code points covered by a WOFF (v1) font's cmap (formats 4 and 12). */
function woffCodepoints(file: string): Set<number> {
  const bytes = new Uint8Array(fs.readFileSync(file));
  const b = new DataView(bytes.buffer);
  const numTables = b.getUint16(12);
  let cmap: DataView | null = null;
  for (let i = 0; i < numTables; i++) {
    const o = 44 + i * 20;
    const tag = String.fromCharCode(b.getUint8(o), b.getUint8(o + 1), b.getUint8(o + 2), b.getUint8(o + 3));
    if (tag !== 'cmap') continue;
    const off = b.getUint32(o + 4);
    const compLen = b.getUint32(o + 8);
    const origLen = b.getUint32(o + 12);
    const raw = bytes.slice(off, off + compLen);
    const data = compLen < origLen ? new Uint8Array(zlib.inflateSync(raw)) : raw;
    cmap = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  if (!cmap) throw new Error('no cmap');
  const out = new Set<number>();
  const n = cmap.getUint16(2);
  for (let i = 0; i < n; i++) {
    const so = cmap.getUint32(4 + i * 8 + 4);
    const fmt = cmap.getUint16(so);
    if (fmt === 12) {
      const groups = cmap.getUint32(so + 12);
      for (let g = 0; g < groups; g++) {
        const s = cmap.getUint32(so + 16 + g * 12);
        const e = cmap.getUint32(so + 20 + g * 12);
        for (let c = s; c <= e; c++) out.add(c);
      }
    } else if (fmt === 4) {
      const segX2 = cmap.getUint16(so + 6);
      const endO = so + 14;
      const startO = endO + segX2 + 2;
      const deltaO = startO + segX2;
      const rangeO = deltaO + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = cmap.getUint16(endO + s * 2);
        const start = cmap.getUint16(startO + s * 2);
        const ro = cmap.getUint16(rangeO + s * 2);
        for (let c = start; c <= end && c < 0xffff; c++) {
          if (ro === 0) out.add(c);
          else if (cmap.getUint16(rangeO + s * 2 + ro + (c - start) * 2) !== 0) out.add(c);
        }
      }
    }
  }
  return out;
}

describe('signage word list', () => {
  it('has 60+ entries with all fields', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(60);
    for (const w of WORDS) {
      expect(w.jp.length, w.jp).toBeGreaterThan(0);
      expect(w.romaji.length, w.jp).toBeGreaterThan(0);
      expect(w.meaning.length, w.jp).toBeGreaterThan(0);
      expect(w.use.length, w.jp).toBeGreaterThan(0);
    }
  });
  it('has no duplicate words and only Japanese characters', () => {
    expect(new Set(WORDS.map((w) => w.jp)).size).toBe(WORDS.length);
    for (const w of WORDS) expect(w.jp).toMatch(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u);
  });
  it('contains the words the brief names', () => {
    for (const j of ['ラーメン', '営業中', '準備中', '居酒屋', '焼き鳥', 'パチンコ', '交番', '酒', '薬', '本日休業', '立入禁止']) expect(isKnownWord(j), j).toBe(true);
    // P2B-027: the shop's name, for its noren (covered by the font check below like every word).
    expect(getWord('ほたる')?.romaji).toBe('hotaru');
    expect(getWord('交番')?.meaning).toBe('police box');
  });
  it('every character is covered by the bundled Noto Sans JP 700 font (no tofu)', () => {
    const cps = woffCodepoints(path.resolve('node_modules/@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-700-normal.woff'));
    const missing = [...wordListChars()].filter((c) => !cps.has(c.codePointAt(0) ?? 0));
    expect(missing).toEqual([]);
  });
});
