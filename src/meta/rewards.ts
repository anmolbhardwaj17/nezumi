import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';

/**
 * Mission rewards from the design data (P2-017): what a mission's first completion unlocks (missions.json `reward.unlocks`:
 * dish ids from items.json `dishes`, everything else is a cosmetic or gadget id) and the rank it gives (`reward.rank`). Pure
 * lookups, shared by the save migration and `progress.applyRun`.
 */
interface RawMission {
  id: string;
  reward?: { cheese?: number; unlocks?: string[]; rank?: string; parts?: string[]; ingredients?: string[] };
  /** Core 30 (P2-160): what a core mission took over from held back ones; `unlocks` apply with its own reward. */
  moved_in?: { unlocks?: string[] };
}

/** Story ranks, lowest first (GAME.md "Progression and economy"; denHubLogic RANKS holds the titles). */
export const RANK_ORDER: readonly string[] = ['pup', 'runner', 'courier', 'made_rat', 'wakagashira'];

const DISH_IDS = new Set((itemsJson.dishes as Array<{ id: string }>).map((d) => d.id));
const INGREDIENT_IDS = new Set((itemsJson.ingredients as Array<{ id: string }>).map((d) => d.id));
const RAW = missionsJson.missions as RawMission[];
/** P2-027: cosmetics Obaa Miso sells (a cost, not reward only): a mission unlock makes them buyable, not owned. */
const SHOP_COSMETIC_IDS = new Set((itemsJson.cosmetics as Array<{ id: string; cost: number; reward_only?: boolean }>).filter((c) => !c.reward_only && c.cost > 0).map((c) => c.id));

const GADGET_IDS = new Set((itemsJson.gadgets as Array<{ id: string }>).map((d) => d.id));
/** P4-007: the throwables (items.json gadgets with `throwable`: the pepper pellet, the firecracker): pouch items, never the gadget slot. */
const THROWABLE_IDS = new Set((itemsJson.gadgets as Array<{ id: string; throwable?: boolean }>).filter((d) => d.throwable === true).map((d) => d.id));

export const isDishId = (id: string): boolean => DISH_IDS.has(id);
/** P3-017: a gadget id (items.json `gadgets`: the Thread-Line ...): owned in the save's gadget slot list, not as a cosmetic. */
export const isGadgetId = (id: string): boolean => GADGET_IDS.has(id);
/** P4-007: a throwable (items.json gadget with `throwable`): owned in `gadgets.owned`, readied in the pouch slot (`gadgets.pouch`). */
export const isThrowableId = (id: string | null | undefined): boolean => typeof id === 'string' && THROWABLE_IDS.has(id);
export const isIngredientId = (id: string): boolean => INGREDIENT_IDS.has(id);
/** P2-027: a mission unlock that is a cosmetic the shop sells (it unlocks the shop row; buying it makes it owned). */
export const isShopCosmetic = (id: string): boolean => SHOP_COSMETIC_IDS.has(id);

/** Index of a rank in RANK_ORDER (-1 for an unknown id). */
export const rankIndex = (id: string | null | undefined): number => (id ? RANK_ORDER.indexOf(id) : -1);

/**
 * The unlocks and rank a mission's first completion gives (none for TEST and other non story missions): its
 * `reward.unlocks` plus the `moved_in.unlocks` it took over from held back missions (Core 30, P2-160), each id once.
 */
export function missionRewards(id: string): { unlocks: string[]; rank: string | null } {
  const m = RAW.find((x) => x.id === id);
  const r = m?.reward;
  return { unlocks: [...new Set([...(r?.unlocks ?? []), ...movedUnlocks(id)])], rank: r?.rank ?? null };
}

/** P3-018: the gadget parts a mission's first completion gives (missions.json `reward.parts`: M18's spring, LED bead and wire coil). */
export function missionParts(id: string): string[] {
  return [...(RAW.find((x) => x.id === id)?.reward?.parts ?? [])];
}

/**
 * P4-017: the pantry ingredients a mission's first completion gives (missions.json `reward.ingredients`: M22's katsuobushi
 * from Karasu). Unknown ids are dropped.
 */
export function missionIngredients(id: string): string[] {
  return (RAW.find((x) => x.id === id)?.reward?.ingredients ?? []).filter((i) => INGREDIENT_IDS.has(i));
}

/** Core 30 (P2-160): the unlocks a core mission took over from held back ones (missions.json `moved_in.unlocks`). */
export function movedUnlocks(id: string): string[] {
  return [...(RAW.find((x) => x.id === id)?.moved_in?.unlocks ?? [])];
}

/** P2-021: the display name of an unlock (a dish, a cosmetic or a gadget in items.json), or the id when it has none. */
export function unlockName(id: string): string {
  const lists = [itemsJson.dishes, itemsJson.cosmetics, itemsJson.gadgets] as Array<Array<{ id: string; name?: string }>>;
  for (const l of lists) {
    const hit = l.find((x) => x.id === id);
    if (hit?.name) return hit.name;
  }
  return id;
}

/** P2-021: the display name of a rank (items.json `ranks`), or the id when it is unknown. */
export function rankName(id: string): string {
  return (itemsJson.ranks as Array<{ id: string; name: string }>).find((r) => r.id === id)?.name ?? id;
}

/** P6-004: what Tetsu says when Haru reaches a rank (items.json `ranks`), for the results card. */
export function rankLine(id: string): string | null {
  return (itemsJson.ranks as Array<{ id: string; line?: string }>).find((r) => r.id === id)?.line ?? null;
}
