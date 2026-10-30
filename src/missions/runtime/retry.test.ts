import { describe, expect, it } from 'vitest';
import { catchToast, countsAsCaught, failKind, failToast, holdFor, humanName, RETRY_TIMING, retryInfo, type Captor } from './retry';

describe('caught flow rules (P2-113)', () => {
  it('names each fail reason in the toast', () => {
    expect(failToast('caught')).toBe('Caught');
    expect(failToast('capsule_seen')).toBe('Seen with the capsule');
    expect(failToast('timer clock ran out')).toBe('Out of time');
    expect(failToast('knockout')).toBe('Knocked out');
    expect(failToast('debug')).toBe('Mission failed');
    // P3-031: M16 with every pup taken.
    expect(failToast('pups_lost')).toBe('The van took every pup');
    expect(countsAsCaught('pups_lost')).toBe(false);
    // P3-035: M20's thief got away.
    expect(failToast('thief_lost')).toBe('Lost him');
    expect(failToast('sign_early')).toBe('Too soon. He was not under it');
    expect(countsAsCaught('thief_lost')).toBe(false);
    expect(failKind('timer m05_clock ran out')).toBe('timer');
    // P4-013: a tail's fails (M27).
    expect(failToast('tail_lost')).toBe('Lost him');
    expect(failToast('tail_seen')).toBe('Seen');
    expect(countsAsCaught('tail_lost')).toBe(false);
    expect(countsAsCaught('tail_seen')).toBe(false);
    // P4-032: M28's flood clock with pups left.
    expect(failToast('water_took')).toBe('The water took them');
    expect(failKind('water_took')).toBe('water_took');
    expect(countsAsCaught('water_took')).toBe(false);
  });

  it('counts only a human catching the rat as a catch', () => {
    expect(countsAsCaught('caught')).toBe(true);
    expect(countsAsCaught('capsule_seen')).toBe(true);
    expect(countsAsCaught('knockout')).toBe(false);
    expect(countsAsCaught('timer x ran out')).toBe(false);
  });

  it('keeps the timeline inside the design limits', () => {
    expect(RETRY_TIMING.fadeOutMs).toBeGreaterThanOrEqual(300);
    expect(RETRY_TIMING.fadeOutMs).toBeLessThanOrEqual(600);
    // Hold and fade leave at least 1 s of the 2 s budget for the checkpoint reload.
    expect(RETRY_TIMING.holdMs + RETRY_TIMING.fadeOutMs).toBeLessThanOrEqual(RETRY_TIMING.budgetMs - 1000);
    // P5-054: the catch cam replaces the hold (0.5 to 0.8 s) and still leaves 1 s for the reload.
    expect(RETRY_TIMING.catchCamMs).toBeGreaterThanOrEqual(500);
    expect(RETRY_TIMING.catchCamMs).toBeLessThanOrEqual(800);
    expect(RETRY_TIMING.catchCamMs + RETRY_TIMING.fadeOutMs).toBeLessThanOrEqual(RETRY_TIMING.budgetMs - 1000);
    expect(holdFor('knockout')).toBe(0);
    expect(retryInfo('caught')).toEqual({ reason: 'caught', text: 'Caught', holdMs: RETRY_TIMING.holdMs });
  });
});

describe('who caught you (P5-054)', () => {
  const cook = (o: Partial<Captor> = {}): Captor => ({ id: 'cook', kind: 'human', name: humanName('night_cook'), ...o });
  it('names the captor and the cause per kind', () => {
    expect(catchToast('caught', cook({ via: 'sight' }))).toBe('The cook saw you');
    expect(catchToast('caught', cook())).toBe('The cook saw you');
    expect(catchToast('caught', cook({ via: 'noise', surface: 'tile' }))).toBe('Too loud on tile. The cook heard you');
    expect(catchToast('caught', cook({ via: 'noise', surface: null }))).toBe('The cook heard you');
    expect(catchToast('caught', { id: 'mori', kind: 'human', name: humanName('mori'), via: 'found' })).toBe('Mori found you');
    expect(catchToast('caught', { id: 'shiro', kind: 'shiro', name: 'Shiro' })).toBe('Shiro pounced');
    expect(catchToast('caught', { id: 'alley_cat', kind: 'cat', name: 'The cat' })).toBe('The cat pounced');
    expect(catchToast('caught', { id: 'cam', kind: 'camera', name: 'The camera' })).toBe('The camera saw you');
    expect(catchToast('caught', { id: 'cage', kind: 'trap', name: 'The trap' })).toBe('The trap snapped shut');
  });
  it('says what saw the capsule', () => {
    expect(catchToast('capsule_seen', cook({ via: 'sight' }))).toBe('The cook saw you with the capsule');
    expect(catchToast('capsule_seen', cook({ via: 'noise', surface: 'metal' }))).toBe('The cook heard you with the capsule');
    expect(catchToast('capsule_seen', { id: 'm11_cctv', kind: 'camera', name: 'The camera' })).toBe('The camera saw you with the capsule');
  });
  it('keeps the plain text without a captor and for fails that are not catches', () => {
    expect(catchToast('caught', null)).toBe('Caught');
    expect(catchToast('capsule_seen', undefined)).toBe('Seen with the capsule');
    expect(catchToast('knockout', cook())).toBe('Knocked out');
    expect(catchToast('timer x ran out', cook())).toBe('Out of time');
    expect(humanName('nobody_known')).toBe('Someone');
    expect(humanName(null)).toBe('Someone');
  });
  it('hands the flow the captor only for a catch', () => {
    expect(retryInfo('caught', undefined, cook({ via: 'sight' }))).toEqual({ reason: 'caught', text: 'The cook saw you', holdMs: RETRY_TIMING.holdMs, captor: { id: 'cook', kind: 'human', name: 'The cook' } });
    expect(retryInfo('knockout', undefined, cook()).captor).toBeUndefined();
  });
});
