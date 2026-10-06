import { createRng, hashSeed, rngInt, rngRange, type Rng } from '../../core/rng';
import type { Placement } from './placement';
import type { V3 } from './parts';

/**
 * Seeded small-detail scatter: the "small things matter" rule as a function. Given an area, a seed and a theme it
 * returns a deterministic list of caps, butts, receipts, coins and grime to drop on the ground. The same seed always
 * gives the same list (screenshots stay stable), and the jittered grid guarantees even coverage, so within 2 m of any
 * point of the area there is always clutter (STYLE_BIBLE, detail density).
 */
export interface Rect {
  /** [minX, minZ] and [maxX, maxZ] in meters. */
  min: [number, number];
  max: [number, number];
}

export interface ScatterEntry {
  kind: 'prefab' | 'decal';
  id: string;
  /** Relative chance. */
  weight: number;
  /** Uniform scale range (default 1). */
  scale?: [number, number];
  /** Items dropped together around one spot (a few caps, a pile of butts): inclusive range, default 1. */
  group?: [number, number];
  /** Random tilt (radians) so caps and cans lie on a side now and then: chance 0..1 of a flat lying pose. */
  lying?: number;
  /** Tint choices (hex); one is picked at random. */
  tints?: number[];
}

export interface ScatterTheme {
  id: string;
  /** Items per square meter (counting a group as one). */
  density: number;
  entries: ScatterEntry[];
}

export interface ScatterOptions {
  seed: number | string;
  /** Ground rectangle to cover. */
  area: Rect;
  /** Height of the surface the debris lies on (a kerb is 0.14). */
  y?: number;
  theme: ScatterTheme | string;
  /** Overrides the theme density (items per m2). */
  density?: number;
  /** Footprints that stay empty (furniture, the spawn, a walkway). */
  avoid?: Rect[];
  /** Extra margin around `avoid` (default 0.05). */
  avoidMargin?: number;
}

/** What `scatter` returns: prefab placements and decal placements, in a stable order. */
export interface ScatterItem {
  kind: 'prefab' | 'decal';
  id: string;
  pos: V3;
  yaw: number;
  scale: number;
  rot?: V3;
  tint?: number;
}

const COIN_TINTS = [0xdfe3ea, 0xd8b04a, 0xe8e0c8];
const CAP_TINTS = [0xe2382b, 0xd9b98a, 0x2ee6d6, 0xc0c4cc, 0xff9e3d, 0x5e7a4c];
const CAN_TINTS = [0xd8433a, 0x3a9aa0, 0xe0a040, 0xe8e0d0, 0x7a8a60];
const BAND_TINTS = [0xe0c08c, 0xd04a3a, 0xe8e0d0];

export const SCATTER_THEMES: Record<string, ScatterTheme> = {
  /** Shopping street and open sidewalk. */
  street: {
    id: 'street',
    density: 3.4,
    entries: [
      { kind: 'prefab', id: 'bottle_cap', weight: 5, group: [1, 3], tints: CAP_TINTS, lying: 0.15, scale: [0.9, 1.1] },
      { kind: 'prefab', id: 'cigarette_butt', weight: 5, group: [1, 3], scale: [0.9, 1.1] },
      { kind: 'prefab', id: 'paper_ball', weight: 2, scale: [0.8, 1.2] },
      { kind: 'prefab', id: 'paper_scrap', weight: 2, scale: [0.9, 1.1] },
      { kind: 'prefab', id: 'coin', weight: 1.5, tints: COIN_TINTS },
      { kind: 'prefab', id: 'chopsticks', weight: 0.8 },
      { kind: 'prefab', id: 'can_drink', weight: 0.7, tints: CAN_TINTS, lying: 0.5 },
      { kind: 'prefab', id: 'can_crushed', weight: 0.5, tints: CAN_TINTS },
      { kind: 'prefab', id: 'pull_tab', weight: 1 },
      { kind: 'prefab', id: 'rubber_band', weight: 1, tints: BAND_TINTS },
      { kind: 'decal', id: 'decal_receipt_crumpled', weight: 1.5 },
      { kind: 'decal', id: 'decal_cigarette_butts', weight: 1.2 },
      { kind: 'decal', id: 'decal_grime_smudge', weight: 2, scale: [0.8, 1.4] },
      { kind: 'decal', id: 'decal_water_ring', weight: 1 },
    ],
  },
  /** Alleys: more bottles, bags of grime, fewer receipts. */
  alley: {
    id: 'alley',
    density: 3.6,
    entries: [
      { kind: 'prefab', id: 'bottle_cap', weight: 4, group: [1, 3], tints: CAP_TINTS, lying: 0.15 },
      { kind: 'prefab', id: 'cigarette_butt', weight: 5, group: [1, 4] },
      { kind: 'prefab', id: 'bottle_beer', weight: 0.5, lying: 0.8 },
      { kind: 'prefab', id: 'can_crushed', weight: 1, tints: CAN_TINTS },
      { kind: 'prefab', id: 'paper_ball', weight: 2 },
      { kind: 'prefab', id: 'pull_tab', weight: 1.5 },
      { kind: 'prefab', id: 'lighter', weight: 0.4, tints: [0xd8433a, 0x3a9aa0, 0xe0a040, 0x2a2e36] },
      { kind: 'prefab', id: 'brick', weight: 0.25 },
      { kind: 'decal', id: 'decal_grime_smudge', weight: 3, scale: [0.9, 1.6] },
      { kind: 'decal', id: 'decal_rust_streak', weight: 0.6 },
      { kind: 'decal', id: 'decal_water_ring', weight: 1.2 },
      { kind: 'decal', id: 'decal_muddy_footprint', weight: 0.8 },
    ],
  },
  /** Kitchen floors: wrappers, chopsticks, grease rings. */
  kitchen: {
    id: 'kitchen',
    density: 2.8,
    entries: [
      { kind: 'prefab', id: 'chopsticks', weight: 2 },
      { kind: 'prefab', id: 'bottle_cap', weight: 2, group: [1, 2], tints: CAP_TINTS },
      { kind: 'prefab', id: 'paper_scrap', weight: 2 },
      { kind: 'prefab', id: 'paper_ball', weight: 1 },
      { kind: 'prefab', id: 'rubber_band', weight: 1.5, tints: BAND_TINTS },
      { kind: 'prefab', id: 'matchbox', weight: 0.4 },
      { kind: 'decal', id: 'decal_grime_smudge', weight: 3 },
      { kind: 'decal', id: 'decal_water_ring', weight: 2 },
    ],
  },
  /** Drains and tunnels: tabs, lighters, caps, wet rings. */
  drain: {
    id: 'drain',
    density: 2.6,
    entries: [
      { kind: 'prefab', id: 'pull_tab', weight: 3 },
      { kind: 'prefab', id: 'lighter', weight: 1, tints: [0xd8433a, 0x3a9aa0, 0xe0a040] },
      { kind: 'prefab', id: 'bottle_cap', weight: 3, group: [1, 2], tints: CAP_TINTS },
      { kind: 'prefab', id: 'can_crushed', weight: 1, tints: CAN_TINTS },
      { kind: 'prefab', id: 'cigarette_butt', weight: 2 },
      { kind: 'decal', id: 'decal_grime_smudge', weight: 2 },
      { kind: 'decal', id: 'decal_water_ring', weight: 2 },
      { kind: 'decal', id: 'decal_ginkgo_leaves', weight: 0.6 },
    ],
  },
  /** The rat's own hoard: caps, coins, beads, matchboxes. */
  den: {
    id: 'den',
    density: 4.2,
    entries: [
      { kind: 'prefab', id: 'bottle_cap', weight: 4, group: [1, 3], tints: CAP_TINTS },
      { kind: 'prefab', id: 'coin', weight: 3, tints: COIN_TINTS },
      { kind: 'prefab', id: 'coin_stack', weight: 1, tints: [0xffffff] },
      { kind: 'prefab', id: 'paper_ball', weight: 2 },
      { kind: 'prefab', id: 'rubber_band', weight: 1, tints: BAND_TINTS },
      { kind: 'prefab', id: 'steel_ball', weight: 2, group: [2, 5] },
      { kind: 'decal', id: 'decal_receipt_crumpled', weight: 1 },
      { kind: 'decal', id: 'decal_grime_smudge', weight: 1 },
    ],
  },
};

const inRect = (x: number, z: number, r: Rect, m: number): boolean => x >= r.min[0] - m && x <= r.max[0] + m && z >= r.min[1] - m && z <= r.max[1] + m;

function pickEntry(entries: readonly ScatterEntry[], total: number, rng: Rng): ScatterEntry {
  let t = rng() * total;
  for (const e of entries) {
    t -= e.weight;
    if (t <= 0) return e;
  }
  return entries[entries.length - 1] as ScatterEntry;
}

/**
 * Deterministic scatter. A jittered grid (one candidate per cell of side 1/sqrt(density)) keeps the spread even;
 * every random draw happens in a fixed order, so the result depends on the seed and options only.
 */
export function scatter(opts: ScatterOptions): ScatterItem[] {
  const theme = typeof opts.theme === 'string' ? SCATTER_THEMES[opts.theme] : opts.theme;
  if (!theme) throw new Error(`unknown scatter theme: ${String(opts.theme)}`);
  const rng = createRng(typeof opts.seed === 'string' ? hashSeed(opts.seed) : opts.seed);
  const density = opts.density ?? theme.density;
  const side = 1 / Math.sqrt(Math.max(0.01, density));
  const y = opts.y ?? 0;
  const margin = opts.avoidMargin ?? 0.05;
  const total = theme.entries.reduce((a, e) => a + e.weight, 0);
  const [x0, z0] = opts.area.min;
  const [x1, z1] = opts.area.max;
  const nx = Math.max(1, Math.ceil((x1 - x0) / side));
  const nz = Math.max(1, Math.ceil((z1 - z0) / side));
  const out: ScatterItem[] = [];

  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      // Draw everything for the cell first so skipping a cell never shifts later cells' random numbers.
      const cx = x0 + (ix + rng()) * ((x1 - x0) / nx);
      const cz = z0 + (iz + rng()) * ((z1 - z0) / nz);
      const entry = pickEntry(theme.entries, total, rng);
      const n = entry.group ? rngInt(rng, entry.group[0], entry.group[1]) : 1;
      const spread = 0.04 + 0.03 * n;
      for (let k = 0; k < Math.max(1, n); k++) {
        const ang = rng() * Math.PI * 2;
        const dist = k === 0 ? 0 : spread * (0.5 + rng() * 0.8);
        const px = cx + Math.cos(ang) * dist;
        const pz = cz + Math.sin(ang) * dist;
        const yaw = rng() * Math.PI * 2;
        const scale = entry.scale ? rngRange(rng, entry.scale[0], entry.scale[1]) : 1;
        const lies = rng() < (entry.lying ?? 0);
        const tilt = (rng() - 0.5) * 0.12;
        const tint = entry.tints ? entry.tints[Math.floor(rng() * entry.tints.length) % entry.tints.length] : undefined;
        if (px < x0 || px > x1 || pz < z0 || pz > z1) continue;
        if (opts.avoid?.some((r) => inRect(px, pz, r, margin))) continue;
        const item: ScatterItem = { kind: entry.kind, id: entry.id, pos: [px, y, pz], yaw, scale };
        if (entry.kind === 'prefab') {
          // Small things rest slightly tilted on grit; lying ones are on their side (caps flipped, cans rolled).
          item.rot = lies ? (entry.id.startsWith('can') || entry.id.startsWith('bottle_b') ? [0, 0, Math.PI / 2] : [Math.PI, 0, 0]) : [tilt, 0, tilt * 0.7];
          if (lies && item.rot[0] === Math.PI) item.pos = [px, y + 0.006 * scale, pz];
          if (lies && item.rot[2] === Math.PI / 2) item.pos = [px, y + 0.033 * scale, pz];
        }
        if (tint !== undefined) item.tint = tint;
        out.push(item);
      }
    }
  }
  return out;
}

/** Splits scatter output into prefab placements (for `PropBatch`) and decal placements (for `DecalBatch`). */
export function splitScatter(items: readonly ScatterItem[]): { props: Placement[]; decals: ScatterItem[] } {
  const props: Placement[] = [];
  const decals: ScatterItem[] = [];
  for (const it of items) {
    if (it.kind === 'decal') decals.push(it);
    else props.push({ id: it.id, pos: it.pos, yaw: it.yaw, scale: it.scale, ...(it.rot ? { rot: it.rot } : {}), ...(it.tint !== undefined ? { tint: it.tint } : {}) });
  }
  return { props, decals };
}
