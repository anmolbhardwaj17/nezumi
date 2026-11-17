import { describe, expect, it } from 'vitest';
import { contextButtons, shortVerb, type HudTouchContext } from './contextButtons';
import { STICK, stickBegin, stickMove, stickOutput, stickTravel, touchGait } from './touchStick';
import { shouldOffer } from './fullscreenOffer';
import { subtitleClearRight, touchRole, touchUnit } from './touchControls';
import { needsReset } from './noZoom';

const none: HudTouchContext = { prompt: null, gadget: null, throwLeft: null, ally: null, fight: null };
const actions = (h: HudTouchContext, p: Parameters<typeof contextButtons>[1]): string[] => contextButtons(h, p).map((b) => b.action);

describe('context buttons (P7-007)', () => {
  it('on open floor: jump, sneak, squeak and rear up only', () => {
    expect(actions(none, { mode: 'ground', squeakCooldown: 0 }).sort()).toEqual(['jump', 'rear', 'sneak', 'squeak']);
  });
  it('a prompt adds its one context button with its verb', () => {
    const b = contextButtons({ ...none, prompt: { action: 'interact', verb: 'Hide' } }, { mode: 'ground' });
    expect(b.find((x) => x.slot === 'context')).toMatchObject({ action: 'interact', label: 'Hide' });
    const g = contextButtons({ ...none, prompt: { action: 'gnaw', verb: 'Chew through the rope' } }, { mode: 'ground' });
    expect(g.find((x) => x.slot === 'context')).toMatchObject({ action: 'gnaw', label: 'Chew' });
    const h = contextButtons({ ...none, prompt: { action: 'gadget', verb: 'Hook' }, gadget: 'thread_line' }, { mode: 'ground' });
    expect(h.filter((x) => x.action === 'gadget')).toHaveLength(1);
  });
  it('no squeak while carrying, hidden, cooling down or in the air', () => {
    for (const p of [{ mode: 'ground', carrying: 'capsule' }, { mode: 'hide', hidden: true }, { mode: 'ground', squeakCooldown: 0.5 }, { mode: 'air' }]) {
      expect(actions(none, p)).not.toContain('squeak');
    }
  });
  it('hidden: a Leave button, no squeak or rear up', () => {
    const b = contextButtons(none, { mode: 'hide', hidden: true });
    expect(b.find((x) => x.slot === 'context')).toMatchObject({ action: 'interact', label: 'Leave' });
    expect(b.map((x) => x.action)).not.toContain('squeak');
  });
  it('climbing: Jump reads Leap off, no rear up', () => {
    const b = contextButtons(none, { mode: 'climb' });
    expect(b.find((x) => x.action === 'jump')?.label).toBe('Leap off');
    expect(b.map((x) => x.action)).not.toContain('rear');
  });
  it('a fight adds bite and dodge (block with the shield); Ginko adds her two', () => {
    expect(actions({ ...none, fight: { shield: true } }, { mode: 'ground' })).toEqual(expect.arrayContaining(['attack', 'dodge', 'block']));
    expect(actions({ ...none, ally: { holdWord: 'Wait' } }, { mode: 'ground' })).toEqual(expect.arrayContaining(['ally_hold', 'ally_distract']));
    expect(actions(none, { mode: 'ground' })).not.toContain('attack');
  });
  it('sneak is a toggle that shows its state', () => {
    expect(contextButtons(none, { mode: 'ground', sneaking: true }).find((b) => b.action === 'sneak')).toMatchObject({ kind: 'toggle', on: true });
  });
  it('slots never repeat', () => {
    const all = contextButtons({ prompt: { action: 'interact', verb: 'Pick up' }, gadget: 'thread_line', throwLeft: 2, ally: { holdWord: 'Wait' }, fight: { shield: true } }, { mode: 'ground' });
    expect(new Set(all.map((b) => b.slot)).size).toBe(all.length);
  });
  it('P7-342: a fight verb the hint names gets its button outside a fight', () => {
    const crow = { ...none, hintActions: ['dodge'] };
    expect(actions(crow, { mode: 'ground' })).toContain('dodge');
    expect(actions(crow, { mode: 'hide', hidden: true })).not.toContain('dodge');
    expect(actions(crow, { mode: 'climb' })).not.toContain('dodge');
    expect(actions({ ...none, hintActions: ['attack'] }, { mode: 'ground' })).toContain('attack');
    // Block only with the shield in the slot.
    expect(actions({ ...none, hintActions: ['block'] }, { mode: 'ground' })).not.toContain('block');
    expect(actions({ ...none, hintActions: ['block'] }, { mode: 'ground', shield: { equipped: true } })).toContain('block');
    // No double: in a fight, or with the Takedown prompt on the context button.
    const fight = contextButtons({ ...none, fight: { shield: false }, hintActions: ['dodge', 'attack'] }, { mode: 'ground' });
    expect(fight.filter((b) => b.action === 'dodge')).toHaveLength(1);
    const td = contextButtons({ ...none, prompt: { action: 'attack', verb: 'Takedown' }, hintActions: ['attack'] }, { mode: 'ground' });
    expect(td.filter((b) => b.action === 'attack')).toHaveLength(1);
  });
  it('P7-342: throw shows where a throw can leave (ground or a balance line, mouth empty)', () => {
    expect(actions({ ...none, throwLeft: 2 }, { mode: 'balance' })).toContain('throw');
    expect(actions({ ...none, throwLeft: 2 }, { mode: 'ground', carrying: 'capsule' })).not.toContain('throw');
    expect(actions({ ...none, throwLeft: 2 }, { mode: 'climb' })).not.toContain('throw');
  });
  it('short verbs', () => {
    expect(shortVerb('Hide')).toBe('Hide');
    expect(shortVerb('Talk to Ginko')).toBe('Talk');
    expect(shortVerb('Pick up the ledger')).toBe('Pick up');
  });
});

describe('floating stick (P7-007)', () => {
  it('deadzone, full push, sprint past the rim, the base follows a long drag', () => {
    const r = STICK.radius;
    const s = stickBegin(100, 300);
    expect(stickOutput(stickMove(s, 103, 300)).x).toBe(0);
    const up = stickOutput(stickMove(s, 100, 300 - r));
    expect(up.y).toBeCloseTo(1);
    expect(up.sprint).toBe(false);
    expect(stickOutput(stickMove(s, 100, 300 - r * 1.3)).sprint).toBe(true);
    const far = stickMove(s, 100 + r * 3, 300);
    expect(far.ox).toBeCloseTo(100 + r * (3 - STICK.followAt));
    expect(stickOutput(far).x).toBeCloseTo(1);
  });
});

describe('touch layout (P7-007)', () => {
  it('the button unit keeps every button (0.9 u and up) over 44 px on a phone and grows on a tablet', () => {
    expect(touchUnit(844, 390) * 0.9).toBeGreaterThanOrEqual(44);
    expect(touchUnit(1024, 768)).toBeGreaterThan(touchUnit(844, 390));
    expect(touchUnit(2732, 2048)).toBeLessThanOrEqual(70);
  });
  it('full screen is offered once, only where it works', () => {
    expect(shouldOffer({ offered: false, declined: false, supported: true, active: false })).toBe(true);
    expect(shouldOffer({ offered: true, declined: false, supported: true, active: false })).toBe(false);
    expect(shouldOffer({ offered: false, declined: true, supported: true, active: false })).toBe(false);
    expect(shouldOffer({ offered: false, declined: false, supported: false, active: false })).toBe(false);
  });
});

describe('subtitle box clear of the buttons (P7-295)', () => {
  it('ends left of Rear up with a gap of 0.45 units on open floor', () => {
    // Rear up: centre 4.3 units from the cluster corner, 1 unit wide; the cluster is 0.3 units in.
    expect(subtitleClearRight(['jump', 'sneak', 'squeak', 'rear'], 60)).toBeCloseTo((0.3 + 4.3 + 0.5 + 0.45) * 60, 5);
  });
  it('moves further left when the ally buttons show', () => {
    expect(subtitleClearRight(['jump', 'sneak', 'ally_hold', 'ally_distract'], 60)).toBeCloseTo((0.3 + 5.55 + 0.5 + 0.45) * 60, 5);
  });
  it('ignores buttons above the subtitle band and never goes under 5.3 units', () => {
    expect(subtitleClearRight(['jump', 'dodge', 'block'], 60)).toBeCloseTo(5.3 * 60, 5);
    expect(subtitleClearRight([], 52)).toBeCloseTo(5.3 * 52, 5);
  });
});

describe('touch roles and zoom guard (P7-336)', () => {
  it('the left half takes the stick once, the right half the look', () => {
    expect(touchRole(100, 844, false)).toBe('stick');
    expect(touchRole(100, 844, true)).toBeNull();
    expect(touchRole(600, 844, false)).toBe('look');
    expect(touchRole(600, 844, true)).toBe('look');
    expect(touchRole(421.9, 844, false)).toBe('stick');
    expect(touchRole(422, 844, false)).toBe('look');
  });
  it('a zoomed page asks for a reset, scale 1 does not', () => {
    expect(needsReset(1)).toBe(false);
    expect(needsReset(1.005)).toBe(false);
    expect(needsReset(2)).toBe(true);
    expect(needsReset(undefined)).toBe(false);
    expect(needsReset(Number.NaN)).toBe(false);
  });
});

describe('touch gait (P7-336)', () => {
  const o = { sneakFrac: 0.45 / 1.1, canCreep: true, sneakOn: false };
  it('a small push sneaks, a deeper one walks, eased, the full walk from 0.9 depth', () => {
    expect(touchGait(0, o)).toEqual({ mag: 0, creep: false });
    const a = touchGait(0.2, o);
    expect(a.creep).toBe(true);
    expect(a.mag).toBeCloseTo(0.7);
    expect(touchGait(0.49, o).creep).toBe(true);
    const b = touchGait(0.5, o);
    expect(b.creep).toBe(false);
    // The walk band starts at the sneak band's top speed (sneak speed), so the speed never jumps.
    expect(b.mag).toBeCloseTo(o.sneakFrac);
    const c = touchGait(0.8, o).mag;
    expect(c).toBeGreaterThan(0.85);
    expect(c).toBeLessThan(1);
    expect(touchGait(0.9, o).mag).toBe(1);
    expect(touchGait(1, o).mag).toBe(1);
  });
  it('no creep (a climb, a fight, Toggle sneak): the low band is a slow walk at sneak speeds', () => {
    const g = touchGait(0.2, { ...o, canCreep: false });
    expect(g.creep).toBe(false);
    expect(g.mag).toBeCloseTo(0.7 * o.sneakFrac);
  });
  it('with Sneak on, every depth is the sneak gait, full from half depth', () => {
    expect(touchGait(0.2, { ...o, sneakOn: true })).toEqual({ mag: 0.7, creep: false });
    expect(touchGait(0.8, { ...o, sneakOn: true }).mag).toBe(1);
  });
  it('the knob travel is a thumb, 50 to 60 px, whatever the screen', () => {
    expect(stickTravel(52)).toBeCloseTo(50.27, 1);
    expect(stickTravel(70)).toBe(60);
    expect(stickTravel(40)).toBe(50);
  });
});
