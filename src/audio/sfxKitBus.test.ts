/** P5-052: the gameplay sound kit on the bus: class takes, a delivered file wins, the probe's `synth`, the cap, loop beds. */
import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus, type SoundLike } from './audioBus';
import { VOICE_CAP } from './sfxSynth';

/** A context that can play buffers (counts sources and oscillators, keeps rate, loop and buffer length). */
function bufferCtx(): { ctx: AudioContext; sources: Array<{ rate: number; len: number; loop: boolean; stopped: boolean }>; oscillators: number; at: (t: number) => void } {
  const st = { sources: [] as Array<{ rate: number; len: number; loop: boolean; stopped: boolean }>, oscillators: 0, t: 0 };
  const noop = (): void => undefined;
  const param = (): Record<string, unknown> => ({ value: 1, setValueAtTime: noop, exponentialRampToValueAtTime: noop, linearRampToValueAtTime: noop, setTargetAtTime: noop });
  const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, start: noop, stop: noop, frequency: param(), gain: param(), Q: param(), pan: param() });
  const ctx = {
    get currentTime() {
      return st.t;
    },
    sampleRate: 48000,
    destination: {},
    createOscillator: () => {
      st.oscillators++;
      return node();
    },
    createGain: node,
    createBiquadFilter: node,
    createStereoPanner: node,
    createBuffer: (_ch: number, len: number, rate: number) => ({ length: len, duration: len / rate, copyToChannel: noop }),
    createBufferSource: () => {
      const rec = { rate: 1, len: 0, loop: false, stopped: false };
      const s: Record<string, unknown> & { playbackRate: { value: number }; buffer: { length: number } | null; loop: boolean } = { ...node(), playbackRate: param() as { value: number }, buffer: null, loop: false };
      s.start = (): void => {
        rec.rate = s.playbackRate.value;
        rec.len = s.buffer?.length ?? 0;
        rec.loop = s.loop;
        st.sources.push(rec);
      };
      s.stop = (): void => void (rec.stopped = true);
      return s;
    },
  } as unknown as AudioContext;
  return {
    ctx,
    sources: st.sources,
    get oscillators() {
      return st.oscillators;
    },
    at: (t: number) => void (st.t = t),
  };
}

describe('gameplay sound kit on the bus (P5-052)', () => {
  it('a gameplay id with no file plays its class take (never the blip), jittered, and the probe logs its class', () => {
    const f = bufferCtx();
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 2 });
    bus.attach(events);
    events.emit('sfx:play', { id: 'sfx_combat_bite', pos: [0, 0, 0] });
    f.at(0.1);
    events.emit('sfx:play', { id: 'sfx_combat_bite', pos: [0, 0, 0] });
    f.at(0.2);
    events.emit('sfx:play', { id: 'sfx_combat_finisher', pos: [0, 0, 0] });
    expect(f.oscillators).toBe(0);
    expect(bus.stats.blips).toBe(0);
    expect(bus.stats.synth).toBe(3);
    expect(f.sources).toHaveLength(3);
    // Two plays of one id: another pitch.
    expect(f.sources[0]?.rate).not.toBe(f.sources[1]?.rate);
    for (const s of f.sources) expect(Math.abs(s.rate - 1)).toBeLessThanOrEqual(0.05);
    const log = bus.drainLog().events.filter((e) => e.type === 'sfx:play');
    expect(log.map((e) => (e as { synth?: string }).synth)).toEqual(['chomp', 'chomp', 'crack']);
  });

  it('a delivered file overrides the synth (no class take, no synth in the log)', async () => {
    const f = bufferCtx();
    const snd: SoundLike = { play: vi.fn(), stop: vi.fn(), volume: vi.fn(), duration: () => 0.3, loop: vi.fn(), once: vi.fn(), unload: vi.fn() };
    const create = vi.fn(async () => snd);
    const bus = new AudioBus({ urlFor: (id) => (id === 'sfx_combat_bite' ? 'assets/audio/sfx/sfx_combat_bite.mp3' : null), createSound: create, context: () => f.ctx });
    bus.sfx('sfx_combat_bite');
    await Promise.resolve();
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    expect(snd.play).toHaveBeenCalled();
    expect(f.sources).toHaveLength(0);
    expect(bus.stats.synth).toBe(0);
    const ev = bus.drainLog().events.find((e) => e.type === 'sfx:play') as { synth?: string };
    expect(ev.synth).toBeUndefined();
  });

  it('the voice cap: a repeat inside 30 ms is dropped, a class over its cap steals its oldest voice', () => {
    const f = bufferCtx();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.sfx('sfx_combat_bite');
    bus.sfx('sfx_combat_bite');
    expect(bus.stats.synthCapped).toBe(1);
    expect(f.sources).toHaveLength(1);
    for (let k = 0; k < 6; k++) {
      f.at(0.04 + k * 0.01);
      bus.sfx(['sfx_takedown_bite', 'sfx_rat_eat', 'sfx_cat_eating', 'sfx_combat_block', 'sfx_paper_gnaw_tear', 'sfx_cook_chop'][k] as never);
    }
    // Seven chomps admitted; the cap (4) stole the three oldest.
    expect(f.sources).toHaveLength(7);
    expect(f.sources.filter((s) => !s.stopped)).toHaveLength(VOICE_CAP.perClass);
  });

  it('an sfx loop with no file loops its placeholder bed (no blip train) and stops', () => {
    const f = bufferCtx();
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.attach(events);
    events.emit('sfx:play', { id: 'sfx_hose_spray_loop', pos: [0, 0, 0], loop: 'start' });
    bus.update();
    expect(f.sources).toHaveLength(1);
    expect(f.sources[0]?.loop).toBe(true);
    expect(bus.stats.blips).toBe(0);
    events.emit('sfx:play', { id: 'sfx_hose_spray_loop', pos: [0, 0, 0], loop: 'stop' });
    expect(f.sources[0]?.stopped).toBe(true);
  });

  it('a loop started before the first gesture (no context) starts its bed once a context exists', () => {
    const f = bufferCtx();
    let ctx: AudioContext | null = null;
    const bus = new AudioBus({ urlFor: () => null, context: () => ctx });
    bus.sfx('sfx_water_trickle_loop', { loop: true });
    bus.update();
    expect(f.sources).toHaveLength(0);
    ctx = f.ctx;
    bus.update();
    expect(f.sources).toHaveLength(1);
    bus.update();
    expect(f.sources).toHaveLength(1);
    bus.stopLoop('sfx_water_trickle_loop');
    expect(f.sources[0]?.stopped).toBe(true);
  });
});
