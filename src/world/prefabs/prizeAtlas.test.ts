import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PartBuilder } from './parts';
import { designsOf, makePrizeAtlas, PRIZE_ATLAS, PRIZE_DESIGNS, PRIZE_H, PRIZE_W, prizeBox, prizeRects, prizeUV } from './prizeAtlas';
import { buildPrizeCounter, PRIZE_WALL } from '../regions/pachinko/prizeCounter';
import { COUNTER, STANDS } from '../regions/pachinko/layout';

describe('prize page of the label atlas (P7-289)', () => {
  it('every slot lies inside the canvas and no two overlap', () => {
    const rects = prizeRects();
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(PRIZE_W);
      expect(r.y + r.h).toBeLessThanOrEqual(PRIZE_H);
    }
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(false);
      }
  });

  it('has every prize kind the counter needs, one block per design', () => {
    expect(PRIZE_ATLAS.boxes.length).toBe(PRIZE_DESIGNS.length);
    for (const k of ['toy', 'snack', 'appliance', 'carton'] as const) expect(designsOf(k).length).toBeGreaterThanOrEqual(3);
    expect(PRIZE_ATLAS.dials.length).toBe(4);
    expect(PRIZE_ATLAS.lighters.length).toBe(4);
  });

  it('a prize box keeps its atlas UVs inside its design block and shades its faces', () => {
    const b = new PartBuilder();
    prizeBox(b, 2, [0.1, 0.15, 0.05]);
    const g = b.build().get('label') as THREE.BufferGeometry;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const f = PRIZE_ATLAS.boxes[2]!;
    const [u0, v0] = prizeUV({ x: f.front.x, y: f.front.y, w: 128, h: 64 });
    const [, , u1, v1] = prizeUV({ x: f.front.x, y: f.front.y, w: 128, h: 64 });
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(u0 - 1e-6);
      expect(uv.getX(i)).toBeLessThanOrEqual(u1 + 1e-6);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(v0 - 1e-6);
      expect(uv.getY(i)).toBeLessThanOrEqual(v1 + 1e-6);
    }
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const shades = new Set<number>();
    for (let i = 0; i < col.count; i++) shades.add(Math.round(col.getX(i) * 100));
    expect(shades.size).toBeGreaterThan(2);
  });

  it('builds a Node fallback texture without a DOM', () => {
    const t = makePrizeAtlas();
    expect(t).toBeInstanceOf(THREE.DataTexture);
    t.dispose();
  });
});

describe('pachinko prize counter (P7-289)', () => {
  const pb = new PartBuilder();
  const prize = new PartBuilder();
  const glass: THREE.BufferGeometry[] = [];
  const cols: Array<{ min: number[]; max: number[]; tag: string }> = [];
  buildPrizeCounter({ pb, prize, glass, col: (min, max, tag) => cols.push({ min, max, tag }), glassGain: 1 });
  const built = prize.build().get('label') as THREE.BufferGeometry;

  it('keeps the route colliders exactly where they were and adds only the prize wall', () => {
    const counter = cols.find((c) => c.tag === 'counter');
    expect(counter).toEqual({ min: [COUNTER.x0, 0, COUNTER.z0], max: [COUNTER.x1, COUNTER.top, COUNTER.z1], tag: 'counter' });
    for (const st of STANDS) expect(cols.find((c) => c.tag === `stand_${st.id}`)?.max[1]).toBe(st.top);
    expect(cols.map((c) => c.tag).sort()).toEqual(['counter', 'prize_wall', 'stand_plush', 'stand_shelf', 'stand_stock']);
    // The staff walkway behind the counter stays at least 0.7 m wide.
    expect(PRIZE_WALL.x0 - COUNTER.x1).toBeGreaterThanOrEqual(0.7);
  });

  it('nothing on the counter top stands on route A\'s landing (its north half)', () => {
    const pos = built.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (x > COUNTER.x0 && x < COUNTER.x1 && z < COUNTER.z1 && y > COUNTER.top + 0.001) expect(z, `vertex at ${x}, ${y}, ${z}`).toBeLessThan(2.3);
    }
  });

  it('every prize sits inside its case or on a shelf (no part floats outside the counter, stands and wall)', () => {
    built.computeBoundingBox();
    const bb = built.boundingBox as THREE.Box3;
    expect(bb.min.x).toBeGreaterThan(COUNTER.x0 - 0.06);
    expect(bb.max.x).toBeLessThan(PRIZE_WALL.x1);
    expect(bb.min.y).toBeGreaterThanOrEqual(0);
    expect(bb.min.z).toBeGreaterThan(COUNTER.z0 - 0.02);
    expect(bb.max.z).toBeLessThan(STANDS[2].z1);
    expect(glass.length).toBeGreaterThan(0);
  });

  it('the prizes stay within their triangle budget (36k: the hall has 450k)', () => {
    const tris = built.getAttribute('position').count / 3;
    console.log(`prize triangles ${tris}`);
    expect(tris).toBeLessThan(36_000);
  });
});
