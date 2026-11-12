import * as THREE from 'three';

/**
 * Actor occluders (P2-159): moving, skinned actors (guards, cats) that can stand between the follow camera and the rat.
 * Region colliders and the drawn occluder index (drawnOccluders.ts) only hold static things, and the camera queries skip
 * the AI group on purpose (the arm never jumps round a walking cook), so a cat that lands between the camera and the rat
 * hid it. The camera asks this every render frame and turns the see-through dither on (occluderDither.ts).
 *
 * Each skinned mesh is fitted once with one box per bone, in that bone's own space: the bind pose vertices each bone
 * leads (its biggest skin weight). A query moves the segment into every bone's space (one matrix inverse per bone) and
 * runs a slab test against the box grown by `pad`, so the boxes follow the pose (a crouch, a leap, a stoop) for a few
 * microseconds per actor, with no per vertex skinning.
 */
export const ACTOR_OCCLUDERS = {
  /** Grow every bone box by this (m): blended vertices drift off their bone's frame, and the dither starts a frame early. */
  pad: 0.035,
  /** Extra reach (m) round the bind pose sphere before an actor is tested at all (leaps move the root bone off the object). */
  reach: 0.4,
} as const;

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * True when the segment p0 to p1 passes through the axis aligned box [min, max] (slab test). Pure; the box and points
 * are flat numbers so callers can keep them in typed arrays.
 */
export function segmentHitsBox(p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const slab = (p: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-12) return p >= lo && p <= hi;
    let a = (lo - p) / d;
    let b = (hi - p) / d;
    if (a > b) {
      const t = a;
      a = b;
      b = t;
    }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    return t0 <= t1;
  };
  return slab(p0x, p1x - p0x, minX, maxX) && slab(p0y, p1y - p0y, minY, maxY) && slab(p0z, p1z - p0z, minZ, maxZ);
}

/** Bone space boxes of one skinned mesh, posed by its live skeleton. */
const fits = new WeakMap<THREE.SkinnedMesh, SkinnedOccluder>();

export class SkinnedOccluder {
  /** The bones that lead any vertex, and their boxes (min xyz, max xyz) in bone space. */
  private readonly bones: THREE.Bone[] = [];
  private readonly boxes: Float32Array;
  /** Bind pose bounding sphere radius in the mesh's space, plus `ACTOR_OCCLUDERS.reach`. */
  readonly reach: number;
  private readonly inv = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  /**
   * P7-185: the mesh's fit, made once per mesh (a pooled model built with the load makes it there: the fit walks every
   * vertex, 1 to 3 ms a rat, which a spawn mid play paid in its frame).
   */
  static of(mesh: THREE.SkinnedMesh): SkinnedOccluder {
    let f = fits.get(mesh);
    if (!f) {
      f = new SkinnedOccluder(mesh);
      fits.set(mesh, f);
    }
    return f;
  }

  constructor(readonly mesh: THREE.SkinnedMesh) {
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    const si = g.getAttribute('skinIndex');
    const sw = g.getAttribute('skinWeight');
    const skel = mesh.skeleton;
    const n = skel.bones.length;
    const lo = new Float32Array(n * 3).fill(Infinity);
    const hi = new Float32Array(n * 3).fill(-Infinity);
    const toBone = skel.boneInverses.map((bi) => new THREE.Matrix4().multiplyMatrices(bi, mesh.bindMatrix));
    const v = new THREE.Vector3();
    let r2 = 0;
    for (let i = 0; i < pos.count; i++) {
      let best = -1;
      let bw = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) {
          bw = w;
          best = si.getComponent(i, k);
        }
      }
      const m = toBone[best];
      if (!m) continue;
      v.fromBufferAttribute(pos, i);
      r2 = Math.max(r2, v.lengthSq());
      v.applyMatrix4(m);
      const o = best * 3;
      lo[o] = Math.min(lo[o] as number, v.x);
      lo[o + 1] = Math.min(lo[o + 1] as number, v.y);
      lo[o + 2] = Math.min(lo[o + 2] as number, v.z);
      hi[o] = Math.max(hi[o] as number, v.x);
      hi[o + 1] = Math.max(hi[o + 1] as number, v.y);
      hi[o + 2] = Math.max(hi[o + 2] as number, v.z);
    }
    const boxes: number[] = [];
    for (let j = 0; j < n; j++) {
      if (!Number.isFinite(lo[j * 3] as number)) continue;
      this.bones.push(skel.bones[j] as THREE.Bone);
      boxes.push(lo[j * 3] as number, lo[j * 3 + 1] as number, lo[j * 3 + 2] as number, hi[j * 3] as number, hi[j * 3 + 1] as number, hi[j * 3 + 2] as number);
    }
    this.boxes = new Float32Array(boxes);
    this.reach = Math.sqrt(r2) + ACTOR_OCCLUDERS.reach;
  }

  /** How many bone boxes the fit made. */
  get boxCount(): number {
    return this.bones.length;
  }

  /**
   * True when any of the segments (`from` to each of `to`) passes through a bone box grown by `pad` (m). Uses the bone
   * world matrices as they are: update the actor's matrices first (`hitAny` in `ActorOccluderSet` does).
   */
  hit(from: Vec3Like, to: readonly Vec3Like[], pad: number = ACTOR_OCCLUDERS.pad): boolean {
    this.mesh.getWorldPosition(this.at);
    // Far from every segment: skip the bones (the mesh origin is within `reach` of anything it draws).
    let near = false;
    for (const t of to) if (pointSegmentDistance(this.at, from, t) < this.reach) near = true;
    if (!near) return false;
    const B = this.boxes;
    for (let j = 0; j < this.bones.length; j++) {
      const bone = this.bones[j] as THREE.Bone;
      const e = bone.matrixWorld.elements;
      // Bone space is world space scaled by the rig (a human's height scale): the pad is in meters.
      const s = Math.hypot(e[0] as number, e[1] as number, e[2] as number) || 1;
      const p = pad / s;
      this.inv.copy(bone.matrixWorld).invert();
      const a = this.a.set(from.x, from.y, from.z).applyMatrix4(this.inv);
      const o = j * 6;
      for (const t of to) {
        const b = this.b.set(t.x, t.y, t.z).applyMatrix4(this.inv);
        if (segmentHitsBox(a.x, a.y, a.z, b.x, b.y, b.z, (B[o] as number) - p, (B[o + 1] as number) - p, (B[o + 2] as number) - p, (B[o + 3] as number) + p, (B[o + 4] as number) + p, (B[o + 5] as number) + p)) return true;
      }
    }
    return false;
  }
}

/** Distance from point `p` to the segment a to b. */
export function pointSegmentDistance(p: Vec3Like, a: Vec3Like, b: Vec3Like): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z);
}

/** One actor the camera may have to see through: an id for debug reads, its root (matrices updated per query) and fit. */
export interface ActorOccluder {
  id: string;
  root: THREE.Object3D;
  fit: SkinnedOccluder;
}

/** Returns the id of the first actor any segment passes through, or null. Updates each tested actor's world matrices. */
export function actorOnLines(actors: Iterable<ActorOccluder>, from: Vec3Like, to: readonly Vec3Like[], pad: number = ACTOR_OCCLUDERS.pad): string | null {
  for (const act of actors) {
    if (!act.root.visible) continue;
    act.root.updateMatrixWorld(true);
    if (act.fit.hit(from, to, pad)) return act.id;
  }
  return null;
}
