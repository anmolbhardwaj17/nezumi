import itemsJson from '../../harness/data/items.json';
import type { SaveData } from './save';
import { isThrowableId } from './rewards';

/**
 * Denki's workshop (P3-018, GAME.md "Progression and economy"), pure rules: the gadgets Haru owns (items.json `gadgets`),
 * the upgrades Denki builds for them (items.json `gadget_upgrades`: cheese plus parts found in missions), whether an upgrade
 * can be built, what building it does to the save, and what a built upgrade changes (the Thread-Line's hook range). No DOM,
 * no three: unit tested in workshop.test.ts.
 *
 * Save fields: `parts` (part id to count, from missions.json `reward.parts`), `gadgets.owned`, `gadgets.equipped`,
 * `gadgets.pouch` (P4-007: the throwable ready to throw) and `gadgets.upgrades` (upgrade id to level; 1 is built). Each
 * upgrade is built once.
 */

interface RawGadget {
  id: string;
  name: string;
  desc: string;
  unlock: string;
  uses_per_mission?: number;
  /** P4-007: a throwable (pouch slot), not a gadget slot item. */
  throwable?: boolean;
  /** P5-022: only a mission hands it out (the fish scrap): never owned, never in the workshop or the pouch. */
  mission_only?: boolean;
}
interface RawUpgrade {
  id: string;
  gadget: string;
  name: string;
  cost: number;
  parts: string[];
  desc?: string;
  effect?: { hook_range?: number; uses?: number; parry_window?: number; magnet_range?: number };
}

const GADGETS = itemsJson.gadgets as RawGadget[];
const UPGRADES = itemsJson.gadget_upgrades as RawUpgrade[];
const PART_IDS: readonly string[] = itemsJson.parts as string[];
const PART_NAMES = (itemsJson as { part_names?: Record<string, string> }).part_names ?? {};

/** The Thread-Line's hook range without an upgrade (m): the same as `MOVE.thread.range` (moveTuning.ts). */
export const BASE_HOOK_RANGE = 3;

/** P5-012: the bottle-cap shield's perfect block window without an upgrade (s): the same as `SHIELD.perfect` (systems/shield.ts). */
export const BASE_PARRY_WINDOW = 0.2;

/** P5-016: the magnet charm's pull range without an upgrade (m): the same as `MAGNET.range` (systems/magnet.ts). */
export const BASE_MAGNET_RANGE = 3;

/** Every part id, in items.json order. */
export const partIds = (): readonly string[] => PART_IDS;
export const isPartId = (id: string): boolean => PART_IDS.includes(id);
/** A part's display name ("LED bead"), or the id. */
export const partName = (id: string): string => PART_NAMES[id] ?? id;
/** A part's icon id: `icon_<id>`, except the magnet (`icon_magnet_part`; `icon_magnet_charm` is the gadget). */
export const partIcon = (id: string): string => (id === 'magnet' ? 'icon_magnet_part' : `icon_${id}`);

export const gadgetById = (id: string): RawGadget | undefined => GADGETS.find((g) => g.id === id);
export const upgradeById = (id: string): RawUpgrade | undefined => UPGRADES.find((u) => u.id === id);

/** An upgrade is built on this save. */
export const upgradeBuilt = (save: Pick<SaveData, 'gadgets'>, id: string): boolean => (save.gadgets.upgrades[id] ?? 0) >= 1;

export type UpgradeState = 'build' | 'built' | 'poor' | 'parts';

/** One upgrade row: what it costs, which parts it needs (and how many the save holds), and its state. */
export interface UpgradeRow {
  id: string;
  gadget: string;
  name: string;
  desc: string;
  cost: number;
  parts: Array<{ id: string; name: string; have: number }>;
  /** Parts still missing (ids, one per missing piece). */
  missing: string[];
  /** build: can be built now; built: done; poor: the parts are in but not the cheese; parts: a part is missing. */
  state: UpgradeState;
}

/** One gadget on the workshop's list. */
export interface GadgetRow {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** In its slot now: the gadget slot, or for a throwable the pouch. */
  equipped: boolean;
  /** P4-007: which slot it goes in: `gadget` (the Thread-Line) or `pouch` (the throwables). */
  slot: 'gadget' | 'pouch';
  /** The gadget's numbers now, as text ("Hook range: 4 m"). */
  stats: string[];
  upgrades: UpgradeRow[];
}

/** Parts needed by a list of part ids: id to count (a part listed twice needs two). */
const need = (ids: readonly string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
};

/** The workshop row of one upgrade on this save (null for an unknown id). */
export function upgradeRow(save: Pick<SaveData, 'cheese' | 'parts' | 'gadgets'>, id: string): UpgradeRow | null {
  const u = upgradeById(id);
  if (!u) return null;
  const missing: string[] = [];
  for (const [p, n] of need(u.parts)) for (let i = save.parts[p] ?? 0; i < n; i++) missing.push(p);
  const built = upgradeBuilt(save, id);
  const state: UpgradeState = built ? 'built' : missing.length > 0 ? 'parts' : save.cheese < u.cost ? 'poor' : 'build';
  return {
    id: u.id,
    gadget: u.gadget,
    name: u.name,
    desc: u.desc ?? '',
    cost: u.cost,
    parts: [...need(u.parts).keys()].map((p) => ({ id: p, name: partName(p), have: save.parts[p] ?? 0 })),
    missing,
    state,
  };
}

/** The Thread-Line's hook range on this save (m): an upgrade's `effect.hook_range` once built, else the base 3 m. */
export function hookRange(save: Pick<SaveData, 'gadgets'>): number {
  let r = BASE_HOOK_RANGE;
  for (const u of UPGRADES) if (u.gadget === 'thread_line' && u.effect?.hook_range !== undefined && upgradeBuilt(save, u.id)) r = Math.max(r, u.effect.hook_range);
  return r;
}

/**
 * P5-012: the bottle-cap shield's perfect block window on this save (s): Denki's Wider parry window (`effect.parry_window`)
 * once built, else the base 0.2 s.
 */
export function parryWindow(save: Pick<SaveData, 'gadgets'>): number {
  let w = BASE_PARRY_WINDOW;
  for (const u of UPGRADES) if (u.gadget === 'bottlecap_shield' && u.effect?.parry_window !== undefined && upgradeBuilt(save, u.id)) w = Math.max(w, u.effect.parry_window);
  return w;
}

/** P5-016: the magnet charm's pull range on this save (m): Denki's Stronger pull (`effect.magnet_range`) once built, else 3 m. */
export function magnetRange(save: Pick<SaveData, 'gadgets'>): number {
  let r = BASE_MAGNET_RANGE;
  for (const u of UPGRADES) if (u.gadget === 'magnet_charm' && u.effect?.magnet_range !== undefined && upgradeBuilt(save, u.id)) r = Math.max(r, u.effect.magnet_range);
  return r;
}

/**
 * P4-007: how many of a throwable Haru carries on a job: items.json `uses_per_mission` (pellets 2, the firecracker 1), or a
 * built upgrade's `effect.uses` (Third pellet: 3). 0 for anything that is not a throwable.
 */
export function throwUses(save: Pick<SaveData, 'gadgets'> | null, id: string): number {
  const g = gadgetById(id);
  if (!g || !isThrowableId(id)) return 0;
  let n = g.uses_per_mission ?? 1;
  if (save) for (const u of UPGRADES) if (u.gadget === id && u.effect?.uses !== undefined && upgradeBuilt(save, u.id)) n = Math.max(n, u.effect.uses);
  return n;
}

/** The gadget's numbers shown on its page. Gadgets without a built system yet show none. */
function gadgetStats(save: Pick<SaveData, 'gadgets'>, g: RawGadget): string[] {
  if (g.id === 'thread_line') return [`Hook range: ${hookRange(save)} m`];
  if (g.id === 'bottlecap_shield') return [`Perfect block window: ${parryWindow(save)} s`];
  if (g.id === 'magnet_charm') return [`Pull range: ${magnetRange(save)} m`];
  if (isThrowableId(g.id)) return [`Uses per job: ${throwUses(save, g.id)}`];
  if (g.uses_per_mission !== undefined) return [`Uses per job: ${g.uses_per_mission}`];
  return [];
}

/** P5-009: a save's missions, when the caller has them (the workshop's unlock times). */
type WithMissions = { missions?: SaveData['missions'] };

/**
 * P5-009: the gadget ids Haru has: the save's `gadgets.owned` plus every gadget whose items.json `unlock` mission is
 * completed (the shield after M33, the magnet after M35), so the workshop lists a gadget from its mission on even when the
 * save never ran that mission's rewards (a debug save, an old save). Owned order first, then items.json order.
 */
export function ownedGadgets(save: Pick<SaveData, 'gadgets'> & WithMissions): string[] {
  const out = save.gadgets.owned.filter((id) => !isMissionOnly(id));
  for (const g of GADGETS) if (!out.includes(g.id) && !g.mission_only && g.unlock && save.missions?.[g.unlock]?.completed === true) out.push(g.id);
  return out;
}

/** P5-022: a throwable only missions hand out (the fish scrap): the workshop never lists it, the pouch never holds it. */
export const isMissionOnly = (id: string): boolean => gadgetById(id)?.mission_only === true;

/** The gadgets the save has (`ownedGadgets`), in items.json order, each with its upgrades. */
export function workshopGadgets(save: Pick<SaveData, 'cheese' | 'parts' | 'gadgets'> & WithMissions): GadgetRow[] {
  const owned = ownedGadgets(save);
  return GADGETS.filter((g) => owned.includes(g.id)).map((g) => ({
    id: g.id,
    name: g.name,
    desc: g.desc,
    icon: `icon_${g.id}`,
    equipped: isThrowableId(g.id) ? save.gadgets.pouch === g.id : save.gadgets.equipped === g.id,
    slot: isThrowableId(g.id) ? ('pouch' as const) : ('gadget' as const),
    stats: gadgetStats(save, g),
    upgrades: UPGRADES.filter((u) => u.gadget === g.id)
      .map((u) => upgradeRow(save, u.id))
      .filter((r): r is UpgradeRow => r !== null),
  }));
}

/** The parts the save holds, in items.json order (only counts above 0). */
export function heldParts(save: Pick<SaveData, 'parts'>): Array<{ id: string; name: string; icon: string; n: number }> {
  return PART_IDS.filter((p) => (save.parts[p] ?? 0) > 0).map((p) => ({ id: p, name: partName(p), icon: partIcon(p), n: save.parts[p] ?? 0 }));
}

/** The bench's Workshop spot is there once Denki has something to show: a gadget owned or a part found. */
export const workshopOpen = (save: Pick<SaveData, 'parts' | 'gadgets'> & WithMissions): boolean => ownedGadgets(save).length > 0 || Object.values(save.parts).some((n) => n > 0);

export type UpgradeRefusal = 'unknown' | 'no_gadget' | 'built' | 'parts' | 'poor';

/** Why an upgrade cannot be built now, or null when it can. */
export function upgradeRefusal(save: Pick<SaveData, 'cheese' | 'parts' | 'gadgets'> & WithMissions, id: string): UpgradeRefusal | null {
  const u = upgradeById(id);
  if (!u) return 'unknown';
  if (!ownedGadgets(save).includes(u.gadget)) return 'no_gadget';
  const row = upgradeRow(save, id);
  if (!row || row.state === 'built') return 'built';
  if (row.state === 'parts') return 'parts';
  if (row.state === 'poor') return 'poor';
  return null;
}

/**
 * Builds an upgrade: pays its cheese, uses its parts (a count that reaches 0 is dropped) and marks it built (level 1).
 * Returns a new save and what was spent, or null when `upgradeRefusal` refuses it. The input is not changed.
 */
export function buildUpgrade<T extends Pick<SaveData, 'cheese' | 'parts' | 'gadgets'> & WithMissions>(save: T, id: string): { save: T; spent: number; used: string[] } | null {
  if (upgradeRefusal(save, id) !== null) return null;
  const u = upgradeById(id);
  if (!u) return null;
  const parts = { ...save.parts };
  for (const p of u.parts) {
    const left = (parts[p] ?? 0) - 1;
    if (left > 0) parts[p] = left;
    else delete parts[p];
  }
  const next = { ...save, cheese: save.cheese - u.cost, parts, gadgets: { ...save.gadgets, upgrades: { ...save.gadgets.upgrades, [id]: 1 } } };
  return { save: next, spent: u.cost, used: [...u.parts] };
}

/**
 * Puts an owned gadget in Haru's slot (null empties it). P4-007: a throwable goes in the pouch instead (the gadget slot keeps
 * the Thread-Line). P5-012: the slot holds one gadget (the Thread-Line, the shield or the magnet): putting one in takes the
 * other out. Returns a new gadgets record, or null for a gadget not owned.
 */
export function equipGadget(gadgets: SaveData['gadgets'], id: string | null): SaveData['gadgets'] | null {
  if (id !== null && !gadgets.owned.includes(id)) return null;
  if (isThrowableId(id)) return { ...gadgets, pouch: id };
  return { ...gadgets, equipped: id };
}

/** Adds parts (one each per id listed; repeats add more). Unknown ids are skipped. */
export function addParts(parts: Readonly<Record<string, number>>, ids: readonly string[]): Record<string, number> {
  const next = { ...parts };
  for (const id of ids) if (isPartId(id)) next[id] = (next[id] ?? 0) + 1;
  return next;
}
