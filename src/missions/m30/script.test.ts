import { describe, expect, it } from 'vitest';
import m30Dialogue from '../../data/dialogue/M30.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { ShiroInfo } from '../../actors/cat/shiro';
import { ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import { triggersOf } from '../../narrative/dialogueData';
import type { MissionScriptHost, MissionShiroOp } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { BAY, EV, KARASU_HELP, KEEP, M30, NO_PELLET, ORDER, SWOOP_BLIND } from './data';
import { BOSS_TRACK, composeFinale, composeKarasu, createM30Script, FINALE_ID } from './script';

/** A fake host for the M30 director: the objective (advanced by `complete`), the feet, the white cat's ops and snapshot. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  const music: Array<string | null> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  bus.on('music:boss', (e) => music.push(e.track));
  const st = {
    current: (opts.current ?? M30.karasu) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? [...(ROOFTOPS_ALL_ANCHORS['karasu_nest']?.pos as Vec3Tuple)]) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    shiroOps: [] as MissionShiroOp[],
    shiro: null as ShiroInfo | null,
    completed: [] as string[],
    marker: null as Vec3Tuple | null,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: (): Promise<boolean> => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => ROOFTOPS_ALL_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'karasu_nest',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'rooftops',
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
    shiro: (op) => {
      st.shiroOps.push(op);
      return true;
    },
    shiroInfo: () => st.shiro,
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: (p) => void (st.marker = p),
  };
  const script = createM30Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const raised = (type: string) => events.filter((e) => e.type === type);
  const shiroEv = (type: string, o: Partial<GameEvents['ai:shiro']> = {}): void => bus.emit('ai:shiro', { id: 'shiro', type, pos: [30, 0, 9], ...o });
  return { bus, st, script, step, events, raised, music, shiroEv };
}

const at = (n: string): Vec3Tuple => [...(ROOFTOPS_ALL_ANCHORS[n]?.pos as Vec3Tuple)];
const info = (o: Partial<ShiroInfo>): ShiroInfo => ({ id: 'shiro', state: 'stalk', stateTime: 0, pos: [30, 0, 9], yaw: 0, mode: 'move', sight: 0, rate: 0, seen: false, unseen: 0, known: null, spot: null, atSpot: false, lured: false, aim: null, leap: null, queue: [], qi: 0, blind: 0, ratDist: 5, memory: {}, considered: [], eye: { state: 'idle', meter: 0 }, caught: false, ...o });
const DONE_TO = (id: string): string[] => ORDER.slice(0, ORDER.indexOf(id as (typeof ORDER)[number])) as string[];

describe('M30 director (P4-034)', () => {
  it('every trigger of M30.json is a real event: a beat, start, idle, or an event the script, the hunter or the region raises', () => {
    const real = new Set(['start', 'beat:1', 'beat:2', 'beat:3', 'beat:4', 'idle:30', 'event:detected', 'event:sign_tilt', ...Object.values(EV).map((e) => `event:${e}`), 'event:shiro_stalking_2', 'event:shiro_stalking_3']);
    const all = Object.keys(triggersOf(m30Dialogue));
    expect(all.length).toBeGreaterThan(10);
    for (const t of all) expect(real.has(t), t).toBe(true);
    for (const b of (m30Dialogue as { barks: Array<{ trigger: string }> }).barks) expect(real.has(b.trigger), b.trigger).toBe(true);
  });

  it("composes Karasu's talk (the opening and the warning) and the end (the tilt, the pin, Haru alone; Ginko's no pellets when earned)", () => {
    const k = composeKarasu(m30Dialogue).lines.map((l) => l.id);
    expect(k[0]).toBe('M30_010');
    expect(k).toContain('M30_070');
    const f = composeFinale(m30Dialogue, true).lines.map((l) => l.id);
    expect(f.slice(0, 2)).toEqual(['M30_200', 'M30_210']);
    expect(f).toContain('M30_250');
    expect(f.at(-1)).toBe('M30_330');
    expect(composeFinale(m30Dialogue, false).lines.map((l) => l.id)).not.toContain('M30_330');
  });

  it('phase 1: the white cat appears held at the tanks with the boss music; his line starts the hunt; a missed pounce ends it with Karasu\'s swoop', () => {
    const t = setup({ current: M30.cross, done: DONE_TO(M30.cross), feet: at('m30_d_entry') });
    t.step();
    t.st.done = [...t.st.done, M30.cross];
    t.st.current = M30.tanks;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.tanks, source: 'mission' } });
    t.step();
    expect(t.st.shiroOps[0]).toMatchObject({ op: 'appear', anchor: 'm30_shiro_appear' });
    expect(t.music.at(-1)).toBe(BOSS_TRACK);
    expect(t.raised(EV.appears)).toHaveLength(1);
    expect(t.st.shiroOps.some((o) => o.op === 'hunt')).toBe(false);
    t.bus.emit('dialogue:line', { speaker: 'shiro', text: '', index: 0, total: 1, line: 'M30_090', seconds: 2 });
    t.step(2.2);
    expect(t.st.shiroOps.find((o) => o.op === 'hunt')).toMatchObject({ op: 'hunt', state: 'stalk' });
    t.shiroEv('state', { from: 'ambush', to: 'pounce' });
    expect(t.raised(EV.ambush)).toHaveLength(1);
    expect(t.raised(EV.pounceTell)).toHaveLength(1);
    t.shiroEv('land', { data: { hit: false } });
    expect(t.st.completed).toEqual([M30.tanks]);
    expect(t.st.shiroOps.find((o) => o.op === 'swoop')).toEqual({ op: 'swoop', seconds: SWOOP_BLIND, crow: KARASU_HELP });
    expect(t.raised(EV.crowHelp)).toHaveLength(1);
    expect(t.st.current).toBe(M30.maze);
  });

  it('phase 2: his lose ends the maze; he is held where he lost Haru; a restart in phase 2 brings him back stalking', () => {
    const t = setup({ current: M30.maze, done: DONE_TO(M30.maze), feet: at('maze_mid'), fresh: false, kept: [KEEP.ran] });
    t.step();
    expect(t.raised(EV.retry)).toHaveLength(1);
    expect(t.st.shiroOps[0]).toMatchObject({ op: 'appear', anchor: 'm30_amb_nw' });
    t.step(2.5);
    expect(t.st.shiroOps.find((o) => o.op === 'hunt')).toEqual({ op: 'hunt', state: 'stalk' });
    t.shiroEv('lose');
    expect(t.st.completed).toEqual([M30.maze]);
    expect(t.raised(EV.lost)).toHaveLength(1);
    expect(t.st.shiroOps.at(-1)).toEqual({ op: 'hold' });
  });

  it('phase 3: on the sign he comes back and is lured to the bay; the sign down on him traps him (the end)', () => {
    const t = setup({ current: M30.sign, done: DONE_TO(M30.sign), feet: at('d_leg_foot') });
    t.step();
    t.st.feet = at('neon_sign');
    t.st.done = [...t.st.done, M30.sign];
    t.st.current = M30.lure;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.lure, source: 'mission' } });
    t.step();
    const ops = t.st.shiroOps.map((o) => o.op);
    expect(ops).toEqual(['appear', 'hunt', 'lure']);
    expect(t.st.shiroOps[2]).toEqual({ op: 'lure', anchor: BAY, yaw: 0 });
    t.st.shiro = info({ state: 'ambush', pos: [35.0, 2.6, 1.9], yaw: Math.PI / 2, lured: true, spot: BAY });
    t.step();
    expect(t.raised(EV.onCatwalk)).toHaveLength(1);
    t.shiroEv('arrived', { data: { spot: BAY } });
    t.step();
    expect(t.st.marker).not.toBeNull();
    const bay = at(BAY);
    t.st.shiro = info({ state: 'ambush', pos: bay, yaw: 0, lured: true, spot: BAY, atSpot: true });
    t.bus.emit('mission:event', { type: 'sign_tilt', data: { id: 'neon_sign' } });
    expect(t.st.completed).toEqual([M30.lure]);
    expect(t.st.shiroOps.at(-1)).toEqual({ op: 'hold' });
    expect(t.raised(EV.trapped)).toHaveLength(1);
    // The end: the boss music off, the pin raised; no pellet thrown: the optional.
    t.step();
    expect(t.music.at(-1)).toBeNull();
    expect(t.raised(EV.pin)).toHaveLength(1);
    expect(t.raised(NO_PELLET.id)).toHaveLength(1);
    expect(t.raised(EV.early)).toHaveLength(0);
  });

  it('the stay gnawed before he is under the sign: not trapped, the fail sign_early (the def fails the run)', () => {
    const t = setup({ current: M30.lure, done: DONE_TO(M30.lure), feet: at('neon_sign') });
    t.step();
    t.st.shiro = info({ state: 'ambush', pos: [28.6, 0, 3.4], yaw: Math.PI / 2, lured: true, spot: BAY });
    t.bus.emit('mission:event', { type: 'sign_tilt', data: { id: 'neon_sign' } });
    expect(t.st.completed).toEqual([]);
    expect(t.raised(EV.early).length).toBeGreaterThanOrEqual(1);
    expect(t.events.some((e) => e.type === EV.early && e.data['source'] === 'm30')).toBe(true);
  });

  it('a pellet thrown loses the optional and Ginko\'s line from the end', () => {
    const t = setup({ current: M30.lure, done: DONE_TO(M30.lure), feet: at('neon_sign') });
    t.bus.emit('throw:event', { phase: 'toss', item: 'pepper_pellet', at: [0, 0, 0] });
    t.st.current = M30.end;
    t.bus.emit('mission:event', { type: 'objective_start', data: { id: M30.end, source: 'mission' } });
    t.step();
    expect(t.raised(NO_PELLET.id)).toHaveLength(0);
    expect(t.st.kept.has(KEEP.pellet)).toBe(true);
    expect(FINALE_ID).toBe('M30_end_final');
  });
});
