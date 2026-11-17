import * as THREE from 'three';
import { assets } from '../../../assets/registry';
import type { ImageId } from '../../../assets/ids.generated';

/**
 * P7-215: the harbor's painted skyline over the sea (render only: nothing here reaches the light gem, the bake or a collider).
 * `backdrop_harbor_night_storm` stands behind the typhoon night (M44, M46), `backdrop_harbor_day_rain` behind the grey day rain (M42);
 * a night with no storm and a day without rain have none. The art is one arc of a cylinder round the camera, centred on the sea
 * (north), so it never parallaxes. Its horizon sits at the sea's level, its sides and its cloudy top fade out (the sky dome and the
 * fog close the rest), and the storm's flash lifts it like the dome. Until the file is delivered there is no band: the dome stays.
 * P7-317: a clear day wears the city's day painting (`backdrop_city_day`: the bay, the far towers and hills under broken cloud), so
 * the sky through the warehouse door is not a plain gradient; its waterline sits a little higher in the art (`BAND.horizon.clear`).
 */
export const HARBOR_BACKDROPS = {
  night: 'backdrop_harbor_night_storm',
  day: 'backdrop_harbor_day_rain',
  clear: 'backdrop_city_day',
} as const;

/** The band: radius, the arc it covers (rad, centred north) and the art's size and its horizon's place (0 top to 1 bottom). */
/** Decoded this wide (px): the full 2560 px art costs 22 MB of GPU memory, over the harbor's 256 MB budget; a far hazy skyline needs no more. */
export const BACKDROP_WIDTH = 1280;

export const BAND = { radius: 95, arc: (120 * Math.PI) / 180, aspect: 2560 / 1707, horizon: { night: 0.6, day: 0.58, clear: 0.54 } } as const;

/** The backdrop a harbor variant wears, or null (pure). */
export function harborBackdropId(variant: { time?: string; weather?: string }): string | null {
  const stormy = variant.weather === 'storm';
  if (variant.time === 'day') return variant.weather === 'rain' || stormy ? HARBOR_BACKDROPS.day : variant.weather === 'clear' || !variant.weather ? HARBOR_BACKDROPS.clear : null;
  return stormy ? HARBOR_BACKDROPS.night : null;
}

/** Coverage mask: opaque in the middle, fading at the sides and the cloudy top (u across, v from the top). */
function maskTexture(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      // P7-317: v from the top. A DataTexture's row 0 is uv.y 0, the cylinder's foot (its top is uv.y 1): the top fade sat under
      // the sea and the band's top was a hard arc against the dome.
      const v = 1 - y / (h - 1);
      const side = Math.min(1, Math.min(u, 1 - u) / 0.16);
      // P7-317: a smooth, longer fade at the top (a linear 0.3 left a hard arc against the dome's blue through the door by day).
      const tv = Math.min(1, v / 0.42);
      const top = tv * tv * (3 - 2 * tv);
      const a = Math.round(255 * Math.min(side, top));
      const i = (y * w + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = a;
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export class HarborBackdrop {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly geo: THREE.CylinderGeometry;
  private readonly mask: THREE.DataTexture;

  /** null when the variant has no backdrop or its file is not delivered. */
  static create(root: THREE.Object3D, variant: { time?: string; weather?: string }, gain: number, seaY: number): HarborBackdrop | null {
    const id = harborBackdropId(variant);
    const horizon = id === HARBOR_BACKDROPS.night ? BAND.horizon.night : id === HARBOR_BACKDROPS.clear ? BAND.horizon.clear : BAND.horizon.day;
    return id && assets.hasFile(id as ImageId) ? new HarborBackdrop(root, id, horizon, gain, seaY) : null;
  }

  private constructor(root: THREE.Object3D, private readonly id: string, horizon: number, private readonly gain: number, seaY: number) {
    this.mask = maskTexture();
    this.mat = new THREE.MeshBasicMaterial({ map: assets.getScaledTexture(id as ImageId, BACKDROP_WIDTH), alphaMap: this.mask, transparent: true, depthWrite: false, fog: false, toneMapped: true });
    this.mat.name = 'harbor_backdrop';
    this.mat.userData['noOccluderDither'] = true;
    const len = BAND.radius * BAND.arc;
    const height = len / BAND.aspect;
    // Three's cylinder has theta 0 at +z (north) and grows toward +x: centre the arc on it.
    this.geo = new THREE.CylinderGeometry(BAND.radius, BAND.radius, height, 48, 1, true, -BAND.arc / 2, BAND.arc);
    // The cylinder's outside faces away from the camera at its centre: flip to the inside, with u running left to right as seen.
    const uv = this.geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this.mat.side = THREE.BackSide;
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'harbor_backdrop';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -8;
    this.mesh.userData['reflectCard'] = false;
    this.mesh.userData['yOffset'] = seaY + height * (horizon - 0.5);
    root.add(this.mesh);
  }

  update(camera: THREE.Vector3 | null, flash: number): void {
    const off = this.mesh.userData['yOffset'] as number;
    if (camera) this.mesh.position.set(camera.x, off, camera.z);
    else this.mesh.position.y = off;
    this.mat.color.setScalar(1 + this.gain * flash);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.mask.dispose();
    assets.releaseScaledTexture(this.id as ImageId, BACKDROP_WIDTH);
  }
}
