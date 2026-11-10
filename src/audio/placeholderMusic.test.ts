import { describe, expect, it } from 'vitest';
import {
  CH2_STEM_IDS,
  MUSIC_RATE,
  STEM_IDS,
  STEM_PIECE,
  STEM_SPECS,
  STINGER_KINDS,
  StemJob,
  bandShare,
  barSeconds,
  dominantPitchClass,
  isOneShotStem,
  loopSamples,
  peakDb,
  renderStem,
  renderStinger,
  stemSeed,
  stingerSeconds,
  type StemId,
} from './placeholderMusic';
import { ceiling, limiterCurveDb, limiterTrim } from './music';
import { STEADY_DRIFT, calibrationMs, carefulUnits, threadCpuNow } from '../testing/cpuBudget';

/** Two loops of a stem as a looping player plays them (the offline render of 2 loops). */
const twoLoops = (x: Float32Array): Float32Array => {
  const out = new Float32Array(x.length * 2);
  out.set(x, 0);
  out.set(x, x.length);
  return out;
};
/**
 * P5-088: the first sample index where two renders differ bit for bit (-1: identical, the lengths included). vitest's
 * deep `toEqual` walks a 600k sample Float32Array element by element through its generic equality: about 0.5 s a stem,
 * 11 s of CPU for the seed test (25 s under load, killed by the CPU watchdog). This loop is about 1 ms a stem.
 */
const firstDiff = (a: Float32Array, b: Float32Array): number => {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return i;
  return -1;
};
const stems = new Map<StemId, Float32Array>(STEM_IDS.map((id) => [id, renderStem(id)]));
const stem = (id: StemId): Float32Array => stems.get(id) as Float32Array;

describe('placeholder music stems (P2B-017)', () => {
  it('the same seed gives identical samples (rendered in one go or in pieces); another seed differs', () => {
    for (const id of STEM_IDS) {
      const again = new StemJob(id, stemSeed(id));
      // P2B-114: pieces of an odd size split notes, partials and the finishing passes anywhere.
      while (!again.step(STEM_PIECE + 777)) {
        /* a piece a slice, as the game renders it */
      }
      expect(firstDiff(again.samples, stem(id)), `${id}: first sample that differs (pieces vs one go)`).toBe(-1);
      expect(firstDiff(renderStem(id), stem(id)), `${id}: first sample that differs (one go, twice)`).toBe(-1);
      const other = renderStem(id, stemSeed(id) + 1);
      let diff = 0;
      for (let i = 0; i < other.length; i++) diff = Math.max(diff, Math.abs((other[i] as number) - (stem(id)[i] as number)));
      expect(diff).toBeGreaterThan(1e-4);
      // The comparison bites: it finds the other seed's first different sample.
      expect(firstDiff(other, stem(id))).toBeGreaterThanOrEqual(0);
    }
  });

  it('the loop is the bar grid within 1 sample (at 22.05, 44.1 and 48 kHz)', () => {
    for (const id of STEM_IDS) {
      const s = STEM_SPECS[id];
      for (const rate of [MUSIC_RATE, 44100, 48000]) {
        const grid = s.bars * barSeconds(s) * rate;
        expect(Math.abs(loopSamples(s, rate) - grid)).toBeLessThanOrEqual(1);
      }
      expect(stem(id).length).toBe(loopSamples(s));
    }
    expect(barSeconds(STEM_SPECS.mus_den_theme)).toBeCloseTo((4 * 60) / 70, 9);
    expect(STEM_SPECS.mus_den_theme.bars).toBe(8);
    expect(STEM_SPECS.mus_stealth_ch1.bars).toBe(8);
    expect(STEM_SPECS.mus_chase.bpm).toBe(150);
    expect(STEM_SPECS.mus_den_theme.bpm).toBe(70);
    // Tension shares the bed's tempo, and the chase bar divides the bed bar (the layers stack on one grid).
    expect(STEM_SPECS.mus_tension_layer.bpm).toBe(STEM_SPECS.mus_stealth_ch1.bpm);
    expect(barSeconds(STEM_SPECS.mus_stealth_ch1) / barSeconds(STEM_SPECS.mus_chase)).toBe(2);
  });

  it('2 loops play seamlessly: the jump across the loop point is no bigger than the stem\'s own steps', () => {
    // P3-046: a one-shot (a sting) is never looped; its own test checks it ends in silence.
    for (const id of STEM_IDS.filter((i) => !isOneShotStem(i))) {
      const x = twoLoops(stem(id));
      const n = stem(id).length;
      // P5-088: a typed array sorts numerically in native code (a boxed number[] with a comparator took 4.6 s of CPU).
      const sorted = new Float64Array(x.length - 1);
      for (let i = 1; i < x.length; i++) sorted[i - 1] = Math.abs((x[i] as number) - (x[i - 1] as number));
      sorted.sort();
      const p999 = sorted[Math.floor(sorted.length * 0.999)] as number;
      expect(Math.abs((x[n] as number) - (x[n - 1] as number))).toBeLessThanOrEqual(p999);
    }
  });

  it('every stem peaks under -12 dBFS and has no DC offset', () => {
    for (const id of STEM_IDS) {
      const x = twoLoops(stem(id));
      expect(peakDb(x)).toBeLessThan(-12);
      let sum = 0;
      for (const v of x) sum += v;
      expect(Math.abs(sum / x.length)).toBeLessThan(1e-5);
    }
  });

  it('every stem has its energy in the expected band', () => {
    const r = MUSIC_RATE;
    // The bass stems (the stealth bed: a low pad and a bass walk; the chase: kick and bass): over half under 300 Hz.
    expect(bandShare(stem('mus_stealth_ch1'), r, 0, 300)).toBeGreaterThan(0.5);
    expect(bandShare(stem('mus_chase'), r, 0, 300)).toBeGreaterThan(0.5);
    // Tension (ticks and a high drone): over 0.3 above 2 kHz.
    expect(bandShare(stem('mus_tension_layer'), r, 2000, r / 2)).toBeGreaterThan(0.3);
    // The den theme is warm (little over 2 kHz); the cooking plucks sit in the mids; the title is a low pad and plucks.
    expect(bandShare(stem('mus_den_theme'), r, 2000, r / 2)).toBeLessThan(0.1);
    expect(bandShare(stem('mus_cooking'), r, 300, 2000)).toBeGreaterThan(0.5);
    expect(bandShare(stem('mus_title'), r, 0, 2000)).toBeGreaterThan(0.9);
  });

  it('P2B-113: the flashback, sakazuki and ending stems fit their scenes and sit in D', () => {
    const r = MUSIC_RATE;
    // Flashback: the music box carries it (most energy in the mids, 0.64 measured), sepia (almost nothing over 2 kHz).
    expect(bandShare(stem('mus_flashback'), r, 300, 2000)).toBeGreaterThan(0.5);
    expect(bandShare(stem('mus_flashback'), r, 2000, r / 2)).toBeLessThan(0.05);
    // Sakazuki: low and ceremonial (0.76 under 300 Hz), the taiko and the drone under 150 Hz (0.37), the flute above
    // them (0.24 between 300 Hz and 2 kHz), no bright top.
    expect(bandShare(stem('mus_sakazuki'), r, 0, 300)).toBeGreaterThan(0.6);
    expect(bandShare(stem('mus_sakazuki'), r, 0, 150)).toBeGreaterThan(0.25);
    expect(bandShare(stem('mus_sakazuki'), r, 300, 2000)).toBeGreaterThan(0.1);
    expect(bandShare(stem('mus_sakazuki'), r, 2000, r / 2)).toBeLessThan(0.05);
    // Ending: warm like the den theme (little over 2 kHz), a full low end.
    expect(bandShare(stem('mus_ending'), r, 2000, r / 2)).toBeLessThan(0.05);
    expect(bandShare(stem('mus_ending'), r, 0, 300)).toBeGreaterThan(0.6);
    // One key family: D is the strongest pitch class in all three.
    for (const id of ['mus_flashback', 'mus_sakazuki', 'mus_ending'] as const) expect(dominantPitchClass(stem(id), r)).toBe(2);
    // Slow scenes: tempos and grids as specified.
    expect([STEM_SPECS.mus_flashback.bpm, STEM_SPECS.mus_sakazuki.bpm, STEM_SPECS.mus_ending.bpm]).toEqual([60, 64, 70]);
  });

  it('bed, tension and chase stack: one key (D), under -3 dBFS summed, and the limiter chain never adds level', () => {
    const bed = stem('mus_stealth_ch1');
    const tension = stem('mus_tension_layer');
    const chase = stem('mus_chase');
    expect(dominantPitchClass(bed, MUSIC_RATE)).toBe(2);
    expect(dominantPitchClass(tension, MUSIC_RATE)).toBe(dominantPitchClass(bed, MUSIC_RATE));
    for (const id of ['mus_title', 'mus_cooking'] as const) expect(dominantPitchClass(stem(id), MUSIC_RATE)).toBe(2);
    // The layers loop on one grid (12.8 s twice in the bed's 25.6 s): sum them sample by sample.
    let peak = 0;
    for (let i = 0; i < bed.length; i++) {
      const v = (bed[i] as number) + (tension[i % tension.length] as number) + (chase[i % chase.length] as number);
      // Through the master chain: the compressor curve, its makeup gain and the trim (static), then the ceiling.
      const a = Math.abs(v);
      const db = a > 0 ? 20 * Math.log10(a) : -200;
      const makeup = 1 / limiterTrim();
      const out = ceiling(Math.sign(v) * Math.pow(10, limiterCurveDb(db) / 20) * makeup * limiterTrim());
      peak = Math.max(peak, Math.abs(out));
    }
    expect(20 * Math.log10(peak)).toBeLessThan(-3);
  });

  it('stingers: caught, complete, chapter and detected are short, quiet and end in silence', () => {
    for (const k of STINGER_KINDS) {
      const x = renderStinger(k);
      expect(x.length).toBe(Math.round(stingerSeconds(k) * MUSIC_RATE));
      expect(peakDb(x)).toBeLessThan(-12);
      expect(peakDb(x)).toBeGreaterThan(-20);
      expect(Math.abs(x[x.length - 1] as number)).toBeLessThan(1e-3);
      expect(firstDiff(renderStinger(k), x), `${k}: first sample that differs`).toBe(-1);
    }
    // The caught tone falls (more low energy in its second half), the complete arpeggio rises (more high energy late).
    const caught = renderStinger('caught');
    const half = caught.length >> 1;
    const low = (y: Float32Array): number => bandShare(y, MUSIC_RATE, 0, 120);
    expect(low(caught.subarray(half))).toBeGreaterThan(low(caught.subarray(0, half)));
    const done = renderStinger('complete');
    expect(dominantPitchClass(done, MUSIC_RATE)).toBe(2);
    // The chapter bell is low: most of its energy under 300 Hz.
    expect(bandShare(renderStinger('chapter'), MUSIC_RATE, 0, 300)).toBeGreaterThan(0.5);
  });
});

describe('stem render pieces (P2B-114)', () => {
  /** Most a piece may cost in calibration units (about 0.8 ms): a 2.5 ms slice plus a piece stays under 4 ms. */
  const PIECE_BUDGET_CU = 0.07;
  /**
   * CPU ms of this thread (P4-043, shared as `threadCpuNow` since P4-048). The process clock also counts V8's compiler
   * and GC helper threads: beside other work they put 1 ms or more on a 0.05 ms piece now and then (one piece read
   * 0.095 cu on the process clock, 0.010 on this one).
   */
  const threadNow = threadCpuNow;
  /** Thread CPU ms of every piece of a render of `id` in pieces of `budget` work units. */
  const pieces = (id: StemId, budget: number): number[] => {
    const job = new StemJob(id);
    const xs: number[] = [];
    for (;;) {
      const c0 = threadNow();
      const done = job.step(budget);
      xs.push(threadNow() - c0);
      if (done) return xs;
    }
  };
  /** Each piece's least over the renders (the same piece does the same work; noise only ever adds), the costliest of them. */
  const costliestOf = (renders: number[][]): number => {
    const first = renders[0] ?? [];
    return Math.max(...first.map((_, i) => Math.min(...renders.map((xs) => xs[i] ?? Infinity))));
  };
  /** Quick reading: three renders against one calibration, in calibration units. */
  const quickUnits = (id: StemId, cal: number): number => costliestOf(Array.from({ length: 3 }, () => pieces(id, STEM_PIECE).map((x) => x / cal)));
  /**
   * Careful reading (P4-043), for a stem the quick one put over budget: each render is bracketed by its own calibration
   * (before and after), so a move between performance and efficiency cores under load moves the reference with the
   * work, and a render whose two calibrations differ by more than STEADY_DRIFT is measured again. Least of `runs`
   * steady renders per piece (the steadiest ones when the machine never held still).
   */
  const carefulUnits = (id: StemId, runs = 5, tries = 10): { units: number; detail: string } => {
    const all: { drift: number; units: number[] }[] = [];
    for (let t = 0; t < tries && all.filter((r) => r.drift <= STEADY_DRIFT).length < runs; t++) {
      const before = calibrationMs();
      const xs = pieces(id, STEM_PIECE);
      const after = calibrationMs();
      const cal = Math.max(0.5, (before + after) / 2);
      all.push({ drift: Math.max(before, after) / Math.max(0.01, Math.min(before, after)), units: xs.map((x) => x / cal) });
    }
    const use = [...all].sort((a, b) => a.drift - b.drift).slice(0, runs);
    const units = costliestOf(use.map((r) => r.units));
    return { units, detail: `${all.length} renders, drifts ${use.map((r) => r.drift.toFixed(2)).join(' ')}` };
  };

  it('a piece is a small fraction of a slice on CPU (and a whole note would not be)', () => {
    // Judged in calibration units (CPU time over a reference loop, P2B-108), never wall ms, on this thread's clock. The
    // costliest piece reads 0.016 to 0.023 cu (the finale sting); 10x that is 0.16 to 0.23, well over the budget (P4-043
    // proved a 10x slower piece fails). Under load a quick reading can catch a core change between the calibration and
    // the render, so a stem over budget is measured again carefully before it fails.
    for (const id of STEM_IDS) pieces(id, STEM_PIECE);
    const cal = calibrationMs();
    const notes: string[] = [];
    let worst = 0;
    for (const id of STEM_IDS) {
      let u = quickUnits(id, cal);
      if (u >= PIECE_BUDGET_CU) {
        const c = carefulUnits(id);
        notes.push(`${id}: quick ${u.toFixed(3)} cu, careful ${c.units.toFixed(3)} cu (${c.detail})`);
        u = c.units;
      }
      worst = Math.max(worst, u);
      if (worst >= PIECE_BUDGET_CU) break; // over budget even measured carefully: fail now, not after every stem
    }
    expect(worst, `costliest piece ${worst.toFixed(3)} cu (calibration ${cal.toFixed(2)} ms) ${notes.join('; ')}`).toBeLessThan(PIECE_BUDGET_CU);
    // The guard bites: the stealth bed's low pad and bass rendered as whole notes (no split) cost far more (0.5 to 1.3 cu).
    const whole = Math.max(...pieces('mus_stealth_ch1', 600_000));
    expect(whole / cal, `whole notes ${(whole / cal).toFixed(3)} cu`).toBeGreaterThan(PIECE_BUDGET_CU);
  });
});

describe('Chapter 2 stems and the fight stingers (P3-022)', () => {
  it('pachinko is busy and bright and sits low; gadoshita is warm and slow; the fight and chase loops are driving and low', () => {
    const r = MUSIC_RATE;
    // Pachinko: most energy in the mids and highs (0.75 over 300 Hz measured), a real share over 1 kHz (0.22), 150 bpm, and
    // a peak 3 dB under the other beds (the parlor roar masks it).
    expect(bandShare(stem('mus_pachinko_floor'), r, 300, r / 2)).toBeGreaterThan(0.5);
    expect(bandShare(stem('mus_pachinko_floor'), r, 1000, r / 2)).toBeGreaterThan(0.12);
    expect(STEM_SPECS.mus_pachinko_floor.bpm).toBe(150);
    expect(peakDb(stem('mus_pachinko_floor'))).toBeLessThan(peakDb(stem('mus_stealth_ch2')) - 2.5);
    // Gadoshita: warm (almost nothing over 2 kHz), a full low end, the slow 75 bpm grid.
    expect(bandShare(stem('mus_gadoshita'), r, 2000, r / 2)).toBeLessThan(0.03);
    expect(bandShare(stem('mus_gadoshita'), r, 0, 300)).toBeGreaterThan(0.6);
    expect(STEM_SPECS.mus_gadoshita.bpm).toBe(75);
    // Fight and rival chase: taiko and bass carry them (over half under 300 Hz), 150 bpm.
    for (const id of ['mus_rat_fight', 'mus_ambush_chase'] as const) {
      expect(bandShare(stem(id), r, 0, 300)).toBeGreaterThan(0.5);
      expect(STEM_SPECS[id].bpm).toBe(150);
    }
    // One key family: D is the strongest pitch class in all five (so tension stacks on any of them).
    for (const id of CH2_STEM_IDS) expect(dominantPitchClass(stem(id), r), id).toBe(2);
    // Every Chapter 2 grid nests in the 75 bpm bar (3.2 s): the layers stay on the bed's bar lines.
    for (const id of CH2_STEM_IDS) {
      const k = barSeconds(STEM_SPECS.mus_stealth_ch1) / barSeconds(STEM_SPECS[id]);
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);
    }
  });

  it('every bed with tension, the rival chase and the fight all at once stays under -3 dBFS after the limiter', () => {
    const tension = stem('mus_tension_layer');
    const chase = stem('mus_ambush_chase');
    const fight = stem('mus_rat_fight');
    for (const id of ['mus_stealth_ch2', 'mus_pachinko_floor', 'mus_gadoshita'] as const) {
      const bed = stem(id);
      const n = Math.max(bed.length, fight.length);
      let peak = 0;
      for (let i = 0; i < n; i++) {
        const v = (bed[i % bed.length] as number) + (tension[i % tension.length] as number) + (chase[i % chase.length] as number) + (fight[i % fight.length] as number);
        const a = Math.abs(v);
        const db = a > 0 ? 20 * Math.log10(a) : -200;
        const out = ceiling(Math.sign(v) * Math.pow(10, limiterCurveDb(db) / 20));
        peak = Math.max(peak, Math.abs(out));
      }
      expect(20 * Math.log10(peak), id).toBeLessThan(-3);
    }
  });

  it('each Chapter 2 stem renders under its CPU budget (calibration units, least of three renders)', async () => {
    // Measured 1.6 to 4.3 cu (the den theme, the costliest Chapter 1 stem, 8.2): the budget sits between that and 3x.
    // P4-048: on the thread clock, and a stem over budget is measured again carefully (interleaved calibrations, least
    // over least) before it fails, so a core change between the calibration and the renders cannot fail it.
    const STEM_BUDGET_CU = 7.5;
    const cal = calibrationMs();
    for (const id of CH2_STEM_IDS) {
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const c0 = threadCpuNow();
        renderStem(id);
        best = Math.min(best, threadCpuNow() - c0);
      }
      let units = best / cal;
      let note = `${id} ${best.toFixed(1)} ms, calibration ${cal.toFixed(2)} ms`;
      if (units >= STEM_BUDGET_CU) {
        const c = await carefulUnits(() => renderStem(id), { rounds: 4 });
        note += `; ${c.detail}`;
        units = c.units;
      }
      expect(units, note).toBeLessThan(STEM_BUDGET_CU);
    }
  });

  it('the win stinger rises and sits in D; the knock out stinger falls', () => {
    const win = renderStinger('win');
    expect(dominantPitchClass(win, MUSIC_RATE)).toBe(2);
    const ko = renderStinger('knockout');
    const half = ko.length >> 1;
    const low = (y: Float32Array): number => bandShare(y, MUSIC_RATE, 0, 160);
    expect(low(ko.subarray(half))).toBeGreaterThan(low(ko.subarray(0, half)));
    expect(stingerSeconds('win')).toBeLessThan(2);
    expect(stingerSeconds('knockout')).toBeLessThan(2);
  });
});

describe('the Chapter 2 finale sting (P3-046)', () => {
  const id = 'mus_ch2_finale_sting' as const;
  const x = (): Float32Array => stem(id);
  const rms = (a: number, b: number): number => {
    const y = x().subarray(Math.round(a * MUSIC_RATE), Math.round(b * MUSIC_RATE));
    let e = 0;
    for (const v of y) e += v * v;
    return Math.sqrt(e / Math.max(1, y.length));
  };
  const db = (v: number): number => 20 * Math.log10(Math.max(1e-9, v));

  it('is a one-shot of 8 s (the requested file length) that starts on its hit and ends in silence', () => {
    expect(isOneShotStem(id)).toBe(true);
    expect(STEM_IDS.filter((i) => isOneShotStem(i))).toEqual([id, 'mus_ch3_finale_sting', 'mus_ch4_finale_sting', 'mus_shiro_walks_away', 'mus_ginko_oyabun_ceremony']);
    expect(x().length / MUSIC_RATE).toBeCloseTo(8, 3);
    // The hit is in the first 100 ms: the loudest 0.1 s of the stem's first half is within 6 dB of its peak.
    expect(peakDb(x().subarray(0, Math.round(0.1 * MUSIC_RATE)))).toBeGreaterThan(peakDb(x()) - 6);
    // No wrap: the last half second is far below the hit (over 40 dB down) and the last sample is silence.
    expect(db(rms(7.5, 8))).toBeLessThan(peakDb(x()) - 40);
    expect(Math.abs(x()[x().length - 1] as number)).toBeLessThan(1e-6);
  });

  it('the brass swells into the second hit: the level grows from beat 2 to the cut, and it sits low and in D', () => {
    // 1.4 to 2.4 s (the swell starting, the run gone) against 3.4 to 4.5 s (near the peak, before the second hit).
    expect(rms(3.4, 4.5)).toBeGreaterThan(rms(1.4, 2.4) * 2);
    // The second hit at 4.6 s: the loudest place after the first second.
    expect(peakDb(x().subarray(Math.round(4.55 * MUSIC_RATE), Math.round(4.9 * MUSIC_RATE)))).toBeGreaterThan(peakDb(x().subarray(Math.round(1 * MUSIC_RATE), Math.round(4.5 * MUSIC_RATE))));
    expect(bandShare(x(), MUSIC_RATE, 0, 300)).toBeGreaterThan(0.6);
    expect(bandShare(x(), MUSIC_RATE, 2000, MUSIC_RATE / 2)).toBeLessThan(0.05);
    expect(dominantPitchClass(x(), MUSIC_RATE)).toBe(2);
  });
});

describe('the Chapter 3 finale sting (P4-035)', () => {
  const id = 'mus_ch3_finale_sting' as const;
  const x = (): Float32Array => stem(id);
  const rms = (a: number, b: number): number => {
    const y = x().subarray(Math.round(a * MUSIC_RATE), Math.round(b * MUSIC_RATE));
    let e = 0;
    for (const v of y) e += v * v;
    return Math.sqrt(e / Math.max(1, y.length));
  };
  const db = (v: number): number => 20 * Math.log10(Math.max(1e-9, v));

  it('is a one-shot of 12 s (the requested file length) that opens on its soft hit and ends in silence', () => {
    expect(isOneShotStem(id)).toBe(true);
    expect(x().length / MUSIC_RATE).toBeCloseTo(12, 3);
    expect(peakDb(x().subarray(0, Math.round(0.15 * MUSIC_RATE)))).toBeGreaterThan(peakDb(x()) - 8);
    // No wrap: the last half second is far below the peak and the last sample is silence.
    expect(db(rms(11.5, 12))).toBeLessThan(peakDb(x()) - 40);
    expect(Math.abs(x()[x().length - 1] as number)).toBeLessThan(1e-6);
  });

  it('carries on after the hit (the strings and the flute), sits low and mid, and is in D', () => {
    // The phrase and the strings keep sounding through the middle (not a hit and silence).
    expect(db(rms(3, 7))).toBeGreaterThan(peakDb(x()) - 30);
    expect(bandShare(x(), MUSIC_RATE, 3000, MUSIC_RATE / 2)).toBeLessThan(0.05);
    expect(dominantPitchClass(x(), MUSIC_RATE)).toBe(2);
  });
});

describe('the Chapter 4 finale sting (P5-034)', () => {
  const id = 'mus_ch4_finale_sting' as const;
  const x = (): Float32Array => stem(id);
  const rms = (a: number, b: number): number => {
    const y = x().subarray(Math.round(a * MUSIC_RATE), Math.round(b * MUSIC_RATE));
    let e = 0;
    for (const v of y) e += v * v;
    return Math.sqrt(e / Math.max(1, y.length));
  };
  const db = (v: number): number => 20 * Math.log10(Math.max(1e-9, v));

  it('is a one-shot of 12 s (the requested file length) that opens on its deep hit and ends in silence', () => {
    expect(isOneShotStem(id)).toBe(true);
    expect(x().length / MUSIC_RATE).toBeCloseTo(12, 3);
    expect(peakDb(x().subarray(0, Math.round(0.15 * MUSIC_RATE)))).toBeGreaterThan(peakDb(x()) - 8);
    expect(db(rms(11.5, 12))).toBeLessThan(peakDb(x()) - 40);
    expect(Math.abs(x()[x().length - 1] as number)).toBeLessThan(1e-6);
  });

  it('carries on after the hit (the strings and the flute), sits low, and is in E (Gonzo\'s key)', () => {
    expect(db(rms(3, 7))).toBeGreaterThan(peakDb(x()) - 30);
    expect(bandShare(x(), MUSIC_RATE, 3000, MUSIC_RATE / 2)).toBeLessThan(0.05);
    expect(dominantPitchClass(x(), MUSIC_RATE)).toBe(4);
  });
});

describe('stem piece re-time (P3-043)', () => {
  it('renders the same stem to the same piece and times only that piece', async () => {
    const { retimePiece } = await import('./musicPlayer');
    const job = new StemJob('mus_stealth_ch1');
    let n = 0;
    while (!job.step(STEM_PIECE)) n++;
    // Wall ms are never asserted (cpuBudget rule): only that each piece, the first and the finishing one, re-times.
    for (const index of [0, Math.floor(n / 2), n]) {
      const ms = retimePiece('mus_stealth_ch1', index, null, 1);
      expect(Number.isFinite(ms) && ms >= 0, `piece ${index}`).toBe(true);
    }
  });
});
