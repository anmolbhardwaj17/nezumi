import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardInfo, GuardSeat } from '../../actors/ai/guard';
import type { ColliderDesc } from '../../physics/colliders';
import type { Interactable } from '../../systems/interact';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import type { MissionCookOptions, MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { COOK_ID, DISH_ID, EV, GRADE_A, GRADE_A_KEY, LOOK_RADIO, M10, TAKE } from './data';
import { COMPOSED, createM10Script, STOVE_COOK } from './script';

vi.setConfig({ testTimeout: 30_000 });

function setup(opts: { current?: string; done?: string[]; region?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const planks: boolean[] = [];
  bus.on('den:plank', (e) => planks.push(e.on));
  const st = {
    current: opts.current ?? M10.pipe,
    elapsed: 0,
    region: opts.region ?? 'den',
    done: opts.done ?? ([] as string[]),
    feet: [0, 0, 0] as Vec3Tuple,
    spawned: [] as string[],
    seats: [] as GuardSeat[],
    inter: new Map<string, Interactable>(),
    colliders: new Map<string, ColliderDesc[]>(),
    completed: [] as string[],
    kept: new Set<string>(),
    cooks: [] as Array<{ dish: string; opts: MissionCookOptions }>,
    cook: null as GuardInfo | null,
  };
  const anchors = { ...DEN_ANCHORS, ...KITCHEN_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        played.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: true,
    feet: () => st.feet,
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'tetsu_mat',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => {
      st.completed.push(id);
      st.done = [...st.done, id];
    },
    spawnActors: (list) => {
      st.spawned.push(...list.map((a) => a.id));
      return () => undefined;
    },
    addInteractable: (i) => {
      st.inter.set(i.id, i);
      return () => void st.inter.delete(i.id);
    },
    addColliders: (descs, tag) => {
      st.colliders.set(tag, [...descs]);
      return () => void st.colliders.delete(tag);
    },
    guards: () => (st.cook ? [st.cook] : []),
    seatGuard: (_id, seat) => {
      if (seat) st.seats.push(seat);
      return true;
    },
    openCooking: (dish, o) => {
      st.cooks.push({ dish, opts: o });
      return true;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM10Script(host);
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds; t += dt) {
      st.elapsed += dt;
      script.step(dt);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  const objective = async (id: string): Promise<void> => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
    await run(0.1);
  };
  const use = (id: string): void => {
    const i = st.inter.get(id);
    if (!i) throw new Error(`no interactable ${id}`);
    expect(i.enabled?.() ?? true, id).toBe(true);
    i.use?.();
  };
  return { bus, st, script, run, objective, use, played, events, planks };
}

describe('M10 director (P2-034)', () => {
  it('the den: the brief at the start, Ginko and Miso by the mat and the stove, the crate lid laid over the drain', async () => {
    const t = setup();
    await t.objective(M10.pipe);
    await t.run(0.2);
    expect(t.played[0]).toBe('M10_brief');
    expect(t.planks).toEqual([true]);
    expect([...t.st.colliders.keys()].sort()).toEqual(['m10_clan_ginko', 'm10_clan_miso']);
    expect(t.st.inter.has(STOVE_COOK.id)).toBe(true);
    t.script.dispose();
    expect(t.planks).toEqual([true, false]);
  });

  it('the kitchen: the cook spawned and seated; the three Take prompts finish their objectives in order, with their events', async () => {
    const t = setup({ region: 'ramen_kitchen', current: M10.candle, done: [M10.pipe] });
    await t.run(0.2);
    expect(t.st.spawned).toEqual([COOK_ID]);
    expect(t.st.seats[0]).toMatchObject({ yaw: Math.PI, seat: 0.47 });
    expect(t.st.colliders.has('m10_set')).toBe(true);
    expect(t.st.colliders.has('m10_candle')).toBe(true);
    // Only the current objective's thing can be taken.
    expect(t.st.inter.get(TAKE.salt.id)?.enabled?.()).toBe(false);
    t.use(TAKE.candle.id);
    expect(t.st.completed).toEqual([M10.candle]);
    expect(t.st.colliders.has('m10_candle')).toBe(false);
    await t.objective(M10.salt);
    t.use(TAKE.salt.id);
    await t.objective(M10.sake);
    expect(t.played).toContain('M10_cook');
    t.use(TAKE.sake.id);
    expect(t.st.completed).toEqual([M10.candle, M10.salt, M10.sake]);
    const types = t.events.map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining([EV.candle, EV.salt, EV.sake, EV.neverNoticed]));
    t.script.dispose();
  });

  it('the cook swivels to the radio on his cycle; a suspicious cook loses "He did not even see me"', async () => {
    const t = setup({ region: 'ramen_kitchen', current: M10.sake, done: [M10.pipe, M10.candle, M10.salt] });
    t.st.cook = { id: COOK_ID, seated: true, bodyYaw: Math.PI, state: 'idle' } as GuardInfo;
    await t.run(7.5);
    expect(t.st.seats.at(-1)?.yaw).toBeCloseTo(LOOK_RADIO);
    expect(t.st.seats.at(-1)?.counter).toBeLessThan(0.7);
    t.bus.emit('ai:state', { id: COOK_ID, from: 'idle', to: 'suspicious', reason: 'seen', archetype: 'night_cook' });
    t.use(TAKE.sake.id);
    expect(t.events.map((e) => e.type)).not.toContain(EV.neverNoticed);
    t.script.dispose();
  });

  it('beat 3: Miso\'s first stove line in the den, then the cook; the cook spot opens the minigame with her card lines', async () => {
    const t = setup({ region: 'den', current: M10.home, done: [M10.pipe, M10.candle, M10.salt, M10.sake] });
    await t.objective(M10.home);
    expect(t.events.map((e) => e.type)).toContain(EV.firstStove);
    expect(t.played).toContain('M10_stove');
    t.bus.emit('dialogue:line', { speaker: 'miso', text: 'First time at my stove?', index: 0, total: 1, dialogue: 'M10_stove', line: 'M10_360', seconds: 3 });
    await t.run(0.1);
    expect(t.st.completed).toContain(M10.home);
    await t.objective(M10.cook);
    expect(t.played).toContain(COMPOSED.go);
    t.use(STOVE_COOK.id);
    expect(t.st.cooks).toHaveLength(1);
    const c = t.st.cooks[0]!;
    expect(c.dish).toBe(DISH_ID);
    expect(c.opts.tipLines).toEqual({ season: COMPOSED.season, plate: COMPOSED.plate });
    expect(c.opts.gradeLines).toMatchObject({ A: COMPOSED.grade, S: COMPOSED.grade });
    c.opts.onTip?.('plate');
    expect(t.events.map((e) => e.type)).toContain(EV.tipPlate);
    c.opts.onDone({ dish: DISH_ID, grade: 'A', score: 0.8 });
    expect(t.st.kept.has(GRADE_A_KEY)).toBe(true);
    // The optional is marked by a raw event at the ceremony (it reaches the def's onEvent).
    t.st.done = [...t.st.done, M10.cook];
    await t.objective(M10.mat);
    expect(t.st.colliders.has('m10_clan_tetsu')).toBe(true);
    expect(t.played).toContain('M10_den');
    await t.objective(M10.end);
    expect(t.events.find((e) => e.type === GRADE_A && e.data?.['source'] === 'm10')).toBeDefined();
    expect(t.events.map((e) => e.type)).toContain(EV.ceremony);
    t.script.dispose();
  });
});
