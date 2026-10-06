import { describe, expect, it } from 'vitest';
import { PREFABS } from './library';
import { PartBuilder, boundsOf } from './parts';
import { layoutGallery, rowOf, type GalleryItem } from './galleryLayout';

const items: GalleryItem[] = PREFABS.map((d) => {
  const b = new PartBuilder();
  d.build(b);
  const box = boundsOf(b.build().values());
  return { id: d.id, size: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z], center: [(box.max.x + box.min.x) / 2, (box.max.z + box.min.z) / 2] };
});

describe('gallery layout', () => {
  const layout = layoutGallery(items);

  it('places every prefab exactly once', () => {
    expect(layout.slots.length).toBe(PREFABS.length);
    expect(new Set(layout.slots.map((s) => s.id)).size).toBe(PREFABS.length);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(layoutGallery(items))).toBe(JSON.stringify(layout));
  });

  it('no two footprints overlap', () => {
    for (let i = 0; i < layout.slots.length; i++) {
      for (let j = i + 1; j < layout.slots.length; j++) {
        const a = layout.slots[i], b = layout.slots[j];
        if (!a || !b) continue;
        const ox = Math.abs(a.x - b.x) < (a.size[0] + b.size[0]) / 2 - 1e-6;
        const oz = Math.abs(a.z - b.z) < (a.size[2] + b.size[2]) / 2 - 1e-6;
        expect(ox && oz, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('puts large things at the back and small ones at the front, within the shadow box width', () => {
    expect(layout.rows.large.zFront).toBeLessThan(layout.rows.medium.zBack + 1e-6);
    expect(layout.rows.medium.zFront).toBeLessThan(layout.rows.small.zBack + 1e-6);
    expect(layout.halfWidth).toBeLessThanOrEqual(5);
    for (const s of layout.slots) expect(rowOf(s.size)).toBe(s.row);
  });
});
