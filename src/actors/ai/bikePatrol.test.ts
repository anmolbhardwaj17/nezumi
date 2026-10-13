import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { QUALITY_PRESETS } from '../../render/quality';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { collectRegionLights } from '../../systems/lightSources';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import { shotengai } from '../../world/regions/shotengai';
import { BIKE_LANE, BIKE_LANE_X_VENDING, BIKE_LANE_Z, VENDING, VENDING_FRONT } from '../../world/regions/shotengai/layout';
import { findCarrierLights } from './carrierLights';
import { GuardSystem } from './guards';
import type { PlayerView } from './guard';
import type { ActorSpawn } from './spawn';

// The bicycle patrol (P2-020) headless on the real arcade: colliders, navmesh, lights, the officer's brain and ride.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DT = 1 / 60;
/** About the arcade's night ambient (the browser scenario reads the real one). */
const AMBIENT = 0.12;

beforeAll(async () => {
  await initRapier();
  await initNav();
});

const PATROL: ActorSpawn = {
  id: 'bike_officer',
  archetype: 'officer',
  bike: { lane: BIKE_LANE.map((_, i) => `bike_lane_${i}`), period: 60, offset: 2 },
};

async function makeArcade() {
  const built = await shotengai.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  const physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  const nav = buildHumanNav(navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY }) as NavInput) as HumanNav;
  const bus = new EventBus<GameEvents>();
  let time = 0;
  const events: Array<{ type: string; data: unknown; t: number }> = [];
  bus.onAny((type, data) => void events.push({ type, data, t: time }));
  const lights = new LightRegistry();
  for (const l of collectRegionLights(built.root)) lights.add(l);
  built.root.updateMatrixWorld(true);
  physics.step();
  const occluded = (from: Vec3Tuple, to: Vec3Tuple): boolean => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (d < 1e-4) return false;
    return physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: (to[0] - from[0]) / d, y: (to[1] - from[1]) / d, z: (to[2] - from[2]) / d }, d - RAY_MARGIN, false) !== null;
  };
  const rat = { pos: [6, 0, VENDING_FRONT + 0.23] as Vec3Tuple, movement: 'still' as PlayerView['movement'] };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = new THREE.Scene();
  const view = (): PlayerView => ({ pos: rat.pos, movement: rat.movement, scale: 1, hidden: false });
  const guards = new GuardSystem(bus, physics, nav, scene, anchor, { player: view, light, occluded, masking: () => [], addLight: (s) => lights.add(s) }, findCarrierLights(built.root));
  const r = guards.spawn(PATROL);
  if (!r.guard) throw new Error(`spawn failed: ${r.missing.join(',')}`);
  return {
    guards,
    lights,
    rat,
    light,
    events,
    run(seconds: number, each?: () => void): void {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        each?.();
        guards.step(DT);
        physics.step();
        time += DT;
      }
    },
    now: () => time,
    officer: () => guards.info('bike_officer')[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>,
    dispose(): void {
      guards.dispose();
      nav.dispose();
      physics.dispose();
      built.dispose();
    },
  };
}

describe('bicycle patrol in the arcade', () => {
  let a: Awaited<ReturnType<typeof makeArcade>>;
  afterAll(() => a?.dispose());

  it('rides past the vending row every 60 s, rings first, takes the pooled light, and never sees a rat under a machine', async () => {
    a = await makeArcade();
    expect(a.guards.carriers.stats().extra).toBe(0);
    expect(a.lights.sources.some((s) => s.id === 'headlight:bike_officer')).toBe(true);
    expect(a.officer().away).toBe(true);
    // The rat sits in the pocket under the second vending machine.
    a.rat.pos = [VENDING.xs[1] as number, 0, VENDING_FRONT + 0.23];
    const passes: number[] = [];
    let lastX = -99;
    let maxMeter = 0;
    a.run(130, () => {
      const o = a.officer();
      if (!o.away && o.bike?.phase === 'riding' && lastX < BIKE_LANE_X_VENDING && o.pos[0] >= BIKE_LANE_X_VENDING && Math.abs(o.pos[2] - BIKE_LANE_Z) < 0.2) passes.push(a.now());
      lastX = o.away ? -99 : o.pos[0];
      maxMeter = Math.max(maxMeter, o.meter);
    });
    expect(passes.length).toBe(3);
    for (let k = 1; k < passes.length; k++) expect(Math.abs((passes[k] as number) - (passes[k - 1] as number) - 60)).toBeLessThan(2);
    const bells = a.events.filter((e) => e.type === 'ai:bike' && (e.data as GameEvents['ai:bike']).phase === 'bell').length;
    expect(bells).toBe(3);
    expect(a.events.filter((e) => e.type === 'sfx:play' && (e.data as GameEvents['sfx:play']).id === 'sfx_bicycle_bell').length).toBe(3);
    expect(maxMeter).toBeLessThan(0.3);
    expect(a.events.filter((e) => e.type === 'ai:state').length).toBe(0);
  });

  it('a rat standing in the headlight pool reads lit and is seen; he brakes, steps off, investigates, returns and rides on', async () => {
    a?.dispose();
    a = await makeArcade();
    // Standing on the lane ahead of the bike, east of the vending row.
    a.rat.pos = [13, 0, BIKE_LANE_Z];
    let maxLight = 0;
    const braked = (): boolean => a.events.some((e) => e.type === 'ai:bike' && (e.data as GameEvents['ai:bike']).phase === 'brake');
    for (let i = 0; i < 20 * 60 && !braked(); i++) {
      a.run(DT);
      maxLight = Math.max(maxLight, a.light());
    }
    const lightAtBrake = maxLight;
    // He rolls on toward it while he brakes: the pool comes over it.
    const stopped = (): boolean => a.events.some((e) => e.type === 'ai:bike' && (e.data as GameEvents['ai:bike']).phase === 'stopped');
    for (let i = 0; i < 5 * 60 && !stopped(); i++) {
      a.run(DT);
      maxLight = Math.max(maxLight, a.light());
    }
    expect(maxLight, `at brake ${lightAtBrake}`).toBeGreaterThanOrEqual(0.8);
    const states = a.events.filter((e) => e.type === 'ai:state').map((e) => (e.data as GameEvents['ai:state']).to);
    expect(states[0]).toMatch(/suspicious|investigate|alert/);
    const bike = (): string[] => a.events.filter((e) => e.type === 'ai:bike').map((e) => (e.data as GameEvents['ai:bike']).phase);
    expect(bike()).toEqual(['bell', 'enter', 'brake', 'stopped']);
    // The rat slips away out of sight (down the alley); he stops, steps off, investigates, gives up, walks back and rides on.
    a.rat.pos = [18.2, 0, 6.2];
    a.run(60);
    const all = a.events.filter((e) => e.type === 'ai:state').map((e) => `${(e.data as GameEvents['ai:state']).from}>${(e.data as GameEvents['ai:state']).to}`);
    expect(all.some((s) => s.endsWith('>return'))).toBe(true);
    expect(all.at(-1)).toBe('return>idle');
    expect(bike(), JSON.stringify({ bike: bike(), all })).toEqual(expect.arrayContaining(['mount', 'mounted', 'exit']));
    expect(bike().indexOf('mounted')).toBeGreaterThan(bike().indexOf('dismounted'));
  });
});
