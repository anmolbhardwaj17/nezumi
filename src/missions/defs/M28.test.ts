import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m28Dialogue from '../../data/dialogue/M28.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DEN_ANCHORS, DEN_FLOOD, SHRINE } from '../../world/regions/den/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { playAsOf } from '../../meta/loadout';
import { BEAT_OF, BOARDS, CLOCK_SECONDS, DRAIN, END_LINES, EV, FLOOD_CUTSCENE, FLOOD_SPARE, floodLevel, LAST_PUP_AT, M28, PUP_PREFIX, PUP_SPOTS, RETRY_LEFT, SHRINE_DELIVER, SHRINE_TOP, SPARE_LINE } from '../m28/data';
import { boardCollider, boardTopAt } from '../m28/boards';
import { withSpareLine } from '../m28/script';
import floodCut from '../../data/cutscenes/M28_flood.json';
import { parseCutscene, validateCutscene } from '../../narrative/cutscene';
import { BACK_ALLEY_ANCHORS, BACK_ALLEY_PAST_ANCHORS } from '../../world/regions/back_alley/layout';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { failToast, WATER_TOOK } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M28_MISSION } from './M28';
import { missionDesign } from './index';

interface RawM28 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; introduces: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  play_as: string;
  era: string;
  time: string;
  weather: string;
  reward: { cheese: number; unlocks?: string[] };
}

const A = DEN_ANCHORS as Record<string, { pos: [number, number, number] }>;

describe('M28 def (P4-032)', () => {
  const m = M28_MISSION;
  const design = (missionsJson.missions as unknown as RawM28[]).find((x) => x.id === 'M28');

  it('is a valid objective graph carrying all four beats and the moved in timer', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M28.pup1, M28.pup2, M28.pup3, M28.drain, M28.last, M28.end, M28.flood]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([2, 2, 2, 3, 4, 4, 1]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4]));
    // Four pups set down one at a time at the shrine dais (three in beat 2, the last in beat 4).
    for (const id of [M28.pup1, M28.pup2, M28.pup3, M28.last]) expect(m.objectives.find((o) => o.id === id)).toMatchObject({ type: 'deliver', at: SHRINE_DELIVER, marker: 'shrine', region: 'den' });
    expect(PUP_SPOTS).toHaveLength(4);
    expect(m.objectives.find((o) => o.id === M28.drain)).toMatchObject({ type: 'scripted', marker: 'm28_drain' });
    expect(m.objectives.find((o) => o.id === M28.end)).toMatchObject({ type: 'cutscene', cutscene: FLOOD_CUTSCENE, region: 'den' });
    // Moved in from M06: the first mission timer, failing "The water took them", with no restart loop.
    expect(design?.moved_in).toMatchObject({ from: ['M06'], introduces: ['timer'] });
    expect(m.objectives.find((o) => o.id === M28.flood)).toMatchObject({ type: 'timer', seconds: DEN_FLOOD.over, onExpire: 'fail', failReason: WATER_TOOK, retryLeft: RETRY_LEFT });
    expect(failToast(WATER_TOOK)).toBe('The water took them');
    // The tracker shows a pup objective (the clock beside it), never the timer alone while one is active.
    expect(m.objectives.findIndex((o) => o.id === M28.flood)).toBe(m.objectives.length - 1);
  });

  it('matches missions.json: title, night storm past, young Tetsu, start spawn_nest, end shrine, regions, reward 40', () => {
    const d = missionDesign('M28');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'storm', era: 'past' });
    expect(d?.variant).toEqual(m.variant);
    expect(design).toMatchObject({ time: 'night', weather: 'storm', era: 'past', play_as: 'young_tetsu' });
    expect(m.playAs).toBe('young_tetsu');
    expect(playAsOf(m, d)).toBe('young_tetsu');
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    expect(design?.end).toBe('den.shrine');
    expect(m.objectives.find((o) => o.id === M28.last)).toMatchObject({ marker: 'shrine' });
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(40);
    expect(m.reward).toBe(d?.reward);
    expect(design?.reward.unlocks ?? []).toEqual([]);
    expect(design?.enemies).toEqual(['dogcatcher']);
  });

  it('every anchor exists in the den; every checkpoint faces a real place and has its clock; the spot names its objective', () => {
    for (const o of m.objectives) if (o.marker) expect(A[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    for (const c of m.checkpoints) {
      expect(A[c.anchor], c.id).toBeDefined();
      if (c.face) expect(A[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
      expect(c.clock ?? 0).toBeGreaterThan(0);
      expect(c.clock ?? 0).toBeLessThan(CLOCK_SECONDS - RETRY_LEFT);
    }
    expect(m.spots).toEqual([expect.objectContaining({ objective: M28.drain, region: 'den', at: 'm28_drain' })]);
    expect(A['m28_drain']?.pos[2]).toBeCloseTo(DRAIN.at[2], 3);
  });

  it('three hidden cheese, the spare optional, the reward and the links held shut', () => {
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Save the pups with 30 s to spare.');
    expect(m.optional).toMatchObject({ id: FLOOD_SPARE.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 200, detections: 0, customDone: [FLOOD_SPARE.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 200, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: FLOOD_SPARE.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([FLOOD_SPARE.id]);
    const r = applyRun(defaultSave(), { missionId: 'M28', timeSec: 200, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [FLOOD_SPARE.id], reward: m.reward, pickupValue: 0 });
    expect(r.save.cheese).toBeGreaterThanOrEqual(40);
    // The drain's mouth leads to the alley, but no link opens in the run.
    expect(m.travelGate?.({ to: 'back_alley', via: 'drain_exit', pos: [0, 0, 0] }, { done: [], active: [M28.drain] })).toBe(false);
  });

  it('the flood: 0 to 0.45 m over the 4:30 clock; the drain current outruns the sprint swim; the last pup lies north of it', () => {
    expect(floodLevel(0)).toBe(0);
    expect(floodLevel(CLOCK_SECONDS / 2)).toBeCloseTo(DEN_FLOOD.to / 2, 6);
    expect(floodLevel(CLOCK_SECONDS + 10)).toBeCloseTo(DEN_FLOOD.to, 6);
    expect(DRAIN.strength).toBeGreaterThan(0.8);
    expect(LAST_PUP_AT[2]).toBeLessThan(DRAIN.box.min[1]);
    for (const p of PUP_SPOTS) expect(p.id.startsWith(PUP_PREFIX)).toBe(true);
    // The deliver spot is on the dais top.
    expect(SHRINE_TOP[1]).toBe(SHRINE.h);
  });

  it('the flood boards: ramps under the 45 degree climb limit, their heads flush with the tops they lead to, solid underneath', () => {
    for (const b of BOARDS) {
      const run = Math.hypot(b.to[0] - b.from[0], b.to[2] - b.from[2]);
      const deg = (Math.atan2(b.to[1] - b.from[1], run) * 180) / Math.PI;
      expect(deg, b.id).toBeGreaterThan(20);
      expect(deg, b.id).toBeLessThan(40);
      expect(boardTopAt(b, run)).toBeCloseTo(b.to[1], 6);
      expect(boardTopAt(b, 0)).toBeCloseTo(0, 6);
      const c = boardCollider(b);
      expect(c.shape).toBe('convex');
      if (c.shape === 'convex') {
        const ys = c.points.filter((_, i) => i % 3 === 1);
        expect(Math.min(...ys)).toBeCloseTo(0, 6);
        expect(Math.max(...ys)).toBeCloseTo(b.to[1], 6);
      }
    }
    // Every flood over the dais, the chest and the pantry: each board's head is above the 0.45 m water.
    expect(Math.min(...BOARDS.map((b) => b.to[1]))).toBeGreaterThan(DEN_FLOOD.to);
  });

  it('has an input only solution: four pups set down, the pantry shelf run, the drain, a still per beat', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M28']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.filter((s) => s.kind === 'interact' && s.focus === SHRINE_DELIVER).length).toBe(4);
    // The pantry shelf run (P2-066 route 1): jumps between the pantry and the jar shelves.
    expect(steps.filter((s) => s.kind === 'jump').length).toBeGreaterThanOrEqual(2);
    const shotNames = steps.flatMap((s) => (s.kind === 'shot' ? [s.name] : []));
    for (let b = 1; b <= 4; b++) expect(shotNames.some((n) => n.startsWith(`m28_beat${b}_`)), `beat ${b} shot`).toBe(true);
  });
});

describe('M28 dialogue file', () => {
  const defs = new Map(defsFromFile(m28Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m28Dialogue);
  /** Every event the file listens for, as the script raises it (EV). */
  const RAISED = new Set<string>([...(Object.values(EV) as unknown[]).filter((v): v is string => typeof v === 'string'), EV.pupSaved(1), EV.pupSaved(2), EV.pupSaved(3)]);

  it('every event trigger in the file is one the script really raises, and the writer lists it', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(15);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:1', 'beat:4', 'end', 'idle:15', 'idle:20', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || id.startsWith('M28_b'), id).toBe(true);
    for (const e of events) expect(Object.keys((m28Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('P4-033: the flood scene is the past den and alley in the storm, every line in M28.json, every anchor real', () => {
    const c = parseCutscene(floodCut);
    expect(c?.id).toBe(FLOOD_CUTSCENE);
    if (!c) return;
    expect(validateCutscene(c)).toEqual([]);
    expect(c.freeRegions).toBe(true);
    expect(c.variant).toMatchObject({ time: 'night', weather: 'storm', era: 'past' });
    const lines = c.shots.flatMap((s) => s.lines ?? []);
    // The basket's lines in order, then old Tetsu's closing narration (the end talk is gone: the scene ends the mission).
    expect(lines).toEqual(['M28_146', 'M28_150', 'M28_160', 'M28_170', 'M28_175', ...END_LINES]);
    const all = new Set([...defs.values()].flatMap((d) => d.lines.map((l) => l.id)));
    for (const id of [...lines, SPARE_LINE]) expect(all.has(id), id).toBe(true);
    const regions = c.shots.map((s) => s.place?.region);
    expect(regions).toEqual(['den', 'back_alley', 'back_alley', 'back_alley', 'back_alley', 'den', 'den']);
    for (const s of c.shots) expect(s.place?.variant ?? c.variant, s.id).toMatchObject({ era: 'past' });
    const alley = { ...BACK_ALLEY_ANCHORS, ...BACK_ALLEY_PAST_ANCHORS } as Record<string, unknown>;
    const den = DEN_ANCHORS as Record<string, unknown>;
    for (const s of c.shots) {
      const anchors = s.place?.region === 'den' ? den : alley;
      if (s.place?.anchor) expect(anchors[s.place.anchor], `${s.id} ${s.place.anchor}`).toBeDefined();
      for (const a of s.actors ?? []) if (a.anchor) expect(anchors[a.anchor], `${s.id} ${a.who} ${a.anchor}`).toBeDefined();
    }
    // The dogcatcher is a cast human (the Chapter 3 humans' archetype).
    expect(c.shots.flatMap((s) => s.actors ?? []).some((a) => a.do === 'human' && a.archetype === 'dogcatcher')).toBe(true);
  });

  it('P4-033: the spare line goes in before the closing narration only when the run earned it (a per run edit)', () => {
    const c = parseCutscene(floodCut);
    if (!c) throw new Error('no cutscene');
    const lines = (d: typeof c): string[] => d.shots.flatMap((s) => s.lines ?? []);
    const plain = lines(c);
    expect(plain).not.toContain(SPARE_LINE);
    const spare = lines(withSpareLine(c));
    expect(spare).toEqual(['M28_146', 'M28_150', 'M28_160', 'M28_170', 'M28_175', SPARE_LINE, ...END_LINES]);
    // Idempotent: a second edit adds nothing.
    expect(lines(withSpareLine(withSpareLine(c)))).toEqual(spare);
  });

  it('no player facing line uses an em dash', () => {
    for (const d of defs.values()) for (const l of d.lines) expect(l.text.includes('—'), l.id).toBe(false);
    for (const o of M28_MISSION.objectives) expect(`${o.text} ${o.hint ?? ''}`.includes('—'), o.id).toBe(false);
  });
});
