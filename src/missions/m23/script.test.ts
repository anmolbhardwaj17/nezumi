import { describe, expect, it } from 'vitest';
import m23Dialogue from '../../data/dialogue/M23.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardInfo } from '../../actors/ai/guard';
import type { ShiroInfo } from '../../actors/cat/shiro';
import type { Interactable } from '../../systems/interact';
import { SHRINE_ANCHORS } from '../../world/regions/inari_shrine/layout';
import type { MissionScriptHost, MissionShiroOp } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CAPSULE_TAKE, EV, HUNT_AFTER, HUNT_CUE_LINE, HUNT_RESTART, KEEP, M23, NO_PELLET, ORDER, PERCH, PRIEST_ID } from './data';
import { composeFinale, createM23Script } from './script';

/** A fake host for the M23 director: the objective (advanced by `complete`), the feet, the guards, the white cat's ops. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: (opts.current ?? M23.gate) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? [...(SHRINE_ANCHORS['steps_bottom']?.pos as Vec3Tuple)]) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    interactables: [] as Interactable[],
    objects: 0,
    removedObjects: 0,
    guards: [] as GuardInfo[],
    shiroOps: [] as MissionShiroOp[],
    shiro: null as ShiroInfo | null,
    completed: [] as string[],
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: (): Promise<boolean> => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => (SHRINE_ANCHORS as Record<string, { pos: Vec3Tuple }>)[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'steps_bottom',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'inari_shrine',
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
    addObject: () => {
      st.objects++;
      return () => void st.removedObjects++;
    },
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => undefined;
    },
    guards: () => st.guards,
    shiro: (op) => {
      st.shiroOps.push(op);
      return true;
    },
    shiroInfo: () => st.shiro,
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: () => undefined,
  };
  const script = createM23Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  return { bus, st, script, step, events, raised: (type: string) => events.filter((e) => e.type === type) };
}

const at = (n: string): Vec3Tuple => [...(SHRINE_ANCHORS[n]?.pos as Vec3Tuple)];
const shiroInfo = (o: Partial<ShiroInfo>): ShiroInfo => ({ id: 'shiro', state: 'stalk', stateTime: 0, pos: [10, 0, 7], yaw: 0, mode: 'move', sight: 0, rate: 0, seen: false, unseen: 0, known: null, spot: null, atSpot: false, lured: false, aim: null, leap: null, queue: [], qi: 0, blind: 0, ratDist: 5, memory: {}, considered: [], eye: { state: 'idle', meter: 0 }, caught: false, ...o });

describe('M23 director (P4-028)', () => {
  it('lays the capsule on the offering table with a Take prompt for the capsule objective; taken, it is done and gone', () => {
    const t = setup({ current: M23.capsule, done: [M23.gate, M23.tunnel], feet: at('offering_table') });
    t.step();
    expect(t.st.objects).toBe(1);
    const take = t.st.interactables.find((i) => i.id === CAPSULE_TAKE);
    expect(take?.needsFreeMouth).toBe(true);
    expect(take?.enabled?.()).toBe(true);
    take?.use?.();
    expect(t.st.completed).toEqual([M23.capsule]);
    expect(t.st.removedObjects).toBe(1);
    t.step();
    // The capsule is empty: Haru's lines on it.
    expect(t.raised(EV.capsule)).toHaveLength(1);
    expect(take?.enabled?.()).toBe(false);
    t.script.dispose();
  });

  it('the tunnel objective is done once the feet pass its east end (on the crossbeams too)', () => {
    const t = setup({ current: M23.tunnel, done: [M23.gate], feet: [15.2, 2.05, 5.85] });
    t.step(0.2);
    expect(t.st.completed).toEqual([]);
    t.st.feet = [15.8, 1.75, 5.85];
    t.step(0.1);
    expect(t.st.completed).toEqual([M23.tunnel]);
    t.script.dispose();
  });

  it('home: out of the tunnel mouth the white cat appears on the fox statue (held); he hunts on Haru\'s cue line', () => {
    const t = setup({ current: M23.home, done: [M23.gate, M23.tunnel, M23.capsule], feet: [9.0, 0.015, 5.0] });
    t.step(0.5);
    expect(t.st.shiroOps).toEqual([]);
    t.st.feet = [7.2, 0.015, 4.8];
    t.step(0.1);
    expect(t.st.shiroOps).toEqual([{ op: 'appear', anchor: PERCH, yaw: expect.any(Number) }]);
    expect(t.raised(EV.appears)).toHaveLength(1);
    t.step(3);
    expect(t.st.shiroOps).toHaveLength(1);
    t.bus.emit('dialogue:line', { speaker: 'haru', text: '', index: 3, total: 4, line: HUNT_CUE_LINE });
    expect(t.st.shiroOps[1]).toEqual({ op: 'hunt', state: 'stalk' });
    expect(t.st.completed).toEqual([M23.home]);
    t.script.dispose();
  });

  it('home: a dropped cue line does not leave him sitting there (the hunt on the clock)', () => {
    const t = setup({ current: M23.home, done: [M23.gate, M23.tunnel, M23.capsule], feet: [7.2, 0.015, 4.8] });
    t.step(HUNT_AFTER - 0.5);
    expect(t.st.shiroOps.map((o) => o.op)).toEqual(['appear']);
    t.step(1);
    expect(t.st.shiroOps.map((o) => o.op)).toEqual(['appear', 'hunt']);
    t.script.dispose();
  });

  it('a restart in the chase: the cat on the fox statue again, the hunt after a moment, the retry line', () => {
    const done = [M23.gate, M23.tunnel, M23.capsule, M23.home];
    const t = setup({ current: M23.escape, done, fresh: false, kept: [KEEP.ran], feet: at('m23_chase') });
    expect(t.raised(EV.retry)).toHaveLength(1);
    t.step(0.2);
    expect(t.st.shiroOps.map((o) => o.op)).toEqual(['appear']);
    t.step(HUNT_RESTART);
    expect(t.st.shiroOps.map((o) => o.op)).toEqual(['appear', 'hunt']);
    t.script.dispose();
  });

  it('the escape: up a pole out of his reach (not on a top he can jump to), the predicts, pounce and lose lines', () => {
    const done = [M23.gate, M23.tunnel, M23.capsule, M23.home];
    const t = setup({ current: M23.escape, done, fresh: false, kept: [KEEP.ran], feet: at('m23_chase') });
    t.step(HUNT_RESTART + 0.2);
    t.bus.emit('ai:shiro', { id: 'shiro', type: 'ambush', pos: [6, 0, 7], data: { spot: 'amb_chain' } });
    expect(t.raised(EV.predicts)).toHaveLength(1);
    t.bus.emit('ai:shiro', { id: 'shiro', type: 'tell', pos: [6, 0, 7], data: { aim: [7, 0, 5] } });
    expect(t.raised(EV.pounce)).toHaveLength(1);
    // On the offering table (0.9 m, a top he jumps to): not out of reach.
    t.st.feet = [19.6, 0.9, 6.0];
    t.step(0.2);
    expect(t.st.completed).toEqual([]);
    // Up the lantern pole 0.7 m.
    t.bus.emit('player:mode', { from: 'ground', to: 'climb', reason: 'pole' });
    t.st.feet = [9.0, 0.7, 7.62];
    t.step(0.1);
    expect(t.st.completed).toEqual([M23.escape]);
    expect(t.raised(EV.escaped)).toHaveLength(1);
    t.bus.emit('ai:shiro', { id: 'shiro', type: 'lose', pos: [20, 0, 7], data: { route: 'none' } });
    expect(t.raised(EV.lostYou)).toHaveLength(1);
    t.script.dispose();
  });

  it('the pellet: "throw it now" when he is after Haru close by; a sneeze is the hit; a throw loses the optional (kept)', () => {
    const done = [M23.gate, M23.tunnel, M23.capsule, M23.home];
    const t = setup({ current: M23.escape, done, fresh: false, kept: [KEEP.ran], feet: at('m23_chase') });
    t.step(HUNT_RESTART + 0.2);
    t.st.shiro = shiroInfo({ state: 'ambush', atSpot: false, ratDist: 2 });
    t.step(0.1);
    expect(t.raised(EV.pelletReady)).toHaveLength(0);
    t.st.shiro = shiroInfo({ state: 'chase', ratDist: 2.5 });
    t.step(0.1);
    expect(t.raised(EV.pelletReady)).toHaveLength(1);
    t.bus.emit('throw:event', { phase: 'toss', item: 'pepper_pellet', at: [7, 0, 5] });
    expect(t.st.kept.has(KEEP.pellet)).toBe(true);
    t.bus.emit('ai:sneeze', { id: 'shiro', kind: 'walker', pos: [6, 0, 6], seconds: 3, puff: 'p1' });
    expect(t.raised(EV.pelletHit)).toHaveLength(1);
    // Hunted, into a gap between the torii posts: "Tight for a cat".
    t.bus.emit('player:mode', { from: 'ground', to: 'squeeze', reason: 'squeeze' });
    expect(t.raised(EV.tunnel)).toHaveLength(1);
    t.script.dispose();
  });

  it('the forecourt: the priest close by, the priest hearing something, a loud step on the gravel', () => {
    const t = setup({ current: M23.gate, feet: [4.5, 0.015, 5.0] });
    t.st.guards = [{ id: PRIEST_ID, pos: [4.4, 0, 2.0] } as unknown as GuardInfo];
    t.step(0.1);
    expect(t.raised(EV.priestNear)).toHaveLength(1);
    expect(t.raised(EV.optionalGoal)).toHaveLength(1);
    t.bus.emit('ai:state', { id: PRIEST_ID, from: 'patrol', to: 'suspicious', reason: 'heard', archetype: 'priest' });
    expect(t.raised(EV.priestNotice)).toHaveLength(1);
    t.bus.emit('noise:emit', { kind: 'step', pos: [5, 0, 6], radius: 0.6, surface: 'gravel', source: 'player' });
    expect(t.raised(EV.gravelLoud)).toHaveLength(0);
    t.bus.emit('noise:emit', { kind: 'step', pos: [5, 0, 6], radius: 2.5, surface: 'gravel', source: 'player' });
    expect(t.raised(EV.gravelLoud)).toHaveLength(1);
    t.script.dispose();
  });

  it('the end talk: with no pellet thrown, the raw no_pellet for the optional and Denki\'s "a gift for nothing" last', () => {
    const done = [M23.gate, M23.tunnel, M23.capsule, M23.home, M23.escape, M23.eaves, M23.cable];
    const t = setup({ current: M23.end, done, fresh: false, kept: [KEEP.ran] });
    t.step(0.1);
    expect(t.events.some((e) => e.type === NO_PELLET.id && e.data['source'] === 'm23')).toBe(true);
    expect(t.raised(EV.optionalDone)).toHaveLength(1);
    t.script.dispose();
    expect(composeFinale(m23Dialogue, true).lines.map((l) => l.id)).toEqual(['M23_270', 'M23_280', 'M23_340']);
    expect(composeFinale(m23Dialogue, false).lines.map((l) => l.id)).toEqual(['M23_270', 'M23_280', 'M23_290']);
    const thrown = setup({ current: M23.end, done, fresh: false, kept: [KEEP.ran, KEEP.pellet] });
    thrown.step(0.1);
    expect(thrown.events.some((e) => e.type === NO_PELLET.id)).toBe(false);
    thrown.script.dispose();
  });
});
