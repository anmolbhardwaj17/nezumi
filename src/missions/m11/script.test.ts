import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardInfo } from '../../actors/ai/guard';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { Interactable } from '../../systems/interact';
import { PACHINKO_ANCHORS } from '../../world/regions/pachinko/layout';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CAPSULE } from '../m04/capsule';
import { BAGMAN_ID, CAMERA_ID, CUSTOMER, CUSTOMER_ID, DROP, EV, KEEP, M11 } from './data';
import { createM11Script } from './script';

/** A fake host for the M11 director: the region, the objective, the rat's feet, the guards it reports, what the script did. */
function setup(opts: { current?: string; region?: string; done?: string[]; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M11.doors,
    region: opts.region ?? 'shotengai',
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: [26.0, 0, -2.9] as Vec3Tuple,
    spawned: [] as ActorSpawn[],
    removed: [] as string[],
    inter: new Map<string, Interactable>(),
    carrying: null as string | null,
    completed: [] as string[],
    kept: new Set<string>(opts.kept ?? []),
    guards: [] as GuardInfo[],
    played: [] as string[],
  };
  const anchors = { ...SHOTENGAI_ANCHORS, ...PACHINKO_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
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
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'pachinko_front',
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
      st.spawned.push(...list);
      return () => void st.removed.push(...list.map((a) => a.id));
    },
    addInteractable: (i) => {
      st.inter.set(i.id, i);
      return () => void st.inter.delete(i.id);
    },
    carryProp: (spec) => {
      st.carrying = spec.id;
      return () => {
        if (st.carrying === spec.id) st.carrying = null;
      };
    },
    carrying: () => st.carrying,
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    guards: () => st.guards,
  };
  const script = createM11Script(host);
  return { st, bus, events, script };
}

const bagman = (eyesDown: boolean, state: GuardInfo['state'] = 'idle'): GuardInfo =>
  ({ id: BAGMAN_ID, archetype: 'bagman', pos: [18.55, 0, 9.85], seated: true, state, counting: { up: !eyesDown, lift: eyesDown ? 0 : 1, window: 1, start: 10, end: 12, eyesDown }, age: 5 }) as unknown as GuardInfo;

describe('M11 director (P3-030)', () => {
  it('the arcade: the capsule in the mouth; a customer sets off, is taken off inside the vestibule, the next comes later', () => {
    const { st, script, bus, events } = setup();
    script.step(1 / 60);
    expect(st.carrying).toBe(CAPSULE.id);
    st.elapsed = CUSTOMER.first + 0.1;
    script.step(1 / 60);
    expect(st.spawned.filter((s) => s.id === CUSTOMER_ID)).toHaveLength(1);
    // He opens the doors: Ginko's "Now" (door_open).
    bus.emit('world:door', { id: 'pachinko_doors', open: true, by: 'human', pos: [26, 1, -3.86] });
    expect(events.some((e) => e.type === EV.doorOpen)).toBe(true);
    // He reaches the vestibule's inner end: taken off; the next one only after the gap.
    const inner = SHOTENGAI_ANCHORS['m11_cust_in']?.pos as Vec3Tuple;
    st.guards = [{ id: CUSTOMER_ID, pos: inner } as unknown as GuardInfo];
    script.step(1 / 60);
    expect(st.removed).toContain(CUSTOMER_ID);
    st.guards = [];
    st.elapsed += CUSTOMER.gap - 1;
    script.step(1 / 60);
    expect(st.spawned.filter((s) => s.id === CUSTOMER_ID)).toHaveLength(1);
    st.elapsed += 1.5;
    script.step(1 / 60);
    expect(st.spawned.filter((s) => s.id === CUSTOMER_ID)).toHaveLength(2);
    script.dispose();
  });

  it('the parlour: staff, bagman and the camera (cut when the run gnawed it), the capsule back in the mouth', () => {
    const a = setup({ current: M11.rows, region: 'pachinko', done: [M11.doors] });
    a.script.step(1 / 60);
    expect(a.st.spawned.map((s) => s.id).sort()).toEqual([BAGMAN_ID, CAMERA_ID, 'staff_back', 'staff_front', 'staff_mid'].sort());
    expect(a.st.spawned.find((s) => s.id === CAMERA_ID)).toMatchObject({ kind: 'camera', cut: false });
    expect(a.st.carrying).toBe(CAPSULE.id);
    // The camera's cable was gnawed through: the run keeps it, and a restart spawns it cut.
    a.bus.emit('mission:event', { type: 'camera_off', data: { by: CAMERA_ID } });
    expect(a.st.kept.has(KEEP.camCut)).toBe(true);
    a.script.dispose();
    const b = setup({ current: M11.exit, region: 'pachinko', done: [M11.doors, M11.rows, M11.duct, M11.crawl, M11.box], kept: [KEEP.camCut, KEEP.ran], fresh: false });
    b.script.step(1 / 60);
    expect(b.st.spawned.find((s) => s.id === CAMERA_ID)).toMatchObject({ cut: true });
    expect(b.st.carrying).toBeNull();
    expect(b.events.some((e) => e.type === EV.retry)).toBe(true);
    b.script.dispose();
  });

  it('the drop: in while he counts with his head down; under his eyes it is the capsule rule catch', () => {
    const ok = setup({ current: M11.box, region: 'pachinko', done: [M11.doors, M11.rows, M11.duct, M11.crawl] });
    ok.st.feet = [DROP.pos[0] + 0.12, DROP.pos[1], DROP.pos[2]];
    ok.script.step(1 / 60);
    ok.st.guards = [bagman(true)];
    const drop = ok.st.inter.get(DROP.id);
    expect(drop?.enabled?.()).toBe(true);
    drop?.use?.();
    ok.script.step(1 / 60);
    expect(ok.st.completed).toEqual([M11.box]);
    expect(ok.st.carrying).toBeNull();
    expect(ok.events.map((e) => e.type)).toEqual(expect.arrayContaining([EV.cigNear, EV.delivered, EV.cigarette]));
    expect(ok.events.some((e) => e.type === 'capsule_seen')).toBe(false);
    ok.script.dispose();

    const seen = setup({ current: M11.box, region: 'pachinko', done: [M11.doors, M11.rows, M11.duct, M11.crawl] });
    seen.script.step(1 / 60);
    seen.st.guards = [bagman(false)];
    seen.st.inter.get(DROP.id)?.use?.();
    seen.script.step(1 / 60);
    expect(seen.st.completed).toEqual([]);
    expect(seen.st.carrying).toBe(CAPSULE.id);
    expect(seen.events.some((e) => e.type === 'capsule_seen' && e.data['by'] === BAGMAN_ID)).toBe(true);
    seen.script.dispose();
  });

  it('a camera alert is a detection; with the capsule in the mouth any alert is a catch', () => {
    const { st, script, bus, events } = setup({ current: M11.rows, region: 'pachinko', done: [M11.doors] });
    script.step(1 / 60);
    expect(st.carrying).toBe(CAPSULE.id);
    bus.emit('mission:event', { type: 'camera_spotted', data: { by: CAMERA_ID } });
    expect(events.some((e) => e.type === 'detected' && e.data['source'] === 'm11_camera')).toBe(true);
    expect(events.some((e) => e.type === 'capsule_seen')).toBe(true);
    script.dispose();
  });
});
