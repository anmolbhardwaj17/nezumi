import { describe, expect, it } from 'vitest';
import itemsJson from '../../harness/data/items.json';
import { DISHES } from '../systems/cooking/recipe';
import { newGnaw, stepGnaw, type Gnawable } from '../systems/gnaw';
import { healthMaxFor, newHealth, setHealthMax } from '../systems/health';
import { applyCook, buffEffects, NO_BUFF, stoveDishes } from './kitchen';
import { addIngredients, applyRun, type RunSummary } from './progress';
import { defaultSave, type SaveData } from './save';
import { buy, buyRefusal, shopIngredients } from './shop';

/**
 * P3-020: the Chapter 2 dishes and Obaa Miso's Chapter 2 pantry list. Onigiri Bite (taught by M16: rice clump, nori scrap,
 * umeboshi bit; plate, season; one more health pip) and Tsukune Skewer (taught by M17: chicken scrap, tare drop, scallion
 * end; chop, heat, plate; gnaw 35 percent faster) cook on the den stove once taught; their buffs work on the next job (the
 * health model and the gnaw system) and are used up when it is completed. The rice clump, nori scrap and umeboshi bit are
 * sold from Chapter 2 on, once M11 is done. M17's charcoal bit goes to the pantry and no Chapter 2 recipe uses it.
 */
const run = (id: string, buffUsed: boolean): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5, buffUsed });
const done = (...ids: string[]): SaveData['missions'] => Object.fromEntries(ids.map((id) => [id, { completed: true, plays: 1, bestTimeSec: 300, bestDetections: 0, bestGrade: 'A' as const, cheeseFound: [], optionalDone: [] }]));
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];

describe('Chapter 2 dishes (P3-020)', () => {
  it('the two recipes are the design data: ingredients, steps, buffs and the teaching mission', () => {
    const oni = DISHES.find((d) => d.id === 'onigiri_bite');
    const tsu = DISHES.find((d) => d.id === 'yakitori_tsukune');
    expect(oni).toMatchObject({ ingredients: ['rice_clump', 'nori_scrap', 'umeboshi_bit'], steps: ['plate', 'season'], buff: { stat: 'health_max', value: 1 }, unlock: 'M16' });
    expect(tsu).toMatchObject({ ingredients: ['chicken_scrap', 'tare_drop', 'scallion_end'], steps: ['chop', 'heat', 'plate'], buff: { stat: 'gnaw_speed', value: 0.35 }, unlock: 'M17' });
  });

  it('M16 teaches Onigiri Bite and M17 the Tsukune Skewer; then both cook on the stove with their ingredients', () => {
    let save: SaveData = { ...defaultSave(), missions: done(...CH1, 'M11') };
    expect(stoveDishes(save).map((d) => d.id)).not.toContain('onigiri_bite');
    save = applyRun(save, run('M16', false)).save;
    expect(save.dishes).toContain('onigiri_bite');
    expect(save.dishes).not.toContain('yakitori_tsukune');
    save = applyRun(save, run('M17', false)).save;
    expect(save.dishes).toContain('yakitori_tsukune');
    // Without ingredients they are listed but not ready.
    const bare = stoveDishes(save).filter((d) => d.id === 'onigiri_bite' || d.id === 'yakitori_tsukune');
    expect(bare.map((d) => [d.id, d.cookable, d.missing.length])).toEqual([
      ['onigiri_bite', false, 3],
      ['yakitori_tsukune', false, 3],
    ]);
    addIngredients(save, ['rice_clump', 'nori_scrap', 'umeboshi_bit', 'chicken_scrap', 'tare_drop', 'scallion_end']);
    const ready = stoveDishes(save).filter((d) => d.cookable).map((d) => d.id);
    expect(ready).toEqual(expect.arrayContaining(['onigiri_bite', 'yakitori_tsukune']));
    const a = applyCook(save, 'onigiri_bite', 'A');
    expect(a?.consumed).toEqual(['rice_clump', 'nori_scrap', 'umeboshi_bit']);
    expect(a?.save.buff).toEqual({ dish: 'onigiri_bite', grade: 'A' });
    expect(a?.save.ingredients).toEqual({ chicken_scrap: 1, tare_drop: 1, scallion_end: 1 });
    const b = applyCook(a!.save, 'yakitori_tsukune', 'S');
    expect(b?.save.buff).toEqual({ dish: 'yakitori_tsukune', grade: 'S' });
    expect(b?.save.ingredients).toEqual({});
    expect(applyCook(b!.save, 'onigiri_bite', 'A')).toBeNull();
  });

  it('Onigiri Bite adds a health pip on the next job and it is gone once the job is completed', () => {
    const save: SaveData = { ...defaultSave(), dishes: ['onigiri_bite'], buff: { dish: 'onigiri_bite', grade: 'B' } };
    const h = newHealth();
    expect(h.max).toBe(3);
    setHealthMax(h, healthMaxFor(buffEffects(save.buff).healthMax));
    expect([h.max, h.pips]).toEqual([4, 4]);
    const after = applyRun(save, run('M16', true)).save;
    expect(after.buff).toBeNull();
    setHealthMax(h, healthMaxFor(buffEffects(after.buff).healthMax));
    expect([h.max, h.pips]).toEqual([3, 3]);
  });

  it('the Tsukune Skewer gnaws 35 percent faster on the next job and stops when it is used up', () => {
    const rope: Gnawable = { id: 'rope', kind: 'rope', pos: [0, 0, 0], time: 2 };
    const secondsFor = (mul: number): number => {
      const p = newGnaw();
      let t = 0;
      while (!stepGnaw(rope, p, 1 / 60, mul).finished) t += 1 / 60;
      return t;
    };
    const e = buffEffects({ dish: 'yakitori_tsukune', grade: 'A' });
    expect(e.gnawSpeedMul).toBe(1.35);
    expect({ ...e, gnawSpeedMul: 1 }).toEqual(NO_BUFF);
    expect(secondsFor(1) / secondsFor(e.gnawSpeedMul)).toBeCloseTo(1.35, 1);
    expect(buffEffects({ dish: 'yakitori_tsukune', grade: 'C' }).gnawSpeedMul).toBe(1.105);
    const after = applyRun({ ...defaultSave(), buff: { dish: 'yakitori_tsukune', grade: 'A' } }, run('M17', true)).save;
    expect(buffEffects(after.buff).gnawSpeedMul).toBe(1);
  });

  it("the Chapter 2 pantry list is on Obaa Miso's page only after M11 is done", () => {
    const CH2 = ['rice_clump', 'nori_scrap', 'umeboshi_bit'];
    const ch1Done = { ...defaultSave(), cheese: 100, missions: done(...CH1) };
    // M10 done: the den is in Chapter 2, but M11 is not done yet.
    expect(shopIngredients(ch1Done, 2).map((r) => r.id)).toEqual(['sesame_seed', 'soy_drop', 'scallion_end', 'menma']);
    for (const id of CH2) expect(buyRefusal(ch1Done, id, 2), id).toBe('locked');
    const m11 = { ...ch1Done, missions: done(...CH1, 'M11') };
    expect(shopIngredients(m11, 2).map((r) => r.id)).toEqual(['sesame_seed', 'soy_drop', 'scallion_end', 'menma', ...CH2]);
    // Chapter 1 never shows them, whatever is done.
    expect(shopIngredients(m11, 1).map((r) => r.id)).not.toContain('rice_clump');
    const bought = buy(m11, 'umeboshi_bit', 2);
    expect(bought?.save.ingredients).toEqual({ umeboshi_bit: 1 });
    expect(bought?.save.cheese).toBe(94);
    // Every one of them is something an Onigiri Bite needs.
    expect(DISHES.find((d) => d.id === 'onigiri_bite')?.ingredients).toEqual(CH2);
  });

  it("M17's charcoal bit goes to the pantry and no Chapter 2 recipe uses it (Eel Skewer, M31, is the first)", () => {
    const save = { ...defaultSave(), dishes: ['onigiri_bite', 'yakitori_tsukune'] };
    addIngredients(save, ['charcoal_bit']);
    expect(save.ingredients).toEqual({ charcoal_bit: 1 });
    const ch2 = (itemsJson.dishes as Array<{ id: string; ingredients: string[]; unlock: string }>).filter((d) => ['M11', 'M16', 'M17', 'M18', 'M20'].includes(d.unlock));
    expect(ch2.map((d) => d.id)).toEqual(['onigiri_bite', 'yakitori_tsukune']);
    expect(ch2.some((d) => d.ingredients.includes('charcoal_bit'))).toBe(false);
    expect(DISHES.filter((d) => d.ingredients.includes('charcoal_bit')).map((d) => [d.id, d.unlock])).toEqual([['eel_skewer', 'M31']]);
  });
});
