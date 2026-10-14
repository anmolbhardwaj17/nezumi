import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m09Dialogue from '../../data/dialogue/M09.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { SHOTENGAI_ANCHORS, SHOTENGAI_HIDE_SPOTS } from '../../world/regions/shotengai/layout';
import { validateCutscene, parseCutscene } from '../../narrative/cutscene';
import cutFile from '../../data/cutscenes/M09_wrapper.json';
import { BEAT_OF, EV, M09, MACHINE, MACHINE_SEARCH, NEVER_SUSPICIOUS, WRAPPER_CUT } from '../m09/data';
import { FINALE_ID, M09_INSTRUCTIONS, M09_LINE_OBJECTIVES } from '../m09/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import { M09_MISSION } from './M09';
import { missionDesign } from './index';

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

describe('M09 def (P2-033)', () => {
  const m = M09_MISSION;
  const design = (missionsJson.missions as Array<{ id: string; start: string; end: string; beats: string[]; optional: string; time: string; weather: string; reward: { cheese: number } }>).find((x) => x.id === 'M09');

  it('is a valid objective graph: the four beats of missions.json in order, the lure moved into beat 2, ending with the talk', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M09.watch, M09.wrapper, M09.lure, M09.capsule, M09.hide, M09.escape, M09.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 1, 2, 2, 3, 4, 4]);
    expect(m.objectives.find((o) => o.id === M09.wrapper)).toMatchObject({ type: 'cutscene', cutscene: WRAPPER_CUT });
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night heavy rain present, start at shotengai.alley_mouth (m09_start), end shotengai.ramen_noren, reward 30', () => {
    const d = missionDesign('M09');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'heavy_rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    // P2-172: the run starts on `m09_start`, the front edge of the same alley mouth, facing west (Mori in view).
    expect(design?.start).toBe('shotengai.alley_mouth');
    expect(m.start).toEqual({ region: 'shotengai', anchor: 'm09_start' });
    const s0 = SHOTENGAI_ANCHORS['m09_start'];
    const mouth = SHOTENGAI_ANCHORS['alley_mouth'];
    expect(s0 && mouth ? flat(s0.pos, mouth.pos) : 9).toBeLessThan(1);
    // Facing west, toward Mori's machine (yaw 0 faces +z).
    expect(Math.sin(s0?.yaw ?? 0)).toBeLessThan(-0.95);
    const escape = m.objectives.find((o) => o.id === M09.escape);
    expect(escape && escape.type === 'scripted' ? `${escape.region}.${escape.marker}` : null).toBe(design?.end);
    expect(m.reward).toBe(30);
    expect(m.reward).toBe(d?.reward);
    expect(m.regions).toEqual(['shotengai']);
  });

  it('every anchor exists in the arcade, and the checkpoints are in it', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(SHOTENGAI_ANCHORS[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(SHOTENGAI_ANCHORS[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(SHOTENGAI_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(SHOTENGAI_ANCHORS[c.anchor], c.id).toBeDefined();
      if (c.face) expect(SHOTENGAI_ANCHORS[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
  });

  it('has 1 to 3 checkpoints, three hidden cheese and the custom optional "Mori never becomes suspicious"', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(m.optional).toMatchObject({ id: NEVER_SUSPICIOUS, kind: 'custom', text: 'Mori never becomes suspicious' });
    expect(design?.optional).toBe('Mori never becomes suspicious.');
  });

  it('the optional: marked by the script, evaluated on the results; capsule_seen fails the run', () => {
    const marked: string[] = [];
    const failed: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void failed.push(r), markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: EV.suspicious, data: {} }, api);
    expect(marked).toEqual([]);
    m.onEvent?.({ type: EV.never, data: { source: 'm09' } }, api);
    expect(marked).toEqual([NEVER_SUSPICIOUS]);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: marked })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    m.onEvent?.({ type: 'capsule_seen', data: {} }, api);
    expect(failed).toEqual(['capsule_seen']);
  });

  it('nothing leads out of the arcade', () => {
    const gate = m.travelGate!;
    for (const via of ['ramen_noren', 'alley_mouth', 'drain_grate_a']) expect(gate({ to: 'x', via, pos: [0, 0, 0] }, { done: [], active: [] })).toBe(false);
  });

  it("the search round the machine never reaches beat 3's hiding places (both take the capsule)", () => {
    const umbrella = SHOTENGAI_HIDE_SPOTS.find((h) => h.id === 'hide_umbrella_stand');
    const gap = SHOTENGAI_HIDE_SPOTS.find((h) => h.id === 'hide_shutter_gap');
    expect(umbrella?.roomy && gap?.roomy).toBe(true);
    for (const s of MACHINE_SEARCH) {
      expect(flat(s, MACHINE)).toBeLessThan(2);
      for (const h of [umbrella, gap]) expect(flat(s, h?.pos ?? [0, 0, 0])).toBeGreaterThan(3);
    }
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M09']?.steps.length).toBeGreaterThan(30);
  });
});

describe('M09 dialogue and cutscene', () => {
  const defs = new Map(defsFromFile(m09Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m09Dialogue);

  it('every trigger the director fires has dialogue behind it; the talk objective plays the finale', () => {
    for (const t of ['start', 'beat:2', 'beat:3', 'beat:4', 'event:capsule_picked', 'event:hiding', 'event:mori_alert', 'event:lure_lesson', 'event:mori_lured', 'event:mori_never_suspicious', 'idle:30', 'idle:50', 'event:wrapper_cutscene']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
    expect(M09_MISSION.objectives.find((o) => o.id === M09.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true });
  });

  it('P2-162: lure_lesson and mori_lured are in the lines table and the instructions (mori_lured is the retrieve instruction)', () => {
    expect(M09_LINE_OBJECTIVES['M09_lure_lesson']).toEqual([M09.lure]);
    expect(M09_LINE_OBJECTIVES['M09_lured']).toEqual([M09.capsule]);
    expect(M09_INSTRUCTIONS['M09_210']).toEqual([M09.lure]);
    expect(M09_INSTRUCTIONS['M09_240']).toEqual([M09.capsule]);
    expect(M09_LINE_OBJECTIVES['M09_idle_lure']).toEqual([M09.lure]);
  });

  it('the wrapper cutscene is valid: two shots in the arcade, the first at rat height, the second plays the wrapper lines', () => {
    const def = parseCutscene(cutFile);
    if (!def) throw new Error('M09_wrapper.json does not parse');
    expect(validateCutscene(def)).toEqual([]);
    expect(def.id).toBe(WRAPPER_CUT);
    expect(def.shots).toHaveLength(2);
    const s1 = def.shots[0]!;
    expect(s1.camera?.from.at?.[1]).toBeLessThan(0.15);
    expect(def.shots[1]?.dialogue).toBe('M09_wrapper');
  });
});
