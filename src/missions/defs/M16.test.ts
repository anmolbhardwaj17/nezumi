import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import m16Dialogue from '../../data/dialogue/M16.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { BACK_ALLEY_ANCHORS, PEST_LANES } from '../../world/regions/back_alley/layout';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import floodJson from '../../data/cutscenes/M16_flood.json';
import { RAT_VARIANTS } from '../../actors/rat/params';
import { castOf, isCastName, parseCutscene, validateCutscene, type CutsceneDef } from '../../narrative/cutscene';
import { ALL_SAFE, BEAT_OF, EV, FLOOD_CUTSCENE, lineTogether, M16, PEST_SPAWNS, SPRAYER_SPAWN } from '../m16/data';
import { composeFinale, FINALE_ID, FLOOD_COUNT, FLOOD_LOST_LINE, floodForRun } from '../m16/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { PUPS_LOST } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import { M16_MISSION } from './M16';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { back_alley: BACK_ALLEY_ANCHORS, den: DEN_ANCHORS };

interface RawM16 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { beats: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  reward: { cheese: number; unlocks: string[] };
}

const pups = (o: Partial<{ with: number; waiting: number; lost: number; home: number; fleeing: number; total: number; line: number; spread: number }>) => ({ with: 0, waiting: 0, lost: 0, home: 0, fleeing: 0, total: 4, line: 4, spread: 1, ...o });

describe('M16 def (P3-031)', () => {
  const m = M16_MISSION;
  const design = (missionsJson.missions as unknown as RawM16[]).find((x) => x.id === 'M16');

  it('is a valid objective graph: the four beats of missions.json in order, the home talk, then the den scene (P3-032)', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M16.alley, M16.gather, M16.drain, M16.den, M16.home, M16.end, M16.flood]);
    expect(design?.beats).toHaveLength(4);
    expect(design?.moved_in.beats).toHaveLength(1);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 4, 4, 4, 4]);
    expect(m.objectives.filter((o) => o.optional)).toEqual([]);
    expect(m.objectives.find((o) => o.id === M16.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true, region: 'den' });
    expect(m.objectives.at(-1)).toMatchObject({ id: M16.flood, type: 'cutscene', cutscene: FLOOD_CUTSCENE, region: 'den', after: [M16.end] });
  });

  it('matches missions.json: title, dusk clear present, start back_alley.street_end, end den.spawn_nest, reward 40', () => {
    const d = missionDesign('M16');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'dusk', weather: 'clear', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const home = m.objectives.find((o) => o.id === M16.home);
    expect(home ? `${home.region}.${home.marker}` : null).toBe(design?.end);
    expect(m.spots?.find((s) => s.objective === M16.home)?.at).toBe('spawn_nest');
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(40);
    expect(m.reward).toBe(d?.reward);
    expect(design?.reward).toMatchObject({ cheese: 40, unlocks: ['scarf_knit'] });
    expect(design?.moved_in.unlocks).toEqual(['onigiri_bite']);
  });

  it('every anchor exists in its region; the men walk the alley\'s pest lanes', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(BACK_ALLEY_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    for (const s of m.spots ?? []) if (s.at) expect(ANCHORS[s.region]?.[s.at], s.note).toBeDefined();
    const lanes = new Set<string>([...PEST_LANES.north, ...PEST_LANES.south]);
    for (const s of PEST_SPAWNS) {
      expect(lanes.has(s.at ?? ''), s.id).toBe(true);
      for (const r of s.route ?? []) expect(lanes.has(typeof r === 'string' ? r : r.anchor), `${s.id} ${JSON.stringify(r)}`).toBe(true);
    }
  });

  it('1 to 3 checkpoints, three hidden cheese and the all four safe optional (custom, marked by the script)', () => {
    expect(m.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(m.checkpoints.length).toBeLessThanOrEqual(3);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('All four pups safe.');
    expect(m.optional).toMatchObject({ id: ALL_SAFE.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 2, customDone: [ALL_SAFE.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    const api = { complete: () => undefined, fail: () => undefined, markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: ALL_SAFE.id }, api);
    expect(marked).toEqual([ALL_SAFE.id]);
  });

  it('two exterminators (missions.json enemies), the sprayer with his chest torch and the carried light forecast', () => {
    expect(PEST_SPAWNS.map((s) => s.archetype)).toEqual(design?.enemies);
    expect(SPRAYER_SPAWN.flashlight).toBe(true);
    expect(m.carriedLights).toEqual(['back_alley']);
    expect(PEST_SPAWNS.some((s) => (s.route ?? []).some((r) => typeof r !== 'string' && r.work === 'bait'))).toBe(true);
  });

  it('the pup rules: only all four lost fails the run; the drain opens only with the line together', () => {
    const fails: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void fails.push(r), markOptional: () => undefined, playDialogue: () => undefined };
    m.onEvent?.({ type: 'pup_lost' }, api);
    m.onEvent?.({ type: EV.lostVan }, api);
    expect(fails).toEqual([]);
    m.onEvent?.({ type: 'pups_all_lost' }, api);
    expect(fails).toEqual([PUPS_LOST]);
    const gate = m.travelGate!;
    const link = { to: 'den', via: 'drain_entrance', pos: [12.5, 0, -1.08] as [number, number, number] };
    const done = [M16.alley, M16.gather, M16.drain];
    expect(gate(link, { done: [M16.alley, M16.gather], active: [M16.drain], pups: pups({ waiting: 4 }) })).toBe(false);
    expect(gate(link, { done, active: [M16.den], pups: pups({ waiting: 4 }) })).toBe(true);
    expect(gate(link, { done, active: [M16.den], pups: pups({ with: 3, home: 1, line: 3 }) })).toBe(false);
    expect(gate(link, { done, active: [M16.den], pups: pups({ with: 4, spread: 3.5 }) })).toBe(false);
    // A pup lost does not hold the drain shut: the other three together open it.
    expect(gate(link, { done, active: [M16.den], pups: pups({ with: 3, lost: 1, line: 3 }) })).toBe(true);
    expect(lineTogether(pups({ lost: 4, line: 0 }))).toBe(false);
    expect(gate({ to: 'shotengai', via: 'arcade_back', pos: [0.6, 0.2, 0] }, { done, active: [M16.den] })).toBe(false);
  });

  it('the reward: a first completion pays 40 and unlocks the knit scarf and the Onigiri Bite', () => {
    const r = applyRun(defaultSave(), { missionId: 'M16', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [ALL_SAFE.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['scarf_knit', 'onigiri_bite']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(40);
  });

  it('has a solution script', () => {
    expect(SOLUTIONS['M16']?.steps.length).toBeGreaterThan(30);
  });
});

describe('M16 dialogue file', () => {
  const defs = new Map(defsFromFile(m16Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m16Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the AI (detected). */
  const RAISED = new Set<string>([...(Object.values(EV) as unknown[]).filter((v): v is string => typeof v === 'string'), ...[1, 2, 3, 4].map((n) => EV.pupFound(n)), 'detected']);

  it('every event trigger in the file is one the script or the AI really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(10);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    for (const t of ['start', 'beat:2', 'beat:4', 'end', 'idle:35']) expect(trig[t]?.length, t).toBeGreaterThan(0);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id), id).toBe(true);
  });

  it('the home talk: all four safe opens with Ginko\'s medal line; a pup lost leaves out "All four" and "All safe"', () => {
    const safe = composeFinale(m16Dialogue, true).lines.map((l) => l.id);
    expect(safe).toEqual(['M16_190', 'M16_200', 'M16_210', 'M16_220']);
    const lost = composeFinale(m16Dialogue, false).lines.map((l) => l.id);
    expect(lost).toEqual(['M16_200', 'M16_220']);
  });
});

describe('M16 den scene (P3-032, src/data/cutscenes/M16_flood.json)', () => {
  const def = parseCutscene(floodJson) as CutsceneDef;
  const lineIds = new Set(defsFromFile(m16Dialogue).flatMap((d) => d.lines.map((l) => l.id)));
  const shotLines = (d: CutsceneDef): string[] => d.shots.flatMap((s) => s.lines ?? []);

  it('validates; every cast rat is a rat variant or one of the four pups; every line and anchor exists; the den sleepers step out', () => {
    expect(def.id).toBe(FLOOD_CUTSCENE);
    expect(validateCutscene(def)).toEqual([]);
    expect(def.region).toBe('den');
    expect(def.hide).toEqual(['pups']);
    for (const s of def.shots) {
      expect(s.place?.region).toBe('den');
      for (const a of s.actors ?? []) {
        if (a.do === 'place' && isCastName(a.who)) expect(a.who in RAT_VARIANTS || /^pup[1-4]$/.test(a.who), a.who).toBe(true);
        if (a.anchor) expect(DEN_ANCHORS[a.anchor], a.anchor).toBeDefined();
      }
    }
    for (const id of shotLines(def)) expect(lineIds.has(id), id).toBe(true);
    expect(castOf(def).sort()).toEqual(['miso', 'pup1', 'pup2', 'pup3', 'pup4', 'tetsu']);
  });

  it('plays the whole flood story and the onigiri in order, the count once, never the lost line when all four are home', () => {
    const order = ['M16_300', 'M16_310', 'M16_320', 'M16_330', 'M16_340', 'M16_350', 'M16_360', 'M16_370', 'M16_380', 'M16_390', 'M16_400', 'M16_280', 'M16_290'];
    expect(shotLines(def)).toEqual(order);
    expect(floodForRun(def, [])).toBe(def);
  });

  it('a pup lost: no count, Tetsu\'s "One bed is empty" after "Choose what?", and the lost pup is not in the nest', () => {
    const lost = floodForRun(def, ['pup2']);
    const ids = shotLines(lost);
    for (const id of FLOOD_COUNT) expect(ids).not.toContain(id);
    expect(ids.indexOf(FLOOD_LOST_LINE)).toBe(ids.indexOf('M16_380') + 1);
    expect(ids.slice(-2)).toEqual(['M16_280', 'M16_290']);
    expect(castOf(lost).sort()).toEqual(['miso', 'pup1', 'pup3', 'pup4', 'tetsu']);
    expect(validateCutscene(lost)).toEqual([]);
    // The file itself is never changed by an edit.
    expect(castOf(def)).toContain('pup2');
  });
});
