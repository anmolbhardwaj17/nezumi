import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { GuardInfo } from '../../actors/ai/guard';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { ROOF_PARTS, SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CP_ZONE, EV, GATE_EV, KEEP, M18, NO_FALLS, partAt, PARTS, WORKER_ID } from './data';
import { createM18Script, TEST_OK_MAX } from './script';
import { ROOF_HINTS, hookPoint } from './roofGuide';
import { ROOF_HOOK_SPOTS } from '../../world/regions/shotengai/layout';

/** A fake host for the M18 director: the region, the objective, the rat's feet, the guards, what the script did. */
function setup(opts: { current?: string; region?: string; done?: string[]; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M18.hook,
    region: opts.region ?? 'back_alley',
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: [...(BACK_ALLEY_ANCHORS['denki_vent']?.pos as Vec3Tuple)] as Vec3Tuple,
    spawned: [] as ActorSpawn[],
    guards: [] as GuardInfo[],
    completed: [] as string[],
    kept: new Set<string>(opts.kept ?? []),
    played: [] as string[],
    objects: 0,
    hint: null as string | null,
    marker: null as Vec3Tuple | null,
  };
  const anchors = { ...BACK_ALLEY_ANCHORS, ...SHOTENGAI_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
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
    checkpointAnchor: () => 'denki_vent',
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
      return () => undefined;
    },
    guards: () => st.guards,
    addObject: () => {
      st.objects++;
      return () => void st.objects--;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setHint: (t) => void (st.hint = t),
    setMarker: (p) => void (st.marker = p),
  };
  const script = createM18Script(host);
  const advance = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  const step = (n = 1, dt = 1 / 60): void => {
    for (let i = 0; i < n; i++) {
      st.elapsed += dt;
      script.step(dt);
    }
  };
  const mode = (from: string, to: string, reason: string): void => bus.emit('player:mode', { from, to, reason });
  return { bus, st, script, events, advance, step, mode, has: (t: string) => events.some((e) => e.type === t) };
}

describe('M18 director (P3-034)', () => {
  it('the course: on AC4 the hook line, the swing, AC5 ends the hook beat; the zip ride ends the course with "It works"', () => {
    const t = setup();
    t.advance(M18.hook);
    t.step(2);
    // Up on AC4's top: Denki's "See that AC hook?".
    t.st.feet = [6.0, 1.4, 1.3];
    t.mode('climb', 'ground', 'mantle');
    t.step(2);
    expect(t.has(EV.acHook)).toBe(true);
    // P4-056: the checkpoint before the swing (a zone the runtime saves), once.
    expect(t.events.filter((e) => e.type === 'checkpoint' && e.data['id'] === CP_ZONE.ac4)).toHaveLength(1);
    t.bus.emit('player:gadget', { id: 'thread_line', kind: 'hook', target: 'hook_ac_s' });
    t.mode('ground', 'swing', 'hook_grab');
    expect(t.events.find((e) => e.type === EV.hookSwing)?.data['hook']).toBe('hook_ac_s');
    t.mode('swing', 'air', 'swing_jump');
    t.st.feet = [6.2, 1.4, -1.35];
    t.bus.emit('player:land', { height: 0.7, kind: 'normal', pos: [...t.st.feet] });
    t.mode('air', 'ground', 'land');
    t.step(60 * 7);
    expect(t.st.completed).toContain(M18.hook);
    t.advance(M18.zip);
    t.step(2);
    expect(t.has(EV.laundry)).toBe(true);
    t.bus.emit('player:gadget', { id: 'thread_line', kind: 'zip', target: 'laundry_zip' });
    t.mode('ground', 'zip', 'zip_grab');
    t.mode('zip', 'air', 'zip_end');
    // P4-056: the zip line ends on the arcade's back landing, by the door (forward, not back at the vent).
    t.st.feet = [0.45, 0.2, 1.3];
    t.mode('air', 'ground', 'land');
    t.step(2);
    expect(t.has(EV.courseComplete)).toBe(true);
    expect(t.st.completed).not.toContain(M18.zip);
    t.step(Math.ceil(60 * TEST_OK_MAX) + 2);
    expect(t.st.completed).toContain(M18.zip);
  });

  it('a fall is a landing 1 m or more below where the air time began (a jump off a swing is not), or a knock out', () => {
    const t = setup();
    t.advance(M18.hook);
    // Off a swing at 2.1 m onto AC5 at 1.4 m: the player's own height (from the apex) is over 1 m, but the drop is 0.7.
    t.st.feet = [6.2, 2.1, -0.7];
    t.mode('swing', 'air', 'swing_jump');
    t.bus.emit('player:land', { height: 1.12, kind: 'crouch', pos: [6.2, 1.4, -1.4] });
    expect(t.has(EV.fell)).toBe(false);
    // Walking off the walkway: 4.9 m down.
    t.st.feet = [30, 4.9, -2.3];
    t.mode('ground', 'air', 'walk_off');
    t.bus.emit('player:land', { height: 4.9, kind: 'hard', pos: [30, 0, -2.0] });
    expect(t.has(EV.fell)).toBe(true);
    expect(t.st.kept.has(KEEP.fell)).toBe(true);
    // The end talk: no "No falls" raw event after a fall.
    t.advance(M18.end);
    expect(t.events.some((e) => e.type === NO_FALLS.id && e.data['source'] === 'm18')).toBe(false);
    expect(t.has(EV.hachimaki)).toBe(true);
  });

  it('no fall all run: the raw no_falls event for the optional at the end talk', () => {
    const t = setup({ current: M18.back, done: [M18.hook, M18.zip, M18.roof, M18.parts], fresh: false });
    t.advance(M18.end);
    expect(t.events.some((e) => e.type === NO_FALLS.id && e.data['source'] === 'm18')).toBe(true);
  });

  it('the roof: the worker spawned on each arcade load; a part is taken only when the body comes within reach of it, once', () => {
    const t = setup({ current: M18.roof, region: 'shotengai', done: [M18.hook, M18.zip], fresh: false });
    t.advance(M18.parts);
    t.st.feet = [32.15, 4.9, -2.5];
    t.step(2);
    expect(t.st.spawned.map((s) => s.id)).toEqual([WORKER_ID]);
    // The three parts and the hook halo (P7-172).
    expect(t.st.objects).toBe(4);
    expect(t.has(PARTS.spring.event)).toBe(false);
    // The swing's far side: the body passes 0.2 m from the spring.
    const it = ROOF_PARTS.spring.item;
    t.st.feet = [it[0] - 0.2, it[1] - 0.05, it[2]];
    t.step(1);
    expect(t.events.filter((e) => e.type === PARTS.spring.event)).toHaveLength(1);
    expect(t.st.objects).toBe(3);
    t.step(5);
    expect(t.events.filter((e) => e.type === PARTS.spring.event)).toHaveLength(1);
    expect(t.st.kept.has(KEEP.part('spring'))).toBe(true);
    for (const k of ['led', 'coil'] as const) {
      const p = partAt(k);
      t.st.feet = [p[0], p[1] - 0.2, p[2]];
      t.step(1);
    }
    expect(t.st.completed).toContain(M18.parts);
  });

  it('P4-056: the wire coil lies on the deck (taken walking by); a checkpoint after the first and the second part, on the walkway', () => {
    const t = setup({ current: M18.roof, region: 'shotengai', done: [M18.hook, M18.zip], fresh: false });
    t.advance(M18.parts);
    t.st.feet = [34.0, 4.9, -2.6];
    t.mode('air', 'ground', 'land');
    t.step(2);
    const zones = (): unknown[] => t.events.filter((e) => e.type === 'checkpoint').map((e) => e.data['id']);
    expect(zones()).toEqual([]);
    // Walking along the lane past the coil.
    t.st.feet = [34.6, 4.9, -2.6];
    t.step(1);
    expect(t.st.kept.has(KEEP.part('coil'))).toBe(true);
    expect(zones()).toEqual([CP_ZONE.part1]);
    // The spring from the line (not on the deck: no second checkpoint until back on it).
    const it = ROOF_PARTS.spring.item;
    t.mode('ground', 'swing', 'hook_grab');
    t.st.feet = [it[0] - 0.2, it[1] - 0.05, it[2]];
    t.step(1);
    expect(zones()).toEqual([CP_ZONE.part1]);
    t.mode('swing', 'air', 'hook_release');
    t.st.feet = [32.15, 4.9, -2.5];
    t.bus.emit('player:land', { height: 0.3, kind: 'normal', pos: [...t.st.feet] });
    t.mode('air', 'ground', 'land');
    t.step(1);
    expect(zones()).toEqual([CP_ZONE.part1, CP_ZONE.part2]);
  });

  it('P4-056: a fall off the roof onto the arcade floor during the parts raises the fall off (back to the checkpoint), once', () => {
    const t = setup({ current: M18.parts, region: 'shotengai', done: [M18.hook, M18.zip, M18.roof], fresh: false });
    t.st.feet = [32.15, 4.9, -2.5];
    t.step(2);
    t.st.feet = [32.0, 5.3, -1.0];
    t.mode('swing', 'air', 'hook_release');
    t.bus.emit('player:land', { height: 5.3, kind: 'hard', pos: [32.0, 0, -0.6] });
    t.bus.emit('player:land', { height: 0.2, kind: 'normal', pos: [32.0, 0, -0.6] });
    expect(t.events.filter((e) => e.type === GATE_EV.fellOff)).toHaveLength(1);
    expect(t.events.find((e) => e.type === GATE_EV.fellOff)?.data['at']).toEqual([32.0, 0, -0.6]);
  });

  it('P4-056: the flooded alley floor between the landing and the vent is a gate: standing in it 0.3 s raises the swept event once', () => {
    const t = setup();
    t.advance(M18.hook);
    t.step(2);
    // Off the vent's ledge onto the floor, west toward the arcade's back door.
    for (let x = 7.0; x > 5.0; x -= 0.05) {
      t.st.feet = [x, 0, 0.6];
      t.step(1);
    }
    const swept = t.events.filter((e) => e.type === GATE_EV.swept);
    expect(swept).toHaveLength(1);
    const at = swept[0]?.data['at'] as Vec3Tuple;
    expect(at[0]).toBeGreaterThan(5.9);
    expect(at[0]).toBeLessThan(7.0);
    expect(t.st.completed).toEqual([]);
    // On the crates over the water: no gate.
    const u = setup();
    u.advance(M18.hook);
    u.st.feet = [6.8, 0.726, 1.3];
    u.step(60);
    expect(u.has(GATE_EV.swept)).toBe(false);
  });

  it('P4-056: Denki is on the walkway once the parts are in (the end is on the roof)', () => {
    const t = setup({ current: M18.parts, region: 'shotengai', done: [M18.hook, M18.zip, M18.roof], kept: [KEEP.part('spring'), KEEP.part('led'), KEEP.part('coil')], fresh: false });
    t.st.feet = [36.15, 4.9, -2.5];
    t.step(2);
    expect(t.st.completed).toContain(M18.parts);
    const before = t.st.objects;
    t.advance(M18.back);
    t.step(1);
    expect(t.st.objects).toBe(before + 1);
    t.advance(M18.end);
    t.step(1);
    expect(t.st.objects).toBe(before + 1);
  });

  it('a restart on the roof keeps the parts taken: only the others are put back', () => {
    const t = setup({ current: M18.parts, region: 'shotengai', done: [M18.hook, M18.zip, M18.roof], kept: [KEEP.ran, KEEP.part('spring')], fresh: false });
    t.st.feet = [28.9, 0, -3.5];
    t.step(2);
    // The two parts left and the hook halo (P7-172).
    expect(t.st.objects).toBe(3);
    expect(t.has(EV.retry)).toBe(true);
  });
  it('P7-172: the parts step says each step in order: wait, the hook, the swing, back and let go; the marker follows', () => {
    const t = setup({ current: M18.roof, region: 'shotengai', done: [M18.hook, M18.zip], fresh: false });
    t.advance(M18.parts);
    const g = (x: number, work: GuardInfo['work']): GuardInfo => ({ id: WORKER_ID, pos: [x, 4.9, -2.6], yaw: 0, bodyYaw: 0, state: 'patrol', work } as unknown as GuardInfo);
    t.st.guards = [g(31, null)];
    t.st.feet = [29.5, 4.9, -3.6];
    t.step(2);
    expect(t.st.hint).toBe(ROOF_HINTS.springWait);
    expect(t.st.marker).toEqual([...ROOF_HOOK_SPOTS.spring]);
    t.st.guards = [g(28, { kind: 'lamp', t: 4, pose: 'up', holding: true })];
    t.step(1);
    expect(t.st.hint).toBe(ROOF_HINTS.springGo);
    t.st.feet = [32.15, 4.9, -2.5];
    t.step(1);
    expect(t.st.hint).toBe(ROOF_HINTS.springAim);
    expect(t.st.marker).toEqual(hookPoint('hook_roof_spring'));
    t.bus.emit('player:gadget', { id: 'thread_line', kind: 'hook', target: 'hook_roof_spring' });
    t.mode('ground', 'swing', 'hook_grab');
    t.st.feet = [32.15, 5.4, -1.6];
    t.step(1);
    expect(t.st.hint).toBe(ROOF_HINTS.springLine);
    expect(t.st.marker).toEqual(partAt('spring'));
    const it2 = ROOF_PARTS.spring.item;
    t.st.feet = [it2[0], it2[1] - 0.05, it2[2]];
    t.step(1);
    expect(t.st.hint).toBe(ROOF_HINTS.back);
    t.mode('swing', 'air', 'hook_release');
    t.mode('air', 'ground', 'land');
    t.st.feet = [32.2, 4.9, -2.6];
    t.step(1);
    expect(t.st.hint).toBe(ROOF_HINTS.coil);
    expect(t.st.marker).toEqual(partAt('coil'));
  });
});
