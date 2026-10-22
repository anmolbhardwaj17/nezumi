import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import { PupActor } from './pup';
import { PUP_LOOKS } from './pupEscort';

/**
 * A pup Haru carries by the scruff (P4-012, GAME.md "Chapter 3 systems": Swimming, and M28's flood): the carry verb with a
 * pup as a bulky item. It lies curled asleep where it is put (a prop like any other: Pick up), and in the mouth it hangs
 * crosswise under the jaw by the loose skin of its neck. Bulky: no squeeze with it, a roomy hide only, swim x0.8 (the
 * carry multiplier). The body is the sleeping pup of the den (`PupActor` with no bus: nothing wakes it).
 */
export const PUP_CARRY = {
  /** The prop's box (half extents, m): a curled 0.6 scale pup. */
  half: [0.03, 0.022, 0.042] as Vec3Tuple,
  mass: 0.06,
  /**
   * In the mouth: turned crosswise (its nose to Haru's right), its scruff under the incisors and its body under the snout,
   * just clear of the floor (the mouth is only 4.3 cm up on a standing Haru): `PropCarry.mouthPos`, `mouthRot` on the mouth
   * socket (rig axes at rest: x left, y up, z forward).
   */
  mouthPos: [-0.02, 0.0, -0.006] as Vec3Tuple,
  mouthRot: [0, Math.PI / 2, 0] as Vec3Tuple,
} as const;

export interface PupCarry {
  spec: PropSpec;
  actor: PupActor;
  dispose(): void;
}

/** A carryable pup `id` lying at `pos` (feet on the floor, m) facing `yaw`, in look `look` of `PUP_LOOKS`. */
export function makePupCarry(id: string, pos: Vec3Tuple, yaw = 0, look = 0): PupCarry {
  const params = PUP_LOOKS[((look % PUP_LOOKS.length) + PUP_LOOKS.length) % PUP_LOOKS.length] ?? PUP_LOOKS[0];
  const actor = new PupActor({ id, pos: [0, 0, 0], yaw: 0, look: { ...params } }, null);
  // The prop's body is its box centre: the pup's feet sit half a box under it.
  actor.object.position.y = -PUP_CARRY.half[1];
  const mesh = new THREE.Group();
  mesh.name = `pup_carry_${id}`;
  mesh.add(actor.object);
  actor.model.object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.castShadow = true;
  });
  const spec: PropSpec = {
    id,
    shape: 'box',
    half: [...PUP_CARRY.half],
    pos: [pos[0], pos[1] + PUP_CARRY.half[1], pos[2]],
    yaw,
    mass: PUP_CARRY.mass,
    mesh,
    noisy: false,
    carry: { itemId: 'pup', bulky: true, prompt: 'Pick up pup', mouthPos: [...PUP_CARRY.mouthPos], mouthRot: [...PUP_CARRY.mouthRot] },
  };
  return {
    spec,
    actor,
    dispose() {
      mesh.removeFromParent();
      actor.dispose();
    },
  };
}
