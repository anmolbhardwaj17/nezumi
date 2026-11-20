import { describe, expect, it } from 'vitest';
import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';
import m41File from '../data/dialogue/M41.json';
import m43File from '../data/dialogue/M43.json';
import m44File from '../data/dialogue/M44.json';
import m46File from '../data/dialogue/M46.json';
import m49File from '../data/dialogue/M49.json';
import m50File from '../data/dialogue/M50.json';
import ch5File from '../data/dialogue/CH5.json';
import { chapterInfo, chapterOf, chapterProgress, denNextChapterCard, isChapterComplete, isChapterEnd, isChapterStart } from '../data/chapters';
import { stoveDishes } from '../meta/kitchen';
import { applyRun, isUnlocked, nextMission, nextStoryAfter, pickNextMission, STORY_ORDER, type RunSummary } from '../meta/progress';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { buy, buyRefusal, equip, shopCosmetics, shopIngredients, wardrobeSlots } from '../meta/shop';
import {
  briefingFor,
  chapterBriefing,
  chapterLines,
  DEN_CHAPTER_LINES,
  DEN_STORY_EVENTS,
  denChapter,
  denClanIds,
  denGuests,
  denLook,
  denStoryEvents,
  denTalkLines,
  ENDING_FLAG,
  endingDone,
  finishedMissions,
  firstGinkoLine,
  missionSelectChapters,
  MISO_SHOP_LINES,
  misoShopLines,
} from './denHubLogic';

/**
 * P6-010: the Chapter 5 story flow through the den hub. After M40 the story goes M41, M43, M44, M46, M49, M50 (results
 * Next, Ginko's card and chapter progress agree); the held back M42, M45, M47 and M48 never show; Ginko's card for a job
 * that is not built names it and never starts it; the CH5.json den scenes and Obaa Miso's lines play by progress; the den
 * is raided from M41 done (Tetsu gone, his mat empty) until the M50 ending; Obaa Miso sells the miso dab after M41 and the
 * Oath Feast stays locked until M50; the gold aviators are sold after M41, the silent bell is M49's reward only.
 */

const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const CH3 = ['M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CH4 = ['M31', 'M33', 'M35', 'M38', 'M40'];
const CH5 = ['M41', 'M43', 'M44', 'M46', 'M49', 'M50'];
const HELD = ['M42', 'M45', 'M47', 'M48'];
const BEFORE = [...CH1, ...CH2, ...CH3, ...CH4];
/** Everything a player who reached Chapter 5 has heard (the Chapter 4 scenes). */
const SEEN = ['den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro', 'ch4_intro', 'ch4_outro'];

const done = (...ids: string[]): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: 'B' };
  s.eventsSeen = [...SEEN];
  return s;
};
const FILES: Record<string, unknown> = { M41: m41File, M43: m43File, M44: m44File, M46: m46File, M49: m49File, M50: m50File };
const all = (): boolean => true;
const none = (): boolean => false;
const infoWith = (isBuilt: (id: string) => boolean) => (id: string) => ({
  firstObjective: null,
  built: isBuilt(id),
  ginkoLine: firstGinkoLine(FILES[id] ?? null),
  card: chapterBriefing(ch5File, id),
});
const RAW = missionsJson.missions as Array<{ id: string; title: string }>;
type Lines = Record<string, { lines: Array<{ speaker: string; text: string }> }>;
const dialogues = (ch5File as unknown as { dialogues: Lines }).dialogues;
const run = (id: string): RunSummary => ({ missionId: id, timeSec: 400, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: 60, pickupValue: 5 });

describe('Chapter 5 story order', () => {
  it('STORY_ORDER runs M40, M41, M43, M44, M46, M49, M50 and ends there', () => {
    const i = STORY_ORDER.indexOf('M40');
    expect(STORY_ORDER.slice(i)).toEqual(['M40', ...CH5]);
    for (const id of HELD) expect(STORY_ORDER).not.toContain(id);
  });
  it('results Next walks M40 to M41, M43, M44, M46, M49, M50, then nothing', () => {
    let s = done(...BEFORE);
    const seen: string[] = [];
    let played = 'M40';
    for (let k = 0; k < CH5.length; k++) {
      const next = nextStoryAfter(played, s);
      expect(next, `after ${played}`).not.toBeNull();
      seen.push(next!);
      expect(pickNextMission(played, s, all)).toBe(next);
      expect(nextMission(s)).toBe(next);
      s = done(...Object.keys(s.missions), next!);
      played = next!;
    }
    expect(seen).toEqual(CH5);
    expect(nextStoryAfter('M50', s)).toBeNull();
    expect(nextMission(s)).toBeNull();
  });
  it('a job that is not built is named but never started from Next', () => {
    for (let k = 0; k < CH5.length; k++) {
      const played = k === 0 ? 'M40' : CH5[k - 1]!;
      const s = done(...BEFORE, ...CH5.slice(0, k));
      expect(nextStoryAfter(played, s)).toBe(CH5[k]);
      expect(pickNextMission(played, s, none)).toBeNull();
    }
  });
  it('held back M42, M45, M47 and M48 never show in Next, the briefing or the select', () => {
    expect(nextMission(done(...BEFORE, ...HELD))).toBe('M41');
    for (let k = 1; k < CH5.length; k++) expect(nextStoryAfter(CH5[k - 1]!, done(...BEFORE, ...CH5.slice(0, k), ...HELD))).toBe(CH5[k]);
    for (const id of HELD) {
      const after = nextStoryAfter(id, done(...BEFORE));
      expect(after === null || STORY_ORDER.includes(after), `${id} -> ${after}`).toBe(true);
      expect(HELD).not.toContain(after);
    }
    const s2 = done(...BEFORE, ...CH5.slice(0, 4), ...HELD);
    expect(finishedMissions(s2, all).map((m) => m.id)).toEqual([...BEFORE, 'M41', 'M43', 'M44', 'M46']);
    const sel = missionSelectChapters(s2, all);
    expect(sel.map((c) => [c.n, c.done, c.total])).toEqual([
      [1, 7, 7],
      [2, 5, 5],
      [3, 7, 7],
      [4, 5, 5],
      [5, 4, 6],
    ]);
    expect(sel[4]?.missions.map((m) => m.id)).toEqual(['M41', 'M43', 'M44', 'M46']);
    // A held back job opens after its side_after core mission and never blocks the core story.
    expect(isUnlocked('M43', done(...BEFORE, 'M41'))).toBe(true);
  });
});

describe('P6-041 a fresh New Game save through the story', () => {
  const walk = (): { save: SaveData; steps: Array<{ id: string; next: string | null; unlocked: string[]; rankUp: string | null }> } => {
    let save = defaultSave();
    const steps: Array<{ id: string; next: string | null; unlocked: string[]; rankUp: string | null }> = [];
    let id: string | null = STORY_ORDER[0]!;
    while (id) {
      // Every story job is open when its turn comes: no held back job and no earlier job stands in the way.
      expect(isUnlocked(id, save), `${id} open`).toBe(true);
      expect(nextMission(save), `Ginko's next job before ${id}`).toBe(id);
      const r = applyRun(save, run(id));
      save = r.save;
      const next = nextStoryAfter(id, save);
      steps.push({ id, next, unlocked: r.rewards.unlocked, rankUp: r.rewards.rankUp });
      id = next;
    }
    return { save, steps };
  };
  it('walks M01 to M40 by results Next and Ginko with no held back job in the way, and Ginko offers the M41 card', () => {
    const { steps } = walk();
    const order = steps.map((s) => s.id);
    expect(order).toEqual([...STORY_ORDER]);
    for (const id of HELD) expect(order).not.toContain(id);
    // The step after M40 is the Chapter 5 start: its card is in CH5.json, with the job named M41.
    expect(steps.find((s) => s.id === 'M40')?.next).toBe('M41');
    const s40 = done(...BEFORE);
    expect(nextMission(s40)).toBe('M41');
    const card = briefingFor(s40, infoWith(all));
    expect(card).toMatchObject({ id: 'M41', chapter: 5, title: 'Sirens', built: true });
    expect(isChapterStart('M41')).toBe(true);
  });
  it('the chain M40 to M41, M43, M44, M46, M49, M50 gives aviators_gold, silent_bell, oath_feast and wakagashira once each, and nothing on a replay', () => {
    const { save, steps } = walk();
    const at = (id: string) => steps.find((s) => s.id === id)!;
    expect(at('M41').unlocked).toEqual(['aviators_gold']);
    expect(at('M43').unlocked).toEqual([]);
    expect(at('M44').unlocked).toEqual([]);
    expect(at('M46').unlocked).toEqual([]);
    expect(at('M49').unlocked).toEqual(['silent_bell']);
    expect(at('M50').unlocked).toEqual(['oath_feast']);
    expect(at('M50').rankUp).toBe('wakagashira');
    expect(at('M50').next).toBeNull();
    expect(save.rank).toBe('wakagashira');
    expect(save.dishes.filter((d) => d === 'oath_feast')).toHaveLength(1);
    expect(save.cosmetics.owned.filter((c) => c === 'silent_bell')).toHaveLength(1);
    // A replay of any of them adds nothing.
    for (const id of CH5) {
      const again = applyRun(save, run(id));
      expect(again.rewards, `replay ${id}`).toEqual({ unlocked: [], rankUp: null });
      expect(again.save.dishes).toEqual(save.dishes);
      expect(again.save.rank).toBe('wakagashira');
    }
  });
});

describe('Chapter 5 progress and card', () => {
  it('counts the six core missions only', () => {
    expect(chapterInfo(5)?.core).toEqual(CH5);
    expect(chapterProgress(5, done(...BEFORE))).toEqual({ done: 0, total: 6 });
    expect(chapterProgress(5, done(...BEFORE, ...HELD))).toEqual({ done: 0, total: 6 });
    for (let k = 1; k <= 6; k++) expect(chapterProgress(5, done(...BEFORE, ...CH5.slice(0, k), ...HELD))).toEqual({ done: k, total: 6 });
    expect(isChapterComplete(5, done(...CH5.slice(0, 5), ...HELD))).toBe(false);
    expect(isChapterComplete(5, done(...CH5))).toBe(true);
    expect(isChapterStart('M41')).toBe(true);
    expect(chapterOf('M41')?.n).toBe(5);
    expect(isChapterEnd('M50')).toBe(true);
    for (const id of HELD) expect(isChapterStart(id) || isChapterEnd(id), id).toBe(false);
    // The den path after M40 shows the Chapter 5 card while M41 is not built.
    expect(denNextChapterCard('M40', done(...BEFORE), none)?.n).toBe(5);
    expect(denNextChapterCard('M40', done(...BEFORE), all)).toBeNull();
  });
});

describe("Ginko's Chapter 5 cards", () => {
  for (let k = 0; k < CH5.length; k++) {
    const id = CH5[k]!;
    it(`${id}: title, Ginko's CH5.json card text and her line; Coming soon while not built`, () => {
      const save = done(...BEFORE, ...CH5.slice(0, k), ...HELD);
      const card = chapterBriefing(ch5File, id);
      expect(card, id).not.toBeNull();
      const b = briefingFor(save, infoWith(none));
      expect(b).toMatchObject({ id, title: card!.title, chapter: 5, summary: card!.text, built: false });
      expect(RAW.find((m) => m.id === id)?.title).toBe(card!.title);
      expect(b.ginko).toBe(firstGinkoLine(FILES[id]));
      expect(b.ginko, id).toBeTruthy();
      expect(briefingFor(save, infoWith(all))).toMatchObject({ id, built: true });
      expect(card!.text).not.toMatch(/—/);
    });
  }
  it('M41 sends Haru out with the oath scroll by the kitchen pipe; the story ends after M50', () => {
    const b = briefingFor(done(...BEFORE), infoWith(none));
    expect(b.summary).toMatch(/oath scroll/);
    expect(b.summary).toMatch(/kitchen pipe/);
    expect(briefingFor(done(...BEFORE, ...CH5), infoWith(all))).toMatchObject({ id: null, built: false });
  });
});

describe('Chapter 5 den scenes and lines', () => {
  const ev = (...ids: string[]): string[] => denStoryEvents(done(...ids)).map((e) => e.event);
  it('the den is in Chapter 5 from M40 done on (and stays there after M50)', () => {
    expect(denChapter(done(...BEFORE))).toBe(5);
    expect(denChapter(done(...BEFORE, ...CH5.slice(0, 5)))).toBe(5);
    expect(denChapter(done(...BEFORE, ...CH5))).toBe(5);
  });
  it('the intro after M40, scenes after M41, M43, M44 and M46; stale once the next job is done', () => {
    expect(ev(...BEFORE)).toEqual(['ch5_intro']);
    expect(ev(...BEFORE, 'M41')).toEqual(['den_ginko_ch5_1']);
    expect(ev(...BEFORE, 'M41', 'M43')).toEqual(['den_haru_ch5', 'den_ginko_ch5_2']);
    expect(ev(...BEFORE, 'M41', 'M43', 'M44')).toEqual(['ch5_between_facility', 'den_kobu_ch5']);
    expect(ev(...BEFORE, 'M41', 'M43', 'M44', 'M46')).toEqual(['ch5_between_typhoon', 'den_denki_ch5']);
    expect(ev(...BEFORE, ...CH5.slice(0, 5))).toEqual([]);
    expect(ev(...BEFORE, ...CH5)).toEqual([]);
    // Held back jobs never bring a scene; a played scene is seen for good; a fresh Chapter 5 den hears the Chapter 4 outro first.
    expect(ev(...BEFORE, ...HELD)).toEqual(['ch5_intro']);
    expect(denStoryEvents({ ...done(...BEFORE), eventsSeen: [...SEEN, 'ch5_intro'] })).toEqual([]);
    expect(denStoryEvents({ ...done(...BEFORE), eventsSeen: SEEN.filter((e) => e !== 'ch4_outro') }).map((e) => e.event)).toEqual(['ch4_outro', 'ch5_intro']);
  });
  it("each scene's dialogue and cast match CH5.json; Tetsu speaks in none; Kobu and Denki stand in the den for theirs", () => {
    const ch5 = DEN_STORY_EVENTS.filter((e) => e.dialogue.startsWith('CH5_'));
    expect(ch5).toHaveLength(8);
    const triggers = (ch5File as unknown as { triggers: Record<string, string> }).triggers;
    for (const e of ch5) {
      const lines = dialogues[e.dialogue]?.lines ?? [];
      expect(lines.length, e.dialogue).toBeGreaterThan(0);
      const cast = [...new Set(lines.map((l) => l.speaker))];
      expect(e.cast ?? [e.who], e.event).toEqual(cast);
      expect(e.who).toBe(cast[0]);
      expect(cast).not.toContain('tetsu');
      // The save key is the CH5.json trigger's event name.
      expect(triggers[e.dialogue]).toBe(`event:${e.event}`);
    }
    // The outro is M50's den scene (the CH5_end cutscene), never a hub event.
    expect(DEN_STORY_EVENTS.some((e) => e.dialogue === 'CH5_outro')).toBe(false);
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M41', 'M43', 'M44')))).toEqual(['kobu']);
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M41', 'M43', 'M44', 'M46')))).toEqual(['denki']);
    expect(denGuests(denStoryEvents(done(...BEFORE, 'M41')))).toEqual([]);
  });
  it("Obaa Miso's Chapter 5 rows name her CH5.json lines and play after their job; Tetsu has none", () => {
    const rows = DEN_CHAPTER_LINES.filter((l) => l.dialogue.startsWith('CH5_'));
    expect(rows.filter((l) => l.who !== 'miso').map((l) => l.dialogue)).toEqual(['CH5_den_tetsu_post']);
    for (const l of rows) expect(dialogues[l.dialogue]?.lines.every((x) => x.speaker === l.who), l.dialogue).toBe(true);
    expect(misoShopLines(done(...BEFORE))).toEqual([...MISO_SHOP_LINES]);
    expect(misoShopLines(done(...BEFORE, 'M41'))).toEqual(['CH5_den_miso_1', ...MISO_SHOP_LINES]);
    expect(denTalkLines(done(...BEFORE, 'M41'), 'miso')[0]).toBe('CH5_den_miso_1');
    expect(denTalkLines(done(...BEFORE, 'M41', 'M43', 'M44'), 'miso')[0]).toBe('CH5_den_miso_2');
    expect(chapterLines(done(...BEFORE, ...CH5.slice(0, 5)), 'tetsu', 'talk')).toEqual([]);
    // P7-168: after the ending Tetsu's Talk is his own elder line, ahead of the Made Rat line.
    const post = done(...BEFORE, ...CH5);
    expect(chapterLines(post, 'tetsu', 'talk')).toEqual(['CH5_den_tetsu_post']);
    expect(denTalkLines(post, 'tetsu')[0]).toBe('CH5_den_tetsu_post');
    expect(dialogues.CH5_den_tetsu_post?.lines.length).toBe(3);
  });
});

describe('the den after the raid (GAME.md "Den after the raid")', () => {
  it('the raid dressing is on from M41 done until the ending, Tetsu is absent for the same span', () => {
    expect(denLook(done(...BEFORE))).toEqual({ raided: false, tetsuHome: true, ginkoHaori: false });
    expect(denClanIds(done(...BEFORE))).toEqual(['ginko', 'miso', 'tetsu']);
    for (let k = 1; k <= 5; k++) {
      const s = done(...BEFORE, ...CH5.slice(0, k), ...HELD);
      expect(denLook(s), CH5[k - 1]).toEqual({ raided: true, tetsuHome: false, ginkoHaori: false });
      expect(denClanIds(s)).toEqual(['ginko', 'miso']);
      expect(endingDone(s)).toBe(false);
    }
    // A held back job never raids the den.
    expect(denLook(done(...BEFORE, ...HELD)).raided).toBe(false);
  });
  it('the ending flag brings Tetsu home, cleans the den and puts his haori on Ginko (M50 done counts too)', () => {
    const flagged = done(...BEFORE, ...CH5.slice(0, 5));
    flagged.eventsSeen.push(ENDING_FLAG);
    expect(endingDone(flagged)).toBe(true);
    expect(denLook(flagged)).toEqual({ raided: false, tetsuHome: true, ginkoHaori: true });
    expect(denClanIds(flagged)).toEqual(['ginko', 'miso', 'tetsu']);
    const after = done(...BEFORE, ...CH5);
    expect(endingDone(after)).toBe(true);
    expect(denLook(after)).toEqual({ raided: false, tetsuHome: true, ginkoHaori: true });
  });
});

describe("Obaa Miso's Chapter 5 pantry and the Oath Feast", () => {
  const sold = (s: SaveData): string[] => shopIngredients(s, denChapter(s)).map((r) => r.id);
  it('sells the miso dab after M41, not before (and never in a Chapter 4 den)', () => {
    expect(sold(done(...BEFORE))).not.toContain('miso_dab');
    expect(sold(done(...BEFORE, 'M41'))).toContain('miso_dab');
    expect(shopIngredients({ cheese: 50, ingredients: {}, missions: done(...BEFORE.slice(0, -1), 'M41').missions }, 4).map((r) => r.id)).not.toContain('miso_dab');
    const s = done(...BEFORE);
    s.cheese = 20;
    expect(buyRefusal(s, 'miso_dab', 5)).toBe('locked');
    const s41 = done(...BEFORE, 'M41');
    s41.cheese = 20;
    const b = buy(s41, 'miso_dab', 5);
    expect(b?.save.ingredients['miso_dab']).toBe(1);
    expect(b?.save.cheese).toBe(12);
    // Every Chapter 5 pantry good in items.json is sold from M41 on.
    const ch5Goods = (itemsJson.shop_ingredients as Array<{ id: string; chapter: number }>).filter((i) => i.chapter === 5).map((i) => i.id);
    expect(ch5Goods.length).toBeGreaterThan(0);
    for (const g of ch5Goods) expect(sold(done(...BEFORE, 'M41')), g).toContain(g);
  });
  it('the Oath Feast stays locked until M50 (a held back M47 never teaches it); M50 teaches it', () => {
    let s = done(...BEFORE);
    for (const id of CH5.slice(0, 5)) {
      s = applyRun(s, run(id)).save;
      expect(s.dishes, id).not.toContain('oath_feast');
      expect(stoveDishes(s).map((d) => d.id)).not.toContain('oath_feast');
    }
    s = applyRun(s, run('M50')).save;
    expect(s.dishes).toContain('oath_feast');
    expect(stoveDishes(s).map((d) => d.id)).toContain('oath_feast');
  });
});

describe('Chapter 5 cosmetics in the shop and the wardrobe', () => {
  it('the gold aviators are sold after M41 and worn on the eyes', () => {
    const s = done(...BEFORE);
    s.cheese = 999;
    expect(shopCosmetics(s).rows.map((r) => r.id)).not.toContain('aviators_gold');
    const s41 = applyRun(s, run('M41')).save;
    expect(shopCosmetics(s41).rows.find((r) => r.id === 'aviators_gold')).toMatchObject({ state: 'buy', slot: 'eyes' });
    const bought = buy(s41, 'aviators_gold')!.save;
    expect(wardrobeSlots(bought).find((x) => x.slot === 'eyes')?.options.map((o) => o.item)).toContain('aviators_gold');
    expect(equip(bought, 'eyes', 'aviators_gold')?.cosmetics.equipped.eyes).toBe('aviatorsGold');
  });
  it("the silent bell is M49's reward only: never sold, owned once M49 is done, worn on the neck", () => {
    const bell = (itemsJson.cosmetics as Array<{ id: string; reward_only?: boolean; unlock: string; cost: number; slot: string }>).find((c) => c.id === 'silent_bell');
    expect(bell).toMatchObject({ unlock: 'M49', reward_only: true, cost: 0, slot: 'neck' });
    const s = done(...BEFORE, 'M41', 'M43', 'M44', 'M46');
    s.cheese = 999;
    expect(shopCosmetics(s).rows.map((r) => r.id)).not.toContain('silent_bell');
    expect(buyRefusal(s, 'silent_bell')).not.toBeNull();
    const after = applyRun(s, run('M49')).save;
    expect(after.cosmetics.owned).toContain('silent_bell');
    expect(shopCosmetics(after).rows.map((r) => r.id)).not.toContain('silent_bell');
    expect(equip(after, 'neck', 'silent_bell')?.cosmetics.equipped.neck).toBe('silentBell');
    expect(wardrobeSlots(after).find((x) => x.slot === 'neck')?.notReady).toEqual([]);
  });
});
