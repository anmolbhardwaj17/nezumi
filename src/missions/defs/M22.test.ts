import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m22Dialogue from '../../data/dialogue/M22.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import { isChapterStart } from '../../data/chapters';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { BEAT_OF, CROW_C, EV, M22, NO_CROW_HIT, overRoof, SHINIES, SHINY_IDS } from '../m22/data';
import { composeFinale } from '../m22/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M22_MISSION } from './M22';
import { missionDesign } from './index';

interface RawM22 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  play_as: string;
  reward: { cheese: number; ingredients: string[] };
}

const A = ROOFTOPS_ANCHORS as Record<string, { pos: [number, number, number] }>;

describe('M22 def (P4-027)', () => {
  const m = M22_MISSION;
  const design = (missionsJson.missions as unknown as RawM22[]).find((x) => x.id === 'M22');

  it('is a valid objective graph: the shade, the ring, the cap, the bridge, the ball, the end talk; every beat carried', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M22.shade, M22.ring, M22.cap, M22.bridge, M22.ball, M22.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 3, 3, 2, 3, 4]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4]));
    expect(m.objectives.find((o) => o.id === M22.end)).toMatchObject({ type: 'cutscene', cutscene: 'M22_outro', region: 'rooftops' }); // P7-180
    // Each shiny thing is its own delivery at the nest.
    for (const k of SHINY_IDS) expect(m.objectives.find((o) => o.id === SHINIES[k].objective)).toMatchObject({ type: 'deliver', item: SHINIES[k].prop, marker: 'karasu_nest' });
  });

  it('matches missions.json: title, day clear present, play as Haru, start ladder_top, end karasu_nest, rooftops, reward 45', () => {
    const d = missionDesign('M22');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'day', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(m.playAs).toBe(design?.play_as);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    expect(design?.end).toBe('rooftops.karasu_nest');
    // The deliveries and the end talk happen at the nest.
    expect(m.spots?.every((s) => s.at === 'karasu_nest')).toBe(true);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(45);
    expect(m.reward).toBe(d?.reward);
    expect(design?.moved_in).toMatchObject({ from: ['M21'], unlocks: ['bonito_flakes'] });
    expect(design?.reward.ingredients).toEqual(['katsuobushi']);
  });

  it('is the first job of Chapter 3: its first start shows the Chapter 3 card', () => {
    expect(isChapterStart('M22')).toBe(true);
  });

  it('every anchor exists; every checkpoint faces a real place; the spots name objectives', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(A[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(A[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const k of SHINY_IDS) expect(A[SHINIES[k].anchor], k).toBeDefined();
    for (const c of m.checkpoints) {
      expect(A[c.anchor], c.id).toBeDefined();
      if (c.face) expect(A[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) expect(m.objectives.some((o) => o.id === s.objective)).toBe(true);
  });

  it('four checkpoints (the laundry, the nest, the cable bridge, P4-064 roof C with the ball), three hidden cheese and the never hit by a crow optional', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_laundry', 'cp_nest', 'cp_bridge', 'cp_ball']);
    // cp_ball is a zone the script raises on the ball's pickup (no objective ends on roof C).
    expect(m.checkpoints.find((c) => c.id === 'cp_ball')).toMatchObject({ zone: 'm22_ball', anchor: 'm22_ball_east', face: 'cable_bridge', done: [M22.shade, M22.ring, M22.cap, M22.bridge] });
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Never hit by a crow.');
    expect(m.optional).toMatchObject({ id: NO_CROW_HIT.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [NO_CROW_HIT.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: NO_CROW_HIT.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([NO_CROW_HIT.id]);
  });

  it('three crows (missions.json enemies): the region two and the third the def spawns over roof A', () => {
    expect(design?.enemies).toEqual(['crow', 'crow', 'crow']);
    expect(m.actors).toEqual([CROW_C]);
    expect(A['crow_circle_c']?.pos[0]).toBeLessThan(9);
    // It never reaches roof C's way back up (the junction cabinet): 8 m across plus its circle.
    const c = A['crow_circle_c']?.pos ?? [0, 0, 0];
    expect(Math.hypot(18.84 - c[0], 10 - c[2]) - 1.6).toBeGreaterThan(8.5);
  });

  it('no link is taken in the job', () => {
    const gate = m.travelGate!;
    for (const via of ['ladder_top', 'antenna']) expect(gate({ to: 'x', via, pos: [0, 0, 0] }, { done: [M22.shade, M22.ring], active: [M22.cap] }), via).toBe(false);
  });

  it('the reward: a first completion pays 45, teaches Dancing Bonito (moved in from M21) and puts katsuobushi in the pantry', () => {
    const r = applyRun(defaultSave(), { missionId: 'M22', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [NO_CROW_HIT.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['bonito_flakes']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(45);
    expect(r.save.dishes).toContain('bonito_flakes');
    expect(r.save.ingredients['katsuobushi'] ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('only the street gaps are off the roofs (a shiny thing dropped there goes back home)', () => {
    expect(overRoof(5, 5)).toBe(true);
    expect(overRoof(14.2, 7.3)).toBe(true);
    expect(overRoof(17, 10)).toBe(false);
    expect(overRoof(2, -1)).toBe(false);
  });

  it('has a solution script on route A that dodges crows and gives all three shiny things, with input only', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M22']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.some((s) => s.kind === 'crowGuard' && s.on)).toBe(true);
    expect(steps.filter((s) => s.kind === 'interact' && s.focus === 'karasu_nest_drop')).toHaveLength(3);
    // Route A's crate stair (four jumps) and the laundry line by its post.
    expect(steps.filter((s) => s.kind === 'jump').length).toBeGreaterThanOrEqual(6);
    expect(steps.some((s) => s.kind === 'shot' && s.name.startsWith('m22_beat2_'))).toBe(true);
  });
});

describe('M22 dialogue file', () => {
  const defs = new Map(defsFromFile(m22Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m22Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV, the shiny things) or the crows (crow_*). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), ...SHINY_IDS.map((k) => SHINIES[k].event), 'crow_shadow', 'crow_dodged', 'crow_cover', 'crow_hit']);

  it('every event trigger in the file is one the script or the crows really raise', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(15);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:1', 'beat:2', 'end', 'idle:30', 'idle:35', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id), id).toBe(true);
    // The writer's event list names the same events.
    for (const e of events) expect(Object.keys((m22Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('the end talk is Karasu\'s reveal, with "Not a feather on you" first only when no crow hit', () => {
    const plain = composeFinale(m22Dialogue, false).lines.map((l) => l.id);
    // P7-210: trimmed so the outro runs 20 s or less (outroLength.test.ts).
    expect(plain).toEqual(['M22_230', 'M22_240', 'M22_250', 'M22_260']);
    expect(composeFinale(m22Dialogue, true).lines.map((l) => l.id)).toEqual(['M22_310', 'M22_230', 'M22_250']);
  });
});
