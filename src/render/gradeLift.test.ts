import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { END_CARD_LIFT, gradeChannel, gradeLiftProblems, liftGrade, liftKey, NEUTRAL_GRADE, resolveGrade, type Grade } from './grade';
import { GradeRuntime } from './gradePass';
import type { RegionVariant } from './look';

const NIGHT: RegionVariant = { time: 'night', weather: 'clear', era: 'present' } as RegionVariant;

describe('grade lift (P7-097)', () => {
  it('keeps the base grade tints, saturation and contrast and layers toe and gain on it', () => {
    const base = resolveGrade('shotengai', NIGHT).grade;
    const g = liftGrade(base, { gain: [1.15, 1.15, 1.15], toe: 0.1 });
    expect(g.shadowTint).toEqual(base.shadowTint);
    expect(g.highlightTint).toEqual(base.highlightTint);
    expect(g.saturation).toBe(base.saturation);
    expect(g.contrast).toBe(base.contrast);
    expect(g.gain).toEqual([1.15, 1.15, 1.15].map((v, i) => v * (base.gain[i] as number)));
    expect(g.toe).toBeCloseTo(base.toe + 0.1, 9);
    // The base is not changed.
    expect(base.toe).toBe(resolveGrade('shotengai', NIGHT).grade.toe);
  });

  it('lifts the darks, keeps black black and stays monotone', () => {
    const g: Grade = liftGrade(NEUTRAL_GRADE, END_CARD_LIFT);
    expect(gradeChannel(g, 1, 0)).toBe(0);
    expect(gradeChannel(g, 1, 0.04)).toBeGreaterThan(0.05);
    let last = -1;
    for (let i = 0; i <= 100; i++) {
      const y = gradeChannel(g, 1, i / 100);
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
  });

  it('clamps to the monotone ranges and checks its fields', () => {
    const g = liftGrade({ ...NEUTRAL_GRADE, toe: 0.45, gain: [1.3, 1.3, 1.3] }, { toe: 0.3, gain: [1.2, 1.2, 1.2] });
    expect(g.toe).toBe(0.5);
    expect(g.gain).toEqual([1.4, 1.4, 1.4]);
    expect(gradeLiftProblems({ gain: [1.1, 1.1, 1.1], toe: 0.1 }, 's')).toEqual([]);
    expect(gradeLiftProblems({ toe: 0.9 }, 's').length).toBe(1);
    expect(gradeLiftProblems({ saturation: 2 } as never, 's').length).toBeGreaterThan(0);
    expect(liftKey({ toe: 0.1, gain: [1.15, 1.15, 1.15] })).toBe(liftKey({ gain: [1.15, 1.15, 1.15], toe: 0.1 }));
  });
});

describe('GradeRuntime lift and cache (P7-097)', () => {
  it('shows the lifted grade of the region and drops back to the region grade', () => {
    const rt = new GradeRuntime();
    rt.target('shotengai', NIGHT, 0);
    expect(rt.info().key).toBe('shotengai/night/*');
    rt.setLift({ toe: 0.1 }, 0);
    expect(rt.info().key).toBe('shotengai/night/* + lift t0.1');
    expect(rt.info().cached).toContain('shotengai/night/* + lift t0.1');
    rt.setLift(null, 0);
    expect(rt.info().key).toBe('shotengai/night/*');
    rt.dispose();
  });

  it('never evicts the LUT it just built when the cache is full (it drew the identity before)', () => {
    const rt = new GradeRuntime();
    for (const r of ['den', 'ramen_kitchen', 'shotengai', 'back_alley']) rt.prepare(r, NIGHT, null);
    rt.target('den', NIGHT, 0);
    for (const toe of [0.05, 0.1, 0.15, 0.2]) {
      rt.setLift({ toe }, 0);
      const info = rt.info();
      expect(info.cached).toContain(info.key);
    }
    rt.dispose();
  });

  it('uploads the snapshot LUT with the first prepare, so a fade cut short makes no new GPU texture (P3-040)', () => {
    const rt = new GradeRuntime();
    const uploaded: THREE.Texture[] = [];
    const renderer = { initTexture: (t: THREE.Texture) => uploaded.push(t) } as unknown as THREE.WebGLRenderer;
    rt.prepare('den', NIGHT, renderer);
    rt.prepare('ramen_kitchen', NIGHT, renderer);
    const snap = uploaded.filter((t) => t.name === 'Grade.~snapshot');
    expect(snap.length).toBe(1);
    const bytes = rt.bytes();
    // A connector hand over: a fade to the kitchen cut short by the next target.
    const bound: THREE.Texture[] = [];
    const effect = { bind: (a: THREE.Texture) => bound.push(a) } as unknown as Parameters<GradeRuntime['update']>[1];
    rt.target('den', NIGHT, 0);
    rt.target('ramen_kitchen', NIGHT, 1.2);
    rt.update(0.3, effect);
    rt.target('den', NIGHT, 1.2);
    rt.update(0.1, effect);
    expect(rt.info().from).toBe('~snapshot');
    expect(bound[bound.length - 1]).toBe(snap[0]);
    expect(rt.bytes()).toBe(bytes);
    rt.dispose();
  });
});
