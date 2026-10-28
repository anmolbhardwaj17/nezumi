import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardInfo } from '../../actors/ai/guard';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { PupSquadSpec } from '../../actors/pup/pupEscort';
import type { PupCounts } from '../../actors/pup/pupLine';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { DEN_ANCHORS } from '../../world/regions/den/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import floodJson from '../../data/cutscenes/M16_flood.json';
import { parseCutscene, type CutsceneDef } from '../../narrative/cutscene';
import { loadCutscene } from '../../narrative/cutsceneData';
import { ALL_SAFE, BAITER_ID, EV, FLOOD_CUTSCENE, KEEP, M16, PUP_IDS, SPRAYER_ID } from './data';
import { createM16Script, FLOOD_LOST_LINE } from './script';
import m16Json from '../../data/dialogue/M16.json';
import type { FilterLine } from '../../narrative/queue';

const counts = (o: Partial<PupCounts> = {}): PupCounts => ({ with: 0, waiting: 0, lost: 0, home: 4, fleeing: 0, total: 4, line: 0, spread: 0, ...o });

/** A fake host for the M16 director: the region, the objective, the rat's feet, the pups' counts, what the script did. */
function setup(opts: { current?: string; region?: string; done?: string[]; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M16.alley,
    region: opts.region ?? 'back_alley',
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: [24.55, -0.12, 0.1] as Vec3Tuple,
    spawned: [] as ActorSpawn[],
    squads: [] as PupSquadSpec[],
    pupsRemoved: 0,
    pups: counts() as PupCounts | null,
    completed: [] as string[],
    kept: new Set<string>(opts.kept ?? []),
    guards: [] as GuardInfo[],
    played: [] as string[],
    /** Line ids that passed the script's line filter, in order (every line at once, at the play's moment). */
    lines: [] as string[],
    marker: null as Vec3Tuple | null,
  };
  const anchors = { ...BACK_ALLEY_ANCHORS, ...DEN_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string, filter?: (line: FilterLine, index: number, lines: readonly FilterLine[]) => boolean): Promise<boolean> => {
        st.played.push(id);
        const lines = (m16Json.dialogues as Record<string, { lines: Array<FilterLine & { id: string; speaker: string; text: string }> } | undefined>)[id]?.lines ?? [];
        lines.forEach((l, i) => {
          if (filter && !filter(l, i, lines)) return;
          st.lines.push(l.id);
          bus.emit('dialogue:line', { speaker: l.speaker, text: l.text, index: i, total: lines.length, dialogue: id, line: l.id, seconds: 2 });
        });
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'street_end',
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
    spawnPups: (spec) => {
      st.squads.push(spec);
      return () => void st.pupsRemoved++;
    },
    pups: () => st.pups,
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    guards: () => st.guards,
    setMarker: (p) => {
      st.marker = p;
    },
  };
  const script = createM16Script(host);
  return { st, bus, events, script };
}

/** Lets each queued dialogue finish (the fake's play resolves on a microtask) and the queue start the next. */
async function settle(script: { step(dt: number): void }, steps = 20): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await new Promise((r) => setTimeout(r, 0));
    script.step(1 / 60);
  }
}

const at = (name: string): Vec3Tuple => [...(BACK_ALLEY_ANCHORS[name]?.pos as Vec3Tuple)];

describe('M16 director (P3-031)', () => {
  it('the alley: both exterminators and the four pups in their nests; the gather beat ends with every pup in the line', () => {
    const { st, script, bus, events } = setup();
    script.step(1 / 60);
    expect(st.spawned.map((s) => s.id).sort()).toEqual([BAITER_ID, SPRAYER_ID].sort());
    expect(st.spawned.find((s) => s.id === SPRAYER_ID)).toMatchObject({ flashlight: true });
    expect(st.squads).toHaveLength(1);
    expect(st.squads[0]?.pups.map((p) => p.id)).toEqual(PUP_IDS);
    expect(st.squads[0]?.follow).toBeUndefined();
    script.dispose();

    const g = setup({ current: M16.gather, done: [M16.alley] });
    g.st.feet = at('m16_nests');
    g.script.step(1 / 60);
    // Each pup gathered once: Haru's "One ... Four" events, in order.
    for (const id of ['pup3', 'pup1']) g.bus.emit('pups:state', { id, from: 'nest', to: 'follow' });
    expect(g.events.filter((e) => e.type.startsWith('pup_found_')).map((e) => e.type)).toEqual([EV.pupFound(1), EV.pupFound(2)]);
    // While two still sit in their nests the HUD marker points at the nearest nest.
    g.st.pups = counts({ with: 2, home: 2, line: 2, spread: 0.6 });
    g.script.step(1 / 60);
    expect(g.st.marker).not.toBeNull();
    expect(g.st.completed).toEqual([]);
    g.st.pups = counts({ with: 3, waiting: 1, home: 0, line: 4, spread: 1.2 });
    g.script.step(1 / 60);
    expect(g.st.completed).toEqual([M16.gather]);
    void bus;
    void events;
    g.script.dispose();
  });

  it('the drain beat: at the drain mouth with the line close behind, not with a pup run home from the gas', () => {
    const { st, script } = setup({ current: M16.drain, done: [M16.alley, M16.gather] });
    st.feet = at('m16_drain_mouth');
    st.pups = counts({ with: 3, home: 1, line: 3, spread: 1.0 });
    script.step(1 / 60);
    expect(st.completed).toEqual([]);
    st.pups = counts({ with: 4, home: 0, line: 4, spread: 3.6 });
    script.step(1 / 60);
    expect(st.completed).toEqual([]);
    st.pups = counts({ with: 0, waiting: 4, home: 0, line: 4, spread: 1.4 });
    script.step(1 / 60);
    expect(st.completed).toEqual([M16.drain]);
    script.dispose();
  });

  it('P4-062: a restart at cp_line (the gather done): the four pups follow in the line behind Haru, facing the drain; before it, in their nests', () => {
    const { st, script, events } = setup({ current: M16.drain, done: [M16.alley, M16.gather], fresh: false });
    st.feet = at('m16_line');
    script.step(1 / 60);
    const sq = st.squads.at(-1);
    expect(sq?.follow).toBe(true);
    expect(sq?.pups.map((p) => p.id)).toEqual(PUP_IDS);
    const mouth = at('m16_drain_mouth');
    for (const p of sq?.pups ?? []) {
      // Close behind him (within 1 m) and on the far side from the drain.
      expect(Math.hypot(p.nest[0] - st.feet[0], p.nest[2] - st.feet[2])).toBeLessThan(1);
      expect(Math.hypot(p.nest[0] - mouth[0], p.nest[2] - mouth[2])).toBeGreaterThan(Math.hypot(st.feet[0] - mouth[0], st.feet[2] - mouth[2]));
    }
    // No "One ... Four" again for the pups that come back in the line.
    expect(events.filter((e) => e.type.startsWith('pup_found_'))).toEqual([]);
    // The drain still opens only with the line together: out of the mouth's reach nothing ends.
    st.pups = counts({ with: 4, home: 0, line: 4, spread: 1.0 });
    script.step(1 / 60);
    expect(st.completed).toEqual([]);
    script.dispose();

    const b = setup({ current: M16.gather, done: [M16.alley], fresh: false });
    b.st.feet = at('m16_nests');
    b.script.step(1 / 60);
    expect(b.st.squads.at(-1)?.follow).toBeUndefined();
    b.script.dispose();
  });

  it('a pup taken is lost to the van; the fourth taken fails the run (pups_all_lost)', () => {
    const { script, bus, events } = setup({ current: M16.drain, done: [M16.alley, M16.gather] });
    script.step(1 / 60);
    for (const [i, id] of PUP_IDS.entries()) {
      bus.emit('escort:grabbed', { id, by: SPRAYER_ID, how: 'grab' });
      expect(events.filter((e) => e.type === EV.lostVan)).toHaveLength(i + 1);
      expect(events.some((e) => e.type === 'pups_all_lost')).toBe(i === PUP_IDS.length - 1);
    }
    // The same pup again is no new loss.
    bus.emit('escort:grabbed', { id: 'pup1', by: SPRAYER_ID, how: 'grab' });
    expect(events.filter((e) => e.type === EV.lostVan)).toHaveLength(4);
    expect(events.find((e) => e.type === 'pups_all_lost')?.data['source']).toBe('m16');
    script.dispose();
  });

  it('the den: the pups that came down the drain in the line behind Haru; home at the nest marks all four safe', () => {
    // Alley first (a pup lost there), then the region changes to the den.
    const { st, script, bus, events } = setup({ current: M16.drain, done: [M16.alley, M16.gather] });
    script.step(1 / 60);
    bus.emit('escort:grabbed', { id: 'pup2', by: BAITER_ID, how: 'grab' });
    st.region = 'den';
    st.current = M16.home;
    st.done = [M16.alley, M16.gather, M16.drain, M16.den];
    st.feet = [...(DEN_ANCHORS['drain_exit']?.pos as Vec3Tuple)];
    script.step(1 / 60);
    const den = st.squads.at(-1);
    expect(den?.follow).toBe(true);
    expect(den?.pups.map((p) => p.id)).toEqual(['pup1', 'pup3', 'pup4']);
    // Behind him at the culvert's mouth (south, +z), on the trench floor.
    for (const p of den?.pups ?? []) {
      expect(p.nest[2]).toBeGreaterThan(st.feet[2] + 0.2);
      expect(p.nest[1]).toBeCloseTo(st.feet[1], 5);
    }
    // The loss is kept for a restart in the den.
    expect(st.kept.has(KEEP.lost('pup2'))).toBe(true);
    // Home: Haru at his nest with the line close; one bed empty, so no optional.
    st.feet = [...(DEN_ANCHORS['spawn_nest']?.pos as Vec3Tuple)];
    st.pups = counts({ total: 3, waiting: 3, home: 0, line: 3, spread: 1.0 });
    script.step(1 / 60);
    expect(st.completed).toEqual([M16.home]);
    expect(events.some((e) => e.type === ALL_SAFE.id)).toBe(false);
    script.dispose();

    // A restart in the den: the lost pup stays lost; all four home is the optional.
    const r = setup({ current: M16.home, region: 'den', done: [M16.alley, M16.gather, M16.drain, M16.den], kept: [KEEP.ran], fresh: false });
    r.st.feet = [...(DEN_ANCHORS['drain_exit']?.pos as Vec3Tuple)];
    r.script.step(1 / 60);
    expect(r.st.squads.at(-1)?.pups).toHaveLength(4);
    expect(r.events.some((e) => e.type === EV.retry)).toBe(true);
    r.st.feet = [...(DEN_ANCHORS['spawn_nest']?.pos as Vec3Tuple)];
    r.st.pups = counts({ waiting: 4, home: 0, line: 4, spread: 1.3 });
    r.script.step(1 / 60);
    expect(r.st.completed).toEqual([M16.home]);
    expect(r.events.find((e) => e.type === ALL_SAFE.id)?.data['source']).toBe('m16');
    r.script.dispose();
  });

  it('P3-032 the den scene: its start takes the line\'s pups off and raises the flood and onigiri events; the run picks its lines', async () => {
    const lines = (d: CutsceneDef | null): string[] => (d?.shots ?? []).flatMap((x) => x.lines ?? []);
    const file = parseCutscene(floodJson) as CutsceneDef;
    // A restart in the den after a pup was lost to the van: that pup stays lost.
    const { st, script, bus, events } = setup({ current: M16.home, region: 'den', done: [M16.alley, M16.gather, M16.drain, M16.den], kept: [KEEP.ran, KEEP.lost('pup3')], fresh: false });
    st.feet = [...(DEN_ANCHORS['drain_exit']?.pos as Vec3Tuple)];
    script.step(1 / 60);
    expect(st.squads.at(-1)?.pups.map((p) => p.id)).toEqual(['pup1', 'pup2', 'pup4']);
    const played = await loadCutscene(FLOOD_CUTSCENE);
    expect(lines(played)).toContain(FLOOD_LOST_LINE);
    expect(lines(played)).not.toContain('M16_390');
    expect(JSON.stringify(played)).not.toContain('"pup3"');
    st.current = M16.flood;
    bus.emit('mission:event', { type: 'objective_start', data: { id: M16.flood, source: 'mission' } });
    bus.emit('cutscene:start', { id: FLOOD_CUTSCENE, shots: 6, seconds: 60 });
    expect(st.pupsRemoved).toBe(1);
    expect(events.find((e) => e.type === EV.floodLost)?.data['home']).toBe(3);
    expect(events.some((e) => e.type === EV.flood)).toBe(false);
    expect(events.some((e) => e.type === EV.onigiri)).toBe(true);
    // The pups do not come back while the scene plays (the region did not change).
    script.step(1 / 60);
    expect(st.squads).toHaveLength(1);
    script.dispose();
    // The edit goes with the script: the file plays as written.
    expect(lines(await loadCutscene(FLOOD_CUTSCENE))).toEqual(lines(file));
    // All four home: the count and no lost line.
    const r = setup({ current: M16.flood, region: 'den', done: [M16.alley, M16.gather, M16.drain, M16.den, M16.home, M16.end] });
    expect(lines(await loadCutscene(FLOOD_CUTSCENE))).toEqual(lines(file));
    r.bus.emit('cutscene:start', { id: FLOOD_CUTSCENE, shots: 6, seconds: 60 });
    expect(r.events.find((e) => e.type === EV.flood)?.data['home']).toBe(4);
    r.script.dispose();
  });

  it('the lines\' events: the bait boxes, a gas cloud near, a cough, the van, a pup left behind', async () => {
    const { st, script, bus, events } = setup({ current: M16.alley });
    st.feet = [21.0, 0, 0.6];
    script.step(1 / 60);
    // The van's box at bait_street lies 0.4 m from here.
    expect(events.some((e) => e.type === EV.baitNear)).toBe(true);
    bus.emit('hazard:gas', { id: 'gas_1', phase: 'spawn', pos: [17, 0.2, 0.5], radius: 0.65, life: 12, source: 'sprayer:pest_sprayer' });
    bus.emit('player:damage', { n: 1, source: 'gas' });
    bus.emit('world:sweep', { id: 'kujo_van_headlights', on: true, pos: [25.45, 0.55, -0.2] });
    bus.emit('world:sweep', { id: 'kujo_van_headlights', on: true, pos: [25.45, 0.55, -0.2] });
    expect(events.filter((e) => e.type === EV.gasCloud)).toHaveLength(1);
    expect(events.filter((e) => e.type === EV.gasHurt)).toHaveLength(1);
    expect(events.filter((e) => e.type === EV.van)).toHaveLength(1);
    st.current = M16.drain;
    await settle(script);
    bus.emit('escort:squeak', { id: 'pup3', pos: [15, 0, 0], reason: 'behind' });
    bus.emit('escort:squeak', { id: 'pup3', pos: [15, 0, 0], reason: 'behind' });
    expect(events.filter((e) => e.type === EV.leftBehind)).toHaveLength(1);
    script.dispose();
  });

  it('P3-045: beat 2 plays both its lines: "Pups, up!" leads into the squeak instruction (M16_020 gave the beat its instruction)', async () => {
    const { st, script, bus } = setup({ current: M16.alley });
    script.step(1 / 60);
    expect(st.lines).toEqual(['M16_010', 'M16_020', 'M16_030']);
    // The rat reaches the nests while "Four? I can do four." is still on screen: beat 2's dialogue waits for it to end.
    st.done = [M16.alley];
    st.current = M16.gather;
    bus.emit('mission:event', { type: 'objective_start', data: { id: M16.gather, source: 'mission' } });
    st.elapsed = 1.6;
    await settle(script);
    expect(st.lines.slice(3, 5)).toEqual(['M16_090', 'M16_100']);
    script.dispose();
  });

  it('P3-045: "Where is my little one?" never waits behind other lines and does not repeat within its cooldown', async () => {
    const { st, script, bus, events } = setup({ current: M16.gather, done: [M16.alley] });
    st.feet = at('m16_nests');
    await settle(script);
    const left = (): number => st.lines.filter((l) => l === 'M16_170').length;
    // A pup just found squeaks as Haru walks on: "One. Hello, little one." is up, so nothing is said (it played 8 s late).
    bus.emit('pups:state', { id: 'pup1', from: 'nest', to: 'follow' });
    bus.emit('escort:squeak', { id: 'pup1', pos: [10, 0, 0.3], reason: 'behind' });
    await settle(script);
    expect(st.lines).toContain('M16_110');
    expect(left()).toBe(0);
    expect(events.filter((e) => e.type === EV.leftBehind)).toHaveLength(0);
    // On a quiet stage it is said at once, and once: the pup squeaks again (in pairs) within the cooldown.
    st.elapsed = 15;
    for (let i = 0; i < 4; i++) {
      bus.emit('escort:squeak', { id: 'pup2', pos: [2.4, 0, -0.4], reason: 'behind' });
      st.elapsed += 4;
      await settle(script, 4);
    }
    expect(left()).toBe(1);
    expect(events.filter((e) => e.type === EV.leftBehind)).toHaveLength(1);
    script.dispose();
  });
});
