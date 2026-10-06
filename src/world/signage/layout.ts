/** Pure text layout helpers for sign textures (no DOM, covered by vitest). */

export type Orientation = 'h' | 'v';

/** The long vowel mark is drawn as a bar in vertical text, so layout treats it separately. */
export const LONG_VOWEL = 'ー';

export function glyphs(text: string): string[] {
  return [...text];
}

export interface TextFit {
  /** Font size in pixels. */
  size: number;
  /** Advance per glyph along the text direction (vertical: cell height; horizontal: unused for CJK, em width). */
  advance: number;
}

/**
 * Largest font size that fits `text` in a box. CJK glyphs are square (1 em advance). Horizontal text uses the
 * measured width when given (mixed Latin), else `count * size`.
 */
export function fitText(text: string, boxW: number, boxH: number, orientation: Orientation, measuredEm?: number): TextFit {
  const n = Math.max(1, glyphs(text).length);
  if (orientation === 'v') {
    const size = Math.min(boxW, boxH / n);
    return { size, advance: size };
  }
  const em = measuredEm ?? n;
  const size = Math.min(boxH, boxW / Math.max(1, em));
  return { size, advance: size };
}

/** Splits a multi-line block into per-line fit sizes sharing one box (lines stack in the box height). */
export function fitLines(lines: readonly string[], boxW: number, boxH: number): number[] {
  const each = boxH / Math.max(1, lines.length);
  return lines.map((l) => fitText(l, boxW, each, 'h').size);
}
