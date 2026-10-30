import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus } from './audioBus';
import { PlayerFoley } from '../actors/player/foley';
import { FOLEY_FILE_CUTOFF, foleyPlayGain, stepBase } from './foley';
import { cpuNow, measureCpuSync } from '../testing/cpuBudget';

/** A context that can play buffers (counts sources, keeps their rate and buffer length). */
function bufferCtx(): { ctx: AudioContext; sources: Array<{ rate: number; len: number }>; oscillators: number } {
  const st = { sources: [] as Array<{ rate: number; len: number }>, oscillators: 0 };
  // Plain functions, not vi.fn (a mock records every call and costs microseconds: the CPU test measures our code).
  const noop = (): void => undefined;
  const param = (): Record<string, unknown> => ({ value: 1, setValueAtTime: noop, exponentialRampToValueAtTime: noop, linearRampToValueAtTime: noop });
  const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, start: noop, stop: noop, frequency: param(), gain: param(), Q: param() });
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    createOscillator: () => {
      st.oscillators++;
      return node();
    },
    createGain: node,
    createBiquadFilter: node,
    createBuffer: (_ch: number, len: number) => ({ length: len, copyToChannel: noop }),
    createBufferSource: () => {
      const s: Record<string, unknown> & { playbackRate: Record<string, unknown>; buffer: { length: number } | null } = { ...node(), playbackRate: param(), buffer: null };
      s.start = (): void => void st.sources.push({ rate: (s.playbackRate as { value: number }).value, len: s.buffer?.length ?? 0 });
      return s;
    },
  } as unknown as AudioContext;
  return { ctx, sources: st.sources, get oscillators() { return st.oscillators; } };
}

describe('claw foley on the bus (P2B-015)', () => {
  it('a foley id with no file plays its surface take at its pitch (never the blip) and logs surface and rate', () => {
    const f = bufferCtx();
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 1 });
    bus.attach(events);
    events.emit('sfx:play', { id: 'sfx_rat_step_metal_a', pos: [0, 0, 0], gain: 0.7, surface: 'metal', rate: 1.04 });
    expect(f.sources).toHaveLength(1);
    expect(f.sources[0]?.rate).toBeCloseTo(1.04);
    expect(f.sources[0]?.len).toBeGreaterThan(1000);
    expect(f.oscillators).toBe(0);
    expect(bus.stats.foley).toBe(1);
    const ev = bus.drainLog().events[0];
    expect(ev).toMatchObject({ type: 'sfx:play', id: 'sfx_rat_step_metal_a', surface: 'metal', rate: 1.04, send: 0.3 });
    // P5-052: other gameplay ids play their class take (the pickup's chime); only an id nothing covers blips.
    events.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [0, 0, 0] });
    expect(f.oscillators).toBe(0);
    expect(f.sources).toHaveLength(2);
    events.emit('sfx:play', { id: 'sfx_not_a_registered_id' as never, pos: [0, 0, 0] });
    expect(f.oscillators).toBe(1);
  });

  it('PlayerFoley: wet floor only near the floor height, spots win over the bare floor, no repeats, jittered gain', () => {
    const events = new EventBus<GameEvents>();
    const got: Array<GameEvents['sfx:play']> = [];
    events.on('sfx:play', (e) => void got.push(e));
    const pf = new PlayerFoley(() => events);
    let wet = true;
    pf.env = { wet: () => wet, groundY: 0, spots: [{ x: 2, z: 0, rx: 0.4, rz: 0.3, surface: 'water' }] };
    expect(pf.surfaceAt(0, 0.001, 0, 'tile')).toBe('tile_wet');
    expect(pf.surfaceAt(0, 0.9, 0, 'tile')).toBe('tile');
    expect(pf.surfaceAt(0, 0, 0, 'metal')).toBe('metal');
    expect(pf.surfaceAt(2.1, 0, 0, 'tile')).toBe('water');
    expect(pf.surfaceAt(2.1, 0, 0, 'cloth')).toBe('cloth');
    wet = false;
    expect(pf.surfaceAt(0, 0, 0, 'concrete')).toBe('concrete');
    for (let i = 0; i < 12; i++) pf.play(stepBase('tile'), [0, 0, 0], 0.7, 'tile');
    expect(got).toHaveLength(12);
    for (let i = 1; i < got.length; i++) expect(got[i]?.id).not.toBe(got[i - 1]?.id);
    for (const e of got) {
      expect(e.id).toMatch(/^sfx_rat_step_tile_[abc]$/);
      expect(Math.abs((e.gain as number) / 0.7 - 1)).toBeLessThanOrEqual(0.1001);
      expect(e.surface).toBe('tile');
    }
    expect(pf.stats.sounds).toBe(12);
  });

  it('P5-008: a damp region (the storm drains) steps wet on brick and concrete at any height in any weather; metal and water keep theirs', () => {
    const pf = new PlayerFoley(() => new EventBus<GameEvents>());
    pf.env = { wet: () => false, groundY: 0, damp: true, spots: [{ x: 2, z: 0, rx: 0.4, rz: 0.3, surface: 'water' }] };
    expect(pf.surfaceAt(0, 0.14, 0, 'concrete')).toBe('concrete_wet');
    expect(pf.surfaceAt(0, 0.7, 0, 'concrete')).toBe('concrete_wet');
    expect(stepBase(pf.surfaceAt(0, 0.14, 0, 'concrete'))).toBe('sfx_rat_step_concrete_wet');
    expect(pf.surfaceAt(0, 1.9, 0, 'metal')).toBe('metal');
    expect(pf.surfaceAt(0, 0.7, 0, 'cardboard')).toBe('cardboard');
    expect(pf.surfaceAt(2.1, 0.14, 0, 'concrete')).toBe('water');
    pf.env = { wet: () => false, groundY: 0, spots: [] };
    expect(pf.surfaceAt(0, 0.14, 0, 'concrete')).toBe('concrete');
  });

  it('costs well under 0.1 ms of CPU per step: pick, jitter, emit and the sound start (a fake context)', () => {
    const f = bufferCtx();
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 0 });
    bus.attach(events);
    const pf = new PlayerFoley(() => events);
    pf.env = { wet: () => true, groundY: 0, spots: [] };
    const surfaces = ['tile', 'metal', 'cloth', 'cardboard', 'water'] as const;
    const step = (i: number): void => {
      const s = pf.surfaceAt(0, 0, 0, surfaces[i % 5] as (typeof surfaces)[number]);
      pf.play(stepBase(s), [0, 0, 0], 0.7, s);
    };
    for (let i = 0; i < 200; i++) step(i); // every take made once (the game makes them in an idle moment ahead)
    bus.drainLog();
    const n = 2000;
    let k = 0;
    const c0 = cpuNow();
    const cost = measureCpuSync(() => step(k++), { repeat: n });
    const perStepMs = cost.cpuMs / n;
    console.log(`foley CPU per step: ${(perStepMs * 1000).toFixed(2)} us (${n} steps, ${cost.cpuMs.toFixed(2)} ms CPU, ${cost.units.toFixed(2)} calibration units, drift ${cost.drift.toFixed(2)}; ${(cpuNow() - c0).toFixed(1)} ms CPU with the calibration loops)`);
    expect(f.sources.length).toBeGreaterThanOrEqual(n);
    // The brief's budget is 0.1 ms a step; the pure path is about 100x under it, so this holds on a loaded machine too.
    expect(perStepMs).toBeLessThan(0.1);
  });
});

describe('soft foley on the bus (P3-048)', () => {
  /** A context that records each gain and low pass a foley sound goes through. */
  function graphCtx(): { ctx: AudioContext; gains: number[]; lowpass: number[]; starts: number } {
    const st = { gains: [] as Array<{ value: number }>, lowpass: [] as Array<{ frequency: { value: number } }>, starts: 0 };
    const noop = (): void => undefined;
    const param = (v = 1): { value: number } => ({ value: v });
    const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, start: noop, stop: noop });
    const ctx = {
      currentTime: 0,
      sampleRate: 48000,
      destination: {},
      createOscillator: () => ({ ...node(), frequency: param(), type: 'sine' }),
      createGain: () => {
        const g = { ...node(), gain: param() };
        st.gains.push(g.gain);
        return g;
      },
      createBiquadFilter: () => {
        const b = { ...node(), type: 'lowpass', frequency: param(350), Q: param() };
        st.lowpass.push(b);
        return b;
      },
      createBuffer: (_ch: number, len: number) => ({ length: len, copyToChannel: noop }),
      createBufferSource: () => ({ ...node(), playbackRate: param(), buffer: null, start: () => void st.starts++ }),
    } as unknown as AudioContext;
    return {
      ctx,
      get gains() {
        return st.gains.map((g) => g.value);
      },
      get lowpass() {
        return st.lowpass.map((b) => b.frequency.value);
      },
      get starts() {
        return st.starts;
      },
    };
  }

  it('a placeholder step plays at the foley mix level (13 dB under the old 0.3)', () => {
    const f = graphCtx();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 0 });
    bus.sfx('sfx_rat_step_tile_a', { gain: 0.7, surface: 'tile' });
    expect(f.starts).toBe(1);
    const g = f.gains.find((v) => Math.abs(v - foleyPlayGain(0.7 * bus.volume('sfx') * bus.volume('master'))) < 1e-9);
    expect(g).toBeDefined();
    expect(20 * Math.log10((0.3 * 0.7) / (g as number))).toBeGreaterThanOrEqual(12);
  });

  it('a delivered foley file plays through the foley chain: decoded once, two low passes at 3 kHz, the file trim, no Howler', async () => {
    const f = graphCtx();
    let decodes = 0;
    let howls = 0;
    const buf = { length: 4800, duration: 0.1 } as unknown as AudioBuffer;
    const bus = new AudioBus({
      urlFor: (id) => (id.startsWith('sfx_rat_step_metal') ? `/assets/sfx/${id}.ogg` : null),
      context: () => f.ctx,
      now: () => 0,
      decode: () => {
        decodes++;
        return Promise.resolve(buf);
      },
      createSound: () => {
        howls++;
        return Promise.resolve(null);
      },
    });
    bus.sfx('sfx_rat_step_metal_a', { gain: 1, surface: 'metal' });
    bus.sfx('sfx_rat_step_metal_a', { gain: 1, surface: 'metal' });
    await new Promise((r) => setTimeout(r, 0));
    expect(decodes).toBe(1);
    expect(howls).toBe(0);
    expect(f.starts).toBe(2);
    expect(f.lowpass.filter((hz) => hz === FOLEY_FILE_CUTOFF)).toHaveLength(4);
    const want = foleyPlayGain(bus.volume('sfx') * bus.volume('master'), true);
    expect(f.gains.filter((v) => Math.abs(v - want) < 1e-9)).toHaveLength(2);
    expect(bus.stats.files).toBe(2);
    expect(bus.drainLog().events[0]).toMatchObject({ id: 'sfx_rat_step_metal_a', surface: 'metal' });
  });

  it('a foley file that does not decode plays the placeholder take instead', async () => {
    const f = graphCtx();
    const bus = new AudioBus({ urlFor: () => '/assets/sfx/broken.ogg', context: () => f.ctx, now: () => 0, decode: () => Promise.resolve(null) });
    bus.sfx('sfx_rat_climb_metal_b', { gain: 0.7, surface: 'pipe' });
    await new Promise((r) => setTimeout(r, 0));
    expect(f.starts).toBe(1);
    expect(bus.stats.foley).toBe(1);
  });
});
