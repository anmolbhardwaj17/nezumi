import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import itemsJson from '../../../harness/data/items.json';
import m18Dialogue from '../../data/dialogue/M18.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { ROOF_PARTS, SHOTENGAI_ANCHORS, WALKWAY, WORKER_LANE } from '../../world/regions/shotengai/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { BEAT_OF, COIL_DECK, EV, GATE_EV, M18, NO_FALLS, PART_IDS, PARTS, WORKER_SPAWN } from '../m18/data';
import { FELL_OFF, SWEPT } from '../runtime/retry';
import { composeFinale, composeOpening, OPEN_ID } from '../m18/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M18_MISSION } from './M18';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { back_alley: BACK_ALLEY_ANCHORS, shotengai: SHOTENGAI_ANCHORS };

interface RawM18 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  reward: { cheese: number; unlocks: string[]; parts: string[] };
}

describe('M18 def (P3-034)', () => {
  const m = M18_MISSION;
  const design = (missionsJson.missions as unknown as RawM18[]).find((x) => x.id === 'M18');

  it('is a valid objective graph: the hook, the zip line, up to the roof, the parts, back to Denki, the end talk', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M18.hook, M18.zip, M18.roof, M18.parts, M18.back, M18.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 1, 2, 3, 4, 4]);
    expect(m.objectives.find((o) => o.id === M18.end)).toMatchObject({ type: 'cutscene', cutscene: 'M18_outro', region: 'shotengai' }); // P7-190
  });

  it('matches missions.json: title, night heavy rain present, start back_alley.denki_vent, end shotengai.roof_end, the regions, reward 35', () => {
    const d = missionDesign('M18');
    expect(d?.title).toBe(m.title);
    // P4-056: heavy rain floods the alley floor (the gate under the course).
    expect(m.variant).toEqual({ time: 'night', weather: 'heavy_rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const back = m.objectives.find((o) => o.id === M18.back);
    expect(back && back.type === 'reach' ? `${back.region}.${back.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(35);
    expect(m.reward).toBe(d?.reward);
    expect(design?.reward.unlocks).toEqual(['thread_line']);
    expect(design?.moved_in.unlocks).toEqual(['hachimaki']);
    // Denki's Thread-Line is in the slot for the whole run (lent), owned only with the reward.
    expect(m.gadget).toBe('thread_line');
  });

  it('every anchor exists in its region; every scripted objective has a spot', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    const scripted = m.objectives.filter((o) => o.type === 'scripted').map((o) => o.id);
    expect((m.spots ?? []).map((s) => s.objective).sort()).toEqual([...scripted].sort());
  });

  it('a checkpoint before and after every swing or ride (P4-056), three hidden cheese and the no falls optional (custom)', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_ac4', 'cp_ac5', 'cp_course', 'cp_roof', 'cp_part1', 'cp_part2']);
    expect(m.checkpoints.filter((c) => c.zone).map((c) => c.zone)).toEqual(['cp_ac4', 'cp_part1', 'cp_part2']);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('No falls.');
    expect(m.optional).toMatchObject({ id: NO_FALLS.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [NO_FALLS.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: NO_FALLS.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([NO_FALLS.id]);
  });

  it('the maintenance worker (missions.json enemies) walks the walkway only, between two lamps, with his headlamp', () => {
    expect([WORKER_SPAWN.archetype]).toEqual(design?.enemies);
    expect(WORKER_SPAWN.flashlight).toBe(true);
    expect(WORKER_SPAWN.mode).toBe('pingpong');
    expect(WORKER_SPAWN.route?.every((r) => typeof r !== 'string' && typeof r.work === 'object' && r.work.kind === 'lamp')).toBe(true);
    const lane = WORKER_SPAWN.walkway as Array<[number, number, number]>;
    expect(lane).toHaveLength(2);
    for (const p of lane) expect(p[1]).toBe(WALKWAY.top);
    for (const p of WORKER_LANE) expect(p[0] > lane[0]![0] && p[0] < lane[1]![0]).toBe(true);
    expect(m.carriedLights).toEqual(['shotengai']);
  });

  it('the three parts are missions.json reward.parts (credited by the runtime) and items.json parts', () => {
    expect(PART_IDS.map((k) => PARTS[k].part).sort()).toEqual([...(design?.reward.parts ?? [])].sort());
    const parts = new Set((itemsJson as { parts: string[] }).parts);
    for (const k of PART_IDS) expect(parts.has(PARTS[k].part), k).toBe(true);
    // The spring and the LED bead are off the walkway: out over the arcade (a swing) or up by its hook (a climb), never in
    // reach from the deck. P4-056: the wire coil lies on the deck (fewer hooks in a row), east of the worker's round.
    for (const k of ['spring', 'led'] as const) {
      const it = ROOF_PARTS[k].item;
      expect(it[2] > WALKWAY.z1 + 0.6 || it[1] > WALKWAY.top + 1.4, k).toBe(true);
    }
    expect(COIL_DECK[1]).toBe(WALKWAY.top);
    expect(COIL_DECK[2] > WALKWAY.z0 && COIL_DECK[2] < WALKWAY.z1).toBe(true);
    expect(COIL_DECK[0]).toBeGreaterThan(WORKER_LANE[WORKER_LANE.length - 1]![0] + 1.5);
  });

  it('the final objective is on the roof, far from the start (P4-056: no walk back to the vent)', () => {
    const back = m.objectives.find((o) => o.id === M18.back);
    expect(back && back.type === 'reach' ? [back.region, back.anchor] : null).toEqual(['shotengai', 'roof_end']);
    expect(m.start).toEqual({ region: 'back_alley', anchor: 'denki_vent' });
    expect(m.objectives.find((o) => o.id === M18.end)?.region).toBe('shotengai');
  });

  it('the swept and fell off events fail the run (back to the last checkpoint); links: out to the arcade once the course is done, nothing else', () => {
    const fails: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void fails.push(r), markOptional: () => undefined, playDialogue: () => undefined };
    m.onEvent?.({ type: GATE_EV.swept }, api);
    m.onEvent?.({ type: GATE_EV.fellOff }, api);
    expect(fails).toEqual([SWEPT, FELL_OFF]);
    const gate = m.travelGate!;
    const out = { to: 'shotengai', via: 'arcade_back', pos: [0.62, 0.2, 0.05] as [number, number, number] };
    const back = { to: 'back_alley', via: 'alley_mouth', pos: [18.2, 0, 4.3] as [number, number, number] };
    expect(gate(out, { done: [M18.hook], active: [M18.zip] })).toBe(false);
    expect(gate(out, { done: [M18.hook, M18.zip], active: [M18.roof] })).toBe(true);
    expect(gate(back, { done: [M18.hook, M18.zip, M18.roof, M18.parts], active: [M18.back] })).toBe(false);
    for (const via of ['kitchen_back_door', 'drain_entrance', 'roof_ladder', 'ramen_noren', 'pachinko_entrance', 'roof_walkway']) expect(gate({ to: 'x', via, pos: [0, 0, 0] }, { done: [M18.hook, M18.zip, M18.roof, M18.parts], active: [M18.back] }), via).toBe(false);
  });

  it('the reward: a first completion pays 35, owns and equips the Thread-Line, puts the hachimaki in the shop and the parts in the save', () => {
    const r = applyRun(defaultSave(), { missionId: 'M18', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [NO_FALLS.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['thread_line', 'hachimaki']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(35);
    expect(r.save.gadgets.owned).toContain('thread_line');
    expect(r.save.gadgets.equipped).toBe('thread_line');
    expect(r.save.parts).toMatchObject({ spring: 1, led_bead: 1, wire_coil: 1 });
  });

  it('has a solution script that throws the Thread-Line at two hooks or more and rides the zip line, with input only', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M18']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    const hooks = new Set(steps.flatMap((s) => (s.kind === 'hookSwing' ? [s.hook] : [])));
    // P4-056: fewer hooks in a row (the wire coil is picked up off the walkway).
    expect([...hooks].sort()).toEqual(['hook_ac_s', 'hook_roof_led', 'hook_roof_spring']);
    expect(steps.some((s) => s.kind === 'zipRide' && s.line === 'laundry_zip')).toBe(true);
    // Named routes: the back alley's C (the course), the arcade's E (the ladder).
    expect(steps.some((s) => s.kind === 'climb')).toBe(true);
  });
});

describe('M18 dialogue file', () => {
  const defs = new Map(defsFromFile(m18Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m18Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV, the parts, the optional) or the AI (detected). */
  const RAISED = new Set<string>([...(Object.values(EV) as unknown[]).filter((v): v is string => typeof v === 'string'), ...PART_IDS.map((k) => PARTS[k].event), NO_FALLS.id, 'detected']);

  it('every event trigger in the file is one the script or the AI really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(12);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    // idle:30 and idle:55 are the worker's two mutters (barks) on the roof, idle:35 Denki's nudge.
    expect(other.sort()).toEqual(['beat:1', 'beat:2', 'beat:3', 'beat:4', 'end', 'idle:30', 'idle:35', 'idle:55', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m18Dialogue.barks ?? []).some((b) => b.id === id), id).toBe(true);
  });

  it('the opening before the explanation; the end talk with the hachimaki, "No falls!" first only when earned', () => {
    const open = composeOpening(m18Dialogue);
    expect(open.id).toBe(OPEN_ID);
    expect(open.lines.map((l) => l.id)).toEqual(['M18_010', 'M18_020', 'M18_030', 'M18_040', 'M18_050', 'M18_055']);
    // P7-210: trimmed so the outro runs 20 s or less (outroLength.test.ts).
    expect(composeFinale(m18Dialogue, false).lines.map((l) => l.id)).toEqual(['M18_230', 'M18_240', 'M18_250']);
    expect(composeFinale(m18Dialogue, true).lines.map((l) => l.id)).toEqual(['M18_280', 'M18_230', 'M18_250']);
  });
});
