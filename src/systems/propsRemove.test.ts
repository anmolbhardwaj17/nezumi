import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { initRapier } from '../physics/rapier';
import { PhysicsWorld } from '../physics/world';
import { PropWorld, type PropSpec } from './props';

beforeAll(async () => {
  await initRapier();
});

const spec = (id: string): PropSpec => ({ id, shape: 'box', half: [0.03, 0.01, 0.02], pos: [0, 0.01, 0], mass: 0.015, mesh: new THREE.Group(), carry: { itemId: id } });

describe('PropWorld.remove', () => {
  it('takes a lying, a carried and a delivered (disabled) prop out for good, and ignores an unknown id', () => {
    const phys = new PhysicsWorld();
    const root = new THREE.Group();
    const props = new PropWorld(phys, new EventBus<GameEvents>(), root);
    for (const id of ['a', 'b', 'c']) props.add(spec(id));
    props.pickup('b');
    props.deliver('c');
    expect(root.children).toHaveLength(1); // only the lying one is in the scene
    for (const id of ['a', 'b', 'c', 'zzz']) props.remove(id);
    expect([...props.all()]).toEqual([]);
    expect(root.children).toHaveLength(0);
    phys.step();
    props.step(1 / 60);
    props.dispose();
  });
});
