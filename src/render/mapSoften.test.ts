import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAP_SOFTEN_KEY, patchMapSoften, softenMap } from './mapSoften';

describe('mapSoften (P7-262)', () => {
  it('replaces the map chunk and declares its uniforms', () => {
    const src = THREE.ShaderLib.standard.fragmentShader;
    const out = patchMapSoften(src);
    expect(out).not.toContain('#include <map_fragment>');
    expect(out).toContain('uniform float mapSoftMean;');
    expect(out).toContain('sampledDiffuseColor.rgb / mapSoftMean');
    expect(patchMapSoften('void main() {}')).toBe('void main() {}');
  });

  it('chains the earlier patch, adds its own program key, and is idempotent', () => {
    const m = new THREE.MeshStandardMaterial();
    let earlier = 0;
    m.onBeforeCompile = () => void earlier++;
    softenMap(m, { mean: 0.06, strength: 0.3 });
    softenMap(m);
    const key = m.customProgramCacheKey();
    expect(key.endsWith(`|${MAP_SOFTEN_KEY}`)).toBe(true);
    expect(key.split(MAP_SOFTEN_KEY).length).toBe(2);
    const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: '' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(earlier).toBe(1);
    expect((shader.uniforms as Record<string, { value: number }>)['mapSoftStrength']?.value).toBe(0.3);
  });
});
