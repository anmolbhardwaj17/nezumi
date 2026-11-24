import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BACK_X, bays, FRONT_X, OLD_SLAB, STREET_ROW, streetBlockGeometry, windowLit } from './streetBlock';
import { STREET, STREET_Y } from './layout';

describe('inari street block (P7-409)', () => {
  it('runs without gaps from end to end and covers the old slab: face in front of it, roofs over its top', () => {
    for (let i = 1; i < STREET_ROW.length; i++) expect(STREET_ROW[i]!.z0).toBe(STREET_ROW[i - 1]!.z1);
    expect(FRONT_X).toBeGreaterThan(STREET.x0);
    expect(BACK_X).toBeLessThan(STREET.x0 - 1);
    expect(STREET_ROW[0]!.z0).toBeLessThan(OLD_SLAB.z0);
    expect(STREET_ROW[STREET_ROW.length - 1]!.z1).toBeGreaterThan(OLD_SLAB.z1);
    for (const b of STREET_ROW) {
      if (b.z1 > OLD_SLAB.z0 && b.z0 < OLD_SLAB.z1) expect(STREET_Y + b.h).toBeGreaterThan(OLD_SLAB.top + 0.05);
      expect(b.floors * 2.8).toBeLessThanOrEqual(b.h + 0.01);
      expect(b.door - 0.65).toBeGreaterThanOrEqual(b.z0);
      expect(b.door + 0.65).toBeLessThanOrEqual(b.z1);
      if (b.shutter) {
        expect(b.shutter[0]).toBeGreaterThanOrEqual(b.z0);
        expect(b.shutter[1]).toBeLessThan(b.door - 0.5);
      }
      for (const z of bays(b)) expect(z - 0.7 >= b.z0 && z + 0.7 <= b.z1).toBe(true);
    }
  });

  it('lights a few windows by night, never two neighbours on one floor, the same on every build', () => {
    let lit = 0;
    let all = 0;
    STREET_ROW.forEach((b, bi) => {
      for (let k = 1; k < b.floors; k++) {
        const row = bays(b).map((_, j) => windowLit(bi, k, j));
        for (let j = 1; j < row.length; j++) expect(row[j] !== 'dark' && row[j - 1] !== 'dark').toBe(false);
        lit += row.filter((x) => x !== 'dark').length;
        all += row.length;
        expect(row).toEqual(bays(b).map((_, j) => windowLit(bi, k, j)));
      }
    });
    expect(lit).toBeGreaterThan(2);
    expect(lit / all).toBeLessThan(0.45);
  });

  it('builds one finite, coloured geometry for night and dusk', () => {
    for (const night of [true, false]) {
      const g = streetBlockGeometry(
        { night, haze: new THREE.Color(0x303a4e), lamp: night ? { pos: new THREE.Vector3(2.17, 2.25, 3.72), color: new THREE.Color(0xffb060) } : null },
        { streetY: STREET_Y, streetX1: STREET.x1, streetZ0: STREET.z0, streetZ1: STREET.z1, bankZ0: 0, bankZ1: 10, hillZ1: 26 },
      );
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      expect(pos.count).toBe(col.count);
      expect(pos.count % 3).toBe(0);
      expect(pos.count).toBeLessThan(60000);
      for (let i = 0; i < col.count * 3; i++) expect(Number.isFinite((col.array as Float32Array)[i]!) && (col.array as Float32Array)[i]! >= 0).toBe(true);
      for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite((pos.array as Float32Array)[i]!)).toBe(true);
      g.dispose();
    }
  });
});
