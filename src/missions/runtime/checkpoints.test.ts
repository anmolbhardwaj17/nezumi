import { describe, expect, it } from 'vitest';
import { CheckpointTracker, type CheckpointDef, type CheckpointState } from './checkpoints';

const defs: CheckpointDef[] = [
  { id: 'cp1', region: 'r', anchor: 'a1', done: ['o1'] },
  { id: 'cp2', region: 'r', anchor: 'a2', done: ['o2'], zone: 'z2' },
  { id: 'cp3', region: 'r2', anchor: 'a3', done: ['o3'] },
];
const state = (elapsed: number): CheckpointState => ({ graph: { status: 'running', nodes: {} }, elapsed, detections: 0, cheese: [] });

describe('CheckpointTracker', () => {
  it('finds automatic checkpoints by completed objectives and zone checkpoints by zone', () => {
    const t = new CheckpointTracker(defs);
    expect(t.autoReached(new Set(['o1', 'o2', 'o3'])).map((d) => d.id)).toEqual(['cp1', 'cp3']);
    expect(t.autoReached(new Set())).toEqual([]);
    expect(t.forZone('z2')?.id).toBe('cp2');
    expect(t.forZone('nope')).toBeUndefined();
  });

  it('keeps the latest, never going back to an earlier checkpoint', () => {
    const t = new CheckpointTracker(defs);
    expect(t.latest()).toBeNull();
    expect(t.save(defs[1]!, state(20))).toBe(true);
    expect(t.save(defs[0]!, state(5))).toBe(false);
    expect(t.save(defs[1]!, state(21))).toBe(false);
    expect(t.latest()?.def.id).toBe('cp2');
    expect(t.save(defs[2]!, state(40))).toBe(true);
    expect(t.latest()?.state.elapsed).toBe(40);
  });

  it('stores a copy of the state', () => {
    const t = new CheckpointTracker(defs);
    const s = state(1);
    t.save(defs[0]!, s);
    s.cheese.push('mutated');
    expect(t.latest()?.state.cheese).toEqual([]);
  });

  it('rejects unknown ids and resets', () => {
    const t = new CheckpointTracker(defs);
    expect(t.save({ id: 'ghost', region: 'r', anchor: 'a', done: [] }, state(1))).toBe(false);
    t.save(defs[0]!, state(1));
    t.reset();
    expect(t.latest()).toBeNull();
  });
});
