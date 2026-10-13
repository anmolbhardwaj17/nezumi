import { describe, expect, it } from 'vitest';
import { CONNECTORS, connectorFor, connectorSeenKey, connectorsFrom, isConnectorRegion } from './defs';
import { dripFallTime, dripLandings, dripLook, dripPeriod, type DripSpec } from './drip';
import { atExit, tripMode, tripSpawn } from './trip';
import { REGION_LOADERS } from '../regions';
import { REGION_DEFS } from '../../data/regions';

describe('connector definitions (P2-076)', () => {
  it('serves the den kitchen pipe both ways and nothing else', () => {
    const up = connectorFor('den', 'kitchen_pipe');
    expect(up?.def.id).toBe('conn_den_kitchen');
    expect(up?.from.region).toBe('den');
    expect(up?.to.region).toBe('ramen_kitchen');
    const down = connectorFor('ramen_kitchen', 'floor_drain');
    expect(down?.from.region).toBe('ramen_kitchen');
    expect(down?.to.via).toBe('kitchen_pipe');
    expect(connectorFor('den', 'drain_exit')).toBeNull();
    expect(connectorFor('ramen_kitchen', 'back_door_gap')).toBeNull();
  });

  it('every connector has a region module, and its ends are real links of real regions', () => {
    for (const d of CONNECTORS) {
      expect(REGION_LOADERS[d.id], d.id).toBeDefined();
      expect(isConnectorRegion(d.id)).toBe(true);
      for (const e of d.ends) {
        const def = REGION_DEFS[e.region];
        expect(def, e.region).toBeDefined();
        expect(def?.links.some((l) => l.via === e.via), `${e.region}.${e.via}`).toBe(true);
        expect(connectorsFrom(e.region)).toContain(d.id);
      }
    }
    expect(isConnectorRegion('den')).toBe(false);
    expect(connectorSeenKey('conn_den_kitchen')).toBe('connector:conn_den_kitchen');
  });

  it('a first trip is full, a repeat short; a debug override wins', () => {
    expect(tripMode(false)).toBe('full');
    expect(tripMode(true)).toBe('short');
    expect(tripMode(true, 'full')).toBe('full');
    const end = CONNECTORS[0]?.ends[0];
    if (!end) throw new Error('no connector');
    expect(tripSpawn(end, 'full')).toBe(end.spawn);
    expect(tripSpawn(end, 'short')).toBe(end.short);
  });

  it('the exit zone is a short cylinder round the exit anchor', () => {
    const def = { exitRadius: 0.13, exitHeight: 0.2 };
    expect(atExit([1, 1.75, 2], [1.1, 1.75, 2.05], def)).toBe(true);
    expect(atExit([1, 1.75, 2], [1.2, 1.75, 2], def)).toBe(false);
    expect(atExit([1, 1.4, 2], [1, 1.75, 2], def)).toBe(false);
  });
});

describe('the drip to time', () => {
  const spec: DripSpec = { first: 1.4, burst: 3, gap: 0.24, rest: 1.55, height: 1.3 };

  it('lands bursts of three, then rests', () => {
    const l = dripLandings(spec, -1, 6);
    expect(l.map((x) => +x.t.toFixed(2))).toEqual([1.4, 1.64, 1.88, 3.43, 3.67, 3.91, 5.46, 5.7, 5.94]);
    expect(l.filter((x) => x.last).length).toBe(3);
    expect(dripPeriod(spec)).toBeCloseTo(2.03, 6);
  });

  it('never counts a landing twice or drops one across step windows', () => {
    const all: number[] = [];
    for (let t = 0; t < 12; t += 1 / 60) for (const x of dripLandings(spec, t, t + 1 / 60)) all.push(x.t);
    expect(all).toEqual(dripLandings(spec, 0, 12 + 1 / 60).map((x) => x.t));
  });

  it('draws what hits: a drop falls in the fall time before a landing, a splash after it', () => {
    const fall = dripFallTime(spec);
    expect(fall).toBeCloseTo(Math.sqrt((2 * 1.3) / 9.81), 6);
    const land = 3.43;
    expect(dripLook(spec, land - fall / 2).fall).toBeCloseTo(0.5, 2);
    expect(dripLook(spec, land + 0.05).splash).not.toBeNull();
    // Resting: a bead swells, nothing falls.
    const rest = dripLook(spec, 2.6);
    expect(rest.fall).toBeNull();
    expect(rest.bead).toBeGreaterThan(0);
    expect(rest.bead).toBeLessThan(1);
  });
});
