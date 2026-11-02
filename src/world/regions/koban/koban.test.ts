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
import { CCTV } from '../../../actors/ai/cctv';
import { SecurityCamera } from '../../../actors/ai/cctvCamera';
import { resolveCamera, type CameraSpawn } from '../../../actors/ai/spawn';
import { PropWorld } from '../../../systems/props';
import { buildHumanNav, navInputFromRegion, type HumanNav, type NavInput } from '../../nav/navmesh';
import { initNav } from '../../nav/recast';
import { missingAnchors } from '../../regionManager';
import type { BuiltRegion } from '../../region';
import { coveredBy, type CoverBox } from './coverage';
import { koban } from './index';
import {
  BENCH,
  CAMROOM,
  DUCT,
  EV_ROOM,
  FEED_ID,
  FILES,
  HIDE_ROOMS,
  EV_CORR,
  HALL,
  INTERROG,
  KOBAN_ANCHOR_IDS,
  KOBAN_ANCHORS,
  KOBAN_CAMERAS,
  KOBAN_HIDE_SPOTS,
  LOBBY,
  NOOK,
  OFFICE,
  OFFICER_LANES,
  PIPE,
  RACK,
  ROUTES,
  stepTop,
  W_IH,
  type RouteLeg,
} from './layout';

let built: BuiltRegion;
let physics: PhysicsWorld;
let boxes: CoverBox[];

beforeAll(async () => {
  await initRapier();
  await initNav();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await koban.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
  boxes = built.colliders.flatMap((c) => (c.shape === 'box' && !c.rot ? [{ min: [c.pos[0] - c.half[0], c.pos[1] - c.half[1], c.pos[2] - c.half[2]] as Vec3Tuple, max: [c.pos[0] + c.half[0], c.pos[1] + c.half[1], c.pos[2] + c.half[2]] as Vec3Tuple }] : []));
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'koban')?.notes ?? '';
const anchor = (n: string): Vec3Tuple => KOBAN_ANCHORS[n]?.pos as Vec3Tuple;
const cams = KOBAN_CAMERAS.map((c) => ({ id: c.id, lens: c.lens, yaw: c.yaw }));
const cover = (p: Vec3Tuple): string[] => coveredBy(cams, p, boxes);

describe('koban (P5-017): anchors, links, rooms', () => {
  it('defines every regions.json anchor, the kitchen reverb, the exit vent link (P5-018; the shotengai door a stub), indoor', () => {
    const def = REGION_DEFS['koban'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...KOBAN_ANCHOR_IDS].sort()).toEqual([...(def?.anchors ?? [])].sort());
    expect(built.reverb).toBe('kitchen');
    expect(built.links).toEqual([{ to: 'back_alley', via: 'exit_vent' }]);
    expect(def?.links.some((l) => l.to === 'back_alley' && l.via === 'exit_vent')).toBe(true);
    expect(def?.links.some((l) => l.to === 'shotengai' && l.via === 'koban_door')).toBe(true);
    expect(built.indoor).toBe(true);
  });

  it('every built anchor stands on a floor at its height', () => {
    for (const [name, a] of Object.entries(KOBAN_ANCHORS)) {
      const g = ground(a.pos[0], a.pos[2], a.pos[1]);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), `${name} at ${a.pos.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });

  it('every room has a hide spot, each on its floor inside its room', () => {
    const rooms: Record<string, { x0: number; x1: number; z0: number; z1: number }> = {
      nook: NOOK,
      office: OFFICE,
      lobby: LOBBY,
      hall: HALL,
      interrogation: INTERROG,
      camera_room: CAMROOM,
      evidence_room: EV_ROOM,
      corridor: EV_CORR,
    };
    for (const room of Object.keys(rooms)) expect(Object.values(HIDE_ROOMS), room).toContain(room);
    for (const h of KOBAN_HIDE_SPOTS) {
      const room = rooms[HIDE_ROOMS[h.id] ?? ''];
      expect(room, h.id).toBeDefined();
      if (!room) continue;
      expect(h.pos[0] > room.x0 && h.pos[0] < room.x1 && h.pos[2] > room.z0 && h.pos[2] < room.z1, `${h.id} in ${HIDE_ROOMS[h.id]}`).toBe(true);
      const g = ground(h.pos[0], h.pos[2], h.pos[1]);
      expect(g, h.id).not.toBeNull();
      expect(Math.abs((g as number) - h.pos[1]), h.id).toBeLessThan(0.012);
    }
    expect(built.hideSpots?.length).toBe(KOBAN_HIDE_SPOTS.length);
  });
});

describe('koban: the cameras (P3 CCTV rules) and their coverage', () => {
  it("four cameras on the feed cable (P5-018: the evidence room's): the hall centre is covered by both hall cameras, the vents and the start by none, hall_end is in a blind ring", () => {
    const camsBuilt = (built.actors ?? []).filter((a) => 'kind' in a && a.kind === 'camera') as CameraSpawn[];
    expect(camsBuilt.map((c) => c.id).sort()).toEqual(['cam_evidence', 'cam_hall_e', 'cam_hall_w', 'cam_lobby']);
    for (const c of camsBuilt) expect(c.feed, c.id).toBe(FEED_ID);
    const snap: Record<string, string[]> = {};
    for (const n of ['hall_mid', 'hall_end', 'vent_a', 'vent_a_in', 'vent_b', 'vent_b_in', 'station_vent', 'interrogation', 'office_floor', 'camera_room']) snap[n] = cover(anchor(n));
    expect(snap['hall_mid']?.length, JSON.stringify(snap)).toBeGreaterThanOrEqual(2);
    expect(snap['hall_mid']).toEqual(expect.arrayContaining(['cam_hall_w', 'cam_hall_e']));
    for (const n of ['vent_a', 'vent_a_in', 'vent_b', 'vent_b_in', 'station_vent', 'hall_end']) expect(snap[n], `${n} ${JSON.stringify(snap)}`).toEqual([]);
    // Along the hall's middle line the cameras overlap: no gap between them (every 0.25 m from 1.2 m past the west lens).
    for (let x = HALL.x0 + 1.4; x <= HALL.x1 - 1.4; x += 0.25) expect(cover([x, 0, 6.4]).length, `hall at x ${x.toFixed(2)}`).toBeGreaterThanOrEqual(1);
  });

  it('route A is seen only on the stairs; route B never; route C only after the feed is cut (the hall)', () => {
    const sample = (leg: RouteLeg): Vec3Tuple[] => Array.from({ length: 6 }, (_, i) => {
      const t = i / 5;
      return [leg.from[0] + (leg.to[0] - leg.from[0]) * t, leg.from[1] + (leg.to[1] - leg.from[1]) * t, leg.from[2] + (leg.to[2] - leg.from[2]) * t] as Vec3Tuple;
    });
    const seenA = ROUTES.A.legs.flatMap((l) => sample(l).filter((p) => cover(p).length > 0).map((p) => ({ note: l.note, p, by: cover(p) })));
    expect(seenA.length).toBeGreaterThan(0);
    for (const s of seenA) expect(s.note, JSON.stringify(s)).toMatch(/stair/);
    for (const s of seenA) expect(s.by).toEqual(['cam_lobby']);
    const seenB = ROUTES.B.legs.flatMap((l) => sample(l).filter((p) => cover(p).length > 0).map((p) => ({ note: l.note, p: p.map((n) => +n.toFixed(2)), by: cover(p) })));
    expect(seenB, JSON.stringify(seenB)).toEqual([]);
    const gnawLeg = ROUTES.C.legs.findIndex((l) => /gnaw/.test(l.note));
    const seenCBefore = ROUTES.C.legs.slice(0, gnawLeg + 1).flatMap((l) => sample(l).filter((p) => cover(p).length > 0));
    expect(seenCBefore).toEqual([]);
  });

  it('gnawing the feed cable through turns every camera on it off (reason feed), and only those', () => {
    const bus = new EventBus<GameEvents>();
    const offs: string[] = [];
    bus.on('ai:camera', (e) => {
      if (e.phase === 'off') offs.push(`${e.id}:${e.reason}`);
    });
    const look = (n: string) => {
      const a = built.anchors[n];
      return a && !(a instanceof THREE.Vector3) ? { pos: [a.pos.x, a.pos.y, a.pos.z] as Vec3Tuple, yaw: a.yaw } : null;
    };
    const defaults = { sweepDeg: CCTV.sweepDeg, period: CCTV.period, dwell: CCTV.dwell, wallGap: CCTV.wallGap, gnawTime: CCTV.gnawTime, passRadius: CCTV.passRadius };
    const live = (built.actors ?? []).filter((a) => 'kind' in a && a.kind === 'camera').map((s) => new SecurityCamera(resolveCamera(s as CameraSpawn, look, defaults).camera!, bus));
    const other = new SecurityCamera(resolveCamera({ kind: 'camera', id: 'other', at: { pos: [0, 2.2, 0], yaw: 0 } }, look, defaults).camera!, bus);
    try {
      expect(live.length).toBe(4);
      bus.emit('gnaw:done', { id: 'cam_hall_w_cable' } as GameEvents['gnaw:done']);
      expect(offs).toEqual(['cam_hall_w:gnawed']);
      bus.emit('gnaw:done', { id: FEED_ID } as GameEvents['gnaw:done']);
      expect(offs.sort()).toEqual(['cam_evidence:feed', 'cam_hall_e:feed', 'cam_hall_w:gnawed', 'cam_lobby:feed']);
      expect(live.every((c) => c.off)).toBe(true);
      expect(other.off).toBe(false);
      // The region's own gnawable is the feed (wire, the CCTV gnaw time, on the rack's top).
      const feed = (built.gnawables ?? []).find((g) => g.id === FEED_ID);
      expect(feed?.kind).toBe('wire');
      expect(feed?.time).toBe(CCTV.gnawTime);
      expect(feed?.pos[1]).toBeCloseTo(RACK.top, 3);
    } finally {
      for (const c of [...live, other]) c.dispose();
    }
  });
});

/** The reach rule (TECH.md "Level design rules that follow"): a jump rises 0.45 m at most; nothing over 0.86 m but by a lift. */
const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0, squeeze: 0.02 };
const LIFTS = new Set<RouteLeg['move']>(['balance', 'pole', 'mantle']);

describe('koban routes (GAME.md "Traversal routes in every region")', () => {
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
        // A pole's top and a mantle's start hang on the conduit (no floor under them).
        const ends: Vec3Tuple[] = l.move === 'pole' ? [l.from] : l.move === 'mantle' ? [l.to] : [l.from, l.to];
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
      for (const m of moves) expect(note, m).toContain(m);
    });
  }

  it('A stays high until the stairs (the duct and the pipe over 2.5 m), B stays on the floor, C goes through the camera room', () => {
    const high = ROUTES.A.legs.filter((l) => l.move === 'sneak' || l.move === 'balance').slice(0, 3);
    for (const l of high) expect(Math.min(l.from[1], l.to[1]), l.note).toBeGreaterThanOrEqual(DUCT.top - 0.01);
    for (const l of ROUTES.B.legs) expect(Math.max(l.from[1], l.to[1]), l.note).toBeLessThan(0.35);
    expect(ROUTES.C.via).toContain('camera_room');
  });
});

describe("koban: the officers' lanes (human navmesh)", () => {
  it('the desk sitter, the hall pair and the door watcher walk their lanes', () => {
    const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
    expect(input).not.toBeNull();
    const nav = buildHumanNav(input as NavInput) as HumanNav;
    expect(nav).not.toBeNull();
    try {
      for (const lane of Object.values(OFFICER_LANES)) {
        for (let i = 0; i < lane.length; i++) {
          const a = anchor(lane[i] as string);
          const b = anchor(lane[(i + 1) % lane.length] as string);
          const p = nav.findPath(a, b);
          expect(p, `${lane[i]} to ${lane[(i + 1) % lane.length]}`).not.toBeNull();
          const end = (p as Vec3Tuple[])[(p as Vec3Tuple[]).length - 1] as Vec3Tuple;
          expect(Math.hypot(end[0] - b[0], end[2] - b[2]), `${lane[i]} ends at ${end.join(',')}`).toBeLessThan(0.3);
        }
      }
    } finally {
      nav.dispose();
    }
  });
});

describe('koban: headless route pieces', () => {
  const rig = (at: Vec3Tuple, yaw: number) => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], swingCords: built.swingCords ?? [], slides: [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: built.gnawables ?? [], interactables: [], props };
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
      const rigYaw = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
      if (rigYaw.moveRef.locked !== null) rigYaw.yaw = rigYaw.moveRef.locked;
      const f = forwardOf(rigYaw.yaw);
      const rt = rightOf(rigYaw.yaw);
      input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
    };
    tick(20);
    return { player, input, bus, tick, world, modes, dispose: () => phys.dispose() };
  };

  it('route A: up the conduit from its foot, mantled into vent A, onto the duct top', () => {
    const r = rig(anchor('vent_a'), 0);
    try {
      r.tick(1200, () => {
        const s = r.player.snapshot();
        // North into the conduit, then up (climb is camera relative: up is the stick held forward), then east into the vent.
        if (s.mode === 'ground' && s.pos[1] < 0.5) r.world([0.15, 1]);
        else r.input.inject('move', [0, 1]);
        return s.mode === 'ground' && s.grounded && s.pos[1] > DUCT.top - 0.03 && s.pos[0] > -0.02;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' '), `${p.join(',')}`).toMatch(/climb:climb_start mantle/);
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(DUCT.top, 1);
      expect(p[0]).toBeGreaterThan(-0.02);
    } finally {
      r.dispose();
    }
  });

  it('route A: from the duct south onto the ceiling pipe (balance), along it over the stairs, off its end onto the step', () => {
    const r = rig(anchor('a_pipe'), Math.PI);
    try {
      r.input.inject('sneak', true);
      let onLine = false;
      r.tick(2400, () => {
        r.world([0, -1]);
        const s = r.player.snapshot();
        if (s.mode === 'balance') onLine = true;
        return onLine && s.mode === 'ground' && s.grounded && s.pos[2] < PIPE.z1 + 0.05 && s.pos[1] < 2.4;
      });
      r.input.inject('move', [0, 0]);
      r.input.inject('sneak', false);
      r.tick(30);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toContain('balance:balance_on');
      expect(p[1], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeLessThan(DUCT.top - 0.1);
      expect(p[1]).toBeGreaterThan(stepTop(8) - 0.05);
    } finally {
      r.dispose();
    }
  });

  it('vent B and the transfer grille: squeezes into the interrogation room and on into the camera room', () => {
    const r = rig(anchor('vent_b'), Math.PI / 2);
    try {
      r.tick(900, () => {
        r.world([1, 0]);
        const s = r.player.snapshot();
        return s.mode === 'ground' && r.modes.some((m) => m.startsWith('squeeze')) && s.pos[0] > 0.2;
      });
      expect(r.player.snapshot().pos[0], r.modes.join(' ')).toBeGreaterThan(0.2);
      // Across to the grille and through it.
      const g = built.squeezeGaps?.find((q) => q.id === 'transfer_grille');
      expect(g).toBeDefined();
      const n0 = r.modes.length;
      r.tick(2400, () => {
        const s = r.player.snapshot();
        const tx = (g?.a[0] ?? 0) - s.pos[0];
        const tz = (g?.a[2] ?? 0) - s.pos[2];
        if (s.pos[0] < W_IH.x0 - 0.1) r.world([tx, tz * 2]);
        else r.world([1, 0]);
        return s.mode === 'ground' && r.modes.slice(n0).some((m) => m.startsWith('squeeze')) && s.pos[0] > W_IH.x1 + 0.03;
      });
      const p = r.player.snapshot().pos;
      expect(p[0], `${p.join(',')} modes ${r.modes.slice(n0).join(' ')}`).toBeGreaterThan(W_IH.x1);
    } finally {
      r.dispose();
    }
  });

  it('the fan chain over the file aisle: a hang swings, a release at the far peak lands on the far cabinets or the aisle floor', () => {
    const r = rig(anchor('file_top_a'), 0);
    try {
      const cord = built.swingCords?.[0];
      expect(cord?.id).toBe('fan_chain');
      if (!cord) return;
      r.player.hangOnCord(cord, { theta: -0.5, omega: 0, yaw: 0 });
      let peak = false;
      let last = 0;
      r.tick(600, () => {
        const sw = r.player.swingInfo();
        if (!sw) return true;
        r.world([0, 1]);
        if (sw.theta > 0.2 && last > 0 && sw.omega <= 0) {
          peak = true;
          r.input.inject('jump', true);
          return true;
        }
        last = sw.omega;
      });
      expect(peak).toBe(true);
      r.tick(10);
      r.input.inject('jump', false);
      r.tick(180, () => r.player.snapshot().mode === 'ground' && r.player.snapshot().grounded);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' ')).toMatch(/swing/);
      // Landed north of the aisle's middle: on row B's top (or, short, on the aisle floor): never inside a cabinet.
      expect(p[2], `${p.join(',')} modes ${r.modes.join(' ')}`).toBeGreaterThan((FILES.aZ[1] + FILES.bZ[0]) / 2);
      expect([0, FILES.top].some((h) => Math.abs(p[1] - h) < 0.03), `landed at ${p.join(',')}`).toBe(true);
    } finally {
      r.dispose();
    }
  });

  it('the bench and the desks keep the rat low: the bench seat and the desk tops have colliders over a rat-height gap', () => {
    expect(ground(9.7, (BENCH.z0 + BENCH.z1) / 2, 0)).toBeCloseTo(0, 2);
    expect(ground(9.7, (BENCH.z0 + BENCH.z1) / 2, BENCH.seat)).toBeCloseTo(BENCH.seat, 2);
  });
});
