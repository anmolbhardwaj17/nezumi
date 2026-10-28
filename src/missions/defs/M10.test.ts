import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m10Dialogue from '../../data/dialogue/M10.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { BEAT_OF, DISH_ID, GRADE_A, M10 } from '../m10/data';
import { composeLines, COMPOSED, FINALE_CUTSCENE, FINALE_ID } from '../m10/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import { M10_MISSION } from './M10';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { den: DEN_ANCHORS, ramen_kitchen: KITCHEN_ANCHORS };

describe('M10 def (P2-034)', () => {
  const m = M10_MISSION;
  const design = (missionsJson.missions as Array<{ id: string; start: string; end: string; beats: string[]; optional: string; time: string; weather: string; reward: { cheese: number; unlocks: string[]; rank: string } }>).find((x) => x.id === 'M10');

  it('is a valid objective graph: the four beats of missions.json in order, ending with the talk at the mat', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M10.pipe, M10.candle, M10.salt, M10.sake, M10.home, M10.cook, M10.mat, M10.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 1, 1, 2, 3, 3, 4, 4]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
    // Beat 3 is the cooking: a cook objective for the Sake Rice Ball at Miso's stove.
    expect(m.objectives.find((o) => o.id === M10.cook)).toMatchObject({ type: 'cook', dish: DISH_ID, marker: 'stove', region: 'den' });
  });

  it('matches missions.json: title, night clear present, start and end den.tetsu_mat, reward 50', () => {
    const d = missionDesign('M10');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(design?.start).toBe('den.tetsu_mat');
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const mat = m.objectives.find((o) => o.id === M10.mat);
    expect(mat && mat.type === 'reach' ? `${mat.region}.${mat.anchor}` : null).toBe(design?.end);
    // P2-035: the finale is the CH1_end cutscene (the ceremony, the chain, Mori, both chapter cards).
    expect(m.objectives.at(-1)).toMatchObject({ id: M10.end, type: 'cutscene', cutscene: FINALE_CUTSCENE, region: 'den' });
    expect(m.reward).toBe(50);
    expect(m.reward).toBe(d?.reward);
    expect(design?.reward).toMatchObject({ cheese: 50, unlocks: ['gold_chain', 'sake_rice_ball'], rank: 'courier' });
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

  it('has 1 to 4 checkpoints (P4-060: cp_sake after the sake, by the counter, facing the drain), three hidden cheese and the custom optional "Grade A rice ball"', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(4);
    const sake = m.checkpoints.find((c) => c.id === 'cp_sake');
    expect(sake).toMatchObject({ region: 'ramen_kitchen', anchor: 'm10_after_sake', done: [M10.sake], face: 'floor_drain' });
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_kitchen', 'cp_salt', 'cp_sake', 'cp_den']);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(m.optional).toMatchObject({ id: GRADE_A, kind: 'custom', text: 'Grade A rice ball' });
    expect(design?.optional).toBe('Grade A rice ball.');
  });

  it('the optional: marked by the script at the end (a raw event), evaluated on the results', () => {
    const marked: string[] = [];
    const api = { complete: () => undefined, fail: () => undefined, markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: 'cook_tip_plate' }, api);
    expect(marked).toEqual([]);
    m.onEvent?.({ type: GRADE_A, data: { source: 'm10' } }, api);
    expect(marked).toEqual([GRADE_A]);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: marked })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
  });

  it('the links: up the den pipe until the sake is taken, down the kitchen drain only after', () => {
    const gate = m.travelGate!;
    const link = (via: string, to: string) => ({ to, via, pos: [0, 0, 0] as [number, number, number] });
    const before = [M10.pipe, M10.candle, M10.salt];
    expect(gate(link('kitchen_pipe', 'ramen_kitchen'), { done: [], active: [M10.pipe] })).toBe(true);
    expect(gate(link('floor_drain', 'den'), { done: before, active: [M10.sake] })).toBe(false);
    expect(gate(link('floor_drain', 'den'), { done: [...before, M10.sake], active: [M10.home] })).toBe(true);
    expect(gate(link('kitchen_pipe', 'ramen_kitchen'), { done: [...before, M10.sake], active: [M10.home] })).toBe(false);
  });

  it('the reward: a first completion saves rank courier and owns the gold chain, and teaches the Sake Rice Ball', () => {
    const r = applyRun(defaultSave(), { missionId: 'M10', timeSec: 300, detections: 0, grade: 'A', cheeseFound: [], optionalDone: [], reward: m.reward, pickupValue: 0 });
    expect(r.save.rank).toBe('courier');
    expect(r.save.cosmetics.owned).toContain('gold_chain');
    expect(r.save.dishes).toContain(DISH_ID);
    expect(r.rewards.rankUp).toBe('courier');
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['gold_chain', 'sake_rice_ball']));
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M10']?.steps.length).toBeGreaterThan(30);
  });
});

describe('M10 dialogue file', () => {
  const defs = new Map(defsFromFile(m10Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m10Dialogue);

  it('every trigger the director fires has dialogue behind it', () => {
    for (const t of ['start', 'beat:2', 'beat:4', 'event:candle_taken', 'event:salt_taken', 'event:sake_taken', 'event:first_stove', 'event:cook_never_noticed', 'event:detected', 'idle:35']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
  });

  it('the composed dialogues: the placeholder finale, Miso\'s beat 3 instruction alone, the three card lines', () => {
    const c = new Map(composeLines(m10Dialogue).map((d) => [d.id, d.lines.map((l) => l.id)]));
    expect(c.get(FINALE_ID)).toEqual([...(defs.get('M10_ceremony')?.lines ?? []), ...(defs.get('M10_end')?.lines ?? [])].map((l) => l.id));
    expect(c.get(FINALE_ID)?.[0]).toBe('M10_180');
    expect(c.get(COMPOSED.go)).toEqual(['M10_120']);
    expect(c.get(COMPOSED.season)).toEqual(['M10_130']);
    expect(c.get(COMPOSED.plate)).toEqual(['M10_140']);
    expect(c.get(COMPOSED.grade)).toEqual(['M10_340']);
  });
});
