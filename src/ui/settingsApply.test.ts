import { describe, expect, it } from 'vitest';
import { defaultSettings, SettingsStore } from '../core/settings';
import { applySettings, bindSettings } from './settingsApply';

const fakes = () => {
  const vol: Record<string, number> = {};
  const quality: string[] = [];
  const dataset: Record<string, string | undefined> = {};
  const targets = {
    audio: { setVolume: (c: string, v: number) => void (vol[c] = v) },
    dialogue: { subtitles: true },
    render: { lightningEnabled: true },
    setQuality: (q: string) => void quality.push(q),
    doc: { documentElement: { dataset } },
  };
  return { vol, quality, dataset, targets };
};

describe('applySettings', () => {
  it('maps volumes, subtitles, lightning and subtitle size', () => {
    const f = fakes();
    const s = defaultSettings();
    s.audio.music = 0.25;
    s.access.subtitles = false;
    s.access.lightning = false;
    s.access.subtitleSize = 'large';
    applySettings(s, f.targets as never);
    expect(f.vol).toEqual({ master: 0.8, music: 0.25, sfx: 0.9, voice: 1, chatter: 0.7, ambience: 0.7 });
    expect(f.targets.dialogue.subtitles).toBe(false);
    expect(f.targets.render.lightningEnabled).toBe(false);
    expect(f.dataset['subSize']).toBe('large');
  });

  it('switches quality only when it changed', () => {
    const f = fakes();
    const a = defaultSettings();
    const b = defaultSettings();
    b.graphics.quality = 'high';
    applySettings(a, f.targets as never);
    expect(f.quality).toEqual([]);
    applySettings(b, f.targets as never, a);
    applySettings(b, f.targets as never, b);
    expect(f.quality).toEqual(['high']);
  });

  it('bindSettings applies the stored values at once and every change after', () => {
    const f = fakes();
    const store = new SettingsStore(null);
    store.setAudio({ sfx: 0.1 });
    const off = bindSettings(store, f.targets as never);
    expect(f.vol['sfx']).toBe(0.1);
    store.setQuality('low');
    store.setAudio({ voice: 0.5 });
    expect(f.quality).toEqual(['low']);
    expect(f.vol['voice']).toBe(0.5);
    off();
    store.setAudio({ voice: 0.9 });
    expect(f.vol['voice']).toBe(0.5);
  });

  it('P7-202: a quality pick applies when the game runs on another preset (a ?quality= boot), other changes never move it', () => {
    const f = fakes();
    let running = 'low'; // booted with ?quality=low while the stored setting is Medium
    const t = { ...f.targets, setQuality: (q: string) => void (f.quality.push(q), (running = q)), appliedQuality: () => running };
    const store = new SettingsStore(null);
    expect(store.graphics.quality).toBe('medium');
    const off = bindSettings(store, t as never);
    store.setAudio({ sfx: 0.3 });
    expect(f.quality).toEqual([]);
    store.setQuality('medium');
    expect(f.quality).toEqual(['medium']);
    expect(running).toBe('medium');
    store.setQuality('medium'); // already running it: nothing to do
    expect(f.quality).toEqual(['medium']);
    // The debug path names the setting it touched the same way.
    running = 'low';
    store.update((d) => void (d.graphics.quality = 'medium'), 'graphics.quality');
    expect(f.quality).toEqual(['medium', 'medium']);
    off();
  });

  it('P2-101: sets the movement preset on the first apply and only when the setting changed', () => {
    const f = fakes();
    const moves: string[] = [];
    const t = { ...f.targets, setMovePreset: (n: string) => void moves.push(n) };
    const store = new SettingsStore(null);
    const off = bindSettings(store, t as never);
    expect(moves).toEqual([store.controls.movementFeel]);
    store.setAudio({ sfx: 0.2 });
    expect(moves).toHaveLength(1);
    store.setControls({ movementFeel: 'snappy' });
    store.setControls({ rumble: false });
    expect(moves).toEqual([moves[0], 'snappy']);
    off();
  });
});
