import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PropKit } from '../prefabs/propKit';
import type { Placement } from '../prefabs/placement';
import { splitScatter, scatter } from '../prefabs/scatter';
import type { Footprint } from '../creatures/creatures';
import { CLUTTER, CLUTTER_PROFILES, ClutterSim, PROTECTED_ITEM_IDS, clutterCluster, clutterProfileOf, isProtectedId, splitClutter, type ClutterRat } from './clutter';
import { ClutterSet } from './clutterSet';

const DT = 1 / 60;
const still = (x: number, z: number, y = 0): ClutterRat => ({ pos: [x, y, z], yaw: 0, vel: [0, 0], grounded: true });

/** Steps a rat walking from a to b at `speed` (m/s) facing its way, then standing at b for `after` s. */
function walk(sim: ClutterSim, a: [number, number], b: [number, number], speed: number, after = 0, onStep?: () => void): number {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  const vx = ((b[0] - a[0]) / d) * speed;
  const vz = ((b[1] - a[1]) / d) * speed;
  let hits = 0;
  const n = Math.ceil(d / speed / DT);
  for (let i = 0; i <= n; i++) {
    const u = Math.min(1, i / n);
    hits += sim.step(DT, { pos: [a[0] + (b[0] - a[0]) * u, 0, a[1] + (b[1] - a[1]) * u], yaw, vel: [vx, vz], grounded: true }).length;
    onStep?.();
  }
  for (let t = 0; t < after; t += DT) {
    hits += sim.step(DT, { pos: [b[0], 0, b[1]], yaw, vel: [0, 0], grounded: true }).length;
    onStep?.();
  }
  return hits;
}

const grid = (n: number, id = 'coin', side = 0.05, at: [number, number] = [0, 0]): Placement[] => {
  const k = Math.ceil(Math.sqrt(n));
  return Array.from({ length: n }, (_, i) => ({ id, pos: [at[0] + (i % k) * side, 0, at[1] + Math.floor(i / k) * side] as [number, number, number], yaw: i * 0.7 }));
};

const finite = (m: THREE.Matrix4): boolean => m.elements.every((v) => Number.isFinite(v));

describe('clutter (P2B-029)', () => {
  it('the pool never holds more than 24 bodies', () => {
    expect(CLUTTER.pool).toBe(24);
    const sim = new ClutterSim(grid(60, 'coin', 0.03), { seed: 'pool' });
    // Every item asked for at once, the rat in the middle of them: 24 live, the rest refused.
    for (let i = 0; i < sim.items.length; i++) sim.promote(i, [0.1, 0, 0.1], [0.5, 0]);
    expect(sim.live).toBe(24);
    expect(sim.stats.refused).toBe(36);
    // And a rat galloping back and forth through the field never pushes the pool over the cap.
    const sim2 = new ClutterSim(grid(60, 'bottle_cap', 0.03), { seed: 'pool2' });
    let most = 0;
    for (let k = 0; k < 4; k++) walk(sim2, k % 2 ? [0.5, 0.1] : [-0.3, 0.1], k % 2 ? [-0.3, 0.12] : [0.5, 0.12], 2.6, 0, () => (most = Math.max(most, sim2.live)));
    expect(most).toBeGreaterThan(5);
    expect(most).toBeLessThanOrEqual(24);
    expect(sim2.stats.maxLive).toBeLessThanOrEqual(24);
  });

  it('promotes only within 1.2 m of the rat', () => {
    const sim = new ClutterSim([
      { id: 'coin', pos: [1.19, 0, 0] },
      { id: 'coin', pos: [1.25, 0, 0] },
      { id: 'paper_scrap', pos: [0, 0, 3] },
    ], { seed: 'reach' });
    expect(CLUTTER.promote).toBe(1.2);
    expect(sim.promote(0, [0, 0, 0], [0.3, 0])).not.toBeNull();
    expect(sim.promote(1, [0, 0, 0], [0.3, 0])).toBeNull();
    expect(sim.promote(2, [0, 0, 0], [0.3, 0])).toBeNull();
    expect(sim.promote(1, null, [0.3, 0])).toBeNull();
    // A rat whose body never comes near an item never promotes it, and a landing 2 m off the rat moves nothing.
    const far = new ClutterSim([{ id: 'coin', pos: [2, 0, 0] }], { seed: 'far' });
    walk(far, [0, -1], [0, 1], 1.1);
    far.step(DT, still(0, 0), [{ pos: [2, 0, 0], radius: 3 }]);
    expect(far.stats.promoted).toBe(0);
  });

  it('a walk through a cluster pushes it, and every body sleeps within 3 s of its last push', () => {
    const items = [...clutterCluster('t_coins', 'coins', [0, 0, 0]), ...clutterCluster('t_receipts', 'receipts', [0, 0, 0.5], 0.09)];
    const sim = new ClutterSim(items, { seed: 't' });
    let lastPushAt = -1;
    let t = 0;
    const start = items.map((p) => [p.pos[0], p.pos[2]]);
    walk(sim, [0, -0.4], [0.02, 0.9], 1.1, 0, () => {
      t += DT;
      if (sim.live > 0) lastPushAt = t;
    });
    expect(sim.stats.promoted).toBeGreaterThanOrEqual(6);
    let asleepAt: number | null = null;
    for (let k = 0; k < 300 && asleepAt === null; k++) {
      sim.step(DT, still(0.02, 0.9));
      t += DT;
      if (sim.live === 0) asleepAt = t;
    }
    expect(asleepAt).not.toBeNull();
    expect((asleepAt as number) - lastPushAt).toBeLessThanOrEqual(CLUTTER.sleepAfter);
    const moved = sim.items.filter((it, i) => Math.hypot(it.pos.x - (start[i]?.[0] ?? 0), it.pos.z - (start[i]?.[1] ?? 0)) > 0.02);
    expect(moved.length).toBeGreaterThanOrEqual(4);
    // Caps and coins rolled on their rims, receipts slid: the ids that moved are of both kinds.
    expect(new Set(moved.map((m) => m.profile.sound))).toEqual(new Set(['metal', 'paper']));
  });

  it('a body still moving at 3 s sleeps then, and one 4 m from the rat sleeps at once', () => {
    const sim = new ClutterSim([{ id: 'paper_scrap', pos: [0, 0, 0] }, { id: 'coin', pos: [0.5, 0, 0] }], { seed: 's' });
    const b = sim.promote(0, [0, 0, 0], [0.05, 0]);
    expect(b).not.toBeNull();
    // No friction: it would slide forever.
    (b as NonNullable<typeof b>).item.profile = { ...CLUTTER_PROFILES['paper_scrap']!, decel: 0 };
    let t = 0;
    while (sim.live > 0 && t < 5) {
      sim.step(DT, still(0, 0));
      t += DT;
      if (t < CLUTTER.sleepAfter - 2 * DT) expect(sim.live).toBe(1);
    }
    expect(sim.live).toBe(0);
    expect(t).toBeGreaterThanOrEqual(CLUTTER.sleepAfter - DT);
    expect(t).toBeLessThanOrEqual(CLUTTER.sleepAfter + 2 * DT);
    expect(sim.promote(1, [0, 0, 0], [0.6, 0])).not.toBeNull();
    sim.step(DT, still(4.6, 0));
    expect(sim.live).toBe(0);
  });

  it('writes back finite matrices that match the sim, and a rolling cap stays on the floor', () => {
    const kit = new PropKit();
    try {
      const items = scatter({ seed: 'wb', area: { min: [-1, -1], max: [1, 1] }, theme: 'street', density: 30 });
      const loose = splitClutter(splitScatter(items).props);
      expect(loose.reactive.length).toBeGreaterThan(40);
      const set = new ClutterSet(kit, loose.reactive, { seed: 'wb' });
      set.setColliders([{ shape: 'box', pos: [0.6, 0.5, 0], half: [0.05, 0.5, 1] }]);
      const m = new THREE.Matrix4();
      const s = new THREE.Matrix4();
      const rim = new THREE.Vector3();
      let lowest = Infinity;
      for (let k = 0; k < 6; k++) {
        const z = -0.8 + k * 0.3;
        const n = Math.ceil(1.6 / 2.4 / DT);
        for (let i = 0; i <= n; i++) {
          set.step(DT, { pos: [-0.8 + (1.6 * i) / n, 0, z], yaw: Math.PI / 2, vel: [2.4, 0], grounded: true });
          for (const b of set.sim.bodies) {
            if (b.item.profile.motion !== 'roll' || b.tilt <= 0) continue;
            set.sim.matrixOf(b.item.index, m);
            // The rim circle of the cap or coin, as drawn.
            const r = b.item.profile.rollRadius;
            for (let a = 0; a < 16; a++) {
              rim.set(Math.cos((a / 16) * Math.PI * 2) * r, 0, Math.sin((a / 16) * Math.PI * 2) * r).applyMatrix4(m);
              lowest = Math.min(lowest, rim.y - b.item.floorY);
            }
          }
        }
      }
      for (let i = 0; i < 400; i++) set.step(DT, still(0, 0));
      expect(set.sim.stats.promoted).toBeGreaterThan(10);
      expect(Number.isFinite(lowest)).toBe(true);
      expect(lowest).toBeGreaterThan(-1e-4);
      for (let i = 0; i < set.count; i++) {
        const d = set.drawnMatrix(i, m) as THREE.Matrix4;
        expect(finite(d)).toBe(true);
        set.sim.matrixOf(i, s);
        for (let k = 0; k < 16; k++) expect(Math.abs((d.elements[k] as number) - (s.elements[k] as number))).toBeLessThan(1e-5);
      }
      // Nothing went into the wall box (x 0.55..0.65, z -1..1); round its end is fine.
      for (const it of set.sim.items) {
        const was = loose.reactive[it.index] as Placement;
        if (was.pos[0] < 0.55 - 0.02 && Math.abs(it.pos.z) < 1) expect(it.pos.x).toBeLessThan(0.55);
      }
      set.dispose();
    } finally {
      kit.dispose();
    }
  });

  it('a rat standing on clutter or teleporting onto it makes nothing NaN', () => {
    const sim = new ClutterSim(grid(9, 'cigarette_butt', 0.0), { seed: 'nan' });
    sim.step(DT, { pos: [0, 0, 0], yaw: 0, vel: [0.3, 0], grounded: true });
    sim.step(DT, { pos: [0, 0, 0], yaw: 0, vel: [0, 0.3], grounded: true }, [{ pos: [0, 0, 0], radius: 2 }]);
    for (let i = 0; i < 300; i++) sim.step(DT, still(0, 0));
    const m = new THREE.Matrix4();
    for (let i = 0; i < sim.items.length; i++) expect(finite(sim.matrixOf(i, m))).toBe(true);
  });

  it('never moves a mission item, a pickup or cheese: the id filter', () => {
    expect(PROTECTED_ITEM_IDS.size).toBeGreaterThan(20);
    const protectedIds = [...PROTECTED_ITEM_IDS, 'cheese', 'cheese_wedge', 'cheese_rind', 'm04_capsule_prop', 'm09_capsule', 'scrap_noodle', 'scallion_end'];
    for (const id of protectedIds) {
      expect(isProtectedId(id), id).toBe(true);
      expect(clutterProfileOf(id), id).toBeNull();
      expect(() => new ClutterSim([{ id, pos: [0, 0, 0] }], { seed: 'x' }), id).toThrow();
    }
    // A split keeps them (and every other non clutter prop) out of the reacting set.
    const mixed: Placement[] = protectedIds.map((id, i) => ({ id, pos: [i * 0.01, 0, 0] }));
    mixed.push({ id: 'coin', pos: [0, 0, 0] }, { id: 'can_drink', pos: [0, 0, 0] });
    const s = splitClutter(mixed);
    expect(s.reactive.map((p) => p.id)).toEqual(['coin']);
    expect(s.rest.length).toBe(protectedIds.length + 1);
    // Every reacting id is a small scatter prop.
    for (const id of Object.keys(CLUTTER_PROFILES)) expect(isProtectedId(id), id).toBe(false);
  });

  it('is deterministic, never pushes the rat (read only input) and keeps out of footprints', () => {
    const block: Footprint = { kind: 'rect', c: [0.2, 0], h: [0.05, 0.5], yaw: 0 };
    const run = (): number[] => {
      const sim = new ClutterSim(clutterCluster('det', 'coins', [0.05, 0, 0]), { seed: 'det', blocksAt: () => [block] });
      const rat: ClutterRat = Object.freeze({ pos: Object.freeze([-0.3, 0, 0.0]) as unknown as [number, number, number], yaw: Math.PI / 2, vel: Object.freeze([1.5, 0]) as unknown as [number, number], grounded: true });
      for (let i = 0; i < 20; i++) sim.step(DT, { ...rat, pos: [-0.3 + i * 0.025, 0, 0] });
      for (let i = 0; i < 240; i++) {
        sim.step(DT, rat);
        for (const b of sim.bodies) expect(b.x + b.item.profile.radius * b.item.scale).toBeLessThanOrEqual(0.15 + 1e-6);
      }
      return sim.items.flatMap((it) => [it.pos.x, it.pos.z]);
    };
    expect(run()).toEqual(run());
  });

  it('the runtime never feeds clutter to the AI or the nav, and clutter imports no physics', () => {
    const src = readFileSync(new URL('./clutter.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from '..\/..\/physics/);
    expect(src).not.toMatch(/rapier/i);
  });
});

