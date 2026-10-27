import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { initRapier } from '../physics/rapier';
import { PhysicsWorld } from '../physics/world';
import { boxFromBounds } from '../physics/colliders';
import { PropWorld, PROPS, type PropSpec } from './props';

/**
 * P4-032 floating props (M28's pups in the den flood): a `floats` prop lies on its spot while the water is under it, rides the
 * surface (its bottom `draft` under it, rising at most `PROPS.floatRise`) once the water covers its spot, drifts with the flow,
 * and falls back to plain physics when the water is gone. A prop without `floats` stays on the floor under the water.
 */
beforeAll(async () => {
  await initRapier();
});

const DT = 1 / 60;
const spec = (id: string, floats: boolean): PropSpec => ({ id, shape: 'box', half: [0.03, 0.022, 0.042], pos: [0, 0.022, 0], mass: 0.06, mesh: new THREE.Group(), ...(floats ? { floats: { draft: 0.02 } } : {}) });

function world(): { props: PropWorld; water: { surface: number | null; flow: [number, number] }; step: (sec: number) => void } {
  const phys = new PhysicsWorld();
  phys.addStatics([boxFromBounds([-2, -0.1, -2], [2, 0, 2])]);
  const props = new PropWorld(phys, new EventBus<GameEvents>(), new THREE.Group());
  const water = { surface: null as number | null, flow: [0, 0] as [number, number] };
  props.water = () => (water.surface === null ? null : { surface: water.surface, flow: water.flow });
  const step = (sec: number): void => {
    for (let t = 0; t < sec; t += DT) {
      phys.step(DT);
      props.step(DT);
    }
  };
  return { props, water, step };
}

describe('floating props (P4-032)', () => {
  it('lies on its spot under shallow water, rides the surface once the water covers it, drifts with the flow', () => {
    const w = world();
    w.props.add(spec('pup', true));
    w.props.add(spec('can', false));
    w.step(0.5);
    const bottom = (id: string): number => (w.props.get(id)?.body.translation().y ?? 0) - 0.022;
    expect(bottom('pup')).toBeCloseTo(0, 2);
    // A film of water under the pup's draft: it stays put.
    w.water.surface = 0.01;
    w.step(0.5);
    expect(bottom('pup')).toBeCloseTo(0, 2);
    // Deep water: it lifts off (no faster than the rise rate) and rides 2 cm under the surface; the can stays down.
    w.water.surface = 0.3;
    w.step(0.1);
    expect(bottom('pup')).toBeLessThanOrEqual(PROPS.floatRise * 0.1 + 0.01);
    w.step(1.5);
    expect(bottom('pup')).toBeCloseTo(0.28, 2);
    expect(bottom('can')).toBeCloseTo(0, 2);
    // The water rises: it rises with it. A flow carries it.
    w.water.surface = 0.35;
    w.water.flow = [0, -0.5];
    const z0 = w.props.get('pup')?.body.translation().z ?? 0;
    w.step(2);
    expect(bottom('pup')).toBeCloseTo(0.33, 2);
    expect((w.props.get('pup')?.body.translation().z ?? 0) - z0).toBeLessThan(-0.5);
    // The water gone: it falls back to the floor.
    w.water.surface = null;
    w.step(1.5);
    expect(bottom('pup')).toBeCloseTo(0, 2);
  });
});
