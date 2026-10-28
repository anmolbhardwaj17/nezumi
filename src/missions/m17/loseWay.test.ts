import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { M17_MISSION } from '../defs/M17';
import { LOSE_DEFAULT, LOSE_WAYS, loseWayFor } from './data';

const at = (n: string): Vec3Tuple => [...(SHOTENGAI_ANCHORS[n]?.pos as Vec3Tuple)];
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * P4-063: the lose step's marker follows the nearest way to lose the tail (a vending slot by default, the drainpipe, the bike
 * rail, the pawn shop gap) and never points back at the start corner (ramen_noren) from the vending row.
 */
describe('M17 lose step marker (P4-063)', () => {
  it('the def marker is the vending slot, and the text names the place and the action', () => {
    const lose = M17_MISSION.objectives.find((o) => o.id === 'm17_lose');
    expect(lose?.marker).toBe('m17_slot');
    expect(lose?.text).toMatch(/^Lose the two rats: squeeze under a vending machine, or climb/);
    expect(LOSE_WAYS.some((w) => w.id === LOSE_DEFAULT)).toBe(true);
  });

  it('at the vending row the marker is a vending slot, not the start corner', () => {
    const row = at('vending_row');
    const w = loseWayFor(row, null);
    expect(w.id.startsWith('vending_slot_')).toBe(true);
    expect(flat(w.at, row)).toBeLessThan(1.2);
    expect(flat(w.at, at('ramen_noren'))).toBeGreaterThan(5);
  });

  it('follows the nearest way, with a 1 m margin before it changes', () => {
    // By the drainpipe (the start corner): the drainpipe.
    expect(loseWayFor(at('a_drainpipe'), null).id).toBe('drainpipe');
    // By the bike rack: the bin up to the rail.
    expect(loseWayFor(at('b_bin'), LOSE_DEFAULT).id).toBe('bike_rail');
    // Halfway between two slots it keeps the one it shows.
    const mid: Vec3Tuple = [(LOSE_WAYS[0]!.at[0] + LOSE_WAYS[1]!.at[0]) / 2, 0, LOSE_WAYS[0]!.at[2] - 0.5];
    expect(loseWayFor(mid, 'vending_slot_0').id).toBe('vending_slot_0');
    expect(loseWayFor(mid, 'vending_slot_1').id).toBe('vending_slot_1');
  });
});
