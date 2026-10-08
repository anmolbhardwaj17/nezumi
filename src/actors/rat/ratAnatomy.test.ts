import { describe, expect, it, vi } from 'vitest';
import { RAT_VARIANT_IDS } from './params';
import { RatModel } from './ratModel';

// Heavy builds (rat meshes, whole regions): 3 to 4 s alone, slower when the suite runs beside a verify build.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * P2-052: the body shape rows of GAME.md "Rat anatomy", measured on the skinned mesh by `RatModel.anatomy().shape`
 * (the same report `debug.region('anatomy')` returns in rat_lab). Targets are for Haru at scale 1.
 */
describe('rat anatomy shape (P2-052)', () => {
  const haru = new RatModel('haru');
  const s = haru.anatomy().shape;
  haru.dispose();

  it('is a low slung pear: back 0.06 to 0.075 m, belly 0.02 m or less off the ground at a walk', () => {
    expect(s.backHeight).toBeGreaterThanOrEqual(0.06);
    expect(s.backHeight).toBeLessThanOrEqual(0.075);
    expect(s.belly.walkMax).toBeLessThanOrEqual(0.02);
    // ... but it walks: the belly never drags on the floor.
    expect(s.belly.walkMin).toBeGreaterThan(0.004);
  });

  it('has narrow shoulders and wide hips (hips 1.4x the shoulders or more)', () => {
    expect(s.hipToShoulder).toBeGreaterThanOrEqual(1.4);
    expect(s.shoulderWidth).toBeGreaterThan(0.03);
  });

  it('has big round ears 0.022 to 0.03 m tall, small beady eyes and 8 or more whiskers a side, 0.035 to 0.05 m long', () => {
    expect(s.ear.whole).toBeGreaterThanOrEqual(0.022);
    expect(s.ear.whole).toBeLessThanOrEqual(0.03);
    // Rounded, a little taller than wide, not a narrow leaf: the projected width is at least 60% of the height.
    expect(s.ear.width / s.ear.whole).toBeGreaterThan(0.6);
    expect(s.ear.width).toBeLessThan(s.ear.whole);
    expect(s.eyeRadius).toBeLessThan(0.0055);
    expect(s.whiskers.perSide).toBeGreaterThanOrEqual(8);
    expect(s.whiskers.minLength).toBeGreaterThanOrEqual(0.035);
    expect(s.whiskers.maxLength).toBeLessThanOrEqual(0.05);
  });

  it('has hand-like front paws (4 fingers and a thumb) and long hind feet that plant flat (1.6x the paw or more)', () => {
    expect(s.fingers).toBe(4);
    expect(s.thumb).toBe(true);
    expect(s.footToPaw).toBeGreaterThanOrEqual(1.6);
    // Standing, the sole lies flat (within 6 degrees) and both paws touch the floor (within 1.5 mm, never 1 mm under it).
    expect(Math.abs(s.hindFootTilt)).toBeLessThan(6);
    for (const gap of [s.hindFootGap, s.frontPawGap]) {
      expect(gap).toBeGreaterThan(-0.001);
      expect(gap).toBeLessThan(0.0015);
    }
  });

  it('shows about one body length of tail from the rump edge to the tip (0.9 to 1.1 BL)', () => {
    const m = new RatModel('haru');
    const t = m.anatomy().tail;
    m.dispose();
    expect(t.lengthBL).toBeGreaterThanOrEqual(0.9);
    expect(t.lengthBL).toBeLessThanOrEqual(1.1);
    expect(t.visible).toBeLessThan(t.length);
  });

  it('every variant keeps the pear (hips 1.4x the shoulders), the 60k triangle budget and its whiskers', () => {
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const a = m.anatomy();
      m.dispose();
      expect(a.triangles, id).toBeLessThanOrEqual(60000);
      expect(a.drawCalls, id).toBeLessThanOrEqual(3);
      expect(a.shape.hipToShoulder, id).toBeGreaterThanOrEqual(1.4);
      expect(a.shape.whiskers.perSide, id).toBeGreaterThanOrEqual(8);
      expect(a.shape.footToPaw, id).toBeGreaterThanOrEqual(1.6);
    }
  }, 60_000);
});
