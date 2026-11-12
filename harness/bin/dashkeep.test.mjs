import { describe, it, expect } from 'vitest';
import { isHung, restartDelay } from './dashkeep.mjs';

describe('dashkeep helpers (P7-212)', () => {
  it('counts the dashboard as hung after 15 s without an answer', () => {
    expect(isHung(14000, 0)).toBe(false);
    expect(isHung(15000, 0)).toBe(true);
  });
  it('backs off when the child dies right after starting, resets after a healthy run', () => {
    expect(restartDelay(1000, 3000)).toBe(6000);
    expect(restartDelay(1000, 6000)).toBe(12000);
    expect(restartDelay(1000, 30000)).toBe(30000);
    expect(restartDelay(60000, 12000)).toBe(3000);
  });
});
