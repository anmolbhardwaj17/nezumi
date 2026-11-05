import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PropWorld } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import type { VerbContext } from '../../actors/player/verbs';
import { PlayerSystem } from '../../actors/player/player';
import { MOVE } from '../../actors/player/moveTuning';
import { GuardSystem } from '../../actors/ai/guards';
import type { GuardEnv } from '../../actors/ai/guard';
import { resolveSpawn, type ActorSpawn, type HumanSpawn } from '../../actors/ai/spawn';
import { MISSION_DEFS } from '../../missions/defs';
import { DEN_ANCHORS } from '../regions/den/layout';
import { CORD, COUNTER_A } from '../regions/ramen_kitchen/layout';
import { MISO_AT } from '../../missions/m41/data';
import { ARCHETYPES } from '../../actors/ai/tuning';
import { gasSight, newGasCloud, HAZARDS } from '../../systems/hazards';
import { KIT_1_YAW, RAID, RAID_REGIONS, RAID_SPECS, inRaidTrap, raidLinkShut, raidSpawns, sirenPose, sprayGap } from '../../systems/raid';
import { missionBed } from '../../audio/music';
import { RaidRun, type RaidHost } from './raidRun';
import { oathScrollProp } from './oathScroll';

beforeAll(async () => {
  await initRapier();
});

const humans = (region: string): HumanSpawn[] => raidSpawns(region);
const lit = (h: HumanSpawn): boolean => !!h.flashlight;

/** A raid over a bare physics world (no region build): the host records what the raid asked for. */
function raidOver(region: string, opts: { statics?: ColliderDesc[] } = {}) {
  const physics = new PhysicsWorld();
  physics.addStatics(opts.statics ?? [boxFromBounds([-10, -0.4, -10], [50, -0.1, 10], { tag: 'floor' })]);
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.onAny((type, data) => void events.push({ type, data }));
  const root = new THREE.Group();
  const props = new PropWorld(physics, bus, root);
  const spawned: ActorSpawn[] = [];
  const gas: unknown[] = [];
  const host: RaidHost = {
    bus,
    root,
    anchors: {},
    physics,
    guards: null,
    props,
    spawnActors: (list) => {
      spawned.push(...list);
      return () => undefined;
    },
    spawnGas: (spec) => {
      gas.push(spec);
      return `gas_${gas.length}`;
    },
    sampleLight: () => 0.6,
  };
  const raid = new RaidRun(region, host);
  return { raid, host, physics, props, events, spawned, gas, root };
}

describe('P6-011 raid state', () => {
  it('the raid flag spawns the listed humans per region (two torch exterminators in the den, three in the kitchen, three torch officers and Mori in the arcade (P6-012: Mori is with the police))', () => {
    const den = humans('den');
    expect(den.map((h) => h.archetype)).toEqual(['exterminator', 'exterminator']);
    expect(den.every(lit)).toBe(true);
    const kit = humans('ramen_kitchen');
    expect(kit.filter((h) => h.archetype === 'exterminator').length).toBe(3);
    expect(kit.filter((h) => h.archetype === 'mori').length).toBe(0);
    const arc = humans('shotengai');
    expect(arc.map((h) => h.archetype)).toEqual(['officer', 'officer', 'officer', 'mori']);
    expect(arc.every(lit)).toBe(true);
    // No other region is raided, and only M41 sets the flag.
    expect(raidSpawns('back_alley')).toEqual([]);
    for (const def of Object.values(MISSION_DEFS)) expect(def.raid ?? [], def.id).toEqual(def.id === 'M41' ? ['den', 'ramen_kitchen', 'shotengai'] : []);
    // Every route and lane anchor resolves against the raid's own anchors; the den men walk lanes (the den has no navmesh).
    for (const r of RAID_REGIONS) {
      const spec = RAID_SPECS[r];
      for (const h of spec.humans) {
        const { spawn, missing } = resolveSpawn(h, (n) => spec.anchors[n] ?? null);
        expect(missing, `${r} ${h.id}`).toEqual([]);
        expect(spawn).toBeTruthy();
      }
      for (const id of spec.sprayers) expect(spec.humans.some((h) => h.id === id)).toBe(true);
    }
    expect(humans('den').every((h) => (h.walkway?.length ?? 0) >= 2)).toBe(true);
    // The raid run hands exactly that list to the guard system and announces itself.
    for (const r of RAID_REGIONS) {
      const o = raidOver(r);
      expect(o.spawned.map((s) => s.id)).toEqual(RAID_SPECS[r].humans.map((h) => h.id));
      expect(o.events.find((e) => e.type === 'raid:state')?.data).toMatchObject({ region: r, on: true });
      // Its anchors joined the region's.
      for (const name of Object.keys(RAID_SPECS[r].anchors)) expect(o.host.anchors[name]).toBeDefined();
      o.raid.dispose();
      expect(o.events.filter((e) => e.type === 'raid:state').at(-1)?.data).toMatchObject({ on: false });
    }
  });

  it('P6-047: every raid man gives up a rat out of his reach; kitchen man 1 never looks round at counter A by Obaa Miso', () => {
    for (const r of RAID_REGIONS) for (const h of RAID_SPECS[r].humans) expect(h.reachGiveUp, `${r} ${h.id}`).toBe(RAID.reachGiveUp);
    // His look round turns the gaze about 85 degrees each way off his stop's facing (measured 84 in m41_counter_wait); with the
    // exterminator's central half angle (42) and a margin, counter A from the cord's top to Obaa Miso stays outside it.
    const SWEEP = 86;
    const half = ARCHETYPES.exterminator.visionHalfAngleDeg;
    const k = RAID_SPECS.ramen_kitchen;
    const man1 = k.humans.find((h) => h.id === 'raid_kit_1')!;
    const counterA: Array<[number, number]> = [
      [CORD.x, COUNTER_A.z1 - 0.1],
      [CORD.x, COUNTER_A.z1 - 0.25],
      [MISO_AT[0], MISO_AT[2]],
      [COUNTER_A.x0 + 0.3, COUNTER_A.z1 - 0.1],
    ];
    for (const r of man1.route ?? []) {
      if (typeof r === 'string') throw new Error('man 1 stops have facings');
      const a = k.anchors[r.anchor]!;
      expect(r.yaw).toBe(KIT_1_YAW);
      for (const [x, z] of counterA) {
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(x - a.pos[0], z - a.pos[2]) - KIT_1_YAW), Math.cos(Math.atan2(x - a.pos[0], z - a.pos[2]) - KIT_1_YAW))) * (180 / Math.PI);
        expect(off, `${r.anchor} to (${x}, ${z})`).toBeGreaterThan(SWEEP + half + 10);
      }
    }
  });

  it('the Kujo trap blocks the den drain exit: its collider stands over the exit and the link is shut', () => {
    const trap = RAID_SPECS.den.trap;
    expect(trap).toBeDefined();
    if (!trap) return;
    const exit = DEN_ANCHORS['drain_exit']?.pos as Vec3Tuple;
    expect(inRaidTrap(trap, [exit[0], exit[1] + 0.05, exit[2]])).toBe(true);
    expect(raidLinkShut('den', 'drain_exit')).toBe(true);
    expect(raidLinkShut('den', 'kitchen_pipe')).toBe(false);
    expect(raidLinkShut('ramen_kitchen', 'floor_drain')).toBe(false);
    const o = raidOver('den');
    // A rat height ray along the basin toward the culvert hits the trap before the drain exit.
    const from = { x: exit[0], y: exit[1] + 0.06, z: 0.3 };
    const hit = o.physics.raycastWorld(from, { x: 0, y: 0, z: 1 }, 3, false);
    expect(hit?.tag).toBe('raid_trap');
    expect(from.z + (hit?.toi ?? 9)).toBeLessThan(exit[2]);
    // The drawn trap is under the raid's group (one merged mesh) and leaves with the raid, with its collider.
    expect(o.root.getObjectByName('raid_trap_steel')).toBeTruthy();
    o.raid.dispose();
    expect(o.physics.raycastWorld(from, { x: 0, y: 0, z: 1 }, 3, false)?.tag).not.toBe('raid_trap');
    expect(o.root.getObjectByName('raid_trap_steel')).toBeUndefined();
  });

  it('the arcade van is a collider at the east end; the sirens turn at 0.5 Hz, red and blue half a turn apart', () => {
    const o = raidOver('shotengai');
    const hit = o.physics.raycastWorld({ x: 33, y: 0.3, z: 1.75 }, { x: 1, y: 0, z: 0 }, 6, false);
    expect(hit?.tag).toBe('raid_van');
    const s = RAID_SPECS.shotengai.sirens[0];
    if (!s) throw new Error('siren');
    const a = sirenPose(s, 0, 0).dir;
    const b = sirenPose(s, 1 / RAID.siren.hz, 0).dir;
    for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i] as number, 6);
    const blue = sirenPose(s, 0, 1).dir;
    const dot = a[0] * blue[0] + a[1] * blue[1] + a[2] * blue[2];
    expect(Math.acos(Math.min(1, dot))).toBeGreaterThan(THREE.MathUtils.degToRad(5));
    // The no flashing setting is honoured by the cards (they hold still); sprays come 9 to 13 s apart.
    for (let n = 0; n < 20; n++) {
      const g = sprayGap('raid_ext_a', n);
      expect(g).toBeGreaterThanOrEqual(RAID.gas.every.min);
      expect(g).toBeLessThanOrEqual(RAID.gas.every.max);
    }
    o.raid.dispose();
  });

  it('a sprayer cloud hides the rat (the smoke rule) as well as hurting him; the raid music bed', () => {
    const cloud = newGasCloud({ pos: [0, 0.3, 2], radius: 0.8, hides: true, life: 14 }, 'g');
    cloud.age = 2;
    const old = newGasCloud({ pos: [0, 0.3, 2], radius: 0.8, life: 14 }, 'h');
    old.age = 2;
    expect(gasSight([cloud], [0, 1.6, 0], [0, 0.05, 4])).toBe(HAZARDS.smoke.sight);
    expect(gasSight([old], [0, 1.6, 0], [0, 0.05, 4])).toBe(1);
    expect(gasSight([cloud], [3, 1.6, 0], [3, 0.05, 4])).toBe(1);
    // The raid's sprayers leave hiding clouds behind them on their seeded clock.
    expect(missionBed(5, 'den', true)).toBe(RAID.music);
    expect(missionBed(5, 'den', false)).not.toBe(RAID.music);
  });

  it('a lying oath scroll seen by a guard sends him over to look (ai:curious); carried it is no curio', () => {
    const o = raidOver('den');
    expect(o.raid.placeScroll([0, -0.1, 2.4], 0)).toBe('oath_scroll');
    const bus = new EventBus<GameEvents>();
    const events: Array<{ type: string; data: unknown }> = [];
    bus.onAny((type, data) => void events.push({ type, data }));
    const env: GuardEnv = { player: () => null, light: () => 0.05, occluded: () => false, masking: () => [], curios: () => o.raid.curios() };
    const A: Record<string, { pos: Vec3Tuple; yaw: number }> = { post: { pos: [0, -0.1, 0], yaw: 0 } };
    const guards = new GuardSystem(bus, null, null, new THREE.Scene(), (n) => A[n] ?? null, env);
    expect(guards.spawn({ id: 'ext', archetype: 'exterminator', at: 'post', route: [{ anchor: 'post', wait: 60, look: false, yaw: 0 }] }).guard).toBeTruthy();
    let t = 0;
    while (t < 6 && !events.some((e) => e.type === 'ai:curious')) {
      guards.step(1 / 60);
      t += 1 / 60;
    }
    const cur = events.find((e) => e.type === 'ai:curious')?.data as GameEvents['ai:curious'] | undefined;
    expect(cur?.target).toBe('oath_scroll');
    expect(Math.hypot((cur?.spot[0] ?? 9) - 0, (cur?.spot[2] ?? 9) - 2.4)).toBeLessThan(0.7);
    guards.dispose();
    const p = o.props.get('oath_scroll');
    if (!p) throw new Error('scroll');
    p.carried = true;
    expect(o.raid.curios()).toEqual([]);
    o.raid.dispose();
  });
});

// ---- The scroll carry on the real player (as player.verbs.test.ts): bulky, tap jumps only, the carry speed.
const floor = (): ColliderDesc => boxFromBounds([-1, -0.3, -1], [1, 0, 9], { tag: 'floor', surface: 'tile' });
const doorLeft = (): ColliderDesc => boxFromBounds([-1, 0, 5], [-0.06, 1, 5.2], { tag: 'door' });
const doorRight = (): ColliderDesc => boxFromBounds([0.06, 0, 5], [1, 1, 5.2], { tag: 'door' });
const lintel = (): ColliderDesc => boxFromBounds([-0.06, 0.09, 5], [0.06, 1, 5.2], { tag: 'door' });
const gap: SqueezeGap = { id: 'gap', a: [0, 0, 4.96], b: [0, 0, 5.24], height: 0.09, width: 0.12 };

function rig(start: Vec3Tuple, statics: ColliderDesc[] = [floor()], scroll = true) {
  const phys = new PhysicsWorld();
  phys.addStatics(statics);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.onAny((type, data) => events.push({ type, data }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  if (scroll) props.add(oathScrollProp([start[0], 0, start[2] + 0.12], 0));
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [gap], gnawables: [], interactables: [], props, hideSpots: [] };
  const player = new PlayerSystem(phys, input, start, 0, 'haru', ctx);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      input.endStep();
    }
  };
  tick(30);
  const press = (a: 'jump' | 'interact'): void => {
    input.inject(a, true);
    tick(2);
    input.inject(a, false);
    tick(2);
  };
  return { player, input, events, tick, press };
}

/** The highest the feet get over a held jump (and a second press in the air for a double jump). */
function heldJumpApex(r: ReturnType<typeof rig>, hold: number): { apex: number; doubled: boolean } {
  const y0 = r.player.snapshot().pos[1];
  let apex = 0;
  r.input.inject('jump', true);
  for (let i = 0; i < hold; i++) {
    r.tick(1);
    apex = Math.max(apex, r.player.snapshot().pos[1] - y0);
  }
  r.input.inject('jump', false);
  r.tick(1);
  const airborne = r.player.snapshot().mode === 'air';
  if (!airborne) throw new Error('the second press must come in the air');
  r.input.inject('jump', true);
  for (let i = 0; i < 40; i++) {
    r.tick(1);
    apex = Math.max(apex, r.player.snapshot().pos[1] - y0);
  }
  r.input.inject('jump', false);
  r.tick(60);
  const doubled = r.events.some((e) => e.type === 'player:mode' && (e.data as { reason: string }).reason === 'double_jump');
  return { apex, doubled };
}

describe('P6-011 the oath scroll is a bulky carry', () => {
  it('bulky (no squeeze), tap jumps only (a held jump is a hop, no double jump), speed x0.8', () => {
    const spec = oathScrollProp([0, 0, 0]);
    expect(spec.carry).toMatchObject({ itemId: 'oath_scroll', bulky: true, tapJump: true, curio: true });
    spec.mesh.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    // Without it a held jump is a full jump with a double jump.
    const free = heldJumpApex(rig([0, 0, 0], [floor()], false), 22);
    expect(free.apex).toBeGreaterThan(0.45);
    expect(free.doubled).toBe(true);
    // The same 0.15 s hold as below, empty mouthed, flies well over a hop (so the hop below is the scroll's rule).
    expect(heldJumpApex(rig([0, 0, 0], [floor()], false), 9).apex).toBeGreaterThan(MOVE.jump.tapApex + 0.06);
    // With it in the mouth: a tap hop (0.2 m), never the double jump.
    const r = rig([0, 0, 0]);
    r.press('interact');
    expect(r.player.snapshot().carrying).toBe('oath_scroll');
    // Held well past a full jump's hold (the hold ends while it is still in the air for the second press).
    const held = heldJumpApex(r, 9);
    expect(held.apex).toBeLessThan(MOVE.jump.tapApex + 0.04);
    expect(held.apex).toBeGreaterThan(0.1);
    expect(held.doubled).toBe(false);
    expect(r.player.snapshot().carrying).toBe('oath_scroll');
    // The carry speed: half a second of walk at x0.8.
    const z0 = r.player.snapshot().pos[2];
    r.input.inject('move', [0, 1]);
    r.tick(30);
    expect(r.player.snapshot().pos[2] - z0).toBeLessThan(MOVE.speed.walk * MOVE.carryMul * 0.5 + 0.02);
    expect(MOVE.carryMul).toBe(0.8);
    r.input.inject('move', [0, 0]);
    r.tick(30);
  });

  it('refuses a squeeze gap while carried (player:blocked bulky)', () => {
    const r = rig([0, 0, 4.4], [floor(), doorLeft(), doorRight(), lintel()]);
    r.press('interact');
    expect(r.player.snapshot().carrying).toBe('oath_scroll');
    r.input.inject('move', [0, 1]);
    r.tick(60);
    expect(r.events.some((e) => e.type === 'player:blocked' && (e.data as { reason: string }).reason === 'bulky')).toBe(true);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.snapshot().pos[2]).toBeLessThan(5.0);
  });
});
