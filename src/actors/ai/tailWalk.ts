import type { Vec3Tuple } from '../../core/events';
import { LookBackClock, TAIL, lookBackSeed, type LookPhase } from '../../systems/tail';
import type { AiState } from './brain';
import type { TailSpec } from './spawn';
import { THRESHOLDS } from './tuning';

/**
 * P4-013: what a tailed man (`HumanSpawn.tail`, Mori in M27) is doing, apart from his body: his walk along the route once,
 * the look-back schedule (`systems/tail.ts` `LookBackClock`) and how aware of the rat he is. Pure (the guard does the moving).
 *
 * Awareness comes from his detection meter with a little hysteresis: suspicious at 0.3, investigating at 0.6, alert at 1 (the
 * tail's fail "Seen"); calm again under 0.2. While aware he stops and faces where he last saw or heard something, and the
 * look-back schedule holds; calm again, he walks on.
 */
export type TailAware = 'calm' | 'suspicious' | 'investigate' | 'alert';

/** Meter under which an aware tailed man calms down again. */
export const TAIL_CALM_BELOW = 0.2;

/** Next awareness from the meter and the current one (alert sticks: it is a fail). */
export function nextAware(meter: number, now: TailAware): TailAware {
  if (now === 'alert') return 'alert';
  if (meter >= THRESHOLDS.alert) return 'alert';
  if (meter >= THRESHOLDS.investigating) return 'investigate';
  if (meter >= THRESHOLDS.suspicious) return now === 'investigate' ? 'investigate' : 'suspicious';
  if (now !== 'calm' && meter >= TAIL_CALM_BELOW) return now;
  return 'calm';
}

export class TailWalk {
  readonly clock: LookBackClock;
  /** The route point he walks to now (he starts at the first). */
  next = 1;
  ended = false;
  aware: TailAware = 'calm';
  /** The yaw he looks back along in a look (set when the look starts). */
  lookYaw: number | null = null;
  /** Which shoulder he turns his head over in the tell (+1 left, -1 right), per look. */
  tellSide = 1;

  constructor(
    readonly id: string,
    readonly route: readonly Vec3Tuple[],
    readonly spec: TailSpec,
  ) {
    this.clock = new LookBackClock(spec.seed ? lookBackSeed(spec.seed) : lookBackSeed(id), spec.lookBack ?? {});
  }

  get phase(): LookPhase {
    return this.clock.phase;
  }

  /** The point he walks to, or null once he reached the last one. */
  get goal(): Vec3Tuple | null {
    return this.ended ? null : (this.route[this.next] ?? null);
  }

  /** He reached the point he walked to: on to the next one; true when that was the last. */
  arrive(): boolean {
    if (this.ended) return false;
    this.next++;
    if (this.next >= this.route.length) {
      this.ended = true;
      return true;
    }
    return false;
  }

  /** The state his HUD eye, barks and cone show. */
  get aiState(): AiState {
    if (this.aware === 'alert') return 'alert';
    if (this.aware === 'investigate') return 'investigate';
    if (this.aware === 'suspicious') return 'suspicious';
    return this.ended ? 'idle' : 'patrol';
  }

  /** Walking speed factor now: slowing through the tell, stopped in a look. */
  get pace(): number {
    if (this.clock.phase === 'tell') return 1 + (TAIL.lookBack.tellSpeed - 1) * this.clock.tellAmount;
    return 1;
  }

  /** The head turn of the tell (rad, + left), eased in over its second. */
  get headTurn(): number {
    const t = this.clock.tellAmount;
    const k = t * t * (3 - 2 * t);
    return this.tellSide * TAIL.lookBack.tellHead * k;
  }
}
