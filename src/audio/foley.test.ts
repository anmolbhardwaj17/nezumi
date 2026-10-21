import { describe, expect, it } from 'vitest';
import { Sfx_IDS } from '../assets/ids.generated';
import { SURFACE_INFO, SURFACES, type Surface } from '../systems/noise';
import {
  climbBase,
  FAMILY,
  FoleyPicker,
  foleyBases,
  foleyIds,
  foleySurface,
  isFoleyId,
  landBase,
  landGain,
  skidBase,
  SPEED_GAIN,
  speedClass,
  spotAt,
  stepBase,
  variantOf,
  VARIANTS,
  WADE,
} from './foley';

const db = (a: number, b: number): number => 20 * Math.log10(a / b);

describe('claw foley ids (P2B-015)', () => {
  it('every foley id is registered (sfx.json, three variants each)', () => {
    const known = new Set<string>(Sfx_IDS);
    const ids = foleyIds();
    expect(ids.length).toBe(foleyBases().length * 3);
    for (const id of ids) expect(known.has(id), id).toBe(true);
    for (const id of ['sfx_rat_land_roll', 'sfx_rat_land_hard']) expect(known.has(id), id).toBe(true);
  });

  it('steps follow the surface table, wet only on tile and concrete', () => {
    for (const s of SURFACES) {
      expect(stepBase(foleySurface(s, false))).toBe(SURFACE_INFO[s].step);
      expect(SURFACE_INFO[s].step).toBe(`sfx_rat_step_${s}`);
    }
    expect(foleySurface('tile', true)).toBe('tile_wet');
    expect(foleySurface('concrete', true)).toBe('concrete_wet');
    for (const s of ['metal', 'cloth', 'cardboard', 'water', 'wood'] as Surface[]) expect(foleySurface(s, true)).toBe(s);
    expect(stepBase('tile_wet')).toBe('sfx_rat_step_tile_wet');
  });

  it('landings and skids by family; a skid in water splashes; climbs by what is climbed', () => {
    expect(landBase('tile')).toBe('sfx_rat_land_solid');
    expect(landBase('tile_wet')).toBe('sfx_rat_land_solid');
    expect(landBase('metal')).toBe('sfx_rat_land_metal');
    expect(landBase('cardboard')).toBe('sfx_rat_land_soft');
    expect(landBase('water')).toBe('sfx_rat_land_water');
    expect(skidBase('water')).toBe(WADE);
    expect(skidBase('gravel')).toBe('sfx_rat_skid_solid');
    expect(climbBase('pipe')).toBe('sfx_rat_climb_metal');
    expect(climbBase('cloth')).toBe('sfx_rat_climb_cloth');
    expect(climbBase('rope')).toBe('sfx_rat_climb_cloth');
    expect(climbBase('wood')).toBe('sfx_rat_climb_wood');
    for (const s of SURFACES) expect(['solid', 'metal', 'soft', 'water']).toContain(FAMILY[s]);
  });

  it('knows its ids', () => {
    for (const id of foleyIds()) expect(isFoleyId(id), id).toBe(true);
    expect(isFoleyId('sfx_rat_land_roll')).toBe(true);
    expect(isFoleyId('sfx_rat_pickup')).toBe(false);
    expect(isFoleyId('sfx_rat_squeak_short')).toBe(false);
    expect(variantOf('sfx_rat_step_tile_b')).toBe('b');
    expect(variantOf('sfx_rat_land_roll')).toBe(null);
  });
});

describe('FoleyPicker', () => {
  it('goes round robin per base and never plays the same id twice in a row', () => {
    const p = new FoleyPicker('test');
    const seq = Array.from({ length: 9 }, () => p.pick('sfx_rat_step_tile'));
    expect(new Set(seq.slice(0, 3)).size).toBe(3);
    expect(seq.slice(3, 6)).toEqual(seq.slice(0, 3));
    // Mixed bases in a seeded but irregular order: no id twice in a row.
    const bases = ['sfx_rat_step_tile', 'sfx_rat_step_metal', 'sfx_rat_step_cloth'];
    let last = '';
    let x = 7;
    for (let i = 0; i < 500; i++) {
      x = (x * 1103515245 + 12345) % 2147483648;
      const id = p.pick(bases[x % 3 < 2 ? 0 : (x >> 8) % 3] as string);
      expect(id).not.toBe(last);
      last = id;
    }
  });

  it('draws a seeded jitter: gain 1 +- 10 percent (mean 1 within a few draws), pitch 1 +- 7 percent (P3-048)', () => {
    const a = new FoleyPicker('seed');
    const b = new FoleyPicker('seed');
    const ja = Array.from({ length: 40 }, () => a.jitter());
    expect(Array.from({ length: 40 }, () => b.jitter())).toEqual(ja);
    for (const j of ja) {
      expect(Math.abs(j.gain - 1)).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(Math.abs(j.rate - 1)).toBeLessThanOrEqual(0.07 + 1e-9);
    }
    expect(new Set(ja.map((j) => j.rate.toFixed(4))).size).toBeGreaterThan(30);
    for (const n of [8, 12, 20, 40]) {
      const mean = ja.slice(0, n).reduce((s, j) => s + j.gain, 0) / n;
      expect(Math.abs(mean - 1), `mean of ${n}`).toBeLessThan(0.01);
    }
  });

  it('speed classes: walk at least 3 dB over sneak, gallop at least 2 dB under walk (P3-048), also as means of jittered steps', () => {
    expect(db(SPEED_GAIN.walk, SPEED_GAIN.sneak)).toBeGreaterThanOrEqual(3);
    expect(db(SPEED_GAIN.walk, SPEED_GAIN.gallop)).toBeGreaterThanOrEqual(2);
    const p = new FoleyPicker('classes');
    const mean = (cls: keyof typeof SPEED_GAIN, n: number): number => Array.from({ length: n }, () => SPEED_GAIN[cls] * p.jitter().gain).reduce((s, g) => s + g, 0) / n;
    // Window sizes like a 3 s run (sneak about 12 plants, walk about 30, gallop about 40).
    const s = mean('sneak', 12);
    const w = mean('walk', 30);
    const g = mean('gallop', 40);
    expect(db(w, s)).toBeGreaterThanOrEqual(3);
    expect(db(w, g)).toBeGreaterThanOrEqual(2);
  });

  it('speed class from the gait state', () => {
    expect(speedClass('run')).toBe('gallop');
    expect(speedClass('walk')).toBe('walk');
    expect(speedClass('carry')).toBe('walk');
    expect(speedClass('sneak')).toBe('sneak');
    expect(speedClass('idle')).toBe('sneak');
  });

  it('landing gain rises with the fall height', () => {
    expect(landGain(0.2)).toBeLessThan(landGain(1.0));
    expect(landGain(1.0)).toBeLessThan(landGain(2.5));
    expect(landGain(10)).toBe(1.3);
    expect(VARIANTS).toEqual(['a', 'b', 'c']);
  });
});

describe('foley spots', () => {
  const spots = [{ x: 1, z: 2, rx: 0.5, rz: 0.2, surface: 'water' as const }, { x: 5, z: 0, rx: 0.3, rz: 0.1, yaw: Math.PI / 2, surface: 'metal' as const }];
  it('finds the ellipse under a foot on the bare floor only', () => {
    expect(spotAt(spots, 1.4, 2, 'tile')?.surface).toBe('water');
    expect(spotAt(spots, 1, 2.25, 'tile')).toBe(null);
    expect(spotAt(spots, 1.4, 2, 'cardboard')).toBe(null);
    // Turned a quarter: long along z now.
    expect(spotAt(spots, 5, 0.25, 'concrete')?.surface).toBe('metal');
    expect(spotAt(spots, 5.25, 0, 'concrete')).toBe(null);
    expect(spotAt(undefined, 1, 2, 'tile')).toBe(null);
  });
});
