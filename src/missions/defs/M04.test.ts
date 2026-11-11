import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m04Dialogue from '../../data/dialogue/M04.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN, KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { SG, SHOTENGAI_ANCHORS, TOBACCO_DROP } from '../../world/regions/shotengai/layout';
import { missionRewards } from '../../meta/rewards';
import { CAPSULE } from '../m04/capsule';
import { BEAT_OF, DROP_ID, M04 } from '../m04/data';
import { composeNoren, M04_COMPOSED } from '../m04/script';
import { validateObjectives } from '../runtime/graph';
import { CAPSULE_SEEN } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import { M04_MISSION } from './M04';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { den: DEN_ANCHORS, ramen_kitchen: KITCHEN_ANCHORS, shotengai: SHOTENGAI_ANCHORS };

describe('M04 def', () => {
  const m = M04_MISSION;
  const design = (missionsJson.missions as Array<{ id: string; start: string; end: string; beats: string[]; optional: string; reward: { cheese: number; rank: string } }>).find((x) => x.id === 'M04');

  it('is a valid objective graph: the five beats of missions.json in order, ending with Ginko at the noren', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop, M04.back, M04.end]);
    expect(design?.beats).toHaveLength(5);
    // Every objective belongs to a beat, the beats run 1 to 5 in order, and each beat has an objective.
    const beats = m.objectives.map((o) => BEAT_OF[o.id]);
    expect(beats).toEqual([1, 1, 2, 3, 4, 5, 5]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
  });

  it('matches missions.json: title, night rain present, start den.hatch, end shotengai.ramen_noren, reward 25 and rank runner', () => {
    const d = missionDesign('M04');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const back = m.objectives.find((o) => o.id === M04.back);
    expect(back && back.type === 'reach' ? `${back.region}.${back.anchor}` : null).toBe(design?.end);
    expect(m.reward).toBe(25);
    expect(m.reward).toBe(d?.reward);
    expect(missionRewards('M04')).toEqual({ unlocks: ['sunglasses', 'toothpick'], rank: 'runner' });
    expect(m.regions).toEqual(['den', 'ramen_kitchen', 'shotengai']);
  });

  it('the capsule: picked up in the kitchen (collect its item), delivered into the coin return (the arcade drop spot)', () => {
    expect(m.objectives.find((o) => o.id === M04.capsule)).toMatchObject({ type: 'collect', item: CAPSULE.itemId, region: 'ramen_kitchen' });
    expect(m.objectives.find((o) => o.id === M04.drop)).toMatchObject({ type: 'deliver', at: DROP_ID, item: CAPSULE.id, region: 'shotengai' });
    expect(TOBACCO_DROP.id).toBe(DROP_ID);
    // The vending row beat ends a step before the coin return, so the capsule can never go in before the drop objective.
    const row = m.objectives.find((o) => o.id === M04.row);
    const anchor = SHOTENGAI_ANCHORS[row && row.type === 'reach' ? row.anchor : '']?.pos ?? [0, 0, 0];
    const radius = row && row.type === 'reach' ? (row.radius ?? 0.25) : 0;
    expect(Math.hypot(TOBACCO_DROP.pos[0] - anchor[0], TOBACCO_DROP.pos[2] - anchor[2]) + TOBACCO_DROP.radius).toBeLessThan(radius);
  });

  it('every reach and checkpoint anchor exists in its region', () => {
    for (const o of m.objectives) {
      if (o.type !== 'reach') continue;
      expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
    }
    expect(DEN_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
  });

  it('has 1 to 3 checkpoints, three hidden cheese (kitchen and arcade) and the under 5:00 optional', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    for (const c of m.cheese) {
      const at = c.at as [number, number, number];
      if (c.region === 'ramen_kitchen') {
        expect(at[0]).toBeGreaterThan(KITCHEN.x0);
        expect(at[0]).toBeLessThan(KITCHEN.x1);
      } else {
        expect(c.region).toBe('shotengai');
        expect(at[0]).toBeGreaterThan(SG.x0);
        expect(at[0]).toBeLessThan(SG.mid);
        expect(Math.abs(at[2])).toBeLessThan(SG.front);
      }
    }
    expect(m.optional).toMatchObject({ kind: 'under_time', seconds: 300, text: 'Finish under 5:00' });
    expect(design?.optional).toBe('Finish under 5:00.');
  });

  it('the links: up the den pipe, no way back down the drain, the noren only with the capsule, never back from the arcade', () => {
    const gate = m.travelGate!;
    const link = (via: string, to: string) => ({ to, via, pos: [0, 0, 0] as [number, number, number] });
    const now = (carrying: string | null) => ({ done: [M04.pipe, M04.capsule], active: [M04.noren], carrying });
    expect(gate(link('kitchen_pipe', 'ramen_kitchen'), { done: [], active: [M04.pipe] })).toBe(true);
    expect(gate(link('floor_drain', 'den'), now(null))).toBe(false);
    expect(gate(link('noren_doorway', 'shotengai'), now(null))).toBe(false);
    expect(gate(link('noren_doorway', 'shotengai'), now('scrap_rind'))).toBe(false);
    expect(gate(link('noren_doorway', 'shotengai'), now(CAPSULE.id))).toBe(true);
    expect(gate(link('ramen_noren', 'ramen_kitchen'), now(null))).toBe(false);
  });

  it('the capsule rule: a capsule_seen mission event fails the run with reason capsule_seen; a plain detection does not', () => {
    const fails: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void fails.push(r), markOptional: () => undefined, playDialogue: () => undefined };
    m.onEvent?.({ type: 'detected', data: { by: 'officer' } }, api);
    expect(fails).toEqual([]);
    m.onEvent?.({ type: 'capsule_seen', data: { by: 'officer' } }, api);
    expect(fails).toEqual([CAPSULE_SEEN]);
    expect(CAPSULE_SEEN).toBe('capsule_seen');
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M04']?.steps.length).toBeGreaterThan(20);
  });
});

describe('M04 dialogue file', () => {
  const defs = new Map(defsFromFile(m04Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m04Dialogue);

  it('every trigger the director fires has dialogue behind it, and M04_end is the talk objective', () => {
    for (const t of ['start', 'beat:3', 'beat:4', 'beat:5', 'event:capsule_picked', 'event:capsule_too_big', 'event:loud_step', 'event:quiet_step', 'event:officer_passing', 'event:capsule_delivered', 'idle:40', 'idle:70']) {
      expect(trig[t]?.length, t).toBeGreaterThan(0);
      for (const id of trig[t] ?? []) expect(defs.has(id), `${t} -> ${id}`).toBe(true);
    }
    expect(M04_MISSION.objectives.find((o) => o.id === M04.end)).toMatchObject({ type: 'cutscene', cutscene: 'M04_outro' }); // P7-190: the end talk is the outro
  });

  it('the noren dialogue splits into the kitchen instruction and the arcade lines', () => {
    const [go, arcade] = composeNoren(m04Dialogue);
    expect(go?.id).toBe(M04_COMPOSED.go);
    expect(go?.lines.map((l) => l.id)).toEqual(['M04_090']);
    expect(arcade?.id).toBe(M04_COMPOSED.arcade);
    expect(arcade?.lines.map((l) => l.id)).toEqual(['M04_100', 'M04_110']);
  });
});
