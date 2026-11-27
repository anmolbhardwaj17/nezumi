import { describe, expect, it } from 'vitest';
import { PartBuilder } from './parts';

// P7-448: a region's closures keep its builders alive for the region's life; a built builder must not keep its parts.
describe('PartBuilder releases its parts on build', () => {
  it('empties parts, keeps the piece count, and a later build only has the newer parts', () => {
    const b = new PartBuilder();
    b.box('paint', 0x886644, [0.1, 0.1, 0.1]).box('paint', 0x886644, [0.1, 0.2, 0.1], { at: [0.2, 0, 0] }).cyl('metal', 0x999999, 0.02, 0.02, 0.1);
    const out = b.build();
    expect([...out.keys()].sort()).toEqual(['metal', 'paint']);
    expect(b.parts).toHaveLength(0);
    expect(b.pieces).toBe(3);
    b.box('paint', 0x886644, [0.1, 0.1, 0.1]);
    expect(b.pieces).toBe(4);
    const again = b.build();
    expect([...again.keys()]).toEqual(['paint']);
    // One box's worth of vertices, not the first build's parts again.
    const one = new PartBuilder().box('paint', 0x886644, [0.1, 0.1, 0.1]).build().get('paint')?.getAttribute('position').count;
    expect(again.get('paint')?.getAttribute('position').count).toBe(one);
    expect(out.get('paint')?.getAttribute('position').count).toBe((one ?? 0) * 2);
  });
});
