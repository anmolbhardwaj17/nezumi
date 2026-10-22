import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { REGION_LOADERS } from '../world/regions';
import type { RegionModule } from '../world/region';
import { QUALITY_PRESETS } from './quality';
import type { TimeOfDay } from './look';
import { decodeProbes, PROBE_FILE_MAX, probeCommand, probeKeyOf } from './probeData';
import { slotVariant } from './bakeData';
import { checkProbeFile } from './probes';

/**
 * P2B-007: every committed probe file (src/data/probes/<region>.<time>.bin) still fits the region it was baked for: the
 * region is built here in Node (clear; P4-026 a `past_<time>` slot in the past era) and its probe hash (grid, solid colliders, light places) compared with
 * the file's. A stale file fails with the command that bakes it again (a probes-only bake takes seconds).
 */

const DIR = path.resolve(__dirname, '..', 'data', 'probes');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.bin')) : [];

describe('probe files (P2B-007)', () => {
  it('the Chapter 1 regions have night probes (den, kitchen, street, alley)', () => {
    for (const r of ['den', 'ramen_kitchen', 'shotengai', 'back_alley']) expect(files).toContain(`${r}.night.bin`);
  });

  for (const f of files) {
    const key = probeKeyOf(f);
    it(`${f}: under ${PROBE_FILE_MAX / 1024} KB and fresh for its region`, async () => {
      if (!key) throw new Error(`bad probe file name ${f} (want <region>.<time>.bin)`);
      const bytes = fs.readFileSync(path.join(DIR, f));
      expect(bytes.length, `${f} is ${bytes.length} bytes`).toBeLessThanOrEqual(PROBE_FILE_MAX);
      const file = decodeProbes(new Uint8Array(zlib.gunzipSync(new Uint8Array(bytes))));
      expect(file.header.region).toBe(key.region);
      expect(file.header.time).toBe(key.time);
      const load = REGION_LOADERS[key.region];
      if (!load) throw new Error(`${f}: no region ${key.region}`);
      const mod: RegionModule = await load();
      const built = await mod.build({ quality: QUALITY_PRESETS.medium }, { time: slotVariant(key.time).time as TimeOfDay, weather: 'clear', era: slotVariant(key.time).era });
      try {
        const st = checkProbeFile(built.root, built, file, key.region, key.time);
        if (st.state !== 'applied') {
          throw new Error(`stale probes: ${f} was baked for ${file.header.hash}, the ${key.region} builds ${st.hash ?? '-'} now (${st.reason}). Bake it again: ${probeCommand(key.region, key.time)}`);
        }
        for (const v of st.grid?.faces ?? []) if (!Number.isFinite(v)) throw new Error(`${f}: a face value is not finite`);
      } finally {
        built.dispose();
      }
    });
  }
});
