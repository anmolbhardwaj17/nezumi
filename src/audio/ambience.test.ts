import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { AMBIENCE_FADE_SEC, AmbienceMixer, bedGain, boxBedGain, boxDistance, distanceGain, fadeCurve, isBed, type AmbienceSource, type AmbienceVoice } from './ambience';
import { AudioBus } from './audioBus';
import { RAIN_STACK_CAP, RAIN_TRIM } from './rainMix';

interface FakeVoice extends AmbienceVoice {
  id: string;
  gain: number;
  pan: number;
  stoppedWith: number | null;
}

function rig(volume = 0.56, rainDuck?: () => number) {
  const t = { now: 0 };
  const voices: FakeVoice[] = [];
  const vol = { v: volume };
  const log: string[] = [];
  const mixer = new AmbienceMixer({
    backend: (id) => {
      const v: FakeVoice = {
        id,
        gain: 0,
        pan: 0,
        stoppedWith: null,
        set(g, p) {
          this.gain = g;
          this.pan = p;
        },
        stop(f) {
          this.stoppedWith = f;
        },
      };
      voices.push(v);
      return v;
    },
    volume: () => vol.v,
    now: () => t.now,
    log: (e) => log.push(`${e.type} ${e.id}`),
    ...(rainDuck ? { voiceDuck: rainDuck } : {}),
  });
  const step = (sec: number, dt = 1 / 60): void => {
    for (let i = 0; i < Math.round(sec / dt); i++) {
      t.now += dt;
      mixer.update();
    }
  };
  return { mixer, voices, step, vol, log, t };
}

const at = (mixer: AmbienceMixer, pos: Vec3Tuple, forward: Vec3Tuple = [0, 0, -1]): void => mixer.setListener(pos, forward);
const live = (voices: FakeVoice[]): FakeVoice[] => voices.filter((v) => v.stoppedWith === null);
const db = (p: number): number => 10 * Math.log10(p);

describe('distance gain', () => {
  it('is full inside 20 percent of the radius and 0 at the radius', () => {
    for (const r of [1, 3, 3.5, 9]) {
      expect(distanceGain(0, r)).toBe(1);
      expect(distanceGain(0.1 * r, r)).toBe(1);
      expect(distanceGain(0.2 * r, r)).toBe(1);
      expect(distanceGain(r, r)).toBe(0);
      expect(distanceGain(1.5 * r, r)).toBe(0);
      // Inverse distance in between: falling all the way, 1/2 the distance from the full zone is about -8 dB.
      let prev = 1;
      for (let f = 0.21; f < 1; f += 0.01) {
        const g = distanceGain(f * r, r);
        expect(g).toBeLessThan(prev);
        prev = g;
      }
      expect(distanceGain(0.4 * r, r)).toBeCloseTo(0.375, 5);
      expect(distanceGain(0.999 * r, r)).toBeLessThan(0.001);
    }
  });
  it('beds are full over most of the radius and fade at its edge', () => {
    expect(bedGain(10, 30)).toBe(1);
    expect(bedGain(21, 30)).toBe(1);
    expect(bedGain(25, 30)).toBeGreaterThan(0.3);
    expect(bedGain(30, 30)).toBe(0);
    expect(isBed({ id: 'a', pos: [0, 0, 0], radius: 30 })).toBe(true);
    expect(isBed({ id: 'a', pos: [0, 0, 0], radius: 3.5 })).toBe(false);
    expect(isBed({ id: 'a', pos: [0, 0, 0], radius: 3.5, bed: true })).toBe(true);
  });
  it('the fade curve is equal power', () => {
    for (let x = 0; x <= 1; x += 0.05) expect(fadeCurve(x) ** 2 + fadeCurve(1 - x) ** 2).toBeCloseTo(1, 9);
  });
});

describe('AmbienceMixer', () => {
  const kitchen: AmbienceSource[] = [
    { id: 'sfx_amb_fridge_hum', pos: [2.05, 0.9, -1.05], radius: 3.5 },
    { id: 'sfx_amb_pot_simmer', pos: [0.25, 1.1, -1.7], radius: 3 },
  ];

  it('starts only the sources within their radius, and fades them in over 0.8 s', () => {
    const { mixer, voices, step } = rig();
    mixer.setRegion('ramen_kitchen', kitchen);
    at(mixer, [3.5, 0.9, 1.5]); // 2.96 m from the fridge, 3.86 m from the pot (outside its 3 m)
    step(0.1);
    expect(voices.map((v) => v.id)).toEqual(['sfx_amb_fridge_hum']);
    expect(mixer.probeLoops().map((l) => l.id)).toEqual(['sfx_amb_fridge_hum']);
    const early = (voices[0] as FakeVoice).gain;
    step(AMBIENCE_FADE_SEC);
    const full = (voices[0] as FakeVoice).gain;
    expect(early).toBeLessThan(full * 0.4);
    const d = Math.hypot(3.5 - 2.05, 0, 1.5 + 1.05);
    expect(full).toBeCloseTo(distanceGain(d, 3.5) * 0.56, 6);
  });

  it('a source out of range costs nothing; walking into range starts it, out again stops it', () => {
    const { mixer, voices, step, log } = rig();
    mixer.setRegion('r', [{ id: 'sfx_amb_pot_simmer', pos: [0, 0, 0], radius: 3 }]);
    at(mixer, [5, 0, 0]);
    step(1);
    expect(voices).toHaveLength(0);
    expect(mixer.size).toBe(0);
    expect(mixer.probeLoops()).toEqual([]);
    at(mixer, [1, 0, 0]);
    step(1);
    expect(live(voices)).toHaveLength(1);
    at(mixer, [3.2, 0, 0]);
    step(0.05);
    expect(live(voices)).toHaveLength(0);
    expect(mixer.size).toBe(0);
    expect(log).toEqual(['ambience:start sfx_amb_pot_simmer', 'ambience:stop sfx_amb_pot_simmer']);
  });

  it('gains follow distance and the volume; the pan follows the camera yaw', () => {
    const { mixer, voices, step, vol } = rig(0.5);
    mixer.setRegion('r', [{ id: 'sfx_amb_fridge_hum', pos: [2, 0, 0], radius: 5 }]);
    at(mixer, [0, 0, 0], [0, 0, -1]); // facing -z: +x is to the right
    step(1);
    const v = voices[0] as FakeVoice;
    expect(v.pan).toBeCloseTo(1, 3);
    const g1 = v.gain;
    vol.v = 0.25;
    step(0.05);
    expect(v.gain / g1).toBeCloseTo(0.5, 5);
    at(mixer, [0, 0, 0], [0, 0, 1]); // turned around: the source is on the left
    step(0.05);
    expect(v.pan).toBeCloseTo(-1, 3);
    vol.v = 0;
    step(0.05);
    expect(v.gain).toBe(0);
  });

  it('a region swap cross-fades: the summed power stays within 1 dB', () => {
    const { mixer, voices, step } = rig();
    // Two regions, each with one source 1 m from the listener (the same distance gain in both).
    mixer.setRegion('a', [{ id: 'sfx_amb_fridge_hum', pos: [1, 0, 0], radius: 4 }]);
    at(mixer, [0, 0, 0]);
    step(1.5);
    const before = live(voices).reduce((s, v) => s + v.gain ** 2, 0);
    expect(before).toBeGreaterThan(0);
    mixer.setRegion('b', [{ id: 'sfx_amb_ac_hum', pos: [10, 0, 1], radius: 4 }]);
    at(mixer, [10, 0, 0]);
    let n = 0;
    let both = 0;
    for (let i = 0; i < 70; i++) {
      step(1 / 60);
      const vs = voices.filter((v) => v.stoppedWith === null);
      const p = vs.reduce((s, v) => s + v.gain ** 2, 0);
      expect(Math.abs(db(p / before)), `step ${i}`).toBeLessThan(1);
      if (vs.length === 2) both++;
      n++;
    }
    expect(n).toBe(70);
    expect(both).toBeGreaterThan(30); // the two overlapped for most of the 0.8 s
    expect(live(voices).map((v) => v.id)).toEqual(['sfx_amb_ac_hum']);
    const leaving = mixer.probeLoops().filter((l) => l.leaving);
    expect(leaving).toEqual([]);
  });

  it('the swap keeps the old loops where they were (frozen distance) while they fade', () => {
    const { mixer, voices, step } = rig();
    mixer.setRegion('a', [{ id: 'sfx_amb_fridge_hum', pos: [1, 0, 0], radius: 4 }]);
    at(mixer, [0, 0, 0]);
    step(1);
    mixer.setRegion('a2', []);
    at(mixer, [100, 0, 0]);
    step(0.2);
    const old = mixer.probeLoops();
    expect(old).toHaveLength(1);
    expect(old[0]).toMatchObject({ id: 'sfx_amb_fridge_hum', leaving: true, region: 'a', distance: 1 });
    expect((voices[0] as FakeVoice).gain).toBeGreaterThan(0);
    step(1);
    expect(mixer.probeLoops()).toEqual([]);
    expect((voices[0] as FakeVoice).stoppedWith).not.toBeNull();
  });

  it('stop on quit removes every loop, playing or fading', () => {
    const { mixer, voices, step } = rig();
    mixer.setRegion('a', kitchen);
    at(mixer, [1.2, 0.5, -1.3]);
    step(1);
    mixer.setRegion('b', [{ id: 'sfx_amb_rain_glass_roof', pos: [0, 7, 0], radius: 30 }]);
    at(mixer, [0, 0, 0]);
    step(0.3);
    expect(mixer.size).toBe(3);
    mixer.stopAll();
    expect(mixer.size).toBe(0);
    expect(mixer.probeLoops()).toEqual([]);
    expect(mixer.regionId).toBeNull();
    expect(voices).toHaveLength(3);
    expect(voices.every((v) => v.stoppedWith === AMBIENCE_FADE_SEC)).toBe(true);
    step(1);
    expect(voices).toHaveLength(3); // nothing comes back until a region is set again
  });

  it('beds: one loop per id, not positional, a slow pan drift', () => {
    const { mixer, voices, step } = rig();
    mixer.setRegion('shotengai', [
      { id: 'sfx_amb_rain_glass_roof', pos: [10, 7.5, 0], radius: 30 },
      { id: 'sfx_amb_rain_glass_roof', pos: [30, 7.5, 0], radius: 30 },
      { id: 'sfx_roof_drip_puddle', pos: [12, 0.1, 1], radius: 3 },
      { id: 'sfx_roof_drip_puddle', pos: [13, 0.1, -1], radius: 3 },
    ]);
    at(mixer, [12, 0.5, 0]);
    step(1);
    const loops = mixer.probeLoops();
    expect(loops.filter((l) => l.id === 'sfx_amb_rain_glass_roof')).toHaveLength(1);
    expect(loops.filter((l) => l.id === 'sfx_roof_drip_puddle')).toHaveLength(2);
    const bed = loops.find((l) => l.bed);
    expect(bed).toMatchObject({ pos: null, fade: 1 });
    expect(bed?.gain).toBeCloseTo(0.56 * RAIN_TRIM, 5); // P7-355: the rain bed plays at the base trim
    const pans: number[] = [];
    for (let i = 0; i < 24; i++) {
      step(1);
      pans.push((voices[0] as FakeVoice).pan);
    }
    expect(Math.max(...pans) - Math.min(...pans)).toBeGreaterThan(0.3);
    expect(Math.max(...pans.map(Math.abs))).toBeLessThanOrEqual(0.31);
    // Steps one second apart change the pan only a little: a slow drift.
    for (let i = 1; i < pans.length; i++) expect(Math.abs((pans[i] as number) - (pans[i - 1] as number))).toBeLessThan(0.1);
  });

  it('P3-025: a box bed fills its box at full gain and fades to silence its radius outside it', () => {
    const box: [Vec3Tuple, Vec3Tuple] = [[0, 0, 0], [14, 3.3, 12]];
    expect(boxDistance(box, [13.9, 0.1, 0.1])).toBe(0);
    expect(boxDistance(box, [15, 1, 6])).toBeCloseTo(1, 9);
    expect(boxBedGain(0, 2)).toBe(1);
    expect(boxBedGain(1, 2)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(boxBedGain(2, 2)).toBe(0);
    const { mixer, step } = rig();
    mixer.setRegion('pachinko', [{ id: 'sfx_amb_pachinko', pos: [7, 1.5, 6], radius: 2, bed: true, box }]);
    // A hall corner 9 m from the box's middle is inside it: full.
    at(mixer, [13.8, 0.2, 0.2]);
    step(1);
    expect(mixer.probeLoops()[0]?.gain).toBeCloseTo(0.56, 5);
    // A metre past the east wall: the equal-power fade's middle.
    at(mixer, [15, 0.2, 6]);
    step(0.5);
    expect(mixer.probeLoops()[0]?.gain).toBeCloseTo(0.56 * Math.SQRT1_2, 3);
    // Two metres past it: gone.
    at(mixer, [17.2, 0.2, 9]);
    step(0.5);
    expect(mixer.probeLoops().filter((l) => !l.leaving)).toHaveLength(0);
  });

  it('no voice before the audio context exists; it starts once there is one', () => {
    let ready = false;
    let made = 0;
    const t = { now: 0 };
    const mixer = new AmbienceMixer({
      backend: () => {
        if (!ready) return null;
        made++;
        return { set: () => undefined, stop: () => undefined };
      },
      volume: () => 1,
      now: () => t.now,
    });
    mixer.setRegion('r', [{ id: 'sfx_amb_fridge_hum', pos: [0, 0, 0], radius: 3 }]);
    mixer.setListener([0, 0, 0], [0, 0, -1]);
    mixer.update();
    expect(made).toBe(0);
    expect(mixer.probeLoops()).toHaveLength(1);
    ready = true;
    t.now += 0.1;
    mixer.update();
    expect(made).toBe(1);
  });
});

describe('AudioBus ambience', () => {
  it('lists the mixer loops in the probe on the ambience channel and scales them with the Ambience volume', () => {
    const t = { now: 0 };
    const bus = new AudioBus({ urlFor: () => null, context: () => null, wallNow: () => t.now, now: () => t.now });
    bus.setAmbience('ramen_kitchen', [{ id: 'sfx_amb_fridge_hum', pos: [0, 0, 0], radius: 3 }]);
    const tick = (): void => {
      for (let i = 0; i < 60; i++) {
        t.now += 1 / 60;
        bus.update([0.3, 0, 0], [0, 0, -1]);
      }
    };
    tick();
    const loop = bus.probeState().loops.find((l) => l.id === 'sfx_amb_fridge_hum');
    expect(loop).toMatchObject({ channel: 'ambience', occlusion: 0, send: 0.1, distance: 0.3 });
    expect(loop?.gain).toBeCloseTo(0.7 * 0.8, 4);
    bus.setVolume('ambience', 0.35);
    tick();
    expect(bus.probeState().loops.find((l) => l.id === 'sfx_amb_fridge_hum')?.gain).toBeCloseTo(0.35 * 0.8, 4);
    expect(bus.probeState().ambience.region).toBe('ramen_kitchen');
    bus.stopAmbience();
    expect(bus.probeState().loops).toEqual([]);
    expect(bus.drainLog().events.map((e) => e.type)).toEqual(['ambience:start', 'ambience:stop']);
  });
});

describe('AudioBus file loops (P2B-012)', () => {
  it('a file loop started by sfx:play follows distance and volume on update', async () => {
    const vols: number[] = [];
    const snd = { play: () => 1, stop: () => undefined, volume: (v?: number) => (v !== undefined ? vols.push(v) : 0), duration: () => 2, loop: () => true, once: () => undefined, unload: () => undefined };
    const bus = new AudioBus({ urlFor: () => '/a.ogg', createSound: () => Promise.resolve(snd), context: () => null });
    bus.setListener([0, 0, 0]);
    bus.sfx('sfx_hose_spray_loop', { loop: true, pos: [0, 0, 0] });
    await Promise.resolve();
    await Promise.resolve();
    const g0 = vols[vols.length - 1] as number;
    expect(g0).toBeCloseTo(0.9 * 0.8, 5);
    bus.setListener([5, 0, 0]);
    bus.update();
    const g1 = vols[vols.length - 1] as number;
    expect(g1).toBeCloseTo(0.9 * 0.8 * (1 / (1 + 0.5 * 4)), 5);
    bus.setVolume('sfx', 0.45);
    bus.update();
    expect(vols[vols.length - 1]).toBeCloseTo(g1 / 2, 5);
  });
});

describe('conditions, rain and swells (P2B-018)', () => {
  const RAIN: AmbienceSource = { id: 'sfx_amb_rain_on_window', pos: [0, 1, -2], radius: 6, rain: true };
  const HUM: AmbienceSource = { id: 'sfx_amb_fridge_hum', pos: [1, 1, 0], radius: 4, gain: 0.5 };
  const NEON: AmbienceSource = { id: 'sfx_amb_neon_buzz', pos: [-1, 2, 0], radius: 4, when: { time: ['night'] }, low: false };
  const RUMBLE: AmbienceSource = { id: 'sfx_amb_train_rumble', pos: [40, 2, 0], radius: 60, bed: true, env: 'train' };
  const loop = (m: AmbienceMixer, id: string) => m.probeLoops().find((l) => l.id === id && !l.leaving);

  it('rain loops play at the weather rain level: 0 clear, 0.6 rain, 1.0 heavy rain', () => {
    for (const [weather, level] of [['clear', 0], ['rain', 0.6], ['heavy_rain', 1]] as const) {
      const { mixer, step } = rig(1);
      mixer.setRegion('ramen_kitchen', [RAIN, HUM]);
      mixer.setConditions('night', weather, false);
      at(mixer, [0, 1, 0]);
      step(1.5);
      const l = loop(mixer, RAIN.id);
      if (level === 0) expect(l).toBeUndefined();
      else {
        expect(l?.rain).toBeCloseTo(level, 6);
        expect(l?.level).toBeCloseTo(level, 6);
        expect(l?.gain).toBeCloseTo(distanceGain(2, 6) * level * RAIN_TRIM, 4); // P7-355: the rain trim
      }
      // A base gain multiplies too.
      expect(loop(mixer, HUM.id)?.gain).toBeCloseTo(distanceGain(Math.hypot(1, 0, 0), 4) * 0.5, 4);
    }
  });

  it('a weather change eases the rain level (no jump), and clear fades the rain loop out', () => {
    const { mixer, step } = rig(1);
    mixer.setRegion('ramen_kitchen', [RAIN]);
    mixer.setConditions('night', 'rain', false);
    at(mixer, [0, 1, 0]);
    step(1.5);
    mixer.setConditions('night', 'heavy_rain', false);
    let prev = loop(mixer, RAIN.id)?.rain ?? 0;
    expect(prev).toBeCloseTo(0.6, 6);
    for (let i = 0; i < 120; i++) {
      step(1 / 60);
      const r = loop(mixer, RAIN.id)?.rain ?? 0;
      expect(r - prev).toBeLessThanOrEqual(0.25 / 60 + 1e-4);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    step(2);
    expect(loop(mixer, RAIN.id)?.rain).toBeCloseTo(1, 6);
    mixer.setConditions('night', 'clear', false);
    step(2);
    expect(loop(mixer, RAIN.id)?.rain ?? 0).toBeGreaterThan(0.3);
    step(3);
    expect(loop(mixer, RAIN.id)).toBeUndefined();
  });

  it('a source fades out when its time stops matching, and Low leaves out what it marks', () => {
    const { mixer, step } = rig(1);
    mixer.setRegion('shotengai', [NEON, HUM]);
    mixer.setConditions('night', 'clear', false);
    at(mixer, [0, 1, 0]);
    step(1.5);
    expect(loop(mixer, NEON.id)).toBeDefined();
    mixer.setConditions('dawn', 'clear', false);
    step(1 / 60);
    const leaving = mixer.probeLoops().find((l) => l.id === NEON.id);
    expect(leaving?.leaving).toBe(true);
    expect(leaving?.fade).toBeGreaterThan(0.9);
    step(1);
    expect(mixer.probeLoops().some((l) => l.id === NEON.id)).toBe(false);
    mixer.setConditions('night', 'clear', true);
    step(1.5);
    expect(loop(mixer, NEON.id)).toBeUndefined();
    expect(loop(mixer, HUM.id)).toBeDefined();
    expect(mixer.activeSources().map((s) => s.id)).toEqual([HUM.id]);
  });

  it('a swell loop plays only while its envelope is up, at its value', () => {
    const env = { v: 0 };
    const t = { now: 0 };
    const mixer = new AmbienceMixer({ backend: () => ({ set() {}, stop() {} }), volume: () => 1, now: () => t.now, envelope: (n) => (n === 'train' ? env.v : 0) });
    mixer.setRegion('shotengai', [RUMBLE]);
    mixer.setConditions('night', 'rain', false);
    at(mixer, [2, 1, 0]);
    const tick = (sec: number): void => {
      for (let i = 0; i < Math.round(sec * 60); i++) {
        t.now += 1 / 60;
        mixer.update();
      }
    };
    tick(1);
    expect(loop(mixer, RUMBLE.id)).toBeUndefined();
    env.v = 0.5;
    tick(1.5);
    expect(loop(mixer, RUMBLE.id)?.level).toBeCloseTo(0.5, 6);
    env.v = 0;
    tick(1.5);
    expect(mixer.probeLoops().some((l) => l.id === RUMBLE.id)).toBe(false);
  });
});

describe('rain layers under a voice line (P7-355)', () => {
  const RAIN: AmbienceSource = { id: 'sfx_amb_rain_on_window', pos: [0, 1, -2], radius: 6, rain: true };
  const HUM: AmbienceSource = { id: 'sfx_amb_fridge_hum', pos: [1, 1, 0], radius: 4, gain: 0.5 };
  const STORM: AmbienceSource[] = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `sfx_amb_rain_on_metal`, pos: [i, 1, -1], radius: 6, rain: true }));

  it('P7-195: the voice duck lowers every loop, the rain and the hum alike', () => {
    let duck = 1;
    const { mixer, step } = rig(1, () => duck);
    mixer.setRegion('ramen_kitchen', [RAIN, HUM]);
    mixer.setConditions('night', 'heavy_rain', false);
    at(mixer, [0, 1, 0]);
    step(1.5);
    const rain = mixer.probeLoops().find((l) => l.id === RAIN.id)?.gain ?? 0;
    const hum = mixer.probeLoops().find((l) => l.id === HUM.id)?.gain ?? 0;
    duck = 0.35;
    step(0.1);
    expect(mixer.probeLoops().find((l) => l.id === RAIN.id)?.gain).toBeCloseTo(rain * 0.35, 4);
    expect(mixer.probeLoops().find((l) => l.id === HUM.id)?.gain).toBeCloseTo(hum * 0.35, 4);
    expect(mixer.rainMix().duck).toBeCloseTo(0.35, 4);
  });

  it('stacked rain loops are held to the cap (power sum of the trimmed gains)', () => {
    const { mixer, step } = rig(1);
    // Different ids so each plays as its own loop.
    const many = STORM.map((s, i) => ({ ...s, id: `sfx_amb_rain_${i}` }));
    mixer.setRegion('harbor', many);
    mixer.setConditions('night', 'heavy_rain', false);
    at(mixer, [2, 1, 0]);
    step(2);
    const sum = Math.sqrt(mixer.probeLoops().reduce((a, l) => a + l.gain * l.gain, 0));
    expect(sum).toBeLessThanOrEqual(RAIN_STACK_CAP + 1e-6);
    expect(mixer.rainMix().cap).toBeLessThan(1);
  });
});
