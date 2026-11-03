import type { FlowZone } from './water';

/**
 * Rising water (P4-012, GAME.md "Chapter 3 systems": Rising water). A room that floods on a mission's timer: M28's den
 * rises from the floor to 0.45 m over 4:30 and drowns its floor islands in order. Pure: a `WaterLevel` holds the rise
 * (from, to, over: heights over the room's floor), its clock and the islands, and gives the flow zone the player swims
 * and wades in (`zone()`, a still box over the room). The region runtime owns one per region that lists `risingWater`,
 * steps it on the sim clock (a mission drives it with the bus `water:rise`, which can also set the clock to its own timer),
 * puts its zone into the live `WaterZones` and hands the level to the region's view (the drawn plane, the wall line).
 */

/** A raised top on the room's floor the rat can stand on until the water covers it (a mat, a stove step, a bench). */
export interface WaterIsland {
  id: string;
  /** Top height (m, world). */
  top: number;
  /** Where it is (x, z), for scripts and the debug read. */
  at?: [number, number];
}

/** What a region lists to flood (`BuiltRegion.risingWater`). */
export interface RisingWaterSpec {
  /** The flooded footprint (x, z, world). */
  box: { min: [number, number]; max: [number, number] };
  /** The room's floor (m, world): level 0 is the water at this height. */
  base: number;
  /** The lowest floor under the footprint (a drain basin under the floor): the zone's floor. */
  bed: number;
  /** Islands, any order (they are kept sorted by top). */
  islands: WaterIsland[];
  /** P5-028: the room's water's slowest wading speed (`FlowZone.minSlow`); left out: the usual rule. */
  minSlow?: number;
}

/** A rise: the level (m over `base`) goes from `from` to `to` linearly over `over` s. */
export interface RiseSpec {
  from: number;
  to: number;
  over: number;
}

/** An island going under (or coming back up when the water falls). */
export interface IslandChange {
  id: string;
  under: boolean;
  top: number;
  level: number;
}

/** The level (m over the floor) `t` s into a rise; held at `to` after `over`. */
export function levelAt(r: RiseSpec, t: number): number {
  const k = r.over > 0 ? Math.max(0, Math.min(1, t / r.over)) : 1;
  return r.from + (r.to - r.from) * k;
}

/** The level counts as covering an island this far over its top (a film over a mat is not yet under). */
export const ISLAND_COVER = 0.005;

export class WaterLevel {
  /** Heights over `spec.base` (m). */
  private levelNow = 0;
  private clock = 0;
  private rise: RiseSpec | null = null;
  private readonly sorted: WaterIsland[];
  private readonly under = new Set<string>();

  constructor(readonly spec: RisingWaterSpec) {
    this.sorted = [...spec.islands].sort((a, b) => a.top - b.top);
  }

  /** The level (m over the room's floor). */
  get level(): number {
    return this.levelNow;
  }

  /** The water's surface (m, world). */
  get surface(): number {
    return this.spec.base + this.levelNow;
  }

  /** Seconds into the current rise (0 with none). */
  get t(): number {
    return this.clock;
  }

  get rising(): boolean {
    return this.rise !== null && this.clock < this.rise.over;
  }

  get riseSpec(): RiseSpec | null {
    return this.rise ? { ...this.rise } : null;
  }

  /** Starts a rise at `t` s into it (a mission that resumes its timer passes the time already run). */
  start(r: RiseSpec, t = 0): IslandChange[] {
    this.rise = { ...r };
    this.clock = Math.max(0, t);
    return this.apply(levelAt(this.rise, this.clock));
  }

  /** Moves the clock of the current rise to `t` s (the mission timer); without a rise nothing changes. */
  seek(t: number): IslandChange[] {
    if (!this.rise) return [];
    this.clock = Math.max(0, t);
    return this.apply(levelAt(this.rise, this.clock));
  }

  /** Holds the water at `level` (m over the floor): any rise stops. 0 drains the room. */
  hold(level: number): IslandChange[] {
    this.rise = null;
    this.clock = 0;
    return this.apply(Math.max(0, level));
  }

  /** One sim step of the rise; returns the islands that went under (or came up) on it, lowest first. */
  step(dt: number): IslandChange[] {
    if (!this.rise) return [];
    this.clock += dt;
    return this.apply(levelAt(this.rise, this.clock));
  }

  private apply(level: number): IslandChange[] {
    this.levelNow = level;
    const out: IslandChange[] = [];
    for (const i of this.sorted) {
      const covered = this.surface > i.top + ISLAND_COVER;
      if (covered === this.under.has(i.id)) continue;
      if (covered) this.under.add(i.id);
      else this.under.delete(i.id);
      out.push({ id: i.id, under: covered, top: i.top, level });
    }
    // Falling water uncovers the highest first.
    return out.some((c) => !c.under) ? out.reverse() : out;
  }

  /** The islands, lowest first, with whether the water covers them now. */
  islands(): Array<WaterIsland & { under: boolean }> {
    return this.sorted.map((i) => ({ ...i, under: this.under.has(i.id) }));
  }

  /** The flow zone of the flooded room (still water, its floor the bed), or null while the room is dry. */
  zone(id = 'rising_water'): FlowZone | null {
    if (this.levelNow <= 1e-4) return null;
    const s = this.spec;
    return { id, shape: { kind: 'box', min: [...s.box.min], max: [...s.box.max] }, floorY: s.bed, depth: this.surface - s.bed, dir: [1, 0], strength: 0, ...(s.minSlow !== undefined ? { minSlow: s.minSlow } : {}) };
  }
}
