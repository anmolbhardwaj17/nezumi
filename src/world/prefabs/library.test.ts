import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../data/regions';
import { Texture_IDS } from '../../assets/ids.generated';
import { TEXTURE_MATERIALS } from '../../data/materials';
import { PREFABS, PREFAB_IDS, prefabDef } from './library';
import { PROP_MATS, PROP_MAT_IDS } from './propMats';
import { PartBuilder, boundsOf, triangleCount } from './parts';

const built = new Map(
  PREFABS.map((d) => {
    const b = new PartBuilder();
    d.build(b);
    const geos = b.build();
    return [d.id, { geos, box: boundsOf(geos.values()), tris: triangleCount(geos.values()) }] as const;
  }),
);

describe('prefab library v1', () => {
  it('has at least 40 props with unique snake_case ids', () => {
    expect(PREFABS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(PREFAB_IDS).size).toBe(PREFAB_IDS.length);
    for (const id of PREFAB_IDS) expect(id, id).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('covers the named props of the brief', () => {
    const want = ['pipe', 'crate', 'bottle_cap', 'can', 'chopsticks', 'matchbox', 'candle', 'paper', 'coin', 'cardboard', 'trash_bag', 'bucket', 'shelf', 'cable', 'brick', 'drain_grate', 'sushi_mat', 'thimble', 'led', 'glue_trap', 'cage_trap', 'umbrella', 'stool'];
    for (const w of want) expect(PREFAB_IDS.some((id) => id.includes(w)), w).toBe(true);
  });

  it('builds every prefab into position, normal, uv and colour geometry on valid surfaces', () => {
    for (const d of PREFABS) {
      const b = built.get(d.id);
      expect(b, d.id).toBeDefined();
      expect(b?.geos.size, d.id).toBeGreaterThan(0);
      for (const [mat, g] of b?.geos ?? []) {
        expect(PROP_MAT_IDS, `${d.id} uses ${mat}`).toContain(mat);
        for (const name of ['position', 'normal', 'uv', 'color']) expect(g.getAttribute(name), `${d.id}.${mat}.${name}`).toBeDefined();
        const pos = g.getAttribute('position');
        expect(pos.count % 3, d.id).toBe(0);
        for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i] as number), `${d.id} NaN`).toBe(true);
      }
    }
  });

  it('declared sizes are the real measured bounds (meters, within 5% or 3 mm)', () => {
    for (const d of PREFABS) {
      const box = built.get(d.id)?.box;
      if (!box) throw new Error(d.id);
      const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
      size.forEach((m, i) => {
        const want = d.size[i] ?? 0;
        expect(Math.abs(m - want), `${d.id} axis ${i}: measured ${m.toFixed(3)} vs ${want}`).toBeLessThanOrEqual(Math.max(0.003, want * 0.05));
      });
    }
  });

  it('sits on the floor: lowest point within 5 mm of y = 0', () => {
    for (const d of PREFABS) {
      const box = built.get(d.id)?.box;
      expect(Math.abs(box?.min.y ?? 9), d.id).toBeLessThanOrEqual(0.005);
    }
  });

  it('is at real-world scale (rat is about 0.2 m): spot checks', () => {
    const size = (id: string): [number, number, number] => prefabDef(id).size;
    expect(size('bottle_cap')[0]).toBeGreaterThan(0.024);
    expect(size('bottle_cap')[0]).toBeLessThan(0.032);
    expect(size('can_drink')[1]).toBeCloseTo(0.127, 2);
    expect(size('bottle_beer')[1]).toBeGreaterThan(0.22);
    expect(size('brick')[0]).toBeCloseTo(0.21, 2);
    expect(size('coin')[0]).toBeCloseTo(0.023, 2);
    expect(size('thimble')[1]).toBeLessThan(0.03);
    expect(size('matchbox')[2]).toBeCloseTo(0.036, 2);
    expect(size('shelf_metal')[1]).toBeGreaterThan(1.7);
    expect(size('stool_round')[1]).toBeGreaterThan(0.44);
    expect(size('stool_round')[1]).toBeLessThan(0.52);
    expect(size('pipe_straight')[1]).toBeGreaterThan(0.09);
    expect(size('pallet')[2]).toBeCloseTo(1.0, 1);
  });

  it('keeps triangle counts small (instanced props under 500, anything under 1500)', () => {
    let total = 0;
    for (const d of PREFABS) {
      const tris = built.get(d.id)?.tris ?? 0;
      total += tris;
      expect(tris, d.id).toBeLessThanOrEqual(1500);
      if (d.family === 'small' && ['bottle_cap', 'coin', 'cigarette_butt', 'steel_ball', 'rubber_band', 'pull_tab', 'can_crushed'].includes(d.id)) expect(tris, `${d.id} is instanced a lot`).toBeLessThanOrEqual(400);
    }
    expect(total).toBeLessThan(30000);
  });

  it('only uses surfaces that exist, and textured surfaces use registered texture ids with a world scale', () => {
    for (const id of PROP_MAT_IDS) {
      const tex = (PROP_MATS[id] as { texture?: string }).texture;
      if (tex) {
        expect(Texture_IDS as readonly string[], id).toContain(tex);
        expect(TEXTURE_MATERIALS[tex as keyof typeof TEXTURE_MATERIALS], tex).toBeDefined();
      }
    }
  });

  it('colliders: solid props have them, tiny ones step over, shapes sit inside the bounds', () => {
    for (const d of PREFABS) {
      const specs = d.colliders?.() ?? [];
      const box = built.get(d.id)?.box;
      if (!box) throw new Error(d.id);
      const height = box.max.y;
      if (height < 0.02) expect(specs.length, `${d.id} is lower than the rat's auto-step: no collider`).toBe(0);
      if (height > 0.15 && d.family !== 'trap') expect(specs.length, `${d.id} is tall and must be solid`).toBeGreaterThan(0);
      for (const s of specs) {
        if (s.shape === 'convex') {
          expect(s.points.length, d.id).toBeGreaterThanOrEqual(12);
          expect(s.points.length % 3).toBe(0);
        } else if (s.shape === 'trimesh') {
          expect(s.indices.length % 3, d.id).toBe(0);
          expect(Math.max(...s.indices), d.id).toBeLessThan(s.vertices.length / 3);
        } else if (s.shape === 'box') {
          for (const h of s.half) expect(h, `${d.id} box`).toBeGreaterThan(0);
          // World extent of the (possibly rotated) box must stay inside the visual bounds.
          const m = new THREE.Matrix4().compose(new THREE.Vector3(...s.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(s.rot ?? [0, 0, 0]))), new THREE.Vector3(1, 1, 1));
          const ext = new THREE.Box3();
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) ext.expandByPoint(new THREE.Vector3(sx * s.half[0], sy * s.half[1], sz * s.half[2]).applyMatrix4(m));
          const pad = 0.02;
          expect(ext.min.x, `${d.id} box x low`).toBeGreaterThanOrEqual(box.min.x - pad);
          expect(ext.max.x, `${d.id} box x high`).toBeLessThanOrEqual(box.max.x + pad);
          expect(ext.min.y, `${d.id} box y low`).toBeGreaterThanOrEqual(box.min.y - pad);
          expect(ext.max.y, `${d.id} box y high`).toBeLessThanOrEqual(box.max.y + pad);
          expect(ext.min.z, `${d.id} box z low`).toBeGreaterThanOrEqual(box.min.z - pad);
          expect(ext.max.z, `${d.id} box z high`).toBeLessThanOrEqual(box.max.z + pad);
        } else {
          expect(s.radius, d.id).toBeGreaterThan(0);
          expect(s.halfHeight, d.id).toBeGreaterThan(0);
        }
      }
    }
  });

  it('uses convex and trimesh colliders where a box would lie (bucket, bag, bowl, umbrella)', () => {
    const shapes = (id: string): string[] => (prefabDef(id).colliders?.() ?? []).map((s) => s.shape);
    expect(shapes('bucket')).toContain('convex');
    expect(shapes('trash_bag')).toContain('convex');
    expect(shapes('bowl_ramen')).toContain('convex');
    expect(shapes('umbrella_open')).toContain('trimesh');
    expect(shapes('pipe_straight')).toContain('cylinder');
  });

  it('usedBy names regions from regions.json (or a mission id)', () => {
    const regions = new Set(Object.keys(REGION_DEFS));
    for (const d of PREFABS) {
      expect(d.usedBy.length, d.id).toBeGreaterThan(0);
      for (const u of d.usedBy) expect(regions.has(u) || /^M\d\d$/.test(u), `${d.id} usedBy ${u}`).toBe(true);
    }
  });

  it('the crumpled receipt ball is smooth shaded (P2-128: no faceted pebbles in the den)', () => {
    const g = built.get('paper_ball')?.geos.get('paper');
    expect(g).toBeDefined();
    const pos = g!.getAttribute('position');
    const nor = g!.getAttribute('normal');
    const seen = new Map<string, THREE.Vector3>();
    let worst = 0;
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
      const n = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i));
      const s = seen.get(key);
      if (s) worst = Math.max(worst, s.angleTo(n));
      else seen.set(key, n);
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('the rat-scale rule holds: small things outnumber furniture', () => {
    const small = PREFABS.filter((d) => (built.get(d.id)?.box.max.y ?? 1) < 0.15).length;
    expect(small).toBeGreaterThanOrEqual(24);
  });

  it('the sento stool and the drain grate keep to the P7-246 budgets and surfaces', () => {
    const want: Record<string, { tris: number; mats: string[] }> = {
      stool_bath: { tris: 400, mats: ['plastic'] },
      drain_grate: { tris: 300, mats: ['paint', 'steel', 'rust'] },
    };
    for (const [id, w] of Object.entries(want)) {
      const b = built.get(id);
      expect(b?.tris, id).toBeLessThanOrEqual(w.tris);
      for (const m of b?.geos.keys() ?? []) expect(w.mats, `${id} uses ${m}`).toContain(m);
    }
  });
});

