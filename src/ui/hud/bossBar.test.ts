import { describe, expect, it } from 'vitest';
import { BOSS_BAR, bossBarBox } from './bossBar';

describe('boss bar placement (P5-025)', () => {
  it('centred at the top, at most 520 px, between the objective card and the status chips', () => {
    const b = bossBarBox(1600, 420, 1400, 90);
    expect(b.w).toBe(BOSS_BAR.maxW);
    expect(b.x).toBe((1600 - BOSS_BAR.maxW) / 2);
    expect(b.under).toBe(false);
    expect(b.x).toBeGreaterThanOrEqual(420 + BOSS_BAR.gap);
  });
  it('narrower when the card leaves less room, never over it', () => {
    const b = bossBarBox(1280, 446, 1100, 90);
    expect(b.w).toBeLessThan(BOSS_BAR.maxW);
    expect(b.w).toBeGreaterThanOrEqual(BOSS_BAR.minW);
    expect(b.x).toBeGreaterThanOrEqual(446 + BOSS_BAR.gap - 1);
    expect(b.x + b.w).toBeLessThanOrEqual(1100);
  });
  it('under the card on a narrow screen', () => {
    const b = bossBarBox(844, 446, 780, 120);
    expect(b.under).toBe(true);
    expect(b.y).toBeGreaterThan(120);
    expect(b.x + b.w).toBeLessThanOrEqual(844);
  });
  it('P7-347: on a phone the bar fills the gap between the card and the chips when it cannot be centred', () => {
    const b = bossBarBox(844, 268, 553, 120, BOSS_BAR.phoneMinW, true);
    expect(b.under).toBe(false);
    expect(b.y).toBe(BOSS_BAR.top);
    expect(b.x).toBeGreaterThanOrEqual(268 + BOSS_BAR.gap);
    expect(b.x + b.w).toBeLessThanOrEqual(553 - BOSS_BAR.gap);
    expect(b.w).toBeGreaterThanOrEqual(BOSS_BAR.phoneMinW);
  });
  it('P7-347: under the card only when even the gap is too small', () => {
    expect(bossBarBox(844, 268, 500, 120, BOSS_BAR.phoneMinW, true).under).toBe(true);
  });
});
