import * as THREE from 'three';
import { assets, getNormalTexture, getTexture, hasPackedRoughness, releaseTexture } from '../../assets/registry';
import type { TextureId } from '../../assets/ids.generated';
import { makeWettable, type WetSpec } from '../../render/materials';
import { usePackedRoughness } from '../../render/roughness';
import { grainRepeats, useDetail } from '../../render/detailTex';
import { detailOn } from '../../render/textureQuality';
import { DEFAULT_NORMAL_SCALE, materialFor, roughnessSpec, tileMeters, wetSpecFor } from '../../data/materials';
import { makeDecalMaterial } from './decals';
import type { ImageId } from '../../assets/ids.generated';

/** Meters per texture repeat for a texture id, from src/data/materials.json. Use it for every tiledBox and tiledPlane. */
export const tileOf = (id: TextureId): number => tileMeters(id);

/** Scales a geometry's UVs so one texture tile spans `tileMeters` of world surface (box faces use their own size). */
export function tileBoxUVs(geo: THREE.BoxGeometry, w: number, h: number, d: number, tileMeters: number): THREE.BoxGeometry {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; each face has 4 vertices.
  const faceSize: Array<[number, number]> = [
    [d, h], [d, h], [w, d], [w, d], [w, h], [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = faceSize[f] ?? [1, 1];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * (fw / tileMeters), uv.getY(i) * (fh / tileMeters));
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export function tiledBox(w: number, h: number, d: number, tileMeters: number): THREE.BoxGeometry {
  return tileBoxUVs(new THREE.BoxGeometry(w, h, d), w, h, d, tileMeters);
}

export function tiledPlane(w: number, h: number, tileMeters: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / tileMeters), uv.getY(i) * (h / tileMeters));
  uv.needsUpdate = true;
  return g;
}

/**
 * P7-299: world planar UVs for a non indexed geometry with no useful UVs (a `bevelBoxGeometry`): each triangle is projected
 * on the axis plane its face normal points along most (x faces take (z, y), y faces (x, z), z faces (x, y)), one texture
 * tile per `tileMeters`. Call it after the geometry is placed (the UVs follow world position).
 */
export function planarUv(geo: THREE.BufferGeometry, tileMeters: number): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t + 2 < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t);
    b.fromBufferAttribute(pos, t + 1);
    c.fromBufferAttribute(pos, t + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c;
      const [u, v] = ay >= ax && ay >= az ? [p.x, p.z] : ax >= az ? [p.z, p.y] : [p.x, p.y];
      uv[(t + k) * 2] = u / tileMeters;
      uv[(t + k) * 2 + 1] = v / tileMeters;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Meters per texture repeat of a material made by `SurfaceKit.surface` (plain colour materials get `fallback`). */
export const tileForMaterial = (mat: THREE.Material, fallback = 0.5): number => (mat.userData['tileMeters'] as number | undefined) ?? fallback;

export interface SurfaceOpts {
  /** A texture id. Roughness, metalness, wetness and the normal map default to the entry in src/data/materials.json. */
  texture?: TextureId;
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  /** Rain behaviour. Default: the table entry for `texture`. `false` keeps the surface dry (indoor regions); an object overrides parts. */
  wet?: boolean | Partial<WetSpec>;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  /** Tint multiplied with the texture. */
  tint?: THREE.ColorRepresentation;
  /** Normal map strength for this one material; default: the texture's `normalScale` in materials.json. */
  normalScale?: number;
  /**
   * P7-213: decode the texture's colour map at this width (px) as its own scaled registry entry, with no normal map: about
   * 1.4 MB at 512 px instead of ~11 MB for a full texture and its normal, for regions near their GPU texture budget.
   */
  width?: number;
}

/** Collects textures acquired from the registry so a region can release them in `dispose`. */
export class SurfaceKit {
  private readonly ids: TextureId[] = [];
  private readonly scaled: Array<[TextureId, number]> = [];
  readonly materials: THREE.Material[] = [];

  surface(o: SurfaceOpts): THREE.MeshStandardMaterial {
    const spec = o.texture ? materialFor(o.texture) : null;
    const mat = new THREE.MeshStandardMaterial({
      color: o.tint ?? o.color ?? 0xffffff,
      roughness: o.roughness ?? spec?.roughness ?? 0.85,
      metalness: o.metalness ?? spec?.metalness ?? 0,
      emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.emissiveIntensity ?? 1,
    });
    if (o.texture && o.width !== undefined) {
      mat.map = assets.getScaledTexture(o.texture, o.width);
      this.scaled.push([o.texture, o.width]);
      mat.userData['tileMeters'] = tileMeters(o.texture);
    } else if (o.texture) {
      mat.map = getTexture(o.texture);
      this.ids.push(o.texture);
      mat.userData['tileMeters'] = tileMeters(o.texture);
      // P2B-008: the normal map's alpha is the roughness field (ingested files and placeholders alike).
      const normal = getNormalTexture(o.texture, roughnessSpec(o.texture));
      if (normal) {
        mat.normalMap = normal;
        const n = o.normalScale ?? spec?.normalScale ?? DEFAULT_NORMAL_SCALE;
        mat.normalScale.set(n, n);
      }
    }
    const table = o.texture ? wetSpecFor(o.texture) : null;
    let wet: Partial<WetSpec> | null;
    if (o.wet === false) wet = null;
    else if (o.wet === undefined) wet = table;
    else if (o.wet === true) wet = table ?? {};
    else wet = { ...table, ...o.wet };
    if (wet) makeWettable(mat, wet);
    if (o.texture && mat.normalMap && hasPackedRoughness(o.texture)) usePackedRoughness(mat, spec?.roughness ?? mat.roughness);
    // P7-253: near detail on grainy floors and walls (materials.json `detail`), Medium and High.
    if (o.texture && spec?.detail && detailOn()) {
      const d = spec.detail === true ? {} : spec.detail;
      useDetail(mat, (d.source === 'grain' || d.source === 'wood') && d.k === undefined ? { ...d, k: grainRepeats(tileMeters(o.texture), o.width ?? 1024) } : d);
    }
    this.materials.push(mat);
    return mat;
  }

  /** P7-213: acquires an image as a plain map (a decal's art on a solid part); released with the kit. */
  image(id: ImageId): THREE.Texture {
    this.ids.push(id as TextureId);
    return getTexture(id);
  }

  /** P7-213: a decal's material (`makeDecalMaterial`) for a quad a region places itself (on a moving van, say); released with the kit. */
  decal(id: ImageId): THREE.MeshStandardMaterial {
    const mat = makeDecalMaterial(id, getTexture(id));
    this.ids.push(id as TextureId);
    this.materials.push(mat);
    return mat;
  }

  track<M extends THREE.Material>(m: M): M {
    this.materials.push(m);
    return m;
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    for (const id of this.ids) releaseTexture(id);
    for (const [id, w] of this.scaled) assets.releaseScaledTexture(id, w);
    this.materials.length = 0;
    this.ids.length = 0;
    this.scaled.length = 0;
  }
}
