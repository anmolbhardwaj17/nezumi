import itemsJson from '../../harness/data/items.json';
import { HEALTH } from '../systems/health';
import type { Grade, SaveData } from './save';

/**
 * The den kitchen's rules (P2-017), pure: which dishes the stove offers, what a cook costs and pays, what the active dish
 * buff does to the rat and the guards, and which of Obaa Miso's tips are still new. No DOM, no three: unit tested.
 */

interface RawDish {
  id: string;
  name: string;
  ingredients: string[];
  buff: { stat: string; value: number };
}
const DISHES = itemsJson.dishes as RawDish[];
const dishOf = (id: string): RawDish | undefined => DISHES.find((d) => d.id === id);

/**
 * What a grade gives (GAME.md Cooking: "grade sets buff strength and cheese reward"). `strength` scales the dish's
 * items.json buff value: A and S cook the dish as written, B and C weaker. `cheese` is paid for every cook.
 */
export const COOK_GRADES: Record<Grade, { strength: number; cheese: number }> = {
  S: { strength: 1, cheese: 6 },
  A: { strength: 1, cheese: 4 },
  B: { strength: 0.6, cheese: 2 },
  C: { strength: 0.3, cheese: 1 },
};

/** A dish at the stove: known (taught) or the dish a cook objective asks for, and whether the pantry has its ingredients. */
export interface StoveDish {
  id: string;
  name: string;
  ingredients: string[];
  /** Ingredients the pantry lacks (empty: it can be cooked). */
  missing: string[];
  cookable: boolean;
}

/** The dishes the stove offers: every known dish plus `extra` (a cook objective's dish), in items.json order. */
export function stoveDishes(save: Pick<SaveData, 'dishes' | 'ingredients'>, extra: readonly string[] = []): StoveDish[] {
  const want = new Set([...save.dishes, ...extra]);
  return DISHES.filter((d) => want.has(d.id)).map((d) => {
    const missing = d.ingredients.filter((i) => (save.ingredients[i] ?? 0) < 1);
    return { id: d.id, name: d.name, ingredients: [...d.ingredients], missing, cookable: missing.length === 0 };
  });
}

/**
 * Pure: a finished cook applied to the save: the dish's ingredients are used up, its buff (one at a time: it replaces any
 * buff waiting) is set for the next mission, the grade's cheese is paid. Null when the pantry cannot pay for the dish.
 */
export function applyCook(prev: SaveData, dishId: string, grade: Grade): { save: SaveData; cheese: number; consumed: string[] } | null {
  const dish = dishOf(dishId);
  if (!dish) return null;
  if (dish.ingredients.some((i) => (prev.ingredients[i] ?? 0) < 1)) return null;
  const save = JSON.parse(JSON.stringify(prev)) as SaveData;
  for (const i of dish.ingredients) {
    const left = (save.ingredients[i] ?? 0) - 1;
    if (left > 0) save.ingredients[i] = left;
    else delete save.ingredients[i];
  }
  const cheese = COOK_GRADES[grade].cheese;
  save.cheese += cheese;
  save.buff = { dish: dishId, grade };
  return { save, cheese, consumed: [...dish.ingredients] };
}

/** What a dish buff does (P2-017). Multipliers are 1 and `detectionRate` 0 without a buff. */
export interface BuffEffects {
  /** PlayerTuning: stamina bar size, every noise radius, run speed, gnaw speed. */
  staminaMaxMul: number;
  noiseMul: number;
  speedMul: number;
  gnawSpeedMul: number;
  /** Added to every guard's sight fill rate factor (DetectionMeter.detectionRate; -0.15 fills 15 percent slower). */
  detectionRate: number;
  /** P3-006: extra health pips (whole pips; Onigiri Bite gives 1 at any grade). */
  healthMax: number;
  /** P4-017: seconds with no damage before a pip comes back (10 without a buff; Inari Broth at A or S: 5). */
  regenAfter: number;
  /**
   * P4-017: seconds a cat sniffs the air instead of its first pounce or chase this mission (Dancing Bonito at A or S: 5;
   * 0: off). Read by the cats through `RegionRuntime.catDistract` (src/systems/catDistract.ts).
   */
  catDistractSec: number;
}

export const NO_BUFF: Readonly<BuffEffects> = { staminaMaxMul: 1, noiseMul: 1, speedMul: 1, gnawSpeedMul: 1, detectionRate: 0, healthMax: 0, regenAfter: HEALTH.regenAfter, catDistractSec: 0 };

/**
 * The effects of the buff waiting in the save: the dish's items.json `buff` (stat, value) times the grade's strength.
 * `all_minor` nudges stamina, noise, speed and sight together. `health_max` adds whole pips (P3-006): any grade gives at
 * least one. P4-017: `health_regen` v makes the regen delay 10 / (1 + v) s (Inari Broth 1 at A: 5 s); `cat_distract_seconds`
 * is the sniff time itself.
 */
export function buffEffects(buff: SaveData['buff']): BuffEffects {
  const out: BuffEffects = { ...NO_BUFF };
  if (!buff) return out;
  const dish = dishOf(buff.dish);
  if (!dish) return out;
  const v = dish.buff.value * COOK_GRADES[buff.grade].strength;
  const r = (x: number): number => Math.round(x * 1e4) / 1e4;
  switch (dish.buff.stat) {
    case 'stamina_max':
      out.staminaMaxMul = r(1 + v);
      break;
    case 'noise':
      out.noiseMul = r(Math.max(0.1, 1 + v));
      break;
    case 'detection_rate':
      out.detectionRate = r(v);
      break;
    case 'speed':
      out.speedMul = r(1 + v);
      break;
    case 'gnaw_speed':
      out.gnawSpeedMul = r(1 + v);
      break;
    case 'health_max':
      out.healthMax = v > 0 ? Math.max(1, Math.round(v)) : 0;
      break;
    case 'health_regen':
      out.regenAfter = r(HEALTH.regenAfter / (1 + Math.max(0, v)));
      break;
    case 'cat_distract_seconds':
      out.catDistractSec = r(Math.max(0, v));
      break;
    case 'all_minor':
      out.staminaMaxMul = r(1 + v);
      out.noiseMul = r(1 - v);
      out.speedMul = r(1 + v);
      out.detectionRate = r(-v);
      break;
    default:
      break;
  }
  return out;
}

/** True when the effects change nothing (no buff, or a stat with no system). */
export const isNoBuff = (e: BuffEffects): boolean => (Object.keys(NO_BUFF) as Array<keyof BuffEffects>).every((k) => e[k] === NO_BUFF[k]);

/** A dish's display name (items.json), or the id. */
export const dishName = (id: string): string => dishOf(id)?.name ?? id.replace(/_/g, ' ');

/** The step kinds of a recipe whose tip has not shown on this save yet (each kind once). */
export function newTips(steps: readonly string[], seen: readonly string[]): string[] {
  return [...new Set(steps)].filter((k) => !seen.includes(k));
}

/** What a dish does for the next job, in a few plain words (the stove's row help, the HUD chip's title). */
export function buffText(dishId: string): string {
  switch (dishOf(dishId)?.buff.stat) {
    case 'stamina_max':
      return 'Bigger stamina bar on your next job';
    case 'noise':
      return 'Quieter steps on your next job';
    case 'detection_rate':
      return 'Harder to spot on your next job';
    case 'health_max':
      return 'Tougher on your next job';
    case 'gnaw_speed':
      return 'Faster gnawing on your next job';
    case 'cat_distract_seconds':
      return 'Cats stay busy longer on your next job';
    case 'health_regen':
      return 'Heal over time on your next job';
    case 'speed':
      return 'Faster on your next job';
    case 'all_minor':
      return 'A little better at everything on your next job';
    default:
      return 'A treat for your next job';
  }
}
