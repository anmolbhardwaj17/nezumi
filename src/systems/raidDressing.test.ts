import { describe, expect, it } from 'vitest';
import { BOOT_SCALE, BOOT_WET, RAID_SPECS, bootTrail, walkYaw } from './raid';
import { POT, potYaw, raidPotBox } from '../world/raid/raidProps';
import { RANGE } from '../world/regions/ramen_kitchen/layout';
import { decalFor } from '../data/materials';

/** P6-048: the raid's floor dressing data (boot print trails, haze, spill, flyers, the toppled pot). */
describe('raid dressing', () => {
  it('a boot trail lays one pair per step along the walk, toes forward, in two opacity looks', () => {
    const t = bootTrail([[0, 0], [0, -3]], 0.75);
    expect(t.length).toBe(4);
    for (const [i, d] of t.entries()) {
      expect(d.id).toBe('decal_boot_prints_wet_heavy');
      expect(d.scale).toBe(BOOT_SCALE);
      expect(Math.abs(d.z - -(0.375 + 0.75 * i))).toBeLessThan(1e-9);
      expect(Math.abs(d.x)).toBeCloseTo(0.04, 6);
      expect(BOOT_WET).toContain(d.opacity);
    }
    // Toes point along (-sin yaw, -cos yaw): walking toward -z gives yaw 0 (give or take the per pair wobble).
    expect(Math.abs(walkYaw(0, -1))).toBeLessThan(1e-9);
    const y = walkYaw(1, 0);
    expect(-Math.sin(y)).toBeCloseTo(1, 6);
    expect(-Math.cos(y)).toBeCloseTo(0, 6);
  });

  it('keeps the step across corners (no pile up at a joint)', () => {
    const t = bootTrail([[0, 0], [0.5, 0], [0.5, 2]], 0.75);
    const gaps = t.slice(1).map((d, i) => Math.hypot(d.x - t[i]!.x, d.z - t[i]!.z));
    for (const g of gaps) expect(g).toBeGreaterThan(0.45);
  });

  it('a boot print pair is at real size (one boot about 0.3 m)', () => {
    const size = (decalFor('decal_boot_prints_wet_heavy')?.size ?? 0) * BOOT_SCALE;
    // The art's pair spans about 0.7 of the image height per boot.
    expect(size * 0.7).toBeGreaterThan(0.25);
    expect(size * 0.7).toBeLessThan(0.36);
  });

  it('every raided region has its dressing, haze at half strength', () => {
    const ids = (r: keyof typeof RAID_SPECS): string[] => (RAID_SPECS[r].decals ?? []).map((d) => d.id);
    expect(ids('den')).toContain('decal_boot_prints_wet_heavy');
    expect(ids('den')).toContain('decal_gas_haze_floor');
    expect(ids('ramen_kitchen')).toEqual(expect.arrayContaining(['decal_boot_prints_wet_heavy', 'decal_gas_haze_floor', 'decal_spilled_stock_pot']));
    expect(ids('shotengai')).toEqual(expect.arrayContaining(['decal_boot_prints_wet_heavy', 'decal_trampled_flyers']));
    for (const r of Object.values(RAID_SPECS)) for (const d of r.decals ?? []) if (d.id === 'decal_gas_haze_floor') expect(d.opacity).toBeLessThanOrEqual(0.5);
  });

  it('the toppled pot lies clear of the range and the kitchen men, its mouth toward the spill', () => {
    const pot = RAID_SPECS.ramen_kitchen.pot!;
    const b = raidPotBox(pot);
    expect(b.min[2]).toBeGreaterThan(RANGE.z1);
    expect(b.max[1]).toBeCloseTo(2 * POT.rim, 6);
    for (const a of ['raid_kit_1a', 'raid_kit_1b', 'raid_kit_2a', 'raid_kit_2b', 'raid_kit_3a', 'raid_kit_3b']) {
      const p = RAID_SPECS.ramen_kitchen.anchors[a]!.pos;
      // A man's body is about 0.25 m round his feet.
      const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
      const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
      expect(Math.hypot(dx, dz)).toBeGreaterThan(0.3);
    }
    const spill = RAID_SPECS.ramen_kitchen.decals!.find((d) => d.id === 'decal_spilled_stock_pot')!;
    const yaw = potYaw(pot);
    const mouth = [-Math.cos(yaw), Math.sin(yaw)];
    const toSpill = [spill.x - pot.x, spill.z - pot.z];
    expect(mouth[0]! * toSpill[0]! + mouth[1]! * toSpill[1]!).toBeGreaterThan(0.3);
  });
});
