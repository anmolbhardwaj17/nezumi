import { describe, expect, it } from 'vitest';
import { hideSpotAt, type HideSpot } from './hide';

const spots: HideSpot[] = [
  { id: 'a', kind: 'cloth', pos: [0, 0, 0], radius: 0.2 },
  { id: 'b', kind: 'cans', pos: [0.3, 0, 0], radius: 0.2 },
  { id: 'up', kind: 'under', pos: [2, 0.4, 2], radius: 0.3 },
];

describe('hideSpotAt', () => {
  it('finds the spot whose circle holds the feet, nearest centre first', () => {
    expect(hideSpotAt(spots, [0.05, 0, 0])?.id).toBe('a');
    expect(hideSpotAt(spots, [0.25, 0, 0])?.id).toBe('b');
    expect(hideSpotAt(spots, [0.15, 0, 0])?.id).toBe('a');
  });
  it('is null outside every circle or at the wrong height', () => {
    expect(hideSpotAt(spots, [1, 0, 1])).toBeNull();
    expect(hideSpotAt(spots, [2, 0, 2])).toBeNull();
    expect(hideSpotAt(spots, [2, 0.45, 2])?.id).toBe('up');
  });
});
