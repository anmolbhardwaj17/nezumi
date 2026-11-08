import { describe, expect, it } from 'vitest';
import { BOT_PROFILES } from './gonzoBot';
import { deckRoll, newShiroMem, rollTime, segNear, shiroBotTick, type ShiroSeen, type ShiroView } from './shiroBot';

const shiro = (o: Partial<ShiroSeen> = {}): ShiroSeen => ({ pos: [14.6, 0, 2.2], act: 'idle', phase: 'hold', t: 0, aim: null, pin: null, ...o });
const view = (o: Partial<ShiroView> = {}): ShiroView => ({
  t: 10,
  pos: [14.6, 0, 3.0],
  mode: 'ground',
  grounded: true,
  cameraYaw: 0,
  shiro: shiro(),
  brain: { phase: 1, slams: 0, drawn: 0, retries: 0, outcome: null },
  cut: 0,
  tail: null,
  ...o,
});

/** Haru at the tank's leg (already round the skylight) with a pounce's ring on him, `t` s into the tell. */
const tell = (t: number, at = 10): ShiroView => view({ t: at + t, shiro: shiro({ act: 'pounce', phase: 'tell', t, aim: [14.6, 0, 3.0] }) });

function rolledAt(profile: 'exact' | 'skilled' | 'average' | 'novice' | 'helpless', seed = 1): number | null {
  const mem = newShiroMem(seed);
  mem.there = true;
  mem.way = [];
  for (let i = 0; i <= 90; i++) {
    const press = shiroBotTick(tell(i / 60), mem, profile);
    if (press.dodge) return i / 60;
  }
  return null;
}

describe('Shiro boss bot (P6-034)', () => {
  it('has the brief profiles', () => {
    expect([BOT_PROFILES.skilled.react, BOT_PROFILES.average.react, BOT_PROFILES.novice.react]).toEqual([0.2, 0.35, 0.6]);
    expect([BOT_PROFILES.skilled.timing, BOT_PROFILES.average.timing, BOT_PROFILES.novice.timing]).toEqual([0.02, 0.05, 0.09]);
    expect([BOT_PROFILES.exact.miss, BOT_PROFILES.skilled.miss, BOT_PROFILES.average.miss, BOT_PROFILES.novice.miss]).toEqual([0, 0, 0.12, 0.25]);
    expect(BOT_PROFILES.exact.react).toBe(0);
  });

  it('rolls aside on the pounce tell: the exact bot at 0.5 s, the others after their reaction, helpless never', () => {
    expect(rolledAt('exact')).toBeCloseTo(0.5, 1);
    for (const p of ['skilled', 'average', 'novice'] as const) {
      const at = rolledAt(p, 3);
      if (at !== null) expect(at).toBeGreaterThanOrEqual(BOT_PROFILES[p].react * 0.75 - 1e-9);
    }
    expect(rolledAt('helpless')).toBeNull();
  });

  it('never rolls before the profile can have seen the tell, and the same seed rolls the same', () => {
    const mem = newShiroMem(5);
    const a = [0, 1, 2, 3].map((i) => rollTime(mem, BOT_PROFILES.novice, 'pounce', i * 5));
    const m2 = newShiroMem(5);
    expect([0, 1, 2, 3].map((i) => rollTime(m2, BOT_PROFILES.novice, 'pounce', i * 5))).toEqual(a);
    for (const t of a) expect(t === Infinity || t >= 0.6 * 0.75).toBe(true);
  });

  it('rolls square to him, along the deck on the deck, and struggles a pin', () => {
    const mem = newShiroMem(1);
    mem.leg = 'gnaw';
    const press = shiroBotTick(view({ pos: [16.7, 0.9, 7.1], t: 12, shiro: shiro({ pos: [16.5, 0.9, 8.0], act: 'swipe', phase: 'tell', t: 0.4 }), cut: 0, brain: { phase: 2, slams: 0, drawn: 0, retries: 0, outcome: null } }), mem, 'exact');
    expect(press.dodge).toBe(true);
    expect(press.gnaw).toBe(false);
    const pin = newShiroMem(1);
    pin.frame = 7;
    expect(shiroBotTick(view({ shiro: shiro({ pin: { t: 0.2 } }) }), pin, 'exact').attack).toBe(true);
    expect(shiroBotTick(view({ shiro: shiro({ pin: { t: 0.2 } }) }), newShiroMem(1), 'helpless').attack).toBe(false);
  });

  it('gnaws a bolt at the deck and steers the needle back to the middle', () => {
    const mem = newShiroMem(1);
    mem.leg = 'gnaw';
    const gnaw = shiroBotTick(view({ pos: [16.74, 0.9, 5.6], brain: { phase: 2, slams: 0, drawn: 0, retries: 0, outcome: null } }), mem, 'exact');
    expect(gnaw.gnaw).toBe(true);
    const t3 = newShiroMem(1);
    const hold = (needle: number) => shiroBotTick(view({ brain: { phase: 3, slams: 0, drawn: 0, retries: 0, outcome: null }, tail: { phase: 'hold', needle } }), t3, 'exact');
    expect(hold(0.7).move[0]).toBeLessThan(0);
    expect(hold(0.3).move[0]).toBeGreaterThan(0);
    expect(hold(0.5).move[0]).toBe(0);
  });

  it('presses the gadget only after the wait in the window', () => {
    const mem = newShiroMem(1);
    const at = (t: number) => shiroBotTick(view({ t, brain: { phase: 3, slams: 0, drawn: 0, retries: 0, outcome: null }, tail: { phase: 'window', needle: 0.5 } }), mem, 'exact').gadget;
    expect(at(20)).toBe(false);
    expect(at(20.2)).toBe(false);
    expect(at(20.5)).toBe(true);
  });

  it('keeps the roll off the deck ends', () => {
    expect(deckRoll(14.0, 13.0)).toBe(-1);
    expect(deckRoll(9, 8)).toBe(1);
  });
});

describe('Shiro boss bot (P6-035): the tank ladder', () => {
  it('measures a point to a segment', () => {
    expect(segNear(0, 0, 2, 0, 1, 1)).toBeCloseTo(1, 6);
    expect(segNear(0, 0, 2, 0, 3, 0)).toBeCloseTo(1, 6);
    expect(segNear(1, 1, 1, 1, 1, 2)).toBeCloseTo(1, 6);
  });

  it('goes round the ladder on the way to a bait spot east of it, and not at it', () => {
    const mem = newShiroMem(1);
    mem.there = true;
    mem.way = [];
    mem.k = 1;
    // Haru west of the pole, Shiro north east: the straight line to the east leg's bait passes the pole.
    const v = view({ pos: [12.6, 0, 4.6], shiro: shiro({ pos: [16.5, 0, 5.0] }) });
    const press = shiroBotTick(v, mem, 'exact');
    expect(press.why).toBe('round the ladder');
    expect(mem.detour).toBe(1);
  });

  it('passes over a bait spot at the pole for the next leg', () => {
    const mem = newShiroMem(1);
    mem.there = true;
    mem.way = [];
    mem.k = 0;
    shiroBotTick(view({ pos: [12.6, 0, 4.6], shiro: shiro({ pos: [13.6, 0, 6.0] }) }), mem, 'exact');
    expect(mem.k).toBe(1);
  });

  it('climbs on when it is on the pole in phase 2', () => {
    const mem = newShiroMem(1);
    mem.leg = 'ladder';
    shiroBotTick(view({ pos: [13.75, 0.96, 3.79], mode: 'climb', grounded: false, brain: { phase: 2, slams: 3, drawn: 0, retries: 0, outcome: null } }), mem, 'exact');
    expect(mem.leg).toBe('pole');
  });
});
