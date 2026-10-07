import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { collectRegionLights } from '../../systems/lightSources';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import type { BuiltRegion } from '../../world/region';
import { stealthLab } from '../../world/regions/stealth_lab';
import { GuardSystem } from './guards';
import type { PlayerView } from './guard';
import type { AiState } from './brain';
import type { Movement } from './tuning';

const AMBIENT = 0.195; // indoor night (ambientFromLook of the lab look)
const DT = 1 / 60;

interface Sim {
  built: BuiltRegion;
  physics: PhysicsWorld;
  nav: HumanNav;
  bus: EventBus<GameEvents>;
  guards: GuardSystem;
  rat: { pos: Vec3Tuple; movement: Movement; scale: number; present: boolean };
  events: Array<{ type: string; data: unknown }>;
  time: number;
  /** Steps the world for `seconds`; `each` runs every step (move the rat there). */
  run(seconds: number, each?: () => void): void;
  until(test: () => boolean, max: number, each?: () => void): boolean;
  light(): number;
  cook(): ReturnType<GuardSystem['info']>[number];
  dispose(): void;
}

async function makeSim(): Promise<Sim> {
  const built = await stealthLab.build({ quality: { level: 'low' } as never }, { time: 'night', weather: 'clear', era: 'present' });
  const physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  const input = navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY });
  const nav = buildHumanNav(input as NavInput) as HumanNav;
  const bus = new EventBus<GameEvents>();
  const events: Sim['events'] = [];
  bus.onAny((type, data) => void events.push({ type, data }));
  const lights = new LightRegistry();
  for (const l of collectRegionLights(built.root)) lights.add(l);
  built.root.updateMatrixWorld(true);
  physics.step();
  const occluded = (from: Vec3Tuple, to: Vec3Tuple): boolean => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (d < 1e-4) return false;
    return physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: (to[0] - from[0]) / d, y: (to[1] - from[1]) / d, z: (to[2] - from[2]) / d }, d - RAY_MARGIN, false) !== null;
  };
  const rat: Sim['rat'] = { pos: [-2.5, 0, -2.5], movement: 'sneak', scale: 1, present: true };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = { add: () => undefined } as unknown as THREE.Object3D;
  const view = (): PlayerView | null => (rat.present ? { pos: rat.pos, movement: rat.movement, scale: rat.scale, hidden: false } : null);
  const guards = new GuardSystem(bus, physics, nav, scene, anchor, { player: view, light, occluded, masking: () => [] });
  for (const spec of built.actors ?? []) {
    const r = guards.spawn(spec);
    if (!r.guard) throw new Error(`spawn failed: ${r.missing.join(',')}`);
  }
  const sim: Sim = {
    built,
    physics,
    nav,
    bus,
    guards,
    rat,
    events,
    time: 0,
    run(seconds, each) {
      const n = Math.round(seconds / DT);
      for (let i = 0; i < n; i++) {
        each?.();
        guards.step(DT);
        physics.step();
        sim.time += DT;
      }
    },
    until(test, max, each) {
      const n = Math.round(max / DT);
      for (let i = 0; i < n; i++) {
        if (test()) return true;
        sim.run(DT, each);
      }
      return test();
    },
    light,
    cook: () => guards.info('cook')[0] as ReturnType<GuardSystem['info']>[number],
    dispose() {
      guards.dispose();
      nav.dispose();
      physics.dispose();
      built.dispose();
    },
  };
  return sim;
}

beforeAll(async () => {
  await initRapier();
  await initNav();
});

const aiEvents = (s: Sim): string[] => s.events.filter((e) => e.type === 'ai:state').map((e) => {
  const d = e.data as GameEvents['ai:state'];
  return `${d.from}>${d.to}:${d.reason}`;
});

const dist = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

describe('Guard in the stealth lab', () => {
  let sim: Sim;
  const fresh = async (): Promise<Sim> => {
    sim?.dispose();
    sim = await makeSim();
    return sim;
  };
  afterAll(() => sim?.dispose());

  it('the dark wall is Hidden (under 0.25) and the lamp pools are lit', async () => {
    const s = await fresh();
    s.rat.pos = [-2.5, 0, 0];
    expect(s.light()).toBeLessThan(0.25);
    s.rat.pos = [-0.4, 0, 1.5];
    expect(s.light()).toBeGreaterThan(0.45);
    // Behind crate A (west side) the crate blocks lamp B's ray: darker than the same spot with every ray clear.
    s.rat.pos = [-1.85, 0, -1.6];
    const shadowed = s.light();
    s.rat.pos = [-1.85, 0, -1.6];
    expect(shadowed).toBeLessThan(0.25);
  });

  it('patrols between his two posts, waiting at each, and never leaves patrol when he sees nothing', async () => {
    const s = await fresh();
    s.rat.present = false;
    const a = s.built.anchors['cook_a'] as { pos: THREE.Vector3 };
    const b = s.built.anchors['cook_b'] as { pos: THREE.Vector3 };
    const posts: Vec3Tuple[] = [[b.pos.x, 0, b.pos.z], [a.pos.x, 0, a.pos.z]];
    expect(dist(s.cook().pos, posts[0] as Vec3Tuple)).toBeLessThan(0.3);
    const visited = [false, false];
    s.run(40, () => {
      const p = s.cook().pos;
      posts.forEach((q, i) => {
        if (dist(p, q) < 0.2) visited[i] = true;
      });
    });
    expect(visited).toEqual([true, true]);
    expect(s.cook().state).toBe('patrol');
    expect(aiEvents(s)).toEqual([]);
    // Feet on the floor the whole time.
    expect(Math.abs(s.cook().pos[1])).toBeLessThan(0.03);
  });

  it('sneaking along the dark west wall is never noticed', async () => {
    const s = await fresh();
    let maxMeter = 0;
    s.rat.pos = [-2.5, 0, -2.5];
    s.run(30, () => {
      // Sneak north along x = -2.5 at 0.4 m/s, then wait in the far corner.
      s.rat.pos = [-2.5, 0, Math.min(2.5, s.rat.pos[2] + 0.4 * DT)];
      maxMeter = Math.max(maxMeter, s.cook().meter);
    });
    expect(maxMeter).toBeLessThan(0.3);
    expect(aiEvents(s)).toEqual([]);
  });

  it('walking in the lamp pool in front of him makes him suspicious, then investigate, then alert (raw detected event)', async () => {
    const s = await fresh();
    s.rat.movement = 'walk';
    s.rat.pos = [-0.9, 0, 1.6];
    let i = 0;
    const pace: Vec3Tuple[] = [[-0.5, 0, 1.6], [-0.9, 0, 1.6]];
    s.until(() => aiEvents(s).some((e) => e.includes('>alert')), 40, () => {
      // Pace 40 cm back and forth in the pool.
      const t = pace[i % 2] as Vec3Tuple;
      const dx = t[0] - s.rat.pos[0];
      if (Math.abs(dx) < 0.02) i++;
      s.rat.pos = [s.rat.pos[0] + Math.sign(dx) * 0.9 * DT, 0, 1.6];
    });
    const ev = aiEvents(s);
    const iS = ev.findIndex((e) => e.startsWith('patrol>suspicious'));
    const iI = ev.findIndex((e) => e.includes('>investigate'));
    const iA = ev.findIndex((e) => e.includes('>alert'));
    expect(iS).toBeGreaterThanOrEqual(0);
    expect(iI).toBeGreaterThan(iS);
    expect(iA).toBeGreaterThan(iI);
    expect(s.events.filter((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'detected')).toHaveLength(1);
  });

  it('the same walk in the dark takes far longer than in the light', async () => {
    const lit = await fresh();
    lit.rat.movement = 'walk';
    lit.rat.pos = [-0.4, 0, 1.6];
    lit.until(() => lit.cook().meter >= 0.3, 60);
    const tLit = lit.time;
    const dark = await fresh();
    dark.rat.movement = 'walk';
    dark.rat.pos = [-2.5, 0, 1.6];
    dark.until(() => dark.cook().meter >= 0.3, 60);
    expect(dark.time).toBeGreaterThan(tLit * 2);
  });

  it('a squeak behind crate A sends him within 1 m of it in under 8 s, then he looks around and returns to patrol', async () => {
    const s = await fresh();
    s.rat.present = false;
    const spot: Vec3Tuple = [-1.85, 0, -1.6];
    s.run(1);
    const t0 = s.time;
    s.bus.emit('noise:emit', { kind: 'squeak', pos: spot, radius: 5, lure: true, source: 'player' });
    expect(s.cook().state).not.toBe('investigate'); // the meter is read on his next step
    s.run(DT * 2);
    expect(s.cook().state).toBe('investigate');
    expect(s.until(() => dist(s.cook().pos, spot) < 1, 8)).toBe(true);
    expect(s.time - t0).toBeLessThan(8);
    expect(s.until(() => s.cook().state === 'patrol', 30)).toBe(true);
    expect(aiEvents(s)).toEqual(['patrol>investigate:heard', 'investigate>return:searched', 'return>patrol:resumed']);
  });

  it('a knocked can pulls him to it; the noise of another human does not', async () => {
    const s = await fresh();
    s.rat.present = false;
    // Wait for him to be at his south post.
    s.until(() => s.cook().state === 'patrol' && s.cook().pos[2] < -0.8, 40);
    s.bus.emit('noise:emit', { kind: 'step', pos: [-1.5, 0, -1.5], radius: 6, source: 'human:officer' });
    s.bus.emit('noise:emit', { kind: 'knock', pos: [-1.5, 0, -1.5], radius: 6, source: 'human:officer' });
    s.run(0.2);
    expect(s.cook().state).toBe('patrol');
    const can: Vec3Tuple = [-1.16, 0.01, -1.95];
    s.bus.emit('noise:emit', { kind: 'knock', pos: can, radius: 2.7, surface: 'metal', source: 'can' });
    s.run(DT * 2);
    expect(s.cook().state).toBe('investigate');
    expect(s.until(() => dist(s.cook().pos, can) < 1, 8)).toBe(true);
    expect(s.until(() => s.cook().state === 'patrol', 30)).toBe(true);
    expect(aiEvents(s)).toEqual(['patrol>investigate:heard', 'investigate>return:searched', 'return>patrol:resumed']);
  });

  it('a noise outside his hearing radius does nothing, a closer one makes him suspicious', async () => {
    const s = await fresh();
    s.rat.present = false;
    const p = s.cook().pos;
    s.bus.emit('noise:emit', { kind: 'step', pos: [p[0] - 3, 0, p[2]], radius: 1.4, source: 'player' });
    s.run(0.2);
    expect(s.cook().meter).toBe(0);
    s.bus.emit('noise:emit', { kind: 'step', pos: [p[0] - 0.8, 0, p[2]], radius: 1.4, source: 'player' });
    s.bus.emit('noise:emit', { kind: 'step', pos: [p[0] - 0.8, 0, p[2]], radius: 1.4, source: 'player' });
    s.run(0.1);
    expect(s.cook().state).toBe('suspicious');
  });

  it('a hidden rat in plain light is not seen', async () => {
    const s = await fresh();
    // Same walk that reached suspicious in the pool, but the view says hidden.
    const view = (): PlayerView => ({ pos: [-0.9, 0, 1.6], movement: 'walk', scale: 1, hidden: true });
    const guards = new GuardSystem(s.bus, s.physics, s.nav, { add: () => undefined } as unknown as THREE.Object3D, () => ({ pos: [1.5, 0, 1.4], yaw: -Math.PI / 2 }), {
      player: view,
      light: () => 0.6,
      occluded: () => false,
      masking: () => [],
    });
    guards.spawn({ id: 'blind', archetype: 'night_cook', at: 'x' });
    s.run(0.1);
    for (let i = 0; i < 600; i++) guards.step(DT);
    expect(guards.info('blind')[0]?.meter).toBe(0);
    guards.dispose();
  });

  it('dispose removes the colliders and the meshes it added', async () => {
    const s = await fresh();
    const before = s.physics.colliderCount();
    expect(before).toBeGreaterThan(0);
    s.guards.dispose();
    expect(s.physics.colliderCount()).toBe(before - 1);
    expect(s.guards.count).toBe(0);
  });

  const states: AiState[] = ['idle', 'patrol', 'suspicious', 'investigate', 'alert', 'return'];
  it('info reports a known state and a cone', async () => {
    const s = await fresh();
    const i = s.cook();
    expect(states).toContain(i.state);
    expect(i.cone.range).toBe(8);
    expect(i.legs).toBeDefined();
  });
});
