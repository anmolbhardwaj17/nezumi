import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HAZE_FORM_KEY, hazeFormUniforms, patchHazeForm, setHazeForm, useHazeForm, type HazeFormSpec } from './hazeForm';

const SPEC: HazeFormSpec = { top: 0.7, side: 1, under: 0.4, alb: { mean: 0.2, lo: 0.5, hi: 1.5, k: 0.8 }, vary: 0.1, cap: 1, far: [20, 40] };

describe('hazeForm (P7-425)', () => {
  it('replaces the fog mix of a standard fragment shader and declares its uniforms', () => {
    const src = THREE.ShaderLib.physical.fragmentShader;
    const out = patchHazeForm(src);
    expect(out).not.toContain('#include <fog_fragment>');
    expect(out).toContain('uniform vec3 hazeShape;');
    expect(out).toContain('hzCol');
    // The fog factor is the scene's own (exp2 and linear).
    expect(out).toContain('fogDensity * fogDensity * vFogDepth * vFogDepth');
  });

  it('leaves a shader without the fog chunk or a view position alone', () => {
    expect(patchHazeForm('void main() {}')).toBe('void main() {}');
    expect(patchHazeForm(THREE.ShaderLib.basic.fragmentShader)).toBe(THREE.ShaderLib.basic.fragmentShader);
  });

  it('patches a lit material once, skips unlit ones, and the program key names it', () => {
    const u = hazeFormUniforms(SPEC);
    const m = new THREE.MeshStandardMaterial();
    useHazeForm(m, u);
    const obc = m.onBeforeCompile;
    useHazeForm(m, u);
    expect(m.onBeforeCompile).toBe(obc);
    expect(m.userData[HAZE_FORM_KEY]).toBe(u);
    expect(m.customProgramCacheKey().endsWith(`|${HAZE_FORM_KEY}`)).toBe(true);
    const b = new THREE.MeshBasicMaterial();
    useHazeForm(b, u);
    expect(b.userData[HAZE_FORM_KEY]).toBeUndefined();
  });

  it('tunes every material sharing the uniforms', () => {
    const u = hazeFormUniforms(SPEC);
    setHazeForm(u, { under: 0.3, cap: 0.9, far: [10, 30] });
    expect(u.hazeShape.value.toArray()).toEqual([0.7, 1, 0.3]);
    expect(u.hazeFar.value.toArray()).toEqual([10, 30, 0.9]);
  });
});
