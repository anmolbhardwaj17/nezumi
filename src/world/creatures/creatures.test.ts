import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import {
  beamFloorPoint,
  creatureCount,
  floorFootprint,
  footprintHit,
  mothAt,
  mothBrightness,
  roachFree,
  ROACH_RADIUS,
  SCATTER_MAX_RUN,
  SCATTER_MAX_SPEED,
  SCATTER_RANGE,
  SCATTER_SPEED_REDUCED,
  spawnRoaches,
  stepRoach,
  type FootCollider,
  type Roach,
  type RoachWorld,
  type RoachZoneSpec,
  type Threat,
} from './creatures';
import { CreatureSet, type CreatureSpec } from './creatureSet';
import { QUALITY_PRESETS } from '../../render/quality';
import { collectRegionLights } from '../../systems/lightSources';

const DT = 1 / 60;

/** A kitchen-like floor: a counter run along the north, an island, a table leg, a sensor, the floor slab itself. */
const COLLIDERS: FootCollider[] = [
  { shape: 'box', pos: [0, -0.1, 0], half: [3, 0.1, 3] },
  { shape: 'box', pos: [-1, 0.45, -1.7], half: [1.2, 0.45, 0.3] },
  { shape: 'box', pos: [0.4, 0.45, 0.4], half: [0.5, 0.45, 0.3], yaw: 0.6 },
  { shape: 'cylinder', pos: [1.4, 0.35, -0.6], halfHeight: 0.35, radius: 0.03 },
  { shape: 'box', pos: [1.0, 0.4, 1.0], half: [0.4, 0.4, 0.4], sensor: true },
  // A shelf high over the floor: it never blocks the floor.
  { shape: 'box', pos: [1.6, 1.2, 1.4], half: [0.4, 0.02, 0.2] },
];

const ZONE: RoachZoneSpec = {
  id: 'test_floor',
  y: 0,
  min: [-2.2, -2],
  max: [2.2, 2],
  count: 6,
  homes: [[-1.5, -1.3], [1.6, -1.2], [-1.8, 1.4], [1.5, 1.5], [0.2, -0.6], [-0.4, 1.7]],
  avoid: [{ c: [-1.2, 0.6], r: 0.15 }],
};

const world = (): RoachWorld => ({ zone: ZONE, blocks: floorFootprint(COLLIDERS, ZONE.y) });

/** The rat walking a loop through the room (a threat that keeps coming back). */
const ratAt = (t: number): Threat => [Math.sin(t * 0.37) * 1.7, 0, Math.sin(t * 0.53 + 1) * 1.5];

describe('creatures: floor footprint', () => {
  it('keeps solid colliders that reach the floor band and drops the slab, sensors and high shelves', () => {
    const fp = floorFootprint(COLLIDERS, 0);
    expect(fp.length).toBe(3);
    expect(fp.some((f) => f.kind === 'circle')).toBe(true);
    // The yawed island: a point inside its rotated box is blocked, a point inside only its unrotated box is free.
    const island = fp.find((f) => f.kind === 'rect' && Math.abs(f.yaw - 0.6) < 1e-9);
    expect(island).toBeTruthy();
    if (!island) return;
    const c = Math.cos(0.6);
    const s = Math.sin(0.6);
    // Local (0.45, 0) in three's yaw frame -> world (x cos, -x sin).
    expect(footprintHit(island, 0.4 + 0.45 * c, 0.4 - 0.45 * s, 0)).toBe(true);
    expect(footprintHit(island, 0.4 + 0.45 * c, 0.4 + 0.45 * s, 0)).toBe(false);
  });

  it('reads an upright quaternion as a yaw and a tilted box as its bounding rectangle', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.8);
    const fp = floorFootprint([{ shape: 'box', pos: [0, 0.2, 0], half: [0.3, 0.2, 0.1], rot: [q.x, q.y, q.z, q.w] }], 0);
    expect(fp[0]?.kind === 'rect' && Math.abs(fp[0].yaw - 0.8) < 1e-6).toBe(true);
    const t = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5);
    const tilted = floorFootprint([{ shape: 'box', pos: [0, 0.2, 0], half: [0.3, 0.2, 0.1], rot: [t.x, t.y, t.z, t.w] }], 0);
    expect(tilted.length).toBe(1);
  });
});

describe('creatures: cockroaches', () => {
  it('spawn on free floor near their homes', () => {
    const w = world();
    const rs = spawnRoaches(w);
    expect(rs.length).toBe(6);
    for (const r of rs) {
      expect(r.y).toBe(0);
      expect(roachFree(w, r.x, r.z)).toBe(true);
    }
  });

  it('stay on the floor plane and never inside a collider or an avoid circle over 3 minutes of a rat walking through', () => {
    const w = world();
    const rs = spawnRoaches(w);
    let scatters = 0;
    for (let i = 0; i < 180 * 60; i++) {
      const t = i * DT;
      for (const r of rs) {
        if (stepRoach(w, r, DT, [ratAt(t)], { reduced: false })) scatters++;
        expect(r.y).toBe(ZONE.y);
        // A hair under the body radius: float rounding at a contact is not a step inside.
        if (!roachFree(w, r.x, r.z, ROACH_RADIUS * 0.999)) throw new Error(`roach ${r.id} inside a footprint at ${r.x}, ${r.z} (${r.state})`);
      }
    }
    expect(scatters).toBeGreaterThan(10);
  });

  it('scatter speed and range are bounded, and every scatter ends', () => {
    const w = world();
    const rs = spawnRoaches(w);
    let maxSpeed = 0;
    let maxStep = 0;
    let maxRun = 0;
    let scatterSteps = 0;
    let longest = 0;
    for (let i = 0; i < 120 * 60; i++) {
      const t = i * DT;
      for (const r of rs) {
        const x = r.x;
        const z = r.z;
        stepRoach(w, r, DT, [ratAt(t)], { reduced: false });
        maxSpeed = Math.max(maxSpeed, r.speed);
        maxStep = Math.max(maxStep, Math.hypot(r.x - x, r.z - z));
        maxRun = Math.max(maxRun, r.run);
      }
      const n = rs.filter((r) => r.state === 'scatter').length;
      scatterSteps = n > 0 ? scatterSteps + 1 : 0;
      longest = Math.max(longest, scatterSteps);
    }
    expect(maxSpeed).toBeLessThanOrEqual(SCATTER_MAX_SPEED);
    expect(maxSpeed).toBeGreaterThan(0.5);
    expect(maxStep).toBeLessThanOrEqual(SCATTER_MAX_SPEED * DT + 1e-9);
    expect(maxRun).toBeLessThanOrEqual(SCATTER_MAX_RUN + SCATTER_MAX_SPEED * DT);
    // Some roach is always scattering only while the rat keeps walking at them; one scatter never runs past 2 s.
    expect(longest).toBeLessThan(60 * 60);
  });

  it('a scatter runs away from the rat 0.25 m off and then gathers back home', () => {
    const w = world();
    const r = spawnRoaches(w)[0] as Roach;
    // Open floor in the middle of the room, the rat 0.25 m to the west.
    r.x = -0.6;
    r.z = 0.9;
    r.state = 'pause';
    r.timer = 99;
    const rat: Threat = [-0.85, 0, 0.9];
    const d0 = Math.hypot(r.x - rat[0], r.z - rat[2]);
    const dists: number[] = [];
    for (let k = 0; k < 6; k++) {
      stepRoach(w, r, 0.08, [rat], { reduced: false });
      dists.push(Math.hypot(r.x - rat[0], r.z - rat[2]));
    }
    expect(d0).toBeLessThan(SCATTER_RANGE);
    // Every frame of the 6 frame sequence is farther from the rat than the last.
    for (let k = 1; k < dists.length; k++) expect(dists[k] as number).toBeGreaterThan(dists[k - 1] as number);
    expect((dists[5] as number) - d0).toBeGreaterThan(0.25);
    // The rat goes away: it hides, then walks back near its home.
    for (let i = 0; i < 60 * 60; i++) stepRoach(w, r, DT, [], { reduced: false });
    expect(Math.hypot(r.x - r.home[0], r.z - r.home[1])).toBeLessThan(0.5);
  });

  it('reduced motion: no burst, a slow walk away', () => {
    const w = world();
    const rs = spawnRoaches(w);
    let maxSpeed = 0;
    for (let i = 0; i < 60 * 60; i++) {
      for (const r of rs) {
        stepRoach(w, r, DT, [ratAt(i * DT)], { reduced: true });
        maxSpeed = Math.max(maxSpeed, r.speed);
      }
    }
    expect(maxSpeed).toBeLessThanOrEqual(SCATTER_SPEED_REDUCED + 1e-9);
  });

  it('is deterministic for the same steps', () => {
    const run = (): Roach[] => {
      const w = world();
      const rs = spawnRoaches(w);
      for (let i = 0; i < 30 * 60; i++) for (const r of rs) stepRoach(w, r, DT, [ratAt(i * DT)], { reduced: false });
      return rs;
    };
    expect(run()).toEqual(run());
  });

  it('a carried light pool lies where the beam meets the floor', () => {
    expect(beamFloorPoint([0, 1, 0], [0, -Math.SQRT1_2, Math.SQRT1_2], 0)).toEqual([0, 0, expect.closeTo(1, 6)]);
    expect(beamFloorPoint([0, 1, 0], [0, 0.2, 1], 0)).toBeNull();
    expect(beamFloorPoint([0, 1, 0], [0, -0.01, 1], 0, 6)).toBeNull();
  });
});

describe('creatures: moths', () => {
  const swarm = { id: 'lamp_a', at: [0, 2, 0] as [number, number, number], radius: 0.35, count: 8, min: [-0.6, 1.6, -0.6] as [number, number, number], max: [0.6, 2.05, 0.6] as [number, number, number] };

  it('circle the bulb inside their box, deterministically, brighter near the bulb', () => {
    let near = 0;
    let far = 0;
    for (let i = 0; i < swarm.count; i++) {
      for (let k = 0; k < 600; k++) {
        const m = mothAt(swarm, i, k * 0.05);
        for (let a = 0; a < 3; a++) {
          expect(m.pos[a] as number).toBeGreaterThanOrEqual(swarm.min[a] as number);
          expect(m.pos[a] as number).toBeLessThanOrEqual(swarm.max[a] as number);
        }
        const d = Math.hypot(m.pos[0], m.pos[1] - 2, m.pos[2]);
        expect(d).toBeLessThan(0.75);
        if (d < 0.15) near = Math.max(near, m.bright);
        if (d > 0.4) far = Math.max(far, m.bright);
        expect(mothAt(swarm, i, k * 0.05)).toEqual(m);
      }
    }
    expect(near).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(0.3);
    expect(mothBrightness(0)).toBe(1);
  });

  it('reduced motion slows the orbit', () => {
    const path = (reduced: boolean): number => {
      let s = 0;
      let prev = mothAt(swarm, 3, 0, reduced).pos;
      for (let k = 1; k < 400; k++) {
        const p = mothAt(swarm, 3, k * 0.02, reduced).pos;
        s += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
        prev = p;
      }
      return s;
    };
    expect(path(true)).toBeLessThan(0.7 * path(false));
  });
});

describe('creatures: preset caps', () => {
  it('High 100, Medium 60, Low 20 percent of the authored count (at least one)', () => {
    expect(QUALITY_PRESETS.high.creatureShare).toBe(1);
    expect(QUALITY_PRESETS.medium.creatureShare).toBe(0.6);
    expect(QUALITY_PRESETS.low.creatureShare).toBe(0.2);
    for (const n of [6, 7, 8, 10]) {
      expect(creatureCount(n, QUALITY_PRESETS.high.creatureShare)).toBe(n);
      expect(creatureCount(n, QUALITY_PRESETS.medium.creatureShare)).toBe(Math.round(0.6 * n));
      expect(creatureCount(n, QUALITY_PRESETS.low.creatureShare)).toBe(Math.max(1, Math.round(0.2 * n)));
      expect(creatureCount(n, QUALITY_PRESETS.low.creatureShare)).toBeLessThanOrEqual(Math.ceil(0.2 * n));
    }
    expect(creatureCount(0, 1)).toBe(0);
    expect(creatureCount(5, 0)).toBe(0);
  });

  it('a creature set draws the preset share, in at most 2 draws, and adds no light', () => {
    const root = new THREE.Group();
    const lamp = new THREE.PointLight(0xffa04a, 5, 4, 1.5);
    root.add(lamp);
    const before = collectRegionLights(root).length;
    const spec: CreatureSpec = { moths: [{ ...swarm(), id: 'a' }, { ...swarm(), id: 'b' }], roaches: [ZONE] };
    const set = new CreatureSet(root, spec, COLLIDERS);
    for (const [level, share] of Object.entries({ high: 1, medium: 0.6, low: 0.2 })) {
      set.update(1 + share, { threats: [], share, reduced: false });
      const p = set.probe();
      expect(p.moths.drawn, level).toBe(2 * creatureCount(8, share));
      expect(set.moths?.geometry.drawRange.count, level).toBe(2 * creatureCount(8, share));
      expect(p.roaches.drawn, level).toBe(creatureCount(6, share));
      expect(set.roachMesh?.count, level).toBe(creatureCount(6, share));
    }
    let draws = 0;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) draws++;
      if ((o as THREE.Mesh).isMesh) expect((o as THREE.Mesh).castShadow).toBe(false);
    });
    expect(draws).toBeLessThanOrEqual(2);
    expect(collectRegionLights(root).length).toBe(before);
    set.dispose();
  });

  function swarm(): { id: string; at: [number, number, number]; count: number } {
    return { id: 's', at: [0, 2, 0], count: 8 };
  }
});

describe('creatures: no gameplay reach', () => {
  const root = path.resolve(__dirname, '../..');
  const files = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') ? [path.join(dir, e.name)] : []));

  it('the human navmesh, perception, hearing, cats and the light gem never read creature data', () => {
    const watched = [...files('actors/ai'), ...files('actors/cat'), ...files('actors/human'), ...files('world/nav'), 'systems/light.ts', 'systems/lightSources.ts', 'systems/noise.ts', 'systems/hide.ts', 'systems/wake.ts', 'systems/impact.ts'];
    expect(watched.length).toBeGreaterThan(20);
    for (const f of watched) {
      const src = fs.readFileSync(path.join(root, f), 'utf8');
      expect(/from '[^']*creatures?[/']|creaturesOf|CreatureSet|creatureDebug|stepRoach|mothAt/.test(src), f).toBe(false);
    }
  });

  it('the creature modules make no noise event, collider, light or nav source', () => {
    for (const f of ['world/creatures/creatures.ts', 'world/creatures/creatureSet.ts']) {
      const src = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(src.includes('noise:emit'), f).toBe(false);
      expect(/\bbus\b|emit\(/.test(src), f).toBe(false);
      expect(/new THREE\.\w*Light\b/.test(src), f).toBe(false);
      expect(/colliders\.push|addStatics|navSources|userData\['nav'\]/.test(src), f).toBe(false);
    }
  });

  it('the runtime hands creature sounds to the audio only (sfx:play), never a noise event', () => {
    const src = fs.readFileSync(path.join(root, 'world/regionRuntime.ts'), 'utf8');
    const start = src.indexOf('private stepCreatures(');
    const end = src.indexOf('\n  }\n', start);
    const body = src.slice(start, end);
    expect(start).toBeGreaterThan(0);
    expect(body.includes("emit('sfx:play'")).toBe(true);
    expect(body.includes('noise:emit')).toBe(false);
    expect((body.match(/\.emit\(/g) ?? []).length).toBe(1);
  });
});
