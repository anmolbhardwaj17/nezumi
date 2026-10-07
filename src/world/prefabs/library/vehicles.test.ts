import { describe, expect, it } from 'vitest';
import { BIKE } from '../../../actors/human/bikeSpec';
import { PartBuilder, boundsOf, triangleCount } from '../parts';
import { prefabDef } from './index';

describe('bicycle prefab (white city bike with a front basket, headlight and kickstand)', () => {
  const d = prefabDef('bicycle');
  const b = new PartBuilder();
  d.build(b);
  const geos = b.build();
  const box = boundsOf(geos.values());
  const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];

  it('is bicycle sized: about 1.75 m long, 0.6 m wide at the bars, just over 1 m high', () => {
    expect(size[2]).toBeGreaterThan(1.6);
    expect(size[2]).toBeLessThan(1.9);
    expect(size[0]).toBeGreaterThan(0.5);
    expect(size[0]).toBeLessThan(0.7);
    expect(size[1]).toBeGreaterThan(0.95);
    expect(size[1]).toBeLessThan(1.15);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.005);
    // The wheels are 26 inch: 0.68 m across.
    expect(BIKE.wheelR * 2).toBeGreaterThan(0.6);
    expect(BIKE.wheelR * 2).toBeLessThan(0.72);
  });

  it('is white, has a glowing headlight and stays under the triangle cap', () => {
    const paint = geos.get('paint');
    expect(paint).toBeDefined();
    const col = paint?.getAttribute('color');
    let mean = 0;
    for (let i = 0; i < (col?.count ?? 0); i++) mean += (col?.getX(i) ?? 0) / (col?.count ?? 1);
    // Vertex colours are linear; white paint is above 0.55 even with the baked ground shadow.
    expect(mean).toBeGreaterThan(0.55);
    expect(geos.has('glow')).toBe(true);
    expect(triangleCount(geos.values())).toBeLessThanOrEqual(1500);
  });

  it('has a front basket in front of the bars, a kickstand and solid colliders', () => {
    expect(BIKE.basket.zCenter - BIKE.basket.halfZ).toBeGreaterThan(BIKE.grips.z);
    expect(BIKE.basket.y0).toBeGreaterThan(0.75);
    const specs = d.colliders?.() ?? [];
    expect(specs.length).toBeGreaterThanOrEqual(8);
    const basket = specs.find((s) => s.shape === 'box' && Math.abs(s.pos[2] - BIKE.basket.zCenter) < 0.01 && s.pos[1] > 0.8);
    expect(basket).toBeDefined();
    // Two wheel discs (cylinders) and a stand tube near the ground.
    expect(specs.filter((s) => s.shape === 'cylinder')).toHaveLength(2);
    expect(specs.some((s) => s.shape === 'box' && s.pos[1] < 0.2 && s.pos[0] > 0.03)).toBe(true);
  });

  it('the rider reaches: saddle, pedals and grips are where the ride pose expects them', () => {
    expect(BIKE.saddle.y).toBeGreaterThan(0.85);
    expect(BIKE.saddle.y).toBeLessThan(1.0);
    expect(BIKE.crank.y - BIKE.crankLen).toBeGreaterThan(0.1);
    expect(BIKE.grips.y).toBeGreaterThan(BIKE.saddle.y);
  });
});
