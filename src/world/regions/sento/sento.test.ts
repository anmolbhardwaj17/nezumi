import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { forwardOf, PlayerSystem, rightOf } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { PropWorld } from '../../../systems/props';
import { SURFACE_INFO } from '../../../systems/noise';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { sento } from './index';
import {
  BATH,
  BOILER,
  CHANNEL,
  CHANNEL_X1,
  HUMAN_LANE,
  L12_IN,
  L12_X,
  LOCKERS,
  LOCKERS_X1,
  lockerCol,
  lockerIsTop,
  LOCKER_12,
  PAGE,
  PIPE,
  PIT,
  ROUTES,
  SENTO_ANCHOR_IDS,
  SENTO_ANCHORS,
  SENTO_STEAM,
  SLIT,
  type RouteLeg,
} from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await sento.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

/** The surface under (x, z) from just over `y`. */
const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'sento')?.notes ?? '';

describe('sento (P4-024): anchors and links', () => {
  it('defines every regions.json anchor (the listed ids are the main ones), the bath reverb (P4-025), both links stubs in regions.json', () => {
    const def = REGION_DEFS['sento'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...SENTO_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    expect(built.reverb).toBe('bath');
    expect(def?.reverb).toBe('bath');
    // P5-013: the outflow pipe to the storm drains is built (its connector); the alley link stays a stub.
    expect(built.links).toEqual([{ to: 'storm_drains', via: 'drain_channel' }]);
    expect(def?.links.some((l) => l.to === 'storm_drains' && l.via === 'drain_channel')).toBe(true);
    expect(def?.links.some((l) => l.to === 'back_alley' && l.via === 'entrance_shoes')).toBe(true);
    expect(built.indoor).toBe(true);
  });

  it('every anchor stands on a floor at its height (the seat_ spots are sitters: the floor under their hips)', () => {
    for (const [name, a] of Object.entries(SENTO_ANCHORS)) {
      if (name.startsWith('seat_')) continue;
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a single jump 0.45 m, a double jump 0.72 m, 0.86 m at most. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0, slide: 0 };
const LIFTS = new Set<RouteLeg['move']>(['balance', 'climb']);

describe('sento routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      const from = SENTO_ANCHORS[r.from]?.pos as Vec3Tuple;
      const to = SENTO_ANCHORS[r.to]?.pos as Vec3Tuple;
      expect(horiz(first.from, from)).toBeLessThan(0.05);
      expect(horiz(last.to, to)).toBeLessThan(0.05);
      expect(Math.abs(last.to[1] - to[1])).toBeLessThan(0.01);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        const g0 = ground(l.from[0], l.from[2], l.from[1]);
        expect(g0, `${where}: from`).not.toBeNull();
        expect(Math.abs((g0 as number) - l.from[1]), `${where}: from ground ${g0}`).toBeLessThan(0.012);
        const g1 = ground(l.to[0], l.to[2], l.to[1]);
        expect(g1, `${where}: to`).not.toBeNull();
        expect(Math.abs((g1 as number) - l.to[1]), `${where}: to ground ${g1}`).toBeLessThan(0.012);
        const rise = l.to[1] - l.from[1];
        if (!LIFTS.has(l.move)) {
          const max = RISE_MAX[l.move] ?? 0;
          expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual(max + 1e-9);
          // Nothing over 0.86 m from a flat floor without a climb, a pole, a balance line, a launcher or a swing.
          expect(rise, where).toBeLessThanOrEqual(0.86);
        }
        // No required jump gap over 2.1 m.
        if (l.move === 'jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        // Falls never hurt (above 2.5 m).
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(2.5);
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.02);
          expect(horiz(p.to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.7);
        }
      }
      // At least two different moves besides walking.
      const moves = new Set(legs.map((l) => l.move).filter((m) => m !== 'walk' && m !== 'sneak' && m !== 'sprint'));
      expect(moves.size, `${r.id} moves ${[...moves].join(', ')}`).toBeGreaterThanOrEqual(2);
      // The regions.json note names the route, its anchors and its moves.
      const note = NOTE();
      expect(note).toContain(r.name);
      for (const a of [r.from, r.to, ...r.via]) expect(note, a).toContain(a);
      for (const m of moves) expect(note, m).toContain(m);
    });
  }

  it('A is the quiet, dry one (high, no tile, no wet step), B the fast, loud and wet one (a sprint over wet tile, the slide)', () => {
    expect(ROUTES.A.kind).toBe('quiet');
    expect(ROUTES.A.legs.some((l) => l.move === 'climb' && l.surface === 'cloth')).toBe(true);
    expect(ROUTES.A.legs.some((l) => l.move === 'balance' && l.surface === 'metal')).toBe(true);
    expect(ROUTES.A.legs.filter((l) => l.move === 'sprint').length).toBe(0);
    for (const l of ROUTES.A.legs) for (const p of [l.from, l.to]) expect(physics.groundBelow(p[0], p[1] + 0.03, p[2]).wet, `${l.note} at ${p.join(',')}`).toBe(false);
    expect(ROUTES.B.kind).toBe('loud');
    expect(ROUTES.B.legs.some((l) => l.move === 'sprint' && l.surface === 'tile' && physics.groundBelow(l.to[0], l.to[1] + 0.03, l.to[2]).wet)).toBe(true);
    expect(ROUTES.B.legs.some((l) => l.move === 'slide')).toBe(true);
    // The walk and sneak legs of A are on surfaces no louder than tile; the sneak legs on the iron boiler top are sneaks.
    expect(ROUTES.A.legs.filter((l) => l.move === 'walk').every((l) => SURFACE_INFO[l.surface].loud <= 1.0)).toBe(true);
    // Every surface a leg names is what is under it (sampled at both ends).
    for (const r of Object.values(ROUTES)) {
      for (const l of r.legs) {
        if (l.move === 'climb' || l.move === 'drop' || l.move === 'jump' || l.move === 'slide') continue;
        for (const p of l.move === 'sprint' ? [l.to] : l.move === 'balance' ? [l.from] : [l.from, l.to]) {
          const s = physics.surfaceBelow(p[0], p[1] + 0.03, p[2]);
          expect(s, `${r.id} ${l.note} at ${p.join(',')}`).toBe(l.surface);
        }
      }
    }
  });

  it('the moves are the built ones: the towel climb, the wall pipe, the drain slide, the slit, the delicate page', () => {
    expect(built.climbables?.map((c) => c.id)).toEqual(['towel_rail']);
    expect(built.balanceLines?.map((b) => b.id)).toEqual(['wall_pipe']);
    expect(built.slides?.map((s) => s.id)).toEqual(['drain_slide']);
    expect(built.squeezeGaps?.map((g) => g.id)).toEqual(['locker_12_slit']);
    expect(built.gnawables?.map((g) => [g.id, g.delicate])).toEqual([['mori_page', true]]);
    expect(built.poles ?? []).toEqual([]);
    // The towel's climb reaches the lockers' top; the pipe's top is 5 mm over it and starts at the lockers' east end.
    const t = built.climbables?.[0];
    expect((t?.base[1] ?? 0) + (t?.height ?? 0)).toBeCloseTo(LOCKERS.top, 6);
    const pipe = built.balanceLines?.[0];
    expect((pipe?.points[0]?.[1] ?? 0) + (pipe?.radius ?? 0)).toBeCloseTo(LOCKERS.top + 0.005, 6);
    expect(pipe?.points[0]?.[0]).toBeCloseTo(LOCKERS_X1 + 0.005, 6);
    // It ends over the boiler's top, 6 cm over it (the rat steps down).
    expect(pipe?.points[1]?.[0]).toBeGreaterThan(BOILER.x0 + 0.1);
    expect(ground(PIPE.x1 + 0.1, 0.3, BOILER.top)).toBeCloseTo(BOILER.top, 3);
    // The slide: 25 degrees, from the hall floor at its head to the sump's floor.
    const s = built.slides?.[0];
    const p0 = s?.points[0] as Vec3Tuple;
    const p1 = s?.points[1] as Vec3Tuple;
    expect((Math.atan2(p0[1] - p1[1], p1[0] - p0[0]) * 180) / Math.PI).toBeCloseTo(25, 3);
    expect(p0[1]).toBe(0);
    expect(p1[1]).toBeCloseTo(PIT.floor, 6);
    expect(ground(CHANNEL_X1 + 0.3, CHANNEL.z, PIT.floor)).toBeCloseTo(PIT.floor, 3);
  });
});

describe('sento: wet tiles, the lockers, steam', () => {
  it('the wet flag is on over the bath hall tiles and the bath rims, off on the changing room boards, the duckboard and the entrance', () => {
    const at = (name: string): { surface: string; wet: boolean } => {
      const p = SENTO_ANCHORS[name]?.pos as Vec3Tuple;
      return physics.groundBelow(p[0], p[1] + 0.03, p[2]);
    };
    expect(at('probe_wet')).toEqual({ surface: 'tile', wet: true });
    expect(at('bucket_stack')).toEqual({ surface: 'tile', wet: true });
    expect(at('bath_edge')).toEqual({ surface: 'tile', wet: true });
    expect(at('fuji_mural')).toEqual({ surface: 'tile', wet: true });
    expect(at('probe_boards')).toEqual({ surface: 'wood', wet: false });
    expect(at('changing_room')).toEqual({ surface: 'wood', wet: false });
    expect(at('entrance_shoes')).toEqual({ surface: 'concrete', wet: false });
    expect(physics.groundBelow(7.0, 0.045, 5.5)).toEqual({ surface: 'wood', wet: false });
    expect(at('boiler_room')).toEqual({ surface: 'concrete', wet: false });
  });

  it('locker 12 is the bottom of the sixth column; its slit is a 9 cm squeeze gap into an empty box; the doors round it are shut', () => {
    expect(lockerCol(12)).toBe(5);
    expect(lockerIsTop(12)).toBe(false);
    expect(lockerIsTop(11)).toBe(true);
    expect(LOCKER_12.x0).toBeCloseTo(LOCKERS.x0 + 5 * LOCKERS.w, 6);
    const g = built.squeezeGaps?.[0];
    expect(g?.height).toBeCloseTo(0.09, 6);
    expect(g?.a[2]).toBeGreaterThan(LOCKERS.z1);
    expect(g?.b[2]).toBeLessThan(LOCKERS.z1 - LOCKERS.door);
    // The slit is open (a 3 cm sphere in it touches nothing), the box inside is open, the door over the slit is solid.
    expect(physics.sphereTouchesWorld({ x: L12_X, y: SLIT.y0 + 0.045, z: LOCKERS.z1 - 0.01 }, 0.03)).toBe(false);
    expect(physics.sphereTouchesWorld({ x: L12_X, y: 0.3, z: 0.3 }, 0.08)).toBe(false);
    expect(physics.sphereTouchesWorld({ x: L12_X, y: SLIT.y1 + 0.06, z: LOCKERS.z1 - 0.01 }, 0.03)).toBe(true);
    // The neighbouring lockers are closed boxes (their doors are part of the unit's solid).
    expect(physics.sphereTouchesWorld({ x: L12_X + LOCKERS.w, y: 0.05, z: LOCKERS.z1 - 0.01 }, 0.03)).toBe(true);
    // The page lies inside the box within reach of a rat standing in it.
    expect(PAGE.pos[0]).toBeGreaterThan(L12_IN.x0);
    expect(PAGE.pos[0]).toBeLessThan(L12_IN.x1);
    expect(PAGE.pos[2]).toBeGreaterThan(L12_IN.z0 + 0.12);
    expect(PAGE.pos[2]).toBeLessThan(L12_IN.z1);
  });

  it('the steam volumes sit in the bath hall clear of every solid, on 10 to 16 s cycles, low over the floor or the water', () => {
    expect(built.smokeVolumes?.map((v) => v.id)).toEqual(SENTO_STEAM.map((v) => v.id));
    for (const v of built.smokeVolumes ?? []) {
      expect(v.steam?.period, v.id).toBeGreaterThanOrEqual(10);
      expect(v.steam?.period, v.id).toBeLessThanOrEqual(16);
      expect(v.pos[1], v.id).toBeLessThan(1.0);
      // Sample the ellipsoid (centre and 26 points at 0.9 of its radii): nothing solid above the floor.
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          for (const dz of [-1, 0, 1]) {
            const n = Math.hypot(dx, dy, dz) || 1;
            const p = { x: v.pos[0] + (dx / n) * v.radii[0] * 0.9, y: v.pos[1] + (dy / n) * v.radii[1] * 0.9, z: v.pos[2] + (dz / n) * v.radii[2] * 0.9 };
            if (p.y < 0.03) continue;
            expect(physics.sphereTouchesWorld(p, 0.01), `${v.id} at ${[p.x, p.y, p.z].map((k) => k.toFixed(2)).join(',')}`).toBe(false);
          }
        }
      }
    }
    // The bath water is a still flow zone (the rat swims), its surface under the rims.
    const w = built.water?.[0];
    expect(w?.strength).toBe(0);
    expect((w?.floorY ?? 0) + (w?.depth ?? 0)).toBeCloseTo(BATH.water, 6);
    expect(BATH.top - BATH.water).toBeLessThan(0.12);
  });
});

describe("sento: the humans' lanes (human navmesh) and spawns", () => {
  it('the attendant and the bathers walk between the entrance, the lockers, the glass door, the hall aisles and the bath front', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      const legs: Array<[string, string]> = [['entrance', 'bench_end'], ['bench_end', 'lockers'], ['lockers', 'door'], ['door', 'hall_door'], ['hall_door', 'hall_east'], ['hall_east', 'bath_front'], ['bath_front', 'stations']];
      const at = (n: string): Vec3Tuple => HUMAN_LANE.find(([k]) => k === n)?.[1] as Vec3Tuple;
      for (const [a, b] of legs) {
        const p = nav.findPath(at(a), at(b));
        expect(p, `${a} to ${b}`).not.toBeNull();
        const end = (p as Vec3Tuple[])[(p as Vec3Tuple[]).length - 1] as Vec3Tuple;
        expect(Math.hypot(end[0] - at(b)[0], end[2] - at(b)[2]), `${a} to ${b} ends at ${end.join(',')}`).toBeLessThan(0.3);
      }
    } finally {
      nav.dispose();
    }
    const ids = (built.actors ?? []).map((a) => a.id);
    expect(ids).toEqual(['attendant', 'bather_bench', 'bather_bath', 'mori']);
    const sleepers = (built.actors ?? []).filter((a) => 'sleep' in a && a.sleep);
    expect(sleepers.map((a) => a.id)).toEqual(['bather_bench', 'bather_bath']);
  });
});

describe('sento: headless route pieces (the towel climb, the pipe, the drain slide, the slit)', () => {
  const rig = (anchor: string) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: built.climbables ?? [], poles: [], balanceLines: built.balanceLines ?? [], slides: built.slides ?? [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: built.gnawables ?? [], interactables: [], props };
    const a = SENTO_ANCHORS[anchor];
    if (!a) throw new Error(`no anchor ${anchor}`);
    const player = new PlayerSystem(phys, input, a.pos, a.yaw, 'haru', ctx);
    let maxSlideV = 0;
    const tick = (n: number, each?: () => boolean | void): void => {
      for (let i = 0; i < n; i++) {
        if (each?.() === true) return;
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        props.step(1 / 60);
        player.postStep(1 / 60);
        player.sync(1, 1 / 60);
        input.endStep();
        maxSlideV = Math.max(maxSlideV, player.slideInfo().v);
      }
    };
    /** Holds the stick that moves the rat along world (x, z) `w` for the camera as it is now (player.wet.test.ts). */
    const world = (w: [number, number]): void => {
      const rigYaw = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
      if (rigYaw.moveRef.locked !== null) rigYaw.yaw = rigYaw.moveRef.locked;
      const f = forwardOf(rigYaw.yaw);
      const rt = rightOf(rigYaw.yaw);
      input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
    };
    tick(20);
    return { player, input, tick, world, modes, maxSlideV: () => maxSlideV, dispose: () => phys.dispose() };
  };

  it("walking into the towel at the lockers' west end climbs it onto the locker tops", () => {
    const r = rig('a_towel');
    try {
      r.tick(900, () => {
        r.world([1, 0]);
        const s = r.player.snapshot();
        return s.mode === 'ground' && s.grounded && s.pos[1] > LOCKERS.top - 0.03;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('climb:climb_start');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(LOCKERS.top, 2);
    } finally {
      r.dispose();
    }
  });

  it("sneaking east off the lockers' end onto the pipe balances along it through the wall onto the boiler's top", () => {
    const r = rig('a_locker_end');
    try {
      r.input.inject('sneak', true);
      let onLine = false;
      r.tick(1800, () => {
        r.world([1, 0]);
        const s = r.player.snapshot();
        if (s.mode === 'balance') onLine = true;
        return onLine && s.mode === 'ground' && s.grounded && s.pos[0] > PIPE.x1 + 0.08;
      });
      r.input.inject('move', [0, 0]);
      r.input.inject('sneak', false);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('balance:balance_on');
      expect(p[0], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeGreaterThan(PIPE.x1);
      expect(p[1]).toBeCloseTo(BOILER.top, 2);
    } finally {
      r.dispose();
    }
  });

  it('walking into the drain channel slides it down at the P2-064 speed into the sump', () => {
    const r = rig('b_slide');
    try {
      r.tick(600, () => {
        r.world([1, 0]);
        const s = r.player.snapshot();
        return r.modes.some((m) => m.endsWith(':slide_end')) && s.grounded && s.pos[1] < PIT.floor + 0.02 && s.mode === 'ground';
      });
      r.input.inject('move', [0, 0]);
      r.tick(30);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('slide:slide_on');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(PIT.floor, 2);
      expect(r.maxSlideV()).toBeGreaterThanOrEqual(2.5);
      expect(r.maxSlideV()).toBeLessThanOrEqual(3.2 + 1e-6);
    } finally {
      r.dispose();
    }
  });

  it('walking into the slit squeezes into locker 12, the page is in reach, and back out', () => {
    const r = rig('lockers');
    try {
      const g = built.squeezeGaps?.[0];
      r.tick(600, () => {
        r.world([0, -1]);
        return r.player.snapshot().mode === 'ground' && r.modes.some((m) => m.startsWith('squeeze')) && r.player.snapshot().pos[2] < (g?.b[2] ?? 0) + 0.01;
      });
      // On in, to the page.
      r.tick(120, () => {
        r.world([0, -1]);
        return Math.hypot(r.player.snapshot().pos[0] - PAGE.pos[0], r.player.snapshot().pos[2] - PAGE.pos[2]) < 0.1;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const inside = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('squeeze');
      expect(inside[2], `${inside.join(',')} modes ${r.modes.join(' ')}`).toBeLessThan(LOCKERS.z1 - LOCKERS.door);
      expect(Math.hypot(inside[0] - PAGE.pos[0], inside[2] - PAGE.pos[2])).toBeLessThan(0.13);
      // Back out through the slit.
      const n0 = r.modes.length;
      r.tick(900, () => {
        r.world([0, 1]);
        return r.player.snapshot().mode === 'ground' && r.modes.slice(n0).some((m) => m.startsWith('squeeze')) && r.player.snapshot().pos[2] > LOCKERS.z1 + 0.03;
      });
      const out = r.player.snapshot().pos;
      expect(out[2], `${out.join(',')} modes ${r.modes.slice(n0).join(' ')}`).toBeGreaterThan(LOCKERS.z1);
    } finally {
      r.dispose();
    }
  });
});
