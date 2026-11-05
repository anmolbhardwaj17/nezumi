import type { CosmeticId, SocketName } from '../actors/rat';
import { grantCheesePrizes } from './cheeseSet';
import { isDishId, isGadgetId, isShopCosmetic, isThrowableId, missionParts, missionRewards, movedUnlocks, rankIndex } from './rewards';
import { addParts } from './workshop';

/**
 * Save data, version 8 (v2 added `cardsSeen`, P2-111; v3 the kitchen and the rewards, P2-017; v4 the Core 30 moved
 * unlocks and `eventsSeen`, P2-160; v5 the gadget slot `gadgets.equipped`, P3-017; v6 the gadget `parts`, P3-018; v7 the
 * throwable pouch slot `gadgets.pouch`, P4-007; v8 the save's secret `codes`, P4-030). Stored as JSON in localStorage key `nezumi.save.v1` (every access in try/catch, memory fallback).
 * Reading always goes through `migrate`, which accepts any older shape (or garbage) and returns a valid current save,
 * so a bad or old save can never crash the game. To change the shape: bump `SAVE_VERSION`, add a step to `MIGRATIONS`,
 * add a test in save.test.ts.
 */
export const SAVE_VERSION = 8;
export const SAVE_KEY = 'nezumi.save.v1';

export type Grade = 'S' | 'A' | 'B' | 'C';

export interface MissionRecord {
  completed: boolean;
  plays: number;
  bestTimeSec: number | null;
  /** Fewest detections in a completed run. */
  bestDetections: number | null;
  bestGrade: Grade | null;
  /** Cheese pickup ids found, ever (each pays out once). */
  cheeseFound: string[];
  optionalDone: string[];
}

export interface SaveData {
  version: typeof SAVE_VERSION;
  /** Currency. */
  cheese: number;
  missions: Record<string, MissionRecord>;
  cosmetics: { owned: string[]; equipped: Partial<Record<SocketName, CosmeticId>> };
  /**
   * Gadgets owned (items.json `gadgets` ids, the throwables too), the one in Haru's slot (P3-017: owned, never a throwable,
   * or null), the throwable ready in his pouch (P4-007: owned and a throwable, or null; Denki's workshop sets it) and upgrade levels.
   */
  gadgets: { owned: string[]; equipped: string | null; pouch: string | null; upgrades: Record<string, number> };
  /** The dish buff for the next mission, if any. */
  buff: { dish: string; grade: Grade } | null;
  /** Mission last started, for "Continue". */
  lastMission: string | null;
  /** Chapter cards already shown on this save ('ch1_start', 'ch1_complete'; P2-111): each plays once. */
  cardsSeen: string[];
  /** P2-017: ingredients in the den pantry (items.json ingredient id to count; only counts above 0 are kept). */
  ingredients: Record<string, number>;
  /** P2-017: dishes Obaa Miso has taught (items.json dish ids, from mission reward unlocks). */
  dishes: string[];
  /** P2-017: the story rank (GAME.md ranks, missions.json `reward.rank`), raised once by a mission's first completion. */
  rank: string;
  /** P2-017: missions whose missions.json rewards (unlocks, rank) were applied, so they apply once ever. */
  rewardsApplied: string[];
  /** P2-017: cooking step kinds whose Obaa Miso tip has shown (each tip shows the first time its step appears). */
  tipsSeen: string[];
  /** P2-160: story events that play once per save and have already played (den lines: 'den_miso_runner'). */
  eventsSeen: string[];
  /** P3-018: gadget parts held for Denki's upgrades (items.json `parts` id to count; only counts above 0 are kept). */
  parts: Record<string, number>;
  /**
   * P4-030: four digit secrets of this save by name, each drawn once (`MissionRuntime.secretCode`): `evidence_room` is the
   * code on Mori's notebook page (M26), the door of the koban's evidence room takes it (M35).
   */
  codes: Record<string, string>;
  /**
   * P4-070: the checkpoint of the unfinished `lastMission` reached last (1 based, `MissionDef.checkpoints`), written the
   * moment it is reached, so Continue after a reload or a crash picks up there. Null when none was reached or the mission
   * was finished. An optional field normalized to null: no version bump, so an older build reading this save keeps it
   * (a bump would make an older open tab discard the save, P4-070).
   */
  resume: { mission: string; checkpoint: number } | null;
}

export const GRADES: readonly Grade[] = ['S', 'A', 'B', 'C'];
const COSMETIC_IDS: readonly string[] = ['sunglasses', 'chain', 'silverChain', 'earring', 'toothpick', 'capsule', 'bandage', 'bandana', 'haori', 'spectacles', 'misoSpectacles', 'apron', 'ledBead', 'cigarette', 'scarfKnit', 'bandanaRed', 'hachimaki', 'fedora', 'eyePatch', 'leatherVest', 'haoriMini', 'foilTooth', 'aviatorsGold', 'silentBell', 'haoriGinko', 'rindHat', 'rindHatRed', 'rindHatSmoked', 'rindHatBlue'];
const SLOTS: readonly string[] = ['eyes', 'neck', 'mouth', 'head', 'body', 'tail', 'earL', 'earR'];

export const emptyMissionRecord = (): MissionRecord => ({ completed: false, plays: 0, bestTimeSec: null, bestDetections: null, bestGrade: null, cheeseFound: [], optionalDone: [] });

export const defaultSave = (): SaveData => ({
  version: SAVE_VERSION,
  cheese: 0,
  missions: {},
  cosmetics: { owned: [], equipped: {} },
  gadgets: { owned: [], equipped: null, pouch: null, upgrades: {} },
  buff: null,
  lastMission: null,
  cardsSeen: [],
  ingredients: {},
  dishes: [],
  rank: 'pup',
  rewardsApplied: [],
  tipsSeen: [],
  eventsSeen: [],
  parts: {},
  codes: {},
  resume: null,
});

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, v) : fallback);
const strList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);

/** Version 0 was the unversioned prototype save: `{ cheese, completed: string[], equipped: {slot: id} }`. */
function v0ToV1(raw: Obj): Obj {
  const missions: Obj = {};
  for (const id of strList(raw['completed'])) missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1 };
  const equipped = isObj(raw['equipped']) ? raw['equipped'] : {};
  return { version: 1, cheese: raw['cheese'], missions, cosmetics: { owned: Object.values(equipped), equipped }, gadgets: { owned: [], upgrades: {} }, buff: null, lastMission: null };
}

/**
 * Version 2 adds `cardsSeen` (P2-111). A save that already started or finished a mission of Chapter 1 has seen its start
 * card in spirit: it is marked seen so an old save does not get the card in the middle of the chapter.
 */
function v1ToV2(raw: Obj): Obj {
  const missions = isObj(raw['missions']) ? Object.keys(raw['missions']) : [];
  const last = typeof raw['lastMission'] === 'string' ? [raw['lastMission']] : [];
  const started = [...missions, ...last].some((id) => /^M(0[1-9]|10)$/.test(id));
  return { ...raw, version: 2, cardsSeen: started ? ['ch1_start'] : [] };
}

/**
 * Version 3 adds the kitchen and the rewards (P2-017): an empty pantry, no tips seen, and the missions.json rewards of every
 * mission already completed (dishes, reward only cosmetics, rank) applied once, so an old save keeps what it earned.
 */
function v2ToV3(raw: Obj): Obj {
  const out: Obj = { ...raw, version: 3, ingredients: {}, dishes: [], rank: 'pup', rewardsApplied: [], tipsSeen: [] };
  const missions = isObj(raw['missions']) ? raw['missions'] : {};
  const done = Object.entries(missions)
    .filter(([, rec]) => isObj(rec) && rec['completed'] === true)
    .map(([id]) => id);
  const cosmetics = isObj(raw['cosmetics']) ? { ...raw['cosmetics'] } : { owned: [], equipped: {} };
  const owned = strList(cosmetics['owned']);
  const dishes: string[] = [];
  let rank = 'pup';
  for (const id of done) {
    const r = missionRewards(id);
    // P2-027: a cosmetic the shop sells is only unlocked by the mission (bought in Obaa Miso's shop), never owned here.
    for (const u of r.unlocks) if (!isShopCosmetic(u)) (isDishId(u) ? dishes : owned).push(u);
    if (r.rank && rankIndex(r.rank) > rankIndex(rank)) rank = r.rank;
  }
  out['cosmetics'] = { ...cosmetics, owned: [...new Set(owned)] };
  out['dishes'] = [...new Set(dishes)];
  out['rank'] = rank;
  out['rewardsApplied'] = done;
  return out;
}

/**
 * Version 4 (P2-160, Core 30): core missions took over unlocks from held back ones (missions.json `moved_in.unlocks`: M02
 * Cheese Rind Ramen, M05 Menma Crunch, M04 the sunglasses and the toothpick). A save that already finished such a mission
 * gets them once here: dishes are taught, reward only items owned; a cosmetic the shop sells needs nothing (its shop row
 * opens because its items.json mission is done). Adds an empty `eventsSeen`.
 */
function v3ToV4(raw: Obj): Obj {
  const out: Obj = { ...raw, version: 4, eventsSeen: [] };
  const missions = isObj(raw['missions']) ? raw['missions'] : {};
  const done = Object.entries(missions)
    .filter(([, rec]) => isObj(rec) && rec['completed'] === true)
    .map(([id]) => id);
  const dishes = strList(raw['dishes']);
  const cosmetics = isObj(raw['cosmetics']) ? { ...raw['cosmetics'] } : { owned: [], equipped: {} };
  const owned = strList(cosmetics['owned']);
  for (const id of done) {
    for (const u of movedUnlocks(id)) {
      if (isShopCosmetic(u)) continue;
      const list = isDishId(u) ? dishes : owned;
      if (!list.includes(u)) list.push(u);
    }
  }
  out['dishes'] = dishes;
  out['cosmetics'] = { ...cosmetics, owned };
  return out;
}

/**
 * Version 5 (P3-017) adds the gadget slot: `gadgets.equipped`. Mission rewards used to put a gadget unlock (M18's
 * Thread-Line) in the cosmetics list: it moves to `gadgets.owned`, and the first owned gadget goes in the slot.
 */
function v4ToV5(raw: Obj): Obj {
  const cosmetics = isObj(raw['cosmetics']) ? { ...raw['cosmetics'] } : { owned: [], equipped: {} };
  const was = strList(cosmetics['owned']);
  const gadgets = isObj(raw['gadgets']) ? { ...raw['gadgets'] } : { owned: [], upgrades: {} };
  const owned = strList(gadgets['owned']);
  for (const id of was) if (isGadgetId(id) && !owned.includes(id)) owned.push(id);
  return { ...raw, version: 5, cosmetics: { ...cosmetics, owned: was.filter((id) => !isGadgetId(id)) }, gadgets: { ...gadgets, owned, equipped: owned[0] ?? null } };
}

/**
 * Version 6 (P3-018) adds the gadget parts for Denki's workshop: `parts`. A mission whose rewards were already applied gives
 * its missions.json `reward.parts` here once (M18's spring, LED bead and wire coil), so an old save can still build the
 * Thread-Line's Long line.
 */
function v5ToV6(raw: Obj): Obj {
  let parts: Record<string, number> = {};
  for (const id of strList(raw['rewardsApplied'])) parts = addParts(parts, missionParts(id));
  return { ...raw, version: 6, parts };
}

/**
 * Version 7 (P4-007) adds the pouch slot for throwables: `gadgets.pouch`. A throwable the gadget slot took (a mission reward
 * goes in an empty slot) moves to the pouch and the slot empties; else the first owned throwable is in the pouch.
 */
function v6ToV7(raw: Obj): Obj {
  const gadgets = isObj(raw['gadgets']) ? { ...raw['gadgets'] } : { owned: [], equipped: null, upgrades: {} };
  const owned = strList(gadgets['owned']);
  const eq = typeof gadgets['equipped'] === 'string' ? gadgets['equipped'] : null;
  const pouch = isThrowableId(eq) ? eq : (owned.find((id) => isThrowableId(id)) ?? null);
  return { ...raw, version: 7, gadgets: { ...gadgets, equipped: isThrowableId(eq) ? null : eq, pouch } };
}

/** Version 8 (P4-030) adds the save's secret codes: `codes` (none drawn yet; M26 draws the evidence room's). */
function v7ToV8(raw: Obj): Obj {
  return { ...raw, version: 8, codes: {} };
}

/** `MIGRATIONS[n]` upgrades a version n save to n+1. */
export const MIGRATIONS: Record<number, (raw: Obj) => Obj> = { 0: v0ToV1, 1: v1ToV2, 2: v2ToV3, 3: v3ToV4, 4: v4ToV5, 5: v5ToV6, 6: v6ToV7, 7: v7ToV8 };

/** P3-017: the gadget in Haru's slot: the equipped one when it is owned (and not a throwable, P4-007), else null. */
export function equippedGadget(g: { owned: readonly string[]; equipped: string | null }): string | null {
  return g.equipped !== null && g.owned.includes(g.equipped) && !isThrowableId(g.equipped) ? g.equipped : null;
}

/** P4-007: the throwable in Haru's pouch: the pouch one when it is owned and a throwable, else null. */
export function pouchItem(g: { owned: readonly string[]; pouch?: string | null }): string | null {
  const p = g.pouch ?? null;
  return p !== null && g.owned.includes(p) && isThrowableId(p) ? p : null;
}

function cleanRecord(v: unknown): MissionRecord {
  const d = emptyMissionRecord();
  if (!isObj(v)) return d;
  const grade = v['bestGrade'];
  return {
    completed: v['completed'] === true,
    plays: Math.floor(num(v['plays'], 0)),
    bestTimeSec: typeof v['bestTimeSec'] === 'number' && Number.isFinite(v['bestTimeSec']) ? Math.max(0, v['bestTimeSec']) : null,
    bestDetections: typeof v['bestDetections'] === 'number' && Number.isFinite(v['bestDetections']) ? Math.max(0, Math.floor(v['bestDetections'])) : null,
    bestGrade: typeof grade === 'string' && (GRADES as readonly string[]).includes(grade) ? (grade as Grade) : null,
    cheeseFound: strList(v['cheeseFound']),
    optionalDone: strList(v['optionalDone']),
  };
}

/** Fills and clamps every field of a current-version save. Unknown fields are dropped. */
export function normalizeSave(raw: unknown): SaveData {
  const d = defaultSave();
  if (!isObj(raw)) return d;
  d.cheese = Math.floor(num(raw['cheese'], 0));
  if (isObj(raw['missions'])) for (const [id, rec] of Object.entries(raw['missions'])) d.missions[id] = cleanRecord(rec);
  if (isObj(raw['cosmetics'])) {
    d.cosmetics.owned = strList(raw['cosmetics']['owned']);
    const eq = raw['cosmetics']['equipped'];
    if (isObj(eq)) for (const [slot, id] of Object.entries(eq)) if (SLOTS.includes(slot) && typeof id === 'string' && COSMETIC_IDS.includes(id)) d.cosmetics.equipped[slot as SocketName] = id as CosmeticId;
  }
  if (isObj(raw['gadgets'])) {
    d.gadgets.owned = strList(raw['gadgets']['owned']);
    const eq = raw['gadgets']['equipped'];
    d.gadgets.equipped = typeof eq === 'string' && d.gadgets.owned.includes(eq) ? eq : null;
    // P4-007: a throwable never sits in the gadget slot (a reward unlock fills an empty slot with whatever it gives): it goes
    // to the pouch when that is empty. The pouch holds an owned throwable; an empty pouch takes the first one owned.
    const pouch = raw['gadgets']['pouch'];
    d.gadgets.pouch = typeof pouch === 'string' && d.gadgets.owned.includes(pouch) && isThrowableId(pouch) ? pouch : null;
    if (isThrowableId(d.gadgets.equipped)) {
      d.gadgets.pouch ??= d.gadgets.equipped;
      d.gadgets.equipped = null;
    }
    d.gadgets.pouch ??= d.gadgets.owned.find((id) => isThrowableId(id)) ?? null;
    const up = raw['gadgets']['upgrades'];
    if (isObj(up)) for (const [id, lvl] of Object.entries(up)) d.gadgets.upgrades[id] = Math.floor(num(lvl, 0));
  }
  const buff = raw['buff'];
  if (isObj(buff) && typeof buff['dish'] === 'string') {
    const g = buff['grade'];
    d.buff = { dish: buff['dish'], grade: typeof g === 'string' && (GRADES as readonly string[]).includes(g) ? (g as Grade) : 'C' };
  }
  d.lastMission = typeof raw['lastMission'] === 'string' ? raw['lastMission'] : null;
  d.cardsSeen = strList(raw['cardsSeen']);
  if (isObj(raw['ingredients'])) {
    for (const [id, n] of Object.entries(raw['ingredients'])) {
      const c = Math.floor(num(n, 0));
      if (c > 0) d.ingredients[id] = c;
    }
  }
  d.dishes = strList(raw['dishes']);
  d.rank = typeof raw['rank'] === 'string' && raw['rank'] !== '' ? raw['rank'] : 'pup';
  d.rewardsApplied = strList(raw['rewardsApplied']);
  d.tipsSeen = strList(raw['tipsSeen']);
  d.eventsSeen = strList(raw['eventsSeen']);
  if (isObj(raw['parts'])) {
    for (const [id, n] of Object.entries(raw['parts'])) {
      const c = Math.floor(num(n, 0));
      if (c > 0) d.parts[id] = c;
    }
  }
  if (isObj(raw['codes'])) for (const [id, c] of Object.entries(raw['codes'])) if (typeof c === 'string' && /^\d{4}$/.test(c)) d.codes[id] = c;
  const res = raw['resume'];
  if (isObj(res) && typeof res['mission'] === 'string' && typeof res['checkpoint'] === 'number' && Number.isInteger(res['checkpoint']) && res['checkpoint'] >= 1) {
    d.resume = { mission: res['mission'], checkpoint: res['checkpoint'] };
  }
  // P6-006: a chapter's hidden cheese prize, also for a save that held a full set before the prizes existed (no version bump).
  grantCheesePrizes(d);
  return d;
}

export interface MigrateResult {
  save: SaveData;
  /** Version found in the stored data (0 when it had none). */
  from: number;
  /** True when the data could not be used (not an object, or a newer version than this build knows). */
  discarded: boolean;
}

/** Any stored value in, a valid current save out. A save from a newer build is discarded rather than corrupted. */
export function migrate(raw: unknown): MigrateResult {
  if (!isObj(raw)) return { save: defaultSave(), from: 0, discarded: raw !== null && raw !== undefined };
  let v = typeof raw['version'] === 'number' && Number.isInteger(raw['version']) && raw['version'] >= 0 ? raw['version'] : 0;
  const from = v;
  if (v > SAVE_VERSION) return { save: defaultSave(), from, discarded: true };
  let cur: Obj = raw;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) return { save: defaultSave(), from, discarded: true };
    cur = step(cur);
    v++;
  }
  return { save: normalizeSave(cur), from, discarded: false };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Reads and writes the save. Storage may be missing or throw (private window): the in-memory copy keeps working. */
export class SaveStore {
  private value: SaveData = defaultSave();
  private readonly listeners = new Set<(s: SaveData) => void>();
  /** True when stored data was thrown away on load (newer version or garbage), so the UI can say so once. */
  discarded = false;
  /**
   * P4-070: the stored save is from a newer build (an old tab or a stale page): this store never writes, so the newer save
   * is never replaced by a default one. The game still runs on the in-memory copy; a reload picks up the new build.
   */
  readOnly = false;
  /** P4-070: how many times the save was written to storage (debug `ui('loadTrouble').save`, tests). */
  writes = 0;
  /** P4-070: the text this store last read or wrote (a different stored text was written by someone else). */
  private lastText: string | null = null;
  /** P4-070: the last write failed (storage full or blocked): `flush` tries again. */
  private dirty = false;

  constructor(private readonly storage: StorageLike | null = null) {}

  load(): SaveData {
    try {
      const txt = this.storage?.getItem(SAVE_KEY);
      this.lastText = txt ?? null;
      if (txt) {
        const r = migrate(JSON.parse(txt));
        this.value = r.save;
        this.discarded = r.discarded;
        this.readOnly = r.discarded && r.from > SAVE_VERSION;
        // Write the migrated shape back so old data is upgraded once.
        if (!r.discarded && r.from !== SAVE_VERSION) this.persist();
      }
    } catch {
      this.value = defaultSave();
      this.discarded = true;
    }
    return this.get();
  }

  /**
   * P4-070: another tab (or a stale page of an older build) wrote the save: take its value, so this page never writes its
   * older copy over it later. `txt` is the new stored text (null: it was removed). Subscribers hear the change.
   */
  adoptExternal(txt: string | null): void {
    if (this.readOnly) return;
    try {
      if (txt === null) {
        this.value = defaultSave();
      } else {
        const r = migrate(JSON.parse(txt));
        if (r.discarded) {
          // A newer build saved: stop writing (its save must survive), keep playing on the copy in memory.
          if (r.from > SAVE_VERSION) this.readOnly = true;
          return;
        }
        this.value = r.save;
      }
      this.lastText = txt;
    } catch {
      return;
    }
    for (const fn of [...this.listeners]) fn(this.get());
  }

  /**
   * P4-070 (page hide): every change is already written when it happens; this writes again only after a failed write. A
   * stored save this store did not write (another tab, a debug page's own write) is taken, never written over.
   */
  flush(): void {
    if (this.readOnly) return;
    let stored: string | null;
    try {
      stored = this.storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      return;
    }
    if (stored !== this.lastText && stored !== null) return this.adoptExternal(stored);
    if (this.dirty) this.persist();
  }

  get(): SaveData {
    return JSON.parse(JSON.stringify(this.value)) as SaveData;
  }

  /** Applies a change to a copy, normalizes it, stores it and tells subscribers. */
  update(change: (draft: SaveData) => void): SaveData {
    const draft = this.get();
    change(draft);
    this.value = normalizeSave(draft);
    this.persist();
    for (const fn of [...this.listeners]) fn(this.get());
    return this.get();
  }

  reset(): SaveData {
    this.value = defaultSave();
    try {
      if (!this.readOnly) this.storage?.removeItem(SAVE_KEY);
      if (!this.readOnly) this.lastText = null;
    } catch {
      /* ignore */
    }
    for (const fn of [...this.listeners]) fn(this.get());
    return this.get();
  }

  subscribe(fn: (s: SaveData) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private persist(): void {
    if (this.readOnly) return;
    const txt = JSON.stringify(this.value);
    try {
      this.writes++;
      this.storage?.setItem(SAVE_KEY, txt);
      this.lastText = txt;
      this.dirty = false;
    } catch {
      /* storage blocked or full: keep the in-memory value (flush tries again) */
      this.dirty = true;
    }
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Shared store for the running game. Call `save.load()` once at boot. */
export const save = new SaveStore(browserStorage());
