import { describe, expect, it } from 'vitest';
import { describeCost, medianSteady } from '../testing/cpuBudget';
import {
  LOW_SHARED,
  REVERB_SPACES,
  ReverbBus,
  SPACES,
  WetFade,
  measureRt60,
  reverbIr,
  sendFor,
  tailSeconds,
  wetOf,
  type ReverbHost,
  reverbIrSteps,
} from './reverb';

const SR = 48000;

/**
 * Generating an IR must cost under 30 ms (P2B-013). In calibration units (src/testing/cpuBudget.ts: one unit is about 8
 * to 12 CPU ms on the M2 Pro), 2.5 units is 20 to 30 ms. Measured (2026-10-16, steady medians): the vault (the longest
 * IR, 2 s stereo at 48 kHz) about 0.4 units.
 */
const IR_BUDGET_UNITS = 2.5;

describe('reverbIr (P2B-013)', () => {
  for (const space of [...REVERB_SPACES, LOW_SHARED] as const) {
    it(`${space}: RT60 within 20 percent of the table, silent pre-delay, no DC, unit energy`, () => {
      const ir = reverbIr(space, SR);
      const want = space === LOW_SHARED ? 0.6 : SPACES[space].rt60;
      expect(ir.channels).toHaveLength(2);
      for (const ch of ir.channels) {
        const rt = measureRt60(ch, SR);
        expect(Math.abs(rt / want - 1), `${space} RT60 ${rt.toFixed(3)} s vs ${want}`).toBeLessThan(0.2);
        // The pre-delay is exact silence; the first sound is the first early reflection, after it.
        for (let i = 0; i < ir.preSamples; i++) expect(ch[i]).toBe(0);
        let first = -1;
        for (let i = 0; i < ch.length; i++) {
          if (ch[i] !== 0) {
            first = i;
            break;
          }
        }
        expect(first).toBeGreaterThanOrEqual(ir.preSamples);
        let sum = 0;
        let e2 = 0;
        let peak = 0;
        for (let i = 0; i < ch.length; i++) {
          const v = ch[i] as number;
          sum += v;
          e2 += v * v;
          peak = Math.max(peak, Math.abs(v));
        }
        expect(Math.abs(sum / ch.length), `${space} DC`).toBeLessThan(1e-6);
        expect(e2).toBeCloseTo(1, 4);
        expect(ch[ch.length - 1]).toBeCloseTo(0, 6);
        expect(peak).toBeLessThanOrEqual(1);
      }
      expect(ir.rt60).toBeCloseTo(measureRt60(ir.channels[0] as Float32Array, SR), 6);
    });
  }

  it('early reflections arrive after the pre-delay and stand out of the tail', () => {
    for (const space of REVERB_SPACES) {
      const ir = reverbIr(space, SR);
      const ch = ir.channels[0] as Float32Array;
      expect(ir.earlyAt.length).toBe(SPACES[space].early.length);
      expect(ir.preSamples).toBe(Math.round(SPACES[space].preDelay * SR));
      for (const at of ir.earlyAt) {
        expect(at).toBeGreaterThanOrEqual(ir.preSamples);
        // The reflection is louder than the tail around it (RMS of the 2 ms on either side).
        let s2 = 0;
        let m = 0;
        for (let i = at - 96; i < at + 96; i++) {
          if (i < ir.preSamples || Math.abs(i - at) < 4) continue;
          s2 += (ch[i] as number) ** 2;
          m++;
        }
        const around = Math.sqrt(s2 / Math.max(1, m));
        expect(Math.abs(ch[at] as number), `${space} reflection at ${at}`).toBeGreaterThan(2 * around);
      }
    }
  });

  it('the character of each space: the vault darker than the kitchen, the alley slaps, the arcade flutters', () => {
    // Darkness: share of energy in sample to sample differences (high frequencies) over the first 100 ms of tail.
    const hf = (space: 'kitchen' | 'vault'): number => {
      const ir = reverbIr(space, SR);
      const ch = ir.channels[0] as Float32Array;
      let d2 = 0;
      let e2 = 0;
      for (let i = ir.preSamples + 2000; i < ir.preSamples + 6800; i++) {
        d2 += ((ch[i] as number) - (ch[i - 1] as number)) ** 2;
        e2 += (ch[i] as number) ** 2;
      }
      return d2 / e2;
    };
    expect(hf('vault')).toBeLessThan(hf('kitchen') * 0.5);
    // Alley: energy in 5 ms round the slap (85 ms in) is above the tail just before it.
    const alley = reverbIr('alley', SR);
    const a = alley.channels[0] as Float32Array;
    const win = (c: number): number => {
      let s = 0;
      for (let i = c - 120; i < c + 120; i++) s += (a[i] as number) ** 2;
      return s;
    };
    const slapAt = alley.preSamples + Math.round(0.085 * SR);
    expect(win(slapAt + 120)).toBeGreaterThan(win(slapAt - 240));
    // Arcade: the flutter makes a peak in the autocorrelation of the squared response at its period.
    const arc = reverbIr('arcade', SR);
    const c = arc.channels[0] as Float32Array;
    const period = Math.round(0.0455 * SR);
    const ac = (lag: number): number => {
      let s = 0;
      for (let i = arc.preSamples; i < arc.preSamples + SR / 2; i++) s += (c[i] as number) ** 2 * (c[i + lag] as number) ** 2;
      return s;
    };
    expect(ac(period)).toBeGreaterThan(1.5 * ac(Math.round(period * 0.63)));
  });

  it('generating one takes under 30 ms (CPU units, steady median)', async () => {
    const cost = await medianSteady(() => reverbIr('vault', SR), { runs: 3 });
    const one = cost.costs[0];
    expect(cost.units, one ? describeCost('vault IR', one, IR_BUDGET_UNITS) + ` (median of ${cost.detail})` : cost.detail).toBeLessThanOrEqual(IR_BUDGET_UNITS);
  });

  it('measureRt60 reads a synthetic exponential decay and tailSeconds its -40 dB point', () => {
    const n = SR * 2;
    const x = new Float32Array(n);
    let s = 1;
    const r = Math.exp(-Math.log(1000) / (0.8 * SR));
    for (let i = 0; i < n; i++) {
      x[i] = (i % 2 === 0 ? 1 : -1) * s;
      s *= r;
    }
    expect(measureRt60(x, SR)).toBeCloseTo(0.8, 2);
    expect(tailSeconds(x, SR, 40)).toBeCloseTo((0.8 * 40) / 60, 2);
  });
});

describe('sendFor', () => {
  it('footsteps and impacts 0.25 to 0.4, voices 0.15, ambience 0.1, music none', () => {
    for (const id of ['sfx_rat_step_tile', 'sfx_human_step_clogs', 'sfx_boot_step_rubber', 'sfx_rat_claw_tile', 'sfx_sneaker_step_jog']) {
      expect(sendFor(id)).toBeGreaterThanOrEqual(0.25);
      expect(sendFor(id)).toBeLessThanOrEqual(0.4);
    }
    for (const id of ['sfx_can_knock', 'sfx_pot_lid_clang', 'sfx_rat_land', 'sfx_cage_trap_slam', 'sfx_scrap_drop_drain', 'sfx_glass_break_small']) {
      expect(sendFor(id)).toBeGreaterThanOrEqual(0.25);
      expect(sendFor(id)).toBeLessThanOrEqual(0.4);
    }
    expect(sendFor('vo_M01_010', 'voice')).toBe(0.15);
    expect(sendFor('sfx_cat_growl')).toBe(0.15);
    expect(sendFor('sfx_amb_fridge_hum', 'ambience')).toBe(0.1);
    expect(sendFor('sfx_amb_pot_simmer')).toBe(0.1);
    expect(sendFor('mus_den_theme', 'music')).toBe(0);
    expect(sendFor('sfx_ui_click')).toBe(0);
    expect(sendFor('sfx_stinger_detected')).toBe(0);
  });
});

describe('WetFade', () => {
  it('moves in a straight line and starts a new fade from where it is', () => {
    const f = new WetFade();
    f.start(0, 0.6, 0);
    expect(f.value(0)).toBe(0.6);
    f.start(1, 0.48, 0.6);
    expect(f.value(1.3)).toBeCloseTo(0.54, 6);
    f.start(1.3, 0.35, 0.6);
    expect(f.value(1.3)).toBeCloseTo(0.54, 6);
    expect(f.value(1.6)).toBeCloseTo((0.54 + 0.35) / 2, 6);
    expect(f.value(2)).toBe(0.35);
  });
});

/** A fake Web Audio context with the nodes the wet bus uses; counts live convolvers. */
function fakeCtx(): { ctx: AudioContext; convolvers: () => number; made: () => number } {
  let live = 0;
  let made = 0;
  const param = (): AudioParam => ({ value: 0, setTargetAtTime() {}, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }) as unknown as AudioParam;
  const node = (extra: Record<string, unknown> = {}): AudioNode => ({ connect: (n: unknown) => n, disconnect: () => undefined, ...extra }) as unknown as AudioNode;
  const ctx = {
    sampleRate: 8000,
    currentTime: 0,
    destination: node(),
    createGain: () => node({ gain: param(), context: ctx }),
    createBuffer: (c: number, n: number, sr: number) => ({ numberOfChannels: c, length: n, sampleRate: sr, copyToChannel() {} }),
    createConvolver: () => {
      live++;
      made++;
      return node({
        normalize: true,
        buffer: null,
        disconnect: () => {
          live--;
        },
      });
    },
  } as unknown as AudioContext;
  return { ctx, convolvers: () => live, made: () => made };
}

describe('ReverbBus', () => {
  const setup = (low = false) => {
    const t = { now: 0, low };
    const f = fakeCtx();
    const host: ReverbHost = { context: () => f.ctx, output: (c) => c.destination, now: () => t.now, low: () => t.low };
    const bus = new ReverbBus(host);
    const frames = (n: number, dt = 1 / 60): void => {
      for (let i = 0; i < n; i++) {
        t.now += dt;
        bus.update();
      }
    };
    return { t, f, bus, frames };
  };

  it('cross-fades vault > pipe > kitchen monotonically, one convolver plus one fading out', async () => {
    const { bus, frames, t } = setup();
    bus.setSpace('vault', 0);
    frames(5);
    expect(bus.probe()).toMatchObject({ space: 'vault', wet: wetOf('vault'), ir: 'vault', convolvers: 1 });
    const wets: number[] = [];
    bus.setSpace('pipe', 0.6);
    for (let i = 0; i < 18; i++) {
      frames(1);
      wets.push(bus.probe().wet);
      expect(bus.probe().convolvers).toBeLessThanOrEqual(2);
    }
    // A swap in the middle of the fade: the oldest goes, never three.
    bus.setSpace('kitchen', 0.6);
    for (let i = 0; i < 60; i++) {
      frames(1);
      wets.push(bus.probe().wet);
      expect(bus.probe().convolvers).toBeLessThanOrEqual(2);
    }
    for (let i = 1; i < wets.length; i++) expect(wets[i] as number).toBeLessThanOrEqual((wets[i - 1] as number) + 1e-9);
    // No step over 0.2 per 0.1 s (6 frames).
    for (let i = 6; i < wets.length; i++) expect((wets[i - 6] as number) - (wets[i] as number)).toBeLessThan(0.2);
    expect(bus.probe()).toMatchObject({ space: 'kitchen', wet: wetOf('kitchen'), fading: false, convolvers: 1 });
    expect(bus.probe().maxConvolvers).toBe(2);
    expect(t.now).toBeGreaterThan(1);
    // The deferred node: made two updates after the swap, never in the swap itself.
    bus.setSpace('arcade', 1);
    expect(bus.probe().convolvers).toBe(1);
  });

  it('builds IRs ahead with prepare (no late build) and late without it', () => {
    const { bus, frames } = setup();
    bus.prepare('vault');
    bus.setSpace('vault', 1);
    frames(4);
    expect(bus.probe().lateBuilds).toBe(0);
    bus.setSpace('alley', 1);
    frames(4);
    expect(bus.probe().lateBuilds).toBe(1);
  });

  it('P3-038: prepare with a slice makes the IR a step a frame, the same IR as in one go, and no late build', async () => {
    const { bus, frames } = setup();
    let slices = 0;
    await bus.prepare('vault', async () => {
      slices++;
    });
    expect(slices).toBeGreaterThanOrEqual(3);
    bus.setSpace('vault', 1);
    frames(4);
    expect(bus.probe().lateBuilds).toBe(0);
    const steps = reverbIrSteps('pipe', 22050);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const one = reverbIr('pipe', 22050);
    expect(r.value.rt60).toBe(one.rt60);
    expect(Array.from(r.value.channels[1] as Float32Array)).toEqual(Array.from(one.channels[1] as Float32Array));
  });

  it('Low: one shared IR for every space, no cross-fade', () => {
    const { bus, frames, f } = setup(true);
    bus.setSpace('vault', 1);
    frames(2);
    expect(bus.probe()).toMatchObject({ ir: LOW_SHARED, quality: 'low', wet: wetOf('vault'), convolvers: 1, fading: false });
    bus.setSpace('pipe', 0.6);
    expect(bus.probe().wet).toBe(wetOf('pipe'));
    frames(30);
    bus.setSpace('kitchen', 0.6);
    frames(30);
    expect(bus.probe()).toMatchObject({ ir: LOW_SHARED, space: 'kitchen', convolvers: 1, maxConvolvers: 1 });
    expect(f.made()).toBe(1);
  });

  it('a dry region fades the room out and frees its node', async () => {
    const { bus, frames } = setup();
    bus.setSpace('kitchen', 0);
    frames(2);
    bus.setSpace(null, 1);
    frames(70);
    expect(bus.probe()).toMatchObject({ space: 'none', wet: 0, ir: 'none', convolvers: 0 });
  });
});
