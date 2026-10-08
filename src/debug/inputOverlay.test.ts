import { describe, expect, it } from 'vitest';
import { inputOverlayWanted } from './inputOverlay';

describe('debug input overlay visibility (P2-045)', () => {
  it('shows in the interactive dev build', () => {
    expect(inputOverlayWanted('?debug=1', false)).toBe(true);
  });
  it('hides on verify pages and any automated (webdriver) page', () => {
    expect(inputOverlayWanted('?debug=1&verify=1', false)).toBe(false);
    expect(inputOverlayWanted('?debug=1', true)).toBe(false);
    expect(inputOverlayWanted('?debug=1&verify=1&quality=high', true)).toBe(false);
  });
  it('input=1 opts in (scenario showInput, shoot --show-input), input=0 opts out', () => {
    expect(inputOverlayWanted('?debug=1&verify=1&input=1', true)).toBe(true);
    expect(inputOverlayWanted('?debug=1&input=true', true)).toBe(true);
    expect(inputOverlayWanted('?debug=1&input=0', false)).toBe(false);
  });
});
