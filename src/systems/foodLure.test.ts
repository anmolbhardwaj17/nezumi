import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { FishScrap, LURE, eatSpot, lureTakes, type LureCat } from './foodLure';
import { ThrowPouch, isThrowItem } from './throwables';
import { isMissionOnly, ownedGadgets, throwUses, workshopGadgets } from '../meta/workshop';
import { isThrowableId } from '../meta/rewards';
import { MARKET, MarketCatBrain, type MarketSense } from '../actors/cat/marketCatBrain';

const cat = (pos: Vec3Tuple, o: Partial<LureCat> = {}): LureCat => ({ id: 'c', pos, hunting: false, busy: false, ...o });

/** A calm sense for the brain: no rat about, the walker arrived when `arrived`. */
const sense = (pos: Vec3Tuple, o: Partial<MarketSense> = {}): MarketSense => ({
  pos,
  yaw: 0,
  seen: false,
  rat: null,
  heard: null,
  clear: false,
  landable: false,
  landAt: () => true,
  arrived: false,
  landed: false,
  ...o,
});

describe('P5-022 food lure rules', () => {
  it('a cat within 6 m (and 1.5 m of height) takes a fresh scrap; one past 6 m does not', () => {
    const s = new FishScrap('s1', [0, 0, 0]);
    expect(LURE.radius).toBe(6);
    expect(lureTakes(cat([5.99, 0, 0]), s)).toBe(true);
    expect(lureTakes(cat([0, 0, -6]), s)).toBe(true);
    expect(lureTakes(cat([6.01, 0, 0]), s)).toBe(false);
    expect(lureTakes(cat([4.3, 0, 4.3]), s)).toBe(false);
    expect(lureTakes(cat([1, 1.6, 0]), s)).toBe(false);
    expect(lureTakes(cat([1, 1.4, 0]), s)).toBe(true);
  });

  it('a hunting cat ignores it, and so does a cat already busy with a scrap', () => {
    const s = new FishScrap('s1', [0, 0, 0]);
    expect(lureTakes(cat([1, 0, 0], { hunting: true }), s)).toBe(false);
    expect(lureTakes(cat([1, 0, 0], { busy: true }), s)).toBe(false);
    // The brain: chasing (hunting) it is not lurable and a lure call does nothing.
    const b = new MarketCatBrain({ at: [0, 0, 0], yaw: 0 });
    b.state = 'chase';
    expect(b.hunting).toBe(true);
    expect(b.lure({ id: 's1', at: [1, 0, 0] }, [0, 0, 0])).toBe(false);
    expect(b.state).toBe('chase');
    for (const st of ['pounce', 'recover', 'caught'] as const) {
      b.state = st;
      expect(b.lurable, st).toBe(false);
    }
  });

  it('the scrap lies 6 s for new takers, then is gone unless a cat is on it', () => {
    const s = new FishScrap('s1', [0, 0, 0]);
    for (let i = 0; i < 359; i++) s.step(1 / 60);
    expect(s.stale).toBe(false);
    expect(lureTakes(cat([1, 0, 0]), s)).toBe(true);
    s.step(1 / 60);
    expect(s.age).toBeCloseTo(6, 6);
    expect(s.stale).toBe(true);
    expect(s.gone).toBe(true);
    expect(lureTakes(cat([1, 0, 0]), s)).toBe(false);
    // A cat that took it before it went stale still eats it: it stays until the meal ends.
    const t = new FishScrap('s2', [0, 0, 0]);
    t.take('c');
    t.age = 7;
    expect(t.gone).toBe(false);
    t.startEating('c');
    expect(t.left(2.5)).toBeLessThan(1);
    t.finish('c');
    expect(t.eaten).toBe(true);
    expect(t.gone).toBe(true);
  });

  it('a second scrap may be thrown while one lies (2 a job): both lie, a third press has none', () => {
    expect(isThrowItem('fish_scrap')).toBe(true);
    expect(isThrowableId('fish_scrap')).toBe(true);
    expect(throwUses(null, 'fish_scrap')).toBe(2);
    const pouch = new ThrowPouch();
    expect(pouch.use('fish_scrap', 2)).toBe(true);
    const a = new FishScrap('fish_scrap_1', [0, 0, 0]);
    a.step(1);
    expect(a.gone).toBe(false);
    expect(pouch.use('fish_scrap', 2)).toBe(true);
    const b = new FishScrap('fish_scrap_2', [2, 0, 0]);
    expect(a.gone || b.gone).toBe(false);
    expect(pouch.left('fish_scrap', 2)).toBe(0);
    expect(pouch.use('fish_scrap', 2)).toBe(false);
    pouch.refill();
    expect(pouch.left('fish_scrap', 2)).toBe(2);
  });

  it('missions hand it out: never owned in the workshop, even when a save lists it', () => {
    expect(isMissionOnly('fish_scrap')).toBe(true);
    const save = { cheese: 0, parts: {}, gadgets: { owned: ['pepper_pellet', 'fish_scrap'], equipped: null, pouch: 'pepper_pellet', upgrades: {} } };
    expect(ownedGadgets(save)).toEqual(['pepper_pellet']);
    expect(workshopGadgets(save).map((g) => g.id)).toEqual(['pepper_pellet']);
  });

  it('the eating spot is 0.17 m short of the scrap on the cat side, facing it', () => {
    const e = eatSpot([2, 0, 0], [0, 0, 0]);
    expect(e.pos[0]).toBeCloseTo(LURE.standOff, 6);
    expect(e.pos[2]).toBeCloseTo(0, 6);
    expect(e.yaw).toBeCloseTo(-Math.PI / 2, 6);
  });
});

describe('P5-022 market cat brain', () => {
  it('a lure takes it off its post to the scrap; it eats 5 s facing the scrap, then walks back', () => {
    const b = new MarketCatBrain({ at: [0, 0, 0], yaw: Math.PI });
    expect(b.state).toBe('guard');
    expect(b.lure({ id: 's1', at: [1.5, 0, 0] }, [0, 0, 0])).toBe(true);
    expect(b.state).toBe('lured');
    let c = b.tick(1 / 60, sense([0, 0, 0]));
    expect(c.move).toBe('go');
    expect(c.to?.[0]).toBeCloseTo(1.5 - LURE.standOff, 6);
    expect(c.gait).toBe('walk');
    // Arrived at the eating spot: it eats.
    const at: Vec3Tuple = [1.5 - LURE.standOff, 0, 0];
    c = b.tick(1 / 60, sense(at, { arrived: true }));
    expect(b.state).toBe('eat');
    expect(c.eat).toBe(true);
    expect(c.move).toBe('crouch');
    expect(c.face).toEqual([1.5, 0, 0]);
    expect(b.events.some((e) => e.type === 'eat')).toBe(true);
    b.events.length = 0;
    let t = 0;
    while (b.state === 'eat' && t < 10) {
      b.tick(1 / 60, sense(at, { arrived: true }));
      t += 1 / 60;
    }
    expect(t).toBeGreaterThan(LURE.eat - 0.03);
    expect(t).toBeLessThan(LURE.eat + 0.03);
    expect(b.state).toBe('return');
    expect(b.events.find((e) => e.type === 'ate')).toEqual({ type: 'ate', scrap: 's1' });
    c = b.tick(1 / 60, sense(at));
    expect(c.move).toBe('go');
    expect(c.to).toEqual([0, 0, 0]);
    b.tick(1 / 60, sense([0, 0, 0.05], { arrived: true }));
    expect(b.state).toBe('guard');
  });

  it('a far scrap is a run; a near one a walk; it eats on through a walk behind it but a sprint pulls it off', () => {
    const b = new MarketCatBrain({ at: [0, 0, 0], yaw: 0 });
    b.lure({ id: 's1', at: [4, 0, 0] }, [0, 0, 0]);
    expect(b.tick(1 / 60, sense([0, 0, 0])).gait).toBe('run');
    const at: Vec3Tuple = [4 - LURE.standOff, 0, 0];
    b.tick(1 / 60, sense(at, { arrived: true }));
    expect(b.state).toBe('eat');
    b.tick(1 / 60, sense(at, { heard: { pos: [3, 0, 0], radius: 0.8 } }));
    expect(b.state).toBe('eat');
    b.tick(1 / 60, sense(at, { heard: { pos: [3, 0, 0], radius: MARKET.eatHears + 0.2 } }));
    expect(b.state).toBe('guard');
    expect(b.events.some((e) => e.type === 'leave')).toBe(true);
  });

  it('lurks until the ambush trigger, then runs to its post and guards facing its watch', () => {
    const b = new MarketCatBrain({ at: [0, 0, 0], yaw: Math.PI }, { at: [0, 0, 2], yaw: Math.PI });
    expect(b.state).toBe('lurk');
    expect(b.tick(1 / 60, sense([0, 0, 2])).move).toBe('crouch');
    expect(b.ambush()).toBe(true);
    expect(b.ambush()).toBe(false);
    const c = b.tick(1 / 60, sense([0, 0, 2]));
    expect(c.move).toBe('go');
    expect(c.gait).toBe('run');
    b.tick(1 / 60, sense([0, 0, 0.05], { arrived: true }));
    expect(b.state).toBe('guard');
    const g = b.tick(1 / 60, sense([0, 0, 0.05], { arrived: true }));
    expect(g.move).toBe('stand');
    expect(g.face?.[2]).toBeLessThan(-1);
  });

  it('seen in reach while guarding: the tell, then the leap; a still rat is caught', () => {
    const b = new MarketCatBrain({ at: [0, 0, 0], yaw: 0 });
    const rat = { pos: [0, 0, 0.9] as Vec3Tuple, vel: [0, 0] as [number, number], hidden: false, squeezed: false, dodging: false, sprinting: false, spot: null };
    const s = (o: Partial<MarketSense> = {}): MarketSense => sense([0, 0, 0], { seen: true, rat, clear: true, landable: true, ...o });
    b.tick(1 / 60, s());
    expect(b.state).toBe('pounce');
    expect(b.events.some((e) => e.type === 'tell')).toBe(true);
    let t = 1 / 60;
    while (!b.leap && t < 1) {
      b.tick(1 / 60, s());
      t += 1 / 60;
    }
    expect(t).toBeGreaterThan(0.43);
    expect(t).toBeLessThan(0.48);
    expect(b.events.some((e) => e.type === 'detected')).toBe(true);
    while (b.state === 'pounce' && t < 3) {
      b.tick(1 / 60, s({ pos: b.leap ? [...b.leap.to] : [0, 0, 0] }));
      t += 1 / 60;
    }
    expect(b.state).toBe('caught');
  });
});
