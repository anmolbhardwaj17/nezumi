import type { Vec3Tuple } from '../core/events';
import { hashSeed } from '../core/rng';
import { clockFor, hashUnit01 } from './noiseWindows';
import { gustSchedule, type DebrisKind, type GustShelter, type GustZone } from './gusts';

/**
 * Flying debris (P6-023, GAME.md "Chapter 5 systems": Flying debris). During a typhoon gust loose things (bucket, crate lid,
 * tarp, can) fly from an upwind line along the wind at 6 m/s, 0.1 to 0.5 m up. A whoosh and a streak line on the ground along
 * the path come 0.8 s before each one. A hit costs 1 pip, knocks Haru back 0.5 m and stuns him 0.6 s; a shelter (or anything
 * solid on the path) stops the piece.
 *
 * Pure, no three. `debrisPlan` is a function of the zone and the gust's index alone, so one seed and clock always give the
 * same pieces. `DebrisField` walks the plans on the region clock: a fixed pool of `DEBRIS.maxAir` slots, a slot taken at the
 * telegraph so a piece with a warning always flies and none flies without one. The runtime owns the clock and turns the
 * field's events into damage, sounds and the bus; `world/debrisView.ts` and `world/gustView.ts` draw `live()`.
 */
export const DEBRIS = {
  speed: 6,
  /** The tell before a piece flies (s). */
  lead: 0.8,
  /** Height over the zone's floor (m). */
  y: [0.1, 0.5] as [number, number],
  /** Pieces in the pool (telegraphed or flying) at most. */
  maxAir: 6,
  /** Pieces a gust throws unless the zone says otherwise. */
  perGust: 3,
  pips: 1,
  knock: 0.5,
  knockTime: 0.25,
  stun: 0.6,
  /** The upwind line and the end of the flight, this far past the zone's box (m). */
  margin: 0.5,
  /** A piece's launch stays this far inside the push's ends (s). */
  inset: 0.08,
  /** Half the rat's body height over its feet and its radius (m). */
  ratHalf: 0.05,
  ratRadius: 0.06,
  /** A clock jump this big (s) is a seek: the field drops what flies and starts over from there. */
  seekGap: 0.25,
} as const;

export const DEBRIS_KINDS: readonly DebrisKind[] = ['bucket', 'crate_lid', 'tarp', 'can'];

/** How far a piece reaches round its centre (m). */
export const DEBRIS_REACH: Record<DebrisKind, number> = { bucket: 0.16, crate_lid: 0.2, tarp: 0.24, can: 0.06 };

export interface DebrisPiece {
  /** `<zone>:<gust>:<n>`, the same in every run. */
  id: string;
  zone: string;
  gust: number;
  kind: DebrisKind;
  /** Region clock of the telegraph and the launch. */
  telegraph: number;
  launch: number;
  /** World point at launch, the unit wind, the flight's length (m) and what stops it early. */
  from: Vec3Tuple;
  dir: [number, number];
  floor: number;
  stop: number;
  blockedBy: string | null;
  reach: number;
  /** Seeds of the tumble (0..1). */
  spin: [number, number, number];
}

const unit = (d: readonly [number, number]): [number, number] => {
  const l = Math.hypot(d[0], d[1]);
  return l > 1e-9 ? [d[0] / l, d[1] / l] : [1, 0];
};

/** The zone's frame: centre, unit wind, the lateral axis, half extents along and across the wind. */
function zoneFrame(z: GustZone): { c: [number, number]; dir: [number, number]; lat: [number, number]; along: number; across: number } {
  const dir = unit(z.dir);
  const lat: [number, number] = [-dir[1], dir[0]];
  const hx = (z.max[0] - z.min[0]) / 2;
  const hz = (z.max[2] - z.min[2]) / 2;
  return { c: [(z.min[0] + z.max[0]) / 2, (z.min[2] + z.max[2]) / 2], dir, lat, along: Math.abs(dir[0]) * hx + Math.abs(dir[1]) * hz, across: Math.abs(lat[0]) * hx + Math.abs(lat[1]) * hz };
}

/** Where a path (x, z, unit dir) first enters a box, or null. Slab test on x and z. */
function pathIntoBox(x: number, z: number, dx: number, dz: number, min: readonly number[], max: readonly number[]): number | null {
  let a = -Infinity;
  let b = Infinity;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    const t0 = (lo - o) / d;
    const t1 = (hi - o) / d;
    a = Math.max(a, Math.min(t0, t1));
    b = Math.min(b, Math.max(t0, t1));
    return a <= b;
  };
  if (!slab(x, dx, min[0] as number, max[0] as number) || !slab(z, dz, min[2] as number, max[2] as number) || b < 0) return null;
  return Math.max(0, a);
}

/** The distance along a path at which a shelter (with its prop) stops a piece flying at height y, or null. */
function shelterStop(s: GustShelter, from: Vec3Tuple, dir: readonly [number, number]): number | null {
  const lo = s.prop ?? s;
  const min = [Math.min(s.min[0], lo.min[0]), 0, Math.min(s.min[2], lo.min[2])];
  const max = [Math.max(s.max[0], lo.max[0]), 0, Math.max(s.max[2], lo.max[2])];
  if (from[1] > Math.max(s.max[1], lo.max[1])) return null;
  return pathIntoBox(from[0], from[2], dir[0], dir[1], min, max);
}

/** Pieces one gust throws (0 when the zone has no debris). */
export function debrisCount(z: GustZone): number {
  const d = z.typhoon?.debris;
  if (!z.typhoon || d === false) return 0;
  return Math.max(0, Math.min(DEBRIS.maxAir, Math.round(d?.count ?? DEBRIS.perGust)));
}

/**
 * Gust `index` of a zone's pieces, by telegraph time: the launches share the push evenly with a seeded jitter, the lanes
 * share the zone's width the same way (a seeded shuffle), so a gust never stacks its pieces into one lane. `block` is the
 * world's say (the runtime's ray): the distance to anything solid along a path, or null.
 */
export function debrisPlan(z: GustZone, index: number, block?: (from: Vec3Tuple, dir: [number, number], dist: number) => number | null): DebrisPiece[] {
  const n = debrisCount(z);
  if (n <= 0) return [];
  const w = clockFor(gustSchedule(z)).windowOf(index);
  const seed = hashSeed(`debris:${String(z.seed ?? z.id)}`) | 0;
  const f = zoneFrame(z);
  const floor = z.dust ?? z.min[1];
  const spec = z.typhoon?.debris;
  const kinds = (spec && spec.kinds && spec.kinds.length > 0 ? spec.kinds : DEBRIS_KINDS) as readonly DebrisKind[];
  const u = (i: number, k: number): number => hashUnit01(index * 8191 + i * 131 + k, seed);
  // A seeded shuffle of the lanes.
  const lanes = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(u(i, 7) * (i + 1));
    const t = lanes[i] as number;
    lanes[i] = lanes[j] as number;
    lanes[j] = t;
  }
  const span = w.end - w.start - 2 * DEBRIS.inset;
  const out: DebrisPiece[] = [];
  for (let i = 0; i < n; i++) {
    const launch = w.start + DEBRIS.inset + ((i + u(i, 0)) / n) * span;
    const lane = -f.across + (((lanes[i] as number) + 0.15 + 0.7 * u(i, 1)) / n) * 2 * f.across;
    const h = u(i, 2);
    const y = DEBRIS.y[0] + (DEBRIS.y[1] - DEBRIS.y[0]) * h * h;
    const kind = kinds[Math.min(kinds.length - 1, Math.floor(u(i, 3) * kinds.length))] as DebrisKind;
    const back = f.along + DEBRIS.margin;
    const from: Vec3Tuple = [f.c[0] - f.dir[0] * back + f.lat[0] * lane, floor + y, f.c[1] - f.dir[1] * back + f.lat[1] * lane];
    const reach = DEBRIS_REACH[kind];
    let stop = 2 * back;
    let blockedBy: string | null = null;
    for (const s of z.typhoon?.shelters ?? []) {
      const d = shelterStop(s, from, f.dir);
      if (d !== null && d - reach < stop) {
        stop = Math.max(0, d - reach);
        blockedBy = s.id;
      }
    }
    const ray = block?.(from, f.dir, stop + reach);
    if (ray !== null && ray !== undefined && ray - reach < stop) {
      stop = Math.max(0, ray - reach);
      blockedBy = 'solid';
    }
    out.push({ id: `${z.id}:${index}:${i}`, zone: z.id, gust: index, kind, telegraph: launch - DEBRIS.lead, launch, from, dir: f.dir, floor, stop, blockedBy, reach, spin: [u(i, 4), u(i, 5), u(i, 6)] });
  }
  return out;
}

/** The rat as the field sees it. */
export interface DebrisRat {
  feet: Vec3Tuple;
  /** In a shelter box, or somewhere nothing flies (a hide spot, a squeeze). */
  safe: boolean;
}

/** Does a piece flying from a to b touch the rat? Swept, so a 10 cm step never jumps a rat. */
export function debrisTouches(p: DebrisPiece, a: Vec3Tuple, b: Vec3Tuple, rat: Vec3Tuple): boolean {
  const cy = rat[1] + DEBRIS.ratHalf;
  if (Math.abs(a[1] - cy) > p.reach + DEBRIS.ratHalf) return false;
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const l2 = dx * dx + dz * dz;
  const u = l2 > 1e-12 ? Math.max(0, Math.min(1, ((rat[0] - a[0]) * dx + (rat[2] - a[2]) * dz) / l2)) : 0;
  return Math.hypot(rat[0] - (a[0] + dx * u), rat[2] - (a[2] + dz * u)) <= p.reach + DEBRIS.ratRadius;
}

/** What a hit does to the rat (the runtime applies it through the damage API). */
export function debrisHit(p: DebrisPiece): { pips: number; knock: number; time: number; dir: [number, number]; stun: number } {
  return { pips: DEBRIS.pips, knock: DEBRIS.knock, time: DEBRIS.knockTime, dir: [p.dir[0], p.dir[1]], stun: DEBRIS.stun };
}

export interface DebrisLive {
  piece: DebrisPiece;
  /** Distance flown (m, 0 until the launch), now and on the last step. */
  s: number;
  pos: Vec3Tuple;
  flying: boolean;
}

export interface DebrisEvent {
  what: 'telegraph' | 'launch' | 'hit' | 'crash' | 'gone';
  piece: DebrisPiece;
  clock: number;
  pos: Vec3Tuple;
}

const at = (p: DebrisPiece, s: number): Vec3Tuple => [p.from[0] + p.dir[0] * s, p.from[1], p.from[2] + p.dir[1] * s];

/** The region's flying debris on the region clock (one pool for all of its zones). */
export class DebrisField {
  readonly zones: readonly GustZone[];
  /** Debug staging: false stops new pieces (what flies flies on). */
  enabled = true;
  private readonly cursors: Array<{ index: number; next: number; plan: DebrisPiece[] }>;
  private readonly slots: DebrisLive[] = [];
  private last = Number.NaN;
  readonly stats = { telegraphs: 0, launches: 0, hits: 0, crashes: 0, gone: 0, skipped: 0, peak: 0, peakFlying: 0 };

  constructor(
    zones: readonly GustZone[],
    private readonly block?: (from: Vec3Tuple, dir: [number, number], dist: number) => number | null,
  ) {
    this.zones = zones.filter((z) => debrisCount(z) > 0);
    this.cursors = this.zones.map(() => ({ index: -1, next: 0, plan: [] }));
  }

  plan(z: GustZone, index: number): DebrisPiece[] {
    return debrisPlan(z, index, this.block);
  }

  /** What flies or is telegraphed now. */
  live(): readonly DebrisLive[] {
    return this.slots;
  }

  /** Starts over from clock t: everything in the air is dropped, the next piece is the first telegraphed after t. */
  private resync(t: number): void {
    this.slots.length = 0;
    this.zones.forEach((z, i) => {
      const k = clockFor(gustSchedule(z)).at(t).current.index;
      const plan = this.plan(z, k);
      let next = 0;
      while (next < plan.length && (plan[next] as DebrisPiece).telegraph <= t) next++;
      this.cursors[i] = { index: k, next, plan };
    });
  }

  /** Moves everything to clock t and returns what happened, in order. */
  step(t: number, rat: DebrisRat | null): DebrisEvent[] {
    if (Number.isNaN(this.last) || t < this.last - 1e-6 || t - this.last > DEBRIS.seekGap) this.resync(t);
    this.last = t;
    const out: DebrisEvent[] = [];
    this.zones.forEach((z, i) => {
      const c = this.cursors[i] as (typeof this.cursors)[number];
      for (;;) {
        if (c.next >= c.plan.length) {
          c.index++;
          c.next = 0;
          c.plan = this.plan(z, c.index);
        }
        const p = c.plan[c.next];
        if (!p || p.telegraph > t) break;
        c.next++;
        if (!this.enabled) continue;
        if (this.slots.length >= DEBRIS.maxAir) {
          this.stats.skipped++;
          continue;
        }
        this.slots.push({ piece: p, s: 0, pos: at(p, 0), flying: false });
        this.stats.telegraphs++;
        out.push({ what: 'telegraph', piece: p, clock: t, pos: at(p, 0) });
      }
    });
    this.stats.peak = Math.max(this.stats.peak, this.slots.length);
    let flying = 0;
    for (let i = this.slots.length - 1; i >= 0; i--) {
      const l = this.slots[i] as DebrisLive;
      const p = l.piece;
      if (t < p.launch) continue;
      if (!l.flying) {
        l.flying = true;
        this.stats.launches++;
        out.push({ what: 'launch', piece: p, clock: t, pos: l.pos });
      }
      const s = Math.min(p.stop, (t - p.launch) * DEBRIS.speed);
      const a = l.pos;
      const b = at(p, s);
      l.s = s;
      l.pos = b;
      if (rat && !rat.safe && debrisTouches(p, a, b, rat.feet)) {
        this.slots.splice(i, 1);
        this.stats.hits++;
        out.push({ what: 'hit', piece: p, clock: t, pos: b });
        continue;
      }
      if (s >= p.stop - 1e-9) {
        this.slots.splice(i, 1);
        if (p.blockedBy) this.stats.crashes++;
        else this.stats.gone++;
        out.push({ what: p.blockedBy ? 'crash' : 'gone', piece: p, clock: t, pos: b });
        continue;
      }
      flying++;
    }
    this.stats.peakFlying = Math.max(this.stats.peakFlying, flying);
    return out;
  }
}
