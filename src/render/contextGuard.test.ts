import { describe, expect, it } from 'vitest';
import { GfxRecovery, NOTE_AFTER_MS, NOTE_BACK, NOTE_FAILED, NOTE_LOST, RESTORE_WAIT_MS } from './contextGuard';

describe('GfxRecovery (P7-227)', () => {
  it('shows the note while the context is lost and a short "restored" after, then nothing', () => {
    const g = new GfxRecovery();
    expect(g.tick(0, () => true)).toEqual({ note: null, reload: false });
    g.lost(100);
    expect(g.tick(600, () => true)).toEqual({ note: NOTE_LOST, reload: false });
    g.restored(1500);
    expect(g.tick(1600, () => true)).toEqual({ note: NOTE_BACK, reload: false });
    expect(g.tick(1500 + NOTE_AFTER_MS, () => true)).toEqual({ note: null, reload: false });
    expect(g.phase).toBe('ok');
    expect(g.log).toEqual([{ lostAt: 100, restoredAt: 1500, result: 'restored' }]);
  });

  it('asks for one reload from the save when the context does not come back in time', () => {
    const g = new GfxRecovery();
    g.lost(0);
    expect(g.tick(RESTORE_WAIT_MS - 1, () => true).reload).toBe(false);
    expect(g.tick(RESTORE_WAIT_MS, () => true)).toEqual({ note: NOTE_LOST, reload: true });
    expect(g.tick(RESTORE_WAIT_MS + 500, () => true).reload).toBe(false);
    expect(g.log.at(-1)?.result).toBe('reload');
  });

  it('says to reload by hand when a reload already ran in the last minute (no reload loop)', () => {
    const g = new GfxRecovery();
    g.lost(0);
    expect(g.tick(RESTORE_WAIT_MS, () => false)).toEqual({ note: NOTE_FAILED, reload: false });
    expect(g.tick(RESTORE_WAIT_MS + 5000, () => false)).toEqual({ note: NOTE_FAILED, reload: false });
    expect(g.log.at(-1)?.result).toBe('gave up');
    // A late restore still brings the game back.
    g.restored(RESTORE_WAIT_MS + 6000);
    expect(g.tick(RESTORE_WAIT_MS + 6100, () => false).note).toBe(NOTE_BACK);
  });
});
