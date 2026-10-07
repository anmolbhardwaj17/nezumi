import { describe, expect, it } from 'vitest';
import { COLORBLIND_COLORS, COLORBLIND_SHAPES, DEFAULT_COLORS, EYE_RANGE, eyeAngle, eyeColor, eyeKind, eyeRing, eyeShape, nearbyEyes, ringPoint, spreadAngles } from './eyes';
import type { ScreenPoint } from './layout';

const sp = (x: number, y: number, behind = false): ScreenPoint => ({ x, y, behind, onScreen: !behind });

describe('eye state', () => {
  it('maps AI states and the meter to a kind', () => {
    expect(eyeKind('patrol', 0)).toBe('unaware');
    expect(eyeKind('patrol', 0.1)).toBe('noticing');
    expect(eyeKind('return', 0.02)).toBe('unaware');
    expect(eyeKind('suspicious', 0.4)).toBe('suspicious');
    expect(eyeKind('investigate', 0.7)).toBe('investigating');
    expect(eyeKind('search', 0.3)).toBe('investigating');
    expect(eyeKind('alert', 1)).toBe('alert');
  });

  it('uses the look sheet colours, and the blue to orange set with four different shapes in the colorblind mode', () => {
    expect(DEFAULT_COLORS.suspicious).toBe('#F2C14E');
    expect(DEFAULT_COLORS.investigating).toBe('#FF9E3D');
    expect(DEFAULT_COLORS.alert).toBe('#E2382B');
    expect(COLORBLIND_COLORS.suspicious).toBe('#4D9DE0');
    expect(COLORBLIND_COLORS.alert).toBe('#FF9E3D');
    expect(eyeColor('unaware', false)).toBeNull();
    expect(eyeColor('alert', true)).toBe('#FF9E3D');
    const shapes = (['noticing', 'suspicious', 'investigating', 'alert'] as const).map((k) => COLORBLIND_SHAPES[k]);
    expect(new Set(shapes).size).toBe(4);
    // Default mode: one shape, colour only. Colorblind: the shape carries the state.
    expect((['suspicious', 'investigating', 'alert'] as const).map((k) => eyeShape(k, false))).toEqual(['open', 'open', 'open']);
    expect((['suspicious', 'investigating', 'alert'] as const).map((k) => eyeShape(k, true))).toEqual(['half', 'bar', 'burst']);
  });
});

describe('eye placement', () => {
  it('keeps AIs within 12 m, nearest first', () => {
    const ais = [
      { id: 'far', state: 'patrol', meter: 0, pos: [0, 0, 13] as [number, number, number] },
      { id: 'near', state: 'patrol', meter: 0, pos: [0, 0, 2] as [number, number, number] },
      { id: 'mid', state: 'patrol', meter: 0, pos: [3, 0, 4] as [number, number, number] },
    ];
    const r = nearbyEyes(ais, [0, 0, 0]);
    expect(r.map((e) => e.ai.id)).toEqual(['near', 'mid']);
    expect(EYE_RANGE).toBe(12);
  });

  it('points toward the AI on screen and away from one behind the camera', () => {
    expect(eyeAngle(sp(800, 360), 1280, 720)).toBeCloseTo(0, 5); // right
    expect(eyeAngle(sp(640, 100), 1280, 720)).toBeCloseTo(-Math.PI / 2, 5); // up
    // behind the camera the projection is mirrored: the eye points away from it
    expect(eyeAngle(sp(900, 360, true), 1280, 720)).toBeCloseTo(Math.PI, 5);
    // on the centre: up
    expect(eyeAngle(sp(641, 361), 1280, 720)).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('puts eyes on an ellipse around the centre that fits the screen and leaves the middle free', () => {
    for (const [w, h] of [[1280, 720], [390, 800], [1920, 1080]] as const) {
      const { rx, ry } = eyeRing(w, h);
      expect(rx).toBeGreaterThan(60);
      expect(ry).toBeGreaterThan(90);
      for (let a = 0; a < 6.3; a += 0.3) {
        const p = ringPoint(a, w, h);
        expect(p.x).toBeGreaterThan(40);
        expect(p.x).toBeLessThan(w - 40);
        expect(p.y).toBeGreaterThan(30);
        expect(p.y).toBeLessThan(h - 30);
      }
    }
  });

  it('spreads eyes that would overlap so none is closer than the minimum, without reordering them', () => {
    const out = spreadAngles([0, 0.05, 0.1], 0.42);
    const sorted = [...out].sort((a, b) => a - b);
    expect(sorted[1]! - sorted[0]!).toBeGreaterThanOrEqual(0.42 - 0.01);
    expect(sorted[2]! - sorted[1]!).toBeGreaterThanOrEqual(0.42 - 0.01);
    expect(out[0]!).toBeLessThan(out[1]!);
    expect(out[1]!).toBeLessThan(out[2]!);
    // far apart angles stay as they are
    expect(spreadAngles([0, 2, 4])).toEqual([0, 2, 4]);
    // two eyes right on each other
    const two = spreadAngles([1, 1], 0.5);
    expect(Math.abs(two[0]! - two[1]!)).toBeGreaterThanOrEqual(0.49);
  });
});
