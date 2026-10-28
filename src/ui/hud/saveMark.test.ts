import { describe, expect, it } from 'vitest';
import { cornerSlot, SAVE_FADE_IN_MS, SAVE_HOLD_MS, SAVE_MARGIN, SAVE_TOTAL_MS, SAVE_WAIT_MS, saveFade, SaveMarkQueue } from './saveMark';

describe('saveFade (P4-083: in 0.2 s, held 2 s, out 0.4 s)', () => {
  it('fades in over 200 ms, holds at full, fades out over 400 ms, then is gone', () => {
    expect(saveFade(-1)).toBe(0);
    expect(saveFade(0)).toBe(0);
    expect(saveFade(100)).toBeCloseTo(0.5, 5);
    expect(saveFade(SAVE_FADE_IN_MS)).toBe(1);
    expect(saveFade(1200)).toBe(1);
    expect(saveFade(SAVE_FADE_IN_MS + SAVE_HOLD_MS)).toBe(1);
    expect(saveFade(SAVE_FADE_IN_MS + SAVE_HOLD_MS + 200)).toBeCloseTo(0.5, 5);
    expect(saveFade(SAVE_TOTAL_MS)).toBe(0);
    expect(SAVE_TOTAL_MS).toBe(2600);
    expect(saveFade(Number.NaN)).toBe(0);
  });
});

describe('cornerSlot', () => {
  const view = { w: 1280, h: 720 };
  const size = { w: 160, h: 46 };
  it('sits in the bottom right corner on the HUD margin', () => {
    const at = cornerSlot(size, view, []);
    expect(at).toEqual({ x: 1280 - SAVE_MARGIN - 160, y: 720 - SAVE_MARGIN - 46, lifted: false });
  });
  it('stays put when what it avoids is elsewhere (a centred subtitle box on a wide screen, the rat in the middle)', () => {
    const sub = { x0: 250, y0: 600, x1: 1030, y1: 700 };
    const rat = { x0: 560, y0: 330, x1: 720, y1: 450 };
    expect(cornerSlot(size, view, [sub, rat]).lifted).toBe(false);
  });
  it('moves straight up above a subtitle box that reaches the corner, and again above the rat if it is there', () => {
    const narrow = { w: 640, h: 720 };
    const sub = { x0: 16, y0: 600, x1: 624, y1: 700 };
    const a = cornerSlot(size, narrow, [sub]);
    expect(a.lifted).toBe(true);
    expect(a.y + size.h).toBeLessThanOrEqual(600 - 10);
    expect(a.x).toBe(640 - SAVE_MARGIN - 160);
    const rat = { x0: 400, y0: 470, x1: 560, y1: 580 };
    const b = cornerSlot(size, narrow, [sub, rat]);
    expect(b.y + size.h).toBeLessThanOrEqual(470 - 10);
  });
  it('never goes above the top margin', () => {
    const wall = { x0: 0, y0: 30, x1: 1280, y1: 720 };
    expect(cornerSlot(size, view, [wall]).y).toBe(SAVE_MARGIN);
  });
});

describe('SaveMarkQueue (P4-082: a checkpoint mark that waits for a dialogue, M17 lesson)', () => {
  it('shows at once without markAfter', () => {
    const q = new SaveMarkQueue();
    expect(q.checkpoint(1, 2, undefined, 0)).toEqual({ n: 1, total: 2 });
    expect(q.waitingFor).toBeNull();
  });

  it('holds until that dialogue ends (other dialogues do not release it)', () => {
    const q = new SaveMarkQueue();
    expect(q.checkpoint(2, 2, 'M17_fight_hint', 1000)).toBeNull();
    expect(q.waitingFor).toBe('M17_fight_hint');
    expect(q.dialogueEnd('M17_fight_open')).toBeNull();
    expect(q.tick(1000 + SAVE_WAIT_MS - 1)).toBeNull();
    expect(q.dialogueEnd('M17_fight_hint')).toEqual({ n: 2, total: 2 });
    expect(q.waitingFor).toBeNull();
    expect(q.dialogueEnd('M17_fight_hint')).toBeNull();
  });

  it('shows after SAVE_WAIT_MS at the latest, and a fail or restart drops it', () => {
    const q = new SaveMarkQueue();
    q.checkpoint(1, 3, 'never_ends', 0);
    expect(q.tick(SAVE_WAIT_MS)).toEqual({ n: 1, total: 3 });
    q.checkpoint(1, 3, 'never_ends', 0);
    q.drop();
    expect(q.tick(SAVE_WAIT_MS * 2)).toBeNull();
  });
});
