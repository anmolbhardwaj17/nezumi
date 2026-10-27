import { describe, expect, it } from 'vitest';
import { CAT_LOOKS } from './catLook';
import { CatModel } from './catModel';
import { CAT_TRIANGLE_BUDGET_STAND, catShape } from './catShape';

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
      if (b === 6) left++;
      if (b === 7) right++;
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

  it('eyes: Shiro and the market cat lidded and slit, the kitten round pupils and no lid', () => {
    const { shiro, kit_shiro: kit, market } = CAT_LOOKS;
    expect(shiro.lid).toBeLessThan(0.5);
    expect(market.lid).toBeLessThan(0.5);
    expect(shiro.pupilRound).toBe(0);
    expect(market.pupilRound).toBe(0);
    expect(kit.lid).toBeGreaterThan(1);
    expect(kit.pupilRound).toBe(1);
    // Iris hues: Shiro ice blue (blue the highest), the market cat amber (red over green over blue).
    const [sr, sg, sb] = shiro.iris[0];
    expect(sb).toBeGreaterThan(sg);
    expect(sg).toBeGreaterThan(sr);
    const [mr, mg, mb] = market.iris[0];
    expect(mr).toBeGreaterThan(mg);
    expect(mg).toBeGreaterThan(mb);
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
