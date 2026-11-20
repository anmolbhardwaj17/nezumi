import { describe, expect, it } from 'vitest';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import * as THREE from 'three';
import { QUALITY_PRESETS } from './quality';
import { REFLECT_REACH, SCISSOR_PAD, WET_FILM_DARKEN, createPuddleSet, beginReflectionFrame, reflectionScissor, capReflections, mayReflect, reflectionEdge, reflectionTurn, reflectsIn, scaleReflections, planarOf, puddleStats, setPuddlePreset, setPuddleWet } from './puddle';

describe('planar reflection cap', () => {
  it('picks the stalest first, ties in order', () => {
    const at: Record<string, number> = { a: 5, b: -1, c: 3 };
    expect([...reflectionTurn(['a', 'b', 'c'], (t) => at[t]!, 1)]).toEqual(['b']);
    expect([...reflectionTurn(['a', 'b', 'c'], (t) => at[t]!, 2)]).toEqual(['b', 'c']);
    expect([...reflectionTurn(['a', 'b'], () => 0, 1)]).toEqual(['a']);
  });

  it('with a cap of 1, puddles in view take turns and every one keeps updating', () => {
    const [a, b, c] = [{}, {}, {}] as unknown as Reflector[];
    const off = capReflections(1);
    const drawn: string[] = [];
    for (let f = 0; f < 6; f++) {
      beginReflectionFrame();
      const now = [a, b, c].map((r) => (mayReflect(r!) ? 1 : 0));
      expect(now.reduce((x: number, y) => x + y, 0)).toBeLessThanOrEqual(1);
      drawn.push(now.join(''));
    }
    off();
    // Every puddle drew within the first three frames, then again within the next three.
    for (const i of [0, 1, 2]) {
      expect(drawn.slice(0, 3).some((d) => d[i] === '1')).toBe(true);
      expect(drawn.slice(3).some((d) => d[i] === '1')).toBe(true);
    }
  });

  it('without a cap every puddle draws every frame', () => {
    const [a, b] = [{}, {}] as unknown as Reflector[];
    beginReflectionFrame();
    expect(mayReflect(a!) && mayReflect(b!)).toBe(true);
  });
});

describe('planar reflection scope (P2B-003)', () => {
  const area = { minX: -1 - REFLECT_REACH, maxX: 1 + REFLECT_REACH, minZ: -0.5 - REFLECT_REACH, maxZ: 0.5 + REFLECT_REACH, y: 0.004 };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  it('keeps what reaches within REFLECT_REACH of the puddles across the floor and above their plane', () => {
    expect(reflectsIn(area, v(0, 0.3, 0), 0.2)).toBe(true);
    expect(reflectsIn(area, v(1 + REFLECT_REACH + 0.1, 0.3, 0), 0.2)).toBe(true); // its sphere reaches in
    expect(reflectsIn(area, v(1 + REFLECT_REACH + 0.5, 0.3, 0), 0.2)).toBe(false);
    expect(reflectsIn(area, v(4.5, 0.5, 4.5), 0.3)).toBe(false); // off a corner
    expect(reflectsIn(area, v(0, -0.5, 0), 0.2)).toBe(false); // wholly under the plane
    expect(reflectsIn(area, v(30, 2, 0), 40)).toBe(true); // a big merged wall mesh
  });

  it('scales the reflection target edge and restores it', () => {
    expect(reflectionEdge(512)).toBe(512);
    const off = scaleReflections(0.5);
    expect(reflectionEdge(512)).toBe(256);
    off();
    expect(reflectionEdge(1024)).toBe(1024);
  });
});

describe('planar reflection scissor (P2B-003)', () => {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 100);
  cam.position.set(0, 0.15, 0);
  cam.lookAt(0, 0.1, -3);
  cam.updateMatrixWorld();
  const floor = (x0: number, x1: number, z0: number, z1: number) => new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, 0.004, z1));
  it('is the puddles\' screen box mirrored left to right, padded', () => {
    // A puddle off to the camera's right (+x) lands on the LEFT of the reflection target.
    const r = reflectionScissor(floor(0.6, 1.2, -2.4, -1.8), cam, 512, 512);
    expect(r).not.toBeNull();
    expect(r!.x + r!.w).toBeLessThan(256);
    expect(r!.w * r!.h).toBeLessThan(512 * 512 * 0.25);
    // The projected corners sit inside the box with the pad round them.
    const c = new THREE.Vector3(0.9, 0.002, -2.1).project(cam);
    const u = (0.5 - 0.5 * c.x) * 512;
    const v = (0.5 + 0.5 * c.y) * 512;
    expect(u).toBeGreaterThan(r!.x + SCISSOR_PAD * 512);
    expect(u).toBeLessThan(r!.x + r!.w - SCISSOR_PAD * 512);
    expect(v).toBeGreaterThan(r!.y);
    expect(v).toBeLessThan(r!.y + r!.h);
  });

  it('clips a puddle set reaching behind the lens to the part in front; one wholly behind draws nothing', () => {
    const r = reflectionScissor(floor(-2, 2, -3, 3), cam, 512, 512);
    expect(r).not.toBeNull();
    // The floor in front of the camera is below the horizon: the bottom of the target, never above the middle.
    expect(r!.y).toBe(0);
    expect(r!.y + r!.h).toBeLessThanOrEqual(Math.ceil((0.5 + SCISSOR_PAD) * 512) + 2);
    expect(reflectionScissor(floor(-1, 1, 1, 2), cam, 512, 512)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('wet film (P4-049)', () => {
  it('a puddle set is a premultiplied film: the floor shows through darkened, the reflection adds on top', () => {
    const D = WET_FILM_DARKEN;
    const set = createPuddleSet(QUALITY_PRESETS.medium, [{ x: 0, z: 0, rx: 0.3, rz: 0.2, seed: 1 }], { opacity: 0.6 });
    const mat = set.material as THREE.MeshPhysicalMaterial;
    expect(mat.blending).toBe(THREE.CustomBlending);
    expect(mat.blendSrc).toBe(THREE.OneFactor);
    expect(mat.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.opacity).toBeCloseTo(0.6 * D, 6);
    // The program patch keeps the reflected light whole and greys the fog by the cover only.
    const sh = { fragmentShader: '#include <color_fragment>\n#include <opaque_fragment>\n#include <fog_fragment>', vertexShader: '', uniforms: {} };
    mat.onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader).toContain('outgoingLight * wetEdge');
    expect(sh.fragmentShader).toContain('fogColor * gl_FragColor.a');
    expect(sh.fragmentShader).not.toContain('#include <opaque_fragment>');
  });
});

describe('live preset switch (P7-202)', () => {
  const spots = [{ x: 1, z: 2, rx: 0.3, rz: 0.2, seed: 1 }];
  it('a film that follows the preset gains and loses its planar reflection in place; a forced env film never does', () => {
    const root = new THREE.Group();
    const follows = createPuddleSet(QUALITY_PRESETS.low, spots, { opacity: 0.6 });
    const forced = createPuddleSet({ ...QUALITY_PRESETS.high, planarPuddles: false }, spots, {});
    root.add(follows, forced);
    expect(puddleStats(root)).toEqual({ planar: 0, env: 2 });
    setPuddleWet(root, 0.5);
    expect(setPuddlePreset(root, QUALITY_PRESETS.high)).toEqual({ planar: 1, env: 1, changed: 1 });
    const refl = planarOf(follows);
    expect(refl).not.toBeNull();
    expect(planarOf(forced)).toBeNull();
    expect((follows.material as THREE.Material).visible).toBe(false);
    // The new reflection takes the weather's cover (half of its built 0.6).
    expect((refl!.material as THREE.ShaderMaterial).uniforms['opacity']!.value).toBeCloseTo(0.3, 6);
    // Same outline, laid flat: the reflection's world box matches the film's.
    root.updateMatrixWorld(true);
    const a = new THREE.Box3().setFromObject(follows.clone(false));
    const b = new THREE.Box3().setFromObject(refl!);
    expect(b.min.distanceTo(a.min)).toBeLessThan(1e-6);
    expect(b.max.distanceTo(a.max)).toBeLessThan(1e-6);
    // Down to Low: the reflection goes and frees its target; the film draws again. Back up: a fresh one.
    let freed = 0;
    refl!.getRenderTarget().addEventListener('dispose', () => void freed++);
    expect(setPuddlePreset(root, QUALITY_PRESETS.low)).toEqual({ planar: 0, env: 2, changed: 1 });
    expect(freed).toBe(1);
    expect(follows.children).toHaveLength(0);
    expect((follows.material as THREE.Material).visible).toBe(true);
    expect(setPuddlePreset(root, QUALITY_PRESETS.medium).changed).toBe(0);
    expect(setPuddlePreset(root, QUALITY_PRESETS.high).planar).toBe(1);
    expect(planarOf(follows)).not.toBe(refl);
  });

  it('a set built on High is the film with its reflection child', () => {
    const set = createPuddleSet(QUALITY_PRESETS.high, spots, {});
    expect(set.name).toBe('puddle:env');
    expect(planarOf(set)?.name).toBe('puddle:planar');
    expect((set.material as THREE.Material).visible).toBe(false);
  });
});
