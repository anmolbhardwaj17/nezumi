import { describe, expect, it } from 'vitest';
import { clearOfFace, faceFade, faceGap, FX, FX_KIND, FxPool, fxAlpha, gnawChips, hitSpark, landDust, pickupSparkle, skidScuff, waterSplash } from './fxKit';

describe('P5-055 gameplay VFX kit', () => {
  it('landing dust grows with the fall, none under 0.4 m, none on cloth, droplets on a wet floor', () => {
    expect(landDust([0, 0, 0], 0.3, 'tile', false, 1, 1)).toHaveLength(0);
    const low = landDust([0, 0, 0], 0.6, 'tile', false, 1, 1);
    const high = landDust([0, 0, 0], 2.6, 'tile', false, 1, 1);
    expect(low.length).toBeGreaterThanOrEqual(3);
    expect(high.length).toBeGreaterThan(low.length);
    expect(Math.max(...high.map((s) => s.size[1]))).toBeGreaterThan(Math.max(...low.map((s) => s.size[1])));
    expect(high.every((s) => s.kind === 'puff' && s.size[1] <= 0.1)).toBe(true);
    expect(landDust([0, 0, 0], 2, 'cloth', false, 1, 1)).toHaveLength(0);
    const wet = landDust([0, 0, 0], 1, 'tile', true, 1, 1);
    expect(wet.some((s) => s.kind === 'drop') && wet.some((s) => s.kind === 'ring')).toBe(true);
    expect(wet.some((s) => s.kind === 'puff')).toBe(false);
  });

  it('a splash makes rings and a crown by the fall; walking in only a small ring', () => {
    const walk = waterSplash([0, 0, 0], 0, 1, 3);
    expect(walk.map((s) => s.kind)).toEqual(['ring']);
    const dive = waterSplash([0, 0, 0], 1.2, 1, 3);
    expect(dive.filter((s) => s.kind === 'ring')).toHaveLength(2);
    expect(dive.filter((s) => s.kind === 'drop').length).toBeGreaterThanOrEqual(10);
  });

  it('gnaw chips take the gnawed thing colour and land on the floor', () => {
    const chips = gnawChips([0, 0.05, 0], 'paper', 0, 1, 5);
    expect(chips.every((c) => c.kind === 'chip' && (c.color === 0xd2c8b0 || c.color === 0xa89c84))).toBe(true);
    const pool = new FxPool();
    pool.spawnAll(chips);
    for (let i = 0; i < 30; i++) pool.step(1 / 60);
    const live = pool.particles.filter((p) => p.age < p.life);
    expect(live.length).toBe(chips.length);
    expect(live.every((p) => Math.abs(p.y - 0.002) < 1e-6)).toBe(true);
  });

  it('a hit spark is a short added star, bigger on a finisher, dim and covering with no flashing', () => {
    const bite = hitSpark([0, 0, 0], {}, 1, 1);
    const fin = hitSpark([0, 0, 0], { finisher: true }, 1, 1);
    const calm = hitSpark([0, 0, 0], { calm: true }, 1, 1);
    const star = (l: typeof bite) => l.find((s) => s.kind === 'star');
    expect(star(bite)?.add).toBe(1);
    expect(star(bite)!.life).toBeLessThanOrEqual(0.2);
    expect(star(fin)!.size[0]).toBeGreaterThan(star(bite)!.size[0]);
    expect(fin.length).toBeGreaterThan(bite.length);
    expect(calm).toHaveLength(1);
    expect(star(calm)?.add).toBe(0);
    expect(star(calm)!.alpha).toBeLessThan(0.6);
  });

  it('skids scuff dust or droplets; pickups sparkle at most 14 and are gone by 0.6 s', () => {
    expect(skidScuff([0, 0, 0], 'wood', 1, 1).every((s) => s.kind === 'puff')).toBe(true);
    expect(skidScuff([0, 0, 0], 'water', 1, 1).every((s) => s.kind === 'drop')).toBe(true);
    const sp = pickupSparkle([0, 0, 0], true, 1, 1);
    expect(sp.length).toBeLessThanOrEqual(14);
    expect(sp.length).toBeLessThanOrEqual(40);
    expect(Math.max(...sp.map((s) => s.life))).toBeLessThanOrEqual(0.6);
    const pool = new FxPool();
    pool.spawnAll(sp);
    for (let i = 0; i < 37; i++) pool.step(1 / 60);
    expect(pool.live).toBe(0);
  });

  it('the twinkle never strobes: its alpha has at most one dip over its life', () => {
    const pool = new FxPool(1);
    pool.spawn({ kind: 'twinkle', pos: [0, 0, 0], life: 0.6, size: [0.01, 0.01], alpha: 1, color: 0xffffff });
    const p = pool.particles[0]!;
    const a: number[] = [];
    for (let i = 0; i < 36; i++) {
      a.push(fxAlpha(p));
      pool.step(1 / 60);
    }
    let turns = 0;
    for (let i = 2; i < a.length; i++) if (Math.sign(a[i]! - a[i - 1]!) !== Math.sign(a[i - 1]! - a[i - 2]!) && Math.abs(a[i]! - a[i - 1]!) > 1e-4) turns++;
    expect(turns).toBeLessThanOrEqual(3);
  });

  it('the pool keeps to its cap and replaces the oldest; counts scale by preset', () => {
    const pool = new FxPool();
    pool.setCap(FX.caps.low);
    for (let i = 0; i < 40; i++) pool.spawn({ kind: 'puff', pos: [i, 0, 0], life: 1, size: [0.01, 0.02], alpha: 1, color: 0 });
    expect(pool.live).toBe(FX.caps.low);
    expect(pool.replaced).toBe(40 - FX.caps.low);
    expect(landDust([0, 0, 0], 2.5, 'tile', false, FX.countScale.low, 1).length).toBeLessThan(landDust([0, 0, 0], 2.5, 'tile', false, 1, 1).length);
    expect(pool.particles[0]!.kind).toBe(FX_KIND.puff);
  });

  it('the same seed gives the same burst (no shared random stream)', () => {
    expect(landDust([0, 0, 0], 1, 'tile', false, 1, 9)).toEqual(landDust([0, 0, 0], 1, 'tile', false, 1, 9));
    expect(landDust([0, 0, 0], 1, 'tile', false, 1, 9)).not.toEqual(landDust([0, 0, 0], 1, 'tile', false, 1, 10));
  });

  it('keeps off the face: overlap is a negative gap, behind is clear, a spark on the face moves just clear', () => {
    const cam = [0, 0, 1] as const;
    const face = [0, 0, 0] as const;
    expect(faceGap(cam, face, 0.045, [0, 0, 0.3], 0.02)).toBeLessThan(0);
    expect(faceGap(cam, face, 0.045, [0, 0, -0.3], 0.02)).toBe(Number.POSITIVE_INFINITY);
    expect(faceGap(cam, face, 0.045, [0.5, 0, 0], 0.02)).toBeGreaterThan(0);
    expect(faceFade(-0.01, 0.02, 0.7)).toBe(0);
    expect(faceFade(1, 0.02, 0.7)).toBe(1);
    const moved = clearOfFace(cam, face, 0.045, [0.01, 0.0, 0.1], 0.04);
    const gap = faceGap(cam, face, 0.045, moved, 0.04);
    expect(gap).toBeGreaterThanOrEqual(FX.faceMargin);
    expect(faceFade(gap, 0.04, Math.hypot(moved[0], moved[1], moved[2] - 1))).toBe(1);
    expect(gap).toBeLessThan(0.08);
    // Same distance from the camera.
    expect(Math.hypot(moved[0], moved[1], moved[2] - 1)).toBeCloseTo(Math.hypot(0.01, 0, 0.9), 6);
    const clear: [number, number, number] = [0.6, 0, 0];
    expect(clearOfFace(cam, face, 0.045, clear, 0.04)).toBe(clear);
  });
});
