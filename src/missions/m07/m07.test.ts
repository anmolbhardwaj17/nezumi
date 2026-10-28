import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { EscortInfo, EscortSpec } from '../../actors/ai/escort';
import type { Gnawable } from '../../systems/gnaw';
import type { ColliderDesc } from '../../physics/colliders';
import m07File from '../../data/dialogue/M07.json';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import { KITCHEN_ANCHORS, M07_CAGE } from '../../world/regions/ramen_kitchen/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { COOK_ID, EV, KOBU_AT, M07, NEVER_SPOTTED, PAPER, SPOTTED_KEY, STRING } from './data';
import homeFile from '../../data/cutscenes/M07_home.json';
import type { CutsceneDef } from '../../narrative/cutscene';
import { loadCutscene, setCutsceneEdit } from '../../narrative/cutsceneData';
import { CLEAN_LINES, createM07Script, HOME_CUTSCENE, homeForRun } from './script';
import { insideCage } from './traps';

function setup(opts: { fresh?: boolean; current?: string; done?: string[]; region?: string; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M07.pipe,
    elapsed: 0,
    region: opts.region ?? 'ramen_kitchen',
    done: opts.done ?? ([] as string[]),
    feet: opts.feet ?? (KITCHEN_ANCHORS['floor_drain']?.pos as Vec3Tuple),
    spawned: [] as string[],
    escorts: [] as EscortSpec[],
    gnaw: new Map<string, Gnawable>(),
    colliders: new Map<string, ColliderDesc[]>(),
    completed: [] as string[],
    kept: new Set<string>(),
    escort: null as EscortInfo | null,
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
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'a_pipe_foot',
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
    spawnEscort: (spec) => {
      st.escorts.push(spec);
      return () => undefined;
    },
    escort: () => st.escort,
    addGnawable: (g) => {
      st.gnaw.set(g.id, g);
      return () => void st.gnaw.delete(g.id);
    },
    addColliders: (descs, tag) => {
      st.colliders.set(tag, [...descs]);
      return () => void st.colliders.delete(tag);
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM07Script(host);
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
  return { bus, st, script, run, objective, played, events };
}

describe('M07 director (P2-030)', () => {
  it('the kitchen: the cook, Kobu stuck on the trap, the paper to gnaw, the glue as a collider; no cage before beat 2', async () => {
    const t = setup({ current: M07.find, done: [M07.pipe] });
    await t.run(0.2);
    expect(t.st.spawned).toEqual([COOK_ID]);
    expect(t.st.escorts).toHaveLength(1);
    expect(t.st.escorts[0]).toMatchObject({ stuck: true, at: KOBU_AT, freeOn: EV.freed });
    expect(t.st.gnaw.has(PAPER.id)).toBe(true);
    expect(t.st.colliders.has('m07_glue')).toBe(true);
    expect(t.st.colliders.has('m07_cage')).toBe(false);
    expect(t.st.gnaw.has(STRING.id)).toBe(false);
    t.script.dispose();
  });

  it('beat 1 ends within reach of Kobu; beat 2 puts the cage over the drain with its string', async () => {
    const t = setup({ current: M07.find, done: [M07.pipe] });
    await t.run(0.2);
    t.st.feet = [KOBU_AT[0], 0, KOBU_AT[2] + 0.3];
    await t.run(0.1);
    expect(t.st.completed).toContain(M07.find);
    t.st.done = [M07.pipe, M07.find];
    await t.objective(M07.free);
    expect(t.st.colliders.get('m07_cage')?.length).toBe(4);
    expect(t.st.gnaw.get(STRING.id)?.kind).toBe('string');
    expect(t.played).toContain('M07_stuck');
    t.script.dispose();
  });

  it('chewing through the paper frees Kobu and ends the beat once the reaction is over', async () => {
    const t = setup({ current: M07.free, done: [M07.pipe, M07.find] });
    await t.run(0.2);
    t.st.gnaw.get(PAPER.id)?.onDone?.();
    expect(t.events.some((e) => e.type === EV.freed)).toBe(true);
    await t.run(1);
    expect(t.played).toContain('M07_freed');
    expect(t.st.completed).toContain(M07.free);
    t.script.dispose();
  });

  it('the armed cage catches a rat stepping on its trigger plate; once the string is cut it does not', async () => {
    const t = setup({ current: M07.cage, done: [M07.pipe, M07.find, M07.free], feet: KITCHEN_ANCHORS['m07_string']?.pos as Vec3Tuple });
    await t.run(0.2);
    expect(t.events.some((e) => e.type === 'caught')).toBe(false);
    t.st.feet = [M07_CAGE.x - 0.05, 0, M07_CAGE.z];
    await t.run(0.1);
    const caught = t.events.filter((e) => e.type === 'caught');
    expect(caught).toHaveLength(1);
    expect(caught[0]?.data?.['source']).toBe('m07');
    expect(t.events.some((e) => e.type === EV.snapped)).toBe(true);
    t.script.dispose();

    const u = setup({ current: M07.cage, done: [M07.pipe, M07.find, M07.free], feet: KITCHEN_ANCHORS['m07_string']?.pos as Vec3Tuple });
    await u.run(0.2);
    u.st.gnaw.get(STRING.id)?.onDone?.();
    expect(u.events.some((e) => e.type === EV.disarmed)).toBe(true);
    u.st.feet = [M07_CAGE.x - 0.05, 0, M07_CAGE.z];
    await u.run(0.5);
    expect(u.events.some((e) => e.type === 'caught')).toBe(false);
    expect(u.st.completed).toContain(M07.cage);
    u.script.dispose();
  });

  it('the trigger plate is the back of the cage: the door end and the outside are safe', () => {
    expect(insideCage([M07_CAGE.x, 0, M07_CAGE.z], M07_CAGE.x, M07_CAGE.z)).toBe(true);
    expect(insideCage([M07_CAGE.x + 0.1, 0, M07_CAGE.z], M07_CAGE.x, M07_CAGE.z)).toBe(false);
    expect(insideCage([M07_CAGE.x - 0.3, 0, M07_CAGE.z], M07_CAGE.x, M07_CAGE.z)).toBe(false);
    expect(insideCage([M07_CAGE.x, 0, M07_CAGE.z + 0.1], M07_CAGE.x, M07_CAGE.z)).toBe(false);
  });

  it('a freed Kobu is spawned behind Haru in the den and the connector', async () => {
    const t = setup({ region: 'den', current: M07.home, done: [M07.pipe, M07.find, M07.free, M07.cage, M07.drain], feet: DEN_ANCHORS['a_pipe_out']?.pos as Vec3Tuple });
    await t.run(0.2);
    expect(t.st.escorts).toHaveLength(1);
    expect(t.st.escorts[0]?.stuck).toBeUndefined();
    expect(t.st.escorts[0]?.behind).toBeGreaterThan(0.2);
    t.script.dispose();
  });

  it('home: done only with both Haru and Kobu at the nest', async () => {
    const nest = DEN_ANCHORS['spawn_nest']?.pos as Vec3Tuple;
    const t = setup({ region: 'den', current: M07.home, done: [M07.pipe, M07.find, M07.free, M07.cage, M07.drain], feet: nest });
    t.st.escort = { pos: [nest[0] + 1.5, 0, nest[2]] } as EscortInfo;
    await t.run(0.2);
    expect(t.st.completed).not.toContain(M07.home);
    t.st.escort = { pos: [nest[0] + 0.5, 0, nest[2]] } as EscortInfo;
    await t.run(0.1);
    expect(t.st.completed).toContain(M07.home);
    t.script.dispose();
  });

  it('the optional: a real sighting of Kobu is kept for the run; never spotted adds Haru\'s line and marks it', async () => {
    const t = setup({ region: 'den', current: M07.home, done: [M07.pipe, M07.find, M07.free, M07.cage, M07.drain, M07.home] });
    await t.run(0.1);
    await t.objective(M07.end);
    expect(t.events.filter((e) => e.type === NEVER_SPOTTED)).toHaveLength(1);
    t.script.dispose();

    const u = setup({ current: M07.cage, done: [M07.pipe, M07.find, M07.free] });
    await u.run(0.1);
    u.bus.emit('mission:event', { type: 'escort_spotted', data: { by: 'cook' } });
    await u.run(0.2);
    expect(u.st.kept.has(SPOTTED_KEY)).toBe(true);
    expect(u.played).toContain('M07_spotted');
    await u.objective(M07.end);
    expect(u.events.some((e) => e.type === NEVER_SPOTTED)).toBe(false);
    u.script.dispose();
  });

  it('the homecoming scene plays M07_end in order with its cast at the nest, plus "Not one glance" only when clean', () => {
    const def = homeFile as unknown as CutsceneDef;
    const lines = (d: CutsceneDef): string[] => d.shots.flatMap((s) => s.lines ?? []);
    const end = (m07File as { dialogues: Record<string, { lines: Array<{ id: string }> }> }).dialogues['M07_end']?.lines.map((l) => l.id);
    expect(lines(def)).toEqual(end);
    expect(lines(homeForRun(def, false))).toEqual(end);
    expect(lines(homeForRun(def, true)).slice(-2)).toEqual([...CLEAN_LINES]);
    // Every speaker of the scene is drawn in it: Miso, Ginko and Kobu as cast rats, Haru as the player.
    const cast = new Set(def.shots.flatMap((s) => (s.actors ?? []).filter((a) => a.do === 'place').map((a) => a.who)));
    for (const who of ['haru', 'kobu', 'miso', 'ginko']) expect(cast.has(who), who).toBe(true);
    // Miso hugs Kobu: both sat up, face to face, a body length apart.
    const s2 = def.shots[1];
    expect(s2?.actors?.filter((a) => a.do === 'pose' && a.state === 'sit').map((a) => a.who).sort()).toEqual(['kobu', 'miso']);
  });

  it('the script swaps in the clean homecoming for a run where Kobu was never spotted, and takes the edit off on dispose', async () => {
    const t = setup({ region: 'den', current: M07.home, done: [M07.pipe, M07.find, M07.free, M07.cage, M07.drain, M07.home] });
    await t.run(0.1);
    await t.objective(M07.end);
    const played = await loadCutscene(HOME_CUTSCENE);
    expect(played?.shots.at(-1)?.lines?.slice(-2)).toEqual([...CLEAN_LINES]);
    t.script.dispose();
    const after = await loadCutscene(HOME_CUTSCENE);
    expect(after?.shots.at(-1)?.lines).not.toContain(CLEAN_LINES[0]);
    setCutsceneEdit(HOME_CUTSCENE, null);
  });
});
