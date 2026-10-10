import { describe, expect, it } from 'vitest';
import { DialogueQueue, instructionAllowed, lineAllowed, type QueuePlayer } from './queue';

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
    q.say('old', 2);
    q.say('new', 4);
    q.dropBefore(4);
    expect(q.waiting).toEqual(['new']);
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
  it('an urgent dialogue takes over a stale one at the end of the line on screen (attempt 3: M02_search)', () => {
    let cur: string | null = 'obj1';
    const p = tracked();
    const q = new DialogueQueue(p, lineAllowed(table, () => cur), undefined, (id) => id === 'b');
    q.say('a', 1);
    q.step();
    q.say('both', 1);
    q.step();
    expect(p.log).toEqual(['a']); // 'a' is still allowed: nothing jumps ahead
    cur = 'obj2';
    q.prune();
    q.step();
    expect(p.log).toEqual(['a']); // 'both' is not urgent: it waits for the stale 'a' to finish
    q.say('b', 2);
    q.dropBefore(2);
    q.step();
    expect(p.log).toEqual(['a', 'b']); // urgent: it takes over at the end of the line on screen, nothing is cut
    expect(p.opts[1]?.atLineEnd).toBe(true);
    expect(p.stopped).toBe(0);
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
    expect(p.filters[0]).toBe(lineOk);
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
});
