import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m11Dialogue from '../../data/dialogue/M11.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { PACHINKO_ANCHORS } from '../../world/regions/pachinko/layout';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { bagmanWatching, BEAT_OF, CAMERA_SPAWN, EV, M11, STAFF_SPAWNS, UNDER_SIX } from '../m11/data';
import { composeFinale, FINALE_ID } from '../m11/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { CAPSULE_SEEN } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import { M11_MISSION } from './M11';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { shotengai: SHOTENGAI_ANCHORS, pachinko: PACHINKO_ANCHORS };

interface RawM11 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { beats: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  reward: { cheese: number; unlocks: string[] };
}

describe('M11 def (P3-030)', () => {
  const m = M11_MISSION;
  const design = (missionsJson.missions as unknown as RawM11[]).find((x) => x.id === 'M11');

  it('is a valid objective graph: the five beats of missions.json in order, ending with the talk at the back exit', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M11.doors, M11.rows, M11.duct, M11.crawl, M11.box, M11.exit, M11.end]);
    expect(design?.beats).toHaveLength(5);
    expect(design?.moved_in.beats).toHaveLength(1);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 3, 4, 5, 5]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
    expect(m.objectives.at(-1)).toMatchObject({ id: M11.end, type: 'talk', dialogue: FINALE_ID, auto: true });
  });

  it('matches missions.json: title, night clear present, start shotengai.pachinko_front, end pachinko.back_exit, reward 35', () => {
    const d = missionDesign('M11');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const exit = m.objectives.find((o) => o.id === M11.exit);
    expect(exit && exit.type === 'reach' ? `${exit.region}.${exit.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(35);
    expect(m.reward).toBe(d?.reward);
    expect(design?.reward).toMatchObject({ cheese: 35, unlocks: ['cigarette'] });
  });

  it('every anchor exists in its region', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(SHOTENGAI_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const a of ['m11_cust_door', 'm11_cust_in', 'm11_wait', 'pachinko_walk_w']) expect(SHOTENGAI_ANCHORS[a], a).toBeDefined();
    for (const s of STAFF_SPAWNS) for (const r of s.route ?? []) expect(PACHINKO_ANCHORS[typeof r === 'string' ? r : r.anchor], s.id).toBeDefined();
    expect(PACHINKO_ANCHORS[(CAMERA_SPAWN.passed?.at as string) ?? '']).toBeDefined();
  });

  it('has 1 to 3 checkpoints, three hidden cheese and the under 6:00 optional, judged on the results', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Finish under 6:00.');
    expect(m.optional).toMatchObject({ id: UNDER_SIX.id, kind: 'under_time', seconds: 360 });
    expect(evaluateOptional(m.optional, { timeSec: 359, detections: 2, customDone: [] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 361, detections: 0, customDone: [] })).toBe(false);
  });

  it('3 to 4 humans: three staff and the bagman (the customer outside is ambient), and the moved in camera', () => {
    expect(STAFF_SPAWNS.map((s) => s.archetype)).toEqual(['staff', 'staff', 'staff']);
    expect(STAFF_SPAWNS.every((s) => s.bareHands)).toBe(true);
    expect(design?.enemies).toEqual(['staff', 'staff', 'staff', 'bagman']);
    expect(CAMERA_SPAWN.kind).toBe('camera');
  });

  it('the capsule rule and the links: seen with the capsule fails as capsule_seen; in through the doors only', () => {
    const fails: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void fails.push(r), markOptional: () => undefined, playDialogue: () => undefined };
    m.onEvent?.({ type: 'camera_spotted' }, api);
    expect(fails).toEqual([]);
    m.onEvent?.({ type: 'capsule_seen' }, api);
    expect(fails).toEqual([CAPSULE_SEEN]);
    const gate = m.travelGate!;
    const link = (via: string, to: string) => ({ to, via, pos: [0, 0, 0] as [number, number, number] });
    expect(gate(link('pachinko_entrance', 'pachinko'), { done: [], active: [M11.doors] })).toBe(true);
    expect(gate(link('entrance', 'shotengai'), { done: [M11.doors], active: [M11.rows] })).toBe(false);
    expect(gate(link('back_exit', 'back_alley'), { done: [M11.doors, M11.rows, M11.duct, M11.crawl, M11.box], active: [M11.exit] })).toBe(false);
  });

  it('the drop: the bagman sees it unless he counts with his head down, calm on his seat', () => {
    const counting = (eyesDown: boolean) => ({ up: !eyesDown, lift: eyesDown ? 0 : 1, window: 1, start: 10, end: 12, eyesDown, why: eyesDown ? null : ('glance' as const), left: 2 });
    expect(bagmanWatching({ seated: true, state: 'idle', counting: counting(true) })).toBe(false);
    expect(bagmanWatching({ seated: true, state: 'idle', counting: counting(false) })).toBe(true);
    expect(bagmanWatching({ seated: true, state: 'suspicious', counting: counting(true) })).toBe(true);
    expect(bagmanWatching({ seated: false, state: 'idle', counting: counting(true) })).toBe(true);
    expect(bagmanWatching(null)).toBe(false);
  });

  it('the reward: a first completion pays 35 and unlocks the cigarette in the shop', () => {
    const r = applyRun(defaultSave(), { missionId: 'M11', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [UNDER_SIX.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['cigarette']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(35);
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M11']?.steps.length).toBeGreaterThan(30);
  });
});

describe('M11 dialogue file', () => {
  const defs = new Map(defsFromFile(m11Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m11Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the camera (cctvCamera.ts), or the AI (detected). */
  const RAISED = new Set<string>([...Object.values(EV), 'camera_seen_first', 'camera_spotted', 'camera_gnaw_start', 'camera_off', 'camera_passed', 'detected']);

  it('every event trigger in the file is one the script, the camera or the AI really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(10);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    for (const t of ['start', 'beat:2', 'beat:3', 'beat:4', 'beat:5', 'end', 'idle:35']) expect(trig[t]?.length, t).toBeGreaterThan(0);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id), id).toBe(true);
  });

  it('the finale: the end lines, with "Under six minutes" first only when fast', () => {
    const end = defs.get('M11_end')?.lines.map((l) => l.id) ?? [];
    expect(composeFinale(m11Dialogue, false).lines.map((l) => l.id)).toEqual(end);
    expect(composeFinale(m11Dialogue, true).lines.map((l) => l.id)).toEqual(['M11_170', ...end]);
  });
});
