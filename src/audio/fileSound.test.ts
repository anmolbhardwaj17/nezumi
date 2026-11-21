import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus, type SoundLike } from './audioBus';
import { createFileSound } from './fileSound';
import type { MixBus } from './mixBus';

interface FNode {
  name: string;
  to: FNode[];
  connect(n: FNode): FNode;
  [k: string]: unknown;
}

/** A context that records which node each node connects to, and the sources that were started. */
function graphCtx(): { ctx: AudioContext; sources: FNode[] } {
  const sources: FNode[] = [];
  const noop = (): void => undefined;
  const param = (): Record<string, unknown> => ({ value: 1, setValueAtTime: noop, exponentialRampToValueAtTime: noop, linearRampToValueAtTime: noop, setTargetAtTime: noop, cancelScheduledValues: noop });
  const node = (name: string): FNode => {
    const n: FNode = {
      name,
      to: [],
      connect(t: FNode) {
        n.to.push(t);
        return t;
      },
      disconnect: noop,
      start: noop,
      stop: noop,
      frequency: param(),
      gain: param(),
      Q: param(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
      pan: param(),
      fftSize: 256,
      frequencyBinCount: 128,
      getFloatTimeDomainData: noop,
      addEventListener: noop,
    };
    return n;
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination: node('destination'),
    createGain: () => node('gain'),
    createBiquadFilter: () => node('filter'),
    createAnalyser: () => node('analyser'),
    createDynamicsCompressor: () => node('limiter'),
    createOscillator: () => node('osc'),
    createBuffer: (_c: number, len: number) => ({ length: len, duration: len / 48000, copyToChannel: noop, getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => {
      const s = node('source');
      s.playbackRate = param();
      s.buffer = null;
      s.start = () => void sources.push(s);
      return s;
    },
    createConvolver: () => node('convolver'),
    createStereoPanner: () => node('panner'),
    resume: () => Promise.resolve(),
  } as unknown as AudioContext;
  return { ctx, sources };
}

/** Every node a source's signal passes through, depth first. */
function reach(n: FNode, seen = new Set<FNode>()): Set<FNode> {
  for (const t of n.to) {
    if (!seen.has(t)) {
      seen.add(t);
      reach(t, seen);
    }
  }
  return seen;
}

describe('delivered files by bus (P7-380)', () => {
  it('asks for the sfx bus for an sfx file and the voice bus for a voice line', async () => {
    const buses: Array<{ url: string; bus: MixBus }> = [];
    const snd: SoundLike = { play: vi.fn(), stop: vi.fn(), volume: vi.fn(), duration: () => 1, loop: vi.fn(), once: vi.fn(), unload: vi.fn() };
    const events = new EventBus<GameEvents>();
    const audio = new AudioBus({
      urlFor: (id) => `assets/audio/${id}.ogg`,
      createSound: async (url, o) => {
        buses.push({ url, bus: o.bus });
        return snd;
      },
      context: () => graphCtx().ctx,
      now: () => 1,
    });
    audio.attach(events);
    events.emit('sfx:play', { id: 'sfx_glue_trap_rip', pos: [0, 0, 0] });
    events.emit('sfx:play', { id: 'sfx_amb_arena_flood_rush', pos: [0, 0, 0], loop: 'start' });
    await Promise.resolve();
    await audio.voice('vo_ok').duration;
    expect(buses).toEqual([
      { url: 'assets/audio/sfx_glue_trap_rip.ogg', bus: 'sfx' },
      { url: 'assets/audio/sfx_amb_arena_flood_rush.ogg', bus: 'sfx' },
      { url: 'assets/audio/vo_ok.ogg', bus: 'voice' },
    ]);
  });

  it('plays an sfx file into the sfx bus node and not the voice bus node', async () => {
    const g = graphCtx();
    const events = new EventBus<GameEvents>();
    const audio = new AudioBus({
      urlFor: (id) => `assets/audio/${id}.ogg`,
      context: () => g.ctx,
      decode: async (ctx) => ctx.createBuffer(1, 4800, 48000),
      now: () => 1,
    });
    audio.attach(events);
    events.emit('sfx:play', { id: 'sfx_glue_trap_rip', pos: [0, 0, 0] });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(g.sources).toHaveLength(1);
    const out = (b: MixBus): FNode => (audio as unknown as { output(c: AudioContext, b: MixBus): FNode }).output(g.ctx, b);
    const heard = reach(g.sources[0] as FNode);
    expect(heard.has(out('sfx'))).toBe(true);
    expect(heard.has(out('voice'))).toBe(false);
    expect(heard.has(out('ambience'))).toBe(false);
  });
});

describe('a delivered file that fails falls back to the placeholder (P7-192)', () => {
  it('one-shot: its class take plays on the sfx bus, logged file:fail; loop: the placeholder bed takes over the loop', async () => {
    const g = graphCtx();
    const events = new EventBus<GameEvents>();
    const audio = new AudioBus({ urlFor: (id) => `assets/audio/${id}.ogg`, context: () => g.ctx, decode: async () => null, now: () => 1 });
    audio.attach(events);
    events.emit('sfx:play', { id: 'sfx_glue_trap_rip', pos: [0, 0, 0] });
    events.emit('sfx:play', { id: 'sfx_amb_arena_flood_rush', pos: [0, 0, 0], loop: 'start' });
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
    const ev = audio.drainLog().events;
    const fails = ev.filter((e) => e.type === 'file:fail');
    expect(fails.map((e) => (e.type === 'file:fail' ? [e.id, e.bus, e.fallback] : null))).toEqual([
      ['sfx_glue_trap_rip', 'sfx', 'class'],
      ['sfx_amb_arena_flood_rush', 'sfx', 'bed'],
    ]);
    expect(ev.some((e) => e.type === 'file:play')).toBe(false);
    expect(audio.stats.fileFailed).toBe(2);
    expect(audio.stats.synth).toBeGreaterThanOrEqual(1); // the class take (the bed may count too)
    // the loop is still listed (now the bed) and stops as before
    expect(audio.probeState().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush')).toBe(true);
    events.emit('sfx:play', { id: 'sfx_amb_arena_flood_rush', pos: [0, 0, 0], loop: 'stop' });
    expect(audio.probeState().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush')).toBe(false);
    // every heard source sits on the sfx bus
    const out = (b: MixBus): FNode => (audio as unknown as { output(c: AudioContext, b: MixBus): FNode }).output(g.ctx, b);
    for (const s of g.sources) expect(reach(s as FNode).has(out('sfx'))).toBe(true);
  });

  it('a good file logs file:play and plays no placeholder', async () => {
    const g = graphCtx();
    const events = new EventBus<GameEvents>();
    const audio = new AudioBus({ urlFor: (id) => `assets/audio/${id}.ogg`, context: () => g.ctx, decode: async (ctx) => ctx.createBuffer(1, 4800, 48000), now: () => 1 });
    audio.attach(events);
    events.emit('sfx:play', { id: 'sfx_glue_trap_rip', pos: [0, 0, 0] });
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
    const ev = audio.drainLog().events;
    expect(ev.filter((e) => e.type === 'file:play').map((e) => (e.type === 'file:play' ? e.bus : null))).toEqual(['sfx']);
    expect(audio.stats.synth).toBe(0);
    expect(audio.stats.fileFailed).toBe(0);
  });
});

describe('createFileSound', () => {
  it('plays overlapping instances into its route, volume and stop apply to all, and null when the file does not decode', async () => {
    const g = graphCtx();
    const input = g.ctx.createGain() as unknown as FNode;
    const send = g.ctx.createGain() as unknown as FNode;
    const buf = g.ctx.createBuffer(1, 4800, 48000);
    const snd = await createFileSound(g.ctx, 'a.ogg', { loop: false, volume: 0.5 }, { input: input as unknown as AudioNode, send: send as unknown as AudioNode, decode: async () => buf });
    expect(snd).not.toBeNull();
    snd?.play();
    snd?.play();
    expect(g.sources).toHaveLength(2);
    for (const s of g.sources) {
      const nodes = reach(s);
      expect(nodes.has(input)).toBe(true);
      expect(nodes.has(send)).toBe(true);
    }
    expect(() => {
      snd?.volume(0.2);
      snd?.stop();
    }).not.toThrow();
    expect(await createFileSound(g.ctx, 'b.ogg', { loop: false, volume: 1 }, { input: input as unknown as AudioNode, decode: async () => null })).toBeNull();
  });
});
