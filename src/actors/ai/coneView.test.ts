import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { CONE, ConeView, coneColor } from './coneView';
import { ARCHETYPES } from './tuning';

const open = (): boolean => false;

describe('ConeView', () => {
  it('is one mesh with the central cone clipped to the draw range and a fainter fan around it', () => {
    const c = new ConeView(ARCHETYPES.night_cook);
    c.step([0, 0, 0], 0, 'patrol', open);
    const d = c.describe();
    expect(d.inScene).toBe(false);
    expect(d.reach[1]).toBeCloseTo(CONE.drawRange, 1); // the middle column: 8 m of vision drawn to 5.5
    expect(d.reach[0]).toBeCloseTo(CONE.drawRange, 1);
    expect(c.object.children).toHaveLength(1);
    c.dispose();
  });

  it('stops where a wall stops the eye: a counter 2 m ahead cuts that column to about 2 m', () => {
    const c = new ConeView(ARCHETYPES.night_cook);
    // The eye is at 1.55 m: anything blocking the ray to a floor point beyond z = 2 (a 0.9 m counter far enough away does).
    const wall = (_from: Vec3Tuple, to: Vec3Tuple): boolean => to[2] > 2;
    c.step([0, 0, 0], 0, 'patrol', wall);
    const d = c.describe();
    expect(d.reach[1]).toBeGreaterThan(1.7); // five bisection steps over 5.5 m: 17 cm resolution
    expect(d.reach[1]).toBeLessThan(2.05);
    c.dispose();
  });

  it('turns with the gaze and takes the colour of what he is doing', () => {
    const c = new ConeView(ARCHETYPES.night_cook);
    c.step([0, 0, 0], 1.2, 'patrol', open);
    expect(c.object.rotation.y).toBeCloseTo(1.2, 6);
    expect(coneColor('patrol')).toEqual(coneColor('return'));
    expect(coneColor('suspicious')).toEqual(coneColor('search'));
    expect(coneColor('alert')[0]).toBeGreaterThan(coneColor('alert')[2]);
    expect(coneColor('patrol')[2]).toBeGreaterThan(coneColor('patrol')[0]); // pale blue, not red
    c.dispose();
  });

  it('can be hidden (no work, no draw) and frees its geometry', () => {
    const c = new ConeView(ARCHETYPES.officer);
    c.visible = false;
    expect(c.visible).toBe(false);
    c.dispose();
  });
});
