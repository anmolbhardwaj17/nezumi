import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { CONNECTORS, connectorFor } from '../../connectors/defs';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { culvertLength, FACILITY_HARBOR_ANCHORS } from '../connectors/facilityHarborLayout';
import { connFacilityHarbor } from '../connectors/facilityHarbor';
import { harbor } from './index';
import { lineLength } from '../../../systems/balance';
import { gustAt, shelterAt } from '../../../systems/gusts';
import { BOAT_RUN, BoatRun, boatPullAt, gangwayLiftAt, ropeSlipAt } from './boatDeparture';
import { BOAT, BOLLARD, DOCK, DOCK_GUSTS, DOCK_SHELTERS, ROPE, ROW_1, ROW_2, SEA_KILL, WIND } from './docksLayout';
import { BUILT_ANCHOR_IDS, FLOODS, HARBOR_ANCHORS, HARBOR_BALANCE, harborBalance, HARBOR_POLES, PALLET, RAIL, ROUTES, STAIR, STUB_ANCHOR_IDS, type RouteLeg } from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  await initNav();
  built = await harbor.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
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
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'harbor')?.notes ?? '';

describe('harbor (P6-021): anchors, stubs, links', () => {
  it('defines every regions.json anchor; the stubs are listed with their reason in the note; the alley reverb', () => {
    const def = REGION_DEFS['harbor'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...STUB_ANCHOR_IDS, ...BUILT_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    const note = NOTE();
    for (const id of STUB_ANCHOR_IDS) expect(note, id).toContain(id);
    expect(note).toContain('P6-021');
    expect(built.reverb).toBe('alley');
    expect(built.links ?? []).toEqual([]);
  });

  it('every anchor (built, helpers and the stubs) stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(HARBOR_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
    for (const h of built.hideSpots ?? []) {
      const g = ground(h.pos[0], h.pos[2], h.pos[1]);
      expect(Math.abs((g as number) - h.pos[1]), h.id).toBeLessThan(0.012);
    }
  });

  it('the link to the facility is the connector: it fires in the culvert mouth, 1.5 m from where a rat arrives', () => {
    const r = connectorFor('harbor', 'facility_gate');
    expect(r?.def.id).toBe('conn_facility_harbor');
    expect(r?.to.region).toBe('kujo_facility');
    expect(connectorFor('kujo_facility', 'loading_dock')?.to.via).toBe('facility_gate');
    expect(built.linkAt?.['facility_gate']).toBe('gate_mouth');
    expect(horiz(HARBOR_ANCHORS['gate_mouth']?.pos as Vec3Tuple, HARBOR_ANCHORS['facility_gate']?.pos as Vec3Tuple)).toBeGreaterThan((built.linkRadius?.['facility_gate'] ?? 0) + 0.5);
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a jump rises 0.45 m at most; nothing over 0.86 m but by a lift. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0 };
const LIFTS = new Set<RouteLeg['move']>(['balance', 'pole']);

describe('harbor routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      expect(horiz((legs[0] as RouteLeg).from, HARBOR_ANCHORS[r.from]?.pos as Vec3Tuple)).toBeLessThan(0.05);
      expect(horiz((legs[legs.length - 1] as RouteLeg).to, HARBOR_ANCHORS[r.to]?.pos as Vec3Tuple)).toBeLessThan(0.05);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        // A drop starts just past an edge (in the air) and a pole's foot stands beside the pipe: their other end is on a floor. A pole's top is the rail's.
        const ends: Vec3Tuple[] = l.move === 'drop' ? [l.to] : l.move === 'pole' ? [l.from] : l.move === 'balance' ? [] : [l.from, l.to];
        for (const p of ends) {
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
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.02);
          expect(horiz(p.to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.8);
        }
      }
      const moves = new Set(legs.map((l) => l.move).filter((m) => m !== 'walk' && m !== 'sneak' && m !== 'sprint'));
      expect(moves.size, `${r.id} moves ${[...moves].join(', ')}`).toBeGreaterThanOrEqual(2);
      const note = NOTE();
      expect(note).toContain(r.name);
      for (const a of [r.from, r.to, ...r.via]) expect(note, a).toContain(a);
      for (const m of moves) expect(note, m).toContain(m);
    });
  }

  it('C and D share their ends (a real choice): C on steel in the wind, D out of it until the rope', () => {
    expect([ROUTES.C.from, ROUTES.C.to]).toEqual([ROUTES.D.from, ROUTES.D.to]);
    expect(ROUTES.C.to).toBe('kujo_boat');
    const top = ROUTES.C.legs.filter((l) => l.to[1] > 2.5);
    expect(top.length).toBeGreaterThan(2);
    expect(top.every((l) => l.surface === 'metal')).toBe(true);
    // The tops are out in the wind; the floor legs of D sit in shelters.
    const zones = [...DOCK_GUSTS];
    const sheltered = (p: Vec3Tuple): boolean => zones.some((z) => shelterAt(z, p) !== null);
    for (const a of ['c_gap_w', 'c_gap_e', 'c_tops_end']) expect(sheltered(HARBOR_ANCHORS[a]?.pos as Vec3Tuple), a).toBe(false);
    for (const a of ['dock_door', 'd_lee', 'd_row']) expect(sheltered(HARBOR_ANCHORS[a]?.pos as Vec3Tuple), a).toBe(true);
    expect(ROW_2.x0 - ROW_1.x1).toBeLessThanOrEqual(1.0);
  });

  it('A and B share their ends (a real choice): A on wood and cloth, B on steel; both clear a guard (2 m or more)', () => {
    expect([ROUTES.A.from, ROUTES.A.to]).toEqual([ROUTES.B.from, ROUTES.B.to]);
    const high = (id: 'A' | 'B'): RouteLeg[] => ROUTES[id].legs.filter((l) => l.to[1] > 1.9);
    expect(high('A').every((l) => l.surface !== 'metal')).toBe(true);
    expect(high('B').filter((l) => l.surface === 'metal').length).toBe(high('B').length);
    expect(Math.max(...ROUTES.A.legs.map((l) => l.to[1]))).toBeGreaterThanOrEqual(2);
    expect(RAIL.gap[1] - RAIL.gap[0]).toBeLessThanOrEqual(2.1);
  });

  it('the stair is real pallets: every column a whole number of pallets, each 0.4 m over the last', () => {
    STAIR.forEach((s, i) => {
      expect(s.top).toBeCloseTo(0.4 * (i + 1), 5);
      expect(Math.abs(s.top / PALLET.h - Math.round(s.top / PALLET.h))).toBeLessThan(1e-3);
    });
  });

  it('a band ends on the loads, its top at their tops; the poles run up from a floor to the rail', () => {
    for (const l of HARBOR_BALANCE) {
      for (const p of l.points) {
        const top = p[1] + l.radius;
        expect(top).toBeCloseTo(2.0, 5);
      }
    }
    const mast = HARBOR_POLES.find((p) => p.id === 'fork_mast');
    const riser = HARBOR_POLES.find((p) => p.id === 'riser');
    expect(mast?.exit?.[1]).toBe(RAIL.top);
    expect((riser?.top[1] ?? 0) - RAIL.top).toBeGreaterThan(0);
    expect((riser?.foot[0] ?? 0) - RAIL.x1).toBeCloseTo(0.075, 3);
  });
});

describe('harbor docks (P6-024): ropes, boat, wind, sea', () => {
  const lines = harborBalance();
  const rope = (id: string): (typeof lines)[number] => lines.find((l) => l.id === id) as (typeof lines)[number];

  it('each mooring rope runs 25 to 35 degrees from a bollard head up to the rail, at the pole speed, swaying 0.05 m with the boat', () => {
    for (const id of ['mooring_rope_a', 'mooring_rope_b']) {
      const l = rope(id);
      const [a, b] = l.points as [Vec3Tuple, Vec3Tuple];
      const deg = (Math.atan2(b[1] - a[1], horiz(a, b)) * 180) / Math.PI;
      expect(deg, id).toBeGreaterThanOrEqual(25);
      expect(deg, id).toBeLessThanOrEqual(35);
      expect(a[1] + l.radius).toBeCloseTo(BOLLARD.top, 5);
      expect(b[1] + l.radius).toBeCloseTo(BOAT.rail, 5);
      expect(l.maxSpeed).toBe(0.55);
      expect(l.slack).toBe(ROPE.sway);
      expect(l.moored).toBe(true);
      // The wind crosses the rope (the gust's lean and tip meter need it): at least half of it.
      const d = [b[0] - a[0], b[2] - a[2]] as const;
      expect(Math.abs(d[0] * WIND[1] - d[1] * WIND[0]) / Math.hypot(d[0], d[1]), id).toBeGreaterThan(0.5);
      // A build makes its own line objects: a slipped rope never outlives the region.
      expect(harborBalance().find((x) => x.id === id)).not.toBe(l);
      expect(lineLength(l)).toBeGreaterThan(2.5);
    }
  });

  it('the stern rail stands 1.2 m off the dock lip, a hop up from the deck; every rope top stands on a corner block', () => {
    expect(BOAT.stern - DOCK.lip).toBeCloseTo(1.2, 5);
    expect(BOAT.rail - BOAT.deck).toBeLessThanOrEqual(0.45);
    for (const a of ['rail_a', 'rail_b']) {
      const p = HARBOR_ANCHORS[a]?.pos as Vec3Tuple;
      expect(Math.abs((ground(p[0], p[2], p[1]) as number) - BOAT.rail), a).toBeLessThan(0.012);
    }
    expect(Math.abs((ground(BOAT.x, 30, BOAT.deck) as number) - BOAT.deck)).toBeLessThan(0.012);
  });

  it('the gangway is a ramp from the dock to the deck: walkable all the way', () => {
    const x = (BOAT.gangway[0] + BOAT.gangway[1]) / 2;
    for (let z = 25.7; z < 28.1; z += 0.3) {
      const y = ((z - 25.5) / 2.7) * BOAT.deck;
      const g = physics.groundHeight(x, z, y + 0.2);
      expect(g, `z ${z}`).not.toBeNull();
      expect(Math.abs((g as number) - y), `z ${z} ground ${g}`).toBeLessThan(0.06);
    }
  });

  it('the sea past the lip is a knock out; the dock under the lip is not', () => {
    expect(built.killVolumes).toEqual([{ min: SEA_KILL.min, max: SEA_KILL.max }]);
    expect(SEA_KILL.min[2]).toBeGreaterThan(DOCK.lip);
    expect(SEA_KILL.max[1]).toBeLessThan(0);
    expect(ground(30, DOCK.lip + 0.1, 0)).toBeNull();
    expect(ground(30, DOCK.lip - 0.05, 0)).not.toBeNull();
  });

  it('typhoon zones only in the storm, one schedule; a shelter has no push, the open dock does, the rope is in the wind', async () => {
    expect(built.gusts ?? []).toEqual([]);
    const storm = await harbor.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'storm', era: 'present' });
    try {
      expect((storm.gusts ?? []).map((z) => z.id).sort()).toEqual(['dock_lip', 'dock_rows']);
      const [a, b] = DOCK_GUSTS as [(typeof DOCK_GUSTS)[number], (typeof DOCK_GUSTS)[number]];
      expect(a.seed).toBe(b.seed);
      for (const z of DOCK_GUSTS) expect(z.typhoon).toBeDefined();
      expect(DOCK_SHELTERS.length).toBeGreaterThanOrEqual(6);
      // A moment inside a push (the schedule is the zone's own), found by walking the clock.
      let t = 0;
      const open: Vec3Tuple = [45, 0, 25];
      while (t < 60 && (gustAt(DOCK_GUSTS, open, t)?.level ?? 0) < 0.99) t += 0.05;
      expect(gustAt(DOCK_GUSTS, open, t)?.level).toBeGreaterThan(0.9);
      expect(gustAt(DOCK_GUSTS, open, t)?.push[1]).toBeCloseTo(1.2, 3);
      expect(gustAt(DOCK_GUSTS, HARBOR_ANCHORS['d_row']?.pos as Vec3Tuple, t)?.shelter).toBe('lee_row_1');
      expect(gustAt(DOCK_GUSTS, [42.5, 1.2, 27.5], t)?.level).toBeGreaterThan(0.9);
      // P7-331: dock_e draws weaker on the soaked night dock; the stealth gem keeps its full candela (the storm registers after).
      const dockE = storm.root.getObjectByName('flood_dock_e') as THREE.SpotLight;
      const cd = FLOODS.find((f) => f.id === 'dock_e')?.cd ?? 0;
      expect(dockE.userData['stealthIntensity']).toBe(cd);
      expect(dockE.intensity).toBeLessThan(cd * 0.5);
      expect((storm.root.getObjectByName('flood_crane') as THREE.SpotLight).userData['stealthIntensity']).toBe(FLOODS.find((f) => f.id === 'crane')?.cd);
      // The clear night draws dock_e at its candela.
      expect((built.root.getObjectByName('flood_dock_e') as THREE.SpotLight).intensity).toBe(cd);
    } finally {
      storm.dispose();
    }
  });

  it('the boat pulls 3 m off in 6 s, the ropes slip at the order, the gangway comes up first', () => {
    expect(boatPullAt(0)).toBe(0);
    expect(boatPullAt(BOAT_RUN.over)).toBeCloseTo(3, 6);
    expect(boatPullAt(100)).toBeCloseTo(3, 6);
    expect(gangwayLiftAt(BOAT_RUN.lift)).toBeCloseTo(1, 6);
    expect(ropeSlipAt(BOAT_RUN.slip)).toBeCloseTo(1, 6);
    const r = new BoatRun();
    expect(r.raiseGangway().map((e) => e.phase)).toEqual(['gangway_up']);
    expect(r.raiseGangway()).toEqual([]);
    expect(r.depart().map((e) => e.phase)).toEqual(['depart', 'ropes_slip']);
    expect(r.depart()).toEqual([]);
    const seen: string[] = [];
    for (let i = 0; i < 400; i++) seen.push(...r.step(1 / 60).map((e) => e.phase));
    expect(seen).toEqual(['gone']);
    expect(r.pull).toBeCloseTo(3, 6);
    r.reset();
    expect(r.pull).toBe(0);
    expect(r.departing).toBe(false);
  });
});

describe('harbor: the human navmesh', () => {
  it('a human walks the lane, from the west door to the dock door', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).toBeTruthy();
    const way = nav.findPath(HARBOR_ANCHORS['lane_w']?.pos as Vec3Tuple, HARBOR_ANCHORS['warehouse_door']?.pos as Vec3Tuple);
    expect((way ?? []).length).toBeGreaterThan(1);
    // P6-024: the staff's lanes: the floor's two men, and the dock's Kujo man out through the door.
    for (const [a, b] of [['lane_door', 'lane_s'], ['lane_dock_w', 'lane_dock_e'], ['warehouse_door', 'lane_dock_e']] as const) {
      expect((nav.findPath(HARBOR_ANCHORS[a]?.pos as Vec3Tuple, HARBOR_ANCHORS[b]?.pos as Vec3Tuple) ?? []).length, `${a} to ${b}`).toBeGreaterThan(1);
    }
    nav.dispose();
  });
});

describe('conn_facility_harbor (P6-021): the trip', () => {
  it('a 13 to 15 m culvert (a 10 to 20 s walk at 1.1 m/s), floor only: no pole, line, cord or squeeze for the line; every anchor on its floor', async () => {
    const L = culvertLength();
    expect(L / 1.1).toBeGreaterThan(10.5);
    expect(L / 1.1).toBeLessThan(19);
    const c = await connFacilityHarbor.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'storm', era: 'present' });
    const p = new PhysicsWorld();
    p.addStatics(c.colliders);
    p.step();
    try {
      expect(c.poles ?? []).toEqual([]);
      expect(c.balanceLines ?? []).toEqual([]);
      expect(c.swingCords ?? []).toEqual([]);
      expect(c.squeezeGaps ?? []).toEqual([]);
      const def = CONNECTORS.find((d) => d.id === 'conn_facility_harbor');
      expect(def).toBeDefined();
      for (const e of def?.ends ?? []) for (const n of [e.spawn, e.short, e.exit]) expect(c.anchors[n], n).toBeDefined();
      for (const [n, a] of Object.entries(FACILITY_HARBOR_ANCHORS())) {
        const g = p.groundHeight(a.pos[0], a.pos[2], 0.12);
        expect(g, n).not.toBeNull();
        expect(Math.abs(g as number), n).toBeLessThan(0.012);
      }
    } finally {
      p.dispose();
      c.dispose();
    }
  });
});
