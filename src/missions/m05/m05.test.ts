import { describe, expect, it } from 'vitest';
import type { GuardInfo } from '../../actors/ai/guard';
import type { CatInfo, CatSpawn } from '../../actors/cat/cat';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { FlowZone } from '../../systems/water';
import { ALLEY_CAT, BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import m05File from '../../data/dialogue/M05.json';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { hoseStream } from '../../actors/human/hoseJet';
import { GATE_PULL } from '../alleyGate';
import { CAT_ID, HOSE_ZONE, M05, SWEEPER_ID, SWEEPER_SPAWN, SWEPT_EVENT } from './data';
import { composeFinale, createM05Script, FINALE_ID, hoseZone } from './script';

function setup(opts: { fresh?: boolean; current?: string; done?: string[]; region?: string; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M05.alley,
    elapsed: 0,
    region: opts.region ?? 'shotengai',
    done: opts.done ?? ([] as string[]),
    feet: opts.feet ?? ([5.9, 0, -3.72] as Vec3Tuple),
    spawned: [] as string[],
    cats: [] as CatSpawn[],
    catInfo: [] as CatInfo[],
    objects: 0,
    water: new Map<string, FlowZone>(),
    guards: [] as GuardInfo[],
  };
  const anchors = { ...SHOTENGAI_ANCHORS, ...BACK_ALLEY_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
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
    feet: () => st.feet,
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'ramen_noren',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    spawnActors: (list) => {
      st.spawned.push(...list.map((a) => a.id));
      return () => undefined;
    },
    spawnCats: (list) => {
      st.cats.push(...list);
      return () => undefined;
    },
    cats: () => st.catInfo,
    addObject: () => {
      st.objects++;
      return () => void st.objects--;
    },
    guards: () => st.guards,
    setWater: (z) => void st.water.set(z.id, z),
    removeWater: (id) => void st.water.delete(id),
  };
  const script = createM05Script(host);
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

/** A sweeper snapshot with his hose on, at `pos` facing `yaw`. */
const sweeper = (pos: Vec3Tuple, yaw: number, on = true): GuardInfo => ({ id: SWEEPER_ID, archetype: 'sweeper', pos, yaw, bodyYaw: yaw, hose: hoseStream(pos, yaw, 0, on) }) as unknown as GuardInfo;
const catInfo = (state: string): CatInfo => ({ id: CAT_ID, state, pos: [...ALLEY_CAT.at] }) as unknown as CatInfo;

describe('M05 director', () => {
  it('the arcade: plays the brief, spawns the sweeper with his hose, and turns his stream into a water flow zone every step', async () => {
    const a = setup();
    await a.run(0.2);
    expect(a.played).toContain('M05_brief');
    expect(a.st.spawned).toEqual([SWEEPER_ID]);
    expect(SWEEPER_SPAWN.hose).toBe(true);
    expect(SWEEPER_SPAWN.archetype).toBe('sweeper');
    // No sweeper reported yet: no zone.
    expect(a.st.water.size).toBe(0);
    a.st.guards = [sweeper([16, 0, -1], -Math.PI / 2)];
    await a.run(0.1);
    const z = a.st.water.get(HOSE_ZONE);
    expect(z?.shape.kind).toBe('stream');
    expect(z?.active).toBe(true);
    // He walks on: the zone follows him.
    a.st.guards = [sweeper([15, 0, -1], -Math.PI / 2)];
    await a.run(0.1);
    const z2 = a.st.water.get(HOSE_ZONE);
    expect(z2 && z2.shape.kind === 'stream' ? z2.shape.from[0] : 0).toBeLessThan(z && z.shape.kind === 'stream' ? z.shape.from[0] : 0);
    // The hose off (he went to look at something): the zone stays but does nothing.
    a.st.guards = [sweeper([15, 0, -1], -Math.PI / 2, false)];
    await a.run(0.1);
    expect(a.st.water.get(HOSE_ZONE)?.active).toBe(false);
    // He is gone: the zone goes.
    a.st.guards = [];
    await a.run(0.1);
    expect(a.st.water.size).toBe(0);
  });

  it('a rat standing in the stream: the hose_push event and Haru\'s line, once per cooldown', async () => {
    const a = setup();
    const g = sweeper([16, 0, -1], -Math.PI / 2);
    a.st.guards = [g];
    await a.run(0.1);
    const h = g.hose!;
    a.st.feet = [(h.from[0] + h.to[0]) / 2, 0, (h.from[1] + h.to[1]) / 2];
    await a.run(0.5);
    expect(a.events.filter((e) => e.type === 'hose_push')).toHaveLength(1);
    await a.run(5);
    expect(a.events.filter((e) => e.type === 'hose_push')).toHaveLength(1);
    expect(a.played).toContain('M05_hose');
  });

  it('the back alley: the cat on the crates and Denki at the vent; the flood splash; never stirred marks the optional when Denki is met', async () => {
    const a = setup({ region: 'back_alley', current: M05.line, done: [M05.alley], fresh: false, feet: [0.62, 0.2, 0.05] });
    await a.run(0.2);
    expect(a.st.cats.map((c) => c.id)).toEqual([CAT_ID]);
    expect(a.st.cats[0]?.lightSleep).toBeGreaterThan(0);
    // Denki and the gate's warning cue (P4-080); the gate's harder pull is a water zone.
    expect(a.st.objects).toBe(2);
    expect(a.st.water.has(GATE_PULL.id)).toBe(true);
    expect(a.played).not.toContain('M05_brief');
    // Into the flood past the vent (the current carries a rat to the stairs there): the splash lines.
    a.st.feet = [14, 0, -0.2];
    await a.run(0.2);
    expect(a.events.some((e) => e.type === 'fell_in_water')).toBe(true);
    expect(a.events.some((e) => e.type === SWEPT_EVENT)).toBe(false);
    await a.objective(M05.cat, [M05.alley, M05.line]);
    a.st.catInfo = [catInfo('asleep')];
    a.st.feet = [7.2, 0.64, 1.1];
    await a.run(0.2);
    expect(a.events.some((e) => e.type === 'cat_passed')).toBe(true);
    await a.objective(M05.denki, [M05.alley, M05.line, M05.cat]);
    expect(a.events.some((e) => e.type === 'cat_never_stirred')).toBe(true);
    await a.objective(M05.end, [M05.alley, M05.line, M05.cat, M05.denki]);
    expect(a.events.some((e) => e.type === 'denki_recipe')).toBe(true);
    a.script.dispose();
    expect(a.st.objects).toBe(0);
  });

  it('P4-056: the flooded floor between the landing and the vent is a gate: walking it is swept back (once), the objectives stay', async () => {
    const a = setup({ region: 'back_alley', current: M05.line, done: [M05.alley], fresh: false, feet: [0.62, 0.2, 0.05] });
    await a.run(0.2);
    // Off the landing east along the floor toward AC4 and the meter box.
    for (let x = 1.3; x < 3.0; x += 0.04) {
      a.st.feet = [x, 0, 0.6];
      await a.run(1 / 60);
    }
    const swept = a.events.filter((e) => e.type === SWEPT_EVENT);
    expect(swept).toHaveLength(1);
    // P4-080: warned first (the cue's rings and the pull), once.
    const warn = a.events.filter((e) => e.type === 'gate_warn');
    expect(warn).toHaveLength(1);
    expect(a.events.indexOf(warn[0]!)).toBeLessThan(a.events.indexOf(swept[0]!));
    const at = (swept[0]?.data as { at?: Vec3Tuple } | undefined)?.at;
    expect(at && at[0]).toBeLessThan(2.0);
    expect(a.events.some((e) => e.type === 'fell_in_water')).toBe(false);
  });

  it('a cat that stirred: no optional; waking it plays the warning', async () => {
    const a = setup({ region: 'back_alley', current: M05.cat, done: [M05.alley, M05.line], fresh: false, feet: [6.15, 1.4, 1.33] });
    await a.run(0.2);
    a.bus.emit('cat:state', { id: CAT_ID, from: 'asleep', to: 'stirred', reason: 'noise', meter: 0.5 });
    await a.run(0.1);
    expect(a.events.some((e) => e.type === 'cat_stirred')).toBe(true);
    a.bus.emit('cat:state', { id: CAT_ID, from: 'stirred', to: 'awake', reason: 'noise', meter: 1.5 });
    await a.run(0.1);
    expect(a.events.some((e) => e.type === 'cat_woke')).toBe(true);
    expect(a.played).toContain('M05_detected_cat');
    await a.objective(M05.denki, [M05.alley, M05.line, M05.cat]);
    expect(a.events.some((e) => e.type === 'cat_never_stirred')).toBe(false);
  });

  it('the finale: Denki\'s goodbye, his recipe line, Ginko last (P7-211: M05_230 and M05_240 are cut)', () => {
    const f = composeFinale(m05File);
    expect(f.id).toBe(FINALE_ID);
    expect(f.lines.map((l) => l.id)).toEqual(['M05_220', 'M05_290', 'M05_250']);
  });

  it('hoseZone: a stream flow zone from the hose report', () => {
    const z = hoseZone(hoseStream([10, 0, 0], 0, 0, true));
    expect(z).toMatchObject({ id: HOSE_ZONE, floorY: 0, active: true });
    expect(z.shape.kind).toBe('stream');
  });
});
