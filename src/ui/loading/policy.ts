/**
 * When the loading screen shows and how long it may stay (P2-112). Pure, unit tested.
 *
 * A region load blocks the main thread for most of its time (building meshes, the navmesh, compiling shaders), so the
 * screen cannot appear in the middle of one: it has to be up before the load starts. The decision is made from what the
 * game has measured this session: the first load of a region is cold (module import, textures, shader compiles: den 1.6 s,
 * test_room 0.55 s on an M2 Pro), later ones are warm (den 0.32 s, test_room 0.07 s). A region never loaded is predicted
 * long; a region loaded once is predicted at a quarter of that cold time; after that the last warm time counts. A load
 * predicted under 250 ms shows no screen; one that still runs past 250 ms shows it at its next progress step.
 */
export const SHOW_AFTER_MS = 250;
/**
 * A checkpoint reload under the caught flow's black fade (P2-113, a "quiet" load): the black already covers it, so the
 * screen shows only when the load is truly slow: never loaded (cold), predicted at this or more, or still running past it.
 */
export const QUIET_SHOW_AFTER_MS = 1500;
/** A warm load takes about this share of the region's first (cold) load. */
export const WARM_SHARE = 0.25;
/** The screen never adds more than this to a load (its fade in, progress repaints and a reading hold together). */
export const MAX_ADDED_MS = 600;
/** It may hold for reading only when the load itself already took longer than this. */
export const HOLD_ONLY_AFTER_MS = 1000;
/** Fade of the screen in over the old picture and out over the new one (the fade out runs while the player plays). */
export const FADE_IN_MS = 180;
export const FADE_OUT_MS = 320;

/** The loading screen's phase (loadingScreen.ts). */
export type LoadingPhase = 'hidden' | 'in' | 'up' | 'out';
/**
 * P3-042: whether the screen stands between the player and the game. Only while it fades in or is up (a load runs); its
 * fade out plays over the started game, so the pause (and anything the player may do in play) must work then. Refusing
 * the pause for the whole fade out swallowed an Escape pressed over a cutscene that a slow load had just started.
 */
export function loadingCoversPlay(phase: LoadingPhase): boolean {
  return phase === 'in' || phase === 'up';
}

export class LoadEstimator {
  private readonly cold = new Map<string, number>();
  private readonly warm = new Map<string, number>();

  /** Expected ms for the next load of `region`; null when it was never loaded (a cold load: always long). */
  estimate(region: string): number | null {
    const w = this.warm.get(region);
    if (w !== undefined) return w;
    const c = this.cold.get(region);
    return c === undefined ? null : c * WARM_SHARE;
  }

  /** True when the screen should be up before this load starts. */
  showsUpfront(region: string): boolean {
    return this.showsUpfrontFor(this.estimate(region));
  }

  /** The same decision for an estimate already taken (null: never loaded); `quiet` loads use QUIET_SHOW_AFTER_MS. */
  showsUpfrontFor(estimateMs: number | null, quiet = false): boolean {
    return estimateMs === null || estimateMs >= (quiet ? QUIET_SHOW_AFTER_MS : SHOW_AFTER_MS);
  }

  /**
   * P5-040: whether a quiet checkpoint reload shows the screen before it starts. Only a measured warm load of the region
   * at QUIET_SHOW_AFTER_MS or more (or a region never loaded) predicts it slow: the share of a cold load does not. The
   * region was just in play (its modules, textures and programs are there), and a cold load stretched by a busy machine
   * predicted 2.4 s for kitchen reloads of 0.42 to 0.48 s, so the screen came up over the black for nothing. A reload that
   * really runs long still cuts the screen in at QUIET_SHOW_AFTER_MS.
   */
  showsUpfrontQuiet(region: string): boolean {
    const w = this.warm.get(region);
    if (w !== undefined) return w >= QUIET_SHOW_AFTER_MS;
    return !this.cold.has(region);
  }

  record(region: string, ms: number): void {
    if (this.cold.has(region)) this.warm.set(region, ms);
    else this.cold.set(region, ms);
  }
}

/** Reading time for a tip: 1.1 s plus 0.06 s per word. */
export function readMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return 1100 + 60 * words;
}

/**
 * P4-071: a story change of place (results Next, Back to den, Play again, Ginko's Start, Continue) always shows the loading
 * screen with the destination's name and a tip, and keeps it up at least this long (fade in included) so it reads as a
 * place card, not a flash. Still within MAX_ADDED_MS.
 */
export const STORY_MIN_VISIBLE_MS = 1100;

/**
 * P7-175: how a story change of place is covered. `screen`: the loading screen with the destination's name, its chapter
 * and a tip. `dip`: the destination is the region already loaded (a same region mission, a Retry where the rat stands), so
 * no loading screen, only a short black dip over its reload (the screen still cuts in if that reload runs long). `none`:
 * not a story change and the load is predicted quick. `force` (a chapter start, a card that must hand over to the screen)
 * always shows the screen.
 */
export type StoryCover = 'screen' | 'dip' | 'none';
export function storyCover(o: { region: string; resident: string | null; story?: boolean; force?: boolean; predictedSlow: boolean }): StoryCover {
  if (o.force) return 'screen';
  if (o.story) return o.resident !== null && o.resident === o.region ? 'dip' : 'screen';
  return o.predictedSlow ? 'screen' : 'none';
}
/** P7-175: the black dip's fade in before the reload and its fade out over the new picture. */
export const DIP_IN_MS = 160;
export const DIP_OUT_MS = 240;

/**
 * How long the screen stays after the region is ready. Never for a load of 1 s or less; otherwise until the tip has been
 * up its reading time, capped so fade in, repaints and the hold together stay within MAX_ADDED_MS. Never for a quiet
 * checkpoint reload (P2B-101): the player is waiting to retry and must have control within 2 s of the catch. P4-071: a story
 * change (`minVisibleMs`) holds until the screen has been up that long, under the same cap.
 */
export function holdMs(o: { loadMs: number; visibleMs: number; tip: string | null; spentMs: number; quiet?: boolean; minVisibleMs?: number }): number {
  if (o.quiet) return 0;
  let want = o.loadMs > HOLD_ONLY_AFTER_MS && o.tip ? readMs(o.tip) - o.visibleMs : 0;
  if (o.minVisibleMs) want = Math.max(want, o.minVisibleMs - o.visibleMs);
  return Math.max(0, Math.min(want, MAX_ADDED_MS - o.spentMs));
}

/**
 * P7-194: the drawn loading bar keeps moving between the loader's progress reports. It catches up to a report quickly
 * (`BAR_CATCH_MS` time constant) and then creeps on toward a cap a share of the way to full (`BAR_CREEP_SHARE` of what is
 * left, never past `BAR_CREEP_MAX`), slower and slower, so a long stage still shows life without ever reaching the end
 * before the load does. It never moves back. A report of 1 (ready) eases to exactly full.
 */
export const BAR_CATCH_MS = 90;
/** The last step (ready) is caught faster: the bar is full about 0.25 s after the load ends, before the screen fades. */
export const BAR_READY_MS = 45;
export const BAR_CREEP_MS = 1400;
export const BAR_CREEP_SHARE = 0.4;
export const BAR_CREEP_MAX = 0.96;
export function barStep(drawn: number, reported: number, dtMs: number): number {
  const r = Math.min(1, Math.max(0, reported));
  const d = Math.min(1, Math.max(0, drawn));
  const dt = Math.max(0, dtMs);
  if (r >= 1) {
    const next = d + (1 - d) * (1 - Math.exp(-dt / BAR_READY_MS));
    return 1 - next < 0.002 ? 1 : next;
  }
  if (d < r) {
    const next = d + (r - d) * (1 - Math.exp(-dt / BAR_CATCH_MS));
    return r - next < 0.002 ? r : next;
  }
  const cap = Math.min(BAR_CREEP_MAX, r + (1 - r) * BAR_CREEP_SHARE);
  if (d >= cap) return d;
  return d + (cap - d) * (1 - Math.exp(-dt / BAR_CREEP_MS));
}

/**
 * P7-194: the bar's own record of one show: when its drawn width last changed and the longest wait between changes, from
 * the show to the first full frame (the load). A main thread task stops the bar, so a long gap is a stall the player saw.
 */
export interface BarTrace {
  shownAt: number;
  /** Changes of the drawn width seen (one per frame at most). */
  updates: number;
  lastAt: number;
  maxGapMs: number;
  /** Gaps over 300 ms, in ms (the most kept: 20). */
  over300: number[];
  /** performance.now() of the first frame drawn full, null while the load runs. */
  fullAt: number | null;
}
export const BAR_GAP_LIMIT_MS = 300;
export function barTraceStart(now: number): BarTrace {
  return { shownAt: now, updates: 0, lastAt: now, maxGapMs: 0, over300: [], fullAt: null };
}
/** Notes a frame where the drawn width changed (`full`: it is now full); nothing after the first full frame counts. */
export function barTraceNote(t: BarTrace, now: number, full: boolean): void {
  if (t.fullAt !== null) return;
  const gap = now - t.lastAt;
  t.updates++;
  t.lastAt = now;
  if (gap > t.maxGapMs) t.maxGapMs = gap;
  if (gap > BAR_GAP_LIMIT_MS && t.over300.length < 20) t.over300.push(Math.round(gap));
  if (full) t.fullAt = now;
}
