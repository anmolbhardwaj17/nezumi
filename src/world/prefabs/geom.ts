import * as THREE from 'three';
import { getTexture, releaseTexture } from '../../assets/registry';
import type { TextureId } from '../../assets/ids.generated';
import { makeWettable, type WetSpec } from '../../render/materials';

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

export interface SurfaceOpts {
  texture?: TextureId;
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  wet?: boolean | Partial<WetSpec>;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  /** Tint multiplied with the texture. */
  tint?: THREE.ColorRepresentation;
}

/** Collects textures acquired from the registry so a region can release them in `dispose`. */
export class SurfaceKit {
  private readonly ids: TextureId[] = [];
  readonly materials: THREE.Material[] = [];

  surface(o: SurfaceOpts): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: o.tint ?? o.color ?? 0xffffff,
      roughness: o.roughness ?? 0.85,
      metalness: o.metalness ?? 0,
      emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.emissiveIntensity ?? 1,
    });
    if (o.texture) {
      mat.map = getTexture(o.texture);
      this.ids.push(o.texture);
    }
    if (o.wet) makeWettable(mat, o.wet === true ? {} : o.wet);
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
    this.materials.length = 0;
    this.ids.length = 0;
  }
}
