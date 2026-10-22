import { describe, expect, it } from 'vitest';
import m11File from '../data/dialogue/M11.json';
import m16File from '../data/dialogue/M16.json';
import m17File from '../data/dialogue/M17.json';
import m18File from '../data/dialogue/M18.json';
import m20File from '../data/dialogue/M20.json';
import ch2File from '../data/dialogue/CH2.json';
import { chapterInfo, chapterProgress, isChapterComplete, isChapterEnd, isChapterStart } from '../data/chapters';
import { getMissionDef } from '../missions/defs';
import { nextMission, nextStoryAfter, pickNextMission, STORY_ORDER } from '../meta/progress';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { briefingFor, chapterLines, denChapter, denStoryEvents, denTalkLines, finishedMissions, firstGinkoLine, missionSelectChapters, MISO_SHOP_LINES, misoShopLines } from './denHubLogic';

/**
 * P3-021: the Chapter 2 story flow through the den hub. After M10 the story goes M11, M16, M17, M18, M20 (results Next,
 * Ginko's card and chapter progress agree); the held back M12 to M15 and M19 never show; Ginko's card for a job that is
 * not built says Coming soon; the CH2.json den lines play by chapter.
 */

const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const HELD = ['M12', 'M13', 'M14', 'M15', 'M19'];

const done = (...ids: string[]): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: 'B' };
  return s;
};
const FILES: Record<string, unknown> = { M11: m11File, M16: m16File, M17: m17File, M18: m18File, M20: m20File };
const all = (): boolean => true;
const none = (): boolean => false;
/** The card's facts as the hub reads them, with the def's build state given (a job that is not built: Coming soon). */
const infoWith = (isBuilt: (id: string) => boolean) => (id: string) => ({
  firstObjective: getMissionDef(id)?.objectives[0]?.text ?? null,
  built: isBuilt(id),
  ginkoLine: firstGinkoLine(FILES[id] ?? null),
});

describe('Chapter 2 story order', () => {
  it('STORY_ORDER runs M10, M11, M16, M17, M18, M20, M22', () => {
    const i = STORY_ORDER.indexOf('M10');
    expect(STORY_ORDER.slice(i, i + 7)).toEqual(['M10', ...CH2, 'M22']);
    for (const id of HELD) expect(STORY_ORDER).not.toContain(id);
  });
  it('results Next walks M10 to M11, M16, M17, M18, M20, then Chapter 3', () => {
    let s = done(...CH1);
    const seen: string[] = [];
    let played = 'M10';
    for (let k = 0; k < 6; k++) {
      const next = nextStoryAfter(played, s);
      expect(next, `after ${played}`).not.toBeNull();
      seen.push(next!);
      // With every def built the Next button starts it; the player finishes it and the next results ask again.
      expect(pickNextMission(played, s, all)).toBe(next);
      s = done(...Object.keys(s.missions), next!);
      played = next!;
    }
    expect(seen).toEqual([...CH2, 'M22']);
  });
  it('a job that is not built is named but never started from Next', () => {
    expect(nextStoryAfter('M10', done(...CH1))).toBe('M11');
    expect(pickNextMission('M10', done(...CH1), none)).toBeNull();
  });
  it('held back missions done on a save change nothing: Next, the briefing and the select skip them', () => {
    const s = done(...CH1, 'M11', ...HELD);
    expect(nextStoryAfter('M11', s)).toBe('M16');
    expect(nextMission(s)).toBe('M16');
    for (const id of HELD) {
      // Played as a side job, the results go on with the next core mission after it, never another held back one.
      const after = nextStoryAfter(id, done(...CH1));
      expect(after === null || STORY_ORDER.includes(after), `${id} -> ${after}`).toBe(true);
      expect(HELD).not.toContain(after);
    }
    expect(finishedMissions(s, all).map((m) => m.id)).toEqual([...CH1, 'M11']);
    const ch = missionSelectChapters(s, all);
    expect(ch.map((c) => [c.n, c.done, c.total, c.missions.map((m) => m.id)])).toEqual([
      [1, 7, 7, CH1],
      [2, 1, 5, ['M11']],
    ]);
  });
});

describe('Chapter 2 progress', () => {
  it('counts the five core missions only', () => {
    expect(chapterInfo(2)?.core).toEqual(CH2);
    expect(chapterProgress(2, done(...CH1))).toEqual({ done: 0, total: 5 });
    expect(chapterProgress(2, done(...CH1, ...HELD))).toEqual({ done: 0, total: 5 });
    for (let k = 1; k <= 5; k++) expect(chapterProgress(2, done(...CH1, ...CH2.slice(0, k), ...HELD))).toEqual({ done: k, total: 5 });
    expect(isChapterComplete(2, done(...CH2.slice(0, 4), ...HELD))).toBe(false);
    expect(isChapterComplete(2, done(...CH2))).toBe(true);
    expect(isChapterStart('M11')).toBe(true);
    expect(isChapterEnd('M20')).toBe(true);
    expect(isChapterEnd('M19')).toBe(false);
  });
});

describe("Ginko's Chapter 2 cards", () => {
  const cases: Array<[string[], string, string, string]> = [
    [CH1, 'M11', 'Golden Dragon', 'Golden Dragon. Loud, bright and full of steel balls. Perfect for us.'],
    [[...CH1, 'M11'], 'M16', 'White Vans', 'White vans. Kujo Pest Control. They are laying bait in the alley.'],
    [[...CH1, 'M11', 'M16'], 'M17', 'Gutter Society', 'A routine run. Ramen noren to the izakaya counter. Nothing special.'],
    // Denki opens M18: the card quotes Ginko's first line of its first beat.
    [[...CH1, 'M11', 'M16', 'M17'], 'M18', "Denki's Toy", 'Zip lines for going fast. Hooks for going up. Test it on the laundry line.'],
    [[...CH1, 'M11', 'M16', 'M17', 'M18'], 'M20', 'The Ambush', 'A routine drop at the Golden Dragon. Same route as before.'],
  ];
  for (const [save, id, title, ginko] of cases) {
    it(`${id} ${title}`, () => {
      const b = briefingFor(done(...save, ...HELD), infoWith(none));
      expect(b).toMatchObject({ id, title, chapter: 2, ginko, built: false });
      expect(b.summary.length).toBeGreaterThan(20);
      // Built, the card offers Start for the same job.
      expect(briefingFor(done(...save), infoWith(all))).toMatchObject({ id, built: true });
    });
  }
  it('every Chapter 2 card has a Ginko line', () => {
    for (const id of CH2) expect(firstGinkoLine(FILES[id]), id).toBeTruthy();
  });
});

describe('Chapter 2 den lines', () => {
  const lineIds = new Set(Object.keys((ch2File as { dialogues: Record<string, unknown> }).dialogues));
  it('the den is in Chapter 2 from M10 done until M20 done', () => {
    expect(denChapter(done(...CH1.slice(0, 6)))).toBe(1);
    expect(denChapter(done(...CH1))).toBe(2);
    expect(denChapter(done(...CH1, ...CH2.slice(0, 4)))).toBe(2);
    expect(denChapter(done(...CH1, ...CH2))).toBe(3);
  });
  it("Ginko, Tetsu and Denki's one time lines follow the story and go stale once their next job is done", () => {
    const ev = (...ids: string[]): string[] => denStoryEvents({ ...done(...ids), eventsSeen: ['den_miso_runner'] }).map((e) => e.dialogue);
    expect(ev(...CH1)).toEqual(['CH2_den_ginko_2']);
    expect(ev(...CH1, 'M11')).toEqual(['CH2_den_ginko_1']);
    expect(ev(...CH1, 'M11', 'M16')).toEqual(['CH2_den_tetsu_1']);
    expect(ev(...CH1, 'M11', 'M16', 'M17')).toEqual(['CH2_den_denki']);
    // After M20 the Chapter 3 intro is due (P4-017, chapter3Flow.test.ts); no Chapter 2 line is left.
    expect(ev(...CH1, ...CH2)).toEqual(['CH3_intro']);
    // Held back missions never bring a line.
    expect(ev(...CH1, ...HELD)).toEqual(['CH2_den_ginko_2']);
    // Once played it is seen for good.
    expect(denStoryEvents({ ...done(...CH1), eventsSeen: ['den_miso_runner', 'den_ch2_arcade'] })).toEqual([]);
    for (const id of ['CH2_den_ginko_1', 'CH2_den_ginko_2', 'CH2_den_tetsu_1', 'CH2_den_denki']) expect(lineIds.has(id), id).toBe(true);
  });
  it("Obaa Miso's Talk and shop lines change with the chapter", () => {
    expect(denTalkLines(done(...CH1.slice(0, 6)), 'miso')[0]).toBe('CH1_den_miso_stove');
    const ch2 = done(...CH1);
    ch2.dishes = ['cheese_rind_ramen'];
    expect(denTalkLines(ch2, 'miso')).toEqual(['CH2_den_miso_2', 'CH1_den_miso_cook', 'CH1_den_miso_stove']);
    expect(chapterLines(done(...CH1, ...CH2), 'miso', 'talk')).toEqual([]);
    // The onigiri line opens the shop once M16 taught the Onigiri Bite.
    expect(misoShopLines(done(...CH1, 'M11'))).toEqual([...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...CH1, 'M11', 'M16'))).toEqual(['CH2_den_miso_1', ...MISO_SHOP_LINES]);
    expect(denTalkLines(done(...CH1), 'tetsu')[0]).toBe('CH1_den_tetsu_courier');
    for (const id of ['CH2_den_miso_1', 'CH2_den_miso_2']) expect(lineIds.has(id), id).toBe(true);
  });
});
