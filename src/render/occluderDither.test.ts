import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NEAR_CUT, SUBJECT_OCC, VARIANT_HOLD, clearOccluder, nearCutFade, nearCutState, coneFade, ditherVariant, ditherWarmed, installOccluderDither, markOccluderSubject, occluderFadeAt, pinDitherVariant, subjectCone, subjectOccState, takeDitherWarmups, updateOccluder, updateSubjectOccluder, withDitherVariant } from './occluderDither';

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

describe('subject cone (P6-071: what hides Shiro from the camera fades)', () => {
  const camP = new THREE.Vector3(0, 0.5, 2);
  // A cat's core about 0.3 m long, standing on a deck at y 1 (the camera is under the deck).
  const core: Array<[number, number, number]> = [
    [0, 1.25, -0.15],
    [0, 1.33, -0.15],
    [0, 1.2, -0.05],
    [0, 1.18, 0.05],
    [0, 1.16, 0.15],
  ];

  it('puts every core point well inside the full fade, and keeps his floor only for a camera over his feet', () => {
    const c = subjectCone(camP, core, 1);
    expect(c.radius).toBeGreaterThanOrEqual(SUBJECT_OCC.minRadius);
    expect(c.radius).toBeLessThanOrEqual(SUBJECT_OCC.maxRadius);
    for (const q of core) expect(Math.hypot(q[0] - c.center.x, q[1] - c.center.y, q[2] - c.center.z)).toBeLessThan(c.radius * 0.5);
    expect(c.floor).toBe(-1e6); // from under the deck, the deck itself is cut
    expect(subjectCone(new THREE.Vector3(0, 2, 2), core, 1).floor).toBeCloseTo(1 + SUBJECT_OCC.floorKeep, 6);
  });

  it('a blocker on the line to any core point is seen through once the fade is in, and fades back after the hold', () => {
    clearOccluder();
    const c = subjectCone(camP, core, 1);
    for (let i = 0; i < 60; i++) updateSubjectOccluder(camP, c.center, c.radius, c.floor, true, 1 / 60);
    expect(subjectOccState.on).toBeGreaterThan(0.85);
    expect(ditherVariant()).toBe(true);
    // Where each line to a core point crosses a slab at y 0.98 (the deck's underside): seen through.
    for (const q of core) {
      const t = (0.98 - camP.y) / (q[1] - camP.y);
      const hit = { x: camP.x + (q[0] - camP.x) * t, y: 0.98, z: camP.z + (q[2] - camP.z) * t };
      expect(occluderFadeAt(hit)).toBeGreaterThanOrEqual(SUBJECT_OCC.seenThrough);
    }
    // A wall well off the line is not cut.
    expect(occluderFadeAt({ x: 1, y: 0.98, z: 1 })).toBe(0);
    // Behind him (past the cone's end) nothing is cut.
    expect(occluderFadeAt({ x: 0, y: 1.3, z: -1 })).toBe(0);
    // The line clears: held SUBJECT_OCC.hold s, then it fades out.
    for (let t = 0; t < SUBJECT_OCC.hold - 0.05; t += 1 / 60) updateSubjectOccluder(camP, c.center, c.radius, c.floor, false, 1 / 60);
    expect(subjectOccState.on).toBeGreaterThan(0.85);
    for (let t = 0; t < 1.5; t += 1 / 60) updateSubjectOccluder(camP, c.center, c.radius, c.floor, false, 1 / 60);
    expect(subjectOccState.on).toBe(0);
    clearOccluder();
    expect(subjectOccState.on).toBe(0);
  });

  it('the cone matches the shader shape: full at the axis, none past the radius', () => {
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0, 0, -2);
    const cone = { a, b, r: 0.3, clear: 0.02, floor: -1e6, on: 1 };
    expect(coneFade({ x: 0, y: 0, z: -1 }, cone)).toBeCloseTo(1, 6);
    expect(coneFade({ x: 0.3, y: 0, z: -1.99 }, cone)).toBe(0);
    expect(coneFade({ x: 0, y: 0, z: 0.5 }, cone)).toBe(0);
    expect(coneFade({ x: 0, y: -0.1, z: -1 }, { ...cone, floor: 0 })).toBe(0);
  });

  it('never compiles the subject cone into the subject own materials', () => {
    clearOccluder();
    pinDitherVariant(true);
    const world = new THREE.MeshStandardMaterial();
    const coat = new THREE.MeshStandardMaterial();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), world));
    const cat = new THREE.Group();
    cat.add(new THREE.Mesh(new THREE.BoxGeometry(), coat));
    scene.add(cat);
    expect(markOccluderSubject(cat)).toBe(1);
    installOccluderDither(scene);
    expect(fragOf(world)).toContain('uOcc2On > 0.003');
    expect(fragOf(coat)).not.toContain('uOcc2On > 0.003');
    expect(fragOf(coat)).toContain('discard'); // the rat's cone still cuts him
    expect(coat.customProgramCacheKey()).not.toBe(world.customProgramCacheKey());
    pinDitherVariant(null);
    clearOccluder();
    world.dispose();
    coat.dispose();
  });
});

describe('near cut (P7-344: thin drawn detail right in front of the lens)', () => {
  const camAt = new THREE.Vector3(0, 5.47, -2.52);
  const ratAt = new THREE.Vector3(0, 5.15, -1.94);
  it('is off until asked, then cuts all of a rail 0.23 m off and nothing past the radius, keeping the floor under the rat', () => {
    clearOccluder();
    expect(nearCutFade({ x: 0, y: 5.45, z: -2.3 })).toBe(0);
    updateOccluder(camAt, ratAt, 5.11, false, 1 / 60, undefined, undefined, true);
    for (let i = 0; i < 10; i++) updateOccluder(camAt, ratAt, 5.11, false, 1 / 60, undefined, undefined, true);
    expect(ditherVariant()).toBe(true);
    expect(nearCutState.on).toBeGreaterThan(0.99);
    expect(nearCutFade({ x: 0, y: 5.45, z: -2.3 })).toBeGreaterThan(0.99);
    expect(nearCutFade({ x: 0, y: 5.47, z: -2.52 + NEAR_CUT.radius + 0.01 })).toBe(0);
    expect(nearCutFade({ x: 0, y: 5.11, z: -2.4 })).toBe(0);
    expect(occluderFadeAt({ x: 0, y: 5.45, z: -2.3 })).toBeGreaterThan(0.99);
  });
  it('holds a moment after nothing is near, then fades out and lets the plain programs back', () => {
    clearOccluder();
    for (let i = 0; i < 10; i++) updateOccluder(camAt, ratAt, 5.11, false, 1 / 60, undefined, undefined, true);
    let t = 0;
    while (t < NEAR_CUT.hold - 0.05) {
      updateOccluder(camAt, ratAt, 5.11, false, 1 / 60);
      t += 1 / 60;
    }
    expect(nearCutState.on).toBeGreaterThan(0.99);
    for (let i = 0; i < 60; i++) updateOccluder(camAt, ratAt, 5.11, false, 1 / 60);
    expect(nearCutState.on).toBe(0);
    for (let i = 0; i < Math.ceil((VARIANT_HOLD + 0.1) * 60); i++) updateOccluder(camAt, ratAt, 5.11, false, 1 / 60);
    expect(ditherVariant()).toBe(false);
  });
  it('compiles into the discard variant with a full discard at full fade (no 1 in 1000 noise speck left)', () => {
    clearOccluder();
    const m = new THREE.MeshStandardMaterial();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
    installOccluderDither(scene);
    pinDitherVariant(true);
    expect(fragOf(m)).toContain('occNK > 0.995');
    pinDitherVariant(null);
    clearOccluder();
  });
});
