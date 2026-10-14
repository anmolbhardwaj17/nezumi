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
  it('P2-172: a link with its own radius (an alley mouth) fires anywhere across it and re-arms past radius plus 0.3', () => {
    const t = new LinkTrigger([{ to: 'alley', via: 'mouth', pos: [0, 0, 0], radius: 0.7 }, { to: 'den', via: 'drain', pos: [3, 0, 0] }]);
    t.update([2, 0, 2]);
    expect(t.update([0.6, 0, 0.2])?.via).toBe('mouth'); // the side of the opening, not its centre
    expect(t.update([0.8, 0, 0.4])).toBeNull(); // 0.89 m off: still inside the 1.0 m re-arm ring
    expect(t.update([1.1, 0, 0])).toBeNull(); // re-armed
    expect(t.update([0.65, 0, 0])?.via).toBe('mouth');
    // The plain drain next to it keeps the default 0.3 m.
    const d = new LinkTrigger([{ to: 'den', via: 'drain', pos: [0, 0, 0] }]);
    d.update([2, 0, 0]);
    expect(d.update([0.32, 0, 0])).toBeNull();
    expect(d.update([0.28, 0, 0])?.via).toBe('drain');
  });
  it('P2-172: arriving on one link and walking to a wide one 1.3 m away fires the wide one (M04: the drain, then the noren)', () => {
    const t = new LinkTrigger([{ to: 'den', via: 'drain', pos: [0, 0, 0] }, { to: 'arcade', via: 'noren', pos: [-1.25, 0, -0.3], radius: 0.45 }]);
    expect(t.update([0, 0, 0])).toBeNull(); // arrived on the drain
    let fired: string | null = null;
    for (let k = 1; k <= 40 && !fired; k++) fired = t.update([(-1.25 * k) / 40, 0, (-0.3 * k) / 40])?.via ?? null;
    expect(fired).toBe('noren');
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

  it('a link a mission holds shut neither fires nor disarms: it opens the moment it is allowed', () => {
    const t = new LinkTrigger([{ to: 'den', via: 'drain', pos: [0, 0, 0] }]);
    expect(t.update([2, 0, 0])).toBeNull(); // primes
    let open = false;
    expect(t.update([0.1, 0, 0], () => open)).toBeNull();
    expect(t.update([0.05, 0, 0], () => open)).toBeNull();
    open = true;
    expect(t.update([0.05, 0, 0], () => open)?.via).toBe('drain');
    expect(t.update([0.05, 0, 0], () => open)).toBeNull(); // disarmed once it fired
  });
});
