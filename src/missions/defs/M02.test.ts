import { describe, expect, it } from 'vitest';
import m02Dialogue from '../../data/dialogue/M02.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN, KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { validateObjectives } from '../runtime/graph';
import { buildResults, goalLabel } from '../runtime/results';
import { M02, SCRAPS, SEARCH_SPOTS } from '../m02/data';
import { SOLUTIONS } from '../solutions';
import { M02_MISSION } from './M02';
import { missionDesign } from './index';

describe('M02 def', () => {
  const m = M02_MISSION;

  it('is a valid objective graph: the five beats, ending with the pantry and Miso', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M02.pipe, M02.shadow, M02.scraps, M02.lid, M02.hide, M02.last, M02.drop, M02.end]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night rain present, reward 20, regions den and ramen_kitchen, end at the den pantry', () => {
    const d = missionDesign('M02');
    expect(d?.title).toBe(m.title);
    expect(d?.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(m.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(m.reward).toBe(20);
    expect(m.reward).toBe(d?.reward);
    expect(m.regions).toEqual(['den', 'ramen_kitchen']);
    expect(m.start.region).toBe('den');
    const drop = m.objectives.find((o) => o.id === M02.drop);
    expect(drop && drop.type === 'reach' ? drop.anchor : null).toBe('pantry');
    expect(drop?.region).toBe('den');
  });

  it('P2-017: the cheese rind scrap goes to the den pantry when it is dropped down the drain', () => {
    expect(M02_MISSION.ingredients).toEqual([{ id: 'cheese_rind', on: 'deliver', item: 'scrap_rind' }]);
    expect(SCRAPS.find((s) => s.id === 'scrap_rind')?.itemId).toBe('cheese_rind');
  });

  it('the scraps are delivered one at a time: two, then the hide beat, then the last one', () => {
    const scraps = m.objectives.find((o) => o.id === M02.scraps);
    const last = m.objectives.find((o) => o.id === M02.last);
    expect(scraps).toMatchObject({ type: 'deliver', count: 2, at: 'drain_drop' });
    expect(last).toMatchObject({ type: 'deliver', at: 'drain_drop', after: [M02.hide] });
    expect(m.objectives.find((o) => o.id === M02.lid)).toMatchObject({ type: 'scripted', after: [M02.scraps] });
    expect(m.objectives.find((o) => o.id === M02.hide)).toMatchObject({ type: 'scripted', after: [M02.lid] });
    expect(SCRAPS).toHaveLength(3);
  });

  it('every anchor of the objectives, checkpoints and the cook exists in its region and lies in the kitchen', () => {
    for (const o of m.objectives) {
      if (o.type !== 'reach') continue;
      const table = o.region === 'den' ? DEN_ANCHORS : KITCHEN_ANCHORS;
      expect(table[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
    }
    expect(DEN_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(c.region).toBe('ramen_kitchen');
      expect(KITCHEN_ANCHORS[c.anchor], c.id).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const o of m.objectives) if (o.marker) expect(KITCHEN_ANCHORS[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    for (const s of SCRAPS) expect(KITCHEN_ANCHORS[s.anchor], s.id).toBeDefined();
    for (const s of SEARCH_SPOTS) {
      expect(s[0]).toBeGreaterThan(KITCHEN.x0);
      expect(s[0]).toBeLessThan(KITCHEN.x1);
    }
  });

  it('has 1 to 3 checkpoints, in order, three hidden cheese in the kitchen and the never detected optional', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    for (const c of m.cheese) {
      const at = c.at as [number, number, number];
      expect(c.region).toBe('ramen_kitchen');
      expect(at[0]).toBeGreaterThan(KITCHEN.x0);
      expect(at[0]).toBeLessThan(KITCHEN.x1);
      expect(at[2]).toBeGreaterThan(KITCHEN.z0);
      expect(at[2]).toBeLessThan(KITCHEN.z1);
    }
    expect(m.optional).toMatchObject({ kind: 'never_detected', text: 'Never fully detected' });
  });

  it('shows its optional goal on the results row with no trailing period (P2-116)', () => {
    const r = buildResults({
      missionId: 'M02', title: m.title, outcome: 'complete', stats: { timeSec: 300, detections: 0, customDone: [] },
      cheeseFound: [], cheeseTotal: 3, pickupValue: 2, optional: { ...m.optional!, text: 'Never fully detected.' }, objectives: { done: 8, total: 8 },
    });
    expect(r.optional?.text).toBe('Never fully detected');
    expect(goalLabel('Under 6:00. ')).toBe('Under 6:00');
    expect(goalLabel('Do not wake any pups')).toBe('Do not wake any pups');
  });

  it('holds the drain shut until the last scrap is in and closes the pipe after it', () => {
    const gate = m.travelGate!;
    const drain = { to: 'den', via: 'floor_drain', pos: [0, 0, 0] as [number, number, number] };
    const pipe = { to: 'ramen_kitchen', via: 'kitchen_pipe', pos: [0, 0, 0] as [number, number, number] };
    expect(gate(drain, { done: [M02.scraps, M02.hide], active: [M02.last] })).toBe(false);
    expect(gate(drain, { done: [M02.scraps, M02.hide, M02.last], active: [M02.drop] })).toBe(true);
    expect(gate(pipe, { done: [], active: [M02.pipe] })).toBe(true);
    expect(gate(pipe, { done: [M02.pipe], active: [M02.shadow] })).toBe(true); // the rat is still walking onto the link when the objective is done
    expect(gate(pipe, { done: [M02.last], active: [M02.drop] })).toBe(false);
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M02']?.steps.length).toBeGreaterThan(20);
  });
});

describe('M02 dialogue file', () => {
  const defs = new Map(defsFromFile(m02Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m02Dialogue);

  it('every trigger the director fires has dialogue behind it', () => {
    for (const t of ['start', 'beat:2', 'beat:3', 'beat:4', 'beat:5', 'event:scrap_picked', 'event:scrap_dropped', 'event:hid', 'event:cook_gave_up', 'event:detected', 'idle:30', 'idle:55', 'idle:75']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
    expect(defs.has('M02_end')).toBe(true); // played by the talk objective
  });
});
