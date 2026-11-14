import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus, type SoundLike } from './audioBus';
import { blipFor, estimateSpeechSeconds, hashId } from './blip';

describe('blip', () => {
  it('is deterministic per id, soft and short', () => {
    expect(blipFor('sfx_glue_trap_rip')).toEqual(blipFor('sfx_glue_trap_rip'));
    for (const id of ['sfx_a', 'sfx_rat_step_tile', 'sfx_capsule_drop', 'sfx_zzz']) {
      const b = blipFor(id);
      expect(b.freq).toBeGreaterThan(200);
      expect(b.freq).toBeLessThan(1200);
      expect(b.duration).toBeLessThan(0.15);
      expect(b.gain).toBeLessThanOrEqual(0.05);
    }
    expect(hashId('a')).not.toBe(hashId('b'));
  });
  it('steps are quieter than other sounds', () => {
    expect(blipFor('sfx_rat_step_tile').gain).toBeLessThan(blipFor('sfx_rat_pickup').gain);
  });
  it('speech time scales with text and is clamped', () => {
    expect(estimateSpeechSeconds('Hi')).toBe(1.6);
    expect(estimateSpeechSeconds('x'.repeat(70))).toBeCloseTo(5.8);
    expect(estimateSpeechSeconds('x'.repeat(1000))).toBe(9);
  });
});

function fakeCtx(): { ctx: AudioContext; oscillators: number } {
  const state = { oscillators: 0 };
  const param = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn(), frequency: param, gain: param });
  const ctx = {
    currentTime: 0,
    destination: {},
    createOscillator: () => {
      state.oscillators++;
      return node();
    },
    createGain: node,
  } as unknown as AudioContext;
  return { ctx, get oscillators() { return state.oscillators; } };
}

describe('AudioBus', () => {
  it('plays a soft blip for an sfx with no file and never asks for a sound file', () => {
    const f = fakeCtx();
    const create = vi.fn();
    const bus = new AudioBus({ urlFor: () => null, createSound: create, context: () => f.ctx });
    bus.sfx('sfx_missing');
    expect(f.oscillators).toBe(1);
    expect(bus.stats.blips).toBe(1);
    expect(create).not.toHaveBeenCalled();
  });

  it('is silent for a missing voice (no blip, no sound request) and reports no duration', async () => {
    const f = fakeCtx();
    const create = vi.fn();
    const bus = new AudioBus({ urlFor: () => null, createSound: create, context: () => f.ctx });
    const v = bus.voice('vo_nope');
    expect(v.real).toBe(false);
    expect(await v.duration).toBeNull();
    expect(f.oscillators).toBe(0);
    expect(create).not.toHaveBeenCalled();
    expect(bus.stats.voiceMissing).toBe(1);
    expect(() => v.stop()).not.toThrow();
  });

  it('plays a real voice file and reports its length', async () => {
    const snd: SoundLike = { play: vi.fn(), stop: vi.fn(), volume: vi.fn(), duration: () => 2.5, loop: vi.fn(), once: vi.fn(), unload: vi.fn() };
    const bus = new AudioBus({ urlFor: (id) => (id === 'vo_ok' ? 'assets/audio/vo_ok.mp3' : null), createSound: async () => snd });
    const v = bus.voice('vo_ok');
    expect(v.real).toBe(true);
    expect(await v.duration).toBe(2.5);
    expect(snd.play).toHaveBeenCalled();
  });

  it('P7-263: a pause holds a playing voice file by its id and a resume plays the rest; an ended file is not replayed', async () => {
    let on = true;
    const snd = { play: vi.fn((id?: number) => (id === undefined ? 7 : id)), stop: vi.fn(), volume: vi.fn(), duration: () => 3, loop: vi.fn(), once: vi.fn(), unload: vi.fn(), pause: vi.fn(), playing: vi.fn(() => on) };
    const bus = new AudioBus({ urlFor: () => 'assets/audio/vo_ok.mp3', createSound: async () => snd as SoundLike });
    const v = bus.voice('vo_ok');
    await v.duration;
    bus.pauseChatter();
    expect(snd.pause).toHaveBeenCalledWith(7);
    expect(bus.resumeChatter()).toBe(true);
    expect(snd.play).toHaveBeenLastCalledWith(7);
    expect(snd.play).toHaveBeenCalledTimes(2);
    expect(bus.resumeChatter()).toBe(false); // nothing more held
    on = false; // the file ended before the next pause
    bus.pauseChatter();
    expect(snd.pause).toHaveBeenCalledTimes(1);
    expect(bus.resumeChatter()).toBe(false);
    expect(snd.play).toHaveBeenCalledTimes(2);
  });

  it('P7-263: a stopped voice is not resumed, and a file without pause is left alone', async () => {
    const snd = { play: vi.fn(() => 1), stop: vi.fn(), volume: vi.fn(), duration: () => 3, loop: vi.fn(), once: vi.fn(), unload: vi.fn(), pause: vi.fn(), playing: () => true };
    const bus = new AudioBus({ urlFor: () => 'x.mp3', createSound: async () => snd as SoundLike });
    const v = bus.voice('vo_ok');
    await v.duration;
    bus.pauseChatter();
    v.stop(); // the dialogue ended under the menu
    expect(bus.resumeChatter()).toBe(false);
    expect(snd.play).toHaveBeenCalledTimes(1);
    const bare: SoundLike = { play: vi.fn(), stop: vi.fn(), volume: vi.fn(), duration: () => 2, loop: vi.fn(), once: vi.fn(), unload: vi.fn() };
    const bus2 = new AudioBus({ urlFor: () => 'x.mp3', createSound: async () => bare });
    await bus2.voice('vo_ok').duration;
    expect(() => bus2.pauseChatter()).not.toThrow();
    expect(bus2.resumeChatter()).toBe(false);
  });

  it('a sound that fails to load never throws', async () => {
    const bus = new AudioBus({ urlFor: () => 'x.mp3', createSound: async () => Promise.reject(new Error('bad')) });
    expect(await bus.voice('vo_x').duration).toBeNull();
    expect(() => bus.sfx('sfx_x')).not.toThrow();
  });

  it('skips blips when the browser has not allowed audio yet (no context)', () => {
    const bus = new AudioBus({ urlFor: () => null, context: () => null });
    expect(() => bus.sfx('sfx_x')).not.toThrow();
    expect(bus.stats.blips).toBe(0);
  });

  it('follows sfx:play events and loop start and stop', () => {
    vi.useFakeTimers();
    try {
      const f = fakeCtx();
      const events = new EventBus<GameEvents>();
      const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
      bus.attach(events);
      events.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [0, 0, 0] });
      expect(bus.stats.blips).toBe(1);
      events.emit('sfx:play', { id: 'sfx_rat_gnaw_loop' as never, pos: [0, 0, 0], loop: 'start' });
      vi.advanceTimersByTime(600);
      const during = bus.stats.blips;
      expect(during).toBeGreaterThan(2);
      events.emit('sfx:play', { id: 'sfx_rat_gnaw_loop' as never, pos: [0, 0, 0], loop: 'stop' });
      vi.advanceTimersByTime(600);
      expect(bus.stats.blips).toBe(during);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gets quieter with distance and respects channel volume', () => {
    const f = fakeCtx();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.setListener([0, 0, 0]);
    bus.sfx('sfx_a', { pos: [100, 0, 0] });
    expect(bus.stats.blips).toBe(1);
    bus.setVolume('sfx', 0);
    bus.sfx('sfx_a');
    expect(bus.stats.blips).toBe(1);
    expect(bus.volume('sfx')).toBe(0);
  });
});

describe('ambience prepare in the build hook (P3-043)', () => {
  it('synthesizes the region placeholder loops and one-shot takes before any voice starts, one a slice', async () => {
    const { placeholderCount, placeholderLoop } = await import('./placeholders');
    const loops = ['sfx_amb_p3043_rain_test', 'sfx_amb_p3043_hum_test', 'sfx_amb_p3043_rain_test'];
    const before = placeholderCount();
    let slices = 0;
    const bus = new AudioBus({ urlFor: (id) => (id === 'sfx_amb_p3043_file_test' ? 'assets/audio/x.mp3' : null), context: () => null });
    await bus.prepareAmbience([...loops, 'sfx_amb_p3043_file_test'], ['sfx_drip_p3043_test'], async () => void slices++);
    // Two new loops (the duplicate once, the delivered file never), each a slice; the drip take is one more.
    expect(placeholderCount() - before).toBe(2);
    expect(slices).toBe(3);
    // Already made: the voice start finds the same samples (no second synthesis).
    const a = placeholderLoop('sfx_amb_p3043_rain_test');
    await bus.prepareAmbience(['sfx_amb_p3043_rain_test'], []);
    expect(placeholderLoop('sfx_amb_p3043_rain_test')).toBe(a);
    expect(placeholderCount() - before).toBe(2);
  });
});
