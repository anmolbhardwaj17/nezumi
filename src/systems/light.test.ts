import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS, indoorLook, resolveLook, type RegionVariant } from '../render/look';
import { LightRegistry, MAX_SHADOW_RAYS, PlayerLightSampler, SKY_RAYS, ambientFromLook, contribution, lightLevel, shadedAmbient, skyOpenness, type LightSource } from './light';

const free = (): boolean => false;
const point = (pos: [number, number, number], intensity = 2, distance = 6, decay = 1.7): LightSource => ({ kind: 'point', pos, intensity, distance, decay });
const at = (x: number, z = 0): [number, number, number] => [x, 0, z];

describe('lightLevel', () => {
  it('falls off with distance and never leaves 0..1', () => {
    const src = [point([0, 0.1, 0])];
    const near = lightLevel(at(0.3), src, 0.1, free);
    const mid = lightLevel(at(1), src, 0.1, free);
    const far = lightLevel(at(3), src, 0.1, free);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThanOrEqual(0.1);
    expect(lightLevel(at(0), [point([0, 0.1, 0], 500, 0)], 0.5, free)).toBeLessThanOrEqual(1);
    expect(lightLevel(at(0), [], 0, free)).toBe(0);
  });

  it('cuts off at the light distance', () => {
    const src = [point([0, 0.1, 0], 3, 2)];
    expect(contribution(src[0] as LightSource, [2.5, 0.05, 0])).toBe(0);
    expect(lightLevel(at(2.5), src, 0.15, free)).toBeCloseTo(0.15, 5);
  });

  it('a spot lights inside its cone, fades across the penumbra and not outside', () => {
    const spot: LightSource = { kind: 'spot', pos: [0, 0.5, 0], dir: [1, 0, 0], angle: Math.PI / 6, penumbra: 0.5, intensity: 3, distance: 8, decay: 1.5 };
    const onAxis = contribution(spot, [2, 0.5, 0]);
    // 20 degrees off axis: inside the cone (30) and past the inner edge (15): partly faded
    const a = (20 * Math.PI) / 180;
    const penumbra = contribution(spot, [Math.cos(a) * 2, 0.5 + Math.sin(a) * 2, 0]);
    const outside = contribution(spot, [Math.cos(0.7) * 2, 0.5 + Math.sin(0.7) * 2, 0]);
    expect(onAxis).toBeGreaterThan(0.5);
    expect(penumbra).toBeGreaterThan(0);
    expect(penumbra).toBeLessThan(onAxis);
    expect(outside).toBe(0);
    expect(contribution(spot, [-2, 0.5, 0])).toBe(0);
  });

  it('a blocked shadow ray removes that light', () => {
    const src = [point([0, 0.1, 0], 4, 6)];
    const open = lightLevel(at(0.5), src, 0.1, free);
    const blocked = lightLevel(at(0.5), src, 0.1, () => true);
    expect(open).toBeGreaterThan(0.6);
    expect(blocked).toBeCloseTo(0.1, 5);
  });

  it('casts at most 4 rays, for the strongest lights, from the light to the sample point', () => {
    const src = [0.1, 0.5, 3, 2, 0.2, 1, 0.3].map((i, k) => point([k * 0.1, 0.1, 0], i, 8));
    const from: Array<[number, number, number]> = [];
    lightLevel(at(0.4, 0.3), src, 0.1, (a, b) => {
      from.push(a);
      expect(b[1]).toBeCloseTo(0.05);
      return false;
    });
    expect(from.length).toBe(MAX_SHADOW_RAYS);
    // The strongest are 3, 2, 1 and 0.5: positions k = 2, 3, 5 and 1.
    expect(from.map((f) => Math.round(f[0] * 10)).sort()).toEqual([1, 2, 3, 5]);
  });

  it('a light that is off (intensity 0) contributes nothing', () => {
    const off: LightSource = { ...point([0, 0.1, 0]), get intensity() { return 0; } };
    expect(lightLevel(at(0.2), [off], 0.12, free)).toBeCloseTo(0.12, 5);
  });

  it('reads intensity live (flicker, time of day)', () => {
    let k = 1;
    const src: LightSource = { ...point([0, 0.1, 0], 2), get intensity() { return 2 * k; } };
    const a = lightLevel(at(1), [src], 0.1, free);
    k = 0.25;
    expect(lightLevel(at(1), [src], 0.1, free)).toBeLessThan(a);
  });
});

describe('ambient from the look', () => {
  const variant = (time: RegionVariant['time'], weather: RegionVariant['weather'] = 'clear'): RegionVariant => ({ time, weather, era: 'present' });

  it('night is under 0.2 with no lights, day is above 0.6', () => {
    const night = ambientFromLook(resolveLook(variant('night')));
    const day = ambientFromLook(resolveLook(variant('day')));
    expect(night).toBeLessThan(0.2);
    expect(day).toBeGreaterThan(0.6);
    expect(lightLevel(at(0), [], night, free)).toBe(night);
  });

  it('dusk and dawn sit between, rain darkens, indoor lifts the night', () => {
    const night = ambientFromLook(resolveLook(variant('night')));
    const dusk = ambientFromLook(resolveLook(variant('dusk')));
    expect(dusk).toBeGreaterThan(night);
    expect(dusk).toBeLessThan(ambientFromLook(resolveLook(variant('day'))));
    expect(ambientFromLook(resolveLook(variant('day', 'rain')))).toBeLessThan(ambientFromLook(resolveLook(variant('day'))));
    const indoor = ambientFromLook(indoorLook(resolveLook(variant('night'))));
    expect(indoor).toBeGreaterThan(night);
    expect(indoor).toBeLessThan(0.25);
  });

  it('ignores the readability fill and rim of the preset', () => {
    const base = resolveLook(variant('night'));
    const noAids = { ...base, lighting: { ...base.lighting, fillIntensity: 0, rimIntensity: 0 } };
    expect(ambientFromLook(noAids)).toBe(ambientFromLook(base));
    expect(LIGHTING_PRESETS.night.fillIntensity).toBeGreaterThan(0);
  });
});

describe('registry and sampler', () => {
  it('flashlights can register and remove themselves', () => {
    const reg = new LightRegistry();
    const torch = point([0, 0.1, 0]);
    const off = reg.add(torch);
    expect(reg.sources).toHaveLength(1);
    off();
    expect(reg.sources).toHaveLength(0);
  });

  it('samples at 10 Hz in the fixed step: first call, then every 6th step', () => {
    const s = new PlayerLightSampler();
    let n = 0;
    for (let i = 0; i < 60; i++) s.step(1 / 60, () => ++n);
    expect(n).toBe(11); // the first step, then every 6th
    expect(s.level).toBe(11);
  });
});

describe('P4-020 sky shade (open air regions)', () => {
  it('the sky rays point up and their weights sum to 1, the zenith weighing most', () => {
    const sum = SKY_RAYS.reduce((s, r) => s + r.w, 0);
    expect(sum).toBeCloseTo(1, 9);
    for (const r of SKY_RAYS) {
      expect(Math.hypot(...r.dir)).toBeCloseTo(1, 9);
      expect(r.dir[1]).toBeGreaterThan(0.4);
    }
    const top = SKY_RAYS[0];
    expect(top?.dir[1]).toBe(1);
    for (const r of SKY_RAYS.slice(1)) expect(r.w).toBeLessThan(top?.w ?? 0);
  });

  it('open sky keeps the ambient, a roof over the point drops it to the floor, a wall on one side only a little', () => {
    const shade = { floor: 0.2, reach: 4 };
    const open = skyOpenness([0, 0.05, 0], 4, () => false);
    expect(open).toBeCloseTo(1, 9);
    // A canopy 1.7 m up, 6 m wide each way: every ray hits it within the reach.
    const roof = (from: [number, number, number], d: [number, number, number], dist: number): boolean => {
      const t = (1.7 - from[1]) / d[1];
      return t > 0 && t <= dist && Math.abs(from[0] + d[0] * t) < 6 && Math.abs(from[2] + d[2] * t) < 6;
    };
    expect(skyOpenness([0, 0.05, 0], 4, roof)).toBe(0);
    expect(shadedAmbient(0.8, 0, shade)).toBeCloseTo(0.16, 9);
    expect(shadedAmbient(0.8, 1, shade)).toBeCloseTo(0.8, 9);
    // A wall to the east (x > 0.5) that is 1 m tall: only the low east rays hit it.
    const wall = (from: [number, number, number], d: [number, number, number], dist: number): boolean => {
      if (d[0] <= 0) return false;
      const t = (0.5 - from[0]) / d[0];
      return t <= dist && from[1] + d[1] * t < 1;
    };
    const side = skyOpenness([0, 0.05, 0], 4, wall);
    expect(side).toBeGreaterThan(0.8);
    expect(side).toBeLessThan(1);
    // Never lights a point above its ambient.
    expect(shadedAmbient(0.5, 2, shade)).toBeCloseTo(0.5, 9);
  });

  it('a day roof reads Lit in the open and Hidden under cover; lights still add on top', () => {
    const day = ambientFromLook(resolveLook({ time: 'day', weather: 'clear', era: 'present' }));
    expect(day).toBeGreaterThan(0.6);
    const shade = { floor: 0.2, reach: 4 };
    expect(lightLevel(at(0), [], shadedAmbient(day, 1, shade), free)).toBeGreaterThan(0.5);
    expect(lightLevel(at(0), [], shadedAmbient(day, 0, shade), free)).toBeLessThan(0.25);
    expect(lightLevel(at(0.3), [point([0, 0.4, 0], 6)], shadedAmbient(day, 0, shade), free)).toBeGreaterThan(lightLevel(at(0), [], shadedAmbient(day, 0, shade), free));
  });
});
