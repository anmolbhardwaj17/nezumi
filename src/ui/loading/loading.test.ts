import { describe, expect, it } from 'vitest';
import { chapterCardKey, chapterInfo, chapterOf, CHAPTERS, isChapterStart } from '../../data/chapters';
import { parsePromptText } from '../glyphs/promptText';
import { BAR_CREEP_MAX, BAR_CREEP_SHARE, BAR_READY_MS, barStep, barTraceNote, barTraceStart, holdMs, LoadEstimator, loadingCoversPlay, MAX_ADDED_MS, readMs, SHOW_AFTER_MS, STORY_MIN_VISIBLE_MS, storyCover } from './policy';
import { TipPicker, TIPS, type Tip } from './tips';

describe('tips', () => {
  it('every tip has an id, a chapter and text; ids are unique; tokens are real actions', () => {
    expect(TIPS.length).toBeGreaterThan(10);
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length);
    for (const t of TIPS) {
      expect(t.text.length, t.id).toBeGreaterThan(5);
      expect(t.text, t.id).not.toMatch(/—/); // no em dashes in player text
      for (const m of [...t.text.matchAll(/\{([a-z_]+)\}/g)].filter((x) => x[1] !== 'hold')) expect(parsePromptText(`{${m[1]}}`).some((p) => 'action' in p), `${t.id} {${m[1]}}`).toBe(true);
    }
    expect(TIPS.some((t) => /\{[a-z_]+\}/.test(t.text))).toBe(true);
  });

  it('never shows the same tip twice in a row and stays in the chapter', () => {
    const p = new TipPicker();
    let last: string | null = null;
    for (let i = 0; i < 200; i++) {
      const t = p.pick(1);
      expect(t).not.toBeNull();
      expect(t?.chapter).toBe(1);
      expect(t?.id).not.toBe(last);
      last = t?.id ?? null;
    }
  });

  it('is seeded: the same seed gives the same order', () => {
    const a = new TipPicker(TIPS, 42);
    const b = new TipPicker(TIPS, 42);
    for (let i = 0; i < 10; i++) expect(a.pick(1)?.id).toBe(b.pick(1)?.id);
  });

  it('falls back to the nearest earlier chapter, and copes with one tip', () => {
    const tips: Tip[] = [
      { id: 'a', chapter: 1, text: 'one tip here' },
      { id: 'b', chapter: 1, text: 'two tip here' },
      { id: 'c', chapter: 3, text: 'three tip' },
    ];
    const p = new TipPicker(tips);
    expect(p.poolFor(2).map((t) => t.id)).toEqual(['a', 'b']);
    expect(p.poolFor(5).map((t) => t.id)).toEqual(['c']);
    expect(p.poolFor(null).map((t) => t.id)).toEqual(['a', 'b']);
    expect(p.pick(3)?.id).toBe('c');
    expect(p.pick(3)?.id).toBe('c'); // only one choice: repeat allowed
    expect(p.byId('b')?.id).toBe('b');
    expect(p.pick(1)?.id).toBe('a');
  });
});

describe('load policy', () => {
  it('P3-042: the screen covers play while it fades in or is up, never during its fade out over the started game', () => {
    expect(loadingCoversPlay('in')).toBe(true);
    expect(loadingCoversPlay('up')).toBe(true);
    expect(loadingCoversPlay('out')).toBe(false);
    expect(loadingCoversPlay('hidden')).toBe(false);
  });

  it('a never loaded region shows the screen; warm loads use the measured time', () => {
    const e = new LoadEstimator();
    expect(e.estimate('den')).toBeNull();
    expect(e.showsUpfront('den')).toBe(true);
    e.record('den', 1631);
    expect(e.estimate('den')).toBeCloseTo(407.75);
    expect(e.showsUpfront('den')).toBe(true);
    e.record('den', 320);
    expect(e.estimate('den')).toBe(320);
    e.record('test_room', 550);
    expect(e.showsUpfront('test_room')).toBe(false); // 137 ms predicted
    e.record('test_room', 70);
    expect(e.showsUpfront('test_room')).toBe(false);
    e.record('test_room', 400);
    expect(e.showsUpfront('test_room')).toBe(true);
    expect(SHOW_AFTER_MS).toBe(250);
  });

  it('holds only after a load over 1 s, and never past the added time budget', () => {
    const tip = 'Squeak to pull a guard over. Knock a can to send him the other way.';
    expect(holdMs({ loadMs: 900, visibleMs: 900, tip, spentMs: 200 })).toBe(0);
    expect(holdMs({ loadMs: 1500, visibleMs: 5000, tip, spentMs: 200 })).toBe(0);
    const h = holdMs({ loadMs: 1100, visibleMs: 1100, tip, spentMs: 240 });
    expect(h).toBeGreaterThan(0);
    expect(h + 240).toBeLessThanOrEqual(MAX_ADDED_MS);
    expect(holdMs({ loadMs: 1100, visibleMs: 1100, tip: null, spentMs: 0 })).toBe(0);
    // P2B-101: a quiet checkpoint reload (the caught flow) never holds for reading, however slow.
    expect(holdMs({ loadMs: 1800, visibleMs: 300, tip, spentMs: 0, quiet: true })).toBe(0);
    expect(readMs('one two three')).toBe(1280);
  });

  it('P4-071: a story change of place holds the screen up its minimum, within the added time budget', () => {
    const tip = 'Squeak to pull a guard over.';
    // A warm 200 ms load after a 180 ms fade in: the screen stays until it has been up the minimum.
    expect(holdMs({ loadMs: 200, visibleMs: 400, tip, spentMs: 0, minVisibleMs: STORY_MIN_VISIBLE_MS })).toBe(STORY_MIN_VISIBLE_MS - 400 > MAX_ADDED_MS ? MAX_ADDED_MS : STORY_MIN_VISIBLE_MS - 400);
    const h = holdMs({ loadMs: 200, visibleMs: 400, tip, spentMs: 220, minVisibleMs: STORY_MIN_VISIBLE_MS });
    expect(h + 220).toBeLessThanOrEqual(MAX_ADDED_MS);
    expect(h).toBeGreaterThan(0);
    // Up long enough already (a slow load): no extra hold from the minimum.
    expect(holdMs({ loadMs: 900, visibleMs: 1500, tip, spentMs: 200, minVisibleMs: STORY_MIN_VISIBLE_MS })).toBe(0);
    // Never for a quiet reload.
    expect(holdMs({ loadMs: 200, visibleMs: 300, tip, spentMs: 0, quiet: true, minVisibleMs: STORY_MIN_VISIBLE_MS })).toBe(0);
  });
});

describe('chapters', () => {
  it('reads the five chapters with Japanese titles from the word list', () => {
    expect(CHAPTERS.length).toBe(5);
    expect(chapterInfo(1)).toMatchObject({ n: 1, en: 'Gutter Born', ja: '溝生まれ', first: 'M01', last: 'M10', keyart: 'keyart_chapter1' });
    for (const c of CHAPTERS) expect(c.ja, `chapter ${c.n}`).not.toBeNull();
  });

  it('maps missions to chapters and finds chapter starts', () => {
    expect(chapterOf('M01')?.n).toBe(1);
    expect(chapterOf('M10')?.n).toBe(1);
    expect(chapterOf('M11')?.n).toBe(2);
    expect(chapterOf('M50')?.n).toBe(5);
    expect(chapterOf('TEST')).toBeNull();
    expect(chapterOf(null)).toBeNull();
    expect(isChapterStart('M01')).toBe(true);
    expect(isChapterStart('M02')).toBe(false);
    // Core 30 (P2-160): Chapter 3 starts on its first core mission, M22 (M21 is a held back side job).
    expect(isChapterStart('M21')).toBe(false);
    expect(isChapterStart('M22')).toBe(true);
    expect(isChapterStart('LAB')).toBe(false);
    expect(chapterCardKey(2, 'start')).toBe('ch2_start');
  });
});

describe('P7-175: storyCover', () => {
  it('a story change shows the screen unless the destination is the loaded region; force always shows it', () => {
    expect(storyCover({ region: 'den', resident: 'shotengai', story: true, predictedSlow: false })).toBe('screen');
    expect(storyCover({ region: 'den', resident: 'den', story: true, predictedSlow: true })).toBe('dip');
    expect(storyCover({ region: 'den', resident: null, story: true, predictedSlow: false })).toBe('screen');
    expect(storyCover({ region: 'den', resident: 'den', story: true, force: true, predictedSlow: false })).toBe('screen');
    expect(storyCover({ region: 'den', resident: 'den', predictedSlow: false })).toBe('none');
    expect(storyCover({ region: 'den', resident: 'den', predictedSlow: true })).toBe('screen');
  });
});

describe('P7-194 the loading bar keeps moving', () => {
  it('catches up to a report, then creeps on toward a cap and never past it, never back', () => {
    let d = 0;
    for (let i = 0; i < 30; i++) d = barStep(d, 0.3, 16);
    expect(d).toBeGreaterThanOrEqual(0.3);
    const cap = Math.min(BAR_CREEP_MAX, 0.3 + 0.7 * BAR_CREEP_SHARE);
    let prev = d;
    // Every frame of a long stage with no report still moves the bar (a little less each frame), and it stays under the cap.
    for (let i = 0; i < 300; i++) {
      d = barStep(d, 0.3, 16);
      expect(d).toBeGreaterThan(prev);
      expect(d).toBeLessThan(cap);
      prev = d;
    }
    // A lower report never moves it back.
    expect(barStep(d, 0.1, 16)).toBeGreaterThanOrEqual(d);
  });

  it('a ready report fills it in about a quarter of a second', () => {
    let d = 0.6;
    let t = 0;
    while (d < 1 && t < 2000) {
      d = barStep(d, 1, 16);
      t += 16;
    }
    expect(d).toBe(1);
    expect(t).toBeLessThanOrEqual(BAR_READY_MS * 7);
  });

  it('the trace keeps the longest gap and the gaps over 300 ms until the first full frame', () => {
    const tr = barTraceStart(1000);
    barTraceNote(tr, 1016, false);
    barTraceNote(tr, 1416, false);
    barTraceNote(tr, 1432, true);
    barTraceNote(tr, 3000, true); // after full: not counted
    expect(tr.updates).toBe(3);
    expect(Math.round(tr.maxGapMs)).toBe(400);
    expect(tr.over300).toEqual([400]);
    expect(tr.fullAt).toBe(1432);
  });
});

describe('P7-194 the title version string', () => {
  it('reads v<version> (<build date>)', async () => {
    const { titleVersionText } = await import('../title');
    expect(titleVersionText('0.0.1', '2026-11-24T15:41:57')).toBe('v0.0.1 (2026-11-24)');
    expect(titleVersionText('0.0.1')).toBe('v0.0.1');
    expect(titleVersionText('art bench')).toBe('art bench');
  });
});
