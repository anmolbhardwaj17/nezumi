import { describe, expect, it } from 'vitest';
import m40Dialogue from '../../data/dialogue/M40.json';
import ch4End from '../../data/cutscenes/CH4_end.json';
import missions from '../../../harness/data/missions.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { ARENA_ANCHORS } from '../../world/regions/storm_drains/arenaLayout';
import { M40_MISSION } from '../defs/M40';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { EV, KEEP, M40, ORDER, PARRY, WIN_MAX, WIN_SETTLE } from './data';
import { createM40Script, CUTSCENE_EVENTS, M40_HINTS, M40_LINE_OBJECTIVES } from './script';

/** The boss brain's own `mission:event`s (gonzoBrain.ts `mission(...)`). */
const BRAIN_EVENTS = ['gonzo_enters', 'gonzo_charge_tell', 'gonzo_charge', 'gonzo_miss', 'gonzo_slam_tell', 'gonzo_stunned', 'gonzo_hurt', 'grunts_summoned', 'junk_throw', 'gonzo_bite_tell', 'parry', 'arena_flood', 'retry_phase1', 'retry_phase2', 'retry_phase3', 'gonzo_beaten'];

/** A fake host for the M40 director: the objective (advanced by `complete`), the feet, the region staging it sends. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: (opts.current ?? M40.enter) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? [...(ARENA_ANCHORS['arena_face']?.pos as Vec3Tuple)]) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    staged: [] as Array<Record<string, unknown>>,
    completed: [] as string[],
    marker: null as Vec3Tuple | null,
    hidden: false,
    hint: null as string | null,
    said: [] as string[],
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        st.said.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => ARENA_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'arena',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'storm_drains',
    done: () => st.done,
    complete: (id) => {
      if (st.current !== id) return;
      st.completed.push(id);
      st.done = [...st.done, id];
      const next = ORDER[ORDER.indexOf(id as (typeof ORDER)[number]) + 1] ?? null;
      st.current = next;
      bus.emit('mission:event', { type: 'objective_complete', data: { id, source: 'mission' } });
      if (next) bus.emit('mission:event', { type: 'objective_start', data: { id: next, source: 'mission' } });
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: (p) => void (st.marker = p),
    hideMarker: (on) => void (st.hidden = on),
    setHint: (t) => void (st.hint = t),
    // The fight starts as the region's staging does: the brain's boss:phase at once.
    stageRegion: (a) => {
      if (!a) return;
      st.staged.push(a);
      const b = a['boss'] as { fight?: number } | undefined;
      if (b?.fight) bus.emit('boss:phase', { id: 'gonzo', n: b.fight, retry: false });
    },
  };
  const script = createM40Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const perfect = (): void => bus.emit('player:shield', { phase: 'perfect', by: 'gonzo', kind: 'bite', pos: [0, 0, 0] });
  const block = (): void => bus.emit('player:shield', { phase: 'block', by: 'gonzo', kind: 'bite', cost: 0.05, pos: [0, 0, 0] });
  return { bus, st, host, script, step, events, perfect, block };
}

describe('M40 "King of the Gutter" (P5-033)', () => {
  it('matches missions.json M40: start, end, time, weather, era, play_as, regions, reward', () => {
    const m = (missions as { missions: Array<Record<string, unknown>> }).missions.find((x) => x['id'] === 'M40') as Record<string, unknown>;
    expect(M40_MISSION.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(`${M40_MISSION.start.region}.${M40_MISSION.start.anchor}`).toBe(m['start']);
    expect(M40_MISSION.regions).toEqual(m['regions']);
    expect(M40_MISSION.variant).toEqual({ time: m['time'], weather: m['weather'], era: m['era'] });
    expect(M40_MISSION.playAs).toBe(m['play_as']);
    expect(M40_MISSION.reward).toBe((m['reward'] as { cheese: number }).cheese);
    expect((m['reward'] as { unlocks: string[] }).unlocks).toEqual(['foil_tooth']);
    expect(M40_MISSION.gadget).toBe('bottlecap_shield');
    // The last objective is the finale cutscene, straight after phase 3 (no step between).
    expect(M40_MISSION.objectives.at(-1)).toMatchObject({ id: M40.end, type: 'cutscene', cutscene: 'CH4_end', after: [M40.phase3] });
    expect(M40_MISSION.checkpoints.map((c) => c.done.length)).toEqual([1, 2, 3]);
    expect(M40_MISSION.cheese).toHaveLength(3);
  });

  it('every trigger of M40.json is a real event the brain or the script raises (or a beat, the start, a checkpoint, an idle)', () => {
    const events = new Set<string>([...Object.values(EV), ...BRAIN_EVENTS]);
    const t = triggersOf(m40Dialogue) as Record<string, string[]>;
    const bad = Object.keys(t).filter((k) => {
      if (k === 'start' || /^beat:[2-4]$/.test(k) || /^checkpoint:[1-3]$/.test(k) || /^idle:\d+$/.test(k)) return false;
      const m = /^event:(.+)$/.exec(k);
      return !m || !events.has(m[1] as string);
    });
    expect(bad).toEqual([]);
    const { _events: _note, ...rest } = m40Dialogue as Record<string, unknown>;
    expect(JSON.stringify(rest)).not.toMatch(/grunt_summoned"/);
    const barks = new Set(m40Dialogue.barks.map((b) => b.id));
    for (const d of defsFromFile(m40Dialogue).filter((x) => !barks.has(x.id))) expect(M40_LINE_OBJECTIVES[d.id], d.id).toBeDefined();
    // CH4_end's shots say the finale's lines; the script raises the events of the shots that start them.
    expect(Object.keys(CUTSCENE_EVENTS).every((s) => ch4End.shots.some((x) => x.id === s))).toBe(true);
  });

  it('the walk in, then the fight from phase 1 where Haru stands; each boss:phase ends a phase objective, a retry does not', () => {
    const h = setup();
    h.step(0.1);
    expect(h.st.staged).toEqual([]);
    h.host.complete(M40.enter);
    h.step(0.1);
    expect(h.st.staged[0]).toEqual({ boss: { fight: 1, placeHaru: false } });
    expect(h.st.current).toBe(M40.phase1);
    h.bus.emit('boss:phase', { id: 'gonzo', n: 1, retry: true });
    expect(h.st.current).toBe(M40.phase1);
    h.bus.emit('boss:phase', { id: 'gonzo', n: 2, retry: false });
    expect(h.st.current).toBe(M40.phase2);
    h.bus.emit('boss:phase', { id: 'gonzo', n: 3, retry: false });
    expect(h.st.current).toBe(M40.phase3);
    expect(h.st.staged).toHaveLength(1);
  });

  it('a start at a checkpoint starts the fight at its phase with Haru on its start', () => {
    const h = setup({ current: M40.phase2, done: [M40.enter, M40.phase1], fresh: false });
    h.step(0.05);
    expect(h.st.staged[0]).toEqual({ boss: { fight: 2, placeHaru: true } });
  });

  it('markers point where the player goes: valve A until it is open, valve B until it is open, then the lane', () => {
    const h = setup({ current: M40.phase2, done: [M40.enter, M40.phase1], fresh: false });
    h.step(0.05);
    expect(h.st.hidden).toBe(false);
    h.bus.emit('valve:open', { id: 'valve_a', pos: [0, 0, 0] });
    h.step(0.05);
    expect(h.st.hidden).toBe(true);
    expect(h.st.hint).toBe(M40_HINTS.phase2Open);
    h.bus.emit('boss:phase', { id: 'gonzo', n: 3, retry: false });
    h.step(0.05);
    expect(h.st.hidden).toBe(false);
    expect(h.st.marker).toBeNull();
    h.bus.emit('valve:open', { id: 'valve_b', pos: [0, 0, 0] });
    h.step(0.05);
    expect(h.st.marker).not.toBeNull();
    expect(h.st.hint).toBe(M40_HINTS.phase3Open);
    expect(h.events.some((e) => e.type === EV.valveBOpen)).toBe(true);
  });

  it('the optional counts perfect blocks only: 4 perfect and 3 plain is not done, the 5th perfect is (kept over restarts)', () => {
    const h = setup({ current: M40.phase3, done: [M40.enter, M40.phase1, M40.phase2], fresh: false });
    h.step(0.05);
    for (let i = 0; i < 4; i++) h.perfect();
    for (let i = 0; i < 3; i++) h.block();
    expect(h.events.filter((e) => e.type === PARRY.id)).toHaveLength(0);
    expect(h.events.filter((e) => e.type === 'parry_count').map((e) => e.data['n'])).toEqual([1, 2, 3, 4]);
    // A restart remakes the script: the kept count carries on.
    h.script.dispose();
    const h2 = setup({ current: M40.phase3, done: [M40.enter, M40.phase1, M40.phase2], fresh: false, kept: [...h.st.kept] });
    h2.step(0.05);
    h2.perfect();
    expect(h2.events.filter((e) => e.type === PARRY.id)).toHaveLength(1);
    expect(h2.events.some((e) => e.type === EV.optionalDone)).toBe(true);
    expect(h2.st.kept.has(KEEP.parry(5))).toBe(true);
    // A sixth counts no more.
    h2.perfect();
    expect(h2.events.filter((e) => e.type === PARRY.id)).toHaveLength(1);
  });

  it('the win: phase 3 ends once the slam settled and Haru stood still, at the latest WIN_MAX s after boss:end', () => {
    const h = setup({ current: M40.phase3, done: [M40.enter, M40.phase1, M40.phase2], fresh: false });
    h.step(0.05);
    h.bus.emit('boss:end', { id: 'gonzo', outcome: 'won' });
    h.step(WIN_SETTLE - 0.2);
    expect(h.st.current).toBe(M40.phase3);
    h.step(0.4);
    expect(h.st.current).toBe(M40.end);
    // Moving all the time: the cap ends it.
    const m = setup({ current: M40.phase3, done: [M40.enter, M40.phase1, M40.phase2], fresh: false });
    m.step(0.05);
    m.bus.emit('boss:end', { id: 'gonzo', outcome: 'won' });
    for (let i = 0; i < WIN_MAX * 60 - 6; i++) {
      m.st.feet = [m.st.feet[0] + 0.02, m.st.feet[1], m.st.feet[2]];
      m.step(1 / 60);
    }
    expect(m.st.current).toBe(M40.phase3);
    m.step(0.2);
    expect(m.st.current).toBe(M40.end);
  });

  it('script events: valve turns, a hit (rate limited), the flood with Haru low, the slam, CH4_end shots', () => {
    const h = setup({ current: M40.phase3, done: [M40.enter, M40.phase1, M40.phase2], fresh: false, feet: [-12.7, 0, -19.5] });
    h.step(0.05);
    expect(h.events.some((e) => e.type === EV.highGround)).toBe(true);
    h.bus.emit('valve:turn', { id: 'valve_b', pos: [0, 0, 0] });
    h.bus.emit('player:hurt', { n: 1, source: 'gonzo', pips: 2, max: 3, pos: [0, 0, 0], knockout: false });
    h.bus.emit('player:hurt', { n: 1, source: 'gonzo', pips: 1, max: 3, pos: [0, 0, 0], knockout: false });
    h.bus.emit('gonzo:slam', { id: 'gonzo', from: [0, 0, 0], pos: [1, 0, 0], carried: 1 });
    h.bus.emit('cutscene:shot', { id: 'CH4_end', shot: 'CH4_end_s3', index: 2, still: false, fallback: 'none', clear: true });
    const types = h.events.map((e) => e.type);
    expect(types.filter((t) => t === EV.valveB)).toHaveLength(1);
    expect(types.filter((t) => t === EV.haruHit)).toHaveLength(1);
    expect(types).toContain(EV.slammed);
    expect(types).toContain(EV.cutReveal);
    expect(types).toContain(EV.optionalGoal);
  });
});
