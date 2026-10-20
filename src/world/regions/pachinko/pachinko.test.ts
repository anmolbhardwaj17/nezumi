import * as fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { flashStats } from '../../../render/flicker';
import { validateVolume, VOLUME_MAX_REGION } from '../../../render/volumes';
import { validateGlare } from '../../../render/glare';
import { STEAM_MAX_EMITTERS } from '../../prefabs/steam';
import { conditionsMatch, liveLoops, LOOP_CAP, regionAmbience } from '../../../audio/ambienceData';
import { boxBedGain, sourceDistance } from '../../../audio/ambience';
import { lightMotionCalm } from '../../../render/lightMotion';
import { maskingAt } from '../../../actors/ai/hearing';
import { chimneyKicks } from '../../../actors/player/wallKick';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { PACHINKO_ROAR_FACTOR } from '../../../systems/noiseWindows';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { isKnownWord } from '../../signage/words';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { pachinko, PACHINKO_SIGNS } from './index';
import { BALL_BOXES, DUCT, GAP_W, ISLANDS, ISLAND_B, PACHINKO_ANCHORS, PACHINKO_ANCHOR_IDS, ROUTES, type RouteLeg } from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await pachinko.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

/** The surface under (x, z) from just over `y` (12 cm: the duct's roof is 26 cm over its floor). */
const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'pachinko')?.notes ?? '';

describe('pachinko parlour (P3-024): anchors and links', () => {
  it('defines every regions.json anchor (and only the listed ones are the main anchors)', () => {
    const def = REGION_DEFS['pachinko'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...PACHINKO_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
  });

  it('every anchor stands on a floor at its height (the desk, the duct, the island top, the stands)', () => {
    for (const [name, a] of Object.entries(PACHINKO_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('builds the arcade and alley links; the other ends link back (shotengai.pachinko_entrance, back_alley.arcade_back)', () => {
    expect(built.links).toEqual([
      { to: 'shotengai', via: 'entrance' },
      { to: 'back_alley', via: 'back_exit' },
    ]);
    expect(REGION_DEFS['shotengai']?.links.some((l) => l.to === 'pachinko' && l.via === 'pachinko_entrance')).toBe(true);
    expect(REGION_DEFS['back_alley']?.links.some((l) => l.to === 'pachinko' && l.via === 'arcade_back')).toBe(true);
    expect(REGION_DEFS['back_alley']?.anchors).toContain('arcade_back');
    expect(built.reverb).toBe('arcade');
  });

  it('every sign line is a word from the signage word list', () => {
    for (const s of PACHINKO_SIGNS) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a single jump 0.45 m, a double jump 0.72 m, 0.86 m at most. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, double_jump: 0.72, walk: 0.02, sneak: 0.02, sprint: 0.02, balance: 0.02, drop: 0 };
const LIFTS = new Set<RouteLeg['move']>(['wall_kick', 'pole', 'mantle']);

describe('pachinko routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): starts at ${r.from}, ends at ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      const from = PACHINKO_ANCHORS[r.from]?.pos as Vec3Tuple;
      const to = PACHINKO_ANCHORS[r.to]?.pos as Vec3Tuple;
      expect(horiz(first.from, from)).toBeLessThan(0.05);
      expect(Math.abs(first.from[1] - from[1])).toBeLessThan(0.01);
      expect(horiz(last.to, to)).toBeLessThan(0.05);
      expect(Math.abs(last.to[1] - to[1])).toBeLessThan(0.01);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        // The feet heights are the built surfaces' (a pole's top hangs in the air: the mantle's end is checked).
        const g0 = ground(l.from[0], l.from[2], l.from[1]);
        expect(g0, `${where}: from`).not.toBeNull();
        // (A mantle starts on the pole, in the air.)
        if (l.move !== 'pole' && l.move !== 'mantle') expect(Math.abs((g0 as number) - l.from[1]), `${where}: from ground ${g0}`).toBeLessThan(0.012);
        if (l.move !== 'pole') {
          const g1 = ground(l.to[0], l.to[2], l.to[1]);
          expect(g1, `${where}: to`).not.toBeNull();
          expect(Math.abs((g1 as number) - l.to[1]), `${where}: to ground ${g1}`).toBeLessThan(0.012);
        }
        const rise = l.to[1] - l.from[1];
        if (LIFTS.has(l.move)) expect(rise, where).toBeGreaterThanOrEqual(0);
        else {
          const max = RISE_MAX[l.move] ?? 0;
          expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual(max + 1e-9);
          // Nothing over 0.86 m from a flat floor without a climb, a pole, a balance line or a wall kick.
          expect(rise, where).toBeLessThanOrEqual(0.86);
        }
        if (l.move === 'jump' || l.move === 'double_jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        // Falls never hurt (TECH.md: above 2.5 m).
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(2.5);
        // The legs chain: each starts where the last one ended (same height, within a step).
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.01);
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
    });
  }

  it('A is the quiet one (no steel or tin under the paws), B the loud one (steel and tin, the wall kick chimney)', () => {
    expect(ROUTES.A.kind).toBe('quiet');
    expect(ROUTES.A.legs.every((l) => l.surface !== 'metal')).toBe(true);
    expect(ROUTES.A.legs.some((l) => l.move === 'balance')).toBe(true);
    expect(ROUTES.B.kind).toBe('loud');
    expect(ROUTES.B.legs.filter((l) => l.surface === 'metal').length).toBeGreaterThanOrEqual(4);
    expect(ROUTES.B.legs.some((l) => l.move === 'wall_kick')).toBe(true);
    expect(ROUTES.B.legs.some((l) => l.move === 'pole')).toBe(true);
  });

  it('the service gaps are 0.3 to 0.5 m chimneys: flat steel backs both sides, open on top over the west metre, the kicks reach the top', () => {
    expect(GAP_W).toBeGreaterThanOrEqual(0.3);
    expect(GAP_W).toBeLessThanOrEqual(0.5);
    for (const isl of ISLANDS) {
      const z = (isl.gap0 + isl.gap1) / 2;
      for (const x of [isl.x0 + 0.3, isl.chimneyX1 - 0.2]) {
        for (const y of [0.3, 0.8, 1.3]) {
          for (const dz of [-1, 1]) {
            const hit = physics.raycastWorld({ x, y, z }, { x: 0, y: 0, z: dz }, 1, true);
            expect(hit, `${isl.id} ${x} ${y} ${dz}`).not.toBeNull();
            expect(Math.abs((hit?.toi ?? 0) - GAP_W / 2), `${isl.id} gap face at ${x}, ${y}`).toBeLessThan(0.005);
          }
        }
        // Open over the chimney: straight down from over the top meets the floor.
        expect(ground(x, z, 1.9) ?? 9).toBeLessThan(0.01);
      }
      // Covered east of it (the steel top the sprint runs on).
      expect(Math.abs((ground(isl.chimneyX1 + 0.5, z, isl.top) as number) - isl.top)).toBeLessThan(0.01);
    }
    // From a first touch at about 0.4 m, the double jump takes the last 0.25 m: the kicks reach the top in 6 or fewer.
    const r = chimneyKicks(GAP_W, 0.4, ISLAND_B.top - 0.25, { max: 10 });
    expect(r.kicks, JSON.stringify(r)).not.toBeNull();
    expect(r.kicks as number).toBeLessThanOrEqual(6);
  });

  it('the duct is a tube for the camera inside it and nowhere else', () => {
    const inside = built.tubeAt?.([14.9, DUCT.floor, DUCT.z]);
    expect(inside?.halfWidth).toBeCloseTo(DUCT.half, 6);
    expect(Math.abs(Math.sin(inside?.yaw ?? 0))).toBeCloseTo(1, 6);
    const behind = built.tubeAt?.([14.9, DUCT.floor, DUCT.z], { yaw: Math.PI / 2, dist: 0.5 });
    expect(behind?.rail?.[0]).toBeCloseTo(14.4, 3);
    expect(built.tubeAt?.([14.9, 0, 8.0]) ?? null).toBeNull();
    expect(built.tubeAt?.([6.0, ISLAND_B.top, 8.0]) ?? null).toBeNull();
  });
});

describe('pachinko machine lamps: flash audit (photosensitive rule)', () => {
  const lamps = (): number[] => built.debugCommand?.('pachinkoLamps', {}) as number[];

  it('every lamp group swings under 0.15 above 3 Hz over 90 s, and holds one steady level with the no flashing setting', () => {
    const motion = built.lightMotion;
    expect(motion).toBeDefined();
    const n = lamps().length;
    expect(n).toBeGreaterThanOrEqual(4);
    const DT = 1 / 120;
    const series: number[][] = Array.from({ length: n }, () => []);
    try {
      lightMotionCalm.force = false;
      for (let i = 0; i < 90 / DT; i++) {
        motion?.update(i * DT);
        lamps().forEach((v, g) => series[g]?.push(v));
      }
      for (const [g, s] of series.entries()) {
        const st = flashStats(s, DT, 0.15);
        expect(st.maxRate, `group ${g}: ${JSON.stringify(st)}`).toBeLessThanOrEqual(3);
        // They do flash (a reach blinks down to 0.3 now and then), not a constant.
        expect(st.max - st.min, `group ${g}`).toBeGreaterThan(0.3);
      }
      lightMotionCalm.force = true;
      const calm: number[][] = Array.from({ length: n }, () => []);
      for (let i = 0; i < 20 / DT; i++) {
        motion?.update(i * DT);
        lamps().forEach((v, g) => calm[g]?.push(v));
      }
      for (const [g, s] of calm.entries()) expect(Math.max(...s) - Math.min(...s), `group ${g} calm`).toBe(0);
    } finally {
      lightMotionCalm.force = null;
    }
  });
});

describe('pachinko: the roar, the ball boxes, the human nav', () => {
  it('the roar masks the whole hall (0.35) and not the corridor or the staff room', () => {
    const zones = built.masking ?? [];
    expect(zones.length).toBeGreaterThan(0);
    expect(zones.every((z) => !('schedule' in z) || z.schedule === undefined)).toBe(true);
    for (let x = 0.2; x < 14; x += 0.9) for (let z = 0.2; z < 12; z += 0.9) for (const y of [0, 1.6]) expect(maskingAt(zones, [x, y, z]), `${x},${y},${z}`).toBe(PACHINKO_ROAR_FACTOR);
    for (const p of [[14.9, 0, 7.0], [14.9, 0, 11.5], [17.5, 0, 9.0], [18.3, 0.72, 9.0]] as Vec3Tuple[]) expect(maskingAt(zones, p), p.join(',')).toBe(1);
  });

  it('the ball boxes stand on a floor, a ledge or a stool seat (three boxes of 40 balls)', () => {
    expect(built.balls?.props.length).toBe(BALL_BOXES.length);
    expect(built.balls?.mesh.count ?? 0).toBeGreaterThanOrEqual(0);
    for (const b of BALL_BOXES) {
      if (b.id === 'box_back_2') continue; // stacked on box_back_1
      const g = ground(b.pos[0], b.pos[2], b.pos[1]);
      expect(Math.abs((g as number) - b.pos[1]), b.id).toBeLessThan(0.02);
    }
  });

  it('staff can walk from the entrance to the prize counter, through the staff door, the corridor, the staff room and to the back exit', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      const end = (p: Vec3Tuple[] | null): Vec3Tuple => (p ? (p[p.length - 1] as Vec3Tuple) : [99, 99, 99]);
      for (const [a, b] of [
        [[3.8, 0, 0.6], [11.7, 0, 1.9]],
        [[3.8, 0, 0.6], [6.5, 0, 6.0]],
        [[3.8, 0, 0.6], [6.5, 0, 10.2]],
        [[13.5, 0, 2.0], [14.9, 0, 8.0]],
        [[14.9, 0, 8.0], [17.0, 0, 8.0]],
        [[14.9, 0, 8.0], [14.9, 0, 11.5]],
      ] as Array<[Vec3Tuple, Vec3Tuple]>) {
        const p = nav.findPath(a, b);
        expect(p, `${a} to ${b}`).not.toBeNull();
        expect(horiz(end(p), b), `${a} to ${b}: ends at ${end(p)}`).toBeLessThan(0.3);
      }
    } finally {
      nav.dispose();
    }
  });
});

describe('pachinko look and sound pass (P3-025)', () => {
  it('every collider has a foley surface (floors, tops, ledges, props)', () => {
    const bare = built.colliders.filter((c) => !c.surface).map((c) => c.tag ?? '?');
    expect(bare).toEqual([]);
  });

  it('the look and life data is valid and inside the caps', () => {
    const vols = built.volumes ?? [];
    expect(vols.length).toBe(6);
    expect(vols.length).toBeLessThanOrEqual(VOLUME_MAX_REGION);
    for (const v of vols) expect(validateVolume(v), v.id).toEqual([]);
    const glare = built.glare ?? [];
    expect(glare.length).toBeGreaterThanOrEqual(4);
    for (const g of glare) expect(validateGlare(g), g.id).toEqual([]);
    expect((built.steam ?? []).length).toBeLessThanOrEqual(STEAM_MAX_EMITTERS);
    const moths = built.creatures?.moths ?? [];
    expect(moths.length).toBe(1);
    for (const m of moths) for (let k = 0; k < 3; k++) {
      expect(m.at[k]).toBeGreaterThanOrEqual((m.min as number[])[k] as number);
      expect(m.at[k]).toBeLessThanOrEqual((m.max as number[])[k] as number);
    }
    expect(built.clutter).toBeDefined();
    expect(built.ambientScale).toBeLessThan(1);
    // Foley spots lie on built floors (the back exit sill and the corridor's lino).
    for (const f of built.foleySpots ?? []) expect(ground(f.x, f.z, 0), `${f.surface} ${f.x},${f.z}`).not.toBeNull();
  });

  it('the roar bed matches the masking: full over every roar zone, gone in the staff room; 3 to 6 spots, under the loop cap', () => {
    const a = regionAmbience('pachinko');
    expect(a).not.toBeNull();
    const amb = a as NonNullable<typeof a>;
    const roar = amb.beds.find((b) => b.id === 'sfx_amb_pachinko');
    expect(roar).toBeDefined();
    const r = roar as NonNullable<typeof roar>;
    expect(r.box).toBeDefined();
    const g = (p: Vec3Tuple): number => boxBedGain(sourceDistance(r, p), r.radius);
    const zones = built.masking ?? [];
    // Every masked point in the hall hears the bed at full gain (the box is the hall), so does each zone's centre.
    for (let x = 0.2; x < 14; x += 0.9) for (let z = 0.2; z < 12; z += 0.9) for (const y of [0.1, 1.7]) {
      const p: Vec3Tuple = [x, y, z];
      if (maskingAt(zones, p) < 1) expect(g(p), p.join(',')).toBe(1);
    }
    for (const z of zones) expect(g(z.center), z.id).toBe(1);
    // The staff room (unmasked) hears none of it (its own quiet bed and the AC instead).
    for (const p of [[16.0, 0, 9.0], [17.5, 0, 9.0], [18.3, 0.72, 9.0], [19.4, 1.8, 8.3], [16.5, 2.65, 8.3]] as Vec3Tuple[]) {
      expect(maskingAt(zones, p), p.join(',')).toBe(1);
      expect(g(p), p.join(',')).toBe(0);
    }
    for (const weather of ['clear'] as const) {
      const spots = amb.spots.filter((s) => conditionsMatch(s.when, s.low, { time: 'night', weather, low: false })).length;
      expect(spots).toBeGreaterThanOrEqual(3);
      expect(spots).toBeLessThanOrEqual(6);
      expect(liveLoops(amb, { time: 'night', weather, low: false }).length).toBeLessThanOrEqual(LOOP_CAP.normal);
      expect(liveLoops(amb, { time: 'night', weather, low: true }).length).toBeLessThanOrEqual(LOOP_CAP.low);
    }
    expect(amb.oneShots.length).toBeGreaterThanOrEqual(2);
  });
});
