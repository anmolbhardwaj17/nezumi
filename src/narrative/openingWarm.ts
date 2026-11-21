/**
 * P7-397: the opening's first place (CH1_intro's shotengai) built and warmed while the title shows on a fresh save, so
 * New Game's loading screen takes the ready region (a short swap) instead of the cold first build (about 4 s alone).
 * It is the cutscene look ahead (`RegionRuntime.preloadAhead`, P7-258) started from the title: the same GPU memory check
 * picks the level or none, and at the title no other region is resident, so it needs no more memory than New Game's own
 * load (a Low preset on a device with 4 GB or less gets none). New Game waits for a warm under way (never two builds of
 * one region at once). Automated pages warm only with `titlewarm=1`; `titlewarm=0` turns it off on a normal page.
 */

/** Wall ms the title shows before the warm starts (its fade in and first frames are left alone). */
export const OPENING_WARM_DELAY_MS = 1200;
/**
 * P7-399: New Game waits for a warm under way as long as it makes progress: it is the same work the load would do, partly
 * done, so waiting is never slower than a cold load. It gives up only on a stall: no progress beat for this long (ms). The
 * longest silent waits inside a warm are capped at 4 s (the shape workers) and 3 s (texture files), so 6 s is a real stall.
 */
export const OPENING_WARM_STALL_MS = 6000;
/** P7-399: with no progress signal, the cap on the wait (ms; a cold first load is about 4 s alone, 7 to 10 s under load). */
export const OPENING_WARM_WAIT_MS = 22000;
/** How often `take` looks at the progress beat (ms). */
export const OPENING_WARM_POLL_MS = 250;

export type OpeningWarmState = 'off' | 'waiting' | 'warming' | 'ready' | 'none' | 'used' | 'dropped';

/** Pure: whether the title warms the opening's first place. */
export function openingWarmWanted(o: { automated: boolean; query: string | null; hasProgress: boolean; introDue: boolean }): boolean {
  if (o.query === '0') return false;
  if (o.automated && o.query !== '1') return false;
  // A save with progress opens on Continue (somewhere else): only a fresh save's New Game is known to start here.
  return !o.hasProgress && o.introDue;
}

export interface OpeningWarm {
  /** Starts the warm after the delay, if wanted (`region` resolves the place; `go` says whether the title is still up). */
  start(region: () => Promise<string | null>, go: () => boolean): void;
  /** New Game: waits for a warm under way (to a stall only), then marks it used. True when a ready region is waiting. */
  take(): Promise<boolean>;
  /** The title was left another way, or the preset changed: what was built goes. */
  drop(): void;
  describe(): {
    state: OpeningWarmState;
    region: string | null;
    ms: number | null;
    waitedMs: number | null;
  };
}

export function createOpeningWarm(deps: {
  wanted: () => boolean;
  preload: (region: string) => Promise<boolean>;
  dropAhead: () => void;
  wait: (ms: number) => Promise<void>;
  now: () => number;
  /** P7-399: a beat that moves on while the warm does work (`RegionRuntime.workBeat`); absent: the plain cap. */
  progress?: () => number;
  /** P7-399: the warm is nearly done (its region is built, only the warm up is left): never dropped, even on a stall. */
  nearlyDone?: () => boolean;
  /** P7-399: the page cannot run the warm now (a hidden tab: no frames): that time never counts toward a stall or the cap. */
  idle?: () => boolean;
}): OpeningWarm {
  let state: OpeningWarmState = 'off';
  let region: string | null = null;
  let job: Promise<boolean> | null = null;
  let t0 = 0;
  let ms: number | null = null;
  let waitedMs: number | null = null;
  return {
    start(resolveRegion, go) {
      if (state !== 'off' || !deps.wanted()) return;
      state = 'waiting';
      job = (async () => {
        await deps.wait(OPENING_WARM_DELAY_MS);
        if (state !== 'waiting' || !go()) {
          if (state === 'waiting') state = 'none';
          return false;
        }
        region = await resolveRegion();
        if (!region || state !== 'waiting' || !go()) {
          if (state === 'waiting') state = 'none';
          return false;
        }
        state = 'warming';
        t0 = deps.now();
        const ok = await deps.preload(region).catch(() => false);
        ms = Math.round(deps.now() - t0);
        if (state === 'warming') state = ok ? 'ready' : 'none';
        return ok;
      })();
    },
    async take() {
      if (!job) return false;
      if (state === 'waiting') {
        // Not started yet: New Game loads it itself (the job sees the state and stops).
        state = 'none';
        job = null;
        return false;
      }
      const t = deps.now();
      const running = job;
      let settled: boolean | null = null;
      void running.then((v) => (settled = v));
      // P7-399: wait while it makes progress; give up only on a stall (no beat for OPENING_WARM_STALL_MS of live time), or
      // with no progress signal after OPENING_WARM_WAIT_MS. A warm that is nearly done is waited for to its end.
      let beat = deps.progress?.() ?? 0;
      let quiet = 0; // live ms since the last beat (or since the wait began, with no progress signal)
      let prev = t;
      let stalled = false;
      while (settled === null) {
        await Promise.race([running, deps.wait(OPENING_WARM_POLL_MS)]);
        if (settled !== null) break;
        const now = deps.now();
        const step = now - prev;
        prev = now;
        if (deps.idle?.()) continue;
        const b = deps.progress?.();
        if (b !== undefined && b !== beat) {
          beat = b;
          quiet = 0;
        } else quiet += step;
        if (quiet >= (deps.progress ? OPENING_WARM_STALL_MS : OPENING_WARM_WAIT_MS) && !deps.nearlyDone?.()) {
          stalled = true;
          break;
        }
      }
      waitedMs = Math.round(deps.now() - t);
      job = null;
      if (stalled) {
        // Stalled: what it built goes, so the load never shares a region with a build still running.
        state = 'dropped';
        deps.dropAhead();
        return false;
      }
      const ok: boolean = settled ?? false;
      if (state === 'ready' || state === 'warming') state = ok ? 'used' : 'none';
      return ok;
    },
    drop() {
      if (state === 'off' || state === 'used' || state === 'dropped' || state === 'none') return;
      state = 'dropped';
      job = null;
      deps.dropAhead();
    },
    describe() {
      return { state, region, ms, waitedMs };
    },
  };
}
