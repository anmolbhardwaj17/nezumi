import * as THREE from 'three';

/**
 * P7-234 prop audit (debug only): what one prop costs the browser, measured from the scene graph inside a world box.
 *
 * Region props are merged per surface with everything near them, so a prop has no mesh of its own. `propCost` counts
 * the triangles whose centroid lies in the box (an instanced copy counts whole when its bounding sphere centre does),
 * the draws that would carry them (one per mesh and material group touched; shadow draws for casters), the distinct
 * materials and the distinct textures those materials sample (bytes at RGBA8 with mips). Skinned meshes (actors, the
 * rat) are skipped: they are not props. Invisible objects are skipped.
 */
export interface PropBox {
  min: [number, number, number];
  max: [number, number, number];
}

export interface PropTexture {
  name: string;
  w: number;
  h: number;
  mb: number;
}

export interface PropCost {
  triangles: number;
  draws: number;
  shadowDraws: number;
  materials: number;
  materialNames: string[];
  textures: PropTexture[];
  textureMB: number;
  /** Meshes touched (labels), most triangles first, at most 12. */
  meshes: Array<{ label: string; triangles: number; instanced: boolean; draws?: number; mats?: string[] }>;
}

const MAP_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'lightMap', 'bumpMap', 'displacementMap', 'specularMap'] as const;

/** Bytes of one texture on the GPU, RGBA8, plus a third for mips when it has them. */
export function textureBytes(t: THREE.Texture): { w: number; h: number; bytes: number } {
  const img = t.image as { width?: number; height?: number; depth?: number } | null | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  const d = img?.depth && img.depth > 1 ? img.depth : 1;
  const mips = t.generateMipmaps && t.minFilter !== THREE.NearestFilter && t.minFilter !== THREE.LinearFilter ? 4 / 3 : 1;
  return { w, h, bytes: Math.round(w * h * d * 4 * mips) };
}

/** The textures a material samples (uniform textures of shader materials too). */
export function texturesOf(m: THREE.Material): THREE.Texture[] {
  const out: THREE.Texture[] = [];
  const rec = m as unknown as Record<string, unknown>;
  for (const k of MAP_KEYS) {
    const t = rec[k];
    if (t && (t as THREE.Texture).isTexture) out.push(t as THREE.Texture);
  }
  const uniforms = (m as THREE.ShaderMaterial).uniforms;
  if (uniforms) for (const u of Object.values(uniforms)) if (u && (u.value as THREE.Texture | undefined)?.isTexture) out.push(u.value as THREE.Texture);
  return out;
}

const inBox = (b: PropBox, x: number, y: number, z: number): boolean => x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2];

const labelOf = (o: THREE.Object3D): string => {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
  return names.reverse().join('/') || o.type;
};

/** World box of an object, or null when it has no geometry. */
function worldBounds(o: THREE.Mesh): THREE.Box3 | null {
  const g = o.geometry;
  if (!g) return null;
  if ((o as THREE.InstancedMesh).isInstancedMesh) {
    const im = o as THREE.InstancedMesh;
    if (!im.boundingBox) im.computeBoundingBox();
    return im.boundingBox ? im.boundingBox.clone().applyMatrix4(o.matrixWorld) : null;
  }
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox ? g.boundingBox.clone().applyMatrix4(o.matrixWorld) : null;
}

/** True when the box and the object's world bounds overlap (cheap pre-test, also used to hide what is far). */
export function touchesBox(o: THREE.Object3D, box: PropBox): boolean {
  const m = o as THREE.Mesh;
  if (!m.isMesh) return false;
  const wb = worldBounds(m);
  if (!wb) return false;
  return wb.max.x >= box.min[0] && wb.min.x <= box.max[0] && wb.max.y >= box.min[1] && wb.min.y <= box.max[1] && wb.max.z >= box.min[2] && wb.min.z <= box.max[2];
}

/** Triangles of a plain mesh whose centroid lies in the box, per material group index (-1 for no groups). */
function trianglesIn(mesh: THREE.Mesh, box: PropBox): Map<number, number> {
  // three draws the groups only for a material array; with one material the whole range is one draw.
  const out = new Map<number, number>();
  const g = mesh.geometry;
  const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return out;
  const idx = g.index;
  const n = idx ? idx.count : pos.count;
  const start = Math.max(0, g.drawRange.start);
  const end = Math.min(n, start + g.drawRange.count);
  const e = mesh.matrixWorld.elements;
  const groups = g.groups.length && Array.isArray(mesh.material) ? g.groups : [{ start: 0, count: n, materialIndex: -1 }];
  const at = (i: number, k: number): number => pos.getComponent(idx ? idx.getX(i) : i, k);
  for (const gr of groups) {
    const s = Math.max(start, gr.start);
    const t = Math.min(end, gr.start + gr.count);
    let c = 0;
    for (let i = s; i + 2 < t; i += 3) {
      const lx = (at(i, 0) + at(i + 1, 0) + at(i + 2, 0)) / 3;
      const ly = (at(i, 1) + at(i + 1, 1) + at(i + 2, 1)) / 3;
      const lz = (at(i, 2) + at(i + 1, 2) + at(i + 2, 2)) / 3;
      const x = e[0]! * lx + e[4]! * ly + e[8]! * lz + e[12]!;
      const y = e[1]! * lx + e[5]! * ly + e[9]! * lz + e[13]!;
      const z = e[2]! * lx + e[6]! * ly + e[10]! * lz + e[14]!;
      if (inBox(box, x, y, z)) c++;
    }
    if (c) out.set(gr.materialIndex ?? -1, c);
  }
  return out;
}

/** The cost of whatever static geometry lies in `box` under `root` (see the module comment). */
export function propCost(root: THREE.Object3D, box: PropBox): PropCost {
  root.updateMatrixWorld(true);
  let triangles = 0;
  let draws = 0;
  let shadowDraws = 0;
  const mats = new Set<THREE.Material>();
  const meshes: PropCost['meshes'] = [];
  const centre = new THREE.Vector3();
  const im4 = new THREE.Matrix4();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!touchesBox(mesh, box)) return;
    const matOf = (i: number): THREE.Material | undefined => (Array.isArray(mesh.material) ? mesh.material[i < 0 ? 0 : i] : mesh.material);
    let tris = 0;
    const draws0 = draws;
    const instanced = !!(mesh as THREE.InstancedMesh).isInstancedMesh;
    if (instanced) {
      const im = mesh as THREE.InstancedMesh;
      const g = im.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const per = Math.round(Math.min(g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0), g.drawRange.count) / 3);
      let copies = 0;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, im4);
        centre.copy(g.boundingSphere?.center ?? centre.set(0, 0, 0)).applyMatrix4(im4).applyMatrix4(im.matrixWorld);
        if (inBox(box, centre.x, centre.y, centre.z)) copies++;
      }
      if (!copies) return;
      tris = per * copies;
      const m = matOf(-1);
      if (m) mats.add(m);
      draws++;
      if (mesh.castShadow) shadowDraws++;
    } else {
      const per = trianglesIn(mesh, box);
      for (const [gi, c] of per) {
        tris += c;
        const m = matOf(gi);
        if (m) mats.add(m);
        draws++;
        if (mesh.castShadow) shadowDraws++;
      }
    }
    if (!tris) return;
    triangles += tris;
    // P7-270: the draws and material names of each mesh (a merged static mesh draws once per material group).
    const own = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    meshes.push({ label: labelOf(mesh), triangles: tris, instanced, draws: draws - draws0, mats: own.map((m) => m.name || `${m.type}#${(m as THREE.MeshStandardMaterial).color?.getHexString() ?? ''}/${(m as THREE.MeshStandardMaterial).emissive?.getHexString() ?? ''}${(m as THREE.MeshStandardMaterial).emissiveMap ? '+map' : ''}`).slice(0, 4) });
  });
  const texSeen = new Set<THREE.Texture>();
  const textures: PropTexture[] = [];
  for (const m of mats)
    for (const t of texturesOf(m)) {
      if (texSeen.has(t)) continue;
      texSeen.add(t);
      const { w, h, bytes } = textureBytes(t);
      textures.push({ name: t.name || t.constructor.name, w, h, mb: +(bytes / (1024 * 1024)).toFixed(2) });
    }
  meshes.sort((a, b) => b.triangles - a.triangles);
  return {
    triangles,
    draws,
    shadowDraws,
    materials: mats.size,
    materialNames: [...mats].map((m) => m.name || m.type),
    textures,
    textureMB: +textures.reduce((a, t) => a + t.mb, 0).toFixed(2),
    meshes: meshes.slice(0, 40),
  };
}
