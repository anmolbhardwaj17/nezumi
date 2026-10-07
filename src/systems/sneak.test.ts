import { describe, expect, it } from 'vitest';
import { nextSneak } from './sneak';

describe('nextSneak', () => {
  it('held mode follows the button', () => {
    expect(nextSneak(false, true, true, false)).toBe(true);
    expect(nextSneak(true, false, false, false)).toBe(false);
  });
  it('toggle mode flips on press and ignores holding', () => {
    let s = false;
    s = nextSneak(s, true, true, true);
    expect(s).toBe(true);
    s = nextSneak(s, true, false, true);
    expect(s).toBe(true);
    s = nextSneak(s, false, false, true);
    expect(s).toBe(true);
    s = nextSneak(s, true, true, true);
    expect(s).toBe(false);
  });
  it('turning toggle off drops back to the held state', () => {
    expect(nextSneak(true, false, false, false)).toBe(false);
  });
});
