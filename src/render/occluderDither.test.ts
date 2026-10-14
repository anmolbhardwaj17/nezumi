import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VARIANT_HOLD, clearOccluder, ditherVariant, ditherWarmed, installOccluderDither, pinDitherVariant, takeDitherWarmups, updateOccluder, withDitherVariant } from './occluderDither';

/** The fragment shader three would compile for `m` now (onBeforeCompile on a stand-in shader). */
function fragOf(m: THREE.Material): string {
  const shader = { uniforms: {}, vertexShader: '#include <project_vertex>', fragmentShader: '#include <clipping_planes_fragment>' } as unknown as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

const cam = new THREE.Vector3(0, 0.1, 0.5);
const rat = new THREE.Vector3(0, 0.04, 0);

describe('see-through dither discard variant (P2B-003)', () => {
  it('compiles the discard only while the dither is in use, and holds it VARIANT_HOLD s after the fade ends', () => {
    clearOccluder();
    const m = new THREE.MeshStandardMaterial();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
    installOccluderDither(scene);
    expect(ditherVariant()).toBe(false);
    const plainKey = m.customProgramCacheKey();
    expect(fragOf(m)).not.toContain('discard');

    const v0 = m.version;
    updateOccluder(cam, rat, 0, true, 1 / 60);
    expect(ditherVariant()).toBe(true);
    expect(m.version).toBeGreaterThan(v0); // three re-picks the program
    expect(m.customProgramCacheKey()).not.toBe(plainKey);
    expect(fragOf(m)).toContain('discard');

    // The fade runs out, then the variant is held a little longer before it switches back.
    let t = 0;
    while (t < 0.6) {
      updateOccluder(cam, rat, 0, false, 1 / 60);
      t += 1 / 60;
    }
    expect(ditherVariant()).toBe(true);
    for (let s = 0; s < (VARIANT_HOLD + 0.1) * 60; s++) updateOccluder(cam, rat, 0, false, 1 / 60);
    expect(ditherVariant()).toBe(false);
    expect(m.customProgramCacheKey()).toBe(plainKey);
    m.dispose();
  });

  it('warm ups select the discard variant only inside the call, for all or for some materials', () => {
    clearOccluder();
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshBasicMaterial();
    const scene = new THREE.Scene();
    const ma = new THREE.Mesh(new THREE.BoxGeometry(), a);
    scene.add(ma, new THREE.Mesh(new THREE.BoxGeometry(), b));
    installOccluderDither(scene);
    const ka = a.customProgramCacheKey();
    const kb = b.customProgramCacheKey();
    withDitherVariant(
      () => {
        expect(a.customProgramCacheKey()).not.toBe(ka);
        expect(b.customProgramCacheKey()).toBe(kb);
      },
      true,
      [a],
    );
    expect(a.customProgramCacheKey()).toBe(ka);
    withDitherVariant(() => {
      expect(b.customProgramCacheKey()).not.toBe(kb);
    }, true);
    expect(b.customProgramCacheKey()).toBe(kb);
    // On a trip through a pipe the dither is on: a warm up still gets the plain program when it asks for it.
    pinDitherVariant(true);
    const kad = a.customProgramCacheKey();
    expect(kad).not.toBe(ka);
    withDitherVariant(() => expect(a.customProgramCacheKey()).toBe(ka), false, [a]);
    withDitherVariant(() => expect(b.customProgramCacheKey()).toBe(kb), false);
    expect(a.customProgramCacheKey()).toBe(kad);
    pinDitherVariant(null);
    clearOccluder();
    expect(ditherVariant()).toBe(false);
    a.dispose();
    b.dispose();
  });

  it('materials patched later are handed out for a warm up once, only while they are in the drawn scene', () => {
    clearOccluder();
    const scene = new THREE.Scene();
    const other = new THREE.Scene();
    const m1 = new THREE.MeshStandardMaterial();
    const m2 = new THREE.MeshStandardMaterial();
    const o1 = new THREE.Mesh(new THREE.BoxGeometry(), m1);
    const o2 = new THREE.Mesh(new THREE.BoxGeometry(), m2);
    scene.add(o1);
    other.add(o2);
    installOccluderDither(scene);
    installOccluderDither(other);
    const first = takeDitherWarmups(5, scene);
    expect(first.map((w) => w.material)).toEqual([m1]);
    expect(first[0]?.object).toBe(o1);
    expect(takeDitherWarmups(5, scene)).toEqual([]);
    // Once its object is shown in the drawn scene, the other one comes up too.
    scene.add(o2);
    expect(takeDitherWarmups(5, scene).map((w) => w.material)).toEqual([m2]);
    // A warm up of the whole scene marks every material.
    const m3 = new THREE.MeshStandardMaterial();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), m3));
    installOccluderDither(scene);
    ditherWarmed();
    expect(takeDitherWarmups(5, scene)).toEqual([]);
    m3.dispose();
    m1.dispose();
    m2.dispose();
  });

  it('a debug pin holds the variant whatever the fade does', () => {
    clearOccluder();
    expect(pinDitherVariant(true)).toBe(true);
    for (let s = 0; s < 200; s++) updateOccluder(cam, rat, 0, false, 1 / 60);
    expect(ditherVariant()).toBe(true);
    pinDitherVariant(null);
    clearOccluder();
    expect(ditherVariant()).toBe(false);
  });
});
