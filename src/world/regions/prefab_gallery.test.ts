import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { QUALITY_PRESETS } from '../../render/quality';
import { PREFABS } from '../prefabs/library';
import type { BuiltRegion } from '../region';
import { prefabGallery } from './prefab_gallery';

// Heavy builds (rat meshes, whole regions): 3 to 4 s alone, slower when the suite runs beside a verify build.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

interface Info {
  props: number;
  slots: Array<{ id: string; size: [number, number, number] }>;
  propMeshes: number;
  naiveMeshes: number;
  colliders: number;
  scatter: { items: number; props: number; decals: number };
}

beforeAll(async () => {
  await initRapier();
});

describe('prefab_gallery region', () => {
  it('builds without a DOM and lays every prefab out once, batched', async () => {
    const built: BuiltRegion = await prefabGallery.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
    try {
      const info = built.debugCommand?.('info', {}) as Info;
      expect(info.props).toBe(PREFABS.length);
      expect(new Set(info.slots.map((s) => s.id)).size).toBe(PREFABS.length);
      // Instancing and merging: far fewer meshes than one per part. The browser scenario asserts the real draw calls (< 150).
      expect(info.propMeshes).toBeLessThan(info.naiveMeshes / 2);
      expect(info.propMeshes).toBeLessThan(75);
      expect(info.colliders).toBeGreaterThan(50);
      expect(info.scatter.items).toBeGreaterThan(30);
      expect(info.scatter.decals).toBeGreaterThan(5);
      expect(built.anchors['start']).toBeUndefined(); // staging region: no player
    } finally {
      built.dispose();
    }
  });

  it('is repeatable: two builds report the same layout and scatter', async () => {
    const run = async (): Promise<string> => {
      const built = await prefabGallery.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
      const info = JSON.stringify(built.debugCommand?.('info', {}));
      built.dispose();
      return info;
    };
    expect(await run()).toBe(await run());
  });
});
