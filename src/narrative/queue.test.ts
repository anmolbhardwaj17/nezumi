import { describe, expect, it } from 'vitest';
import { beatClear, DialogueQueue, DROP_ALL, GivenInstructions, instructionAllowed, instructionDialogues, LEAD_IN_MAX_SEC, leadInFits, leadsNow, lineAllowed, type QueuePlayer } from './queue';

function fake(): QueuePlayer & { ends: Array<() => void>; log: string[]; active: boolean } {
  const f = {
    active: false,
    ends: [] as Array<() => void>,
    log: [] as string[],
    play(id: string): Promise<boolean> {
      f.log.push(id);
      f.active = true;
      return new Promise<boolean>((res) =>
        f.ends.push(() => {
          f.active = false;
          res(true);
        }),
      );
    },
  };
  return f;
}
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('DialogueQueue', () => {
  it('plays in order, one at a time', async () => {
    const p = fake();
    const q = new DialogueQueue(p);
    q.say('a', 1);
    q.say('b', 1);
    q.step();
    q.step();
    expect(p.log).toEqual(['a']);
    p.ends.shift()?.();
    await flush();
    q.step();
    expect(p.log).toEqual(['a', 'b']);
  });

  it('drops stale beats but keeps newer ones', () => {
    const p = fake();
    const q = new DialogueQueue(p);
    p.active = true; // another dialogue holds the stage: nothing starts
    q.say('old', 2);
    q.say('new', 4);
    q.step();
    q.dropBefore(4);
    expect(q.waiting).toEqual(['new']);
  });

  it('P3-045: a line said in the step its beat ends carries into the next beat (M16 "Four", M17 tail lost); older ones are stale', () => {
    const p = fake();
    const q = new DialogueQueue(p);
    p.active = true;
    q.say('waited', 2); // said a step ago: stale once beat 3 starts
    q.step();
    q.say('four', 2); // the fourth pup found as the gather beat completes, in the same step
    q.dropBefore(3);
    q.say('beat3', 3);
    expect(q.waiting).toEqual(['four', 'beat3']);
    // It now belongs to beat 3: still stale at beat 4.
    q.step();
    q.dropBefore(4);
    expect(q.waiting).toEqual([]);
    // DROP_ALL drops fresh lines too (M17: the ambush is now).
    q.say('fresh', 5);
    q.dropBefore(DROP_ALL);
    expect(q.waiting).toEqual([]);
  });

  it('a bark is dropped while a story line plays or waits, and plays on a quiet stage', async () => {
    const p = fake();
    const q = new DialogueQueue(p);
    q.say('story', 1);
    expect(q.bark('mumble')).toBe(false);
    q.step();
    expect(q.bark('mumble')).toBe(false);
    p.ends.shift()?.();
    await flush();
    expect(q.bark('mumble')).toBe(true);
    q.step();
    expect(p.log).toEqual(['story', 'mumble']);
  });

  it('a bark waits behind nothing: a newer bark replaces a waiting one and cuts the one on screen', async () => {
    const p = fake();
    const q = new DialogueQueue(p);
    expect(q.bark('back_to_work')).toBe(true);
    q.step();
    expect(p.log).toEqual(['back_to_work']);
    // The first bark is still on screen: the next state change speaks over it.
    expect(q.bark('suspicious')).toBe(true);
    expect(q.bark('alert')).toBe(true);
    expect(q.waiting).toEqual(['alert']);
    q.step();
    expect(p.log).toEqual(['back_to_work', 'alert']);
    // The cut bark finishing later must not free the stage for a story line that is not ours.
    p.ends.shift()?.();
    await flush();
    q.say('story', 1);
    q.step();
    expect(p.log).toEqual(['back_to_work', 'alert']);
    p.ends.shift()?.();
    await flush();
    q.step();
    expect(p.log.at(-1)).toBe('story');
  });

  it('does not queue the same id twice while it waits', () => {
    const q = new DialogueQueue(fake());
    q.say('a');
    q.say('a');
    expect(q.waiting).toEqual(['a']);
  });
});

describe('DialogueQueue allowed rule (P2-116)', () => {
  const table = { a: ['obj1'], b: ['obj2'], both: ['obj1', 'obj2'] };
  const tracked = () => {
    const p = Object.assign(fake(), { currentId: null as string | null, stopped: 0, filters: [] as unknown[], opts: [] as Array<{ atLineEnd?: boolean; stillOk?: () => boolean } | undefined>, stop(): void {} });
    p.stop = () => {
      p.stopped++;
      p.active = false;
    };
    const play = p.play;
    p.play = (id: string, filter?: unknown, opts?: { atLineEnd?: boolean; stillOk?: () => boolean }) => {
      p.currentId = id;
      p.filters.push(filter);
      p.opts.push(opts);
      return play(id);
    };
    return p;
  };
  it('P7-190 yieldStage: drops what waits and anything new, lets the line on screen finish but no later line', () => {
    const p = tracked();
    const q = new DialogueQueue(p);
    q.say('a', 1);
    q.say('b', 1);
    q.step();
    expect(p.log).toEqual(['a']);
    q.yieldStage();
    expect(p.stopped).toBe(0); // the sentence on screen is never cut
    expect(q.waiting).toEqual([]);
    const f = p.filters[0] as (l: { id?: string }, i: number, ls: readonly unknown[]) => boolean;
    expect(f({ id: 'a2' }, 1, [])).toBe(false); // its next line is skipped
    q.say('b', 1);
    expect(q.bark('x')).toBe(false);
    q.step();
    expect(p.log).toEqual(['a']); // nothing more is said in the outro step
  });
  it('refuses and drops waiting dialogues outside their objectives, but never cuts the one on screen', async () => {
    let cur: string | null = 'obj1';
    const allowed = lineAllowed(table, () => cur);
    expect(['a', 'both', 'other'].map(allowed)).toEqual([true, true, true]);
    expect(allowed('b')).toBe(false);
    const p = tracked();
    const q = new DialogueQueue(p, allowed);
    q.say('b', 1); // refused: obj2 is not current
    q.say('a', 1);
    q.say('both', 1);
    q.step();
    expect(p.log).toEqual(['a']);
    cur = 'obj2';
    q.prune();
    expect(p.stopped).toBe(0); // 'a' finishes its sentence (its stale instruction lines are skipped by the line filter)
    q.step();
    expect(p.log).toEqual(['a']);
    p.ends.shift()?.();
    await flush();
    q.step();
    expect(p.log).toEqual(['a', 'both']);
    cur = null;
    q.say('a', 1);
    expect(q.waiting).toEqual([]);
  });
  it('an instruction dialogue takes over a stale one at the end of the line on screen (M02_search, P2-129 rule)', () => {
    let cur: string | null = 'obj1';
    const p = tracked();
    const q = new DialogueQueue(p, lineAllowed(table, () => cur), undefined, { leads: (id) => id === 'b' && cur === 'obj2' });
    q.say('a', 1);
    q.step();
    q.say('both', 1);
    q.step();
    expect(p.log).toEqual(['a']); // 'a' is still allowed: nothing jumps ahead
    cur = 'obj2';
    q.prune();
    q.step();
    expect(p.log).toEqual(['a']); // 'both' has no instruction for obj2: it waits for the stale 'a' to finish
    q.say('b', 2);
    q.dropBefore(2);
    q.step();
    expect(p.log).toEqual(['a', 'b']); // leads: it takes over at the end of the line on screen, nothing is cut
    expect(p.opts[1]?.atLineEnd).toBe(true);
    expect(p.stopped).toBe(0);
  });
  it('P2-129: a beat instruction takes over leftover flavour of an earlier beat that is still allowed', () => {
    let cur: string | null = 'o1';
    const spans = { wake: ['o1', 'o2'], ladder: ['o2'], ladder_flavour: ['o2'] };
    const instrOf = instructionDialogues(
      [
        { id: 'wake', lines: [{ id: 'w1' }, { id: 'w4' }] },
        { id: 'ladder', lines: [{ id: 'l1' }, { id: 'l2' }] },
        { id: 'ladder_flavour', lines: [{ id: 'f1' }] },
      ],
      { w4: ['o1'], l1: ['o2'] },
    );
    expect(instrOf).toEqual({ wake: ['o1'], ladder: ['o2'] });
    const p = tracked();
    const q = new DialogueQueue(p, lineAllowed(spans, () => cur), undefined, { leads: leadsNow(instrOf, () => cur) });
    q.say('wake', 1);
    q.step();
    expect(p.log).toEqual(['wake']);
    cur = 'o2'; // the wake dialogue is still allowed, but it is beat 1 flavour now
    q.say('ladder_flavour', 2);
    q.say('ladder', 2);
    q.step();
    expect(p.log).toEqual(['wake', 'ladder']); // the instruction goes first, ahead of same beat flavour
    expect(p.opts[1]?.atLineEnd).toBe(true); // the wake line on screen finishes; its other lines are dropped
    expect(p.stopped).toBe(0);
    expect(q.waiting).toEqual(['ladder_flavour']);
  });
  it('P2-129: a dialogue on screen that still has an instruction for now keeps the stage; same beat flavour is not cut', () => {
    const cur: string | null = 'o2';
    const p = tracked();
    const q = new DialogueQueue(p, undefined, undefined, { leads: leadsNow({ a: ['o2'], b: ['o2'] }, () => cur) });
    q.say('a', 2);
    q.step();
    q.say('b', 2);
    q.step();
    expect(p.log).toEqual(['a']); // 'a' leads too: 'b' waits
    const pr = tracked();
    const r = new DialogueQueue(pr, undefined, undefined, { leads: leadsNow({ b: ['o2'] }, () => cur) });
    r.say('flavour', 2);
    r.step();
    r.say('b', 2);
    r.step();
    expect(pr.log).toEqual(['flavour']); // same beat flavour on screen: the instruction waits for it
  });
  it('drops a dialogue whose objective ended while it loaded (the start race, attempt 3)', () => {
    let cur: string | null = 'obj1';
    const p = tracked();
    const q = new DialogueQueue(p, lineAllowed(table, () => cur));
    q.say('a', 1);
    q.step();
    const ok = p.opts[0]?.stillOk;
    expect(ok?.()).toBe(true);
    cur = 'obj2'; // the runtime completes obj1 in the same step, before the dialogue data has loaded
    expect(ok?.()).toBe(false);
  });
  it('passes the line filter to story dialogues, never to barks', () => {
    const p = tracked();
    const lineOk = instructionAllowed({ L1: ['obj1'] }, () => 'obj2');
    const q = new DialogueQueue(p, undefined, lineOk);
    q.say('story');
    q.step();
    const f = p.filters[0] as (l: { id?: string }, i: number, ls: readonly unknown[]) => boolean;
    expect([f({ id: 'L1' }, 0, []), f({ id: 'L2' }, 0, []), f({}, 0, [])]).toEqual([false, true, true]); // the line filter, as given
    expect(lineOk({ id: 'L1' })).toBe(false);
    expect(lineOk({ id: 'L2' })).toBe(true);
    expect(lineOk({})).toBe(true);
  });
  it('a bark queue never cuts a line another queue put on screen (the cook barking over M02_search)', async () => {
    const p = tracked();
    const barks = new DialogueQueue(p);
    expect(barks.bark('CH1_bark_cook_suspicious')).toBe(true);
    barks.step();
    expect(p.log).toEqual(['CH1_bark_cook_suspicious']);
    // The mission's own queue replaces the bark with a story dialogue on the same player.
    p.currentId = 'M02_search';
    p.active = true;
    expect(barks.bark('CH1_bark_cook_search')).toBe(false);
    barks.step();
    expect(p.log).toEqual(['CH1_bark_cook_suspicious']);
    expect(p.stopped).toBe(0);
  });
  it('lineAllowed refuses listed dialogues when no objective is current', () => {
    expect(lineAllowed(table, () => null)('a')).toBe(false);
    expect(lineAllowed(table, () => null)('free')).toBe(true);
  });
  it('P2-129 beatClear: a long story line does not start just before the goal; instructions and short lines do', () => {
    let eta = Infinity;
    const ok = beatClear({ I: ['o1'] }, () => 'o1', () => eta);
    const long = { id: 'S', text: 'Haru. Hatch. Now. The rain will not wait, and neither will I.' }; // about 5.2 s
    expect(ok(long)).toBe(true);
    eta = 0.2; // the rat is a step from the ladder
    expect(ok(long)).toBe(false);
    expect(ok({ id: 'S2', text: 'Ow.' })).toBe(true); // shorter than the slack
    expect(ok({ id: 'I', text: long.text })).toBe(false); // the current instruction would only flash: done in 0.2 s
    eta = 1.5;
    expect(ok({ id: 'I', text: long.text })).toBe(true); // it plays unless the player is about to finish
    expect(ok(long)).toBe(false);
    eta = 3;
    expect(ok(long)).toBe(true);
    // A question counts with its answer: "And the glow at the edge of my eye?" plus Ginko's 5 s answer is not started 3 s out.
    const q = [
      { id: 'Q', speaker: 'haru', text: 'And the glow at the edge of my eye?' },
      { id: 'A', speaker: 'ginko', text: 'Bright means seen. Dim means safe. Counters throw shadow. Use them.' },
    ];
    expect(ok(q[0] as (typeof q)[0], 0, q)).toBe(false);
    expect(ok(q[0] as (typeof q)[0])).toBe(true); // alone it is short enough
    eta = 7;
    expect(ok(q[0] as (typeof q)[0], 0, q)).toBe(true);
    // The answer to a question that showed always plays (attempt 2: M02_080 was dropped after M02_070).
    eta = 0.2;
    expect(ok(q[1] as (typeof q)[1], 1, q)).toBe(true);
  });

  it('P2-138 beatClear: the first instruction of a beat is never skipped as about to be done; later ones still are', () => {
    const table = { I90: ['squeeze'], I95: ['squeeze'], I200: ['hide', 'last'] };
    let cur = 'squeeze';
    const given = new GivenInstructions(table);
    const ok = beatClear(table, () => cur, () => 0.3, undefined, undefined, { given: (o) => given.has(o) });
    // Ginko's ladder answer held the stage; by its end the rat runs for the drawer, 0.3 s out: "Squeeze through" still shows.
    expect(ok({ id: 'I90', text: 'Good. Now the matchbox. Squeeze through the drawer.' })).toBe(true);
    given.shown('I90');
    given.shown('S1'); // a story line is not an instruction
    expect(ok({ id: 'I95', text: 'Breathe in.' })).toBe(false); // a second one would only flash
    // An instruction counts for every objective it lists: "Back to the drain" during the hide covers the last scrap.
    given.shown('I200');
    cur = 'last';
    expect(given.has('last')).toBe(true);
    expect(given.has('drop')).toBe(false);
    // Without the option the old rule stands (every instruction may be skipped when the player is about to finish).
    expect(beatClear(table, () => 'squeeze', () => 0.3)({ id: 'I90', text: 'x' })).toBe(false);
  });

  it('P2-129 leadInFits: a flavour line before the beat instruction plays only when the instruction still starts in time', () => {
    let since = 0.15;
    let cur: string | null = 'pups';
    const ok = leadInFits({ I160: ['pups'], I120: ['pipe'] }, () => cur, () => since);
    const pups = [
      { id: 'L150', speaker: 'ginko', text: 'Not bad. Slippery.' }, // about 2.1 s
      { id: 'I160', speaker: 'ginko', text: 'Pups ahead, asleep. Sneak past them.' },
      { id: 'L180', speaker: 'haru', text: 'Quieter than a cat. Got it.' },
    ];
    const lead = pups[0] as (typeof pups)[0];
    expect(ok(lead, 0, pups)).toBe(true); // 0.15 + 2.09 + gap = 2.59 s
    since = 0.5; // a leftover line held the stage longer
    expect(ok(lead, 0, pups)).toBe(false);
    expect(ok(pups[2] as (typeof pups)[2], 2, pups)).toBe(true); // after the instruction: not a lead-in
    expect(ok(pups[1] as (typeof pups)[1], 1, pups)).toBe(true); // the instruction itself is judged elsewhere
    cur = null; // the opening beat is not judged: its story comes first
    since = 9;
    expect(ok(lead, 0, pups)).toBe(true);
    expect(LEAD_IN_MAX_SEC).toBeLessThan(3);
    // P3-045: once the beat already got an instruction (given during the beat before), its pace is kept: a late lead-in plays.
    cur = 'pups';
    since = 1.6;
    expect(ok(lead, 0, pups)).toBe(false);
    const withGiven = leadInFits({ I160: ['pups'], I120: ['pipe'] }, () => cur, () => since, undefined, { given: (o) => o === 'pups' });
    expect(withGiven(lead, 0, pups)).toBe(true);
  });
});
