import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus } from './audioBus';
import { EventRing, FLOOR_DB, MeterWindow, newSamples, panFor, toDbfs, type ListenerPose } from './probe';

describe('audio probe: log ring', () => {
  it('returns and clears, oldest first', () => {
    const r = new EventRing<number>(10);
    r.push(1);
    r.push(2);
    expect(r.drain()).toEqual({ events: [1, 2], dropped: 0 });
    expect(r.drain()).toEqual({ events: [], dropped: 0 });
  });
  it('drops the oldest past the capacity and counts them until the next drain', () => {
    const r = new EventRing<number>(3);
    for (let i = 0; i < 5; i++) r.push(i);
    expect(r.size).toBe(3);
    expect(r.drain()).toEqual({ events: [2, 3, 4], dropped: 2 });
    r.push(9);
    expect(r.drain().dropped).toBe(0);
  });
});

describe('audio probe: meter maths', () => {
  it('dBFS of full scale is 0, of half scale about -6, silence is the floor', () => {
    expect(toDbfs(1)).toBeCloseTo(0);
    expect(toDbfs(0.5)).toBeCloseTo(-6.02, 1);
    expect(toDbfs(0)).toBe(FLOOR_DB);
    expect(toDbfs(1e-9)).toBe(FLOOR_DB);
    expect(toDbfs(Number.NaN)).toBe(FLOOR_DB);
  });
  it('a full scale sine reads -3 dBFS RMS and 0 dBFS peak', () => {
    const rate = 48000;
    const buf = new Float32Array(4800);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.sin((2 * Math.PI * 1000 * i) / rate);
    const m = new MeterWindow(1);
    m.add(buf, buf.length, 0.1);
    const r = m.read(0.1, rate);
    expect(r.rmsDb).toBeCloseTo(-3.01, 1);
    expect(r.peakDb).toBeCloseTo(0, 1);
    expect(r.sec).toBeCloseTo(0.1);
  });
  it('counts only the newest samples and forgets what is older than the window', () => {
    const m = new MeterWindow(1);
    const loud = new Float32Array(100).fill(0.5);
    const quiet = new Float32Array(100).fill(0);
    m.add(loud, 100, 0.5);
    // Only the last 50 samples of the quiet frame are new: the old loud chunk still counts.
    m.add(quiet, 50, 1.0);
    expect(m.read(1.0, 100).samples).toBe(150);
    expect(m.read(1.0, 100).peakDb).toBeCloseTo(toDbfs(0.5));
    // 1.6 s: the loud chunk (ended at 0.5) is out of the 1 s window; silence reads the floor.
    m.add(quiet, 100, 1.6);
    const r = m.read(1.6, 100);
    expect(r.peakDb).toBe(FLOOR_DB);
    expect(r.rmsDb).toBe(FLOOR_DB);
  });
  it('an empty meter reads the floor', () => {
    expect(new MeterWindow().read(5, 48000)).toEqual({ rmsDb: FLOOR_DB, peakDb: FLOOR_DB, sec: 0, samples: 0 });
  });
  it('new samples per poll: the time passed, never more than a frame', () => {
    expect(newSamples(null, 1, 48000, 8192)).toBe(8192);
    expect(newSamples(1, 1.05, 48000, 8192)).toBe(2400);
    expect(newSamples(1, 2, 48000, 8192)).toBe(8192);
    expect(newSamples(1, 1, 48000, 8192)).toBe(0);
  });
});

describe('audio probe: pan', () => {
  const l: ListenerPose = { pos: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0] };
  it('right is +1, left -1, ahead and on the listener 0', () => {
    expect(panFor(l, [2, 0, 0])).toBe(1);
    expect(panFor(l, [-2, 0, 0])).toBe(-1);
    expect(panFor(l, [0, 0, -3])).toBe(0);
    expect(panFor(l, [0, 0, 0])).toBe(0);
    expect(panFor(l, undefined)).toBe(0);
    expect(panFor(l, [1, 0, -1])).toBeCloseTo(Math.SQRT1_2, 3);
  });
});

describe('AudioBus probe', () => {
  it('logs sfx with sim time, position and surface, keeps 5 s of one-shots, and logs loops and music', () => {
    let t = 0;
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => null, now: () => t });
    bus.attach(events);
    events.emit('sfx:play', { id: 'sfx_rat_step_tile', pos: [1, 0, 0], surface: 'tile' });
    t = 2;
    events.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [0, 0, 0], gain: 0.7 });
    const st = bus.probeState();
    expect(st.context).toEqual({ state: 'suspended', created: false, sampleRate: null, time: null, gestureAtBoot: false, afterGesture: null });
    expect(st.oneShots.map((o) => o.id)).toEqual(['sfx_rat_step_tile', 'sfx_rat_pickup']);
    expect(st.oneShots[0]).toMatchObject({ t: 0, pos: [1, 0, 0], surface: 'tile', file: false });
    expect(st.meter.rmsDb).toBe(FLOOR_DB);
    t = 6;
    expect(bus.probeState().oneShots.map((o) => o.id)).toEqual(['sfx_rat_pickup']);
    bus.music('mus_test');
    bus.stopMusic();
    const log = bus.drainLog().events;
    expect(log.map((e) => e.type)).toEqual(['sfx:play', 'sfx:play', 'music:change', 'music:change']);
    expect(log[0]).toMatchObject({ id: 'sfx_rat_step_tile', t: 0, surface: 'tile' });
    expect(bus.drainLog().events).toEqual([]);
  });

  it('reports a playing loop with gain, pan and distance, and its stop', () => {
    const bus = new AudioBus({ urlFor: () => null, context: () => null, now: () => 1 });
    bus.setListener([0, 0, 0], [0, 0, -1], [0, 1, 0]);
    bus.sfx('amb_test_rain', { loop: true, pos: [3, 0, 0] });
    const [loop] = bus.probeState().loops;
    expect(loop).toMatchObject({ id: 'amb_test_rain', channel: 'ambience', pan: 1, distance: 3, occlusion: 0, send: 0.1 });
    expect(loop?.gain).toBeGreaterThan(0);
    bus.stopLoop('amb_test_rain');
    expect(bus.probeState().loops).toEqual([]);
    expect(bus.drainLog().events.map((e) => e.type)).toEqual(['ambience:start', 'ambience:stop']);
  });

  it('master volume 0 still logs the sound, as skipped with gain 0', () => {
    const bus = new AudioBus({ urlFor: () => null, context: () => null, now: () => 0 });
    bus.setVolume('master', 0);
    bus.sfx('sfx_rat_step_tile', { pos: [0, 0, 0] });
    expect(bus.drainLog().events[0]).toMatchObject({ id: 'sfx_rat_step_tile', gain: 0, skipped: true });
    expect(bus.stats.blips).toBe(0);
  });
});

describe('AudioBus gesture deferral (P7-098, kept with the harness autoplay flag)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('makes no AudioContext before a user gesture and one right after it, and the probe says so', () => {
    const listeners = new Map<string, () => void>();
    const ua = { hasBeenActive: false };
    let made = 0;
    class FakeContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 48000;
      destination = {};
      constructor() {
        made++;
      }
      addEventListener(): void {}
      resume(): Promise<void> {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('navigator', { userActivation: ua });
    vi.stubGlobal('window', {
      AudioContext: FakeContext,
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
      requestIdleCallback: (cb: () => void) => cb(),
    });
    const bus = new AudioBus({ urlFor: () => null });
    bus.attach(new EventBus<GameEvents>());
    bus.sfx('sfx_rat_pickup');
    expect(made).toBe(0);
    expect(bus.probeState().context).toMatchObject({ state: 'suspended', created: false, gestureAtBoot: false, afterGesture: null });
    ua.hasBeenActive = true;
    listeners.get('keydown')?.();
    expect(made).toBe(1);
    expect(bus.probeState().context).toMatchObject({ state: 'running', created: true, gestureAtBoot: false, afterGesture: true, sampleRate: 48000 });
  });
});
