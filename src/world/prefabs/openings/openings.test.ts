import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PartBuilder, boundsOf, triangleCount } from '../parts';
import { PROP_MAT_IDS } from '../propMats';
import { archOutline, containsRect, holedSlab, insidePolygon, OPENING_PREFABS, openingShape, rectOutline, wallSlab, floorSlab, boundsOf2 } from './index';

describe('opening outlines', () => {
  it('a gnawed arch keeps its clear width and height free and has a rounded top', () => {
    for (let seed = 1; seed < 20; seed++) {
      const o = archOutline({ w: 0.12, h: 0.13, chew: 0.008, bites: 4, biteR: 0.01, seed });
      expect(containsRect(o, -0.059, 0.059, 0.001, 0.13 - 0.06 - 0.001)).toBe(true);
      // Rounded: the top corners of the bounding box are outside the hole.
      const [x0, , x1, y1] = boundsOf2(o);
      expect(insidePolygon(o, x0 + 0.004, y1 - 0.004)).toBe(false);
      expect(insidePolygon(o, x1 - 0.004, y1 - 0.004)).toBe(false);
      // Not a rectangle: the edge wanders (chewed).
      const xs = o.filter(([, y]) => y > 0.01 && y < 0.05).map(([x]) => Math.abs(x));
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.002);
    }
  });

  it('the stealth lab partition hole contains the 12 x 9 cm squeeze', () => {
    const { hole } = openingShape('open_hole_partition');
    expect(containsRect(hole, -0.06, 0.06, 0.0005, 0.09)).toBe(true);
  });

  it('every gnawed hole lets a 9 cm crawl through its middle', () => {
    for (const id of ['open_hole_plaster', 'open_hole_brick', 'open_hole_board']) {
      const { hole } = openingShape(id);
      expect(containsRect(hole, -0.035, 0.035, 0.0005, 0.09), id).toBe(true);
    }
  });
});

describe('opening prefabs', () => {
  const built = new Map(
    OPENING_PREFABS.map((d) => {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      return [d.id, { geos, box: boundsOf(geos.values()), tris: triangleCount(geos.values()) }] as const;
    }),
  );

  it('builds valid geometry on known surfaces, under 6000 triangles each', () => {
    for (const d of OPENING_PREFABS) {
      const b = built.get(d.id);
      expect(b, d.id).toBeDefined();
      for (const [mat, g] of b?.geos ?? []) {
        expect(PROP_MAT_IDS, `${d.id} uses ${mat}`).toContain(mat);
        const pos = g.getAttribute('position');
        for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i] as number), `${d.id} NaN`).toBe(true);
        for (const name of ['normal', 'uv', 'color']) expect(g.getAttribute(name), `${d.id}.${mat}.${name}`).toBeDefined();
      }
      expect(b?.tris ?? 0, d.id).toBeLessThanOrEqual(6000);
    }
  });

  it('declared sizes are the measured bounds (5% or 3 mm)', () => {
    for (const d of OPENING_PREFABS) {
      const size = built.get(d.id)?.box.getSize(new THREE.Vector3());
      if (!size) throw new Error(d.id);
      [size.x, size.y, size.z].forEach((m, i) => {
        const want = d.size[i] as number;
        expect(Math.abs(m - want), `${d.id} axis ${i}: measured ${m.toFixed(3)} vs ${want}`).toBeLessThanOrEqual(Math.max(0.003, want * 0.05));
      });
    }
  });

  it('wall openings sit on the floor and reach into the wall; floor openings go down', () => {
    for (const d of OPENING_PREFABS) {
      const box = built.get(d.id)?.box;
      if (!box) throw new Error(d.id);
      if (d.mount === 'wall') {
        expect(box.min.y, d.id).toBeGreaterThanOrEqual(-0.005);
        expect(box.min.z, `${d.id} has depth behind the face`).toBeLessThan(-0.1);
      } else if (d.mount === 'floor') expect(box.min.y, d.id).toBeLessThan(-0.2);
      else expect(Math.abs(box.min.y), d.id).toBeLessThanOrEqual(0.005);
    }
  });

  it('openingShape gives a cut that contains the clear hole', () => {
    for (const d of OPENING_PREFABS.filter((o) => o.mount !== 'free')) {
      const { cut, hole } = openingShape(d.id);
      const [x0, y0, x1, y1] = boundsOf2(hole);
      const [cx0, cy0, cx1, cy1] = boundsOf2(cut);
      expect(cx0, d.id).toBeLessThanOrEqual(x0 + 1e-6);
      expect(cx1, d.id).toBeGreaterThanOrEqual(x1 - 1e-6);
      expect(cy0, d.id).toBeLessThanOrEqual(y0 + 1e-6);
      expect(cy1, d.id).toBeGreaterThanOrEqual(y1 - 1e-6);
    }
  });
});

describe('holed slabs', () => {
  it('cuts a wall with a gnawed hole: the hole centre is open, the wall around it is solid', () => {
    const hole = archOutline({ w: 0.12, h: 0.13, chew: 0.006, bites: 3, seed: 3 });
    const spec = wallSlab([-1, -0.1, 1.8], [1, 1, 2], '-z', [{ x: 0.3, z: 2, y: 0, outline: hole }], 0.9);
    const geo = holedSlab(spec);
    geo.computeBoundingBox();
    expect(geo.boundingBox?.min.z).toBeCloseTo(1.8, 5);
    expect(geo.boundingBox?.max.z).toBeCloseTo(2.0, 5);
    expect(geo.boundingBox?.min.x).toBeCloseTo(-1, 5);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Raycaster();
    const hit = (x: number, y: number): boolean => {
      ray.set(new THREE.Vector3(x, y, 1.5), new THREE.Vector3(0, 0, 1));
      return ray.intersectObject(mesh).length > 0;
    };
    expect(hit(0.3, 0.05)).toBe(false);
    expect(hit(0.0, 0.05)).toBe(true);
    expect(hit(0.3, 0.5)).toBe(true);
    geo.dispose();
  });

  it('cuts a floor slab (+y) at a world x, z', () => {
    const geo = holedSlab(floorSlab(-1, 1, -1, 1, -0.3, 0, [{ x: 0.5, z: -0.4, outline: rectOutline(0.2, 0.2, -0.1) }], 1));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Raycaster();
    const hit = (x: number, z: number): boolean => {
      ray.set(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(mesh).length > 0;
    };
    expect(hit(0.5, -0.4)).toBe(false);
    expect(hit(0.5, 0.4)).toBe(true);
    expect(hit(-0.5, -0.4)).toBe(true);
    geo.dispose();
  });
});
