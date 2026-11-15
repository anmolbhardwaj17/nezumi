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
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { coveredBy, type CoverBox } from '../koban/coverage';
import { KUJO_BAKE_BUDGET, KUJO_LOOK, kujoFacility } from './index';
import {
  BELT,
  BUILT_ANCHOR_IDS,
  CONSOLE,
  DOCK_POSTS,
  EVAC_ROUTE,
  FRONT_DOOR,
  GUARD,
  HALL_DOOR,
  HATCH,
  HOSE,
  KUJO_ANCHORS,
  KUJO_CAMERAS,
  KUJO_HIDE_SPOTS,
  CAGES,
  DOCK_DOOR,
  MONITORS,
  SKYLIGHTS,
  RACK_TOP,
  ROUTES,
  STAND_POLE,
  STUB_ANCHOR_IDS,
  TRAY_E,
  TRUNK,
  TRUNK_Z,
  W_LG,
  cctvDrawnFrom,
  type RouteLeg,
} from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;
let boxes: CoverBox[];

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await kujoFacility.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
  boxes = built.colliders.flatMap((c) => (c.shape === 'box' && !c.rot && c.tag !== 'roof' && !(c.tag ?? '').startsWith('floor') ? [{ min: [c.pos[0] - c.half[0], c.pos[1] - c.half[1], c.pos[2] - c.half[2]] as Vec3Tuple, max: [c.pos[0] + c.half[0], c.pos[1] + c.half[1], c.pos[2] + c.half[2]] as Vec3Tuple }] : []));
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'kujo_facility')?.notes ?? '';
const anchor = (n: string): Vec3Tuple => KUJO_ANCHORS[n]?.pos as Vec3Tuple;
const cams = KUJO_CAMERAS.map((c) => ({ id: c.id, lens: c.lens, yaw: c.yaw, sweepDeg: c.sweepDeg }));
const cover = (p: Vec3Tuple): string[] => coveredBy(cams, p, boxes);

describe('kujo_facility (P6-015): anchors, stubs, links', () => {
  it('defines every regions.json anchor; the part 2 ones are the stubs and the note names them; the vault reverb, indoor', () => {
    const def = REGION_DEFS['kujo_facility'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...STUB_ANCHOR_IDS, ...BUILT_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    for (const id of BUILT_ANCHOR_IDS) expect(STUB_ANCHOR_IDS as readonly string[], id).not.toContain(id);
    const note = NOTE();
    for (const id of STUB_ANCHOR_IDS) expect(note, id).toContain(id);
    expect(note).toContain('P6-020');
    expect(built.reverb).toBe('vault');
    expect(built.indoor).toBe(true);
    // The harbor link comes from regions.json, fires at the lip; no stub is left, the connector is P6-021's.
    expect(STUB_ANCHOR_IDS).toEqual([]);
    expect(built.links ?? []).toEqual([]);
    expect(def?.links.some((l) => l.to === 'harbor' && l.via === 'loading_dock')).toBe(true);
    expect(built.linkAt?.['loading_dock']).toBe('dock_lip');
    expect(built.anchors['dock_lip']).toBeDefined();
  });

  it('every anchor (built, helpers and the stubs) stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(KUJO_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('every hide spot stands on the floor; two gas chambers, the cameras on their anchors', () => {
    for (const h of KUJO_HIDE_SPOTS) {
      const g = ground(h.pos[0], h.pos[2], h.pos[1]);
      expect(g, h.id).not.toBeNull();
      expect(Math.abs((g as number) - h.pos[1]), h.id).toBeLessThan(0.012);
    }
    expect(built.gasChambers?.map((c) => c.id)).toEqual(['gas_south', 'gas_north']);
    expect(built.actors?.filter((a) => a.kind === 'camera').length).toBe(KUJO_CAMERAS.length);
    for (const c of KUJO_CAMERAS) expect(built.anchors[c.id], c.id).toBeDefined();
  });

  it('the chambers are the only floor way from the lab to the cages: the console between them is out of reach (over 0.86 m)', () => {
    expect(CONSOLE.top).toBeGreaterThan(0.86);
    for (const c of built.gasChambers ?? []) expect(c.max[1] + 0.03).toBeGreaterThan(0.86);
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a jump rises 0.45 m at most; nothing over 0.86 m but by a lift. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0, squeeze: 0.02, gas: 0.02, belt: 0.02 };
const LIFTS = new Set<RouteLeg['move']>(['balance', 'pole']);

describe('kujo_facility routes (GAME.md "Traversal routes in every region")', () => {
  for (const r of Object.values(ROUTES)) {
    it(`route ${r.id} (${r.name}): ${r.from} to ${r.to}, each leg on the built floors, the reach rule holds`, () => {
      const legs = r.legs;
      const first = legs[0] as RouteLeg;
      const last = legs[legs.length - 1] as RouteLeg;
      expect(horiz(first.from, anchor(r.from))).toBeLessThan(0.05);
      expect(horiz(last.to, anchor(r.to))).toBeLessThan(0.05);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        // A drop starts just past an edge (in the air) and a pole's foot is beside the hose: their other end stands on a floor.
        const ends: Vec3Tuple[] = l.move === 'drop' ? [l.to] : l.move === 'pole' ? [l.from] : [l.from, l.to];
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
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(2.5);
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.02);
          expect(horiz(p.to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.7);
        }
      }
      const moves = new Set(legs.map((l) => l.move).filter((m) => m !== 'walk' && m !== 'sneak' && m !== 'sprint'));
      expect(moves.size, `${r.id} moves ${[...moves].join(', ')}`).toBeGreaterThanOrEqual(2);
      const note = NOTE();
      expect(note).toContain(r.name);
      for (const a of [r.from, r.to, ...r.via]) expect(note, a).toContain(a);
      for (const m of moves) if (m !== 'gas') expect(note, m).toContain(m);
    });
  }

  it('C and D share their ends (a real choice); both leave the floor; E, the escort route, is floor, low hops and the belt only and ends 3.3 m past the belt', () => {
    expect([ROUTES.C.from, ROUTES.C.to]).toEqual([ROUTES.D.from, ROUTES.D.to]);
    for (const r of [ROUTES.C, ROUTES.D]) expect(Math.max(...r.legs.map((l) => l.to[1])), r.id).toBeGreaterThan(0.5);
    expect(ROUTES.C.legs.map((l) => l.move)).toEqual(expect.arrayContaining(['balance', 'pole', 'squeeze', 'jump']));
    expect(ROUTES.D.legs.filter((l) => l.surface === 'metal').length).toBeGreaterThanOrEqual(2);
    const E = ROUTES.E.legs;
    for (const l of E) {
      expect(['walk', 'jump', 'belt', 'drop', 'squeeze'], l.note).toContain(l.move);
      expect(l.to[1] - l.from[1], l.note).toBeLessThanOrEqual(0.25);
      expect(l.from[1] - l.to[1], l.note).toBeLessThanOrEqual(0.35);
    }
    expect(E.some((l) => l.move === 'belt')).toBe(true);
    const past = anchor(ROUTES.E.to)[2] - BELT.b[1];
    expect(past).toBeGreaterThanOrEqual(3.3);
    // The belt and the guard pass the hatch; the hatch clears a rat on the guard.
    expect(BELT.a[0] - BELT.halfWidth).toBeGreaterThan(HATCH.x0);
    expect(GUARD.x1).toBeLessThan(HATCH.x1);
    expect(HATCH.top - GUARD.top).toBeGreaterThan(0.2);
    expect(GUARD.top - BELT.top).toBeLessThanOrEqual(0.45);
  });

  it('A stays off the floor until R3 (the trunk, the trays), B crosses a gas chamber and the racks (the real choice)', () => {
    const iR3 = ROUTES.A.legs.findIndex((l) => l.to[1] < TRUNK.top - 0.5);
    expect(iR3).toBeGreaterThan(5);
    for (const l of ROUTES.A.legs.slice(0, iR3)) expect(Math.min(l.from[1], l.to[1]), l.note).toBeGreaterThanOrEqual(TRUNK.top - 0.01);
    expect(ROUTES.B.legs.some((l) => l.move === 'gas')).toBe(true);
    expect(ROUTES.B.legs.filter((l) => l.to[1] === RACK_TOP).length).toBeGreaterThanOrEqual(3);
  });

  it('the cameras: no camera covers any point of route A; B is covered on the lab floor and on R2b; tetsu_cage is in a blind ring', () => {
    const along = (a: Vec3Tuple, b: Vec3Tuple, n = 12): Vec3Tuple[] => Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n] as Vec3Tuple);
    const seenA = ROUTES.A.legs.flatMap((l) => along(l.from, l.to)).filter((p) => cover(p).length > 0);
    expect(seenA.map((p) => `${p.map((n) => n.toFixed(2)).join(',')} ${cover(p).join('+')}`)).toEqual([]);
    expect(cover(anchor('tetsu_cage'))).toEqual([]);
    const seenB = ROUTES.B.legs.flatMap((l) => along(l.from, l.to).map((p) => cover(p))).flat();
    expect(new Set(seenB)).toContain('cam_lab');
    expect(new Set(seenB)).toContain('cam_cages_e');
    // P6-020: route C is seen by no camera; route D crosses the hall camera's sweep on the guard rail.
    const seenC = ROUTES.C.legs.flatMap((l) => along(l.from, l.to)).filter((p) => cover(p).length > 0);
    expect(seenC.map((p) => `${p.map((n) => n.toFixed(2)).join(',')} ${cover(p).join('+')}`)).toEqual([]);
    const seenD = ROUTES.D.legs.flatMap((l) => along(l.from, l.to).map((p) => cover(p))).flat();
    expect(new Set(seenD)).toContain('cam_hall');
  });
});

describe('kujo_facility: the human navmesh', () => {
  it('a human walks from the lab to the corridor mouth and round the cage room (the staff lanes of M43)', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      for (const [a, b] of [
        [[2.0, 0, 9.5], [8.3, 0, 4.5]],
        [[16.0, 0, 4.5], [23.0, 0, 4.5]],
        [[16.0, 0, 8.6], [23.5, 0, 8.6]],
        // P6-020: the staff's door to the hall, the sprinklers' way out, the dock's posts, the office and the service corridor.
        [[22.0, 0, 8.6], EVAC_ROUTE[1] as Vec3Tuple],
        [EVAC_ROUTE[1] as Vec3Tuple, FRONT_DOOR],
        [EVAC_ROUTE[1] as Vec3Tuple, DOCK_POSTS[0]?.pos as Vec3Tuple],
        [EVAC_ROUTE[1] as Vec3Tuple, DOCK_POSTS[1]?.pos as Vec3Tuple],
        [[16.0, 0, 5.0], anchor('security_office')],
        [[16.0, 0, 5.0], [12.0, 0, 1.0]],
        // P7-285: M44's two men from the dock's posts to the hall box on the south wall (past the dressing), the west hall.
        [DOCK_POSTS[0]?.pos as Vec3Tuple, [11.3, 0, 11.95]],
        [DOCK_POSTS[1]?.pos as Vec3Tuple, [12.45, 0, 12.05]],
        [EVAC_ROUTE[3] as Vec3Tuple, [10.2, 0, 18.0]],
      ] as Array<[Vec3Tuple, Vec3Tuple]>) {
        const p = nav.findPath(a, b);
        expect(p, `${a} to ${b}`).not.toBeNull();
        const end = (p as Vec3Tuple[])[(p as Vec3Tuple[]).length - 1] as Vec3Tuple;
        expect(Math.hypot(end[0] - b[0], end[2] - b[2]), `ends at ${end.join(',')}`).toBeLessThan(0.3);
      }
    } finally {
      nav.dispose();
    }
  });
});

describe('kujo_facility: headless route pieces', () => {
  const rig = (at: Vec3Tuple, yaw: number) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], swingCords: [], slides: [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: [], interactables: [], props };
    const player = new PlayerSystem(phys, input, at, yaw, 'haru', ctx);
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
      }
    };
    /** Moves along a world direction (x, z). */
    const world = (w: [number, number]): void => {
      const rigYaw = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
      if (rigYaw.moveRef.locked !== null) rigYaw.yaw = rigYaw.moveRef.locked;
      const f = forwardOf(rigYaw.yaw);
      const rt = rightOf(rigYaw.yaw);
      input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
    };
    tick(20);
    return { player, input, bus, tick, world, modes, dispose: () => phys.dispose() };
  };

  it('route A: along the trunk into the fire collar (a squeeze) and out over the corridor, still on the trunk', () => {
    const r = rig(anchor('a_collar'), Math.PI / 2);
    try {
      r.tick(900, () => {
        const s = r.player.snapshot();
        if (s.mode !== 'squeeze' && s.pos[0] > W_LG.x1 + 0.1) return true;
        r.world([1, 0]);
      });
      const s = r.player.snapshot();
      expect(r.modes.some((m) => m.startsWith('squeeze')), r.modes.join(' ')).toBe(true);
      expect(s.pos[0]).toBeGreaterThan(W_LG.x1);
      expect(Math.abs(s.pos[1] - TRUNK.top)).toBeLessThan(0.03);
      expect(Math.abs(s.pos[2] - TRUNK_Z)).toBeLessThan(0.2);
    } finally {
      r.dispose();
    }
  });

  it('route A: along the east tray (balance), off its end onto R3 (a drop)', () => {
    const r = rig([TRAY_E.x1 - 1.0, TRUNK.top, TRAY_E.z], Math.PI / 2);
    try {
      r.tick(30);
      r.tick(900, () => {
        const s = r.player.snapshot();
        if (s.mode === 'ground' && s.grounded && s.pos[1] < RACK_TOP + 0.05) return true;
        r.world([1, 0]);
      });
      const s = r.player.snapshot();
      expect(r.modes.some((m) => m.startsWith('balance')), r.modes.join(' ')).toBe(true);
      expect(Math.abs(s.pos[1] - RACK_TOP), `${s.pos}`).toBeLessThan(0.03);
    } finally {
      r.dispose();
    }
  });

  it('route B: from R2b by the hose, onto the hose and down it to the floor (a pole)', () => {
    const r = rig(anchor('b_hose'), Math.PI / 2);
    try {
      r.input.inject('sneak', true);
      r.tick(600, () => {
        const s = r.player.snapshot();
        if (s.mode === 'climb') return true;
        r.world([1, 0]);
      });
      r.input.inject('sneak', false);
      r.tick(900, () => {
        const s = r.player.snapshot();
        if (s.mode === 'ground' && s.grounded && s.pos[1] < 0.05) return true;
        // Climbing is camera relative to the grab: down is the stick held back.
        r.input.inject('move', [0, -1]);
      });
      const s = r.player.snapshot();
      expect(r.modes.join(' ')).toMatch(/climb|pole/);
      expect(s.pos[1]).toBeLessThan(0.05);
      expect(Math.hypot(s.pos[0] - HOSE.x, s.pos[2] - HOSE.z)).toBeLessThan(0.3);
    } finally {
      r.dispose();
    }
  });
});

describe('kujo_facility part 2 (P6-020): headless route pieces', () => {
  const rig = (at: Vec3Tuple, yaw: number) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], swingCords: [], slides: [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: [], interactables: [], props };
    const player = new PlayerSystem(phys, input, at, yaw, 'haru', ctx);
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
      }
    };
    const world = (w: [number, number]): void => {
      const r = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
      if (r.moveRef.locked !== null) r.yaw = r.moveRef.locked;
      const f = forwardOf(r.yaw);
      const rt = rightOf(r.yaw);
      input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
    };
    tick(20);
    return { player, input, tick, world, modes, dispose: () => phys.dispose() };
  };

  it('route C: from the stand, onto its post and down it to the office floor (a pole)', () => {
    const r = rig(anchor('c_stand'), -Math.PI / 2);
    try {
      r.input.inject('sneak', true);
      r.tick(600, () => {
        if (r.player.snapshot().mode === 'climb') return true;
        r.world([-1, 0]);
      });
      r.input.inject('sneak', false);
      r.tick(900, () => {
        const s = r.player.snapshot();
        if (s.mode === 'ground' && s.grounded && s.pos[1] < 0.05) return true;
        r.input.inject('move', [0, -1]);
      });
      const s = r.player.snapshot();
      expect(r.modes.join(' ')).toMatch(/climb/);
      expect(s.pos[1]).toBeLessThan(0.05);
      expect(Math.hypot(s.pos[0] - STAND_POLE.x, s.pos[2] - STAND_POLE.z)).toBeLessThan(0.3);
    } finally {
      r.dispose();
    }
  });

  it('route C: through the floor slot from the office into the hall (a squeeze)', () => {
    const r = rig(anchor('c_slot'), 0);
    try {
      r.tick(900, () => {
        const s = r.player.snapshot();
        if (s.mode !== 'squeeze' && s.pos[2] > 11.25) return true;
        r.world([0, 1]);
      });
      expect(r.modes.some((m) => m.startsWith('squeeze')), r.modes.join(' ')).toBe(true);
      expect(r.player.snapshot().pos[2]).toBeGreaterThan(11.25);
    } finally {
      r.dispose();
    }
  });

  it('a clear night (M43) leaves the wires and the wheel inert; the belt and the cameras are there', () => {
    expect(built.gnawables?.length).toBe(3);
    for (const g of built.gnawables ?? []) expect(g.enabled?.(), g.id).toBe(false);
    for (const i of built.interactables ?? []) expect(i.enabled?.(), i.id).toBe(false);
    expect(built.belts?.map((b) => b.id)).toEqual([BELT.id]);
    expect(built.prebuildRats).toBeUndefined();
  });

  it('each CCTV model is drawn from its own rooms; every lens is drawn from a spot under it', () => {
    for (const c of KUJO_CAMERAS) expect(cctvDrawnFrom(c.id, c.lens[0], c.lens[2]), c.id).toBe(true);
    expect(cctvDrawnFrom('cam_lab', 20, 8.9)).toBe(false);
    expect(cctvDrawnFrom('cam_hall', 20, 8.9)).toBe(false);
    expect(cctvDrawnFrom('cam_cages_w', 17, 14)).toBe(false);
  });

  it("the staff's door is a hole in the wall's colliders until the runtime shuts it; the door's width clears a man", () => {
    expect(HALL_DOOR.x1 - HALL_DOOR.x0).toBeGreaterThan(0.89);
    const y = physics.groundHeight((HALL_DOOR.x0 + HALL_DOOR.x1) / 2, 11.075, 0.12);
    expect(Math.abs(y ?? 9)).toBeLessThan(0.01);
  });
});

describe('kujo_facility look and sound (P6-016)', () => {
  it('holds the rig the gem and the budgets rely on', () => {
    // The gem reads the ambient: the hidden stations sit under 0.15 only below about 0.7 (scenario kujo_look).
    expect(KUJO_LOOK.ambient).toBeLessThanOrEqual(0.7);
    // Dry indoors in any weather: only the cage room's floor is wet (`reflectFloor`), the weather's wetness is held.
    expect(KUJO_LOOK.look.wetness).toBeLessThan(0.5);
    expect(KUJO_LOOK.floorWet.dryRoughness).toBeLessThan(0.44);
    expect(Object.values(KUJO_BAKE_BUDGET).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(4000);
  });
  it('keeps the fixtures clear of what the rat reaches and the beams', () => {
    for (const [x0, x1, z0, z1] of SKYLIGHTS) {
      expect(x1).toBeGreaterThan(x0);
      expect(z1).toBeGreaterThan(z0);
      for (const beam of [3.0, 6.0, 12.0, 18.0, 21.0, 23.8]) expect(beam < x0 - 0.1 || beam > x1 + 0.1).toBe(true);
    }
    // The monitors hang on the cage room's west wall over any jump from the floor and the crates (no collider of their own).
    expect(MONITORS.x).toBe(CAGES.x0);
    expect(MONITORS.y - MONITORS.h / 2).toBeGreaterThan(RACK_TOP);
    // The thunder comes from the dock's end of the north hall.
    expect(DOCK_DOOR[2]).toBeGreaterThan(18);
  });
});
