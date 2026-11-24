import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m05Dialogue from '../../data/dialogue/M05.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { BA, BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { SG, SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { missionRewards } from '../../meta/rewards';
import { BEAT_OF, CAT_CALM, M05 } from '../m05/data';

import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import { M05_MISSION } from './M05';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { shotengai: SHOTENGAI_ANCHORS, back_alley: BACK_ALLEY_ANCHORS };

describe('M05 def', () => {
  const m = M05_MISSION;
  const design = (missionsJson.missions as Array<{ id: string; start: string; end: string; beats: string[]; optional: string; time: string; weather: string; reward: { cheese: number } }>).find((x) => x.id === 'M05');

  it('is a valid objective graph: the four beats of missions.json in order, ending with Denki at the vent', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M05.alley, M05.line, M05.cat, M05.denki, M05.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 4, 4]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night heavy rain present, start shotengai.ramen_noren, end back_alley.denki_vent, reward 20, menma crunch', () => {
    const d = missionDesign('M05');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'heavy_rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const vent = m.objectives.find((o) => o.id === M05.cat);
    expect(vent && vent.type === 'reach' ? `${vent.region}.${vent.anchor}` : null).toBe(design?.end);
    expect(m.reward).toBe(20);
    expect(m.reward).toBe(d?.reward);
    expect(missionRewards('M05').unlocks).toContain('menma_crunch');
    expect(m.regions).toEqual(['shotengai', 'back_alley']);
  });

  it('every reach and checkpoint anchor exists in its region; the first beat ends on arrival in the alley', () => {
    for (const o of m.objectives) {
      if (o.type !== 'reach') continue;
      expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
    }
    expect(SHOTENGAI_ANCHORS[m.start.anchor]).toBeDefined();
    expect(m.objectives[0]).toMatchObject({ type: 'reach', anchor: 'arcade_step', region: 'back_alley' }); // P7-423: the trip in lands there
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
  });

  it('has 1 to 3 checkpoints, three hidden cheese (one in the arcade, two in the alley) and the cat optional', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    for (const c of m.cheese) {
      const at = c.at as [number, number, number];
      if (c.region === 'shotengai') {
        expect(at[0]).toBeGreaterThan(SG.x0);
        expect(at[0]).toBeLessThan(SG.mid);
      } else {
        expect(c.region).toBe('back_alley');
        expect(at[0]).toBeGreaterThan(BA.x0);
        expect(at[0]).toBeLessThan(BA.curbX);
        expect(Math.abs(at[2])).toBeLessThan(BA.zS);
      }
    }
    expect(m.optional).toMatchObject({ id: CAT_CALM, kind: 'custom', text: 'The cat never stirs' });
    expect(design?.optional).toBe('The cat never stirs.');
  });

  it('the optional: marked by the script when the cat never stirred, then evaluated on the results', () => {
    const marked: string[] = [];
    const api = { complete: () => undefined, fail: () => undefined, markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: 'cat_stirred', data: { source: 'm05' } }, api);
    expect(marked).toEqual([]);
    m.onEvent?.({ type: 'cat_never_stirred', data: { source: 'm05' } }, api);
    expect(marked).toEqual([CAT_CALM]);
    expect(evaluateOptional(m.optional, { timeSec: 100, detections: 0, customDone: marked })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 100, detections: 0, customDone: [] })).toBe(false);
  });

  it('the links: into the alley at its mouth, never back out of the alley into the arcade', () => {
    const gate = m.travelGate!;
    const link = (via: string, to: string) => ({ to, via, pos: [0, 0, 0] as [number, number, number] });
    expect(gate(link('alley_mouth', 'back_alley'), { done: [], active: [M05.alley] })).toBe(true);
    expect(gate(link('arcade_back', 'shotengai'), { done: [M05.alley], active: [M05.line] })).toBe(false);
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M05']?.steps.length).toBeGreaterThan(20);
  });
});

describe('M05 dialogue file', () => {
  const defs = new Map(defsFromFile(m05Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m05Dialogue);

  it('every trigger the director fires has dialogue behind it; the talk objectives play Denki and the finale', () => {
    for (const t of ['start', 'beat:2', 'beat:3', 'event:hose_push', 'event:fell_in_water', 'event:cat_stirred', 'event:cat_passed', 'event:cat_woke', 'idle:35', 'idle:60']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
    expect(M05_MISSION.objectives.find((o) => o.id === M05.denki)).toMatchObject({ type: 'talk', dialogue: 'M05_denki', auto: true });
    expect(M05_MISSION.objectives.find((o) => o.id === M05.end)).toMatchObject({ type: 'cutscene', cutscene: 'M05_outro' }); // P7-190: the finale plays as the outro
  });
});
