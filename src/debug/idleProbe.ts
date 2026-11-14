import * as THREE from 'three';

/**
 * P7-293: a read only probe over every rat and cat body alive in the game, for measuring idle head motion (pitch range,
 * periodicity, beats) of the hub clan, mission rats, escorts, cast rats, the player and every cat with one call
 * (`region('idleActors')`). Each body registers itself once when built (`RatAnimator`, `CatModel`); the registry holds
 * them weakly, so a disposed actor drops out on its own. Only bodies in a scene and visible are listed.
 */

export interface IdleProbeSample {
  /** The head's direction: pitch (deg, + nose up) and yaw against the body's facing (deg). */
  pitch: number;
  yaw: number;
  /** The idle beat on now (rats), null at rest. */
  beat: string | null;
  /** Clips playing on the body now with weight (rats), for leaving acts out of a rest measure. */
  clips: string[];
  /** Locomotion state (rats) or null. */
  state: string | null;
  /** The shot's hold on the head and the look at's strength `lookW` (rats, 0..1). */
  shotW: number;
  lookW: number;
}

export interface IdleProbeEntry {
  kind: 'rat' | 'cat';
  /** The body's root (its world transform is the facing); its name or a parent's names the actor. */
  object: THREE.Object3D;
  /** Short look or variant id (`clan_miso`'s look, `shiro`). */
  look: string;
  sample(): IdleProbeSample;
}

const live = new Set<WeakRef<IdleProbeEntry>>();

/** A body registers once; keep the returned entry on the actor (the registry only holds it weakly). */
export function registerIdleProbe(e: IdleProbeEntry): IdleProbeEntry {
  live.add(new WeakRef(e));
  return e;
}

const deg = (r: number): number => Math.round((r * 18000) / Math.PI) / 100;

/** The world facing (yaw, rad) of an object: its +z axis on the floor. */
export function facingOf(o: THREE.Object3D, tmp = new THREE.Vector3()): number {
  o.getWorldDirection(tmp);
  return Math.atan2(tmp.x, tmp.z);
}

/** Pitch (+ up) and yaw against `facing` of a world direction, in deg. */
export function dirAngles(d: THREE.Vector3, facing: number): { pitch: number; yaw: number } {
  let yaw = Math.atan2(d.x, d.z) - facing;
  yaw -= Math.PI * 2 * Math.round(yaw / (Math.PI * 2));
  const l = d.length() || 1;
  return { pitch: deg(Math.asin(Math.max(-1, Math.min(1, d.y / l)))), yaw: deg(yaw) };
}

function inScene(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if ((p as THREE.Scene).isScene) return true;
    p = p.parent;
  }
  return false;
}

/** The actor's name: the first named object from the body up (a model's own group is often unnamed). */
function nameOf(o: THREE.Object3D): string {
  const parts: string[] = [];
  let p: THREE.Object3D | null = o;
  while (p && parts.length < 2 && !(p as THREE.Scene).isScene) {
    if (p.name) parts.push(p.name);
    p = p.parent;
  }
  return parts.join('<') || '(unnamed)';
}

export interface IdleProbeRow extends IdleProbeSample {
  id: string;
  kind: 'rat' | 'cat';
  look: string;
  pos: [number, number, number];
  /** The body's facing (rad, world yaw of its +z). */
  facing: number;
}

/** Every registered body that is in a scene and visible, sampled now (after the frame's pose). */
export function idleProbeRows(): IdleProbeRow[] {
  const rows: IdleProbeRow[] = [];
  const seen = new Map<string, number>();
  const v = new THREE.Vector3();
  for (const ref of [...live]) {
    const e = ref.deref();
    if (!e) {
      live.delete(ref);
      continue;
    }
    if (!inScene(e.object)) continue;
    let id = `${e.kind}:${nameOf(e.object)}:${e.look}`;
    const k = (seen.get(id) ?? 0) + 1;
    seen.set(id, k);
    if (k > 1) id += `#${k}`;
    e.object.getWorldPosition(v);
    rows.push({ id, kind: e.kind, look: e.look, pos: [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)], facing: +facingOf(e.object, v).toFixed(3), ...e.sample() });
  }
  return rows;
}
