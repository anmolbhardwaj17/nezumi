/**
 * Region ambience data (P2B-018): the beds, positioned spots and random one-shots of each region, authored in
 * `src/data/ambience.json`. Every source can be conditioned on the time of day and the weather (`when`), scaled by the
 * weather's rain (`rain`: clear 0, rain 0.6, heavy rain and storm 1.0, from `WEATHER_PRESETS`), left out on Low
 * (`low: false`) or driven by a one-shot's swell envelope (`env`). The mixer evaluates the conditions each step, so a
 * weather or time change at run time fades sources in and out (rain follows smoothly). Pure: vitest checks the ids are
 * registered in sfx.json and every region variant stays under 12 live loops (6 on Low).
 */
import type { Vec3Tuple } from '../core/events';
import data from '../data/ambience.json';
import { WEATHER_PRESETS, type Weather } from '../render/look';
import type { OneShotDef } from './oneShots';

/** Conditions a source plays under (any listed value matches; a missing list matches all). */
export interface AmbienceWhen {
  time?: string[];
  weather?: string[];
}

/** What the mixer and the one-shot scheduler compare `when`, `low` and `rain` against. */
export interface AmbienceConditions {
  time: string;
  weather: string;
  low: boolean;
  /** The rain level now (0..1; the mixer eases it after a weather change). */
  rain: number;
}

/** A looping source as authored (beds and spots). */
export interface AmbienceLoopDef {
  id: string;
  pos: Vec3Tuple;
  radius: number;
  bed?: boolean;
  /** Linear gain before distance and volumes (default 1). */
  gain?: number;
  rain?: boolean;
  when?: AmbienceWhen;
  low?: boolean;
  /** A swell envelope name: the loop plays only while that envelope is above 0, at its value. */
  env?: string;
  /** P3-025: a bed that fills this box (min, max corners): full inside, fading to 0 `radius` m outside it. */
  box?: [Vec3Tuple, Vec3Tuple];
  note?: string;
}

export interface RegionAmbience {
  beds: AmbienceLoopDef[];
  spots: AmbienceLoopDef[];
  oneShots: OneShotDef[];
}

interface AmbienceFile {
  regions: Record<string, RegionAmbience>;
}

const FILE = data as unknown as AmbienceFile;

/** Every region with authored ambience. */
export const AMBIENCE_REGIONS: readonly string[] = Object.keys(FILE.regions);

/** A region's authored ambience, or null (the region's own `BuiltRegion.ambience` then plays alone). */
export function regionAmbience(region: string): RegionAmbience | null {
  return FILE.regions[region] ?? null;
}

/** The rain level of a weather (clear 0, rain 0.6, heavy rain and storm 1.0). */
export function rainLevel(weather: string): number {
  return WEATHER_PRESETS[weather as Weather]?.rain ?? 0;
}

/** Whether a source's `when` and `low` pass the conditions (rain is a gain, not a condition here). */
export function conditionsMatch(when: AmbienceWhen | undefined, low: boolean | undefined, c: Pick<AmbienceConditions, 'time' | 'weather' | 'low'>): boolean {
  if (c.low && low === false) return false;
  if (when?.time && !when.time.includes(c.time)) return false;
  if (when?.weather && !when.weather.includes(c.weather)) return false;
  return true;
}

/**
 * The loops that can play at once in a region variant (all in range, the worst case): one per point spot, one per bed
 * id, rain loops only when it rains, swell loops counted (a train can pass at any time).
 */
export function liveLoops(a: RegionAmbience, c: Pick<AmbienceConditions, 'time' | 'weather' | 'low'>): string[] {
  const rain = rainLevel(c.weather);
  const out: string[] = [];
  const beds = new Set<string>();
  for (const s of [...a.beds, ...a.spots]) {
    if (!conditionsMatch(s.when, s.low, c)) continue;
    if (s.rain && rain <= 0) continue;
    if (s.bed ?? s.radius >= 15) {
      if (beds.has(s.id)) continue;
      beds.add(s.id);
    }
    out.push(s.id);
  }
  return out;
}

/** Live loop caps per region (the brief: under 12, and 6 on Low). */
export const LOOP_CAP = { normal: 12, low: 6 } as const;

/**
 * The sources and one-shots the mixer plays for a region: its authored ambience (this file's data) plus whatever its
 * build still lists itself (`BuiltRegion.ambience`; regions without authored ambience).
 */
export function ambienceFor(region: string, built: readonly AmbienceLoopDef[] = []): { loops: AmbienceLoopDef[]; oneShots: OneShotDef[] } {
  const a = regionAmbience(region);
  return { loops: [...(a?.beds ?? []), ...(a?.spots ?? []), ...built], oneShots: [...(a?.oneShots ?? [])] };
}
