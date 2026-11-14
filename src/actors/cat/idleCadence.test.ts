import { describe, expect, it } from 'vitest';
import { idleCadenceDebug } from '../rat/idleMotion';
import { pupPose } from '../pup/pose';
import { catBreathPhase, earTwitch, idleGlance, sparseBeat, tailFlick } from './catPoses';

/** Starts (s) of a 0-based signal's non-zero runs over `sec` s at 60 Hz. */
const onsets = (f: (t: number) => number, sec: number): number[] => {
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < sec * 60; i++) {
    const v = f(i / 60);
    if (prev === 0 && v !== 0) out.push(i / 60);
    prev = v;
  }
  return out;
};
const minGap = (x: number[]): number => Math.min(...x.slice(1).map((v, i) => v - (x[i] as number)));

describe('P7-293 cat and pup idles: rare, varied beats and a still head', () => {
  it('a sparse beat starts at most once per window: two starts are 20 s or more apart', () => {
    for (const seed of [0.3, 1, 7.7, 42]) {
      const s = onsets((t) => (sparseBeat(t, 20, 9, 2.2, seed).u < 0 ? 0 : 1), 600);
      expect(s.length).toBeGreaterThan(15);
      expect(minGap(s)).toBeGreaterThanOrEqual(20);
    }
  });

  it("a standing cat's glance, ear twitches and tail flick never come again within 20 s, and each is its own size", () => {
    for (const seed of [1, 2.5, 9]) {
      const g = onsets((t) => idleGlance(t, seed).yaw, 600);
      expect(g.length).toBeGreaterThan(15);
      expect(minGap(g)).toBeGreaterThanOrEqual(20);
      expect(minGap(onsets((t) => earTwitch(t, 3.3, seed), 600))).toBeGreaterThanOrEqual(20);
      expect(minGap(onsets((t) => tailFlick(t, 5.5, 0.45, seed), 600))).toBeGreaterThanOrEqual(20);
      // The glance pitch stays small: the look is round, not up and down.
      let pitch = 0;
      for (let t = 0; t < 600; t += 0.05) pitch = Math.max(pitch, Math.abs(idleGlance(t, seed).pitch));
      expect(pitch * (180 / Math.PI)).toBeLessThan(1.5);
    }
    const peaks = new Set<string>();
    for (let t = 0; t < 600; t += 1 / 60) {
      const v = earTwitch(t, 3.3, 4);
      if (v > 0.55) peaks.add(v.toFixed(2).slice(0, 3));
    }
    expect(peaks.size).toBeGreaterThan(1);
  });

  it("a cat's breath has no fixed period (its rate wanders); the old one did", () => {
    const gaps = (): number[] => {
      const z = onsets((t) => (Math.sin(2 * Math.PI * catBreathPhase(t, 0.6, 1.3)) > 0 ? 1 : 0), 120);
      return z.slice(1).map((v, i) => v - (z[i] as number));
    };
    const g = gaps();
    expect(Math.max(...g) - Math.min(...g)).toBeGreaterThan(0.15);
    idleCadenceDebug.old = true;
    try {
      const o = gaps();
      expect(Math.max(...o) - Math.min(...o)).toBeLessThan(0.05);
    } finally {
      idleCadenceDebug.old = false;
    }
  });

  it("a pup's head: awake within 2 deg (no 1.4 Hz nod), asleep it keeps its angle over the breath", () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 60; t += 1 / 60) {
      const p = pupPose('awake', t, 1.7);
      lo = Math.min(lo, p.headPitch);
      hi = Math.max(hi, p.headPitch);
    }
    expect((hi - lo) * (180 / Math.PI)).toBeLessThan(2);
    for (let t = 0; t < 20; t += 0.1) {
      const p = pupPose('asleep', t, 0.4);
      expect(Math.abs(p.chestPitch + p.headPitch - 0.72)).toBeLessThan(0.0011);
    }
    idleCadenceDebug.old = true;
    try {
      let olo = Infinity;
      let ohi = -Infinity;
      for (let t = 0; t < 60; t += 1 / 60) {
        const p = pupPose('awake', t, 1.7);
        olo = Math.min(olo, p.headPitch);
        ohi = Math.max(ohi, p.headPitch);
      }
      expect((ohi - olo) * (180 / Math.PI)).toBeGreaterThan(5);
    } finally {
      idleCadenceDebug.old = false;
    }
  });
});
