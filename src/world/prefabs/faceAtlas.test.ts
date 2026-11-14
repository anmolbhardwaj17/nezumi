import { describe, expect, it } from 'vitest';
import { faceUV, packFaces, patchFaceAtlas } from './faceAtlas';

describe('face atlas (P7-272)', () => {
  it('packs lit pieces above the unlit ones, without overlaps, turned pieces swapped', () => {
    const L = packFaces([
      { w: 200, h: 720, glow: true, rotate: true },
      { w: 570, h: 186, glow: true },
      { w: 306, h: 72, glow: false },
      { w: 136, h: 580, glow: false, rotate: true },
      { w: 16, h: 16, glow: true },
    ]);
    expect(L.rects[0]).toMatchObject({ w: 720, h: 200, rotate: true });
    for (const i of [0, 1, 4]) expect((L.rects[i]?.y ?? 0) + (L.rects[i]?.h ?? 0)).toBeLessThanOrEqual(L.glowH);
    for (const i of [2, 3]) expect(L.rects[i]?.y ?? 0).toBeGreaterThanOrEqual(L.glowH);
    for (let a = 0; a < L.rects.length; a++)
      for (let b = a + 1; b < L.rects.length; b++) {
        const p = L.rects[a]!;
        const q = L.rects[b]!;
        const apart = p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
        expect(apart).toBe(true);
      }
    for (const r of L.rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(L.w);
      expect(r.y + r.h).toBeLessThanOrEqual(L.h);
    }
  });

  it('maps a piece uv into its rect (a turned piece: its top edge on the rect right)', () => {
    const r = { x: 10, y: 20, w: 100, h: 50, rotate: false };
    const [u0, v0] = faceUV(r, 200, 100, 0, 1);
    expect(u0 * 200).toBeCloseTo(10.5);
    expect((1 - v0) * 100).toBeCloseTo(20.5);
    const t = { x: 0, y: 0, w: 50, h: 100, rotate: true };
    // Picture 100 wide, 50 tall, turned clockwise: its top left corner (u 0, v 1) lands at the rect's top right.
    const [u1, v1] = faceUV(t, 50, 100, 0, 1);
    expect(u1 * 50).toBeCloseTo(49.5);
    expect((1 - v1) * 100).toBeCloseTo(0.5);
  });

  it('patches the standard shader with the channel levels', () => {
    const sh = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>' };
    patchFaceAtlas(sh, 6);
    expect(sh.vertexShader).toContain('FACE_CHANNELS 6');
    expect(sh.vertexShader).toContain('vFaceCh = faceCh[');
    expect(sh.fragmentShader).toContain('totalEmissiveRadiance *= vFaceCh.x');
    expect(sh.fragmentShader).toContain('roughnessFactor = vFaceCh.y');
  });
});
