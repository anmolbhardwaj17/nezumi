import { describe, expect, it } from 'vitest';
import missionsJson from '../../harness/data/missions.json';
import m22File from '../data/dialogue/M22.json';
import m23File from '../data/dialogue/M23.json';
import m24File from '../data/dialogue/M24.json';
import m26File from '../data/dialogue/M26.json';
import m27File from '../data/dialogue/M27.json';
import m28File from '../data/dialogue/M28.json';
import m30File from '../data/dialogue/M30.json';
import ch3File from '../data/dialogue/CH3.json';
import { chapterCardKey, chapterInfo, chapterOf, chapterProgress, denNextChapterCard, isChapterComplete, isChapterEnd, isChapterStart } from '../data/chapters';
import { getMissionDef } from '../missions/defs';
import { applyRun, isUnlocked, nextMission, nextStoryAfter, pickNextMission, STORY_ORDER, type RunSummary } from '../meta/progress';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { briefingFor, chapterBriefing, chapterLines, DEN_CHAPTER_LINES, DEN_STORY_EVENTS, denChapter, denStoryEvents, denTalkLines, finishedMissions, firstGinkoLine, missionSelectChapters, MISO_SHOP_LINES, misoShopLines, rankOf } from './denHubLogic';

/**
 * P4-017: the Chapter 3 story flow through the den hub. After M20 the story goes M22, M23, M24, M26, M27, M28, M30
 * (results Next, Ginko's card and chapter progress agree); the held back M21, M25 and M29 never show; Ginko's card for a
 * job that is not built names it and never starts it; the CH3.json den scenes play by progress; M30 makes Haru a Made Rat;
 * nothing names Shiro before M27.
 */

const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const CH3 = ['M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const HELD = ['M21', 'M25', 'M29'];
const BEFORE = [...CH1, ...CH2];

const done = (...ids: string[]): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: 'B' };
  s.eventsSeen = ['den_miso_runner'];
  return s;
};
const FILES: Record<string, unknown> = { M22: m22File, M23: m23File, M24: m24File, M26: m26File, M27: m27File, M28: m28File, M30: m30File };
const all = (): boolean => true;
const none = (): boolean => false;
/** The card's facts as the hub reads them (Ginko's line from the job's file, her card text from CH3.json). */
const infoWith = (isBuilt: (id: string) => boolean) => (id: string) => ({
  firstObjective: getMissionDef(id)?.objectives[0]?.text ?? null,
  built: isBuilt(id),
  ginkoLine: firstGinkoLine(FILES[id] ?? null),
  card: chapterBriefing(ch3File, id),
});
const RAW = missionsJson.missions as Array<{ id: string; title: string; summary: string }>;
const dialogues = (ch3File as unknown as { dialogues: Record<string, { lines: Array<{ speaker: string; text: string }> }> }).dialogues;

describe('Chapter 3 story order', () => {
  it('STORY_ORDER runs M20, M22, M23, M24, M26, M27, M28, M30, M31', () => {
    const i = STORY_ORDER.indexOf('M20');
    expect(STORY_ORDER.slice(i, i + 9)).toEqual(['M20', ...CH3, 'M31']);
    for (const id of HELD) expect(STORY_ORDER).not.toContain(id);
  });
  it('results Next walks M20 to M22, M23, M24, M26, M27, M28, M30, then Chapter 4', () => {
    let s = done(...BEFORE);
    const seen: string[] = [];
    let played = 'M20';
    for (let k = 0; k < 8; k++) {
      const next = nextStoryAfter(played, s);
      expect(next, `after ${played}`).not.toBeNull();
      seen.push(next!);
      expect(pickNextMission(played, s, all)).toBe(next);
      // Ginko's card names the same job.
      expect(nextMission(s)).toBe(next);
      s = done(...Object.keys(s.missions), next!);
      played = next!;
    }
    expect(seen).toEqual([...CH3, 'M31']);
  });
  it('a job that is not built is named but never started from Next', () => {
    for (let k = 0; k < CH3.length; k++) {
      const played = k === 0 ? 'M20' : CH3[k - 1]!;
      const s = done(...BEFORE, ...CH3.slice(0, k));
      expect(nextStoryAfter(played, s)).toBe(CH3[k]);
      expect(pickNextMission(played, s, none)).toBeNull();
    }
  });
  it('held back M21, M25 and M29 never show in Next, the briefing or the select', () => {
    const s = done(...BEFORE, ...HELD);
    expect(nextMission(s)).toBe('M22');
    expect(nextStoryAfter('M20', s)).toBe('M22');
    expect(nextStoryAfter('M24', done(...BEFORE, 'M22', 'M23', 'M24'))).toBe('M26');
    expect(nextStoryAfter('M28', done(...BEFORE, 'M22', 'M23', 'M24', 'M26', 'M27', 'M28'))).toBe('M30');
    for (const id of HELD) {
      const after = nextStoryAfter(id, done(...BEFORE));
      expect(after === null || STORY_ORDER.includes(after), `${id} -> ${after}`).toBe(true);
      expect(HELD).not.toContain(after);
    }
    const s2 = done(...BEFORE, ...CH3.slice(0, 3), ...HELD);
    expect(finishedMissions(s2, all).map((m) => m.id)).toEqual([...BEFORE, 'M22', 'M23', 'M24']);
    const sel = missionSelectChapters(s2, all);
    expect(sel.map((c) => [c.n, c.done, c.total])).toEqual([
      [1, 7, 7],
      [2, 5, 5],
      [3, 3, 7],
    ]);
    expect(sel[2]?.missions.map((m) => m.id)).toEqual(['M22', 'M23', 'M24']);
    // A held back job is a side job: it opens after its side_after core mission, never blocks the core story.
    expect(isUnlocked('M23', done(...BEFORE, 'M22'))).toBe(true);
    expect(isUnlocked('M25', done(...BEFORE, 'M22', 'M23', 'M24'))).toBe(true);
  });
});

describe('Chapter 3 progress and card', () => {
  it('counts the seven core missions only', () => {
    expect(chapterInfo(3)?.core).toEqual(CH3);
    expect(chapterProgress(3, done(...BEFORE))).toEqual({ done: 0, total: 7 });
    expect(chapterProgress(3, done(...BEFORE, ...HELD))).toEqual({ done: 0, total: 7 });
    for (let k = 1; k <= 7; k++) expect(chapterProgress(3, done(...BEFORE, ...CH3.slice(0, k), ...HELD))).toEqual({ done: k, total: 7 });
    expect(isChapterComplete(3, done(...CH3.slice(0, 6), ...HELD))).toBe(false);
    expect(isChapterComplete(3, done(...CH3))).toBe(true);
  });
  it('the Chapter 3 card shows the first time M22 starts (never on the held back M21), the complete card after M30', () => {
    expect(isChapterStart('M22')).toBe(true);
    expect(isChapterStart('M21')).toBe(false);
    expect(chapterOf('M22')?.n).toBe(3);
    expect(chapterCardKey(3, 'start')).toBe('ch3_start');
    expect(isChapterEnd('M30')).toBe(true);
    expect(isChapterEnd('M29')).toBe(false);
    const c = chapterInfo(3);
    expect(c?.en).toBe('The White Cat');
    // The Japanese title is the word list's (shown on the card), the same as CH3.json's card.
    expect(c?.ja).toBe((ch3File as unknown as { cards: { chapter3_start: { ja: string } } }).cards.chapter3_start.ja);
  });
  it('P4-035: on the way to the den after M30, the Chapter 4 card follows Chapter 3 complete while M31 is not built (once)', () => {
    const s = done(...BEFORE, ...CH3);
    expect(denNextChapterCard('M30', s, (id) => id !== 'M31' && getMissionDef(id) !== undefined)?.n).toBe(4);
    // P5-010: M31 is built, so its first start shows the Chapter 4 card and the den path after M30 has none.
    expect(denNextChapterCard('M30', s, (id) => getMissionDef(id) !== undefined)).toBeNull();
    expect(chapterInfo(4)?.ja).toBe('水没区');
    expect(chapterInfo(4)?.en).toBe('Drowned Quarter');
    // A built first job shows its own card when it starts; a seen card never comes back; an unfinished chapter has none.
    expect(denNextChapterCard('M30', s, all)).toBeNull();
    expect(denNextChapterCard('M30', { ...s, cardsSeen: ['ch3_complete'] }, none)).toBeNull();
    expect(denNextChapterCard('M30', { ...s, cardsSeen: ['ch4_start'] }, none)).toBeNull();
    expect(denNextChapterCard('M30', done(...BEFORE, ...CH3.slice(0, 6)), none)).toBeNull();
    // Chapter 2's end (M22 is built): no card on the den path.
    expect(denNextChapterCard('M20', done(...BEFORE), (id) => getMissionDef(id) !== undefined)).toBeNull();
  });
});

describe("Ginko's Chapter 3 cards", () => {
  for (let k = 0; k < CH3.length; k++) {
    const id = CH3[k]!;
    it(`${id}: title, Ginko's card text and her line; Coming soon while not built`, () => {
      const save = done(...BEFORE, ...CH3.slice(0, k), ...HELD);
      const card = chapterBriefing(ch3File, id);
      expect(card, id).not.toBeNull();
      const b = briefingFor(save, infoWith(none));
      expect(b).toMatchObject({ id, title: card!.title, chapter: 3, summary: card!.text, built: false });
      // The card title is the one missions.json, the results and the loading screen use.
      expect(RAW.find((m) => m.id === id)?.title).toBe(card!.title);
      // Ginko's quote is her first line of the job's opening (the flashbacks M24 and M28 open with Tetsu: no quote).
      expect(b.ginko).toBe(firstGinkoLine(FILES[id]));
      if (id !== 'M24' && id !== 'M28') expect(b.ginko, id).toBeTruthy();
      expect(briefingFor(save, infoWith(all))).toMatchObject({ id, built: true });
    });
  }
  it('M23 is "The Offering Table"', () => {
    expect(briefingFor(done(...BEFORE, 'M22'), infoWith(none)).title).toBe('The Offering Table');
  });
  it('nothing shown before M27 is done names Shiro: cards, den scenes, mission select', () => {
    const shown: string[] = [];
    for (let k = 0; k <= CH3.indexOf('M27'); k++) {
      const save = done(...BEFORE, ...CH3.slice(0, k));
      const b = briefingFor(save, infoWith(none));
      shown.push(b.title, b.summary, b.ginko ?? '');
      for (const m of finishedMissions(save, all)) shown.push(m.title);
      for (const e of denStoryEvents(save)) for (const l of dialogues[e.dialogue]?.lines ?? []) shown.push(l.text);
    }
    for (const s of shown) expect(s, s).not.toMatch(/shiro/i);
    // After M27 Mori has said his name: the M28 scene and the M30 card may.
    expect(briefingFor(done(...BEFORE, ...CH3.slice(0, 6)), infoWith(none)).summary).toMatch(/Shiro/);
  });
});

describe('Chapter 3 den scenes', () => {
  const ev = (...ids: string[]): string[] => denStoryEvents(done(...ids)).map((e) => e.event);
  it('the den is in Chapter 3 from M20 done until M30 done', () => {
    expect(denChapter(done(...CH1, ...CH2.slice(0, 4)))).toBe(2);
    expect(denChapter(done(...BEFORE))).toBe(3);
    expect(denChapter(done(...BEFORE, ...CH3.slice(0, 6)))).toBe(3);
    expect(denChapter(done(...BEFORE, ...CH3))).toBe(4);
  });
  it('one scene after each core job, the intro after M20, the outro after M30; stale once the next job is done', () => {
    expect(ev(...BEFORE)).toEqual(['ch3_intro']);
    expect(ev(...BEFORE, 'M22')).toEqual(['den_after_M22']);
    expect(ev(...BEFORE, 'M22', 'M23')).toEqual(['den_after_M23']);
    expect(ev(...BEFORE, 'M22', 'M23', 'M24')).toEqual(['den_after_M24']);
    expect(ev(...BEFORE, 'M22', 'M23', 'M24', 'M26')).toEqual(['den_after_M26']);
    expect(ev(...BEFORE, ...CH3.slice(0, 5))).toEqual(['den_after_M27']);
    expect(ev(...BEFORE, ...CH3.slice(0, 6))).toEqual(['den_after_M28']);
    // P5-009: the Chapter 4 intro follows the Chapter 3 outro on the same visit (chapter4Flow.test.ts).
    expect(ev(...BEFORE, ...CH3)).toEqual(['den_after_M30', 'ch3_outro', 'ch4_intro']);
    expect(ev(...BEFORE, ...CH3, 'M31').filter((e) => !e.startsWith('den_ch4_'))).toEqual([]);
    // Held back jobs never bring a scene; a played scene is seen for good.
    expect(ev(...BEFORE, ...HELD)).toEqual(['ch3_intro']);
    expect(denStoryEvents({ ...done(...BEFORE), eventsSeen: ['den_miso_runner', 'ch3_intro'] })).toEqual([]);
  });
  it("each scene's event name, dialogue and cast match CH3.json (mixed speakers)", () => {
    const triggers = (ch3File as unknown as { triggers: Record<string, string> }).triggers;
    const ch3 = DEN_STORY_EVENTS.filter((e) => e.dialogue.startsWith('CH3_'));
    expect(ch3).toHaveLength(9);
    for (const e of ch3) {
      expect(triggers[e.dialogue], e.dialogue).toBe(`event:${e.event}`);
      const lines = dialogues[e.dialogue]?.lines ?? [];
      const cast = [...new Set(lines.map((l) => l.speaker))];
      expect(e.cast ?? [e.who], e.event).toEqual(cast);
      expect(e.who).toBe(cast[0]);
    }
  });
});

describe('Chapter 3 Talk and shop lines (P4-037)', () => {
  const lines = (ch3File as { dialogues: Record<string, { lines: Array<{ speaker: string; text: string }> }> }).dialogues;
  it('every Chapter 3 row names a CH3.json line of its speaker, and each one plays after its own job', () => {
    const rows = DEN_CHAPTER_LINES.filter((l) => l.dialogue.startsWith('CH3_'));
    expect(rows.map((l) => l.dialogue).sort()).toEqual(Object.keys(lines).filter((k) => /^CH3_den_(tetsu_M|miso_)/.test(k)).sort());
    for (const l of rows) {
      const d = lines[l.dialogue];
      expect(d, l.dialogue).toBeTruthy();
      expect(d?.lines.every((x) => x.speaker === l.who), l.dialogue).toBe(true);
      expect(l.dialogue.endsWith(`_${l.after}`), l.dialogue).toBe(true);
    }
  });
  it('Tetsu speaks the latest Chapter 3 job line first, never before its job is done', () => {
    expect(chapterLines(done(...BEFORE), 'tetsu', 'talk')).toEqual([]);
    expect(denTalkLines(done(...BEFORE), 'tetsu')[0]).toBe('CH1_den_tetsu_courier');
    expect(denTalkLines(done(...BEFORE, 'M22'), 'tetsu')[0]).toBe('CH3_den_tetsu_M22');
    expect(chapterLines(done(...BEFORE, 'M22', 'M23', 'M24'), 'tetsu', 'talk')).toEqual(['CH3_den_tetsu_M24', 'CH3_den_tetsu_M23', 'CH3_den_tetsu_M22']);
    expect(denTalkLines(done(...BEFORE, ...CH3.slice(0, 6)), 'tetsu')[0]).toBe('CH3_den_tetsu_M28');
    // M30 done: the den is in Chapter 4; the M30 line plays until M31 is done, the Chapter 3 job lines are over.
    expect(chapterLines(done(...BEFORE, ...CH3), 'tetsu', 'talk')).toEqual(['CH3_den_tetsu_M30']);
    // P5-009: after M31 Tetsu has his Chapter 4 line.
    expect(chapterLines(done(...BEFORE, ...CH3, 'M31'), 'tetsu', 'talk')).toEqual(['CH4_den_tetsu_1']);
  });
  it("Obaa Miso's Talk lines after M22, M27 and M30; her shop opens with the inari goods after M24, then the hat line after M27", () => {
    expect(denTalkLines(done(...BEFORE, 'M22'), 'miso')[0]).toBe('CH3_den_miso_talk_M22');
    expect(denTalkLines(done(...BEFORE, 'M22', 'M23', 'M24', 'M26', 'M27'), 'miso')[0]).toBe('CH3_den_miso_talk_M27');
    expect(denTalkLines(done(...BEFORE, ...CH3), 'miso')[0]).toBe('CH3_den_miso_talk_M30');
    expect(misoShopLines(done(...BEFORE, 'M22', 'M23'))).toEqual([...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, 'M21', 'M22', 'M23', 'M24', 'M25'))).toEqual(['CH3_den_miso_shop_M24', ...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, ...CH3.slice(0, 5)))).toEqual(['CH3_den_miso_shop_M27', 'CH3_den_miso_shop_M24', ...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, ...CH3))).toEqual([...MISO_SHOP_LINES]);
  });
  it('no Chapter 3 Talk or shop line before M27 names Shiro', () => {
    for (const l of DEN_CHAPTER_LINES.filter((r) => r.dialogue.startsWith('CH3_') && CH3.indexOf(r.after ?? '') < CH3.indexOf('M27'))) {
      for (const x of lines[l.dialogue]?.lines ?? []) expect(/shiro/i.test(x.text), l.dialogue).toBe(false);
    }
  });
});

describe('Made Rat after M30', () => {
  const run = (id: string): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5 });
  it('M30 raises the rank to Made Rat; the den corner and Tetsu follow', () => {
    let s = done(...BEFORE, ...CH3.slice(0, 6));
    s.rank = 'courier';
    expect(rankOf(s).title).toBe('Courier III');
    const r = applyRun(s, run('M30'));
    expect(r.rewards.rankUp).toBe('made_rat');
    s = r.save;
    expect(s.rank).toBe('made_rat');
    expect(rankOf(s)).toEqual({ id: 'made_rat', title: 'Made Rat I' });
    // P4-037: Tetsu's M30 line first (until M31), then his Made Rat line ahead of the Courier one.
    const tetsu = denTalkLines(s, 'tetsu');
    expect(tetsu.slice(0, 3)).toEqual(['CH3_den_tetsu_M30', 'CH3_den_tetsu_made_rat', 'CH1_den_tetsu_courier']);
    // Once M31 is done the M30 line is over: his Chapter 4 line (P5-009), then the Made Rat line.
    expect(denTalkLines(done(...BEFORE, ...CH3, 'M31'), 'tetsu').slice(0, 2)).toEqual(['CH4_den_tetsu_1', 'CH3_den_tetsu_made_rat']);
    // A debug save with M30 done (no applied rewards) shows the rank too.
    expect(rankOf(done(...BEFORE, ...CH3)).id).toBe('made_rat');
  });
});
