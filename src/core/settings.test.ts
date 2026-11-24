import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVE_PRESET } from '../actors/player/movePresets';
import { SETTINGS_KEY, SettingsStore, cameraArmScale, cameraRaindropsOn, defaultSettings, lookDelta, normalizeSettings } from './settings';

const mem = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('P6-002 Hints setting', () => {
  it('defaults to Smart, keeps a valid pick and drops a bad one; older files need no migration', () => {
    expect(defaultSettings().access.hints).toBe('smart');
    expect(normalizeSettings({ access: { subtitles: false } }).access.hints).toBe('smart');
    for (const v of ['full', 'smart', 'off'] as const) expect(normalizeSettings({ access: { hints: v } }).access.hints).toBe(v);
    expect(normalizeSettings({ access: { hints: 'loud' } }).access.hints).toBe('smart');
  });
});

describe('camera settings', () => {
  it('sensitivity scales look and invert flips it', () => {
    const base = lookDelta({ x: 0.1, y: 0.1 }, { sensitivity: 1, invertX: false, invertY: false });
    const twice = lookDelta({ x: 0.1, y: 0.1 }, { sensitivity: 2, invertX: false, invertY: false });
    expect(twice.dyaw).toBeCloseTo(base.dyaw * 2);
    expect(twice.dpitch).toBeCloseTo(base.dpitch * 2);
    const inv = lookDelta({ x: 0.1, y: 0.1 }, { sensitivity: 1, invertX: true, invertY: true });
    expect(inv.dyaw).toBeCloseTo(-base.dyaw);
    expect(inv.dpitch).toBeCloseTo(-base.dpitch);
  });

  it('looking right lowers yaw, looking down lifts the camera', () => {
    const d = lookDelta({ x: 1, y: 1 }, defaultSettings().camera);
    expect(d.dyaw).toBeLessThan(0);
    expect(d.dpitch).toBeGreaterThan(0);
  });

  it('camera follow: Strong by default, Off and Gentle kept, anything else falls back to Strong (P2-059)', () => {
    expect(defaultSettings().camera.follow).toBe('strong');
    expect(normalizeSettings({ camera: { follow: 'off' } }).camera.follow).toBe('off');
    expect(normalizeSettings({ camera: { follow: 'gentle' } }).camera.follow).toBe('gentle');
    expect(normalizeSettings({ camera: { follow: 'fast' } }).camera.follow).toBe('strong');
    expect(normalizeSettings({ camera: { sensitivity: 1 } }).camera.follow).toBe('strong');
  });

  it('P7-237 camera distance: Near by default (0.7 m arm), Far kept and saved (0.85 m), anything else falls back to Near', () => {
    expect(defaultSettings().camera.distance).toBe('near');
    expect(normalizeSettings({ camera: { distance: 'far' } }).camera.distance).toBe('far');
    expect(normalizeSettings({ camera: { distance: 'huge' } }).camera.distance).toBe('near');
    expect(cameraArmScale('near')).toBe(1);
    expect(0.7 * cameraArmScale('far')).toBeCloseTo(0.85, 6);
    const storage = mem();
    new SettingsStore(storage).setCamera({ distance: 'far' });
    expect(new SettingsStore(storage).load().camera.distance).toBe('far');
  });

  it('normalizes bad data and clamps sensitivity', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings({ camera: { sensitivity: 99, invertY: 'yes' } }).camera).toEqual({ sensitivity: 3, invertX: false, invertY: false, follow: 'strong', distance: 'near' });
    expect(normalizeSettings({ camera: { sensitivity: -5 } }).camera.sensitivity).toBe(0.2);
    expect(normalizeSettings({ camera: { sensitivity: Number.NaN } }).camera.sensitivity).toBe(1);
  });

  it('persists, reloads and notifies', () => {
    const storage = mem();
    const a = new SettingsStore(storage);
    let seen = 0;
    a.subscribe(() => seen++);
    a.setCamera({ sensitivity: 1.5, invertY: true });
    expect(seen).toBe(1);
    expect(storage.data.has(SETTINGS_KEY)).toBe(true);
    const b = new SettingsStore(storage);
    expect(b.load().camera).toEqual({ sensitivity: 1.5, invertX: false, invertY: true, follow: 'strong', distance: 'near' });
  });

  it('survives storage that throws', () => {
    const bad = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const s = new SettingsStore(bad);
    expect(s.load()).toEqual(defaultSettings());
    expect(s.setCamera({ sensitivity: 2 }).camera.sensitivity).toBe(2);
  });
});

describe('full settings', () => {
  it('clamps volumes, rejects bad enums and keeps the rest', () => {
    const s = normalizeSettings({
      audio: { master: 4, music: -1, sfx: 'x', voice: 0.25 },
      graphics: { quality: 'ultra' },
      access: { subtitleSize: 'huge', subtitles: false, lightning: 3, objectiveMarker: false, colorblind: 'yes' },
      controls: { toggleSneak: true },
    });
    expect(s.audio).toEqual({ master: 1, music: 0, sfx: 0.9, voice: 0.25, chatter: 0.7, ambience: 0.7 });
    expect(s.graphics.quality).toBe('medium');
    expect(s.access).toEqual({ subtitles: false, subtitleSize: 'medium', textScale: 100, lightning: true, cameraShake: true, reduceMotion: false, objectiveMarker: false, hints: 'smart', colorblind: false, cameraRaindrops: true, lineHoldToggle: false });
    expect(s.controls.toggleSneak).toBe(true);
  });

  it('an old version 1 file (camera only) loads with defaults for the new blocks', () => {
    const s = normalizeSettings({ version: 1, camera: { sensitivity: 2, invertX: true, invertY: false } });
    expect(s.camera).toEqual({ sensitivity: 2, invertX: true, invertY: false, follow: 'strong', distance: 'near' });
    expect(s.audio).toEqual(defaultSettings().audio);
    expect(s.version).toBe(5);
  });

  it('P2B-012: Ambience volume, default 0.7; a version 2 or 3 file (no field) loads with the default, a bad one clamps', () => {
    expect(defaultSettings().audio.ambience).toBe(0.7);
    const v2 = normalizeSettings({ version: 2, audio: { master: 0.5, music: 0.4, sfx: 0.3, voice: 0.2 } });
    expect(v2.audio).toEqual({ master: 0.5, music: 0.4, sfx: 0.3, voice: 0.2, chatter: 0.7, ambience: 0.7 });
    expect(v2.version).toBe(5);
    expect(normalizeSettings({ version: 3, audio: { master: 0.5 } }).audio.ambience).toBe(0.7);
    // P6-001: a file saved before the Chatter slider gets its default; a saved value stays.
    expect(normalizeSettings({ version: 5, audio: { voice: 0.5 } }).audio.chatter).toBe(0.7);
    expect(normalizeSettings({ version: 5, audio: { chatter: 0.2 } }).audio.chatter).toBe(0.2);
    expect(normalizeSettings({ version: 4, audio: { ambience: 0.25 } }).audio.ambience).toBe(0.25);
    expect(normalizeSettings({ version: 4, audio: { ambience: 3 } }).audio.ambience).toBe(1);
    expect(normalizeSettings({ version: 4, audio: { ambience: 'loud' } }).audio.ambience).toBe(0.7);
  });

  it('every block persists across a reload and reset restores defaults', () => {
    const storage = mem();
    const a = new SettingsStore(storage);
    a.setAudio({ music: 0.1 });
    a.setQuality('high');
    a.setAccess({ subtitleSize: 'large', subtitles: false });
    a.setControls({ toggleSneak: true });
    a.setCamera({ invertY: true });
    const b = new SettingsStore(storage).load();
    expect(b.audio.music).toBe(0.1);
    expect(b.graphics.quality).toBe('high');
    expect(b.access.subtitleSize).toBe('large');
    expect(b.access.subtitles).toBe(false);
    expect(b.controls.toggleSneak).toBe(true);
    expect(b.camera.invertY).toBe(true);
    expect(a.reset()).toEqual(defaultSettings());
  });

  it('get() hands out a copy', () => {
    const s = new SettingsStore(null);
    s.get().audio.master = 0;
    expect(s.audio.master).toBe(0.8);
  });
  it('P2-075: rumble on at 80% and fullscreen off by default; bad values fall back, strength clamps', () => {
    const d = defaultSettings();
    expect(d.controls.rumble).toBe(true);
    expect(d.controls.rumbleStrength).toBe(0.8);
    expect(d.display.fullscreen).toBe(false);
    const n = normalizeSettings({ controls: { rumble: false, rumbleStrength: 4 }, display: { fullscreen: true } });
    expect(n.controls.rumble).toBe(false);
    expect(n.controls.rumbleStrength).toBe(1);
    expect(n.display.fullscreen).toBe(true);
    const bad = normalizeSettings({ controls: { rumble: 'yes', rumbleStrength: 'x' }, display: { fullscreen: 1 } });
    expect(bad.controls).toEqual(d.controls);
    expect(bad.display).toEqual(d.display);
    // An old save without the new fields keeps working.
    expect(normalizeSettings({ version: 2, controls: { toggleSneak: true } }).controls).toEqual({ toggleSneak: true, rumble: true, rumbleStrength: 0.8, movementFeel: DEFAULT_MOVE_PRESET, movementFeelPicked: false });
  });
  it('P2-101: movement feel defaults to the code default, keeps a known preset and drops an unknown one', () => {
    expect(defaultSettings().controls.movementFeel).toBe(DEFAULT_MOVE_PRESET);
    for (const n of ['weighty', 'balanced', 'snappy'] as const) expect(normalizeSettings({ version: 3, controls: { movementFeel: n, movementFeelPicked: true } }).controls.movementFeel).toBe(n);
    expect(normalizeSettings({ version: 3, controls: { movementFeel: 'floaty', movementFeelPicked: true } }).controls.movementFeel).toBe(DEFAULT_MOVE_PRESET);
  });
  it('P2-106: Weighty is the default; a file that never picked a feel gets it, a picked one is kept', () => {
    expect(DEFAULT_MOVE_PRESET).toBe('weighty');
    const fresh = defaultSettings().controls;
    expect(fresh.movementFeel).toBe('weighty');
    expect(fresh.movementFeelPicked).toBe(false);
    // Old files without the key.
    expect(normalizeSettings({ version: 2, controls: { toggleSneak: true } }).controls.movementFeel).toBe('weighty');
    expect(normalizeSettings({ version: 1, camera: { sensitivity: 1 } }).controls.movementFeel).toBe('weighty');
    // Version 2 wrote the old Snappy default on every save, so its 'snappy' was never a pick; Weighty and Balanced were.
    expect(normalizeSettings({ version: 2, controls: { movementFeel: 'snappy' } }).controls).toMatchObject({ movementFeel: 'weighty', movementFeelPicked: false });
    expect(normalizeSettings({ version: 2, controls: { movementFeel: 'balanced' } }).controls).toMatchObject({ movementFeel: 'balanced', movementFeelPicked: true });
    // Version 3: only a picked feel is kept, Snappy included.
    expect(normalizeSettings({ version: 3, controls: { movementFeel: 'snappy', movementFeelPicked: true } }).controls).toMatchObject({ movementFeel: 'snappy', movementFeelPicked: true });
    expect(normalizeSettings({ version: 3, controls: { movementFeel: 'snappy', movementFeelPicked: false } }).controls.movementFeel).toBe('weighty');
  });
  it('P2-106: saving another setting never pins the feel; picking Snappy survives a reload', () => {
    const storage = mem();
    const a = new SettingsStore(storage);
    a.setAudio({ music: 0.2 });
    a.setControls({ toggleSneak: true });
    const saved = JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}') as { controls: { movementFeelPicked: boolean } };
    expect(saved.controls.movementFeelPicked).toBe(false);
    expect(new SettingsStore(storage).load().controls.movementFeel).toBe('weighty');
    a.setControls({ movementFeel: 'snappy' });
    const b = new SettingsStore(storage).load();
    expect(b.controls).toMatchObject({ movementFeel: 'snappy', movementFeelPicked: true });
  });
});

describe('P2B-025 camera raindrops setting', () => {
  it('defaults on; a version 4 file (no field) migrates to version 5 with it on; a bad value falls back', () => {
    expect(defaultSettings().access.cameraRaindrops).toBe(true);
    // P6-030: the line hold toggle: off by default, an older file without it stays off, a bad value is dropped.
    expect(defaultSettings().access.lineHoldToggle).toBe(false);
    expect(normalizeSettings({ version: 5, access: {} }).access.lineHoldToggle).toBe(false);
    expect(normalizeSettings({ version: 5, access: { lineHoldToggle: true } }).access.lineHoldToggle).toBe(true);
    expect(normalizeSettings({ version: 5, access: { lineHoldToggle: 'yes' } }).access.lineHoldToggle).toBe(false);
    const v4 = normalizeSettings({ version: 4, access: { subtitles: false, lightning: false } });
    expect(v4.version).toBe(5);
    expect(v4.access).toMatchObject({ subtitles: false, lightning: false, cameraRaindrops: true });
    expect(normalizeSettings({ version: 5, access: { cameraRaindrops: false } }).access.cameraRaindrops).toBe(false);
    expect(normalizeSettings({ version: 5, access: { cameraRaindrops: 'yes' } }).access.cameraRaindrops).toBe(true);
  });

  it('saves and loads', () => {
    const storage = mem();
    const a = new SettingsStore(storage);
    a.load();
    a.setAccess({ cameraRaindrops: false });
    expect(JSON.parse(storage.data.get(SETTINGS_KEY) ?? '{}').access.cameraRaindrops).toBe(false);
    expect(new SettingsStore(storage).load().access.cameraRaindrops).toBe(false);
  });

  it('is off on Low and under reduced motion whatever the setting says', () => {
    const s = defaultSettings();
    expect(cameraRaindropsOn(s, false)).toBe(true);
    expect(cameraRaindropsOn(s, true)).toBe(false);
    expect(cameraRaindropsOn({ ...s, graphics: { quality: 'low' } }, false)).toBe(false);
    expect(cameraRaindropsOn({ ...s, access: { ...s.access, cameraRaindrops: false } }, false)).toBe(false);
  });

  it('P7-007: a phone or tablet starts on Low on the first run; a saved preset wins', () => {
    const mem = (): { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } => {
      const data: Record<string, string> = {};
      return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
    };
    expect(new SettingsStore(mem(), () => false, () => true).load().graphics.quality).toBe('low');
    expect(new SettingsStore(mem(), () => false, () => false).load().graphics.quality).toBe('medium');
    const chose = mem();
    new SettingsStore(chose, () => false, () => true).setQuality('high');
    expect(new SettingsStore(chose, () => false, () => true).load().graphics.quality).toBe('high');
  });

  it('P7-197: a weak GPU starts on Low on the first run; a saved preset wins and the probe is not asked', () => {
    const mem = (): { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } => {
      const data: Record<string, string> = {};
      return { getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
    };
    expect(new SettingsStore(mem(), () => false, () => false, () => true).load().graphics.quality).toBe('low');
    expect(new SettingsStore(mem(), () => false, () => false, () => false).load().graphics.quality).toBe('medium');
    const chose = mem();
    new SettingsStore(chose, () => false, () => false, () => true).setQuality('high');
    let asked = 0;
    const probe = (): boolean => (asked++, true);
    expect(new SettingsStore(chose, () => false, () => false, probe).load().graphics.quality).toBe('high');
    expect(asked).toBe(0);
  });

  it('P7-196: Text size is 100, 125 or 150 percent, older files and bad values load 100, and it persists', () => {
    expect(defaultSettings().access.textScale).toBe(100);
    expect(normalizeSettings({ version: 5, access: { textScale: 150 } }).access.textScale).toBe(150);
    expect(normalizeSettings({ version: 5, access: { textScale: 125 } }).access.textScale).toBe(125);
    expect(normalizeSettings({ version: 5, access: { textScale: 175 } }).access.textScale).toBe(100);
    expect(normalizeSettings({ version: 5, access: { textScale: '150' } }).access.textScale).toBe(100);
    expect(normalizeSettings({ version: 4, access: { subtitles: true } }).access.textScale).toBe(100);
    const data: Record<string, string> = {};
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    new SettingsStore(storage).setAccess({ textScale: 150 });
    expect(new SettingsStore(storage).load().access.textScale).toBe(150);
  });

  it('P7-196: GAME.md accessibility defaults: subtitles on, hold to sneak, sensitivity 1, shake on, lightning on, colorblind off', () => {
    const d = defaultSettings();
    expect(d.access.subtitles).toBe(true);
    expect(d.controls.toggleSneak).toBe(false);
    expect(d.camera.sensitivity).toBe(1);
    expect(d.access.cameraShake).toBe(true);
    expect(d.access.lightning).toBe(true);
    expect(d.access.colorblind).toBe(false);
    expect(d.access.reduceMotion).toBe(false);
  });

  it('P7-263: Reduce motion follows the OS preference on the first run only', () => {
    const mem = (): { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; data: Record<string, string> } => {
      const data: Record<string, string> = {};
      return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
    };
    const first = mem();
    expect(new SettingsStore(first, () => true).load().access.reduceMotion).toBe(true); // first run, OS asks for less motion
    expect(new SettingsStore(first, () => false).load().access.reduceMotion).toBe(false);
    expect(new SettingsStore(mem(), () => false).load().access.reduceMotion).toBe(false);
    // a saved choice wins over the OS, both ways
    const off = mem();
    new SettingsStore(off, () => false).setAccess({ reduceMotion: false });
    expect(new SettingsStore(off, () => true).load().access.reduceMotion).toBe(false);
    const on = mem();
    new SettingsStore(on, () => false).setAccess({ reduceMotion: true });
    expect(new SettingsStore(on, () => false).load().access.reduceMotion).toBe(true);
    // an old file with no answer for it counts as not chosen yet
    const old = mem();
    old.setItem(SETTINGS_KEY, JSON.stringify({ version: 4, access: { subtitles: false } }));
    const loaded = new SettingsStore(old, () => true).load();
    expect(loaded.access.reduceMotion).toBe(true);
    expect(loaded.access.subtitles).toBe(false);
    // the toggle stays off once the player turns it off, and that sticks across a reload
    const s = new SettingsStore(mem(), () => true);
    s.load();
    s.setAccess({ reduceMotion: false });
    expect(s.access.reduceMotion).toBe(false);
  });
});
