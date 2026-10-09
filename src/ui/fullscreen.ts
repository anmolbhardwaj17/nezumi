/**
 * Fullscreen on every device (P2-075, decisions.md 2026-10-08 "Landscape on phones and tablets, fullscreen everywhere").
 * The standard Fullscreen API with the webkit prefix (Safari), on the whole page (`documentElement`) so the canvas, the
 * HUD and the menus all come along. Entering also asks for a landscape lock where the browser allows it (phones).
 *
 * Browsers only allow entering from a user gesture (a click, a key press; NOT a gamepad button in Chrome or Safari), so
 * `enter()` checks `navigator.userActivation` first and returns false instead of letting the call fail with a console
 * error. iPhone Safari has no element fullscreen at all: `supported` is false there and the title shows the home screen tip.
 */
export interface FullscreenTarget {
  requestFullscreen?(opts?: { navigationUI?: string }): Promise<void> | void;
  webkitRequestFullscreen?(): Promise<void> | void;
}
export interface FullscreenDoc {
  readonly fullscreenElement?: Element | null;
  readonly webkitFullscreenElement?: Element | null;
  readonly fullscreenEnabled?: boolean;
  readonly webkitFullscreenEnabled?: boolean;
  exitFullscreen?(): Promise<void> | void;
  webkitExitFullscreen?(): Promise<void> | void;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}
export interface FullscreenEnv {
  /** navigator.userActivation.isActive, or null when the browser does not say (then the request is just tried). */
  userActive(): boolean | null;
  /** screen.orientation.lock('landscape'), where it exists. */
  lockLandscape?(): Promise<unknown> | void;
}

const quiet = (r: unknown): Promise<boolean> =>
  r && typeof (r as Promise<unknown>).then === 'function'
    ? (r as Promise<unknown>).then(
        () => true,
        () => false,
      )
    : Promise.resolve(true);

export class FullscreenController {
  /** Why the last enter or exit did nothing ('gesture', 'unsupported', 'rejected'), or null. For the debug state. */
  lastRefusal: string | null = null;
  private listeners = new Set<(on: boolean) => void>();
  private readonly onChange = (): void => {
    const on = this.active;
    for (const fn of [...this.listeners]) fn(on);
  };

  constructor(
    private readonly doc: FullscreenDoc,
    private readonly target: FullscreenTarget,
    private readonly env: FullscreenEnv,
  ) {
    doc.addEventListener('fullscreenchange', this.onChange);
    doc.addEventListener('webkitfullscreenchange', this.onChange);
  }

  get supported(): boolean {
    const t = this.target;
    const can = typeof t.requestFullscreen === 'function' || typeof t.webkitRequestFullscreen === 'function';
    const enabled = this.doc.fullscreenEnabled ?? this.doc.webkitFullscreenEnabled ?? true;
    return can && enabled !== false;
  }

  get active(): boolean {
    return (this.doc.fullscreenElement ?? this.doc.webkitFullscreenElement ?? null) !== null;
  }

  /** Enters fullscreen. Resolves true when the browser accepted (the change event follows). */
  enter(): Promise<boolean> {
    if (this.active) return Promise.resolve(true);
    if (!this.supported) {
      this.lastRefusal = 'unsupported';
      return Promise.resolve(false);
    }
    if (this.env.userActive() === false) {
      this.lastRefusal = 'gesture';
      return Promise.resolve(false);
    }
    this.lastRefusal = null;
    let r: unknown;
    try {
      r = typeof this.target.requestFullscreen === 'function' ? this.target.requestFullscreen({ navigationUI: 'hide' }) : this.target.webkitRequestFullscreen?.();
    } catch {
      this.lastRefusal = 'rejected';
      return Promise.resolve(false);
    }
    return quiet(r).then((ok) => {
      if (!ok) this.lastRefusal = 'rejected';
      else void quiet(this.env.lockLandscape?.()); // phones: landscape only (refused on desktop, that is fine)
      return ok;
    });
  }

  exit(): Promise<boolean> {
    if (!this.active) return Promise.resolve(true);
    let r: unknown;
    try {
      r = typeof this.doc.exitFullscreen === 'function' ? this.doc.exitFullscreen() : this.doc.webkitExitFullscreen?.();
    } catch {
      return Promise.resolve(false);
    }
    return quiet(r);
  }

  set(on: boolean): Promise<boolean> {
    return on ? this.enter() : this.exit();
  }

  toggle(): Promise<boolean> {
    return this.set(!this.active);
  }

  /** Called with the new state after every enter or exit (also Escape or the browser's own button). */
  subscribe(fn: (on: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  dispose(): void {
    this.doc.removeEventListener('fullscreenchange', this.onChange);
    this.doc.removeEventListener('webkitfullscreenchange', this.onChange);
    this.listeners.clear();
  }
}

/** The controller for this page. */
export function browserFullscreen(): FullscreenController {
  const nav = navigator as Navigator & { userActivation?: { isActive: boolean } };
  const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  return new FullscreenController(document as unknown as FullscreenDoc, document.documentElement as unknown as FullscreenTarget, {
    userActive: () => (nav.userActivation ? nav.userActivation.isActive : null),
    lockLandscape: () => (orientation && typeof orientation.lock === 'function' ? orientation.lock('landscape') : undefined),
  });
}
