import type { Vec3Tuple } from '../core/events';

/**
 * Water flow zones (P2-022): moving water on a floor that slows the rat (wading), carries it along the flow, and sweeps it
 * to a reset anchor if it is carried off the end. The back alley floor is one zone in heavy rain and storm; M05's sweeper
 * hose is a `stream` zone the mission moves every step (`WaterZones.set`).
 *
 * Pure logic, no three or physics: the region lists its zones (`BuiltRegion.water`), the runtime keeps them in a
 * `WaterZones` (missions add, move and remove zones there), the player asks `sample` for its feet every fixed step and the
 * runtime asks `sweptAt` after the physics step.
 *
 * A zone counts only for feet standing in the water: between a little under the floor and the water's surface (plus a
 * small margin), so a rat on an AC unit over a flooded floor is dry.
 */

/** A zone's footprint on the level (x, z). */
export type FlowShape =
  /** An axis aligned box. */
  | { kind: 'box'; min: [number, number]; max: [number, number] }
  /** A jet along the floor from `from` to `to` (a hose), `radius` m either side; it flows from `from` toward `to`. */
  | { kind: 'stream'; from: [number, number]; to: [number, number]; radius: number };

export interface FlowZone {
  id: string;
  shape: FlowShape;
  /** Height of the floor under the water (m) and the depth of the water over it (m). */
  floorY: number;
  depth: number;
  /** Unit direction of the flow on the level [x, z] for a box (a stream flows along its own axis and ignores this). */
  dir?: [number, number];
  /** Flow speed (m/s): how fast a rat standing still in it is carried, once it has caught up with the water. */
  strength: number;
  /** A stream weakens along its length to this fraction of `strength` at `to` (default 1: the same all along). */
  falloff?: number;
  /**
   * Swept off: feet inside this box (x, z) while in the water are carried to the region anchor `anchor` (the runtime
   * places the rat there and emits `water:swept`). Usually the zone's downstream end, where the water pours away.
   */
  sweep?: { min: [number, number]; max: [number, number]; anchor: string };
  /** False: the zone does nothing (a hose turned off). Default true. */
  active?: boolean;
  /**
   * P5-005: a current (`BuiltRegion.flows`, `systems/currents.ts`): it pushes only a swimmer and floating rafts, never a rat
   * standing or wading in it (GAME.md "Chapter 4 systems": ground in a shallow flow is not pushed); a stroke in it is
   * masked (x0.5 noise) and it draws foam cues and plays a hum.
   */
  current?: boolean;
  /**
   * P5-028: this water's slowest wading speed in place of `WATER.minSlow` (the Gonzo arena's 0.06 flood: Haru wades at x0.8,
   * decisions 2026-11-03). Left out: the usual rule.
   */
  minSlow?: number;
}

/** What the water does to feet standing in it this step. */
export interface WaterSample {
  zone: FlowZone;
  /** Water depth over the feet (m). */
  depth: number;
  /** Multiplier on the rat's speeds (1 dry, down to `WATER.minSlow` in deep water). */
  slow: number;
  /** The water's velocity at the feet (m/s, x and z): where it carries the rat. */
  flow: [number, number];
}

export const WATER = {
  /** Depth (m) at which wading is slowest; shallower water slows less, linearly from no water. */
  wadeDepth: 0.05,
  /** Slowest speed multiplier while wading (at `wadeDepth` or deeper). */
  minSlow: 0.35,
  /** Feet count as in the water from this far under the floor (a step down into it) ... */
  under: 0.05,
  /** ... to this far over the water's surface (a paw splashing on top). */
  over: 0.015,
  /**
   * How fast the rat's carried speed catches up with the water (1/s, exponential): about 0.25 s to most of it, so a rat
   * stepping in is grabbed at once but not teleported. `release` is the rate it fades once out of the water.
   */
  catchUp: 4,
  release: 8,
} as const;

/** Speed multiplier for wading in `depth` m of water (`minSlow` the water's own slowest, default `WATER.minSlow`). */
export function slowFactor(depth: number, minSlow: number = WATER.minSlow): number {
  const k = Math.max(0, Math.min(1, depth / WATER.wadeDepth));
  return 1 - (1 - minSlow) * k;
}

/** Where (x, z) lies along a stream: `u` 0 at `from` to 1 at `to`, `side` the distance off its axis; null off its ends. */
function streamAt(s: Extract<FlowShape, { kind: 'stream' }>, x: number, z: number): { u: number; side: number; dir: [number, number] } | null {
  const dx = s.to[0] - s.from[0];
  const dz = s.to[1] - s.from[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) return null;
  const ux = dx / len;
  const uz = dz / len;
  const along = (x - s.from[0]) * ux + (z - s.from[1]) * uz;
  if (along < 0 || along > len) return null;
  const side = Math.abs((x - s.from[0]) * uz - (z - s.from[1]) * ux);
  return { u: along / len, side, dir: [ux, uz] };
}

/** True when (x, z) is inside the zone's footprint. */
export function zoneContains(zone: FlowZone, x: number, z: number): boolean {
  const s = zone.shape;
  if (s.kind === 'box') return x >= s.min[0] && x <= s.max[0] && z >= s.min[1] && z <= s.max[1];
  const a = streamAt(s, x, z);
  return a !== null && a.side <= s.radius;
}

/** True when feet at this height stand in the zone's water (not on something dry above it). */
export function feetInWater(zone: FlowZone, y: number): boolean {
  return y >= zone.floorY - WATER.under && y <= zone.floorY + zone.depth + WATER.over;
}

/** The water's velocity at (x, z) in a zone that contains it (m/s, x and z). */
export function flowAt(zone: FlowZone, x: number, z: number): [number, number] {
  const s = zone.shape;
  if (s.kind === 'stream') {
    const a = streamAt(s, x, z);
    if (!a) return [0, 0];
    const k = zone.strength * (1 - (1 - (zone.falloff ?? 1)) * a.u);
    return [a.dir[0] * k, a.dir[1] * k];
  }
  const d = zone.dir ?? [1, 0];
  const n = Math.hypot(d[0], d[1]) || 1;
  return [(d[0] / n) * zone.strength, (d[1] / n) * zone.strength];
}

/**
 * The water at the feet, or null when dry. When zones overlap (a hose jet on a flooded floor) the strongest flow wins
 * and the deepest water sets the wading.
 */
export function sampleWater(zones: readonly FlowZone[], feet: Vec3Tuple): WaterSample | null {
  let best: WaterSample | null = null;
  let bestSpeed = -1;
  let deepest = 0;
  let minSlow: number = WATER.minSlow;
  let slowSet = false;
  for (const z of zones) {
    if (z.active === false || !zoneContains(z, feet[0], feet[2]) || !feetInWater(z, feet[1])) continue;
    const depth = Math.max(0, z.floorY + z.depth - Math.max(feet[1], z.floorY));
    // P5-028: the deepest water's own wading rule (a zone with `minSlow`) sets the slowest speed; ties keep the gentler.
    if (z.minSlow !== undefined && (depth > deepest + 1e-6 || !slowSet || (Math.abs(depth - deepest) <= 1e-6 && z.minSlow > minSlow))) {
      minSlow = z.minSlow;
      slowSet = true;
    } else if (z.minSlow === undefined && depth > deepest + 1e-6) {
      minSlow = WATER.minSlow;
      slowSet = false;
    }
    deepest = Math.max(deepest, depth);
    const flow = flowAt(z, feet[0], feet[2]);
    const sp = Math.hypot(flow[0], flow[1]);
    if (sp > bestSpeed) {
      bestSpeed = sp;
      best = { zone: z, depth, slow: 1, flow };
    }
  }
  if (best) {
    best.depth = deepest;
    best.slow = slowFactor(deepest, minSlow);
  }
  return best;
}

/**
 * One fixed step of the rat's carried speed (m/s, x and z): it eases toward the water's flow while in the water
 * (`target`), and fades back to nothing once out of it (`target` null). Exponential, so it never overshoots the water.
 */
export function stepCarry(cur: readonly [number, number], target: readonly [number, number] | null, dt: number): [number, number] {
  const goal = target ?? [0, 0];
  const k = 1 - Math.exp(-(target ? WATER.catchUp : WATER.release) * dt);
  const nx = cur[0] + (goal[0] - cur[0]) * k;
  const nz = cur[1] + (goal[1] - cur[1]) * k;
  return Math.abs(nx) + Math.abs(nz) < 1e-5 ? [0, 0] : [nx, nz];
}

/**
 * P4-012: the highest water surface over (x, z) (an active zone whose footprint holds it), whatever the feet height:
 * swimming asks where the surface is to float the rat, and whether it is deep enough over the floor. Null when no zone
 * covers the point.
 */
export function surfaceAt(zones: readonly FlowZone[], x: number, z: number): { zone: FlowZone; y: number } | null {
  let best: { zone: FlowZone; y: number } | null = null;
  for (const zn of zones) {
    if (zn.active === false || zn.depth <= 0 || !zoneContains(zn, x, z)) continue;
    const y = zn.floorY + zn.depth;
    if (!best || y > best.y) best = { zone: zn, y };
  }
  return best;
}

/** The zone that sweeps feet standing here off to its reset anchor, or null. */
export function sweptAt(zones: readonly FlowZone[], feet: Vec3Tuple): FlowZone | null {
  for (const z of zones) {
    const s = z.sweep;
    if (!s || z.active === false || !feetInWater(z, feet[1])) continue;
    if (feet[0] >= s.min[0] && feet[0] <= s.max[0] && feet[2] >= s.min[1] && feet[2] <= s.max[1]) return z;
  }
  return null;
}

/**
 * The live zones of a region: the region's own (`BuiltRegion.water`) plus whatever a mission adds (a hose). Zones are
 * plain data; `set` replaces a zone by id (a hose moves by being set again every step).
 */
export class WaterZones {
  private zones: FlowZone[];

  constructor(initial: readonly FlowZone[] = []) {
    this.zones = initial.map((z) => ({ ...z }));
  }

  list(): readonly FlowZone[] {
    return this.zones;
  }

  get(id: string): FlowZone | undefined {
    return this.zones.find((z) => z.id === id);
  }

  /** Adds the zone, or replaces the one with its id. */
  set(zone: FlowZone): void {
    const i = this.zones.findIndex((z) => z.id === zone.id);
    if (i >= 0) this.zones[i] = zone;
    else this.zones.push(zone);
  }

  remove(id: string): boolean {
    const n = this.zones.length;
    this.zones = this.zones.filter((z) => z.id !== id);
    return this.zones.length !== n;
  }

  sample(feet: Vec3Tuple): WaterSample | null {
    return this.zones.length ? sampleWater(this.zones, feet) : null;
  }

  sweptAt(feet: Vec3Tuple): FlowZone | null {
    return this.zones.length ? sweptAt(this.zones, feet) : null;
  }

  /** P4-012: the water surface over (x, z) (see `surfaceAt`). */
  surfaceAt(x: number, z: number): { zone: FlowZone; y: number } | null {
    return this.zones.length ? surfaceAt(this.zones, x, z) : null;
  }
}
