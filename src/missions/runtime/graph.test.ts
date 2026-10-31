import { describe, expect, it } from 'vitest';
import { ObjectiveGraph, validateObjectives, type GraphEvent, type ObjectiveNode } from './graph';

const line: ObjectiveNode[] = [
  { id: 'a', type: 'reach', text: 'A', anchor: 'pa' },
  { id: 'b', type: 'talk', text: 'B', dialogue: 'T_b', after: ['a'] },
  { id: 'c', type: 'reach', text: 'C', anchor: 'pc', after: ['b'] },
];

function make(nodes: ObjectiveNode[]): { g: ObjectiveGraph; ev: GraphEvent[] } {
  const ev: GraphEvent[] = [];
  return { g: new ObjectiveGraph(nodes, (e) => ev.push(e)), ev };
}

describe('validateObjectives', () => {
  it('accepts a line', () => expect(validateObjectives(line)).toEqual([]));
  it('finds duplicates, unknown prerequisites, cycles and empty graphs', () => {
    expect(validateObjectives([...line, { id: 'a', type: 'reach', text: '', anchor: 'x' }])).toContain('duplicate objective id a');
    expect(validateObjectives([{ id: 'a', type: 'reach', text: '', anchor: 'x', after: ['zz'] }])).toContain('a: unknown prerequisite zz');
    const cyc = validateObjectives([
      { id: 'a', type: 'reach', text: '', anchor: 'x', after: ['b'] },
      { id: 'b', type: 'reach', text: '', anchor: 'y', after: ['a'] },
    ]);
    expect(cyc.some((e) => e.startsWith('cycle'))).toBe(true);
    expect(validateObjectives([{ id: 'o', type: 'reach', text: '', anchor: 'x', optional: true }])).toContain('no required objective');
    expect(validateObjectives([{ id: 't', type: 'timer', text: '', seconds: 0 }])).toContain('t: timer needs seconds above 0');
  });
  it('the constructor throws on an invalid graph', () => {
    expect(() => new ObjectiveGraph([{ id: 'a', type: 'reach', text: '', anchor: 'x', after: ['a'] }])).toThrow(/invalid objectives/);
  });
});

describe('ObjectiveGraph', () => {
  it('runs a line in order and completes', () => {
    const { g, ev } = make(line);
    g.start();
    expect(g.current()?.id).toBe('a');
    expect(g.handle({ type: 'reach', anchor: 'pc' })).toBe(false); // c is still locked
    expect(g.handle({ type: 'reach', anchor: 'pa' })).toBe(true);
    expect(g.current()?.id).toBe('b');
    expect(g.handle({ type: 'talk', dialogue: 'T_other' })).toBe(false);
    g.handle({ type: 'talk', dialogue: 'T_b' });
    g.handle({ type: 'reach', anchor: 'pc' });
    expect(g.status).toBe('complete');
    expect(ev.map((e) => e.type + ('id' in e ? `:${e.id}` : ''))).toEqual([
      'objective_start:a',
      'objective_complete:a',
      'objective_start:b',
      'objective_complete:b',
      'objective_start:c',
      'objective_complete:c',
      'complete',
    ]);
    expect(g.counts()).toEqual({ done: 3, total: 3 });
  });

  it('ignores input after the mission ended or before it started', () => {
    const { g } = make(line);
    expect(g.handle({ type: 'reach', anchor: 'pa' })).toBe(false);
    g.start();
    g.failMission('x');
    expect(g.handle({ type: 'reach', anchor: 'pa' })).toBe(false);
    expect(g.status).toBe('failed');
  });

  it('checks the region of a reach node when both sides name one', () => {
    const { g } = make([{ id: 'a', type: 'reach', text: '', anchor: 'p', region: 'r1' }]);
    g.start();
    expect(g.handle({ type: 'reach', anchor: 'p', region: 'r2' })).toBe(false);
    expect(g.handle({ type: 'reach', anchor: 'p', region: 'r1' })).toBe(true);
  });

  it('supports forks and joins', () => {
    const { g } = make([
      { id: 'a', type: 'reach', text: '', anchor: 'pa' },
      { id: 'b', type: 'reach', text: '', anchor: 'pb' },
      { id: 'j', type: 'reach', text: '', anchor: 'pj', after: ['a', 'b'] },
    ]);
    g.start();
    expect(g.active().map((n) => n.id)).toEqual(['a', 'b']);
    g.handle({ type: 'reach', anchor: 'pa' });
    expect(g.nodeStatus('j')).toBe('locked');
    g.handle({ type: 'reach', anchor: 'pb' });
    expect(g.nodeStatus('j')).toBe('active');
  });

  it('counts collect progress and completes at the count', () => {
    const { g, ev } = make([{ id: 'c', type: 'collect', text: '', item: 'cap', count: 3 }]);
    g.start();
    g.handle({ type: 'collect', item: 'cap' });
    g.handle({ type: 'collect', item: 'other' });
    g.handle({ type: 'collect', item: 'cap', count: 1 });
    expect(g.progress('c')).toEqual({ have: 2, need: 3 });
    expect(ev.filter((e) => e.type === 'objective_progress')).toHaveLength(2);
    g.handle({ type: 'collect', item: 'cap' });
    expect(g.status).toBe('complete');
  });

  it('delivers by spot and optional item', () => {
    const { g } = make([{ id: 'd', type: 'deliver', text: '', at: 'spot', item: 'capsule' }]);
    g.start();
    expect(g.handle({ type: 'deliver', at: 'spot', item: 'bone' })).toBe(false);
    expect(g.handle({ type: 'deliver', at: 'elsewhere', item: 'capsule' })).toBe(false);
    expect(g.handle({ type: 'deliver', at: 'spot', item: 'capsule' })).toBe(true);
  });

  it('cutscene nodes finish on their cutscene id', () => {
    const { g } = make([{ id: 'x', type: 'cutscene', text: '', cutscene: 'intro' }]);
    g.start();
    g.handle({ type: 'cutscene', cutscene: 'intro' });
    expect(g.status).toBe('complete');
  });

  it('timers complete or fail the mission when they run out', () => {
    const a = make([{ id: 't', type: 'timer', text: '', seconds: 2 }]);
    a.g.start();
    a.g.tick(1.5);
    expect(a.g.timerLeft('t')).toBeCloseTo(0.5);
    a.g.tick(0.6);
    expect(a.g.status).toBe('complete');
    const b = make([
      { id: 't', type: 'timer', text: '', seconds: 1, onExpire: 'fail' },
      { id: 'r', type: 'reach', text: '', anchor: 'p' },
    ]);
    b.g.start();
    b.g.tick(1.01);
    expect(b.g.status).toBe('failed');
    expect(b.ev.at(-1)).toEqual({ type: 'fail', reason: 'timer t ran out', id: 't' });
  });

  it('a timer after another node starts counting only once it is active', () => {
    const { g } = make([
      { id: 'a', type: 'reach', text: '', anchor: 'p' },
      { id: 't', type: 'timer', text: '', seconds: 1, after: ['a'] },
    ]);
    g.start();
    g.tick(5);
    expect(g.status).toBe('running');
    g.handle({ type: 'reach', anchor: 'p' });
    g.tick(1.1);
    expect(g.status).toBe('complete');
  });

  it('optional nodes never block completion', () => {
    const { g } = make([
      { id: 'a', type: 'reach', text: '', anchor: 'p' },
      { id: 'o', type: 'reach', text: '', anchor: 'q', optional: true },
    ]);
    g.start();
    expect(g.current()?.id).toBe('a');
    g.handle({ type: 'reach', anchor: 'p' });
    expect(g.status).toBe('complete');
    expect(g.counts()).toEqual({ done: 1, total: 1 });
  });

  it('P4-032: a timer fails with its own reason; a checkpoint start can begin it part run', () => {
    const nodes: ObjectiveNode[] = [
      { id: 'p1', type: 'reach', text: '', anchor: 'a' },
      { id: 'p2', type: 'reach', text: '', anchor: 'b', after: ['p1'] },
      { id: 'flood', type: 'timer', text: '', seconds: 270, onExpire: 'fail', failReason: 'water_took' },
    ];
    const a = make(nodes);
    a.g.startFrom(['p1'], 75);
    expect(a.g.current()?.id).toBe('p2');
    expect(a.g.timerElapsed('flood')).toBeCloseTo(75);
    expect(a.g.timerLeft('flood')).toBeCloseTo(195);
    a.g.tick(195.01);
    expect(a.g.status).toBe('failed');
    expect(a.ev.at(-1)).toEqual({ type: 'fail', reason: 'water_took', id: 'flood' });
    // A timer is never started past its end by a checkpoint clock.
    const b = make(nodes);
    b.g.startFrom(['p1'], 999);
    expect(b.g.status).toBe('running');
    expect(b.g.timerLeft('flood')).toBeGreaterThan(0);
    // A restart near the end gets `retryLeft` back; one with more left keeps its own.
    const c = make([{ ...(nodes[2] as ObjectiveNode), retryLeft: 60 } as ObjectiveNode, nodes[0] as ObjectiveNode]);
    c.g.startFrom([], 250);
    c.g.ensureRetryLeft();
    expect(c.g.timerLeft('flood')).toBeCloseTo(60);
    c.g.tick(100);
    expect(c.g.status).toBe('failed');
    const d = make([{ ...(nodes[2] as ObjectiveNode), retryLeft: 60 } as ObjectiveNode, nodes[0] as ObjectiveNode]);
    d.g.startFrom([], 100);
    d.g.ensureRetryLeft();
    expect(d.g.timerLeft('flood')).toBeCloseTo(170);
  });

  it('startFrom marks a node and its prerequisites done and activates the next', () => {
    const { g, ev } = make(line);
    g.startFrom(['b']);
    expect(g.done()).toEqual(['a', 'b']);
    expect(g.current()?.id).toBe('c');
    expect(ev).toEqual([{ type: 'objective_start', id: 'c' }]);
  });

  it('snapshot and restore round trip, including collect and timer progress', () => {
    const nodes: ObjectiveNode[] = [
      { id: 'c', type: 'collect', text: '', item: 'cap', count: 3 },
      { id: 't', type: 'timer', text: '', seconds: 10, after: ['c'] },
    ];
    const a = make(nodes);
    a.g.start();
    a.g.handle({ type: 'collect', item: 'cap', count: 2 });
    const snap = JSON.parse(JSON.stringify(a.g.snapshot()));
    a.g.handle({ type: 'collect', item: 'cap' });
    a.g.tick(4);
    const b = make(nodes);
    b.g.restore(snap);
    expect(b.g.status).toBe('running');
    expect(b.g.progress('c')).toEqual({ have: 2, need: 3 });
    expect(b.ev).toEqual([{ type: 'objective_start', id: 'c' }]);
    b.g.handle({ type: 'collect', item: 'cap' });
    expect(b.g.timerLeft('t')).toBe(10);
  });

  it('a deliver node with a count needs that many deliveries to the right spot and reports progress', () => {
    const { g, ev } = make([
      { id: 'd', type: 'deliver', text: '', at: 'drain', count: 2 },
      { id: 'e', type: 'deliver', text: '', at: 'drain', after: ['d'] },
    ]);
    g.start();
    expect(g.progress('d')).toEqual({ have: 0, need: 2 });
    expect(g.handle({ type: 'deliver', at: 'shelf', item: 'rind' })).toBe(false);
    expect(g.handle({ type: 'deliver', at: 'drain', item: 'rind' })).toBe(true);
    expect(g.progress('d')).toEqual({ have: 1, need: 2 });
    expect(ev.at(-1)).toEqual({ type: 'objective_progress', id: 'd', have: 1, need: 2 });
    g.handle({ type: 'deliver', at: 'drain', item: 'noodle' });
    expect(g.done()).toEqual(['d']);
    expect(g.current()?.id).toBe('e'); // the next deliver node starts empty: one more is needed
    g.handle({ type: 'deliver', at: 'drain' });
    expect(g.status).toBe('complete');
  });

  it('a scripted node ignores every input and finishes only when forced', () => {
    const { g } = make([{ id: 's', type: 'scripted', text: 'hide' }]);
    g.start();
    g.handle({ type: 'reach', anchor: 'p' });
    g.handle({ type: 'deliver', at: 'p' });
    g.handle({ type: 'cutscene', cutscene: 'x' });
    g.tick(100);
    expect(g.status).toBe('running');
    expect(g.forceComplete('s')).toBe(true);
    expect(g.status).toBe('complete');
  });

  it('rejects a deliver count below 1', () => {
    expect(validateObjectives([{ id: 'd', type: 'deliver', text: '', at: 'x', count: 0 }])).toContain('d: deliver count below 1');
  });
});

describe('cook objective (P2-017)', () => {
  it('completes with the grade of a matching cook and keeps it over a snapshot', () => {
    const nodes: ObjectiveNode[] = [
      { id: 'cook', type: 'cook', text: 'Cook with Miso', dish: 'cheese_rind_ramen', minGrade: 'B' },
      { id: 'serve', type: 'reach', text: 'Serve', anchor: 'table', after: ['cook'] },
    ];
    const { g, ev } = make(nodes);
    g.start();
    expect(g.handle({ type: 'cook', dish: 'menma_crunch', grade: 'S' })).toBe(false);
    expect(g.handle({ type: 'cook', dish: 'cheese_rind_ramen', grade: 'C' })).toBe(false);
    expect(g.nodeStatus('cook')).toBe('active');
    expect(g.grade('cook')).toBeNull();
    expect(g.handle({ type: 'cook', dish: 'cheese_rind_ramen', grade: 'A' })).toBe(true);
    expect(g.nodeStatus('cook')).toBe('done');
    expect(g.grade('cook')).toBe('A');
    expect(ev.some((e) => e.type === 'objective_complete' && e.id === 'cook')).toBe(true);
    const snap = g.snapshot();
    expect(snap.nodes['cook']?.grade).toBe('A');
    const { g: g2 } = make(nodes);
    g2.restore(snap);
    expect(g2.grade('cook')).toBe('A');
    // Without a dish or a grade floor any cook does.
    const { g: any } = make([{ id: 'c', type: 'cook', text: 'Cook' }]);
    any.start();
    expect(any.handle({ type: 'cook', dish: 'menma_crunch', grade: 'C' })).toBe(true);
    expect(any.status).toBe('complete');
    expect(any.grade('c')).toBe('C');
  });
});

describe('anyOf either-order groups (P5-015)', () => {
  const heist: ObjectiveNode[] = [
    { id: 'entry', type: 'scripted', text: 'Pick a vent', marker: 'vent_a', markers: ['vent_b'] },
    { id: 'drawer', type: 'scripted', text: 'Open the drawer', marker: 'drawer', anyOf: 'desk_pad', after: ['entry'] },
    { id: 'keypad', type: 'scripted', text: 'Enter the code', marker: 'keypad', anyOf: 'desk_pad', after: ['entry'] },
    { id: 'exit', type: 'reach', text: 'Go in', anchor: 'evidence_in', after: ['drawer', 'keypad'] },
  ];
  const run = (order: string[]): { g: ObjectiveGraph; ev: GraphEvent[] } => {
    const r = make(heist);
    r.g.start();
    r.g.forceComplete('entry');
    for (const id of order) r.g.forceComplete(id);
    return r;
  };

  it('validates: two or more required members with the same after, none after another, a group id of its own', () => {
    expect(validateObjectives(heist)).toEqual([]);
    const one = heist.map((n) => (n.id === 'keypad' ? { ...n, anyOf: 'other' } : n));
    expect(validateObjectives(one)).toContain('anyOf group desk_pad has 1 member (needs two or more)');
    const opt = heist.map((n) => (n.id === 'keypad' ? { ...n, optional: true } : n));
    expect(validateObjectives(opt)).toContain('keypad: an anyOf member cannot be optional');
    const chained = heist.map((n) => (n.id === 'keypad' ? { ...n, after: ['drawer'] } : n));
    expect(validateObjectives(chained).some((e) => e.includes('a member of its own anyOf group'))).toBe(true);
    const apart = heist.map((n) => (n.id === 'keypad' ? { ...n, after: [] } : n));
    expect(validateObjectives(apart).some((e) => e.includes('must share the same after'))).toBe(true);
    const clash = heist.map((n) => (n.id === 'drawer' || n.id === 'keypad' ? { ...n, anyOf: 'exit' } : n));
    expect(validateObjectives(clash)).toContain("anyOf group exit has an objective's id");
  });

  it('both members start together and the tracker shows the pair while both are open', () => {
    const { g, ev } = make(heist);
    g.start();
    expect(g.currentGroup()).toBeNull();
    g.forceComplete('entry');
    expect(g.active().map((n) => n.id)).toEqual(['drawer', 'keypad']);
    expect(ev.filter((e) => e.type === 'objective_start').map((e) => (e as { id: string }).id)).toEqual(['entry', 'drawer', 'keypad']);
    expect(g.currentGroup()).toEqual({ id: 'desk_pad', members: [{ id: 'drawer', done: false }, { id: 'keypad', done: false }] });
  });

  it('completes in either order, and neither order is refused', () => {
    for (const order of [['drawer', 'keypad'], ['keypad', 'drawer']]) {
      const { g, ev } = run(order.slice(0, 1));
      // One member done: the next step stays locked, the other member is the step now (shown plain).
      expect(g.nodeStatus('exit')).toBe('locked');
      expect(g.current()?.id).toBe(order[1]);
      expect(g.currentGroup()).toBeNull();
      expect(g.forceComplete(order[1] ?? '')).toBe(true);
      expect(g.nodeStatus('exit')).toBe('active');
      expect(ev.filter((e) => e.type === 'objective_complete').map((e) => (e as { id: string }).id)).toEqual(['entry', ...order]);
      expect(g.handle({ type: 'reach', anchor: 'evidence_in' })).toBe(true);
      expect(g.status).toBe('complete');
    }
  });

  it('a checkpoint snapshot taken after one member restores that member done and the other open', () => {
    const { g } = run(['keypad']);
    const snap = g.snapshot();
    const { g: h, ev } = make(heist);
    h.restore(snap);
    expect(h.nodeStatus('keypad')).toBe('done');
    expect(h.nodeStatus('drawer')).toBe('active');
    expect(ev.filter((e) => e.type === 'objective_start').map((e) => (e as { id: string }).id)).toEqual(['drawer']);
    h.forceComplete('drawer');
    expect(h.nodeStatus('exit')).toBe('active');
  });

  it('leaves a plain list without groups exactly as before', () => {
    const { g } = make(line);
    g.start();
    expect(g.currentGroup()).toBeNull();
    expect(g.active().map((n) => n.id)).toEqual(['a']);
  });
});
