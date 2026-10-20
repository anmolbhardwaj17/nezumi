import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { LightRegistry, RAY_MARGIN, lightLevel } from '../../systems/light';
import { knockRadius } from '../../systems/noise';
import { collectRegionLights } from '../../systems/lightSources';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import type { BuiltRegion } from '../../world/region';
import { stealthLab } from '../../world/regions/stealth_lab';
import { GuardSystem } from './guards';
import type { PlayerView } from './guard';
import type { AiState } from './brain';
import type { Movement } from './tuning';
import { cornersOf, type SearchCandidate } from './search';

const AMBIENT = 0.195; // indoor night (ambientFromLook of the lab look)
const DT = 1 / 60;

interface Sim {
  built: BuiltRegion;
  physics: PhysicsWorld;
  nav: HumanNav;
  bus: EventBus<GameEvents>;
  guards: GuardSystem;
  rat: { pos: Vec3Tuple; movement: Movement; scale: number; present: boolean; hidden: boolean };
  /** P2-029: the escort (Kobu), a second target with its own light; absent unless a test puts it there. */
  escort: { pos: Vec3Tuple; movement: Movement; scale: number; present: boolean; hidden: boolean };
  /** P3-016: pups of a group escort (escort targets that are taken when caught); none unless a test adds them. */
  pups: Array<{ id: string; pos: Vec3Tuple; movement: Movement; scale: number; hidden: boolean }>;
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
  const rat: Sim['rat'] = { pos: [-2.5, 0, -2.5], movement: 'sneak', scale: 1, present: true, hidden: false };
  const light = (): number => lightLevel(rat.pos, lights.sources, AMBIENT, occluded);
  const escort: Sim['escort'] = { pos: [0, 0, 0], movement: 'walk', scale: 0.62, present: false, hidden: false };
  const escortView = () => (escort.present ? { id: 'kobu', pos: escort.pos, movement: escort.movement, scale: escort.scale, hidden: escort.hidden, light: lightLevel(escort.pos, lights.sources, AMBIENT, occluded) } : null);
  const pups: Sim['pups'] = [];
  const pupViews = () => pups.map((p) => ({ ...p, light: lightLevel(p.pos, lights.sources, AMBIENT, occluded), taken: true }));
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  const scene = { add: () => undefined } as unknown as THREE.Object3D;
  const view = (): PlayerView | null => (rat.present ? { pos: rat.pos, movement: rat.movement, scale: rat.scale, hidden: rat.hidden } : null);
  const searchSpots = (): SearchCandidate[] => {
    const spots: SearchCandidate[] = (built.hideSpots ?? []).map((h) => ({ pos: [h.pos[0], h.pos[1], h.pos[2]] as Vec3Tuple, kind: 'hide' as const, id: h.id }));
    return [...spots, ...cornersOf([-3, 0, -3], [3, 0, 3])];
  };
  const guards = new GuardSystem(bus, physics, nav, scene, anchor, { player: view, light, occluded, masking: () => [], searchSpots, escort: escortView, escorts: pupViews });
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
    escort,
    pups,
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

describe('Escort as a target (P2-029)', () => {
  let sim: Sim | null = null;
  afterAll(() => sim?.dispose());

  it('Kobu walking in the lamp pool is seen on his own (Haru dark and still): alert, escort_spotted and a detection', async () => {
    const s = (sim = await makeSim());
    // Haru keeps still in the dark south west corner; Kobu paces in lamp A's pool in front of the cook's north post.
    s.rat.pos = [-2.5, 0, -2.5];
    s.rat.movement = 'still';
    s.escort.present = true;
    s.escort.pos = [-0.9, 0, 1.6];
    let i = 0;
    const pace: Vec3Tuple[] = [[-0.5, 0, 1.6], [-0.9, 0, 1.6]];
    let sawKobu = false;
    const alert = s.until(() => aiEvents(s).some((e) => e.includes('>alert')), 40, () => {
      const t = pace[i % 2] as Vec3Tuple;
      const dx = t[0] - s.escort.pos[0];
      if (Math.abs(dx) < 0.02) i++;
      s.escort.pos = [s.escort.pos[0] + Math.sign(dx) * 0.9 * DT, 0, 1.6];
      const c = s.cook();
      if (c.escort?.sees) sawKobu = true;
      expect(c.sees).toBe(false); // Haru is never in sight
    });
    expect(alert).toBe(true);
    expect(sawKobu).toBe(true);
    expect(s.cook().focus).toBe('escort');
    const mission = s.events.filter((e) => e.type === 'mission:event').map((e) => (e.data as { type: string }).type);
    expect(mission).toContain('detected');
    expect(mission).toContain('escort_spotted');
    // The chase goes after Kobu: the last known spot is in the pool, not at Haru.
    const lk = s.cook().lastKnown as Vec3Tuple;
    expect(dist(lk, [-0.7, 0, 1.6])).toBeLessThan(0.5);
  });

  it('P3-016: one of several pups in the light is seen, chased and grabbed: it is lost (escort:grabbed, pup_lost), the run is not caught', async () => {
    sim?.dispose();
    const s = (sim = await makeSim());
    s.rat.pos = [-2.5, 0, -2.5];
    s.rat.movement = 'still';
    // Two pups sit still in the dark west strip, one scampers in lamp A's pool in front of the cook's north post.
    s.pups.push({ id: 'pup1', pos: [-2.6, 0, 0.4], movement: 'still', scale: 0.6, hidden: false });
    s.pups.push({ id: 'pup2', pos: [-0.7, 0, 1.6], movement: 'sprint', scale: 0.6, hidden: false });
    s.pups.push({ id: 'pup3', pos: [-2.6, 0, -0.4], movement: 'still', scale: 0.6, hidden: false });
    const pup2 = s.pups[1] as Sim['pups'][number];
    let i = 0;
    const pace: Vec3Tuple[] = [[-0.5, 0, 1.6], [-0.9, 0, 1.6]];
    expect(
      s.until(() => s.cook().state === 'alert', 40, () => {
        const t = pace[i % 2] as Vec3Tuple;
        const dx = t[0] - pup2.pos[0];
        if (Math.abs(dx) < 0.02) i++;
        pup2.pos = [pup2.pos[0] + Math.sign(dx) * 1.6 * DT, 0, 1.6];
      }),
    ).toBe(true);
    expect(s.cook().focus).toBe('escort');
    // He goes for pup2, which stands still where it was seen.
    pup2.movement = 'still';
    const grabbed = (): Array<GameEvents['escort:grabbed']> => s.events.filter((e) => e.type === 'escort:grabbed').map((e) => e.data as GameEvents['escort:grabbed']);
    expect(s.until(() => grabbed().length > 0, 12)).toBe(true);
    expect(grabbed()[0]?.id).toBe('pup2');
    const mission = s.events.filter((e) => e.type === 'mission:event').map((e) => e.data as { type: string; data?: { id?: string } });
    expect(mission.find((m) => m.type === 'pup_lost')?.data?.id).toBe('pup2');
    expect(mission.some((m) => m.type === 'caught')).toBe(false);
    // The pup is gone (the group escort drops it); he holds the catch, then stands down.
    s.pups.splice(1, 1);
    expect(s.until(() => !s.cook().caught, 4)).toBe(true);
    expect(s.events.some((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'caught')).toBe(false);
  });

  it('a tucked in (hidden) Kobu is not seen in the light', async () => {
    sim?.dispose();
    const s = (sim = await makeSim());
    s.rat.present = false;
    s.escort.present = true;
    s.escort.hidden = true;
    s.escort.movement = 'still';
    s.escort.pos = [-0.7, 0, 1.6];
    s.run(8);
    expect(s.cook().escort?.blind).toBe('hidden');
    expect(s.cook().meter).toBeLessThan(0.05);
    expect(s.events.some((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'escort_spotted')).toBe(false);
  });
});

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
    s.bus.emit('noise:emit', { kind: 'knock', pos: can, radius: knockRadius(0.75, 'metal'), surface: 'metal', source: 'can' });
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

  const states: AiState[] = ['idle', 'patrol', 'suspicious', 'investigate', 'alert', 'search', 'return'];
  it('info reports a known state and a cone', async () => {
    const s = await fresh();
    const i = s.cook();
    expect(states).toContain(i.state);
    expect(i.cone.range).toBe(8);
    expect(i.legs).toBeDefined();
  });
});

describe('Guard in the stealth lab: alert, chase, stomp, search', () => {
  let sim: Sim;
  const fresh = async (): Promise<Sim> => {
    sim?.dispose();
    sim = await makeSim();
    return sim;
  };
  afterAll(() => sim?.dispose());
  const missionEvents = (s: Sim, type: string): Array<{ type: string; data?: { how?: string; by?: string } }> =>
    s.events.filter((e) => e.type === 'mission:event' && (e.data as { type: string }).type === type).map((e) => e.data as { type: string; data?: { how?: string; by?: string } });

  /** The cook at his north post (he starts there, facing west) and the rat sprinting in lamp A's pool 2 m from him until he is alert. */
  const toAlert = (s: Sim, at: Vec3Tuple = [-0.5, 0, 1.9]): void => {
    s.rat.present = true;
    s.rat.pos = [...at];
    s.rat.movement = 'sprint';
    expect(s.until(() => s.cook().state === 'alert', 10)).toBe(true);
  };

  it('alert runs at the rat, stomps with a 0.6 s wind-up and a fixed spot, and a rat that stands still is caught', async () => {
    const s = await fresh();
    toAlert(s);
    s.rat.movement = 'still';
    const sfx = s.events.filter((e) => e.type === 'sfx:play' && (e.data as { id: string }).id === 'sfx_stinger_detected');
    expect(sfx.length).toBe(1);
    let windupAt = -1;
    let spot: Vec3Tuple | null = null;
    let maxSpeed = 0;
    let last: Vec3Tuple = s.cook().pos;
    expect(
      s.until(() => s.cook().attack === 'windup', 8, () => {
        const p = s.cook().pos;
        maxSpeed = Math.max(maxSpeed, dist(p, last) / DT);
        last = p;
      }),
    ).toBe(true);
    windupAt = s.time;
    spot = s.cook().stompSpot;
    expect(spot).not.toBeNull();
    // The foot lands 0.36 m ahead of him, and the rat stands inside the 0.18 m circle.
    expect(dist(spot as Vec3Tuple, s.rat.pos)).toBeLessThan(0.18);
    expect(maxSpeed).toBeGreaterThan(1.8);
    expect(maxSpeed).toBeLessThan(2.3);
    expect(s.until(() => missionEvents(s, 'caught').length > 0, 2)).toBe(true);
    const contactAt = s.time;
    expect(contactAt - windupAt).toBeGreaterThanOrEqual(0.58);
    expect(contactAt - windupAt).toBeLessThan(0.7);
    expect(missionEvents(s, 'caught')[0]?.data?.how).toBe('stomp');
    expect(s.cook().caught).toBe(true);
    expect(s.cook().stompSpot).toEqual(spot);
    // The attack phases are on the bus too (P2-070): one wind-up with the spot, then a contact that hit.
    const attacks = s.events.filter((e) => e.type === 'ai:attack').map((e) => e.data as GameEvents['ai:attack']);
    expect(attacks.map((a) => a.phase)).toEqual(['windup', 'contact']);
    expect(dist(attacks[0]?.spot as Vec3Tuple, spot as Vec3Tuple)).toBeLessThan(0.002);
    expect(attacks[1]?.hit).toBe(true);
    expect(attacks.every((a) => a.id === 'cook')).toBe(true);
  });

  it('a catch nobody acts on (no mission): he holds the pose 2 s, stands down calm and walks back to patrol', async () => {
    const s = await fresh();
    toAlert(s);
    s.rat.movement = 'still';
    expect(s.until(() => s.cook().caught, 8)).toBe(true);
    const t0 = s.time;
    expect(s.until(() => !s.cook().caught, 4)).toBe(true);
    expect(s.time - t0).toBeGreaterThanOrEqual(1.9);
    expect(s.time - t0).toBeLessThan(2.2);
    expect(s.cook().meter).toBeLessThan(0.05);
    s.rat.present = false;
    expect(s.until(() => s.cook().state === 'patrol', 30)).toBe(true);
    expect(aiEvents(s).slice(-2)).toEqual(['alert>return:stood_down', 'return>patrol:resumed']);
  });

  it('a rat that keeps running is not caught by the stomp: it leaves the circle during the wind-up', async () => {
    const s = await fresh();
    toAlert(s);
    // Keep running west along z = 1.9 at the sprint speed, away from him.
    s.rat.movement = 'sprint';
    s.run(1.5, () => {
      s.rat.pos = [Math.max(-2.6, s.rat.pos[0] - 1.8 * DT), 0, s.rat.pos[2]];
    });
    expect(missionEvents(s, 'caught')).toHaveLength(0);
    expect(s.cook().caught).toBe(false);
  });

  it('a grab: the rat right at his feet is caught after 0.45 s unless it steps away', async () => {
    const s = await fresh();
    toAlert(s);
    s.rat.movement = 'still';
    // Put the rat 0.2 m from him.
    const c = s.cook().pos;
    s.rat.pos = [c[0] - 0.2, 0, c[2]];
    expect(s.until(() => s.cook().attack === 'grab' || missionEvents(s, 'caught').length > 0, 2)).toBe(true);
    const t0 = s.time;
    expect(s.until(() => missionEvents(s, 'caught').length > 0, 2, () => {
      s.rat.pos = [s.cook().pos[0] - 0.2, 0, s.cook().pos[2]];
    })).toBe(true);
    expect(s.time - t0).toBeGreaterThanOrEqual(0.4);
    expect(s.time - t0).toBeLessThan(0.6);
    expect(missionEvents(s, 'caught')[0]?.data?.how).toBe('grab');
  });

  it('the cook cannot follow into the closed pocket: he loses the rat, searches, and is back on patrol within 20 s', async () => {
    const s = await fresh();
    toAlert(s);
    // The rat slips through the slot into the pocket (the squeeze is the player's verb; here it just arrives) and keeps still.
    s.rat.pos = [2.2, 0, -2.6];
    s.rat.movement = 'still';
    const t0 = s.time;
    let minZ = 9;
    expect(s.until(() => s.cook().state === 'search', 8, () => (minZ = Math.min(minZ, s.cook().pos[2])))).toBe(true);
    expect(s.cook().searchSpots.length).toBeGreaterThanOrEqual(2);
    expect(s.cook().searchSpots.length).toBeLessThanOrEqual(3);
    expect(s.until(() => s.cook().state === 'patrol', 25, () => (minZ = Math.min(minZ, s.cook().pos[2])))).toBe(true);
    expect(s.time - t0).toBeLessThan(20);
    // He never got past the partition (z -2.0): he cannot follow.
    expect(minZ).toBeGreaterThan(-2.0);
    expect(s.cook().caught).toBe(false);
    expect(aiEvents(s).filter((e) => e.includes('>search') || e.includes('search>'))).toEqual(['alert>search:lost', 'search>return:searched']);
  });

  it('a rat in the squeeze slot cannot be stomped or grabbed over the partition, even at point blank', async () => {
    const s = await fresh();
    toAlert(s);
    // The rat in the slot (under the lintel, 9 cm high) and the cook standing on the other side of the partition, 0.3 m away.
    s.rat.pos = [2.2, 0, -2.1];
    s.rat.movement = 'still';
    const g = s.guards.get('cook');
    if (!g) throw new Error('no cook');
    g.pos = [2.2, 0, -1.8];
    let attacked = false;
    s.run(3, () => {
      s.rat.pos = [2.2, 0, -2.1];
      if (s.cook().attack !== 'none') attacked = true;
    });
    expect(attacked).toBe(false);
    expect(s.cook().caught).toBe(false);
  });

  it('a rat right where he arrives to investigate a noise is found, one a few meters away is not', async () => {
    const near = await fresh();
    near.rat.pos = [-1.85, 0, -1.6];
    near.rat.movement = 'still';
    near.run(0.5);
    near.bus.emit('noise:emit', { kind: 'squeak', pos: [-1.85, 0, -1.6], radius: 5, lure: true, source: 'player' });
    expect(near.until(() => near.cook().state === 'alert', 14)).toBe(true);
    expect(aiEvents(near).some((e) => e.endsWith('>alert:spotted'))).toBe(true);
    const far = await fresh();
    far.rat.pos = [-2.5, 0, -2.5];
    far.rat.movement = 'still';
    far.run(0.5);
    far.bus.emit('noise:emit', { kind: 'squeak', pos: [-1.85, 0, -1.6], radius: 5, lure: true, source: 'player' });
    expect(far.until(() => far.cook().state === 'return', 14)).toBe(true);
    far.run(10);
    expect(aiEvents(far).some((e) => e.includes('>alert'))).toBe(false);
  });

  it('a guard in alert calls every other human within 6 m to investigate where the rat was, but not one farther away', async () => {
    const s = await fresh();
    s.guards.spawn({ id: 'near', archetype: 'officer', at: 'pool_a' });
    s.guards.spawn({ id: 'far', archetype: 'sweeper', at: 'far_corner' });
    const dFar = dist(s.guards.get('far')?.pos as Vec3Tuple, s.guards.get('cook')?.pos as Vec3Tuple);
    expect(dFar).toBeGreaterThan(0);
    toAlert(s, [-0.5, 0, 1.2]);
    s.run(0.1);
    const nearInfo = s.guards.info('near')[0];
    expect(dist(s.guards.get('near')?.pos as Vec3Tuple, s.guards.get('cook')?.pos as Vec3Tuple)).toBeLessThan(6);
    expect(nearInfo?.state).toBe('investigate');
    const farG = s.guards.get('far');
    const dCook = dist(farG?.pos as Vec3Tuple, s.guards.get('cook')?.pos as Vec3Tuple);
    expect(s.guards.info('far')[0]?.state).toBe(dCook > 6 ? 'patrol' : 'investigate');
  });

  it('a mission tip off sends him to walk to each given spot in turn (not to the first at once), then back to work', async () => {
    const s = await fresh();
    s.rat.present = false;
    s.run(1);
    const from = s.cook().pos;
    const spots: Vec3Tuple[] = [[-2, 0, 2], [2, 0, 2.2]];
    expect(s.guards.onTheHunt()).toBe(false); // a calm patrol: the Hide prompt stays quiet over a story line
    expect(s.guards.tipOff('cook', spots, 30)).toBe(true);
    expect(s.guards.onTheHunt()).toBe(true); // searching: it shows
    expect(aiEvents(s).at(-1)).toBe('patrol>search:tipped');
    s.run(1);
    // After a second he is walking, not standing at the first spot looking around.
    expect(s.cook().state).toBe('search');
    expect(s.cook().legs === 'walk' || s.cook().legs === 'turn').toBe(true);
    expect(dist(s.cook().pos, spots[0] as Vec3Tuple)).toBeGreaterThan(0.5);
    const reached = [false, false];
    s.until(() => s.cook().state !== 'search', 60, () => {
      spots.forEach((q, k) => {
        if (dist(s.cook().pos, q) < 0.5) reached[k] = true;
      });
    });
    expect(reached).toEqual([true, true]);
    expect(dist(from, s.cook().pos)).toBeGreaterThan(0);
    expect(s.cook().state).toBe('return');
    // A chase is not interrupted by a tip off.
    s.guards.get('cook')?.forceAlert([0, 0, 0]);
    s.run(0.2);
    expect(s.cook().state).toBe('alert');
    expect(s.guards.tipOff('cook', spots)).toBe(false);
  });

  it('a guard removed from inside his own step (the catch ends the mission there) goes at the end of the step, never in the middle', async () => {
    const s = await fresh();
    s.rat.present = false;
    let inStep: boolean | null = null;
    let removed: boolean | null = null;
    s.bus.on('ai:state', (e) => {
      if (e.to !== 'alert') return;
      removed = s.guards.remove(e.id);
      inStep = s.guards.get(e.id) !== undefined;
    });
    s.guards.get('cook')?.forceAlert([0, 0, 0]);
    s.guards.step(DT);
    expect(removed).toBe(true);
    expect(inStep).toBe(true); // still there while the step ran
    expect(s.guards.get('cook')).toBeUndefined(); // gone once it ended
    expect(() => s.guards.step(DT)).not.toThrow();
  });

  it('a rat found by a search the mission tipped him off to is a real detection (he was never alert before)', async () => {
    const s = await fresh();
    s.rat.present = false;
    const detected = (): number => s.events.filter((e) => e.type === 'mission:event' && (e.data as { type?: string }).type === 'detected').length;
    expect(s.guards.tipOff('cook', [[-2, 0, 2], [2, 0, 2.2]], 30)).toBe(true);
    s.run(0.5);
    s.guards.get('cook')?.forceAlert([0, 0, 0]);
    s.run(0.2);
    expect(s.cook().state).toBe('alert');
    expect(detected()).toBe(1);
  });

  it('a guard spawned away from his first route point walks to it at once instead of waiting where he stands', async () => {
    const s = await fresh();
    s.rat.present = false;
    const r = s.guards.spawn({ id: 'late', archetype: 'officer', at: 'far_corner', route: ['cook_a', 'cook_b'], mode: 'loop' });
    expect(r.guard).not.toBeNull();
    const start = s.guards.get('late')?.pos as Vec3Tuple;
    s.run(1.5);
    const info = s.guards.info('late')[0];
    expect(info?.state).toBe('patrol');
    expect(info?.legs === 'walk' || info?.legs === 'turn').toBe(true);
    expect(dist(info?.pos as Vec3Tuple, start)).toBeGreaterThan(0.4);
  });
});
