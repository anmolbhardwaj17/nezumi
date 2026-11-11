import { describe, expect, it } from 'vitest';
import type { CutsceneDef } from './cutscene';
import { buildTimeline, parseCutscene, validateCutscene } from './cutscene';
import { cutsceneGaps } from '../missions/audit/speakerAudit';
import type { DialogueLine } from './dialogue';

/** P7-189: the 15 core missions without a finale cutscene each have `<Mxx>_outro` (8 to 20 s of lines and holds, 2 to 4 shots, data only). */
const CUTS = import.meta.glob<unknown>('../data/cutscenes/*_outro.json', { import: 'default', eager: true });
const DIALOGUE = import.meta.glob<{ dialogues?: Record<string, { lines?: DialogueLine[] }> }>('../data/dialogue/*.json', { import: 'default', eager: true });
const LINES = new Map<string, DialogueLine>();
for (const f of Object.values(DIALOGUE)) for (const d of Object.values(f.dialogues ?? {})) for (const l of d.lines ?? []) if (l.id) LINES.set(l.id, l);

export const OUTRO_MISSIONS = ['M01', 'M02', 'M04', 'M05', 'M11', 'M17', 'M18', 'M22', 'M23', 'M26', 'M27', 'M31', 'M33', 'M35', 'M43'];

describe('P7-189 outro cutscenes', () => {
  it('there is one per listed mission', () => {
    expect(Object.keys(CUTS).map((k) => k.replace(/^.*\/([^/]+)_outro\.json$/, '$1')).sort()).toEqual([...OUTRO_MISSIONS].sort());
  });
  for (const [path, raw] of Object.entries(CUTS)) {
    const id = path.replace(/^.*\/([^/]+)\.json$/, '$1');
    it(`${id} parses, validates, names real lines, keeps its speakers on stage and runs 8 to 20 s`, () => {
      const def = parseCutscene(raw) as CutsceneDef;
      expect(def, id).not.toBeNull();
      expect(def.id).toBe(id);
      expect(validateCutscene(def)).toEqual([]);
      expect(def.shots.length).toBeGreaterThanOrEqual(2);
      expect(def.shots.length).toBeLessThanOrEqual(4);
      for (const s of def.shots) for (const l of s.lines ?? []) expect(LINES.has(l), `${id} ${l}`).toBe(true);
      expect(cutsceneGaps(def, ['haru', 'player'], (l) => LINES.get(l) as never ?? null)).toEqual([]);
      const tl = buildTimeline(def, (s) => (s.lines ?? []).map((l) => LINES.get(l)).filter((l): l is DialogueLine => !!l));
      const total = tl.shots[tl.shots.length - 1]?.end ?? 0;
      if (process.env['OUTRO_LEN']) console.log(`OUTRO ${id} shots ${def.shots.length} ${total.toFixed(1)}s`);
      expect(total).toBeGreaterThanOrEqual(8);
      expect(total).toBeLessThanOrEqual(20);
    });
  }
});
