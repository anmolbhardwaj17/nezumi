import { actionLabel, actionName, applyRebind, defaultBindings, keySlotSource, primarySource, REBINDABLE_ACTIONS, sourceLabel, saveBindings, takeBindingNotice, type InputManager, type RebindableAction } from '../../core/input';
import type { FullscreenController } from '../fullscreen';
import { CAMERA_DISTANCES, CAMERA_FOLLOW_MODES, HINTS_MODES, prefersReducedMotion, QUALITY_NAMES, SENSITIVITY_RANGE, SUBTITLE_SIZES, TEXT_SCALES, type CameraDistance, type CameraFollowMode, type SettingsStore } from '../../core/settings';
import type { MenuItem, MenuPage, MenuStack, PageFactory } from './model';
import { MOVE_PRESET_NAMES, type MovePresetName } from '../../actors/player/movePresets';

/** What the settings pages need from the host. */
export interface SettingsServices {
  settings: SettingsStore;
  input: Pick<InputManager, 'getBindings' | 'setBindings'> & { readonly padFamily?: InputManager['padFamily']; readonly promptDevice?: InputManager['promptDevice'] };
  /** Waits for the next key or pad button (the menu shell shows the banner). `null` means cancelled. */
  capture(text: string, done: (source: string | null) => void): void;
  /** P5-068: takes the bindings migration's one time notice (default: `takeBindingNotice` on localStorage). */
  bindingNotice?: () => string;
  /** P2B-025: the reduced motion preference now (default: the browser's media query). */
  reducedMotion?: () => boolean;
  /** Fullscreen on and off (P2-075). Without it the row is not shown (art bench). */
  fullscreen?: Pick<FullscreenController, 'active' | 'set' | 'supported'>;
}

/** The Fullscreen toggle row (Graphics page, pause menu, title screen). */
export function fullscreenRow(fs: Pick<FullscreenController, 'active' | 'set' | 'supported'>, refresh: () => void): MenuItem {
  if (!fs.supported) return { kind: 'button', id: 'fullscreen', label: 'Fullscreen', tag: 'Not here', disabled: true, run: () => undefined };
  return {
    kind: 'toggle',
    id: 'fullscreen',
    label: 'Fullscreen',
    get: () => fs.active,
    // The row flips when the browser has changed state (the change event refreshes the page).
    set: (v) => void fs.set(v).then(refresh),
  };
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The settings pages: Audio, Graphics, Controls (with key bindings) and Accessibility. `stack` is the stack the root
 * page lives on, so rows can open sub pages. Every change goes straight to the SettingsStore (which saves it and tells
 * `applySettings`) or, for key bindings, to the InputManager plus localStorage.
 */
export function settingsRoot(svc: SettingsServices, stack: () => MenuStack, kicker = 'Options'): PageFactory {
  const back: MenuItem = { kind: 'button', id: 'back', label: 'Back', run: () => void stack().cancel() };
  const open = (id: string, label: string, make: PageFactory): MenuItem => ({ kind: 'button', id, label, run: () => stack().push(make) });
  const s = svc.settings;

  const audio: PageFactory = () => ({
    id: 'settings_audio',
    title: 'Audio',
    kicker: 'Settings',
    items: [
      ...(['master', 'music', 'sfx', 'voice', 'chatter', 'ambience'] as const).map(
        (k): MenuItem => ({
          kind: 'slider',
          id: `vol_${k}`,
          label: k === 'sfx' ? 'Effects' : cap(k),
          min: 0,
          max: 1,
          step: 0.05,
          get: () => s.audio[k],
          set: (v) => void s.setAudio({ [k]: v }),
          format: pct,
        }),
      ),
      back,
    ],
  });

  const graphics: PageFactory = () => ({
    id: 'settings_graphics',
    title: 'Graphics',
    kicker: 'Settings',
    items: [
      {
        kind: 'choice',
        id: 'quality',
        label: 'Quality',
        options: QUALITY_NAMES.map((q) => ({ value: q, label: cap(q) })),
        get: () => s.graphics.quality,
        set: (v) => void s.setQuality(v as (typeof QUALITY_NAMES)[number]),
      },
      ...(svc.fullscreen ? [fullscreenRow(svc.fullscreen, () => stack().refresh())] : []),
      back,
    ],
    footnote: 'Low skips the post effects. Puddle reflections are High only and apply from the next area. F switches fullscreen in any menu.',
  });

  // P7-013: a pad has no Esc: a pad page says where the cancel is (the keyboard's Esc; a pad button would be captured).
  const onPad = (): boolean => (svc.input.promptDevice ?? 'keyboard') !== 'keyboard';
  const cancelWords = (): string => (onPad() ? 'Esc on the keyboard cancels.' : 'Esc cancels.');
  const bindings: PageFactory = () => {
    // P5-068: the line an old bindings file's upgrade left (a key it had to take away), once, the first time the page opens.
    if (!migrationSeen) {
      migrationSeen = true;
      const n = (svc.bindingNotice ?? takeBindingNotice)();
      if (n) notice = n;
    }
    const rows = REBINDABLE_ACTIONS.map(
      (a): MenuItem => ({
        kind: 'rebind',
        id: `bind_${a}`,
        label: actionName(a),
        // P5-068: a key the bindings migration had to take away shows None (not the pad button's name in a key cap).
        keyLabel: () => {
          const src = keySlotSource(svc.input.getBindings(), a);
          return src ? sourceLabel(src) : 'None';
        },
        padLabel: () => actionLabel(svc.input.getBindings(), a, svc.input.padFamily ?? 'xbox'),
        keySource: () => keySlotSource(svc.input.getBindings(), a),
        padSource: () => primarySource(svc.input.getBindings(), a, 'gamepad'),
        begin: () => beginRebind(a),
      }),
    );
    return {
      id: 'settings_bindings',
      title: 'Key bindings',
      kicker: 'Controls',
      items: [
        ...rows,
        {
          kind: 'button',
          id: 'bind_reset',
          label: 'Reset to defaults',
          run: () => {
            svc.input.setBindings(defaultBindings());
            saveBindings(defaultBindings());
            notice = 'Controls reset.';
          },
        },
        back,
      ],
      footnote: notice || `Select a row, then press a key or a pad button. ${cancelWords()}`,
    };
  };
  let notice = '';
  let migrationSeen = false;
  const beginRebind = (a: RebindableAction): void => {
    notice = '';
    svc.capture(`Press a key or button for ${actionName(a)}. ${cancelWords()}`, (source) => {
      if (source) {
        const r = applyRebind(svc.input.getBindings(), a, source);
        if (r.ok) {
          svc.input.setBindings(r.map);
          saveBindings(r.map);
          notice = r.swapped ? `${actionName(a)} set. ${actionName(r.swapped)} took the old key.` : `${actionName(a)} set.`;
        } else {
          notice = r.reason ?? 'That key cannot be used.';
        }
      }
      stack().refresh();
    });
  };

  const controls: PageFactory = () => ({
    id: 'settings_controls',
    title: 'Controls',
    kicker: 'Settings',
    items: [
      {
        kind: 'slider',
        id: 'sensitivity',
        label: 'Look sensitivity',
        min: SENSITIVITY_RANGE.min,
        max: SENSITIVITY_RANGE.max,
        step: 0.1,
        get: () => s.camera.sensitivity,
        set: (v) => void s.setCamera({ sensitivity: v }),
        format: (v) => v.toFixed(1),
      },
      { kind: 'toggle', id: 'invert_y', label: 'Invert Y', get: () => s.camera.invertY, set: (v) => void s.setCamera({ invertY: v }) },
      { kind: 'toggle', id: 'invert_x', label: 'Invert X', get: () => s.camera.invertX, set: (v) => void s.setCamera({ invertX: v }) },
      {
        // P2-059 (Anmol 2026-10-09): the camera swings behind the moving rat after 1.5 s without mouse or right stick look.
        kind: 'choice',
        id: 'camera_follow',
        label: 'Camera follow',
        options: CAMERA_FOLLOW_MODES.map((v) => ({ value: v, label: cap(v) })),
        get: () => s.camera.follow,
        set: (v) => void s.setCamera({ follow: v as CameraFollowMode }),
        help: 'The view turns behind the rat while it walks or runs, once you leave the mouse or right stick alone for a moment.',
      },
      {
        // P2-101 (Anmol 2026-10-09): how heavy the rat feels: momentum, stops, turns, air control and camera weight.
        kind: 'choice',
        id: 'movement_feel',
        label: 'Movement feel',
        options: MOVE_PRESET_NAMES.map((v) => ({ value: v, label: cap(v) })),
        get: () => s.controls.movementFeel,
        set: (v) => void s.setControls({ movementFeel: v as MovePresetName }),
        help: 'Weighty has momentum and wide turns. Snappy stops and turns at once.',
      },
      {
        // P7-237 (Anmol 2026-11-13): more room around the rat. Near is the 0.7 m walk arm, Far 0.85 m.
        kind: 'choice',
        id: 'camera_distance',
        label: 'Camera distance',
        options: CAMERA_DISTANCES.map((v) => ({ value: v, label: cap(v) })),
        get: () => s.camera.distance,
        set: (v) => void s.setCamera({ distance: v as CameraDistance }),
        help: 'Far pulls the camera back a little so you see more of the room around the rat.',
      },
      { kind: 'toggle', id: 'toggle_sneak', label: 'Toggle sneak', get: () => s.controls.toggleSneak, set: (v) => void s.setControls({ toggleSneak: v }) },
      { kind: 'toggle', id: 'rumble', label: 'Controller rumble', get: () => s.controls.rumble, set: (v) => void s.setControls({ rumble: v }) },
      {
        kind: 'slider',
        id: 'rumble_strength',
        label: 'Rumble strength',
        min: 0,
        max: 1,
        step: 0.1,
        get: () => s.controls.rumbleStrength,
        set: (v) => void s.setControls({ rumbleStrength: v }),
        format: pct,
      },
      open('bindings', 'Key bindings', bindings),
      back,
    ],
  });

  // P2B-025: drops on the lens in heavy rain. Low has no post effects and reduced motion turns them off: the row says so.
  const cameraRaindropsRow = (): MenuItem => {
    const forced = s.graphics.quality === 'low' ? 'Off on Low' : (svc.reducedMotion ?? prefersReducedMotion)() ? 'Off: reduced motion' : null;
    if (forced) return { kind: 'button', id: 'camera_raindrops', label: 'Camera raindrops', tag: forced, disabled: true, run: () => undefined };
    return { kind: 'toggle', id: 'camera_raindrops', label: 'Camera raindrops', get: () => s.access.cameraRaindrops, set: (v) => void s.setAccess({ cameraRaindrops: v }), help: 'Raindrops form and slide on the camera lens in heavy rain and storms.' };
  };

  const access: PageFactory = () => ({
    id: 'settings_access',
    title: 'Accessibility',
    kicker: 'Settings',
    items: [
      { kind: 'toggle', id: 'subtitles', label: 'Subtitles', get: () => s.access.subtitles, set: (v) => void s.setAccess({ subtitles: v }) },
      {
        kind: 'choice',
        id: 'subtitle_size',
        label: 'Subtitle size',
        options: SUBTITLE_SIZES.map((v) => ({ value: v, label: cap(v) })),
        get: () => s.access.subtitleSize,
        set: (v) => void s.setAccess({ subtitleSize: v as (typeof SUBTITLE_SIZES)[number] }),
      },
      // P7-196: one size for the HUD, the subtitles and the menus (on top of Subtitle size); the menu grows at once.
      {
        kind: 'choice',
        id: 'text_size',
        label: 'Text size',
        help: 'Makes the HUD, the subtitles and the menus bigger. Long menus scroll.',
        options: TEXT_SCALES.map((v) => ({ value: String(v), label: `${v}%` })),
        get: () => String(s.access.textScale),
        set: (v) => void s.setAccess({ textScale: Number(v) as (typeof TEXT_SCALES)[number] }),
      },
      { kind: 'toggle', id: 'marker', label: 'Objective marker', get: () => s.access.objectiveMarker, set: (v) => void s.setAccess({ objectiveMarker: v }) },
      // P6-002: the goal stays either way; this only sets how much of the method the card shows.
      {
        kind: 'choice',
        id: 'hints',
        label: 'Hints',
        help: 'Full: every step keeps its hint. Smart: the hint shows at the start, and again if you get stuck. Off: no hints or tips.',
        options: HINTS_MODES.map((v) => ({ value: v, label: cap(v) })),
        get: () => s.access.hints,
        set: (v) => void s.setAccess({ hints: v as (typeof HINTS_MODES)[number] }),
      },
      // P2B-026: off also holds flickering lights (neon, a TV, a failing tube) steady and turns passing headlights into a fade.
      { kind: 'toggle', id: 'lightning', label: 'Lightning flashes', help: 'Off: no lightning flashes, flickering lights hold steady and passing lights only fade.', get: () => s.access.lightning, set: (v) => void s.setAccess({ lightning: v }) },
      { kind: 'toggle', id: 'colorblind', label: 'Colorblind detection icons', get: () => s.access.colorblind, set: (v) => void s.setAccess({ colorblind: v }) },
      { kind: 'toggle', id: 'cameraShake', label: 'Camera shake', get: () => s.access.cameraShake, set: (v) => void s.setAccess({ cameraShake: v }) },
      // P7-111: no hit stop and no slow motion in a fight (the hits and the perfect dodge still land, the world just never holds).
      { kind: 'toggle', id: 'reduce_motion', label: 'Reduce motion', help: 'On: no hit stop or slow motion in fights, no camera shake, no flashes, and cuts in place of slow fades. Hits and dodges still count.', get: () => s.access.reduceMotion, set: (v) => void s.setAccess({ reduceMotion: v }) },
      cameraRaindropsRow(),
      // P6-030: no long hold is the only way: the line's grip can be a press on and a press off.
      { kind: 'toggle', id: 'line_hold_toggle', label: 'Line hold toggle', help: 'On: press the gadget button once to grip a taut line and again to ease off, instead of keeping it held.', get: () => s.access.lineHoldToggle, set: (v) => void s.setAccess({ lineHoldToggle: v }) },
      back,
    ],
  });

  // P7-171 (Anmol 2026-11-10): the skip offer after three fails in a row at one checkpoint.
  const gameplay: PageFactory = () => ({
    id: 'settings_gameplay',
    title: 'Gameplay',
    kicker: 'Settings',
    items: [
      {
        kind: 'toggle',
        id: 'offer_skip',
        label: 'Offer skip after 3 tries',
        help: 'Fail the same part three times in a row and the retry card offers Skip this part. A skip caps the grade at B.',
        get: () => s.gameplay.offerSkip,
        set: (v) => void s.setGameplay({ offerSkip: v }),
      },
      back,
    ],
  });

  return (): MenuPage => ({
    id: 'settings',
    title: 'Settings',
    kicker,
    items: [
      open('audio', 'Audio', audio),
      open('graphics', 'Graphics', graphics),
      open('controls', 'Controls', controls),
      open('access', 'Accessibility', access),
      open('gameplay', 'Gameplay', gameplay),
      {
        kind: 'button',
        id: 'reset',
        label: 'Reset settings',
        run: () => {
          s.reset();
        },
      },
      back,
    ],
  });
}
