import { beforeAll, describe, expect, it } from 'vitest';
import { measureCpu, type CpuCost } from '../../../testing/cpuBudget';
import { BUDGETS, judgeRegionBuilds } from '../../../testing/budgets';
import type { Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { findClimbable, findPole } from '../../../systems/climb';
import { hideSpotAt } from '../../../systems/hide';
import { findSqueeze } from '../../../systems/squeeze';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { isKnownWord } from '../../signage/words';
import { missingAnchors } from '../../regionManager';
import type { RegionVariant } from '../../region';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { ramenKitchen, windowPixels } from './index';
import {
  CORD_POLE,
  CONDUIT,
  BACK_SHELF,
  COUNTER_A,
  COUNTER_H,
  FLOOR_SURFACES,
  FRIDGE,
  FRIDGE_CZ,
  FRIDGE_GAP,
  ISLAND,
  KITCHEN,
  KITCHEN_ANCHORS,
  KITCHEN_BALANCE,
  KITCHEN_CLIMBABLES,
  KITCHEN_HIDE_SPOTS,
  KITCHEN_POLES,
  RACK,
  RACK_POLE,
  KITCHEN_SIGNS,
  RANGE_H,
  SACK_CLIMB,
  SHELF,
  TOWEL_CLIMB,
} from './layout';
import { KITCHEN_PREFABS } from './props';

beforeAll(async () => {
  await initRapier();
  await initNav();
});

const ctx = { quality: QUALITY_PRESETS.medium };
const NIGHT: RegionVariant = { time: 'night', weather: 'rain', era: 'present' };

describe('kitchen layout (pure data)', () => {
  it('defines every anchor harness/data/regions.json lists, inside the room', () => {
    const def = REGION_DEFS['ramen_kitchen'];
    expect(def).toBeDefined();
    for (const name of def?.anchors ?? []) {
      const a = KITCHEN_ANCHORS[name];
      expect(a, `anchor ${name}`).toBeDefined();
      if (!a) continue;
      expect(a.pos[0], name).toBeGreaterThanOrEqual(KITCHEN.x0);
      expect(a.pos[0], name).toBeLessThanOrEqual(KITCHEN.x1);
      expect(a.pos[2], name).toBeGreaterThan(KITCHEN.z0);
      expect(a.pos[2], name).toBeLessThan(KITCHEN.z1);
    }
  });

  it('links: the drain goes to the den, the back door to the alley, the noren to the shotengai', () => {
    const links = REGION_DEFS['ramen_kitchen']?.links.map((l) => `${l.via}>${l.to}`).sort();
    expect(links).toEqual(['back_door_gap>back_alley', 'floor_drain>den', 'noren_doorway>shotengai']);
    expect(REGION_DEFS['den']?.links.some((l) => l.to === 'ramen_kitchen' && l.via === 'kitchen_pipe')).toBe(true);
  });

  it('every sign text is a word from words.json', () => {
    for (const s of KITCHEN_SIGNS) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
    expect(new Set(KITCHEN_SIGNS.map((s) => s.id)).size).toBe(KITCHEN_SIGNS.length);
  });

  it('the cord, the towel and the sacks are real climbs the rat can grab from their anchors', () => {
    expect(KITCHEN_CLIMBABLES.map((c) => c.id)).toEqual(['towel_shelf', 'pantry_sacks']);
    // Towel: from the counter top in front of the shelf, push north.
    expect(findClimbable(KITCHEN_CLIMBABLES, [TOWEL_CLIMB.base[0], COUNTER_H, TOWEL_CLIMB.base[2] + 0.04], [0, -1])?.id).toBe('towel_shelf');
    expect(TOWEL_CLIMB.base[1] + TOWEL_CLIMB.height).toBeCloseTo(SHELF.lowTop, 6);
    // Sacks: from the west, push east into the burlap.
    expect(findClimbable(KITCHEN_CLIMBABLES, [SACK_CLIMB.base[0] - 0.04, 0, SACK_CLIMB.base[2]], [1, 0])?.id).toBe('pantry_sacks');
    expect(SACK_CLIMB.height).toBe(0.5);
  });

  it('P2-067 poles: the cord (counter A) and the rack post are taken from the room side only and top out on what they lead to', () => {
    expect(KITCHEN_POLES.map((p) => p.id)).toEqual(['cord_counter', 'rack_post']);
    // Cord: from the floor in front of counter A, push north into it; not from the counter side.
    expect(findPole(KITCHEN_POLES, [CORD_POLE.foot[0], 0, CORD_POLE.foot[2] + 0.05], [0, -1])?.pole.id).toBe('cord_counter');
    expect(CORD_POLE.top[1]).toBe(COUNTER_H);
    expect(CORD_POLE.exit?.[2]).toBeLessThan(COUNTER_A.z1);
    // Rack post: from the south (the corridor), push north; walking north past it a step to the west takes nothing.
    expect(findPole(KITCHEN_POLES, [RACK_POLE.foot[0], 0, RACK_POLE.foot[2] + 0.05], [0, -1])?.pole.id).toBe('rack_post');
    expect(findPole(KITCHEN_POLES, [RACK_POLE.foot[0] - 0.11, 0, RACK_POLE.foot[2] + 0.05], [0, -1])).toBeNull();
    expect(RACK_POLE.top[1]).toBeCloseTo(RACK.top, 6);
    const ex = RACK_POLE.exit ?? [0, 0, 0];
    expect(ex[0] > RACK.x0 && ex[0] < RACK.x1 && ex[2] > RACK.z0 && ex[2] < RACK.z1).toBe(true);
  });

  it('P2-067 the conduit is a balance line from the rack top board onto the fridge top, rising under 45 degrees', () => {
    expect(KITCHEN_BALANCE.map((l) => l.id)).toEqual(['fridge_conduit']);
    const [a, b] = KITCHEN_BALANCE[0]?.points ?? [];
    expect(a?.[1]).toBeCloseTo(RACK.top + CONDUIT.r, 6);
    expect(b?.[1]).toBeCloseTo(FRIDGE.height + CONDUIT.r, 6);
    // Its start lies on the top board, its end over the fridge top (the rat walks off it onto a floor, never into a solid).
    expect((a?.[2] ?? 0) > RACK.z0 && (a?.[2] ?? 0) < RACK.z1).toBe(true);
    expect((b?.[2] ?? 0) < FRIDGE.z1 && (b?.[2] ?? 0) > FRIDGE.z0).toBe(true);
    const rise = Math.atan2((b?.[1] ?? 0) - (a?.[1] ?? 0), Math.abs((b?.[2] ?? 0) - (a?.[2] ?? 0)));
    expect(rise).toBeLessThan(Math.PI / 4);
    expect(BACK_SHELF.top).toBeCloseTo(RANGE_H + 0.32, 6);
  });

  it('the fridge slot is a squeeze gap of 9 cm (P2-071: fits the crawl pose) and the rat at the under_fridge anchor can enter it moving east', () => {
    expect(FRIDGE_GAP.height).toBeCloseTo(0.09, 6);
    const a = KITCHEN_ANCHORS['under_fridge'];
    expect(a).toBeDefined();
    const feet: Vec3Tuple = [FRIDGE_GAP.a[0], 0, FRIDGE_CZ];
    expect(findSqueeze([FRIDGE_GAP], feet, [1, 0], { carryingBulky: false, scale: 1 }).entry?.from).toBe('a');
    expect(findSqueeze([FRIDGE_GAP], feet, [-1, 0], { carryingBulky: false, scale: 1 }).entry).toBeNull();
  });

  it('every hide spot is inside the room and holds its own centre', () => {
    expect(KITCHEN_HIDE_SPOTS.map((h) => h.id).sort()).toEqual(['hide_clog', 'hide_dish_rack', 'hide_fridge', 'hide_trash_bin']);
    for (const h of KITCHEN_HIDE_SPOTS) {
      expect(h.pos[0]).toBeGreaterThan(KITCHEN.x0);
      expect(h.pos[0]).toBeLessThan(KITCHEN.x1);
      expect(hideSpotAt(KITCHEN_HIDE_SPOTS, h.pos)?.id).toBe(h.id);
    }
  });

  it('the range plate is 5 cm above the counters (a jump up), the shelf boards are at 1.2 and 1.55 m', () => {
    expect(RANGE_H - COUNTER_H).toBeCloseTo(0.05, 6);
    expect(SHELF.lowTop).toBe(1.2);
    expect(SHELF.highTop).toBe(1.55);
  });

  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of KITCHEN_PREFABS) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });

  it('the window picture is pure pixels, deterministic, and different by day', () => {
    const a = windowPixels('night', true);
    expect(windowPixels('night', true)).toEqual(a);
    expect(windowPixels('day', true)).not.toEqual(a);
    expect(a.length).toBe(64 * 64 * 4);
  });
});

describe('kitchen build', () => {
  it('builds in every variant, with every anchor, and disposes', async () => {
    const def = REGION_DEFS['ramen_kitchen'];
    if (!def) throw new Error('no def');
    const costs: CpuCost[] = [];
    const variants = [NIGHT, { time: 'night', weather: 'clear', era: 'present' }, { time: 'day', weather: 'clear', era: 'present' }, { time: 'day', weather: 'rain', era: 'past' }] as RegionVariant[];
    for (const v of variants) {
      const cost = await measureCpu(() => ramenKitchen.build(ctx, v));
      costs.push(cost);
      const built = cost.value;
      try {
        expect(missingAnchors(def, built)).toEqual([]);
        expect(built.indoor).toBe(true);
        expect(built.env).toBe('interior');
        // P2B-018: the ambience (fridge, pot, rain on the window in rain) is region data now: src/audio/ambienceData.test.ts.
        expect(built.ambience ?? []).toEqual([]);
        const lights = built.practicals.filter((p) => p.light).length;
        expect(lights).toBeLessThanOrEqual(9);
        expect(built.props?.length).toBe(3);
      } finally {
        built.dispose();
      }
    }
    // P2B-108: the build speed in CPU time against a calibration loop (a busy machine does not move it, a 3x slower build fails).
    // P4-048: a median over budget is measured again carefully (thread clock, interleaved calibrations) before it fails.
    const r = await judgeRegionBuilds(ramenKitchen, variants, costs, BUDGETS.regionBuild.ramen_kitchen);
    expect(r.ok, r.detail).toBe(true);
  });

  it('the past has no rice cooker and a kitten basket, the present the opposite', async () => {
    const present = await ramenKitchen.build(ctx, NIGHT);
    const past = await ramenKitchen.build(ctx, { time: 'day', weather: 'clear', era: 'past' });
    try {
      expect(present.debugCommand?.('kitchenInfo', null)).toMatchObject({ rice_cooker: true });
      expect(past.debugCommand?.('kitchenInfo', null)).toMatchObject({ rice_cooker: false });
      expect(present.debugCommand?.('kitchenInfo', null)).toMatchObject({ kitten_basket: false, fridge: 'kit_fridge' });
      expect(past.debugCommand?.('kitchenInfo', null)).toMatchObject({ kitten_basket: true, fridge: 'kit_fridge_old' });
    } finally {
      present.dispose();
      past.dispose();
    }
  });

  it('surfaces are tagged for noise: steel and tile loud, cloth and cardboard quiet', async () => {
    const built = await ramenKitchen.build(ctx, NIGHT);
    try {
      const surfaces = new Set(built.colliders.map((c) => ('surface' in c ? c.surface : undefined)));
      for (const s of ['tile', 'metal', 'cloth', 'cardboard', 'wood']) expect(surfaces.has(s as never), s).toBe(true);
      for (const p of FLOOR_SURFACES) expect(built.colliders.some((c) => c.tag === p.id && 'surface' in c && c.surface === p.surface), p.id).toBe(true);
    } finally {
      built.dispose();
    }
  });

  it('physics: counters at 0.9, the range at 0.95, the shelf at 1.2, the sacks at 0.5, the fridge pocket is open under the body', async () => {
    const built = await ramenKitchen.build(ctx, NIGHT);
    const physics = new PhysicsWorld();
    try {
      physics.addStatics(built.colliders);
      physics.step();
      const h = (x: number, z: number, from = 3): number | null => physics.groundHeight(x, z, from);
      expect(h(-1.1, -1.6)).toBeCloseTo(COUNTER_H, 2);
      expect(h(1.4, -1.5, 1.5)).toBeCloseTo(COUNTER_H, 2);
      expect(h(0.25, -1.4, 1.5)).toBeCloseTo(RANGE_H, 2);
      expect(h(-0.85, -1.93, 1.5)).toBeCloseTo(SHELF.lowTop, 2);
      expect(h(2.1, 1.6, 1.5)).toBeCloseTo(0.5, 1);
      expect(h(0.65, 0.72, 1.5)).toBeCloseTo(COUNTER_H, 2);
      // Under the fridge: floor at 0 with at least 12 cm of room above it (the pocket is open), and nothing in the slot's way.
      expect(h(FRIDGE.x0 + 0.3, FRIDGE_CZ, 0.12)).toBeCloseTo(0, 2);
      expect(h(FRIDGE.x0 + 0.3, FRIDGE_CZ, 0.125)).toBeCloseTo(0, 2);
      // The floor in the middle of the room is plain tile.
      expect(h(-1.2, 0.85, 1)).toBeCloseTo(0, 3);
      expect(COUNTER_A.z1).toBeLessThan(ISLAND.z0);
    } finally {
      built.dispose();
    }
  });

  it('human navmesh: from the range front to the back door the path goes around the island', async () => {
    const built = await ramenKitchen.build(ctx, NIGHT);
    let nav: HumanNav | null = null;
    try {
      expect(built.navSources?.length).toBe(1);
      const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
      expect(input).not.toBeNull();
      nav = buildHumanNav(input as NavInput);
      expect(nav).not.toBeNull();
      const range = KITCHEN_ANCHORS['stove_top']?.pos as Vec3Tuple;
      const door = KITCHEN_ANCHORS['back_door_gap']?.pos as Vec3Tuple;
      const from: Vec3Tuple = [range[0], 0, -1.0];
      const to: Vec3Tuple = [door[0], 0, 1.6];
      const path = (nav as HumanNav).findPath(from, to);
      expect(path).not.toBeNull();
      const p = path as Vec3Tuple[];
      expect(p.length).toBeGreaterThanOrEqual(3);
      const inside = (q: Vec3Tuple, m = 0): boolean => q[0] > ISLAND.x0 - m && q[0] < ISLAND.x1 + m && q[2] > ISLAND.z0 - m && q[2] < ISLAND.z1 + m;
      for (let i = 0; i + 1 < p.length; i++) {
        const a = p[i] as Vec3Tuple;
        const b = p[i + 1] as Vec3Tuple;
        for (let k = 0; k <= 100; k++) expect(inside([a[0] + (b[0] - a[0]) * (k / 100), 0, a[2] + (b[2] - a[2]) * (k / 100)])).toBe(false);
      }
      const straight = Math.hypot(to[0] - from[0], to[2] - from[2]);
      const len = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - (p[i] as Vec3Tuple)[0], q[2] - (p[i] as Vec3Tuple)[2]), 0);
      expect(len).toBeGreaterThan(straight + 0.1);
      // The cook's loop points are on the mesh.
      for (const n of ['cook_spawn', 'cook_a', 'cook_b', 'cook_c', 'cook_d']) {
        const c = (nav as HumanNav).closestPoint(KITCHEN_ANCHORS[n]?.pos as Vec3Tuple, { x: 0.05, y: 2, z: 0.05 });
        expect(c, n).not.toBeNull();
      }
    } finally {
      nav?.dispose();
      built.dispose();
    }
  });

  it('P4-026 past day rain (M24): the old cook walks his whole loop past the step board and the kitten basket', async () => {
    const built = await ramenKitchen.build(ctx, { time: 'day', weather: 'rain', era: 'past' });
    let nav: HumanNav | null = null;
    try {
      expect(built.debugCommand?.('kitchenInfo', null)).toMatchObject({ era: 'past', kitten_basket: true, rice_cooker: false });
      for (const a of ['kitten_basket', 'kitten_entry', 'kit_start', 'kit_cook_look', 'back_door_gap']) expect(built.anchors[a], a).toBeDefined();
      const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
      nav = buildHumanNav(input as NavInput);
      const loop = ['cook_spawn', 'cook_a', 'cook_b', 'cook_c', 'cook_d', 'cook_a'];
      for (let i = 0; i + 1 < loop.length; i++) {
        const a = KITCHEN_ANCHORS[loop[i] as string]?.pos as Vec3Tuple;
        const b = KITCHEN_ANCHORS[loop[i + 1] as string]?.pos as Vec3Tuple;
        const path = (nav as HumanNav).findPath(a, b);
        expect(path, `${loop[i]} to ${loop[i + 1]}`).not.toBeNull();
        const end = (path as Vec3Tuple[])[(path as Vec3Tuple[]).length - 1] as Vec3Tuple;
        expect(Math.hypot(end[0] - b[0], end[2] - b[2]), `${loop[i + 1]} reached`).toBeLessThan(0.1);
      }
    } finally {
      nav?.dispose();
      built.dispose();
    }
  });
});
