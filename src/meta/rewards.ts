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

/** P6-005: a step inside a rank (Courier II): the core mission that gives it, and Tetsu's line for the results card. */
export interface RankStep {
  id: string;
  name: string;
  from: string;
  line: string;
  voice: string;
}
interface RawRank {
  id: string;
  name: string;
  /** The title of the rank's first step, when it has steps (Courier I). */
  first?: string;
  line?: string;
  steps?: RankStep[];
}
const RANKS = itemsJson.ranks as RawRank[];

/** P6-005: the steps of a rank after its first, lowest first (none for Pup, Runner and Wakagashira). */
export const rankSteps = (rankId: string): readonly RankStep[] => RANKS.find((r) => r.id === rankId)?.steps ?? [];

/** P6-005: the step a mission's first completion gives while Haru holds `rankId`, or null. */
export const rankStepAt = (rankId: string, missionId: string): RankStep | null => rankSteps(rankId).find((s) => s.from === missionId) ?? null;

/** P6-005: the rank's title by the missions done: its highest step reached, else its first (Courier I). */
export function rankTitle(rankId: string, done: (missionId: string) => boolean): string {
  const r = RANKS.find((x) => x.id === rankId);
  if (!r) return rankId;
  const reached = (r.steps ?? []).filter((s) => done(s.from));
  return reached[reached.length - 1]?.name ?? r.first ?? r.name;
}

/** P2-021: the display name of a rank or a rank step (items.json `ranks`), or the id when it is unknown. */
export function rankName(id: string): string {
  const r = RANKS.find((x) => x.id === id);
  if (r) return r.first ?? r.name;
  return RANKS.flatMap((x) => x.steps ?? []).find((s) => s.id === id)?.name ?? id;
}

/** P6-004: what Tetsu says when Haru reaches a rank or a rank step (P6-005), for the results card. */
export function rankLine(id: string): string | null {
  const r = RANKS.find((x) => x.id === id);
  if (r) return r.line ?? null;
  return RANKS.flatMap((x) => x.steps ?? []).find((s) => s.id === id)?.line ?? null;
}
