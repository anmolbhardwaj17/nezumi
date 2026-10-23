import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../data/regions';
import { QUALITY_PRESETS } from '../../render/quality';
import { missingAnchors, resolveVariant } from '../regionManager';
import { REGION_LOADERS } from './index';

/**
 * Contract check: every region module that exists must define every anchor harness/data/regions.json lists for it
 * (never rename an anchor a mission uses). Regions not built yet (den, ramen_kitchen, ...) are skipped, so this
 * starts guarding each one the moment its loader is added to REGION_LOADERS.
 */
describe('region anchors match harness/data/regions.json', () => {
  const existing = Object.keys(REGION_DEFS).filter((id) => id in REGION_LOADERS);

  it('lists which regions are covered', () => {
    // Informational: fails only if a loader id and a definition id collide with a wrong shape.
    for (const id of existing) expect(REGION_DEFS[id]?.anchors.length).toBeGreaterThan(0);
  });

  for (const id of existing) {
    it(`${id} defines every listed anchor and links to real ids`, async () => {
      const def = REGION_DEFS[id];
      const loader = REGION_LOADERS[id];
      if (!def || !loader) throw new Error('unreachable');
      const mod = await loader();
      const built = await mod.build({ quality: QUALITY_PRESETS.medium }, resolveVariant(def, { time: 'night', weather: 'clear', era: 'present' }));
      try {
        expect(missingAnchors(def, built)).toEqual([]);
        for (const link of def.links) expect(def.anchors).toContain(link.via);
        // P2B-013: the region's reverb space is the one regions.json gives it.
        expect(built.reverb ?? null, `${id} reverb`).toBe(def.reverb ?? null);
      } finally {
        built.dispose();
      }
    });
  }

  it('every region in regions.json names a reverb space (P2B-013)', () => {
    for (const def of Object.values(REGION_DEFS)) expect(def.reverb, def.id).not.toBeNull();
  });

  it('every link in regions.json points at a region that is defined', () => {
    for (const def of Object.values(REGION_DEFS)) for (const l of def.links) expect(REGION_DEFS[l.to], `${def.id} -> ${l.to}`).toBeDefined();
  });

  it('every link anchor in regions.json is in that region anchor list', () => {
    for (const def of Object.values(REGION_DEFS)) for (const l of def.links) expect(def.anchors, `${def.id} via ${l.via}`).toContain(l.via);
  });

  it('built links of existing test regions point at loadable regions', async () => {
    for (const [id, loader] of Object.entries(REGION_LOADERS)) {
      if (id === 'test_street' || id === 'test_street_pups' || id === 'test_street_long') continue; // needs a DOM (canvas signage); checked in the browser leak scenario
      const built = await (await loader()).build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
      try {
        for (const l of built.links ?? []) {
          expect(l.to in REGION_LOADERS, `${id} -> ${l.to}`).toBe(true);
          expect(built.anchors[l.via], `${id} anchor ${l.via}`).toBeDefined();
        }
      } finally {
        built.dispose();
      }
    }
    // Every region is built: the costliest test (about 440 cu alone, src/testing/cpuBudget.ts). P4-048: beside a second
    // full vitest run at a load of 66 it passed the 120 s wall timeout; the per test CPU cap (thread clock) is the speed
    // guard, so this wall limit only has to catch a hang.
  }, 600_000);
});
