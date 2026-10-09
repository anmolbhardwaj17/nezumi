import { describe, expect, it } from 'vitest';
import { AutoFollow, Deadzone, Lookahead, MoveRef, followRateFor, lookaheadFor, speedK, wrapAngle, type FollowMode } from './cameraFollow';
import { CAM_FEEL } from './moveTuning';

const DT = 1 / 60;
const deg = (r: number): number => (r * 180) / Math.PI;
const rad = (d: number): number => (d * Math.PI) / 180;

/** Runs auto follow with the rat moving along heading `h` at `speed`, camera starting at yaw `y0`; returns the yaw per step. */
function swing(o: { speed: number; y0: number; heading?: number; steps: number; mode?: FollowMode; lookAt?: number[]; allowed?: (i: number) => boolean }): number[] {
  const f = new AutoFollow();
  let yaw = o.y0;
  const h = o.heading ?? 0;
  const out: number[] = [];
  for (let i = 0; i < o.steps; i++) {
    if (o.lookAt?.includes(i)) f.look();
    yaw = wrapAngle(yaw + f.step(DT, { yaw, vx: Math.sin(h) * o.speed, vz: Math.cos(h) * o.speed, allowed: o.allowed ? o.allowed(i) : true, mode: o.mode ?? 'strong' }));
    out.push(yaw);
  }
  return out;
}

const timeTo = (ys: number[], ok: (y: number) => boolean): number | null => {
  const i = ys.findIndex(ok);
  return i < 0 ? null : (i + 1) * DT;
};

describe('lookahead, pull back and follow rate (TECH.md Camera rows)', () => {
  it('lookahead is 0.12 m at walk, 0.30 m at sprint, linear between, never negative', () => {
    expect(lookaheadFor(CAM_FEEL.walkSpeed)).toBeCloseTo(0.12, 6);
    expect(lookaheadFor(CAM_FEEL.sprintSpeed)).toBeCloseTo(0.3, 6);
    expect(lookaheadFor((CAM_FEEL.walkSpeed + CAM_FEEL.sprintSpeed) / 2)).toBeCloseTo(0.21, 6);
    expect(lookaheadFor(0)).toBe(0);
    expect(lookaheadFor(5)).toBeCloseTo(0.3, 6);
  });

  it('pull back runs 0 at walk to 1 at sprint top speed', () => {
    expect(speedK(0.5)).toBe(0);
    expect(speedK(CAM_FEEL.walkSpeed)).toBe(0);
    expect(speedK(CAM_FEEL.sprintSpeed)).toBe(1);
  });

  it('follow rate: none at 0.3 m/s or slower, 70 deg/s at walk, 150 at sprint', () => {
    expect(followRateFor(0.3)).toBe(0);
    expect(followRateFor(0.1)).toBe(0);
    expect(followRateFor(CAM_FEEL.walkSpeed)).toBeCloseTo(70, 6);
    expect(followRateFor(CAM_FEEL.sprintSpeed)).toBeCloseTo(150, 6);
  });

  it('the lookahead eases in (tau 0.35 s) and is back under 1 cm within 0.8 s of stopping', () => {
    const la = new Lookahead();
    for (let i = 0; i < 180; i++) la.step(DT, 0, CAM_FEEL.sprintSpeed, true);
    expect(la.z).toBeGreaterThan(0.29);
    for (let i = 0; i < 48; i++) la.step(DT, 0, 0, true);
    expect(Math.hypot(la.x, la.z)).toBeLessThan(0.01);
    for (let i = 0; i < 180; i++) la.step(DT, 0, CAM_FEEL.sprintSpeed, false);
    expect(Math.hypot(la.x, la.z)).toBeLessThan(1e-6);
  });
});

describe('auto follow (Anmol 2026-10-09)', () => {
  it('Strong closes a 90 degree offset 90% within 1.2 s at a sprint, smoothly (no snap, no overshoot)', () => {
    const ys = swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(90), steps: 150 });
    const t = timeTo(ys, (y) => Math.abs(deg(y)) <= 9);
    expect(t).not.toBeNull();
    expect(t as number).toBeLessThanOrEqual(1.2);
    let prevRate = 0;
    let prev = rad(90);
    for (const y of ys) {
      const rate = (y - prev) / DT;
      expect(Math.abs(deg(rate))).toBeLessThanOrEqual(150 + 1e-6);
      // The rate eases: no step changes it by more than a fifth of the cap.
      expect(Math.abs(deg(rate - prevRate))).toBeLessThan(30);
      expect(y).toBeGreaterThan(-rad(0.5));
      prevRate = rate;
      prev = y;
    }
  });

  it('Strong at a walk swings at up to 70 deg/s; Gentle takes about twice as long; Off never moves', () => {
    const walk = swing({ speed: CAM_FEEL.walkSpeed, y0: rad(90), steps: 300 });
    const tw = timeTo(walk, (y) => Math.abs(deg(y)) <= 9) as number;
    expect(tw).toBeGreaterThan(1.2);
    expect(tw).toBeLessThan(1.8);
    const strong = timeTo(swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(90), steps: 300 }), (y) => Math.abs(deg(y)) <= 9) as number;
    const gentle = timeTo(swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(90), steps: 300, mode: 'gentle' }), (y) => Math.abs(deg(y)) <= 9) as number;
    expect(gentle / strong).toBeGreaterThan(1.5);
    expect(gentle / strong).toBeLessThan(2.3);
    const off = swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(90), steps: 300, mode: 'off' });
    expect(off.every((y) => Math.abs(y - rad(90)) < 1e-12)).toBe(true);
  });

  it('keeps still when the rat is idle or slower than 0.3 m/s, and when not allowed (hide, climb, tunnel, dialogue)', () => {
    expect(swing({ speed: 0, y0: rad(90), steps: 200 }).every((y) => Math.abs(y - rad(90)) < 1e-12)).toBe(true);
    expect(swing({ speed: 0.25, y0: rad(90), steps: 200 }).every((y) => Math.abs(y - rad(90)) < 1e-12)).toBe(true);
    expect(swing({ speed: 2.6, y0: rad(90), steps: 200, allowed: () => false }).every((y) => Math.abs(y - rad(90)) < 1e-12)).toBe(true);
  });

  it('look input wins at once and pauses follow until 1.5 s after it stops', () => {
    const ys = swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(90), steps: 200, lookAt: [10] });
    // Step 10 had look input: from there the yaw holds for 1.5 s (90 steps), then the swing resumes.
    const at10 = ys[10] as number;
    for (let i = 10; i < 10 + 89; i++) expect(Math.abs((ys[i] as number) - at10)).toBeLessThan(1e-9);
    expect(Math.abs((ys[150] as number) - at10)).toBeGreaterThan(rad(5));
  });

  it('a rat running at the camera (180 degrees) makes it swing round one way, never hunting left and right', () => {
    const ys = swing({ speed: CAM_FEEL.sprintSpeed, y0: rad(180) - 1e-3, steps: 240 });
    const offs = ys.map((y) => wrapAngle(0 - y));
    // Unwrapped yaw is monotonic and ends behind the rat.
    let total = 0;
    let prev = rad(180) - 1e-3;
    for (const y of ys) {
      const d = wrapAngle(y - prev);
      total += d;
      prev = y;
      expect(Math.sign(d) * Math.sign(total) >= 0 || Math.abs(d) < 1e-9).toBe(true);
    }
    expect(Math.abs(deg(offs[offs.length - 1] as number))).toBeLessThan(1);
    expect(Math.abs(deg(total))).toBeGreaterThan(170);
  });

  it('settled behind a straight running rat the yaw jitters under 0.5 degrees per step', () => {
    const f = new AutoFollow();
    let yaw = rad(30);
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      // Physics noise on the velocity heading: +-1 degree.
      const h = rad(Math.sin(i * 2.3) * 1);
      const d = f.step(DT, { yaw, vx: Math.sin(h) * 2.6, vz: Math.cos(h) * 2.6, allowed: true, mode: 'strong' });
      yaw += d;
      if (i > 120) worst = Math.max(worst, Math.abs(deg(d)));
    }
    expect(worst).toBeLessThan(0.5);
  });
});

describe('vertical deadzone', () => {
  it('a full 0.5 m jump on flat ground does not move the base; landing 0.3 m higher eases there 90% in 0.5 s', () => {
    const dz = new Deadzone();
    dz.step(DT, 0, 0, true);
    let y = 0;
    let vy = 3.36;
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 60 && (i === 0 || y > 0); i++) {
      vy -= 10.8 * DT;
      y = Math.max(0, y + vy * DT);
      const b = dz.step(DT, y, vy, y <= 0);
      lo = Math.min(lo, b);
      hi = Math.max(hi, b);
    }
    expect(hi - lo).toBeLessThanOrEqual(0.03);
    let b = 0;
    for (let i = 0; i < 30; i++) b = dz.step(DT, 0.3, 0, true);
    expect(b).toBeGreaterThanOrEqual(0.27 - 1e-3);
  });

  it('a fall off a support (P2-092): follows the feet down at once, with no lag at 9 m/s, and lands on them', () => {
    const dz = new Deadzone();
    dz.step(DT, 2.5, 0, true);
    let y = 2.5;
    let vy = 0;
    let b = 2.5;
    // A walk off the edge: under the 3 cm drop threshold the base holds (a jump's own dip never moves it).
    vy -= 40 * DT;
    y += vy * DT;
    b = dz.step(DT, y, vy, false);
    expect(2.5 - y).toBeLessThan(0.03);
    expect(b).toBe(2.5);
    expect(dz.dropping).toBe(false);
    let worst = 0;
    for (let i = 0; i < 40 && y > 0; i++) {
      vy = Math.max(-9, vy - 40 * DT);
      y = Math.max(0, y + vy * DT);
      b = dz.step(DT, y, vy, false);
      if (i > 6) worst = Math.max(worst, b - y);
      expect(b).toBeGreaterThanOrEqual(y - 1e-9);
    }
    expect(dz.dropping).toBe(true);
    expect(worst).toBeLessThan(0.03);
    expect(dz.step(DT, 0, 0, true)).toBe(0);
    expect(dz.dropping).toBe(false);
  });

  it('a jump that comes down where it took off is not a drop: the base never moves', () => {
    const dz = new Deadzone();
    dz.step(DT, 0.3, 0, true);
    let y = 0.3;
    let vy = 3.36;
    for (let i = 0; i < 80 && y >= 0.3; i++) {
      vy -= (vy > 0 ? 10.8 : 40) * DT;
      y = Math.max(0.3, y + vy * DT);
      expect(dz.step(DT, y, vy, y <= 0.3 && i > 0)).toBe(0.3);
      expect(dz.dropping).toBe(false);
      if (y <= 0.3 && i > 0) break;
    }
  });

  it('follows a rat more than 0.6 m above the support (a launcher) and is gentle about it', () => {
    const dz = new Deadzone();
    dz.step(DT, 0, 0, true);
    let b = 0;
    for (let i = 0; i < 30; i++) b = dz.step(DT, 1.0, 0, false);
    expect(b).toBeGreaterThan(0.35);
    expect(b).toBeLessThanOrEqual(0.4 + 1e-9);
  });
});

describe('movement reference (no zigzag)', () => {
  it('locks the yaw a direction started at; the camera swinging does not change it until the stick turns or is let go', () => {
    const r = new MoveRef();
    expect(r.yawFor(0, 1, 0.5)).toBe(0.5);
    expect(r.yawFor(0, 1, 0.9)).toBe(0.5);
    expect(r.yawFor(0.1, 1, 1.2)).toBe(0.5);
    // Forward to right is a new direction: it takes the camera yaw of that moment.
    expect(r.yawFor(1, 0, 1.3)).toBe(1.3);
    expect(r.yawFor(1, 0, 1.6)).toBe(1.3);
    expect(r.yawFor(0, 0, 1.7)).toBe(1.7);
    expect(r.locked).toBeNull();
    expect(r.yawFor(0, -1, 1.8)).toBe(1.8);
  });

  it('look input turns a held direction with the camera (mouse steering keeps working)', () => {
    const r = new MoveRef();
    r.yawFor(0, 1, 0);
    r.look(0.2);
    expect(r.yawFor(0, 1, 0.5)).toBeCloseTo(0.2, 9);
  });
});
