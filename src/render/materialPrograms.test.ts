import { describe, expect, it } from 'vitest';
import { materialPrograms } from './materialPrograms';

const prog = (id: string): { id: string; isReady(): boolean } => ({ id, isReady: () => true });

describe('materialPrograms (P2B-111)', () => {
  it('returns every program of the map and the current one, once each', () => {
    const back = prog('back');
    const front = prog('front');
    const props = { currentProgram: front, programs: new Map([['b', back], ['f', front]]) };
    expect(materialPrograms(props).map((p) => p.id).sort()).toEqual(['back', 'front']);
  });

  it('falls back to the current program, and to nothing', () => {
    expect(materialPrograms({ currentProgram: prog('only') }).map((p) => p.id)).toEqual(['only']);
    expect(materialPrograms({})).toEqual([]);
    expect(materialPrograms(undefined)).toEqual([]);
  });
});
