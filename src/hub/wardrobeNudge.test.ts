import { describe, expect, it } from 'vitest';
import { CHEST, PIER, WARDROBE } from '../world/regions/den/layout';
import { CHEST_SLOT_EAST, markWardrobeSeen, NUDGE_TEXT, nudgeWanted, untriedWearables, wardrobeGuide, wardrobeSeenKey, WARDROBE_FRONT } from './wardrobeNudge';

const save = (owned: string[], eventsSeen: string[] = []) => ({ cosmetics: { owned, equipped: {} }, eventsSeen: [...eventsSeen] });

describe('wardrobe nudge (P2-153)', () => {
  it('lists owned wearables not seen in the wardrobe, never items without a model', () => {
    expect(untriedWearables(save([]))).toEqual([]);
    expect(untriedWearables(save(['sunglasses']))).toEqual(['sunglasses']);
    // The gold aviators (Chapter 5) have no model yet ("Not ready yet"): no reason to visit the wardrobe for them.
    expect(untriedWearables(save(['aviators_gold']))).toEqual([]);
    expect(untriedWearables(save(['sunglasses', 'toothpick'], [wardrobeSeenKey('sunglasses')]))).toEqual(['toothpick']);
    // An old save may list the rat id `chain` for the gold chain.
    expect(untriedWearables(save(['chain']))).toEqual(['gold_chain']);
  });

  it('marks everything owned as seen once the wardrobe opens', () => {
    const s = save(['sunglasses', 'toothpick', 'aviators_gold'], ['den_miso_runner']);
    expect(markWardrobeSeen(s)).toEqual(['wardrobe:sunglasses', 'wardrobe:toothpick']);
    expect(untriedWearables(s)).toEqual([]);
    expect(markWardrobeSeen(s)).toEqual([]);
    expect(s.eventsSeen).toEqual(['den_miso_runner', 'wardrobe:sunglasses', 'wardrobe:toothpick']);
  });

  it("comes after Ginko's waiting job, unless the item was just bought", () => {
    expect(nudgeWanted({ untried: 0, jobWaiting: false, boughtThisVisit: true })).toBe(false);
    expect(nudgeWanted({ untried: 1, jobWaiting: false, boughtThisVisit: false })).toBe(true);
    expect(nudgeWanted({ untried: 1, jobWaiting: true, boughtThisVisit: false })).toBe(false);
    expect(nudgeWanted({ untried: 1, jobWaiting: true, boughtThisVisit: true })).toBe(true);
  });

  it('points at the drawer slot east of the chest, at the wardrobe in or past it', () => {
    // At Miso's stall and from the hub spawn in the east room: the slot's east mouth.
    for (const feet of [[-0.05, 0, 1.4], [3.3, 0, -0.7], [-0.66, 0, CHEST.gapZ]]) {
      const g = wardrobeGuide(feet);
      expect(g.leg).toBe('route');
      expect(g.target).toEqual(CHEST_SLOT_EAST);
      expect(g.text).toBe(NUDGE_TEXT.route);
    }
    // In the slot, on the chest's top, in Haru's room.
    for (const feet of [[CHEST.cx, 0, CHEST.gapZ], [CHEST.cx, CHEST.height, 1.0], [-2.1, 0, 1.05]]) {
      const g = wardrobeGuide(feet);
      expect(g.leg).toBe('room');
      expect(g.target).toEqual(WARDROBE_FRONT);
      expect(g.text).toBe(NUDGE_TEXT.room);
    }
    // The slot mouth is on the floor just outside the chest's east face, the wardrobe front inside the west room.
    expect(CHEST_SLOT_EAST[0]).toBeGreaterThan(PIER.x1);
    expect(Math.abs(CHEST_SLOT_EAST[2] - CHEST.gapZ)).toBeLessThan(CHEST.gapW / 2);
    expect(WARDROBE_FRONT[0]).toBeLessThan(PIER.x0);
    expect(WARDROBE_FRONT[0]).toBeGreaterThan(WARDROBE.cx);
  });

  it('hint texts are plain (no em dashes) and short enough for the den corner', () => {
    for (const t of Object.values(NUDGE_TEXT)) {
      expect(t).not.toMatch(/—/);
      expect(t.length).toBeLessThanOrEqual(72);
    }
  });
});
