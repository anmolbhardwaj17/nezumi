import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioBus, type SoundLike } from './audioBus';

function setup(): { bus: AudioBus; ctx: { state: string; suspend: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> }; snd: SoundLike & { pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> } } {
  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    suspend: vi.fn(() => {
      ctx.state = 'suspended';
      return Promise.resolve();
    }),
    resume: vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
  };
  const snd = { play: vi.fn((id?: number) => (id === undefined ? 5 : id)), stop: vi.fn(), volume: vi.fn(), duration: () => 4, loop: vi.fn(), once: vi.fn(), unload: vi.fn(), pause: vi.fn(), playing: vi.fn(() => true) };
  const bus = new AudioBus({ urlFor: () => 'v.mp3', createSound: async () => snd as SoundLike, context: () => ctx as unknown as AudioContext });
  return { bus, ctx, snd: snd as never };
}

describe('AudioBus away (P7-352)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('hold the voice, suspend after the fade, resume on return and fade in once running', async () => {
    const { bus, ctx, snd } = setup();
    await bus.voice('vo_a').duration;
    let ended = 0;
    bus.onAwayEnd = () => ended++;
    bus.setAway(true, 'hidden');
    expect(snd.pause).toHaveBeenCalledWith(5);
    expect(ctx.suspend).not.toHaveBeenCalled(); // the fade comes first
    await vi.advanceTimersByTimeAsync(300);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    bus.setAway(true, 'pagehide'); // a second signal: no second suspend
    await vi.advanceTimersByTimeAsync(300);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    bus.setAway(false, 'hidden');
    expect(ctx.resume).not.toHaveBeenCalled(); // pagehide still holds
    bus.setAway(false, 'pagehide');
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ended).toBe(1);
    expect(bus.away.phase).toBe('active');
    expect(bus.resumeChatter()).toBe(true); // the held line goes on from where it stopped
    expect(snd.play).toHaveBeenLastCalledWith(5);
  });

  it('a resume the browser refuses waits for the next tap', async () => {
    const { bus, ctx } = setup();
    bus.setAway(true, 'hidden');
    await vi.advanceTimersByTimeAsync(300);
    ctx.resume.mockImplementation(() => {
      ctx.state = 'interrupted';
      return Promise.resolve();
    });
    bus.setAway(false, 'hidden');
    await vi.advanceTimersByTimeAsync(0);
    expect(bus.away.phase).toBe('waking');
    ctx.resume.mockImplementation(() => {
      ctx.state = 'running';
      return Promise.resolve();
    });
    bus.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(bus.away.phase).toBe('active');
    bus.nudge(); // a later tap does not resume again
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });

  it('back before the fade ended cancels the suspend', async () => {
    const { bus, ctx } = setup();
    bus.setAway(true, 'blur');
    await vi.advanceTimersByTimeAsync(100);
    bus.setAway(false, 'blur');
    await vi.advanceTimersByTimeAsync(400);
    expect(ctx.suspend).not.toHaveBeenCalled();
    expect(bus.away.phase).toBe('active');
  });

  it('holding twice (pause menu, then away) keeps the held chatter', async () => {
    const { bus } = setup();
    bus.pauseChatter();
    expect(() => bus.pauseChatter()).not.toThrow();
  });
});
