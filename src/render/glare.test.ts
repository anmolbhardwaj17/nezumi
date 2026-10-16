import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../physics/rapier';
import { initNav } from '../world/nav/recast';
import type { BuiltRegion, RegionModule, RegionVariant } from '../world/region';
import { shotengai } from '../world/regions/shotengai/index';
import { backAlley } from '../world/regions/back_alley/index';
import { HEADLIGHT_GLARE } from '../actors/ai/bikeRider';
import { QUALITY_PRESETS } from './quality';
import { assignSlots, coreRise, GLARE_FRAME, GLARE_MAX, GLARE_PIXEL_CAP, GLARE_SHAPE, GLARE_SOURCES, glareAngular, glareDistance, glareShapeAt, validateGlare, type GlareSource } from './glare';
import { frameRise } from './volumes';

const lamp = (over: Partial<GlareSource> = {}): GlareSource => ({ id: 'l', kind: 'point', at: [0, 2, 0], color: 0xffa24c, strength: 0.8, ...over });

describe('glare data (P2B-032)', () => {
  it('validates sources', () => {
    expect(validateGlare(lamp())).toEqual([]);
    expect(validateGlare(lamp({ strength: 0 }))).not.toEqual([]);
    expect(validateGlare(lamp({ strength: 9 }))).not.toEqual([]);
    expect(validateGlare(lamp({ at: undefined }))).toContain('at');
    expect(validateGlare({ id: 's', kind: 'sun', toward: [0, 0, 0], color: 1, strength: 0.5 })).toContain('toward');
    expect(validateGlare({ id: 's', kind: 'sun', toward: [0, 1, 0], color: 1, strength: 0.5 })).toEqual([]);
    expect(validateGlare(lamp({ spread: [0.2, 0.5] }))).not.toEqual([]);
    expect(validateGlare(lamp({ axis: [0, 0, 0] }))).toContain('axis');
    expect(validateGlare({ ...HEADLIGHT_GLARE, id: 'h', at: [0, 0, 0.03] })).toEqual([]);
  });

  it('presets: none on Low, a soft two source glare on Medium, the full one (ghosts) on High', () => {
    expect(QUALITY_PRESETS.low.glare).toBe('off');
    expect(QUALITY_PRESETS.medium.glare).toBe('soft');
    expect(QUALITY_PRESETS.high.glare).toBe('full');
    expect(GLARE_SOURCES.off).toBe(0);
    expect(GLARE_SOURCES.soft).toBeLessThan(GLARE_SOURCES.full);
    expect(GLARE_SOURCES.full).toBeLessThanOrEqual(GLARE_MAX);
    expect(GLARE_SHAPE.soft).toBeLessThan(1);
  });
});

describe('glare shape and falloffs', () => {
  it('a lamp glares fully in its beam and a share from the side', () => {
    expect(glareAngular(1, [0.6, 0], 0.3)).toBeCloseTo(1, 6);
    expect(glareAngular(0.6, [0.6, 0], 0.3)).toBeCloseTo(1, 6);
    expect(glareAngular(-0.5, [0.6, 0], 0.3)).toBeCloseTo(0.3, 6);
    const mid = glareAngular(0.3, [0.6, 0], 0.3);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(1);
  });

  it('a far lamp glares less, never more, and still glares', () => {
    expect(glareDistance(1)).toBe(1);
    expect(glareDistance(GLARE_SHAPE.near)).toBe(1);
    let prev = 1;
    for (const d of [4, 6, 10, 20, 40]) {
      const f = glareDistance(d);
      expect(f).toBeLessThanOrEqual(prev);
      expect(f).toBeGreaterThan(0.1);
      prev = f;
    }
  });

  it('the halo is compact: nothing past its radius off the streak line, the core brightest at the source', () => {
    const R = 0.13;
    expect(glareShapeAt(0, 0, R, 0.3, true)).toBeCloseTo(GLARE_SHAPE.core + GLARE_SHAPE.halo + GLARE_SHAPE.streak, 6);
    expect(glareShapeAt(0, R * 1.01, R, 0.3, true)).toBeLessThan(1e-6);
    expect(glareShapeAt(R * 1.5, 0, R, 0.3, false)).toBeLessThan(1e-12);
    // The streak (High) reaches along x past the halo, thin in y.
    expect(glareShapeAt(R * 1.5, 0, R, 0.3, true)).toBeGreaterThan(0);
    expect(glareShapeAt(R * 1.5, 0.03, R, 0.3, true)).toBeLessThan(1e-3);
    // Monotone outward.
    let prev = Infinity;
    for (let r = 0; r <= R; r += R / 20) {
      const v = glareShapeAt(r * 0.6, r * 0.8, R, 0.3, false);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
  });

  it('the frame budget estimate is small for one lamp and grows with gain', () => {
    const [gx, gy] = GLARE_FRAME.grid;
    const adds = new Float32Array(gx * gy);
    const fill = (gain: number): void => {
      for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) adds[j * gx + i] = Math.min(GLARE_PIXEL_CAP, gain * glareShapeAt(((i + 0.5) / gx - 0.5) * (16 / 9), (j + 0.5) / gy - 0.7, GLARE_SHAPE.R, GLARE_SHAPE.L, true));
    };
    fill(0.5);
    const one = frameRise(adds) + coreRise([{ area: (Math.PI * GLARE_SHAPE.R ** 2) / GLARE_SHAPE.coreK / (16 / 9), peak: 0.5 * GLARE_SHAPE.core }]);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(GLARE_FRAME.budget);
    fill(1.5);
    expect(frameRise(adds)).toBeGreaterThan(frameRise(adds, 0.5));
    expect(coreRise([{ area: 0.01, peak: 0.3 }], 0.5)).toBeLessThan(coreRise([{ area: 0.01, peak: 0.3 }], 1));
  });
});

describe('glare slots', () => {
  it('keeps a source in its slot, snaps new ones into free slots', () => {
    const a = assignSlots<string>([], ['a', 'b'], 4);
    expect(a.slots).toEqual(['a', 'b', null, null]);
    expect(a.snap).toEqual([true, true, false, false]);
    const b = assignSlots(a.slots, ['b', 'c'], 4);
    expect(b.slots).toEqual(['c', 'b', null, null]);
    expect(b.snap).toEqual([true, false, false, false]);
    const full = assignSlots(['a', 'b'], ['a', 'b', 'c', 'd', 'e'], 2);
    expect(full.slots).toEqual(['a', 'b']);
  });
});

/** Region contract (TECH "RegionModule": `BuiltRegion.glare`): Chapter 1's glare sources are valid data inside the region. */
const ctx = { quality: QUALITY_PRESETS.medium };
const v = (time: RegionVariant['time'], weather: RegionVariant['weather']): RegionVariant => ({ time, weather, era: 'present' });
const CASES: Array<{ name: string; module: RegionModule; variant: RegionVariant; want: string[] }> = [
  { name: 'shotengai night rain', module: shotengai, variant: v('night', 'rain'), want: ['sg_lamp_5', 'sg_lamp_15', 'sg_lamp_25', 'sg_lamp_35'] },
  { name: 'shotengai dawn', module: shotengai, variant: v('dawn', 'clear'), want: ['sg_sun_6', 'sg_sun_10', 'sg_sun_14', 'sg_sun_22'] },
  { name: 'back alley heavy rain', module: backAlley, variant: v('night', 'heavy_rain'), want: ['alley_door_lamp', 'alley_street_lamp'] },
];
const built = new Map<string, BuiltRegion>();

beforeAll(async () => {
  await initRapier();
  await initNav();
  for (const c of CASES) built.set(c.name, await c.module.build(ctx, c.variant));
  return () => {
    for (const b of built.values()) b.dispose();
  };
});

describe('region contract: glare sources (P2B-032)', () => {
  for (const c of CASES) {
    it(`${c.name}: ${c.want.join(', ')}`, () => {
      const b = built.get(c.name) as BuiltRegion;
      const list = b.glare ?? [];
      expect(list.map((x) => x.id)).toEqual(expect.arrayContaining(c.want));
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      for (const g of list) {
        expect(validateGlare(g), g.id).toEqual([]);
        if (g.light) {
          let p: THREE.Object3D | null = g.light;
          while (p && p !== b.root) p = p.parent;
          expect(p, `${g.id} light in the region`).toBe(b.root);
        }
      }
    });
  }

  it('no glare by day in the alley (the lamps are off)', async () => {
    const b = await backAlley.build(ctx, v('day', 'clear'));
    try {
      expect(b.glare ?? []).toEqual([]);
    } finally {
      b.dispose();
    }
  });
});
