import { describe, expect, it } from 'vitest';
import { addIngredients, applyMissionRewards, applyRun, bestGrade, isUnlocked, MISSION_ORDER, nextMission, pickNextMission, unlockedMissions, type RunSummary } from './progress';
import { defaultSave, emptyMissionRecord, type SaveData } from './save';

const run = (over: Partial<RunSummary> = {}): RunSummary => ({ missionId: 'M01', timeSec: 90, detections: 1, grade: 'B', cheeseFound: ['c1', 'c2'], optionalDone: [], reward: 10, pickupValue: 2, ...over });

describe('linear unlocks', () => {
  it('has 50 missions in order and only the first is open at the start', () => {
    expect(MISSION_ORDER).toHaveLength(50);
    expect(MISSION_ORDER[0]).toBe('M01');
    const s = defaultSave();
    expect(unlockedMissions(s)).toEqual(['M01']);
    expect(isUnlocked('M02', s)).toBe(false);
    expect(nextMission(s)).toBe('M01');
  });
  it('completing a mission opens the next one', () => {
    const s = applyRun(defaultSave(), run()).save;
    expect(unlockedMissions(s)).toEqual(['M01', 'M02']);
    expect(isUnlocked('M03', s)).toBe(false);
    expect(nextMission(s)).toBe('M02');
  });
  it('ids that are not story missions (TEST) are always open', () => {
    expect(isUnlocked('TEST', defaultSave())).toBe(true);
  });
});

describe('applyRun', () => {
  it('pays the reward plus 2 per new hidden cheese, once', () => {
    const first = applyRun(defaultSave(), run());
    expect(first.gained).toBe(14);
    expect(first.newCheese).toBe(2);
    expect(first.save.cheese).toBe(14);
    const again = applyRun(first.save, run({ cheeseFound: ['c1', 'c2', 'c3'] }));
    expect(again.newCheese).toBe(1); // only c3 is new
    expect(again.gained).toBe(5 + 2); // half reward on a replay plus one wedge
    expect(again.save.missions['M01']?.cheeseFound).toEqual(['c1', 'c2', 'c3']);
  });
  it('keeps the bests', () => {
    const a = applyRun(defaultSave(), run({ timeSec: 100, detections: 2, grade: 'B' })).save;
    const b = applyRun(a, run({ timeSec: 120, detections: 0, grade: 'A', optionalDone: ['quick'] })).save;
    expect(b.missions['M01']).toMatchObject({ plays: 2, bestTimeSec: 100, bestDetections: 0, bestGrade: 'A', optionalDone: ['quick'] });
  });
  it('does not touch the input save', () => {
    const s = defaultSave();
    applyRun(s, run());
    expect(s.cheese).toBe(0);
  });
  it('bestGrade orders S above C', () => {
    expect(bestGrade('C', 'S')).toBe('S');
    expect(bestGrade(null, 'B')).toBe('B');
    expect(bestGrade('A', null)).toBe('A');
  });
});

describe('pickNextMission (results Next, P2-110)', () => {
  /** M01 and M02 are built today; the tests also try a world where M03 is built. */
  const builtNow = (id: string): boolean => id === 'M01' || id === 'M02';
  const builtTo3 = (id: string): boolean => ['M01', 'M02', 'M03'].includes(id);
  const done = (...ids: string[]): SaveData => {
    const s = defaultSave();
    for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1 };
    return s;
  };
  it('after M01 it is M02', () => {
    expect(pickNextMission('M01', done('M01'), builtNow)).toBe('M02');
    // The results may be built before the save is: M01 not yet marked done still gives M02.
    expect(pickNextMission('M01', defaultSave(), builtNow)).toBe('M02');
  });
  it('after M02 with M03 not built there is none, even on a fresh save where M01 is not done', () => {
    expect(pickNextMission('M02', done('M02'), builtNow)).toBeNull();
    expect(pickNextMission('M02', defaultSave(), builtNow)).toBeNull();
    expect(pickNextMission('M02', done('M01', 'M02'), builtNow)).toBeNull();
  });
  it('a replay of M01 on a save with M01 and M02 done offers the next unfinished built mission', () => {
    expect(pickNextMission('M01', done('M01', 'M02'), builtTo3)).toBe('M03');
    expect(pickNextMission('M01', done('M01', 'M02'), builtNow)).toBeNull();
  });
  it('an unbuilt mission in the way means none (the story never skips one)', () => {
    expect(pickNextMission('M01', done('M01'), (id) => id === 'M01' || id === 'M03')).toBeNull();
  });
  it('is never the mission just played or an earlier one, whatever the save and the built set', () => {
    const all = (): boolean => true;
    const saves = [defaultSave(), done('M01'), done('M02'), done('M01', 'M02', 'M03'), done('M05', 'M06')];
    for (const s of saves) {
      for (const played of MISSION_ORDER) {
        for (const built of [all, builtNow, builtTo3]) {
          const got = pickNextMission(played, s, built);
          if (got === null) continue;
          expect(MISSION_ORDER.indexOf(got)).toBeGreaterThan(MISSION_ORDER.indexOf(played));
          expect(s.missions[got]?.completed).not.toBe(true);
          expect(built(got)).toBe(true);
        }
      }
    }
    expect(pickNextMission('M50', defaultSave(), all)).toBeNull();
  });
  it('is null for ids that are not story missions', () => {
    expect(pickNextMission('TEST', defaultSave(), () => true)).toBeNull();
    expect(pickNextMission('LAB', defaultSave(), () => true)).toBeNull();
  });
});

describe('applyRun rewards (P2-017)', () => {
  it('applies missions.json unlocks (dishes, cosmetics) and the rank once, on the first completion only', () => {
    let s = defaultSave();
    const m03 = applyRun(s, run({ missionId: 'M03' }));
    expect(m03.rewards.unlocked).toEqual(['cheese_rind_ramen']);
    expect(m03.save.dishes).toEqual(['cheese_rind_ramen']);
    expect(m03.save.rewardsApplied).toEqual(['M03']);
    s = m03.save;
    const m04 = applyRun(s, run({ missionId: 'M04' }));
    expect(m04.rewards.rankUp).toBe('runner');
    expect(m04.save.rank).toBe('runner');
    s = m04.save;
    const m06 = applyRun(s, run({ missionId: 'M06' }));
    expect(m06.save.dishes).toEqual(['cheese_rind_ramen', 'menma_crunch']);
    // P2-027: M06 unlocks the sunglasses and the toothpick in Obaa Miso's shop; they are bought, not given.
    expect(m06.rewards.unlocked).toEqual(['sunglasses', 'toothpick', 'menma_crunch']);
    expect(m06.save.cosmetics.owned).toEqual([]);
    // A replay gives nothing again, and a lower rank never replaces a higher one.
    const again = applyRun(m06.save, run({ missionId: 'M06' }));
    expect(again.rewards).toEqual({ unlocked: [], rankUp: null });
    expect(again.save.cosmetics.owned).toEqual([]);
    expect(again.save.rewardsApplied.filter((id) => id === 'M06')).toHaveLength(1);
    const high = { ...defaultSave(), rank: 'courier' };
    expect(applyMissionRewards(high, 'M04').rankUp).toBeNull();
    expect(high.rank).toBe('courier');
    // TEST and other non story missions have no rewards.
    expect(applyRun(defaultSave(), run({ missionId: 'TEST' })).rewards).toEqual({ unlocked: [], rankUp: null });
  });

  it('uses up a dish buff the run started with, and puts completion ingredients in the pantry', () => {
    const s = { ...defaultSave(), buff: { dish: 'cheese_rind_ramen', grade: 'A' as const } };
    expect(applyRun(s, run()).save.buff).toEqual(s.buff);
    const used = applyRun(s, run({ buffUsed: true, ingredients: ['menma', 'menma', 'scallion_end'] })).save;
    expect(used.buff).toBeNull();
    expect(used.ingredients).toEqual({ menma: 2, scallion_end: 1 });
    addIngredients(used, ['menma']);
    expect(used.ingredients['menma']).toBe(3);
  });
});
