import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional, optionalRowState } from '../runtime/results';
import { BEAT_OF, CAMP_SPAWNS, GRUNT_IDS, KEEP, LEDGER_PROP, M33, NO_TAKEDOWN } from '../m33/data';
import { M33_LINE_OBJECTIVES } from '../m33/script';
import { M33_MISSION } from './M33';
import { missionDesign } from './index';

interface RawM33 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  regions: string[];
  enemies: string[];
  optional: string;
  time: string;
  weather: string;
  era: string;
  play_as: string;
  reward: { cheese: number; unlocks?: string[] };
}

describe('M33 def (P5-014)', () => {
  const m = M33_MISSION;
  const design = (missionsJson.missions as unknown as RawM33[]).find((x) => x.id === 'M33');

  it('matches missions.json: the grate to current_channel, night, clear, present, Haru, the storm drains only', () => {
    expect(design).toBeDefined();
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design!.start);
    const spot = m.spots?.find((s) => s.objective === M33.home);
    expect(`${spot?.region}.${spot?.at}`).toBe(design!.end);
    expect(m.variant).toEqual({ time: design!.time, weather: design!.weather, era: design!.era });
    expect(m.playAs).toBe(design!.play_as);
    expect(m.regions).toEqual(design!.regions);
    expect(m.reward).toBe(design!.reward.cheese);
    expect(design!.reward.unlocks).toContain('bottlecap_shield');
    expect(missionDesign('M33')?.title).toBe(m.title);
    expect(m.travelGate?.({ to: 'back_alley', via: 'entrance_grate' } as never, { done: [], active: [] })).toBe(false);
  });

  it('is a valid objective graph carrying all five beats in order, with Denki in person at the grate and the shield lent', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(design?.beats).toHaveLength(5);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 2, 2, 2, 3, 4, 4, 5, 5]);
    expect(m.gadget).toBe('bottlecap_shield');
    expect(m.cast?.[0]).toMatchObject({ who: 'denki', region: 'storm_drains', during: [M33.brief, M33.tunnel] });
    expect(m.holdCarry).toEqual([LEDGER_PROP]);
    // The home step's hint says the wide way (the bulky carry).
    expect(m.objectives.find((o) => o.id === M33.home)?.hint).toMatch(/wide way/);
  });

  it('six Dobu-kai rats (missions.json enemies): the two pairs, Gori and the watch post (a grunt on lookout)', () => {
    expect(CAMP_SPAWNS).toHaveLength(design!.enemies.filter((e) => e === 'dobu_grunt').length);
    expect(GRUNT_IDS).toHaveLength(5);
    expect(CAMP_SPAWNS.filter((s) => s.kind === 'sentry')).toHaveLength(1);
  });

  it('three checkpoints in route order (the gate, the ledger room, the channel head) and three cheese', () => {
    expect(m.checkpoints.map((c) => c.anchor)).toEqual(['fort_door', 'ledger_room', 'fort_channel_bank']);
    const order = m.objectives.map((o) => o.id);
    let last = -1;
    for (const c of m.checkpoints) {
      const i = Math.max(...c.done.map((d) => order.indexOf(d)));
      expect(i, c.id).toBeGreaterThan(last);
      last = i;
    }
    expect(m.cheese).toHaveLength(3);
  });

  it('every dialogue that may start is tied to real objectives', () => {
    const ids = new Set(m.objectives.map((o) => o.id));
    for (const [d, objs] of Object.entries(M33_LINE_OBJECTIVES)) for (const o of objs) expect(ids.has(o), `${d} ${o}`).toBe(true);
  });

  it('the optional "No takedowns": done when marked, lost on the HUD once a takedown was kept', () => {
    expect(m.optional).toMatchObject({ id: NO_TAKEDOWN.id, kind: 'custom', lostKey: KEEP.takedown });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [NO_TAKEDOWN.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    expect(optionalRowState(m.optional!, { elapsed: 10, detections: 0, customDone: [], kept: [KEEP.takedown] })).toBe('lost');
  });

  it('the first completion pays 55 cheese and the bottle-cap shield', () => {
    const r = applyRun(defaultSave(), { missionId: 'M33', timeSec: 230, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [NO_TAKEDOWN.id], reward: m.reward, pickupValue: 5, buffUsed: false });
    expect(r.gained).toBeGreaterThanOrEqual(55);
    expect(r.rewards.unlocked).toContain('bottlecap_shield');
    expect(r.save.gadgets.owned).toContain('bottlecap_shield');
  });
});
