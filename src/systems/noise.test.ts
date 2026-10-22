import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionRadius, CLUTTER_NOISE, clutterNoiseRadius, isSurface, knockRadius, landRadius, StepCounter, stepRadius, SURFACE_INFO, SURFACES } from './noise';
import { ARCHETYPES } from '../actors/ai/tuning';

describe('noise model', () => {
  it('sneak is much quieter than walk, and sprint louder', () => {
    expect(stepRadius('tile', 'sneak')).toBeLessThan(stepRadius('tile', 'walk') * 0.4);
    expect(stepRadius('tile', 'sprint')).toBeGreaterThan(stepRadius('tile', 'walk') * 1.5);
  });

  it('tile and metal are loud, cloth and cardboard quiet', () => {
    expect(stepRadius('metal', 'walk')).toBeGreaterThan(stepRadius('tile', 'walk'));
    expect(stepRadius('cloth', 'walk')).toBeLessThan(stepRadius('tile', 'walk') * 0.5);
    expect(stepRadius('cardboard', 'walk')).toBeLessThan(stepRadius('tile', 'walk') * 0.5);
  });

  it('a dish buff multiplier scales the radius', () => {
    expect(stepRadius('tile', 'walk', 0.7)).toBeCloseTo(stepRadius('tile', 'walk') * 0.7);
  });

  it('landing noise grows with the fall height (P2-065: 0.1 + 2.0 x sqrt(height)), none without a fall', () => {
    expect(landRadius('tile', 3)).toBeGreaterThan(landRadius('tile', 0.5));
    expect(landRadius('tile', -2)).toBe(0);
    expect(landRadius('tile', 0.5)).toBeCloseTo(0.1 + 2 * Math.sqrt(0.5), 9);
  });

  it('a squeak ignores the surface; a knock grows with impact speed', () => {
    expect(actionRadius('squeak', 'cloth')).toBe(actionRadius('squeak', 'metal'));
    expect(knockRadius(2)).toBeGreaterThan(knockRadius(0.5));
  });

  it('a can falling onto a steel tray carries 5 to 6 m (a guard across the room hears it), a gentle bump on cloth stays small', () => {
    expect(knockRadius(0.75, 'metal')).toBeGreaterThan(5);
    expect(knockRadius(0.75, 'metal')).toBeLessThan(6);
    expect(knockRadius(0.7, 'cloth')).toBeLessThan(knockRadius(0.75, 'metal') / 1.8);
  });

  it('clutter (P2B-029): a brushed cap or receipt is at most 0.5 m, and no human ear hears it past 0.5 m', () => {
    expect(CLUTTER_NOISE.max).toBeLessThanOrEqual(0.5);
    const humans = Object.entries(ARCHETYPES).filter(([id]) => id !== 'cat');
    const keenest = Math.max(...humans.map(([, a]) => a.hearing));
    for (const sound of ['metal', 'paper'] as const) {
      for (const v of [0, 0.1, 0.5, 1.2, 3, 50]) {
        const r = clutterNoiseRadius(v, sound);
        expect(r).toBeGreaterThan(0);
        expect(r).toBeLessThanOrEqual(0.5);
        expect(r * keenest).toBeLessThan(0.5);
      }
    }
    // Quieter than any footstep the rat makes walking past it, and paper quieter than metal.
    expect(clutterNoiseRadius(1.2, 'metal')).toBeLessThan(stepRadius('tile', 'walk'));
    expect(clutterNoiseRadius(0.5, 'paper')).toBeLessThan(clutterNoiseRadius(0.5, 'metal'));
  });

  it('every surface has a step sound id and isSurface agrees', () => {
    for (const s of SURFACES) {
      expect(SURFACE_INFO[s].step).toMatch(/^sfx_rat_step_/);
      expect(isSurface(s)).toBe(true);
    }
    expect(isSurface('lava')).toBe(false);
  });

  it('P4-022 the shrine: gravel is x1.8 of tile, stone (concrete) x0.8, wood x0.7, for steps at every speed and for landings', () => {
    for (const style of ['sneak', 'walk', 'sprint'] as const) {
      expect(stepRadius('gravel', style) / stepRadius('tile', style)).toBeCloseTo(1.8, 9);
      expect(stepRadius('concrete', style) / stepRadius('tile', style)).toBeCloseTo(0.8, 9);
      expect(stepRadius('wood', style) / stepRadius('tile', style)).toBeCloseTo(0.7, 9);
    }
    expect(landRadius('gravel', 0.5) / landRadius('tile', 0.5)).toBeCloseTo(1.8, 9);
    // The walk step the inari_shrine_noise probe measures: 2.52 m on gravel, 1.12 m on stone, 1.40 m on tile.
    expect(stepRadius('gravel', 'walk')).toBeCloseTo(2.52, 9);
    expect(stepRadius('concrete', 'walk')).toBeCloseTo(1.12, 9);
    // Gravel is the loudest surface.
    for (const s of SURFACES) expect(SURFACE_INFO[s].loud).toBeLessThanOrEqual(SURFACE_INFO.gravel.loud);
  });

  it('GAME.md and TECH.md stealth rows agree with the surface table (gravel x1.8, stone x0.8)', () => {
    const game = fs.readFileSync('harness/design/GAME.md', 'utf8');
    const tech = fs.readFileSync('harness/design/TECH.md', 'utf8');
    const gravelRow = game.split('\n').find((l) => l.startsWith('| Gravel |')) ?? '';
    expect(gravelRow).toContain(`x${SURFACE_INFO.gravel.loud}`);
    expect(gravelRow).toContain(`Stone paths x${SURFACE_INFO.concrete.loud}`);
    const landRow = tech.split('\n').find((l) => l.startsWith('| Landing noise radius on tile')) ?? '';
    expect(landRow).toContain(`gravel ${SURFACE_INFO.gravel.loud}`);
    expect(landRow).toContain(`concrete ${SURFACE_INFO.concrete.loud}`);
    const shrine = tech.split('\n').find((l) => l.startsWith('Shrine surfaces (P4-022')) ?? '';
    expect(shrine).toContain(`x${SURFACE_INFO.gravel.loud} of tile`);
    expect(shrine).toContain(`x${SURFACE_INFO.concrete.loud}`);
    expect(shrine).toContain(`${stepRadius('gravel', 'walk').toFixed(2)} m`);
  });

  it('step cadence follows distance and keeps the remainder', () => {
    const c = new StepCounter();
    let n = 0;
    for (let i = 0; i < 60; i++) n += c.advance(0.9 / 60, 'walk'); // one second of walking
    expect(n).toBe(4); // 0.9 m / 0.22 m
    expect(c.advance(0.001, 'walk')).toBe(0);
  });
});
