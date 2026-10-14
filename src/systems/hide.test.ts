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
