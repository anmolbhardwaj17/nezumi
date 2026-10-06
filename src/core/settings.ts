/**
 * Player settings model. Pure data plus a small store that persists to localStorage (always inside try/catch, it can
 * throw in private windows). The P1-008 settings UI edits this; gameplay reads it. Only the camera block exists so far.
 */
export interface CameraSettings {
  /** Multiplier on look input (mouse and stick), 0.2 to 3. 1 is the default feel. */
  sensitivity: number;
  /** Flip horizontal look. */
  invertX: boolean;
  /** Flip vertical look (default false: mouse down looks down). */
  invertY: boolean;
}

export interface Settings {
  version: 1;
  camera: CameraSettings;
}

export const SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;
export const SETTINGS_KEY = 'nezumi.settings';

export const defaultSettings = (): Settings => ({
  version: 1,
  camera: { sensitivity: 1, invertX: false, invertY: false },
});

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Cleans an unknown value (old save, hand edited JSON) into a valid Settings; unknown or bad fields fall back to defaults. */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const cam = (raw as { camera?: unknown }).camera;
  if (typeof cam === 'object' && cam !== null) {
    const c = cam as Record<string, unknown>;
    if (typeof c['sensitivity'] === 'number' && Number.isFinite(c['sensitivity'])) {
      d.camera.sensitivity = clamp(c['sensitivity'], SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max);
    }
    if (typeof c['invertX'] === 'boolean') d.camera.invertX = c['invertX'];
    if (typeof c['invertY'] === 'boolean') d.camera.invertY = c['invertY'];
  }
  return d;
}

/** Converts a look-axis sample (radians: +x looks right, +y looks down) into camera yaw and pitch deltas. */
export function lookDelta(look: { x: number; y: number }, cam: CameraSettings): { dyaw: number; dpitch: number } {
  const s = cam.sensitivity;
  return {
    // Yaw grows toward the rat's left (yaw 0 faces +z), so looking right lowers it.
    dyaw: -look.x * s * (cam.invertX ? -1 : 1),
    // Positive pitch lifts the camera (looking down at the rat): mouse down lifts it unless inverted.
    dpitch: look.y * s * (cam.invertY ? -1 : 1),
  };
}

export class SettingsStore {
  private value: Settings = defaultSettings();
  private readonly listeners = new Set<(s: Settings) => void>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = null) {}

  /** Reads saved settings; safe to call when storage is missing or throws. */
  load(): Settings {
    try {
      const txt = this.storage?.getItem(SETTINGS_KEY);
      if (txt) this.value = normalizeSettings(JSON.parse(txt));
    } catch {
      this.value = defaultSettings();
    }
    return this.get();
  }

  get(): Settings {
    return { version: 1, camera: { ...this.value.camera } };
  }

  /** Current camera block without copying; callers must not mutate it. */
  get camera(): Readonly<CameraSettings> {
    return this.value.camera;
  }

  setCamera(patch: Partial<CameraSettings>): Settings {
    this.value = normalizeSettings({ camera: { ...this.value.camera, ...patch } });
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* storage blocked, keep the in-memory value */
    }
    for (const fn of [...this.listeners]) fn(this.get());
    return this.get();
  }

  subscribe(fn: (s: Settings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Shared store for the running game. */
export const settings = new SettingsStore(browserStorage());
