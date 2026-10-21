import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { PlayerSystem } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { DOBU } from '../../../actors/dobu/tuning';
import { PropWorld } from '../../../systems/props';
import { maskingAt } from '../../../actors/ai/hearing';
import { TRAIN_FACTOR } from '../../../systems/noiseWindows';
import { RatGrid } from '../../nav/ratGrid';
import { isKnownWord } from '../../signage/words';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { gadoshita, GADOSHITA_SIGNS } from './index';
import { COUNTER, CORD, DECK_A, GADOSHITA_ANCHORS, GADOSHITA_ANCHOR_IDS, GIRDER, PILLAR, PILLARS, ROUTES, STAIR, stairCol, SWING_GAP, type RouteLeg } from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await gadoshita.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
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
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'gadoshita')?.notes ?? '';

describe('gadoshita (P3-026): anchors and links', () => {
  it('defines every regions.json anchor (and the main anchors are the listed ones)', () => {
    const def = REGION_DEFS['gadoshita'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...GADOSHITA_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
  });

  it('every anchor stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(GADOSHITA_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('links west_arch to the arcade (shotengai.east_exit links back); the east arch keeps the konbini link in regions.json only', () => {
    expect(built.links).toEqual([{ to: 'shotengai', via: 'west_arch' }]);
    expect(REGION_DEFS['shotengai']?.links.some((l) => l.to === 'gadoshita' && l.via === 'east_exit')).toBe(true);
    expect(REGION_DEFS['gadoshita']?.links.some((l) => l.to === 'konbini' && l.via === 'east_arch')).toBe(true);
    expect(built.reverb).toBe('arcade');
  });

  it('the east arch is shut: no way past the shutter', () => {
    const a = GADOSHITA_ANCHORS['east_arch']?.pos as Vec3Tuple;
    const hit = physics.raycastWorld({ x: a[0], y: 0.3, z: a[2] }, { x: 1, y: 0, z: 0 }, 2, true);
    expect(hit).not.toBeNull();
    expect(hit?.toi ?? 9).toBeLessThan(1.0);
  });

  it('every sign line is a word from the signage word list', () => {
    for (const s of GADOSHITA_SIGNS) for (const line of s.spec.lines) expect(isKnownWord(line), `${s.id}: ${line}`).toBe(true);
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a single jump 0.45 m, a double jump 0.72 m, 0.86 m at most. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, double_jump: 0.72, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0 };
const LIFTS = new Set<RouteLeg['move']>(['pole', 'mantle', 'balance', 'swing']);

describe('gadoshita routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      const from = GADOSHITA_ANCHORS[r.from]?.pos as Vec3Tuple;
      const to = GADOSHITA_ANCHORS[r.to]?.pos as Vec3Tuple;
      expect(horiz(first.from, from)).toBeLessThan(0.05);
      expect(horiz(last.to, to)).toBeLessThan(0.05);
      expect(Math.abs(last.to[1] - to[1])).toBeLessThan(0.01);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        if (l.move !== 'pole' && l.move !== 'mantle') {
          const g0 = ground(l.from[0], l.from[2], l.from[1]);
          expect(g0, `${where}: from`).not.toBeNull();
          expect(Math.abs((g0 as number) - l.from[1]), `${where}: from ground ${g0}`).toBeLessThan(0.012);
        }
        if (l.move !== 'pole') {
          const g1 = ground(l.to[0], l.to[2], l.to[1]);
          expect(g1, `${where}: to`).not.toBeNull();
          expect(Math.abs((g1 as number) - l.to[1]), `${where}: to ground ${g1}`).toBeLessThan(0.012);
        }
        const rise = l.to[1] - l.from[1];
        if (!LIFTS.has(l.move)) {
          const max = RISE_MAX[l.move] ?? 0;
          expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual(max + 1e-9);
          // Nothing over 0.86 m from a flat floor without a climb, a pole, a balance line or a swing.
          expect(rise, where).toBeLessThanOrEqual(0.86);
        }
        if (l.move === 'jump' || l.move === 'double_jump') expect(horiz(l.from, l.to), `${where}: jump gap`).toBeLessThanOrEqual(2.1);
        // Falls never hurt (above 2.5 m).
        if (l.move === 'drop' || l.move === 'swing') expect(-rise, where).toBeLessThan(2.5);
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
    });
  }

  it('A is the quiet one (no steel under the paws, two balance lines), B the loud one (the steel girder, the cord swing)', () => {
    expect(ROUTES.A.kind).toBe('quiet');
    expect(ROUTES.A.legs.every((l) => l.surface !== 'metal')).toBe(true);
    expect(ROUTES.A.legs.filter((l) => l.move === 'balance').length).toBe(2);
    expect(ROUTES.B.kind).toBe('loud');
    const girder = ROUTES.B.legs.find((l) => l.move === 'balance');
    expect(girder?.surface).toBe('metal');
    expect(built.balanceLines?.find((b) => b.id === 'steel_girder')?.surface).toBe('metal');
    expect(ROUTES.B.legs.some((l) => l.move === 'swing')).toBe(true);
    expect(ROUTES.B.legs.some((l) => l.move === 'pole')).toBe(true);
  });

  it('the swing gap is 2 m, the cord hangs 0.6 m out from deck A, its arc is clear of every collider', () => {
    expect(SWING_GAP).toBeCloseTo(2.0, 6);
    expect(CORD.pivot[0] - DECK_A.x1).toBeCloseTo(0.6, 6);
    // Nothing solid along the swing's plane from the pivot down a 0.66 m pendulum, 70 degrees each way.
    const [px, py, pz] = CORD.pivot;
    for (let a = -70; a <= 70; a += 10) {
      const t = (a * Math.PI) / 180;
      const p = { x: px + Math.sin(t) * 0.66, y: py - Math.cos(t) * 0.66, z: pz };
      const g = ground(p.x, p.z, p.y);
      expect(g === null || g < p.y - 0.1, `${a}: ground ${g} under ${p.y}`).toBe(true);
    }
  });

  it('the stair steps are 0.31 m and lead onto the wire at the top column; the girder line top is the seats top', () => {
    for (let k = 0; k < STAIR.cols; k++) expect(stairCol(k).top - (k > 0 ? stairCol(k - 1).top : 0)).toBeGreaterThan(DOBU.move.hopUp + 0.04);
    const wire = built.balanceLines?.find((b) => b.id === 'lantern_wire');
    const p0 = wire?.points[0] as Vec3Tuple;
    expect(Math.abs(p0[1] + (wire?.radius ?? 0) - stairCol(STAIR.cols - 1).top)).toBeLessThan(0.02);
    const g = built.balanceLines?.find((b) => b.id === 'steel_girder');
    expect(((g?.points[0] as Vec3Tuple)[1] + (g?.radius ?? 0))).toBeCloseTo(GIRDER.top, 6);
  });
});

describe('gadoshita: the train, the hazards, the rivals, the salarymen', () => {
  it('the train masks the whole lane at 0.2 only in its windows, the shake reaches the bottles by the pillars', () => {
    const zones = built.masking ?? [];
    expect(zones.length).toBe(1);
    const z = zones[0];
    expect(z?.schedule).toBeDefined();
    expect(z?.factor).toBe(TRAIN_FACTOR);
    const s = z?.schedule;
    const inWindow = (s?.first ?? s?.period ?? 45) + 1;
    for (let x = 0.3; x < 24; x += 1.5) for (let zz = 0.3; zz < 6; zz += 1.4) for (const y of [0, 2.3]) {
      expect(maskingAt(zones, [x, y, zz], inWindow), `${x},${zz}`).toBe(TRAIN_FACTOR);
      expect(maskingAt(zones, [x, y, zz], 5)).toBe(1);
    }
    const shake = (z as { shake?: { pillars: Vec3Tuple[]; reach?: number } }).shake;
    expect(shake?.pillars.length).toBe(PILLARS.length);
    const loose = (built.props ?? []).filter((p) => p.shakeable);
    expect(loose.length).toBeGreaterThanOrEqual(3);
    for (const p of loose) expect(Math.min(...PILLARS.map((q) => Math.hypot(p.pos[0] - q.x, p.pos[2] - PILLAR.z))), p.id).toBeLessThanOrEqual(shake?.reach ?? 1);
  });

  it('the grill and the charcoal box are heat zones, the grill smoke covers the wire start', () => {
    expect((built.heatZones ?? []).map((h) => h.id)).toEqual(['yakitori_grill_heat', 'charcoal_box_heat']);
    const vols = built.smokeVolumes ?? [];
    expect(vols.length).toBe(2);
    const inside = (p: Vec3Tuple): boolean => vols.some((s) => ((p[0] - s.pos[0]) / s.radii[0]) ** 2 + ((p[1] - s.pos[1]) / s.radii[1]) ** 2 + ((p[2] - s.pos[2]) / s.radii[2]) ** 2 <= 1);
    // Over the coals, and the wire from its tie at the post past the stair top (route A, the quiet one).
    for (const p of [[7.1, 1.2, 4.75], [8.0, 1.62, 4.85], [8.4, 1.62, 4.85], [8.9, 1.65, 4.85]] as Vec3Tuple[]) expect(inside(p), p.join(',')).toBe(true);
    // No route leg stands in a heat zone.
    for (const r of Object.values(ROUTES))
      for (const l of r.legs)
        for (const h of built.heatZones ?? [])
          for (const p of [l.from, l.to]) expect(p[0] >= h.min[0] && p[0] <= h.max[0] && p[1] >= h.min[1] && p[1] <= h.max[1] && p[2] >= h.min[2] && p[2] <= h.max[2], `${r.id} ${l.note} in ${h.id}`).toBe(false);
  });

  it('neither route is open to Dobu-kai rats: the crates are over their hop, every route top is off their grid', () => {
    const nav = built.ratNav;
    expect(nav).toBeDefined();
    const b = nav as NonNullable<typeof nav>;
    const grid = RatGrid.fromPhysics(physics, { min: b.min, max: b.max, cell: DOBU.nav.cell }, { floorY: 0, top: DOBU.nav.top, radius: DOBU.body.radius * 0.9, lift: 0.04, gaps: [], lines: built.balanceLines ?? [], stepRoom: DOBU.move.hopUp, bodyHeight: DOBU.body.height * 1.2 });
    const rules = { step: DOBU.move.step, hopUp: DOBU.move.hopUp, drop: DOBU.move.drop, squeeze: false };
    const floor: Vec3Tuple = [8.4, 0, 2.6];
    expect(grid.findPath(floor, [14.0, 0, 3.6], rules).found).toBe(true);
    expect(grid.connected(floor, [8.4, stairCol(0).top, 3.2], rules)).toBe(false);
    // Everything else either route needs is over the grid's top (0.6 m): the wire, the rod, the counter, the seats, the girder.
    for (const r of Object.values(ROUTES)) for (const l of r.legs) if (l.to[1] > 0.05) expect(l.to[1] > DOBU.nav.top || l.move === 'jump', `${r.id} ${l.note}`).toBe(true);
    expect(COUNTER.top).toBeGreaterThan(DOBU.nav.top);
  });

  it('two salarymen sit on the drunk bench as ambient humans', () => {
    const a = built.actors ?? [];
    expect(a.length).toBe(2);
    for (const s of a) {
      expect('ambient' in s && s.ambient).toBe(true);
      expect('seat' in s && s.seat).toBeTruthy();
    }
  });
});

describe('gadoshita: route B headless (the cord swing onto the counter)', () => {
  it('a sprint jump off deck A takes the lantern cord, pumped 2 s and let go at the forward peak it lands on the izakaya counter', async () => {
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(physics, bus, new THREE.Group());
    const vctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], swingCords: built.swingCords ?? [], squeezeGaps: [], gnawables: [], interactables: [], props };
    const player = new PlayerSystem(physics, input, [DECK_A.x0 + 0.1, DECK_A.top, GIRDER.z], Math.PI / 2, 'haru', vctx);
    const tick = (each?: () => void): void => {
      each?.();
      input.poll(1 / 60);
      player.preStep(1 / 60);
      physics.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
    };
    const stick = (wx: number, wz: number): [number, number] => {
      const c = player.rig.moveBase;
      return [wx * -Math.cos(c) + wz * Math.sin(c), wx * Math.sin(c) + wz * Math.cos(c)];
    };
    const snap = (): ReturnType<PlayerSystem['snapshot']> => player.snapshot();
    for (let i = 0; i < 40; i++) tick();
    // Sprint east along deck A, jump at its end.
    let jumped = false;
    for (let i = 0; i < 300 && player.swingInfo() === null; i++) {
      tick(() => {
        const p = snap().pos;
        input.inject('move', stick(1, (GIRDER.z - p[2]) * 3));
        input.inject('sprint', true);
        if (!jumped && p[0] >= DECK_A.x1 - 0.12) {
          input.inject('jump', true);
          jumped = true;
        }
      });
    }
    input.inject('sprint', false);
    input.inject('jump', false);
    expect(player.swingInfo(), `modes ${modes.join(' ')} at ${snap().pos.map((n) => n.toFixed(2))}`).not.toBeNull();
    let lastW = 0;
    let released = false;
    let t = 0;
    for (let i = 0; i < 600 && !released; i++) {
      tick(() => {
        t += 1 / 60;
        const sw = player.swingInfo();
        if (!sw) return;
        const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
        if (t >= 2.0 && peak) {
          input.inject('move', [0, 0]);
          input.inject('jump', true);
          released = true;
          return;
        }
        const sg = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
        input.inject('move', stick(Math.sin(sw.yaw) * sg, Math.cos(sw.yaw) * sg));
        lastW = sw.omega;
      });
    }
    expect(released, modes.join(' ')).toBe(true);
    for (let i = 0; i < 10; i++) tick();
    input.inject('jump', false);
    for (let i = 0; i < 300 && !(snap().mode === 'ground' && snap().grounded); i++) tick();
    for (let i = 0; i < 40; i++) tick();
    const land = snap().pos;
    const where = `landed at ${land.map((n) => n.toFixed(3))} modes ${modes.join(' ')}`;
    expect(land[1], where).toBeCloseTo(COUNTER.top, 2);
    expect(land[0], where).toBeGreaterThan(COUNTER.x0 + 0.1);
    expect(land[0], where).toBeLessThan(COUNTER.x1);
    expect(land[2], where).toBeGreaterThan(COUNTER.z0 + 0.05);
    expect(land[2], where).toBeLessThan(COUNTER.z1 - 0.05);
    expect(snap().knockedOut ?? false, where).toBe(false);
  });
});

describe('gadoshita (P3-027): the look and sound pass data', () => {
  it('every collider has a foley surface; the foley spots sit on the lane floor', () => {
    const none = built.colliders.filter((c) => !c.surface).map((c) => c.tag ?? '?');
    expect(none, none.join(', ')).toEqual([]);
    expect((built.foleySpots ?? []).length).toBeGreaterThanOrEqual(1);
    for (const f of built.foleySpots ?? []) expect(ground(f.x, f.z, 0.05), `${f.x},${f.z}`).toBeCloseTo(0, 2);
  });

  it('the gem reads the ambient at 0.6 of an indoor room (set with the lamps), the region carries its look data', () => {
    expect(built.ambientScale).toBe(0.6);
    expect(built.reverb).toBe('arcade');
    expect(built.bakeLook).toBeDefined();
    expect((built.volumes ?? []).length).toBeGreaterThanOrEqual(4);
    expect((built.volumes ?? []).length).toBeLessThanOrEqual(8);
    expect((built.glare ?? []).length).toBeGreaterThanOrEqual(3);
    expect((built.steam ?? []).length).toBeGreaterThanOrEqual(3);
    expect(built.wind).toBeDefined();
    expect(built.clutter).toBeDefined();
    expect((built.creatures?.moths ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('the drawn smoke never reaches the steel girder (the haze has no depth: it drew over the girder face as a pale box)', () => {
    for (const s of built.smokeVolumes ?? []) {
      const inZ = Math.abs(s.pos[2] - GIRDER.z) < s.radii[2] + 0.05;
      const inX = s.pos[0] + s.radii[0] > GIRDER.x0 && s.pos[0] - s.radii[0] < GIRDER.x1;
      if (inZ && inX) expect(s.pos[1] + s.radii[1], s.id).toBeLessThan(GIRDER.top - 0.3);
    }
  });

  it('the raised grill draws no floor glow (it floated under the trough); the charcoal box on the floor keeps its own', () => {
    const z = new Map((built.heatZones ?? []).map((h) => [h.id, h]));
    expect(z.get('yakitori_grill_heat')?.floorGlow).toBe(false);
    expect(z.get('charcoal_box_heat')?.floorGlow ?? true).toBe(true);
  });
});
