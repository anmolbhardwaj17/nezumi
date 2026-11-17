import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { facetAngle, pixelsPerMetre, summarise, triangleTexel, type SurfaceSample, type SurfaceSummary, type V2, type V3 } from './surfaceMetrics';

/**
 * P7-253 surface quality sweep (debug only, its own chunk: loaded by `region('surfaceQuality')`). Casts a grid of screen
 * rays from the current camera through the visible static scene (a `three-mesh-bvh` per geometry, kept per geometry for
 * the next view), and for each first hit measures the texture's texels per screen pixel, stretch, filtering, mips,
 * anisotropy, whether the surface is a flat colour, and how coarse a smooth curve is (`surfaceMetrics.ts`).
 * Skips what is not a surface: skinned actors, points, lines, sprites, additive or nearly invisible films, custom shader FX.
 */

export interface SurfaceQualityOpts {
  /** Grid columns and rows (default 64 x 36). */
  cols?: number;
  rows?: number;
  /** Buffer height the texel numbers are judged at (default: the drawing buffer's). 1080 = Medium on a Retina Mac. */
  heightPx?: number;
}

export interface SurfaceTextureRow {
  name: string;
  w: number;
  h: number;
  mips: boolean;
  minFilter: string;
  magFilter: string;
  anisotropy: number;
  share: number;
}

export interface SurfaceQualityResult extends SurfaceSummary {
  heightPx: number;
  maxAnisotropy: number;
  textures: SurfaceTextureRow[];
}

const bvhs = new WeakMap<THREE.BufferGeometry, MeshBVH | null>();

function bvhOf(g: THREE.BufferGeometry): MeshBVH | null {
  if (bvhs.has(g)) return bvhs.get(g) ?? null;
  let b: MeshBVH | null = null;
  try {
    if (g.getAttribute('position')) b = new MeshBVH(g, { maxLeafSize: 10 });
  } catch {
    b = null;
  }
  bvhs.set(g, b);
  return b;
}

const FILTERS: Record<number, string> = {
  [THREE.NearestFilter]: 'nearest',
  [THREE.LinearFilter]: 'linear',
  [THREE.NearestMipmapNearestFilter]: 'nearest_mip_nearest',
  [THREE.NearestMipmapLinearFilter]: 'nearest_mip_linear',
  [THREE.LinearMipmapNearestFilter]: 'linear_mip_nearest',
  [THREE.LinearMipmapLinearFilter]: 'linear_mip_linear',
};

export const labelOf = (o: THREE.Object3D): string => {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
  return names.reverse().join('/') || o.type;
};

function texSize(t: THREE.Texture): { w: number; h: number } {
  const img = t.image as { width?: number; height?: number } | null | undefined;
  return { w: img?.width ?? 0, h: img?.height ?? 0 };
}

const hasMips = (t: THREE.Texture): boolean =>
  (t.generateMipmaps || t.mipmaps.length > 1) && t.minFilter !== THREE.NearestFilter && t.minFilter !== THREE.LinearFilter;

/** True for a material that is not a surface the sweep judges (films, FX, additive glows). */
export function skipMaterial(m: THREE.Material | undefined): boolean {
  if (!m || !m.visible) return true;
  if (m.blending === THREE.AdditiveBlending) return true;
  if (m.transparent && m.opacity < 0.08) return true;
  if ((m as THREE.ShaderMaterial).isShaderMaterial) return true;
  if (!m.colorWrite) return true;
  return false;
}

/** A lamp face, sign or screen: lit by itself, so a flat colour is the point. */
function glowing(m: THREE.Material): boolean {
  const s = m as THREE.MeshStandardMaterial;
  if (s.emissiveMap) return true;
  if (s.emissive && s.emissive.getHex() !== 0 && (s.emissiveIntensity ?? 1) >= 0.5) return true;
  return !!(m as THREE.MeshBasicMaterial).isMeshBasicMaterial && !(m as THREE.MeshBasicMaterial).map && m.transparent;
}

export interface Candidate {
  mesh: THREE.Mesh;
  bvh: MeshBVH;
  /** World matrix per copy (one for a plain mesh). */
  mats: THREE.Matrix4[];
  inv: THREE.Matrix4[];
  spheres: THREE.Sphere[];
  side: THREE.Side;
}

export function candidates(scene: THREE.Object3D): Candidate[] {
  scene.updateMatrixWorld(true);
  const out: Candidate[] = [];
  const im4 = new THREE.Matrix4();
  scene.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if ((mesh as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return;
    const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (ms.every((m) => skipMaterial(m))) return;
    const g = mesh.geometry;
    if (!g || !g.getAttribute('position')) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const bs = g.boundingSphere;
    if (!bs) return;
    const bvh = bvhOf(g);
    if (!bvh) return;
    const mats: THREE.Matrix4[] = [];
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      const im = mesh as THREE.InstancedMesh;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, im4);
        if (Math.abs(im4.determinant()) < 1e-12) continue;
        mats.push(new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, im4));
      }
    } else mats.push(mesh.matrixWorld.clone());
    if (!mats.length) return;
    const side = ms.some((m) => m.side !== THREE.FrontSide) ? THREE.DoubleSide : THREE.FrontSide;
    out.push({ mesh, bvh, mats, inv: mats.map((m) => m.clone().invert()), spheres: mats.map((m) => bs.clone().applyMatrix4(m)), side });
  });
  return out;
}

/** Measure the current view (see the module comment). */
export function surfaceQuality(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, opts: SurfaceQualityOpts = {}): SurfaceQualityResult {
  const cols = opts.cols ?? 64;
  const rows = opts.rows ?? 36;
  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  const heightPx = opts.heightPx ?? buf.y;
  const scale = heightPx / Math.max(1, buf.y);
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  camera.updateMatrixWorld(true);
  const cands = candidates(scene);
  const ray = new THREE.Raycaster();
  const lray = new THREE.Ray();
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const camDir = camera.getWorldDirection(new THREE.Vector3());
  const samples: SurfaceSample[] = [];
  const texShare = new Map<THREE.Texture, number>();
  const nm = new THREE.Matrix3();
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const N = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const S = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const hitW = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const ndc = new THREE.Vector2(((c + 0.5) / cols) * 2 - 1, 1 - ((r + 0.5) / rows) * 2);
      ray.setFromCamera(ndc, camera);
      let best: { cand: Candidate; copy: number; dist: number; hit: THREE.Intersection } | null = null;
      for (const cand of cands)
        for (let k = 0; k < cand.mats.length; k++) {
          const sp = cand.spheres[k]!;
          if (!ray.ray.intersectsSphere(sp)) continue;
          const dSphere = ray.ray.origin.distanceTo(sp.center) - sp.radius;
          if (best && dSphere > best.dist) continue;
          lray.copy(ray.ray).applyMatrix4(cand.inv[k]!);
          const hit = cand.bvh.raycastFirst(lray, cand.side);
          if (!hit) continue;
          hitW.copy(hit.point).applyMatrix4(cand.mats[k]!);
          const dist = hitW.distanceTo(ray.ray.origin);
          if (dist < camera.near) continue;
          const mi = hit.face?.materialIndex ?? 0;
          const mat = Array.isArray(cand.mesh.material) ? cand.mesh.material[mi] : cand.mesh.material;
          if (skipMaterial(mat)) continue;
          if (!best || dist < best.dist) best = { cand, copy: k, dist, hit: { ...hit, distance: dist } };
        }
      if (!best || !best.hit.face) continue;
      const { cand, copy, hit } = best;
      const face = hit.face!;
      const mesh = cand.mesh;
      const g = mesh.geometry;
      const mat = (Array.isArray(mesh.material) ? mesh.material[face.materialIndex] : mesh.material) as THREE.MeshStandardMaterial;
      const pos = g.getAttribute('position');
      const uvA = g.getAttribute('uv');
      const norA = g.getAttribute('normal');
      const colA = g.getAttribute('color');
      const W = cand.mats[copy]!;
      const ids = [face.a, face.b, face.c];
      for (let i = 0; i < 3; i++) P[i]!.fromBufferAttribute(pos, ids[i]!).applyMatrix4(W);
      nm.getNormalMatrix(W);
      fn.copy(face.normal).applyMatrix3(nm).normalize();
      hitW.copy(hit.point).applyMatrix4(W);
      const toCam = camPos.clone().sub(hitW).normalize();
      let cosV = fn.dot(toCam);
      if (cosV < 0 && mat.side !== THREE.FrontSide) {
        fn.negate();
        cosV = -cosV;
      }
      const viewDeg = (Math.acos(Math.min(1, Math.max(-1, cosV))) * 180) / Math.PI;
      const depth = hitW.clone().sub(camPos).dot(camDir);
      const ppm = pixelsPerMetre(depth, camera.fov, heightPx);
      // The triangle's size on screen (largest corner to corner, buffer px at heightPx).
      for (let i = 0; i < 3; i++) {
        S[i]!.copy(P[i]!).project(camera);
      }
      const halfW = (buf.x * scale) / 2;
      const halfH = heightPx / 2;
      let triPx = 0;
      for (const [i, j] of [
        [0, 1],
        [1, 2],
        [0, 2],
      ] as const)
        triPx = Math.max(triPx, Math.hypot((S[i]!.x - S[j]!.x) * halfW, (S[i]!.y - S[j]!.y) * halfH));
      let facet = 0;
      if (norA) {
        for (let i = 0; i < 3; i++) N[i]!.fromBufferAttribute(norA, ids[i]!);
        facet = facetAngle(N[0]!.toArray() as unknown as V3, N[1]!.toArray() as unknown as V3, N[2]!.toArray() as unknown as V3);
      }
      const map = (mat as { map?: THREE.Texture | null }).map ?? null;
      let tpp: number | null = null;
      let tppMax: number | null = null;
      let stretch: number | null = null;
      let detailed = false;
      if (map && uvA) {
        const { w, h } = texSize(map);
        if (w > 0 && h > 0) {
          const uv = (i: number): V2 => [uvA.getX(ids[i]!), uvA.getY(ids[i]!)];
          const tt = triangleTexel(
            P[0]!.toArray() as unknown as V3,
            P[1]!.toArray() as unknown as V3,
            P[2]!.toArray() as unknown as V3,
            uv(0),
            uv(1),
            uv(2),
            w * Math.abs(map.repeat.x),
            h * Math.abs(map.repeat.y),
          );
          if (tt) {
            tpp = tt.sMin / ppm;
            tppMax = tt.sMax / ppm;
            stretch = tt.stretch;
            // P7-253 near detail (detailTex.ts): inside its fade the finest texels on screen are the detail's.
            const det = mat.userData['detail'] as { detailK: { value: number }; detailFar: { value: number }; detailMap?: { value: THREE.Texture } } | undefined;
            if (det && hitW.distanceTo(camPos) < det.detailFar.value) {
              const dw = det.detailMap ? texSize(det.detailMap.value).w : w;
              detailed = true;
              tpp = Math.max(tpp, (tt.sMin * det.detailK.value * dw) / w / ppm);
            }
          }
        }
        texShare.set(map, (texShare.get(map) ?? 0) + 1);
      }
      const decal = !!(mat.transparent && map && (mat.polygonOffset || !mat.depthWrite));
      const ny = fn.y;
      const painted = !!colA && !map;
      samples.push({
        key: map ? `${map.name || 'canvas'} | ${mat.name || mat.type}` : `${mat.name || mat.type} #${mat.color ? mat.color.getHexString() : '-'} | ${labelOf(mesh)}`,
        label: labelOf(mesh),
        material: mat.name || mat.type,
        texture: map ? map.name || `${map.constructor.name}` : null,
        tpp,
        tppMax,
        stretch,
        nearest: !!map && map.magFilter === THREE.NearestFilter,
        mips: !!map && hasMips(map),
        anisotropy: map ? Math.min(map.anisotropy, maxAnisotropy) : 0,
        viewDeg,
        flat: !map && !colA && !glowing(mat),
        painted,
        decal,
        detailed,
        facetDeg: facet,
        triPx,
        orient: ny > 0.7 ? 'floor' : ny < -0.7 ? 'ceiling' : 'wall',
      });
    }
  const summary = summarise(samples, cols * rows);
  const n = Math.max(1, samples.length);
  const textures: SurfaceTextureRow[] = [...texShare.entries()]
    .map(([t, k]) => {
      const { w, h } = texSize(t);
      return {
        name: t.name || t.constructor.name,
        w,
        h,
        mips: hasMips(t),
        minFilter: FILTERS[t.minFilter] ?? String(t.minFilter),
        magFilter: FILTERS[t.magFilter] ?? String(t.magFilter),
        anisotropy: t.anisotropy,
        share: Math.round((k / n) * 1000) / 1000,
      };
    })
    .sort((a, b) => b.share - a.share);
  return { ...summary, heightPx, maxAnisotropy, textures };
}
