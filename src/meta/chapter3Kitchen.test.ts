import { describe, expect, it } from 'vitest';
import { DISHES } from '../systems/cooking/recipe';
import { CatDistract } from '../systems/catDistract';
import { damageHealth, HEALTH, newHealth, setHealthRegen, stepHealth } from '../systems/health';
import { applyCook, buffEffects, buffText, NO_BUFF, stoveDishes } from './kitchen';
import { applyRun, type RunSummary } from './progress';
import { defaultSave, type SaveData } from './save';
import { buy, buyRefusal, shopIngredients } from './shop';

/**
 * P4-017: the Chapter 3 dishes and Obaa Miso's Chapter 3 pantry list. Dancing Bonito (bonito_flakes: katsuobushi and soy
 * drop; heat, season; the first time each cat would pounce or chase it sniffs the air for 5 s instead, once per cat per
 * mission) is taught by M22, whose reward also puts Karasu's katsuobushi in the pantry. Inari Broth (inari skin, dashi
 * drop, ginger sliver; stir, heat, season; a pip comes back after 5 s instead of 10) is taught by M24, after which the
 * shop sells its goods.
 */
const run = (id: string, buffUsed = false): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5, buffUsed });
const done = (...ids: string[]): SaveData['missions'] => Object.fromEntries(ids.map((id) => [id, { completed: true, plays: 1, bestTimeSec: 300, bestDetections: 0, bestGrade: 'A' as const, cheeseFound: [], optionalDone: [] }]));
const BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20'];
const CH3_GOODS = ['inari_skin', 'dashi_drop', 'ginger_sliver', 'soy_drop'];

describe('Chapter 3 dishes (P4-017)', () => {
  it('the two recipes are the design data', () => {
    expect(DISHES.find((d) => d.id === 'bonito_flakes')).toMatchObject({ ingredients: ['katsuobushi', 'soy_drop'], steps: ['heat', 'season'], buff: { stat: 'cat_distract_seconds', value: 5 } });
    expect(DISHES.find((d) => d.id === 'inari_broth')).toMatchObject({ ingredients: ['inari_skin', 'dashi_drop', 'ginger_sliver'], steps: ['stir', 'heat', 'season'], buff: { stat: 'health_regen', value: 1 } });
    expect(buffText('bonito_flakes')).toMatch(/Cats/);
    expect(buffText('inari_broth')).toMatch(/Heal/);
  });

  it("M22 teaches Dancing Bonito and puts Karasu's katsuobushi in the pantry once; M24 teaches Inari Broth", () => {
    let save: SaveData = { ...defaultSave(), missions: done(...BEFORE) };
    expect(save.ingredients['katsuobushi']).toBeUndefined();
    save = applyRun(save, run('M22')).save;
    expect(save.dishes).toContain('bonito_flakes');
    expect(save.ingredients['katsuobushi']).toBe(1);
    // A replay gives no second katsuobushi.
    save = applyRun(save, run('M22')).save;
    expect(save.ingredients['katsuobushi']).toBe(1);
    expect(save.dishes).not.toContain('inari_broth');
    save = applyRun(save, run('M23')).save;
    save = applyRun(save, run('M24')).save;
    expect(save.dishes).toContain('inari_broth');
    // With soy drop bought, Dancing Bonito is ready on the stove; Inari Broth needs the Chapter 3 goods.
    save.ingredients = { ...save.ingredients, soy_drop: 1 };
    const rows = stoveDishes(save).filter((d) => d.id === 'bonito_flakes' || d.id === 'inari_broth');
    expect(rows.map((d) => [d.id, d.cookable, d.missing])).toEqual([
      ['bonito_flakes', true, []],
      ['inari_broth', false, ['inari_skin', 'dashi_drop', 'ginger_sliver']],
    ]);
  });

  it("Obaa Miso's Chapter 3 shop list (inari skin, dashi drop, ginger sliver, soy drop) opens after M24", () => {
    const sold = (ids: string[], chapter: number): string[] => shopIngredients({ cheese: 100, ingredients: {}, missions: done(...ids) }, chapter).map((r) => r.id);
    for (const upTo of [[], ['M22'], ['M22', 'M23']]) {
      const ids = sold([...BEFORE, ...upTo], 3);
      for (const g of ['inari_skin', 'dashi_drop', 'ginger_sliver']) expect(ids, `${g} after ${upTo.join(',') || 'M20'}`).not.toContain(g);
      expect(ids).toContain('soy_drop');
    }
    const after = sold([...BEFORE, 'M22', 'M23', 'M24'], 3);
    for (const g of CH3_GOODS) expect(after).toContain(g);
    const s: SaveData = { ...defaultSave(), cheese: 30, missions: done(...BEFORE, 'M22', 'M23') };
    expect(buyRefusal(s, 'inari_skin', 3)).toBe('locked');
    s.missions = done(...BEFORE, 'M22', 'M23', 'M24');
    const b = buy(s, 'inari_skin', 3);
    expect(b?.save.ingredients['inari_skin']).toBe(1);
    expect(b?.save.cheese).toBe(22);
  });
});

describe('Dancing Bonito: cats sniff instead of their first pounce or chase (P4-017)', () => {
  it('the buff gives 5 s at A and S, less at B and C, none without it', () => {
    expect(buffEffects({ dish: 'bonito_flakes', grade: 'A' })).toEqual({ ...NO_BUFF, catDistractSec: 5 });
    expect(buffEffects({ dish: 'bonito_flakes', grade: 'S' }).catDistractSec).toBe(5);
    expect(buffEffects({ dish: 'bonito_flakes', grade: 'B' }).catDistractSec).toBe(3);
    expect(buffEffects({ dish: 'bonito_flakes', grade: 'C' }).catDistractSec).toBe(1.5);
    expect(buffEffects(null).catDistractSec).toBe(0);
  });
  it('once per cat per mission, Shiro included; reset by a new mission', () => {
    const c = new CatDistract();
    // No buff: nobody is distracted.
    expect(c.tryDistract('alley_cat', 0)).toBe(0);
    c.setSeconds(buffEffects({ dish: 'bonito_flakes', grade: 'A' }).catDistractSec);
    expect(c.tryDistract('alley_cat', 10)).toBe(5);
    expect(c.sniffing('alley_cat', 14.9)).toBe(true);
    expect(c.sniffing('alley_cat', 15)).toBe(false);
    // Its second pounce goes ahead.
    expect(c.tryDistract('alley_cat', 20)).toBe(0);
    // Another cat, Shiro, gets its own sniff.
    expect(c.tryDistract('shiro', 21)).toBe(5);
    expect(c.tryDistract('shiro', 30)).toBe(0);
    expect(c.info(22)).toMatchObject({ seconds: 5, used: ['alley_cat', 'shiro'], sniffing: ['shiro'] });
    // The next mission: every cat sniffs once again.
    c.reset();
    expect(c.tryDistract('shiro', 0)).toBe(5);
    // The buff used up (seconds 0): no more distractions.
    c.reset();
    c.setSeconds(0);
    expect(c.tryDistract('shiro', 0)).toBe(0);
  });
});

describe('Inari Broth: a pip comes back after 5 s instead of 10 (P4-017)', () => {
  const regenTime = (after: number): number => {
    const h = newHealth();
    setHealthRegen(h, after);
    damageHealth(h, 1, 'test');
    let t = 0;
    while (h.pips < h.max && t < 30) {
      stepHealth(h, 1 / 60);
      t += 1 / 60;
    }
    return t;
  };
  it('the buff halves the regen delay at A and S, less at B and C', () => {
    expect(NO_BUFF.regenAfter).toBe(HEALTH.regenAfter);
    expect(buffEffects({ dish: 'inari_broth', grade: 'A' })).toEqual({ ...NO_BUFF, regenAfter: 5 });
    expect(buffEffects({ dish: 'inari_broth', grade: 'B' }).regenAfter).toBe(6.25);
    expect(buffEffects({ dish: 'inari_broth', grade: 'C' }).regenAfter).toBeCloseTo(7.6923, 3);
  });
  it('with the buff a pip comes back after 5 s; without it after 10 s', () => {
    expect(regenTime(buffEffects({ dish: 'inari_broth', grade: 'A' }).regenAfter)).toBeCloseTo(5, 1);
    expect(regenTime(buffEffects(null).regenAfter)).toBeCloseTo(10, 1);
    // A bad value goes back to the default.
    const h = newHealth();
    setHealthRegen(h, 0);
    expect(h.regenAfter).toBe(10);
  });
  it('cooked at the stove it waits for the next job and is used up when that job is completed', () => {
    let save: SaveData = { ...defaultSave(), missions: done(...BEFORE, 'M22', 'M23', 'M24'), dishes: ['inari_broth'], ingredients: { inari_skin: 1, dashi_drop: 1, ginger_sliver: 1 } };
    const r = applyCook(save, 'inari_broth', 'A');
    expect(r?.save.buff).toEqual({ dish: 'inari_broth', grade: 'A' });
    expect(r?.save.ingredients).toEqual({});
    save = applyRun(r!.save, run('M26', true)).save;
    expect(save.buff).toBeNull();
  });
});
