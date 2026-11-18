import * as THREE from 'three';
import type { Rect } from './layout';
import { skinnedVertex } from '../../render/skinnedVertex';

/**
 * The rat's real screen box (P2-115): projected from points of its skinned body, tail excluded. The old `ratScreen` proxy
 * (an oriented 9 x 12 x 23 cm box) roughly doubles the rat's height on screen when the camera looks down from high up, so
 * the HUD rules (nothing over the rat) measure this instead.
 *
 * The points are chosen once per mesh: for every bone that owns vertices, the vertex farthest along each of 14 directions
 * (6 axes, 8 diagonals) in the rest pose. A part moves almost rigidly with its bone, so these stay the part's outermost
 * points under any pose, and the box of a few hundred points matches the box of all 26k vertices to a few millimeters.
 */

const DIRS: ReadonlyArray<readonly [number, number, number]> = (() => {
  const out: Array<[number, number, number]> = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ];
  const k = 1 / Math.sqrt(3);
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push([x * k, y * k, z * k]);
  return out;
})();

/**
 * Vertex indices that bound the body of a skinned rat geometry: per dominant bone, the extreme vertex along each of 14
 * directions. Vertices of the tail tube (`ratTail` attribute >= 0) are left out unless `withTail` (P4-084: the talk shot
 * frames the whole rat, tail and all; the tail tube is skinned to its own bones, so its extremes come per tail bone too).
 */
export function ratHullIndices(geo: THREE.BufferGeometry, withTail = false): Uint32Array {
  const pos = geo.getAttribute('position');
  const tail = withTail ? undefined : (geo.getAttribute('ratTail') as THREE.BufferAttribute | undefined);
  const si = geo.getAttribute('skinIndex');
  const sw = geo.getAttribute('skinWeight');
  if (!pos) return new Uint32Array(0);
  const best = new Map<number, { score: Float64Array; index: Int32Array }>();
  for (let i = 0; i < pos.count; i++) {
    if (tail && tail.getX(i) >= 0) continue;
    let bone = 0;
    if (si && sw) {
      let w = -1;
      for (let k = 0; k < 4; k++) {
        const wk = sw.getComponent(i, k);
        if (wk > w) {
          w = wk;
          bone = si.getComponent(i, k);
        }
      }
    }
    let rec = best.get(bone);
    if (!rec) {
      rec = { score: new Float64Array(DIRS.length).fill(-Infinity), index: new Int32Array(DIRS.length).fill(-1) };
      best.set(bone, rec);
    }
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    DIRS.forEach((d, j) => {
      const s = x * d[0] + y * d[1] + z * d[2];
      if (s > (rec.score[j] as number)) {
        rec.score[j] = s;
        rec.index[j] = i;
      }
    });
  }
  const set = new Set<number>();
  for (const rec of best.values()) for (const i of rec.index) if (i >= 0) set.add(i);
  return Uint32Array.from([...set].sort((a, b) => a - b));
}

/**
 * The corners of the rat's proxy box (9 cm wide, 12 cm tall with the ears, 23 cm long with the rump: the box
 * `region('ratScreen')` projects and the verify subtitle check reads) for feet at `feet` facing `yaw`. Local +z is the
 * rat's forward, which maps to (sin yaw, cos yaw).
 */
export function ratBoxCorners(feet: readonly [number, number, number], yaw: number): Array<[number, number, number]> {
  const [fx, fy, fz] = feet;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const out: Array<[number, number, number]> = [];
  for (const lx of [-0.045, 0.045]) for (const ly of [0, 0.12]) for (const lz of [-0.13, 0.1]) out.push([fx + lx * cos + lz * sin, fy + ly, fz - lx * sin + lz * cos]);
  return out;
}

export interface RatScreenRect extends Rect {
  /** False when a point is behind the camera (the box is then not meaningful). */
  visible: boolean;
}

/** P2-169: hull indices per body shape (`RatModel.shapeKey`): every region load makes a new rat of the same look. */
const hullCache = new WeakMap<object, Uint32Array>();

/** Projects the chosen body points of a skinned rat into CSS pixels. */
export class RatBodyBox {
  private readonly indices: Uint32Array;
  private readonly v = new THREE.Vector3();
  private readonly cv = new THREE.Vector3();

  /**
   * `shapeKey` (optional): what the geometry was made from, so models of one look share the hull (6 ms per 26k vertex body,
   * which ran in the swap frame of every region load).
   */
  constructor(
    private readonly mesh: THREE.SkinnedMesh,
    shapeKey?: object,
  ) {
    const cached = shapeKey ? hullCache.get(shapeKey) : undefined;
    this.indices = cached ?? ratHullIndices(mesh.geometry);
    if (shapeKey && !cached) hullCache.set(shapeKey, this.indices);
  }

  get pointCount(): number {
    return this.indices.length;
  }

  /**
   * The body's screen box for `camera` (matrices current) on a `w` x `h` CSS px view. Call `refresh(root)` first in a frame
   * where the pose changed since the last render (the bone matrices the renderer uploads are the ones read here).
   */
  screenRect(camera: THREE.Camera, w: number, h: number): RatScreenRect | null {
    if (this.indices.length === 0) return null;
    const mw = this.mesh.matrixWorld;
    const inv = camera.matrixWorldInverse;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let visible = true;
    const v = this.v;
    for (const i of this.indices) {
      skinnedVertex(this.mesh, i, v);
      v.applyMatrix4(mw);
      if (this.cv.copy(v).applyMatrix4(inv).z > -1e-3) visible = false;
      v.project(camera);
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      if (sx < x0) x0 = sx;
      if (sx > x1) x1 = sx;
      if (sy < y0) y0 = sy;
      if (sy > y1) y1 = sy;
    }
    return { x0, y0, x1, y1, visible };
  }

  /** Brings the bone matrices up to date with the pose set this frame (world matrices of `root`, then the skeleton). */
  refresh(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    this.mesh.skeleton.update();
  }
}

/** P4-084: whole body hull indices (tail included) per geometry. */
const silhouetteCache = new WeakMap<THREE.BufferGeometry, Uint32Array>();

/**
 * P4-084: world points that bound a skinned rat as drawn now, rump and tail included (the talk two-shot keeps the whole
 * rat out from under the HUD). The pose is brought up to date first (`root` world matrices, then `skeleton.update()`: the
 * bone matrices of the last render would lag a pose set this step). A few hundred points; the hull is built once per
 * geometry (about 6 ms for a 26k vertex body).
 */
export function skinnedBodyPoints(mesh: THREE.SkinnedMesh, root: THREE.Object3D = mesh): Array<[number, number, number]> {
  let idx = silhouetteCache.get(mesh.geometry);
  if (!idx) {
    idx = ratHullIndices(mesh.geometry, true);
    silhouetteCache.set(mesh.geometry, idx);
  }
  root.updateMatrixWorld(true);
  mesh.skeleton.update();
  const v = new THREE.Vector3();
  const mw = mesh.matrixWorld;
  const out: Array<[number, number, number]> = [];
  for (const i of idx) {
    skinnedVertex(mesh, i, v);
    v.applyMatrix4(mw);
    out.push([v.x, v.y, v.z]);
  }
  return out;
}

/** P4-084: the first skinned rat body under `o` (an actor's group), or null. */
export function findSkinnedBody(o: THREE.Object3D): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  o.traverse((c) => {
    const m = c as THREE.SkinnedMesh;
    if (!found && m.isSkinnedMesh && m.visible) found = m;
  });
  return found;
}
