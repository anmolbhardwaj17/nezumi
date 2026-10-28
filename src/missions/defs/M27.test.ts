import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m27Dialogue from '../../data/dialogue/M27.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { isShopCosmetic } from '../../meta/rewards';
import { BEAT_OF, EV, M27, NEVER_RED, ORDER } from '../m27/data';
import { FINALE_ID } from '../m27/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { TAIL_LOST, TAIL_SEEN } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M27_MISSION } from './M27';
import { missionDesign } from './index';

interface RawM27 {
  id: string;
  title: string;
  start: string;
  end: string;
  beats: string[];
  optional: string;
  regions: string[];
  enemies: string[];
  play_as: string;
  reward: { cheese: number; unlocks: string[] };
  moved_in: { from: string[]; introduces: string[]; unlocks: string[] };
}

const ANCHORS: Record<string, Record<string, { pos: [number, number, number] }>> = {
  back_alley: BACK_ALLEY_ANCHORS as Record<string, { pos: [number, number, number] }>,
  rooftops: ROOFTOPS_ALL_ANCHORS as Record<string, { pos: [number, number, number] }>,
};
const anchorOf = (region: string, name: string) => ANCHORS[region]?.[name];

describe('M27 def (P4-031)', () => {
  const m = M27_MISSION;
  const design = (missionsJson.missions as unknown as RawM27[]).find((x) => x.id === 'M27');

  it("is a valid objective graph in the beats' order; every beat of missions.json (and the moved in ones) is carried", () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 2, 2, 2, 3, 3, 4, 4, 4, 4]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4]));
    expect(m.objectives.find((o) => o.id === M27.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true, region: 'rooftops' });
    // Moved in: M19's crowds (the canyon's pedestrians) and M29's firecracker (Denki at the vent).
    expect(design?.moved_in.from).toEqual(['M19', 'M29']);
    expect(design?.moved_in.introduces).toEqual(['crowds']);
    expect(Object.values(EV)).toEqual(expect.arrayContaining(['pedestrian_near', 'pedestrian_kick', 'denki_vent', 'firecracker_given', 'shiro_jumps', 'shiro_ears']));
  });

  it('matches missions.json: title, dusk clear present, play as Haru, start m27_start (P4-066), end mori_window, alley then rooftops, reward 50', () => {
    const d = missionDesign('M27');
    expect(m.title).toBe("The Inspector's Cat");
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'dusk', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(m.playAs).toBe(design?.play_as);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    // The end: the window objective is at rooftops.mori_window; the vent and the end talk are beside it (under 2 m).
    const win = m.objectives.find((o) => o.id === M27.window);
    expect(win?.type === 'reach' ? `${win.region}.${win.anchor}` : null).toBe(design?.end);
    const vent = anchorOf('rooftops', 'm27_vent')?.pos;
    const sill = anchorOf('rooftops', 'mori_window')?.pos;
    expect(vent && sill ? Math.hypot(vent[0] - sill[0], vent[2] - sill[2]) : 99).toBeLessThan(2);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(50);
    expect(m.reward).toBe(d?.reward);
    expect(design?.enemies).toEqual(['mori', 'pedestrian', 'pedestrian', 'shiro']);
    expect(m.runtimeActors).toEqual({ rooftops: { cats: ['shiro'] } });
  });

  it('every anchor exists; the checkpoints face real places; every scripted objective declares its spot', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(anchorOf(o.region ?? '', o.anchor), `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(anchorOf(o.region ?? '', o.marker), `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const c of m.checkpoints) {
      expect(anchorOf(c.region, c.anchor), c.id).toBeDefined();
      if (c.face) expect(anchorOf(c.region, c.face), `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) {
      expect(m.objectives.some((o) => o.id === s.objective)).toBe(true);
      if (s.at) expect(anchorOf(s.region, s.at), s.at).toBeDefined();
    }
    for (const o of m.objectives.filter((x) => x.type === 'scripted')) expect(m.spots?.some((s) => s.objective === o.id), o.id).toBe(true);
    for (const n of ['m27_mori_start', 'm27_mori_mid', 'm27_mori_east', 'm27_mori_curb']) expect(anchorOf('back_alley', n), n).toBeDefined();
    // P4-066: the alley tail ends at the curb, 6 m or less from the roof ladder's link (no walk back to it).
    const end = anchorOf('back_alley', 'm27_mori_curb');
    const ladder = anchorOf('back_alley', 'roof_ladder');
    if (!end || !ladder) throw new Error('anchors');
    expect(Math.hypot(end.pos[0] - ladder.pos[0], end.pos[2] - ladder.pos[2])).toBeLessThanOrEqual(6);
    for (const n of ['m27_mori_wait', 'mori_lane_3', 'mori_door', 'm27_mori_home', 'm27_shiro_bowl']) expect(anchorOf('rooftops', n), n).toBeDefined();
  });

  it('four checkpoints (P4-066: cp_unit on the window unit once Mori is home), three hidden cheese, the never red optional, the tail fails, only the roof ladder out', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_roofs', 'cp_canyon', 'cp_unit', 'cp_window']);
    expect(m.checkpoints.find((c) => c.id === 'cp_unit')).toMatchObject({ anchor: 'm27_unit', face: 'mori_window', done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail] });
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('The tail meter never turns red.');
    expect(m.optional).toMatchObject({ id: NEVER_RED.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [NEVER_RED.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    const failed: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void failed.push(r), markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: NEVER_RED.id }, api);
    m.onEvent?.({ type: 'tail_fail', data: { id: 'mori', why: 'lost' } }, api);
    m.onEvent?.({ type: 'tail_fail', data: { id: 'mori', why: 'seen' } }, api);
    m.onEvent?.({ type: EV.shiroSees, data: { source: 'm27' } }, api);
    expect(marked).toEqual([NEVER_RED.id]);
    expect(failed).toEqual([TAIL_LOST, TAIL_SEEN, TAIL_SEEN]);
    expect(m.travelGate?.({ to: 'rooftops', via: 'roof_ladder', pos: [0, 0, 0] }, { done: [], active: [] })).toBe(false);
    expect(m.travelGate?.({ to: 'rooftops', via: 'roof_ladder', pos: [0, 0, 0] }, { done: [M27.alley], active: [] })).toBe(true);
    expect(m.travelGate?.({ to: 'shotengai', via: 'arcade_back', pos: [0, 0, 0] }, { done: [M27.alley], active: [] })).toBe(false);
    expect(m.removeActors).toEqual(['crow_a', 'crow_b']);
  });

  it('the reward: 50 cheese, the firecracker owned (in the pouch), the leather vest opened in the shop (as the eye patch in M23)', () => {
    expect(design?.reward.unlocks).toEqual(['leather_vest']);
    expect(design?.moved_in.unlocks).toEqual(['firecracker']);
    const r = applyRun(defaultSave(), { missionId: 'M27', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [NEVER_RED.id], reward: m.reward, pickupValue: 0 });
    expect(r.save.cheese).toBeGreaterThanOrEqual(50);
    expect(r.save.missions['M27']?.completed).toBe(true);
    expect(r.save.gadgets.owned).toContain('firecracker');
    expect(r.save.gadgets.pouch).toBe('firecracker');
    expect(isShopCosmetic('leather_vest')).toBe(true);
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['leather_vest', 'firecracker']));
  });

  it('has a solution on route A and east route C with input only, a shot per beat', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M27']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(60);
    expect(steps.filter((s) => s.kind === 'climb').length).toBeGreaterThanOrEqual(1);
    expect(steps.some((s) => s.kind === 'jump' && s.double !== undefined)).toBe(true);
    for (const b of [1, 2, 3, 4]) expect(steps.some((s) => s.kind === 'shot' && s.name.startsWith(`m27_beat${b}_`)), `beat ${b}`).toBe(true);
  });
});

describe('M27 dialogue file', () => {
  const defs = new Map(defsFromFile(m27Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m27Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the runtime (`detected`). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'detected']);

  it('every event trigger in the file is one the script or the runtime really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(18);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['ai:investigating', 'ai:lost', 'ai:suspicious', 'beat:1', 'beat:2', 'beat:3', 'end', 'idle:30', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m27Dialogue as { barks: Array<{ id: string }> }).barks.some((b) => b.id === id), id).toBe(true);
    for (const e of events.filter((x) => !['detected', 'retry', 'optional_goal', 'optional_done'].includes(x))) expect(Object.keys((m27Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('no player facing text has an em dash; nothing in the file names Shiro before the reveal', () => {
    for (const o of M27_MISSION.objectives) expect(`${o.text} ${o.hint ?? ''}`).not.toMatch(/—/);
    expect(JSON.stringify(m27Dialogue.dialogues)).not.toMatch(/—/);
    // The first line that says the name is Mori's at the window (shiro_jumps).
    const before = ['M27_open', 'M27_meter', 'M27_roofs', 'M27_roof_run', 'M27_arrive'].flatMap((id) => defs.get(id)?.lines ?? []);
    for (const l of before) expect(l.text).not.toMatch(/Shiro/);
    for (const o of M27_MISSION.objectives) expect(`${o.text} ${o.hint ?? ''}`).not.toMatch(/Shiro/);
  });
});
