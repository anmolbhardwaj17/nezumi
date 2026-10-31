import { describe, expect, it } from 'vitest';
import { CheckpointTracker, checkpointAnyOfErrors, restartLine, type CheckpointDef, type CheckpointState } from './checkpoints';
import type { ObjectiveNode } from './graph';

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

describe('restartLine (P4-057)', () => {
  const objs: ObjectiveNode[] = [
    { id: 'o1', type: 'reach', text: 'Go to the sink', anchor: 'sink' },
    { id: 'o2', type: 'reach', text: 'Hide under the fridge', anchor: 'fridge', after: ['o1'] },
    { id: 'opt', type: 'reach', text: 'Find the cheese', anchor: 'c', optional: true },
    { id: 'o3', type: 'reach', text: 'Drop down the drain', anchor: 'drain', after: ['o2'] },
  ];
  it('names the checkpoint by its number and the step it restarts at, like the tracker', () => {
    const t = new CheckpointTracker(defs);
    expect(restartLine(objs, defs, null)).toEqual({ back: 'Back to the start', step: 'Step 1: Go to the sink' });
    t.save(defs[1]!, { ...state(9), graph: { status: 'running', nodes: { o1: { status: 'done', have: 0, elapsed: 0 }, o2: { status: 'active', have: 0, elapsed: 0 }, opt: { status: 'active', have: 0, elapsed: 0 }, o3: { status: 'locked', have: 0, elapsed: 0 } } } });
    expect(restartLine(objs, defs, t.latest())).toEqual({ back: 'Back to checkpoint 2 of 3', step: 'Step 2: Hide under the fridge' });
  });

  it('P4-060: a checkpoint with a label names its place after the number', () => {
    const named: CheckpointDef[] = [defs[0]!, { ...defs[1]!, label: 'by the fridge' }, defs[2]!];
    const t = new CheckpointTracker(named);
    t.save(named[1]!, { ...state(9), graph: { status: 'running', nodes: { o1: { status: 'done', have: 0, elapsed: 0 }, o2: { status: 'active', have: 0, elapsed: 0 }, o3: { status: 'locked', have: 0, elapsed: 0 } } } });
    expect(restartLine(objs, named, t.latest()).back).toBe('Back to checkpoint 2 of 3: by the fridge');
  });
});

describe('checkpointAnyOfErrors (P5-015)', () => {
  const objs: ObjectiveNode[] = [
    { id: 'a', type: 'scripted', text: 'A', anyOf: 'g', marker: 'x' },
    { id: 'b', type: 'scripted', text: 'B', anyOf: 'g', marker: 'y' },
    { id: 'c', type: 'reach', text: 'C', anchor: 'z', after: ['a', 'b'] },
  ];
  it('a checkpoint names every member of an either-order group or none', () => {
    expect(checkpointAnyOfErrors(objs, [{ id: 'cp', region: 'r', anchor: 'q', done: ['a', 'b'] }])).toEqual([]);
    expect(checkpointAnyOfErrors(objs, [{ id: 'cp', region: 'r', anchor: 'q', done: ['c'] }])).toEqual([]);
    expect(checkpointAnyOfErrors(objs, [{ id: 'cp', region: 'r', anchor: 'q', done: ['a'] }])).toEqual(['checkpoint cp names a of anyOf group g but not b']);
  });
});
