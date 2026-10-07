import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { SEARCH, chooseSearchSpots, cornersOf, type SearchCandidate } from './search';

const hide = (id: string, x: number, z: number): SearchCandidate => ({ id, kind: 'hide', pos: [x, 0, z] });
const corner = (id: string, x: number, z: number): SearchCandidate => ({ id, kind: 'corner', pos: [x, 0, z] });
const at: Vec3Tuple = [0, 0, 0];

describe('search spot choice', () => {
  it('takes the 3 nearest, hide spots ranked as nearer than they are', () => {
    const c = [corner('far', 5, 0), hide('hide_a', 2.5, 0), corner('near', 0, 1.8), corner('mid', 0, 3.4), hide('hide_far', 0, -5.5)];
    const r = chooseSearchSpots(at, c);
    expect(r.map((s) => s.id)).toEqual(['hide_a', 'near', 'mid']);
  });

  it('a hide spot slightly farther than a corner still comes first (bonus 1.2 m)', () => {
    const r = chooseSearchSpots(at, [corner('c', 1.5, 0), hide('h', 2.6, 0)]);
    expect(r.map((s) => s.id)).toEqual(['h', 'c']);
  });

  it('drops spots that crowd a chosen one', () => {
    const r = chooseSearchSpots(at, [hide('h', 2, 0), corner('c_next_to_it', 2.4, 0.3), corner('other', -3, 0), corner('another', 0, 4)]);
    expect(r.map((s) => s.id)).toEqual(['h', 'other', 'another']);
  });

  it('never more than 3, and 2 even when the second is far', () => {
    const many = Array.from({ length: 8 }, (_, i) => corner(`c${i}`, 1 + i * 1.2, i % 2 ? 1 : -1));
    expect(chooseSearchSpots(at, many).length).toBe(SEARCH.max);
    const far = chooseSearchSpots(at, [corner('a', 2, 0), corner('b', 11, 0), corner('c', 20, 0)]);
    expect(far.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('skips spots the guard cannot reach (a pocket behind a squeeze gap)', () => {
    const r = chooseSearchSpots(at, [hide('pocket', 1, 0), corner('a', 2, 0), corner('b', 0, 3)], (s) => s.id !== 'pocket');
    expect(r.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('is deterministic and handles an empty list', () => {
    const c = [corner('a', 2, 1), corner('b', -2, 1), hide('c', 1, -3)];
    expect(chooseSearchSpots(at, c)).toEqual(chooseSearchSpots(at, c));
    expect(chooseSearchSpots(at, [])).toEqual([]);
  });

  it('corners of a floor are inset from the walls', () => {
    const cs = cornersOf([-3, 0, -3], [3, 0, 3], 0.5);
    expect(cs.map((c) => c.pos)).toEqual([[-2.5, 0, -2.5], [2.5, 0, -2.5], [2.5, 0, 2.5], [-2.5, 0, 2.5]]);
  });
});
