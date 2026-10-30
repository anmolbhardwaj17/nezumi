import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { SfxId } from '../../assets/ids.generated';
import type { Surface } from '../../systems/noise';
import { FoleyPicker, foleySurface, spotAt, type FoleySpot, type FoleySurface } from '../../audio/foley';

/**
 * Where the rat's claws sound (P2B-015): what the region tells the player about its floor beyond the colliders. `wet` is
 * true while the region's floor is wet with rain (`BuiltRegion.wetFloor` in rain, a storm or heavy rain); `groundY` is the
 * floor height (only the floor gets wet, not a counter top); `spots` are foley-only patches (a puddle, a drain grate).
 */
export interface FoleyEnv {
  /** True while a cutscene plays: no claw foley at all. */
  muted?: () => boolean;
  wet: () => boolean;
  groundY: number;
  spots: readonly FoleySpot[];
  /** P5-008: every floor is damp (`BuiltRegion.foleyDamp`): wet steps at any height and in any weather. */
  damp?: boolean;
}

/** The rat's foley picker (round robin and jitter), shared by every PlayerSystem. */
const PICKER = new FoleyPicker('player_foley');

/** A floor wet with rain only near its own height (m): a box or a counter top stays dry. */
const WET_FLOOR_BAND = 0.05;

/** The CPU cost of the foley at each sound (the surface ray, the pick, the bus emit and the sound's start), for the probe. */
export interface FoleyStats {
  /** Gait touch downs seen (every foot plant). */
  plants: number;
  /** Footstep sounds played from them (a balance line or wading step counts too). */
  steps: number;
  /** Plants that made no sound (airborne, a cutscene, a mode with its own sound such as the squeeze crawl). */
  gated: number;
  /** Foley sounds started (steps plus landings, skids, climbs, ledges, gnaws, rustles). */
  sounds: number;
  /** Wall ms spent on them (performance.now), and the most one took. */
  ms: number;
  maxMs: number;
}

/**
 * The player's claw foley (P2B-015): picks the id (round robin over three variants) and the jitter, finds the surface
 * under a foot (a foley spot, the wet floor), emits `sfx:play` and keeps the probe's counters. The player decides when
 * (foot plants, landings, skids, climbs); this decides what.
 */
export class PlayerFoley {
  /** One picker for every player the game makes (a region load makes a new one): the round robin carries across. */
  readonly picker = PICKER;
  env: FoleyEnv | null = null;
  /** The planner's touch down count already handled. */
  seenDowns = 0;
  /** Sim seconds toward the next gnaw bite and squeeze rustle. */
  gnawT = 0;
  rustleT = 0;
  readonly stats: FoleyStats = { plants: 0, steps: 0, gated: 0, sounds: 0, ms: 0, maxMs: 0 };

  constructor(private readonly bus: () => EventBus<GameEvents> | null) {}

  /** True during a cutscene: no footsteps, no foley. */
  get muted(): boolean {
    return this.env?.muted?.() === true;
  }

  /**
   * The foley surface at a world point over a floor of `under` (a foley spot wins over the bare floor; wet near the floor in
   * rain, or `wetFloor`: P4-004, a wet tile collider, wet at any height).
   */
  surfaceAt(x: number, y: number, z: number, under: Surface, wetFloor = false): FoleySurface {
    const env = this.env;
    const spot = spotAt(env?.spots, x, z, under);
    if (spot) return spot.surface;
    const wet = wetFloor || env?.damp === true || (!!env && Math.abs(y - env.groundY) <= WET_FLOOR_BAND && env.wet());
    return foleySurface(under, wet);
  }

  /** Plays the next variant of a base (`<base>_a/b/c`) with the jitter; `t0` the wall time its work started (the probe). */
  play(base: string, pos: Vec3Tuple, gain: number, surface?: string, t0 = now()): void {
    this.emit(this.picker.pick(base), pos, gain, surface, t0);
  }

  /** Plays an id that has no variants (a roll, a hard landing) with the jitter. */
  emit(id: SfxId, pos: Vec3Tuple, gain: number, surface?: string, t0 = now()): void {
    const bus = this.bus();
    if (!bus) return;
    const j = this.picker.jitter();
    bus.emit('sfx:play', { id, pos, gain: gain * j.gain, rate: j.rate, ...(surface ? { surface } : {}) });
    this.lap(t0);
  }

  /** Adds the wall time since `t0` to the probe's counters. */
  private lap(t0: number): void {
    const ms = now() - t0;
    this.stats.sounds++;
    this.stats.ms += ms;
    if (ms > this.stats.maxMs) this.stats.maxMs = ms;
  }

  resetStats(): void {
    Object.assign(this.stats, { plants: 0, steps: 0, gated: 0, sounds: 0, ms: 0, maxMs: 0 });
  }
}

export const now = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);
