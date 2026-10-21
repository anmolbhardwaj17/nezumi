import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import missionsJson from '../../../harness/data/missions.json';
import itemsJson from '../../../harness/data/items.json';
import m20Dialogue from '../../data/dialogue/M20.json';
import ch2End from '../../data/cutscenes/CH2_end.json';
import { parseCutscene, validateCutscene } from '../../narrative/cutscene';
import { isKnownWord } from '../../world/signage/words';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { PACHINKO_ANCHORS } from '../../world/regions/pachinko/layout';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { applyRun } from '../../meta/progress';
import { defaultSave } from '../../meta/save';
import { BEAT_OF, EV, FIVE_HITS, GRUNT_IDS, M20, THIEF_ID } from '../m20/data';
import { CUTSCENE_EVENTS, FINALE_CUTSCENE, GOT_AWAY } from '../m20/script';
import { validateObjectives } from '../runtime/graph';
import { evaluateOptional } from '../runtime/results';
import { THIEF_LOST } from '../runtime/retry';
import { SOLUTIONS } from '../solutions';
import type { Step } from '../../debug/autopilot/types';
import { M20_MISSION } from './M20';
import { missionDesign } from './index';

const ANCHORS: Record<string, Record<string, unknown>> = { pachinko: PACHINKO_ANCHORS, back_alley: BACK_ALLEY_ANCHORS, storm_drains: STORM_DRAINS_ANCHORS };

interface RawM20 {
  id: string;
  start: string;
  end: string;
  beats: string[];
  moved_in: { from: string[]; unlocks: string[] };
  optional: string;
  regions: string[];
  enemies: string[];
  reward: { cheese: number };
}

describe('M20 def (P3-035)', () => {
  const m = M20_MISSION;
  const design = (missionsJson.missions as unknown as RawM20[]).find((x) => x.id === 'M20');

  it('is a valid objective graph: the staff room, the ambush, the chase in the parlour and the alley, the drain, the finale cutscene', () => {
    expect(validateObjectives(m.objectives)).toEqual([]);
    expect(m.objectives.map((o) => o.id)).toEqual([M20.staff, M20.ambush, M20.chase, M20.alley, M20.drain, M20.grate, M20.end]);
    expect(design?.beats).toHaveLength(4);
    expect(m.objectives.map((o) => BEAT_OF[o.id])).toEqual([1, 2, 3, 3, 4, 4, 4]);
    // P3-036: the end node is the Chapter 2 finale cutscene.
    expect(m.objectives.find((o) => o.id === M20.end)).toMatchObject({ type: 'cutscene', cutscene: FINALE_CUTSCENE, region: 'storm_drains' });
  });

  it('matches missions.json: title, night heavy rain present, start pachinko.entrance, end storm_drains.entrance_grate, reward 50', () => {
    const d = missionDesign('M20');
    expect(d?.title).toBe(m.title);
    expect(m.variant).toEqual({ time: 'night', weather: 'heavy_rain', era: 'present' });
    expect(d?.variant).toEqual(m.variant);
    expect(`${m.start.region}.${m.start.anchor}`).toBe(design?.start);
    const grate = m.objectives.find((o) => o.id === M20.grate);
    expect(grate && grate.type === 'reach' ? `${grate.region}.${grate.anchor}` : null).toBe(design?.end);
    expect(m.regions).toEqual(design?.regions);
    expect(m.reward).toBe(50);
    expect(m.reward).toBe(d?.reward);
    expect(design?.moved_in.unlocks).toEqual(['fedora']);
    expect(design?.enemies).toEqual(['dobu_grunt', 'dobu_grunt', 'dobu_grunt', 'dobu_thief']);
    expect(GRUNT_IDS).toHaveLength(3);
    expect(THIEF_ID).toBe('dobu_thief');
  });

  it('every anchor exists in its region; every scripted objective has a spot', () => {
    for (const o of m.objectives) {
      if (o.type === 'reach') expect(ANCHORS[o.region ?? '']?.[o.anchor], `${o.id} ${o.anchor}`).toBeDefined();
      if (o.marker) expect(ANCHORS[o.region ?? '']?.[o.marker], `${o.id} marker ${o.marker}`).toBeDefined();
    }
    expect(PACHINKO_ANCHORS[m.start.anchor]).toBeDefined();
    for (const c of m.checkpoints) {
      expect(ANCHORS[c.region]?.[c.anchor], c.id).toBeDefined();
      if (c.face) expect(ANCHORS[c.region]?.[c.face], `${c.id} face`).toBeDefined();
      expect(c.done.every((id) => m.objectives.some((o) => o.id === id))).toBe(true);
    }
    const scripted = m.objectives.filter((o) => o.type === 'scripted').map((o) => o.id);
    expect((m.spots ?? []).map((s) => s.objective).sort()).toEqual([...scripted].sort());
  });

  it('1 to 3 checkpoints (the ambush, the chase, the alley), three hidden cheese, the five hits optional (custom)', () => {
    expect(m.checkpoints.map((c) => c.id)).toEqual(['cp_ambush', 'cp_chase', 'cp_alley']);
    expect(m.cheese).toHaveLength(3);
    expect(new Set(m.cheese.map((c) => c.id)).size).toBe(3);
    expect(design?.optional).toBe('Land 5 hits.');
    expect(m.optional).toMatchObject({ id: FIVE_HITS.id, kind: 'custom' });
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [FIVE_HITS.id] })).toBe(true);
    expect(evaluateOptional(m.optional, { timeSec: 300, detections: 0, customDone: [] })).toBe(false);
    const marked: string[] = [];
    const failed: string[] = [];
    const api = { complete: () => undefined, fail: (r: string) => void failed.push(r), markOptional: (id: string) => void marked.push(id), playDialogue: () => undefined };
    m.onEvent?.({ type: FIVE_HITS.id }, api);
    m.onEvent?.({ type: GOT_AWAY }, api);
    expect(marked).toEqual([FIVE_HITS.id]);
    expect(failed).toEqual([THIEF_LOST]);
  });

  it('links: out the back exit once the thief is out; the alley drain leads to the storm drains once he dived; nothing back', () => {
    const gate = m.travelGate!;
    const exit = { to: 'back_alley', via: 'back_exit', pos: [14.9, 0, 11.55] as [number, number, number] };
    expect(gate(exit, { done: [M20.staff, M20.ambush], active: [M20.chase] })).toBe(false);
    expect(gate(exit, { done: [M20.staff, M20.ambush, M20.chase], active: [M20.alley] })).toBe(true);
    const drain = { to: 'storm_drains', via: 'drain_entrance', pos: [12.5, 0, -1.08] as [number, number, number] };
    expect(gate(drain, { done: [M20.chase], active: [M20.alley] })).toBe(false);
    expect(gate(drain, { done: [M20.chase, M20.alley], active: [M20.drain] })).toBe(true);
    expect(gate({ ...drain, to: 'den' }, { done: [M20.chase, M20.alley], active: [M20.drain] })).toBe(false);
    for (const via of ['entrance', 'arcade_back', 'entrance_grate', 'kitchen_back_door']) expect(gate({ to: 'x', via, pos: [0, 0, 0] }, { done: [M20.chase, M20.alley], active: [M20.drain] }), via).toBe(false);
  });

  it('the reward: a first completion pays 50 and unlocks the fedora (items.json, unlock M20)', () => {
    const fedora = (itemsJson as { cosmetics: Array<{ id: string; unlock?: string }> }).cosmetics.find((c) => c.id === 'fedora');
    expect(fedora?.unlock).toBe('M20');
    const r = applyRun(defaultSave(), { missionId: 'M20', timeSec: 300, detections: 0, grade: 'S', cheeseFound: [], optionalDone: [FIVE_HITS.id], reward: m.reward, pickupValue: 0 });
    expect(r.rewards.unlocked).toEqual(expect.arrayContaining(['fedora']));
    expect(r.save.cheese).toBeGreaterThanOrEqual(50);
  });

  it('has a solution script with input only: route B, the fight, the chase in both regions', () => {
    const flat = (list: readonly Step[]): Step[] => list.flatMap((s) => (s.kind === 'retry' ? [s, ...flat(s.steps)] : [s]));
    const steps = flat(SOLUTIONS['M20']?.steps ?? []);
    expect(steps.some((s) => s.kind === 'fight')).toBe(true);
    expect(steps.filter((s) => s.kind === 'chase')).toHaveLength(2);
    // Pachinko route B: the chimney's wall kicks and the conduit climb.
    expect(steps.some((s) => s.kind === 'wallKick')).toBe(true);
    expect(steps.some((s) => s.kind === 'climb')).toBe(true);
  });
});

describe('M20 dialogue file', () => {
  const defs = new Map(defsFromFile(m20Dialogue).map((d) => [d.id, d]));
  const trig = triggersOf(m20Dialogue);
  /** The events the finale's cutscene raises (P3-036 plays them in CH2_end). */
  const CUTSCENE = new Set(['cutscene_gonzo', 'cutscene_gonzo_2', 'cutscene_dive', 'cutscene_edge', 'cutscene_rise']);
  /** Every event the file listens for, and who raises it: the script (EV) or the rival system (the fight's first windup). */
  const RAISED = new Set<string>([...(Object.values(EV) as string[]), 'combat_start']);

  it('every event trigger in the file is one the script or the rival system really raises (the cutscene ones are the finale\'s)', () => {
    const events = Object.keys(trig).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    for (const e of events) expect(RAISED.has(e) || CUTSCENE.has(e), e).toBe(true);
    const other = Object.keys(trig).filter((t) => !t.startsWith('event:'));
    expect(other.sort()).toEqual(['beat:1', 'beat:2', 'beat:3', 'end', 'idle:30', 'start']);
    for (const ids of Object.values(trig)) for (const id of ids) expect(defs.has(id) || (m20Dialogue.barks ?? []).some((b) => b.id === id), id).toBe(true);
    // P3-036: the script raises each cutscene event on the CH2_end shot that plays its lines.
    expect(new Set(Object.values(CUTSCENE_EVENTS))).toEqual(CUTSCENE);
  });
});

describe('CH2_end, the Chapter 2 finale (P3-036)', () => {
  const def = parseCutscene(ch2End);
  const lineText = new Map<string, string>();
  for (const d of defsFromFile(m20Dialogue)) for (const l of d.lines) if (l.id) lineText.set(l.id, l.text);
  const trig = triggersOf(m20Dialogue);

  it('is valid, all in the storm drains (one region), and every shot with lines raises the event of those lines', () => {
    expect(def).not.toBeNull();
    if (!def) return;
    expect(validateCutscene(def)).toEqual([]);
    const shots = def.shots.filter((s) => !s.card);
    expect(shots).toHaveLength(7);
    for (const s of shots) expect(s.place?.region, s.id).toBe('storm_drains');
    for (const s of shots) for (const id of s.lines ?? []) expect(lineText.has(id), `${s.id} ${id}`).toBe(true);
    for (const [shot, ev] of Object.entries(CUTSCENE_EVENTS)) {
      const s = shots.find((x) => x.id === shot);
      const evLines = trig[`event:${ev}`] ?? [];
      expect(evLines.length, ev).toBeGreaterThan(0);
      // The event's first dialogue line is said in its shot.
      const said = (s?.lines ?? []).map((id) => [...defsFromFile(m20Dialogue)].find((d) => d.lines.some((l) => l.id === id))?.id);
      expect(said, `${shot} ${ev}`).toEqual(expect.arrayContaining([evLines[0]]));
    }
  });

  it("says Gonzo's line exactly as STORY.md has it, and ends on the Chapter 2 complete and Chapter 3 cards (words the glyph list knows)", () => {
    const key = 'Tell the old man the gutters belong to the Dobu-kai now.';
    expect(fs.readFileSync('harness/design/STORY.md', 'utf8')).toContain(`"${key}"`);
    expect(lineText.get('M20_200')).toBe(key);
    expect(def?.shots.find((s) => s.id === 'CH2_end_s6')?.lines).toEqual(['M20_200']);
    const cards = (def?.shots ?? []).filter((s) => s.card).map((s) => s.card);
    expect(cards).toEqual([{ chapter: 2, kind: 'complete' }, { chapter: 3, kind: 'start' }]);
    expect(def?.shots[def.shots.length - 1]?.card).toEqual({ chapter: 3, kind: 'start' });
    for (const c of (ch2End as { cards: Array<{ title: { ja: string } }> }).cards) expect(isKnownWord(c.title.ja), c.title.ja).toBe(true);
  });
});
