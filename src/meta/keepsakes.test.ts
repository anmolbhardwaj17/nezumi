import { describe, expect, it } from 'vitest';
import { keepsakeSlot, KEEPSAKE_SHELF } from '../world/regions/den/layout';
import { KEEPSAKE_REACH, KEEPSAKES, keepsakeAt, keepsakeRecord, shelfKeepsakes } from './keepsakes';
import { STORY_ORDER } from './progress';
import { applyMissionRewards } from './progress';
import { defaultSave, emptyMissionRecord, type Grade, type SaveData } from './save';
import { rankLine, rankName, rankStepAt, rankSteps, rankTitle } from './rewards';
import itemsJson from '../../harness/data/items.json';
import { rankOf } from '../hub/denHubLogic';

const saveWith = (ids: readonly string[], grades: Record<string, Grade> = {}): SaveData => {
  const s = defaultSave();
  for (const id of ids) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: grades[id] ?? null };
  return s;
};
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH3_END = STORY_ORDER.slice(0, STORY_ORDER.indexOf('M30') + 1);

describe('which keepsakes show from a save (P6-005)', () => {
  it('every core mission has exactly one keepsake, in story order, and the slots fill the shelf', () => {
    expect(KEEPSAKES.map((k) => k.mission)).toEqual([...STORY_ORDER]);
    expect(new Set(KEEPSAKES.map((k) => k.id)).size).toBe(KEEPSAKES.length);
    expect(KEEPSAKE_SHELF.slots).toBe(KEEPSAKES.length);
  });
  it('the audit names are on the shelf', () => {
    const name = (m: string): string => KEEPSAKES.find((k) => k.mission === m)?.name ?? '';
    expect(name('M23')).toMatch(/empty capsule/i);
    expect(name('M22')).toMatch(/crow's shiny/i);
    expect(name('M26')).toMatch(/Mori's page/);
    expect(name('M28')).toMatch(/bell string/);
    expect(name('M40')).toMatch(/Gonzo's foil/);
  });
  it('an empty save shows none; Chapter 1, Chapter 3 and all done show their finished missions', () => {
    expect(shelfKeepsakes(defaultSave())).toEqual([]);
    expect(shelfKeepsakes(saveWith(CH1)).map((k) => k.mission)).toEqual(CH1);
    expect(shelfKeepsakes(saveWith(CH3_END))).toHaveLength(19);
    expect(shelfKeepsakes(saveWith(STORY_ORDER))).toHaveLength(30);
  });
  it('a played but unfinished mission and a held back side job show nothing', () => {
    const s = saveWith(['M01', 'M03']);
    s.missions['M02'] = { ...emptyMissionRecord(), plays: 3 };
    expect(shelfKeepsakes(s).map((k) => k.mission)).toEqual(['M01']);
  });
  it('a keepsake keeps its slot whatever else is done', () => {
    expect(shelfKeepsakes(saveWith(['M23']))[0]?.slot).toBe(13);
    expect(shelfKeepsakes(saveWith(CH3_END)).find((k) => k.mission === 'M23')?.slot).toBe(13);
  });
  it('carries the best grade and the mission title', () => {
    const k = shelfKeepsakes(saveWith(['M23'], { M23: 'A' }))[0];
    expect(k).toMatchObject({ id: 'empty_capsule', title: 'The Offering Table', grade: 'A' });
    expect(keepsakeRecord(k!)).toEqual({ title: 'The Offering Table', grade: 'A' });
    expect(keepsakeRecord({ title: 'x', grade: null }).grade).toBe('-');
  });
});

describe('the keepsake Haru stands at', () => {
  const shown = shelfKeepsakes(saveWith(CH1));
  const at = (s: number): number => keepsakeSlot(s).z;
  it('is the nearest along the shelf, one slot for each place', () => {
    for (const k of shown) expect(keepsakeAt(shown, at(k.slot), at, null)?.id).toBe(k.id);
  });
  it('nothing over an empty stretch', () => {
    expect(keepsakeAt(shown, at(20), at, null)).toBeNull();
    expect(keepsakeAt([], at(0), at, null)).toBeNull();
  });
  it('holds between two neighbours, so a rat between them does not flicker', () => {
    const mid = (at(2) + at(3)) / 2;
    expect(keepsakeAt(shown, mid + 0.003, at, 3)?.slot).toBe(3);
    expect(keepsakeAt(shown, mid + 0.003, at, null)?.slot).toBe(2);
    expect(KEEPSAKE_REACH.hold).toBeLessThan(Math.abs(at(1) - at(0)));
  });
});

describe('rank steps (P6-005)', () => {
  it('Courier and Made Rat have a step at each chapter halfway; the rest none', () => {
    expect(rankSteps('courier').map((s) => [s.from, s.name])).toEqual([['M17', 'Courier II'], ['M26', 'Courier III']]);
    expect(rankSteps('made_rat').map((s) => [s.from, s.name])).toEqual([['M35', 'Made Rat II'], ['M43', 'Made Rat III']]);
    for (const r of ['pup', 'runner', 'wakagashira']) expect(rankSteps(r)).toEqual([]);
  });
  it('every step comes from a core mission of its rank, and has a voiced plain line from Tetsu', () => {
    const ranks = itemsJson.ranks as Array<{ id: string; from: string; steps?: Array<{ from: string }> }>;
    for (const [i, r] of ranks.entries()) {
      const next = ranks[i + 1];
      for (const s of rankSteps(r.id)) {
        expect(STORY_ORDER.indexOf(s.from)).toBeGreaterThan(STORY_ORDER.indexOf(r.from));
        expect(STORY_ORDER.indexOf(s.from)).toBeLessThan(next ? STORY_ORDER.indexOf(next.from) : Infinity);
        expect(s.voice).toBe(`vo_rank_${s.id}`);
        expect(s.line).not.toMatch(/—/);
        expect(rankLine(s.id)).toBe(s.line);
        expect(rankName(s.id)).toBe(s.name);
      }
    }
  });
  it('the title climbs with the missions done', () => {
    const title = (ids: readonly string[]): string => rankOf(saveWith(ids)).title;
    expect(title(['M04'])).toBe('Runner');
    expect(title(CH1)).toBe('Courier I');
    expect(title([...CH1, 'M11', 'M16', 'M17'])).toBe('Courier II');
    expect(title([...CH1, 'M26'])).toBe('Courier III');
    expect(title(CH3_END)).toBe('Made Rat I');
    expect(title([...CH3_END, 'M35'])).toBe('Made Rat II');
    expect(title([...CH3_END, 'M35', 'M43'])).toBe('Made Rat III');
    expect(title(STORY_ORDER)).toBe('Wakagashira');
    expect(rankTitle('pup', () => true)).toBe('Pup');
  });
  it('a first completion raises the step for the results card; a replay does not; the rank id stays', () => {
    const s = saveWith(CH1);
    s.rank = 'courier';
    expect(applyMissionRewards(s, 'M17').rankUp).toBe('courier_2');
    expect(s.rank).toBe('courier');
    expect(applyMissionRewards(s, 'M17').rankUp).toBeNull();
    expect(rankName('courier')).toBe('Courier I');
    expect(rankName('made_rat')).toBe('Made Rat I');
  });
  it('a step needs its rank: a lower rank gets no card from it', () => {
    expect(rankStepAt('runner', 'M17')).toBeNull();
    const s = saveWith(['M01']);
    s.rank = 'runner';
    expect(applyMissionRewards(s, 'M17').rankUp).toBeNull();
  });
});
