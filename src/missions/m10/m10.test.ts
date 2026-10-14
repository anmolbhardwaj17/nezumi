import { describe, expect, it } from 'vitest';
import { CYCLE, LOOK_CUP, LOOK_RADIO, stepLook, type LookState } from './data';
import { M10_CUP, M10_RADIO, M10_SEAT, M10_STOOL } from '../../world/regions/ramen_kitchen/layout';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Drives the look cycle with a body that swivels toward the asked yaw at `rate` (rad/s), as the seated guard does. */
function run(seconds: number, rate = 1.5): Array<{ t: number; phase: string; yaw: number }> {
  let s: LookState = { phase: 'cup', t: 0 };
  let body = LOOK_CUP;
  const out: Array<{ t: number; phase: string; yaw: number }> = [];
  const dt = 1 / 60;
  for (let i = 0; i * dt < seconds; i++) {
    const r = stepLook(s, body, dt);
    s = r.state;
    const d = wrap(r.yaw - body);
    body = wrap(body + Math.sign(d) * Math.min(Math.abs(d), rate * dt));
    out.push({ t: i * dt, phase: s.phase, yaw: body });
  }
  return out;
}

describe('M10 cook look cycle (P2-034)', () => {
  it('his cup, a swivel to the radio, the radio for CYCLE.away seconds, back to his cup', () => {
    const tr = run(60);
    const phases = tr.map((x) => x.phase).filter((p, i, a) => i === 0 || a[i - 1] !== p);
    expect(phases.slice(0, 5)).toEqual(['cup', 'out', 'away', 'back', 'cup']);
    const away = tr.filter((x) => x.phase === 'away');
    const first = away[0]?.t ?? 0;
    const firstRun = away.filter((x) => x.t < first + CYCLE.away + 0.5);
    expect(firstRun.at(-1)!.t - first).toBeCloseTo(CYCLE.away, 1);
    expect(Math.abs(wrap((away[0]?.yaw ?? 0) - LOOK_RADIO))).toBeLessThan(0.1);
  });

  it('the swivel goes round through the east (past the fridge): his eyes never sweep the empty stool or the cup', () => {
    const stool = Math.atan2(M10_STOOL.x - M10_SEAT.x, M10_STOOL.z - M10_SEAT.z);
    const cup = Math.atan2(M10_CUP.x - M10_SEAT.x, M10_CUP.z - M10_SEAT.z);
    for (const x of run(60).filter((p) => p.phase !== 'cup')) {
      // Peripheral vision is 100 degrees either side: the stool and the cup stay outside it while he is round.
      if (x.phase === 'away') {
        expect(Math.abs(wrap(stool - x.yaw)) * (180 / Math.PI)).toBeGreaterThan(100);
        expect(Math.abs(wrap(cup - x.yaw)) * (180 / Math.PI)).toBeGreaterThan(100);
      }
      // Mid swivel his body faces between north and east-south-east, never the west.
      expect(x.yaw > 0.5 || x.yaw < -2.9 || Math.abs(wrap(x.yaw - LOOK_CUP)) < 0.3).toBe(true);
    }
    // The radio is round to his right, on the rack.
    expect(LOOK_RADIO).toBeCloseTo(Math.atan2(M10_RADIO.x - M10_SEAT.x, M10_RADIO.z - M10_SEAT.z));
    expect(LOOK_RADIO).toBeGreaterThan(0.5);
    expect(LOOK_RADIO).toBeLessThan(1.2);
  });
});
