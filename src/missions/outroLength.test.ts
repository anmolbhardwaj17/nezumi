import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTimeline, parseCutscene, playedLength } from '../narrative/cutscene';
import type { CutsceneDef } from '../narrative/cutscene';
import type { DialogueLine } from '../narrative/dialogue';
import { defsFromFile } from '../narrative/dialogueData';
import { outroWithLines } from './outro';
import { composeFinale as m01 } from './m01/script';
import { composeFinale as m05 } from './m05/script';
import { composeFinale as m11 } from './m11/script';
import { composeFinale as m17 } from './m17/script';
import { composeFinale as m18 } from './m18/script';
import { composeFinale as m22 } from './m22/script';
import { composeFinale as m23 } from './m23/script';
import { composeFinale as m26 } from './m26/script';
import { composeFinale as m27 } from './m27/script';
import { composeFinale as m31 } from './m31/script';
import { composeFinale as m33 } from './m33/script';
import { composeFinale as m35 } from './m35/script';
import { composeFinale as m43 } from './m43/script';

/** P7-210, P7-211: the composed outros of all 15 core missions (every variant of the run's end talk) run 20 s or less, with a margin. */
const CUTS = import.meta.glob<unknown>('../data/cutscenes/*_outro.json', { import: 'default', eager: true });
const FILES = import.meta.glob<unknown>('../data/dialogue/*.json', { import: 'default', eager: true });
const file = (m: string): unknown => FILES[`../data/dialogue/${m}.json`];
const LINES = new Map<string, DialogueLine>();
for (const f of Object.values(FILES)) for (const d of defsFromFile(f)) for (const l of d.lines) if (l.id) LINES.set(l.id, l);

type Compose = (file: unknown, flag: boolean) => { lines: { id?: string }[] };
// M05 and M17 compose one talk; M02 and M04 play the file's own lines (null).
const CASES: [string, string, Compose | null][] = [
  ['M01', 'woken', m01],
  ['M02', 'file lines', null],
  ['M04', 'file lines', null],
  ['M05', 'one talk', m05 as Compose],
  ['M11', 'fast', m11],
  ['M17', 'one talk', m17 as Compose],
  ['M18', 'no falls', m18],
  ['M22', 'no crow hit', m22],
  ['M23', 'no pellet', m23],
  ['M26', 'whole', m26],
  ['M27', 'never red', m27],
  ['M31', 'never seen', m31],
  ['M33', 'no takedown', m33],
  ['M35', 'ghost', m35],
  ['M43', 'clean', m43],
];
const MAX = 20;
const MARGIN = 0.5;
// P7-434: the delivered voice clips' lengths (the manifest's `duration`, written by ingest): a talking shot holds until its
// voice ends, so the length a run measures (outro_framing's cutscene:start to cutscene:end) is `playedLength`, not the plan.
const MANIFEST = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/assets/manifest.json'), 'utf8')) as { audio: Record<string, { duration?: number | null }> };
const voiceSeconds = (id: string): number | null => MANIFEST.audio[id]?.duration ?? null;

describe('P7-210 and P7-211 outro lengths', () => {
  for (const [m, what, compose] of CASES) {
    for (const flag of [false, true]) {
      it(`${m} (${what}: ${flag}) runs ${MAX} s or less`, () => {
        const raw = parseCutscene(CUTS[`../data/cutscenes/${m}_outro.json`]) as CutsceneDef;
        const def = compose ? outroWithLines(raw, compose(file(m), flag).lines.map((l) => l.id ?? '')) : raw;
        const linesOf = (s: { lines?: readonly string[] }): DialogueLine[] => (s.lines ?? []).map((l) => LINES.get(l)).filter((l): l is DialogueLine => !!l);
        const tl = buildTimeline(def, linesOf);
        const played = playedLength(def, linesOf, voiceSeconds);
        if (process.env['OUTRO_LEN']) console.log(`OUTRO ${m} ${flag} plan ${tl.total.toFixed(2)} played ${played.total.toFixed(2)} shots ${played.shots.map((x) => x.toFixed(2)).join(' ')}`);
        expect(tl.total).toBeLessThanOrEqual(MAX - MARGIN + 1e-6);
        expect(played.total).toBeLessThanOrEqual(MAX - MARGIN + 1e-6);
        expect(tl.total).toBeGreaterThanOrEqual(8);
      });
    }
  }
});
