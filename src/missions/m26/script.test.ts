import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardAct, GuardInfo, GuardSeat } from '../../actors/ai/guard';
import type { RoutePoint } from '../../actors/ai/brain';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import { L12_X, PAGE } from '../../world/regions/sento/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CODE_KEY, EV, KEEP, LEAVE_AFTER, M26, MORI_ID, MORI_LOCKER_AT, OPEN_AFTER, PAGE_ITEM, PAGE_TAKE, PAGE_WHOLE, STAND_AFTER } from './data';
import { composeFinale, createM26Script } from './script';
import m26Dialogue from '../../data/dialogue/M26.json';

const INSIDE: Vec3Tuple = [L12_X, 0.02, 0.36];
const OUTSIDE: Vec3Tuple = [L12_X, 0, 0.85];

/** A fake host for the M26 director: the objective, the rat's feet and carry, the page's gnaw events, Mori and the attendant. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M26.lockers,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? [1, 0, 2.4]) as Vec3Tuple,
    carrying: null as string | null,
    kept: new Set<string>(opts.kept ?? []),
    carried: [] as PropSpec[],
    interactables: [] as Interactable[],
    completed: [] as string[],
    staged: [] as Array<Record<string, unknown> | null>,
    seats: [] as Array<GuardSeat | null>,
    routes: [] as RoutePoint[][],
    acts: [] as Array<GuardAct | null>,
    mori: { id: MORI_ID, pos: [0.8, 0, 9.5] as Vec3Tuple, state: 'idle', legs: 'idle', seated: true } as unknown as GuardInfo,
    codes: {} as Record<string, string>,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: () => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: () => true,
    checkpointAnchor: () => 'entrance_shoes',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'sento',
    done: () => st.done,
    complete: (id) => void st.completed.push(id),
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
    guards: () => [st.mori],
    seatGuard: (_id, seat) => {
      st.seats.push(seat);
      return true;
    },
    routeGuard: (_id, route) => {
      st.routes.push([...route]);
      return true;
    },
    actGuard: (_id, act) => {
      st.acts.push(act);
      return true;
    },
    stageRegion: (args) => void st.staged.push(args),
    secretCode: (key) => (st.codes[key] ??= '4821'),
  };
  const script = createM26Script(host);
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
  const raised = (type: string) => events.filter((e) => e.type === type);
  return { bus, st, script, step, start, events, raised };
}

describe('M26 director (P4-030)', () => {
  it('draws the evidence room code once per save and writes it on the page; the page is whole until it is gnawed', () => {
    const { st, step } = setup();
    step(0.5);
    expect(st.codes[CODE_KEY]).toBe('4821');
    expect(st.staged[0]).toEqual({ page: { code: '4821', state: 'whole' } });
  });

  it('the slit: into the box completes it (inside_locker); the gnaw objective gives the bonus', () => {
    const { st, step, start, raised } = setup({ current: M26.slit, done: [M26.lockers], feet: OUTSIDE });
    step(0.5);
    st.feet = [...INSIDE];
    step(0.2);
    expect(st.completed).toContain(M26.slit);
    expect(raised(EV.inside)).toHaveLength(1);
    start(M26.page);
    step(0.1);
    expect(raised(EV.optionalGoal)).toHaveLength(1);
  });

  it('a pulse near a full tear meter warns; Mori gets up at half the page, off his stool a moment later, to his locker', () => {
    const { st, step, start, bus, raised } = setup({ current: M26.page, done: [M26.lockers, M26.slit], feet: INSIDE });
    start(M26.page);
    step(0.5);
    bus.emit('gnaw:progress', { id: 'mori_page', progress: 0.3, tear: 0.6 });
    expect(raised(EV.tooFast)).toHaveLength(1);
    expect(raised(EV.moriLeaving)).toHaveLength(0);
    bus.emit('gnaw:progress', { id: 'mori_page', progress: 0.52, tear: 0.2 });
    expect(raised(EV.moriLeaving)).toHaveLength(1);
    step(STAND_AFTER - 0.2);
    expect(st.routes).toHaveLength(0);
    step(0.4);
    expect(st.seats).toEqual([null]);
    expect(st.routes).toHaveLength(1);
    expect(st.routes[0]?.[0]?.pos).toEqual([...MORI_LOCKER_AT]);
  });

  it('with no gnawing Mori still comes, LEAVE_AFTER s after the rat got in', () => {
    const { step, raised } = setup({ current: M26.page, done: [M26.lockers, M26.slit], feet: INSIDE });
    step(LEAVE_AFTER - 1);
    expect(raised(EV.moriLeaving)).toHaveLength(0);
    step(1.2);
    expect(raised(EV.moriLeaving)).toHaveLength(1);
  });

  it('whole: the page lies free, Take puts it in the teeth, completes the page, the optional is marked; the end talk has "Not one tear"', () => {
    const { st, step, bus, raised, events } = setup({ current: M26.page, done: [M26.lockers, M26.slit], feet: INSIDE });
    step(0.3);
    bus.emit('gnaw:done', { id: 'mori_page', torn: false });
    expect(events.some((e) => e.type === PAGE_WHOLE.id && e.data['source'] === 'm26')).toBe(true);
    const take = st.interactables.find((i) => i.id === PAGE_TAKE);
    expect(take?.enabled?.()).toBe(true);
    take?.use?.();
    expect(st.carried.map((p) => p.id)).toEqual([PAGE_ITEM]);
    expect(st.completed).toContain(M26.page);
    expect(st.staged.at(-1)).toEqual({ page: { state: 'taken' } });
    expect(raised(EV.pageTaken)[0]?.data).toMatchObject({ code: '4821', torn: false });
    expect(st.kept.has(KEEP.taken)).toBe(true);
    const fin = composeFinale(m26Dialogue, true).lines.map((l) => l.id);
    expect(fin).toEqual(['M26_170', 'M26_240', 'M26_180', 'M26_190']);
  });

  it('torn: the tear is kept, no page_whole, the end talk has no "Not one tear"', () => {
    const { st, step, bus, events, raised } = setup({ current: M26.page, done: [M26.lockers, M26.slit], feet: INSIDE });
    step(0.3);
    bus.emit('gnaw:torn', { id: 'mori_page', progress: 0.5 });
    bus.emit('gnaw:done', { id: 'mori_page', torn: true });
    expect(st.kept.has(KEEP.torn)).toBe(true);
    expect(raised(EV.torn)).toHaveLength(1);
    expect(events.some((e) => e.type === PAGE_WHOLE.id)).toBe(false);
    expect(composeFinale(m26Dialogue, false).lines.map((l) => l.id)).toEqual(['M26_170', 'M26_180', 'M26_190']);
  });

  it('Mori at his locker opens it: a rat still in the box is caught; out of it, he reaches in and says "Hm."', () => {
    const caught = setup({ current: M26.out, done: [M26.lockers, M26.slit, M26.page], feet: INSIDE, kept: [KEEP.taken] });
    caught.step(STAND_AFTER + 0.2);
    caught.st.mori = { ...caught.st.mori, pos: [...MORI_LOCKER_AT], state: 'patrol', legs: 'idle' } as GuardInfo;
    caught.step(OPEN_AFTER + 0.1);
    expect(caught.events.some((e) => e.type === 'caught' && e.data['by'] === MORI_ID)).toBe(true);

    const away = setup({ current: M26.drain, done: [M26.lockers, M26.slit, M26.page, M26.out], feet: OUTSIDE, kept: [KEEP.taken] });
    away.step(STAND_AFTER + 0.2);
    away.st.mori = { ...away.st.mori, pos: [...MORI_LOCKER_AT], state: 'patrol', legs: 'idle' } as GuardInfo;
    away.step(OPEN_AFTER + 0.1);
    expect(away.events.some((e) => e.type === 'caught')).toBe(false);
    expect(away.st.acts[0]).toMatchObject({ state: 'kneel' });
    expect(away.raised(EV.moriAtLocker)[0]?.data).toMatchObject({ found: false });
  });

  it('a restart after the page: the page back in the teeth, shown taken, Mori up for his locker again; out completes on the boards', () => {
    const { st, step, raised } = setup({ current: M26.out, done: [M26.lockers, M26.slit, M26.page], feet: OUTSIDE, kept: [KEEP.ran, KEEP.taken], fresh: false });
    step(0.3);
    expect(raised(EV.retry)).toHaveLength(1);
    expect(st.carried.map((p) => p.id)).toEqual([PAGE_ITEM]);
    expect(st.staged[0]).toEqual({ page: { code: '4821', state: 'taken' } });
    expect(raised(EV.moriLeaving)).toHaveLength(1);
    expect(st.completed).toContain(M26.out);
  });

  it('the bath hall: the steam and the first wet step once; a walking human close by is the feet line; a sleeper near is the lesson', () => {
    const { st, step, raised } = setup({ current: M26.drain, done: [M26.lockers, M26.slit, M26.page, M26.out], feet: [7.0, 0.015, 5.5] });
    step(0.2);
    expect(raised(EV.steam)).toHaveLength(1);
    expect(raised(EV.wetTiles)).toHaveLength(0);
    st.feet = [7.2, 0, 6.2];
    step(0.2);
    expect(raised(EV.wetTiles)).toHaveLength(1);
    st.mori = { id: 'attendant', pos: [7.6, 0, 6.4], state: 'patrol', legs: 'walk' } as unknown as GuardInfo;
    step(0.2);
    expect(raised(EV.feet)).toHaveLength(1);
    st.mori = { id: 'bather_bath', pos: [7.4, 0, 7.2], state: 'idle', legs: 'idle', sleep: { phase: 'asleep', wake: 0, snoring: true, look: 0, shouted: false } } as unknown as GuardInfo;
    step(0.2);
    expect(raised(EV.sleeping)).toHaveLength(1);
    expect(raised(EV.snore)).toHaveLength(1);
  });

  it('the page lies on the box floor in reach of the notebook', () => {
    expect(Math.hypot(PAGE.pos[0] - INSIDE[0], PAGE.pos[2] - INSIDE[2])).toBeLessThan(0.13);
  });
});
