import { describe, expect, it } from 'vitest';
import type { SwingCord } from '../../systems/swing';
import { senseCord } from '../../systems/swing';
import { MOVE } from './moveTuning';
import { feetOffset, feetVelocity, gripRange, pendulumLength, releaseVelocity, stepPendulum, stepSwing, swingArc, type SwingState } from './swing';

const DEG = 180 / Math.PI;
const cord: SwingCord = { id: 'c', pivot: [0, 1.5, 0], length: 0.6, surface: 'cloth' };
const state = (o: Partial<SwingState> = {}): SwingState => ({ cord, yaw: 0, theta: 0, omega: 0, d: 0.5, scale: 1, dropT: 0, ...o });
/** The pump a player gives: the stick along the way the rat swings (forward from still). */
const pumpFor = (s: { omega: number }): number => (Math.abs(s.omega) < 0.05 ? 1 : Math.sign(s.omega));

/** Steps `secs` of swing at `dt` with or without pumping; returns the arc (deg) at the end and the most it reached. */
function run(s: SwingState, secs: number, dt: number, pump: boolean): { arc: number; peak: number; reach60: number | null } {
  let peak = 0;
  let reach60: number | null = null;
  const n = Math.round(secs / dt);
  for (let i = 0; i < n; i++) {
    stepSwing(s, { pump: pump ? pumpFor(s) : 0, climb: 0 }, dt);
    const a = swingArc(s.theta, s.omega, pendulumLength(s.d, s.scale)) * DEG;
    peak = Math.max(peak, a);
    if (reach60 === null && a >= 60) reach60 = (i + 1) * dt;
  }
  return { arc: swingArc(s.theta, s.omega, pendulumLength(s.d, s.scale)) * DEG, peak, reach60 };
}

describe('cord swing pendulum (P2-063)', () => {
  it('pumping gains energy: from hanging still to a 65 degree (+-5) arc within 3.0 s, and holds there', () => {
    const r = run(state(), 3.0, 1 / 60, true);
    expect(r.reach60).not.toBeNull();
    expect(r.reach60 as number).toBeLessThanOrEqual(3.0);
    expect(r.arc).toBeGreaterThanOrEqual(60);
    expect(r.arc).toBeLessThanOrEqual(70);
    // Pumping on never takes it past the arc's cap (plus what one step can add).
    const s = state();
    const on = run(s, 8, 1 / 60, true);
    expect(on.peak).toBeLessThanOrEqual(MOVE.swing.maxArc * DEG + 1);
    expect(on.arc).toBeGreaterThanOrEqual(60);
  });

  it('no gain without pumping: hanging still stays still, and a 65 degree arc decays to 20 (+-3) in 4 s', () => {
    const still = state();
    run(still, 4, 1 / 60, false);
    expect(Math.abs(still.theta)).toBeLessThan(1e-9);
    const s = state({ theta: MOVE.swing.maxArc });
    const r = run(s, 4, 1 / 60, false);
    expect(r.arc).toBeGreaterThan(17);
    expect(r.arc).toBeLessThan(23);
    // The energy never grows without the pump.
    expect(r.peak).toBeLessThanOrEqual(65 + 1e-6);
  });

  it('stable at time scale 4: steps of 4/60 s give the same swing as steps of 1/60 s', () => {
    const a = run(state(), 3, 1 / 60, true);
    const b = run(state(), 3, 4 / 60, true);
    expect(Math.abs(a.arc - b.arc)).toBeLessThan(1.5);
    const da = state({ theta: 1.1 });
    const db = state({ theta: 1.1 });
    run(da, 4, 1 / 60, false);
    run(db, 4, 4 / 60, false);
    expect(Math.abs(da.theta - db.theta)).toBeLessThan(0.01);
    // A very long step neither blows up nor gains energy.
    const big = state({ theta: 1.0 });
    for (let i = 0; i < 100; i++) stepPendulum(big, 0.56, 0, 0.25);
    expect(Number.isFinite(big.theta)).toBe(true);
    expect(swingArc(big.theta, big.omega, 0.56)).toBeLessThan(1.0);
  });

  it('pumping against the swing does nothing (no gain, no brake)', () => {
    const a = state({ theta: 0.6 });
    const b = state({ theta: 0.6 });
    const len = pendulumLength(0.5, 1);
    for (let i = 0; i < 120; i++) {
      stepSwing(a, { pump: 0, climb: 0 }, 1 / 60);
      // Against the way it swings, within each sub step too (a 60 Hz stick only flips once per step).
      const st = { theta: b.theta, omega: b.omega };
      for (let k = 0; k < 4; k++) stepPendulum(st, len, -Math.sign(st.omega || 1), 1 / 240);
      b.theta = st.theta;
      b.omega = st.omega;
    }
    expect(b.theta).toBeCloseTo(a.theta, 6);
    expect(swingArc(b.theta, b.omega, len)).toBeCloseTo(swingArc(a.theta, a.omega, len), 6);
  });

  it('climbs the cord at 0.4 m/s between its grip limits, and sneak held at the bottom lets go after 0.3 s', () => {
    const s = state({ d: 0.4 });
    for (let i = 0; i < 30; i++) stepSwing(s, { pump: 0, climb: 1 }, 1 / 60);
    expect(0.4 - s.d).toBeCloseTo(0.2, 6);
    const [lo, hi] = gripRange(cord);
    for (let i = 0; i < 120; i++) stepSwing(s, { pump: 0, climb: 1 }, 1 / 60);
    expect(s.d).toBeCloseTo(lo, 9);
    let drop = false;
    let t = 0;
    while (!drop && t < 5) {
      drop = stepSwing(s, { pump: 0, climb: -1 }, 1 / 60).drop;
      t += 1 / 60;
    }
    expect(s.d).toBeCloseTo(hi, 9);
    expect(t).toBeGreaterThan((hi - lo) / MOVE.swing.climb + MOVE.swing.dropHold - 0.05);
  });

  it('the feet hang under the paws: the paws are d down the cord at every angle, and the feet velocity matches the motion', () => {
    for (const th of [-1.1, -0.4, 0, 0.5, 1.13]) {
      const f = feetOffset(0.7, th, 0.45, 1);
      // Paws = feet + the grip turned with the body.
      const along = Math.sin(0.7) * f[0] + Math.cos(0.7) * f[2];
      const gy = 0.111 * Math.cos(th) + 0.022 * Math.sin(th);
      const ga = -0.111 * Math.sin(th) + 0.022 * Math.cos(th);
      expect(Math.hypot(along + ga, f[1] + gy)).toBeCloseTo(0.45, 9);
      const h = 1e-6;
      const a = feetOffset(0.7, th - h, 0.45, 1);
      const b = feetOffset(0.7, th + h, 0.45, 1);
      const v = feetVelocity(0.7, th, 2, 0.45, 1);
      for (let k = 0; k < 3; k++) expect(v[k] as number).toBeCloseTo((((b[k] as number) - (a[k] as number)) / (2 * h)) * 2, 5);
    }
  });

  it('a release throws with the swing velocity plus 1.0 m/s up; past the cap angle it throws as from the cap', () => {
    const s = state({ theta: 0.3, omega: 4 });
    const v = releaseVelocity(s);
    const w = feetVelocity(0, 0.3, 4, 0.5, 1);
    expect(v[1]).toBeCloseTo(w[1] + 1.0, 9);
    expect(v[2]).toBeCloseTo(w[2], 9);
    // At the forward peak (no speed left) it still flies forward and up.
    const peak = state({ theta: MOVE.swing.maxArc, omega: 0 });
    const p = releaseVelocity(peak);
    expect(p[2]).toBeGreaterThan(1.0);
    expect(p[1]).toBeGreaterThan(1.0);
  });

  it('senses a cord within 0.08 m of its line, not farther, and never the one just let go of', () => {
    expect(senseCord([cord], [[0.07, 1.2, 0]], 0.08)?.s).toBeCloseTo(0.3, 9);
    expect(senseCord([cord], [[0.09, 1.2, 0]], 0.08)).toBeNull();
    expect(senseCord([cord], [[0.0, 0.85, 0]], 0.08)?.s).toBeCloseTo(0.6, 9);
    expect(senseCord([cord], [[0.0, 0.8, 0]], 0.08)).toBeNull();
    expect(senseCord([cord], [[0.03, 1.2, 0]], 0.08, 'c')).toBeNull();
  });
});
