import { describe, expect, it } from 'vitest';
import { facetAngle, flagsOf, pixelsPerMetre, summarise, triangleTexel, type SurfaceSample } from './surfaceMetrics';

describe('surface metrics (P7-253)', () => {
  it('a 1 m square with a 512 px texture once over it has 512 texels per metre and no stretch', () => {
    const t = triangleTexel([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0], [1, 0], [0, 1], 512, 512)!;
    expect(t.density).toBeCloseTo(512, 3);
    expect(t.stretch).toBeCloseTo(1, 5);
  });

  it('the same texture squeezed to half a metre one way is stretched 2 to 1, in any orientation', () => {
    const t = triangleTexel([0, 0, 0], [0, 0, 2], [0, 1, 0], [0, 0], [1, 0], [0, 1], 512, 512)!;
    expect(t.sMin).toBeCloseTo(256, 3);
    expect(t.sMax).toBeCloseTo(512, 3);
    expect(t.stretch).toBeCloseTo(2, 4);
    const r = triangleTexel([1, 2, 3], [1 + 2 * Math.SQRT1_2, 2, 3 + 2 * Math.SQRT1_2], [1, 3, 3], [0, 0], [1, 0], [0, 1], 512, 512)!;
    expect(r.stretch).toBeCloseTo(2, 4);
  });

  it('a degenerate triangle gives null', () => {
    expect(triangleTexel([0, 0, 0], [0, 0, 0], [0, 1, 0], [0, 0], [1, 0], [0, 1], 64, 64)).toBeNull();
  });

  it('pixels per metre halves when the depth doubles', () => {
    const a = pixelsPerMetre(1, 60, 1080);
    expect(pixelsPerMetre(2, 60, 1080)).toBeCloseTo(a / 2, 6);
    expect(a).toBeCloseTo(1080 / (2 * Math.tan(Math.PI / 6)), 6);
  });

  it('an 8 sided cylinder face spreads its normals 45 degrees', () => {
    const n0: [number, number, number] = [1, 0, 0];
    const n1: [number, number, number] = [Math.SQRT1_2, 0, Math.SQRT1_2];
    expect(facetAngle(n0, n1, n0)).toBeCloseTo(45, 4);
  });

  const base: SurfaceSample = {
    key: 'k',
    label: 'l',
    material: 'm',
    texture: 't',
    tpp: 2,
    tppMax: 2,
    stretch: 1,
    nearest: false,
    mips: true,
    anisotropy: 8,
    viewDeg: 30,
    flat: false,
    painted: false,
    decal: false,
    facetDeg: 0,
    triPx: 5,
    orient: 'wall',
  };

  it('flags blurry, stretched, shimmer, smeared, faceted and flat samples', () => {
    expect(flagsOf(base)).toEqual([]);
    expect(flagsOf({ ...base, tpp: 0.3 })).toContain('blurry');
    expect(flagsOf({ ...base, tpp: 0.3, decal: true })).toContain('blurryDecal');
    expect(flagsOf({ ...base, tpp: 0.8 })).toEqual(['soft']);
    expect(flagsOf({ ...base, tpp: 0.8, nearest: true })).toContain('pixelated');
    expect(flagsOf({ ...base, mips: false, tppMax: 3 })).toEqual(['shimmer']);
    expect(flagsOf({ ...base, stretch: 4 })).toEqual(['stretched']);
    expect(flagsOf({ ...base, viewDeg: 80, anisotropy: 4 })).toEqual(['smeared']);
    expect(flagsOf({ ...base, viewDeg: 80, anisotropy: 8 })).toEqual([]);
    expect(flagsOf({ ...base, texture: null, tpp: null, tppMax: null, stretch: null, flat: true })).toEqual(['flat']);
    expect(flagsOf({ ...base, facetDeg: 45, triPx: 60 })).toEqual(['faceted']);
    expect(flagsOf({ ...base, facetDeg: 45, triPx: 10 })).toEqual([]);
  });

  it('summarise shares flags over hit samples and groups by key, biggest first', () => {
    const s = summarise([{ ...base, key: 'a', tpp: 0.3 }, { ...base, key: 'a', tpp: 0.4 }, { ...base, key: 'b' }, { ...base, key: 'a', tpp: 2 }], 10);
    expect(s.hits).toBe(4);
    expect(s.samples).toBe(10);
    expect(s.share.blurry).toBe(0.5);
    expect(s.groups[0]!.key).toBe('a');
    expect(s.groups[0]!.share).toBe(0.75);
    expect(s.groups[0]!.flags.blurry).toBeCloseTo(0.667, 3);
  });
});
