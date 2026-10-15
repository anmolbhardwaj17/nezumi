import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { REGION_LOADERS } from '../world/regions';
import type { RegionModule } from '../world/region';
import { QUALITY_PRESETS } from './quality';
import type { TimeOfDay } from './look';
import { BAKE_FILE_MAX, bakeCommand, bakeKeyOf, decodeBake, layoutHash } from './bakeData';
import { applyBake } from './bake';

/**
 * P2B-006: every committed bake file (src/data/bake/<region>.<time>.bin) still fits the region it was baked for. The region
 * is built here in Node (present era, clear: weather never changes a bake) and its layout hash compared with the file's.
 * A stale file fails with the command that bakes it again.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DIR = path.resolve(__dirname, '..', 'data', 'bake');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.bin')) : [];

describe('bake files (P2B-006)', () => {
  it('the den is baked at night', () => {
    expect(files).toContain('den.night.bin');
  });

  for (const f of files) {
    const key = bakeKeyOf(f);
    it(`${f}: under ${BAKE_FILE_MAX / 1024} KB, fresh for its region's layout, and applies to it`, async () => {
      if (!key) throw new Error(`bad bake file name ${f} (want <region>.<time>.bin)`);
      const bytes = fs.readFileSync(path.join(DIR, f));
      expect(bytes.length, `${f} is ${bytes.length} bytes`).toBeLessThanOrEqual(BAKE_FILE_MAX);
      const file = decodeBake(new Uint8Array(zlib.gunzipSync(new Uint8Array(bytes))));
      expect(file.header.region).toBe(key.region);
      expect(file.header.time).toBe(key.time);
      const load = REGION_LOADERS[key.region];
      if (!load) throw new Error(`${f}: no region ${key.region}`);
      const mod: RegionModule = await load();
      const built = await mod.build({ quality: QUALITY_PRESETS.medium }, { time: key.time as TimeOfDay, weather: 'clear', era: 'present' });
      try {
        const hash = layoutHash(built.root).hash;
        if (hash !== file.header.hash) {
          throw new Error(`stale bake: ${f} was baked for layout ${file.header.hash}, the ${key.region} builds ${hash} now (geometry or lights moved). Bake it again: ${bakeCommand(key.region, key.time)}`);
        }
        const st = await applyBake(built.root, file, key.time, key.region);
        expect(st.state, st.reason).toBe('applied');
        // TECH.md "Lighting standard (P2B)": the bake adds at most 45k triangles to a region.
        expect(st.addedTriangles ?? 0).toBeLessThanOrEqual(45_000);
      } finally {
        built.dispose();
      }
    });
  }
});
