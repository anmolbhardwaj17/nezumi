import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAP_SOFTEN_KEY, grainMap, patchMapSoften, softenMap } from './mapSoften';
import { useDetail } from './detailTex';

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

  it('P7-265: the grain map reads its red channel as grey, keeps the colour as its mean and tiles by userData', () => {
    expect(patchMapSoften(THREE.ShaderLib.standard.fragmentShader, true)).toContain('#define MAP_SOFT_MONO');
    expect(patchMapSoften(THREE.ShaderLib.standard.fragmentShader)).not.toContain('#define MAP_SOFT_MONO');
    expect(patchMapSoften(THREE.ShaderLib.standard.fragmentShader, false, true)).toContain('#define MAP_SOFT_ALPHA');
    expect(softenMap(new THREE.MeshStandardMaterial(), { alpha: true }).customProgramCacheKey().endsWith(`|${MAP_SOFTEN_KEY}A`)).toBe(true);
    const m = grainMap(new THREE.MeshStandardMaterial({ color: 0x2c3036 }), { tile: 0.3, strength: 0.5 });
    expect(m.map?.format).toBe(THREE.RedFormat);
    expect(m.userData['tileMeters']).toBe(0.3);
    expect(m.color.getHex()).toBe(0x2c3036);
    expect(m.customProgramCacheKey().endsWith(`|${MAP_SOFTEN_KEY}R`)).toBe(true);
    const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: '' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain('vec3( sampledDiffuseColor.r )');
    expect((shader.uniforms as Record<string, { value: number }>)['mapSoftMean']?.value).toBe(0.5);
  });

  it('P7-265: a near detail put on before the soften survives it (the other order loses the detail)', () => {
    const m = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    useDetail(m, { source: 'grain', k: 4.7 });
    softenMap(m, { mean: 0.08 });
    const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: '' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain('mapSoftMean');
    expect(shader.fragmentShader).toContain('detailStrength * dFade');
  });
});
