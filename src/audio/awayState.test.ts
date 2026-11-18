import { describe, expect, it } from 'vitest';
import { AwayState } from './awayState';

describe('AwayState (P7-352)', () => {
  it('goes away on the first signal: hold the voice, fade, suspend', () => {
    const s = new AwayState();
    expect(s.away('hidden')).toEqual(['holdVoice', 'fadeOut', 'suspend']);
    expect(s.phase).toBe('away');
    expect(s.silenced).toBe(true);
  });

  it('more signals while away do nothing, and no second fade or suspend', () => {
    const s = new AwayState();
    s.away('hidden');
    expect(s.away('pagehide')).toEqual([]);
    expect(s.away('blur')).toEqual([]);
    expect(s.reasons.sort()).toEqual(['blur', 'hidden', 'pagehide']);
  });

  it('comes back only when the last signal clears, and resumes once', () => {
    const s = new AwayState();
    s.away('hidden');
    s.away('blur');
    expect(s.back('hidden')).toEqual([]);
    expect(s.phase).toBe('away');
    expect(s.back('blur')).toEqual(['resume']);
    expect(s.phase).toBe('waking');
    expect(s.back('blur')).toEqual([]);
    expect(s.back('hidden')).toEqual([]);
  });

  it('fades in once the context runs, and stays silent until then', () => {
    const s = new AwayState();
    s.away('hidden');
    s.back('hidden');
    expect(s.silenced).toBe(true);
    expect(s.context('suspended')).toEqual([]);
    expect(s.context('interrupted')).toEqual([]);
    expect(s.silenced).toBe(true);
    expect(s.context('running')).toEqual(['fadeIn']);
    expect(s.phase).toBe('active');
    expect(s.silenced).toBe(false);
    expect(s.context('running')).toEqual([]); // no double fade in
  });

  it('an iOS resume that needs a tap: the next gesture asks again, a gesture while active does nothing', () => {
    const s = new AwayState();
    expect(s.gesture()).toEqual([]);
    s.away('pagehide');
    expect(s.gesture()).toEqual([]); // still away: a tap does not wake it
    s.back('pagehide');
    expect(s.needsTap).toBe(true);
    expect(s.gesture()).toEqual(['resume']);
    s.context('running');
    expect(s.needsTap).toBe(false);
    expect(s.gesture()).toEqual([]);
  });

  it('a browser waking the context while away puts it back to sleep', () => {
    const s = new AwayState();
    s.away('hidden');
    expect(s.context('running')).toEqual(['suspend']);
    expect(s.phase).toBe('away');
  });

  it('hidden again while waking goes away again (fade, suspend), and a bfcache restore after pagehide works', () => {
    const s = new AwayState();
    s.away('pagehide');
    s.back('pagehide');
    expect(s.phase).toBe('waking');
    expect(s.away('hidden')).toEqual(['holdVoice', 'fadeOut', 'suspend']);
    expect(s.back('hidden')).toEqual(['resume']);
    expect(s.context('running')).toEqual(['fadeIn']);
  });

  it('a back with no away signal does nothing', () => {
    const s = new AwayState();
    expect(s.back('hidden')).toEqual([]);
    expect(s.phase).toBe('active');
  });
});
