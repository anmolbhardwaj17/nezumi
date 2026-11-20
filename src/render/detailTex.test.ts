import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DETAIL_PROGRAM_KEY, grainPixels, hasDetail, patchDetailFragment, useDetail, woodGrainPixels, woodGrainTexture } from './detailTex';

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

describe('wood grain (P7-264)', () => {
  it('has mean 0.5 and runs along U: neighbours along x differ far less than across, and it tiles', () => {
    const n = 128;
    const px = woodGrainPixels(n);
    let sum = 0;
    for (const v of px) sum += v;
    expect(sum / px.length / 255).toBeCloseTo(0.5, 2);
    let along = 0;
    let across = 0;
    let edgeX = 0;
    let edgeY = 0;
    let innerX = 0;
    let innerY = 0;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        along += Math.abs(px[y * n + x]! - px[y * n + ((x + 1) % n)]!);
        across += Math.abs(px[y * n + x]! - px[((y + 1) % n) * n + x]!);
      }
    for (let i = 0; i < n; i++) {
      edgeX += Math.abs(px[i * n + n - 1]! - px[i * n]!);
      innerX += Math.abs(px[i * n + n / 2 - 1]! - px[i * n + n / 2]!);
      edgeY += Math.abs(px[(n - 1) * n + i]! - px[i]!);
      innerY += Math.abs(px[(n / 2 - 1) * n + i]! - px[(n / 2) * n + i]!);
    }
    expect(along * 3).toBeLessThan(across);
    expect(edgeX).toBeLessThan(innerX * 2.5 + n);
    expect(edgeY).toBeLessThan(innerY * 2.5 + n);
  });

  it('shares the grain program, only its sampler differs', () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    useDetail(a, { source: 'grain', k: 9 });
    useDetail(b, { source: 'wood', k: 9 });
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect((b.userData['detail'] as Record<string, { value: unknown }>)['detailMap']!.value).toBe(woodGrainTexture());
    expect(patchDetailFragment('#include <common>\n#include <map_fragment>', 'wood')).toContain('#define DETAIL_GRAIN');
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
