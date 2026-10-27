import { beforeAll, describe, expect, it } from 'vitest';
import { measureCpu, type CpuCost } from '../../../testing/cpuBudget';
import { BUDGETS, judgeRegionBuilds } from '../../../testing/budgets';
import type { Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { findBalance } from '../../../actors/player/balance';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { findClimbable } from '../../../systems/climb';
import { hideSpotAt } from '../../../systems/hide';
import { SURFACE_INFO } from '../../../systems/noise';
import { sampleWater, sweptAt } from '../../../systems/water';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { isKnownWord } from '../../signage/words';
import { missingAnchors } from '../../regionManager';
import type { RegionVariant } from '../../region';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { backAlley } from './index';
import {
  AC1,
  AC2,
  AC4,
  BA,
  BACK_ALLEY_ANCHORS,
  BACK_ALLEY_BALANCE,
  BACK_ALLEY_CLIMBABLES,
  BACK_ALLEY_HIDE_SPOTS,
  BACK_ALLEY_PAST_SIGNS,
  BACK_ALLEY_SIGNS,
  CRATE_TOP,
  CRATES,
  FLOOD_ZONE,
  GAS_PIPE,
  KITCHEN_DOOR,
  laundryAt,
  LAUNDRY,
  laundryPoints,
  METER_BOX,
  ROUTES,
  VENT_SILL,
  WEST_LANDING,
} from './layout';
import { BACK_ALLEY_PREFABS } from './props';

beforeAll(async () => {
  await initRapier();
  await initNav();
});

const ctx = { quality: QUALITY_PRESETS.medium };
const HEAVY: RegionVariant = { time: 'night', weather: 'heavy_rain', era: 'present' };

describe('back alley layout (pure data)', () => {
  it('defines every anchor regions.json lists, inside the alley (or on the street past its end)', () => {
    const def = REGION_DEFS['back_alley'];
    expect(def).toBeDefined();
    for (const name of def?.anchors ?? []) {
      const a = BACK_ALLEY_ANCHORS[name];
      expect(a, `anchor ${name}`).toBeDefined();
      if (!a) continue;
      expect(a.pos[0], name).toBeGreaterThanOrEqual(BA.x0);
      expect(a.pos[0], name).toBeLessThanOrEqual(BA.x1);
      expect(Math.abs(a.pos[2]), name).toBeLessThan(BA.zS);
    }
    for (const l of def?.links ?? []) expect(def?.anchors).toContain(l.via);
  });

  it('every sign line is a word from the signage word list, ids are unique', () => {
    for (const s of [...BACK_ALLEY_SIGNS, ...BACK_ALLEY_PAST_SIGNS]) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
    expect(new Set(BACK_ALLEY_SIGNS.map((s) => s.id)).size).toBe(BACK_ALLEY_SIGNS.length);
  });

  it('the laundry line is a 3 cm rope at about 1.4 m, lying on AC2 and AC4, every piece within 45 degrees of level', () => {
    expect(LAUNDRY.radius * 2).toBeCloseTo(0.03, 6);
    const pts = laundryPoints();
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as Vec3Tuple;
      const b = pts[i] as Vec3Tuple;
      expect(Math.abs(b[1] - a[1])).toBeLessThanOrEqual(Math.hypot(b[0] - a[0], b[2] - a[2]) + 1e-9);
    }
    for (const p of pts) {
      expect(p[1]).toBeGreaterThan(1.3);
      expect(p[1]).toBeLessThan(1.45);
    }
    // Its ends lie over the AC tops, its top within the 2 cm a walk steps onto a line (MOVE.balance.snapDown).
    const a = laundryAt(0);
    const b = laundryAt(1);
    expect(a[0]).toBeGreaterThan(AC2.x0);
    expect(a[0]).toBeLessThan(AC2.x1);
    expect(b[0]).toBeGreaterThan(AC4.x0);
    expect(b[0]).toBeLessThan(AC4.x1);
    expect(a[1] + LAUNDRY.radius - AC2.y1).toBeLessThanOrEqual(0.02);
    expect(b[1] + LAUNDRY.radius - AC4.y1).toBeLessThanOrEqual(0.02);
    // The rat on AC2 at the line's start walking along it steps on.
    const line = BACK_ALLEY_BALANCE.find((l) => l.id === 'laundry_line');
    if (!line) throw new Error('no line');
    const s = BACK_ALLEY_ANCHORS['a_line_start'] as { pos: Vec3Tuple; yaw: number };
    expect(findBalance([line], s.pos, { kind: 'walk', dir: [Math.sin(s.yaw), Math.cos(s.yaw)] })?.line.id).toBe('laundry_line');
    expect(line.surface).toBe('cloth');
  });

  it('routes follow the reach rule: climbs up the AC sides, the gas pipe at the landing height, no jump over 0.86 m or 2.1 m', () => {
    // Route A: the landing to AC1's top and AC1's top to AC2's are climbs (over the 0.5 m a plain jump clears).
    const climb = (id: string) => BACK_ALLEY_CLIMBABLES.find((c) => c.id === id);
    expect(climb('ac1_side')?.base[1]).toBeCloseTo(WEST_LANDING.top, 6);
    expect(climb('ac1_side')?.height).toBeCloseTo(AC1.y1 - WEST_LANDING.top, 6);
    expect(climb('ac2_side')?.base[1]).toBeCloseTo(AC1.y1, 6);
    expect((climb('ac2_side')?.base[1] ?? 0) + (climb('ac2_side')?.height ?? 0)).toBeCloseTo(AC2.y1, 6);
    // The rat facing a climb face takes it.
    const a1 = BACK_ALLEY_ANCHORS['a_ac1']?.pos as Vec3Tuple;
    expect(findClimbable(BACK_ALLEY_CLIMBABLES, [a1[0] + 0.02, a1[1], a1[2]], [1, 0])?.id).toBe('ac1_side');
    // Route B: the pipe's top is at the landing (walk onto it), the meter box a hop over it, AC4's side from the box.
    expect(GAS_PIPE.y + GAS_PIPE.r - WEST_LANDING.top).toBeLessThanOrEqual(0.02);
    expect(GAS_PIPE.y + GAS_PIPE.r - WEST_LANDING.top).toBeGreaterThanOrEqual(-0.02);
    expect(METER_BOX.top - (GAS_PIPE.y + GAS_PIPE.r)).toBeLessThan(0.2);
    expect(climb('ac4_side')?.base[1]).toBeCloseTo(METER_BOX.top, 6);
    // The drop off AC4 onto the crates (under a hurt fall), the crates beside AC4, the ledge a step down from the crates.
    expect(AC4.y1 - CRATE_TOP).toBeLessThan(1.0);
    expect(CRATES.x0 - AC4.x1).toBeLessThan(0.05);
    expect(CRATE_TOP - VENT_SILL.top).toBeGreaterThan(0);
    expect(CRATE_TOP - VENT_SILL.top).toBeLessThan(0.12);
    expect(VENT_SILL.x0 - CRATES.x1).toBeLessThan(0.05);
    // The way back up: the towel over AC4's east side from the crates.
    expect(climb('towel_ac4')?.base[1]).toBeCloseTo(CRATE_TOP, 6);
    expect(climb('towel_ac4')?.kind).toBe('cloth');
    expect(ROUTES.A.moves.length).toBeGreaterThanOrEqual(2);
    expect(ROUTES.B.moves.length).toBeGreaterThanOrEqual(2);
    // A is the quiet one: rope against B's steel pipe.
    expect(SURFACE_INFO.cloth.loud).toBeLessThan(SURFACE_INFO.metal.loud / 2);
    expect(BACK_ALLEY_BALANCE.find((l) => l.id === 'gas_pipe')?.surface).toBe('metal');
  });

  it('the flood zone covers the floor, not the dry places over it, and sweeps the rat off the curb to the stairs', () => {
    expect(sampleWater([FLOOD_ZONE], [10, 0, 0])?.zone.id).toBe('alley_flood');
    expect(sampleWater([FLOOD_ZONE], [0.6, WEST_LANDING.top, 0])).toBeNull();
    expect(sampleWater([FLOOD_ZONE], [6.5, CRATE_TOP, 1.3])).toBeNull();
    expect(sampleWater([FLOOD_ZONE], [GAS_PIPE.x0 + 1, GAS_PIPE.y + GAS_PIPE.r, GAS_PIPE.z])).toBeNull();
    expect(sweptAt([FLOOD_ZONE], [BA.curbX - 0.1, 0, 0])?.sweep?.anchor).toBe('w_reset');
    expect(BACK_ALLEY_ANCHORS['w_reset']).toBeDefined();
    const w = BACK_ALLEY_ANCHORS['w_reset']?.pos as Vec3Tuple;
    expect(sampleWater([FLOOD_ZONE], w)).toBeNull();
    for (const h of BACK_ALLEY_HIDE_SPOTS) expect(hideSpotAt(BACK_ALLEY_HIDE_SPOTS, h.pos)?.id).toBe(h.id);
  });

  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of BACK_ALLEY_PREFABS) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });
});

describe('back alley build', () => {
  it('builds in every variant with every anchor; the floor floods only in heavy rain and storm; under the light budget', async () => {
    const def = REGION_DEFS['back_alley'];
    if (!def) throw new Error('no def');
    const variants: RegionVariant[] = [
      HEAVY,
      { time: 'night', weather: 'storm', era: 'present' },
      { time: 'night', weather: 'rain', era: 'present' },
      { time: 'night', weather: 'fog', era: 'present' },
      { time: 'night', weather: 'clear', era: 'past' },
      { time: 'night', weather: 'storm', era: 'past' },
      { time: 'day', weather: 'rain', era: 'past' },
      { time: 'day', weather: 'clear', era: 'present' },
    ];
    const costs: CpuCost[] = [];
    for (const v of variants) {
      const cost = await measureCpu(() => backAlley.build(ctx, v));
      costs.push(cost);
      const built = cost.value;
      try {
        expect(missingAnchors(def, built)).toEqual([]);
        const flooded = v.weather === 'heavy_rain' || v.weather === 'storm';
        expect((built.water ?? []).length, v.weather).toBe(flooded ? 1 : 0);
        const floor = built.colliders.find((c) => c.tag === 'floor');
        expect(floor && 'surface' in floor ? floor.surface : null).toBe(flooded ? 'water' : 'concrete');
        expect(built.root.getObjectByName('alley_flood_water') !== undefined).toBe(flooded);
        expect(built.practicals.filter((p) => p.light).length).toBeLessThanOrEqual(10);
        expect(built.links).toEqual([{ to: 'den', via: 'drain_entrance' }]);
      } finally {
        built.dispose();
      }
    }
    // P2B-108: the build speed in CPU time against a calibration loop (a busy machine does not move it, a 3x slower build fails).
    // P4-048: a median over budget is measured again carefully (thread clock, interleaved calibrations) before it fails.
    const r = await judgeRegionBuilds(backAlley, variants, costs, BUDGETS.regionBuild.back_alley);
    expect(r.ok, r.detail).toBe(true);
  });

  it('physics: the landing, AC tops, crates, vent ledge and stairs landing are where the routes need them', async () => {
    const built = await backAlley.build(ctx, HEAVY);
    const physics = new PhysicsWorld();
    try {
      physics.addStatics(built.colliders);
      physics.step();
      const h = (x: number, z: number, from = 3): number | null => physics.groundHeight(x, z, from);
      expect(h(0.6, 0)).toBeCloseTo(WEST_LANDING.top, 2);
      expect(h(1.5, -1.33, 0.9)).toBeCloseTo(AC1.y1, 2);
      expect(h(2.2, -1.33, 1.6)).toBeCloseTo(AC2.y1, 2);
      expect(h(6.0, 1.33, 1.6)).toBeCloseTo(AC4.y1, 2);
      expect(h(6.5, 1.3, 1.0)).toBeCloseTo(CRATE_TOP, 2);
      expect(h(7.45, 1.37, 0.9)).toBeCloseTo(VENT_SILL.top, 2);
      expect(h(5.25, 1.35, 0.6)).toBeCloseTo(METER_BOX.top, 2);
      expect(h(12.2, 1.1, 2.0)).toBeCloseTo(1.44, 2);
      expect(h(10, 0, 0.5)).toBeCloseTo(0, 3);
      expect(h(BA.curbX + 0.5, 0, 0.5)).toBeCloseTo(BA.street, 3);
      // The laundry line's middle has a collider under the rope's top.
      const mid = laundryAt(0.5);
      expect(h(mid[0], mid[2], mid[1] + 0.1)).toBeCloseTo(mid[1] + LAUNDRY.radius, 2);
    } finally {
      physics.dispose();
      built.dispose();
    }
  });

  it('P4-026 past era: no junction box, no Denki vent or course, the kitten basket on the stoop, older signs and bin, the van spot', async () => {
    type EraInfo = { era: string; junctionBox: boolean; denkiVent: boolean; ventCover: boolean; kittenBasket: boolean; bins: string[]; hooks: number; zipLines: number; signs: string[]; anchors: string[] };
    for (const v of [{ time: 'day', weather: 'rain', era: 'past' }, { time: 'night', weather: 'storm', era: 'past' }] as RegionVariant[]) {
      const past = await backAlley.build(ctx, v);
      try {
        const e = past.debugCommand?.('eraInfo', {}) as EraInfo;
        expect(e.era).toBe('past');
        expect(e.junctionBox).toBe(false);
        expect(e.denkiVent).toBe(false);
        expect(e.ventCover).toBe(true);
        expect(e.kittenBasket).toBe(true);
        expect(e.bins).toEqual(['ba_bin_galv']);
        expect([e.hooks, e.zipLines]).toEqual([0, 0]);
        expect(e.signs).not.toContain('junction_danger');
        expect(e.signs).toContain('sake_enamel');
        expect(e.anchors).toEqual(['kitten_basket', 'dogcatcher_van', 'm24_cook_door', 'm24_cook_look', 'm24_stairs', 'm28_cut_catcher_van', 'm28_cut_catcher_basket', 'm28_cut_away']);
        expect(past.hooks ?? []).toEqual([]);
        expect(past.zipLines ?? []).toEqual([]);
        expect(past.colliders.some((c) => c.tag === 'ac_bridge')).toBe(false);
        // The basket's blanket anchor is on the stoop, east of the door, clear of the door's swing line.
        const b = past.anchors['kitten_basket'] as { pos: { x: number; y: number; z: number } };
        expect(b.pos.y).toBeCloseTo(KITCHEN_DOOR.stoop.top + 0.1, 3);
        expect(b.pos.x).toBeGreaterThan(KITCHEN_DOOR.x1 - 0.1);
        expect(b.pos.x).toBeLessThan(KITCHEN_DOOR.stoop.x1);
        const van = past.anchors['dogcatcher_van'] as { pos: { x: number; y: number } };
        expect(van.pos.x).toBeGreaterThan(BA.curbX);
        expect(van.pos.y).toBeCloseTo(BA.street, 3);
      } finally {
        past.dispose();
      }
    }
    const now = await backAlley.build(ctx, { time: 'night', weather: 'rain', era: 'present' });
    try {
      const e = now.debugCommand?.('eraInfo', {}) as EraInfo;
      expect([e.junctionBox, e.denkiVent, e.kittenBasket, e.ventCover]).toEqual([true, true, false, false]);
      expect(e.hooks).toBe(2);
      expect(e.anchors).toEqual([]);
    } finally {
      now.dispose();
    }
  });

  it('human navmesh: a path along the alley floor from the arcade end to the curb', async () => {
    const built = await backAlley.build(ctx, HEAVY);
    let nav: HumanNav | null = null;
    try {
      const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
      expect(input).not.toBeNull();
      nav = buildHumanNav(input as NavInput);
      expect(nav).not.toBeNull();
      const path = (nav as HumanNav).findPath([2.0, 0, 0], [23.0, 0, 0]);
      expect(path).not.toBeNull();
      const p = path as Vec3Tuple[];
      const end = p[p.length - 1] as Vec3Tuple;
      expect(Math.hypot(end[0] - 23.0, end[2])).toBeLessThan(0.3);
    } finally {
      nav?.dispose();
      built.dispose();
    }
  });
});
