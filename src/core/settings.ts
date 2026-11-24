import { DEFAULT_MOVE_PRESET, isMovePresetName, type MovePresetName } from '../actors/player/movePresets';
import { probeGpu, weakGpu } from '../render/gpuProbe';

/**
 * Player settings model. Pure data plus a small store that persists to localStorage (always inside try/catch, it can
 * throw in private windows). The settings UI (src/ui/menu) edits this; gameplay, audio and render read it through
 * `applySettings` (src/ui/settingsApply.ts). Control rebinding is stored separately (`bindingStore`).
 */
export interface CameraSettings {
  /** Multiplier on look input (mouse and stick), 0.2 to 3. 1 is the default feel. */
  sensitivity: number;
  /** Flip horizontal look. */
  invertX: boolean;
  /** Flip vertical look (default false: mouse down looks down). */
  invertY: boolean;
  /** Auto follow (P2-059, Anmol 2026-10-09): the camera swings behind the moving rat after 1.5 s without look input. */
  follow: CameraFollowMode;
  /**
   * P7-237 (Anmol 2026-11-13: more context around the rat): the follow camera's walk arm, Near 0.7 m (default) or Far
   * 0.85 m. The rig scales its walk, sneak and sprint arms by `cameraArmScale`; hides, squeezes, tubes and shots keep theirs.
   */
  distance: CameraDistance;
}

export type CameraFollowMode = 'off' | 'gentle' | 'strong';
export const CAMERA_FOLLOW_MODES: readonly CameraFollowMode[] = ['off', 'gentle', 'strong'];
export type CameraDistance = 'near' | 'far';
export const CAMERA_DISTANCES: readonly CameraDistance[] = ['near', 'far'];
/** P7-237: the walk arm (m) of each Camera distance; the default Near is `CAMERA.distance.walk`. */
export const CAMERA_DISTANCE_ARM: Readonly<Record<CameraDistance, number>> = { near: 0.7, far: 0.85 };
/** P7-237: the scale on the follow camera's free arms (walk, sneak, sprint) for a Camera distance. */
export function cameraArmScale(d: CameraDistance | undefined): number {
  return d === 'far' ? CAMERA_DISTANCE_ARM.far / CAMERA_DISTANCE_ARM.near : 1;
}

export type QualityName = 'low' | 'medium' | 'high';
export type SubtitleSize = 'small' | 'medium' | 'large';
/** P7-196: the UI text size in percent (HUD, subtitles, menus). */
export type TextScale = 100 | 125 | 150;

export interface AudioSettings {
  /** Linear volumes 0..1. */
  master: number;
  music: number;
  sfx: number;
  voice: number;
  /** P6-001: the procedural chatter of lines with no voice file (under master, apart from Voice). Older files load with 0.7. */
  chatter: number;
  /** Region ambience loops (P2B-012). Files older than version 4 have none: they load with the default 0.7. */
  ambience: number;
}

/** P6-002: Full keeps every step's text and hint up, Smart shows the goal and brings the method when it helps, Off shows no hints. */
export type HintsMode = 'full' | 'smart' | 'off';

export interface AccessSettings {
  /** P6-030: the tail hold's grip is a press on, a press off, not a button held down for 12 s. */
  lineHoldToggle: boolean;
  subtitles: boolean;
  subtitleSize: SubtitleSize;
  /**
   * P7-196: the UI text size (100, 125 or 150 percent) for the HUD, the subtitles and the menus (`data-ui-text` on the root
   * element, `--ui-text-k` in styles.css; the HUD's JS boxes read `hudTextScale` in src/ui/hud/layout.ts). Files before it load 100.
   */
  textScale: TextScale;
  /** Storm lightning flashes (off for photosensitive players). */
  lightning: boolean;
  /** Camera shake on hard landings (P2-058; off for motion sensitive players). */
  cameraShake: boolean;
  /**
   * P7-111: no hit stop and no slow motion on a fight hit or a perfect dodge (the world never holds or slows). P7-196: the
   * umbrella: also no camera shake, no screen flashes (lightning, flickers), no lens drops and cuts in place of slow fades
   * (`motionReduced` in src/core/motion.ts). Files before it load off.
   */
  reduceMotion: boolean;
  /** The world-space objective marker. */
  objectiveMarker: boolean;
  /** P6-002: how much the objective card teaches (`src/missions/runtime/stepHints.ts`). Older files load with 'smart'. */
  hints: HintsMode;
  /** Detection eyes in the blue to orange set with a shape per state (open, half, bar, burst) instead of yellow, orange and red. */
  colorblind: boolean;
  /**
   * P2B-025: raindrops forming and sliding on the camera lens in heavy rain and storm. Off on Low (no post effects) and
   * under the reduced motion preference whatever this says (`cameraRaindropsOn`). Files older than version 5 load with on.
   */
  cameraRaindrops: boolean;
}

export interface ControlSettings {
  /** Sneak toggles on each press instead of being held. */
  toggleSneak: boolean;
  /** Controller rumble for stomps, landings, detection and hits (P2-075). */
  rumble: boolean;
  /** Rumble strength 0 to 1 (scales every effect). */
  rumbleStrength: number;
  /** Movement feel (P2-101, TECH.md "Movement presets"): Weighty, Balanced or Snappy, live on the next sim step. */
  movementFeel: MovePresetName;
  /**
   * True once the player picked a movement feel on the Controls page (P2-106). A file that never picked one follows the
   * code default (Weighty), so changing any other setting never pins the default of the day.
   */
  movementFeelPicked: boolean;
}

/** P7-171: the Gameplay page. */
export interface GameplaySettings {
  /** After three fails in a row at one checkpoint the retry card offers "Skip this part" (on by default; files without it load on). */
  offerSkip: boolean;
}

export interface DisplaySettings {
  /** Play fullscreen (P2-075). Kept in sync with the real state: leaving fullscreen with Escape turns it off. */
  fullscreen: boolean;
}

export interface Settings {
  /** 3 (P2-106): `controls.movementFeelPicked`. 4 (P2B-012): `audio.ambience`. 5 (P2B-025): `access.cameraRaindrops`. */
  version: 5;
  camera: CameraSettings;
  audio: AudioSettings;
  graphics: { quality: QualityName };
  access: AccessSettings;
  controls: ControlSettings;
  display: DisplaySettings;
  gameplay: GameplaySettings;
}

export const SENSITIVITY_RANGE = { min: 0.2, max: 3 } as const;
export const SETTINGS_KEY = 'nezumi.settings';

export const SUBTITLE_SIZES: readonly SubtitleSize[] = ['small', 'medium', 'large'];
export const TEXT_SCALES: readonly TextScale[] = [100, 125, 150];
export const HINTS_MODES: readonly HintsMode[] = ['full', 'smart', 'off'];
export const QUALITY_NAMES: readonly QualityName[] = ['low', 'medium', 'high'];

export const defaultSettings = (): Settings => ({
  version: 5,
  camera: { sensitivity: 1, invertX: false, invertY: false, follow: 'strong', distance: 'near' },
  audio: { master: 0.8, music: 0.6, sfx: 0.9, voice: 1, chatter: 0.7, ambience: 0.7 },
  graphics: { quality: 'medium' },
  access: { subtitles: true, subtitleSize: 'medium', textScale: 100, lightning: true, cameraShake: true, reduceMotion: false, objectiveMarker: true, hints: 'smart', colorblind: false, cameraRaindrops: true, lineHoldToggle: false },
  controls: { toggleSneak: false, rumble: true, rumbleStrength: 0.8, movementFeel: DEFAULT_MOVE_PRESET, movementFeelPicked: false },
  display: { fullscreen: false },
  gameplay: { offerSkip: true },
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
    if ((CAMERA_FOLLOW_MODES as readonly unknown[]).includes(c['follow'])) d.camera.follow = c['follow'] as CameraFollowMode;
    if ((CAMERA_DISTANCES as readonly unknown[]).includes(c['distance'])) d.camera.distance = c['distance'] as CameraDistance;
  }
  const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null);
  const vol = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : fallback);
  const audio = rec((raw as { audio?: unknown }).audio);
  if (audio) {
    for (const k of ['master', 'music', 'sfx', 'voice', 'chatter', 'ambience'] as const) d.audio[k] = vol(audio[k], d.audio[k]);
  }
  const gfx = rec((raw as { graphics?: unknown }).graphics);
  if (gfx && (QUALITY_NAMES as readonly unknown[]).includes(gfx['quality'])) d.graphics.quality = gfx['quality'] as QualityName;
  const acc = rec((raw as { access?: unknown }).access);
  if (acc) {
    if (typeof acc['subtitles'] === 'boolean') d.access.subtitles = acc['subtitles'];
    if ((SUBTITLE_SIZES as readonly unknown[]).includes(acc['subtitleSize'])) d.access.subtitleSize = acc['subtitleSize'] as SubtitleSize;
    if ((TEXT_SCALES as readonly unknown[]).includes(acc['textScale'])) d.access.textScale = acc['textScale'] as TextScale;
    if (typeof acc['lightning'] === 'boolean') d.access.lightning = acc['lightning'];
    if (typeof acc['cameraShake'] === 'boolean') d.access.cameraShake = acc['cameraShake'];
    if (typeof acc['reduceMotion'] === 'boolean') d.access.reduceMotion = acc['reduceMotion'];
    if (typeof acc['objectiveMarker'] === 'boolean') d.access.objectiveMarker = acc['objectiveMarker'];
    if ((HINTS_MODES as readonly unknown[]).includes(acc['hints'])) d.access.hints = acc['hints'] as HintsMode;
    if (typeof acc['colorblind'] === 'boolean') d.access.colorblind = acc['colorblind'];
    if (typeof acc['cameraRaindrops'] === 'boolean') d.access.cameraRaindrops = acc['cameraRaindrops'];
    if (typeof acc['lineHoldToggle'] === 'boolean') d.access.lineHoldToggle = acc['lineHoldToggle'];
  }
  const ctl = rec((raw as { controls?: unknown }).controls);
  if (ctl && typeof ctl['toggleSneak'] === 'boolean') d.controls.toggleSneak = ctl['toggleSneak'];
  if (ctl && typeof ctl['rumble'] === 'boolean') d.controls.rumble = ctl['rumble'];
  if (ctl) d.controls.rumbleStrength = vol(ctl['rumbleStrength'], d.controls.rumbleStrength);
  if (ctl && isMovePresetName(ctl['movementFeel'])) {
    // P2-106: only a picked feel is kept. Version 3 files say so (`movementFeelPicked`). Older files wrote the Snappy
    // default of the time whenever any setting was saved, so there 'snappy' counts as never picked and gets the new
    // default; a Weighty or Balanced value could only come from the Controls page and is kept.
    const ver = (raw as { version?: unknown }).version;
    const picked = typeof ver === 'number' && ver >= 3 ? ctl['movementFeelPicked'] === true : ctl['movementFeel'] !== 'snappy';
    if (picked) {
      d.controls.movementFeel = ctl['movementFeel'];
      d.controls.movementFeelPicked = true;
    }
  }
  const disp = rec((raw as { display?: unknown }).display);
  if (disp && typeof disp['fullscreen'] === 'boolean') d.display.fullscreen = disp['fullscreen'];
  const play = rec((raw as { gameplay?: unknown }).gameplay);
  if (play && typeof play['offerSkip'] === 'boolean') d.gameplay.offerSkip = play['offerSkip'];
  return d;
}

/**
 * P2B-025: whether the camera raindrops show: the setting, and never on Low (no post effects) or under the reduced motion
 * preference.
 */
export function cameraRaindropsOn(s: Pick<Settings, 'access' | 'graphics'>, reducedMotion: boolean): boolean {
  return s.access.cameraRaindrops && !reducedMotion && s.graphics.quality !== 'low';
}

/** The browser's reduced motion preference (false where there are no media queries). Never throws. */
export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Converts a look-axis sample (radians: +x looks right, +y looks down) into camera yaw and pitch deltas. */
export function lookDelta(look: { x: number; y: number }, cam: Pick<CameraSettings, 'sensitivity' | 'invertX' | 'invertY'>): { dyaw: number; dpitch: number } {
  const s = cam.sensitivity;
  return {
    // Yaw grows toward the rat's left (yaw 0 faces +z), so looking right lowers it.
    dyaw: -look.x * s * (cam.invertX ? -1 : 1),
    // Positive pitch lifts the camera (looking down at the rat): mouse down lifts it unless inverted.
    dpitch: look.y * s * (cam.invertY ? -1 : 1),
  };
}

/** P7-007: a phone or tablet: the primary pointer is coarse (a finger). */
export function coarsePointer(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

const cloneSettings = (s: Settings): Settings => JSON.parse(JSON.stringify(s)) as Settings;

export class SettingsStore {
  private value: Settings = defaultSettings();
  /** Listeners hear the new value and, when the change named one, the setting path it touched ('graphics.quality'). */
  private readonly listeners = new Set<(s: Settings, touched?: string) => void>();

  constructor(
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = null,
    private readonly osReducedMotion: () => boolean = prefersReducedMotion,
    private readonly touchFirst: () => boolean = coarsePointer,
    /** P7-197: true when the boot GPU probe says the GPU is weak (src/render/gpuProbe.ts). Asked only on a first run. */
    private readonly weakGpu: () => boolean = () => false,
  ) {}

  /**
   * Reads saved settings; safe to call when storage is missing or throws. P7-263: Reduce motion starts on when the OS asks
   * for reduced motion and no saved file has an answer for it yet (the first run); a saved choice, either way, wins.
   * P7-007: on a phone or tablet (a coarse primary pointer) the first run starts on the Low preset (the mobile profile holds
   * 30 fps there, Medium does not); a saved preset wins. P7-197: the same for a weak GPU (the boot probe).
   */
  load(): Settings {
    let saved = false;
    let savedQuality = false;
    try {
      const txt = this.storage?.getItem(SETTINGS_KEY);
      if (txt) {
        const raw: unknown = JSON.parse(txt);
        this.value = normalizeSettings(raw);
        const acc = typeof raw === 'object' && raw !== null ? (raw as { access?: unknown }).access : null;
        saved = typeof acc === 'object' && acc !== null && typeof (acc as Record<string, unknown>)['reduceMotion'] === 'boolean';
        const gfx = typeof raw === 'object' && raw !== null ? (raw as { graphics?: unknown }).graphics : null;
        savedQuality = typeof gfx === 'object' && gfx !== null && typeof (gfx as Record<string, unknown>)['quality'] === 'string';
      }
    } catch {
      this.value = defaultSettings();
    }
    if (!saved && this.osReducedMotion()) this.value.access.reduceMotion = true;
    if (!savedQuality && (this.touchFirst() || this.weakGpu())) this.value.graphics.quality = 'low';
    return this.get();
  }

  get(): Settings {
    return cloneSettings(this.value);
  }

  /** Current camera block without copying; callers must not mutate it. */
  get camera(): Readonly<CameraSettings> {
    return this.value.camera;
  }

  get audio(): Readonly<AudioSettings> {
    return this.value.audio;
  }

  get access(): Readonly<AccessSettings> {
    return this.value.access;
  }

  get controls(): Readonly<ControlSettings> {
    return this.value.controls;
  }

  get graphics(): Readonly<{ quality: QualityName }> {
    return this.value.graphics;
  }

  get display(): Readonly<DisplaySettings> {
    return this.value.display;
  }

  get gameplay(): Readonly<GameplaySettings> {
    return this.value.gameplay;
  }

  setGameplay(patch: Partial<GameplaySettings>): Settings {
    return this.update((d) => Object.assign(d.gameplay, patch));
  }

  /**
   * Applies a change to a copy, normalizes it, stores it and tells subscribers. `touched` names the setting the player
   * picked (P7-202: a quality pick applies even when the stored value did not change, as after a `?quality=` boot).
   */
  update(change: (draft: Settings) => void, touched?: string): Settings {
    const draft = this.get();
    change(draft);
    this.value = normalizeSettings(draft);
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* storage blocked, keep the in-memory value */
    }
    for (const fn of [...this.listeners]) fn(this.get(), touched);
    return this.get();
  }

  setCamera(patch: Partial<CameraSettings>): Settings {
    return this.update((d) => Object.assign(d.camera, patch));
  }

  setAudio(patch: Partial<AudioSettings>): Settings {
    return this.update((d) => Object.assign(d.audio, patch));
  }

  setAccess(patch: Partial<AccessSettings>): Settings {
    return this.update((d) => Object.assign(d.access, patch));
  }

  /** Setting `movementFeel` counts as the player's pick (P2-106: kept over later default changes). */
  setControls(patch: Partial<ControlSettings>): Settings {
    return this.update((d) => Object.assign(d.controls, patch, patch.movementFeel !== undefined ? { movementFeelPicked: true } : {}));
  }

  setDisplay(patch: Partial<DisplaySettings>): Settings {
    return this.update((d) => Object.assign(d.display, patch));
  }

  setQuality(quality: QualityName): Settings {
    return this.update((d) => {
      d.graphics.quality = quality;
    }, 'graphics.quality');
  }

  /** Back to defaults (settings only; control rebinding has its own reset). */
  reset(): Settings {
    return this.update((d) => Object.assign(d, defaultSettings()));
  }

  subscribe(fn: (s: Settings, touched?: string) => void): () => void {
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

/**
 * P7-197: the first run's GPU probe. Debug and automated pages (verify) keep the fixed defaults so runs repeat, unless the
 * page asks with `gpuprobe=1`.
 */
export function firstRunWeakGpu(): boolean {
  if (typeof location === 'undefined' || typeof navigator === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  if (q.get('gpuprobe') !== '1' && (q.has('debug') || navigator.webdriver === true)) return false;
  return weakGpu(probeGpu());
}

/** Shared store for the running game. */
export const settings = new SettingsStore(browserStorage(), prefersReducedMotion, coarsePointer, firstRunWeakGpu);
