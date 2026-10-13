import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { SHOTENGAI_ANCHORS, TOBACCO, TOBACCO_DROP, TOBACCO_FRONT } from '../../world/regions/shotengai/layout';
import { CAPSULE, createCapsuleKit } from './capsule';
import { BIKE_SPAWN, CAPSULE_SPOT, CUP_CAPSULE, DROP_ID, M04, OFFICER_ID } from './data';
import { createM04Script, M04_COMPOSED } from './script';
import m04File from '../../data/dialogue/M04.json';

describe('the capsule', () => {
  it('is a bulky carry wider than Haru (about 6 cm across), crosswise in the mouth, standing on the floor', () => {
    const kit = createCapsuleKit();
    const spec = kit.spec([1, 0, 2], 0.3);
    expect(spec.id).toBe(CAPSULE.id);
    expect(spec.carry).toMatchObject({ itemId: 'message_capsule', bulky: true });
    expect(spec.half[0] * 2).toBeGreaterThan(0.07);
    expect(spec.half[0] * 2).toBeLessThan(0.09);
    expect(spec.pos[1]).toBeCloseTo(spec.half[1], 6);
    let meshes = 0;
    spec.mesh.traverse((c) => void (meshes += (c as THREE.Mesh).isMesh ? 1 : 0));
    expect(meshes).toBeGreaterThan(3);
    kit.dispose();
  });
});

function setup(opts: { fresh?: boolean; current?: string; done?: string[]; region?: string; carrying?: string | null } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M04.pipe,
    elapsed: 0,
    region: opts.region ?? 'den',
    done: opts.done ?? ([] as string[]),
    spawned: [] as string[],
    props: [] as PropSpec[],
    carried: [] as PropSpec[],
    carrying: opts.carrying ?? (null as string | null),
    markers: [] as Array<Vec3Tuple | null>,
    objects: [] as THREE.Object3D[],
  };
  const anchors = { ...KITCHEN_ANCHORS, ...SHOTENGAI_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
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
    fresh: opts.fresh ?? true,
    feet: () => (st.region === 'shotengai' ? [6, 0, -3.72] : [-1.2, 0, 0.85]),
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'hatch',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    spawnActors: (list) => {
      st.spawned.push(...list.map((a) => a.id));
      return () => undefined;
    },
    addProps: (specs) => {
      st.props.push(...specs);
      return () => undefined;
    },
    carryProp: (spec) => {
      st.carried.push(spec);
      st.carrying = spec.id;
      bus.emit('item:pickup', { id: spec.id, itemId: CAPSULE.itemId, bulky: true });
      return () => undefined;
    },
    carrying: () => st.carrying,
    setMarker: (p) => st.markers.push(p),
    addObject: (o) => {
      st.objects.push(o);
      return () => {
        st.objects = st.objects.filter((x) => x !== o);
      };
    },
  };
  const script = createM04Script(host);
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds; t += dt) {
      st.elapsed += dt;
      script.step(dt);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  const objective = async (id: string, done: string[]): Promise<void> => {
    st.current = id;
    st.done = done;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
    await run(0.1);
  };
  return { bus, played, events, st, script, run, objective };
}

describe('M04 director', () => {
  it('tells a connector trip what arrives: the capsule stand-in in the kitchen, the officer and the stand-in in the arcade', () => {
    const a = setup();
    expect(a.script.arrivalFor?.('den')).toBeNull();
    expect(a.script.arrivalFor?.('ramen_kitchen')?.actors).toBeUndefined();
    expect(a.script.arrivalFor?.('shotengai')?.actors).toEqual([BIKE_SPAWN]);
    const warm = a.script.arrivalFor?.('ramen_kitchen')?.warm?.();
    expect(warm?.objects.length).toBe(1);
    warm?.dispose();
    expect(a.st.props).toEqual([]);
  });

  it('plays the brief at the start; the kitchen gets the capsule by the drain until it is picked up', async () => {
    const a = setup();
    await a.run(0.2);
    expect(a.played).toContain('M04_brief');
    expect(a.st.props).toEqual([]);
    a.st.region = 'ramen_kitchen';
    a.bus.emit('region:loaded', { id: 'ramen_kitchen' });
    await a.objective(M04.capsule, [M04.pipe]);
    expect(a.st.props.map((p) => p.id)).toEqual([CAPSULE.id]);
    expect(a.st.props[0]?.pos[0]).toBeCloseTo(CAPSULE_SPOT[0], 5);
    // The HUD marker points at the capsule while it lies there.
    expect(a.st.markers.at(-1)).toEqual([CAPSULE_SPOT[0], 0, CAPSULE_SPOT[2]]);
    // Picked up: Ginko's "Out through the kitchen" leads, then Haru weighing it.
    a.bus.emit('item:pickup', { id: CAPSULE.id, itemId: CAPSULE.itemId, bulky: true });
    await a.objective(M04.noren, [M04.pipe, M04.capsule]);
    await a.run(1);
    expect(a.events.some((e) => e.type === 'capsule_picked')).toBe(true);
    expect(a.st.markers.at(-1)).toBeNull();
  });

  it('a kitchen load after the pickup puts no second capsule down', async () => {
    const a = setup({ region: 'ramen_kitchen', current: M04.noren, done: [M04.pipe, M04.capsule], fresh: false });
    await a.run(0.2);
    expect(a.st.props).toEqual([]);
  });

  it('the arcade: the bicycle patrol, and the capsule back in the mouth while it is on its way (also after a checkpoint)', async () => {
    const a = setup({ region: 'shotengai', current: M04.row, done: [M04.pipe, M04.capsule, M04.noren], fresh: false });
    await a.run(0.2);
    expect(a.st.spawned).toEqual([OFFICER_ID]);
    expect(a.st.carried.map((p) => p.id)).toEqual([CAPSULE.id]);
    expect(a.st.carrying).toBe(CAPSULE.id);
    // Delivered: a checkpoint load after that gives nothing back.
    const b = setup({ region: 'shotengai', current: M04.back, done: [M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop], fresh: false });
    await b.run(0.2);
    expect(b.st.spawned).toEqual([OFFICER_ID]);
    expect(b.st.carried).toEqual([]);
  });

  it('the capsule rule: an alert while carrying becomes capsule_seen; without the capsule it is only a detection', async () => {
    const a = setup({ region: 'shotengai', current: M04.row, done: [M04.pipe, M04.capsule, M04.noren], fresh: false });
    await a.run(0.2);
    a.bus.emit('mission:event', { type: 'detected', data: { by: OFFICER_ID } });
    const seen = a.events.filter((e) => e.type === 'capsule_seen');
    expect(seen).toHaveLength(1);
    // A raw event (not the runtime's own), so the def's onEvent sees it and fails the run.
    expect(seen[0]?.data?.['source']).toBe('m04');
    // The capsule dropped: the next alert is only an alert.
    a.st.carrying = null;
    a.bus.emit('item:drop', { id: CAPSULE.id, pos: [6, 0.01, -3.5] });
    a.bus.emit('mission:event', { type: 'detected', data: { by: OFFICER_ID } });
    expect(a.events.filter((e) => e.type === 'capsule_seen')).toHaveLength(1);
    // The runtime's own detected (source mission) never counts twice.
    a.st.carrying = CAPSULE.id;
    a.bus.emit('mission:event', { type: 'detected', data: { source: 'mission' } });
    expect(a.events.filter((e) => e.type === 'capsule_seen')).toHaveLength(1);
  });

  it('rule two: a refused squeeze while carrying the capsule is capsule_too_big with Ginko\'s line (not every second)', async () => {
    const a = setup({ region: 'shotengai', current: M04.row, done: [M04.pipe, M04.capsule, M04.noren], fresh: false });
    await a.run(0.2);
    a.bus.emit('player:blocked', { verb: 'squeeze', reason: 'bulky' });
    await a.run(0.1);
    a.bus.emit('player:blocked', { verb: 'squeeze', reason: 'bulky' });
    expect(a.events.filter((e) => e.type === 'capsule_too_big')).toHaveLength(2);
    await a.run(30);
    expect(a.played.filter((id) => id === 'M04_tight')).toHaveLength(1);
    // Squeak refusals and a squeeze refused for being too big (not the capsule) are not the lesson.
    a.bus.emit('player:blocked', { verb: 'squeak', reason: 'mouth_full' });
    expect(a.events.filter((e) => e.type === 'capsule_too_big')).toHaveLength(2);
  });

  it('beat lines: the arcade lines then the vending row on arrival; the bell warns once a lap; "Delivered!" before "Back to the noren"', async () => {
    const a = setup({ region: 'shotengai', current: M04.noren, done: [M04.pipe, M04.capsule], fresh: false });
    await a.objective(M04.row, [M04.pipe, M04.capsule, M04.noren]);
    await a.run(30);
    expect(a.played.slice(0, 2)).toEqual([M04_COMPOSED.arcade, 'M04_row']);
    a.bus.emit('ai:bike', { id: OFFICER_ID, phase: 'bell', lap: 0, pos: [0, 0, 0] });
    await a.run(5);
    expect(a.events.some((e) => e.type === 'officer_passing')).toBe(true);
    expect(a.played).toContain('M04_bike');
    a.bus.emit('item:deliver', { id: CAPSULE.id, at: DROP_ID });
    await a.objective(M04.back, [M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop]);
    await a.run(20);
    const i = a.played.indexOf('M04_delivered');
    expect(i).toBeGreaterThan(-1);
    expect(a.played.indexOf('M04_back')).toBeGreaterThan(i);
    expect(a.events.some((e) => e.type === 'capsule_delivered')).toBe(true);
  });

  it('P2-170: the delivered capsule sits in the coin return, also after a checkpoint load; nothing lies on the floor', async () => {
    const a = setup({ region: 'shotengai', current: M04.drop, done: [M04.pipe, M04.capsule, M04.noren, M04.row], fresh: false });
    await a.run(0.2);
    expect(a.st.objects).toEqual([]);
    a.bus.emit('item:deliver', { id: CAPSULE.id, at: DROP_ID });
    await a.objective(M04.back, [M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop]);
    const cup = a.st.objects.filter((o) => o.name === 'm04_capsule_in_cup');
    expect(cup).toHaveLength(1);
    expect(a.st.props).toEqual([]);
    expect(a.st.markers.at(-1)).toBeNull();
    // In the cup under the drop point: inside its side walls, its back end against the machine, the front over the lip.
    const o = cup[0]!;
    o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o, true);
    expect(TOBACCO_DROP.pos[0]).toBeCloseTo(TOBACCO.x + TOBACCO.cup.dx, 6);
    expect(box.min.x).toBeGreaterThan(CUP_CAPSULE.back[0] - 0.052);
    expect(box.max.x).toBeLessThan(CUP_CAPSULE.back[0] + 0.052);
    expect(box.max.z).toBeLessThan(TOBACCO_FRONT);
    expect(box.min.z).toBeGreaterThan(TOBACCO_FRONT - 0.09);
    expect(box.max.y).toBeGreaterThan(TOBACCO.cup.y + 0.01); // shows over the lip (its top at cup y + 0.008)
    expect(box.min.y).toBeGreaterThan(TOBACCO.cup.y - 0.035); // never under the cup's floor
    // A restart at cp_delivered puts it back in the cup (and gives nothing to the mouth).
    const b = setup({ region: 'shotengai', current: M04.back, done: [M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop], fresh: false });
    await b.run(0.2);
    expect(b.st.objects.map((x) => x.name)).toEqual(['m04_capsule_in_cup']);
    expect(b.st.carried).toEqual([]);
    b.script.dispose();
    expect(b.st.objects).toEqual([]);
  });

  it('surface noise: a loud step on wet tile and the first soft one on cardboard, only while Ginko is quiet', async () => {
    const a = setup({ region: 'shotengai', current: M04.back, done: [M04.pipe, M04.capsule, M04.noren, M04.row, M04.drop], fresh: false });
    await a.run(0.2);
    a.bus.emit('noise:emit', { kind: 'step', pos: [6, 0, 0], radius: 1.4, surface: 'tile', source: 'player' });
    a.bus.emit('noise:emit', { kind: 'step', pos: [6, 0, 0], radius: 0.4, surface: 'tile', source: 'player' });
    await a.run(10);
    a.bus.emit('noise:emit', { kind: 'step', pos: [5, 0, 2.5], radius: 0.49, surface: 'cardboard', source: 'player' });
    await a.run(10);
    expect(a.events.filter((e) => e.type === 'loud_step')).toHaveLength(1);
    expect(a.events.filter((e) => e.type === 'quiet_step')).toHaveLength(1);
    expect(a.played).toContain('M04_loud');
    expect(a.played).toContain('M04_quiet');
  });
});

describe('M04 briefing', () => {
  it('the whole briefing plays at the start (the opening objective is not paced): six lines, the sneak instruction last', async () => {
    const bus = new EventBus<GameEvents>();
    const shown: string[] = [];
    // The line filter the director hands the dialogue system, applied to the file's brief as the runner applies it.
    const host: MissionScriptHost = {
      ...scriptHostDefaults(),
      bus,
      dialogue: {
        active: false,
        play: (id: string, filter?: (line: { id?: string; text?: string; speaker?: string }, i: number, lines: readonly { id?: string; text?: string; speaker?: string }[]) => boolean): Promise<boolean> => {
          if (id === 'M04_brief') {
            const lines = (m04File.dialogues.M04_brief.lines as Array<{ id: string; text: string; speaker: string }>);
            lines.forEach((l, i) => {
              if (!filter || filter(l, i, lines)) shown.push(l.id);
            });
          }
          return Promise.resolve(true);
        },
      },
      fresh: true,
      feet: () => [4.6, 0, -0.3],
      anchor: () => null,
      placePlayer: () => true,
      checkpointAnchor: () => 'hatch',
      current: () => M04.pipe,
      elapsed: () => 0,
      emit: () => undefined,
      region: () => 'den',
    };
    const script = createM04Script(host);
    script.step(1 / 60);
    script.step(1 / 60);
    expect(shown).toEqual(['M04_010', 'M04_020', 'M04_030', 'M04_040', 'M04_050', 'M04_060']);
    script.dispose();
  });
});
