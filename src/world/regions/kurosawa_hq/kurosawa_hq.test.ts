import * as fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { lineLength } from '../../../systems/balance';
import { gustAt, shelterAt } from '../../../systems/gusts';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { ARENA_BLOCKERS, ARENA_BOUNDS, ARENA_SPOTS, atGap, BODY_PAD, BOLT_STANDS, clampToRoof, firstBlock, OPEN_LINES, openLine, postOn, roofFloor, SLAM_POSTS } from './arena';
import { gustSchedule, gustStateAt } from '../../../systems/gusts';
import { BOLTS, BUILT_ANCHOR_IDS, CATWALK, COLLAR, FALL_KILL, FALL_LANE, GANTRY, GAP, KUROSAWA_ANCHORS, KUROSAWA_POLES, kurosawaLines, PARAPET, ROOF, ROOF_GUSTS, ROOF_SHELTERS, ROUTES, SIGN, SLICK, STUB_ANCHOR_IDS, TANK_LEGS, WIND, type RouteLeg } from './layout';
import { kurosawaHq } from './index';
import { buildGlyphTubes, GLYPH_STROKES, GLYPHS, roundedStroke, standoffs } from './signGlyphs';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  built = await kurosawaHq.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'storm', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'kurosawa_hq')?.notes ?? '';

describe('kurosawa_hq (P6-027): anchors, stubs, links', () => {
  it('defines every regions.json anchor; the stubs carry their reason in the note; the reverb matches', () => {
    const def = REGION_DEFS['kurosawa_hq'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...STUB_ANCHOR_IDS, ...BUILT_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    const note = NOTE();
    for (const id of [...STUB_ANCHOR_IDS, ...BUILT_ANCHOR_IDS]) expect(note, id).toContain(id);
    expect(note).toContain('P6-027');
    expect(built.reverb).toBe(def?.reverb);
    expect(built.links ?? []).toEqual([]);
  });

  it('every anchor (built, helpers and the stubs) stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(KUROSAWA_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('the links stand behind the shutter: nothing on the roof fires one', () => {
    for (const via of ['roof_door', 'genkan']) {
      const at = KUROSAWA_ANCHORS[built.linkAt?.[via] as string]?.pos as Vec3Tuple;
      expect(at[0], via).toBeLessThan(3);
    }
  });

  it('the stubs are sealed: the shutter stands between them and the landing', () => {
    for (const id of STUB_ANCHOR_IDS) expect(KUROSAWA_ANCHORS[id]?.pos[0], id).toBeLessThan(3);
    const shutter = built.colliders.find((c) => c.tag === 'stair_shutter');
    expect(shutter).toBeDefined();
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a jump rises 0.45 m at most; nothing over 0.86 m but by a lift. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0 };
const LIFTS = new Set<RouteLeg['move']>(['balance', 'pole']);

describe('kurosawa_hq routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds, 2 moves or more`, () => {
      const legs = r.legs;
      expect(horiz((legs[0] as RouteLeg).from, KUROSAWA_ANCHORS[r.from]?.pos as Vec3Tuple)).toBeLessThan(0.05);
      expect(horiz((legs[legs.length - 1] as RouteLeg).to, KUROSAWA_ANCHORS[r.to]?.pos as Vec3Tuple)).toBeLessThan(0.05);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        for (const p of [l.from, l.to]) {
          const g = ground(p[0], p[2], p[1]);
          expect(g, `${where}: ${p.join(',')}`).not.toBeNull();
          expect(Math.abs((g as number) - p[1]), `${where}: ${p.join(',')} ground ${g}`).toBeLessThan(0.012);
        }
        const rise = l.to[1] - l.from[1];
        if (!LIFTS.has(l.move)) {
          expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual((RISE_MAX[l.move] ?? 0) + 1e-9);
          expect(rise, where).toBeLessThanOrEqual(0.86);
        }
        if (l.move === 'jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(1.0);
        if (i > 0) expect(horiz((legs[i - 1] as RouteLeg).to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.05);
      }
      const moves = new Set(legs.map((l) => l.move).filter((m) => m !== 'walk' && m !== 'sneak' && m !== 'sprint'));
      expect(moves.size, r.id).toBeGreaterThanOrEqual(2);
    });
  }

  it('both routes leave the floor and end on the catwalk; the note names their anchors', () => {
    const note = NOTE();
    for (const r of Object.values(ROUTES)) {
      expect(r.legs.some((l) => l.from[1] > 0.5)).toBe(true);
      expect(note).toContain(r.name);
      for (const v of [r.from, r.to]) expect(note).toContain(v);
    }
  });

  it('the catwalk is out of a hop from the floor: its top is over the 0.86 m reach', () => {
    expect(CATWALK.top).toBeGreaterThan(0.86);
    expect(COLLAR.top).toBeGreaterThan(0.86);
    // Nothing that stands near it gives a step: no collider top between 0.2 and 0.86 m within a hop of the deck's west edge.
    for (const c of built.colliders) {
      if (c.shape !== 'box' || c.tag === undefined) continue;
      const top = c.pos[1] + c.half[1];
      if (top < 0.2 || top > CATWALK.top - 0.05 || c.pos[1] - c.half[1] > 0.1) continue;
      if (/catwalk|sign|guy_block|gap_lip|parapet|bolt/.test(c.tag)) continue;
      const nearZ = c.pos[2] + c.half[2] > CATWALK.z0 - 0.3 && c.pos[2] - c.half[2] < CATWALK.z1 + 0.3;
      const nearX = c.pos[0] + c.half[0] > CATWALK.x0 - 0.5 && c.pos[0] - c.half[0] < CATWALK.x1;
      expect(nearZ && nearX, c.tag).toBe(false);
    }
  });

  it('the balance lines stand on their tops and run within 45 degrees of level', () => {
    for (const l of kurosawaLines()) {
      const a = l.points[0] as Vec3Tuple;
      const b = l.points[l.points.length - 1] as Vec3Tuple;
      for (const p of [a, b]) expect(Math.abs((ground(p[0], p[2], p[1] + l.radius) as number) - (p[1] + l.radius)), l.id).toBeLessThan(0.012);
      expect(Math.abs(b[1] - a[1]) / horiz(a, b), l.id).toBeLessThan(1);
      expect(lineLength(l), l.id).toBeGreaterThan(1);
    }
  });

  it('the poles run from a floor to a top', () => {
    for (const p of KUROSAWA_POLES) {
      const g = ground(p.foot[0] + Math.sin(p.arc?.mid ?? 0) * 0.08, p.foot[2] + Math.cos(p.arc?.mid ?? 0) * 0.08, p.foot[1]);
      expect(Math.abs((g as number) - p.foot[1]), p.id).toBeLessThan(0.012);
      const e = p.exit as Vec3Tuple;
      expect(Math.abs((ground(e[0], e[2], e[1]) as number) - e[1]), p.id).toBeLessThan(0.012);
      expect(p.top[1], p.id).toBeLessThan(e[1]);
    }
  });
});

describe('kurosawa_hq typhoon', () => {
  const Z = ROOF_GUSTS[0];
  if (!Z) throw new Error('no zone');
  const at = (p: Vec3Tuple) => gustAt(ROOF_GUSTS, p, 0);

  it('P6-031: its gusts come every 7 to 9 s (GAME.md, Boss: Shiro), the first about 8 s from a fight\'s start', () => {
    const Zone = ROOF_GUSTS[0] as (typeof ROOF_GUSTS)[number];
    expect(gustSchedule(Zone)).toMatchObject({ period: 8, jitter: 1 });
    const starts: number[] = [];
    let last = -1;
    for (let t = 0; t < 120; t += 1 / 60) {
      const g = gustStateAt(Zone, t);
      if (g.index !== last) {
        last = g.index;
        starts.push(g.start);
      }
    }
    expect(starts[0]).toBeGreaterThanOrEqual(7);
    expect(starts[0]).toBeLessThanOrEqual(9);
    for (let i = 1; i < starts.length; i++) {
      const gap = (starts[i] as number) - (starts[i - 1] as number);
      expect(gap).toBeGreaterThanOrEqual(7 - 1e-6);
      expect(gap).toBeLessThanOrEqual(9 + 1e-6);
    }
  });

  it('blows only in the storm', async () => {
    const clear = await kurosawaHq.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
    try {
      expect(clear.gusts ?? []).toEqual([]);
      expect(built.gusts).toBe(ROOF_GUSTS);
    } finally {
      clear.dispose();
    }
  });

  it('the wind blows across both lines: at least 60 degrees off each', () => {
    for (const l of kurosawaLines()) {
      const a = l.points[0] as Vec3Tuple;
      const b = l.points[1] as Vec3Tuple;
      const len = horiz(a, b);
      const along = Math.abs(((b[0] - a[0]) * WIND[0] + (b[2] - a[2]) * WIND[1]) / len);
      expect(along, l.id).toBeLessThan(0.5);
    }
  });

  it('the guy wire is open to the wind along its whole length; the door has a lee; the gap has none', () => {
    const line = kurosawaLines()[0];
    const a = line?.points[0] as Vec3Tuple;
    const b = line?.points[1] as Vec3Tuple;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const p: Vec3Tuple = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      expect(at(p), `${t}`).not.toBeNull();
      expect(shelterAt(Z, p), `${t}`).toBeNull();
    }
    expect(shelterAt(Z, KUROSAWA_ANCHORS['roof_door']?.pos as Vec3Tuple)?.id).toBe('lee_stair');
    expect(shelterAt(Z, KUROSAWA_ANCHORS['roof_edge']?.pos as Vec3Tuple)).toBeNull();
    expect(at(KUROSAWA_ANCHORS['roof_edge']?.pos as Vec3Tuple)).not.toBeNull();
    expect(ROOF_SHELTERS.length).toBeGreaterThanOrEqual(3);
  });
});

describe('kurosawa_hq: the edge and the frame', () => {
  it('the parapet is low, the gap has only a lip, the strip is a wet floor', () => {
    expect(PARAPET.h).toBeLessThanOrEqual(0.45);
    const lip = built.colliders.find((c) => c.tag === 'gap_lip');
    expect(lip).toBeDefined();
    expect(PARAPET.lip).toBeLessThanOrEqual(0.02);
    const strip = built.colliders.find((c) => c.tag === 'roof_slick');
    expect(strip && 'wet' in strip && strip.wet).toBe(true);
    expect(SLICK.z0).toBeLessThan(GAP.z0);
    expect(SLICK.z1).toBeGreaterThan(GAP.z1);
  });

  it('the frame is a floor under the gap; the kill volume starts under it', () => {
    const z = (GAP.z0 + GAP.z1) / 2;
    expect(ground((GANTRY.x0 + GANTRY.x1) / 2, z, GANTRY.top)).toBeCloseTo(GANTRY.top, 2);
    expect(GANTRY.z0).toBeLessThan(GAP.z0);
    expect(GANTRY.z1).toBeGreaterThan(GAP.z1);
    expect(FALL_KILL.max[1]).toBeLessThan(GANTRY.top - 1);
  });

  it('three bolt plates stand at the foot of the first letter, each in reach of the deck', () => {
    expect(BOLTS.length).toBe(3);
    for (const b of BOLTS) {
      expect(b.z).toBeGreaterThan(SIGN.kuro.z0);
      expect(b.z).toBeLessThan(SIGN.kuro.z1);
      expect(b.x).toBeLessThan(CATWALK.x1);
    }
    for (const s of BOLT_STANDS) expect(Math.abs((ground(s[0], s[2], s[1]) as number) - s[1])).toBeLessThan(0.012);
  });
});

describe('kurosawa_hq arena helper', () => {
  it('the open lines between the tank, the antenna and Tetsu\'s corner are open for a cat, and a line into a blocker is not', () => {
    for (const [a, b] of OPEN_LINES) expect(openLine(ARENA_SPOTS[a], ARENA_SPOTS[b]), `${a} to ${b}: ${firstBlock(ARENA_SPOTS[a], ARENA_SPOTS[b])?.id}`).toBe(true);
    expect(firstBlock([5.6, 0, 7.3], [12.0, 0, 7.3])?.id).toBe('skylight');
    expect(firstBlock([5.6, 0, 7.3], [12.0, 0, 7.3], BODY_PAD, ['skylight'])).toBeNull();
  });

  it('every landmark spot stands inside the bounds, on open floor, and on a real floor', () => {
    for (const [name, p] of Object.entries(ARENA_SPOTS)) {
      expect(clampToRoof(p), name).toEqual(p);
      for (const k of ARENA_BLOCKERS) expect(p[0] > k.x0 - BODY_PAD && p[0] < k.x1 + BODY_PAD && p[2] > k.z0 - BODY_PAD && p[2] < k.z1 + BODY_PAD, `${name} in ${k.id}`).toBe(false);
      expect(Math.abs((ground(p[0], p[2], p[1]) as number) - p[1]), name).toBeLessThan(0.012);
    }
  });

  it('a line from the spots ends in a post: the tank from its spot, the mast from its spot, none across the open roof', () => {
    const leg = TANK_LEGS[0];
    expect(postOn(ARENA_SPOTS.tank, [13.6, 0, 3.2], 0.5)?.id).toBe(leg?.id);
    expect(postOn(ARENA_SPOTS.antenna, [15.5, 0, 13.9], 0.5)?.id).toBe('mast');
    expect(postOn(ARENA_SPOTS.centre, ARENA_SPOTS.tetsu)).toBeNull();
    expect(SLAM_POSTS.length).toBe(5);
  });

  it('the fall lane lies between Shiro\'s pocket and Tetsu\'s corner', () => {
    expect(ARENA_SPOTS.pocket[2]).toBeLessThan(FALL_LANE.z0);
    expect(ARENA_SPOTS.tetsu[2]).toBeGreaterThan(FALL_LANE.z1);
    expect(roofFloor([(FALL_LANE.x0 + FALL_LANE.x1) / 2, 0, (FALL_LANE.z0 + FALL_LANE.z1) / 2])).toBe('lane');
  });

  it('roofFloor reads each floor; clampToRoof and atGap hold', () => {
    expect(roofFloor(ARENA_SPOTS.centre)).toBe('roof');
    expect(roofFloor(KUROSAWA_ANCHORS['roof_edge']?.pos as Vec3Tuple)).toBe('slick');
    expect(roofFloor(KUROSAWA_ANCHORS['roof_sign']?.pos as Vec3Tuple)).toBe('catwalk');
    expect(roofFloor(KUROSAWA_ANCHORS['a_gallery']?.pos as Vec3Tuple)).toBe('gallery');
    expect(roofFloor([30, 0, 8])).toBe('out');
    expect(roofFloor([20.5, GANTRY.top, 2])).toBe('out');
    expect(clampToRoof([40, 0, -3], 0.5)).toEqual([ARENA_BOUNDS.x1 - 0.5, 0, ARENA_BOUNDS.z0 + 0.5]);
    expect(atGap([ROOF.x1 - 0.1, 0, 2])).toBe(true);
    expect(atGap([ROOF.x1 - 0.1, 0, 6])).toBe(false);
  });
});

describe('kurosawa_hq sign letters', () => {
  it('the two letters have their stroke counts, inside the unit square', () => {
    for (const id of ['kuro', 'sawa'] as const) {
      expect(GLYPHS[id].length).toBe(GLYPH_STROKES[id]);
      for (const s of GLYPHS[id]) for (const [u, v] of s) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('黒沢 is in the signage word list', () => {
    expect(fs.readFileSync('src/data/signage/words.json', 'utf8')).toContain('黒沢');
  });

  it('a corner is rounded, its ends stay put; the tube geometry has no NaN and is closed by indices in range', () => {
    const s = GLYPHS.kuro[1] as ReadonlyArray<readonly [number, number]>;
    const r = roundedStroke(s, 4.2);
    expect(r.length).toBeGreaterThan(s.length);
    expect(r[0]).toEqual([...(s[0] as readonly [number, number])]);
    expect(r[r.length - 1]).toEqual([...(s[s.length - 1] as readonly [number, number])]);
    const g = buildGlyphTubes('sawa', { size: 4.2, proud: 0.14, radius: 0.05 });
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i] as number)).toBe(true);
    for (const v of g.getIndex()?.array ?? []) expect(v).toBeLessThan(pos.count);
    expect(g.getIndex()?.count ?? 0).toBeLessThan(60000);
    g.dispose();
  });

  it('standoffs lie on the strokes', () => {
    expect(standoffs('kuro', 4.2).length).toBeGreaterThan(8);
  });
});

describe('kurosawa_hq navmesh', () => {
  it('a man can walk the post and from it to the middle of the roof', () => {
    const input = navInputFromRegion(built);
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    const pt = (id: string): Vec3Tuple => KUROSAWA_ANCHORS[id]?.pos as Vec3Tuple;
    expect((nav.findPath(pt('post_w'), pt('post_e')) ?? []).length).toBeGreaterThan(1);
    expect((nav.findPath(pt('post_e'), pt('roof_mid')) ?? []).length).toBeGreaterThan(1);
    nav.dispose();
  });
});

describe('kurosawa_hq hazards in the region (P6-029)', () => {
  it('the bolts are gnawables of 3 s at their plates', () => {
    expect((built.gnawables ?? []).map((g) => [g.id, g.time])).toEqual(BOLTS.map((b) => [b.id, 3]));
  });

  it('the letter swaps its colliders through the fall and back, and a lens box stops only the camera', async () => {
    const bus = new EventBus<GameEvents>();
    const world = new PhysicsWorld();
    world.addStatics(built.colliders);
    world.step();
    built.onPhysics?.({ bus, removeStatics: (t) => world.removeStatics(t), addStatics: (d) => void world.addStatics(d), moveStatic: (t, p, r) => world.moveStatic(t, p, r) });
    const step = (sec: number): void => {
      for (let t = 0; t < sec; t += 1 / 60) {
        built.stepActors?.(1 / 60, [], null);
        world.step();
      }
    };
    expect(world.hasStatics('sign_kuro')).toBe(true);
    built.debugCommand?.('kurosawa', { op: 'fall' });
    step(1.9);
    expect(world.hasStatics('sign_kuro')).toBe(true);
    step(0.5);
    expect(world.hasStatics('sign_kuro')).toBe(false);
    expect(world.hasStatics('sign_kuro_lens')).toBe(true);
    // In the fall the panel is over the lane: the camera's cast down from above it stops on it; a body's floor is still the roof.
    expect(world.groundHeight(16.0, 7.1, 0.1)).toBeCloseTo(0, 3);
    step(1.5);
    expect(world.hasStatics('sign_kuro_lens')).toBe(false);
    expect(world.hasStatics('sign_kuro_down')).toBe(true);
    // The ramp: a floor over the roof, higher toward the sign.
    const low = world.groundHeight(13.4, 7.1, 1.5) as number;
    const high = world.groundHeight(15.4, 7.1, 1.5) as number;
    expect(low).toBeGreaterThan(0.15);
    expect(high).toBeGreaterThan(low + 0.3);
    built.debugCommand?.('kurosawa', { op: 'reset' });
    expect(world.hasStatics('sign_kuro')).toBe(true);
    expect(world.hasStatics('sign_kuro_down')).toBe(false);
    world.dispose();
  });

  it('a lens box is hit by the camera cast and by nothing else', () => {
    const world = new PhysicsWorld();
    world.addStatics([{ shape: 'box', pos: [0, 1, 0], half: [1, 0.05, 1], tag: 'plate', group: 'lens' }]);
    world.step();
    expect(world.castSphere({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 3, 0.04)).not.toBeNull();
    expect(world.groundHeight(0, 0, 2)).toBeNull();
    world.dispose();
  });
});
