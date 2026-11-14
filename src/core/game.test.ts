import { describe, expect, it } from 'vitest';
import { Game } from './game';

describe('Game hold (P7-087)', () => {
  it('stops a running loop and gives it back on release', () => {
    const g = new Game();
    const seen: boolean[] = [];
    g.bus.on('pause:change', (e) => seen.push(e.paused));
    g.setHold(true);
    expect(g.loop.paused).toBe(true);
    g.setHold(false);
    expect(g.loop.paused).toBe(false);
    expect(seen).toEqual([true, false]);
  });
  it('keeps a game that was already paused paused', () => {
    const g = new Game();
    g.setPaused(true);
    g.setHold(true);
    g.setHold(false);
    expect(g.loop.paused).toBe(true);
  });
  it('ignores setPaused(false) during the hold and applies the last ask after it', () => {
    const g = new Game();
    g.setHold(true);
    g.setPaused(true);
    g.setPaused(false);
    expect(g.loop.paused).toBe(true);
    g.setHold(false);
    expect(g.loop.paused).toBe(false);
    g.setHold(true);
    g.setPaused(true); // a menu opened under the card
    g.setHold(false);
    expect(g.loop.paused).toBe(true);
  });
});
