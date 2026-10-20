import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { initNav } from '../nav/recast';
import { QUALITY_PRESETS } from '../../render/quality';
import { createVolumeHook, validateVolume, VOLUME_MAX_REGION, volumesOf } from '../../render/volumes';
import type { BuiltRegion, RegionModule, RegionVariant } from '../region';
import { den } from './den/index';
import { ramenKitchen } from './ramen_kitchen/index';
import { shotengai } from './shotengai/index';
import { backAlley } from './back_alley/index';
import { stormDrains } from './storm_drains/index';

/**
 * P2B-024 region contract (TECH "RegionModule": `BuiltRegion.volumes`): every Chapter 1 region authors its light shafts as
 * valid data in the variants its missions use, inside its own space, never as lights.
 */
const ctx = { quality: QUALITY_PRESETS.medium };
const v = (time: RegionVariant['time'], weather: RegionVariant['weather']): RegionVariant => ({ time, weather, era: 'present' });

const CASES: Array<{ name: string; module: RegionModule; variant: RegionVariant; want: string[] }> = [
  { name: 'den night', module: den, variant: v('night', 'clear'), want: ['den_grate', 'den_hatch_lamp'] },
  { name: 'kitchen night rain', module: ramenKitchen, variant: v('night', 'rain'), want: ['kitchen_window', 'kitchen_fridge_gap'] },
  { name: 'shotengai night rain', module: shotengai, variant: v('night', 'rain'), want: ['sg_lamp_5', 'sg_lamp_15', 'sg_lamp_25', 'sg_lamp_35'] },
  { name: 'shotengai dawn', module: shotengai, variant: v('dawn', 'clear'), want: ['sg_sun_6', 'sg_sun_10', 'sg_sun_14'] },
  { name: 'back alley heavy rain', module: backAlley, variant: v('night', 'heavy_rain'), want: ['alley_door_lamp'] },
  { name: 'storm drains night rain', module: stormDrains, variant: v('night', 'rain'), want: ['drains_grate', 'drains_water_grate'] },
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

const lightsUnder = (root: THREE.Object3D): number => {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) n++;
  });
  return n;
};

describe('region contract: light volumes (P2B-024)', () => {
  for (const c of CASES) {
    it(`${c.name}: authors valid volumes (${c.want.join(', ')})`, () => {
      const b = built.get(c.name) as BuiltRegion;
      const vols = b.volumes ?? [];
      expect(vols.map((x) => x.id)).toEqual(expect.arrayContaining(c.want));
      expect(vols.length).toBeLessThanOrEqual(VOLUME_MAX_REGION);
      expect(new Set(vols.map((x) => x.id)).size).toBe(vols.length);
      // Inside the region's collider bounds (a little slack: a shaft starts in a wall's opening or a roof pane).
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const col of b.colliders) {
        if (!('pos' in col)) continue;
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k] as number, col.pos[k] as number);
          hi[k] = Math.max(hi[k] as number, col.pos[k] as number);
        }
      }
      for (const x of vols) {
        expect(validateVolume(x), x.id).toEqual([]);
        for (let k = 0; k < 3; k++) {
          expect(x.from[k], `${x.id} from[${k}]`).toBeGreaterThanOrEqual((lo[k] as number) - 1);
          expect(x.from[k], `${x.id} from[${k}]`).toBeLessThanOrEqual((hi[k] as number) + 1);
        }
        // A light a volume follows is the region's own (in its graph), never a new one.
        if (x.light) {
          let p: THREE.Object3D | null = x.light;
          while (p && p !== b.root) p = p.parent;
          expect(p, `${x.id} light in the region`).toBe(b.root);
        }
      }
    });
  }

  it('the build hook adds the motes and no light, and takes them away with the region', async () => {
    const b = await den.build(ctx, v('night', 'clear'));
    const lights = lightsUnder(b.root);
    const children = b.root.children.length;
    await createVolumeHook(() => QUALITY_PRESETS.medium)({ id: 'den', built: b, variant: v('night', 'clear'), background: false, slice: async () => undefined });
    const set = volumesOf(b.root);
    expect(set).not.toBeNull();
    expect(set?.points?.parent).toBe(b.root);
    expect(lightsUnder(b.root)).toBe(lights);
    b.dispose();
    expect(volumesOf(b.root)).toBeNull();
    expect(b.root.children.length).toBeLessThanOrEqual(children);
  });

  it('the back alley by day has none (its lamp is off)', async () => {
    const b = await backAlley.build(ctx, v('day', 'clear'));
    try {
      expect(b.volumes ?? []).toEqual([]);
    } finally {
      b.dispose();
    }
  });
});
