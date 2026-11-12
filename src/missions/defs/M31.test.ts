import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m31Dialogue from '../../data/dialogue/M31.json';
import { triggersOf } from '../../narrative/dialogueData';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { REACH_ANCHORS, REACH_FLOWS } from '../../world/regions/storm_drains/reachLayout';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { BEAT_OF, EV, GATE_MOUTH, GATE_TUNNEL, gateMarker, M31, onNorthQuay } from '../m31/data';
import { AgainstJudge, composeFinale, flowAt, M31_LINE_OBJECTIVES } from '../m31/script';
import { M31_MISSION } from './M31';
import { missionDesign } from './index';

interface RawM31 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  regions: string[];
  optional: string;
  time: string;
  weather: string;
  era: string;
  play_as: string;
  reward: { cheese: number; unlocks?: string[]; ingredients?: string[] };
}

const A = { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS } as Record<string, { pos: [number, number, number] }>;

describe('M31 def (P5-010)', () => {
  const m = M31_MISSION;
  const design = (missionsJson.missions as unknown as RawM31[]).find((x) => x.id === 'M31');

  it('matches missions.json: start and end at the grate, night, clear, present, Haru, the storm drains only', () => {
    expect(design).toBeDefined();
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design!.start);
    const home = m.objectives.find((o) => o.id === M31.home);
    expect(home?.type).toBe('reach');
    expect(`${home?.region}.${home && 'anchor' in home ? home.anchor : ''}`).toBe(design!.end);
    expect(m.variant).toEqual({ time: design!.time, weather: design!.weather, era: design!.era });
    expect(m.playAs).toBe(design!.play_as);
    expect(m.regions).toEqual(design!.regions);
    expect(m.reward).toBe(design!.reward.cheese);
    expect(missionDesign('M31')?.title).toBe(m.title);
    expect(m.optional).toMatchObject({ kind: 'never_detected', text: 'Never detected' });
    expect(m.travelGate?.({ to: 'back_alley', via: 'entrance_grate' } as never, { done: [], active: [] })).toBe(false);
  });

  it('is a valid objective graph carrying all five beats in order', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(design?.beats).toHaveLength(5);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 1, 2, 3, 4, 5, 5]);
    // The message is the objective, not the capsule (M23 found the capsule empty).
    const msg = m.objectives.find((o) => o.id === M31.message);
    expect(msg?.text).toMatch(/message/);
    for (const o of m.objectives) expect(`${o.text} ${o.hint ?? ''}`).not.toMatch(/capsule/i);
  });

  it('checkpoints after the first raft crossing and after the stash, on anchors that exist', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_raft', 'cp_stash']);
    expect(m.checkpoints[0]?.done).toEqual([M31.gate, M31.canal]);
    expect(m.checkpoints[1]?.done).toContain(M31.eel);
    for (const c of m.checkpoints) {
      expect(A[c.anchor], c.anchor).toBeDefined();
      expect(A[c.face ?? ''], c.face).toBeDefined();
    }
    expect(m.cheese).toHaveLength(3);
  });

  it('every dialogue trigger is one the script raises (the renamed P5-001 placeholders included)', () => {
    const raised = new Set([...Object.values(EV), 'got_message']);
    const triggers = Object.keys(triggersOf(m31Dialogue));
    for (const t of triggers) {
      if (!t.startsWith('event:')) {
        expect(['start', 'end', 'beat:2', 'beat:3', 'beat:5', 'idle:30', 'idle:60']).toContain(t);
        continue;
      }
      expect(raised.has(t.slice('event:'.length)), t).toBe(true);
    }
    for (const old of ['current_first', 'floating_platform', 'platform_sink', 'lamp_flicker', 'pipe_balance', 'wall_kick_hint', 'lamp_swing']) expect(triggers).not.toContain(`event:${old}`);
    // Every dialogue of the file (and the composed finale) has the objectives it may start in.
    for (const id of Object.keys((m31Dialogue as { dialogues: Record<string, unknown> }).dialogues)) expect(M31_LINE_OBJECTIVES[id], id).toBeDefined();
  });

  it('the end talk is the same seen or never seen (P7-211: the bonus line M31_280 is cut to keep the outro under 20 s)', () => {
    const seen = composeFinale(m31Dialogue, false).lines.map((l) => l.id);
    const never = composeFinale(m31Dialogue, true).lines.map((l) => l.id);
    expect(seen).toEqual(['M31_210', 'M31_220', 'M31_230']);
    expect(never).toEqual(seen);
  });

  it('never detected is decided by the run\'s detections; the reward teaches the eel skewer and stores the eel scrap', () => {
    expect(evaluateOptional(m.optional, { timeSec: 200, detections: 0, customDone: [] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 200, detections: 1, customDone: [] })).toBe(false);
    const after = applyRun(defaultSave(), { missionId: 'M31', timeSec: 200, detections: 0, grade: 'S', cheeseFound: [], optionalDone: ['never_detected'], reward: 50, pickupValue: 5, buffUsed: false }).save;
    expect(after.dishes).toContain('eel_skewer');
    expect(after.ingredients['eel_scrap']).toBe(1);
    expect(design?.reward.unlocks).toContain('eel_skewer');
  });
});

describe('M31 junk gate marker (P5-048)', () => {
  const grate = A.entrance_grate!.pos;
  const quay = A.reach_quay!.pos;
  it('points at the squeeze\'s chamber mouth from the chamber on the gate step, then lets the reach target back', () => {
    const m = gateMarker(M31.gate, grate);
    expect(m?.[0]).toBeCloseTo(GATE_MOUTH[0]);
    expect(m?.[2]).toBeCloseTo(GATE_MOUTH[2]);
    // The mouth is at the ring ledge's east end, by the junk wall: a rat there is a step from the squeeze.
    expect(A.gate_mouth!.pos).toEqual(GATE_MOUTH);
    // In the squeeze and up the tunnel: the objective's own target (reach_quay).
    expect(gateMarker(M31.gate, [0.7, GATE_MOUTH[1], GATE_MOUTH[2] - 0.3])).toBeNull();
    expect(gateMarker(M31.gate, quay)).toBeNull();
  });
  it('points at the squeeze\'s tunnel mouth from the reach on the home step, then lets the grate back', () => {
    const m = gateMarker(M31.home, quay);
    expect(m?.[2]).toBeCloseTo(GATE_TUNNEL[2]);
    expect(gateMarker(M31.home, A.current_channel!.pos)?.[2]).toBeCloseTo(GATE_TUNNEL[2]);
    expect(gateMarker(M31.home, grate)).toBeNull();
    expect(gateMarker(M31.home, [0.68, GATE_TUNNEL[1], GATE_MOUTH[2] - 0.2])).toBeNull();
  });
  it('is off on every other step', () => {
    for (const id of [M31.canal, M31.camp, M31.message, M31.eel, M31.end, null]) {
      expect(gateMarker(id, grate)).toBeNull();
      expect(gateMarker(id, quay)).toBeNull();
    }
  });
});

describe('M31 script judges (P5-010)', () => {
  it('the canal head runs 0.8 m/s (the m31_current zone)', () => {
    expect(flowAt([0, 0.04, -13.5])?.speed).toBe(0.8);
    expect(flowAt([0, 0.04, -8])?.speed).toBe(0.45);
    expect(REACH_FLOWS.some((f) => f.speed === 0.8)).toBe(true);
  });

  it('the north quay ends the canal step, the canal and the bank do not', () => {
    expect(onNorthQuay([0.42, 0.14, -14.12])).toBe(true);
    expect(onNorthQuay([0.42, 0.04, -13.8])).toBe(false);
    expect(onNorthQuay([-1.5, 0.14, -10])).toBe(false);
  });

  it('swimming against a current is told from drifting with it and swimming across it', () => {
    const run = (vz: number, vx = 0): boolean => {
      const j = new AgainstJudge();
      let hit = false;
      for (let i = 0; i <= 120; i++) {
        const t = i / 60;
        hit = j.step(t, [vx * t, 0.04, -13.5 + vz * t], true) || hit;
      }
      return hit;
    };
    // Against the 0.8 m/s head: carried back at 0.25 m/s (south is +z).
    expect(run(0.25)).toBe(true);
    // Drifting with it, or swimming with it.
    expect(run(0.8)).toBe(false);
    expect(run(1.3)).toBe(false);
    // Across it (carried south at the current's speed while paddling east).
    expect(run(0.8, 0.5)).toBe(false);
    // Out of the water: never.
    const j = new AgainstJudge();
    expect(j.step(0, [0, 0.14, -13.5], false) || j.step(2, [0, 0.14, -13.5], false)).toBe(false);
  });
});
