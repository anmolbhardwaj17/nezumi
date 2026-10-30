import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GuardInfo } from '../../actors/ai/guard';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import type { Interactable } from '../../systems/interact';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { COOK_SPAWN, deliveredCount, DRAIN_DROP, DRAIN_POS, LID, M02, MARKER_STICK, markedScrap, SCRAPS, scrapsLeft, SEARCH_SPOTS } from './data';
import { createLid, LID_FALL, LID_HITS, LID_REST, lidPose } from './lid';
import { createScrapKit } from './scraps';
import m02Dialogue from '../../data/dialogue/M02.json';
import { instructionDialogues, type FilterLine } from '../../narrative/queue';
import { defsFromFile } from '../../narrative/dialogueData';
import { createM02Script, M02_INSTRUCTIONS } from './script';

describe('scraps', () => {
  it('three scraps, the rind last; a checkpoint puts back only the ones not in the drain', () => {
    expect(SCRAPS.map((s) => s.kind)).toEqual(['rind', 'noodle', 'chashu']);
    expect(deliveredCount([])).toBe(0);
    expect(deliveredCount([M02.pipe, M02.shadow, M02.scraps])).toBe(2);
    expect(deliveredCount([M02.scraps, M02.hide, M02.last])).toBe(3);
    expect(scrapsLeft(0).map((s) => s.id)).toEqual(['scrap_rind', 'scrap_noodle', 'scrap_chashu']);
    expect(scrapsLeft(2).map((s) => s.id)).toEqual(['scrap_rind']);
    expect(scrapsLeft(3)).toEqual([]);
  });

  it('props are small carryable things at rat scale with ids the interact focus can use', () => {
    const kit = createScrapKit();
    for (const s of SCRAPS) {
      const spec = kit.spec(s, [0, 0, 0], 0);
      expect(spec.id).toBe(s.id);
      expect(spec.carry?.itemId).toBe(s.itemId);
      expect(spec.carry?.bulky).toBe(false);
      expect(spec.half[0] * 2).toBeLessThan(0.07);
      expect(spec.half[0] * 2).toBeGreaterThan(0.03);
      expect(spec.pos[1]).toBeCloseTo(spec.half[1], 6);
    }
    kit.dispose();
  });
});

describe('pot lid', () => {
  it('starts on the front burner, takes the fall time to reach the floor, lands near the range and is at rest', () => {
    expect(lidPose(0).pos).toEqual([...LID.from]);
    expect(LID_FALL).toBeCloseTo(0.443, 2);
    expect(lidPose(LID_FALL).pos[1]).toBeCloseTo(0, 2);
    expect(Math.hypot(lidPose(LID_REST).pos[0] - LID.land[0], lidPose(LID_REST).pos[2] - LID.land[2])).toBeLessThan(0.06);
    expect(lidPose(LID_REST).pos[1]).toBeCloseTo(0, 3);
    expect(lidPose(LID_REST).tilt).toBeCloseTo(0, 2);
    expect(LID_HITS[0]).toBeCloseTo(LID_FALL, 6);
    expect([...LID_HITS].sort((a, b) => a - b)).toEqual([...LID_HITS]);
  });

  it('bounces after the first hit and never goes under the floor', () => {
    let high = 0;
    for (let t = LID_FALL; t < LID_REST; t += 0.01) {
      const y = lidPose(t).pos[1];
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      high = Math.max(high, y);
    }
    expect(high).toBeGreaterThan(0.03);
    const lid = createLid();
    lid.set(0.2);
    expect(lid.object.position.y).toBeLessThan(LID.from[1]);
    lid.dispose();
  });
});

function setup(opts: { fresh?: boolean; current?: string; done?: string[]; region?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  /** The line filter each dialogue was played with (P5-044). */
  const filters: Record<string, (line: FilterLine, index: number, lines: readonly FilterLine[]) => boolean> = {};
  const sfx: string[] = [];
  const noises: Array<{ pos: Vec3Tuple; source?: string }> = [];
  const events: Array<{ type: string; data?: unknown }> = [];
  bus.on('sfx:play', (e) => sfx.push(e.id));
  bus.on('noise:emit', (e) => noises.push({ pos: e.pos, ...(e.source ? { source: e.source } : {}) }));
  bus.on('mission:event', (e) => events.push(e));
  const st = {
    current: opts.current ?? M02.pipe,
    elapsed: 0,
    region: opts.region ?? 'ramen_kitchen',
    done: opts.done ?? [],
    completed: [] as string[],
    spawned: [] as string[],
    props: [] as PropSpec[],
    interactables: [] as Interactable[],
    tips: [] as Array<{ id: string; spots: readonly Vec3Tuple[]; max?: number }>,
    tipOk: true,
    markers: [] as Array<Vec3Tuple | null>,
    markerOff: false,
    cook: null as GuardInfo | null,
    feet: [-1.2, 0, 0.85] as Vec3Tuple,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string, filter?: (line: FilterLine, index: number, lines: readonly FilterLine[]) => boolean): Promise<boolean> => {
        played.push(id);
        if (filter) filters[id] = filter;
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => KITCHEN_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'floor_drain',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => st.completed.push(id),
    spawnActors: (list) => {
      st.spawned.push(...list.map((a) => a.id));
      return () => undefined;
    },
    addProps: (specs) => {
      st.props.push(...specs);
      return () => undefined;
    },
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => undefined;
    },
    guards: () => (st.cook ? [st.cook] : []),
    tipGuard: (id, spots, max) => {
      st.tips.push({ id, spots, ...(max !== undefined ? { max } : {}) });
      return st.tipOk;
    },
    setMarker: (p) => st.markers.push(p),
    hideMarker: (on) => {
      st.markerOff = on;
    },
  };
  const script = createM02Script(host);
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds; t += dt) {
      st.elapsed += dt;
      script.step(dt);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { bus, played, filters, sfx, noises, events, st, script, run };
}

describe('M02 director', () => {
  it('P2-164: tells a connector trip what the kitchen gets on arrival: the cook and stand-ins of the lid and scraps', () => {
    const a = setup({ region: 'den' });
    expect(a.script.arrivalFor?.('den')).toBeNull();
    const arrival = a.script.arrivalFor?.('ramen_kitchen');
    expect(arrival?.actors).toEqual([COOK_SPAWN]);
    const warm = arrival?.warm?.();
    // The lid and one mesh per scrap, each with a material to compile.
    expect(warm?.objects.length).toBe(1 + 3);
    let materials = 0;
    for (const o of warm?.objects ?? []) o.traverse((c) => void (materials += (c as THREE.Mesh).material ? 1 : 0));
    expect(materials).toBeGreaterThan(4);
    warm?.dispose();
    // Building the stand-ins spawns and adds nothing.
    expect(a.st.spawned).toEqual([]);
    expect(a.st.props).toEqual([]);
  });

  it('in the den it plays only the brief and builds nothing; the kitchen is built when it loads', async () => {
    const a = setup({ region: 'den' });
    await a.run(0.3);
    expect(a.played).toEqual(['M02_brief']);
    expect(a.st.spawned).toEqual([]);
    expect(a.st.props).toEqual([]);
    a.st.region = 'ramen_kitchen';
    a.bus.emit('region:loaded', { id: 'ramen_kitchen' });
    a.st.current = M02.shadow;
    await a.run(0.3);
    expect(a.st.spawned).toEqual([COOK_SPAWN.id]);
    expect(a.st.props.map((p) => p.id).sort()).toEqual(['scrap_chashu', 'scrap_noodle', 'scrap_rind']);
    expect(a.st.interactables.map((i) => i.id)).toEqual([DRAIN_DROP]);
    expect(a.played).toContain('M02_cone');
  });

  it('a checkpoint restart puts back only the scraps that are not in the drain', async () => {
    const a = setup({ fresh: false, current: M02.lid, done: [M02.pipe, M02.shadow, M02.scraps] });
    await a.run(0.2);
    expect(a.st.props.map((p) => p.id)).toEqual(['scrap_rind']);
    expect(a.played).not.toContain('M02_brief');
  });

  it('the drain takes scraps only while a deliver objective is active, and only from a carrying rat', async () => {
    const a = setup({ current: M02.shadow });
    await a.run(0.2);
    const drain = a.st.interactables[0] as Interactable;
    expect(drain).toMatchObject({ kind: 'deliver', acceptsCarry: true, needsCarry: true, anyFacing: true });
    expect(drain.enabled?.()).toBe(false);
    a.st.current = M02.scraps;
    expect(drain.enabled?.()).toBe(true);
    a.st.current = M02.lid;
    expect(drain.enabled?.()).toBe(false);
    a.st.current = M02.last;
    expect(drain.enabled?.()).toBe(true);
  });

  it('keeps the marker on the nearest scrap, then on the drain while the mouth is full', async () => {
    const a = setup({ current: M02.scraps });
    await a.run(0.3);
    const last = (): Vec3Tuple | null | undefined => a.st.markers.at(-1);
    const nearest = [...SCRAPS].map((d) => KITCHEN_ANCHORS[d.anchor]!.pos).sort((p, q) => Math.hypot(p[0] + 1.2, p[2] - 0.85) - Math.hypot(q[0] + 1.2, q[2] - 0.85))[0]!;
    expect(last()?.[0]).toBeCloseTo(nearest[0], 2); // the rat stands at the drain: the nearest scrap is marked
    a.bus.emit('item:pickup', { id: 'scrap_noodle', itemId: 'noodle_clump', bulky: false });
    await a.run(0.1);
    expect(last()?.[0]).toBeCloseTo(-1.2, 2);
    a.bus.emit('item:deliver', { id: 'scrap_noodle', at: DRAIN_DROP });
    await a.run(0.1);
    expect(last()?.[0]).not.toBeCloseTo(-1.2, 2); // a scrap again
  });

  it('P5-037: the chashu end on the back shelf is marked up there (its own height), from the counter top', async () => {
    const a = setup({ current: M02.scraps });
    // Haru on counter A by the range (the kitchen top): the chashu is the nearest scrap in 3D and the marker keeps its height.
    a.st.feet = [-0.6, 0.9, -1.6];
    await a.run(0.3);
    const chashu = KITCHEN_ANCHORS['scrap_chashu']!.pos;
    expect(a.st.markers.at(-1)).toEqual([chashu[0], chashu[1], chashu[2]]);
    expect(chashu[1]).toBeGreaterThan(1.2);
    // Each floor scrap from beside it, at floor height.
    for (const id of ['scrap_noodle', 'scrap_rind'] as const) {
      const p = KITCHEN_ANCHORS[id]!.pos;
      a.st.feet = [p[0] + 0.4, 0, p[2]];
      await a.run(0.1);
      expect(a.st.markers.at(-1)).toEqual([p[0], p[1], p[2]]);
    }
    // In the mouth: the drain; put down somewhere else: marked where it lies.
    a.bus.emit('item:pickup', { id: 'scrap_rind', itemId: 'cheese_rind', bulky: false });
    await a.run(0.1);
    expect(a.st.markers.at(-1)).toEqual(DRAIN_POS);
    a.bus.emit('item:drop', { id: 'scrap_rind', pos: [0.9, 0.04, 1.4] });
    a.st.feet = [0.85, 0, 1.4];
    await a.run(0.1);
    expect(a.st.markers.at(-1)?.[0]).toBeCloseTo(0.9, 3);
    expect(a.st.markers.at(-1)?.[2]).toBeCloseTo(1.4, 3);
    expect(a.st.markers.at(-1)?.[1]).toBeLessThan(0.03);
  });

  it('P5-037: the marked scrap holds until another is clearly nearer', () => {
    const lying = new Map<string, Vec3Tuple>([
      ['a', [0, 0, 0]],
      ['b', [2, 0, 0]],
    ]);
    expect(markedScrap([0.9, 0, 0], lying, null)).toBe('a');
    // Half way plus a little: still the one marked before.
    expect(markedScrap([1.1, 0, 0], lying, 'a')).toBe('a');
    expect(markedScrap([1 + MARKER_STICK, 0, 0], lying, 'a')).toBe('b');
    // Height counts: a scrap 1.3 m overhead is farther than one 1 m away on the same floor.
    const up = new Map<string, Vec3Tuple>([
      ['shelf', [0, 1.3, 0]],
      ['floor', [1, 0, 0]],
    ]);
    expect(markedScrap([0, 0, 0], up, null)).toBe('floor');
    expect(markedScrap([0, 0.9, -0.2], up, null)).toBe('shelf');
    expect(markedScrap([0, 0, 0], new Map(), null)).toBeNull();
  });

  it('says the pick up line once and the first drop line, and the rind goes out as the ingredient event', async () => {
    const a = setup({ current: M02.scraps });
    await a.run(0.2);
    a.bus.emit('item:pickup', { id: 'scrap_chashu', itemId: 'chashu_end', bulky: false });
    await a.run(0.3);
    expect(a.played).toContain('M02_picked');
    a.bus.emit('item:deliver', { id: 'scrap_chashu', at: DRAIN_DROP });
    await a.run(0.3);
    expect(a.played).toContain('M02_dropped');
    expect(a.sfx).toContain('sfx_scrap_drop_drain');
    a.bus.emit('item:deliver', { id: 'scrap_noodle', at: DRAIN_DROP });
    a.bus.emit('item:deliver', { id: 'scrap_rind', at: DRAIN_DROP });
    expect(a.events.some((e) => e.type === 'ingredient' && (e.data as { id?: string }).id === 'cheese_rind')).toBe(true);
  });

  /** Plays the run as the runtime does: when the director completes the active scripted objective, the next one becomes current. */
  const follow = (a: ReturnType<typeof setup>): void => {
    const next: Record<string, string> = { [M02.lid]: M02.hide };
    const seen = new Set<string>();
    const orig = a.st.completed.push.bind(a.st.completed);
    a.st.completed.push = (...ids: string[]): number => {
      for (const id of ids) if (!seen.has(id) && next[id]) a.st.current = next[id] as string;
      for (const id of ids) seen.add(id);
      return orig(...ids);
    };
  };

  it('after the second scrap the lid falls, its clang starts the hide beat (tracker and Ginko together), the cook is sent to search', async () => {
    const a = setup({ current: M02.scraps });
    follow(a);
    await a.run(0.2);
    a.st.current = M02.lid;
    await a.run(0.3);
    expect(a.sfx).not.toContain('sfx_pot_lid_clang');
    expect(a.played).not.toContain('M02_search');
    await a.run(1);
    expect(a.sfx).toContain('sfx_pot_lid_clang');
    const knock = a.noises.find((n) => n.source === 'm02_lid');
    expect(knock?.pos[0]).toBeCloseTo(LID.land[0], 2);
    expect([...a.st.completed]).toEqual([M02.lid]);
    expect(a.st.current).toBe(M02.hide);
    await a.run(0.5);
    expect(a.played).toContain('M02_search');
    expect(a.st.tips).toHaveLength(1);
    expect(a.st.tips[0]?.id).toBe('cook');
    expect(a.st.tips[0]?.spots).toEqual(SEARCH_SPOTS);
    expect(a.st.tips[0]?.max).toBeGreaterThan(10);
  });

  it('the hide beat ends when the cook ends his search while the rat is tucked in', async () => {
    const a = setup({ current: M02.hide });
    await a.run(0.3);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    a.bus.emit('player:hide', { hidden: true, spot: 'hide_fridge', kind: 'under' });
    await a.run(0.3);
    expect(a.played).toContain('M02_hid');
    expect(a.st.completed).toEqual([]);
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    expect(a.st.completed).toEqual([M02.hide]);
    // Still tucked in: the hide camera is a few cm from the rat, so the line waits a few seconds (the tracker says it first).
    await a.run(1);
    expect(a.played).not.toContain('M02_gave_up');
    await a.run(6);
    expect(a.played).toContain('M02_gave_up');
  });

  it('P5-044: a hid line not started when the cook gives up is skipped (it held "He gave up" past the pace limit)', async () => {
    const a = setup({ current: M02.hide });
    await a.run(0.3);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    a.bus.emit('player:hide', { hidden: true, spot: 'hide_fridge', kind: 'under' });
    await a.run(0.3);
    expect(a.st.markerOff).toBe(true);
    const f = a.filters['M02_hid'];
    expect(f).toBeDefined();
    const dusty = { id: 'M02_180', speaker: 'haru', text: 'It is very dusty down here...' };
    expect(f?.(dusty, 1, [{ id: 'M02_190' }, dusty])).toBe(true);
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    a.st.current = M02.last;
    expect(f?.(dusty, 1, [{ id: 'M02_190' }, dusty])).toBe(false);
  });

  it('P5-037: a search that ends with the rat out of his sight ends the beat, hidden or not (the fridge is only suggested)', async () => {
    const a = setup({ current: M02.lid });
    follow(a);
    a.st.cook = { id: 'cook', legs: 'idle', state: 'patrol', pos: [-1.65, 0, -0.65], sees: false, meter: 0 } as unknown as GuardInfo;
    await a.run(2);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    await a.run(0.3);
    expect(a.st.tips.length).toBe(1);
    // Behind the bin, never tucked in: he gives up and the beat is done.
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    expect([...a.st.completed]).toEqual([M02.lid, M02.hide]);
    await a.run(0.3);
    expect(a.played).toContain('M02_gave_up');
    // No line about the dust under the fridge for a rat that never hid.
    expect(a.played).not.toContain('M02_hid');
  });

  it('P5-037: a search that ends with the rat in his sight and his eye filling does not end the beat: he searches again on his next pass', async () => {
    const a = setup({ current: M02.lid });
    follow(a);
    a.st.cook = { id: 'cook', legs: 'idle', state: 'patrol', pos: [-1.65, 0, -0.65], sees: true, meter: 0.45 } as unknown as GuardInfo;
    await a.run(2);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    await a.run(0.3);
    const first = a.st.tips.length;
    expect(first).toBe(1);
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    expect([...a.st.completed]).toEqual([M02.lid]);
    expect(a.played).not.toContain('M02_gave_up');
    await a.run(3);
    expect(a.st.tips.length).toBe(first); // he walks his lane first
    await a.run(6);
    expect(a.st.tips.length).toBe(first + 1);
    // A glimpse at the edge of the dark (in his cone, the eye still low) is not being seen: this time the beat ends.
    a.st.cook = { ...a.st.cook, sees: true, meter: 0.1 } as GuardInfo;
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    expect([...a.st.completed]).toEqual([M02.lid, M02.hide]);
  });

  it('a search that ends with the rat in his sight still ends the beat when the rat is tucked into a hide spot', async () => {
    const a = setup({ current: M02.hide });
    a.st.cook = { id: 'cook', legs: 'idle', state: 'search', pos: [1.2, 0, -0.9], sees: true, meter: 0.5 } as unknown as GuardInfo;
    await a.run(0.3);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    a.bus.emit('player:hide', { hidden: true, spot: 'hide_fridge', kind: 'under' });
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'return', reason: 'searched', archetype: 'night_cook' });
    expect(a.st.completed).toEqual([M02.hide]);
  });

  it('a search that turns into a chase (he spotted the rat) does not end the beat', async () => {
    const a = setup({ current: M02.hide });
    await a.run(0.3);
    a.bus.emit('ai:state', { id: 'cook', from: 'patrol', to: 'search', reason: 'tipped', archetype: 'night_cook' });
    a.bus.emit('ai:state', { id: 'cook', from: 'search', to: 'alert', reason: 'spotted', archetype: 'night_cook' });
    await a.run(0.3);
    expect(a.st.completed).toEqual([]);
  });

  it('the lid waits until the cook stands at the far west end of his lane, and falls anyway after 14 s', async () => {
    const a = setup({ current: M02.lid });
    const cook = (x: number, legs: string): void => {
      a.st.cook = { id: 'cook', legs, state: 'patrol', pos: [x, 0, -0.65] } as unknown as GuardInfo;
    };
    cook(0.5, 'walk');
    await a.run(5);
    expect(a.sfx).not.toContain('sfx_pot_lid_clang');
    cook(-1.65, 'walk');
    await a.run(1);
    expect(a.sfx).not.toContain('sfx_pot_lid_clang'); // walking past is not standing there
    cook(-1.65, 'idle');
    await a.run(1.2);
    expect(a.sfx).toContain('sfx_pot_lid_clang');
    const b = setup({ current: M02.lid });
    b.st.cook = { id: 'cook', legs: 'walk', state: 'patrol', pos: [1.5, 0, 1.45] } as unknown as GuardInfo;
    await b.run(13);
    expect(b.sfx).not.toContain('sfx_pot_lid_clang');
    await b.run(3);
    expect(b.sfx).toContain('sfx_pot_lid_clang');
  });

  it('a cook who is busy is asked again until he can search', async () => {
    const a = setup({ current: M02.lid });
    follow(a);
    a.st.tipOk = false;
    await a.run(3);
    const first = a.st.tips.length;
    expect(first).toBeGreaterThan(2);
    a.st.tipOk = true;
    await a.run(1);
    const after = a.st.tips.length;
    await a.run(2);
    expect(a.st.tips.length).toBe(after); // once he is searching it stops asking
    expect(after).toBeGreaterThan(first);
  });

  it('a raw detected event gets Ginko’s reproach, not twice in a row', async () => {
    const a = setup({ current: M02.scraps });
    await a.run(0.2);
    a.bus.emit('mission:event', { type: 'detected', data: { by: 'cook' } });
    await a.run(0.3);
    expect(a.played).toContain('M02_detected');
    a.played.length = 0;
    a.bus.emit('mission:event', { type: 'detected', data: { by: 'cook' } });
    await a.run(0.3);
    expect(a.played).not.toContain('M02_detected');
  });

  it('the cook mops: a slosh with every step he takes', async () => {
    const a = setup({ current: M02.shadow });
    a.st.cook = { id: 'cook', legs: 'walk', pos: [0, 0, 0] } as unknown as GuardInfo;
    await a.run(3);
    expect(a.sfx.filter((s) => s === 'sfx_mop_slosh').length).toBeGreaterThanOrEqual(2);
    a.sfx.length = 0;
    a.st.cook = { id: 'cook', legs: 'idle', pos: [0, 0, 0] } as unknown as GuardInfo;
    await a.run(3);
    expect(a.sfx).not.toContain('sfx_mop_slosh');
  });

  it('leaving the kitchen clears the marker', async () => {
    const a = setup({ current: M02.scraps });
    await a.run(0.3);
    a.st.region = 'den';
    await a.run(0.1);
    expect(a.st.markers.at(-1)).toBeNull();
  });
});

describe('M02 hide warning (P2-116 attempt 3)', () => {
  it('the hide dialogue jumps ahead of leftover flavour and opens with the hide instruction', () => {
    // P2-129: the general rule (a dialogue with the current objective's instruction leads) covers it.
    expect(instructionDialogues(defsFromFile(m02Dialogue), M02_INSTRUCTIONS)['M02_search']).toContain(M02.hide);
    const first = (m02Dialogue as { dialogues: Record<string, { lines: Array<{ id?: string }> }> }).dialogues['M02_search']?.lines[0];
    expect(first?.id).toBe('M02_170'); // "The fridge. Hide under it. Now."
    expect(M02_INSTRUCTIONS['M02_170']).toContain(M02.hide);
  });
});
