import type { HumanSpawn } from '../../actors/ai/spawn';
import type { PupCounts } from '../../actors/pup/pupLine';
import type { Vec3Tuple } from '../../core/events';
import { BACK_ALLEY_ANCHORS, PUP_NESTS } from '../../world/regions/back_alley/layout';

/** Objective ids of M16 (the def in `defs/M16.ts` builds the graph from these). */
export const M16 = {
  alley: 'm16_alley',
  gather: 'm16_gather',
  drain: 'm16_drain',
  den: 'm16_den',
  home: 'm16_home',
  end: 'm16_end',
  flood: 'm16_flood',
} as const;

/** P3-032: the den scene after the home talk (src/data/cutscenes/M16_flood.json): Tetsu's flood story, Obaa Miso's onigiri. */
export const FLOOD_CUTSCENE = 'M16_flood';

/** Beat number (1 to 4) of an objective id: the four beats of missions.json M16 (the moved in den beat is the end talk). */
export const BEAT_OF: Record<string, number> = {
  [M16.alley]: 1,
  [M16.gather]: 2,
  [M16.drain]: 3,
  [M16.den]: 4,
  [M16.home]: 4,
  [M16.end]: 4,
  [M16.flood]: 4,
};

export const ALLEY_ID = 'back_alley';
export const DEN_ID = 'den';
export const BAITER_ID = 'pest_baiter';
export const SPRAYER_ID = 'pest_sprayer';
export const PEST_IDS = [BAITER_ID, SPRAYER_ID] as const;
/**
 * Seconds each man stands at the van between laps (the tank refilled, a word with the driver): his loop's length then matches
 * the other's, about 97 s, and the alley west of the mouth is out of their eyes for about a minute of each lap (the time
 * four pups take to gather).
 */
export const VAN_STOP = { baiter: 58, sprayer: 46 } as const;

/**
 * The four pups: ids (`pup1..4`, the HUD and the pup barks' speakers), each one's nest in the alley (P3-029 `PUP_NESTS`,
 * anchors `pup_nest_1..4`) and its look (P3-016 `PUP_LOOKS`, so a pup keeps its fur over the drain).
 */
export const PUPS = PUP_NESTS.map((n, i) => ({ id: `pup${i + 1}`, anchor: n.id, nest: [...n.at] as Vec3Tuple, yaw: n.yaw, look: i }));
export const PUP_IDS = PUPS.map((p) => p.id);

/**
 * Mission events the script raises (raw `mission:event`s; dialogue triggers of M16.json are `event:<type>`). The AI raises
 * `detected`, the guard system `pup_lost` (a pup grabbed, P3-016), which the script answers with `pup_lost_van`.
 */
export const EV = {
  baitNear: 'bait_near',
  gasCloud: 'gas_cloud',
  gasHurt: 'gas_hurt',
  pupFound: (n: number): string => `pup_found_${n}`,
  lamp: 'flashlight_near',
  van: 'van_headlights',
  leftBehind: 'pup_left_behind',
  lostVan: 'pup_lost_van',
  allSafe: 'all_pups_safe',
  retry: 'retry',
  onigiri: 'onigiri_unlocked',
  flood: 'den_flood_scene',
  floodLost: 'den_flood_pup_lost',
} as const;

/** The optional ("All four pups safe."), decided by the script at the nest (a raw `all_pups_safe`). */
export const ALL_SAFE = { id: 'all_pups_safe' } as const;

/**
 * Kept facts (P2-173, over checkpoint restarts): the run has started once (a later script is a retry), and each pup lost to
 * the van (a pup lost stays lost after a restart in the den; a restart in the alley gathers all four again).
 */
export const KEEP = { ran: 'm16_ran', lost: (id: string): string => `m16_lost_${id}` } as const;

/**
 * The two Kujo exterminators (P3-012 `exterminator`: goggles and a respirator, a sprayer wand, sprays a rat he sees within
 * 2.6 m once per 7 s), on the alley's pest lanes (P3-029 `PEST_LANES`), each on a loop of the same length (about 97 s):
 * in from the van at the mouth along his lane, a bait job deep in the alley (he kneels facing the wall, lays a box, sprays a
 * puff over it that drifts out across the lane), back out to the van, where he stands at the van facing the street (the
 * tank refilled), and in again. Both set off together from the middle of the alley, walking in (west).
 *  - The baiter walks the north lane to the trash corner and stands at the van longer (his lane is shorter).
 *  - The sprayer walks the south lane past the stairs to the meter box, looks round there, his chest torch on (beat 3:
 *    "avoid the sprayer and his flashlight").
 * The spots that already have a box from the van's first visit (`laid`) get no job; the culvert's spot none either (the
 * drain stays clear of gas: beat 4's way out).
 */
export const BAITER_SPAWN: HumanSpawn = {
  id: BAITER_ID,
  archetype: 'exterminator',
  at: 'pest_n_mid',
  mode: 'loop',
  route: [
    { anchor: 'pest_n_trash', wait: 0, look: false },
    { anchor: 'bait_trash', wait: 1, look: false, yaw: Math.PI, work: 'bait' },
    { anchor: 'pest_n_mouth', wait: VAN_STOP.baiter, look: false, yaw: Math.PI / 2 },
    { anchor: 'pest_n_mid', wait: 0, look: false },
  ],
};
export const SPRAYER_SPAWN: HumanSpawn = {
  id: SPRAYER_ID,
  archetype: 'exterminator',
  at: 'pest_s_mid',
  mode: 'loop',
  flashlight: true,
  route: [
    { anchor: 'bait_stairs', wait: 1, look: false, yaw: 0, work: 'bait' },
    { anchor: 'pest_s_west', wait: 0, look: false },
    { anchor: 'bait_meter', wait: 3, look: true },
    { anchor: 'pest_s_mouth', wait: VAN_STOP.sprayer, look: false, yaw: Math.PI / 2 },
    { anchor: 'pest_s_mid', wait: 0, look: false },
  ],
};
export const PEST_SPAWNS: HumanSpawn[] = [BAITER_SPAWN, SPRAYER_SPAWN];

/**
 * The same loop begun at the van (his stop there first): a restart once beat 1 is done (cp_nests, up the alley by the nests)
 * puts the men at the van facing the street, not walking in on top of Haru, so the gathering starts from a fair spot.
 */
export function atVan(spec: HumanSpawn): HumanSpawn {
  const route = spec.route ?? [];
  const i = route.findIndex((r) => typeof r !== 'string' && r.anchor.endsWith('_mouth'));
  if (i < 0) return spec;
  const van = route[i];
  return { ...spec, at: typeof van === 'string' ? van : van?.anchor, route: [...route.slice(i), ...route.slice(0, i)] };
}
export const PEST_SPAWNS_AT_VAN: HumanSpawn[] = PEST_SPAWNS.map(atVan);

/** Where a scripted beat is judged (m): the drain mouth for beat 3 (the line within 3 m), Haru's nest for the den (the line within 1.9 m: four pups caught up, 0.4 m apart on the trail, all through the drawer slot). */
export const DRAIN = { at: 'm16_drain_mouth', radius: 0.8, spread: 3.0 } as const;
export const HOME = { at: 'spawn_nest', haru: 0.45, pups: 1.9 } as const;
/** Haru's facing as he comes out of the den's culvert (`den.drain_exit`, north into the room). */
export const DEN_ARRIVE_YAW = Math.PI;
/** The bait boxes' line: Haru within this of a box (m) is "by the bait" (Ginko's warning). */
export const BAIT_NEAR = 1.6;
/** The sprayer within this of Haru (m, flat) while the pups are out: Ginko's flashlight line. */
export const LAMP_NEAR = 4.5;
/** A gas cloud spawned within this of Haru (m): Ginko's gas line. */
export const GAS_NEAR = 7;
/** Seconds between two "Seen" lines, two gas coughs' lines, two "left behind" lines. */
export const COOLDOWN = { seen: 15, gas: 20, behind: 20 } as const;
/** Pups behind Haru when the line is carried into the den (m between each). */
export const LINE_GAP = 0.28;

/** Every pup that is not lost is in the line, the line close behind Haru (the drain beat and the travel gate). */
export function lineTogether(c: PupCounts | null | undefined, spread: number = DRAIN.spread): boolean {
  if (!c) return false;
  const want = c.total - c.lost;
  return want > 0 && c.line === want && c.home === 0 && c.fleeing === 0 && c.spread <= spread;
}

/** The anchor position of the alley's helper anchors (tests and the bot). */
export const alleyAt = (name: string): Vec3Tuple => {
  const a = BACK_ALLEY_ANCHORS[name];
  if (!a) throw new Error(`back_alley anchor ${name}`);
  return [...a.pos];
};
