import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { collectRegionLights } from '../../systems/lightSources';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import { stealthLabFlashlight } from '../../world/regions/stealth_lab';
import { findCarrierLights } from './carrierLights';
import { GuardSystem } from './guards';
import type { PlayerView } from './guard';

// The real lab (physics, navmesh, lights) headless, with the flashlight officer (P2-020).
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const AMBIENT = 0.195;
const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
  await initNav();
});

async function makeLab() {
  const built = await stealthLabFlashlight.build({ quality: { level: 'low' } as never }, { time: 'night', weather: 'clear', era: 'present' });
  const physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  const nav = buildHumanNav(navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY }) as NavInput) as HumanNav;
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown; t: number }> = [];
  let time = 0;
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
  const rat = { pos: [-2.5, 0, -2.5] as Vec3Tuple };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = new THREE.Scene();
  const view = (): PlayerView => ({ pos: rat.pos, movement: 'sneak', scale: 1, hidden: false });
  const guards = new GuardSystem(bus, physics, nav, scene, anchor, { player: view, light, occluded, masking: () => [], addLight: (s) => lights.add(s) }, findCarrierLights(built.root));
  for (const spec of built.actors ?? []) guards.spawn(spec);
  const step = (): void => {
    guards.step(DT);
    physics.step();
    time += DT;
  };
  return {
    built,
    guards,
    lights,
    rat,
    light,
    events,
    step,
    now: () => time,
    officer: () => guards.info('officer')[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>,
    dispose(): void {
      guards.dispose();
      nav.dispose();
      physics.dispose();
      built.dispose();
    },
  };
}

describe('flashlight in the stealth lab', () => {
  let lab: Awaited<ReturnType<typeof makeLab>>;
  afterAll(() => lab?.dispose());

  it('the officer carries a real spot light from the pool, registered with the sampler, under 4 draw calls', async () => {
    lab = await makeLab();
    for (let i = 0; i < 30; i++) lab.step();
    const g = lab.guards.get('officer');
    expect(g?.torch).toBeTruthy();
    expect(g?.torch?.drawCalls).toBeLessThan(4);
    expect(g?.torch?.light).toBe(findCarrierLights(lab.built.root)[0]);
    expect(lab.guards.carriers.stats().extra).toBe(0);
    expect(lab.lights.sources.some((s) => s.id === 'flashlight:officer')).toBe(true);
    const f = lab.officer().flashlight;
    expect(f?.on).toBe(true);
    // Forward (west) and down.
    expect(f?.dir[0]).toBeLessThan(-0.8);
    expect(f?.dir[1]).toBeLessThan(-0.2);
  });

  it('the beam over a sneaking rat in the dark lifts its light from under 0.3 to over 0.7 and he turns suspicious', async () => {
    lab?.dispose();
    lab = await makeLab();
    // Settle at the post, then sneak north along the dark west wall.
    for (let i = 0; i < 60; i++) lab.step();
    let minDark = 1;
    let firstLit = -1;
    let maxLight = 0;
    let suspiciousAt = -1;
    let meterBeforeLit = 0;
    const speed = 0.3;
    for (let i = 0; i < 60 * 40 && suspiciousAt < 0; i++) {
      lab.rat.pos = [-2.5, 0, Math.min(2.5, lab.rat.pos[2] + speed * DT)];
      lab.step();
      const l = lab.light();
      const o = lab.officer();
      if (firstLit < 0) {
        minDark = Math.min(minDark, l);
        meterBeforeLit = Math.max(meterBeforeLit, o.meter);
      }
      if (l > 0.7 && firstLit < 0) firstLit = lab.now();
      maxLight = Math.max(maxLight, l);
      if (o.state === 'suspicious' && suspiciousAt < 0) suspiciousAt = lab.now();
    }
    expect(minDark).toBeLessThan(0.3);
    expect(firstLit).toBeGreaterThan(0);
    expect(maxLight).toBeGreaterThan(0.7);
    expect(meterBeforeLit).toBeLessThan(0.3);
    expect(suspiciousAt).toBeGreaterThan(0);
    // The beam did it: he turned suspicious within 2.5 s of the light going over 0.7.
    expect(suspiciousAt - firstLit).toBeLessThan(2.5);
    expect(suspiciousAt).toBeGreaterThanOrEqual(firstLit);
  });

  it('the beam sweeps left and right while he looks around; Mori gets only the light (his torch and cone are his own)', async () => {
    lab?.dispose();
    lab = await makeLab();
    lab.rat.pos = [2.8, 0, -2.8];
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      lab.step();
      const d = lab.officer().flashlight?.dir ?? [0, 0, 1];
      const yaw = Math.atan2(d[0], d[2]);
      lo = Math.min(lo, yaw);
      hi = Math.max(hi, yaw);
    }
    expect(hi - lo).toBeGreaterThan(0.6);
    const r = lab.guards.spawn({ id: 'mori', archetype: 'mori', at: 'far_corner', flashlight: true });
    expect(r.guard?.torch?.drawCalls).toBe(0);
    // The pool had one light (the officer's): Mori's is made beyond it.
    expect(lab.guards.carriers.stats().extra).toBe(1);
    lab.step();
    expect(lab.lights.sources.some((s) => s.id === 'flashlight:mori')).toBe(true);
    lab.guards.remove('mori');
    expect(lab.lights.sources.some((s) => s.id === 'flashlight:mori')).toBe(false);
    expect(lab.guards.carriers.stats().free).toBe(1);
  });
});
