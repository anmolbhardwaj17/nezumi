import { describe, expect, it } from 'vitest';
import { cheeseInReach, LinkTrigger, withinAnchor } from './triggers';

describe('withinAnchor', () => {
  it('uses horizontal distance and a vertical limit', () => {
    expect(withinAnchor([0.1, 0, 0], [0, 0, 0], 0.25)).toBe(true);
    expect(withinAnchor([0.3, 0, 0], [0, 0, 0], 0.25)).toBe(false);
    expect(withinAnchor([0, 0.5, 0], [0, 0, 0], 0.25)).toBe(false);
  });
});

describe('LinkTrigger', () => {
  const links = [{ to: 'b', via: 'door', pos: [1, 0, 0] as [number, number, number] }];
  it('fires once on entering, then only after the rat has left', () => {
    const t = new LinkTrigger(links);
    t.update([0, 0, 0]);
    expect(t.update([0.95, 0, 0])?.via).toBe('door');
    expect(t.update([0.95, 0, 0])).toBeNull();
    expect(t.update([0.7, 0, 0])).toBeNull(); // 0.3 away, still within leave
    expect(t.update([0.95, 0, 0])).toBeNull(); // not re-armed yet
    expect(t.update([0, 0, 0])).toBeNull(); // left
    expect(t.update([1, 0, 0])?.via).toBe('door'); // armed again
  });
  it('does not fire when the rat arrives standing on the link (the way back)', () => {
    const t = new LinkTrigger(links);
    expect(t.update([1, 0, 0])).toBeNull();
    expect(t.update([1.05, 0, 0])).toBeNull();
    expect(t.update([2, 0, 0])).toBeNull();
    expect(t.update([1, 0, 0])?.via).toBe('door');
  });
  it('setLinks re-primes', () => {
    const t = new LinkTrigger([]);
    t.update([0, 0, 0]);
    t.setLinks(links);
    expect(t.update([1, 0, 0])).toBeNull();
  });
});

describe('cheeseInReach', () => {
  const spots = [
    { id: 'c1', pos: [0, 0, 0] as [number, number, number] },
    { id: 'c2', pos: [1, 0, 0] as [number, number, number] },
  ];
  it('returns uncollected cheese close to the feet', () => {
    expect(cheeseInReach(spots, new Set(), [0.05, 0, 0.05])).toEqual(['c1']);
    expect(cheeseInReach(spots, new Set(['c1']), [0.05, 0, 0.05])).toEqual([]);
    expect(cheeseInReach(spots, new Set(), [0.5, 0, 0])).toEqual([]);
  });
});
