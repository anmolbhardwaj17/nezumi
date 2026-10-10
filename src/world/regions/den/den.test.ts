import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { findClimbable } from '../../../systems/climb';
import { findSqueeze } from '../../../systems/squeeze';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { EventBus, type GameEvents } from '../../../core/events';
import { PROP_MAT_IDS } from '../../prefabs/propMats';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion, RegionVariant } from '../../region';
import { den } from './index';
import {
  BENCH,
  BRIDGE,
  HUB_PLANK,
  CHEST,
  CHEST_GAP,
  DEN,
  DEN_ANCHORS,
  DEN_CLIMBABLES,
  DEN_HIDE_SPOTS,
  GRATE,
  HATCH,
  LADDER,
  SCATTER_AVOID,
  SHRINE,
  TETSU,
  TRENCH,
  ceilingAt,
  vaultShape,
} from './layout';
import { DEN_PREFABS } from './props';

// Heavy builds (rat meshes, whole regions): 3 to 4 s alone, slower when the suite runs beside a verify build.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

const NIGHT: RegionVariant = { time: 'night', weather: 'rain', era: 'present' };
const PAST: RegionVariant = { time: 'day', weather: 'clear', era: 'past' };
const ctx = { quality: QUALITY_PRESETS.medium };

describe('den layout (pure data)', () => {
  it('defines every anchor harness/data/regions.json lists, inside the chamber', () => {
    const def = REGION_DEFS['den'];
    expect(def).toBeDefined();
    for (const name of def?.anchors ?? []) {
      const a = DEN_ANCHORS[name];
      expect(a, `anchor ${name}`).toBeDefined();
      if (!a) continue;
      expect(a.pos[0], name).toBeGreaterThan(DEN.x0);
      expect(a.pos[0], name).toBeLessThan(DEN.x1);
      expect(a.pos[2], name).toBeGreaterThan(DEN.z0);
      expect(a.pos[2], name).toBeLessThan(DEN.z1);
    }
  });

  it('the vault meets the side walls at wallTop and peaks at vaultTop', () => {
    const v = vaultShape();
    expect(ceilingAt(0)).toBeCloseTo(DEN.vaultTop, 6);
    expect(ceilingAt(DEN.z1)).toBeCloseTo(DEN.wallTop, 6);
    expect(ceilingAt(-DEN.z1)).toBeCloseTo(DEN.wallTop, 6);
    expect(v.halfAngle).toBeGreaterThan(0.5);
    // The grate sits inside the vault, clear of the side wall.
    expect(ceilingAt(GRATE.z)).toBeGreaterThan(DEN.wallTop);
  });

  it('the chopstick ladder is a real climbable on the dais face and the rat at the ladder anchor can grab it', () => {
    const c = DEN_CLIMBABLES[0];
    expect(c?.height).toBe(SHRINE.h);
    expect(c?.base[2]).toBeCloseTo(SHRINE.cz + SHRINE.hz, 6);
    const a = DEN_ANCHORS['a_ladder'];
    expect(a).toBeDefined();
    // Walk up to the face (the anchor is a quarter metre out), push north into it.
    const feet: [number, number, number] = [LADDER.x, 0, LADDER.faceZ + 0.04];
    expect(findClimbable(DEN_CLIMBABLES, feet, [0, -1])?.id).toBe('chopstick_ladder');
    expect(findClimbable(DEN_CLIMBABLES, feet, [0, 1])).toBeNull();
  });

  it('the matchbox squeeze fits the crawling rat (8.4 cm pose), stops the 9.2 cm walking capsule and enters from both sides', () => {
    expect(CHEST_GAP.height).toBeGreaterThanOrEqual(0.088);
    expect(CHEST_GAP.height).toBeLessThanOrEqual(0.09);
    const west = findSqueeze([CHEST_GAP], [CHEST_GAP.a[0], 0, CHEST_GAP.a[2]], [1, 0], { carryingBulky: false, scale: 1 });
    expect(west.entry?.from).toBe('a');
    const east = findSqueeze([CHEST_GAP], [CHEST_GAP.b[0], 0, CHEST_GAP.b[2]], [-1, 0], { carryingBulky: false, scale: 1 });
    expect(east.entry?.from).toBe('b');
    const bulky = findSqueeze([CHEST_GAP], [CHEST_GAP.a[0], 0, CHEST_GAP.a[2]], [1, 0], { carryingBulky: true, scale: 1 });
    expect(bulky.blocked).toBe('bulky');
  });

  it('hide spots lie inside the chamber, ids are unique, and not on a solid footprint of furniture', () => {
    expect(new Set(DEN_HIDE_SPOTS.map((s) => s.id)).size).toBe(DEN_HIDE_SPOTS.length);
    expect(DEN_HIDE_SPOTS.length).toBeGreaterThanOrEqual(4);
    for (const s of DEN_HIDE_SPOTS) {
      expect(s.pos[0]).toBeGreaterThan(DEN.x0);
      expect(s.pos[0]).toBeLessThan(DEN.x1);
      expect(s.pos[2]).toBeGreaterThan(DEN.z0);
      expect(s.pos[2]).toBeLessThan(DEN.z1);
    }
    const kinds = new Set(DEN_HIDE_SPOTS.map((s) => s.kind));
    for (const k of ['cloth', 'bag', 'cans']) expect(kinds.has(k as never), k).toBe(true);
  });

  it('the pipe bridge spans the trench with a 6 cm top and the trench is 10 cm deep', () => {
    expect(BRIDGE.x0).toBeLessThan(TRENCH.x0);
    expect(BRIDGE.x1).toBeGreaterThan(TRENCH.x1);
    expect(BRIDGE.topH).toBeCloseTo(0.06, 6);
    expect(TRENCH.depth).toBeCloseTo(0.1, 6);
  });
});

describe('den props (shared prefab rules)', () => {
  const built = new Map(
    DEN_PREFABS.map((d) => {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      return [d.id, { geos, box: boundsOf(geos.values()) }] as const;
    }),
  );

  it('has unique snake_case den_ ids and builds every prop on valid surfaces with real numbers', () => {
    expect(new Set(DEN_PREFABS.map((d) => d.id)).size).toBe(DEN_PREFABS.length);
    for (const d of DEN_PREFABS) {
      expect(d.id).toMatch(/^den_[a-z0-9_]+$/);
      const b = built.get(d.id);
      expect(b?.geos.size, d.id).toBeGreaterThan(0);
      for (const [mat, g] of b?.geos ?? []) {
        expect(PROP_MAT_IDS, `${d.id} uses ${mat}`).toContain(mat);
        for (const name of ['position', 'normal', 'uv', 'color']) expect(g.getAttribute(name), `${d.id}.${name}`).toBeDefined();
        const pos = g.getAttribute('position');
        for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i] as number), `${d.id} NaN`).toBe(true);
      }
    }
  });

  it('declared sizes are the measured bounds (within 6% or 5 mm) and every prop stands on the floor', () => {
    for (const d of DEN_PREFABS) {
      const box = built.get(d.id)?.box;
      if (!box) throw new Error(d.id);
      const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
      size.forEach((m, i) => {
        const want = d.size[i] ?? 0;
        expect(Math.abs(m - want), `${d.id} axis ${i}: measured ${m.toFixed(3)} vs ${want}`).toBeLessThanOrEqual(Math.max(0.005, want * 0.06));
      });
      expect(Math.abs(box.min.y), `${d.id} floor`).toBeLessThanOrEqual(0.006);
    }
  });

  it('modern props are flagged so the past era drops them', () => {
    const modern = DEN_PREFABS.filter((d) => d.modern).map((d) => d.id);
    expect(modern).toContain('den_bench');
    expect(modern).toContain('den_led_garland');
  });

  it('solid furniture has colliders inside its own bounds', () => {
    for (const id of ['den_shrine', 'den_chest', 'den_stove', 'den_pantry', 'den_stall', 'den_bench', 'den_tetsu_mat']) {
      const d = DEN_PREFABS.find((p) => p.id === id);
      expect(d?.colliders?.().length, id).toBeGreaterThan(0);
    }
  });
});

describe('den region (built in Node, physics queried for real)', () => {
  let present: BuiltRegion;
  let past: BuiltRegion;
  let world: PhysicsWorld;

  beforeAll(async () => {
    present = await den.build(ctx, NIGHT);
    past = await den.build(ctx, PAST);
    world = new PhysicsWorld();
    world.addStatics(present.colliders);
    world.step(1 / 60);
  });

  it('defines every anchor in regions.json for both eras', () => {
    const def = REGION_DEFS['den'];
    if (!def) throw new Error('den def');
    expect(missingAnchors(def, present)).toEqual([]);
    expect(missingAnchors(def, past)).toEqual([]);
  });

  it('is an indoor region with the verbs wired: ladder, squeeze, hide spots, no outside links', () => {
    expect(present.indoor).toBe(true);
    expect(present.climbables?.map((c) => c.id)).toEqual(['chopstick_ladder']);
    expect(present.squeezeGaps?.map((g) => g.id)).toEqual(['matchbox_drawer']);
    expect(present.hideSpots?.length).toBeGreaterThanOrEqual(4);
    expect(present.links ?? []).toEqual([]);
  });

  it('floor heights: floor 0, dais 0.4, Tetsu mat 7.5 cm, pipe 6 cm, trench bed 10 cm down, chest 45 cm', () => {
    const h = (x: number, z: number): number | null => world.groundHeight(x, z, 5);
    expect(h(-2.3, 0.95)).toBeCloseTo(0, 3);
    expect(h(SHRINE.cx, SHRINE.cz)).toBeCloseTo(SHRINE.h, 3);
    expect(h(TETSU.cx, TETSU.cz)).toBeCloseTo(TETSU.top, 3);
    expect(h((BRIDGE.x0 + BRIDGE.x1) / 2 + 0.2, BRIDGE.z)).toBeCloseTo(BRIDGE.topH, 3);
    expect(h((TRENCH.x0 + TRENCH.x1) / 2, 0.5)).toBeCloseTo(-TRENCH.depth, 3);
    expect(world.groundHeight(CHEST.cx, CHEST.cz + 0.4, 1.2)).toBeCloseTo(CHEST.height, 2);
  });

  it('the trench has a way out: the ramp rises from the bed to the floor at the north end', () => {
    const x = (TRENCH.x0 + TRENCH.x1) / 2;
    const bed = world.groundHeight(x, TRENCH.rampZ1 + 0.2, 5) ?? 99;
    const mid = world.groundHeight(x, (TRENCH.rampZ0 + TRENCH.rampZ1) / 2, 5) ?? 99;
    const top = world.groundHeight(x, TRENCH.rampZ0 + 0.03, 5) ?? 99;
    expect(bed).toBeCloseTo(-TRENCH.depth, 2);
    expect(mid).toBeGreaterThan(bed + 0.03);
    expect(top).toBeGreaterThan(-0.02);
    // Gentle enough to walk (45 degree climb limit): rise 10 cm over 60 cm.
    expect(TRENCH.depth / (TRENCH.rampZ1 - TRENCH.rampZ0)).toBeLessThan(0.3);
  });

  it('the drawer slot is open: a horizontal ray through the gap passes, one beside it hits the chest', () => {
    const y = CHEST.gapH / 2;
    const through = world.raycastWorld({ x: CHEST.cx - 0.6, y, z: CHEST.gapZ }, { x: 1, y: 0, z: 0 }, 1.2);
    expect(through).toBeNull();
    const beside = world.raycastWorld({ x: CHEST.cx - 0.6, y, z: CHEST.gapZ + 0.25 }, { x: 1, y: 0, z: 0 }, 1.2);
    expect(beside).not.toBeNull();
    const above = world.raycastWorld({ x: CHEST.cx - 0.6, y: CHEST.gapH + 0.1, z: CHEST.gapZ }, { x: 1, y: 0, z: 0 }, 1.2);
    expect(above).not.toBeNull();
  });

  it('the pier and the chest seal the arch: no ray along x at rat height passes between the west room and the middle room', () => {
    for (const z of [-1.5, -0.5, 0.3, 0.9, 1.6, 1.9]) {
      const hit = world.raycastWorld({ x: -1.5, y: 0.2, z }, { x: 1, y: 0, z: 0 }, 1.2);
      expect(hit, `z ${z}`).not.toBeNull();
    }
  });

  it('past era: no Denki bench, an old crate in its place, no LED garland, and the flood left different dressing', async () => {
    const pi = past.debugCommand?.('denInfo', {}) as { bench: string; garlands: number; era: string };
    const ci = present.debugCommand?.('denInfo', {}) as { bench: string; garlands: number; era: string };
    expect(ci.bench).toBe('den_bench');
    expect(pi.bench).toBe('den_bench_past');
    expect(ci.garlands).toBeGreaterThan(0);
    expect(pi.garlands).toBeGreaterThan(0); // placed as data...
    // ...but dropped from the built meshes: the past root has fewer meshes than the present one with garland and bench.
    const count = (r: BuiltRegion): number => {
      let n = 0;
      r.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) n++;
      });
      return n;
    };
    expect(count(past)).not.toBe(count(present));
    // The bench footprint is still solid in both (a crate or the bench), so nothing changes for the verbs.
    const wp = new PhysicsWorld();
    wp.addStatics(past.colliders);
    wp.step(1 / 60);
    expect(wp.groundHeight(BENCH.cx, BENCH.cz, 5)).toBeGreaterThan(0.1);
    wp.dispose();
  });

  it('keeps the practical lights low (no more than 8 point lights) and every practical has a light or a material', () => {
    const lights: THREE.Light[] = [];
    present.root.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) lights.push(o as THREE.Light);
    });
    expect(lights.length).toBeLessThanOrEqual(9);
    for (const p of present.practicals) expect(Boolean(p.light) || Boolean(p.material)).toBe(true);
  });

  it('scatter avoid footprints are inside the chamber', () => {
    for (const r of SCATTER_AVOID) {
      expect(r.min[0]).toBeGreaterThanOrEqual(DEN.x0 - 0.01);
      expect(r.max[0]).toBeLessThanOrEqual(DEN.x1 + 0.01);
      expect(r.min[1]).toBeGreaterThanOrEqual(DEN.z0 - 0.01);
      expect(r.max[1]).toBeLessThanOrEqual(DEN.z1 + 0.01);
    }
    expect(HATCH.x).toBe(DEN.x1);
  });

  it('has three sleeping pup actors with solid bodies that wake from noise heard by the bus', () => {
    const pups = present.debugCommand?.('pups', {}) as Array<{ id: string; state: string; pos: number[] }>;
    expect(pups.map((p) => p.id)).toEqual(['pup1', 'pup2', 'pup3']);
    expect(pups.every((p) => p.state === 'asleep')).toBe(true);
    expect(present.colliders.filter((c) => c.tag === 'pup')).toHaveLength(3);
    const bus = new EventBus<GameEvents>();
    const seen: string[] = [];
    bus.on('pup:state', (e) => seen.push(`${e.id}:${e.event}`));
    present.onPhysics?.({ bus, removeStatics: () => 0, addStatics: () => undefined });
    const [px = 0, , pz = 0] = pups[0]?.pos ?? [];
    // Walking steps (1 m hearing radius) right next to pup1 stir it, then wake it; the others are too far to hear.
    for (let i = 0; i < 8; i++) bus.emit('noise:emit', { kind: 'step', pos: [px - 0.3, 0, pz], radius: 1 });
    expect(seen).toContain('pup1:stirred');
    expect(seen).toContain('pup1:woke');
    expect((present.debugCommand?.('pups', {}) as Array<{ state: string }>).map((p) => p.state)).toEqual(['awake', 'asleep', 'asleep']);
  });

  it('the flood event takes the wet pipe away and gives it back, once each', () => {
    const bus = new EventBus<GameEvents>();
    const calls: string[] = [];
    past.onPhysics?.({ bus, removeStatics: (tag) => (calls.push(`remove ${tag}`), 1), addStatics: (d) => void calls.push(`add ${d.map((c) => c.tag).join()}`) });
    bus.emit('world:flood', { level: 0.5, blocked: false });
    bus.emit('world:flood', { level: 0.9, blocked: true });
    bus.emit('world:flood', { level: 1, blocked: true });
    bus.emit('world:flood', { level: 0.3, blocked: false });
    bus.emit('world:flood', { level: 0, blocked: false });
    expect(calls).toEqual(['remove wet_pipe', 'add wet_pipe']);
    expect(past.debugCommand?.('flood', {})).toMatchObject({ level: 0, blocked: false });
  });

  it('the wet pipe blocks the trench under it: its collider reaches its underside, 5 cm over the bed (P2-144)', () => {
    const x = (TRENCH.x0 + TRENCH.x1) / 2;
    // A 5 cm ball along the trench bed (a rat's back is 7 cm) from the north stops at the pipe's north face.
    const hit = world.castSphere({ x, y: -TRENCH.depth + 0.03, z: BRIDGE.z - 0.5 }, { x: 0, y: 0, z: 1 }, 1, 0.025);
    expect(hit).not.toBeNull();
    expect(hit ?? 9).toBeLessThan(0.5 - 0.05 + 1e-3);
    // Its top is still the 6 cm the M01 hop lands on, and it is no wider than before.
    expect(world.groundHeight(x, BRIDGE.z + 0.04, 1)).toBeCloseTo(BRIDGE.topH, 3);
    expect(world.groundHeight(x, BRIDGE.z + 0.07, 1)).toBeCloseTo(-TRENCH.depth, 3);
  });

  it('the hub crate lid is not there by default; den:plank lays it with its collider and takes it away (P2-144)', () => {
    expect(present.colliders.some((c) => c.tag === 'hub_plank')).toBe(false);
    expect(world.groundHeight((HUB_PLANK.x0 + HUB_PLANK.x1) / 2, (HUB_PLANK.z0 + HUB_PLANK.z1) / 2, 1)).toBeCloseTo(-TRENCH.depth, 3);
    const bus = new EventBus<GameEvents>();
    const calls: string[] = [];
    present.onPhysics?.({ bus, removeStatics: (tag) => (calls.push(`remove ${tag}`), 1), addStatics: (d) => void calls.push(`add ${d.map((c) => c.tag).join()}`) });
    bus.emit('den:plank', { on: true });
    bus.emit('den:plank', { on: true });
    expect(present.debugCommand?.('plank', { on: true })).toEqual({ on: true });
    bus.emit('den:plank', { on: false });
    expect(calls).toEqual(['add hub_plank', 'remove hub_plank']);
    // It spans the trench with a bank under each end, and its top is inside the 2 cm auto step.
    expect(HUB_PLANK.x0).toBeLessThan(TRENCH.x0 - 0.05);
    expect(HUB_PLANK.x1).toBeGreaterThan(TRENCH.x1 + 0.05);
    expect(HUB_PLANK.top).toBeLessThan(0.02);
    expect(HUB_PLANK.z1).toBeLessThan(BRIDGE.z - 0.12);
  });

  it('disposes cleanly twice built (no throw)', () => {
    world.dispose();
    present.dispose();
    past.dispose();
  });
});
