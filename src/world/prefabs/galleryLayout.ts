import type { V3 } from './parts';

/** Pure layout of the prefab gallery: three rows by size, small things nearest the camera. Meters. */
export type GalleryRow = 'large' | 'medium' | 'small';

export interface GalleryItem {
  id: string;
  /** Measured bounding box size [w, h, d] and the xz centre of the bounds relative to the prefab origin. */
  size: V3;
  center: [number, number];
}

export interface GallerySlot {
  id: string;
  row: GalleryRow;
  /** Where to place the prefab origin so its bounds centre lands on (x, z). */
  origin: [number, number];
  /** World bounds centre and size. */
  x: number;
  z: number;
  size: V3;
}

export interface GalleryLayout {
  slots: GallerySlot[];
  /** z of the back and front faces of each row, for cameras and the ruler. */
  rows: Record<GalleryRow, { zBack: number; zFront: number }>;
  zBack: number;
  zFront: number;
  halfWidth: number;
}

export function rowOf(size: V3): GalleryRow {
  const foot = Math.max(size[0], size[2]);
  if (size[1] >= 0.6 || foot >= 0.9) return 'large';
  if (Math.max(foot, size[1]) >= 0.25) return 'medium';
  return 'small';
}

const GAP: Record<GalleryRow, number> = { large: 0.22, medium: 0.16, small: 0.1 };
const ROW_GAP = 0.55;

/**
 * Packs items of each row left to right (wrapping at `maxWidth`), centred on x = 0, rows stacked toward +z
 * starting at `z0` (large at the back). Items keep the order given, so families stay together.
 */
export function layoutGallery(items: readonly GalleryItem[], opts: { z0?: number; maxWidth?: number } = {}): GalleryLayout {
  const maxWidth = opts.maxWidth ?? 9.4;
  let z = opts.z0 ?? -4;
  const slots: GallerySlot[] = [];
  const rows = {} as GalleryLayout['rows'];
  let halfWidth = 0;
  for (const row of ['large', 'medium', 'small'] as const) {
    const members = items.filter((it) => rowOf(it.size) === row);
    const lines: GalleryItem[][] = [];
    let line: GalleryItem[] = [];
    let width = 0;
    for (const it of members) {
      const w = Math.max(it.size[0], it.size[2]) + GAP[row];
      if (width + w > maxWidth && line.length) {
        lines.push(line);
        line = [];
        width = 0;
      }
      line.push(it);
      width += w;
    }
    if (line.length) lines.push(line);
    const zBack = z;
    for (const ln of lines) {
      const total = ln.reduce((a, it) => a + Math.max(it.size[0], it.size[2]) + GAP[row], 0) - GAP[row];
      const depth = Math.max(...ln.map((it) => it.size[2]));
      let x = -total / 2;
      halfWidth = Math.max(halfWidth, total / 2);
      for (const it of ln) {
        const w = Math.max(it.size[0], it.size[2]);
        const cx = x + w / 2;
        const cz = z + depth / 2;
        slots.push({ id: it.id, row, origin: [cx - it.center[0], cz - it.center[1]], x: cx, z: cz, size: it.size });
        x += w + GAP[row];
      }
      z += depth + ROW_GAP * (row === 'small' ? 0.6 : 1);
    }
    rows[row] = { zBack, zFront: z - ROW_GAP };
  }
  return { slots, rows, zBack: rows.large.zBack, zFront: rows.small.zFront, halfWidth };
}
