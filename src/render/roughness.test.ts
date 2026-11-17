import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyWetness, makeWettable } from './materials';
import { DULL_SHARE, MIRROR_MIN, dullRoughness, mirrorRoughness, patchCut, patchNoise, roughUniforms, usePackedRoughness } from './roughness';

/** P2B-008: the packed roughness patch and the wet patch mask. */

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
function compile(m: THREE.Material): Shader {
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as unknown as Shader;
  m.onBeforeCompile(sh, {} as THREE.WebGLRenderer);
  return sh;
}

function packedMat(wet: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  m.normalMap = new THREE.Texture();
  if (wet) makeWettable(m, { wetRoughness: 0.42, darken: 0.75, envBoost: 1.2 });
  usePackedRoughness(m, 0.75);
  return m;
}

describe('packed roughness material patch', () => {
  it('reads roughness from the normal map alpha and samples the normal map once', () => {
    const sh = compile(packedMat(false));
    expect(sh.fragmentShader).toContain('roughnessFactor = roughPacked.a * ( roughness / roughRef )');
    expect(sh.fragmentShader).toContain('vec3 mapN = roughPacked.xyz');
    expect(sh.fragmentShader).not.toContain('#include <normal_fragment_maps>');
    expect(sh.fragmentShader).not.toContain('roughPatch');
    expect((sh.uniforms as Record<string, unknown>)['roughRef']).toBeTruthy();
  });

  it('compiles the wet mask only into wettable surfaces, with its own cache key', () => {
    const dry = packedMat(false);
    const wet = packedMat(true);
    const sh = compile(wet);
    expect(sh.fragmentShader).toContain('roughPatch( vRoughWorld )');
    expect(sh.vertexShader).toContain('vRoughWorld = ( modelMatrix * roughWp ).xyz');
    expect(wet.customProgramCacheKey()).not.toBe(dry.customProgramCacheKey());
    expect(usePackedRoughness(wet, 0.75)).toBe(false); // idempotent
  });

  it('wetness keeps the dry roughness and drives the mask uniforms', () => {
    const m = packedMat(true);
    applyWetness(m, 1);
    const u = roughUniforms(m)!;
    expect(m.roughness).toBe(0.75);
    expect(u.roughWet.value).toBe(1);
    expect(u.roughMirror.value).toBeCloseTo(mirrorRoughness(0.75, 0.42, 0.5));
    expect(u.roughDull.value).toBeCloseTo(dullRoughness(0.75, 0.42));
    // A plain (unpacked) wettable material still goes uniform.
    const plain = makeWettable(new THREE.MeshStandardMaterial({ roughness: 0.75 }), { wetRoughness: 0.42 });
    applyWetness(plain, 1);
    expect(plain.roughness).toBeCloseTo(0.42);
  });
});

describe('wet patch mask', () => {
  it('mirror roughness keeps the old uniform wet roughness as the mean', () => {
    for (const [dry, wet, cover] of [[0.75, 0.42, 0.5], [0.92, 0.6, 0.5], [0.9, 0.72, 0.2]] as const) {
      const mirror = mirrorRoughness(dry, wet, cover);
      const dull = dry + (wet - dry) * DULL_SHARE;
      expect(mirror).toBeGreaterThanOrEqual(MIRROR_MIN);
      expect(mirror).toBeLessThanOrEqual(wet);
      if (mirror > MIRROR_MIN) expect(cover * mirror + (1 - cover) * dull).toBeCloseTo(wet, 5);
    }
  });

  it('covers the asked share of a floor in patches about a metre across', () => {
    for (const cover of [0.2, 0.5]) {
      const cut = patchCut(cover);
      let wet = 0;
      let n = 0;
      // A different 45 m square of floor than the calibration's, 15 cm apart.
      for (let i = 0; i < 300; i++) for (let j = 0; j < 300; j++, n++) if (patchNoise(31.3 + i * 0.15, 0, -47.1 + j * 0.15) > cut) wet++;
      expect(Math.abs(wet / n - cover)).toBeLessThan(0.08);
    }
    // Low frequency: neighbours 5 cm apart are nearly the same, points 2 m apart are unrelated.
    let near = 0;
    let far = 0;
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.37;
      const z = i * 0.53;
      near += Math.abs(patchNoise(x, 0, z) - patchNoise(x + 0.05, 0, z));
      far += Math.abs(patchNoise(x, 0, z) - patchNoise(x + 2, 0, z));
    }
    expect(near / 2000).toBeLessThan(0.03);
    expect(far / 2000).toBeGreaterThan(0.08);
  });
});

describe('specular anti-alias (P7-333)', () => {
  it('widens a smooth roughness by the normal variance, capped, and leaves rough surfaces nearly alone', async () => {
    const { aaRoughness, AA_MAX } = await import('./roughness');
    expect(aaRoughness(0.2, 0)).toBeCloseTo(0.2, 6);
    expect(aaRoughness(0.2, 0.02)).toBeGreaterThan(0.35);
    expect(aaRoughness(0.2, 10)).toBeCloseTo(Math.sqrt(Math.sqrt(0.0016 + AA_MAX)), 6);
    expect(aaRoughness(0.9, 0.02) - 0.9).toBeLessThan(0.02);
  });

  it('is compiled into every packed material after the wet mask', () => {
    const sh = compile(packedMat(true));
    const f = sh.fragmentShader;
    expect(f).toContain('float roughVar');
    expect(f.indexOf('roughPatch( vRoughWorld )')).toBeLessThan(f.indexOf('float roughA = roughnessFactor * roughnessFactor'));
    expect(compile(packedMat(false)).fragmentShader).toContain('float roughA = roughnessFactor * roughnessFactor');
  });
});
