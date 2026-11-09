import { beforeAll, describe, expect, it } from 'vitest';
import { measureCpu, type CpuCost } from '../../../testing/cpuBudget';
import { BUDGETS, judgeRegionBuilds } from '../../../testing/budgets';
import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { findPole } from '../../../systems/climb';
import { hideSpotAt } from '../../../systems/hide';
import { SURFACE_INFO } from '../../../systems/noise';
import { findSqueeze } from '../../../systems/squeeze';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { isKnownWord } from '../../signage/words';
import { missingAnchors } from '../../regionManager';
import type { RegionVariant } from '../../region';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { shotengai } from './index';
import { streetBackdropPixels, vendingPixels } from './pixels';
import {
  AWNING_RAMEN,
  AWNING_TOBACCO,
  AWNING_TOP,
  BIKES,
  FLOOR_SURFACES,
  halfOf,
  AWNING_PACHINKO,
  CABINET,
  KOBAN,
  LADDER,
  LANTERN_LINE,
  LANTERN_LINE_EAST,
  NOBORI,
  PACHINKO,
  RECYCLE_BIN,
  ROUTES,
  TRAY,
  TRAY_PATH_Z,
  WALKWAY,
  SG,
  SHOTENGAI_ANCHORS,
  SHOTENGAI_BALANCE,
  SHOTENGAI_HIDE_SPOTS,
  SHOTENGAI_POLES,
  SHOTENGAI_SIGNS,
  VENDING,
  VENDING_FRONT,
  VENDING_GAPS,
} from './layout';
import { SHOTENGAI_PREFABS } from './props';

beforeAll(async () => {
  await initRapier();
  await initNav();
});

const ctx = { quality: QUALITY_PRESETS.medium };
const RAIN: RegionVariant = { time: 'night', weather: 'rain', era: 'present' };

describe('shotengai layout (pure data)', () => {
  it('defines every anchor regions.json lists, inside the arcade (or on its roof walkway or in the alley)', () => {
    const def = REGION_DEFS['shotengai'];
    expect(def).toBeDefined();
    for (const name of def?.anchors ?? []) {
      const a = SHOTENGAI_ANCHORS[name];
      expect(a, `anchor ${name}`).toBeDefined();
      if (!a) continue;
      expect(a.pos[0], name).toBeGreaterThanOrEqual(SG.x0);
      expect(a.pos[0], name).toBeLessThanOrEqual(SG.x1);
      // P3-023: pachinko_entrance stands in the parlour's vestibule behind the automatic doors.
      expect(Math.abs(a.pos[2]), name).toBeLessThan(name === 'alley_mouth' ? 6 : name === 'pachinko_entrance' ? SG.front + PACHINKO.vestibule : SG.front);
    }
    for (const l of def?.links ?? []) expect(def?.anchors).toContain(l.via);
  });

  it('every sign line is a word from the signage word list, ids are unique', () => {
    expect(SHOTENGAI_SIGNS.length).toBeGreaterThanOrEqual(10);
    for (const s of SHOTENGAI_SIGNS) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
    expect(new Set(SHOTENGAI_SIGNS.map((s) => s.id)).size).toBe(SHOTENGAI_SIGNS.length);
  });

  it('noise: wet tile is at least twice as loud as the cardboard and cloth mats', () => {
    expect(SURFACE_INFO.tile.loud / SURFACE_INFO.cardboard.loud).toBeGreaterThanOrEqual(2);
    expect(SURFACE_INFO.tile.loud / SURFACE_INFO.cloth.loud).toBeGreaterThanOrEqual(2);
    expect(FLOOR_SURFACES.some((p) => p.surface === 'cardboard')).toBe(true);
    expect(FLOOR_SURFACES.some((p) => p.surface === 'cloth')).toBe(true);
  });

  it('the vending gaps are 9 cm squeezes into the pockets, which are hide spots', () => {
    expect(VENDING_GAPS).toHaveLength(VENDING.xs.length);
    for (const g of VENDING_GAPS) {
      expect(g.height).toBe(0.09);
      expect(g.a[2]).toBeLessThan(VENDING_FRONT);
      expect(g.b[2]).toBeGreaterThan(VENDING_FRONT);
      expect(findSqueeze([g], g.a, [0, 1], { carryingBulky: false, scale: 1 }).entry?.gap.id).toBe(g.id);
    }
    for (const h of SHOTENGAI_HIDE_SPOTS) expect(hideSpotAt(SHOTENGAI_HIDE_SPOTS, h.pos)?.id).toBe(h.id);
  });

  it('routes follow the reach rule: the bin is reached by a ledge grab, the awnings by the pole or the line, no gap over 2.1 m', () => {
    expect(RECYCLE_BIN.h).toBeLessThanOrEqual(0.86);
    expect(AWNING_TOP).toBeGreaterThan(0.86);
    // The pole runs from the floor to the awning top and its exit lands on the awning.
    const pole = SHOTENGAI_POLES[0];
    expect(pole?.top[1]).toBeCloseTo(AWNING_TOP, 6);
    const ex = pole?.exit as Vec3Tuple;
    expect(ex[0]).toBeGreaterThan(AWNING_RAMEN.x0);
    expect(ex[0]).toBeLessThan(AWNING_RAMEN.x1);
    // The rat takes the pole from its anchor pushing toward it.
    const a = SHOTENGAI_ANCHORS['a_drainpipe']?.pos as Vec3Tuple;
    expect(findPole(SHOTENGAI_POLES, [a[0], 0, (pole?.foot[2] ?? 0) + (pole?.radius ?? 0) + 0.04], [0, -1])?.pole.id).toBe('ramen_drainpipe');
    // The lantern line starts on the ramen awning and ends on the tobacconist's; the rail starts at the bin's edge.
    expect(LANTERN_LINE.from[0]).toBeLessThan(AWNING_RAMEN.x1);
    expect(LANTERN_LINE.to[2]).toBeGreaterThan(AWNING_TOBACCO.z0);
    expect(BIKES.rail.x0 - RECYCLE_BIN.x1).toBeLessThan(0.1);
    expect(RECYCLE_BIN.h - BIKES.rail.top).toBeLessThan(0.25);
    const line = SHOTENGAI_BALANCE.find((l) => l.id === 'lantern_line');
    expect(line?.surface).toBe('cloth');
    expect(SHOTENGAI_BALANCE.find((l) => l.id === 'bike_rail')?.surface).toBe('metal');
    expect(ROUTES.A.moves.length).toBeGreaterThanOrEqual(2);
    expect(ROUTES.B.moves.length).toBeGreaterThanOrEqual(2);
  });

  it('P3-023 east routes follow the reach rule: the tray by a ledge grab, rolls under 2.5 m, poles to their tops, lines on their tops', () => {
    // C: the tray 0.62 m over the tobacconist's awning (like the bin), its west end over the awning; the cabinet under its east
    // end; both drops are rolls (under 2.5 m).
    expect(TRAY.top - AWNING_TOP).toBeLessThanOrEqual(0.62 + 1e-9);
    expect(TRAY.x0).toBeGreaterThan(AWNING_TOBACCO.x0);
    expect(TRAY.x0).toBeLessThan(AWNING_TOBACCO.x1 - 0.4);
    expect(TRAY.x1).toBeGreaterThan(CABINET.x0);
    expect(TRAY.x1).toBeLessThan(CABINET.x1 - 0.3);
    expect(TRAY.top - CABINET.h).toBeLessThan(2.5);
    expect(CABINET.h).toBeLessThan(2.5);
    expect(TRAY_PATH_Z).toBeGreaterThan(TRAY.z0);
    // D: the nobori pole to the canopy's top, its exit on the canopy; the line from the canopy to the koban roof (its ends
    // within 2 cm over each top); the koban roof is a roll onto the mat.
    const nobori = SHOTENGAI_POLES.find((p) => p.id === 'nobori_pole');
    expect(nobori?.top[1]).toBeCloseTo(AWNING_TOP, 6);
    const ex = nobori?.exit as Vec3Tuple;
    expect(ex[0]).toBeGreaterThan(AWNING_PACHINKO.x0);
    expect(ex[2]).toBeGreaterThan(AWNING_PACHINKO.z0);
    expect(ex[2]).toBeLessThan(AWNING_PACHINKO.z1);
    expect(NOBORI.x).toBeLessThan(AWNING_PACHINKO.x0);
    const d = SHOTENGAI_ANCHORS['d_nobori']?.pos as Vec3Tuple;
    expect(findPole(SHOTENGAI_POLES, [d[0], 0, NOBORI.z + NOBORI.r + 0.04], [0, -1])?.pole.id).toBe('nobori_pole');
    const L = LANTERN_LINE_EAST;
    expect(L.from[1] - AWNING_TOP).toBeLessThan(0.02);
    expect(L.from[0]).toBeLessThan(AWNING_PACHINKO.x1);
    expect(L.from[2]).toBeLessThan(AWNING_PACHINKO.z1);
    expect(L.to[1] - KOBAN.roof).toBeLessThan(0.02);
    expect(L.to[0]).toBeGreaterThan(KOBAN.x0);
    expect(L.to[2]).toBeGreaterThan(KOBAN.z0);
    expect(KOBAN.roof).toBeLessThanOrEqual(2.5);
    expect(SHOTENGAI_BALANCE.find((l) => l.id === 'lantern_line_east')?.surface).toBe('cloth');
    // E: the ladder rail to the walkway's top, its exit on the landing beside it; a worker has head room under the ties.
    const ladder = SHOTENGAI_POLES.find((p) => p.id === 'walkway_ladder');
    expect(ladder?.top[1]).toBeCloseTo(WALKWAY.top, 6);
    const le = ladder?.exit as Vec3Tuple;
    expect(le[0]).toBeGreaterThan(WALKWAY.landing.x0);
    expect(LADDER.x1 + LADDER.r + 0.06).toBeLessThan(WALKWAY.landing.x0 + 0.01);
    const e = SHOTENGAI_ANCHORS['e_ladder']?.pos as Vec3Tuple;
    expect(findPole(SHOTENGAI_POLES, [LADDER.x1 + LADDER.r + 0.04, 0, e[2]], [-1, 0])?.pole.id).toBe('walkway_ladder');
    expect(SG.eave - 0.35 - 0.025 - WALKWAY.top).toBeGreaterThan(1.85);
    // The pachinko_entrance link stands behind the doors, in the vestibule.
    const pe = SHOTENGAI_ANCHORS['pachinko_entrance']?.pos as Vec3Tuple;
    expect(pe[2]).toBeLessThan(-PACHINKO.glassZ - 0.2);
    expect(pe[2]).toBeGreaterThan(-(SG.front + PACHINKO.vestibule));
    for (const r of [ROUTES.C, ROUTES.D, ROUTES.E]) expect(r.moves.length).toBeGreaterThanOrEqual(2);
    // One east route is quiet (all cloth), one has a steel segment high up (the P2-019 note).
    expect(ROUTES.D.surfaces.every((x) => x === 'cloth')).toBe(true);
    expect(ROUTES.C.surfaces).toContain('metal');
  });

  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of SHOTENGAI_PREFABS) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });

  it('the pixel pictures are deterministic', () => {
    expect(vendingPixels(7)).toEqual(vendingPixels(7));
    expect(vendingPixels(7).length).toBe(64 * 96 * 4);
    expect(streetBackdropPixels(19, false)).not.toEqual(streetBackdropPixels(19, true));
  });
});

describe('shotengai build', () => {
  it('builds in every variant with every anchor; under the light budget', async () => {
    const def = REGION_DEFS['shotengai'];
    if (!def) throw new Error('no def');
    const costs: CpuCost[] = [];
    const variants = [RAIN, { time: 'night', weather: 'heavy_rain', era: 'present' }, { time: 'night', weather: 'clear', era: 'present' }, { time: 'day', weather: 'clear', era: 'present' }] as RegionVariant[];
    for (const v of variants) {
      const cost = await measureCpu(() => shotengai.build(ctx, v));
      costs.push(cost);
      const built = cost.value;
      try {
        expect(missingAnchors(def, built)).toEqual([]);
        // P6-038: the clear morning takes the sky's light through the washed glass; every other variant is the covered arcade.
        expect(built.indoor).toBe(!(v.time === 'day' && v.weather === 'clear'));
        // P2B-018: the ambience (roof rain and pane drips in rain) is region data now: src/audio/ambienceData.test.ts.
        expect(built.ambience ?? []).toEqual([]);
        expect(built.practicals.filter((p) => p.light).length).toBeLessThanOrEqual(12);
      } finally {
        built.dispose();
      }
    }
    // P2B-108: the build speed in CPU time against a calibration loop (a busy machine does not move it, a 3x slower build fails).
    // P4-048: a median over budget is measured again carefully (thread clock, interleaved calibrations) before it fails.
    const r = await judgeRegionBuilds(shotengai, variants, costs, BUDGETS.regionBuild.shotengai);
    expect(r.ok, r.detail).toBe(true);
  });

  it('every drawn mesh belongs to one half: the west group holds only x < 20, the east only x >= 20', async () => {
    const built = await shotengai.build(ctx, RAIN);
    try {
      const west = built.root.getObjectByName('shotengai_west') as THREE.Group;
      const east = built.root.getObjectByName('shotengai_east') as THREE.Group;
      expect(west).toBeDefined();
      expect(east).toBeDefined();
      built.root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const centre = new THREE.Vector3();
      for (const [g, id] of [[west, 'west'], [east, 'east']] as const) {
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
          box.setFromObject(m);
          if (box.isEmpty()) return;
          box.getCenter(centre);
          expect(halfOf(centre.x), `${m.name || 'mesh'} at x ${centre.x.toFixed(2)} in ${id}`).toBe(id);
        });
      }
    } finally {
      built.dispose();
    }
  });

  it('surfaces are tagged for noise: tile floor, metal rail and bin, cloth awnings and line, cardboard mats', async () => {
    const built = await shotengai.build(ctx, RAIN);
    try {
      const tagged = (tag: string): string | undefined => {
        const c = built.colliders.find((k) => k.tag === tag);
        return c && 'surface' in c ? c.surface : undefined;
      };
      expect(tagged('floor_west')).toBe('tile');
      expect(tagged('floor_east')).toBe('tile');
      expect(tagged('bike_rail')).toBe('metal');
      expect(tagged('lantern_line')).toBe('cloth');
      expect(tagged('lantern_line_east')).toBe('cloth');
      expect(tagged('cable_tray_west')).toBe('metal');
      expect(tagged('cable_tray_east')).toBe('metal');
      expect(tagged('walkway_grating')).toBe('metal');
      expect(tagged('koban_tarp')).toBe('cloth');
      expect(tagged('pachinko_vestibule_floor')).toBe('cloth');
      expect(tagged('pachinko_doors')).toBe('metal');
      for (const p of FLOOR_SURFACES) expect(tagged(p.id), p.id).toBe(p.surface);
    } finally {
      built.dispose();
    }
  });

  it('physics: the awnings at 2.2 m, the bin at 0.62 m, the floor under the vending pocket and the pawn gap is open', async () => {
    const built = await shotengai.build(ctx, RAIN);
    const physics = new PhysicsWorld();
    try {
      physics.addStatics(built.colliders);
      physics.step();
      const h = (x: number, z: number, from = 3): number | null => physics.groundHeight(x, z, from);
      expect(h(6.0, -3.5)).toBeCloseTo(AWNING_TOP, 2);
      expect(h(10.0, 3.5)).toBeCloseTo(AWNING_TOP, 2);
      expect(h((RECYCLE_BIN.x0 + RECYCLE_BIN.x1) / 2, 3.6, 1.5)).toBeCloseTo(RECYCLE_BIN.h, 2);
      // Under the vending machines: the floor with 12 cm of room above it.
      expect(h(VENDING.xs[1] as number, VENDING_FRONT + 0.25, 0.12)).toBeCloseTo(0, 2);
      // The tile in the middle of the arcade, both halves.
      expect(h(10, 1.2, 1)).toBeCloseTo(0, 3);
      expect(h(30, -1.5, 1)).toBeCloseTo(0, 3);
      // The pawn shop's shutter gap: open floor 3 cm behind the shutter's face, under 11 cm.
      expect(h(13.8, -SG.front - 0.03, 0.1)).toBeCloseTo(0, 2);
      // P3-023 east tops: the pachinko canopy, the koban roof's tarp, the cable tray's path (both halves), the cabinet, the
      // walkway and its landing, the vestibule's carpet.
      expect(h(25.2, -3.4)).toBeCloseTo(AWNING_TOP, 2);
      expect(h(34.0, 3.2)).toBeCloseTo(KOBAN.roof, 2);
      expect(h(15.0, TRAY_PATH_Z, 3.2)).toBeCloseTo(TRAY.top, 2);
      expect(h(30.0, TRAY_PATH_Z, 3.2)).toBeCloseTo(TRAY.top, 2);
      expect(h((CABINET.x0 + CABINET.x1) / 2, (CABINET.z0 + CABINET.z1) / 2, 2)).toBeCloseTo(CABINET.h, 2);
      expect(h(30.0, -2.6, 6)).toBeCloseTo(WALKWAY.top, 2);
      expect(h(29.25, -3.4, 6)).toBeCloseTo(WALKWAY.top, 2);
      expect(h(26.0, -4.3, 1)).toBeCloseTo(0.008, 3);
    } finally {
      physics.dispose();
      built.dispose();
    }
  });

  it('human navmesh: a path along the whole arcade, round the bikes and the vending row', async () => {
    const built = await shotengai.build(ctx, RAIN);
    let nav: HumanNav | null = null;
    try {
      const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
      expect(input).not.toBeNull();
      nav = buildHumanNav(input as NavInput);
      expect(nav).not.toBeNull();
      const path = (nav as HumanNav).findPath([1.2, 0, 0], [38.8, 0, 0]);
      expect(path).not.toBeNull();
      const p = path as Vec3Tuple[];
      const end = p[p.length - 1] as Vec3Tuple;
      expect(Math.hypot(end[0] - 38.8, end[2])).toBeLessThan(0.3);
      for (const n of ['ramen_noren', 'pachinko_entrance', 'koban_corner', 'west_exit', 'east_exit']) {
        const a = SHOTENGAI_ANCHORS[n]?.pos as Vec3Tuple;
        const c = (nav as HumanNav).closestPoint([a[0], 0, a[2] * 0.9], { x: 0.4, y: 2, z: 0.4 });
        expect(c, n).not.toBeNull();
      }
    } finally {
      nav?.dispose();
      built.dispose();
    }
  });
});
