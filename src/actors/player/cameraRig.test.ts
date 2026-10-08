import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { TEST_ROOM, TEST_ROOM_FURNITURE } from '../../world/regions/test_room';
import { CAMERA, CameraRig, armDirection, lensFor, ratFade } from './cameraRig';
import { defaultSettings } from '../../core/settings';

beforeAll(async () => {
  await initRapier();
});

/** The same colliders test_room builds (floor, four walls, lane slabs, furniture), without needing a renderer. */
function roomColliders(): ColliderDesc[] {
  const R = TEST_ROOM;
  const out: ColliderDesc[] = [
    boxFromBounds([-R.halfX, -0.3, -R.halfZ], [R.halfX, 0, R.halfZ]),
    boxFromBounds([-R.halfX - 0.1, 0, -R.halfZ - 0.1], [R.halfX + 0.1, R.wallHeight, -R.halfZ]),
    boxFromBounds([-R.halfX - 0.1, 0, R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ + 0.1]),
    boxFromBounds([-R.halfX - 0.1, 0, -R.halfZ], [-R.halfX, R.wallHeight, R.halfZ]),
    boxFromBounds([R.halfX, 0, -R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ]),
  ];
  for (const lane of R.lanes) out.push(boxFromBounds([R.slabX[0], 0, lane.z - R.laneHalfWidth], [R.slabX[1], lane.height, lane.z + R.laneHalfWidth]));
  for (const f of TEST_ROOM_FURNITURE) out.push(boxFromBounds(f.min, f.max));
  return out;
}

function makeWorld(): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics(roomColliders());
  w.step();
  return w;
}

const feetAt = (x: number, z: number) => ({ x, y: 0, z });

describe('armDirection', () => {
  it('yaw 0 puts the camera behind a rat facing +z, pitch lifts it', () => {
    const d = armDirection(0, 0);
    expect(d.z).toBeCloseTo(-1);
    expect(armDirection(0, Math.PI / 2).y).toBeCloseTo(1);
  });
});

describe('spring arm in open space', () => {
  it('sits low behind the rat at about 0.7 m, looking slightly up', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const s = rig.settle({ feet: feetAt(-1.5, 0) });
    expect(s.length).toBeCloseTo(CAMERA.distance.walk, 2);
    const height = s.position.y;
    expect(height).toBeGreaterThan(0.15);
    expect(height).toBeLessThan(0.35);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(s.quaternion);
    expect(fwd.z).toBeGreaterThan(0.9); // looks toward +z, the rat's heading
    expect(Math.asin(fwd.y)).toBeGreaterThan(0.1); // upward tilt
  });

  it('stays inside the STYLE_BIBLE distance range for sneak and sprint', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const sneak = rig.settle({ feet: feetAt(-1.5, 0), sneak: true }).length;
    const sprint = rig.settle({ feet: feetAt(-1.5, 0), sprint: true }).length;
    expect(sneak).toBeGreaterThanOrEqual(0.6 - 1e-3);
    expect(sprint).toBeLessThanOrEqual(1.2);
    expect(sprint).toBeGreaterThan(sneak);
  });
});

describe('subtitle framing', () => {
  /** Screen y (0 top, 1 bottom) of a point 1 cm above the feet, with a 70 degree vertical fov. */
  const feetScreenY = (rig: CameraRig, feet: { x: number; y: number; z: number }): number => {
    const s = rig.last;
    const cam = new THREE.PerspectiveCamera(s.fov, 16 / 9, 0.02, 50);
    cam.position.copy(s.position);
    cam.quaternion.copy(s.quaternion);
    cam.updateMatrixWorld();
    const p = new THREE.Vector3(feet.x, feet.y + 0.01, feet.z).project(cam);
    return (1 - p.y) / 2;
  };

  it('tips the view down while a subtitle box is up, lifting the rat clear of the bottom of the screen, and eases back', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const feet = feetAt(-1.5, 0);
    rig.settle({ feet });
    const before = feetScreenY(rig, feet);
    rig.setSubtitleFraming(true);
    rig.settle({ feet });
    const during = feetScreenY(rig, feet);
    // at 720 p the box top is at 0.83 of the screen height (0.9 on a 390x800 phone): the feet must sit above it
    expect(before - during).toBeGreaterThan(0.1);
    expect(during).toBeLessThan(0.8);
    // the arm is untouched: only the view direction changes
    expect(rig.last.length).toBeCloseTo(CAMERA.distance.walk, 2);
    rig.setSubtitleFraming(false);
    rig.settle({ feet });
    expect(feetScreenY(rig, feet)).toBeCloseTo(before, 3);
  });

  it('feet anchoring: with the arm collapsed to a few cm (a fridge pocket, a wall behind) the feet still sit above the box, hidden or not', () => {
    const collapsed = { castSphere: (): number | null => 0.07 };
    const feet = feetAt(0, 0);
    for (const hide of [0, 1]) {
      const rig = new CameraRig(collapsed, 0);
      rig.setSubtitleFraming(true);
      rig.settle({ feet, hide });
      expect(rig.last.length).toBeLessThan(0.1);
      expect(feetScreenY(rig, feet)).toBeLessThan(0.83);
    }
    // And without a subtitle the anchoring leaves a normal framing alone.
    const open = new CameraRig(makeWorld(), 0);
    open.settle({ feet: feetAt(-1.5, 0) });
    expect(feetScreenY(open, feetAt(-1.5, 0))).toBeGreaterThan(0.6);
  });

  it('keeps the framing for a moment after the box hides, so the gap between two lines does not bob', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const feet = feetAt(-1.5, 0);
    rig.setSubtitleFraming(true);
    rig.settle({ feet });
    const up = feetScreenY(rig, feet);
    rig.setSubtitleFraming(false);
    rig.update(0.2, { feet });
    expect(feetScreenY(rig, feet)).toBeCloseTo(up, 2);
    for (let i = 0; i < 20; i++) rig.update(0.1, { feet });
    expect(feetScreenY(rig, feet)).toBeGreaterThan(up + 0.05);
  });
});

describe('collision avoidance', () => {
  it('pulls in against a wall behind the rat and does not clip', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0); // arm points to -z
    const s = rig.settle({ feet: feetAt(-1.0, -1.3) }); // wall at z = -1.6, 0.3 m behind
    // The arm either shortens or lifts to find room, and the camera stays on the room side of the wall (z > -1.6).
    expect(s.length < CAMERA.distance.walk - 0.1 || s.lift > 0.1).toBe(true);
    expect(s.position.z).toBeGreaterThan(-1.6);
    expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
  });

  it('lifts the camera when hemmed in by a wall', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const s = rig.settle({ feet: feetAt(-1.0, -1.55) }); // almost touching the wall behind
    expect(s.lift).toBeGreaterThan(0.3);
    expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
  });

  it('never reports a hit for a start that is a few mm from a wall when the arm points away', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, Math.PI); // arm points to +z, rat at the back wall
    const s = rig.settle({ feet: feetAt(-1.0, -1.565) });
    expect(s.length).toBeCloseTo(CAMERA.distance.walk, 2);
  });

  it('pull-in is instant, release is gradual', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    rig.settle({ feet: feetAt(-1.0, -0.5) });
    const near = rig.update(1 / 60, { feet: feetAt(-1.0, -1.45) });
    expect(w.sphereTouchesWorld(near.position, 0.02)).toBe(false);
    expect(near.length).toBeLessThan(0.3);
    const out = rig.update(1 / 60, { feet: feetAt(-1.0, -0.5) });
    expect(out.length).toBeLessThan(CAMERA.distance.walk - 0.05);
  });

  it('never clips: six scripted spots next to walls and under furniture, all headings and pitches', () => {
    const w = makeWorld();
    const spots: Array<[string, number, number]> = [
      ['back wall', -0.4, -1.5],
      ['left-front corner', -1.9, 1.5],
      ['under the table', -1.5, -1.0],
      ['table leg gap', -1.12, -1.0],
      ['under the chair', -1.5, 1.05],
      ['fridge face', 1.45, -1.25],
      ['crate nook', 1.4, 1.3],
    ];
    for (const [name, x, z] of spots) {
      const rig = new CameraRig(w, 0);
      for (let k = 0; k < 24; k++) {
        const yaw = (k / 24) * Math.PI * 2;
        for (const pitch of [CAMERA.pitch.min, CAMERA.pitch.default, 0.5, CAMERA.pitch.max]) {
          rig.snap(yaw, pitch);
          const s = rig.settle({ feet: feetAt(x, z) }, 30);
          expect(w.sphereTouchesWorld(s.position, 0.02), `${name} yaw ${yaw.toFixed(2)} pitch ${pitch}`).toBe(false);
          // and the line from the rat to the camera is free, unless the camera sits beyond a thin obstacle that is dithered (P2-071)
          const pivot = new THREE.Vector3(x, CAMERA.pivotHeight, z);
          const len = pivot.distanceTo(s.position);
          if (s.through) expect(s.length, `${name} through arm`).toBeGreaterThanOrEqual(CAMERA.minArm - 1e-3);
          else if (len > 0.01) {
            const dir = s.position.clone().sub(pivot).normalize();
            expect(w.castSphere(pivot, dir, len, 0.005), `${name} line yaw ${yaw.toFixed(2)}`).toBeNull();
          }
        }
      }
    }
  });

  it('never clips while the rat walks a path through the table and the crates', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0.3);
    for (let i = 0; i <= 300; i++) {
      const t = i / 300;
      const x = -1.95 + t * 3.9;
      const z = -1.0 + Math.sin(t * 9) * 0.4;
      rig.yaw = t * 12;
      const s = rig.update(1 / 60, { feet: feetAt(x, z) });
      // Walking through furniture is not physical, but the camera must still not sit in a collider.
      expect(w.sphereTouchesWorld(s.position, 0.02) && !w.sphereTouchesWorld(new THREE.Vector3(x, 0.08, z), 0.02)).toBe(false);
    }
  });
});

describe('look input', () => {
  it('sensitivity scales and invert flips yaw and pitch, pitch is clamped', () => {
    const w = makeWorld();
    const a = new CameraRig(w, 0);
    const b = new CameraRig(w, 0);
    const base = defaultSettings().camera;
    a.applyLook({ x: 0.05, y: 0.05 }, base);
    b.applyLook({ x: 0.05, y: 0.05 }, { ...base, sensitivity: 2 });
    expect(b.yaw).toBeCloseTo(a.yaw * 2);
    expect(b.pitch - CAMERA.pitch.default).toBeCloseTo((a.pitch - CAMERA.pitch.default) * 2);
    const c = new CameraRig(w, 0);
    c.applyLook({ x: 0.05, y: 0.05 }, { ...base, invertX: true, invertY: true });
    expect(c.yaw).toBeCloseTo(-a.yaw);
    expect(c.pitch - CAMERA.pitch.default).toBeCloseTo(-(a.pitch - CAMERA.pitch.default));
    c.applyLook({ x: 0, y: 99 }, base);
    expect(c.pitch).toBe(CAMERA.pitch.max);
    c.applyLook({ x: 0, y: -99 }, base);
    expect(c.pitch).toBe(CAMERA.pitch.min);
  });

  it('counts the raw look input it applied (lookIn), before sensitivity and invert', () => {
    const r = new CameraRig(makeWorld(), 0);
    r.applyLook({ x: 0.05, y: -0.02 }, { ...defaultSettings().camera, sensitivity: 3, invertX: true });
    r.applyLook({ x: 0.01, y: 0.04 }, defaultSettings().camera);
    expect(r.lookIn.x).toBeCloseTo(0.06);
    expect(r.lookIn.y).toBeCloseTo(0.02);
  });
});

describe('cutscene shots', () => {
  it('shifts the pivot and aims at a point', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    rig.settle({ feet: feetAt(0.5, 0.5) });
    rig.setShot({ lookAt: [1.7, 1.4, -1.2], weight: 1, pivotOffset: [0, 0.05, 0] });
    const s = rig.settle({ feet: feetAt(0.5, 0.5) }, 60);
    const want = new THREE.Vector3(1.7, 1.4, -1.2).sub(s.position).normalize();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(s.quaternion);
    expect(fwd.dot(want)).toBeGreaterThan(0.995);
    rig.setShot(null);
    const back = rig.settle({ feet: feetAt(0.5, 0.5) }, 60);
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(back.quaternion).dot(want)).toBeLessThan(0.9);
  });
});

describe('ratFade', () => {
  it('shows the rat at 0.15 m and above, hides it by 0.06 m, and fades smoothly between', () => {
    expect(ratFade(0.7)).toBe(1);
    expect(ratFade(CAMERA.fadeRat.full)).toBe(1);
    expect(ratFade(CAMERA.fadeRat.hidden)).toBe(0);
    expect(ratFade(0.01)).toBe(0);
    const mid = ratFade(0.105);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.7);
    expect(ratFade(0.12)).toBeGreaterThan(ratFade(0.09));
  });
});

describe('hide camera avoids a human', () => {
  it('swings the arm to the side away from the nearest human', () => {
    const w = makeWorld();
    const feet = feetAt(0, 0);
    // The human stands behind the rat (where the arm would sit): the camera ends up well off that line, never against his leg.
    const plain = new CameraRig(w, 0).settle({ feet, hide: 1 });
    const rig = new CameraRig(w, 0);
    const s = rig.settle({ feet, hide: 1, avoid: { x: 0, z: -0.3 } });
    const toHuman = new THREE.Vector3(0, 0, -0.3);
    const cam = s.position.clone().setY(0);
    expect(plain.position.z).toBeLessThan(0);
    expect(cam.distanceTo(toHuman)).toBeGreaterThan(plain.position.clone().setY(0).distanceTo(toHuman));
    // Without a human nothing changes.
    expect(new CameraRig(w, 0).settle({ feet, hide: 0.2 }).position.z).toBeCloseTo(new CameraRig(w, 0).settle({ feet, hide: 0.2 }).position.z);
  });
});

describe('hide camera in a pocket with a low ceiling', () => {
  /** A 13 cm high pocket (a fridge underside) 0.66 m wide in x and 0.6 m deep in z, open ahead of z = -0.3 only through a 6 cm slot. */
  function pocketWorld(): PhysicsWorld {
    const w = new PhysicsWorld();
    w.addStatics([
      boxFromBounds([-3, -0.3, -3], [3, 0, 3]),
      boxFromBounds([-0.33, 0.13, -0.3], [0.33, 1.9, 0.3]),
      boxFromBounds([-0.35, 0, -0.3], [-0.33, 0.13, 0.3]),
      boxFromBounds([0.33, 0, -0.3], [0.35, 0.13, 0.3]),
      boxFromBounds([-0.33, 0, 0.3], [0.33, 0.13, 0.32]),
      boxFromBounds([-0.33, 0.06, -0.32], [0.33, 0.13, -0.3]),
      boxFromBounds([-0.33, 0, -0.32], [-0.07, 0.06, -0.3]),
      boxFromBounds([0.07, 0, -0.32], [0.33, 0.06, -0.3]),
    ]);
    w.step();
    return w;
  }
  const feet = { x: 0, y: 0, z: 0.12 };

  it('keeps the camera inside the pocket, at least 0.2 m from the rat, below the ceiling, with the rat solid', () => {
    const w = pocketWorld();
    // The default arm points at +z where the back wall is 0.18 m behind the rat; a human outside the slot pushes the arm that way too.
    const rig = new CameraRig(w, Math.PI);
    const s = rig.settle({ feet, hide: 1, avoid: { x: 0, z: -1 } });
    expect(s.length).toBeGreaterThanOrEqual(0.2);
    expect(s.position.y).toBeLessThan(0.11);
    expect(ratFade(s.length)).toBe(1);
    expect(Math.abs(s.position.x)).toBeLessThan(0.31);
  });

  it('leaves open spots alone: no ceiling, the usual 0.5 m arm', () => {
    const w = makeWorld();
    const s = new CameraRig(w, 0).settle({ feet: feetAt(0, 0), hide: 1 });
    expect(s.length).toBeCloseTo(CAMERA.distance.hide, 2);
  });
});

describe('tight spaces (P2-071, VERIFY.md rubric 13 and 14)', () => {
  /** A square drain pipe along +z: 0.16 m inside, 5 mm walls, from z 0 to 1.2, on a floor. */
  function pipeWorld(): PhysicsWorld {
    const w = new PhysicsWorld();
    const t = 0.005;
    const h = 0.08;
    w.addStatics([
      boxFromBounds([-3, -0.3, -3], [3, 0, 3]),
      boxFromBounds([-h - t, 0, 0], [-h, 2 * h, 1.2]),
      boxFromBounds([h, 0, 0], [h + t, 2 * h, 1.2]),
      boxFromBounds([-h - t, 2 * h, 0], [h + t, 2 * h + t, 1.2]),
    ]);
    w.step();
    return w;
  }

  it('lens: 62 degrees on open floor, about 58 with a short arm, 68 at a sprint', () => {
    expect(lensFor(0.7)).toBeCloseTo(62, 5);
    expect(lensFor(CAMERA.distance.squeeze)).toBeGreaterThanOrEqual(57.9);
    expect(lensFor(CAMERA.distance.squeeze)).toBeLessThan(59.5);
    const w = makeWorld();
    const walk = new CameraRig(w, 0).settle({ feet: feetAt(-1.5, 0) });
    expect(walk.fov).toBeGreaterThanOrEqual(60);
    expect(walk.fov).toBeLessThanOrEqual(65);
    const sprint = new CameraRig(w, 0).settle({ feet: feetAt(-1.5, 0), sprint: true });
    expect(sprint.fov).toBeLessThanOrEqual(68 + 1e-6);
    expect(sprint.fov).toBeGreaterThan(walk.fov);
  });

  it('inside a pipe, looking along it: tunnel framing, the arm stays at least 0.3 m, nothing in the way', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, 0); // arm toward -z: out of the pipe mouth behind the rat
    const s = rig.settle({ feet: { x: 0, y: 0, z: 0.5 } });
    expect(s.tunnel).toBeGreaterThan(0.9);
    expect(s.length).toBeGreaterThanOrEqual(CAMERA.minArm);
    expect(s.through).toBe(false);
    expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
    // Slightly raised over the pivot, and the pivot is off to the view's right (behind the shoulder).
    expect(s.position.y).toBeGreaterThan(rig.pivotPoint.y);
    expect(rig.pivotPoint.x).toBeLessThan(-0.01);
  });

  it('inside a pipe, camera turned across it: stays out at the arm beyond the pipe wall and asks for the dither', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, Math.PI / 2); // arm toward -x, straight into the pipe wall 8 cm away
    const s = rig.settle({ feet: { x: 0, y: 0, z: 0.6 } });
    expect(s.length).toBeGreaterThanOrEqual(CAMERA.minArm - 1e-3);
    expect(s.through).toBe(true);
    expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
    expect(ratFade(s.length)).toBe(1);
  });

  it('behind a thick room wall it still lifts instead of going outside the room', () => {
    const w = makeWorld();
    const s = new CameraRig(w, 0).settle({ feet: feetAt(-1.0, -1.55) });
    expect(s.through).toBe(false);
    expect(s.position.z).toBeGreaterThan(-1.6);
  });

  it('blends the tunnel framing in and out smoothly (no jump in one frame)', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, 0);
    rig.settle({ feet: { x: 0, y: 0, z: -0.6 } });
    let prev = rig.last.position.clone();
    let maxStep = 0;
    for (let i = 0; i <= 120; i++) {
      const z = -0.6 + (i / 120) * 1.4; // walk into the pipe at 0.7 m/s
      const s = rig.update(1 / 60, { feet: { x: 0, y: 0, z } });
      maxStep = Math.max(maxStep, s.position.distanceTo(prev) - (1.4 / 120));
      prev = s.position.clone();
    }
    expect(maxStep).toBeLessThan(0.03);
  });
});
