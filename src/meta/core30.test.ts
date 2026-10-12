import { describe, expect, it } from 'vitest';
import { chapterCompletedBy, chapterInfo, chapterProgress, CHAPTERS, isChapterComplete, isChapterEnd, isChapterStart } from '../data/chapters';
import { briefingFor, denStoryEvents, finishedMissions, missionSelectChapters } from '../hub/denHubLogic';
import { applyRun, isCoreMission, MISSION_ORDER, pickNextMission, STORY_ORDER, type RunSummary } from './progress';
import { defaultSave, emptyMissionRecord, migrate, SAVE_VERSION, type SaveData } from './save';
import { shopCosmetics } from './shop';

/**
 * Core 30 (P2-160, docs/CORE_30.md): the game follows missions.json `core`. Held back side jobs never get in the story's
 * way: Next, Ginko's briefing, mission select, chapter progress and the chapter cards use core missions only, and the
 * unlocks that moved into core missions apply on their first completion (and once on an old save's load).
 */

const done = (...ids: string[]): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1 };
  return s;
};
const all = (): boolean => true;
const run = (missionId: string): RunSummary => ({ missionId, timeSec: 60, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 10, pickupValue: 2 });

describe('next mission picker (all defs present)', () => {
  const cases: Array<[string, string]> = [
    ['M02', 'M04'],
    ['M05', 'M07'],
    ['M07', 'M09'],
    ['M11', 'M16'],
    ['M20', 'M22'],
    ['M24', 'M26'],
    ['M28', 'M30'],
    ['M31', 'M33'],
    ['M33', 'M35'],
    ['M35', 'M38'],
    ['M41', 'M43'],
    ['M44', 'M46'],
    ['M46', 'M49'],
  ];
  for (const [played, next] of cases) {
    it(`${next} after ${played}`, () => {
      // Every core mission up to the one played is done (the story so far); held back ones are not.
      const s = done(...STORY_ORDER.slice(0, STORY_ORDER.indexOf(played) + 1));
      expect(pickNextMission(played, s, all)).toBe(next);
      // The results may be built before the save is: the same answer on a save without the played mission.
      expect(pickNextMission(played, defaultSave(), all)).toBe(next);
    });
  }
  it('never returns a core false mission', () => {
    const saves = [defaultSave(), done('M01', 'M02'), done(...STORY_ORDER.slice(0, 12)), done(...MISSION_ORDER.filter((id) => !isCoreMission(id)))];
    let seen = 0;
    for (const s of saves) {
      for (const played of MISSION_ORDER) {
        const got = pickNextMission(played, s, all);
        if (got === null) continue;
        seen++;
        expect(isCoreMission(got)).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(40);
  });
  it("Ginko's briefing names the same next core mission", () => {
    const info = (): { firstObjective: string | null; built: boolean; ginkoLine: string | null } => ({ firstObjective: null, built: true, ginkoLine: null });
    expect(briefingFor(done('M01', 'M02'), info).id).toBe('M04');
    // A fresh save that finished only M02 (results Next says M04) goes on with M04 as well.
    expect(briefingFor(done('M02'), info).id).toBe('M04');
    expect(briefingFor(defaultSave(), info).id).toBe('M01');
    expect(briefingFor(done('M01', 'M02', 'M04', 'M05'), info).id).toBe('M07');
    expect(briefingFor(done(...STORY_ORDER.slice(0, 12)), info).id).toBe('M22');
  });
});

describe('chapters follow the core missions', () => {
  it('the start card is on the first core mission of a chapter', () => {
    expect(isChapterStart('M22')).toBe(true);
    expect(isChapterStart('M21')).toBe(false);
    expect(CHAPTERS.map((c) => c.core[0])).toEqual(['M01', 'M11', 'M22', 'M31', 'M41']);
    expect(CHAPTERS.map((c) => c.core[c.core.length - 1])).toEqual(['M10', 'M20', 'M30', 'M40', 'M50']);
    expect(isChapterEnd('M10')).toBe(true);
    expect(isChapterEnd('M09')).toBe(false);
  });
  it('core counts per chapter are 7, 5, 7, 5, 6 (30 in total)', () => {
    expect(CHAPTERS.map((c) => c.core.length)).toEqual([7, 5, 7, 5, 6]);
    expect(STORY_ORDER).toHaveLength(30);
    expect(chapterInfo(1)?.core).toEqual(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10']);
    expect(chapterProgress(1, defaultSave())).toEqual({ done: 0, total: 7 });
  });
  it('finishing M10 completes Chapter 1 although M03, M06 and M08 are unplayed', () => {
    const before = done('M01', 'M02', 'M04', 'M05', 'M07', 'M09');
    expect(isChapterComplete(1, before)).toBe(false);
    expect(chapterProgress(1, before)).toEqual({ done: 6, total: 7 });
    const after = applyRun(before, run('M10')).save;
    expect(after.missions['M03']).toBeUndefined();
    expect(chapterProgress(1, after)).toEqual({ done: 7, total: 7 });
    expect(isChapterComplete(1, after)).toBe(true);
    expect(chapterCompletedBy('M10', after)?.n).toBe(1);
    // Side jobs alone never complete a chapter, and only the last core mission brings the complete card.
    expect(isChapterComplete(1, done('M03', 'M06', 'M08'))).toBe(false);
    expect(chapterCompletedBy('M09', after)).toBeNull();
  });
  it('mission select lists finished core missions per chapter only, with the core progress', () => {
    const s = done('M01', 'M02', 'M03', 'M04', 'M06', 'M11');
    expect(finishedMissions(s, all).map((m) => m.id)).toEqual(['M01', 'M02', 'M04', 'M11']);
    const chapters = missionSelectChapters(s, all);
    expect(chapters.map((c) => [c.n, c.done, c.total, c.missions.map((m) => m.id)])).toEqual([
      [1, 3, 7, ['M01', 'M02', 'M04']],
      [2, 1, 5, ['M11']],
    ]);
    expect(missionSelectChapters(done('M03'), all)).toEqual([]);
  });
});

describe('moved unlocks', () => {
  it('first completion of M04 unlocks the sunglasses and the toothpick in the shop and sets rank runner', () => {
    const before = done('M01', 'M02');
    expect(shopCosmetics(before).rows.map((r) => r.id)).toEqual([]);
    const r = applyRun(before, run('M04'));
    expect(r.rewards.unlocked).toEqual(['sunglasses', 'toothpick']);
    expect(r.rewards.rankUp).toBe('runner');
    expect(r.save.rank).toBe('runner');
    expect(shopCosmetics(r.save).rows.map((x) => x.id)).toEqual(['sunglasses', 'toothpick']);
  });
  it('M02 unlocks Cheese Rind Ramen and M05 Menma Crunch', () => {
    expect(applyRun(defaultSave(), run('M02')).save.dishes).toEqual(['cheese_rind_ramen']);
    expect(applyRun(defaultSave(), run('M05')).save.dishes).toEqual(['menma_crunch']);
  });
  it('a save with M02 and M04 done before this change gains those unlocks exactly once on load', () => {
    const v3 = {
      version: 3,
      cheese: 40,
      missions: { M01: { completed: true, plays: 1 }, M02: { completed: true, plays: 2 }, M04: { completed: true, plays: 1 } },
      cosmetics: { owned: [], equipped: {} },
      dishes: [],
      rank: 'runner',
      rewardsApplied: ['M01', 'M02', 'M04'],
      tipsSeen: [],
      ingredients: {},
      cardsSeen: ['ch1_start'],
    };
    const r = migrate(v3);
    expect(r.from).toBe(3);
    expect(r.save.version).toBe(SAVE_VERSION);
    expect(r.save.dishes).toEqual(['cheese_rind_ramen']);
    expect(r.save.cosmetics.owned).toEqual([]);
    expect(r.save.eventsSeen).toEqual([]);
    expect(shopCosmetics(r.save).rows.map((x) => x.id)).toEqual(['sunglasses', 'toothpick']);
    // Loading the migrated save again changes nothing (the migration runs once).
    const again = migrate(JSON.parse(JSON.stringify(r.save)));
    expect(again.from).toBe(SAVE_VERSION);
    expect(again.save).toEqual(r.save);
    // A save that already knew the dish keeps one copy; a save with M05 done learns Menma Crunch.
    expect(migrate({ ...v3, dishes: ['cheese_rind_ramen'] }).save.dishes).toEqual(['cheese_rind_ramen']);
    expect(migrate({ ...v3, missions: { ...v3.missions, M05: { completed: true } } }).save.dishes).toEqual(['cheese_rind_ramen', 'menma_crunch']);
    // Finishing M04 again after the migration adds nothing.
    expect(applyRun(r.save, run('M04')).rewards).toEqual({ unlocked: [], rankUp: null });
  });
});

describe('den story events', () => {
  it("Obaa Miso's runner invite is due once M04 is done, until it has played", () => {
    expect(denStoryEvents(done('M01', 'M02')).map((e) => e.event)).toEqual([]);
    const s = done('M01', 'M02', 'M04');
    expect(denStoryEvents(s).map((e) => [e.event, e.dialogue])).toEqual([['den_miso_runner', 'CH1_den_miso_runner']]);
    expect(denStoryEvents({ ...s, eventsSeen: ['den_miso_runner'] })).toEqual([]);
  });
});
