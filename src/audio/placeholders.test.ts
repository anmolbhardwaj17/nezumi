import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_CLASSES, PLACEHOLDER_RATE, placeholderClass, placeholderCount, placeholderLoop, synthPlaceholder, type PlaceholderClass } from './placeholders';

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
