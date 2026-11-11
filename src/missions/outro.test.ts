import { describe, expect, it } from 'vitest';
import type { CutsceneDef } from '../narrative/cutscene';
import { parseCutscene } from '../narrative/cutscene';
import { outroWithLines } from './outro';
import { getMissionDef } from './defs';

const def = (shots: Array<string[] | null>): CutsceneDef => ({ id: 'X_outro', shots: shots.map((lines, i) => ({ id: `s${i + 1}`, ...(lines ? { lines } : {}) })) }) as CutsceneDef;
const lines = (d: CutsceneDef): Array<string[] | undefined> => d.shots.map((s) => s.lines);

describe('P7-190 outro lines for the run', () => {
  it('keeps the file when the run says the same lines', () => {
    expect(lines(outroWithLines(def([['a', 'b'], ['c'], null]), ['a', 'b', 'c']))).toEqual([['a', 'b'], ['c'], undefined]);
  });
  it('a new line joins the shot of the line before it; a leading one the first talking shot', () => {
    expect(lines(outroWithLines(def([['a', 'b'], ['c'], null]), ['q', 'a', 'x', 'b', 'c', 'h1', 'h2']))).toEqual([['q', 'a', 'x', 'b'], ['c', 'h1', 'h2'], undefined]);
  });
  it('drops a file line the run does not say, and never talks over the silent closing shot', () => {
    expect(lines(outroWithLines(def([['a'], ['b'], []]), ['a', 'z']))).toEqual([['a', 'z'], [], []]);
  });
  it('keeps the order of the run when a file line comes back after a later one', () => {
    expect(lines(outroWithLines(def([['a'], ['b']]), ['b', 'a']))).toEqual([[], ['b', 'a']]);
  });
});

const CUTS = import.meta.glob<unknown>('../data/cutscenes/*_outro.json', { import: 'default', eager: true });
/** The Chapter 1 and 2 outros staged in P7-190 (Chapters 3 to 5 come with P7-180). */
const STAGED = ['M01', 'M02', 'M04', 'M05', 'M11', 'M17', 'M18'];

describe('P7-190 staged outros are each mission\'s last objective', () => {
  for (const id of STAGED) {
    it(`${id} ends on ${id}_outro in the region of its last step`, () => {
      const m = getMissionDef(id);
      const last = m?.objectives.at(-1);
      expect(last).toMatchObject({ type: 'cutscene', cutscene: `${id}_outro` });
      const raw = Object.entries(CUTS).find(([k]) => k.endsWith(`/${id}_outro.json`))?.[1];
      const cut = parseCutscene(raw) as CutsceneDef;
      expect(cut.region).toBe(last?.region);
    });
  }
});
