import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';

/**
 * Mission rewards from the design data (P2-017): what a mission's first completion unlocks (missions.json `reward.unlocks`:
 * dish ids from items.json `dishes`, everything else is a cosmetic or gadget id) and the rank it gives (`reward.rank`). Pure
 * lookups, shared by the save migration and `progress.applyRun`.
 */
interface RawMission {
  id: string;
  reward?: { cheese?: number; unlocks?: string[]; rank?: string };
}

/** Story ranks, lowest first (GAME.md "Progression and economy"; denHubLogic RANKS holds the titles). */
export const RANK_ORDER: readonly string[] = ['pup', 'runner', 'courier', 'made_rat', 'wakagashira'];

const DISH_IDS = new Set((itemsJson.dishes as Array<{ id: string }>).map((d) => d.id));
const INGREDIENT_IDS = new Set((itemsJson.ingredients as Array<{ id: string }>).map((d) => d.id));
const RAW = missionsJson.missions as RawMission[];
/** P2-027: cosmetics Obaa Miso sells (a cost, not reward only): a mission unlock makes them buyable, not owned. */
const SHOP_COSMETIC_IDS = new Set((itemsJson.cosmetics as Array<{ id: string; cost: number; reward_only?: boolean }>).filter((c) => !c.reward_only && c.cost > 0).map((c) => c.id));

export const isDishId = (id: string): boolean => DISH_IDS.has(id);
export const isIngredientId = (id: string): boolean => INGREDIENT_IDS.has(id);
/** P2-027: a mission unlock that is a cosmetic the shop sells (it unlocks the shop row; buying it makes it owned). */
export const isShopCosmetic = (id: string): boolean => SHOP_COSMETIC_IDS.has(id);

/** Index of a rank in RANK_ORDER (-1 for an unknown id). */
export const rankIndex = (id: string | null | undefined): number => (id ? RANK_ORDER.indexOf(id) : -1);

/** The unlocks and rank a mission's first completion gives (none for TEST and other non story missions). */
export function missionRewards(id: string): { unlocks: string[]; rank: string | null } {
  const r = RAW.find((m) => m.id === id)?.reward;
  return { unlocks: [...(r?.unlocks ?? [])], rank: r?.rank ?? null };
}
