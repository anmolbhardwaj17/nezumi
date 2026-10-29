import { describe, expect, it } from 'vitest';
import { DISHES } from '../systems/cooking/recipe';
import { applyCook, buffEffects, buffText, NO_BUFF, stoveDishes } from './kitchen';
import { applyRun, type RunSummary } from './progress';
import { defaultSave, type SaveData } from './save';
import { buy, buyRefusal, shopIngredients } from './shop';

/**
 * P5-009: the Chapter 4 dish and Obaa Miso's Chapter 4 pantry list. The Eel Skewer (eel scrap, tare drop, charcoal bit;
 * heat, stir, plate; speed +0.15 for the next mission) is taught by M31, whose reward also puts the eel scrap Haru found in
 * the pantry. After M31 the shop sells tare drop, charcoal bit and fish bone beside the soy drop.
 */
const run = (id: string, buffUsed = false): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5, buffUsed });
const done = (...ids: string[]): SaveData['missions'] => Object.fromEntries(ids.map((id) => [id, { completed: true, plays: 1, bestTimeSec: 300, bestDetections: 0, bestGrade: 'A' as const, cheeseFound: [], optionalDone: [] }]));
const BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CH4_GOODS = ['tare_drop', 'charcoal_bit', 'fish_bone', 'soy_drop'];

describe('the Eel Skewer (P5-009)', () => {
  it('is the design data: eel scrap, tare drop, charcoal bit; heat, stir, plate; speed +0.15', () => {
    expect(DISHES.find((d) => d.id === 'eel_skewer')).toMatchObject({ ingredients: ['eel_scrap', 'tare_drop', 'charcoal_bit'], steps: ['heat', 'stir', 'plate'], buff: { stat: 'speed', value: 0.15 } });
    expect(buffText('eel_skewer')).toMatch(/[Ss]peed|[Ff]aster/);
  });

  it('gives speed x1.15 at A and S, less at B and C, and nothing else', () => {
    expect(buffEffects({ dish: 'eel_skewer', grade: 'S' })).toEqual({ ...NO_BUFF, speedMul: 1.15 });
    expect(buffEffects({ dish: 'eel_skewer', grade: 'A' })).toEqual({ ...NO_BUFF, speedMul: 1.15 });
    expect(buffEffects({ dish: 'eel_skewer', grade: 'B' }).speedMul).toBeCloseTo(1.09, 5);
    expect(buffEffects({ dish: 'eel_skewer', grade: 'C' }).speedMul).toBeCloseTo(1.045, 5);
  });

  it("M31 teaches it and puts the eel scrap in the pantry once; cooked, the buff lasts the next mission only", () => {
    let save: SaveData = { ...defaultSave(), missions: done(...BEFORE) };
    expect(save.dishes).not.toContain('eel_skewer');
    save = applyRun(save, run('M31')).save;
    expect(save.dishes).toContain('eel_skewer');
    expect(save.ingredients['eel_scrap']).toBe(1);
    // A replay gives no second eel.
    save = applyRun(save, run('M31')).save;
    expect(save.ingredients['eel_scrap']).toBe(1);
    // Without the Chapter 4 goods it is not ready; with them it is.
    expect(stoveDishes(save).find((d) => d.id === 'eel_skewer')).toMatchObject({ cookable: false, missing: ['tare_drop', 'charcoal_bit'] });
    save.ingredients = { ...save.ingredients, tare_drop: 1, charcoal_bit: 1 };
    expect(stoveDishes(save).find((d) => d.id === 'eel_skewer')).toMatchObject({ cookable: true, missing: [] });
    const cooked = applyCook(save, 'eel_skewer', 'A');
    expect(cooked).not.toBeNull();
    save = cooked!.save;
    expect(save.buff).toEqual({ dish: 'eel_skewer', grade: 'A' });
    expect(save.ingredients['eel_scrap'] ?? 0).toBe(0);
    // The next mission uses it up.
    save = applyRun(save, run('M33', true)).save;
    expect(save.buff).toBeNull();
  });
});

describe("Obaa Miso's Chapter 4 pantry (P5-009)", () => {
  it('sells tare drop, charcoal bit and fish bone beside the soy drop after M31, not before', () => {
    const sold = (ids: string[], chapter: number): string[] => shopIngredients({ cheese: 100, ingredients: {}, missions: done(...ids) }, chapter).map((r) => r.id);
    const before = sold(BEFORE, 4);
    for (const g of ['tare_drop', 'charcoal_bit', 'fish_bone']) expect(before, g).not.toContain(g);
    expect(before).toContain('soy_drop');
    const after = sold([...BEFORE, 'M31'], 4);
    for (const g of CH4_GOODS) expect(after, g).toContain(g);
    // A Chapter 3 den never sells them.
    expect(sold([...BEFORE.slice(0, -1), 'M31'], 3)).not.toContain('tare_drop');
    const s: SaveData = { ...defaultSave(), cheese: 20, missions: done(...BEFORE) };
    expect(buyRefusal(s, 'charcoal_bit', 4)).toBe('locked');
    s.missions = done(...BEFORE, 'M31');
    const b = buy(s, 'charcoal_bit', 4);
    expect(b?.save.ingredients['charcoal_bit']).toBe(1);
    expect(b?.save.cheese).toBe(12);
  });
});
