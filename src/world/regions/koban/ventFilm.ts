// A vent's glow film (P5-017): a one sided additive quad at a wall hole's outer face, so the light beyond reads as a bright
// opening from the alley. It fades out as the camera comes near (the follow camera trails the rat into the hole and would
// otherwise look through the film at point blank: a full screen whiteout, attempt 1) and is culled once the camera is
// past it (one sided, facing out). Its own material, not batched: the gain changes per frame (a uniform, no recompile).
import * as THREE from 'three';

/** Camera distance (m) where the film is gone (`near`) and where it is at full gain (`far`). */
export const VENT_FILM_FADE = { near: 0.7, far: 1.6 } as const;

/** The film's gain (0..1) for a camera `d` metres from its centre: a smoothstep from `near` to `far`. */
export function ventFilmGain(d: number, near: number = VENT_FILM_FADE.near, far: number = VENT_FILM_FADE.far): number {
  if (!Number.isFinite(d)) return 1;
  const t = Math.min(1, Math.max(0, (d - near) / (far - near)));
  return t * t * (3 - 2 * t);
}

const camPos = new THREE.Vector3();
const filmPos = new THREE.Vector3();

/**
 * The film mesh: a `w` by `h` quad centred at `at`, its front facing `normal` (the side a viewer must stand on to see it),
 * additive `color` (linear gain 1 at full). The caller adds it to the scene and owns the geometry and material for disposal.
 */
export function makeVentFilm(name: string, color: number, w: number, h: number, at: THREE.Vector3Tuple, normal: THREE.Vector3Tuple): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, h);
  const base = new THREE.Color(color);
  const mat = new THREE.MeshBasicMaterial({ color: base.clone(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.FrontSide });
  mat.name = `${name}_mat`;
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.position.set(...at);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normal).normalize());
  m.castShadow = false;
  m.receiveShadow = false;
  m.renderOrder = 2;
  m.onBeforeRender = (_r, _s, camera) => {
    camPos.setFromMatrixPosition(camera.matrixWorld);
    const d = camPos.distanceTo(filmPos.setFromMatrixPosition(m.matrixWorld));
    mat.color.copy(base).multiplyScalar(ventFilmGain(d));
  };
  return m;
}
