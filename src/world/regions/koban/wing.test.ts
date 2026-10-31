import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { forwardOf, PlayerSystem, rightOf } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { PropWorld } from '../../../systems/props';
import { MAGNET, MAGNET_ID } from '../../../systems/magnet';
import { KEY_LABELS } from '../../../systems/heist';
import { connectorFor } from '../../connectors/defs';
import type { BuiltRegion } from '../../region';
import { coveredBy, type CoverBox } from './coverage';
import { koban } from './index';
import {
  CAP_GRILLE_TAG,
  CAP_LOCKER,
  CAPSULES,
  EV_IN,
  EV_PULL,
  EVIDENCE_ROUTES,
  KOBAN_ANCHORS,
  KOBAN_CAMERAS,
  KPAD,
  LOCKER,
  LOCKERS_W,
  SHELF_N,
  VALVE_BOX,
  type RouteLeg,
} from './layout';

/**
 * P5-018 koban part 2: the evidence wing, Mori's desk and the exit vent's link. Built once (night, rain); headless player rigs
 * for the poles, the swing, the drawer and the magnet pulls.
 */
let built: BuiltRegion;
let physics: PhysicsWorld;
let boxes: CoverBox[];

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await koban.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
  boxes = built.colliders.flatMap((c) => (c.shape === 'box' && !c.rot && !c.yaw ? [{ min: [c.pos[0] - c.half[0], c.pos[1] - c.half[1], c.pos[2] - c.half[2]] as Vec3Tuple, max: [c.pos[0] + c.half[0], c.pos[1] + c.half[1], c.pos[2] + c.half[2]] as Vec3Tuple }] : []));
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const ground = (x: number, z: number, y: number): number | null => physics.groundHeight(x, z, y + 0.12);
const horiz = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const anchor = (n: string): Vec3Tuple => KOBAN_ANCHORS[n]?.pos as Vec3Tuple;
const cams = KOBAN_CAMERAS.map((c) => ({ id: c.id, lens: c.lens, yaw: c.yaw }));
const cover = (p: Vec3Tuple): string[] => coveredBy(cams, p, boxes);
const NOTE = (): string => (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'koban')?.notes ?? '';

const rig = (at: Vec3Tuple, yaw: number, o: { magnet?: boolean; range?: number } = {}) => {
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: string[] = [];
  const events: Array<{ type: string; data: unknown }> = [];
  bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
  for (const t of ['magnet:pull', 'player:blocked', 'drawer:open', 'drawer:pull'] as const) bus.on(t, (e) => events.push({ type: t, data: e }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  for (const p of built.props ?? []) props.add({ ...p, mesh: p.mesh.clone() });
  const ctx: VerbContext = { bus, climbables: [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], swingCords: built.swingCords ?? [], slides: [], launchers: [], squeezeGaps: built.squeezeGaps ?? [], gnawables: built.gnawables ?? [], interactables: [...(built.interactables ?? [])], props, pullables: built.pullables ?? [] };
  const player = new PlayerSystem(phys, input, at, yaw, 'haru', ctx);
  if (o.magnet) player.setGadget(MAGNET_ID, o.range !== undefined ? { magnetRange: o.range } : {});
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
  return { player, input, bus, tick, world, modes, events, props, dispose: () => phys.dispose() };
};

describe('koban part 2 (P5-018): the evidence wing, the link', () => {
  it('the exit vent leads to the back alley through conn_koban_alley; regions.json has both ends', () => {
    expect(built.links).toContainEqual({ to: 'back_alley', via: 'exit_vent' });
    const out = connectorFor('koban', 'exit_vent');
    expect(out?.def.id).toBe('conn_koban_alley');
    expect(out?.to.region).toBe('back_alley');
    expect(connectorFor('back_alley', 'koban_vent')?.to.via).toBe('exit_vent');
    // The exit vent's grille is open now: no grille collider across its hole; the duct's back closes it behind.
    expect(built.colliders.some((c) => c.tag === 'exit_vent_grille')).toBe(false);
    expect(built.colliders.some((c) => c.tag === 'exit_vent_back')).toBe(true);
  });

  it('twelve capsule tubes lie on the capsule locker floor, each a pullable carry prop behind its own grille gap', () => {
    const props = built.props ?? [];
    const pulls = built.pullables ?? [];
    expect(CAPSULES.length).toBe(12);
    expect(pulls.map((p) => p.id).sort()).toEqual(CAPSULES.map((c) => c.id).sort());
    for (const p of pulls) {
      expect(p.kind).toBe('capsule');
      expect(p.grille?.tag).toBe(CAP_GRILLE_TAG);
      expect(MAGNET.size.capsule + MAGNET.slack).toBeLessThanOrEqual((p.grille?.gap ?? 0) + 1e-9);
      const prop = props.find((q) => q.id === p.id);
      expect(prop?.carry, p.id).toBeDefined();
      expect(p.point[0] > CAP_LOCKER.x0 && p.point[0] < CAP_LOCKER.x1 && p.point[2] > CAP_LOCKER.z0 && p.point[2] < CAP_LOCKER.z1, p.id).toBe(true);
      expect(p.point[1]).toBeCloseTo(LOCKER.floor + 0.0275, 3);
    }
    // Every tube 2 mm+ clear of the bars on each side (a 4 mm bar every 14 mm, the tube 8 mm across).
    const xs = CAPSULES.map((c) => c.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect((xs[i] as number) - (xs[i - 1] as number)).toBeCloseTo(0.028, 6);
  });

  it('every part 2 anchor stands on a floor (the regions.json ones moved onto the wing floors)', () => {
    for (const n of ['mori_desk', 'evidence_room', 'keypad', 'lockers', 'exit_vent', 'ev_corridor', 'ev_door', 'b_riser', 'b_valve', 'b_pipe_end', 'c_shelf', 'c_shelf_nw', 'c_lockers_top', 'c_cap_top', 'office_east']) {
      const a = anchor(n);
      const g = ground(a[0], a[2], a[1]);
      expect(g, n).not.toBeNull();
      expect(Math.abs((g as number) - a[1]), `${n} ${a.join(',')} ground ${g}`).toBeLessThan(0.012);
    }
  });
});

describe('koban part 2: the magnet pulls the capsule tubes (P5-016 rules)', () => {
  const aimFrom = (at: Vec3Tuple, face: Vec3Tuple, range?: number) => {
    const yaw = Math.atan2(face[0] - at[0], face[2] - at[2]);
    const r = rig(at, yaw, { magnet: true, ...(range !== undefined ? { range } : {}) });
    try {
      r.tick(30);
      const info = r.player.magnetInfo() as { aim: { id: string; dist: number; via: string } | null; range: number };
      r.input.inject('gadget', true);
      r.tick(2);
      r.input.inject('gadget', false);
      r.tick(60);
      return { info, events: r.events, carried: r.player.carriedId(), feet: r.player.snapshot().pos };
    } finally {
      r.dispose();
    }
  };
  const tubes = (): Vec3Tuple => [(CAPSULES[5]?.x ?? 8.7), 0.08, CAPSULES[0]?.z ?? 7.9];

  it('from the floor at 2.5 m (the far corner before the north shelf) through the door grille, and from inside the door at 2.3 m', () => {
    const far = aimFrom(EV_PULL, tubes());
    expect(far.info.aim, JSON.stringify(far)).not.toBeNull();
    expect(far.info.aim?.via).toBe('grille');
    expect(far.info.aim?.dist ?? 0).toBeGreaterThan(2.5);
    expect(far.info.aim?.dist ?? 9).toBeLessThanOrEqual(MAGNET.range);
    expect(far.events.some((e) => e.type === 'magnet:pull')).toBe(true);
    expect(far.carried, JSON.stringify(far.events)).toMatch(/^capsule_/);
    const near = aimFrom(EV_IN, tubes());
    expect(near.info.aim?.via).toBe('grille');
    expect(near.info.aim?.dist ?? 0).toBeGreaterThan(2.1);
    expect(near.carried).toMatch(/^capsule_/);
    // Out of range with a 2 m charm from the corner: the press says why.
    const short = aimFrom(EV_PULL, tubes(), 2.0);
    expect(short.info.aim).toBeNull();
    expect(short.events.find((e) => e.type === 'player:blocked')?.data).toMatchObject({ verb: 'magnet', reason: 'out_of_range' });
  });

  it('the tubes stand upright in their rack (a 2 s settle leaves every one standing where it was)', () => {
    const r = rig(anchor('lockers'), Math.PI);
    try {
      r.tick(120);
      for (const c of CAPSULES) {
        const p = r.props.get(c.id);
        expect(p, c.id).toBeDefined();
        const t = p?.body.translation();
        const q = p?.body.rotation();
        expect(Math.hypot((t?.x ?? 0) - c.x, (t?.z ?? 0) - c.z), c.id).toBeLessThan(0.003);
        expect(t?.y ?? 0, c.id).toBeGreaterThan(LOCKER.floor + 0.024);
        // The body's up axis stays within 5 degrees of vertical.
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q?.x, q?.y, q?.z, q?.w));
        expect(up.y, c.id).toBeGreaterThan(Math.cos((5 * Math.PI) / 180));
      }
    } finally {
      r.dispose();
    }
  });

  it("from the capsule locker's top through its top grille", () => {
    const top = anchor('c_cap_top');
    const r = aimFrom(top, [top[0], 0.06, (CAPSULES[0]?.z ?? 7.9) + 0.4]);
    expect(r.info.aim, JSON.stringify(r)).not.toBeNull();
    expect(r.info.aim?.via).toBe('grille');
    expect(r.info.aim?.dist ?? 9).toBeLessThan(2.0);
    expect(r.carried).toMatch(/^capsule_/);
  });
});

describe('koban part 2: the evidence camera and the routes', () => {
  it("the evidence room's camera sees the floor before the capsule locker, not its two pull spots, the north shelf or the tops behind the boxes", () => {
    expect(cover([(CAP_LOCKER.x0 + CAP_LOCKER.x1) / 2, 0, CAP_LOCKER.z1 + 0.3])).toContain('cam_evidence');
    expect(cover([8.0, 0, 9.0])).toContain('cam_evidence');
    for (const p of [EV_IN, EV_PULL, anchor('c_shelf'), anchor('c_shelf_nw'), anchor('c_lockers_top'), anchor('c_cap_top'), [6.98, LOCKER.top, 7.6] as Vec3Tuple]) expect(cover(p), p.join(',')).toEqual([]);
  });

  const sample = (leg: RouteLeg): Vec3Tuple[] =>
    Array.from({ length: 6 }, (_, i) => {
      const t = i / 5;
      return [leg.from[0] + (leg.to[0] - leg.from[0]) * t, leg.from[1] + (leg.to[1] - leg.from[1]) * t, leg.from[2] + (leg.to[2] - leg.from[2]) * t] as Vec3Tuple;
    });
  const RISE_MAX: Partial<Record<RouteLeg['move'], number>> = { jump: 0.45, walk: 0.02, sneak: 0.02, sprint: 0.02, drop: 0, squeeze: 0.02 };
  const LIFTS = new Set<RouteLeg['move']>(['balance', 'pole', 'mantle']);

  for (const r of Object.values(EVIDENCE_ROUTES)) {
    it(`route ${r.id} (${r.name}): hall_end to exit_vent on the built floors, the drawer, the keypad and a pull, the reach rule`, () => {
      const legs = r.legs;
      expect(horiz((legs[0] as RouteLeg).from, anchor(r.from))).toBeLessThan(0.05);
      expect(horiz((legs[legs.length - 1] as RouteLeg).to, anchor(r.to))).toBeLessThan(0.05);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i] as RouteLeg;
        const where = `${r.id} leg ${i} ${l.move} (${l.note})`;
        const ends: Vec3Tuple[] = l.move === 'pole' ? [l.from] : l.move === 'mantle' ? [l.to] : [l.from, l.to];
        for (const p of ends) {
          const g = ground(p[0], p[2], p[1]);
          expect(g, `${where}: ${p.join(',')}`).not.toBeNull();
          expect(Math.abs((g as number) - p[1]), `${where}: ${p.join(',')} ground ${g}`).toBeLessThan(0.012);
        }
        const rise = l.to[1] - l.from[1];
        if (!LIFTS.has(l.move)) expect(rise, `${where}: rise ${rise.toFixed(3)}`).toBeLessThanOrEqual((RISE_MAX[l.move] ?? 0) + 1e-9);
        if (l.move === 'jump') expect(horiz(l.from, l.to), where).toBeLessThanOrEqual(2.1);
        if (l.move === 'drop') expect(-rise, where).toBeLessThan(2.5);
        if (i > 0) {
          const p = legs[i - 1] as RouteLeg;
          expect(Math.abs(p.to[1] - l.from[1]), `${where}: height after leg ${i - 1}`).toBeLessThan(0.02);
          expect(horiz(p.to, l.from), `${where}: gap after leg ${i - 1}`).toBeLessThan(0.7);
        }
      }
      const moves = new Set(legs.map((l) => l.move));
      for (const m of ['drawer', 'keypad', 'magnet', 'squeeze'] as const) expect(moves.has(m), `${r.id} ${m}`).toBe(true);
      const note = NOTE();
      expect(note).toContain(r.name);
      for (const a of [r.from, r.to, ...r.via]) expect(note, a).toContain(a);
      for (const m of moves) if (m !== 'walk' && m !== 'sneak') expect(note, m).toContain(m);
      // The drawer pull is beside Mori's desk, the code on the pad, the pull at a spot in range of the tubes.
      expect(horiz(legs.find((l) => l.move === 'drawer')?.from ?? [0, 0, 0], anchor('mori_desk'))).toBeLessThan(0.05);
      expect(horiz(legs.find((l) => l.move === 'keypad')?.from ?? [0, 0, 0], anchor('keypad'))).toBeLessThan(0.05);
    });
  }

  it('A and B are never in a camera sweep; C only while it flies from the chain (its tops are behind the boxes)', () => {
    const seen = (id: 'A' | 'B' | 'C') => EVIDENCE_ROUTES[id].legs.flatMap((l) => sample(l).filter((p) => cover(p).length > 0).map((p) => ({ note: l.note, move: l.move, p: p.map((n) => +n.toFixed(2)), by: cover(p) })));
    expect(seen('A'), JSON.stringify(seen('A'))).toEqual([]);
    expect(seen('B'), JSON.stringify(seen('B'))).toEqual([]);
    for (const s of seen('C')) expect(s.move, JSON.stringify(s)).toBe('swing');
  });
});

describe('koban part 2: headless pieces (poles, the swing, the drawer, the pad)', () => {
  it("route B: up the lagged riser onto the valve box, then onto the pipe (a balance line)", () => {
    const r = rig(anchor('b_riser'), Math.PI / 2);
    try {
      r.tick(1200, () => {
        const s = r.player.snapshot();
        if (s.mode === 'ground' && s.pos[1] < 0.5) r.world([1, 0]);
        else r.input.inject('move', [0, 1]);
        return s.mode === 'ground' && s.grounded && s.pos[1] > VALVE_BOX.top - 0.03;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' '), p.join(',')).toMatch(/climb:climb_start/);
      expect(p[1], `${p.join(',')} ${r.modes.join(' ')}`).toBeCloseTo(VALVE_BOX.top, 1);
    } finally {
      r.dispose();
    }
  });

  it("route C: up the camera's cable conduit onto the north shelf's top", () => {
    const at: Vec3Tuple = [anchor('evidence_room')[0] + 0.2, 0, 10.5];
    const r = rig(at, 0);
    try {
      r.tick(1500, () => {
        const s = r.player.snapshot();
        if (s.mode === 'ground' && s.pos[1] < 0.5) r.world([(9.15 - s.pos[0]) * 4, 1]);
        else r.input.inject('move', [0, 1]);
        return s.mode === 'ground' && s.grounded && s.pos[1] > SHELF_N.top - 0.03;
      });
      r.input.inject('move', [0, 0]);
      r.tick(20);
      const p = r.player.snapshot().pos;
      expect(r.modes.join(' '), p.join(',')).toMatch(/climb:climb_start/);
      expect(p[1], `${p.join(',')} ${r.modes.join(' ')}`).toBeCloseTo(SHELF_N.top, 1);
    } finally {
      r.dispose();
    }
  });

  it("route C: hanging on the evidence fan's chain, a release at the far peak lands on the west lockers' top", () => {
    const r = rig(anchor('c_shelf_nw'), Math.PI);
    try {
      const cord = built.swingCords?.find((c) => c.id === 'fan_ev_chain');
      expect(cord).toBeDefined();
      if (!cord) return;
      r.player.hangOnCord(cord, { theta: -0.6, omega: 0, yaw: Math.PI });
      let last = 0;
      let peak = false;
      let t = 0;
      r.tick(900, () => {
        const sw = r.player.swingInfo();
        if (!sw) return true;
        t++;
        r.world([0, 1]);
        if (t > 90 && sw.theta > 0.2 && last > 0 && sw.omega <= 0) {
          peak = true;
          r.input.inject('jump', true);
          return true;
        }
        last = sw.omega;
      });
      expect(peak).toBe(true);
      r.tick(10);
      r.input.inject('jump', false);
      r.input.inject('move', [0, 0]);
      r.tick(240, () => r.player.snapshot().mode === 'ground' && r.player.snapshot().grounded);
      const p = r.player.snapshot().pos;
      expect(p[1], `landed at ${p.join(',')} modes ${r.modes.join(' ')}`).toBeCloseTo(LOCKER.top, 1);
      expect(p[0]).toBeLessThan(LOCKERS_W.x1);
      expect(p[2]).toBeGreaterThan(7.35);
      expect(p[2]).toBeLessThan(LOCKERS_W.z1);
    } finally {
      r.dispose();
    }
  });

  it("Mori's drawer opens on interact with the keypad cover tag in it; the code on the pad slides the door open", () => {
    const bus = new EventBus<GameEvents>();
    const removed: string[] = [];
    const seen: string[] = [];
    bus.on('drawer:open', (e) => seen.push(`open:${e.id}:${e.item}`));
    bus.on('keypad:ok', (e) => seen.push(`ok:${e.id}`));
    built.onPhysics?.({ bus, removeStatics: (t) => (removed.push(t), 1), addStatics: () => undefined });
    const drawer = (built.interactables ?? []).find((i) => i.id === 'drawer:mori');
    expect(drawer).toBeDefined();
    expect(horiz(drawer?.pos ?? [0, 0, 0], anchor('mori_desk'))).toBeLessThan((drawer?.radius ?? 0) + 0.05);
    drawer?.use?.();
    for (let i = 0; i < 90; i++) built.stepActors?.(1 / 60, [], null);
    expect(seen).toContain('open:mori:keypad_cover_tag');
    expect(built.debugCommand?.('heist', { op: 'code', code: '4821' })).toBe(true);
    for (const k of '4821') built.debugCommand?.('heist', { op: 'press', key: k });
    expect(seen).toContain('ok:evidence');
    expect(removed).toContain('evidence_keypad_door');
    const snap = built.debugCommand?.('heist', {}) as { keypads: Array<{ pos: Vec3Tuple; yaw: number; open: boolean }> };
    expect(snap.keypads[0]?.pos[0]).toBeCloseTo(KPAD.pos[0], 3);
    expect(snap.keypads[0]?.open).toBe(true);
    expect(KEY_LABELS.length).toBe(12);
    built.debugCommand?.('heist', { op: 'reset' });
  });
});
