/**
 * P3-048 (Anmol 2026-10-21: the running steps were high pitched and annoying after 10 to 20 s): every movement foley
 * placeholder is rendered offline (the pure synth, at the highest pitch jitter it can play at) and measured. Spectral
 * centroid under 1.5 kHz, little energy over 4 kHz, a soft onset, the step peak at least 12 dB under the P2B-015 level,
 * pipe and metal steps a dull tap, and per step variation.
 */
import { describe, expect, it } from 'vitest';
import { FOLEY_FILE_CUTOFF, FOLEY_FILE_TRIM, FOLEY_MIX, FoleyPicker, foleyBases, foleyPlayGain, foleySurface, SPEED_GAIN, stepBase, VARIANTS, WET_SURFACES, type SpeedClass } from './foley';
import { FOLEY_RATE, foleySpec, foleyTake, type FoleyTimbre } from './placeholders';
import { SURFACES, type Surface } from '../systems/noise';

/** In place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = (re[b] as number) * wr - (im[b] as number) * wi;
        const xi = (re[b] as number) * wi + (im[b] as number) * wr;
        re[b] = (re[a] as number) - xr;
        im[b] = (im[a] as number) - xi;
        re[a] = (re[a] as number) + xr;
        im[a] = (im[a] as number) + xi;
      }
    }
  }
}

/**
 * The spectrum of a whole take as it plays at `rate` x pitch (no window: a take starts near 0 and fades out, so the
 * onset, where the harshness was, counts in full). Returns the magnitude weighted centroid and the energy share over 4 kHz.
 */
function spectrum(data: Float32Array, pitch = 1): { centroid: number; over4k: number } {
  let n = 1;
  while (n < data.length * 2) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < data.length; i++) re[i] = data[i] as number;
  fft(re, im);
  let num = 0;
  let den = 0;
  let eAll = 0;
  let eHi = 0;
  for (let k = 1; k < n / 2; k++) {
    const hz = ((k * FOLEY_RATE) / n) * pitch;
    const p = (re[k] as number) ** 2 + (im[k] as number) ** 2;
    const m = Math.sqrt(p);
    num += m * hz;
    den += m;
    eAll += p;
    if (hz > 4000) eHi += p;
  }
  return { centroid: num / den, over4k: eHi / eAll };
}

const peakOf = (d: Float32Array): number => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Seconds from the first sample over 10 percent of the peak to the peak itself (the onset). */
function riseSec(d: Float32Array): number {
  const pk = peakOf(d);
  let i0 = -1;
  let ip = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i] as number);
    if (i0 < 0 && a >= 0.1 * pk) i0 = i;
    if (a === pk) {
      ip = i;
      break;
    }
  }
  return (ip - Math.max(0, i0)) / FOLEY_RATE;
}

/** The largest step between two samples, as a share of the peak (a click is a big jump in one sample). */
function maxJump(d: Float32Array): number {
  let j = 0;
  for (let i = 1; i < d.length; i++) j = Math.max(j, Math.abs((d[i] as number) - (d[i - 1] as number)));
  return j / peakOf(d);
}

/** Every movement foley sound the rat can make: each base's three variants, plus rolls, hard landings and balance steps per surface. */
function everyTake(): Array<{ name: string; data: Float32Array }> {
  const out: Array<{ name: string; data: Float32Array }> = [];
  for (const base of foleyBases()) for (const v of VARIANTS) out.push({ name: `${base}_${v}`, data: foleyTake(`${base}_${v}`) });
  for (const s of SURFACES) {
    for (const id of ['sfx_rat_land_roll', 'sfx_rat_land_hard', 'sfx_rat_balance_a', 'sfx_rat_balance_b', 'sfx_rat_balance_c']) out.push({ name: `${id} on ${s}`, data: foleyTake(id, s) });
  }
  return out;
}

/** The P2B-015 mix this task replaced: take peak by timbre, speed class gains, 0.3 foley level, +-5 percent gain jitter. */
const OLD_TIMBRE_LEVEL: Record<FoleyTimbre, number> = { tile: 0.5, metal: 0.55, wood: 0.45, scratch: 0.4, gravel: 0.42, cloth: 0.3, cardboard: 0.36, paper: 0.34, splash: 0.45 };
const OLD_SPEED_GAIN: Record<SpeedClass, number> = { sneak: 0.35, walk: 0.7, gallop: 1.0 };
const OLD_FOLEY_LEVEL = 0.3;
const db = (a: number, b: number): number => 20 * Math.log10(a / b);

describe('soft claw foley (P3-048)', () => {
  const picker = new FoleyPicker('soft');
  const maxPitch = 1 + picker.rateJitter;

  it('every movement foley take: centroid under 1.5 kHz and under 2 percent of its energy over 4 kHz, at the top pitch jitter', () => {
    const takes = everyTake();
    expect(takes.length).toBeGreaterThan(100);
    let worstC = { name: '', v: 0 };
    let worstH = { name: '', v: 0 };
    for (const { name, data } of takes) {
      const s = spectrum(data, maxPitch);
      if (s.centroid > worstC.v) worstC = { name, v: s.centroid };
      if (s.over4k > worstH.v) worstH = { name, v: s.over4k };
      expect(s.centroid, name).toBeLessThan(1500);
      expect(s.over4k, name).toBeLessThan(0.02);
    }
    console.log(`soft foley: ${takes.length} takes at pitch ${maxPitch}; highest centroid ${worstC.v.toFixed(0)} Hz (${worstC.name}), most energy over 4 kHz ${(worstH.v * 100).toFixed(2)} percent (${worstH.name})`);
  });

  it('pipe and metal steps are a dull tap: low centroid, no ring past 60 ms', () => {
    for (const id of ['sfx_rat_step_metal', 'sfx_rat_balance', 'sfx_rat_climb_metal', 'sfx_rat_land_metal', 'sfx_rat_skid_metal']) {
      for (const v of VARIANTS) {
        const d = foleyTake(`${id}_${v}`, id === 'sfx_rat_balance' ? 'metal' : undefined);
        const s = spectrum(d, maxPitch);
        expect(s.centroid, `${id}_${v}`).toBeLessThan(1500);
        expect(s.over4k, `${id}_${v}`).toBeLessThan(0.02);
      }
    }
    // A step on metal has died away (under -30 dB of its peak) 60 ms after it starts: a tap, not a ping.
    for (const v of VARIANTS) {
      const d = foleyTake(`sfx_rat_step_metal_${v}`);
      const pk = peakOf(d);
      const tail = d.subarray(Math.round(0.06 * FOLEY_RATE));
      expect(peakOf(tail) / pk, `metal ${v} tail`).toBeLessThan(0.0316);
    }
  });

  it('soft onsets: at least 0.6 ms from 10 percent to the peak, no sample to sample jump steeper than a 1.8 kHz sine at the peak', () => {
    // A sine of f Hz at amplitude A moves at most 2 pi f A / rate in one sample: 0.35 of the peak is 1.8 kHz at 32 kHz.
    let minRise = Infinity;
    let maxJ = 0;
    for (const { name, data } of everyTake()) {
      minRise = Math.min(minRise, riseSec(data));
      maxJ = Math.max(maxJ, maxJump(data));
      expect(riseSec(data), name).toBeGreaterThanOrEqual(0.0006);
      expect(maxJump(data), name).toBeLessThan(0.35);
    }
    console.log(`soft foley: shortest onset ${(minRise * 1000).toFixed(2)} ms, steepest sample step ${maxJ.toFixed(3)} of the peak`);
  });

  it('a footstep peaks at least 12 dB under the old level on every surface and speed class (pipe and metal too)', () => {
    const floors: string[] = [...SURFACES, ...WET_SURFACES.map((w) => `${w}_wet`)];
    let least = Infinity;
    for (const f of floors) {
      const base = f.endsWith('_wet') ? stepBase(f as `${(typeof WET_SURFACES)[number]}_wet`) : stepBase(foleySurface(f as Surface, false));
      for (const v of VARIANTS) {
        const id = `${base}_${v}`;
        const take = peakOf(foleyTake(id));
        const timbre = foleySpec(id).timbre;
        for (const cls of ['sneak', 'walk', 'gallop'] as const) {
          // The loudest the step can play now (top of the gain jitter) against the old nominal step.
          const now = take * foleyPlayGain(SPEED_GAIN[cls] * (1 + picker.gainJitter));
          const old = OLD_TIMBRE_LEVEL[timbre] * OLD_SPEED_GAIN[cls] * OLD_FOLEY_LEVEL;
          const d = db(old, now);
          least = Math.min(least, d);
          expect(d, `${id} at ${cls}`).toBeGreaterThanOrEqual(12);
        }
      }
    }
    // The old gallop step on tile (0.15 peak) against the new one.
    const gallopTile = peakOf(foleyTake('sfx_rat_step_tile_a')) * foleyPlayGain(SPEED_GAIN.gallop);
    console.log(`soft foley: steps at least ${least.toFixed(1)} dB under the old level; a gallop step on tile ${db(0.15, gallopTile).toFixed(1)} dB under`);
    expect(db(0.15, gallopTile)).toBeGreaterThanOrEqual(18);
    // A delivered file plays at the trim and through the file low pass: as far under its old level (the event gain).
    expect(db(1, foleyPlayGain(1, true))).toBeGreaterThanOrEqual(12);
    expect(foleyPlayGain(1, true)).toBeCloseTo(FOLEY_MIX * FOLEY_FILE_TRIM, 9);
    expect(FOLEY_FILE_CUTOFF).toBeLessThanOrEqual(3000);
  });

  it('fast steps are quieter: a gallop step is at least 2 dB under a walk step, and a gallop second is no louder than a walk second', () => {
    expect(db(SPEED_GAIN.walk, SPEED_GAIN.gallop)).toBeGreaterThanOrEqual(2);
    expect(db(SPEED_GAIN.walk, SPEED_GAIN.sneak)).toBeGreaterThanOrEqual(3);
    // Energy a second: about 8 plants a second at a walk, 16 at a gallop (4 a gait cycle).
    expect(16 * SPEED_GAIN.gallop ** 2).toBeLessThanOrEqual(8 * SPEED_GAIN.walk ** 2 * 1.05);
  });

  it('per step variation: three distinct takes, pitch and gain move from step to step', () => {
    const p = new FoleyPicker('variation');
    const ids: string[] = [];
    const gains: number[] = [];
    const rates: number[] = [];
    for (let i = 0; i < 16; i++) {
      ids.push(p.pick(stepBase('metal')));
      const j = p.jitter();
      gains.push(j.gain);
      rates.push(j.rate);
    }
    expect(new Set(ids).size).toBe(3);
    for (let i = 1; i < ids.length; i++) expect(ids[i]).not.toBe(ids[i - 1]);
    expect(Math.max(...gains) / Math.min(...gains)).toBeGreaterThan(1.12);
    expect(Math.max(...rates) / Math.min(...rates)).toBeGreaterThan(1.06);
    for (let i = 1; i < gains.length; i++) expect(Math.abs((gains[i] as number) - (gains[i - 1] as number)) + Math.abs((rates[i] as number) - (rates[i - 1] as number))).toBeGreaterThan(0.005);
    // The three variants of a step are different takes: their own pitch and their own low pass.
    for (const s of ['tile', 'metal', 'concrete'] as const) {
      const c = VARIANTS.map((v) => spectrum(foleyTake(`${stepBase(s)}_${v}`)).centroid);
      expect(new Set(c.map((x) => Math.round(x))).size, s).toBe(3);
      expect(Math.max(...c) / Math.min(...c), s).toBeGreaterThan(1.03);
    }
  });
});
