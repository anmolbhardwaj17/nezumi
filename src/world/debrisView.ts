import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEBRIS, DEBRIS_KINDS, type DebrisLive } from '../systems/debris';
import type { DebrisKind } from '../systems/gusts';
import { skipInReflections } from '../render/puddle';
import { PropKit } from './prefabs/propKit';

/**
 * P6-023: the flying debris' draws: one instanced mesh per kind (at most 4 draw calls, nothing in the shadow pass, none in
 * reflections), `DEBRIS.maxAir` instances each. Bucket, crate lid and can are the library's own props merged into one
 * surface; the tarp is a torn, creased sheet built here. A mesh draws only while a piece of its kind flies; each keeps one
 * zero size instance for its first frames so the load's warm up compiles the program. Tumble comes from the region clock and
 * the piece's seed, so a held sim holds it and shots repeat.
 */
export const DEBRIS_VIEW = {
  /** Tumble rate (rad/s) at the seed's top end. */
  spin: { bucket: 7, crate_lid: 9, tarp: 5, can: 16 } as Record<DebrisKind, number>,
  /** A side to side and up and down flutter (m and Hz), widest on the tarp. */
  flutter: { bucket: 0.02, crate_lid: 0.04, tarp: 0.07, can: 0.015 } as Record<DebrisKind, number>,
  warmFrames: 3,
  /** The share of its albedo a piece always shows. */
  ambient: 0.3,
} as const;

const PREFAB: Record<Exclude<DebrisKind, 'tarp'>, string> = { bucket: 'bucket', crate_lid: 'raft_crate_lid', can: 'can_drink' };

/** A blue tarp 0.7 by 0.5 m: a creased, torn sheet with brass eyelets on one hem. */
function tarpGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.7, 0.5, 14, 10);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const blue = new THREE.Color(0x4a94de);
  const worn = new THREE.Color(0x35719f);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // The sheet snaps in the wind: long folds across it, a curl on the leading hem, the far corner torn in.
    const fold = Math.sin(x * 9 + z * 2.5) * 0.045 + Math.sin(x * 21 - z * 7) * 0.014;
    const curl = (x / 0.35) * (x / 0.35) * 0.06;
    const tear = x > 0.2 && z > 0.12 ? (x - 0.2) * 0.5 : 0;
    pos.setXYZ(i, x - tear, fold + curl, z - tear);
    c.copy(blue).lerp(worn, 0.5 + 0.5 * Math.sin(x * 9 + z * 2.5));
    const hem = Math.abs(z) > 0.235 ? 0.72 : 1;
    col[i * 3] = c.r * hem;
    col[i * 3 + 1] = c.g * hem;
    col[i * 3 + 2] = c.b * hem;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A prop's surfaces merged into one geometry, centred on its middle. */
function propGeometry(kit: PropKit, id: string): THREE.BufferGeometry {
  const list = [...kit.prefab(id).geos.values()].map((g) => {
    const out = g.clone();
    for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color' && name !== 'uv') out.deleteAttribute(name);
    if (!out.index) return out;
    const flat = out.toNonIndexed();
    out.dispose();
    return flat;
  });
  const merged = list.length === 1 ? (list[0] as THREE.BufferGeometry) : (mergeGeometries(list, false) as THREE.BufferGeometry);
  if (list.length > 1) for (const g of list) g.dispose();
  merged.computeBoundingBox();
  const b = merged.boundingBox as THREE.Box3;
  const c = b.getCenter(new THREE.Vector3());
  merged.translate(-c.x, -c.y, -c.z);
  return merged;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class DebrisView {
  private readonly meshes = new Map<DebrisKind, THREE.InstancedMesh>();
  private readonly mat: THREE.MeshStandardMaterial;
  private warm: number = DEBRIS_VIEW.warmFrames;
  /** Debug: instances drawn last frame per kind, and meshes drawn. */
  drawn = { pieces: 0, meshes: 0 };

  constructor(root: THREE.Object3D) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
    this.mat.name = 'debris';
    // A floor of its own colour: a piece has no bake or probe, and its shaded side must not read as a black hole in the storm.
    this.mat.onBeforeCompile = (shader): void => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ${DEBRIS_VIEW.ambient.toFixed(2)};`);
    };
    this.mat.customProgramCacheKey = (): string => 'debris_ambient';
    const kit = new PropKit();
    for (const kind of DEBRIS_KINDS) {
      const geo = kind === 'tarp' ? tarpGeometry() : propGeometry(kit, PREFAB[kind]);
      const mesh = new THREE.InstancedMesh(geo, this.mat, DEBRIS.maxAir);
      mesh.name = `debris_${kind}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.count = 1;
      mesh.setMatrixAt(0, ZERO);
      skipInReflections(mesh);
      root.add(mesh);
      this.meshes.set(kind, mesh);
    }
    kit.dispose();
  }

  /** Writes the pieces in the air for region clock `clock`. */
  update(live: readonly DebrisLive[], clock: number): void {
    if (this.warm > 0) this.warm--;
    let pieces = 0;
    let shown = 0;
    for (const [kind, mesh] of this.meshes) {
      let n = 0;
      for (const l of live) {
        const p = l.piece;
        if (p.kind !== kind || !l.flying) continue;
        const t = clock - p.launch;
        const rate = DEBRIS_VIEW.spin[kind];
        _e.set(p.spin[0] * 6.28 + t * rate * (0.5 + p.spin[1] * 0.5), p.spin[1] * 6.28 + t * rate * 0.4, p.spin[2] * 6.28 + t * rate * (0.3 + p.spin[2] * 0.7));
        _q.setFromEuler(_e);
        const fl = DEBRIS_VIEW.flutter[kind];
        const lat = Math.sin(t * 7 + p.spin[0] * 40) * fl;
        _p.set(l.pos[0] - p.dir[1] * lat, l.pos[1] + Math.sin(t * 9 + p.spin[1] * 40) * fl * 0.5, l.pos[2] + p.dir[0] * lat);
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(n++, _m);
      }
      if (n === 0 && this.warm > 0) {
        mesh.setMatrixAt(0, ZERO);
        mesh.count = 1;
        mesh.visible = true;
      } else {
        mesh.count = n;
        mesh.visible = n > 0;
      }
      if (n > 0 || this.warm > 0) mesh.instanceMatrix.needsUpdate = true;
      pieces += n;
      if (n > 0) shown++;
    }
    this.drawn = { pieces, meshes: shown };
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.meshes.clear();
    this.mat.dispose();
  }
}
