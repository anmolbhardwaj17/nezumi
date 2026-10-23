import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { GuardAct, GuardInfo } from '../../actors/ai/guard';
import type { KittenAct, KittenInfo, KittenSpec } from '../../actors/cat/kittenSystem';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { STAIRS_AT, BASKET_FEED, COOK_DOOR_AT, COOK_LOOK_AT, COOK_OUT_AFTER, COOK_STAND_MAX, DOOR_AT, EAT_SECONDS, EV, FISH_CAKE, KEEP, KITTEN_UNSEEN, M24 } from './data';
import { createM24Script } from './script';

/** A fake host for the M24 director: the objective, the region, the rat's feet and carry, the kitten and the cook it drives. */
function setup(opts: { current?: string; done?: string[]; region?: string; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: string[] = [];
  bus.on('mission:event', (e) => events.push(e.type));
  const st = {
    current: opts.current ?? M24.climb,
    done: opts.done ?? ([] as string[]),
    region: opts.region ?? 'ramen_kitchen',
    elapsed: 0,
    feet: [-1.2, 0, 0.85] as Vec3Tuple,
    carrying: null as string | null,
    kept: new Set<string>(opts.kept ?? []),
    laid: [] as PropSpec[],
    carried: [] as PropSpec[],
    interactables: [] as Interactable[],
    completed: [] as string[],
    kitten: null as (KittenSpec & { state: string; pos: Vec3Tuple; hidden: boolean; curling: boolean }) | null,
    acts: [] as KittenAct[],
    spawned: [] as ActorSpawn[],
    removed: 0,
    guard: null as GuardInfo | null,
    guardActs: [] as Array<GuardAct | null>,
    played: [] as string[],
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        st.played.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: () => true,
    checkpointAnchor: () => 'floor_drain',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => void st.completed.push(id),
    addProps: (specs) => {
      st.laid.push(...specs);
      return () => undefined;
    },
    carryProp: (spec) => {
      st.carried.push(spec);
      st.carrying = spec.id;
      return () => undefined;
    },
    carrying: () => st.carrying,
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => undefined;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    spawnKitten: (spec) => {
      st.kitten = { ...spec, state: spec.inBasket ? 'basket' : 'follow', pos: [...spec.basket], hidden: false, curling: false };
      return () => void (st.kitten = null);
    },
    kitten: () => (st.kitten ? ({ id: 'kit_shiro', state: st.kitten.state, pos: st.kitten.pos, hidden: st.kitten.hidden, curling: st.kitten.curling } as unknown as KittenInfo) : null),
    kittenAct: (op) => {
      st.acts.push(op);
      return true;
    },
    spawnActors: (list) => {
      st.spawned.push(...list);
      st.guard = { id: 'cook', pos: [...COOK_DOOR_AT], yaw: 0, state: 'patrol' } as unknown as GuardInfo;
      return () => {
        st.removed++;
        st.guard = null;
      };
    },
    guards: () => (st.guard ? [st.guard] : []),
    actGuard: (_id, act) => {
      st.guardActs.push(act);
      return true;
    },
  };
  const script = createM24Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const start = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  return { bus, st, script, step, start, events };
}

describe('M24 director (P4-029)', () => {
  it('the kitchen: the fish cake lies on the old cook\'s board until it is taken; the kitten cries through the door', () => {
    const { st, step, events } = setup();
    step(3);
    expect(st.laid.map((p) => p.id)).toEqual([FISH_CAKE.prop]);
    expect(st.laid[0]?.carry?.itemId).toBe(FISH_CAKE.itemId);
    expect(events).toContain(EV.hungry);
    const taken = setup({ current: M24.door, done: [M24.climb, M24.fishcake] });
    taken.step(0.5);
    expect(taken.st.laid).toHaveLength(0);
  });

  it('the alley: the fish cake back in the mouth, the hungry kitten held in its basket; fed, it eats and hops out', () => {
    const { st, step, bus, start, events } = setup({ current: M24.door, done: [M24.climb, M24.fishcake], region: 'back_alley' });
    st.feet = [...DOOR_AT];
    step(0.5);
    expect(st.carried.map((p) => p.id)).toEqual([FISH_CAKE.prop]);
    expect(st.kitten).toMatchObject({ inBasket: true, keepIn: true, state: 'basket' });
    start(M24.feed);
    const feed = st.interactables.find((i) => i.id === BASKET_FEED);
    expect(feed?.enabled?.()).toBe(true);
    bus.emit('item:deliver', { id: FISH_CAKE.prop, at: BASKET_FEED, pos: [...DOOR_AT] } as GameEvents['item:deliver']);
    expect(events).toContain(EV.fed);
    step(EAT_SECONDS - 0.2);
    expect(st.acts).toEqual([]);
    step(0.4);
    expect(st.acts).toEqual([{ kind: 'release' }]);
  });

  it('the lead: done in front of the stairs with the kitten close behind, not without it', () => {
    const { st, step, start } = setup({ current: M24.feed, done: [M24.climb, M24.fishcake, M24.door, M24.feed], region: 'back_alley' });
    step(0.2);
    start(M24.follow);
    if (!st.kitten) throw new Error('no kitten');
    st.feet = [STAIRS_AT[0], 0, STAIRS_AT[2]];
    st.kitten.state = 'basket';
    step(0.2);
    expect(st.completed).toEqual([]);
    st.kitten.state = 'follow';
    st.kitten.pos = [STAIRS_AT[0] - 0.5, 0, STAIRS_AT[2]];
    step(0.1);
    expect(st.completed).toEqual([M24.follow]);
  });

  it('the hide: the cook out at the warning, stood at the door until both are tucked in, then down the alley and back in', () => {
    const { st, step, start, events, bus } = setup({ current: M24.follow, done: [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow], region: 'back_alley' });
    step(0.2);
    start(M24.hide);
    step(0.1);
    expect(events).toContain(EV.cookNear);
    expect(st.spawned.map((s) => s.id)).toEqual(['cook']);
    expect(st.guardActs[0]).toMatchObject({ state: 'idle' });
    // Not hidden: he stands at the door until COOK_STAND_MAX.
    step(COOK_OUT_AFTER + 1);
    expect(st.guardActs).toHaveLength(1);
    bus.emit('player:hide', { hidden: true, spot: 'hide_trash_bags', kind: 'bag' });
    if (st.kitten) st.kitten.hidden = true;
    step(1.0);
    expect(st.guardActs).toHaveLength(1);
    step(0.7);
    expect(st.guardActs.at(-1)).toBeNull();
    expect(events).toContain('cook_out');
    // He looks down the alley, comes back to the door: gone; the kitten with Tetsu ends the beat.
    if (!st.guard || !st.kitten) throw new Error('no cook or kitten');
    st.guard.pos = [...COOK_LOOK_AT];
    step(0.1);
    st.guard.pos = [...COOK_DOOR_AT];
    st.kitten.state = 'hide';
    step(0.1);
    expect(st.removed).toBe(1);
    expect(events).toContain(EV.cookGone);
    expect(st.completed).toEqual([M24.hide]);
    expect(COOK_STAND_MAX).toBeGreaterThan(COOK_OUT_AFTER);
  });

  it('a cook who sees the kitten loses the optional for the run (kept) and the end has no "never knew"', async () => {
    const { st, step, bus, start, events } = setup({ current: M24.hide, done: [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow], region: 'back_alley' });
    step(0.2);
    bus.emit('kitten:state', { id: 'kit_shiro', from: 'sit', to: 'bolt', reason: 'seen by cook', pos: [9, 0, -0.8] });
    expect(st.kept.has(KEEP.seen)).toBe(true);
    expect(events).toContain(EV.kittenSeen);
    // P4-029 attempt 2: young Tetsu's kitten seen line, never the cook's alert line at Tetsu ("The cook saw!").
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 0));
      step(0.1);
    }
    expect(st.played).toContain('M24_kitten_seen');
    expect(st.played).not.toContain('M24_caught');
    start(M24.end);
    step(0.1);
    expect(events).not.toContain(EV.optionalDone);
    // Unseen all run: the end raises the optional's own event.
    const clean = setup({ current: M24.sleep, done: [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow, M24.hide, M24.sleep], region: 'back_alley' });
    const raw: string[] = [];
    clean.bus.on('mission:event', (e) => raw.push(e.type));
    clean.step(0.2);
    clean.start(M24.end);
    clean.step(0.1);
    expect(raw).toEqual(expect.arrayContaining([KITTEN_UNSEEN.id, EV.optionalDone]));
  });

  it('home: still on the stoop with the kitten close, it curls up against him; asleep a while, the beat ends', () => {
    const { st, step, bus, start } = setup({ current: M24.hide, done: [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow, M24.hide], region: 'back_alley' });
    step(0.2);
    start(M24.sleep);
    if (!st.kitten) throw new Error('no kitten');
    st.feet = [...DOOR_AT];
    st.kitten.state = 'sit';
    st.kitten.pos = [DOOR_AT[0], 0, DOOR_AT[2] + 0.4];
    step(1.3);
    expect(st.acts.at(-1)).toMatchObject({ kind: 'nestle' });
    bus.emit('kitten:state', { id: 'kit_shiro', from: 'sit', to: 'sleep', reason: 'sleep', pos: [...DOOR_AT] });
    step(2.5);
    expect(st.completed).toEqual([]);
    step(1.0);
    expect(st.completed).toEqual([M24.sleep]);
  });

  it('a restart in the alley after the feeding: the kitten spawns in its basket and hops straight out', () => {
    const { st, step } = setup({ current: M24.follow, done: [M24.climb, M24.fishcake, M24.door, M24.feed], region: 'back_alley', fresh: false, kept: [KEEP.ran] });
    step(0.2);
    expect(st.kitten).toMatchObject({ inBasket: true });
    expect(st.acts).toEqual([{ kind: 'release' }]);
    expect(st.carried).toHaveLength(0);
  });
});
