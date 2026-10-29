import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { DRAIN, FRIDGE, FRIDGE_CZ } from '../../world/regions/ramen_kitchen/layout';

/** Objective ids of M02 (the def in `defs/M02.ts` builds the graph from these). */
export const M02 = { pipe: 'm02_pipe', shadow: 'm02_shadow', scraps: 'm02_scraps', lid: 'm02_lid', hide: 'm02_hide', last: 'm02_last', drop: 'm02_drop', end: 'm02_end' } as const;

/** Beat number (1 to 5) of an objective id: the five beats of missions.json M02. */
export const BEAT_OF: Record<string, number> = { [M02.pipe]: 1, [M02.shadow]: 2, [M02.scraps]: 3, [M02.lid]: 4, [M02.hide]: 4, [M02.last]: 5, [M02.drop]: 5, [M02.end]: 5 };

/** Id of the floor drain delivery spot (an interactable of the kitchen while the mission runs). */
export const DRAIN_DROP = 'drain_drop';
export const KITCHEN_ID = 'ramen_kitchen';
export const COOK_ID = 'cook';

/**
 * The night cook: mops the north lane, from cook_e in front of the range to cook_wa at the far west end and back (ping pong), starting at the
 * range. He never walks the west lane, the south corridor or the east lane, where the drain, the scraps and the way to the fridge are
 * (a rat in a human's lane is shoved along by his legs). At the west end he stops 4 s and looks around (his cone then reaches down
 * the west lane: the teaching moment); at the east end he stands 9 s with his back to the west half of the room, facing the fridge side, so the whole west half
 * is free for a rat that waits for it (a window a player can read from across the room, and a bot can use without waiting for ever).
 */
export const COOK_SPAWN: HumanSpawn = {
  id: COOK_ID,
  archetype: 'night_cook',
  at: 'cook_spawn',
  route: [
    { anchor: 'cook_e', wait: 9, yaw: Math.PI / 2 },
    { anchor: 'cook_wa', wait: 4, look: true },
  ],
  mode: 'pingpong',
  // A tired cook on a chapter 1 tutorial: slow steps, an eye a little slower than the reference.
  overrides: { walkSpeed: 0.85, fillRate: 1.3 },
};

/** The scraps in the order they are put back after a checkpoint (the cheese rind is the last scrap, the one that goes down with the rat). */
export interface ScrapDef {
  id: string;
  itemId: string;
  anchor: string;
  kind: 'chashu' | 'noodle' | 'rind';
}
export const SCRAPS: readonly ScrapDef[] = [
  { id: 'scrap_rind', itemId: 'cheese_rind', anchor: 'scrap_rind', kind: 'rind' },
  { id: 'scrap_noodle', itemId: 'noodle_clump', anchor: 'scrap_noodle', kind: 'noodle' },
  { id: 'scrap_chashu', itemId: 'chashu_end', anchor: 'scrap_chashu', kind: 'chashu' },
];

/** Scraps still lying around when `delivered` of the three are in the drain (the checkpoint keeps those). */
export const scrapsLeft = (delivered: number): readonly ScrapDef[] => SCRAPS.slice(0, Math.max(0, SCRAPS.length - delivered));

/** How many scraps are in the drain given the done objectives. */
export function deliveredCount(done: readonly string[]): number {
  if (done.includes(M02.last)) return 3;
  if (done.includes(M02.scraps)) return 2;
  return 0;
}

/** Where the pot lid lies on the front burner and where it lands (a few cm off the range front, on tile). */
export const LID = { from: [0.27, 0.962, -1.45] as Vec3Tuple, land: [0.5, 0, -0.96] as Vec3Tuple, radius: 0.1 } as const;

/**
 * Where the cook searches after the clang: the lid, the spot where the rat just was (a step from the drain), the middle of the east
 * wall in front of the fridge (0.8 m from the pocket under it), then back toward the range. The rat has about 16 s to get under the
 * fridge (the suggested spot); a rat that stays out in his sight is found like any other, one in the pocket is not (he stands too
 * far from it, and the fridge is between them). P5-037: a rat he does not see when he gives up (any hide spot, behind the bin, in
 * a dark corner) ends the beat too. The search ends 3 m from the fridge: the hide camera keeps off the nearest human within 2.5 m, and a cook
 * standing at the fridge front would push it against the back wall.
 */
export const SEARCH_SPOTS: readonly Vec3Tuple[] = [
  [0.45, 0, -0.98],
  [-1.25, 0, 0.55],
  [FRIDGE.x0 - 0.62, 0, FRIDGE_CZ + 0.1],
  [-0.9, 0, -0.95],
];

/**
 * The lid is knocked off when the cook stands at the far west end of his lane (x under this, standing still), so the rat that heads
 * for the fridge has the whole room between it and him; after `KNOCK_WAIT` seconds it falls whatever he does (the cook's cycle is about 30 s, he is at the west end for 4 s of it).
 */
export const KNOCK_AT_X = -1.2;
export const KNOCK_WAIT = 14;
/** The search may last this long (s); the default search gives up after 10. */
export const SEARCH_SECONDS = 40;

/** The drain, for the deliver spot and the marker. */
export const DRAIN_POS: Vec3Tuple = [DRAIN.x, 0, DRAIN.z];

/** P5-037: a scrap the marker stays on keeps it until another one is this much nearer (m), so the marker does not flicker between two. */
export const MARKER_STICK = 0.3;

/**
 * P5-037 (Anmol 2026-10-29: the marker on the counter top scrap was wrong): the scrap the HUD marker points at. Measured in 3D from
 * the rat's feet, so a rat up on counter A gets the chashu end on the range's back shelf (1.27 m up) and not a scrap on the tile
 * below; the point keeps its height (the old marker put every scrap on the floor, which hid the chashu's marker inside the range).
 * `prev` (the scrap marked last) keeps the marker until another scrap is `MARKER_STICK` nearer. Null when no scrap lies around.
 */
export function markedScrap(feet: Vec3Tuple, lying: ReadonlyMap<string, Vec3Tuple>, prev: string | null): string | null {
  const d = (p: Vec3Tuple): number => Math.hypot(p[0] - feet[0], p[1] - feet[1], p[2] - feet[2]);
  let best: string | null = null;
  let bd = Infinity;
  for (const [id, p] of lying) {
    const dd = d(p) - (id === prev ? MARKER_STICK : 0);
    if (dd < bd) {
      bd = dd;
      best = id;
    }
  }
  return best;
}
