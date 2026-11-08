import { describe, expect, it } from 'vitest';
import { CAT_LOOKS } from './catLook';
import { CatModel } from './catModel';
import { CAT_TRIANGLE_BUDGET_STAND, catShape } from './catShape';
import { catBoneIndex } from './catRig';

/** P4-054: each standing cat drawn to match its delivered art (portraits, Shiro's M23 key art). */
describe('cat looks match their art (P4-054)', () => {
  it('the market cat is a striped standing tom under the budget, its pattern points line up with the vertices', () => {
    const m = new CatModel({ look: 'market', shadow: false });
    const st = m.stats();
    expect(st.drawCalls).toBe(3);
    expect(st.triangles).toBeLessThanOrEqual(CAT_TRIANGLE_BUDGET_STAND);
    m.dispose();
    const s = catShape('market');
    expect(s.pattern).not.toBeNull();
    expect(s.pattern?.length).toBe(s.positions.length);
    expect(s.pattern?.every((v) => Number.isFinite(v))).toBe(true);
    // Striped: some fur carries the stripe mask.
    let striped = 0;
    for (let v = 0; v < s.tabby.length / 5; v++) if ((s.tabby[v * 5 + 4] as number) > 0.5) striped++;
    expect(striped).toBeGreaterThan(1000);
    // His right ear is torn (the portrait): the right ear has fewer vertices than the left.
    let left = 0;
    let right = 0;
    for (let v = 0; v < s.positions.length / 3; v++) {
      if (s.skinWeight[v * 4] !== 1) continue;
      const b = s.skinIndex[v * 4] as number;
      if (b === catBoneIndex('earL')) left++;
      if (b === catBoneIndex('earR')) right++;
    }
    expect(right).toBeLessThan(left);
    // A full tail: it reaches well past a bob's 12 cm.
    expect(s.bounds.min[2]).toBeLessThan(-0.38);
  });

  it('plain coats and the tabby carry no pattern points', () => {
    expect(catShape('shiro').pattern).toBeNull();
    expect(catShape('kit_shiro').pattern).toBeNull();
    expect(catShape('tabby').pattern).toBeNull();
  });

  it('eyes: Shiro and the market cat lidded and slit, the kitten round pupils and at most a sliver of lid', () => {
    const { shiro, kit_shiro: kit, market } = CAT_LOOKS;
    expect(shiro.lid).toBeLessThan(0.5);
    expect(market.lid).toBeLessThan(0.5);
    expect(shiro.pupilRound).toBe(0);
    expect(market.pupilRound).toBe(0);
    expect(kit.lid).toBeGreaterThanOrEqual(0.9);
    expect(kit.pupilRound).toBe(1);
    // Iris hues: Shiro ice blue (blue the highest), the market cat amber (red over green over blue).
    const [sr, sg, sb] = shiro.iris[0];
    expect(sb).toBeGreaterThan(sg);
    expect(sg).toBeGreaterThan(sr);
    const [mr, mg, mb] = market.iris[0];
    expect(mr).toBeGreaterThan(mg);
    expect(mg).toBeGreaterThan(mb);
  });

  it('the kitten eyes are set into the head: a flat lens nearly flush, a big iris to a thin edge, a big soft pupil (attempt 2)', () => {
    const kit = CAT_LOOKS.kit_shiro;
    // Its front stands under half as far out of the face as the other cats' (EYE.proud 0.0034).
    expect(kit.eyeProud ?? 1).toBeLessThan(0.0017);
    // The iris runs to near the opening's edge; the dark band is thin; the opening is round about the iris.
    const rim = kit.irisRim ?? [0.66, 0.8, 0.75];
    expect(rim[0]).toBeGreaterThanOrEqual(0.78);
    expect(rim[1] - rim[0]).toBeLessThanOrEqual(0.12);
    expect(kit.eyeSocket ?? 9).toBeLessThan(1);
    expect(kit.pupilR ?? 0.36).toBeGreaterThan(0.36);
    expect(kit.irisSoft ?? 0).toBeGreaterThan(0);
    // A flat lens: depth well under half its width (a ball bulged out at the sides).
    const e = catShape('kit_shiro').eyes.L;
    expect(e.r[2]).toBeLessThan(e.r[0] * 0.3);
    // The other cats keep the P4-008 eye.
    for (const look of ['shiro', 'market', 'tabby'] as const) {
      expect(CAT_LOOKS[look].eyeProud).toBeUndefined();
      expect(CAT_LOOKS[look].irisRim).toBeUndefined();
      expect(CAT_LOOKS[look].eyeSocket).toBeUndefined();
    }
  });

  it('the kitten face tapers with cheek fluff below the eyes: wider low at the cheeks than a plain head (attempt 2)', () => {
    expect(CAT_LOOKS.kit_shiro.head?.ruff ?? 0).toBeGreaterThan(0);
    const s = catShape('kit_shiro');
    // Head vertices (skinned to the head bone alone) under the eyes reach further out to the side than the cheek prims alone.
    const eyeY = s.eyes.L.center[1];
    let wideLow = 0;
    for (let v = 0; v < s.positions.length / 3; v++) {
      if (s.skinWeight[v * 4] !== 1 || s.skinIndex[v * 4] !== catBoneIndex('head')) continue;
      const y = s.positions[v * 3 + 1] as number;
      if (y < eyeY) wideLow = Math.max(wideLow, Math.abs(s.positions[v * 3] as number));
    }
    // The cheeks alone reach about 0.103 m (cat space); the fluff takes the outline to about 0.114.
    expect(wideLow).toBeGreaterThan(0.108);
  });

  it('the eyes look forward more than the alley cat and stay apart, one each side', () => {
    for (const look of ['shiro', 'kit_shiro', 'market'] as const) {
      const s = catShape(look);
      const L = s.eyes.L;
      const R = s.eyes.R;
      expect(L.center[0]).toBeGreaterThan(0.015);
      // Mirrored within the eye march's tolerance (0.2 mm).
      expect(R.center[0]).toBeCloseTo(-L.center[0], 3);
      // The look axis is mostly forward (+z).
      expect(L.axes[2][2]).toBeGreaterThan(0.95);
    }
  });
});
