import { describe, expect, it } from 'vitest';
import { FOLEY_RATE, foleySpec, foleyTake, foleyTimbre, PLACEHOLDER_CLASSES, PLACEHOLDER_RATE, placeholderClass, placeholderCount, placeholderLoop, synthFoley, synthPlaceholder, type PlaceholderClass } from './placeholders';
import { foleyIds } from './foley';
import { SURFACES } from '../systems/noise';

/** In place radix-2 FFT (re, im of a power of two length). */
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

/** Share of the energy below and above a frequency (Hann windows of 8192 samples, averaged over the loop). */
function energyShare(data: Float32Array, rate: number, hz: number): { below: number; above: number } {
  const n = 8192;
  let lo = 0;
  let hi = 0;
  for (let start = 0; start + n <= data.length; start += n / 2) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (data[start + i] as number) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
    fft(re, im);
    for (let k = 1; k < n / 2; k++) {
      const e = (re[k] as number) ** 2 + (im[k] as number) ** 2;
      if ((k * rate) / n < hz) lo += e;
      else hi += e;
    }
  }
  const t = lo + hi || 1;
  return { below: lo / t, above: hi / t };
}

/** One id per class, from the region data. */
const SAMPLES: Record<PlaceholderClass, string[]> = {
  rain: ['sfx_amb_rain_on_window', 'sfx_amb_rain_glass_roof', 'sfx_amb_alley_rain'],
  wind: ['sfx_amb_wind_gap'],
  crowd: ['sfx_amb_pachinko', 'sfx_amb_distant_tv'],
  hum: ['sfx_amb_fridge_hum', 'sfx_amb_vending_hum', 'sfx_amb_neon_buzz', 'sfx_amb_ac_hum', 'sfx_kitchen_through_grate'],
  simmer: ['sfx_amb_pot_simmer'],
  drips: ['sfx_amb_sewer_drips', 'sfx_roof_drip_puddle'],
  rumble: ['sfx_amb_train_rumble'],
  birds: ['sfx_amb_birds_dawn'],
  crackle: ['sfx_amb_candle_flicker', 'sfx_amb_typing_keys'],
};

describe('ambience placeholders', () => {
  it('pick the class by id', () => {
    for (const cls of PLACEHOLDER_CLASSES) for (const id of SAMPLES[cls]) expect(placeholderClass(id), id).toBe(cls);
    expect(placeholderClass('sfx_water_drain')).toBe('simmer');
    expect(placeholderClass('sfx_amb_something_new')).toBe('wind');
  });

  for (const cls of PLACEHOLDER_CLASSES) {
    it(`${cls}: 2 to 4 s, under 400 KB, loops without a step at the seam, not silent`, () => {
      for (const id of SAMPLES[cls]) {
        const p = synthPlaceholder(id);
        expect(p.cls).toBe(cls);
        expect(p.rate).toBe(PLACEHOLDER_RATE);
        const sec = p.data.length / p.rate;
        expect(sec, id).toBeGreaterThanOrEqual(2);
        expect(sec, id).toBeLessThanOrEqual(4);
        expect(p.data.byteLength, id).toBeLessThan(400 * 1000);
        let peak = 0;
        for (const v of p.data) peak = Math.max(peak, Math.abs(v));
        expect(peak, id).toBeGreaterThan(0.02);
        expect(peak, id).toBeLessThanOrEqual(0.95);
        const seam = Math.abs((p.data[0] as number) - (p.data[p.data.length - 1] as number));
        expect(seam / peak, `${id} seam step`).toBeLessThan(0.05);
        expect(p.data.every((v) => Number.isFinite(v))).toBe(true);
      }
    });
  }

  it('rain is bright: over half its energy above 1 kHz', () => {
    for (const id of SAMPLES.rain) {
      const p = synthPlaceholder(id);
      expect(energyShare(p.data, p.rate, 1000).above, id).toBeGreaterThan(0.5);
    }
  });

  it('a hum is low: over 60 percent of its energy below 300 Hz', () => {
    for (const id of SAMPLES.hum) {
      const p = synthPlaceholder(id);
      expect(energyShare(p.data, p.rate, 300).below, id).toBeGreaterThan(0.6);
    }
  });

  it('wind sits low, a crowd in the voice band, drips are sparse', () => {
    const wind = synthPlaceholder(SAMPLES.wind[0] as string);
    expect(energyShare(wind.data, wind.rate, 1000).below).toBeGreaterThan(0.8);
    const crowd = synthPlaceholder(SAMPLES.crowd[0] as string);
    const c = energyShare(crowd.data, crowd.rate, 300);
    expect(c.above).toBeGreaterThan(0.7);
    expect(energyShare(crowd.data, crowd.rate, 4000).below).toBeGreaterThan(0.9);
    const drips = synthPlaceholder(SAMPLES.drips[0] as string);
    const quiet = drips.data.filter((v) => Math.abs(v) < 0.01).length / drips.data.length;
    expect(quiet).toBeGreaterThan(0.6);
  });

  it('is deterministic and made once per id', () => {
    const a = synthPlaceholder('sfx_amb_pot_simmer');
    const b = synthPlaceholder('sfx_amb_pot_simmer');
    expect(a.data).toEqual(b.data);
    const n0 = placeholderCount();
    const first = placeholderLoop('sfx_amb_fridge_hum');
    expect(placeholderLoop('sfx_amb_fridge_hum')).toBe(first);
    expect(placeholderCount()).toBe(n0 + 1);
  });
});


/** Spectral centroid (Hz) of a short take: one Hann windowed FFT over the whole take, zero padded to a power of two. */
function centroid(data: Float32Array, rate: number): number {
  let n = 1;
  while (n < data.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < data.length; i++) re[i] = (data[i] as number) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (data.length - 1)));
  fft(re, im);
  let num = 0;
  let den = 0;
  for (let k = 1; k < n / 2; k++) {
    const m = Math.hypot(re[k] as number, im[k] as number);
    num += m * ((k * rate) / n);
    den += m;
  }
  return num / den;
}

describe('foley placeholders (P2B-015)', () => {
  it('pick the timbre by surface, the kind by id', () => {
    expect(foleyTimbre('tile')).toBe('tile');
    expect(foleyTimbre('tile_wet')).toBe('tile');
    expect(foleyTimbre('metal')).toBe('metal');
    expect(foleyTimbre('wood')).toBe('wood');
    expect(foleyTimbre('concrete')).toBe('scratch');
    expect(foleyTimbre('gravel')).toBe('gravel');
    expect(foleyTimbre('cloth')).toBe('cloth');
    expect(foleyTimbre('water')).toBe('splash');
    expect(foleySpec('sfx_rat_step_tile_wet_b')).toEqual({ kind: 'step', timbre: 'tile', wet: true, variant: 1 });
    expect(foleySpec('sfx_rat_step_metal_c')).toEqual({ kind: 'step', timbre: 'metal', wet: false, variant: 2 });
    expect(foleySpec('sfx_rat_land_roll', 'metal')).toMatchObject({ kind: 'roll', timbre: 'metal' });
    expect(foleySpec('sfx_rat_land_soft_a', 'cardboard')).toMatchObject({ kind: 'land', timbre: 'cardboard' });
    expect(foleySpec('sfx_rat_climb_metal_a', 'pipe')).toMatchObject({ kind: 'climb', timbre: 'metal' });
    expect(foleySpec('sfx_rat_wade_water_b')).toMatchObject({ kind: 'wade', timbre: 'splash' });
  });

  it('every foley id makes a short, clean, deterministic take; the three variants differ', () => {
    for (const id of foleyIds()) {
      const d = foleyTake(id);
      expect(d.length / FOLEY_RATE, id).toBeGreaterThanOrEqual(0.05);
      expect(d.length / FOLEY_RATE, id).toBeLessThanOrEqual(0.3);
      let peak = 0;
      for (const v of d) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak, id).toBeGreaterThan(0.2);
      expect(peak, id).toBeLessThanOrEqual(0.6);
      expect(Math.abs(d[d.length - 1] as number), id).toBeLessThan(0.01);
    }
    const a = synthFoley(foleySpec('sfx_rat_step_tile_a'));
    expect(synthFoley(foleySpec('sfx_rat_step_tile_a'))).toEqual(a);
    const b = synthFoley(foleySpec('sfx_rat_step_tile_b'));
    expect(b).not.toEqual(a);
  });

  it('the surfaces are told apart: spectral centroid metal > tile > wood > cloth, by at least 15 percent each', () => {
    const out: Record<string, number[]> = {};
    for (const s of ['metal', 'tile', 'wood', 'cloth']) {
      out[s] = ['a', 'b', 'c'].map((v) => centroid(foleyTake(`sfx_rat_step_${s}_${v}`), FOLEY_RATE));
    }
    const mean = (s: string): number => (out[s] as number[]).reduce((x, y) => x + y, 0) / 3;
    console.log(`foley step centroids (Hz): ${['metal', 'tile', 'wood', 'cloth'].map((s) => `${s} ${mean(s).toFixed(0)} [${(out[s] as number[]).map((c) => c.toFixed(0)).join(', ')}]`).join('; ')}`);
    const order = ['metal', 'tile', 'wood', 'cloth'];
    for (let i = 0; i + 1 < order.length; i++) {
      const hi = order[i] as string;
      const lo = order[i + 1] as string;
      // Every take of the brighter class above every take of the darker one, means 15 percent apart.
      expect(Math.min(...(out[hi] as number[])), `${hi} vs ${lo}`).toBeGreaterThan(Math.max(...(out[lo] as number[])));
      expect(mean(hi) / mean(lo), `${hi} vs ${lo}`).toBeGreaterThanOrEqual(1.15);
    }
    // The same order holds for landings, skids and wet tile steps.
    const c = (id: string, s?: string): number => centroid(foleyTake(id, s), FOLEY_RATE);
    expect(c('sfx_rat_land_metal_a')).toBeGreaterThan(c('sfx_rat_land_soft_a') * 1.15);
    expect(c('sfx_rat_step_tile_wet_a')).toBeGreaterThan(c('sfx_rat_step_cloth_a') * 1.15);
    for (const s of SURFACES) expect(Number.isFinite(c('sfx_rat_land_roll', s))).toBe(true);
  });
});
