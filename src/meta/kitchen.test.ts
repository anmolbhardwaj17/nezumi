import { describe, expect, it } from 'vitest';
import { applyCook, buffEffects, COOK_GRADES, dishName, isNoBuff, NO_BUFF, newTips, stoveDishes } from './kitchen';
import { defaultSave } from './save';

describe('the den kitchen (P2-017)', () => {
  it('offers known dishes (and a cook objective dish) and says what the pantry lacks', () => {
    const s = { ...defaultSave(), dishes: ['menma_crunch', 'cheese_rind_ramen'], ingredients: { cheese_rind: 1, scallion_end: 1, menma: 1 } };
    const list = stoveDishes(s);
    expect(list.map((d) => d.id)).toEqual(['cheese_rind_ramen', 'menma_crunch']);
    expect(list[0]).toMatchObject({ cookable: true, missing: [] });
    expect(list[1]).toMatchObject({ cookable: false, missing: ['sesame_seed', 'soy_drop'] });
    expect(stoveDishes(defaultSave())).toEqual([]);
    expect(stoveDishes(defaultSave(), ['sake_rice_ball']).map((d) => d.id)).toEqual(['sake_rice_ball']);
  });

  it('a cook uses the ingredients, sets the one buff and pays cheese by grade', () => {
    const s = { ...defaultSave(), cheese: 5, ingredients: { cheese_rind: 1, scallion_end: 2, menma: 1, nori_scrap: 1 }, buff: { dish: 'menma_crunch', grade: 'B' as const } };
    const r = applyCook(s, 'cheese_rind_ramen', 'A');
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.consumed).toEqual(['cheese_rind', 'scallion_end', 'menma']);
    expect(r.save.ingredients).toEqual({ scallion_end: 1, nori_scrap: 1 });
    expect(r.save.buff).toEqual({ dish: 'cheese_rind_ramen', grade: 'A' });
    expect(r.cheese).toBe(COOK_GRADES.A.cheese);
    expect(r.save.cheese).toBe(5 + COOK_GRADES.A.cheese);
    expect(s.ingredients['menma']).toBe(1); // pure
    expect(applyCook(r.save, 'cheese_rind_ramen', 'S')).toBeNull(); // the pantry is out of cheese rind
    expect(applyCook(s, 'not_a_dish', 'A')).toBeNull();
    expect(COOK_GRADES.S.cheese).toBeGreaterThan(COOK_GRADES.A.cheese);
    expect(COOK_GRADES.C.strength).toBeLessThan(COOK_GRADES.B.strength);
  });

  it('applies the buff per stat, scaled by the grade', () => {
    expect(buffEffects(null)).toEqual(NO_BUFF);
    expect(buffEffects({ dish: 'cheese_rind_ramen', grade: 'A' }).staminaMaxMul).toBe(1.25);
    expect(buffEffects({ dish: 'cheese_rind_ramen', grade: 'S' }).staminaMaxMul).toBe(1.25);
    expect(buffEffects({ dish: 'cheese_rind_ramen', grade: 'B' }).staminaMaxMul).toBe(1.15);
    expect(buffEffects({ dish: 'cheese_rind_ramen', grade: 'C' })).toMatchObject({ staminaMaxMul: 1.075, noiseMul: 1, detectionRate: 0 });
    expect(buffEffects({ dish: 'menma_crunch', grade: 'A' })).toMatchObject({ noiseMul: 0.7, staminaMaxMul: 1 });
    expect(buffEffects({ dish: 'sake_rice_ball', grade: 'A' })).toMatchObject({ detectionRate: -0.15, noiseMul: 1 });
    expect(buffEffects({ dish: 'yakitori_tsukune', grade: 'A' }).gnawSpeedMul).toBe(1.35);
    expect(buffEffects({ dish: 'eel_skewer', grade: 'A' }).speedMul).toBe(1.15);
    expect(buffEffects({ dish: 'oath_feast', grade: 'A' })).toEqual({ ...NO_BUFF, staminaMaxMul: 1.1, noiseMul: 0.9, speedMul: 1.1, gnawSpeedMul: 1, detectionRate: -0.1, healthMax: 0 });
    // P3-006: Onigiri Bite adds a health pip. P4-017: Inari Broth's regen and Dancing Bonito's cat sniff have systems now.
    expect(buffEffects({ dish: 'onigiri_bite', grade: 'C' })).toMatchObject({ healthMax: 1, staminaMaxMul: 1 });
    expect(isNoBuff(buffEffects({ dish: 'onigiri_bite', grade: 'A' }))).toBe(false);
    expect(isNoBuff(buffEffects({ dish: 'inari_broth', grade: 'A' }))).toBe(false);
    expect(isNoBuff(buffEffects({ dish: 'bonito_flakes', grade: 'A' }))).toBe(false);
    expect(isNoBuff(buffEffects({ dish: 'nope', grade: 'A' }))).toBe(true);
  });

  it('tips show once per step kind on a save', () => {
    expect(newTips(['chop', 'heat', 'season'], [])).toEqual(['chop', 'heat', 'season']);
    expect(newTips(['chop', 'stir', 'chop'], ['chop'])).toEqual(['stir']);
    expect(dishName('cheese_rind_ramen')).toBe('Cheese Rind Ramen');
  });
});
