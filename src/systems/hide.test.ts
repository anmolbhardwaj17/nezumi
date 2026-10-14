import { describe, expect, it } from 'vitest';
import { hideFits, hideSpotAt, type HideSpot } from './hide';

const spots: HideSpot[] = [
  { id: 'a', kind: 'cloth', pos: [0, 0, 0], radius: 0.2 },
  { id: 'b', kind: 'cans', pos: [0.3, 0, 0], radius: 0.2 },
  { id: 'up', kind: 'under', pos: [2, 0.4, 2], radius: 0.3 },
];

describe('hideFits (P2-033)', () => {
  it('a bulky carry fits only a roomy spot; an empty mouth fits every spot', () => {
    const pocket: HideSpot = { id: 'p', kind: 'under', pos: [0, 0, 0], radius: 0.2 };
    const wide: HideSpot = { ...pocket, id: 'w', roomy: true };
    expect(hideFits(pocket, false)).toBe(true);
    expect(hideFits(pocket, true)).toBe(false);
    expect(hideFits(wide, true)).toBe(true);
  });
});

describe('hideSpotAt', () => {
  it('finds the spot whose circle holds the feet, nearest centre first', () => {
    expect(hideSpotAt(spots, [0.05, 0, 0])?.id).toBe('a');
    expect(hideSpotAt(spots, [0.25, 0, 0])?.id).toBe('b');
    expect(hideSpotAt(spots, [0.15, 0, 0])?.id).toBe('a');
  });
  it('is null outside every circle or at the wrong height', () => {
    expect(hideSpotAt(spots, [1, 0, 1])).toBeNull();
    expect(hideSpotAt(spots, [2, 0, 2])).toBeNull();
    expect(hideSpotAt(spots, [2, 0.45, 2])?.id).toBe('up');
  });
});

import { HIDE, nearestHuman, hideFocusId, hideIdle, hideInteractable, isHiddenMode, leavesHide, type HideIntent } from './hide';
import { pickFocus, type Interactable } from './interact';

const idle: HideIntent = { move: 0, jump: false, interact: false, squeak: false, gnaw: false };

describe('leaving a hiding place', () => {
  it('stands still: stays', () => {
    expect(leavesHide(idle)).toBe(false);
    expect(leavesHide({ ...idle, move: HIDE.leaveMove })).toBe(false);
  });
  it('moving leaves', () => {
    expect(leavesHide({ ...idle, move: 0.31 })).toBe(true);
    expect(leavesHide({ ...idle, move: 1 })).toBe(true);
  });
  it('any action leaves: jump, interact, squeak, gnaw', () => {
    for (const k of ['jump', 'interact', 'squeak', 'gnaw'] as const) expect(leavesHide({ ...idle, [k]: true }), k).toBe(true);
  });
  it('idle means nothing asked for', () => {
    expect(hideIdle(idle)).toBe(true);
    expect(hideIdle({ ...idle, move: 0.5 })).toBe(false);
    expect(hideIdle({ ...idle, interact: true })).toBe(false);
  });
});

describe('the hidden rule', () => {
  it('is hidden only in the hide mode, not merely standing in a spot', () => {
    expect(isHiddenMode('hide')).toBe(true);
    for (const m of ['ground', 'air', 'hang', 'mantle', 'climb', 'squeeze', 'gnaw']) expect(isHiddenMode(m), m).toBe(false);
  });
});

describe('the Hide prompt', () => {
  const spot: HideSpot = { id: 'a', kind: 'cloth', pos: [0, 0, 0], radius: 0.2 };
  it('is a weak interactable with the verb Hide and a stable id', () => {
    const it = hideInteractable(spot);
    expect(it.prompt).toBe('Hide');
    expect(it.id).toBe(hideFocusId(spot));
    expect(it.kind).toBe('hide');
    expect(it.weak).toBe(true);
    expect(it.anyFacing).toBe(true);
    expect(it.radius).toBeCloseTo(0.2 + HIDE.reach, 6);
  });
  it('shows next to the spot and loses a tie to a lever that is about as near', () => {
    const hide = hideInteractable(spot);
    expect(pickFocus([hide], [0.25, 0, 0], [0, 1], false)?.id).toBe(hide.id);
    expect(pickFocus([hide], [0.5, 0, 0], [0, 1], false)).toBeNull();
    // facing away from the spot does not hide the prompt
    expect(pickFocus([hide], [0.25, 0, 0], [1, 0], false)?.id).toBe(hide.id);
    expect(pickFocus([hide], [0, 0, -0.25], [0, -1], false)?.id).toBe(hide.id);
    const lever: Interactable = { id: 'lever', kind: 'lever', pos: [0.3, 0, 0], radius: 0.3, prompt: 'Pull' };
    // the rat is nearer the spot (0.1) than the lever (0.2) but the lever wins within the weak penalty
    expect(pickFocus([hide, lever], [0.1, 0, 0], [0, 1], false)?.id).toBe('lever');
    // far from the lever, the spot is what is in reach
    expect(pickFocus([hide, lever], [-0.2, 0, 0], [0, 1], false)?.id).toBe(hide.id);
  });
});

describe('nearestHuman', () => {
  it('picks the closest human in range, none beyond it', () => {
    const hs: [number, number, number][] = [[1, 0, 0], [0.4, 0, 0.3], [5, 0, 5]];
    expect(nearestHuman(hs, 0, 0, HIDE.cameraAvoidRange)).toEqual({ x: 0.4, z: 0.3 });
    expect(nearestHuman([[5, 0, 5]], 0, 0, HIDE.cameraAvoidRange)).toBeNull();
    expect(nearestHuman([], 0, 0, 1)).toBeNull();
  });
});

import { hideFeet, hideYaw } from './hide';
import { SHOTENGAI_HIDE_SPOTS } from '../world/regions/shotengai/layout';
import { SG, SHUTTER_GAP } from '../world/regions/shotengai/layout';

describe('lengthwise hide spots (P2-172)', () => {
  const slot: HideSpot = { id: 'slot', kind: 'under', pos: [0, 0, 0], radius: 0.2, along: Math.PI / 2 };
  it('turns to the nearer end of the slot and shifts the feet forward along it', () => {
    expect(hideYaw(slot, 0.3)).toBeCloseTo(Math.PI / 2);
    expect(hideYaw(slot, -0.3)).toBeCloseTo(-Math.PI / 2);
    expect(hideYaw(slot, Math.PI + 0.4)).toBeCloseTo(-Math.PI / 2);
    const f = hideFeet(slot, Math.PI / 2);
    expect(f[0]).toBeCloseTo(HIDE.alongShift);
    expect(f[2]).toBeCloseTo(0);
    // A plain spot keeps the facing and the middle.
    const plain: HideSpot = { id: 'p', kind: 'cloth', pos: [1, 0, 2], radius: 0.2 };
    expect(hideYaw(plain, 1.2)).toBe(1.2);
    expect(hideFeet(plain, 1.2)).toEqual([1, 0, 2]);
  });
  it('the pawn shop shutter gap holds the whole rat: snout 0.16 m ahead, rump and tail 0.3 m behind, 3 cm each side, inside the pocket', () => {
    const gap = SHOTENGAI_HIDE_SPOTS.find((h) => h.id === 'hide_shutter_gap');
    expect(gap?.along).toBeDefined();
    if (!gap) return;
    for (const from of [0, Math.PI, Math.PI / 2, -Math.PI / 2, 2.5]) {
      const yaw = hideYaw(gap, from);
      const f = hideFeet(gap, yaw);
      const xs = [f[0] + Math.sin(yaw) * 0.16, f[0] - Math.sin(yaw) * 0.3];
      expect(Math.min(...xs)).toBeGreaterThan(SHUTTER_GAP.x0 + 0.02);
      expect(Math.max(...xs)).toBeLessThan(SHUTTER_GAP.x1 - 0.02);
      // North row: the shutter face is at z -front, the pocket's back wall at -(front + 0.15).
      expect(f[2] + 0.03).toBeLessThan(-SG.front - 0.01);
      expect(f[2] - 0.03).toBeGreaterThan(-SG.front - 0.15);
    }
  });
});
