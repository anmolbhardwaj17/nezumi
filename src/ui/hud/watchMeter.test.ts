import { describe, expect, it } from 'vitest';
import type { CountWhy } from '../../actors/ai/guard';
import { STIR_OPEN, watchBand, watchHud, watchLabel, WATCH_RANGE, type WatchSource } from './watchMeter';

// P5-074: the watch meter reads the nearest man counting money near the rat: head down (green, "Head down, counting") or up,
// with why (his glance amber, heard or seen red), and the seconds to the change.
const man = (id: string, pos: [number, number, number], eyesDown: boolean, why: CountWhy, left = 4): WatchSource => ({
  id,
  pos,
  counting: { eyesDown, why, left },
});

describe('watch meter (P5-074)', () => {
  it('shows the nearest counting man within range, none for others or far ones', () => {
    const feet: [number, number, number] = [0, 1.8, 0];
    expect(watchHud([], feet)).toBeNull();
    expect(watchHud([{ id: 'staff', pos: [1, 0, 0] }], feet)).toBeNull();
    expect(watchHud([man('far', [WATCH_RANGE + 0.5, 0, 0], true, null)], feet)).toBeNull();
    const w = watchHud([man('a', [3, 0, 0], true, null), man('b', [1, 0, 1], false, 'glance', 2.2)], feet);
    expect(w).toEqual({ id: 'b', phase: 'up', why: 'glance', left: 2.2, open: 1, stir: false });
    expect(watchHud([man('a', [1, 0, 0], true, null)], null)).toBeNull();
  });

  it('head down only while his eyes are on the cash with nothing stirring him', () => {
    const feet: [number, number, number] = [0, 0.72, 0];
    expect(watchHud([man('a', [1, 0, 0], true, null)], feet)?.phase).toBe('down');
    expect(watchHud([man('a', [1, 0, 0], false, 'heard')], feet)).toMatchObject({ phase: 'up', why: 'heard' });
    expect(watchHud([man('a', [1, 0, 0], true, 'seen')], feet)).toMatchObject({ phase: 'up', why: 'seen' });
  });

  it('words and bands name the state and the reason, never colour alone', () => {
    expect(watchLabel({ phase: 'down', why: null }).label).toBe('Head down, counting');
    expect(watchLabel({ phase: 'up', why: 'glance' }).label).toBe('Looking up');
    expect(watchLabel({ phase: 'up', why: 'heard' }).label).toBe('He heard you');
    expect(watchLabel({ phase: 'up', why: 'seen' }).label).toBe('He saw you');
    expect(watchBand({ phase: 'down', why: null })).toBe('green');
    expect(watchBand({ phase: 'up', why: 'glance' })).toBe('amber');
    expect(watchBand({ phase: 'up', why: 'heard' })).toBe('red');
    expect(watchBand({ phase: 'up', why: 'seen' })).toBe('red');
    for (const w of [{ phase: 'down', why: null }, { phase: 'up', why: 'glance' }, { phase: 'up', why: 'heard' }, { phase: 'up', why: 'seen' }] as const) {
      const l = watchLabel(w);
      expect(`${l.label} ${l.sub}`).not.toMatch(/—/);
    }
  });

  it('P7-294: the eye opens with his head (a slit as he stirs), amber words for the stir', () => {
    const feet: [number, number, number] = [0, 0.72, 0];
    const src = (lift: number, eyesDown: boolean, why: CountWhy, scan: { phase: string; beat: number } | null): WatchSource => ({ id: 'a', pos: [1, 0, 0], counting: { eyesDown, why, left: 0.6, lift }, scan });
    expect(watchHud([src(0, true, null, { phase: 'count', beat: 0 })], feet)).toMatchObject({ phase: 'down', open: 0, stir: false });
    const stir = watchHud([src(0, true, null, { phase: 'beat', beat: 1 })], feet);
    expect(stir).toMatchObject({ phase: 'down', open: STIR_OPEN, stir: true });
    expect(watchBand({ phase: 'down', why: null, stir: true })).toBe('amber');
    expect(watchLabel({ phase: 'down', why: null, stir: true }).label).toBe('About to look up');
    expect(watchHud([src(0.8, false, 'glance', { phase: 'look', beat: 0 })], feet)).toMatchObject({ phase: 'up', open: 0.8 });
    // His head still coming up: the eye is never shown shut while the meter says he looks.
    expect(watchHud([src(0.05, false, 'glance', { phase: 'look', beat: 0 })], feet)?.open).toBeGreaterThanOrEqual(0.35);
  });
});
