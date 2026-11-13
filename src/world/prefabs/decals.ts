import * as THREE from 'three';
import { assets, getTexture, releaseTexture } from '../../assets/registry';
import { decalFor } from '../../data/materials';
import type { ImageId } from '../../assets/ids.generated';
import type { V3 } from './parts';
import { makeWettable } from '../../render/materials';
import { WET_FILM_FOG, WET_FILM_OUTPUT, wetFilmBlend } from '../../render/puddle';

export interface DecalPlacement {
  /** A decal id (decal_receipt_crumpled). Its real size comes from src/data/materials.json. */
  id: string;
  pos: V3;
  yaw: number;
  /** Multiplies the table size. */
  scale?: number;
  /** `ground` lies flat facing up; `wall` stands on the yaw direction (a plane facing +z turned by yaw). */
  orient?: 'ground' | 'wall';
  /** Wall decals only: turn in the wall's plane (rad, counter clockwise seen from the front), e.g. a streak made vertical. */
  roll?: number;
  /** Multiplies the art's colour instead of the table brightness (0xRRGGBB), e.g. a rust drip toned down to a dark water stain. */
  tint?: number;
  /** 0..1, fades the whole decal. Placements with their own tint or opacity batch separately. */
  opacity?: number;
  /** P6-048: multiplies the art's colour above 1 (dark mud prints lifted to read on a dark wet floor); batches separately. */
  brightness?: number;
}

/**
 * Delivered decal art (receipts, butts, grime, rings) as instanced quads, one draw call per decal id and cell.
 * Ground decals sit 1.5 mm above their surface and never write depth, so they cannot z-fight and stay soft.
 */
/** Decal material from the table entry (roughness, brightness); shared by the batch and the art bench so they look the same. */
export function makeDecalMaterial(id: string, map: THREE.Texture): THREE.MeshStandardMaterial {
  const spec = decalFor(id);
  if (spec?.wet) return makeWetDecalMaterial(map);
  const mat = new THREE.MeshStandardMaterial({ map, color: new THREE.Color().setScalar(spec?.brightness ?? 1), transparent: true, roughness: spec?.roughness ?? 0.85, metalness: 0, depthWrite: false });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  return mat;
}

/** P4-049: the most a wet decal darkens the floor under it (its art's alpha shapes it, softened). */
export const WET_DECAL_COVER = 0.5;

/**
 * P4-049: a water decal (`wet` in the table) as a wet film: the art's alpha, read from a blurrier mip and eased, shapes a
 * patch where the floor is darker (premultiplied, `wetFilmBlend`) and glossy (low roughness, the region's environment
 * through `makeWettable`, the lamps' highlights). The painted colour is never drawn.
 */
function makeWetDecalMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map, color: 0x06080a, roughness: 0.12, metalness: 0, opacity: WET_DECAL_COVER });
  wetFilmBlend(mat);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  makeWettable(mat, { dryRoughness: 0.12, wetRoughness: 0.1, darken: 1, envBoost: 1 });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          float wetEdge = smoothstep(0.08, 0.8, texture2D(map, vMapUv, 1.5).a);
        #else
          float wetEdge = 1.0;
        #endif
        diffuseColor.a *= wetEdge;`,
      )
      .replace('#include <opaque_fragment>', WET_FILM_OUTPUT)
      .replace('#include <fog_fragment>', WET_FILM_FOG);
  };
  mat.customProgramCacheKey = () => 'wetFilmDecal';
  return mat;
}

export class DecalBatch {
  private readonly items: DecalPlacement[] = [];
  constructor(private readonly cell = 10, private readonly origin: readonly [number, number] = [0, 0]) {}

  add(p: DecalPlacement): this {
    this.items.push(p);
    return this;
  }

  addAll(list: readonly DecalPlacement[]): this {
    for (const p of list) this.add(p);
    return this;
  }

  get count(): number {
    return this.items.length;
  }

  build(): { group: THREE.Group; meshes: number; dispose(): void } {
    const group = new THREE.Group();
    group.name = 'decals';
    const mats: THREE.Material[] = [];
    const ids: string[] = [];
    let geo: THREE.PlaneGeometry | null = null;
    const byKey = new Map<string, DecalPlacement[]>();
    for (const p of this.items) {
      const look = p.tint === undefined && p.opacity === undefined && p.brightness === undefined ? '' : `${p.tint ?? ''}/${p.opacity ?? ''}/${p.brightness ?? ''}`;
      const k = `${p.id}|${look}|${Math.floor((p.pos[0] - this.origin[0]) / this.cell)},${Math.floor((p.pos[2] - this.origin[1]) / this.cell)}`;
      const list = byKey.get(k) ?? [];
      list.push(p);
      byKey.set(k, list);
    }
    const texMats = new Map<string, THREE.MeshStandardMaterial>();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    let meshes = 0;
    for (const [key, list] of byKey) {
      const id = key.slice(0, key.indexOf('|'));
      const look = key.slice(id.length + 1, key.lastIndexOf('|'));
      const matKey = `${id}|${look}`;
      let mat = texMats.get(matKey);
      if (!mat) {
        const width = decalFor(id)?.width;
        mat = makeDecalMaterial(id, width ? assets.getScaledTexture(id as ImageId, width) : getTexture(id as ImageId));
        mat.name = `decal_${id}`;
        const first = list[0] as DecalPlacement;
        const wet = decalFor(id)?.wet === true;
        if (first.tint !== undefined && !wet) mat.color.setHex(first.tint);
        if (first.opacity !== undefined) mat.opacity = wet ? WET_DECAL_COVER * first.opacity : first.opacity;
        if (first.brightness !== undefined && !wet) mat.color.multiplyScalar(first.brightness);
        texMats.set(matKey, mat);
        mats.push(mat);
        ids.push(id);
      }
      geo ??= new THREE.PlaneGeometry(1, 1);
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const size = decalFor(id)?.size ?? 0.3;
      list.forEach((p, i) => {
        const s = size * (p.scale ?? 1);
        if ((p.orient ?? 'ground') === 'ground') q.setFromEuler(e.set(-Math.PI / 2, 0, p.yaw, 'YXZ'));
        else q.setFromEuler(e.set(0, p.yaw, p.roll ?? 0, 'YXZ'));
        m.compose(new THREE.Vector3(p.pos[0], p.pos[1] + ((p.orient ?? 'ground') === 'ground' ? 0.0015 : 0), p.pos[2]), q, new THREE.Vector3(s, s, 1));
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.name = `decal:${id}:x${list.length}`;
      group.add(mesh);
      meshes++;
    }
    return {
      group,
      meshes,
      dispose: () => {
        geo?.dispose();
        mats.forEach((x) => x.dispose());
        ids.forEach((id) => {
          const width = decalFor(id)?.width;
          if (width) assets.releaseScaledTexture(id as ImageId, width);
          else releaseTexture(id as ImageId);
        });
      },
    };
  }
}
