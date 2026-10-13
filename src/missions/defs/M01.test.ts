import { describe, expect, it } from 'vitest';
import m01Dialogue from '../../data/dialogue/M01.json';
import missionsJson from '../../../harness/data/missions.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN, DEN_ANCHORS, NESTS, SHRINE } from '../../world/regions/den/layout';
import { validateObjectives } from '../runtime/graph';
import { M01_MISSION } from './M01';
import { missionDesign } from './index';
import { M01 } from '../m01/script';
import { SOLUTIONS } from '../solutions';

describe('M01 def', () => {
  const m = M01_MISSION;
  it('is a valid objective line with the five beats then the finale', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M01.move, M01.climb, M01.squeeze, M01.pipe, M01.pups, M01.end]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night rain present, reward 10, start spawn_nest, end at the hatch', () => {
    const d = missionDesign('M01');
    expect(d?.title).toBe(m.title);
    expect(d?.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(m.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(m.reward).toBe(d?.reward);
    expect(m.reward).toBe(10);
    expect(m.start).toEqual({ region: 'den', anchor: 'spawn_nest' });
    const last = m.objectives.filter((o) => o.type === 'reach').at(-1);
    expect(last && 'anchor' in last ? last.anchor : null).toBe('hatch');
  });

  it('every objective and checkpoint anchor exists in the den, in order', () => {
    for (const o of m.objectives) if (o.type === 'reach') expect(DEN_ANCHORS[o.anchor], o.id).toBeDefined();
    for (const c of m.checkpoints) {
      expect(DEN_ANCHORS[c.anchor], c.id).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
  });

  it('has three hidden cheese inside the chamber, apart from each other and from the pups', () => {
    expect(m.cheese).toHaveLength(3);
    for (const c of m.cheese) {
      const at = c.at as [number, number, number];
      expect(at[0]).toBeGreaterThan(DEN.x0);
      expect(at[0]).toBeLessThan(DEN.x1);
      expect(at[2]).toBeGreaterThan(DEN.z0);
      expect(at[2]).toBeLessThan(DEN.z1);
      // Not under a pup (they are solid), and sneak noise (28 cm) does not reach them from a nest centre.
      for (const n of NESTS.pups) expect(Math.hypot(at[0] - n.x, at[2] - n.z)).toBeGreaterThan(0.35);
    }
    // The shrine cheese lies on the dais.
    expect(m.cheese[0]?.at).toEqual([-2.3, SHRINE.h, -1.58]);
    expect(SHRINE.h).toBeCloseTo(0.7, 6);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
  });

  it('P2-066: missions.json keeps five beats and lists the new movement verbs, and the objectives name them', () => {
    const d = (missionsJson.missions as Array<{ id: string; beats: string[]; introduces: string[] }>).find((x) => x.id === 'M01');
    expect(d?.beats).toHaveLength(5);
    for (const v of ['double_jump', 'ledge_grab', 'roll', 'balance', 'rear_up', 'climb', 'sneak']) expect(d?.introduces, v).toContain(v);
    const text = (id: string): string => m.objectives.find((o) => o.id === id)?.text.toLowerCase() ?? '';
    expect(text(M01.climb)).toMatch(/jump again/);
    expect(text(M01.squeeze)).toMatch(/roll/);
    expect(text(M01.pipe)).toMatch(/balance/);
    expect(text(M01.pups)).toMatch(/rear up/);
  });

  it('the optional is "do not wake any pups" and reads detections', () => {
    expect(m.optional).toMatchObject({ kind: 'never_detected' });
    expect(m.optional?.text.toLowerCase()).toContain('pups');
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M01']?.steps.length).toBeGreaterThan(10);
  });
});

describe('M01 dialogue file', () => {
  const defs = new Map(defsFromFile(m01Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m01Dialogue);

  it('every trigger from the brief has dialogue behind it', () => {
    for (const t of ['start', 'beat:2', 'beat:3', 'beat:4', 'beat:5', 'event:reached_shrine', 'event:pup_stirred', 'event:pup_woke', 'event:no_pups_woken', 'event:fell', 'idle:25', 'idle:40', 'end', 'ai:idle', 'ai:suspicious', 'event:ladder_ledge', 'event:pipe_balance', 'event:dais_drop', 'event:rear_pups']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
  });

  it('pup barks are voiced by "pup" (the file numbers them pup1 and pup2) and every line has text', () => {
    const bark = defs.get('M01_b03');
    expect(bark?.lines).toHaveLength(1);
    expect(bark?.lines[0]?.speaker).toBe('pup');
    for (const d of defs.values()) for (const l of d.lines) expect(l.text.length, d.id).toBeGreaterThan(0);
  });
});
