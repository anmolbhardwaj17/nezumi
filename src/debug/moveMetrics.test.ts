import { describe, expect, it } from 'vitest';
import { landingKindOf, MoveRecorder, summarize, type MoveModeChange, type MoveNoise, type MoveSample, type V3 } from './moveMetrics';

const DT = 1 / 60;

/** A tiny kinematic sim: instant speed from the move input, ballistic jumps, a floor at `floor(x, z)`. */
function sim(opts: { steps: number; speed: (i: number) => number; jumpAt?: number; v0?: number; g?: number; start?: V3; floor?: (z: number) => number; moveInput?: (i: number) => number }): { samples: MoveSample[]; modes: MoveModeChange[]; noises: MoveNoise[] } {
  const g = opts.g ?? 9.81;
  const floor = opts.floor ?? (() => 0);
  let [x, y, z] = opts.start ?? [0, 0, 0];
  let vy = 0;
  let grounded = y <= floor(z) + 1e-9;
  let support = y;
  let peak = y;
  const samples: MoveSample[] = [];
  const modes: MoveModeChange[] = [];
  const noises: MoveNoise[] = [];
  for (let i = 0; i < opts.steps; i++) {
    const t = (i + 1) * DT;
    const sp = opts.speed(i);
    if (grounded && opts.jumpAt === i) {
      vy = opts.v0 ?? 1.9;
      grounded = false;
      modes.push({ t, from: 'ground', to: 'air', reason: 'jump' });
    }
    const px = x;
    const py = y;
    const pz = z;
    z += sp * DT;
    const f = floor(z);
    if (!grounded && f < y) {
      vy -= g * DT;
      y += vy * DT;
    } else if (grounded && f < y - 0.001) {
      grounded = false;
      vy = -g * DT;
      y += vy * DT;
      modes.push({ t, from: 'ground', to: 'air', reason: 'fall' });
    } else if (!grounded) {
      vy -= g * DT;
      y += vy * DT;
    }
    if (!grounded) peak = Math.max(peak, y);
    if (!grounded && y <= f) {
      y = f;
      vy = 0;
      grounded = true;
      modes.push({ t, from: 'air', to: 'ground', reason: 'land' });
      noises.push({ t, kind: 'land', radius: 0.1 + 2 * Math.sqrt(peak - y), surface: 'tile', pos: [x, y, z] });
    }
    if (grounded) {
      support = y;
      peak = y;
    }
    samples.push({
      t,
      feet: [x, y, z],
      vel: [(x - px) / DT, (y - py) / DT, (z - pz) / DT],
      speed: Math.abs((z - pz) / DT),
      mode: grounded ? 'ground' : 'air',
      grounded,
      support,
      pivot: [x, support + 0.05, z + 0.1 * sp],
      cam: [x, support + 0.2, z - 0.7],
      fov: 70,
      arm: 0.7,
      move: opts.moveInput ? opts.moveInput(i) : sp > 0 ? 1 : 0,
      jump: opts.jumpAt === i,
      sneak: false,
      sprint: false,
      stamina: 1,
      screenY: 0.6,
    });
  }
  return { samples, modes, noises };
}

describe('moveMetrics summary', () => {
  it('measures top speed, time to 90% and the stop of an instant start and stop', () => {
    // 2 s at top speed: the camera numbers average the part held after CAMERA_SETTLE (1.6 s).
    const { samples, modes, noises } = sim({ steps: 160, speed: (i) => (i >= 10 && i < 130 ? 1.1 : 0) });
    const s = summarize(samples, noises, modes, 0);
    expect(s.topSpeed).toBeCloseTo(1.1, 3);
    expect(s.timeTo90).toBeCloseTo(DT, 4);
    expect(s.stopTime).toBeCloseTo(DT, 4);
    expect(s.stopDistance).toBeCloseTo(0, 4);
    expect(s.armAtTop).toBeCloseTo(0.7, 4);
    expect(s.fovAtTop).toBeCloseTo(70, 4);
    expect(s.lookaheadAtTop).toBeCloseTo(0.11, 3);
    expect(s.takeoff).toBeNull();
  });

  it('camera numbers at top speed skip the first CAMERA_SETTLE seconds (the pull back easing in) and need that long a hold', () => {
    const { samples, modes, noises } = sim({ steps: 160, speed: (i) => (i >= 10 && i < 130 ? 1.1 : 0) });
    // The arm eases from 0.5 to 0.7 over the first second at speed, then holds 0.7.
    for (const x of samples) x.arm = x.t < 10 * DT + 1 ? 0.5 + 0.2 * Math.max(0, x.t - 10 * DT) : 0.7;
    expect(summarize(samples, noises, modes, 0).armAtTop).toBeCloseTo(0.7, 4);
    const short = sim({ steps: 120, speed: (i) => (i >= 10 && i < 70 ? 1.1 : 0) });
    expect(summarize(short.samples, short.noises, short.modes, 0).armAtTop).toBeNull();
  });

  it('measures a ramped start (90% of top speed) and a skid', () => {
    // Speed ramps 0 -> 2 over 0.3 s, holds, then decays over 0.2 s after release at step 80.
    const sp = (i: number): number => (i < 80 ? Math.min(2, (2 * (i + 1) * DT) / 0.3) : Math.max(0, 2 - (2 * (i - 79) * DT) / 0.2));
    const { samples, modes, noises } = sim({ steps: 120, speed: sp, moveInput: (i) => (i < 80 ? 1 : 0) });
    const s = summarize(samples, noises, modes, 0);
    expect(s.topSpeed).toBeCloseTo(2, 2);
    // 90% of 2 m/s is reached at 0.27 s.
    expect(s.timeTo90).toBeGreaterThan(0.26);
    expect(s.timeTo90).toBeLessThan(0.29);
    expect(s.stopTime).toBeGreaterThan(0.18);
    expect(s.stopTime).toBeLessThan(0.22);
    // Skid: about 2 * 0.2 / 2 = 0.2 m.
    expect(s.stopDistance).toBeGreaterThan(0.17);
    expect(s.stopDistance).toBeLessThan(0.22);
  });

  it('measures a ballistic jump apex, time to apex and the pivot staying on the support', () => {
    const { samples, modes, noises } = sim({ steps: 60, speed: () => 0, jumpAt: 5, v0: 1.9 });
    const s = summarize(samples, noises, modes, 0);
    expect(s.takeoff?.kind).toBe('jump');
    // v^2 / 2g = 0.184 m, v / g = 0.194 s (discrete steps lose a little).
    expect(s.apexAbove).toBeGreaterThan(0.16);
    expect(s.apexAbove).toBeLessThan(0.19);
    expect(s.timeToApex).toBeGreaterThan(0.17);
    expect(s.timeToApex).toBeLessThan(0.21);
    expect(s.pivotRangeInAir).toBeCloseTo(0, 6);
    expect(s.landings).toHaveLength(1);
    expect(s.landingKind).toBe('normal');
    expect(s.fallHeight).toBeCloseTo(s.apexAbove ?? 0, 3);
  });

  it('measures the fall height, fall speed, distance and landing noise of a walk off a 1 m ledge', () => {
    const { samples, modes, noises } = sim({ steps: 90, speed: () => 0.9, start: [0, 1, 0], floor: (z) => (z < 0.2 ? 1 : 0) });
    const s = summarize(samples, noises, modes, 0);
    expect(s.takeoff?.kind).toBe('fall');
    expect(s.fallHeight).toBeGreaterThan(0.99);
    expect(s.fallHeight).toBeLessThan(1.01);
    expect(s.maxFallSpeed).toBeGreaterThan(4.2);
    const land = s.landings[0];
    expect(land?.noise).toBeCloseTo(2.1, 1);
    expect(land?.surface).toBe('tile');
    // 0.45 s of fall at 0.9 m/s.
    expect(land?.distance).toBeGreaterThan(0.38);
    expect(land?.distance).toBeLessThan(0.45);
  });

  it('takes the fall height from the support, not from the dip over a round edge, and flags edge bumps', () => {
    const base = sim({ steps: 90, speed: () => 0.9, start: [0, 1, 0], floor: (z) => (z < 0.2 ? 1 : 0) });
    // Dip the last three grounded steps before the edge by up to 12 mm, as the capsule does, and add a 1 cm hop earlier on.
    const firstAir = base.samples.findIndex((x) => !x.grounded);
    for (let k = 1; k <= 3; k++) {
      const smp = base.samples[firstAir - k] as MoveSample;
      smp.feet = [smp.feet[0], smp.feet[1] - 0.004 * (4 - k), smp.feet[2]];
    }
    const hop = base.samples[3] as MoveSample;
    hop.grounded = false;
    hop.feet = [hop.feet[0], hop.feet[1] - 0.01, hop.feet[2]];
    const s = summarize(base.samples, base.noises, base.modes, 0);
    expect(s.landings).toHaveLength(2);
    expect(s.landings[0]?.bump).toBe(true);
    expect(s.landings[1]?.bump).toBe(false);
    expect(s.fallHeight).toBeGreaterThan(0.995);
    expect(s.fallHeight).toBeLessThan(1.005);
  });

  it('maps landing reasons to kinds', () => {
    expect(landingKindOf('land')).toBe('normal');
    expect(landingKindOf('land_roll')).toBe('roll');
    expect(landingKindOf('knockout')).toBe('knockout');
  });

  it('summarises noise per kind and the screen range', () => {
    const { samples, modes } = sim({ steps: 10, speed: () => 1 });
    const noises: MoveNoise[] = [1, 2, 3].map((r, i) => ({ t: i * DT, kind: 'step', radius: r, surface: 'tile', pos: [0, 0, 0] }));
    const s = summarize(samples, noises, modes, 0);
    expect(s.noise['step']).toEqual({ count: 3, median: 2, max: 3 });
    expect(s.screenY).toEqual({ min: 0.6, max: 0.6 });
  });
});

describe('MoveRecorder', () => {
  it('records only between start and stop and caps the length', () => {
    const rec = new MoveRecorder();
    const { samples } = sim({ steps: 5, speed: () => 1 });
    rec.push(samples[0] as MoveSample);
    expect(rec.count).toBe(0);
    rec.start(0);
    for (const s of samples) rec.push(s);
    rec.noise({ t: 0, kind: 'step', radius: 1, surface: null, pos: [0, 0, 0] });
    rec.mode({ t: 0, from: 'ground', to: 'air', reason: 'jump' });
    expect(rec.recording).toBe(true);
    const r = rec.stop();
    expect(r.samples).toHaveLength(5);
    expect(r.noises).toHaveLength(1);
    expect(r.modes).toHaveLength(1);
    expect(rec.recording).toBe(false);
    expect(rec.count).toBe(0);
    rec.start(0);
    for (let i = 0; i < MoveRecorder.MAX_SAMPLES + 10; i++) rec.push(samples[0] as MoveSample);
    expect(rec.count).toBe(MoveRecorder.MAX_SAMPLES);
  });
});
