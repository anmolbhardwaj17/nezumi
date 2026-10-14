import type { Vec3Tuple } from '../core/events';
import type { SaveData } from '../meta/save';
import { cosmeticById, ownsCosmetic, WEARABLE } from '../meta/shop';
import { CHEST, PIER, WARDROBE } from '../world/regions/den/layout';

/**
 * P2-153: the den hub's nudge toward the wardrobe once Haru owns something new to wear. Pure rules (no DOM, no three),
 * unit tested in wardrobeNudge.test.ts; denHub.ts shows the result in the den corner's hint line and on the world marker.
 *
 * The wardrobe is in Haru's room (the west room), behind the brick pier. The only ways in are the drawer slot through
 * Miso's matchbox chest (the squeeze gap) or over the chest's top, so east of the chest the nudge points at the slot's
 * east mouth, and once Haru is in or past the chest it points at the wardrobe itself.
 */

/** The save's `eventsSeen` key that marks an owned cosmetic as seen in the wardrobe (the nudge stops for it). */
export const wardrobeSeenKey = (itemId: string): string => `wardrobe:${itemId}`;

/**
 * Owned cosmetics (items.json ids, items.json order of `cosmetics.owned`) that have a model (`WEARABLE`) and have not been
 * seen in the wardrobe yet. An owned item with no model ("Not ready yet") never asks for a visit.
 */
export function untriedWearables(save: Pick<SaveData, 'cosmetics' | 'eventsSeen'>): string[] {
  return Object.keys(WEARABLE).filter((id) => cosmeticById(id) !== undefined && ownsCosmetic(save, id) && !save.eventsSeen.includes(wardrobeSeenKey(id)));
}

/** Pure: marks every owned wearable as seen in the wardrobe (on a save draft; returns the keys added). */
export function markWardrobeSeen(save: Pick<SaveData, 'cosmetics' | 'eventsSeen'>): string[] {
  const added = untriedWearables(save).map(wardrobeSeenKey);
  save.eventsSeen.push(...added);
  return added;
}

/**
 * Whether the hub nudges toward the wardrobe now: something new to wear, and Ginko's new job does not come first (a job
 * whose card has not been opened this visit keeps the marker on Ginko), unless the item was bought on this visit (the
 * player just paid for it at the stall, a few steps from the chest).
 */
export function nudgeWanted(o: { untried: number; jobWaiting: boolean; boughtThisVisit: boolean }): boolean {
  return o.untried > 0 && (!o.jobWaiting || o.boughtThisVisit);
}

/** Where the slot's east mouth is (the marker's first leg): just outside the chest's east face, on the floor. */
export const CHEST_SLOT_EAST: Vec3Tuple = [CHEST.cx + CHEST.thickness / 2 + 0.04, 0.05, CHEST.gapZ];
/** The wardrobe's front, where its prompt is (den anchor `wardrobe`, 0.3 m east of the wardrobe). */
export const WARDROBE_FRONT: Vec3Tuple = [WARDROBE.cx + 0.3, 0.05, WARDROBE.cz];

export const NUDGE_TEXT = {
  route: 'Try on your new gear: crawl through the drawer chest to your room',
  room: 'Try on your new gear at the wardrobe',
} as const;

export interface WardrobeGuide {
  /** `route`: Haru is east of the chest (go through it); `room`: in the chest or past it (go to the wardrobe). */
  leg: 'route' | 'room';
  text: string;
  target: Vec3Tuple;
}

/** The hint line and marker point for Haru's feet: the drawer slot first, then the wardrobe. */
export function wardrobeGuide(feet: readonly number[] | null): WardrobeGuide {
  const x = feet?.[0] ?? Number.POSITIVE_INFINITY;
  // In the slot, on the chest's top or anywhere west of the pier's east face: the wardrobe is the next stop.
  if (x < PIER.x1) return { leg: 'room', text: NUDGE_TEXT.room, target: WARDROBE_FRONT };
  return { leg: 'route', text: NUDGE_TEXT.route, target: CHEST_SLOT_EAST };
}
