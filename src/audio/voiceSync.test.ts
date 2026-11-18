import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core/events';
import type { GameEvents } from '../core/events';
import { DialogueSystem, VOICE_HOLD_MS } from '../narrative/dialogueSystem';
import { AudioBus, type SoundLike } from './audioBus';

const mkSnd = (): SoundLike & { stop: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> } =>
  ({ play: vi.fn(() => 5), stop: vi.fn(), volume: vi.fn(), duration: () => 2, loop: vi.fn(), once: vi.fn(), unload: vi.fn(), fade: vi.fn(), playing: () => true }) as never;

describe('P7-357 voice sync', () => {
  it('a clip that arrives after its line was stopped is dropped, never played', async () => {
    const snd = mkSnd();
    let arrive: (s: SoundLike) => void = () => undefined;
    const bus = new AudioBus({ urlFor: () => 'v.mp3', createSound: () => new Promise((r) => (arrive = r)) });
    const v = bus.voice('vo_a');
    bus.stopVoice();
    arrive(snd);
    expect(await v.duration).toBeNull();
    expect(snd.play).not.toHaveBeenCalled();
  });

  it('a playing voice is faded out and then stopped by its play id', async () => {
    vi.useFakeTimers();
    try {
      const snd = mkSnd();
      const bus = new AudioBus({ urlFor: () => 'v.mp3', createSound: async () => snd });
      const v = bus.voice('vo_a');
      await v.duration;
      bus.stopVoice();
      expect(snd.fade).toHaveBeenCalledWith(expect.any(Number), 0, expect.any(Number), 5);
      expect(snd.stop).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(snd.stop).toHaveBeenCalledWith(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new voice stops the old one first', async () => {
    const a = mkSnd();
    const b = mkSnd();
    const bus = new AudioBus({ urlFor: (id) => `${id}.mp3`, createSound: async (url) => (url.startsWith('a') ? a : b) });
    await bus.voice('a').duration;
    bus.voice('b');
    expect(a.fade).toHaveBeenCalled();
  });

  it('a late voice holds the caption and the clock, then goes on without it after a second and drops the clip', async () => {
    let arrive: (s: SoundLike) => void = () => undefined;
    const snd = mkSnd();
    const audio = new AudioBus({ urlFor: () => 'v.mp3', createSound: () => new Promise((r) => (arrive = r)) });
    const bus = new EventBus<GameEvents>();
    const lines: string[] = [];
    bus.on('dialogue:line', (e) => lines.push(e.line ?? ''));
    const shown: string[] = [];
    const sys = new DialogueSystem(bus, audio, { show: (l) => shown.push(l.id ?? ''), hide() {}, fadeOut() {} });
    let wall = 1000;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => wall);
    try {
      void sys.playDef({ id: 'D', lines: [{ id: 'D_1', speaker: 'haru', text: 'hello', voice: 'vo_1', duration: 1 }, { id: 'D_2', speaker: 'haru', text: 'next', duration: 1 }] });
      expect(sys.holding).toBe(true);
      expect(shown).toEqual([]);
      sys.tick(0.5);
      sys.tick(0.5);
      expect(shown).toEqual([]); // the clock stands still while the voice is on its way
      wall += VOICE_HOLD_MS + 10;
      sys.tick(0.05);
      expect(sys.holding).toBe(false);
      expect(shown).toEqual(['D_1']);
      expect(lines).toEqual(['D_1']);
      arrive(snd);
      await Promise.resolve();
      await Promise.resolve();
      expect(snd.play).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('a voice that arrives within the hold shows the caption and plays with it', async () => {
    let arrive: (s: SoundLike) => void = () => undefined;
    const snd = mkSnd();
    const audio = new AudioBus({ urlFor: () => 'v.mp3', createSound: () => new Promise((r) => (arrive = r)) });
    const bus = new EventBus<GameEvents>();
    const voice: number[] = [];
    bus.on('dialogue:voice', (e) => voice.push(e.seconds));
    const shown: string[] = [];
    const sys = new DialogueSystem(bus, audio, { show: (l) => shown.push(l.id ?? ''), hide() {}, fadeOut() {} });
    void sys.playDef({ id: 'D', lines: [{ id: 'D_1', speaker: 'haru', text: 'hello', voice: 'vo_1', duration: 1 }] });
    expect(shown).toEqual([]);
    arrive(snd);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(shown).toEqual(['D_1']);
    expect(snd.play).toHaveBeenCalled();
    expect(voice).toEqual([2]);
    sys.stop();
    expect(snd.fade).toHaveBeenCalled();
  });
});
