import { describe, expect, it } from 'vitest';
import { BIKE_LANE, BIKE_LANE_X_VENDING } from '../../world/regions/shotengai/layout';
import { BIKE_RIDE, BikeRide, LanePath, type BikeEvent } from './bikeRide';
import { BEAM_SIGHT, beamReach } from './beam';
import { perceive } from './perception';

const DT = 1 / 60;

describe('LanePath', () => {
  it('measures, interpolates and heads along the lane', () => {
    const l = new LanePath([[0, 0, 0], [10, 0, 0], [10, 0, 5]]);
    expect(l.length).toBeCloseTo(15, 6);
    expect(l.pointAt(5)).toEqual([5, 0, 0]);
    expect(l.pointAt(12)[2]).toBeCloseTo(2, 6);
    expect(l.pointAt(99)).toEqual([10, 0, 5]);
    expect(l.yawAt(2)).toBeCloseTo(Math.PI / 2, 6);
    expect(l.yawAt(13)).toBeCloseTo(0, 6);
    expect(l.crossX(4)).toBeCloseTo(4, 6);
    expect(l.crossX(4, -1)).toBeNull();
  });

  it('the shotengai loop starts and ends off stage and passes the vending row eastbound once', () => {
    const l = new LanePath(BIKE_LANE);
    expect(BIKE_LANE[0]?.[0]).toBeLessThan(-1);
    expect(BIKE_LANE[BIKE_LANE.length - 1]?.[0]).toBeLessThan(-1);
    expect(l.crossX(BIKE_LANE_X_VENDING, 1)).not.toBeNull();
    expect(l.length).toBeGreaterThan(80);
  });
});

/** Runs a ride for `seconds`, asking `ask(t)` each step; returns the events with their times. */
function run(r: BikeRide, from: number, seconds: number, ask: (t: number) => { stop: boolean; mount: boolean } = () => ({ stop: false, mount: false })): Array<BikeEvent & { t: number }> {
  const out: Array<BikeEvent & { t: number }> = [];
  const n = Math.round(seconds / DT);
  for (let i = 1; i <= n; i++) {
    const t = from + i * DT;
    for (const e of r.step(DT, t, ask(t))) out.push({ ...e, t });
  }
  return out;
}

describe('BikeRide', () => {
  it('rings the bell, enters on the period grid and passes the vending row every 60 s', () => {
    const lane = new LanePath(BIKE_LANE);
    const r = new BikeRide(lane, { ...BIKE_RIDE, period: 60, offset: 3 });
    const crossS = lane.crossX(BIKE_LANE_X_VENDING, 1) as number;
    const passes: number[] = [];
    let prevS = 0;
    let t = 0;
    const events: Array<BikeEvent & { t: number }> = [];
    for (let i = 0; i < Math.round(212 / DT); i++) {
      t += DT;
      for (const e of r.step(DT, t, { stop: false, mount: false })) events.push({ ...e, t });
      if (r.phase === 'riding' && prevS < crossS && r.s >= crossS) passes.push(t);
      prevS = r.phase === 'riding' ? r.s : 0;
    }
    const bells = events.filter((e) => e.type === 'bell').map((e) => e.t);
    const enters = events.filter((e) => e.type === 'enter').map((e) => e.t);
    expect(enters.length, JSON.stringify(events)).toBe(4);
    enters.forEach((e, k) => expect(e).toBeCloseTo(3 + 60 * k, 1));
    bells.forEach((b, k) => expect((enters[k] as number) - b).toBeCloseTo(BIKE_RIDE.bellLead, 1));
    expect(passes.length).toBe(4);
    for (let k = 1; k < passes.length; k++) expect(Math.abs((passes[k] as number) - (passes[k - 1] as number) - 60)).toBeLessThan(0.05);
    // A lap takes the lane at cruise speed and ends off stage.
    expect(events.filter((e) => e.type === 'exit').length).toBe(4);
  });

  it('brakes when asked, steps off, waits on foot, gets back on, finishes the lap and keeps to the grid', () => {
    const lane = new LanePath(BIKE_LANE);
    const r = new BikeRide(lane, { ...BIKE_RIDE, period: 60, offset: 0 });
    run(r, 0, 5);
    expect(r.phase).toBe('riding');
    const s0 = r.s;
    const ev = run(r, 5, 4, () => ({ stop: true, mount: false }));
    expect(ev.map((e) => e.type)).toEqual(['brake', 'stopped', 'dismounted']);
    const stopped = ev.find((e) => e.type === 'stopped') as BikeEvent & { t: number };
    // From cruise: about speed / brake seconds and speed^2 / (2 brake) metres.
    expect(stopped.t - 5).toBeCloseTo(BIKE_RIDE.speed / BIKE_RIDE.brake, 1);
    expect(r.s - s0).toBeCloseTo((BIKE_RIDE.speed * BIKE_RIDE.speed) / (2 * BIKE_RIDE.brake), 0);
    expect(r.phase).toBe('onfoot');
    run(r, 9, 45, () => ({ stop: true, mount: false }));
    expect(r.phase).toBe('onfoot');
    const back = run(r, 54, 40, () => ({ stop: false, mount: true }));
    expect(back.map((e) => e.type).slice(0, 3)).toEqual(['mount', 'mounted', 'exit']);
    // The interrupted lap ended late: the next one starts on the grid (120 s), not 60 s after the exit.
    expect(r.nextStart).toBe(120);
    expect(r.lap).toBe(2);
  });
});

describe('beam sight', () => {
  const beam = { pos: [0, 1, 0] as [number, number, number], dir: [0, -Math.sin(0.4), Math.cos(0.4)] as [number, number, number], angle: 0.36, range: 7 };

  it('beamReach is 1 in the core, eases to the edge and is 0 outside, behind or past the range', () => {
    const along = (d: number): [number, number, number] => [0, 1 - Math.sin(0.4) * d, Math.cos(0.4) * d];
    expect(beamReach(beam, along(2))).toBe(1);
    expect(beamReach(beam, along(8))).toBe(0);
    expect(beamReach(beam, [0, 1, -2])).toBe(0);
    expect(beamReach(beam, [2, 0, 1])).toBe(0);
    const edge = [Math.sin(0.33) * 2, 1 - Math.sin(0.4) * 2, Math.cos(0.4) * 2] as [number, number, number];
    const r = beamReach(beam, edge);
    expect(r).toBeGreaterThan(BEAM_SIGHT.edge - 0.01);
    expect(r).toBeLessThan(1);
  });

  it('a still rat in his beam is seen even outside his head cone; a wall between lens and rat cancels the beam', () => {
    // Officer at the origin looking -z (yaw PI), beam pointing +z down: the rat at z 2.3 is behind his head.
    const obs = { archetype: 'officer' as const, pos: [0, 0, 0] as [number, number, number], yaw: Math.PI };
    const rat = { pos: [0, 0, 2.3] as [number, number, number], movement: 'still' as const, hidden: false };
    const clear = { light: 0.8, occluded: () => false };
    expect(perceive(obs, rat, clear).rate).toBe(0);
    const lit = perceive({ ...obs, beam }, rat, clear);
    expect(lit.reason).toBe('seen');
    expect(lit.beam).toBe(1);
    // Movement floor: as visible as a walking rat.
    expect(lit.rate).toBeGreaterThan(0.6);
    const walled = perceive({ ...obs, beam }, rat, { light: 0.8, occluded: (from) => from === beam.pos });
    expect(walled.rate).toBe(0);
    // Hidden stays hidden.
    expect(perceive({ ...obs, beam }, { ...rat, hidden: true }, clear).rate).toBe(0);
  });
});
