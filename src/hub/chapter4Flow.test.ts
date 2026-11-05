import { describe, expect, it } from 'vitest';
import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';
import m31File from '../data/dialogue/M31.json';
import m33File from '../data/dialogue/M33.json';
import m35File from '../data/dialogue/M35.json';
import m38File from '../data/dialogue/M38.json';
import m40File from '../data/dialogue/M40.json';
import ch4File from '../data/dialogue/CH4.json';
import { chapterCardKey, chapterInfo, chapterOf, chapterProgress, denNextChapterCard, isChapterComplete, isChapterEnd, isChapterStart, startCardDue } from '../data/chapters';
import { getMissionDef } from '../missions/defs';
import { applyRun, isUnlocked, nextMission, nextStoryAfter, pickNextMission, STORY_ORDER, type RunSummary } from '../meta/progress';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { shopCosmetics, buyRefusal } from '../meta/shop';
import { ownedGadgets, workshopGadgets, workshopOpen } from '../meta/workshop';
import { briefingFor, chapterBriefing, chapterLines, DEN_CHAPTER_LINES, DEN_STORY_EVENTS, denChapter, denGuests, GUEST_SPOTS, denStoryEvents, denTalkLines, finishedMissions, firstGinkoLine, missionSelectChapters, MISO_SHOP_LINES, misoShopLines } from './denHubLogic';

/**
 * P5-009: the Chapter 4 story flow through the den hub. After M30 the story goes M31, M33, M35, M38, M40 (results Next,
 * Ginko's card and chapter progress agree); the held back M32, M34, M36, M37 and M39 never show; Ginko's card for a job
 * that is not built names it and never starts it; the CH4.json den scenes and lines play by progress; the shield and the
 * magnet reach Denki's workshop after M33 and M35; Gonzo's foil tooth is M40's reward only; the Chapter 4 card shows once.
 */

const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const CH3 = ['M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CH4 = ['M31', 'M33', 'M35', 'M38', 'M40'];
const HELD = ['M32', 'M34', 'M36', 'M37', 'M39'];
const BEFORE = [...CH1, ...CH2, ...CH3];
/** Everything a player who reached Chapter 4 has heard (the Chapter 3 scenes). */
const SEEN = ['den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro'];

const done = (...ids: string[]): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: 'B' };
  s.eventsSeen = [...SEEN];
  return s;
};
const FILES: Record<string, unknown> = { M31: m31File, M33: m33File, M35: m35File, M38: m38File, M40: m40File };
const all = (): boolean => true;
const none = (): boolean => false;
const infoWith = (isBuilt: (id: string) => boolean) => (id: string) => ({
  firstObjective: getMissionDef(id)?.objectives[0]?.text ?? null,
  built: isBuilt(id),
  ginkoLine: firstGinkoLine(FILES[id] ?? null),
  card: chapterBriefing(ch4File, id),
});
const RAW = missionsJson.missions as Array<{ id: string; title: string; summary: string }>;
type Lines = Record<string, { lines: Array<{ speaker: string; text: string }> }>;
const dialogues = (ch4File as unknown as { dialogues: Lines }).dialogues;

describe('Chapter 4 story order', () => {
  it('STORY_ORDER runs M30, M31, M33, M35, M38, M40, M41', () => {
    const i = STORY_ORDER.indexOf('M30');
    expect(STORY_ORDER.slice(i, i + 7)).toEqual(['M30', ...CH4, 'M41']);
    for (const id of HELD) expect(STORY_ORDER).not.toContain(id);
  });
  it('results Next walks M30 to M31, M33, M35, M38, M40, then Chapter 5', () => {
    let s = done(...BEFORE);
    const seen: string[] = [];
    let played = 'M30';
    for (let k = 0; k < 6; k++) {
      const next = nextStoryAfter(played, s);
      expect(next, `after ${played}`).not.toBeNull();
      seen.push(next!);
      expect(pickNextMission(played, s, all)).toBe(next);
      expect(nextMission(s)).toBe(next);
      s = done(...Object.keys(s.missions), next!);
      played = next!;
    }
    expect(seen).toEqual([...CH4, 'M41']);
  });
  it('a job that is not built is named but never started from Next (M30 offers no Next while M31 is not built)', () => {
    for (let k = 0; k < CH4.length; k++) {
      const played = k === 0 ? 'M30' : CH4[k - 1]!;
      const s = done(...BEFORE, ...CH4.slice(0, k));
      expect(nextStoryAfter(played, s)).toBe(CH4[k]);
      expect(pickNextMission(played, s, none)).toBeNull();
    }
    // As the game stands: M31 has no def yet, so M30's results have no Next.
    expect(pickNextMission('M30', done(...BEFORE), (id) => getMissionDef(id) !== undefined)).toBe(getMissionDef('M31') ? 'M31' : null);
  });
  it('held back M32, M34, M36, M37 and M39 never show in Next, the briefing or the select', () => {
    const s = done(...BEFORE, ...HELD);
    expect(nextMission(s)).toBe('M31');
    expect(nextStoryAfter('M31', done(...BEFORE, 'M31'))).toBe('M33');
    expect(nextStoryAfter('M33', done(...BEFORE, 'M31', 'M33'))).toBe('M35');
    expect(nextStoryAfter('M35', done(...BEFORE, 'M31', 'M33', 'M35'))).toBe('M38');
    expect(nextStoryAfter('M38', done(...BEFORE, 'M31', 'M33', 'M35', 'M38'))).toBe('M40');
    for (const id of HELD) {
      const after = nextStoryAfter(id, done(...BEFORE));
      expect(after === null || STORY_ORDER.includes(after), `${id} -> ${after}`).toBe(true);
      expect(HELD).not.toContain(after);
    }
    const s2 = done(...BEFORE, ...CH4.slice(0, 3), ...HELD);
    expect(finishedMissions(s2, all).map((m) => m.id)).toEqual([...BEFORE, 'M31', 'M33', 'M35']);
    const sel = missionSelectChapters(s2, all);
    expect(sel.map((c) => [c.n, c.done, c.total])).toEqual([
      [1, 7, 7],
      [2, 5, 5],
      [3, 7, 7],
      [4, 3, 5],
    ]);
    expect(sel[3]?.missions.map((m) => m.id)).toEqual(['M31', 'M33', 'M35']);
    // A held back job opens after its side_after core mission and never blocks the core story.
    expect(isUnlocked('M33', done(...BEFORE, 'M31'))).toBe(true);
    expect(isUnlocked('M32', done(...BEFORE, 'M31'))).toBe(true);
  });
});

describe('Chapter 4 progress and card', () => {
  it('counts the five core missions only', () => {
    expect(chapterInfo(4)?.core).toEqual(CH4);
    expect(chapterProgress(4, done(...BEFORE))).toEqual({ done: 0, total: 5 });
    expect(chapterProgress(4, done(...BEFORE, ...HELD))).toEqual({ done: 0, total: 5 });
    for (let k = 1; k <= 5; k++) expect(chapterProgress(4, done(...BEFORE, ...CH4.slice(0, k), ...HELD))).toEqual({ done: k, total: 5 });
    expect(isChapterComplete(4, done(...BEFORE, ...CH4.slice(0, 4), ...HELD))).toBe(false);
    expect(isChapterComplete(4, done(...CH4))).toBe(true);
    expect(isChapterEnd('M40')).toBe(true);
    expect(isChapterEnd('M39')).toBe(false);
  });
  it('the Chapter 4 card shows the first time M31 starts (never on a held back job), once per save', () => {
    expect(isChapterStart('M31')).toBe(true);
    expect(chapterOf('M31')?.n).toBe(4);
    expect(chapterCardKey(4, 'start')).toBe('ch4_start');
    for (const id of [...HELD, 'M33', 'M40']) expect(isChapterStart(id), id).toBe(false);
    const s = done(...BEFORE);
    s.cardsSeen = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete'];
    expect(startCardDue('M31', s)).toBe(true);
    expect(startCardDue('M32', s)).toBe(false);
    expect(startCardDue('M33', s)).toBe(false);
    // Once seen (on M31's first start, or on the den path after M30) it never shows again.
    s.cardsSeen.push(chapterCardKey(4, 'start'));
    expect(startCardDue('M31', s)).toBe(false);
    // The den path shows it after M30 only while M31 is not built, and not once seen.
    const s30 = done(...BEFORE);
    expect(denNextChapterCard('M30', s30, none)?.n).toBe(4);
    expect(denNextChapterCard('M30', { ...s30, cardsSeen: ['ch4_start'] }, none)).toBeNull();
    expect(denNextChapterCard('M30', s30, all)).toBeNull();
  });
});

describe("Ginko's Chapter 4 cards", () => {
  for (let k = 0; k < CH4.length; k++) {
    const id = CH4[k]!;
    it(`${id}: title, Ginko's card text and her line; Coming soon while not built`, () => {
      const save = done(...BEFORE, ...CH4.slice(0, k), ...HELD);
      const card = chapterBriefing(ch4File, id);
      expect(card, id).not.toBeNull();
      const b = briefingFor(save, infoWith(none));
      expect(b).toMatchObject({ id, title: card!.title, chapter: 4, summary: card!.text, built: false });
      expect(RAW.find((m) => m.id === id)?.title).toBe(card!.title);
      expect(b.ginko).toBe(firstGinkoLine(FILES[id]));
      expect(b.ginko, id).toBeTruthy();
      expect(briefingFor(save, infoWith(all))).toMatchObject({ id, built: true });
      // Plain card text: no em dash, no Shiro before the M40 reveal.
      expect(card!.text).not.toMatch(/—/);
      expect(card!.text).not.toMatch(/shiro/i);
    });
  }
  it('M40 tells of the Dobu-kai muster at the bridge in her M40.json words', () => {
    const b = briefingFor(done(...BEFORE, 'M31', 'M33', 'M35', 'M38'), infoWith(none));
    expect(b.id).toBe('M40');
    expect(b.summary).toMatch(/mustered at the bridge/);
    expect(b.summary).toMatch(/courier contract/);
    expect(b.ginko).toBe('The Dobu-kai mustered at the bridge last night. Every grunt, one flag. Gonzo\'s.');
  });
});

describe('Chapter 4 den scenes and lines', () => {
  const ev = (...ids: string[]): string[] => denStoryEvents(done(...ids)).map((e) => e.event);
  it('the den is in Chapter 4 from M30 done until M40 done', () => {
    expect(denChapter(done(...BEFORE))).toBe(4);
    expect(denChapter(done(...BEFORE, ...CH4.slice(0, 4)))).toBe(4);
    expect(denChapter(done(...BEFORE, ...CH4))).toBe(5);
  });
  it('the intro after M30, scenes after M31, M35 and M38, the outro after M40; stale once the next job is done', () => {
    expect(ev(...BEFORE)).toEqual(['ch4_intro']);
    expect(ev(...BEFORE, 'M31')).toEqual(['den_ch4_ginko_1', 'den_ch4_kobu']);
    expect(ev(...BEFORE, 'M31', 'M33')).toEqual([]);
    expect(ev(...BEFORE, 'M31', 'M33', 'M35')).toEqual(['den_ch4_denki']);
    expect(ev(...BEFORE, 'M31', 'M33', 'M35', 'M38')).toEqual(['den_ch4_ginko_2']);
    // P6-010: the Chapter 5 intro follows the outro on the same visit (as the Chapter 4 intro follows the Chapter 3 outro).
    expect(ev(...BEFORE, ...CH4)).toEqual(['ch4_outro', 'ch5_intro']);
    // After M41 only Chapter 5's own scenes play.
    expect(ev(...BEFORE, ...CH4, 'M41').filter((e) => !e.includes('ch5'))).toEqual([]);
    // Held back jobs never bring a scene; a played scene is seen for good.
    expect(ev(...BEFORE, ...HELD)).toEqual(['ch4_intro']);
    expect(denStoryEvents({ ...done(...BEFORE), eventsSeen: [...SEEN, 'ch4_intro'] })).toEqual([]);
    // A fresh Chapter 4 den (nothing heard yet) plays the Chapter 3 ending first, then the Chapter 4 intro.
    expect(denStoryEvents({ ...done(...BEFORE), eventsSeen: ['den_miso_runner'] }).map((e) => e.event)).toEqual(['den_after_M30', 'ch3_outro', 'ch4_intro']);
  });
  it("each scene's dialogue and cast match CH4.json; Kobu and Denki stand in the den for theirs", () => {
    const ch4 = DEN_STORY_EVENTS.filter((e) => e.dialogue.startsWith('CH4_'));
    expect(ch4).toHaveLength(6);
    for (const e of ch4) {
      const lines = dialogues[e.dialogue]?.lines ?? [];
      expect(lines.length, e.dialogue).toBeGreaterThan(0);
      const cast = [...new Set(lines.map((l) => l.speaker))];
      expect(e.cast ?? [e.who], e.event).toEqual(cast);
      expect(e.who).toBe(cast[0]);
    }
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M31')))).toEqual(['kobu']);
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M31', 'M33', 'M35')))).toEqual(['denki']);
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M31', 'M33', 'M35', 'M38')))).toEqual([]);
    // The guests' spots are on the den floor, apart from the clan and the Workshop spot.
    for (const g of ['kobu', 'denki'] as const) expect(GUEST_SPOTS[g].pos[1]).toBe(0);
  });
  it('every Chapter 4 Talk and shop row names a CH4.json line of its speaker and plays after its job', () => {
    const rows = DEN_CHAPTER_LINES.filter((l) => l.dialogue.startsWith('CH4_'));
    expect(rows.map((l) => l.dialogue).sort()).toEqual(['CH4_den_miso_1', 'CH4_den_miso_2', 'CH4_den_tetsu_1', 'CH4_den_tetsu_2']);
    for (const l of rows) expect(dialogues[l.dialogue]?.lines.every((x) => x.speaker === l.who), l.dialogue).toBe(true);
    expect(chapterLines(done(...BEFORE), 'tetsu', 'talk')).toEqual(['CH3_den_tetsu_M30']);
    expect(denTalkLines(done(...BEFORE, 'M31'), 'tetsu')[0]).toBe('CH4_den_tetsu_1');
    expect(denTalkLines(done(...BEFORE, 'M31', 'M33', 'M35', 'M38'), 'tetsu')[0]).toBe('CH4_den_tetsu_2');
    expect(misoShopLines(done(...BEFORE))).toEqual([...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, 'M31'))).toEqual(['CH4_den_miso_1', ...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, 'M31', 'M33', 'M35'))).toEqual(['CH4_den_miso_2', 'CH4_den_miso_1', ...MISO_SHOP_LINES]);
    // Chapter 5 has its own rows: the Chapter 4 ones stop.
    expect(misoShopLines(done(...BEFORE, ...CH4))).toEqual([...MISO_SHOP_LINES]);
  });
});

describe("Denki's workshop and the M40 reward", () => {
  it('the shield is listed after M33 and the magnet after M35 (owned, or unlocked by the mission)', () => {
    const s = done(...BEFORE);
    s.gadgets = { owned: ['thread_line'], equipped: 'thread_line', pouch: null, upgrades: {} };
    const ids = (x: SaveData): string[] => workshopGadgets(x).map((g) => g.id);
    expect(ids(s)).not.toContain('bottlecap_shield');
    const s33 = { ...s, missions: done(...BEFORE, 'M31', 'M33').missions };
    expect(ids(s33)).toContain('bottlecap_shield');
    expect(ids(s33)).not.toContain('magnet_charm');
    expect(workshopGadgets(s33).find((g) => g.id === 'bottlecap_shield')?.upgrades.map((u) => u.id)).toEqual(['shield_parry']);
    const s35 = { ...s, missions: done(...BEFORE, 'M31', 'M33', 'M35').missions };
    // The throwables of M23 and M27 come with their missions too.
    expect(ids(s35)).toEqual(['thread_line', 'pepper_pellet', 'firecracker', 'bottlecap_shield', 'magnet_charm']);
    expect(workshopGadgets(s35).find((g) => g.id === 'magnet_charm')?.upgrades.map((u) => u.id)).toEqual(['magnet_strong']);
    // A save with no gadget but M33 done still opens the bench.
    const bare = done(...BEFORE, 'M31', 'M33');
    expect(ownedGadgets(bare)).toContain('bottlecap_shield');
    expect(workshopOpen(bare)).toBe(true);
    // The real run gives them through the mission's reward.
    const run = (id: string): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5 });
    let r = done(...BEFORE, 'M31');
    r = applyRun(r, run('M33')).save;
    expect(r.gadgets.owned).toContain('bottlecap_shield');
    r = applyRun(r, run('M35')).save;
    expect(r.gadgets.owned).toContain('magnet_charm');
  });
  it("Gonzo's foil tooth is M40's reward only: never sold, owned once M40 is done", () => {
    const tooth = (itemsJson.cosmetics as Array<{ id: string; reward_only?: boolean; unlock: string; cost: number }>).find((c) => c.id === 'foil_tooth');
    expect(tooth).toMatchObject({ unlock: 'M40', reward_only: true, cost: 0 });
    const s = done(...BEFORE, 'M31', 'M33', 'M35', 'M38');
    s.cheese = 999;
    const run = (id: string): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 40, pickupValue: 5 });
    expect(shopCosmetics(s).rows.map((r) => r.id)).not.toContain('foil_tooth');
    expect(buyRefusal(s, 'foil_tooth')).not.toBeNull();
    const after = applyRun(s, run('M40')).save;
    expect(after.cosmetics.owned).toContain('foil_tooth');
    expect(shopCosmetics(after).rows.map((r) => r.id)).not.toContain('foil_tooth');
  });
});
