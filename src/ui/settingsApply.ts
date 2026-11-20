import type { AudioBus } from '../audio/audioBus';
import type { QualityLevel } from '../render/quality';
import type { Settings, SettingsStore } from '../core/settings';
import { setToggleSneak } from './glyphs/promptText';

/** The things a setting changes. Narrow interfaces so the mapping is testable with fakes. */
export interface SettingsTargets {
  audio: Pick<AudioBus, 'setVolume'>;
  dialogue: { subtitles: boolean };
  /** P2B-025: `cameraRaindrops` the setting (the render system adds reduced motion and the preset). */
  render: { lightningEnabled: boolean; cameraRaindrops?: boolean };
  /** Switches the quality preset at runtime (render system plus the active region's rig and rain). */
  setQuality(level: QualityLevel): void;
  /** P7-202: the preset the game runs on now (a `?quality=` boot can differ from the stored setting). */
  appliedQuality?(): QualityLevel;
  /** Switches the movement preset (P2-101; moveTuning `setMovePreset`), only when the setting changed. */
  setMovePreset?(name: Settings['controls']['movementFeel']): void;
  /** Where the subtitle size goes (`data-sub-size` on the root element). */
  doc?: { documentElement: { dataset: DOMStringMap | Record<string, string | undefined> } };
}

/**
 * Pushes `s` into the running game. `prev` is the previous value: quality is switched when it changed, or when this change
 * picked it (`touched` 'graphics.quality') and the game runs on another preset (P7-202: a page booted with `?quality=low`
 * keeps the stored Medium, so a pick of Medium changed nothing stored). Other settings never move the preset.
 */
export function applySettings(s: Settings, t: SettingsTargets, prev?: Settings, touched?: string): void {
  t.audio.setVolume('master', s.audio.master);
  t.audio.setVolume('music', s.audio.music);
  t.audio.setVolume('sfx', s.audio.sfx);
  t.audio.setVolume('voice', s.audio.voice);
  t.audio.setVolume('chatter', s.audio.chatter);
  t.audio.setVolume('ambience', s.audio.ambience);
  t.dialogue.subtitles = s.access.subtitles;
  t.render.lightningEnabled = s.access.lightning;
  t.render.cameraRaindrops = s.access.cameraRaindrops;
  setToggleSneak(s.controls.toggleSneak);
  if (t.doc) t.doc.documentElement.dataset['subSize'] = s.access.subtitleSize;
  if (prev && (prev.graphics.quality !== s.graphics.quality || (touched === 'graphics.quality' && t.appliedQuality?.() !== s.graphics.quality))) t.setQuality(s.graphics.quality);
  // Only on a change (or the first apply), so a script's region('movePreset') survives other settings changes.
  if (t.setMovePreset && (!prev || prev.controls.movementFeel !== s.controls.movementFeel)) t.setMovePreset(s.controls.movementFeel);
}

/** Applies the stored settings now and again on every change. Returns the unsubscribe. */
export function bindSettings(store: SettingsStore, t: SettingsTargets): () => void {
  let prev = store.get();
  applySettings(prev, t);
  return store.subscribe((s, touched) => {
    applySettings(s, t, prev, touched);
    prev = s;
  });
}
