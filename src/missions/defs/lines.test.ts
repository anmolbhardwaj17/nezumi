import { describe, expect, it } from 'vitest';
import m01Dialogue from '../../data/dialogue/M01.json';
import m02Dialogue from '../../data/dialogue/M02.json';
import m04Dialogue from '../../data/dialogue/M04.json';
import m05Dialogue from '../../data/dialogue/M05.json';
import m07Dialogue from '../../data/dialogue/M07.json';
import m09Dialogue from '../../data/dialogue/M09.json';
import m10Dialogue from '../../data/dialogue/M10.json';
import m11Dialogue from '../../data/dialogue/M11.json';
import m17Dialogue from '../../data/dialogue/M17.json';
import m20Dialogue from '../../data/dialogue/M20.json';
import m22Dialogue from '../../data/dialogue/M22.json';
import type { MissionDef } from '../runtime/def';
import { M01_MISSION } from './M01';
import { M02_MISSION } from './M02';
import { M04_MISSION } from './M04';
import { M05_MISSION } from './M05';
import { M07_MISSION } from './M07';
import { M09_MISSION } from './M09';
import { M10_MISSION } from './M10';
import { M11_MISSION } from './M11';
import { M17_MISSION } from './M17';
import { M20_MISSION } from './M20';
import { M22_MISSION } from './M22';
import { FINALE_ID as M05_FINALE } from '../m05/script';
import { FINALE_ID as M07_FINALE } from '../m07/script';
import { FINALE_ID as M09_FINALE, M09_COMPOSED } from '../m09/script';
import { M04_COMPOSED } from '../m04/script';
import { COMPOSED as M10_COMPOSED, FINALE_ID as M10_FINALE } from '../m10/script';
import { FINALE_ID as M11_FINALE } from '../m11/script';
import { FIGHT_HINT_ID as M17_HINT, FIGHT_OPEN_ID as M17_OPEN, FINALE_ID as M17_FINALE } from '../m17/script';
import { FINALE_ID as M22_FINALE } from '../m22/script';

/**
 * P2-116: a line that tells the player what to do plays only while the objective that asks for the same thing is active.
 * Every M01, M02, M04 and M05 line with an action word must be allowed (`MissionDef.lines`) only during objectives whose text names
 * the same action, so the objective panel and the subtitle never disagree (m01_beat5_pups: "sneak past the pups" on the
 * panel while Ginko said "Sprint across before the drip floods it").
 */
const ACTIONS: Record<string, RegExp> = {
  sprint: /\bsprint/i,
  sneak: /\bsneak/i,
  climb: /\bclimb/i,
  hide: /\b(hide|hiding|hid)\b/i,
  squeeze: /\bsqueez/i,
  jump: /\bjump/i,
};

const actionsIn = (text: string): string[] => Object.keys(ACTIONS).filter((a) => (ACTIONS[a] as RegExp).test(text));

interface RawFile {
  dialogues: Record<string, { lines: Array<{ id: string; text: string }> }>;
  barks?: Array<{ id: string; text: string }>;
}

const CASES: Array<[MissionDef, RawFile, string[]]> = [
  [M01_MISSION, m01Dialogue as RawFile, ['M01_end_final']],
  [M02_MISSION, m02Dialogue as RawFile, []],
  [M04_MISSION, m04Dialogue as RawFile, [M04_COMPOSED.go, M04_COMPOSED.arcade]],
  [M05_MISSION, m05Dialogue as RawFile, [M05_FINALE]],
  [M07_MISSION, m07Dialogue as RawFile, [M07_FINALE]],
  [M09_MISSION, m09Dialogue as RawFile, [M09_FINALE, M09_COMPOSED.hide, M09_COMPOSED.looks]],
  [M10_MISSION, m10Dialogue as RawFile, [M10_FINALE, M10_COMPOSED.go]],
  [M11_MISSION, m11Dialogue as RawFile, [M11_FINALE]],
  [M17_MISSION, m17Dialogue as RawFile, [M17_FINALE, M17_OPEN, M17_HINT]],
  [M20_MISSION, m20Dialogue as RawFile, []],
  [M22_MISSION, m22Dialogue as RawFile, [M22_FINALE]],
];

describe.each(CASES)('%s lines and objectives', (def, file, composed) => {
  const table = def.lines ?? {};
  const objectiveText = new Map(def.objectives.map((o) => [o.id, o.text]));
  const lines = [
    ...Object.entries(file.dialogues).flatMap(([dlg, d]) => d.lines.map((l) => ({ dlg, id: l.id, text: l.text }))),
    ...(file.barks ?? []).map((b) => ({ dlg: b.id, id: b.id, text: b.text })),
  ];

  it(`${def.id} lists every dialogue of its file, and only real objectives`, () => {
    expect(Object.keys(file.dialogues).filter((id) => !table[id])).toEqual([]);
    for (const id of Object.keys(table)) expect(id in file.dialogues || composed.includes(id) || (file.barks ?? []).some((b) => b.id === id)).toBe(true);
    for (const [id, objs] of Object.entries(table)) {
      expect(objs.length, id).toBeGreaterThan(0);
      for (const o of objs) expect(objectiveText.has(o), `${id}: ${o}`).toBe(true);
    }
  });

  it(`${def.id}: every line with an action word is an instruction that plays only while an objective naming the action is active`, () => {
    const instr = def.instructions ?? {};
    const bad: string[] = [];
    let checked = 0;
    for (const l of lines) {
      const acts = actionsIn(l.text);
      if (acts.length === 0) continue;
      checked++;
      // A story line must be tagged by its line id (it is skipped at its boundary when stale); a one line bark may use its id.
      const objs = instr[l.id] ?? (l.dlg === l.id ? table[l.dlg] : undefined);
      if (!objs) {
        bad.push(`${l.id} "${l.text}" is not an instruction line`);
        continue;
      }
      for (const o of objs) {
        const t = objectiveText.get(o) ?? '';
        for (const a of acts) if (!(ACTIONS[a] as RegExp).test(t)) bad.push(`${l.id} "${l.text}" says ${a}, but may play during ${o} "${t}"`);
      }
    }
    expect(bad).toEqual([]);
    // M07's and M20's lines name no move (M07's gnawing and escort, M20's fight and chase, are told in the objective text).
    if (def.id !== 'M07' && def.id !== 'M20') expect(checked).toBeGreaterThan(0);
  });

  it(`${def.id}: instruction ids are real lines and name real objectives`, () => {
    const ids = new Set(lines.map((l) => l.id));
    for (const [id, objs] of Object.entries(def.instructions ?? {})) {
      expect(ids.has(id), id).toBe(true);
      expect(objs.length, id).toBeGreaterThan(0);
      for (const o of objs) expect(objectiveText.has(o), `${id}: ${o}`).toBe(true);
    }
  });
});

describe('action words', () => {
  it('finds the words the audit named', () => {
    expect(actionsIn('Wet pipe ahead. Sprint across before the drip floods it.')).toEqual(['sprint']);
    expect(actionsIn('Sneak past the sleeping pups to Ginko at the hatch (hold sneak)')).toEqual(['sneak']);
    expect(actionsIn('Hide under the fridge until the cook gives up')).toEqual(['hide']);
    expect(actionsIn('Squeeze through the drawer. Jump, then climb.')).toEqual(['climb', 'squeeze', 'jump']);
    expect(actionsIn('Breathe in.')).toEqual([]);
  });
});
