import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DETAIL_PROGRAM_KEY, grainPixels, hasDetail, patchDetailFragment, useDetail } from './detailTex';

describe('near detail (P7-253)', () => {
  it('the grain has mean 0.5 (the frame mean does not move) and real spread, and it tiles', () => {
    const px = grainPixels(64);
    let sum = 0;
    for (const v of px) sum += v;
    expect(sum / px.length / 255).toBeCloseTo(0.5, 2);
    const sorted = [...px].sort((a, b) => a - b);
    expect(sorted[Math.floor(px.length * 0.95)]! - sorted[Math.floor(px.length * 0.05)]!).toBeGreaterThan(60);
    // Wraps: the last column sits next to the first like any two neighbours.
    let edge = 0;
    let inner = 0;
    for (let y = 0; y < 64; y++) {
      edge += Math.abs(px[y * 64 + 63]! - px[y * 64]!);
      inner += Math.abs(px[y * 64 + 31]! - px[y * 64 + 32]!);
    }
    expect(edge).toBeLessThan(inner * 2.5);
  });

  it('patches only a fragment with a map include, the grain variant declares its sampler', () => {
    const src = '#include <common>\nvoid main(){\n#include <map_fragment>\n}';
    const self = patchDetailFragment(src);
    expect(self).toContain('detailK');
    expect(self).not.toContain('#define DETAIL_GRAIN');
    expect(patchDetailFragment(src, 'grain')).toContain('uniform sampler2D detailMap');
    expect(patchDetailFragment('void main(){}')).toBe('void main(){}');
  });

  it('chains the earlier patch and keys the program once', () => {
    const m = new THREE.MeshStandardMaterial();
    let called = 0;
    m.onBeforeCompile = () => {
      called++;
    };
    useDetail(m, { source: 'grain', k: 9 });
    useDetail(m);
    expect(hasDetail(m)).toBe(true);
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <common>\n#include <map_fragment>' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(called).toBe(1);
    expect((shader.uniforms as Record<string, { value: unknown }>)['detailK']!.value).toBe(9);
    expect(m.customProgramCacheKey().split(DETAIL_PROGRAM_KEY).length).toBe(2);
  });
});

describe('grain repeats (P7-253)', () => {
  it('give 4.7 x the map density, never a grain tile under 5 cm', async () => {
    const { grainRepeats } = await import('./detailTex');
    expect(grainRepeats(1.2, 1024)).toBeCloseTo(18.8, 5);
    expect(grainRepeats(0.5, 1024)).toBeCloseTo(10, 5);
    expect(grainRepeats(1, 256)).toBeCloseTo(4.7, 5);
  });
});
