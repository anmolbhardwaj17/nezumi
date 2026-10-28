import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import itemsJson from '../../../harness/data/items.json';
import m17Dialogue from '../../data/dialogue/M17.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { GADOSHITA_ANCHORS } from '../../world/regions/gadoshita/layout';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { AMBUSH_SPAWN, BEAT_OF, boxGap, EV, FAST_LOSE, HEAT_BOXES, M17, STALL_SCRAPS, TAIL_SPAWNS } from '../m17/data';
import { composeFight, composeFinale, FIGHT_HINT_ID, FIGHT_OPEN_ID, FINALE_ID } from '../m17/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M17_MISSION } from './M17';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { shotengai: SHOTENGAI_ANCHORS, gadoshita: GADOSHITA_ANCHORS };

interface RawM17 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; beats: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  reward: { cheese: number };
}

describe('M17 def (P3-033)', () => {
  const m = M17_MISSION;
  const design = (missionsJson.missions as unknown as RawM17[]).find((x) => x.id === 'M17');

  it('is a valid objective graph: notice, lose, the exit, the lane, the fight, the delivery, the end talk', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M17.notice, M17.lose, M17.exit, M17.lane, M17.fight, M17.deliver, M17.end]);
    expect(design?.beats).toHaveLength(4);
    expect(design?.moved_in.beats).toHaveLength(3);
    expect(design?.moved_in.from).toEqual(['M12', 'M14', 'M19']);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 4, 5, 6, 6]);
    expect(m.objectives.find((o) => o.id === M17.end)).toMatchObject({ type: 'talk', dialogue: FINALE_ID, auto: true, region: 'gadoshita' });
  });

  it('matches missions.json: title, night rain present, start shotengai.ramen_noren, end gadoshita.izakaya_counter, reward 40', () => {
    const d = missionDesign('M17');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const deliver = m.objectives.find((o) => o.id === M17.deliver);
    expect(deliver?.type).toBe('reach');
    expect(deliver && deliver.type === 'reach' ? `${deliver.region}.${deliver.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(40);
    expect(m.reward).toBe(d?.reward);
    expect(design?.moved_in.unlocks).toEqual(['bandana_red', 'yakitori_tsukune']);
  });

  it('every anchor exists in its region; every scripted objective has a spot', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(SHOTENGAI_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    const scripted = m.objectives.filter((o) => o.type === 'scripted').map((o) => o.id);
    expect((m.spots ?? []).map((s) => s.objective).sort()).toEqual([...scripted].sort());
  });

  it('1 to 3 checkpoints (the tracks, the fight), three hidden cheese and the lose under a minute optional (custom)', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_tracks', 'cp_fight']);
    expect(m.checkpoints.find((c) => c.id === 'cp_fight')?.done).toEqual([M17.lane]);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Lose them in under 60 seconds.');
    expect(m.optional).toMatchObject({ id: FAST_LOSE.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [FAST_LOSE.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    m.onEvent?.({ type: FAST_LOSE.id }, { complete: () => undefined, fail: () => undefined, markOptional: (id) => void marked.push(id), playDialogue: () => undefined });
    expect(marked).toEqual([FAST_LOSE.id]);
  });

  it('two tailing grunts (missions.json enemies) and an aware ambusher with a stare down; the lane rats stay in the nav bounds', () => {
    expect(TAIL_SPAWNS.map((s) => `dobu_${s.kind}`)).toEqual(design?.enemies);
    expect(TAIL_SPAWNS.every((s) => s.tail && !s.aware)).toBe(true);
    expect(AMBUSH_SPAWN).toMatchObject({ kind: 'grunt', aware: true });
    expect(AMBUSH_SPAWN.hold).toBeGreaterThan(0);
    // gadoshita's ratNav (P3-026) covers x 0.1 to 19, z 0.1 to 5.9; the arcade's (P3-033) x 0.3 to 22.
    expect(AMBUSH_SPAWN.at[0]).toBeGreaterThan(0.1);
    expect(AMBUSH_SPAWN.at[0]).toBeLessThan(19);
    for (const s of TAIL_SPAWNS) expect(s.at[0] > 0.3 && s.at[0] < 22 && Math.abs(s.at[2]) < 3.88).toBe(true);
  });

  it('the stall scraps lie outside the heat zones and are pantry ingredients credited on delivery', () => {
    for (const s of STALL_SCRAPS) for (const b of HEAT_BOXES) expect(boxGap(s.pos, b), `${s.id} ${b.id}`).toBeGreaterThan(0.15);
    const ingredients = new Set((itemsJson as { ingredients: Array<{ id: string }> }).ingredients.map((i) => i.id));
    for (const s of STALL_SCRAPS) expect(ingredients.has(s.id), s.id).toBe(true);
    expect(m.ingredients).toEqual(STALL_SCRAPS.map((s) => ({ id: s.id, on: 'deliver' })));
    expect(m.ingredients?.some((i) => i.id === 'charcoal_bit' && i.on === 'deliver')).toBe(true);
  });

  it('links: out the east exit only once the tail is lost; no way back, nor to the kitchen or the alley', () => {
    const gate = m.travelGate!;
    const exit = { to: 'gadoshita', via: 'east_exit', pos: [39.3, 0, 0] as [number, number, number] };
    expect(gate(exit, { done: [M17.notice], active: [M17.lose] })).toBe(false);
    expect(gate(exit, { done: [M17.notice, M17.lose], active: [M17.exit] })).toBe(true);
    for (const via of ['ramen_noren', 'alley_mouth', 'pachinko_entrance', 'west_arch']) expect(gate({ to: 'x', via, pos: [0, 0, 0] }, { done: [M17.notice, M17.lose, M17.exit], active: [M17.lane] }), via).toBe(false);
  });

  it('the reward: a first completion pays 40 and unlocks the red bandana and the Tsukune Skewer', () => {
    const r = applyRun(defaultSave(), { missionId: 'M17', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [FAST_LOSE.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['bandana_red', 'yakitori_tsukune']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(40);
  });

  it('has a solution script that fights with input only and walks a named route of each region', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M17']?.steps ?? []);
    expect(steps.length).toBeGreaterThan(40);
    expect(steps.some((s) => s.kind === 'fight')).toBe(true);
    // The arcade's route A climbs the ramen drainpipe; gadoshita's route A balances the lantern wire and the noren rod.
    expect(steps.some((s) => s.kind === 'climb')).toBe(true);
  });
});

describe('M17 dialogue file', () => {
  const defs = new Map(defsFromFile(m17Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m17Dialogue);
  /** Every event the file listens for, and who raises it: the script (EV) or the rival system (the fight's events). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'combat_start', 'combat_telegraph', 'dodge_ok', 'bite_hit', 'lunge_hit', 'dobu_beaten']);

  it('every event trigger in the file is one the script or the rival system really raises', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(20);
    for (const e of events) expect(RAISED.has(e), e).toBe(true);
    // The rest: the start, the beats the script fires (beat:<n> by BEAT_OF), the end talk, the lose beat's nudge.
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:1', 'beat:2', 'beat:6', 'end', 'idle:30', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m17Dialogue.barks ?? []).some((b) => b.id === id), id).toBe(true);
  });

  it('the end talk: the end lines with the bandana before the goodbye; the fight opening split before Ginko\'s first hint', () => {
    expect(composeFinale(m17Dialogue).lines.map((l) => l.id)).toEqual(['M17_160', 'M17_170', 'M17_480', 'M17_180']);
    const f = composeFight(m17Dialogue);
    expect(f.open.id).toBe(FIGHT_OPEN_ID);
    expect(f.hint.id).toBe(FIGHT_HINT_ID);
    expect(f.open.lines.map((l) => l.id)).toEqual(['M17_310', 'M17_320']);
    expect(f.hint.lines.map((l) => l.id)).toEqual(['M17_330', 'M17_332', 'M17_334', 'M17_336', 'M17_337', 'M17_338']);
  });
});
