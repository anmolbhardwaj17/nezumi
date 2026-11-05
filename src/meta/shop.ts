import itemsJson from '../../harness/data/items.json';
import type { CosmeticId, SocketName } from '../actors/rat';
import type { SaveData } from './save';

/**
 * Obaa Miso's shop and the wardrobe (P2-027), pure rules: what the shop sells and for how much, whether a row can be
 * bought, what a purchase does to the save, and what the wardrobe can put on each slot. No DOM, no three: unit tested in
 * shop.test.ts.
 *
 * Cosmetics (items.json `cosmetics`): a cosmetic with a cost is sold once its `unlock` mission is completed and is bought
 * once (owned forever). A `reward_only` cosmetic is never sold: the mission gives it (progress.applyMissionRewards).
 * Ingredients (items.json `shop_ingredients`): sold from their chapter on (and after their `after` mission, if any), as
 * many as the purse pays for, one per purchase.
 * The save's `cosmetics.owned` holds items.json ids; `cosmetics.equipped` holds the rat's cosmetic ids (`WEARABLE`).
 */

interface RawCosmetic {
  id: string;
  name: string;
  slot: string;
  cost: number;
  unlock: string;
  reward_only?: boolean;
}
interface RawShopIngredient {
  id: string;
  cost: number;
  chapter: number;
  /** P3-020: also only once this mission is done (the Chapter 2 list waits for M11, missions.json M16 moved_in notes). */
  after?: string;
}

const COSMETICS = itemsJson.cosmetics as RawCosmetic[];
const SHOP_INGREDIENTS = (itemsJson as { shop_ingredients?: RawShopIngredient[] }).shop_ingredients ?? [];
const INGREDIENT_NAMES = new Map((itemsJson.ingredients as Array<{ id: string; name: string }>).map((i) => [i.id, i.name]));

/** The wardrobe's slots, in the order the page lists them (GAME.md "Cosmetics"). */
export const WARDROBE_SLOTS = ['eyes', 'neck', 'mouth', 'head', 'body'] as const satisfies readonly SocketName[];
export type WardrobeSlot = (typeof WARDROBE_SLOTS)[number];

export const SLOT_NAMES: Record<WardrobeSlot, string> = { eyes: 'Eyes', neck: 'Neck', mouth: 'Mouth', head: 'Head', body: 'Body' };

/**
 * The rat model each items.json cosmetic is drawn with (src/actors/rat/cosmetics.ts). An owned item without one cannot be
 * worn yet (the wardrobe lists it as not ready); every Chapter 1 and Chapter 2 cosmetic has one (P3-019).
 */
export const WEARABLE: Readonly<Record<string, CosmeticId>> = {
  sunglasses: 'sunglasses',
  toothpick: 'toothpick',
  gold_chain: 'chain',
  // P3-019: Chapter 2.
  cigarette: 'cigarette',
  scarf_knit: 'scarfKnit',
  bandana_red: 'bandanaRed',
  hachimaki: 'hachimaki',
  fedora: 'fedora',
  // P4-016: Chapter 3.
  eye_patch: 'eyePatch',
  leather_vest: 'leatherVest',
  haori_mini: 'haoriMini',
  // P5-032: Chapter 4 (M40's reward, never sold).
  foil_tooth: 'foilTooth',
  // P6-010: Chapter 5 (the aviators sold after M41; the silent bell M49's reward, never sold).
  aviators_gold: 'aviatorsGold',
  silent_bell: 'silentBell',
  // P6-006: the hidden cheese prizes (cheeseSet.ts), one a chapter, never sold.
  rind_hat: 'rindHat',
  wax_hat_red: 'rindHatRed',
  rind_hat_smoked: 'rindHatSmoked',
  wax_hat_blue: 'rindHatBlue',
};

/** Item ids are snake_case; names in items.json may carry a note in brackets ("Soy sauce drop (in a fish-shaped ...)"). */
const plainName = (name: string): string => name.replace(/\s*\(.*\)\s*$/, '');

export const cosmeticById = (id: string): RawCosmetic | undefined => COSMETICS.find((c) => c.id === id);

/** The items.json id of a rat cosmetic id (old saves may list `chain` as owned), or the id itself. */
const itemOfWearable = (id: string): string => Object.entries(WEARABLE).find(([, w]) => w === id)?.[0] ?? id;

/** Whether the save owns a cosmetic (by items.json id; a rat cosmetic id in an old save counts too). */
export function ownsCosmetic(save: Pick<SaveData, 'cosmetics'>, itemId: string): boolean {
  return save.cosmetics.owned.some((o) => o === itemId || itemOfWearable(o) === itemId);
}

/** A mission is done on this save (a cosmetic's `unlock`). */
const missionDone = (save: Pick<SaveData, 'missions'>, id: string): boolean => save.missions[id]?.completed === true;

export type ShopState = 'buy' | 'poor' | 'owned' | 'locked';

/** One row of the shop. */
export interface ShopRow {
  kind: 'cosmetic' | 'ingredient';
  id: string;
  name: string;
  cost: number;
  /** buy: can be bought now; poor: unlocked but the purse is short; owned: a cosmetic already bought; locked: not sold yet. */
  state: ShopState;
  /** Cosmetics: the slot. */
  slot?: string;
  /** Cosmetics: the mission that unlocks it. Ingredients: how many the pantry holds. */
  unlock?: string;
  have?: number;
  /** items.json note in brackets, if any ("in a fish-shaped soy bottle"). */
  note?: string;
}

/** Why a purchase is refused (null: it can be bought). */
export type BuyRefusal = 'unknown' | 'reward_only' | 'locked' | 'owned' | 'poor';

function cosmeticRefusal(save: Pick<SaveData, 'cheese' | 'missions' | 'cosmetics'>, c: RawCosmetic): BuyRefusal | null {
  if (c.reward_only || !(c.cost > 0)) return 'reward_only';
  if (!missionDone(save, c.unlock)) return 'locked';
  if (ownsCosmetic(save, c.id)) return 'owned';
  if (save.cheese < c.cost) return 'poor';
  return null;
}

/** P3-020: an ingredient is on Obaa Miso's pantry page in this chapter on this save (its chapter reached, its `after` done). */
const ingredientSold = (save: Pick<SaveData, 'missions'>, i: RawShopIngredient, chapter: number): boolean => i.chapter <= chapter && (!i.after || missionDone(save, i.after));

/** Whether an item can be bought now, and why not. `chapter`: the story chapter the save is in (ingredients by chapter). */
export function buyRefusal(save: Pick<SaveData, 'cheese' | 'missions' | 'cosmetics'>, itemId: string, chapter = 1): BuyRefusal | null {
  const c = cosmeticById(itemId);
  if (c) return cosmeticRefusal(save, c);
  const ing = SHOP_INGREDIENTS.find((i) => i.id === itemId);
  if (!ing) return 'unknown';
  if (!ingredientSold(save, ing, chapter)) return 'locked';
  if (save.cheese < ing.cost) return 'poor';
  return null;
}

/**
 * The shop's cosmetic rows: every cosmetic that is sold (never a reward only one) and unlocked on this save, in items.json
 * order, owned ones included (shown as owned). `lockedLeft` counts the sold cosmetics still locked (the page says more come).
 */
export function shopCosmetics(save: Pick<SaveData, 'cheese' | 'missions' | 'cosmetics'>): { rows: ShopRow[]; lockedLeft: number } {
  const rows: ShopRow[] = [];
  let lockedLeft = 0;
  for (const c of COSMETICS) {
    if (c.reward_only || !(c.cost > 0)) continue;
    const why = cosmeticRefusal(save, c);
    if (why === 'locked') {
      lockedLeft++;
      continue;
    }
    rows.push({ kind: 'cosmetic', id: c.id, name: c.name, cost: c.cost, slot: c.slot, unlock: c.unlock, state: why === 'owned' ? 'owned' : why === 'poor' ? 'poor' : 'buy' });
  }
  return { rows, lockedLeft };
}

/**
 * The shop's ingredient rows for a chapter (items.json `shop_ingredients` with `chapter` up to it and their `after` mission
 * done), with the pantry count.
 */
export function shopIngredients(save: Pick<SaveData, 'cheese' | 'ingredients' | 'missions'>, chapter = 1): ShopRow[] {
  return SHOP_INGREDIENTS.filter((i) => ingredientSold(save, i, chapter)).map((i) => {
    const raw = INGREDIENT_NAMES.get(i.id) ?? i.id.replace(/_/g, ' ');
    const note = /\((.*)\)\s*$/.exec(raw)?.[1];
    return { kind: 'ingredient', id: i.id, name: plainName(raw), cost: i.cost, have: save.ingredients[i.id] ?? 0, state: save.cheese < i.cost ? 'poor' : 'buy', ...(note ? { note } : {}) };
  });
}

/**
 * Pure: a purchase applied to a copy of the save: the cost is paid, a cosmetic joins `cosmetics.owned`, an ingredient adds
 * one to the pantry. Null (nothing changes) when `buyRefusal` refuses it.
 */
export function buy(prev: SaveData, itemId: string, chapter = 1): { save: SaveData; spent: number; kind: 'cosmetic' | 'ingredient' } | null {
  if (buyRefusal(prev, itemId, chapter) !== null) return null;
  const save = JSON.parse(JSON.stringify(prev)) as SaveData;
  const c = cosmeticById(itemId);
  if (c) {
    save.cheese -= c.cost;
    save.cosmetics.owned = [...save.cosmetics.owned, c.id];
    return { save, spent: c.cost, kind: 'cosmetic' };
  }
  const ing = SHOP_INGREDIENTS.find((i) => i.id === itemId);
  if (!ing) return null;
  save.cheese -= ing.cost;
  save.ingredients = { ...save.ingredients, [ing.id]: (save.ingredients[ing.id] ?? 0) + 1 };
  return { save, spent: ing.cost, kind: 'ingredient' };
}

/** One choice on a wardrobe slot. */
export interface WardrobeOption {
  /** items.json id, or null for "nothing". */
  item: string | null;
  name: string;
  /** The rat cosmetic it puts on (null for nothing, or an item that has no model yet). */
  wear: CosmeticId | null;
}

/** A wardrobe slot: what can go on it (owned items of that slot that have a model) and what is on it now. */
export interface WardrobeSlotInfo {
  slot: WardrobeSlot;
  name: string;
  options: WardrobeOption[];
  /** The item on the slot now (items.json id), or null. */
  equipped: string | null;
  /** Owned items for the slot without a model yet (listed, not wearable). */
  notReady: string[];
}

/** The wardrobe's five slots for a save, in `WARDROBE_SLOTS` order. */
export function wardrobeSlots(save: Pick<SaveData, 'cosmetics'>): WardrobeSlotInfo[] {
  return WARDROBE_SLOTS.map((slot) => {
    const owned = COSMETICS.filter((c) => c.slot === slot && ownsCosmetic(save, c.id));
    const options: WardrobeOption[] = [{ item: null, name: 'Nothing', wear: null }];
    const notReady: string[] = [];
    for (const c of owned) {
      const wear = WEARABLE[c.id];
      if (wear) options.push({ item: c.id, name: c.name, wear });
      else notReady.push(c.id);
    }
    const on = save.cosmetics.equipped[slot] ?? null;
    return { slot, name: SLOT_NAMES[slot], options, equipped: on ? itemOfWearable(on) : null, notReady };
  });
}

/**
 * Pure: puts an owned item on its slot (or clears `slot` when `itemId` is null). Refuses (null) an item that is not owned,
 * has no model or does not fit the slot.
 */
export function equip(prev: SaveData, slot: WardrobeSlot, itemId: string | null): SaveData | null {
  if (!(WARDROBE_SLOTS as readonly string[]).includes(slot)) return null;
  const save = JSON.parse(JSON.stringify(prev)) as SaveData;
  if (itemId === null) {
    delete save.cosmetics.equipped[slot];
    return save;
  }
  const c = cosmeticById(itemId);
  const wear = WEARABLE[itemId];
  if (!c || c.slot !== slot || !wear || !ownsCosmetic(prev, itemId)) return null;
  save.cosmetics.equipped[slot] = wear;
  return save;
}
