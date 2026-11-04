import { describe, expect, it } from 'vitest';
import type { MissionDef } from '../runtime/def';
import { auditPath, pathFindings, type AnchorMap } from './pathAudit';

/** P5-035: the critical path audit's rules catch what they are for (negative controls). The real missions: triggerAudit.test.ts. */
const anchors: AnchorMap = { a: { s: [0, 0, 0], door: [2, 0, 0], yard: [10, 0, 0], gate: [12, 0, 0], back: [-6, 0, 0] } };
const def = (o: Partial<MissionDef>): MissionDef => ({
  id: 'X',
  title: 'X',
  regions: ['a'],
  start: { region: 'a', anchor: 's' },
  objectives: [
    { id: 'x1', type: 'reach', text: 'Go to the door', anchor: 'door', region: 'a' },
    { id: 'x2', type: 'reach', text: 'Go to the yard', anchor: 'yard', region: 'a', after: ['x1'] },
    { id: 'x3', type: 'reach', text: 'Go to the gate', anchor: 'gate', region: 'a', after: ['x2'] },
  ],
  checkpoints: [{ id: 'cp1', region: 'a', anchor: 'yard', done: ['x2'] }],
  cheese: [],
  reward: 0,
  ...o,
});
const verdicts = (d: MissionDef, design = { start: 'a.s', end: 'a.gate' }): string[] => pathFindings(auditPath(d, anchors, design)).map((r) => `${r.kind} ${r.id}: ${r.verdict}`);

describe('P5-035 critical path audit rules', () => {
  it('a clean line passes', () => {
    expect(verdicts(def({}))).toEqual([]);
  });
  it('a step the end does not need is skippable; an unknown prerequisite or anchor is unreachable', () => {
    const d = def({});
    const skip = def({ objectives: [...d.objectives.slice(0, 2), { id: 'x3', type: 'reach', text: 'Go to the gate', anchor: 'gate', region: 'a', after: ['x1'] }] });
    expect(verdicts(skip)).toContain('step x2: skippable');
    const lost = def({ objectives: [...d.objectives.slice(0, 2), { id: 'x3', type: 'reach', text: 'Go to the gate', anchor: 'nowhere', region: 'a', after: ['x9'] }] });
    expect(verdicts(lost)).toContain('step x3: unreachable');
  });
  it('a restart behind the save, or out of route order, is an unfair checkpoint', () => {
    expect(verdicts(def({ checkpoints: [{ id: 'cp1', region: 'a', anchor: 'back', done: ['x2'] }] }))).toEqual(['checkpoint cp1: unfair checkpoint']);
    const order = def({ checkpoints: [{ id: 'cp1', region: 'a', anchor: 'yard', done: ['x2'] }, { id: 'cp2', region: 'a', anchor: 'door', done: ['x1'] }] });
    expect(verdicts(order)).toEqual(['checkpoint cp2: unfair checkpoint']);
  });
  it('a start or an end off missions.json is a wrong end', () => {
    expect(verdicts(def({}), { start: 'a.door', end: 'a.back' })).toEqual(['start a.s: wrong end', 'end a.back: wrong end']);
  });
});
