import { describe, expect, it } from 'vitest';
import { CONNECTORS, connectorFor, connectorSeenKey, connectorsFrom, exitZone, isConnectorRegion } from './defs';
import { CONNECTOR_ANCHORS, GRATE, SHELF, STACK } from '../regions/connectors/denKitchenLayout';
import { dripFallTime, dripLandings, dripLook, dripPeriod, type DripSpec } from './drip';
import { atExit, tripMode, tripSpawn } from './trip';
import { REGION_LOADERS } from '../regions';
import { REGION_DEFS } from '../../data/regions';

describe('connector definitions (P2-076)', () => {
  it('serves the den kitchen pipe both ways (P5-013: and the sento outflow to the storm drains; P5-018: the koban exit vent to the alley; P6-021: the facility to the harbor)', () => {
    expect(CONNECTORS.map((c) => c.id)).toEqual(['conn_den_kitchen', 'conn_sento_drains', 'conn_koban_alley', 'conn_facility_harbor']);
    expect(connectorFor('koban', 'exit_vent')?.to.via).toBe('koban_vent');
    expect(connectorFor('sento', 'drain_channel')?.to.region).toBe('storm_drains');
    expect(connectorFor('storm_drains', 'sento_outflow')?.to.via).toBe('drain_channel');
    expect(connectorFor('storm_drains', 'entrance_grate')).toBeNull();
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

  it('P2-171: the kitchen exit covers the lit patch on the shelf under the grate, never the stack top or the pipe', () => {
    const up = connectorFor('den', 'kitchen_pipe');
    if (!up) throw new Error('no connector');
    const zone = exitZone(up.def, up.to);
    expect(zone.exitRadius).toBeGreaterThanOrEqual(0.3);
    const exit = CONNECTOR_ANCHORS[up.to.exit]?.pos;
    if (!exit) throw new Error('no exit anchor');
    // Anywhere on the shelf within 0.3 m of the grate's middle (the bright patch), from every side, hands over.
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      for (const r of [0.1, 0.2, 0.3]) {
        const x = GRATE.x + Math.sin(a) * r;
        const z = Math.min(SHELF.z1 - 0.03, Math.max(SHELF.z0 + 0.03, GRATE.z + Math.cos(a) * r));
        expect(atExit([x, SHELF.top, z], exit, zone)).toBe(true);
      }
    }
    // Not at the top of the stack (where the climb lands on the shelf), nor anywhere down in the cavity.
    const stackTop = CONNECTOR_ANCHORS['a_shelf_east']?.pos;
    if (!stackTop) throw new Error('no a_shelf_east');
    expect(atExit(stackTop, exit, zone)).toBe(false);
    expect(atExit([STACK.x - 0.06, SHELF.top, STACK.z + 0.1], exit, zone)).toBe(false);
    expect(atExit([GRATE.x, 0.55, GRATE.z - 0.5], exit, zone)).toBe(false);
    // The den end keeps a zone a walk down the pipe (floor 0.21 m wide) always crosses.
    const down = connectorFor('ramen_kitchen', 'floor_drain');
    if (!down) throw new Error('no connector');
    expect(exitZone(down.def, down.to).exitRadius).toBeGreaterThan(0.11);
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
