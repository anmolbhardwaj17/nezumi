import * as THREE from 'three';
import type { BoxColliderDesc, ColliderDesc, CylinderColliderDesc } from '../../physics/colliders';
import { prefabDef } from './library';
import type { ColliderSpec, PrefabDef } from './library/types';
import type { V3 } from './parts';

/** One prop in a region: where, which way, how big. Pure data, so a region's dressing is testable. */
export interface Placement {
  id: string;
  pos: V3;
  /** Turn about the vertical axis (radians). */
  yaw?: number;
  /** Tilt applied before the yaw: a fallen can, a leaning sheet (XYZ euler radians). */
  rot?: V3;
  /** Uniform scale (small variation only; colliders scale with it). */
  scale?: number;
  /** Multiplies the vertex colours: a hex colour (a red cap) or a grey for subtle variation. */
  tint?: number;
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();

export function placementMatrix(p: Placement, out = new THREE.Matrix4()): THREE.Matrix4 {
  const q = placementQuat(p);
  const s = p.scale ?? 1;
  return out.compose(new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]), q, new THREE.Vector3(s, s, s));
}

export function placementQuat(p: Placement): THREE.Quaternion {
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw ?? 0);
  if (!p.rot) return yaw;
  return yaw.multiply(tmpQ.setFromEuler(tmpE.set(p.rot[0], p.rot[1], p.rot[2], 'XYZ')).clone());
}

export interface ColliderOptions {
  tag?: string;
}

/** World space colliders for one placement (empty for prefabs lower than the rat's auto-step). */
export function placementColliders(p: Placement, opts: ColliderOptions = {}, defOf: (id: string) => PrefabDef = prefabDef): ColliderDesc[] {
  const def = defOf(p.id);
  const specs = def.colliders?.();
  if (!specs?.length) return [];
  const m = placementMatrix(p);
  const q = placementQuat(p);
  const s = p.scale ?? 1;
  const extra = { surface: def.surface ?? 'concrete', ...(opts.tag ? { tag: opts.tag } : {}) };
  return specs.map((spec) => worldCollider(spec, m, q, s, extra));
}

function worldCollider(spec: ColliderSpec, m: THREE.Matrix4, q: THREE.Quaternion, s: number, extra: { surface: BoxColliderDesc['surface']; tag?: string }): ColliderDesc {
  switch (spec.shape) {
    case 'box':
    case 'cylinder': {
      const pos = new THREE.Vector3(spec.pos[0], spec.pos[1], spec.pos[2]).applyMatrix4(m);
      const local = spec.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(spec.rot[0], spec.rot[1], spec.rot[2], 'XYZ')) : new THREE.Quaternion();
      const r = q.clone().multiply(local);
      const rot: [number, number, number, number] = [r.x, r.y, r.z, r.w];
      if (spec.shape === 'box') {
        const d: BoxColliderDesc = { shape: 'box', pos: [pos.x, pos.y, pos.z], half: [spec.half[0] * s, spec.half[1] * s, spec.half[2] * s], rot, ...extra };
        return d;
      }
      const d: CylinderColliderDesc = { shape: 'cylinder', pos: [pos.x, pos.y, pos.z], halfHeight: spec.halfHeight * s, radius: spec.radius * s, rot, ...extra };
      return d;
    }
    case 'convex': {
      const points: number[] = [];
      const v = new THREE.Vector3();
      for (let i = 0; i + 2 < spec.points.length; i += 3) {
        v.set(spec.points[i] ?? 0, spec.points[i + 1] ?? 0, spec.points[i + 2] ?? 0).applyMatrix4(m);
        points.push(v.x, v.y, v.z);
      }
      return { shape: 'convex', points, ...extra };
    }
    case 'trimesh': {
      const vertices: number[] = [];
      const v = new THREE.Vector3();
      for (let i = 0; i + 2 < spec.vertices.length; i += 3) {
        v.set(spec.vertices[i] ?? 0, spec.vertices[i + 1] ?? 0, spec.vertices[i + 2] ?? 0).applyMatrix4(m);
        vertices.push(v.x, v.y, v.z);
      }
      return { shape: 'trimesh', vertices, indices: [...spec.indices], ...extra };
    }
  }
}


/** Era aware dressing: in the past (flashback) era drops every placement whose prefab is marked `modern` (LED strings, vending machines). */
export function eraFilter<T extends { id: string }>(list: readonly T[], era: 'present' | 'past', defOf: (id: string) => PrefabDef = prefabDef): T[] {
  return era === 'past' ? list.filter((p) => !defOf(p.id).modern) : [...list];
}
