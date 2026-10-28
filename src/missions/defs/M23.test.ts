import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m23Dialogue from '../../data/dialogue/M23.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { SHRINE_ANCHORS } from '../../world/regions/inari_shrine/layout';
import { ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { speakerName } from '../../ui/dialogue/subtitles';
import { portraitIdFor } from '../../ui/dialogue/portraits';
import { AMBUSH, BEAT_OF, EV, M23, NO_PELLET, ORDER, PRIEST } from '../m23/data';
import { FINALE_ID } from '../m23/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M23_MISSION } from './M23';
import { missionDesign } from './index';

interface RawM23 {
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
}

const S = SHRINE_ANCHORS as Record<string, { pos: [number, number, number] }>;
const R = ROOFTOPS_ANCHORS as Record<string, { pos: [number, number, number] }>;
const anchorIn = (region: string, n: string): unknown => (region === 'rooftops' ? R[n] : S[n]);

describe('M23 def (P4-028)', () => {
  const m = M23_MISSION;
  const design = (missionsJson.missions as unknown as RawM23[]).find((x) => x.id === 'M23');

  it('is a valid objective graph in the beats\' order; every beat of missions.json is carried', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(design?.beats).toHaveLength(5);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 3, 4, 5, 5, 5]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(m.objectives.find((o) => o.id === M23.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true, region: 'rooftops' });
  });

  it('matches missions.json: title, night fog present, play as Haru, start steps_bottom, end rooftops.antenna, regions, reward 50', () => {
    const d = missionDesign('M23');
    expect(m.title).toBe('The Offering Table');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'fog', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(m.playAs).toBe(design?.play_as);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const last = m.objectives.find((o) => o.id === M23.cable);
    expect(last?.type === 'reach' ? `${last.region}.${last.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(50);
    expect(m.reward).toBe(d?.reward);
    expect(design?.enemies).toEqual(['priest', 'shiro']);
  });

  it('every anchor exists; every checkpoint faces a real place; the spots name objectives; the ambush spots are anchors', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(anchorIn(o.region ?? 'inari_shrine', o.anchor), `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(anchorIn(o.region ?? 'inari_shrine', o.marker), `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const c of m.checkpoints) {
      expect(S[c.anchor], c.id).toBeDefined();
      if (c.face) expect(S[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) expect(m.objectives.some((o) => o.id === s.objective)).toBe(true);
    // Every scripted objective declares its place (P2-172).
    for (const o of m.objectives.filter((x) => x.type === 'scripted')) expect(m.spots?.some((s) => s.objective === o.id), o.id).toBe(true);
    expect(m.ambushSpots).toBe(AMBUSH);
    for (const a of AMBUSH) for (const n of [a.at, a.face ?? a.at, ...a.exits]) expect(S[n], `${a.id} ${n}`).toBeDefined();
  });

  it('four checkpoints (the tunnel, P4-065 the table past the tunnel, the chase with the capsule kept, the eave), three hidden cheese and the no pellet optional', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_tunnel', 'cp_table', 'cp_chase', 'cp_eaves']);
    expect(m.checkpoints.find((c) => c.id === 'cp_table')).toMatchObject({ anchor: 'torii_tunnel_end', face: 'offering_table', done: [M23.gate, M23.tunnel] });
    expect(m.checkpoints.find((c) => c.id === 'cp_table')?.done).not.toContain(M23.capsule);
    expect(m.checkpoints.find((c) => c.id === 'cp_chase')?.done).toContain(M23.capsule);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Escape without using a pellet.');
    expect(m.optional).toMatchObject({ id: NO_PELLET.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [NO_PELLET.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: NO_PELLET.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([NO_PELLET.id]);
  });

  it('Denki lends the pepper pellets; the hunt uses the shrine\'s ambush spots; the priest sweeps the forecourt (the region\'s one out)', () => {
    expect(m.throwable).toBe('pepper_pellet');
    expect(m.removeActors).toEqual(['priest']);
    expect(m.actors).toEqual([PRIEST]);
    expect(S[(PRIEST as { at: string }).at]).toBeDefined();
  });

  it('the eave\'s cable opens only once out of the white cat\'s reach; no other link', () => {
    const gate = m.travelGate!;
    const before = [M23.gate, M23.tunnel, M23.capsule, M23.home];
    expect(gate({ to: 'rooftops', via: 'roof_eaves', pos: [0, 0, 0] }, { done: before, active: [M23.escape] })).toBe(false);
    expect(gate({ to: 'rooftops', via: 'roof_eaves', pos: [0, 0, 0] }, { done: [...before, M23.escape, M23.eaves], active: [M23.cable] })).toBe(true);
    expect(gate({ to: 'back_alley', via: 'steps_bottom', pos: [0, 0, 0] }, { done: before, active: [M23.escape] })).toBe(false);
  });

  it('the reward: a first completion pays 50 and unlocks the pepper pellet (owned, in the pouch) and the eye patch', () => {
    expect(design?.reward.unlocks).toEqual(['pepper_pellet', 'eye_patch']);
    const r = applyRun(defaultSave(), { missionId: 'M23', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [NO_PELLET.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['pepper_pellet', 'eye_patch']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(50);
    expect(r.save.gadgets.owned).toContain('pepper_pellet');
    expect(r.save.gadgets.pouch).toBe('pepper_pellet');
  });

  it('has a solution script on route A (the slabs, the sill, the lantern, the crossbeams) and the pole and the eave, with input only', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M23']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.filter((s) => s.kind === 'jump').length).toBeGreaterThanOrEqual(8);
    expect(steps.filter((s) => s.kind === 'climb').length).toBeGreaterThanOrEqual(2);
    expect(steps.some((s) => s.kind === 'interact')).toBe(true);
    for (const b of [1, 2, 3, 4, 5]) expect(steps.some((s) => s.kind === 'shot' && s.name.startsWith(`m23_beat${b}_`)), `beat ${b}`).toBe(true);
  });
});

describe('M23 dialogue file', () => {
  const defs = new Map(defsFromFile(m23Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m23Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the hunter (`detected`, his chase or pounce). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'detected']);

  it('every event trigger in the file is one the script or the hunter really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(12);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:1', 'beat:2', 'beat:3', 'beat:4', 'beat:5', 'end', 'idle:30', 'idle:40', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m23Dialogue as { barks: Array<{ id: string }> }).barks.some((b) => b.id === id), id).toBe(true);
    // The writer's event list names the mission's own events (the shared ones: retry, detected and the optional's two).
    for (const e of events.filter((x) => !['detected', 'retry', 'optional_goal', 'optional_done'].includes(x))) expect(Object.keys((m23Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('the white cat is "White cat" with Shiro\'s portrait; no line a player reads names him', () => {
    expect(speakerName('white_cat')).toBe('White cat');
    expect(portraitIdFor('white_cat')).toBe('portrait_shiro');
    const text = JSON.stringify(m23Dialogue.dialogues) + JSON.stringify(m23Dialogue.barks);
    expect(text).not.toMatch(/Shiro/);
    for (const o of M23_MISSION.objectives) expect(`${o.text} ${o.hint ?? ''}`).not.toMatch(/Shiro|—/);
  });
});
