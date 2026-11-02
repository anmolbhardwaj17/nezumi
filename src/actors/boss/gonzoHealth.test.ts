import { describe, expect, it } from 'vitest';
import { applyDamage, barIndex, barsLeft, bossSegments, maxTicks, newGonzoHealth, reactionFor, setTicks, ticksFor } from './gonzoHealth';
import { chargeTouches, haruPoints, inBiteCone, junkArc, moveLength, phaseAt, slamRingRadius, strikeAt } from './gonzoMoves';
import { GONZO, GONZO_MOVES } from './tuning';

describe('Gonzo health (P5-025)', () => {
  it('has 3 bars of 6 ticks, full', () => {
    const h = newGonzoHealth();
    expect(h.bars).toBe(3);
    expect(maxTicks(h)).toBe(18);
    expect(barsLeft(h)).toBe(3);
    expect(barIndex(h)).toBe(0);
  });

  it('damage ticks: bite 1, lunge 2, a finisher (a lunge on a stunned Gonzo) 2 plus the stun bonus', () => {
    expect(ticksFor('bite', false)).toBe(1);
    expect(ticksFor('lunge', false)).toBe(2);
    expect(ticksFor('lunge', true)).toBe(2 + GONZO.health.stunBonus);
    expect(ticksFor('bite', true)).toBe(1 + GONZO.health.stunBonus);
    expect(GONZO.health.stunBonus).toBeGreaterThan(0);
  });

  it('a hit never spills into the next bar; the bar breaks exactly at its end', () => {
    const h = newGonzoHealth({ gates: [0, 0, 0] });
    setTicks(h, 13);
    const a = applyDamage(h, 3);
    expect(a.applied).toBe(1);
    expect(a.broke).toBe(0);
    expect(h.ticks).toBe(12);
    expect(barsLeft(h)).toBe(2);
    const b = applyDamage(h, 2);
    expect(b.applied).toBe(2);
    expect(b.broke).toBeNull();
    expect(barIndex(h)).toBe(1);
  });

  it('the phase 1 gate holds the first bar at its last tick until 3 wall stuns', () => {
    const h = newGonzoHealth();
    for (let i = 0; i < 4; i++) applyDamage(h, ticksFor('lunge', true));
    expect(h.ticks).toBe(13);
    const held = applyDamage(h, 3);
    expect(held.applied).toBe(0);
    expect(held.gated).toBe(true);
    expect(held.broke).toBeNull();
    h.wallStuns = 3;
    const open = applyDamage(h, 1);
    expect(open.applied).toBe(1);
    expect(open.broke).toBe(0);
    expect(barsLeft(h)).toBe(2);
  });

  it('beaten at 0 ticks; no damage after', () => {
    const h = newGonzoHealth({ gates: [0, 0, 0] });
    setTicks(h, 1);
    const r = applyDamage(h, 2);
    expect(r.beaten).toBe(true);
    expect(r.broke).toBe(2);
    expect(applyDamage(h, 2).applied).toBe(0);
  });
});

describe('Gonzo hit reactions by state (P5-025)', () => {
  it('a bite flinches him and a lunge staggers him when he is open', () => {
    expect(reactionFor('idle', 'hold', 'bite', false)).toBe('flinch');
    expect(reactionFor('idle', 'hold', 'lunge', false)).toBe('stagger');
    expect(reactionFor('walk', 'hold', 'lunge', false)).toBe('stagger');
    expect(reactionFor('throw', 'tell', 'lunge', false)).toBe('stagger');
    expect(reactionFor('bite', 'tell', 'bite', false)).toBe('flinch');
    expect(reactionFor('slam', 'recover', 'lunge', false)).toBe('stagger');
  });
  it('armoured moves take the damage with no reaction', () => {
    expect(reactionFor('charge', 'tell', 'lunge', false)).toBe('none');
    expect(reactionFor('charge', 'strike', 'bite', false)).toBe('none');
    expect(reactionFor('slam', 'tell', 'lunge', false)).toBe('none');
    expect(reactionFor('roar', 'strike', 'lunge', false)).toBe('none');
  });
  it('stunned: only a jolt (he stays down); falling: nothing', () => {
    expect(reactionFor('stun', 'hold', 'lunge', true)).toBe('jolt');
    expect(reactionFor('stagger', 'hold', 'bite', true)).toBe('jolt');
    expect(reactionFor('fall', 'hold', 'lunge', false)).toBe('none');
  });
});

describe('the boss bar (P5-025)', () => {
  it('three segments empty right to left', () => {
    expect(bossSegments(18, 3, 6).map((s) => s.fill)).toEqual([1, 1, 1]);
    expect(bossSegments(12, 3, 6).map((s) => s.fill)).toEqual([1, 1, 0]);
    expect(bossSegments(6, 3, 6).map((s) => s.fill)).toEqual([1, 0, 0]);
    expect(bossSegments(9, 3, 6).map((s) => s.fill)).toEqual([1, 0.5, 0]);
    expect(bossSegments(0, 3, 6).map((s) => s.fill)).toEqual([0, 0, 0]);
  });
});

describe('Gonzo moves (P5-025)', () => {
  it('the telegraphs lead the strike by the GAME.md times', () => {
    expect(strikeAt('charge')).toBeCloseTo(0.9, 6);
    // The raised paw is up from the end of the rise to the impact: 0.8 s.
    expect(strikeAt('slam') - GONZO.slam.rise).toBeCloseTo(0.8, 6);
    expect(strikeAt('bite') - GONZO.bite.shut).toBeCloseTo(1.0, 6);
    for (const m of GONZO_MOVES) {
      expect(phaseAt(m, 0)).toBe('tell');
      expect(moveLength(m)).toBeGreaterThan(0);
    }
    expect(phaseAt('slam', strikeAt('slam') + 0.01)).toBe('strike');
    expect(phaseAt('slam', moveLength('slam') - 0.01)).toBe('recover');
    expect(phaseAt('bite', 1.05)).toBe('strike');
  });
  it('the slam ring runs out to 1.2 m', () => {
    expect(slamRingRadius(0)).toBe(0);
    expect(slamRingRadius(GONZO.slam.ringTime)).toBeCloseTo(GONZO.slam.ring, 6);
    expect(slamRingRadius(0.1)).toBeLessThan(slamRingRadius(0.2));
  });
  it('the junk arc starts at the paw, ends on the spot and rises over both', () => {
    const a = junkArc([0, 0.3, 0], [2, 0, 0], 0);
    const b = junkArc([0, 0.3, 0], [2, 0, 0], 1);
    const m = junkArc([0, 0.3, 0], [2, 0, 0], 0.5);
    expect(a).toEqual([0, 0.3, 0]);
    expect(b[0]).toBeCloseTo(2, 6);
    expect(b[1]).toBeCloseTo(0, 6);
    expect(m[1]).toBeGreaterThan(0.6);
  });
  it('the bite cone finds Haru in front and misses him behind or off to the side', () => {
    const apex: [number, number, number] = [0, 0, 0.1];
    expect(inBiteCone(apex, 0, haruPoints([0, 0, 0.45], Math.PI))).toBe(true);
    expect(inBiteCone(apex, 0, haruPoints([0.1, 0, 0.3], Math.PI / 2))).toBe(true);
    expect(inBiteCone(apex, 0, haruPoints([0, 0, -0.5], 0))).toBe(false);
    expect(inBiteCone(apex, 0, haruPoints([0.6, 0, 0.2], 0))).toBe(false);
    expect(inBiteCone(apex, 0, haruPoints([0, 0, 0.9], Math.PI))).toBe(false);
  });
  it('the charge touches Haru in its path, not a body to the side', () => {
    expect(chargeTouches([0, 0, 0], 0, [0, 0, 0.4], Math.PI)).toBe(true);
    expect(chargeTouches([0, 0, 0], 0, [0.1, 0, 0.2], 0)).toBe(true);
    expect(chargeTouches([0, 0, 0], 0, [0.4, 0, 0.2], 0)).toBe(false);
  });
});
