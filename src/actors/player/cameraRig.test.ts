import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { TEST_ROOM, TEST_ROOM_FURNITURE } from '../../world/regions/test_room';
import { CAMERA, CameraRig, armDirection, lensFor, ratFade, tipOutDebug, wallCamDebug } from './cameraRig';
import { PEEK } from './hidePeek';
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
  it('P7-237: the Far camera distance settles the walk arm at 0.85 m, and a snap starts there', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    const far = 0.85 / 0.7;
    const s = rig.settle({ feet: feetAt(-1.5, 0), armScale: far });
    expect(s.length).toBeCloseTo(0.85, 2);
    rig.snap(0);
    expect(rig.update(1 / 60, { feet: feetAt(-1.5, 0), armScale: far }).length).toBeCloseTo(0.85, 2);
    // Back to Near: the arm eases in to 0.7 m.
    expect(rig.settle({ feet: feetAt(-1.5, 0), armScale: 1 }).length).toBeCloseTo(CAMERA.distance.walk, 2);
  });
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

  it('P2B-101: frames the drawn body the nose stop holds back toward the camera, not the feet point', () => {
    // A rat nosing a corner: the drawn body sits 0.14 m back from the feet (P2-150), toward the camera behind it. Its box
    // (ratBoxCorners, what verify checks against the subtitle box) must stay above the box top (0.86 of 720 px).
    const feet = feetAt(-1.5, 0);
    const back = 0.14;
    const body = feetAt(feet.x, feet.z - back);
    const boxLow = (rig: CameraRig): number => {
      const s = rig.last;
      const cam = new THREE.PerspectiveCamera(s.fov, 16 / 9, 0.02, 50);
      cam.position.copy(s.position);
      cam.quaternion.copy(s.quaternion);
      cam.updateMatrixWorld();
      let low = 0;
      for (const lx of [-0.045, 0.045]) for (const lz of [-0.13, 0.1]) low = Math.max(low, (1 - new THREE.Vector3(body.x + lx, 0, body.z + lz).project(cam).y) / 2);
      return low;
    };
    const frame = (bodyBack: number | undefined): number => {
      const rig = new CameraRig(makeWorld(), 0);
      rig.snap(0, 0.44);
      rig.setSubtitleFraming(true);
      rig.settle({ feet, facing: 0, ...(bodyBack !== undefined ? { bodyBack } : {}) });
      return boxLow(rig);
    };
    const onFeet = frame(undefined);
    const onBody = frame(back);
    expect(onBody).toBeLessThan(0.8);
    expect(onBody).toBeLessThan(onFeet - 0.03);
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
    // P4-055: the peek view does it (the player passes him as the `frame` too): the camera clears his legs.
    const plain = new CameraRig(w, 0).settle({ feet, hide: 0.2 });
    const rig = new CameraRig(w, 0);
    const s = rig.settle({ feet, hide: 1, avoid: { x: 0, z: -0.3 }, frame: { x: 0, y: 0, z: -0.3, heights: [0.35, 0.95, 1.45], kind: 'threat' } }, 120);
    const toHuman = new THREE.Vector3(0, 0, -0.3);
    const cam = s.position.clone().setY(0);
    expect(plain.position.z).toBeLessThan(0);
    expect(cam.distanceTo(toHuman)).toBeGreaterThan(0.45);
    expect(cam.distanceTo(toHuman)).toBeGreaterThan(plain.position.clone().setY(0).distanceTo(toHuman));
    // Without a human nothing changes.
    expect(new CameraRig(w, 0).settle({ feet, hide: 0.2 }).position.z).toBeCloseTo(new CameraRig(w, 0).settle({ feet, hide: 0.2 }).position.z);
  });
});

describe('held hide peek framing (P7-184, HideSpot.peek)', () => {
  it('cuts once into the held spot and holds it while the threat walks right round the rat', () => {
    const w = makeWorld();
    const feet = feetAt(0, 0);
    const hold = { yaw: 3.03, elev: 0.9, arm: 2.0 };
    const rig = new CameraRig(w, 0);
    const want = armDirection(hold.yaw, hold.elev).multiplyScalar(hold.arm);
    let far = 0;
    for (let i = 0; i < 600; i++) {
      // A man 1 to 3 m off walking a full circle round the rat in 10 s (the solved peek would swing or cut after him).
      const a = (i / 600) * Math.PI * 2;
      const r = 2 - Math.cos(a);
      const frame = { x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r, heights: [0.35, 0.95, 1.45], kind: 'threat' as const };
      const s = rig.update(1 / 60, { feet, hide: 1, hideRest: feet, frame, peekHold: hold });
      if (i > 60) far = Math.max(far, Math.hypot(s.position.x - want.x, s.position.z - want.z));
    }
    expect(rig.peekInfo.cuts).toBeLessThanOrEqual(1);
    // (The spot is round the pivot, a little over the feet: horizontal offsets only.)
    expect(far).toBeLessThan(0.1);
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

  it('leaves open spots alone: no ceiling, the peek arm (P4-055: 0.66 m, framing the way out)', () => {
    const w = makeWorld();
    const s = new CameraRig(w, 0).settle({ feet: feetAt(0, 0), hide: 1 }, 120);
    expect(s.length).toBeCloseTo(PEEK.arm, 1);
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

describe('squeeze gap entered with the camera off the heading (P2-157)', () => {
  /** A 0.3 m thick, 1.3 m long, 0.47 m tall chest (x -0.15 to 0.15) with a 9 cm by 12 cm slot through it at z 0. */
  function chestWorld(): PhysicsWorld {
    const w = new PhysicsWorld();
    w.addStatics([
      boxFromBounds([-3, -0.3, -3], [3, 0, 3]),
      boxFromBounds([-0.15, 0, -0.65], [0.15, 0.47, -0.06]),
      boxFromBounds([-0.15, 0, 0.06], [0.15, 0.47, 0.65]),
      boxFromBounds([-0.15, 0.09, -0.06], [0.15, 0.47, 0.06]),
    ]);
    w.step();
    return w;
  }

  for (const off of [-1.2, -0.6, 0, 0.6, 1.2]) {
    it(`camera yaw ${off} rad off: never inside the chest, never collapses onto the rat, no arm snaps, ends behind the rat`, () => {
      const w = chestWorld();
      const heading = -Math.PI / 2; // crawling toward -x
      const rig = new CameraRig(w, heading + off);
      rig.settle({ feet: feetAt(0.45, 0) });
      const arms: number[] = [];
      let x = 0.45;
      for (let i = 0; i < 300 && x > -0.45; i++) {
        const inGap = x < 0.19 && x > -0.19;
        x -= (inGap ? 0.22 : 0.4) / 60;
        const s = rig.update(1 / 60, { feet: { x, y: 0, z: 0 }, squeeze: inGap ? 1 : 0, facing: heading });
        expect(w.sphereTouchesWorld(s.position, 0.01), `inside at x ${x.toFixed(3)}`).toBe(false);
        if (inGap && x < 0.1) expect(s.length, `arm at x ${x.toFixed(3)}`).toBeGreaterThanOrEqual(CAMERA.minArm - 0.01);
        arms.push(s.length);
        if (arms.length > 3) expect(Math.abs(s.length - (arms[arms.length - 4] as number)), `arm jump at x ${x.toFixed(3)}`).toBeLessThan(0.1);
      }
      expect(Math.abs(Math.atan2(Math.sin(rig.camYaw - heading), Math.cos(rig.camYaw - heading)))).toBeLessThan(0.05);
    });
  }

  it('a rat standing just out of a door slot keeps a steady tunnel framing (no arm limit cycle)', () => {
    // The test_course door: 20 cm thick, 1 m tall, a 9 cm by 12 cm gap at x 0; the rat walks +z and stops 6.4 cm out.
    const w = new PhysicsWorld();
    w.addStatics([
      boxFromBounds([-3, -0.3, 4], [3, 0, 10]),
      boxFromBounds([-1, 0, 7.0], [-0.06, 1, 7.2]),
      boxFromBounds([0.06, 0, 7.0], [1, 1, 7.2]),
      boxFromBounds([-0.06, 0.09, 7.0], [0.06, 1, 7.2]),
    ]);
    w.step();
    for (const off of [0, -0.19]) {
      const rig = new CameraRig(w, off);
      let z = 6.6;
      rig.settle({ feet: { x: 0, y: 0, z } });
      let prev = z;
      while (z < 7.264) {
        const inGap = z > 6.96 && z < 7.24;
        z = Math.min(7.264, z + (inGap ? 0.22 : 0.4) / 60);
        rig.update(1 / 60, { feet: { x: 0, y: 0, z }, squeeze: inGap ? 1 : 0, facing: 0, motion: { vx: 0, vy: 0, vz: (z - prev) * 60, supported: true, free: !inGap } });
        prev = z;
      }
      const arms: number[] = [];
      for (let i = 0; i < 120; i++) {
        const s = rig.update(1 / 60, { feet: { x: 0, y: 0, z }, squeeze: 0, facing: 0, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true } });
        expect(w.sphereTouchesWorld(s.position, 0.01)).toBe(false);
        if (i >= 30) arms.push(s.length);
      }
      // It cycled 0.05 to 0.31 m every 0.4 s.
      expect(Math.max(...arms) - Math.min(...arms), `camera yaw ${off}`).toBeLessThan(0.02);
      expect(Math.min(...arms)).toBeGreaterThan(CAMERA.minArm - 0.01);
    }
  });
});

describe('platformer follow in the rig (P2-059)', () => {
  /** A 20 m floor and one wall across +z at z = 3. */
  const hall = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10]), boxFromBounds([-10, 0, 3], [10, 2, 3.2])]);
    w.step();
    return w;
  };
  const DT = 1 / 60;
  const run = (rig: CameraRig, from: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }, steps: number, o: { supported?: (i: number) => boolean; follow?: 'off' | 'gentle' | 'strong'; vy?: (i: number) => number } = {}) => {
    const feet = { ...from };
    const out: Array<{ pivot: THREE.Vector3; s: ReturnType<CameraRig['update']>; feet: { x: number; y: number; z: number }; camYaw: number }> = [];
    for (let i = 0; i < steps; i++) {
      const vy = o.vy ? o.vy(i) : 0;
      feet.x += v.x * DT;
      feet.y = Math.max(0, feet.y + vy * DT);
      feet.z += v.z * DT;
      const s = rig.update(DT, { feet: { ...feet }, motion: { vx: v.x, vy, vz: v.z, supported: o.supported ? o.supported(i) : true, free: true }, follow: o.follow ?? 'strong' });
      out.push({ pivot: rig.pivotPoint.clone(), s, feet: { ...feet }, camYaw: rig.camYaw });
    }
    return out;
  };

  it('a full jump on flat ground moves the pivot 3 cm or less while the rat rises 0.5 m', () => {
    const rig = new CameraRig(hall(), 0);
    rig.settle({ feet: feetAt(0, -5) });
    let vy = 0;
    let y = 0;
    const ys: number[] = [];
    const feet = { x: 0, y: 0, z: -5 };
    for (let i = 0; i < 80; i++) {
      if (i === 5) vy = 3.36;
      if (i >= 5) vy -= 10.8 * DT;
      y = Math.max(0, y + vy * DT);
      if (y === 0 && i > 6) vy = 0;
      feet.y = y;
      rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy, vz: 0, supported: y === 0, free: true } });
      ys.push(rig.pivotPoint.y);
    }
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.03);
  });

  it('sprinting: the pivot leads the feet by about 0.30 m, arm 0.95 m, lens 68; walking 0.12 m, 0.7 m, 62', () => {
    const rig = new CameraRig(hall(), 0);
    rig.settle({ feet: feetAt(0, -9) });
    const fast = run(rig, { x: 0, y: 0, z: -9 }, { x: 0, y: 0, z: 2.6 }, 150).pop()!;
    expect(fast.pivot.z - fast.feet.z).toBeGreaterThan(0.29);
    expect(fast.pivot.z - fast.feet.z).toBeLessThan(0.31);
    expect(fast.s.length).toBeCloseTo(0.95, 2);
    expect(fast.s.fov).toBeCloseTo(68, 1);
    const rig2 = new CameraRig(hall(), 0);
    rig2.settle({ feet: feetAt(0, -9) });
    const walk = run(rig2, { x: 0, y: 0, z: -9 }, { x: 0, y: 0, z: 1.1 }, 150).pop()!;
    expect(walk.pivot.z - walk.feet.z).toBeCloseTo(0.12, 2);
    expect(walk.s.length).toBeCloseTo(0.7, 2);
    expect(walk.s.fov).toBeCloseTo(62, 1);
  });

  it('the lookahead stops short of a wall: running into it never puts the pivot inside', () => {
    const w = hall();
    const rig = new CameraRig(w, 0);
    rig.settle({ feet: feetAt(0, 1.5) });
    const r = run(rig, { x: 0, y: 0, z: 1.5 }, { x: 0, y: 0, z: 2.6 }, 30);
    for (const f of r) {
      expect(f.pivot.z).toBeLessThan(3 - 0.03);
      expect(w.sphereTouchesWorld(f.s.position, 0.02)).toBe(false);
    }
  });

  it('auto follow swings the camera behind a rat running off to the side, and Off leaves it', () => {
    const rig = new CameraRig(hall(), 0);
    rig.settle({ feet: feetAt(-6, -6) });
    // Running along +x (heading PI/2) with the camera at yaw 0: a 90 degree offset.
    const r = run(rig, { x: -6, y: 0, z: -6 }, { x: 2.6, y: 0, z: 0 }, 75);
    expect(Math.abs(r[r.length - 1]!.camYaw - Math.PI / 2)).toBeLessThan((9 * Math.PI) / 180);
    const off = new CameraRig(hall(), 0);
    off.settle({ feet: feetAt(-6, -6) });
    const r2 = run(off, { x: -6, y: 0, z: -6 }, { x: 2.6, y: 0, z: 0 }, 75, { follow: 'off' });
    expect(Math.abs(r2[r2.length - 1]!.camYaw)).toBeLessThan(1e-6);
  });

  it('render frames interpolate between the last two steps', () => {
    const rig = new CameraRig(hall(), 0);
    rig.settle({ feet: feetAt(0, -5) });
    run(rig, { x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: 2 }, 10);
    const a = rig.last.position.clone();
    run(rig, { x: 0, y: 0, z: -5 + (2 * 10) / 60 }, { x: 0, y: 0, z: 2 }, 1);
    const b = rig.last.position.clone();
    const cam = new THREE.PerspectiveCamera();
    rig.applyTo(cam, 0.5);
    expect(cam.position.distanceTo(a.clone().lerp(b, 0.5))).toBeLessThan(1e-9);
    rig.applyTo(cam);
    expect(cam.position.distanceTo(b)).toBeLessThan(1e-9);
  });
});

describe('deadzone over boxes (P2-059)', () => {
  /** A 20 m floor and a 0.3 m box from z = 0 to z = 1. */
  const boxHall = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10]), boxFromBounds([-1, 0, 0], [1, 0.3, 1])]);
    w.step();
    return w;
  };

  it('a sprint jump onto a 0.3 m box: the pivot never goes into the box and never pops (4 cm a step at most)', () => {
    const w = boxHall();
    const rig = new CameraRig(w, 0);
    const DT = 1 / 60;
    const feet = { x: 0, y: 0, z: -0.9 };
    rig.settle({ feet: { ...feet } });
    let vy = 0;
    let air = false;
    let prevY = rig.pivotPoint.y;
    let worstStep = 0;
    for (let i = 0; i < 90; i++) {
      if (i === 10) {
        vy = 3.36;
        air = true;
      }
      const vz = 2.6;
      feet.z += vz * DT;
      if (air) {
        vy -= (vy > 0 ? 10.8 : 40) * DT;
        feet.y += vy * DT;
        const floor = feet.z > 0 && feet.z < 1 ? 0.3 : 0;
        if (feet.y <= floor) {
          feet.y = floor;
          vy = 0;
          air = false;
        }
      } else if (!(feet.z > 0 && feet.z < 1)) feet.y = 0;
      if (feet.z > 0.9) break;
      rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy, vz, supported: !air, free: true } });
      const p = rig.pivotPoint;
      expect(w.sphereTouchesWorld(p, 0.02), `pivot inside at step ${i}: ${p.toArray().map((v) => v.toFixed(3))}`).toBe(false);
      expect(w.sphereTouchesWorld(rig.last.position, 0.02)).toBe(false);
      worstStep = Math.max(worstStep, Math.abs(p.y - prevY));
      prevY = p.y;
    }
    expect(worstStep).toBeLessThan(0.04);
  });
});

describe('ledge drops and jump headroom (P2-092)', () => {
  const DT = 1 / 60;
  /** A floor and a 1 m pillar from z -0.2 to 0.2 (x -0.2 to 0.2), the rat walking off its +z edge. */
  const tower = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10]), boxFromBounds([-0.2, 0, -0.2], [0.2, 1, 0.2])]);
    w.step();
    return w;
  };
  const viewPitch = (q: THREE.Quaternion): number => Math.asin(new THREE.Vector3(0, 0, -1).applyQuaternion(q).y);

  for (const speed of [1.1, 2.6]) {
    it(`walking off a 1 m pillar at ${speed} m/s the camera holds behind and above: never top down, never inside, the rat seen`, () => {
      const w = tower();
      const rig = new CameraRig(w, 0);
      const feet = { x: 0, y: 1, z: 0 };
      rig.settle({ feet: { ...feet }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, facing: 0 });
      let vy = 0;
      let air = false;
      let hidden = 0;
      let worstElev = 0;
      let worstPitch = 0;
      for (let i = 0; i < 90; i++) {
        feet.z += speed * DT;
        const over = Math.abs(feet.z) < 0.2 + 0.03 && feet.y >= 1 - 1e-6;
        if (!over && feet.y > 0) {
          air = true;
          vy = Math.max(-9, vy - 40 * DT);
          feet.y = Math.max(0, feet.y + vy * DT);
          if (feet.y === 0) {
            vy = 0;
            air = false;
          }
        }
        const s = rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy, vz: speed, supported: !air, free: true }, facing: 0 });
        const p = rig.pivotPoint;
        const d = s.position.clone().sub(p);
        worstElev = Math.max(worstElev, Math.atan2(d.y, Math.hypot(d.x, d.z)));
        worstPitch = Math.min(worstPitch, viewPitch(s.quaternion));
        expect(w.sphereTouchesWorld(s.position, 0.02), `camera inside at step ${i}`).toBe(false);
        const body = new THREE.Vector3(feet.x, feet.y + 0.05, feet.z);
        const to = body.clone().sub(s.position);
        if (w.castSphere(s.position, to.clone().normalize(), to.length() - 0.03, 0.005) !== null) hidden++;
      }
      expect(worstElev).toBeLessThan(CAMERA.drop.maxElev + 0.02);
      // Old rig: about -1.5 rad (straight down) for 0.3 s.
      expect(worstPitch).toBeGreaterThan(-1.15);
      // The body is never behind the edge for more than a step as the camera crosses it (old rig: 3 to 4 steps).
      expect(hidden).toBeLessThanOrEqual(1);
    });
  }

  it('a full jump on flat ground backs the camera off at the top (tail headroom) without moving its height or view pitch', () => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10])]);
    w.step();
    const rig = new CameraRig(w, 0);
    const feet = { x: 0, y: 0, z: -5 };
    rig.settle({ feet: { ...feet }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, facing: 0 });
    const z0 = rig.last.position.z;
    let vy = 0;
    let back = 0;
    const ys: number[] = [];
    const pitches: number[] = [];
    for (let i = 0; i < 80; i++) {
      if (i === 5) vy = 3.36;
      if (i >= 5) vy -= (vy > 0 ? 10.8 : 40) * DT;
      feet.y = Math.max(0, feet.y + vy * DT);
      if (feet.y === 0 && i > 6) vy = 0;
      const s = rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy, vz: 0, supported: feet.y === 0, free: true }, facing: 0 });
      back = Math.max(back, z0 - s.position.z);
      ys.push(s.position.y);
      pitches.push(viewPitch(s.quaternion));
    }
    expect(back).toBeGreaterThan(0.05);
    expect(back).toBeLessThanOrEqual(CAMERA.apexBack.max + 1e-9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.005);
    expect(((Math.max(...pitches) - Math.min(...pitches)) * 180) / Math.PI).toBeLessThan(0.1);
  });

  // P2-136: from a steep camera (the M01 opening pitch) a full jump's curled tail tip rose past the top edge.
  const tipNdc = (s: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number }, p: THREE.Vector3): number => {
    const v = p.clone().sub(s.position).applyQuaternion(s.quaternion.clone().invert());
    return v.y / -v.z / Math.tan((s.fov * Math.PI) / 360);
  };
  const jumpWithTail = (pitch: number, tail: { x: number; y: number; z: number }) => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10])]);
    w.step();
    const rig = new CameraRig(w, 0);
    rig.snap(0, pitch);
    const feet = { x: 0, y: 0, z: -5 };
    rig.settle({ feet: { ...feet }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, facing: 0, tail });
    let vy = 0;
    let maxTip = -Infinity;
    const pitches: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 80; i++) {
      if (i === 5) vy = 3.36;
      if (i >= 5) vy -= (vy > 0 ? 10.8 : 40) * DT;
      feet.y = Math.max(0, feet.y + vy * DT);
      if (feet.y === 0 && i > 6) vy = 0;
      const air = feet.y > 0;
      const s = rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy, vz: 0, supported: !air, free: true }, facing: 0, tail });
      if (air) maxTip = Math.max(maxTip, tipNdc(s, new THREE.Vector3(feet.x + tail.x, feet.y + tail.y, feet.z + tail.z)));
      pitches.push(viewPitch(s.quaternion));
      ys.push(s.position.y);
    }
    return { maxTip, horizonDeg: ((Math.max(...pitches) - Math.min(...pitches)) * 180) / Math.PI, height: Math.max(...ys) - Math.min(...ys) };
  };

  it('keeps a curled tail tip in frame at a full jump from a steep camera, without moving the camera height', () => {
    const r = jumpWithTail(0.44, { x: 0, y: 0.24, z: -0.12 });
    expect(r.maxTip).toBeLessThanOrEqual(CAMERA.guard.tailEdge + 1e-3);
    expect(r.height).toBeLessThan(0.005);
  });

  it('a tail that is already in frame adds no tilt (no horizon bob at the default pitch)', () => {
    const r = jumpWithTail(CAMERA.pitch.default, { x: 0, y: 0.06, z: -0.2 });
    expect(r.maxTip).toBeLessThan(CAMERA.guard.tailEdge);
    expect(r.horizonDeg).toBeLessThan(0.1);
  });
});

describe('opening arm (P2-114)', () => {
  const still = { vx: 0, vy: 0, vz: 0, supported: true, free: true };
  it('holds the anchor arm while the rat stands still, and lets go on the first move or look', () => {
    const w = makeWorld();
    const rig = new CameraRig(w, 0);
    rig.snap(0, 0.45);
    rig.setOpening(0.9);
    const held = rig.settle({ feet: feetAt(-1.0, 0), motion: still }, 60);
    expect(held.length).toBeCloseTo(0.9, 2);
    expect(rig.opening).toBe(0.9);
    rig.update(1 / 60, { feet: feetAt(-1.0, 0), motion: { ...still, vz: 0.4 } });
    expect(rig.opening).toBe(0);
    const after = rig.settle({ feet: feetAt(-1.0, 0), motion: still }, 120);
    expect(after.length).toBeCloseTo(CAMERA.distance.walk, 2);

    rig.snap(0, 0.45);
    rig.setOpening(0.9);
    rig.applyLook({ x: 0.01, y: 0 }, defaultSettings().camera);
    expect(rig.opening).toBe(0);
  });

  it('a snap (teleport, respawn) drops it', () => {
    const rig = new CameraRig(makeWorld(), 0);
    rig.setOpening(0.9);
    rig.snap(0, 0.3);
    expect(rig.opening).toBe(0);
  });
});

describe('tube hold (P2-076 attempt 2, CAMERA.tube)', () => {
  /** A straight pipe along +z: floor at 0, crown at 0.262, walls 0.1 m off the axis (x 0), solid all round. */
  function pipeWorld(): PhysicsWorld {
    const w = new PhysicsWorld();
    w.addStatics([
      boxFromBounds([-1, -0.3, -2], [1, 0, 3]),
      boxFromBounds([-1, 0.262, -2], [1, 1, 3]),
      boxFromBounds([-1, 0, -2], [-0.1, 0.262, 3]),
      boxFromBounds([0.1, 0, -2], [1, 0.262, 3]),
    ]);
    w.step();
    return w;
  }

  for (const look of [0.15, -0.15, 0.5, -0.5]) {
    it(`a look of ${look} rad keeps the arm behind the rat at its height, never lifted over it`, () => {
      const w = pipeWorld();
      const rig = new CameraRig(w, 0);
      const input = { feet: feetAt(0, 0.5), squeeze: 0, facing: 0, tube: true, guide: 0 };
      rig.settle(input, 60);
      const cam = { ...defaultSettings().camera, invertX: false, invertY: false, sensitivity: 1 };
      for (let i = 0; i < 60; i++) {
        // About `look` rad over half a second, then still.
        if (i < 30) rig.applyLook({ x: look / 30, y: 0 }, cam);
        const s = rig.update(1 / 60, input);
        expect(s.length, `arm at step ${i}`).toBeGreaterThan(0.25);
        expect(s.position.y, `camera height at step ${i}`).toBeLessThan(0.15);
        expect(w.sphereTouchesWorld(s.position, 0.01)).toBe(false);
      }
      // Held to where the arm fits along the pipe: well short of the full look.
      expect(Math.abs(rig.camYaw)).toBeLessThan(Math.abs(look) + 1e-6);
    });
  }

  // P2-076 attempt 3: the rail. The region gives the pipe's heading and the centre line point behind the rat.
  const railInput = (z: number) => ({ feet: feetAt(0, z), squeeze: 0, facing: 0, tube: { heading: 0, rail: [0, z - CAMERA.tube.length * Math.cos(CAMERA.tunnel.pitch)] as [number, number] } });
  for (const look of [0.25, -0.25, 0.5, -0.5]) {
    it(`on the rail a held look of ${look} only turns the view a little: the arm stays on the pipe's axis at full length, and it springs back`, () => {
      const w = pipeWorld();
      const rig = new CameraRig(w, 0);
      rig.settle(railInput(0.5), 90);
      const cam = { ...defaultSettings().camera, invertX: false, invertY: false, sensitivity: 1 };
      let z = 0.5;
      for (let i = 0; i < 60; i++) {
        rig.applyLook({ x: look / 20, y: 0 }, cam);
        z += 0.6 / 60;
        const s = rig.update(1 / 60, railInput(z));
        if (i > 10) expect(s.length, `arm at step ${i}`).toBeGreaterThan(0.55);
        expect(Math.abs(s.position.x), `camera off the axis at step ${i}`).toBeLessThan(0.04);
        expect(Math.abs(rig.tubeView)).toBeLessThanOrEqual(CAMERA.tube.look + 1e-9);
        // Forward stays along the pipe whatever the look did.
        expect(rig.moveYaw(0, 1)).toBeCloseTo(0, 6);
      }
      expect(Math.abs(rig.tubeView)).toBeGreaterThan(0.2);
      for (let i = 0; i < 72; i++) rig.update(1 / 60, railInput(z));
      expect(Math.abs(rig.tubeView)).toBeLessThan(0.02);
    });
  }

  it('on the rail a pivot near the side wall never swings the yaw off the rail (no refit): the camera stays on the axis', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, 0);
    // Feet 9 cm off the axis (1 cm from the wall) (the player holds the pivot within CAMERA.tube.pivotSide; this is past it on purpose).
    const input = (z: number) => ({ feet: feetAt(0.09, z), squeeze: 0, facing: Math.PI / 2, tube: { heading: 0, rail: [0, z - CAMERA.tube.length * Math.cos(CAMERA.tunnel.pitch)] as [number, number] } });
    rig.settle(input(0.8), 90);
    for (let i = 0; i < 30; i++) {
      const s = rig.update(1 / 60, input(0.8));
      expect(Math.abs(s.position.x), `camera off the axis at step ${i}`).toBeLessThan(0.04);
      expect(s.length, `arm at step ${i}`).toBeGreaterThan(0.5);
      // The rail's own yaw: from the rail point at the feet.
      expect(Math.abs(rig.yaw - Math.atan2(0.09, CAMERA.tube.length * Math.cos(CAMERA.tunnel.pitch))), `yaw at step ${i}`).toBeLessThan(0.02);
    }
  });

  it('on the rail the held move direction follows the pipe and keeps its side (forward or back along it)', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, 0);
    rig.settle(railInput(0.5), 60);
    // Stick back: the reference is the pipe heading the camera looks along, the rat walks back toward the lens.
    expect(rig.moveYaw(0, -1)).toBeCloseTo(0, 6);
    // A camera yaw 0.3 rad off the pipe still gives the pipe's heading.
    rig.aim(0.3);
    expect(rig.moveYaw(0, 1)).toBeCloseTo(0, 6);
    expect(rig.moveBase).toBeCloseTo(0, 6);
  });

  it('without the tube flag the same look lifts the arm (the old behaviour this replaces)', () => {
    const w = pipeWorld();
    const rig = new CameraRig(w, 0);
    const input = { feet: feetAt(0, 0.5), squeeze: 0, facing: 0 };
    rig.settle(input, 60);
    const cam = { ...defaultSettings().camera, invertX: false, invertY: false, sensitivity: 1 };
    let short = false;
    for (let i = 0; i < 60; i++) {
      if (i < 30) rig.applyLook({ x: 0.5 / 30, y: 0 }, cam);
      const s = rig.update(1 / 60, input);
      if (s.length < 0.3) short = true;
    }
    expect(short).toBe(true);
  });
});

describe('ledge overlook on a shelf against a wall (P2-163)', () => {
  /** The M02 spice shelf in miniature: floor, north wall at z -2, counter (top 0.9) and two 14 cm boards (tops 1.2, 1.55). */
  const kitchen = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([
      boxFromBounds([-3, -0.3, -3], [3, 0, 3]),
      boxFromBounds([-3, 0, -2.2], [3, 3, -2]),
      boxFromBounds([-2.5, 0, -2], [-0.3, 0.9, -1.4]),
      boxFromBounds([-1.35, 1.175, -2], [-0.35, 1.2, -1.86]),
      boxFromBounds([-1.35, 1.525, -2], [-0.35, 1.55, -1.86]),
    ]);
    w.step();
    return w;
  };
  const DT = 1 / 60;
  const still = { vx: 0, vy: 0, vz: 0, supported: true, free: true };
  const view = (s: ReturnType<CameraRig['update']>): number => Math.asin(new THREE.Vector3(0, 0, -1).applyQuaternion(s.quaternion).y);

  it('facing the room: never steeper than the cap, swings to the side along the wall, the view turned toward the room', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    let steepest = 0;
    let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    for (let i = 0; i < 180; i++) {
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
      steepest = Math.min(steepest, view(s));
      expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
    }
    expect(steepest).toBeGreaterThanOrEqual(CAMERA.overlook.maxView - 1e-3);
    expect(rig.overlookInfo.on).toBe(true);
    expect(Math.abs(rig.camYaw)).toBeGreaterThan(1.45);
    expect(s.length).toBeGreaterThanOrEqual(CAMERA.minArm);
    // The view turns from along the wall toward the rat's facing (the room), and move input follows the view.
    expect(Math.abs(rig.overlookInfo.side)).toBeGreaterThan(0.3);
    expect(Math.abs(rig.moveYaw(0, 1))).toBeLessThan(Math.abs(rig.camYaw) - 0.3);
  });

  // P7-231 (replaces P2-163's "look input cannot turn the camera round behind the rat into the wall"): look input always
  // wins. The old yaw stop comes back only with the negative control (`wallCamDebug.old`).
  const lookIntoWall = (old: boolean): { closest: number; inside: boolean } => {
    wallCamDebug.old = old;
    try {
      const w = kitchen();
      const rig = new CameraRig(w, 0);
      rig.snap(Math.PI / 2, CAMERA.pitch.default);
      const feet = { x: -1.05, y: 1.2, z: -1.93 };
      for (let i = 0; i < 60; i++) rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
      const cam = { ...defaultSettings().camera, invertX: false, sensitivity: 1 };
      let closest = Math.abs(rig.camYaw);
      let inside = false;
      for (let i = 0; i < 90; i++) {
        // Look x right lowers the yaw: push the camera from the side (yaw near PI/2) round behind the rat (yaw 0, the wall).
        rig.applyLook({ x: Math.sign(rig.yaw) * Math.min(0.03, Math.abs(rig.yaw)), y: 0 }, cam);
        const s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
        closest = Math.min(closest, Math.abs(rig.camYaw));
        if (w.sphereTouchesWorld(s.position, 0.02)) inside = true;
      }
      return { closest, inside };
    } finally {
      wallCamDebug.old = false;
    }
  };

  it('P7-231: look input turns the camera round behind the rat into the wall (no yaw stop), never inside', () => {
    const r = lookIntoWall(false);
    expect(r.closest).toBeLessThan(0.2);
    expect(r.inside).toBe(false);
  });

  it('P7-231 negative control: with the old wall rules the yaw stops at the side', () => {
    expect(lookIntoWall(true).closest).toBeGreaterThan(1.45);
  });

  // P7-179: a mission's held camera hint (M27's sill: look back toward the way out) on a ledge with a wall behind: the guided
  // yaw holds like look input (no overlook yaw stop, no side swing), even with the stick pushed; a plain guide is stopped.
  const guideIntoWall = (hold: boolean): { end: number; inside: boolean } => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(Math.PI / 2, CAMERA.pitch.default);
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    let inside = false;
    let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    for (let i = 0; i < 240; i++) {
      rig.moveYaw(0, i > 120 ? 0.5 : 0);
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0, guide: 0.3, ...(hold ? { guideHold: true } : {}) });
      if (w.sphereTouchesWorld(s.position, 0.02)) inside = true;
    }
    return { end: rig.camYaw, inside };
  };

  it('P7-179: a held guide turns the camera round toward the wall and holds it there, never inside', () => {
    const r = guideIntoWall(true);
    expect(Math.abs(r.end - 0.3)).toBeLessThan(0.05);
    expect(r.inside).toBe(false);
  });

  it('P7-179 negative control: a plain guide there is stopped at the side by the overlook', () => {
    expect(Math.abs(guideIntoWall(false).end)).toBeGreaterThan(1.0);
  });

  it('P7-231: after look input a still rat with its back to a wall keeps the camera where the player put it; the stick hands it back', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: 1.5, y: 0, z: -1.93 };
    const go = (n: number, stick: [number, number] = [0, 0]): void => {
      for (let i = 0; i < n; i++) {
        rig.moveYaw(stick[0], stick[1]);
        rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
      }
    };
    go(120);
    expect(Math.abs(rig.camYaw)).toBeGreaterThan(1.45);
    // The player turns the camera to 0.6 rad round from straight behind and lets go.
    const cam = { ...defaultSettings().camera, invertX: false, sensitivity: 1 };
    for (let i = 0; i < 120 && Math.abs(rig.yaw - 0.6 * Math.sign(rig.yaw)) > 0.02; i++) {
      rig.applyLook({ x: Math.sign(rig.yaw - 0.6 * Math.sign(rig.yaw)) * Math.min(0.03, Math.abs(rig.yaw - 0.6 * Math.sign(rig.yaw))), y: 0 }, cam);
      go(1);
    }
    const left = rig.yaw;
    expect(Math.abs(left)).toBeCloseTo(0.6, 1);
    expect(rig.wallPullInfo.lookOwn).toBe(true);
    go(240);
    expect(Math.abs(rig.yaw - left)).toBeLessThan(1e-6);
    // A push of the stick hands the yaw back to the follow rules: still again, the side swing runs.
    go(1, [0, 1]);
    expect(rig.wallPullInfo.lookOwn).toBe(false);
    go(150);
    expect(Math.abs(rig.camYaw)).toBeGreaterThan(1.45);
  });

  it('P7-231: a camera turned into a wall 35 cm behind the rat pulls in and lifts less than the old rule, never inside', () => {
    const run = (old: boolean): { lift: number; length: number; inside: boolean } => {
      wallCamDebug.old = old;
      try {
        const w = kitchen();
        const rig = new CameraRig(w, 0);
        rig.snap(0, CAMERA.pitch.default);
        const feet = { x: 1.5, y: 0, z: -1.65 };
        let s = rig.update(DT, { feet, motion: still, follow: 'off', facing: 0 });
        let inside = false;
        for (let i = 0; i < 90; i++) {
          s = rig.update(DT, { feet, motion: still, follow: 'off', facing: 0 });
          if (w.sphereTouchesWorld(s.position, 0.02)) inside = true;
        }
        return { lift: s.lift, length: s.length, inside };
      } finally {
        wallCamDebug.old = false;
      }
    };
    const now = run(false);
    const was = run(true);
    expect(now.inside).toBe(false);
    expect(now.length).toBeGreaterThanOrEqual(CAMERA.minArm - 1e-3);
    expect(now.length).toBeLessThan(was.length);
    expect(now.lift).toBeLessThan(was.lift - 0.1);
  });

  it('P7-271: a camera turned into a corner over the rat tips the view out, the rat low but whole in frame; off with the negative control', () => {
    // A corner: the north wall's face at z -2, a west wall's face at x 0; the rat 12 cm from both, facing out of the corner.
    const corner = (): PhysicsWorld => {
      const w = new PhysicsWorld();
      w.addStatics([boxFromBounds([-3, -0.3, -3], [3, 0, 3]), boxFromBounds([-3, 0, -2.2], [3, 3, -2]), boxFromBounds([-0.2, 0, -2.2], [0, 3, 3])]);
      w.step();
      return w;
    };
    const feet = { x: 0.12, y: 0, z: -1.88 };
    const facing = Math.PI / 4;
    const run = (off: boolean): { view: number; low: number; high: number; inside: boolean; fov: number; tip: number } => {
      tipOutDebug.off = off;
      try {
        const w = corner();
        const rig = new CameraRig(w, facing);
        // The arm straight back into the wall on the west (yaw PI/2 + a little): look input makes the yaw the player's.
        rig.snap(Math.PI / 2 - 0.1, CAMERA.pitch.default);
        const cam = { ...defaultSettings().camera, invertX: false, sensitivity: 1 };
        let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing });
        let inside = false;
        for (let i = 0; i < 90; i++) {
          if (i === 0) rig.applyLook({ x: 1e-4, y: 0 }, cam);
          s = rig.update(DT, { feet, motion: still, follow: 'strong', facing });
          if (w.sphereTouchesWorld(s.position, 0.02)) inside = true;
        }
        // The rat's drawn body (no tail) through a lens like the game's.
        const lens = new THREE.PerspectiveCamera(s.fov, 16 / 9, 0.01, 50);
        lens.position.copy(s.position);
        lens.quaternion.copy(s.quaternion);
        lens.updateMatrixWorld();
        let low = Infinity;
        let high = -Infinity;
        const [hw, h, back, front] = CAMERA.tipOut.box;
        for (const lx of [-hw * 0.6, hw * 0.6]) for (const ly of [0.02, h * 0.7]) for (const lz of [back * 0.8, front]) {
          const p = new THREE.Vector3(feet.x + lx * Math.cos(facing) + lz * Math.sin(facing), feet.y + ly, feet.z - lx * Math.sin(facing) + lz * Math.cos(facing)).project(lens);
          low = Math.min(low, p.y);
          high = Math.max(high, p.y);
        }
        return { view: view(s), low, high, inside, fov: s.fov, tip: rig.wallPullInfo.tip };
      } finally {
        tipOutDebug.off = false;
      }
    };
    const on = run(false);
    const off = run(true);
    expect(on.tip).toBeGreaterThan(0.9);
    expect(off.tip).toBe(0);
    expect(on.view).toBeGreaterThan(off.view + 0.1);
    expect(on.view).toBeGreaterThan(-0.95);
    expect(on.fov).toBeGreaterThan(off.fov + 5);
    expect(on.low).toBeGreaterThan(-1);
    expect(on.high).toBeLessThan(0);
    expect(on.inside).toBe(false);
  });

  it('facing the wall, and on the floor with the back to the wall (no drop): no overlook', () => {
    const w = kitchen();
    const rig = new CameraRig(w, Math.PI);
    rig.snap(Math.PI, CAMERA.pitch.default);
    for (let i = 0; i < 30; i++) rig.update(DT, { feet: { x: -1.05, y: 1.2, z: -1.93 }, motion: still, follow: 'strong', facing: Math.PI });
    expect(rig.overlookInfo.on).toBe(false);
    rig.snap(0, CAMERA.pitch.default);
    for (let i = 0; i < 30; i++) rig.update(DT, { feet: { x: 1.5, y: 0, z: -1.93 }, motion: still, follow: 'strong', facing: 0 });
    expect(rig.overlookInfo.on).toBe(false);
    expect(rig.overlookInfo.side).toBe(0);
  });

  it('P2-168: back to a wall on plain floor, still: never steeper than the cap, swings to the side, no view turn', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: 1.5, y: 0, z: -1.93 };
    let steepest = 0;
    let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    for (let i = 0; i < 120; i++) {
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
      steepest = Math.min(steepest, view(s));
    }
    expect(steepest).toBeGreaterThanOrEqual(CAMERA.overlook.maxView - 1e-3);
    expect(rig.overlookInfo.back).toBe(true);
    expect(rig.overlookInfo.on).toBe(false);
    expect(rig.overlookInfo.side).toBe(0);
    expect(Math.abs(rig.camYaw)).toBeGreaterThan(1.45);
    expect(s.length).toBeGreaterThanOrEqual(CAMERA.minArm);
    expect(view(s)).toBeGreaterThan(-0.6);
  });

  it('P2-168: in the overlook, looking up takes the tilt off first, then lowers the orbit', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    for (let i = 0; i < 120; i++) s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    expect(rig.overlookInfo.on).toBe(true);
    const v0 = view(s);
    const cam = { ...defaultSettings().camera, invertX: false, invertY: false, sensitivity: 1 };
    // 0.2 rad of look up: all of it goes into the tilt (the orbit pitch stays).
    for (let i = 0; i < 10; i++) {
      rig.applyLook({ x: 0, y: -0.02 }, cam);
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    }
    expect(rig.pitch).toBeCloseTo(CAMERA.pitch.default, 6);
    expect(rig.overlookInfo.tilt).toBeCloseTo(1 - 0.2 / CAMERA.overlook.tilt, 6);
    // 0.3 rad more: the tilt is gone and the rest lowers the orbit.
    for (let i = 0; i < 15; i++) {
      rig.applyLook({ x: 0, y: -0.02 }, cam);
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    }
    for (let i = 0; i < 40; i++) s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    expect(rig.overlookInfo.tilt).toBe(0);
    expect(rig.pitch).toBeCloseTo(CAMERA.pitch.default - 0.2, 6);
    expect(view(s) - v0).toBeGreaterThan(0.35);
    // Looking down puts the tilt back first.
    rig.applyLook({ x: 0, y: 0.1 }, cam);
    expect(rig.overlookInfo.tilt).toBeCloseTo(0.1 / CAMERA.overlook.tilt, 6);
    expect(rig.pitch).toBeCloseTo(CAMERA.pitch.default - 0.2, 6);
  });

  it('P2-168: a rat turning in the overlook moves the yaw stop at a capped rate (no whip)', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    for (let i = 0; i < 120; i++) rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    expect(rig.overlookInfo.on).toBe(true);
    // The rat turns 1.2 rad toward the camera's side in 0.25 s (a stick held forward along the view).
    const sgn = Math.sign(rig.yaw);
    let last = rig.yaw;
    let fastest = 0;
    for (let i = 1; i <= 30; i++) {
      const facing = sgn * 1.2 * Math.min(1, i / 15);
      rig.update(DT, { feet, motion: still, follow: 'strong', facing });
      fastest = Math.max(fastest, Math.abs(rig.yaw - last) / DT);
      last = rig.yaw;
    }
    expect(fastest).toBeLessThanOrEqual(CAMERA.overlook.yawRate + 1e-6);
  });

  it('P2-168: a narrow portrait screen keeps some view turn', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    rig.applyTo(new THREE.PerspectiveCamera(62, 390 / 800, 0.02, 100));
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    for (let i = 0; i < 120; i++) rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    expect(rig.overlookInfo.on).toBe(true);
    expect(Math.abs(rig.overlookInfo.side)).toBeGreaterThan(0.1);
  });

  it('P2-180: back to a wall with the move stick held (a turn in place, speed under minSpeed): no side swing', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: 1.5, y: 0, z: -1.93 };
    for (let i = 0; i < 120; i++) {
      rig.moveYaw(1, 0);
      rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    }
    expect(rig.overlookInfo.back).toBe(true);
    expect(Math.abs(rig.camYaw)).toBeLessThan(0.05);
  });

  it('P2-180: move input drops a back to a wall swing that has begun; the view cap stays', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: 1.5, y: 0, z: -1.93 };
    // Still for a few steps: the swing starts.
    for (let i = 0; i < 6; i++) {
      rig.moveYaw(0, 0);
      rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    }
    const started = rig.camYaw;
    expect(Math.abs(started)).toBeGreaterThan(0.05);
    // The stick is pushed: the camera yaw stops where it is (no swing running on under the move), the view stays capped.
    let s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    let steepest = 0;
    const yaws: number[] = [];
    for (let i = 0; i < 60; i++) {
      rig.moveYaw(0, 1);
      s = rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
      yaws.push(rig.yaw);
      steepest = Math.min(steepest, view(s));
    }
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeLessThan(1e-9);
    expect(Math.abs(rig.yaw)).toBeLessThan(Math.PI / 2);
    expect(steepest).toBeGreaterThanOrEqual(CAMERA.overlook.maxView - 1e-3);
  });

  it('P2-180: in the ledge overlook a held stick does not drop the side swing (P2-163 unchanged)', () => {
    const w = kitchen();
    const rig = new CameraRig(w, 0);
    rig.snap(0, CAMERA.pitch.default);
    const feet = { x: -1.05, y: 1.2, z: -1.93 };
    for (let i = 0; i < 6; i++) rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    for (let i = 0; i < 120; i++) {
      rig.moveYaw(1, 0);
      rig.update(DT, { feet, motion: still, follow: 'strong', facing: 0 });
    }
    expect(rig.overlookInfo.on).toBe(true);
    expect(Math.abs(rig.camYaw)).toBeGreaterThan(1.45);
  });
});

describe('line over a drop (P3-034)', () => {
  /** An open world over a floor `floor` m under the feet (a sphere swept down hits it), nothing else. */
  const overFloor = (floor: number) => ({
    castSphere: (_o: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number): number | null => (dir.y < -0.99 && floor <= maxDist ? floor : null),
  });
  const settle = (rig: CameraRig, line: boolean): number => {
    let y = 0;
    for (let i = 0; i < 240; i++) y = rig.update(1 / 60, { feet: { x: 0, y: 5, z: 0 }, line }).position.y;
    return y - 5;
  };
  it('lifts the view on a line with a drop under it, not over a near floor or off the line', () => {
    const plain = settle(new CameraRig(overFloor(4.9), 0), false);
    const drop = settle(new CameraRig(overFloor(4.9), 0), true);
    const near = settle(new CameraRig(overFloor(0.6), 0), true);
    expect(drop).toBeGreaterThan(plain + 0.1);
    expect(Math.abs(near - plain)).toBeLessThan(1e-3);
  });
  it('gives way to look input', () => {
    const rig = new CameraRig(overFloor(4.9), 0);
    const lifted = settle(rig, true);
    let y = 0;
    for (let i = 0; i < 30; i++) {
      rig.applyLook({ x: 0, y: -0.002 }, defaultSettings().camera);
      y = rig.update(1 / 60, { feet: { x: 0, y: 5, z: 0 }, line: true }).position.y;
    }
    expect(y - 5).toBeLessThan(lifted);
    expect(CAMERA.line.pitch).toBeGreaterThan(CAMERA.pitch.default);
  });
});

// P7-364: a hard pumped swing (M18's roof hook): the arm past the arc's reach, the yaw on a steered plane, the rat in frame.
describe('swing framing (P7-364)', () => {
  const open = { castSphere: (): number | null => null };
  const feet = { x: 0, y: 5, z: 0 };
  const swing = (o: { yaw?: number; steers?: boolean; reach?: number; pts?: Array<{ x: number; y: number; z: number }> }) => ({
    yaw: o.yaw ?? 0,
    steers: o.steers ?? false,
    reach: o.reach ?? 0,
    pts: o.pts ?? [{ x: 0, y: 5.1, z: 0 }],
  });
  it('grows the arm past the reach back of a big arc', () => {
    const rig = new CameraRig(open, 0);
    let st = rig.update(1 / 60, { feet, line: true, swing: swing({ reach: 0.6 }) });
    for (let i = 0; i < 300; i++) st = rig.update(1 / 60, { feet, line: true, swing: swing({ reach: 0.6 }) });
    const back = Math.hypot(st.position.x - feet.x, st.position.z - feet.z);
    expect(back).toBeGreaterThan(0.6 + CAMERA.swingCam.margin - 0.05);
    const plain = new CameraRig(open, 0);
    let sp = plain.update(1 / 60, { feet, line: true });
    for (let i = 0; i < 300; i++) sp = plain.update(1 / 60, { feet, line: true });
    expect(Math.hypot(sp.position.x, sp.position.z)).toBeLessThan(back - 0.3);
  });
  it('turns the yaw onto a steered plane, never across it, and not on a cord that does not steer', () => {
    const steer = new CameraRig(open, 0);
    for (let i = 0; i < 120; i++) steer.update(1 / 60, { feet, line: true, swing: swing({ yaw: 0.6, steers: true }) });
    expect(Math.abs(steer.yaw - 0.6)).toBeLessThan(0.01);
    // A plane heading behind the view: the nearer axis (heading + pi) is the goal.
    const back = new CameraRig(open, 0);
    for (let i = 0; i < 120; i++) back.update(1 / 60, { feet, line: true, swing: swing({ yaw: Math.PI - 0.4, steers: true }) });
    expect(Math.abs(back.yaw - -0.4)).toBeLessThan(0.01);
    const cord = new CameraRig(open, 0);
    for (let i = 0; i < 120; i++) cord.update(1 / 60, { feet, line: true, swing: swing({ yaw: 0.6 }) });
    expect(Math.abs(cord.yaw)).toBeLessThan(1e-6);
  });
  it('keeps the hanging rat inside the band when it swings off the framed point', () => {
    const rig = new CameraRig(open, 0);
    for (let i = 0; i < 120; i++) rig.update(1 / 60, { feet, line: true, swing: swing({}) });
    // The rat far up and to the right of the framed point (a steered back peak), its tail below.
    const pts = [
      { x: -0.5, y: 5.75, z: -0.2 },
      { x: -0.5, y: 5.45, z: -0.2 },
    ];
    const st = rig.update(1 / 60, { feet, line: true, swing: swing({ pts }) });
    const cam = new THREE.PerspectiveCamera(st.fov, 16 / 9, 0.02, 100);
    cam.position.copy(st.position);
    cam.quaternion.copy(st.quaternion);
    cam.updateMatrixWorld();
    for (const p of pts) {
      const v = new THREE.Vector3(p.x, p.y, p.z).project(cam);
      expect(v.z).toBeLessThan(1);
      expect(Math.abs(v.x)).toBeLessThan(0.95);
      expect(Math.abs(v.y)).toBeLessThan(0.95);
    }
  });
});

// P5-083: a guide's frame (the keypad framing a man who comes for the rat): a longer arm and a lower orbit while it guides.
describe('guide frame', () => {
  const floorWorld = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10])]);
    w.step();
    return w;
  };
  const run = (frame: { arm: number; pitch: number } | null, steps: number, rig = new CameraRig(floorWorld(), 0)) => {
    let s = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4, guideFrame: frame });
    for (let i = 1; i < steps; i++) s = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4, guideFrame: frame });
    return { rig, s };
  };
  it('pulls the arm out to the asked length and lowers the camera, eased (no jump)', () => {
    const plain = run(null, 180).s;
    const rig = new CameraRig(floorWorld(), 0);
    let last = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4 });
    let maxStep = 0;
    for (let i = 0; i < 180; i++) {
      const s = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4, guideFrame: { arm: 0.95, pitch: 0.0 } });
      maxStep = Math.max(maxStep, Math.abs(s.length - last.length));
      last = s;
    }
    expect(plain.length).toBeLessThan(0.75);
    expect(last.length).toBeGreaterThan(0.93);
    expect(last.position.y).toBeLessThan(plain.position.y - 0.05);
    // Eased: the arm rate cap (CAMERA.armRate.out m/s) bounds every step.
    expect(maxStep).toBeLessThanOrEqual(CAMERA.armRate.out / 60 + 1e-6);
    expect(Math.abs(rig.camYaw - 0.4)).toBeLessThan(0.02);
  });
  it('lets go after the frame ends or the player looks (look input always wins)', () => {
    const { rig } = run({ arm: 0.95, pitch: 0.0 }, 180);
    const cam = { ...defaultSettings().camera, invertX: false, invertY: false, sensitivity: 1 };
    rig.applyLook({ x: 0.01, y: 0 }, cam);
    let s = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4, guideFrame: { arm: 0.95, pitch: 0.0 } });
    // Under `CAMERA.guide.afterLook` s since the look: no guide, the frame eases out.
    for (let i = 0; i < 60; i++) s = rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, guide: 0.4, guideFrame: { arm: 0.95, pitch: 0.0 } });
    expect(s.length).toBeLessThan(0.76);
    const after = run(null, 180, run({ arm: 0.95, pitch: 0.0 }, 180).rig).s;
    expect(after.length).toBeLessThan(0.75);
  });
});

describe('P7-294: the watcher nudge (CAMERA.attend)', () => {
  const floorWorld = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-10, -0.3, -10], [10, 0, 10])]);
    w.step();
    return w;
  };
  // A watcher's eyes 2 m off to the rat's right (+x), the camera looking along +z: 1.57 rad off the view's middle.
  const attend = { x: 2, y: 1.2, z: 0 };
  it('turns the view until he is at its edge (within the cone), not centred, at a capped rate', () => {
    const rig = new CameraRig(floorWorld(), 0);
    let maxStep = 0;
    let prev = rig.yaw;
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, attend });
      maxStep = Math.max(maxStep, Math.abs(rig.yaw - prev));
      prev = rig.yaw;
    }
    const toward = Math.atan2(2, 0);
    expect(Math.abs(toward - rig.yaw)).toBeCloseTo(CAMERA.attend.cone, 2);
    expect(maxStep).toBeLessThanOrEqual(CAMERA.attend.rate / 60 + 1e-6);
  });
  it('never turns while the player owns the yaw (P7-231: look input since the stick was last pushed)', () => {
    const rig = new CameraRig(floorWorld(), 0);
    rig.applyLook({ x: 0.0001, y: 0 }, defaultSettings().camera);
    const y0 = rig.yaw;
    for (let i = 0; i < 180; i++) rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, attend });
    expect(rig.yaw).toBeCloseTo(y0, 6);
    expect(rig.attendInfo.on).toBe(false);
  });
  it('leaves a watcher already in view alone', () => {
    const rig = new CameraRig(floorWorld(), 0);
    for (let i = 0; i < 60; i++) rig.update(1 / 60, { feet: feetAt(0, 0), facing: 0, attend: { x: 0.5, y: 1.2, z: 2 } });
    expect(rig.yaw).toBeCloseTo(0, 6);
  });
});

describe('P7-334: a snap frames the same whatever came before', () => {
  it('a still rat in a corner settles to the same camera after different prior poses and look input', () => {
    const w = makeWorld();
    const corner = feetAt(-TEST_ROOM.halfX + 0.12, -TEST_ROOM.halfZ + 0.12);
    const run = (prior: (rig: CameraRig) => void): number[] => {
      const rig = new CameraRig(w, 0);
      prior(rig);
      rig.snap(0.3, 0.22);
      const s = rig.settle({ feet: corner, facing: 0.3 }, 40);
      return [rig.yaw, rig.camYaw, s.position.x, s.position.y, s.position.z, s.length];
    };
    const fresh = run(() => {});
    const priors: ((rig: CameraRig) => void)[] = [
      // Still in the same corner a while (the idle swing judged and rested), facing another way.
      (rig) => {
        rig.snap(-1.2, 0.3);
        for (let i = 0; i < 50; i++) rig.update(1 / 60, { feet: corner, facing: -1.2 });
      },
      // Across the room, with look input just before the snap.
      (rig) => {
        for (let i = 0; i < 30; i++) rig.update(1 / 60, { feet: feetAt(1.2, 1.0), facing: 2 });
        rig.applyLook({ x: 0.4, y: 0 }, defaultSettings().camera);
        rig.moveYaw(0, 1);
        rig.update(1 / 60, { feet: feetAt(1.2, 1.0), facing: 2, motion: { vx: 0, vz: 1, vy: 0, supported: true, free: true } });
      },
    ];
    for (const p of priors) {
      const got = run(p);
      for (let i = 0; i < fresh.length; i++) expect(got[i]).toBeCloseTo(fresh[i] ?? 0, 6);
    }
  });
});
