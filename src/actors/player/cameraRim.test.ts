import { beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { CAMERA, CameraRig, rimDebug, type CameraFrameInput } from './cameraRig';

beforeAll(async () => {
  await initRapier();
});

/**
 * P5-060: the M31 south quay in miniature. The canal bed at -0.3, the quay (top 0.14) from its face at z -5.4 south, a crate
 * lid's deck (top 0.07, as it bobs low) from z -5.43 north, the water between them (no collider). The camera looks north (yaw PI puts the
 * arm toward +z, over the quay).
 */
function quayWorld(): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics([
    boxFromBounds([-1, -0.5, -8], [1, -0.3, -4]),
    boxFromBounds([-1, -0.3, -5.4], [1, 0.14, -4.5]),
    boxFromBounds([0.1, -0.04, -6.06], [0.7, 0.07, -5.43]),
  ]);
  w.step();
  return w;
}

const still = (feet: { x: number; y: number; z: number }, extra: Partial<CameraFrameInput> = {}): CameraFrameInput => ({
  feet,
  motion: { vx: 0, vy: 0, vz: 0, supported: true, free: !extra.swim },
  facing: Math.PI,
  ...extra,
});

/** Settled on the quay at its edge, then Haru steps down onto the lid's edge 4 cm from the face; the shortest arm over 1 s. */
function landingArm(): { min: number; rim: number } {
  const rig = new CameraRig(quayWorld(), Math.PI);
  rig.settle(still({ x: 0.42, y: 0.14, z: -5.38 }));
  let min = Infinity;
  const steps = 60;
  for (let i = 0; i < steps; i++) {
    const k = Math.min(1, (i + 1) / 6);
    const feet = { x: 0.42, y: 0.14 - 0.07 * k, z: -5.38 - 0.06 * k };
    const s = rig.update(1 / 60, { ...still(feet), motion: { vx: 0, vy: i < 6 ? -0.7 : 0, vz: i < 6 ? -0.6 : 0, supported: i >= 5, free: true } });
    min = Math.min(min, s.length);
  }
  return { min, rim: rig.rimLift };
}

describe('low rim lift (CAMERA.rim)', () => {
  it('a rat landing on the raft edge with the quay face right behind keeps a long arm (the pivot rises over the quay)', () => {
    const r = landingArm();
    expect(r.rim).toBeGreaterThan(0.04);
    expect(r.min).toBeGreaterThan(0.5);
  });

  it('settled there, the pivot is over the quay top and the arm long', () => {
    const rig = new CameraRig(quayWorld(), Math.PI);
    const s = rig.settle(still({ x: 0.42, y: 0.07, z: -5.44 }));
    expect(rig.pivotPoint.y).toBeGreaterThan(0.14 + CAMERA.rim.over - 0.005);
    expect(s.length).toBeGreaterThan(0.5);
  });

  it('a swimmer at the quay face keeps a long arm too', () => {
    const rig = new CameraRig(quayWorld(), Math.PI);
    const s = rig.settle(still({ x: -0.3, y: -0.01, z: -5.43 }, { swim: true }));
    expect(rig.rimLift).toBeGreaterThan(0.1);
    expect(s.length).toBeGreaterThan(0.5);
  });

  it('negative control: without it the arm collapses against the face on the landing', () => {
    rimDebug.off = true;
    try {
      const r = landingArm();
      expect(r.rim).toBe(0);
      expect(r.min).toBeLessThan(0.5);
    } finally {
      rimDebug.off = false;
    }
  });

  it('no lift away from the face, nor with the camera over open water', () => {
    const rig = new CameraRig(quayWorld(), Math.PI);
    rig.settle(still({ x: 0.42, y: 0.07, z: -5.9 }));
    expect(rig.rimLift).toBe(0);
    const away = new CameraRig(quayWorld(), 0);
    away.settle(still({ x: 0.42, y: 0.07, z: -5.44 }, { facing: 0 }));
    expect(away.rimLift).toBe(0);
  });
});
