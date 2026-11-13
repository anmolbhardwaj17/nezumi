import { describe, expect, it } from 'vitest';
import { promptIconId } from './promptIcon';

describe('promptIconId', () => {
  it('names the drawn icon of a focus', () => {
    expect(promptIconId('hook:h1', 'Hook')).toBe('icon_hook_point');
    expect(promptIconId('takedown:g1', 'Takedown')).toBe('icon_sneak_takedown');
    expect(promptIconId('valve_a', 'Hold to turn')).toBe('icon_valve_wheel');
    expect(promptIconId('gnaw:wire', 'Bite the cables')).toBe('icon_cable_bundle');
    expect(promptIconId('gnaw:b1', 'Bite through the bolt')).toBe('icon_neon_bolt');
    expect(promptIconId('m46_c1', 'Free Tetsu')).toBe('icon_cage_lock_string');
    expect(promptIconId('m07_cage', 'Chew through the string')).toBe('icon_cage_lock_string');
    expect(promptIconId('stove', 'Cook')).toBe('icon_cooking_pot');
  });
  it('leaves everything else a key and a word', () => {
    expect(promptIconId('zip:z1', 'Zip line')).toBeNull();
    expect(promptIconId(null, 'Drop')).toBeNull();
    expect(promptIconId('door', 'Open')).toBeNull();
  });
});
