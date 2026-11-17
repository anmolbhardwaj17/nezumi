import { describe, expect, it } from 'vitest';
import { NoticeQueue } from './noticeQueue';

describe('notice queue (P7-335)', () => {
  it('hands notices out one at a time, only when nothing is up', () => {
    const q = new NoticeQueue<string>();
    q.push('a', 'toast A');
    q.push('b', 'save');
    expect(q.next(true)).toBeNull();
    expect(q.next(false)).toBe('toast A');
    expect(q.next(false)).toBe('save');
    expect(q.next(false)).toBeNull();
  });
  it('a repeat key replaces the waiting one and moves to the back', () => {
    const q = new NoticeQueue<string>();
    q.push('save', 'save 1');
    q.push('toast', 'caught');
    q.push('save', 'save 2');
    expect(q.length).toBe(2);
    expect(q.next(false)).toBe('caught');
    expect(q.next(false)).toBe('save 2');
  });
  it('keeps at most max, dropping the oldest', () => {
    const q = new NoticeQueue<number>(2);
    q.push('1', 1);
    q.push('2', 2);
    q.push('3', 3);
    expect(q.next(false)).toBe(2);
    expect(q.next(false)).toBe(3);
    q.push('4', 4);
    q.push('5', 5);
    q.remove('4');
    expect(q.length).toBe(1);
    q.clear();
    expect(q.next(false)).toBeNull();
  });
});
