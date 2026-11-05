import type { EventBus, GameEvents } from '../core/events';

/**
 * Haru's reaction barks (P6-003, feel audit item 7): a short line of his own at a moment that earned one. The lines live in
 * `src/data/dialogue/HARU.json` as `HARU_bark_haru_<reaction>` with numbered takes, and go through the bark path
 * (`escort:bark`, `BarkSystem.escortBark`), so a bark never talks over a story line and its takes rotate.
 *
 * At most one every `gap` seconds of sim time, and the same reaction not again for `again` seconds. Only in a mission and
 * never under a cutscene.
 */
export const HARU_BARK = {
  gap: 20,
  again: 90,
  /** A fall this long (m) earns a line (a roll is at about 1 m, the knockout far above). */
  longFall: 1.5,
} as const;

export const HARU_REACTIONS = ['near_miss', 'long_fall', 'cold_water', 'fight_won', 'perfect_dodge'] as const;
export type HaruReaction = (typeof HARU_REACTIONS)[number];

export const HARU_BARK_PREFIX = 'HARU';

/** A human stopped looking for something and went back: the meter fell from investigating to calm. */
export const isNearMiss = (e: { from: string; to: string }): boolean => (e.from === 'investigate' || e.from === 'search') && e.to === 'return';

export interface HaruBarkDeps {
  /** The sim clock (s). */
  now: () => number;
  /** A mission is running. */
  active: () => boolean;
}

export class HaruBarks {
  private readonly off: Array<() => void>;
  private last = -Infinity;
  private readonly lastOf = new Map<HaruReaction, number>();
  private cutscene = false;

  constructor(private readonly bus: EventBus<GameEvents>, private readonly deps: HaruBarkDeps) {
    this.off = [
      bus.on('cutscene:start', () => {
        this.cutscene = true;
      }),
      bus.on('cutscene:end', () => {
        this.cutscene = false;
      }),
      bus.on('ai:state', (e) => {
        if (isNearMiss(e)) this.react('near_miss');
      }),
      bus.on('player:land', (e) => {
        if (e.height >= HARU_BARK.longFall && e.surface !== 'water') this.react('long_fall');
      }),
      bus.on('player:swim', (e) => {
        if (e.swimming && e.reason === 'swim_in') this.react('cold_water');
      }),
      bus.on('fight:end', (e) => {
        if (e.outcome === 'won') this.react('fight_won');
      }),
      bus.on('player:combat', (e) => {
        if (e.act === 'dodge' && e.phase === 'perfect') this.react('perfect_dodge');
      }),
    ];
  }

  /** Says the reaction if the gaps allow it. True when it was asked for. */
  react(r: HaruReaction): boolean {
    if (this.cutscene || !this.deps.active()) return false;
    const t = this.deps.now();
    if (t - this.last < HARU_BARK.gap || t - (this.lastOf.get(r) ?? -Infinity) < HARU_BARK.again) return false;
    this.last = t;
    this.lastOf.set(r, t);
    this.bus.emit('escort:bark', { id: 'haru', who: 'haru', state: r, prefix: HARU_BARK_PREFIX });
    return true;
  }

  dispose(): void {
    for (const f of this.off) f();
  }
}
