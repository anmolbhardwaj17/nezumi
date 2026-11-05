import { describe, expect, it } from 'vitest';
import { applyRun, applyMissionRewards } from './progress';
import { defaultSave, emptyMissionRecord, type SaveData } from './save';
import { buy, buyRefusal, equip, ownsCosmetic, shopCosmetics, shopIngredients, wardrobeSlots, WARDROBE_SLOTS, WEARABLE, type WardrobeSlot } from './shop';

/** A save that finished M01 to `last` (Core 30: M04 unlocks the sunglasses and the toothpick, moved from M06). */
const savedThrough = (last: number, cheese: number): SaveData => {
  const s = defaultSave();
  s.cheese = cheese;
  for (let i = 1; i <= last; i++) s.missions[`M${String(i).padStart(2, '0')}`] = { ...emptyMissionRecord(), completed: true, plays: 1 };
  return s;
};

describe('shop purchase rules (P2-027)', () => {
  it('sells a cosmetic only after its unlock mission', () => {
    const before = savedThrough(3, 100);
    expect(buyRefusal(before, 'sunglasses')).toBe('locked');
    expect(buy(before, 'sunglasses')).toBeNull();
    expect(shopCosmetics(before).rows).toEqual([]);
    expect(shopCosmetics(before).lockedLeft).toBe(11);
    const after = savedThrough(4, 100);
    expect(buyRefusal(after, 'sunglasses')).toBeNull();
    expect(shopCosmetics(after).rows.map((r) => `${r.id} ${r.cost} ${r.state}`)).toEqual(['sunglasses 30 buy', 'toothpick 15 buy']);
  });

  it('pays the cost: 40 cheese buys the sunglasses (30) and leaves 10, too few for the toothpick (15)', () => {
    const s = savedThrough(6, 40);
    const r = buy(s, 'sunglasses');
    expect(r).not.toBeNull();
    expect(r?.spent).toBe(30);
    expect(r?.save.cheese).toBe(10);
    expect(r?.save.cosmetics.owned).toEqual(['sunglasses']);
    // The input save is untouched.
    expect(s.cheese).toBe(40);
    const rows = shopCosmetics(r!.save).rows;
    expect(rows.find((x) => x.id === 'toothpick')).toMatchObject({ cost: 15, state: 'poor' });
    expect(rows.find((x) => x.id === 'sunglasses')).toMatchObject({ state: 'owned' });
    expect(buyRefusal(r!.save, 'toothpick')).toBe('poor');
    expect(buy(r!.save, 'toothpick')).toBeNull();
  });

  it('sells a cosmetic once: an owned one is refused', () => {
    const s = buy(savedThrough(6, 100), 'toothpick')!.save;
    expect(ownsCosmetic(s, 'toothpick')).toBe(true);
    expect(buyRefusal(s, 'toothpick')).toBe('owned');
    expect(buy(s, 'toothpick')).toBeNull();
    // An old save that lists the rat cosmetic id ('chain') owns the items.json gold chain.
    expect(ownsCosmetic({ cosmetics: { owned: ['chain'], equipped: {} } }, 'gold_chain')).toBe(true);
  });

  it('never sells a reward only item, even when unlocked and affordable', () => {
    const s = savedThrough(50, 10_000);
    for (const id of ['gold_chain', 'foil_tooth', 'silent_bell']) {
      expect(buyRefusal(s, id)).toBe('reward_only');
      expect(buy(s, id)).toBeNull();
    }
    expect(shopCosmetics(s).rows.map((r) => r.id)).not.toContain('gold_chain');
    expect(shopCosmetics(s).rows).toHaveLength(11);
    expect(shopCosmetics(s).lockedLeft).toBe(0);
    // The mission gives it instead: M10's gold chain is owned after the mission, while M06's shop items are only unlocked.
    const m = savedThrough(9, 0);
    applyMissionRewards(m, 'M10');
    expect(m.cosmetics.owned).toEqual(['gold_chain']);
    expect(applyRun(defaultSave(), { missionId: 'M06', timeSec: 60, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 30, pickupValue: 2 }).save.cosmetics.owned).toEqual([]);
  });

  it('sells Chapter 1 ingredients for 5 or 6 cheese each, one per purchase, as often as the purse pays', () => {
    const s = savedThrough(1, 11);
    const rows = shopIngredients(s);
    // Core 30 (P2-160): scallion and menma came only from held back M03 and M06, so Obaa Miso sells them from Chapter 1.
    expect(rows.map((r) => `${r.id} ${r.name} ${r.cost} ${r.state} ${r.have}`)).toEqual(['sesame_seed Sesame seeds 5 buy 0', 'soy_drop Soy sauce drop 5 buy 0', 'scallion_end Scallion end 5 buy 0', 'menma Menma strip 6 buy 0']);
    expect(rows[1]?.note).toBe('in a fish-shaped soy bottle');
    const a = buy(s, 'sesame_seed')!;
    expect(a.kind).toBe('ingredient');
    const b = buy(a.save, 'sesame_seed')!;
    expect(b.save.cheese).toBe(1);
    expect(b.save.ingredients).toEqual({ sesame_seed: 2 });
    expect(buyRefusal(b.save, 'soy_drop')).toBe('poor');
    expect(shopIngredients(b.save).every((r) => r.state === 'poor')).toBe(true);
    // Not every ingredient is sold, and unknown ids are refused.
    expect(buyRefusal(s, 'eel_scrap')).toBe('unknown');
    expect(buyRefusal(s, 'no_such_thing')).toBe('unknown');
    expect(shopIngredients(s, 0)).toEqual([]);
    expect(buyRefusal(s, 'sesame_seed', 0)).toBe('locked');
  });
});

describe('wardrobe (P2-027)', () => {
  it('offers owned items on their slot, and equips and unequips them', () => {
    const s = buy(buy(savedThrough(6, 45), 'sunglasses')!.save, 'toothpick')!.save;
    const slots = wardrobeSlots(s);
    expect(slots.map((x) => x.slot)).toEqual([...WARDROBE_SLOTS]);
    expect(slots.find((x) => x.slot === 'eyes')?.options.map((o) => o.item)).toEqual([null, 'sunglasses']);
    expect(slots.find((x) => x.slot === 'mouth')?.options.map((o) => o.item)).toEqual([null, 'toothpick']);
    expect(slots.find((x) => x.slot === 'head')?.options).toHaveLength(1);
    const worn = equip(s, 'eyes', 'sunglasses');
    expect(worn?.cosmetics.equipped).toEqual({ eyes: 'sunglasses' });
    expect(wardrobeSlots(worn!).find((x) => x.slot === 'eyes')?.equipped).toBe('sunglasses');
    expect(equip(worn!, 'eyes', null)?.cosmetics.equipped).toEqual({});
    // The gold chain is worn as the rat's `chain` model.
    const chain = equip({ ...s, cosmetics: { owned: ['gold_chain'], equipped: {} } }, 'neck', 'gold_chain');
    expect(chain?.cosmetics.equipped).toEqual({ neck: 'chain' });
    expect(wardrobeSlots(chain!).find((x) => x.slot === 'neck')?.equipped).toBe('gold_chain');
  });

  it('P3-019: every Chapter 2 cosmetic is wearable on its slot', () => {
    const owned = ['cigarette', 'scarf_knit', 'bandana_red', 'hachimaki', 'fedora'];
    const s = { ...defaultSave(), cosmetics: { owned, equipped: {} } };
    const slots = wardrobeSlots(s);
    expect(slots.flatMap((x) => x.notReady)).toEqual([]);
    const opts = (slot: string): Array<string | null> => slots.find((x) => x.slot === slot)!.options.map((o) => o.item);
    expect(opts('mouth')).toEqual([null, 'cigarette']);
    expect(opts('neck')).toEqual([null, 'scarf_knit']);
    expect(opts('head')).toEqual([null, 'bandana_red', 'hachimaki', 'fedora']);
    const wear: Array<[WardrobeSlot, string, string]> = [['mouth', 'cigarette', 'cigarette'], ['neck', 'scarf_knit', 'scarfKnit'], ['head', 'bandana_red', 'bandanaRed'], ['head', 'hachimaki', 'hachimaki'], ['head', 'fedora', 'fedora']];
    for (const [slot, item, rat] of wear) expect(equip(s, slot, item)?.cosmetics.equipped[slot], item).toBe(rat);
  });

  it('P4-016: every Chapter 3 cosmetic is wearable on its slot', () => {
    const owned = ['eye_patch', 'leather_vest', 'haori_mini'];
    const s = { ...defaultSave(), cosmetics: { owned, equipped: {} } };
    const slots = wardrobeSlots(s);
    expect(slots.flatMap((x) => x.notReady)).toEqual([]);
    const opts = (slot: string): Array<string | null> => slots.find((x) => x.slot === slot)!.options.map((o) => o.item);
    expect(opts('eyes')).toEqual([null, 'eye_patch']);
    expect(opts('body')).toEqual([null, 'leather_vest', 'haori_mini']);
    const wear: Array<[WardrobeSlot, string, string]> = [['eyes', 'eye_patch', 'eyePatch'], ['body', 'leather_vest', 'leatherVest'], ['body', 'haori_mini', 'haoriMini']];
    for (const [slot, item, rat] of wear) expect(equip(s, slot, item)?.cosmetics.equipped[slot], item).toBe(rat);
  });

  it("P5-032: Gonzo's foil tooth shows in the wardrobe (mouth) only once M40's reward gave it, and it can be worn", () => {
    const run = { missionId: 'M40', timeSec: 400, detections: 0, grade: 'A' as const, cheeseFound: [], optionalDone: [], reward: 80, pickupValue: 5 };
    const before = savedThrough(39, 999);
    const mouth = (s: SaveData) => wardrobeSlots(s).find((x) => x.slot === 'mouth')!;
    expect(ownsCosmetic(before, 'foil_tooth')).toBe(false);
    expect(mouth(before).options.map((o) => o.item)).not.toContain('foil_tooth');
    expect(equip(before, 'mouth', 'foil_tooth')).toBeNull();
    const after = applyRun(before, run).save;
    expect(ownsCosmetic(after, 'foil_tooth')).toBe(true);
    expect(mouth(after).options.map((o) => o.item)).toContain('foil_tooth');
    expect(mouth(after).notReady).toEqual([]);
    expect(equip(after, 'mouth', 'foil_tooth')?.cosmetics.equipped.mouth).toBe('foilTooth');
    // Never sold, before or after.
    expect(buyRefusal(after, 'foil_tooth')).not.toBeNull();
  });

  it('refuses items that are not owned, not for that slot, or have no model yet', () => {
    const s = buy(savedThrough(6, 45), 'sunglasses')!.save;
    expect(equip(s, 'mouth', 'toothpick')).toBeNull();
    expect(equip(s, 'mouth', 'sunglasses')).toBeNull();
    // P6-010: every items.json cosmetic has a model now (the gold aviators and the silent bell last). An item whose model
    // is missing (staged by taking its WEARABLE row away) is listed as not ready and cannot be worn.
    const avi = { ...s, cosmetics: { owned: ['aviators_gold'], equipped: {} } };
    expect(equip(avi, 'eyes', 'aviators_gold')?.cosmetics.equipped.eyes).toBe('aviatorsGold');
    const rows = WEARABLE as Record<string, string>;
    const kept = rows['aviators_gold']!;
    delete rows['aviators_gold'];
    try {
      expect(equip(avi, 'eyes', 'aviators_gold')).toBeNull();
      expect(wardrobeSlots(avi).find((x) => x.slot === 'eyes')).toMatchObject({ notReady: ['aviators_gold'] });
    } finally {
      rows['aviators_gold'] = kept;
    }
  });
});
