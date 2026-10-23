import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m26Dialogue from '../../data/dialogue/M26.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { SENTO_ANCHORS, SENTO_HIDE_SPOTS } from '../../world/regions/sento/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { BEAT_OF, CODE_KEY, EV, M26, ORDER, PAGE_ITEM, PAGE_WHOLE } from '../m26/data';
import { FINALE_ID } from '../m26/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M26_MISSION } from './M26';
import { missionDesign } from './index';

interface RawM26 {
  id: string;
  title: string;
  start: string;
  end: string;
  beats: string[];
  optional: string;
  regions: string[];
  enemies: string[];
  play_as: string;
  reward: { cheese: number };
  moved_in: { from: string[]; introduces: string[] };
}

const A = SENTO_ANCHORS as Record<string, { pos: [number, number, number] }>;

describe('M26 def (P4-030)', () => {
  const m = M26_MISSION;
  const design = (missionsJson.missions as unknown as RawM26[]).find((x) => x.id === 'M26');

  it("is a valid objective graph in the beats' order; every beat of missions.json is carried", () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 4, 4, 4]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4]));
    expect(m.objectives.find((o) => o.id === M26.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true, region: 'sento' });
    // The moved in beats (M15's wake meter, M21's slippery floor) are the sleepers and the wet tiles.
    expect(design?.moved_in.from).toEqual(['M15', 'M21']);
    expect(design?.moved_in.introduces).toEqual(['wake_meter', 'slippery_floor']);
    expect(Object.values(EV)).toEqual(expect.arrayContaining(['bather_sleeping', 'bather_stirring', 'wet_tiles', 'steam_cover']));
  });

  it('matches missions.json: title, night clear present, play as Haru, start entrance_shoes, end drain_channel, the sento, reward 45', () => {
    const d = missionDesign('M26');
    expect(m.title).toBe('Steam');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(m.playAs).toBe(design?.play_as);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const last = m.objectives.find((o) => o.id === M26.drain);
    expect(last?.type === 'reach' ? `${last.region}.${last.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(45);
    expect(m.reward).toBe(d?.reward);
    expect(design?.enemies).toEqual(['attendant', 'bather', 'bather', 'mori']);
  });

  it('every anchor exists; the checkpoints face real places; every scripted objective declares its spot', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(A[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(A[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const c of m.checkpoints) {
      expect(A[c.anchor], c.id).toBeDefined();
      if (c.face) expect(A[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) {
      expect(m.objectives.some((o) => o.id === s.objective)).toBe(true);
      if (s.at) expect(A[s.at], s.at).toBeDefined();
    }
    for (const o of m.objectives.filter((x) => x.type === 'scripted')) expect(m.spots?.some((s) => s.objective === o.id), o.id).toBe(true);
    // P4-030: the bench's hide spot lies beside the dozing bather, not under his body.
    const bench = SENTO_HIDE_SPOTS.find((h) => h.id === 'hide_bench');
    expect(bench && Math.abs(bench.pos[0] - 5.8)).toBeGreaterThan(0.36);
  });

  it('one to three checkpoints, three hidden cheese, the page whole optional, the page held to the drain, no links', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_lockers', 'cp_page']);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Take the page without tearing it.');
    expect(m.optional).toMatchObject({ id: PAGE_WHOLE.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [PAGE_WHOLE.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: PAGE_WHOLE.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([PAGE_WHOLE.id]);
    expect(m.holdCarry).toEqual([PAGE_ITEM]);
    expect(m.travelGate?.({ to: 'storm_drains', via: 'drain_channel', pos: [0, 0, 0] }, { done: [], active: [] })).toBe(false);
  });

  it('the reward: a first completion pays 45; the code is a save secret by name', () => {
    const r = applyRun(defaultSave(), { missionId: 'M26', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [PAGE_WHOLE.id], reward: m.reward, pickupValue: 0 });
    expect(r.save.cheese).toBeGreaterThanOrEqual(45);
    expect(r.save.missions['M26']?.completed).toBe(true);
    expect(CODE_KEY).toBe('evidence_room');
    expect(defaultSave().codes).toEqual({});
  });

  it('has a solution on route A (the towel, the locker tops, the wall pipe) and the drain slide, with input only and a shot per beat', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M26']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.filter((s) => s.kind === 'climb').length).toBeGreaterThanOrEqual(1);
    expect(steps.some((s) => s.kind === 'hold' && s.action === 'gnaw')).toBe(true);
    expect(steps.some((s) => s.kind === 'interact')).toBe(true);
    expect(steps.some((s) => s.kind === 'hideUntil')).toBe(true);
    for (const b of [1, 2, 3, 4]) expect(steps.some((s) => s.kind === 'shot' && s.name.startsWith(`m26_beat${b}_`)), `beat ${b}`).toBe(true);
  });
});

describe('M26 dialogue file', () => {
  const defs = new Map(defsFromFile(m26Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m26Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the runtime (`detected`). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'detected']);

  it('every event trigger in the file is one the script or the runtime really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(14);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:2', 'beat:3', 'beat:4', 'end', 'idle:20', 'idle:25', 'idle:30', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m26Dialogue as { barks: Array<{ id: string }> }).barks.some((b) => b.id === id), id).toBe(true);
    for (const e of events.filter((x) => !['detected', 'retry', 'optional_goal', 'optional_done'].includes(x))) expect(Object.keys((m26Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('no player facing text has an em dash', () => {
    for (const o of M26_MISSION.objectives) expect(`${o.text} ${o.hint ?? ''}`).not.toMatch(/—/);
    expect(JSON.stringify(m26Dialogue.dialogues)).not.toMatch(/—/);
  });
});
