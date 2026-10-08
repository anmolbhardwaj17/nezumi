import * as THREE from 'three';
import { lookDelta, type CameraSettings } from '../../core/settings';
import { HIDE } from '../../systems/hide';

/**
 * Low third-person spring arm camera (STYLE_BIBLE: distance 0.6 to 1.2 m, height 0.15 to 0.35 m, slight upward look so
 * the human world towers). Pure aside from three math types, and the world is reached through `CameraProbe`, so
 * vitest drives it against real Rapier or a fake.
 *
 * Collision: every frame the final (smoothed) arm is swept with a sphere from the pivot, so the camera can never end up
 * inside geometry whatever the smoothing did. Pull-in is instant, release is slow. In tight spaces the arm also lifts
 * (raises the camera) when that finds more room, and the lift eases in and out.
 */
export interface CameraProbe {
  /** Distance to the first world hit when sweeping a sphere from origin along unit `dir`, or null when clear for `maxDist`. */
  castSphere(origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number, radius: number): number | null;
}

export const CAMERA = {
  /** Height of the orbit pivot above the feet (about the rat's shoulders). */
  pivotHeight: 0.08,
  distance: { walk: 0.7, sneak: 0.6, sprint: 0.85, squeeze: 0.3, hide: 0.5 },
  /** Sphere radius swept along the arm. Must exceed the near-plane corner distance (about 0.035 at near 0.02). */
  probeRadius: 0.04,
  /** Inside a squeeze gap: the pivot drops by this much and the orbit pitch levels to `squeezePitch`. */
  squeezeDrop: 0.045,
  squeezePitch: 0.0,
  /** Hemmed in (best arm shorter than `tightBelow`): sweep a smaller sphere and use a closer near plane (corner distance 0.0175 at near 0.01). */
  tight: { radius: 0.022, near: 0.01, below: 0.25 },
  near: 0.02,
  /** Arm lengths (m) at which the rat is fully shown and fully hidden (see `ratFade`). */
  fadeRat: { full: 0.15, hidden: 0.06 },
  /** Orbit pitch limits in radians (positive lifts the camera). Floor of -0.05 keeps the camera sphere off the floor at 0.7 m. */
  pitch: { min: -0.05, max: 0.85, default: 0.16 },
  /** Extra pitch the spring arm may add in tight spaces. */
  lifts: [0, 0.15, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3],
  maxElevation: 1.45,
  /** The view is tilted up by this much beyond looking straight at the pivot, so the world towers. */
  lookUp: 0.3,
  /**
   * While a subtitle box covers the bottom of the screen the view tips down by this much, which lifts the rat (and the
   * world) up the screen so the box never hides it. Measured at 1280x720 and 390x800 (verify checks the overlap).
   */
  subtitleTilt: 0.25,
  /**
   * Tucked into a hide spot the camera is a few cm from the rat (a 13 cm pocket under a fridge shortens the arm to almost nothing),
   * so the rat is huge in the frame and the same tilt leaves its feet under the box: the tilt grows by this factor at full hide (not in a tight pocket, where the camera sits 0.3 m away).
   */
  subtitleHideBoost: 1.4,
  /**
   * Feet anchoring: with the arm collapsed (a wall, a fridge pocket, clutter) the rat is huge and low in the frame. The rig projects the
   * rat's footprint (a ring of 13 cm around the feet: the tail); if it falls below this fraction of the half height under the centre (1 = the bottom edge), the view tips down
   * by the missing angle (smoothed) so the rat stays in the lower middle and above the subtitle box (its top edge is at -0.72).
   */
  anchor: { withSubtitle: 0.5, always: 0.82, maxTilt: 1.35, tauIn: 0.05, tauOut: 0.2, ring: 0.13 },
  /**
   * Tight hide spots (a pocket under a fridge, a bench with a low top): when a ray up from the feet hits a ceiling within `ceiling` m
   * the hide camera behaves like inside a squeeze gap (low pivot, level arm, short arm) and, if the arm points into a wall
   * (clear for less than `minArm` m), swings to the nearest direction that has `goodArm` m of room. Without this the avoid rule and the
   * default pitch drive the camera into the ceiling and the rat is faded out with a floor tile filling the screen.
   */
  tightHide: { ceiling: 0.25, arm: 0.3, minArm: 0.2, goodArm: 0.26, tau: 0.08 },
  /** Seconds the subtitle framing outlasts the box. */
  subtitleHold: 0.6,
  fov: { base: 70, sprint: 74 },
  /** Smoothing time constants in seconds. */
  tau: { orbit: 0.045, distOut: 0.18, liftUp: 0.08, liftDown: 0.3, fov: 0.2, shot: 0.25, subtitle: 0.22 },
} as const;

/** A cutscene framing: shifts the pivot, optionally aims the view at a world point, and can override the distance. */
export interface CameraShot {
  /** Added to the pivot (meters, world space). */
  pivotOffset?: [number, number, number];
  /** World point to aim at; blended in by `weight` (0 = normal follow aim, 1 = looks exactly at it). */
  lookAt?: [number, number, number];
  weight?: number;
  distance?: number;
}

export interface CameraFrameInput {
  /** Rat feet position (interpolated). */
  feet: { x: number; y: number; z: number };
  sneak?: boolean;
  sprint?: boolean;
  /**
   * 0 to 1: the rat is flattened inside a squeeze gap. The pivot drops to the flattened body and the arm levels out
   * (a rising arm would hit the lintel), so the camera backs straight out of the slot.
   */
  squeeze?: number;
  /** 0 to 1: the rat is tucked into a hide spot. The arm closes in on the spot (a short framing, not a cutscene shot). */
  hide?: number;
  /** Horizontal position of the nearest human while hiding: the arm swings to the side away from him so the camera never sits against his leg. */
  avoid?: { x: number; z: number };
}

export interface CameraFrameState {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
  /** Arm length that was actually used (m). */
  length: number;
  /** Length the arm wanted before collision. */
  desired: number;
  /** Extra pitch added by the tight-space lift (rad). */
  lift: number;
  /** Near plane to use this frame (closer when hemmed in so the camera can sit nearer the rat without clipping). */
  near: number;
}

/**
 * Opacity of the rat for a camera arm of `length` m. The rat is about 0.2 m long, so a camera pressed against a wall
 * with the arm shorter than 0.15 m sits inside or against the body: the rat fades out between 0.15 and 0.06 m and is
 * gone below that, instead of filling the screen with fur.
 */
export function ratFade(length: number): number {
  const t = Math.min(1, Math.max(0, (length - CAMERA.fadeRat.hidden) / (CAMERA.fadeRat.full - CAMERA.fadeRat.hidden)));
  return t * t * (3 - 2 * t);
}

const wrapAngle = (d: number): number => {
  let a = (d + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const approach = (cur: number, target: number, dt: number, tau: number): number => cur + (target - cur) * (1 - Math.exp(-dt / tau));

/** Unit vector from the pivot toward the camera for an orbit `yaw` (the rat's heading) and elevation `pitch`. */
export function armDirection(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
  const cp = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

export class CameraRig {
  /** Target yaw and pitch (what the player asked for). Movement is relative to `yaw`. */
  yaw: number;
  pitch: number = CAMERA.pitch.default;
  private sYaw: number;
  private sPitch: number;
  private lift = 0;
  private length: number = CAMERA.distance.walk;
  private desiredS: number = CAMERA.distance.walk;
  private fov: number = CAMERA.fov.base;
  private shot: CameraShot | null = null;
  private shotW = 0;
  /** 1 while a subtitle box is on screen (target) and its smoothed value. */
  private subtitleOn = 0;
  private subtitleS = 0;
  /** Seconds the framing is kept after the box hides, so the gap between two lines does not make the view bob. */
  private subtitleHold = 0;
  /** 0 to 1: the rat is tucked into a spot with a low ceiling (smoothed, see `CAMERA.tightHide`). */
  private tightS = 0;
  /** Extra downward tilt (rad) the feet anchoring adds, smoothed. */
  private anchorS = 0;
  private readonly anchorV = new THREE.Vector3();
  private readonly anchorQ = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly state: CameraFrameState = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fov: CAMERA.fov.base,
    length: 0,
    desired: 0,
    lift: 0,
    near: CAMERA.near,
  };
  private readonly aimQ = new THREE.Quaternion();
  private readonly aimM = new THREE.Matrix4();

  constructor(
    private readonly probe: CameraProbe,
    yaw = 0,
  ) {
    this.yaw = yaw;
    this.sYaw = yaw;
    this.sPitch = this.pitch;
  }

  /** Applies a look sample (radians) with the player's settings. */
  applyLook(look: { x: number; y: number }, cam: CameraSettings): void {
    const d = lookDelta(look, cam);
    this.yaw = wrapAngle(this.yaw + d.dyaw);
    this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, this.pitch + d.dpitch));
  }

  /** Jumps the smoothed state to the targets (respawn, tests); the next frame starts from there. */
  snap(yaw?: number, pitch?: number): void {
    if (yaw !== undefined) this.yaw = yaw;
    if (pitch !== undefined) this.pitch = Math.min(CAMERA.pitch.max, Math.max(CAMERA.pitch.min, pitch));
    this.sYaw = this.yaw;
    this.sPitch = this.pitch;
    this.lift = 0;
    this.length = CAMERA.distance.walk;
    this.shotW = this.shot ? 1 : 0;
    this.subtitleS = this.subtitleOn;
    this.subtitleHold = this.subtitleOn ? CAMERA.subtitleHold : 0;
  }

  /** A subtitle box is (true) or is not (false) covering the bottom of the screen: the view eases down so the rat stays clear of it. */
  setSubtitleFraming(on: boolean): void {
    this.subtitleOn = on ? 1 : 0;
  }

  /** Cutscene framing; pass null to return to the follow camera. */
  setShot(shot: CameraShot | null): void {
    this.shot = shot;
  }

  /** Distance to the nearest hit sweeping the arm at `pitch`, or `maxDist` when clear. */
  private clearLength(yaw: number, pitch: number, maxDist: number, radius: number): number {
    armDirection(yaw, pitch, this.dir);
    const d = this.probe.castSphere(this.pivot, this.dir, maxDist, radius);
    return d === null ? maxDist : Math.max(0, d);
  }

  /** Per render frame. Returns a reused state object (position, orientation, fov, arm length). */
  update(dt: number, input: CameraFrameInput): CameraFrameState {
    const step = Math.min(0.1, Math.max(0, dt));
    this.sYaw += wrapAngle(this.yaw - this.sYaw) * (1 - Math.exp(-step / CAMERA.tau.orbit));
    const hide = Math.min(1, Math.max(0, input.hide ?? 0));
    // A low ceiling over a tucked rat (the pocket under a fridge): frame it like a squeeze gap.
    // (Also while standing in it after coming out of hiding: the same arm would collapse against the underside.)
    this.pivot.set(input.feet.x, input.feet.y + 0.03, input.feet.z);
    const tightTarget = this.probe.castSphere(this.pivot, { x: 0, y: 1, z: 0 }, CAMERA.tightHide.ceiling, CAMERA.tight.radius) !== null ? 1 : 0;
    this.tightS = approach(this.tightS, tightTarget, step, CAMERA.tightHide.tau);
    const tight = this.tightS;
    const sq = Math.min(1, Math.max(0, Math.max(input.squeeze ?? 0, tight)));
    if (input.avoid && hide > 0.3 && tight < 0.5) {
      // Arm direction (pivot to camera) is (-sin yaw, -cos yaw): keep it within a limited angle of "away from the human".
      const ax = input.feet.x - input.avoid.x;
      const az = input.feet.z - input.avoid.z;
      if (Math.hypot(ax, az) > 0.02) {
        const away = Math.atan2(-ax, -az);
        const diff = wrapAngle(this.yaw - away);
        const lim = HIDE.cameraAvoidAngle;
        if (Math.abs(diff) > lim) this.yaw = wrapAngle(away + Math.sign(diff) * lim);
      }
    }
    this.sPitch = approach(this.sPitch, this.pitch * (1 - sq) + CAMERA.squeezePitch * sq, step, CAMERA.tau.orbit);

    const off = this.shot?.pivotOffset;
    this.pivot.set(input.feet.x + (off?.[0] ?? 0), input.feet.y + CAMERA.pivotHeight - CAMERA.squeezeDrop * sq + (off?.[1] ?? 0), input.feet.z + (off?.[2] ?? 0));

    if (tight > 0.5 && hide > 0.3 && !this.shot) {
      // Pointing into a wall of the pocket: swing to the nearest direction with room (the player's look keeps steering from there).
      const th = CAMERA.tightHide;
      if (this.clearLength(this.yaw, 0, th.goodArm, CAMERA.tight.radius) < th.minArm) {
        let bestYaw = this.yaw;
        let bestLen = -1;
        for (let k = 1; k <= 8 && bestLen < th.goodArm; k++) {
          for (const sgn of [1, -1]) {
            const y = wrapAngle(this.yaw + (sgn * k * Math.PI) / 8);
            const len = this.clearLength(y, 0, th.goodArm, CAMERA.tight.radius);
            if (len > bestLen + 1e-4) {
              bestLen = len;
              bestYaw = y;
            }
            if (bestLen >= th.goodArm) break;
          }
        }
        this.yaw = bestYaw;
      }
    }
    const normal = input.sprint ? CAMERA.distance.sprint : input.sneak ? CAMERA.distance.sneak : CAMERA.distance.walk;
    const hideArm = CAMERA.distance.hide + (CAMERA.tightHide.arm - CAMERA.distance.hide) * tight;
    const want = this.shot?.distance ?? (normal + (CAMERA.distance.squeeze - normal) * sq) * (1 - hide) + hideArm * hide;
    this.desiredS = approach(this.desiredS, want, step, CAMERA.tau.distOut);
    const desired = this.desiredS;

    // Tight space: if the arm is cut short, find the smallest extra pitch that gives (nearly) full length.
    const search = (radius: number): { lift: number; len: number } => {
      let best = 0;
      let bestLen = -1;
      for (const l of CAMERA.lifts) {
        const len = this.clearLength(this.sYaw, Math.min(CAMERA.maxElevation, this.sPitch + l), desired, radius);
        if (len > bestLen + 1e-4) {
          bestLen = len;
          best = l;
        }
        if (len >= desired * 0.9) break;
      }
      return { lift: best, len: bestLen };
    };
    let liftTarget = 0;
    let radius: number = CAMERA.probeRadius;
    if (this.clearLength(this.sYaw, this.sPitch, desired, radius) < desired * 0.75) {
      let r = search(radius);
      if (r.len < CAMERA.tight.below) {
        const t = search(CAMERA.tight.radius);
        if (t.len > r.len) {
          r = t;
          radius = CAMERA.tight.radius;
        }
      }
      liftTarget = r.lift;
    }
    this.lift = approach(this.lift, liftTarget, step, liftTarget > this.lift ? CAMERA.tau.liftUp : CAMERA.tau.liftDown);

    const elevation = Math.min(CAMERA.maxElevation, this.sPitch + this.lift);
    // Final sweep along the actual direction: pull in at once, ease back out. The tight sphere is kept while the arm is still short.
    if (this.length < CAMERA.tight.below && radius === CAMERA.probeRadius && this.clearLength(this.sYaw, elevation, desired, radius) < CAMERA.tight.below) radius = CAMERA.tight.radius;
    const clear = this.clearLength(this.sYaw, elevation, desired, radius);
    this.length = clear < this.length ? clear : Math.min(clear, approach(this.length, desired, step, CAMERA.tau.distOut));

    const s = this.state;
    armDirection(this.sYaw, elevation, this.dir);
    s.position.copy(this.pivot).addScaledVector(this.dir, this.length);

    // View: look at the pivot (down by `elevation`), then tilt up so the world towers.
    this.subtitleHold = this.subtitleOn ? CAMERA.subtitleHold : Math.max(0, this.subtitleHold - step);
    this.subtitleS = approach(this.subtitleS, this.subtitleHold > 0 ? 1 : 0, step, CAMERA.tau.subtitle);
    this.euler.set(CAMERA.lookUp * (1 - 0.75 * sq) - elevation - CAMERA.subtitleTilt * (1 + CAMERA.subtitleHideBoost * hide * (1 - tight)) * this.subtitleS, this.sYaw + Math.PI, 0, 'YXZ');
    s.quaternion.setFromEuler(this.euler);
    // Feet anchoring (see CAMERA.anchor): the rat's footprint (the verify rectangle is its 9 x 23 cm box, tail included) must stay in the
    // lower middle. The lowest of a ring of points around the feet decides, so it holds whichever way the rat faces.
    {
      const a = CAMERA.anchor;
      const limit = this.subtitleHold > 0 ? a.withSubtitle : a.always;
      this.anchorQ.copy(s.quaternion).invert();
      const th = Math.tan((this.fov * Math.PI) / 360);
      let below = -Infinity;
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        this.anchorV.set(input.feet.x + Math.cos(ang) * a.ring, input.feet.y, input.feet.z + Math.sin(ang) * a.ring).sub(s.position).applyQuaternion(this.anchorQ);
        const depth = -this.anchorV.z;
        if (depth > 0.01) below = Math.max(below, Math.atan2(-this.anchorV.y, depth));
      }
      const target = Math.atan(limit * th);
      const want = below > target ? Math.min(a.maxTilt, below - target) : 0;
      this.anchorS = approach(this.anchorS, want, step, want > this.anchorS ? a.tauIn : a.tauOut);
      if (this.anchorS > 1e-4) {
        this.euler.x -= this.anchorS;
        s.quaternion.setFromEuler(this.euler);
      }
    }
    const la = this.shot?.lookAt;
    this.shotW = approach(this.shotW, la ? Math.min(1, Math.max(0, this.shot?.weight ?? 1)) : 0, step, CAMERA.tau.shot);
    if (la && this.shotW > 1e-3) {
      this.aimM.lookAt(s.position, new THREE.Vector3(la[0], la[1], la[2]), THREE.Object3D.DEFAULT_UP);
      this.aimQ.setFromRotationMatrix(this.aimM);
      s.quaternion.slerp(this.aimQ, this.shotW);
    }

    this.fov = approach(this.fov, input.sprint ? CAMERA.fov.sprint : CAMERA.fov.base, step, CAMERA.tau.fov);
    s.fov = this.fov;
    s.length = this.length;
    s.desired = desired;
    s.lift = this.lift;
    s.near = radius === CAMERA.tight.radius ? CAMERA.tight.near : CAMERA.near;
    return s;
  }

  /** Runs several frames at once so smoothing has settled (stills and tests). */
  settle(input: CameraFrameInput, frames = 40): CameraFrameState {
    let s = this.state;
    for (let i = 0; i < frames; i++) s = this.update(0.1, input);
    return s;
  }

  /** Writes the last computed frame onto a three camera. */
  applyTo(camera: THREE.PerspectiveCamera): void {
    camera.position.copy(this.state.position);
    camera.quaternion.copy(this.state.quaternion);
    if (Math.abs(camera.fov - this.state.fov) > 0.01 || camera.near !== this.state.near) {
      camera.fov = this.state.fov;
      camera.near = this.state.near;
      camera.updateProjectionMatrix();
    }
  }

  /** The orbit pivot of the last update (world meters). */
  get pivotPoint(): THREE.Vector3 {
    return this.pivot;
  }

  get last(): CameraFrameState {
    return this.state;
  }
}
