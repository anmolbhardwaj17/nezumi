import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { collectRegionLights } from '../../systems/lightSources';
import type { Gnawable } from '../../systems/gnaw';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import { stealthLabCctv } from '../../world/regions/stealth_lab';
import { GuardSystem } from './guards';
import type { PlayerView } from './guard';

// P3-010: the real CCTV lab (physics, navmesh, lights) headless: the camera spots a rat walking in the lit pool and sends
// the cook to the spot; its cable joins the region's gnawables.

const AMBIENT = 0.195;
const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
  await initNav();
});

async function makeLab() {
  const built = await stealthLabCctv.build({ quality: { level: 'low' } as never }, { time: 'night', weather: 'clear', era: 'present' });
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
  const rat = { pos: [-2.3, 0, 1.6] as Vec3Tuple, movement: 'walk' as PlayerView['movement'] };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = new THREE.Scene();
  const gnawables: Gnawable[] = [];
  const view = (): PlayerView => ({ pos: rat.pos, movement: rat.movement, scale: 1, hidden: false });
  const guards = new GuardSystem(bus, physics, nav, scene, anchor, { player: view, light, occluded, masking: () => [] }, [], (g) => {
    gnawables.push(g);
    return () => void gnawables.splice(gnawables.indexOf(g), 1);
  });
  for (const spec of built.actors ?? []) guards.spawn(spec);
  const step = (): void => {
    guards.step(DT);
    physics.step();
    time += DT;
  };
  return { built, guards, rat, light, events, gnawables, step, now: () => time, dispose(): void {
    guards.dispose();
    nav.dispose();
    physics.dispose();
    built.dispose();
  } };
}

describe('CCTV camera in the stealth lab', () => {
  let lab: Awaited<ReturnType<typeof makeLab>>;
  afterAll(() => lab?.dispose());

  it('spawns from ActorSpawn kind camera with its cable in the gnawables and its model and cone in the scene', async () => {
    lab = await makeLab();
    const cam = lab.guards.cameraInfo('cctv')[0];
    expect(cam).toBeDefined();
    expect(lab.guards.info().map((g) => g.id)).toEqual(['cook']);
    expect(lab.gnawables.map((g) => g.id)).toEqual(['cctv_cable']);
    expect(lab.guards.camera('cctv')?.model.object.parent).not.toBeNull();
    expect(lab.guards.camera('cctv')?.model.stats().triangles).toBeLessThan(3000);
  });

  it('a rat walking in the lit pool takes it to alert and the cook walks to the spot', () => {
    // The pool's middle, in the sweep (about 20 degrees west of the camera's heading, 1.4 m out).
    const pace: Vec3Tuple[] = [[-1.0, 0, 1.45], [-0.1, 0, 1.45]];
    let k = 0;
    let s = 0;
    let alertAt = -1;
    for (let i = 0; i < 60 * 30 && alertAt < 0; i++) {
      // Walk back and forth at 1.1 m/s.
      const goal = pace[k % 2] as Vec3Tuple;
      const dx = goal[0] - lab.rat.pos[0];
      const step = Math.min(Math.abs(dx), 1.1 * DT);
      lab.rat.pos = [lab.rat.pos[0] + Math.sign(dx) * step, 0, 1.45];
      if (Math.abs(dx) < 1e-3) k++;
      lab.step();
      s++;
      if (lab.guards.camera('cctv')?.state === 'alert') alertAt = lab.now();
    }
    expect(lab.light()).toBeGreaterThan(0.4);
    expect(alertAt).toBeGreaterThan(0);
    const call = lab.events.find((e) => e.type === 'ai:camera' && (e.data as { phase: string }).phase === 'call');
    expect((call?.data as { by?: string }).by).toBe('cook');
    const spot = (call?.data as { pos: Vec3Tuple }).pos;
    // The rat slips off into the dark west strip; the cook goes to look where the camera saw it.
    lab.rat.pos = [-2.5, 0, 1.0];
    lab.rat.movement = 'still';
    let near = Infinity;
    let investigated = false;
    for (let i = 0; i < 60 * 20; i++) {
      lab.step();
      const g = lab.guards.info('cook')[0];
      if (g?.state === 'investigate') investigated = true;
      if (g) near = Math.min(near, Math.hypot(g.pos[0] - spot[0], g.pos[2] - spot[2]));
    }
    expect(investigated).toBe(true);
    expect(near).toBeLessThan(1.0);
  });

  it('gnawing the cable (its onDone) turns it off and takes it out of nothing else', () => {
    const g = lab.gnawables[0] as Gnawable;
    g.onDone?.();
    const cam = lab.guards.camera('cctv');
    expect(cam?.state).toBe('off');
    expect(lab.guards.cameraEyes()).toEqual([]);
    lab.guards.remove('cctv');
    expect(lab.gnawables).toEqual([]);
    expect(lab.guards.cameraInfo()).toEqual([]);
  });
});
