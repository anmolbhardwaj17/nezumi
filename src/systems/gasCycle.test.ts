import { describe, expect, it } from 'vitest';
import {
  chamberSight,
  gasCycleAt,
  gasCycleOffset,
  gasCycleSeek,
  gasDensity,
  gasLampLevel,
  gasPhaseAt,
  gasRingHud,
  gasThick,
  GAS_CYCLE,
  GAS_PERIOD,
  GAS_PHASES,
  GAS_PHASE_START,
  newChamberBreath,
  segmentInBox,
  stepChamberBreath,
  type GasChamberSpec,
} from './gasCycle';
import { HAZARDS } from './hazards';

const A: GasChamberSpec = { id: 'chamber_a', min: [-2, 0, -0.5], max: [2, 0.9, 0.5], offset: 0 };

describe('the gas ring behind a wall (P6-022)', () => {
  it('a chamber with a z band reads only inside it: the 3 m rule alone reaches through the Kujo office wall', () => {
    const banded: GasChamberSpec = { ...A, hudZ: [-1, 1] };
    expect(gasRingHud([A], [0, 0, 1.5], 0)).not.toBeNull();
    expect(gasRingHud([banded], [0, 0, 1.5], 0)).toBeNull();
    expect(gasRingHud([banded], [0, 0, 0.9], 0)).not.toBeNull();
    expect(gasRingHud([banded], [2.5, 0, -0.2], 0)).not.toBeNull();
  });
});

describe('gas cycle phase table (P6-014)', () => {
  it('runs safe 4 s, warning 1.5 s, fill 1 s, gas 4 s, clear 1.5 s: 12 s in all', () => {
    expect(GAS_PHASES).toEqual(['safe', 'warning', 'fill', 'gas', 'clear']);
    expect(GAS_CYCLE.dur).toEqual({ safe: 4, warning: 1.5, fill: 1, gas: 4, clear: 1.5 });
    expect(GAS_PERIOD).toBe(12);
    expect(GAS_PHASE_START).toEqual({ safe: 0, warning: 4, fill: 5.5, gas: 6.5, clear: 10.5 });
    const at = (t: number): string => gasPhaseAt(t).phase;
    expect([0, 3.99, 4, 5.49, 5.5, 6.49, 6.5, 10.49, 10.5, 11.99, 12, 24.1].map(at)).toEqual(['safe', 'safe', 'warning', 'warning', 'fill', 'fill', 'gas', 'gas', 'clear', 'clear', 'safe', 'safe']);
    expect(gasPhaseAt(-1).phase).toBe('clear');
    // A float hair under the period is the start of the safe phase (a seek to it).
    expect(gasPhaseAt(12 - 1e-12).phase).toBe('safe');
    expect(gasCycleAt({ id: 'q', offset: 0.1 }, gasCycleSeek({ id: 'q', offset: 0.1 }, 7.3, 'safe')).phase).toBe('safe');
    const s = gasPhaseAt(5);
    expect(s.u).toBeCloseTo(1 / 1.5, 6);
    expect(s.left).toBeCloseTo(0.5, 6);
  });

  it('a seeded offset per chamber: stable, in [0, 12), different chambers out of step; an explicit offset wins', () => {
    const a = gasCycleOffset({ id: 'chamber_a' });
    const b = gasCycleOffset({ id: 'chamber_b' });
    expect(a).toBe(gasCycleOffset({ id: 'chamber_a' }));
    for (const o of [a, b]) {
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThan(GAS_PERIOD);
    }
    expect(Math.abs(a - b)).toBeGreaterThan(0.5);
    expect(gasCycleOffset({ id: 'chamber_a', seed: 'other' })).not.toBe(a);
    expect(gasCycleOffset({ id: 'x', offset: 3 })).toBe(3);
    expect(gasCycleOffset({ id: 'x', offset: 15 })).toBe(3);
    // The offset shifts the clock: at region time 0 a chamber with offset 5 is in its warning.
    expect(gasCycleAt({ id: 'x', offset: 5 }, 0).phase).toBe('warning');
  });

  it('the density: 0 safe and warning, 0 to 1 over the fill, 1 in the gas, 1 to 0 over the clear', () => {
    expect(gasDensity(gasPhaseAt(2))).toBe(0);
    expect(gasDensity(gasPhaseAt(5))).toBe(0);
    expect(gasDensity(gasPhaseAt(5.75))).toBeCloseTo(0.25, 6);
    expect(gasDensity(gasPhaseAt(8))).toBe(1);
    expect(gasDensity(gasPhaseAt(11.25))).toBeCloseTo(0.5, 6);
  });
});

describe('gas cycle damage (P6-014)', () => {
  it('thick (and so damage) only in the gas phase and the edges of the fill and the clear', () => {
    const thick: Array<[number, boolean]> = [];
    for (let t = 0; t < GAS_PERIOD; t += 0.05) thick.push([Math.round(t * 100) / 100, gasThick(gasPhaseAt(t))]);
    for (const [t, k] of thick) {
      const want = t >= 6.0 - 1e-6 && t <= 11.25 + 1e-6;
      expect(k, `t ${t}`).toBe(want);
    }
    // Never in the safe or the warning phase.
    expect(thick.filter(([t, k]) => k && t < 5.5)).toEqual([]);
  });

  it('a pip pipFirst s into the thick gas, then every pipEvery s; out of it the clock resets', () => {
    const b = newChamberBreath();
    const dt = 1 / 60;
    const pips: number[] = [];
    for (let i = 1; i <= 150; i++) if (stepChamberBreath(b, { dt, inside: true })) pips.push(Math.round(i * dt * 100) / 100);
    expect(pips).toEqual([0.2, 1.2, 2.2]);
    expect(stepChamberBreath(b, { dt, inside: false })).toBe(false);
    expect(b.t).toBe(0);
    let first = -1;
    for (let i = 1; i <= 30 && first < 0; i++) if (stepChamberBreath(b, { dt, inside: true })) first = i;
    expect(first * dt).toBeCloseTo(GAS_CYCLE.pipFirst, 2);
  });

  it('the red lamp: off while safe, flashing in the warning, steady in the fill and the gas, fading over the clear', () => {
    expect(gasLampLevel(gasPhaseAt(1))).toBe(0);
    const warn = [4.0, 4.1, 4.17, 4.25].map((t) => gasLampLevel(gasPhaseAt(t)));
    expect(Math.max(...warn)).toBeGreaterThan(0.9);
    expect(Math.min(...warn)).toBeLessThan(0.4);
    expect(gasLampLevel(gasPhaseAt(8))).toBe(1);
    expect(gasLampLevel(gasPhaseAt(11.25))).toBeCloseTo(0.5, 6);
  });
});

describe('gas cycle sight (P6-014, the smoke rule)', () => {
  const from: [number, number, number] = [0, 1.6, -3];
  const to: [number, number, number] = [0, 0.06, 0];
  it('a sight line into the chamber counts x0.25 while the gas is thick, 1 otherwise; a line past it never', () => {
    expect(chamberSight([A], from, to, 8)).toBe(HAZARDS.smoke.sight);
    expect(chamberSight([A], from, to, 2)).toBe(1);
    expect(chamberSight([A], from, to, 5)).toBe(1);
    expect(chamberSight([A], from, to, 5.75)).toBe(1);
    expect(chamberSight([A], from, to, 6.2)).toBe(HAZARDS.smoke.sight);
    expect(chamberSight([A], from, [3, 0.06, 0], 8)).toBe(1);
  });

  it('segmentInBox: through, from inside, beside', () => {
    expect(segmentInBox([-5, 0.3, 0], [5, 0.3, 0], A.min, A.max)).toBe(true);
    expect(segmentInBox([0, 0.3, 0], [0, 0.3, 0], A.min, A.max)).toBe(true);
    expect(segmentInBox([-5, 0.3, 1], [5, 0.3, 1], A.min, A.max)).toBe(false);
    expect(segmentInBox([-5, 2, 0], [5, 2, 0], A.min, A.max)).toBe(false);
  });
});

describe('gas cycle seek and the HUD ring (P6-014)', () => {
  const B: GasChamberSpec = { id: 'chamber_b', min: [-1, 0, 1], max: [1, 0.9, 2] };
  it('a seek lands on the asked phase of that chamber and moves every chamber with the one clock', () => {
    const from = 3.3;
    const t = gasCycleSeek(A, from, 'warning');
    expect(t).toBeGreaterThanOrEqual(from);
    expect(t - from).toBeLessThan(GAS_PERIOD);
    expect(gasCycleAt(A, t).phase).toBe('warning');
    expect(gasCycleAt(A, t).u).toBeCloseTo(0, 6);
    const tb = gasCycleSeek(B, t, 'gas', 0.5);
    const sb = gasCycleAt(B, tb);
    expect(sb.phase).toBe('gas');
    expect(sb.u).toBeCloseTo(0.5, 6);
    // A moved too: it is where its own offset puts it at the new clock, not where it was.
    const sa = gasCycleAt(A, tb);
    const want = (((tb + gasCycleOffset(A)) % GAS_PERIOD) + GAS_PERIOD) % GAS_PERIOD;
    expect(sa.cycleT).toBeCloseTo(want, 6);
    expect(sa.cycleT).not.toBeCloseTo(gasCycleAt(A, t).cycleT, 3);
    // Seeking to where it already is stays put.
    expect(gasCycleSeek(A, t, 'warning')).toBeCloseTo(t, 9);
  });

  it('the ring shows within 3 m of the box only, with the count to the gas or to the clear', () => {
    expect(gasRingHud([A], [-5.5, 0, 0], 1)).toBeNull();
    expect(gasRingHud([A], [-4.9, 0, 0], 1)?.id).toBe('chamber_a');
    expect(gasRingHud([A], [0, 3, 0], 1)).toBeNull();
    const safe = gasRingHud([A], [-2.5, 0, 0], 1);
    expect(safe?.phase).toBe('safe');
    expect(safe?.count).toBeCloseTo(4.5, 6);
    const gas = gasRingHud([A], [-2.5, 0, 0], 8);
    expect(gas?.phase).toBe('gas');
    expect(gas?.count).toBeCloseTo(4, 6);
    // The nearest chamber wins.
    expect(gasRingHud([A, B], [0, 0, 2.2], 1)?.id).toBe('chamber_b');
  });
});
