import { describe, expect, it } from 'vitest';
import m50Dialogue from '../../data/dialogue/M50.json';
import missions from '../../../harness/data/missions.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { M50_MISSION } from '../defs/M50';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { ALL_CHEESE, ARCADE_ID, DEN_ARRIVAL, DEN_ID, EV, KEEP, M50, ORDER, queueBeat } from './data';
import { createM50Script, CUTSCENE_EVENTS, M50_LINE_OBJECTIVES } from './script';

/** A fake host for the M50 director: the objective (advanced by `complete`), the region, the story cut it asks for, the lines it plays. */
function setup(opts: { current?: string; kept?: string[]; fresh?: boolean; region?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: (opts.current ?? M50.kobu) as string | null,
    done: [] as string[],
    elapsed: 0,
    region: opts.region ?? ARCADE_ID,
    feet: [6, 0, -3.7] as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    cuts: [] as Array<[string, string, string | undefined]>,
    said: [] as string[],
    hidden: null as boolean | null,
    busy: false,
  };
  const dialogue = {
    active: false,
    play: (id: string): Promise<boolean> => {
      st.said.push(id);
      return Promise.resolve(true);
    },
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue,
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: () => true,
    checkpointAnchor: () => 'ramen_noren',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => {
      if (st.current !== id) return;
      st.done = [...st.done, id];
      st.current = ORDER[ORDER.indexOf(id as (typeof ORDER)[number]) + 1] ?? null;
      bus.emit('mission:event', { type: 'objective_start', data: { id: st.current, source: 'mission' } });
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    hideMarker: (on) => {
      st.hidden = on;
    },
    storyCut: (region, anchor, face) => {
      st.cuts.push([region, anchor, face]);
      return true;
    },
  };
  const script = createM50Script(host);
  // The queue starts its next line when the player's promise settles: each step gives it a turn.
  const step = async (n = 1, dt = 0.05): Promise<void> => {
    for (let i = 0; i < n; i++) {
      st.elapsed += dt;
      script.step(dt);
      for (let k = 0; k < 6; k++) await Promise.resolve();
    }
  };
  const emitted = (type: string): boolean => events.some((e) => e.type === type);
  return { bus, st, step, script, emitted, host };
}

const triggers = triggersOf(m50Dialogue) as Record<string, string[]>;

describe('M50 def and data', () => {
  it('matches missions.json', () => {
    const m = (missions as { missions: Array<Record<string, unknown>> }).missions.find((x) => x['id'] === 'M50');
    expect(M50_MISSION.regions).toEqual(m?.['regions']);
    expect(`${M50_MISSION.start.region}.${M50_MISSION.start.anchor}`).toBe(m?.['start']);
    expect(M50_MISSION.variant).toMatchObject({ time: 'day', weather: 'clear', era: 'present' });
    expect(M50_MISSION.playAs).toBe('haru');
    expect(M50_MISSION.morning).toEqual(['shotengai', 'rooftops']);
    expect(M50_MISSION.cheese.map((c) => c.id).sort()).toEqual(['cheese_futon', 'cheese_umbrella', 'cheese_window']);
    expect(M50_MISSION.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(M50_MISSION.checkpoints.length).toBeLessThanOrEqual(3);
    expect(M50_MISSION.objectives.at(-1)).toMatchObject({ id: M50.ending, type: 'cutscene', cutscene: 'CH5_end' });
    expect(M50_MISSION.objectives.find((o) => o.id === M50.mat)).toMatchObject({ type: 'reach', anchor: 'tetsu_mat', region: DEN_ID });
  });

  it('every line objective lists real steps and every trigger event is one the script raises', () => {
    const ids = new Set<string>(ORDER);
    for (const list of Object.values(M50_LINE_OBJECTIVES)) for (const id of list) expect(ids.has(id), id).toBe(true);
    const raised = new Set(Object.values(EV));
    const names = Object.keys(triggers).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) expect(raised.has(n as (typeof EV)[keyof typeof EV]), n).toBe(true);
    for (const ev of Object.values(CUTSCENE_EVENTS)) expect(raised.has(ev as (typeof EV)[keyof typeof EV]), ev).toBe(true);
    // Every dialogue the mission plays is in the file.
    const known = new Set(defsFromFile(m50Dialogue).map((d) => d.id));
    for (const id of Object.keys(M50_LINE_OBJECTIVES)) expect(known.has(id), id).toBe(true);
    for (const n of M50_MISSION.objectives) if (n.type === 'talk') expect(known.has(n.dialogue), n.dialogue).toBe(true);
  });
});

describe('M50 director', () => {
  it('opens with the handler, then the optional goal, on a fresh run only', async () => {
    const f = setup();
    await f.step(4);
    expect(f.st.said.slice(0, 2)).toEqual(['M50_open', 'M50_opt']);
    expect(f.emitted(EV.optionalGoal)).toBe(true);
    const r = setup({ fresh: false });
    await r.step(4);
    expect(r.st.said).toEqual([]);
  });

  it('marks the optional only on the third wedge and keeps each wedge over a restart', async () => {
    const f = setup();
    await f.step();
    const cheese = (id: string, found: number): void => f.bus.emit('mission:event', { type: 'cheese', data: { id, found } });
    cheese('cheese_umbrella', 1);
    cheese('cheese_window', 2);
    expect(f.emitted(ALL_CHEESE.id)).toBe(false);
    cheese('cheese_futon', 3);
    expect(f.emitted(ALL_CHEESE.id)).toBe(true);
    expect(f.emitted(EV.cheeseAll)).toBe(true);
    expect(f.st.kept.has(KEEP.found('cheese_futon'))).toBe(true);

    // After a restart with two kept, the third still marks it.
    const g = setup({ kept: [KEEP.found('cheese_umbrella'), KEEP.found('cheese_window')], current: M50.denki });
    await g.step();
    g.bus.emit('mission:event', { type: 'cheese', data: { id: 'cheese_futon', found: 1 } });
    expect(g.emitted(ALL_CHEESE.id)).toBe(true);
  });

  it('two wedges never mark the optional', async () => {
    const f = setup();
    await f.step();
    f.bus.emit('mission:event', { type: 'cheese', data: { id: 'cheese_umbrella', found: 1 } });
    f.bus.emit('mission:event', { type: 'cheese', data: { id: 'cheese_futon', found: 2 } });
    expect(f.emitted(ALL_CHEESE.id)).toBe(false);
  });

  it('the way home says its line, waits for quiet, then asks for one story cut; the den ends the step', async () => {
    const f = setup({ current: M50.home, region: 'rooftops' });
    await f.step(2);
    expect(f.st.said).toContain('M50_end');
    expect(f.emitted(EV.home)).toBe(true);
    await f.step(40); // over a second of quiet
    expect(f.st.cuts).toEqual([[DEN_ID, DEN_ARRIVAL, 'tetsu_mat']]);
    await f.step(40);
    expect(f.st.cuts.length).toBe(1);
    expect(f.st.current).toBe(M50.home);
    f.st.region = DEN_ID;
    await f.step();
    expect(f.st.current).toBe(M50.mat);
  });

  it('a cameo line hides the goal ring until the next step', async () => {
    const f = setup({ current: M50.kobu });
    await f.step();
    f.bus.emit('dialogue:line', { speaker: 'kobu', text: 'x', index: 0, total: 2, dialogue: 'M50_kobu' });
    expect(f.st.hidden).toBe(true);
    f.host.complete(M50.kobu);
    await f.step();
    expect(f.st.current).toBe(M50.arcade);
    expect(f.st.hidden).toBe(false);
  });

  it('raises the ceremony events from the cutscene shots without saying its lines', async () => {
    const f = setup({ current: M50.ending, region: DEN_ID });
    await f.step();
    f.bus.emit('cutscene:shot', { shot: 'CH5_end_s2', index: 1 } as never);
    expect(f.emitted(EV.cutDen)).toBe(true);
    expect(f.st.said).toEqual([]);
  });

  it('the queue beat numbers follow the order', () => {
    expect(queueBeat(M50.kobu)).toBe(1);
    expect(queueBeat(M50.ending)).toBe(ORDER.length);
    expect(queueBeat(null)).toBe(0);
  });
});
