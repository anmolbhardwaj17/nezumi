/**
 * P4-070: the load watchdog (pure, no DOM). A load is a run of stages (`cover`, then the region loader's `region`, `world`,
 * ... reported through its progress calls). When one stage runs longer than `STALL_MS` of visible time, the watchdog reports
 * a stall once, so the loading screen can say what is loading and offer Retry (never a dead screen). A load that throws
 * is reported as an error (a stale page's missing chunk is told apart: `isChunkLoadError`).
 *
 * Only time the player could see counts: a tick gap over `MAX_TICK_MS` (a hidden tab, a sleeping laptop, a frozen
 * debugger) and time while `paused` (a chapter card over the screen, a debug hold for a shot) are not added.
 */

export const STALL_MS = 20_000;
export const MAX_TICK_MS = 1_500;

export interface LoadTrouble {
  kind: 'stall' | 'error';
  /** The stage it stopped at (`cover`, `region`, `world`, ... or `start` for a story flow that failed outside a load). */
  stage: string;
  region: string;
  title: string;
  /** Visible ms the stage had run when reported. */
  stageMs: number;
  /** The error's message (kind `error`). */
  error?: string;
  /** The error is a missing build chunk (the page is older than the files on the server): a reload fixes it. */
  chunk?: boolean;
}

interface Watch {
  region: string;
  title: string;
  stage: string;
  ms: number;
  last: number;
  reported: boolean;
}

export class LoadWatchdog {
  private cur: Watch | null = null;

  constructor(private readonly stallMs = STALL_MS) {}

  get active(): boolean {
    return this.cur !== null;
  }

  /** Visible ms the current stage has run (0 when nothing is watched). */
  get stageMs(): number {
    return this.cur?.ms ?? 0;
  }

  /** A load (or a cover before one) starts: its first stage. Replaces any watch already running. */
  begin(info: { region: string; title: string }, stage: string, now: number): void {
    this.cur = { region: info.region, title: info.title, stage, ms: 0, last: now, reported: false };
  }

  /** The load reached a stage (or reported progress inside one): that stage's clock starts again. */
  stage(name: string, now: number): void {
    const c = this.cur;
    if (!c) return;
    c.stage = name;
    c.ms = 0;
    c.last = now;
    c.reported = false;
  }

  end(): void {
    this.cur = null;
  }

  /** Advances the watch; returns the stall once when the current stage passes `stallMs` of visible, unpaused time. */
  tick(now: number, o: { hidden?: boolean; paused?: boolean } = {}): LoadTrouble | null {
    const c = this.cur;
    if (!c) return null;
    const dt = now - c.last;
    c.last = now;
    if (!o.hidden && !o.paused && dt > 0 && dt <= MAX_TICK_MS) c.ms += dt;
    if (c.reported || c.ms < this.stallMs) return null;
    c.reported = true;
    return { kind: 'stall', stage: c.stage, region: c.region, title: c.title, stageMs: Math.round(c.ms) };
  }

  /** What failed, for an error thrown by the watched load. */
  error(e: unknown, fallback: { region: string; title: string }): LoadTrouble {
    const c = this.cur;
    return {
      kind: 'error',
      stage: c?.stage ?? 'start',
      region: c?.region ?? fallback.region,
      title: c?.title ?? fallback.title,
      stageMs: Math.round(c?.ms ?? 0),
      error: errorText(e),
      chunk: isChunkLoadError(e),
    };
  }

  describe(): Record<string, unknown> | null {
    const c = this.cur;
    return c ? { region: c.region, title: c.title, stage: c.stage, stageMs: Math.round(c.ms), reported: c.reported } : null;
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return typeof e === 'string' ? e : String(e);
}

/**
 * A build chunk the page asked for is not on the server (the game was rebuilt or redeployed while this page ran: Chrome,
 * Firefox and Safari word it differently; Vite's own preload error too). A reload loads the new build.
 */
export function isChunkLoadError(e: unknown): boolean {
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk [\w-]+ failed|ChunkLoadError/i.test(errorText(e));
}

/** Plain words for a stage on the stuck panel. */
export function stageLabel(stage: string): string {
  switch (stage) {
    case 'cover':
    case 'start':
      return 'getting ready';
    case 'region':
      return 'loading the place';
    case 'build':
      return 'building the place';
    case 'compile':
      return 'preparing the scene';
    case 'world':
      return 'setting up the world';
    case 'ready':
      return 'finishing';
    default:
      return stage.replace(/[_-]+/g, ' ');
  }
}
