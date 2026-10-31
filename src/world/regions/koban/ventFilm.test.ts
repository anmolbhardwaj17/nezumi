import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeVentFilm, ventFilmGain, VENT_FILM_FADE } from './ventFilm';

describe('koban vent film (P5-017 attempt 2: no whiteout at point blank)', () => {
  it('is gone near the camera and full from afar, rising smoothly', () => {
    expect(ventFilmGain(0)).toBe(0);
    expect(ventFilmGain(VENT_FILM_FADE.near)).toBe(0);
    expect(ventFilmGain(VENT_FILM_FADE.far)).toBe(1);
    expect(ventFilmGain(3)).toBe(1);
    let prev = 0;
    for (let d = VENT_FILM_FADE.near; d <= VENT_FILM_FADE.far; d += 0.05) {
      const g = ventFilmGain(d);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
  });
  it('faces out of the wall (one sided) and scales its colour by the camera distance', () => {
    const m = makeVentFilm('t', 0x808080, 0.3, 0.3, [-0.14, 2.7, 5], [-1, 0, 0]);
    m.updateMatrixWorld(true);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);
    expect(n.x).toBeCloseTo(-1, 6);
    const mat = m.material as THREE.MeshBasicMaterial;
    expect(mat.side).toBe(THREE.FrontSide);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    const cam = new THREE.PerspectiveCamera();
    const call = (x: number): number => {
      cam.position.set(x, 2.7, 5);
      cam.updateMatrixWorld(true);
      m.onBeforeRender(null as never, null as never, cam, null as never, mat, null as never);
      return mat.color.r;
    };
    expect(call(-0.4)).toBe(0);
    expect(call(-3)).toBeCloseTo(new THREE.Color(0x808080).r, 6);
  });
});
