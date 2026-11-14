import { describe, expect, it } from 'vitest';
import { shouldShowRotate } from './rotatePrompt';

describe('shouldShowRotate', () => {
  it('shows on a touch device held upright', () => {
    expect(shouldShowRotate(true, 390, 844)).toBe(true);
    expect(shouldShowRotate(true, 768, 1024)).toBe(true);
  });
  it('hides in landscape and on a square window', () => {
    expect(shouldShowRotate(true, 844, 390)).toBe(false);
    expect(shouldShowRotate(true, 600, 600)).toBe(false);
  });
  it('never shows on a desktop, tall window or not', () => {
    expect(shouldShowRotate(false, 1280, 720)).toBe(false);
    expect(shouldShowRotate(false, 500, 900)).toBe(false);
  });
  it('ignores a zero sized window', () => {
    expect(shouldShowRotate(true, 0, 0)).toBe(false);
  });
});
