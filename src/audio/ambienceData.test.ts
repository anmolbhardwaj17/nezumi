import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AMBIENCE_REGIONS, LOOP_CAP, ambienceFor, conditionsMatch, liveLoops, rainLevel, regionAmbience, type RegionAmbience } from './ambienceData';
import { oneShotClass } from './oneShotSynth';
import { BROKEN_PANES, RAMEN, RAMEN_DOOR_X, SG } from '../world/regions/shotengai/layout';
import { DEN, KITCHEN_PIPE } from '../world/regions/den/layout';
import { CAVITY, GRATE } from '../world/regions/connectors/denKitchenLayout';

/** Every sfx id registered for Anmol (harness/requests/sfx.json). */
const REGISTERED = new Set<string>((JSON.parse(readFileSync('harness/requests/sfx.json', 'utf8')) as { requests: Array<{ id: string }> }).requests.map((r) => r.id));

const CH1 = ['den', 'ramen_kitchen', 'shotengai', 'back_alley', 'conn_den_kitchen'];
const TIMES = ['night', 'dusk', 'dawn', 'day'];
const WEATHERS = ['clear', 'rain', 'heavy_rain', 'storm', 'fog'];

const get = (id: string): RegionAmbience => {
  const a = regionAmbience(id);
  if (!a) throw new Error(`no ambience for ${id}`);
  return a;
};

/** The ids a region's data lists (loops and one-shots). */
const idsOf = (a: RegionAmbience): string[] => [...a.beds, ...a.spots].map((s) => s.id).concat(a.oneShots.map((o) => o.id));

/** The cap check the data must pass: every time and weather, normal and Low. Returns the failures. */
function capFailures(region: string, a: RegionAmbience): string[] {
  const out: string[] = [];
  for (const time of TIMES)
    for (const weather of WEATHERS)
      for (const low of [false, true]) {
        const n = liveLoops(a, { time, weather, low }).length;
        const cap = low ? LOOP_CAP.low : LOOP_CAP.normal;
        if (n > cap) out.push(`${region} ${time} ${weather}${low ? ' Low' : ''}: ${n} live loops (cap ${cap})`);
      }
  return out;
}

describe('region ambience data (P2B-018)', () => {
  it('lists every Chapter 1 region and the pipe', () => {
    for (const id of CH1) expect(AMBIENCE_REGIONS, id).toContain(id);
  });

  it('every listed id is registered in sfx.json', () => {
    for (const region of AMBIENCE_REGIONS) for (const id of idsOf(get(region))) expect(REGISTERED.has(id), `${region}: ${id} is not in harness/requests/sfx.json`).toBe(true);
    // The check bites: an id that is not registered is caught.
    expect(REGISTERED.has('sfx_amb_not_a_real_id')).toBe(false);
  });

  it('no region variant plays more than 12 live loops, or 6 on Low', () => {
    for (const region of AMBIENCE_REGIONS) expect(capFailures(region, get(region))).toEqual([]);
    // The check bites: 13 spots in one region fail it.
    const many: RegionAmbience = { beds: [], spots: Array.from({ length: 13 }, (_, i) => ({ id: `sfx_x${i}`, pos: [i, 0, 0], radius: 3 })), oneShots: [] };
    expect(capFailures('synthetic', many).length).toBeGreaterThan(0);
  });

  it('each Chapter 1 region has a bed, 3 to 6 positioned spots in every variant and random one-shots', () => {
    for (const region of CH1) {
      const a = get(region);
      expect(a.beds.length, region).toBeGreaterThan(0);
      expect(a.oneShots.length, region).toBeGreaterThan(0);
      for (const time of TIMES)
        for (const weather of WEATHERS) {
          const rain = rainLevel(weather);
          const spots = a.spots.filter((s) => conditionsMatch(s.when, s.low, { time, weather, low: false }) && (!s.rain || rain > 0)).length;
          expect(spots, `${region} ${time} ${weather}`).toBeGreaterThanOrEqual(3);
          expect(spots, `${region} ${time} ${weather}`).toBeLessThanOrEqual(6);
        }
    }
  });

  it('rain loops follow the weather: clear 0, rain 0.6, heavy rain 1.0', () => {
    expect(rainLevel('clear')).toBe(0);
    expect(rainLevel('rain')).toBeCloseTo(0.6, 6);
    expect(rainLevel('heavy_rain')).toBe(1);
    for (const region of ['ramen_kitchen', 'shotengai', 'back_alley']) {
      const a = get(region);
      expect([...a.beds, ...a.spots].some((s) => s.rain), region).toBe(true);
      const clear = liveLoops(a, { time: 'night', weather: 'clear', low: false });
      const rain = liveLoops(a, { time: 'night', weather: 'rain', low: false });
      expect(rain.length, region).toBeGreaterThan(clear.length);
    }
    // Shotengai: the roof rain bed is one loop however many specs share it; dawn adds birds and drops the neon.
    const sg = get('shotengai');
    const night = liveLoops(sg, { time: 'night', weather: 'rain', low: false });
    expect(night.filter((id) => id === 'sfx_amb_rain_glass_roof')).toHaveLength(1);
    const dawn = liveLoops(sg, { time: 'dawn', weather: 'clear', low: false });
    expect(dawn).toContain('sfx_amb_birds_dawn');
    expect(night).not.toContain('sfx_amb_birds_dawn');
    expect(dawn.filter((id) => /neon/.test(id)).length).toBeLessThan(night.filter((id) => /neon/.test(id)).length);
    const rainIds = new Set([...sg.beds, ...sg.spots].filter((s) => s.rain).map((s) => s.id));
    expect(liveLoops(sg, { time: 'night', weather: 'clear', low: false }).filter((id) => rainIds.has(id))).toEqual([]);
  });

  it('one-shots: sane ranges, never overlapping their own take, a placeholder take each, swells wired to a loop', () => {
    for (const region of AMBIENCE_REGIONS) {
      const a = get(region);
      const envs = new Set([...a.beds, ...a.spots].map((s) => s.env).filter((e): e is string => typeof e === 'string'));
      for (const o of a.oneShots) {
        const what = `${region} ${o.id}`;
        expect(o.min, what).toBeGreaterThan(0);
        expect(o.max, what).toBeGreaterThanOrEqual(o.min);
        // Never two at once from one id: the shortest interval outlasts the take.
        expect(o.min, what).toBeGreaterThan(o.dur);
        expect(o.gain[0], what).toBeGreaterThan(0);
        expect(o.gain[1], what).toBeGreaterThanOrEqual(o.gain[0]);
        expect(o.gain[1], what).toBeLessThanOrEqual(1);
        for (let k = 0; k < 3; k++) expect(o.box[1][k], what).toBeGreaterThanOrEqual(o.box[0][k] as number);
        expect(o.radius, what).toBeGreaterThan(0);
        expect(oneShotClass(o.id), `${what} has no placeholder take`).not.toBeNull();
        if (o.swell) {
          expect(envs.has(o.swell.env), what).toBe(true);
          expect(o.swell.sec[0], what).toBeGreaterThanOrEqual(8);
          expect(o.swell.sec[1], what).toBeLessThanOrEqual(14);
        }
      }
      // One id is one slot (two slots of one id could overlap).
      const ids = a.oneShots.map((o) => o.id);
      expect(new Set(ids).size, region).toBe(ids.length);
    }
    const train = get('shotengai').oneShots.find((o) => o.id === 'sfx_amb_train_distant');
    expect(train?.min).toBe(40);
    expect(train?.max).toBe(70);
  });

  it('sources tied to the layout sit where the layout puts them', () => {
    const sg = get('shotengai');
    const panes = sg.spots.filter((s) => s.id === 'sfx_roof_drip_puddle');
    expect(panes.map((s) => [s.pos[0], s.pos[2]])).toEqual(BROKEN_PANES.map((p) => [p.x, p.z]));
    const shop = sg.spots.find((s) => s.id === 'sfx_amb_ramen_shop_hum');
    expect(shop?.pos[0]).toBeCloseTo(RAMEN_DOOR_X, 6);
    expect(shop?.pos[2]).toBeCloseTo(-(SG.front + RAMEN.alcove - 0.35), 6);
    const above = get('den').spots.find((s) => s.id === 'sfx_amb_kitchen_above_hum');
    expect(above?.pos).toEqual([KITCHEN_PIPE.x, DEN.vaultTop + 0.8, KITCHEN_PIPE.z + 0.8]);
    const grate = get('conn_den_kitchen').spots.find((s) => s.id === 'sfx_kitchen_through_grate');
    expect(grate?.pos[0]).toBeCloseTo(GRATE.x, 6);
    expect(grate?.pos[1]).toBeCloseTo(CAVITY.ceiling + 0.2, 6);
    expect(grate?.pos[2]).toBeCloseTo(GRATE.z, 6);
  });

  it('ambienceFor merges the authored data with what a build lists itself', () => {
    const a = ambienceFor('den', [{ id: 'sfx_extra', pos: [0, 0, 0], radius: 2 }]);
    expect(a.loops.map((l) => l.id)).toContain('sfx_extra');
    expect(a.loops.map((l) => l.id)).toContain('sfx_amb_den_traffic_far');
    expect(a.oneShots.length).toBeGreaterThan(0);
    expect(ambienceFor('test_room').loops).toEqual([]);
  });
});
