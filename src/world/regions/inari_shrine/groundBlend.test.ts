import { describe, expect, it } from 'vitest';
import { LIP_ARRIS, lipJoints, lipShade, lipStones, stepLipGeometry, type StepLip } from './groundBlend';
import { PAVE, SANDO, STEPS, STEPS_TOP_X, stepTop } from './layout';

const LIP: StepLip = { x: STEPS_TOP_X, z0: STEPS.z0, z1: STEPS.z1, tread: stepTop(STEPS.n - 1), paveZ: [SANDO.z0, SANDO.z1], paveTop: PAVE };

describe('P7-315 the lip at the top of the steps', () => {
  const stones = lipStones(LIP);

  it('spans the steps with stones of their own widths, joints between them', () => {
    expect(stones.length).toBeGreaterThanOrEqual(4);
    expect(stones[0]!.za).toBeCloseTo(LIP.z0, 5);
    expect(stones[stones.length - 1]!.zb).toBeCloseTo(LIP.z1, 5);
    const widths = stones.map((s) => s.zb - s.za);
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(0.05);
    for (let i = 1; i < stones.length; i++) expect(stones[i]!.za).toBeGreaterThan(stones[i - 1]!.zb);
    expect(lipJoints(stones).length).toBe(stones.length - 1);
  });

  it('never lies level with the paving (no z fighting) and stays under the 2 cm rule', () => {
    for (const s of stones) {
      const onPave = s.zb > LIP.paveZ[0] && s.za < LIP.paveZ[1];
      if (onPave) expect(s.top).toBeGreaterThan(LIP.paveTop + 0.001);
      expect(s.top).toBeLessThan(LIP.paveTop + 0.005);
      expect(s.top).toBeGreaterThan(0.004);
    }
  });

  it('breaks the nosing line: overhangs and fronts differ stone to stone', () => {
    const fronts = stones.map((s) => Math.min(...s.outline.map((p) => p[0])));
    expect(Math.max(...fronts) - Math.min(...fronts)).toBeGreaterThan(0.008);
    for (const s of stones) {
      // The overhang never reaches more than 2 cm over the top step's tread.
      for (const [x] of s.outline) expect(x).toBeGreaterThan(LIP.x - 0.02 - 0.016);
    }
  });

  it('builds a stone geometry with uv and normals, facing up on top', () => {
    const g = stepLipGeometry(LIP, 1.2);
    const n = g.getAttribute('normal');
    expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
    let up = 0;
    for (let i = 0; i < n.count; i++) if (n.getY(i) > 0.9) up++;
    expect(up).toBeGreaterThan(stones.length * 9);
    g.dispose();
  });

  it('P7-330: shades the fronts (a darker foot, a lighter arris, stains, a little under 1 on average); the tops carry no colour', () => {
    const g = stepLipGeometry(LIP, 1.2, 'sides');
    const c = g.getAttribute('color');
    const p = g.getAttribute('position');
    expect(c.count).toBe(p.count);
    let sum = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < c.count; i++) {
      sum += c.getY(i);
      lo = Math.min(lo, c.getY(i));
      hi = Math.max(hi, c.getY(i));
    }
    expect(sum / c.count).toBeGreaterThan(0.7);
    expect(sum / c.count).toBeLessThan(1.1);
    expect(hi - lo).toBeGreaterThan(0.4);
    expect(lipShade(0, 5, 0)).toBeLessThan(lipShade(0, 5, LIP_ARRIS));
    expect(lipShade(0, 5, LIP_ARRIS)).toBeLessThan(lipShade(0, 5, 1));
    expect(stepLipGeometry(LIP, 1.2, 'top').getAttribute('color')).toBeUndefined();
    g.dispose();
  });
});
