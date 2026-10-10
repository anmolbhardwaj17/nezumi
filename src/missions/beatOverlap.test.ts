import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { EventBus, type GameEvents, type Vec3Tuple } from '../core/events';
import type { AudioBus } from '../audio/audioBus';
import { DialogueSystem } from '../narrative/dialogueSystem';
import { hasAnswer, LINE_GAP_SEC } from '../narrative/dialogue';
import { defsFromFile, loadDialogue } from '../narrative/dialogueData';
import m01Dialogue from '../data/dialogue/M01.json';
import m02Dialogue from '../data/dialogue/M02.json';
import type { MissionScript, MissionScriptHost } from './runtime/def';
import { scriptHostDefaults } from './runtime/testHost';
import { BeatPace, PACE_MAX_SEC, type PaceRow } from './runtime/pace';
import { createM01Script, M01, M01_INSTRUCTIONS } from './m01/script';
import { createM02Script, M02_INSTRUCTIONS } from './m02/script';
import { M02 } from './m02/data';
import { KITCHEN_ANCHORS } from '../world/regions/ramen_kitchen/layout';

/**
 * P2-138 forced beat overlap, every beat change of M01 and M02: the real director, the real DialogueQueue and DialogueSystem
 * and the runtime's BeatPace. The objective changes while a line of the beat before is on screen, at several points of that
 * line, with the rat standing still, closing in steadily, or dashing to the next goal (the bug: Ginko's ladder answer
 * M01_070 was up when the rat reached the shrine, and by its end the rat ran for the drawer, so "Squeeze through the
 * drawer" was skipped as "about to be done"). The next beat's first instruction must show: within 3 s, or, when more than
 * that of the sentence on screen (with its answer) was still to come, as the very next line after it.
 */
type Motion = 'still' | 'steady' | 'dash';
const DT = 1 / 60;

interface Shown {
  t: number;
  id: string | null;
  seconds: number;
  objective: string;
  dialogue: string | null;
}

interface Mission {
  id: 'M01' | 'M02';
  order: readonly string[];
  instructions: Readonly<Record<string, readonly string[]>>;
  make: (host: MissionScriptHost) => MissionScript;
  region: string;
  file: unknown;
}

const MISSIONS: Mission[] = [
  { id: 'M01', order: [M01.move, M01.climb, M01.squeeze, M01.pipe, M01.pups], instructions: M01_INSTRUCTIONS, make: createM01Script, region: 'den', file: m01Dialogue },
  { id: 'M02', order: [M02.pipe, M02.shadow, M02.scraps, M02.lid, M02.hide, M02.last, M02.drop], instructions: M02_INSTRUCTIONS, make: createM02Script, region: 'ramen_kitchen', file: m02Dialogue },
];

/** One run: the mission walks to `prev` (entered fresh when it is the first beat), then to `next` at `switchAt` (mission clock). */
async function run(m: Mission, prev: string, next: string, switchAt: number, motion: Motion, after = 8) {
  const bus = new EventBus<GameEvents>();
  const audio = { voice: () => ({ real: false, duration: Promise.resolve(null), stop() {} }) } as unknown as AudioBus;
  const sys = new DialogueSystem(bus, audio, { show() {}, hide() {}, fadeOut() {} });
  const pace = new BeatPace(m.instructions);
  const i = m.order.indexOf(prev);
  const before = i > 0 ? (m.order[i - 1] as string) : null;
  const st = { current: before ?? prev, elapsed: 0, gap: null as number | null };
  const shown: Shown[] = [];
  bus.on('dialogue:line', (e) => {
    shown.push({ t: st.elapsed, id: e.line ?? null, seconds: e.seconds ?? 0, objective: st.current, dialogue: e.dialogue ?? null });
    pace.line(e.line ?? null, st.elapsed, e.seconds ?? 0, st.current, e.answers === true);
  });
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: sys,
    fresh: before === null,
    feet: () => [0, 0, 0] as Vec3Tuple,
    anchor: (n) => (m.id === 'M02' ? (KITCHEN_ANCHORS[n]?.pos ?? null) : null),
    placePlayer: () => true,
    checkpointAnchor: () => 'a_chest_east',
    current: () => st.current,
    goalGap: () => st.gap,
    elapsed: () => st.elapsed,
    region: () => m.region,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
  };
  const go = (id: string, opening = false): void => {
    st.current = id;
    pace.objectiveStart(id, st.elapsed, opening);
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  pace.objectiveStart(st.current, 0, before === null);
  const script = m.make(host);
  let staleKey = '';
  /** One fixed step in the runtime's order: the dialogue ticks, the clock, the director; then a stale instruction ends (P2-116). */
  const step = async (): Promise<void> => {
    sys.tick(DT);
    st.elapsed += DT;
    script.step(DT);
    await Promise.resolve();
    await Promise.resolve();
    const lineId = sys.active ? sys.currentLineId : null;
    const rule = lineId ? m.instructions[lineId] : undefined;
    if (lineId && rule && !rule.includes(st.current)) {
      const key = `${shown.length}`;
      if (key !== staleKey) {
        staleKey = key;
        sys.endLine();
      }
    }
  };
  await step();
  if (before !== null) go(prev);
  while (st.elapsed < switchAt) await step();
  const at = st.elapsed;
  go(next);
  // After the beat change the rat moves on: standing still (no prediction), closing in at a walk from 3 m, or dashing from
  // 1.6 m to just short of the goal (0.1 m: in play it would complete the objective, which ends the pace row unjudged).
  const motionGap = (t: number): number | null => (motion === 'still' ? null : motion === 'steady' ? Math.max(0.1, 3 - 0.3 * t) : Math.max(0.1, 1.6 - 0.6 * t));
  while (st.elapsed < at + after) {
    st.gap = motionGap(st.elapsed - at);
    await step();
  }
  script.dispose();
  return { shown, at, rows: pace.rows, violations: pace.violations };
}

/** Read seconds of the line on screen (plus its answer when it is a question) still to go at `t`. */
function leftAt(m: Mission, line: Shown, t: number): number {
  let left = line.t + line.seconds - t;
  const def = defsFromFile(m.file).find((d) => d.id === line.dialogue);
  const idx = def?.lines.findIndex((l) => l.id === line.id) ?? -1;
  if (def && idx >= 0 && hasAnswer(def.lines, idx)) {
    const a = def.lines[idx + 1];
    left += LINE_GAP_SEC + (a?.duration ?? 0.8 + (a?.text.trim().length ?? 0) / 14);
  }
  return left;
}

const FRACTIONS = [0, 0.3, 0.6, 0.95];
const MOTIONS: Motion[] = ['still', 'steady', 'dash'];

describe('P2-138 forced beat overlap (every M01 and M02 beat change)', () => {
  it('the next beat instruction always shows: within 3 s, or as the very next line after the sentence on screen', { timeout: 120_000 }, async () => {
    for (const m of MISSIONS) for (const d of defsFromFile(m.file)) await loadDialogue(d.id);
    const table: string[] = ['beat change | lines overlapped (trials) | worst delay with <= 2.5 s of the line left | worst delay overall | always the next line'];
    const problems: string[] = [];
    for (const m of MISSIONS) {
      for (let k = 0; k + 1 < m.order.length; k++) {
        const prev = m.order[k] as string;
        const next = m.order[k + 1] as string;
        // Which lines show during `prev` when the rat takes its time (a dry run that never leaves it).
        const dry = await run(m, prev, next, 40, 'still', 0.1);
        const during = dry.shown.filter((s) => s.objective === prev && s.t < 40);
        let worstShort = 0;
        let worstAll = 0;
        let trials = 0;
        let judged = false;
        for (const line of during) {
          for (const f of FRACTIONS) {
            const t = line.t + Math.max(DT, f * line.seconds);
            for (const motion of MOTIONS) {
              // Long enough for the whole sentence on screen (a question with its answer) and the instruction after it.
              const r = await run(m, prev, next, t, motion, Math.max(8, leftAt(m, line, t) + 4));
              trials++;
              const row = r.rows.find((p: PaceRow) => p.objective === next);
              if (!row) continue; // the next objective has no instruction (M02's shadow and lid beats)
              judged = true;
              const left = leftAt(m, line, r.at);
              const tag = `${m.id} ${prev} > ${next} at ${f} of ${line.id} (${left.toFixed(2)} s left), ${motion}`;
              if (row.line === null || row.delay === null) {
                problems.push(`${tag}: the instruction never showed`);
                continue;
              }
              const nextLine = row.behind !== null && row.between === 0;
              if (left <= 2.5) worstShort = Math.max(worstShort, row.delay);
              worstAll = Math.max(worstAll, row.delay);
              if (row.delay > PACE_MAX_SEC && !(nextLine && row.delay <= left + 0.1)) problems.push(`${tag}: ${row.line} after ${row.delay.toFixed(2)} s (${row.between} lines between)`);
              if (left <= 2.5 && row.delay > PACE_MAX_SEC) problems.push(`${tag}: ${row.line} after ${row.delay.toFixed(2)} s with only ${left.toFixed(2)} s of the line left`);
              if (r.violations.length) problems.push(`${tag}: pace violations ${r.violations.join(' | ')}`);
            }
          }
        }
        table.push(`${m.id} ${prev} > ${next} | ${during.map((s) => s.id).join(' ')} (${trials}) | ${judged ? `${worstShort.toFixed(2)} s` : 'no instruction for the next beat'} | ${judged ? `${worstAll.toFixed(2)} s` : '-'} | ${judged ? 'yes' : '-'}`);
      }
    }
    if (process.env['BEAT_OVERLAP_TABLE']) writeFileSync(process.env['BEAT_OVERLAP_TABLE'], `${table.join('\n')}\n${problems.join('\n')}\n`);
    expect(problems).toEqual([]);
  });
});
