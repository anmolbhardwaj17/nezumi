import { describe, expect, it } from 'vitest';
import { DialogueQueue, type QueuePlayer } from './queue';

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
