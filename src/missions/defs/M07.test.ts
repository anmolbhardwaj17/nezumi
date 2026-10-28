import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m07Dialogue from '../../data/dialogue/M07.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import type { EscortInfo } from '../../actors/ai/escort';
import { BEAT_OF, M07, NEVER_SPOTTED } from '../m07/data';
import { HOME_CUTSCENE } from '../m07/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import { M07_MISSION } from './M07';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { den: DEN_ANCHORS, ramen_kitchen: KITCHEN_ANCHORS };

describe('M07 def (P2-030)', () => {
  const m = M07_MISSION;
  const design = (missionsJson.missions as Array<{ id: string; start: string; end: string; beats: string[]; optional: string; time: string; weather: string; reward: { cheese: number } }>).find((x) => x.id === 'M07');

  it('is a valid objective graph: the four beats of missions.json in order, ending with the talk at home', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M07.pipe, M07.find, M07.free, M07.cage, M07.drain, M07.home, M07.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 1, 2, 3, 4, 4, 4]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night rain present, start by den.kitchen_pipe, end den.spawn_nest, reward 25', () => {
    const d = missionDesign('M07');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    // The start anchor is the pipe mouth's foot, a step before the link (as M02: a rat that starts ON a link must step off).
    expect(design?.start).toBe('den.kitchen_pipe');
    expect(m.start).toEqual({ region: 'den', anchor: 'a_pipe_foot' });
    const pipe = DEN_ANCHORS['kitchen_pipe']?.pos;
    const foot = DEN_ANCHORS['a_pipe_foot']?.pos;
    expect(pipe && foot ? Math.hypot(pipe[0] - foot[0], pipe[2] - foot[2]) : 9).toBeLessThan(1);
    const home = m.objectives.find((o) => o.id === M07.home);
    expect(home && home.type === 'scripted' ? `${home.region}.${home.marker}` : null).toBe(design?.end);
    expect(m.reward).toBe(25);
    expect(m.reward).toBe(d?.reward);
    expect(m.regions).toEqual(['den', 'ramen_kitchen']);
  });

  it('every anchor exists in its region', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(DEN_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
  });

  it('has 1 to 3 checkpoints, three hidden cheese and the custom optional "Kobu is never spotted"', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(m.optional).toMatchObject({ id: NEVER_SPOTTED, kind: 'custom', text: 'Kobu is never spotted' });
    expect(design?.optional).toBe('Kobu is never spotted.');
  });

  it('the optional: marked by the script, evaluated on the results', () => {
    const marked: string[] = [];
    const api = { complete: () => undefined, fail: () => undefined, markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: 'escort_spotted', data: { by: 'cook' } }, api);
    expect(marked).toEqual([]);
    m.onEvent?.({ type: NEVER_SPOTTED, data: { source: 'm07' } }, api);
    expect(marked).toEqual([NEVER_SPOTTED]);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: marked })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
  });

  it('the links: up the pipe for beat 1 only; down the drain only disarmed and with Kobu free and close', () => {
    const gate = m.travelGate!;
    const link = (via: string, to: string) => ({ to, via, pos: [0, 0, 0] as [number, number, number] });
    const kobu = (o: Partial<EscortInfo>) => ({ stuck: false, gap: 0.5, ...o }) as EscortInfo;
    expect(gate(link('kitchen_pipe', 'ramen_kitchen'), { done: [], active: [M07.pipe] })).toBe(true);
    expect(gate(link('kitchen_pipe', 'ramen_kitchen'), { done: [M07.pipe, M07.find, M07.free, M07.cage, M07.drain], active: [M07.home] })).toBe(false);
    const after = [M07.pipe, M07.find, M07.free];
    expect(gate(link('floor_drain', 'den'), { done: after, active: [M07.cage], escort: kobu({}) })).toBe(false);
    const disarmed = [...after, M07.cage];
    expect(gate(link('floor_drain', 'den'), { done: disarmed, active: [M07.drain], escort: kobu({}) })).toBe(true);
    expect(gate(link('floor_drain', 'den'), { done: disarmed, active: [M07.drain], escort: kobu({ gap: 2.5 }) })).toBe(false);
    expect(gate(link('floor_drain', 'den'), { done: disarmed, active: [M07.drain], escort: kobu({ stuck: true }) })).toBe(false);
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M07']?.steps.length).toBeGreaterThan(30);
  });
});

describe('M07 dialogue file', () => {
  const defs = new Map(defsFromFile(m07Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m07Dialogue);

  it('every trigger the director fires has dialogue behind it; the homecoming scene plays the finale', () => {
    for (const t of ['start', 'beat:2', 'beat:3', 'beat:4', 'event:gnaw_start', 'event:gnaw_noise', 'event:kobu_freed', 'event:cage_disarmed', 'event:kobu_left_behind', 'event:kobu_spotted', 'idle:30']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
    expect(M07_MISSION.objectives.find((o) => o.id === M07.end)).toMatchObject({ type: 'cutscene', cutscene: HOME_CUTSCENE, region: 'den' });
  });
});
