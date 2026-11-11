import { describe, expect, it } from 'vitest';
import { buildTimeline, parseCutscene } from '../narrative/cutscene';
import type { CutsceneDef } from '../narrative/cutscene';
import type { DialogueLine } from '../narrative/dialogue';
import { defsFromFile } from '../narrative/dialogueData';
import { outroWithLines } from './outro';
import { composeFinale as m18 } from './m18/script';
import { composeFinale as m22 } from './m22/script';
import { composeFinale as m33 } from './m33/script';
import { composeFinale as m43 } from './m43/script';

/** P7-210: the composed outros of M18, M22, M33 and M43 (every variant of the run's end talk) run 20 s or less, with a margin. */
const CUTS = import.meta.glob<unknown>('../data/cutscenes/*_outro.json', { import: 'default', eager: true });
const FILES = import.meta.glob<unknown>('../data/dialogue/*.json', { import: 'default', eager: true });
const file = (m: string): unknown => FILES[`../data/dialogue/${m}.json`];
const LINES = new Map<string, DialogueLine>();
for (const f of Object.values(FILES)) for (const d of defsFromFile(f)) for (const l of d.lines) if (l.id) LINES.set(l.id, l);

const CASES: [string, string, (b: boolean) => { lines: DialogueLine[] }][] = [
  ['M18', 'no falls', (b) => m18(file('M18'), b)],
  ['M22', 'no crow hit', (b) => m22(file('M22'), b)],
  ['M33', 'no takedown', (b) => m33(file('M33'), b)],
  ['M43', 'clean', (b) => m43(file('M43'), b)],
];
const MAX = 20;
const MARGIN = 0.5;

describe('P7-210 outro lengths', () => {
  for (const [m, what, compose] of CASES) {
    for (const flag of [false, true]) {
      it(`${m} (${what}: ${flag}) runs ${MAX} s or less`, () => {
        const def = outroWithLines(parseCutscene(CUTS[`../data/cutscenes/${m}_outro.json`]) as CutsceneDef, compose(flag).lines.map((l) => l.id ?? ''));
        const tl = buildTimeline(def, (s) => (s.lines ?? []).map((l) => LINES.get(l)).filter((l): l is DialogueLine => !!l));
        expect(tl.total).toBeLessThanOrEqual(MAX - MARGIN + 1e-6);
        expect(tl.total).toBeGreaterThanOrEqual(8);
      });
    }
  }
});
