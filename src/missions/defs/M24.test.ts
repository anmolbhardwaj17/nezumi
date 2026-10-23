import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import itemsJson from '../../../harness/data/items.json';
import m24Dialogue from '../../data/dialogue/M24.json';
import broth from '../../data/cutscenes/M24_broth.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { parseCutscene } from '../../narrative/cutscene';
import { BACK_ALLEY_ANCHORS, BACK_ALLEY_PAST_ANCHORS } from '../../world/regions/back_alley/layout';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { playAsOf } from '../../meta/loadout';
import { BEAT_OF, BROTH_CUTSCENE, EV, FISH_CAKE, KITCHEN_COOK, KITTEN_UNSEEN, M24 } from '../m24/data';
import { composeFinale, FINALE_ID } from '../m24/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M24_MISSION } from './M24';
import { missionDesign } from './index';

interface RawM24 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  play_as: string;
  era: string;
  reward: { cheese: number };
}

const ALLEY = { ...BACK_ALLEY_ANCHORS, ...BACK_ALLEY_PAST_ANCHORS } as Record<string, { pos: [number, number, number] }>;
const KITCHEN = KITCHEN_ANCHORS as Record<string, { pos: [number, number, number] }>;
const anchorsOf = (region: string): Record<string, { pos: [number, number, number] }> => (region === 'back_alley' ? ALLEY : KITCHEN);

describe('M24 def (P4-029)', () => {
  const m = M24_MISSION;
  const design = (missionsJson.missions as unknown as RawM24[]).find((x) => x.id === 'M24');

  it('is a valid objective graph carrying all five beats and the moved in den scene', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow, M24.hide, M24.sleep, M24.end, M24.broth]);
    expect(design?.beats).toHaveLength(5);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 3, 3, 4, 5, 5, 5]);
    expect(new Set(Object.values(BEAT_OF))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(m.objectives.find((o) => o.id === M24.fishcake)).toMatchObject({ type: 'collect', item: FISH_CAKE.itemId, region: 'ramen_kitchen' });
    expect(m.objectives.find((o) => o.id === M24.feed)).toMatchObject({ type: 'deliver', item: FISH_CAKE.prop, marker: 'kitten_basket', region: 'back_alley' });
    expect(m.objectives.find((o) => o.id === M24.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true });
    // The moved in M25 broth: the den scene as the last objective (it loads the present den itself).
    expect(m.objectives.at(-1)).toMatchObject({ type: 'cutscene', cutscene: BROTH_CUTSCENE });
  });

  it('matches missions.json: title, day rain past, young Tetsu, start floor_drain, end kitchen_back_door, regions, reward 40', () => {
    const d = missionDesign('M24');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'day', weather: 'rain', era: 'past' });
    expect(d?.variant).toEqual(m.variant);
    expect(m.playAs).toBe('young_tetsu');
    expect(design?.play_as).toBe('young_tetsu');
    expect(playAsOf(m, d)).toBe('young_tetsu');
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    // The end: the stoop by the kitchen's back door (the sleep's spot, the end talk and the den scene's node).
    expect(design?.end).toBe('back_alley.kitchen_back_door');
    expect(m.spots?.find((s) => s.objective === M24.sleep)).toMatchObject({ region: 'back_alley', at: 'kitchen_back_door' });
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(40);
    expect(m.reward).toBe(d?.reward);
    expect(design?.moved_in).toMatchObject({ from: ['M25'], unlocks: ['inari_broth'] });
    expect(design?.enemies).toEqual(['old_cook']);
    expect(m.actors).toEqual([KITCHEN_COOK]);
    expect(KITCHEN_COOK.archetype).toBe('old_cook');
  });

  it('every anchor exists in its past build; every checkpoint faces a real place; the spots name objectives', () => {
    for (const o of m.objectives) {
      const A = anchorsOf(o.region ?? m.start.region);
      if (o.type === 'reach') expect(A[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(A[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    for (const c of m.checkpoints) {
      const A = anchorsOf(c.region);
      expect(A[c.anchor], c.id).toBeDefined();
      if (c.face) expect(A[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) {
      expect(m.objectives.some((o) => o.id === s.objective)).toBe(true);
      if (s.at) expect(anchorsOf(s.region)[s.at], s.at).toBeDefined();
    }
    for (const a of ['m24_cook_door', 'm24_cook_look', 'm24_stairs', 'kitten_basket']) expect(ALLEY[a], a).toBeDefined();
  });

  it('two checkpoints in the alley, three hidden cheese, the cook never sees the kitten optional', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_alley', 'cp_kitten']);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('The cook never sees the kitten.');
    expect(m.optional).toMatchObject({ id: KITTEN_UNSEEN.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [KITTEN_UNSEEN.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: KITTEN_UNSEEN.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([KITTEN_UNSEEN.id]);
  });

  it('the back door opens only with the fish cake in the mouth; never back in from the alley', () => {
    const gate = m.travelGate!;
    const link = (via: string) => ({ to: 'x', via, pos: [0, 0, 0] as [number, number, number] });
    expect(gate(link('back_door_gap'), { done: [M24.climb, M24.fishcake], active: [M24.door], carrying: FISH_CAKE.prop })).toBe(true);
    expect(gate(link('back_door_gap'), { done: [M24.climb], active: [M24.fishcake], carrying: null })).toBe(false);
    expect(gate(link('kitchen_back_door'), { done: [M24.climb, M24.fishcake, M24.door], active: [M24.feed], carrying: FISH_CAKE.prop })).toBe(false);
    expect(m.holdCarry).toEqual([FISH_CAKE.prop]);
  });

  it('the reward: 40 cheese and the Inari Broth taught (moved in from M25); Miso sells its goods after M24', () => {
    const r = applyRun(defaultSave(), { missionId: 'M24', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [KITTEN_UNSEEN.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['inari_broth']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(40);
    expect(r.save.dishes).toContain('inari_broth');
    const goods = (itemsJson as unknown as { shop_ingredients: Array<{ id: string; after?: string }> }).shop_ingredients.filter((g) => g.after === 'M24').map((g) => g.id);
    expect(goods.sort()).toEqual(['dashi_drop', 'ginger_sliver', 'inari_skin']);
  });

  it('has an input only solution that takes the stove run, gives the fish cake, hides under the stairs and watches the den scene', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M24']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.some((s) => s.kind === 'climb')).toBe(true);
    expect(steps.filter((s) => s.kind === 'jump').length).toBeGreaterThanOrEqual(3);
    expect(steps.some((s) => s.kind === 'interact' && s.focus === 'kitten_basket_feed')).toBe(true);
    expect(steps.some((s) => s.kind === 'hideUntil' && s.spot === 'hide_under_stairs')).toBe(true);
    expect(steps.some((s) => s.kind === 'cutscene')).toBe(true);
    // A still per beat (beat 4's is the hide framing of the hideUntil step).
    const shotNames = steps.flatMap((s) => (s.kind === 'shot' ? [s.name] : s.kind === 'hideUntil' && s.shot ? [s.shot] : []));
    for (let b = 1; b <= 5; b++) expect(shotNames.some((n) => n.startsWith(`m24_beat${b}_`)), `beat ${b} shot`).toBe(true);
  });
});

describe('M24 dialogue file and the den scene', () => {
  const defs = new Map(defsFromFile(m24Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m24Dialogue);
  /** Every event the file listens for and who raises it: the script (EV) or the runtime (detected). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'detected']);

  it('every event trigger in the file is one the script or the runtime really raises, and the writer lists it', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(10);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:2', 'beat:3', 'beat:4', 'beat:5', 'end', 'idle:30', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || id.startsWith('M24_b'), id).toBe(true);
    for (const e of events) expect(Object.keys((m24Dialogue as { _events: Record<string, string> })._events), e).toContain(e);
  });

  it('the end talk is old Tetsu\'s narration, with "The cook never knew" first only when the kitten stayed unseen', () => {
    const plain = composeFinale(m24Dialogue, false).lines.map((l) => l.id);
    expect(plain).toEqual(['M24_170', 'M24_180']);
    expect(composeFinale(m24Dialogue, true).lines.map((l) => l.id)).toEqual(['M24_230', ...plain]);
  });

  it('the den scene loads the present den (no sepia) inside the mission, Haru placed on den anchors, every line in the file', () => {
    const c = parseCutscene(broth);
    expect(c?.id).toBe(BROTH_CUTSCENE);
    expect(c?.freeRegions).toBe(true);
    expect(c?.variant).toMatchObject({ era: 'present' });
    const shots = c?.shots ?? [];
    expect(shots).toHaveLength(5);
    const lines = shots.flatMap((s) => s.lines ?? []);
    for (const id of lines) expect(defs.get('M24_broth')?.lines.some((l) => l.id === id), id).toBe(true);
    const D = DEN_ANCHORS as Record<string, unknown>;
    for (const s of shots) for (const a of s.actors ?? []) if (a.who === 'haru' && a.do === 'place') expect(D[a.anchor ?? ''], a.anchor).toBeDefined();
  });
});
