import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';

/** What the HUD wants the goal ring to show this frame (null: nothing). */
export interface GoalRingState {
  /** The objective's spot (world), the marker's target. */
  pos: Vec3Tuple;
  /** How big the spot is (m): the radius the objective fires within. */
  radius: number;
}

/** P4-057: the ring's drawn radius is kept in this range (a 9 cm spot still reads; a 1 m reach does not swamp the floor). */
export const GOAL_RING_MIN = 0.16;
export const GOAL_RING_MAX = 0.9;
/** The ring lies on a floor at most this far under the spot (m); a spot in the air (a hook) gets no ring. */
export const GOAL_RING_DROP = 0.35;
/** Seconds of one outward pulse. */
const PULSE_S = 1.6;
/** Band widths (m), the same at every radius: a 0.9 m reach does not get a 9 cm band. */
const BAND = 0.035;
const INK = 0.012;
const PULSE_BAND = 0.02;
const SODIUM = 0xff9e3d;
const LIFT = 0.005;

/** The drawn radius for a spot of `radius` m. */
export const goalRingRadius = (radius: number): number => Math.min(GOAL_RING_MAX, Math.max(GOAL_RING_MIN, radius));

/**
 * The floor height the ring lies on for a spot at height `spotY`, given the first floor hit of a ray down from just over the
 * spot (null: none), or null when there is no floor close under it (the spot hangs in the air).
 */
export function goalRingFloor(spotY: number, hitY: number | null): number | null {
  if (hitY === null) return null;
  return hitY >= spotY - GOAL_RING_DROP ? hitY : null;
}

/**
 * P4-057 (Anmol 2026-10-27: "where does a step start and end?"): a sodium ring on the floor at the objective's spot, as big as
 * the spot (the reach radius), with a slow outward pulse, so the place a step ends is on the floor, not only an icon over it.
 * Drawn depth tested like the noise ring (`NoiseRingFx`): basic materials with the same settings, so it shares their two
 * programs and never links one of its own; no depth write, drawn after the opaque world. One per region with a player.
 */
/**
 * P4-067: the same ring in another role: the fight's target ring under the rat the soft lock picked (`TARGET_RING`: lantern
 * red, small, a quicker pulse). Only the colour, the radius range, the band and the pulse change; the programs are shared.
 */
export interface RingLook {
  color: number;
  min: number;
  max: number;
  band: number;
  pulse: number;
  name: string;
  /**
   * P7-203: the ring stands up facing whichever camera draws it (set each draw, `onBeforeRender`), centred on the spot
   * (`floorY` is then its height), so it reads as a full circle from any angle: a ring lying flat round a hook overhead was a
   * thin sliver seen from the side.
   */
  billboard?: boolean;
}

export const GOAL_RING_LOOK: RingLook = { color: SODIUM, min: GOAL_RING_MIN, max: GOAL_RING_MAX, band: BAND, pulse: PULSE_S, name: 'hud_goal_ring' };
/** P4-067: the fight's target ring (lantern red #e2382b, 11 to 20 cm, a 0.9 s pulse). */
export const TARGET_RING_LOOK: RingLook = { color: 0xe2382b, min: 0.11, max: 0.2, band: 0.022, pulse: 0.9, name: 'hud_target_ring' };
/**
 * P4-082: a rival's telegraph at range: a red ring upright round its body (`TELEGRAPH_RING_RISE` m over its feet, facing the
 * camera: `faceCamera`) closing in from 40 to 12 cm through its red flash (0.6 of that 1.2 m from Haru), a quick pulse.
 */
export const TELEGRAPH_RING_LOOK: RingLook = { color: 0xff2a1a, min: 0.07, max: 0.4, band: 0.03, pulse: 0.18, name: 'hud_telegraph_ring' };
export const TELEGRAPH_RING_RISE = 0.06;
/** The ring's radius at the strike (m, before the nearness scale: 0.6 at 1.2 m from Haru up to 1 at 4 m). */
export const TELEGRAPH_RING_FROM = 0.12;

export class GoalRingFx {
  readonly object = new THREE.Group();
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly ink: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly fill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly pulse: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** The radius the geometry is built for (rebuilt when a step with another radius comes up). */
  private shapedFor = -1;
  /** What was drawn last (`debug.ui('state').hud.goalRingWorld`). */
  last: { visible: boolean; radius: number; pos: Vec3Tuple | null } = { visible: false, radius: 0, pos: null };

  constructor(private readonly look: RingLook = GOAL_RING_LOOK) {
    const mat = (color: number, opacity: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: true, toneMapped: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.ink = new THREE.Mesh(new THREE.RingGeometry(1, 1.06, 72, 1), mat(0x0b0e14, 0.5));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 72, 1), mat(look.color, 0.85));
    this.fill = new THREE.Mesh(new THREE.CircleGeometry(0.9, 72), mat(look.color, 0.1));
    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 72, 1), mat(look.color, 0.5));
    for (const m of this.parts()) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.name = look.name;
      this.object.add(m);
    }
    if (look.billboard) {
      this.upright = true;
      for (const m of this.parts()) {
        m.rotation.x = 0;
        m.onBeforeRender = (_r, _s, cam) => this.turnTo(cam);
      }
    }
    this.object.name = look.name;
    // Visible but fully transparent until the HUD first sets it (as the noise ring): the region's warm up frame draws it.
    for (const m of this.parts()) m.material.opacity = 0;
    this.object.visible = true;
  }

  private parts(): Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>> {
    return [this.ink, this.fill, this.ring, this.pulse];
  }

  /** Every part shown until the returned undo runs (the background compile draws it, like the noise ring's `showAll`). */
  showAll(): () => void {
    const parts = [this.object, ...this.parts()];
    const was = parts.map((o) => o.visible);
    for (const o of parts) o.visible = true;
    return () => parts.forEach((o, i) => (o.visible = was[i] as boolean));
  }

  /** `s` with `floorY` (the floor under the spot) or null to hide; `t` is wall seconds for the pulse. */
  set(s: (GoalRingState & { floorY: number }) | null, t: number): void {
    if (!s) {
      this.object.visible = false;
      this.last = { visible: false, radius: 0, pos: null };
      return;
    }
    const r = Math.min(this.look.max, Math.max(this.look.min, s.radius));
    this.object.visible = true;
    this.object.position.set(s.pos[0], s.floorY + (this.look.billboard ? 0 : LIFT), s.pos[2]);
    this.shape(r);
    this.ink.material.opacity = 0.5;
    this.ring.material.opacity = 0.85;
    this.fill.material.opacity = 0.04;
    const P = this.look.pulse;
    const k = (((t % P) + P) % P) / P;
    this.pulse.scale.setScalar(1 + 0.45 * k);
    this.pulse.material.opacity = 0.45 * (1 - k);
    this.last = { visible: true, radius: Number(r.toFixed(3)), pos: [Number(s.pos[0].toFixed(3)), Number(s.floorY.toFixed(3)), Number(s.pos[2].toFixed(3))] };
  }

  /**
   * P4-082: stands the ring up facing the camera (`q`: its world rotation) instead of lying on the floor; `set` keeps the
   * position. The parts' own floor turn is undone once.
   */
  faceCamera(q: THREE.Quaternion): void {
    if (!this.upright) {
      this.upright = true;
      for (const m of this.parts()) m.rotation.x = 0;
    }
    this.object.quaternion.copy(q);
  }

  private upright = false;

  /** P7-203 billboard: turns the ring to face `cam` just before a part draws (every part follows the group). */
  private turnTo(cam: THREE.Camera): void {
    // The camera's world turn (its parent may be the scene root or a rig: take the world quaternion from its matrix).
    cam.matrixWorld.decompose(this.camP, this.camQ, this.camS);
    const parent = this.object.parent;
    if (parent) this.object.quaternion.copy(parent.getWorldQuaternion(this.parentQ).invert().multiply(this.camQ));
    else this.object.quaternion.copy(this.camQ);
    this.object.updateMatrixWorld(true);
  }
  private readonly camP = new THREE.Vector3();
  private readonly camQ = new THREE.Quaternion();
  private readonly camS = new THREE.Vector3();
  private readonly parentQ = new THREE.Quaternion();

  /** Builds the parts for radius `r` with fixed band widths (geometry only: the programs stay the same). */
  private shape(r: number): void {
    if (Math.abs(r - this.shapedFor) < 1e-3) return;
    this.shapedFor = r;
    const swap = <G extends THREE.BufferGeometry>(m: THREE.Mesh<G, THREE.MeshBasicMaterial>, g: G): void => {
      m.geometry.dispose();
      m.geometry = g;
    };
    swap(this.ink, new THREE.RingGeometry(r, r + INK, 72, 1));
    swap(this.ring, new THREE.RingGeometry(Math.max(0.01, r - this.look.band), r, 72, 1));
    swap(this.fill, new THREE.CircleGeometry(Math.max(0.01, r - this.look.band), 72));
    swap(this.pulse, new THREE.RingGeometry(Math.max(0.01, r - PULSE_BAND), r, 72, 1));
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const m of this.parts()) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
