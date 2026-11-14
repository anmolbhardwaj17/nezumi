import { describe, expect, it } from 'vitest';
import { solveGait } from './gait';
import { BEATS, breathShape, IDLE_LIFE, idleDebug, IdleMotion, idleSeed, vnoise } from './idleMotion';

/** Samples an idle life for `sec` s at 60 Hz. */
function run(seed: number, sec: number): { pitch: number[]; yaw: number[]; breath: number[]; beats: string[] } {
  const m = new IdleMotion(seed);
  const out = { pitch: [] as number[], yaw: [] as number[], breath: [] as number[], beats: [] as string[] };
  let last: string | null = null;
  for (let i = 0; i < sec * 60; i++) {
    m.step(1 / 60);
    const s = m.sample();
    out.pitch.push(s.head.pitch);
    out.yaw.push(s.head.yaw);
    out.breath.push(s.breath);
    if (s.beat && s.beat !== last) out.beats.push(s.beat);
    last = s.beat;
  }
  return out;
}

/**
 * How periodic a signal is: past its first zero crossing, the highest autocorrelation (mean removed, normalised) at any lag up
 * to `maxLag` s. A repeating loop scores near 1 at its period; slow noise drifts off and scores low.
 */
function periodicity(x: number[], rate = 60, maxLag = 10): { score: number; lag: number } {
  const n = x.length;
  const mean = x.reduce((a, b) => a + b, 0) / n;
  const d = x.map((v) => v - mean);
  const ac = (L: number): number => {
    let s = 0;
    for (let i = 0; i + L < n; i++) s += (d[i] as number) * (d[i + L] as number);
    return s / (n - L);
  };
  const a0 = ac(0) || 1;
  let L = 1;
  while (L < n / 2 && ac(L) > 0) L++;
  let best = { score: 0, lag: 0 };
  for (; L < Math.min(n / 2, maxLag * rate); L++) {
    const v = ac(L) / a0;
    if (v > best.score) best = { score: v, lag: L / rate };
  }
  return best;
}

describe('P7-254 idle life', () => {
  it('value noise is smooth, bounded and not periodic', () => {
    for (let x = 0; x < 50; x += 0.37) {
      const v = vnoise(x, 7);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
      expect(Math.abs(vnoise(x + 0.001, 7) - v)).toBeLessThan(0.01);
    }
    const a = Array.from({ length: 40 }, (_, i) => vnoise(i + 0.5, 3));
    const b = Array.from({ length: 40 }, (_, i) => vnoise(i + 20.5, 3));
    expect(a.slice(0, 20)).not.toEqual(b.slice(0, 20));
  });

  it('the breath inhales quicker than it exhales and peaks at 1', () => {
    expect(breathShape(0)).toBeCloseTo(0, 6);
    expect(breathShape(IDLE_LIFE.breath.inhale)).toBeCloseTo(1, 6);
    expect(breathShape(0.999)).toBeLessThan(0.01);
    expect(IDLE_LIFE.breath.inhale).toBeLessThan(0.5);
  });

  it('the head is almost still between beats: no single period dominates, the settle stays within about 1 deg', () => {
    const r = run(idleSeed('haru', 1), 60);
    // Pitch: the settle only (sniffs are the clip's), at most the settle amplitude.
    const range = Math.max(...r.pitch) - Math.min(...r.pitch);
    expect(range).toBeLessThan(2 * IDLE_LIFE.settle.pitch + 0.08);
    // No period repeats (the old idle's nod and rise came back the same every 0.48 s and 9.7 s).
    expect(periodicity(r.pitch).score).toBeLessThan(0.5);
    expect(periodicity(r.yaw).score).toBeLessThan(0.5);
  });

  it('the breath varies in rate and depth (no two breaths alike) and beats come on varied gaps, each kind in time', () => {
    const r = run(idleSeed('haru', 1), 240);
    // Breath peaks (local maxima over 0.3) and the gaps between them.
    const peaks: number[] = [];
    for (let i = 1; i < r.breath.length - 1; i++) if ((r.breath[i] as number) > 0.3 && (r.breath[i] as number) >= (r.breath[i - 1] as number) && (r.breath[i] as number) > (r.breath[i + 1] as number)) peaks.push(i);
    const gaps = peaks.slice(1).map((p, i) => (p - (peaks[i] as number)) / 60);
    const heights = peaks.map((p) => r.breath[p] as number);
    expect(peaks.length).toBeGreaterThan(150);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.25);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.3);
    // Every beat kind shows up over 4 minutes, and none of them more than 40% of the time.
    for (const b of BEATS) expect(r.beats, b.kind).toContain(b.kind);
    for (const b of BEATS) expect(r.beats.filter((k) => k === b.kind).length / r.beats.length, b.kind).toBeLessThan(0.4);
  });

  it('the old idle (the negative control) is a loop: its head pitch repeats', () => {
    idleDebug.old = true;
    try {
      const pitch: number[] = [];
      for (let i = 0; i < 60 * 60; i++) pitch.push(solveGait('idle', 0, i / 60).headPitch);
      expect(periodicity(pitch).score).toBeGreaterThan(0.6);
      expect(Math.max(...pitch) - Math.min(...pitch)).toBeGreaterThan(0.3);
    } finally {
      idleDebug.old = false;
    }
    expect(solveGait('idle', 0, 0.2).headPitch).toBe(solveGait('idle', 0, 2.9).headPitch);
  });

  it('is deterministic per seed, and two rats do not move in step', () => {
    const a = run(1234, 20);
    const b = run(1234, 20);
    const c = run(idleSeed('ginko'), 20);
    expect(a.breath).toEqual(b.breath);
    expect(a.pitch).toEqual(b.pitch);
    expect(c.breath).not.toEqual(a.breath);
    expect(idleSeed('tetsu')).not.toBe(idleSeed('ginko'));
  });
});

describe('P7-293 the idle cadence: rare, varied beats, never the same within 20 s', () => {
  /** Beat starts (kind, life clock s) over `sec` s at 60 Hz, and the head pitch at rest. */
  const starts = (seed: number, sec: number): { beats: Array<{ kind: string; t: number; amt: number; dur: number }>; restPitch: number[] } => {
    const m = new IdleMotion(seed);
    const beats: Array<{ kind: string; t: number; amt: number; dur: number }> = [];
    const restPitch: number[] = [];
    let last: string | null = null;
    for (let i = 0; i < sec * 60; i++) {
      m.step(1 / 60);
      const s = m.sample();
      if (s.beat && s.beat !== last) beats.push({ kind: s.beat, t: i / 60, amt: s.amt, dur: s.dur });
      if (s.beat === null || s.beat === 'hold') restPitch.push(s.head.pitch);
      last = s.beat;
    }
    return { beats, restPitch };
  };

  it('no kind of beat comes again within 20 s (a still hold may), and beats are at least 3.5 s apart', () => {
    for (const name of ['haru', 'ginko', 'miso', 'tetsu', 'pup', 'prisoner']) {
      const { beats } = starts(idleSeed(name, 3), 600);
      expect(beats.length, name).toBeGreaterThan(30);
      const lastAt = new Map<string, number>();
      for (const b of beats) {
        const at = lastAt.get(b.kind);
        if (b.kind !== 'hold' && at !== undefined) expect(b.t - at, `${name} ${b.kind} at ${b.t}`).toBeGreaterThanOrEqual(IDLE_LIFE.repeat - 0.05);
        lastAt.set(b.kind, b.t);
      }
    }
  });

  it('two beats of one kind are never the same: their size and length differ', () => {
    const { beats } = starts(idleSeed('haru', 1), 900);
    const sniffs = beats.filter((b) => b.kind === 'sniff');
    expect(sniffs.length).toBeGreaterThan(4);
    // Size and length together (they set the sniff's gain and speed) differ every time.
    const shapes = new Set(sniffs.map((b) => `${b.amt.toFixed(3)} ${b.dur.toFixed(3)}`));
    expect(shapes.size).toBe(sniffs.length);
  });

  it('the head at rest stays within 2 deg and has no dominant period', () => {
    for (const name of ['haru', 'ginko', 'tetsu']) {
      const { restPitch } = starts(idleSeed(name, 5), 120);
      const deg = (Math.max(...restPitch) - Math.min(...restPitch)) * (180 / Math.PI);
      expect(deg, name).toBeLessThan(2);
    }
    const r = run(idleSeed('miso', 2), 120);
    expect(periodicity(r.pitch).score).toBeLessThan(0.5);
  });

  it('the old cadence (the negative control) repeats a kind within 20 s', async () => {
    const { idleCadenceDebug } = await import('./idleMotion');
    idleCadenceDebug.old = true;
    try {
      const { beats } = starts(idleSeed('haru', 3), 120);
      const lastAt = new Map<string, number>();
      let soonest = Infinity;
      for (const b of beats) {
        const at = lastAt.get(b.kind);
        if (b.kind !== 'hold' && at !== undefined) soonest = Math.min(soonest, b.t - at);
        lastAt.set(b.kind, b.t);
      }
      expect(soonest).toBeLessThan(20);
    } finally {
      idleCadenceDebug.old = false;
    }
  });
});
