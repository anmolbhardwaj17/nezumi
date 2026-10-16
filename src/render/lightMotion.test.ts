import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { LightMotionSet, lightMotionCalm, lightMotionSync, quadCard } from './lightMotion';

const DT = 1 / 60;

function sweepSet(): { set: LightMotionSet; levels: number[] } {
  const root = new THREE.Group();
  const set = new LightMotionSet(root);
  const levels: number[] = [];
  set.addFlicker({ id: 'neon', kind: 'neon', seed: 3, apply: (s) => levels.push(s.level) });
  set.addSweep({
    id: 'cars',
    kind: 'headlight',
    mode: 'spot',
    geometry: quadCard([{ o: [0, 0, 0], a: [4, 0, 0], b: [0, 2, 0], fade: [1, 0, 0, 0.5] }]),
    color: 0xffffff,
    gain: 1,
    every: { min: 25, max: 60, dur: 3, seed: 9 },
    spot: { cone: [30, 10], spill: 0, reach: 4 },
    path: (u) => ({ lamp: [u * 4, 0.5, 3], dir: [0, 0, -1] }),
    focus: (u) => [u * 4, 1, 0],
    focusRadius: 1,
  });
  set.addSweep({
    id: 'train',
    kind: 'train',
    mode: 'band',
    geometry: quadCard([{ o: [0, 7, -4], a: [40, 0, 0], b: [0, 0, 8] }]),
    color: 0xffffff,
    gain: 0.1,
    train: { dur: 6 },
    band: { from: 48, to: -8, half: 6, period: 1.6, duty: 0.45, y: [4, 7.2] },
    focus: (u) => [48 - 56 * u, 7, 0],
    focusRadius: 4,
  });
  return { set, levels };
}

afterEach(() => {
  lightMotionCalm.on = false;
  lightMotionCalm.force = null;
  lightMotionSync.train = null;
});

describe('light motion set (P2B-026)', () => {
  it('a sweep card is drawn only during its pass (shown before the first update so the warm up compiles it)', () => {
    const { set } = sweepSet();
    const p0 = set.probe();
    expect(p0.sweeps.length).toBe(2);
    const mesh = set.root.children.find((c) => c.name === 'sweep:cars') as THREE.Mesh;
    expect(mesh.visible).toBe(true);
    set.update(0);
    expect(mesh.visible).toBe(false);
    const next = set.probe().sweeps[0]?.next as number;
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThanOrEqual(25);
    set.update(next + 1.5);
    expect(mesh.visible).toBe(true);
    expect(set.probe().sweeps[0]?.level).toBeCloseTo(1, 3);
    set.update(next + 3.01);
    expect(mesh.visible).toBe(false);
  });

  it('the train light peaks on the audio swell peak (same sim clock)', () => {
    const { set } = sweepSet();
    const swell = { start: 20, sec: 10, peak: 24 };
    lightMotionSync.train = () => swell;
    let on = 0;
    for (let i = 0; i < 600; i++) {
      set.update(19 + i * DT);
      if ((set.probe().sweeps.find((x) => x.id === 'train')?.level ?? 0) > 0) on++;
    }
    // A 6 s pass around the peak (the probe keeps the step of the highest level).
    expect(on * DT).toBeGreaterThan(5.9);
    const pk = set.probe().sweeps.find((x) => x.id === 'train')?.lastPeak;
    expect(pk?.level).toBeGreaterThan(0.999);
    expect(Math.abs((pk?.t ?? 0) - swell.peak)).toBeLessThan(DT);
  });

  it('calm (no flashing or reduced motion): flickers hold one value, a sweep fades in place', () => {
    const { set, levels } = sweepSet();
    lightMotionCalm.on = true;
    set.trigger('cars', 10);
    const foci = new Set<string>();
    for (let t = 10; t < 13; t += DT) {
      set.update(t);
      const s = set.probe().sweeps[0];
      if (s && s.level > 0) foci.add(s.focus.join(','));
    }
    expect(new Set(levels).size).toBe(1);
    expect(foci.size).toBe(1);
    expect(set.probe().calm).toBe(true);
    lightMotionCalm.on = false;
    levels.length = 0;
    for (let t = 30; t < 32; t += DT) set.update(t);
    expect(new Set(levels).size).toBeGreaterThan(3);
  });

  it('darkest finds the flicker phase with the least light', () => {
    const { set } = sweepSet();
    const d = set.darkest(0, 20);
    expect(d.level).toBeLessThan(0.7);
    expect(d.each[0]?.id).toBe('neon');
  });

  it('quadCard fades its open edges (uv and fade attributes)', () => {
    const g = quadCard([{ o: [0, 0, 0], a: [4, 0, 0], b: [0, 2, 0], fade: [1, 0, 0, 0.5] }]);
    const f = g.getAttribute('cardFade');
    expect(f.getX(0)).toBeCloseTo(0.25, 6);
    expect(f.getW(0)).toBeCloseTo(0.25, 6);
    expect(g.getAttribute('uv').count).toBe(4);
  });
});
