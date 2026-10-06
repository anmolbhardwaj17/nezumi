import { describe, expect, it } from 'vitest';
import { SETTINGS_KEY, SettingsStore, defaultSettings, lookDelta, normalizeSettings } from './settings';

const mem = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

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

  it('normalizes bad data and clamps sensitivity', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings({ camera: { sensitivity: 99, invertY: 'yes' } }).camera).toEqual({ sensitivity: 3, invertX: false, invertY: false });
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
    expect(b.load().camera).toEqual({ sensitivity: 1.5, invertX: false, invertY: true });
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
