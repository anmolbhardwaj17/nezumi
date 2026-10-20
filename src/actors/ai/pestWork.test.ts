import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { collectRegionLights } from '../../systems/lightSources';
import type { GasCloudSpec } from '../../systems/hazards';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import { LAB, stealthLabPest } from '../../world/regions/stealth_lab';
import { findCarrierLights, type CarrierHost } from './carrierLights';
import { GuardSystem } from './guards';
import { Guard, type PlayerView } from './guard';
import { BAIT_WORK, SPRAY_AT_RAT, WorkClock, baitSpot, sprayAtRatCloud, wantsSpray, workPose } from './humanWork';
import { resolveSpawn } from './spawn';
import { GAZE_BAND } from './tuning';
import type { Movement } from './tuning';

// P3-012: the exterminator's and the maintenance worker's work (humanWork.ts) as pure rules, and in the real pest lab headless
// (physics, navmesh, lights): the bait job, the chest torch's beam, the spray at a seen rat, a pup grabbed; the headlamp going
// up at a lamp check.

const AMBIENT = 0.195;
const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
  await initNav();
});

describe('work rules (pure)', () => {
  it('a bait job: start, the box laid at 1.4 s, the puff at 2.55 s, done at 3.8 s; kneel, then spray, then stand', () => {
    const w = new WorkClock({ kind: 'bait' });
    const seen: Array<{ t: number; type: string }> = [];
    let t = 0;
    for (let i = 0; i < 300 && !w.done; i++) {
      for (const e of w.step(DT)) seen.push({ t: Number(t.toFixed(3)), type: e.type });
      t += DT;
    }
    expect(seen.map((e) => e.type)).toEqual(['start', 'place', 'puff', 'end']);
    expect(Math.abs((seen[1]?.t ?? 0) - BAIT_WORK.place)).toBeLessThan(DT * 1.5);
    expect(Math.abs((seen[2]?.t ?? 0) - BAIT_WORK.puff)).toBeLessThan(DT * 1.5);
    expect(workPose('bait', 0.5).state).toBe('kneel');
    expect(workPose('bait', 3).state).toBe('spray');
    expect(workPose('bait', 3.6).state).toBe('idle');
    expect(workPose('lamp', 1).state).toBe('lamp');
    // Called away half way: one end, nothing after it.
    const c = new WorkClock({ kind: 'bait' });
    c.step(0.5);
    expect(c.holding).toBe(true);
    expect(c.end()).toEqual([{ type: 'end' }]);
    expect(c.step(1)).toEqual([]);
    expect(c.holding).toBe(false);
  });

  it('the spray at a rat: only when not calm, seen, in range and off cooldown; the puff on the line to it, 0.6 to 1.5 m out', () => {
    const base = { calm: false, sees: true, dist: 2, sinceLast: 99, busy: false };
    expect(wantsSpray(base)).toBe(true);
    expect(wantsSpray({ ...base, calm: true })).toBe(false);
    expect(wantsSpray({ ...base, sees: false })).toBe(false);
    expect(wantsSpray({ ...base, dist: SPRAY_AT_RAT.range + 0.1 })).toBe(false);
    expect(wantsSpray({ ...base, sinceLast: SPRAY_AT_RAT.cooldown - 0.1 })).toBe(false);
    expect(wantsSpray({ ...base, busy: true })).toBe(false);
    const far = sprayAtRatCloud([0, 0, 0], [0, 0, 2.4]);
    expect(far.pos).toEqual([0, SPRAY_AT_RAT.lift, SPRAY_AT_RAT.ahead]);
    expect(far.drift[2]).toBeCloseTo(SPRAY_AT_RAT.drift, 6);
    const near = sprayAtRatCloud([0, 0, 0], [0.3, 0, 0]);
    expect(near.pos[0]).toBeCloseTo(SPRAY_AT_RAT.near, 6);
    // The box goes at his left hand: facing west (yaw -PI/2) his left is north.
    const b = baitSpot([0, 0, 0], -Math.PI / 2);
    expect(b[0]).toBeCloseTo(-BAIT_WORK.hand[1], 6);
    expect(b[2]).toBeCloseTo(BAIT_WORK.hand[0], 6);
  });
});

async function makeLab() {
  const built = await stealthLabPest.build({ quality: { level: 'low' } as never }, { time: 'night', weather: 'clear', era: 'present' });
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
  const rat = { pos: [-2.5, 0, -2.5] as Vec3Tuple, movement: 'still' as Movement, present: true };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const pups: Array<{ id: string; pos: Vec3Tuple; movement: Movement; scale: number; hidden: boolean }> = [];
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = new THREE.Scene();
  const gas: GasCloudSpec[] = [];
  const view = (): PlayerView | null => (rat.present ? { pos: rat.pos, movement: rat.movement, scale: 1, hidden: false } : null);
  const guards = new GuardSystem(
    bus,
    physics,
    nav,
    scene,
    anchor,
    {
      player: view,
      light,
      occluded,
      masking: () => [],
      addLight: (s) => lights.add(s),
      escorts: () => pups.map((p) => ({ ...p, light: lightLevel(p.pos, lights.sources, AMBIENT, occluded), taken: true })),
      spawnGas: (spec) => {
        gas.push(spec);
        return `gas_${gas.length}`;
      },
    },
    findCarrierLights(built.root),
  );
  for (const spec of built.actors ?? []) guards.spawn(spec);
  const step = (): void => {
    guards.step(DT);
    physics.step();
    time += DT;
  };
  const work = (): Array<GameEvents['ai:work'] & { t: number }> => events.filter((e) => e.type === 'ai:work').map((e) => ({ ...(e.data as GameEvents['ai:work']), t: e.t }));
  return {
    built,
    guards,
    lights,
    rat,
    pups,
    gas,
    events,
    work,
    step,
    until(test: () => boolean, seconds: number, each?: () => void): boolean {
      for (let i = 0; i < seconds / DT; i++) {
        each?.();
        step();
        if (test()) return true;
      }
      return false;
    },
    now: () => time,
    pest: () => guards.info('exterminator')[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>,
    dispose(): void {
      guards.dispose();
      nav.dispose();
      physics.dispose();
      built.dispose();
    },
  };
}

describe('the exterminator in the pest lab', () => {
  let lab: Awaited<ReturnType<typeof makeLab>>;
  afterAll(() => lab?.dispose());

  it('lays a bait box at his post (kneeling, the box in his left hand), sprays a puff over it, then stands', async () => {
    lab = await makeLab();
    const poses = new Set<string>();
    let held = false;
    expect(
      lab.until(() => lab.work().some((e) => e.phase === 'end' && e.kind === 'bait'), 8, () => {
        const w = lab.pest().work;
        if (w) {
          poses.add(w.pose);
          if (w.holding) held = true;
        }
      }),
    ).toBe(true);
    const w = lab.work().filter((e) => e.kind === 'bait');
    expect(w.map((e) => e.phase)).toEqual(['start', 'place', 'puff', 'end']);
    expect(poses.has('kneel') && poses.has('spray')).toBe(true);
    expect(held).toBe(true);
    const place = w[1] as GameEvents['ai:work'] & { t: number };
    const start = w[0] as GameEvents['ai:work'] & { t: number };
    expect(place.t - start.t).toBeCloseTo(BAIT_WORK.place, 1);
    // The box is on the floor at his left (north of him, he faces west), about where the kneel's hand reaches.
    const want = baitSpot([LAB.pestPost.x, 0, LAB.pestPost.z], LAB.pestPost.yaw);
    expect(Math.hypot((place.at?.[0] ?? 9) - want[0], (place.at?.[2] ?? 9) - want[2])).toBeLessThan(0.15);
    expect(lab.guards.baitBoxes).toHaveLength(1);
    expect(lab.guards.baitBoxes[0]?.by).toBe('exterminator');
    // The puff over the box through the gas spawn API, from his sprayer.
    const puff = w[2] as GameEvents['ai:work'];
    expect(puff.gas).toBe('gas_1');
    const g = lab.gas[0] as GasCloudSpec;
    expect(g.source).toBe('sprayer:exterminator');
    expect(Math.hypot(g.pos[0] - (place.at?.[0] ?? 0), g.pos[2] - (place.at?.[2] ?? 0))).toBeLessThan(0.01);
    expect(g.radius).toBe(BAIT_WORK.radius);
    // Standing again (not kneeling), the job over, the box out of his hand; a calm guard.
    lab.until(() => false, 0.5);
    expect(lab.pest().work).toBeNull();
    expect(lab.pest().state).toBe('patrol');
  });

  it('his chest torch is a pooled carrier light registered with the sampler, and a rat in its beam is seen', () => {
    const g = lab.guards.get('exterminator');
    expect(g?.torch).toBeTruthy();
    expect(g?.torch?.light).toBe(findCarrierLights(lab.built.root)[0]);
    expect(lab.lights.sources.some((s) => s.id === 'flashlight:exterminator')).toBe(true);
    // The rat walks north along the dark west wall into the sweep of his beam.
    lab.rat.movement = 'walk';
    let beamAt = -1;
    expect(
      lab.until(() => lab.pest().state !== 'patrol', 40, () => {
        const p = lab.rat.pos;
        if (beamAt < 0 && lab.pest().beam > 0) beamAt = lab.now();
        if (p[2] < 1.6) lab.rat.pos = [-2.5, 0, p[2] + 0.5 * DT];
      }),
    ).toBe(true);
    expect(beamAt).toBeGreaterThan(0);
    expect(lab.pest().sees).toBe(true);
  });

  it('not calm and close enough, he sprays a puff at the rat he sees, once per cooldown', () => {
    lab.rat.movement = 'still';
    const sprays = (): Array<GameEvents['ai:work']> => lab.work().filter((e) => e.kind === 'spray' && e.phase === 'puff');
    expect(lab.until(() => sprays().length > 0, 20)).toBe(true);
    const puff = sprays()[0] as GameEvents['ai:work'];
    expect(puff.target).toBe('rat');
    const g = lab.gas.find((s) => s.radius === SPRAY_AT_RAT.radius) as GasCloudSpec;
    expect(g).toBeTruthy();
    // On the line from him to the rat, between them.
    const from = puff.pos;
    const d = Math.hypot(lab.rat.pos[0] - from[0], lab.rat.pos[2] - from[2]);
    const out = Math.hypot(g.pos[0] - from[0], g.pos[2] - from[2]);
    expect(out).toBeLessThanOrEqual(Math.min(SPRAY_AT_RAT.ahead, Math.max(SPRAY_AT_RAT.near, d)) + 0.3);
    expect(lab.until(() => sprays().length > 1, SPRAY_AT_RAT.cooldown - 1)).toBe(false);
  });
});

describe('the exterminator grabs a pup', () => {
  it('a pup scampering in his beam is chased and grabbed: escort:grabbed and pup_lost, never caught', async () => {
    const lab = await makeLab();
    lab.rat.present = false;
    lab.until(() => lab.work().some((e) => e.phase === 'end'), 8);
    lab.pups.push({ id: 'pup1', pos: [-0.9, 0, 1.0], movement: 'sprint', scale: 0.6, hidden: false });
    const pup = lab.pups[0] as (typeof lab.pups)[number];
    let i = 0;
    const pace: Vec3Tuple[] = [[-0.6, 0, 1.0], [-1.2, 0, 1.0]];
    expect(
      lab.until(() => lab.pest().state === 'alert', 30, () => {
        const t = pace[i % 2] as Vec3Tuple;
        const dx = t[0] - pup.pos[0];
        if (Math.abs(dx) < 0.02) i++;
        pup.pos = [pup.pos[0] + Math.sign(dx) * 1.6 * DT, 0, 1.0];
      }),
    ).toBe(true);
    pup.movement = 'still';
    const grabbed = (): unknown[] => lab.events.filter((e) => e.type === 'escort:grabbed');
    expect(lab.until(() => grabbed().length > 0, 15)).toBe(true);
    const mission = lab.events.filter((e) => e.type === 'mission:event').map((e) => (e.data as { type: string }).type);
    expect(mission).toContain('pup_lost');
    expect(mission).not.toContain('caught');
    lab.dispose();
  });
});

describe('the maintenance worker checks a lamp', () => {
  it('turns to the lamp and looks up: the lamp pose, the look up band, his headlamp turned up off the floor; then walks on', () => {
    const anchors: Record<string, { pos: Vec3Tuple; yaw: number }> = { walk_a: { pos: [0, 0, 0], yaw: 0 }, walk_b: { pos: [3, 0, 0], yaw: 0 }, lamp_1: { pos: [0, 4.2, 1.2], yaw: 0 } };
    const { spawn } = resolveSpawn(
      { id: 'roof', archetype: 'maintenance_worker', at: 'walk_a', route: [{ anchor: 'walk_a', work: { kind: 'lamp', at: 'lamp_1' } }, { anchor: 'walk_b', wait: 1, look: false }], flashlight: true },
      (n) => anchors[n] ?? null,
    );
    expect(spawn).toBeTruthy();
    if (!spawn) return;
    expect(spawn.route[0]?.work?.at).toEqual([0, 4.2, 1.2]);
    expect(spawn.route[0]?.wait).toBeGreaterThanOrEqual(3.5);
    const carriers: CarrierHost = { take: () => new THREE.SpotLight(), give: () => undefined, register: () => () => undefined };
    const bus = new EventBus<GameEvents>();
    const work: Array<GameEvents['ai:work']> = [];
    bus.on('ai:work', (e) => void work.push(e));
    const g = new Guard(spawn, bus, null, null, carriers);
    const env = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };
    let lampSeen = false;
    let upDir = -1;
    for (let i = 0; i < 60 * 3; i++) {
      g.step(DT, env);
      const info = g.info();
      if (info.work?.pose === 'lamp' && g.actor.anim.state === 'lamp') {
        lampSeen = true;
        expect(info.band).toEqual(GAZE_BAND.lookUp);
        upDir = Math.max(upDir, info.flashlight?.dir[1] ?? -1);
      }
    }
    expect(lampSeen).toBe(true);
    // Facing the lamp (north), the headlamp tipped up with his head.
    expect(Math.abs(g.yaw)).toBeLessThan(0.1);
    expect(upDir).toBeGreaterThan(0.1);
    expect(work[0]).toMatchObject({ kind: 'lamp', phase: 'start', at: [0, 4.2, 1.2] });
    // He walks on to the next point after his wait, the headlamp back on the floor ahead.
    let walked = false;
    for (let i = 0; i < 60 * 6 && !walked; i++) {
      g.step(DT, env);
      walked = g.info().legs === 'walk';
    }
    expect(walked).toBe(true);
    for (let i = 0; i < 30; i++) g.step(DT, env);
    expect(g.info().flashlight?.dir[1] ?? 0).toBeLessThan(-0.2);
    expect(work.some((e) => e.kind === 'lamp' && e.phase === 'end')).toBe(true);
    g.dispose();
  });
});
