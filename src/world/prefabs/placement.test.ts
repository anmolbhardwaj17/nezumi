import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../physics/world';
import { initRapier } from '../../physics/rapier';
import { boxFromBounds } from '../../physics/colliders';
import { PREFABS } from './library';
import { eraFilter, placementColliders, type Placement } from './placement';

beforeAll(async () => {
  await initRapier();
});

const floor = boxFromBounds([-5, -0.5, -5], [5, 0, 5], { tag: 'floor' });

function world(placements: Placement[]): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics([floor, ...placements.flatMap((p) => placementColliders(p))]);
  w.step(1 / 60);
  return w;
}

describe('placement colliders (world space)', () => {
  it('yaw turns a box collider, scale grows it', () => {
    const [c] = placementColliders({ id: 'brick', pos: [1, 0, 2], yaw: Math.PI / 2 });
    expect(c?.shape).toBe('box');
    if (c?.shape !== 'box') return;
    expect(c.pos[0]).toBeCloseTo(1, 6);
    expect(c.pos[2]).toBeCloseTo(2, 6);
    expect(c.rot).toBeDefined();
    const [big] = placementColliders({ id: 'brick', pos: [0, 0, 0], scale: 2 });
    expect(big?.shape === 'box' && big.half[0]).toBeCloseTo(0.21, 3);
  });

  it('no collider for things lower than the rat auto-step', () => {
    for (const id of ['coin', 'bottle_cap', 'paper_scrap', 'cable_run', 'chopsticks']) expect(placementColliders({ id, pos: [0, 0, 0] }), id).toEqual([]);
  });

  it('a lying pipe (cylinder turned 90 degrees) is round in cross section, not a standing post', () => {
    const w = world([{ id: 'pipe_straight', pos: [0, 0, 0] }]);
    // Along the pipe length the top is the pipe radius above its axis; beside it there is only floor.
    const top = w.groundHeight(0.3, 0) ?? -1;
    expect(top).toBeGreaterThan(0.1);
    expect(top).toBeLessThan(0.115);
    expect(w.groundHeight(0.3, 0.2) ?? -1).toBeCloseTo(0, 3);
    expect(w.groundHeight(0.6, 0) ?? -1).toBeCloseTo(0, 3); // beyond the end of the 0.9 m pipe
    w.dispose();
  });

  it('a rotated pipe keeps its shape: yaw 90 degrees runs it along z', () => {
    const w = world([{ id: 'pipe_straight', pos: [0, 0, 0], yaw: Math.PI / 2 }]);
    expect(w.groundHeight(0, 0.3) ?? -1).toBeGreaterThan(0.1);
    expect(w.groundHeight(0.3, 0) ?? -1).toBeCloseTo(0, 3);
    w.dispose();
  });

  it('a tilted placement (a can on its side) lifts its collider with it', () => {
    const upright = world([{ id: 'can_drink', pos: [0, 0, 0] }]);
    expect(upright.groundHeight(0, 0) ?? -1).toBeCloseTo(0.124, 2);
    upright.dispose();
    const lying = world([{ id: 'can_drink', pos: [0, 0.0325, 0], rot: [0, 0, Math.PI / 2] }]);
    expect(lying.groundHeight(-0.05, 0) ?? -1).toBeGreaterThan(0.06);
    expect(lying.groundHeight(-0.05, 0) ?? -1).toBeLessThan(0.07);
    expect(lying.groundHeight(0.1, 0) ?? -1).toBeCloseTo(0, 3);
    lying.dispose();
  });

  it('convex hull: the bucket is solid from rim to base and tapers', () => {
    const w = world([{ id: 'bucket', pos: [0, 0, 0] }]);
    expect(w.groundHeight(0, 0) ?? -1).toBeCloseTo(0.28, 2);
    expect(w.groundHeight(0.14, 0) ?? -1).toBeGreaterThan(0.2);
    expect(w.groundHeight(0.2, 0) ?? -1).toBeCloseTo(0, 3);
    w.dispose();
  });

  it('trimesh: the windblown umbrella canopy is a dish the rat can stand in, not a box', () => {
    const w = world([{ id: 'umbrella_open', pos: [0, 0, 0] }]);
    // The dish is higher at the rim than at its centre; the ray hits the canopy rim first when coming from above.
    const centre = w.groundHeight(0, 0.02) ?? -1;
    const rim = w.groundHeight(0.3, 0.0) ?? -1;
    expect(centre).toBeGreaterThan(0.01);
    expect(rim).toBeGreaterThan(0.03);
    expect(Math.abs(rim - centre)).toBeGreaterThan(0.01);
    expect(w.groundHeight(0.9, 0.9) ?? -1).toBeCloseTo(0, 3);
    w.dispose();
  });

  it('every prefab with colliders loads into Rapier without a degenerate shape', () => {
    const all = PREFABS.flatMap((d, i) => placementColliders({ id: d.id, pos: [i * 3 - 60, 0, 0], yaw: i * 0.4 }));
    const w = new PhysicsWorld();
    const made = w.addStatics(all);
    expect(made.length).toBe(all.length);
    w.step(1 / 60);
    w.dispose();
  });
});

describe('eraFilter (era aware dressing)', () => {
  const list: Placement[] = [
    { id: 'led_beads', pos: [0, 0, 0] },
    { id: 'bottle_cap', pos: [0, 0, 0] },
    { id: 'matchbox', pos: [0, 0, 0] },
  ];
  it('keeps everything in the present', () => {
    expect(eraFilter(list, 'present').map((p) => p.id)).toEqual(['led_beads', 'bottle_cap', 'matchbox']);
  });
  it('drops modern props (LED strings) in the past and keeps the rest', () => {
    expect(eraFilter(list, 'past').map((p) => p.id)).toEqual(['bottle_cap', 'matchbox']);
  });
});
