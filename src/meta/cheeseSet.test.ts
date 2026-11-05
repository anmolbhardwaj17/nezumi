import { describe, expect, it } from 'vitest';
import { chapterInfo } from '../data/chapters';
import { getMissionDef } from '../missions/defs';
import { CHEESE_PICKUP_VALUE } from '../missions/runtime/mission';
import { missionSelectChapters } from '../hub/denHubLogic';
import { CHEESE_PER_MISSION, CHEESE_PRIZES, chapterCheeseDone, chapterCheeseTally, earnedCheesePrizes, grantCheesePrizes, shopPrizes } from './cheeseSet';
import { applyRun, type RunSummary } from './progress';
import { defaultSave, emptyMissionRecord, migrate, normalizeSave, SAVE_VERSION, type SaveData } from './save';
import { buy, buyRefusal, equip, shopCosmetics, WEARABLE, wardrobeSlots } from './shop';
import { unlockCards } from './unlockCards';

const found = (id: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${id}_c${i + 1}`);
/** A save with every core mission of `chapter` done and all its cheese found, but `short` (its id: how many it holds). */
function saveWith(chapter: number, short: Record<string, number> = {}): SaveData {
  const s = defaultSave();
  for (const id of chapterInfo(chapter)?.core ?? []) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, cheeseFound: found(id, short[id] ?? 3) };
  s.rewardsApplied = [...(chapterInfo(chapter)?.core ?? [])];
  return s;
}
const run = (missionId: string, cheeseFound: string[]): RunSummary => ({ missionId, timeSec: 60, detections: 0, grade: 'A', cheeseFound, optionalDone: [], reward: 10, pickupValue: CHEESE_PICKUP_VALUE });

describe('hidden cheese value and sets (P6-006)', () => {
  it('a new hidden cheese pays 10, once ever', () => {
    expect(CHEESE_PICKUP_VALUE).toBe(10);
    const a = applyRun(defaultSave(), run('M01', ['c1', 'c2', 'c3']));
    expect(a.gained).toBe(10 + 30);
    const replay = applyRun(a.save, run('M01', ['c1', 'c2', 'c3']));
    expect(replay.gained).toBe(5);
  });

  it('every built core mission of a prize chapter hides 3 cheese with unique ids', () => {
    for (const p of CHEESE_PRIZES) {
      for (const id of chapterInfo(p.chapter)?.core ?? []) {
        const def = getMissionDef(id);
        expect(def, id).toBeDefined();
        expect(new Set(def?.cheese.map((c) => c.id)).size, id).toBe(CHEESE_PER_MISSION);
      }
    }
  });

  it('has one wearable head prize for each built chapter, never sold', () => {
    expect(CHEESE_PRIZES.map((p) => p.chapter)).toEqual([1, 2, 3, 4]);
    const s = { ...defaultSave(), cheese: 999 };
    for (const p of CHEESE_PRIZES) {
      expect(WEARABLE[p.id], p.id).toBeDefined();
      expect(buyRefusal(s, p.id)).toBe('reward_only');
      expect(shopCosmetics(s).rows.map((r) => r.id)).not.toContain(p.id);
    }
  });

  it('tallies a chapter over its core missions only, each mission capped at its 3', () => {
    const s = saveWith(1, { M05: 1 });
    expect(chapterCheeseTally(1, s)).toEqual({ found: 19, total: 21 });
    expect(chapterCheeseDone(1, s)).toBe(false);
    s.missions['M03'] = { ...emptyMissionRecord(), completed: true, cheeseFound: found('M03', 3) }; // a held back side job
    s.missions['M05']!.cheeseFound = [...found('M05', 3), 'old_id_a', 'old_id_b'];
    expect(chapterCheeseTally(1, s)).toEqual({ found: 21, total: 21 });
    expect(chapterCheeseTally(2, s)).toEqual({ found: 0, total: 15 });
  });

  it('shows the tally on the mission select heading data', () => {
    const chapters = missionSelectChapters(saveWith(1, { M10: 2 }), () => true);
    expect(chapters[0]?.cheese).toEqual({ found: 20, total: 21 });
  });

  it('pays the prize on the run that finds the last cheese, once, and the results list it', () => {
    const s = saveWith(2, { M18: 2 });
    expect(earnedCheesePrizes(s)).toEqual([]);
    const r = applyRun(s, run('M18', found('M18', 3)));
    expect(r.rewards.unlocked).toEqual(['wax_hat_red']);
    expect(r.gained).toBe(5 + 10);
    expect(r.save.cosmetics.owned).toContain('wax_hat_red');
    expect(applyRun(r.save, run('M18', [])).rewards.unlocked).toEqual([]);
    expect(unlockCards(r.rewards.unlocked)[0]).toMatchObject({ kind: 'cosmetic', title: 'Red Wax Hat', sub: 'Yours. Wear it from the wardrobe', wear: [['head', 'rindHatRed']] });
  });

  it('a prize goes on the head at the wardrobe', () => {
    const s = saveWith(1);
    expect(grantCheesePrizes(s)).toEqual(['rind_hat']);
    const head = wardrobeSlots(s).find((w) => w.slot === 'head');
    expect(head?.options.map((o) => o.item)).toContain('rind_hat');
    expect(equip(s, 'head', 'rind_hat')?.cosmetics.equipped.head).toBe('rindHat');
  });

  it('lists the prizes of the chapters reached, with their tallies', () => {
    const s = saveWith(1, { M02: 0 });
    expect(shopPrizes(s, 1).map((p) => p.id)).toEqual(['rind_hat']);
    expect(shopPrizes(s, 2)[0]).toMatchObject({ chapter: 1, name: 'Cheese Rind Hat', found: 18, total: 21, owned: false });
    expect(shopPrizes(s, 5).map((p) => p.chapter)).toEqual([1, 2, 3, 4]);
    expect(buy(s, 'rind_hat', 1)).toBeNull();
  });

  it('keeps existing saves: no version change, and a full set found before this build pays on read', () => {
    expect(SAVE_VERSION).toBe(8);
    const old = JSON.parse(JSON.stringify(saveWith(1))) as Record<string, unknown>;
    const r = migrate(old);
    expect(r.discarded).toBe(false);
    expect(r.save.cosmetics.owned).toEqual(['rind_hat']);
    expect(r.save.cheese).toBe(0);
    expect(normalizeSave(r.save).cosmetics.owned).toEqual(['rind_hat']);
    expect(normalizeSave({ cheese: 12 }).cosmetics.owned).toEqual([]);
  });
});
