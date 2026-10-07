import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { arcDash, clampToEdge, markerOpacity, markerRect, rectsOverlap, decayNoise, formatClock, gemColor, gemStep, noiseRingPx, projectToScreen } from './layout';

const cam = (): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.02, 100);
  c.position.set(0, 0, 0);
  c.lookAt(0, 0, 1);
  c.updateMatrixWorld();
  return c;
};

describe('projectToScreen', () => {
  it('puts a point straight ahead in the middle and flags points behind', () => {
    const c = cam();
    const p = projectToScreen(c, [0, 0, 2], 1280, 720);
    expect(p.x).toBeCloseTo(640, 0);
    expect(p.y).toBeCloseTo(360, 0);
    expect(p.onScreen).toBe(true);
    expect(projectToScreen(c, [0, 0, -2], 1280, 720).behind).toBe(true);
  });
  it('+x world is left on screen when looking down +z (three is right handed)', () => {
    const c = cam();
    expect(projectToScreen(c, [0.3, 0, 1], 1280, 720).x).toBeLessThan(640);
  });
});

describe('clampToEdge', () => {
  it('leaves an inside point alone', () => {
    const m = clampToEdge({ x: 300, y: 200, behind: false, onScreen: true }, 1280, 720, 40);
    expect(m).toMatchObject({ x: 300, y: 200, clamped: false });
  });
  it('moves a far right point to the right border, arrow pointing right', () => {
    const m = clampToEdge({ x: 3000, y: 360, behind: false, onScreen: false }, 1280, 720, 40);
    expect(m.clamped).toBe(true);
    expect(m.x).toBeCloseTo(1240);
    expect(m.angle).toBeCloseTo(0);
  });
  it('a point behind the camera points away from its mirrored position', () => {
    const m = clampToEdge({ x: 100, y: 360, behind: true, onScreen: false }, 1280, 720, 40);
    expect(m.clamped).toBe(true);
    expect(m.x).toBeGreaterThan(640);
  });
  it('straight behind still gives a finite arrow', () => {
    const m = clampToEdge({ x: 640, y: 360, behind: true, onScreen: false }, 1280, 720, 40);
    expect(Number.isFinite(m.angle)).toBe(true);
  });
});

describe('ring, noise and gem helpers', () => {
  it('arcDash shows the asked fraction and clamps', () => {
    const { dasharray, circumference } = arcDash(40, 0.25);
    expect(Number(dasharray.split(' ')[0])).toBeCloseTo(circumference * 0.25, 1);
    expect(Number(arcDash(40, 3).dasharray.split(' ')[0])).toBeCloseTo(circumference, 1);
    expect(Number(arcDash(40, -1).dasharray.split(' ')[0])).toBe(0);
  });
  it('noise ring grows with loudness and stays bounded', () => {
    expect(noiseRingPx(0)).toBe(24);
    expect(noiseRingPx(0.35)).toBeLessThan(noiseRingPx(1.4));
    expect(noiseRingPx(1.4)).toBeLessThan(noiseRingPx(2.8));
    expect(noiseRingPx(99)).toBeCloseTo(154);
  });
  it('standing noise jumps to a louder step and halves over the half life', () => {
    expect(decayNoise(0.3, 1.4, 0, 0.5)).toBeCloseTo(1.4);
    expect(decayNoise(1.4, null, 0.5, 0.5)).toBeCloseTo(0.7);
    expect(decayNoise(2, 0.3, 0, 0.5)).toBeCloseTo(2);
  });
  it('gem has four steps, navy when hidden to bone white when lit, and holds a step near an edge', () => {
    expect([0, 0.2, 0.3, 0.5, 0.69, 0.8, 1].map((l) => gemStep(l))).toEqual([0, 0, 1, 2, 2, 3, 3]);
    expect(gemColor(0)).toBe('rgb(26, 70, 120)');
    expect(gemColor(1)).toBe('rgb(250, 246, 232)');
    expect(new Set([0, 0.3, 0.5, 0.9].map((l) => gemColor(l))).size).toBe(4);
    expect(gemStep(0.26, 0)).toBe(0);
    expect(gemStep(0.29, 0)).toBe(1);
    expect(gemStep(0.24, 1)).toBe(1);
    expect(gemStep(0.2, 1)).toBe(0);
  });
  it('clock formats', () => {
    expect(formatClock(65.2)).toBe('1:06');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('marker versus HUD panels', () => {
  const tracker = { x0: 16, y0: 16, x1: 447, y1: 127 };
  it('detects overlap and near misses with padding', () => {
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(true);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 12, y0: 0, x1: 20, y1: 10 })).toBe(false);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 12, y0: 0, x1: 20, y1: 10 }, 3)).toBe(true);
  });
  it('fades the marker that sits on the objective panel (the m01_beat2_ladder case) and keeps one in the open', () => {
    // The lantern icon drawn at the top left, 0.7 m from the rat, over the "Climb" line.
    expect(markerOpacity(markerRect(110, 70, false), [tracker])).toBe(0);
    expect(markerOpacity(markerRect(700, 300, false), [tracker])).toBe(1);
  });
  it('an edge marker is wider (arrow) and any panel in the list fades it', () => {
    const e = markerRect(100, 400, true);
    const n = markerRect(100, 400, false);
    expect(e.x1 - e.x0).toBeGreaterThan(n.x1 - n.x0);
    const chips = { x0: 1100, y0: 16, x1: 1264, y1: 60 };
    expect(markerOpacity(markerRect(1180, 90, false), [tracker, chips])).toBe(0);
  });
  it('no panels means fully shown', () => {
    expect(markerOpacity(markerRect(10, 10, true), [])).toBe(1);
  });
});
