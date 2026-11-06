import * as fs from 'node:fs';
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
import { BUILT_ANCHOR_IDS, HARBOR_ANCHORS, HARBOR_BALANCE, HARBOR_HIDE_SPOTS, HARBOR_POLES, PALLET, RAIL, ROUTES, STAIR, STUB_ANCHOR_IDS, type RouteLeg } from './layout';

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
    for (const h of HARBOR_HIDE_SPOTS) {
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

describe('harbor: the human navmesh', () => {
  it('a human walks the lane, from the west door to the dock door', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).toBeTruthy();
    const way = nav.findPath(HARBOR_ANCHORS['lane_w']?.pos as Vec3Tuple, HARBOR_ANCHORS['warehouse_door']?.pos as Vec3Tuple);
    expect((way ?? []).length).toBeGreaterThan(1);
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
