import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AMBIENCE_REGIONS, conditionsMatch, rainLevel, regionAmbience } from './ambienceData';
import { RAIN_DUCK, RAIN_STACK_CAP, RAIN_TRIM, isRainLayer, rainLufs, rainStackScale, voiceLufs } from './rainMix';

const duckLin = Math.pow(10, RAIN_DUCK.db / 20);
const WEATHERS = ['rain', 'heavy_rain', 'storm'];
const r1 = (n: number): number => Math.round(n * 10) / 10;

interface Row {
  region: string;
  weather: string;
  layers: Array<{ id: string; gain: number; beforeLufs: number; afterLufs: number }>;
  beforeSum: number;
  afterSum: number;
  beforeLufs: number;
  afterLufs: number;
  duckedLufs: number;
}

/** Every rain layer of every region at every rain weather, all in range at full distance (the worst case, gusts left out). */
function table(): Row[] {
  const rows: Row[] = [];
  for (const region of AMBIENCE_REGIONS) {
    const a = regionAmbience(region);
    if (!a) continue;
    for (const weather of WEATHERS) {
      const seen = new Set<string>();
      const layers: Row['layers'] = [];
      for (const s of [...a.beds, ...a.spots]) {
        if (!isRainLayer(s.id, s.rain === true) || !conditionsMatch(s.when, s.low, { time: 'night', weather, low: false })) continue;
        const key = (s.bed ?? s.radius >= 15) ? `bed:${s.id}` : `${s.id}@${s.pos.join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const g = (s.gain ?? 1) * (s.rain ? rainLevel(weather) : 1);
        if (g <= 0.0005) continue;
        layers.push({ id: s.id, gain: g, beforeLufs: r1(rainLufs(g)), afterLufs: r1(rainLufs(g * RAIN_TRIM)) });
      }
      if (layers.length === 0) continue;
      const beforeSum = Math.sqrt(layers.reduce((x, l) => x + l.gain * l.gain, 0));
      const trimmed = layers.map((l) => l.gain * RAIN_TRIM);
      const afterSum = Math.sqrt(trimmed.reduce((x, l) => x + l * l, 0)) * rainStackScale(trimmed);
      rows.push({ region, weather, layers, beforeSum, afterSum, beforeLufs: r1(rainLufs(beforeSum)), afterLufs: r1(rainLufs(afterSum)), duckedLufs: r1(rainLufs(afterSum * duckLin)) });
    }
  }
  return rows;
}

describe('rain mix (P7-355)', () => {
  it('knows a rain layer from a storm buzz', () => {
    expect(isRainLayer('sfx_amb_alley_rain')).toBe(true);
    expect(isRainLayer('sfx_amb_rain_on_tin')).toBe(true);
    expect(isRainLayer('sfx_amb_storm_on_iron')).toBe(true);
    expect(isRainLayer('sfx_amb_harbor_storm')).toBe(true);
    expect(isRainLayer('sfx_amb_typhoon_rain_harbor')).toBe(true);
    expect(isRainLayer('sfx_amb_neon_sign_buzz_storm')).toBe(false);
    expect(isRainLayer('sfx_amb_drains_water')).toBe(false);
    expect(isRainLayer('sfx_roof_drip_puddle', true)).toBe(true);
  });

  it('the stack cap only bites over the cap and keeps the power sum at it', () => {
    expect(rainStackScale([0.3, 0.3])).toBe(1);
    const levels = [0.6, 0.6, 0.6, 0.6];
    const s = rainStackScale(levels);
    expect(s).toBeLessThan(1);
    expect(Math.sqrt(levels.reduce((a, l) => a + (l * s) ** 2, 0))).toBeCloseTo(RAIN_STACK_CAP, 6);
  });

  it('every region and weather: rain stays under the voice, and at least 10 dB under it while a line plays', () => {
    const voice = voiceLufs();
    const rows = table();
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      expect(r.afterLufs, `${r.region} ${r.weather}`).toBeLessThanOrEqual(voice - 4.5);
      expect(r.duckedLufs, `${r.region} ${r.weather} ducked`).toBeLessThanOrEqual(voice - 10);
      expect(r.afterLufs).toBeLessThanOrEqual(r.beforeLufs);
    }
  });

  it('a storm is still louder than plain rain in the same region', () => {
    const rows = table();
    for (const region of new Set(rows.map((r) => r.region))) {
      const rain = rows.find((r) => r.region === region && r.weather === 'rain');
      const storm = rows.find((r) => r.region === region && r.weather === 'storm');
      if (rain && storm) expect(storm.afterSum).toBeGreaterThanOrEqual(rain.afterSum);
    }
  });

  it('writes the loudness table to the file named by RAIN_TABLE', () => {
    if (!process.env.RAIN_TABLE) return;
    const voice = voiceLufs();
    const out: string[] = [`voice line at the default volumes: ${r1(voice)} LUFS (-20 LUFS file x master 0.8)`, 'region | weather | layers (LUFS before > after) | sum before > after | ducked under a line'];
    for (const r of table()) out.push(`${r.region} | ${r.weather} | ${r.layers.map((l) => `${l.id.replace('sfx_', '')} ${l.beforeLufs}>${l.afterLufs}`).join(', ')} | ${r.beforeLufs} > ${r.afterLufs} (${r1(r.afterLufs - voice)} vs voice) | ${r.duckedLufs} (${r1(r.duckedLufs - voice)} vs voice)`);
    writeFileSync(process.env.RAIN_TABLE, `${out.join('\n')}\n`);
  });
});
