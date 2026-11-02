import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { DRAWER, EntryChoice, nearestResponder, KEYPAD, KEY_LABELS, PlatePresser, drawerSlide, newDrawer, newKeypadEntry, plateOf, plateUnder, plateWorld, pressKey, pullDrawer, stepDrawer, toPadLocal, PAD_THREAT, padThreatYaw, pickPadThreat } from './heist';

const DT = 1 / 60;
const PAD = { pos: [1.5, 0, 0.8] as Vec3Tuple, yaw: Math.PI / 2 };

describe('heist keypad (P5-015)', () => {
  it('lays the 12 plates out 3 by 4 in phone order, 0.22 m each, the 1 row nearest the door', () => {
    expect(KEY_LABELS).toHaveLength(12);
    expect(KEYPAD.plate).toBe(0.22);
    const w = (k: string): Vec3Tuple => plateWorld(PAD, plateOf(k));
    // Facing the door (+x here, yaw PI/2): the 1 row is farthest along +x, the * 0 # row nearest.
    expect(w('2')[0]).toBeGreaterThan(w('5')[0]);
    expect(w('5')[0]).toBeGreaterThan(w('0')[0]);
    // Yaw PI/2 faces +x, so the rat's left is -z: the 1 is left of the 3.
    expect(w('1')[2]).toBeLessThan(w('3')[2]);
    expect(toPadLocal(PAD, w('1'))[0]).toBeGreaterThan(toPadLocal(PAD, w('3'))[0]);
    expect(Math.hypot(w('1')[0] - w('2')[0], w('1')[2] - w('2')[2])).toBeCloseTo(KEYPAD.plate + KEYPAD.gap, 6);
    for (let i = 0; i < 12; i++) expect(plateUnder(PAD, plateWorld(PAD, i))).toBe(i);
    // A seam between plates presses nothing.
    const a = plateWorld(PAD, plateOf('4'));
    const b = plateWorld(PAD, plateOf('5'));
    expect(plateUnder(PAD, [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2])).toBe(-1);
    // In the air over a plate: nothing.
    expect(plateUnder(PAD, [a[0], a[1] + 0.2, a[2]])).toBe(-1);
  });

  it('accepts only the saved digits in order and opens on the last one', () => {
    const e = newKeypadEntry('4071');
    expect(pressKey(e, '4')).toEqual({ kind: 'digit', key: '4', typed: '4' });
    expect(pressKey(e, '0').kind).toBe('digit');
    expect(pressKey(e, '7').kind).toBe('digit');
    expect(pressKey(e, '1')).toEqual({ kind: 'ok', key: '1', typed: '4071' });
    expect(e.open).toBe(true);
    // Open: presses are ignored.
    expect(pressKey(e, '9').kind).toBe('ignored');
    // Any other order of the same digits never opens.
    const f = newKeypadEntry('4071');
    for (const k of ['1', '7', '0', '4']) pressKey(f, k);
    expect(f.open).toBe(false);
  });

  it('a wrong digit buzzes and resets the entry', () => {
    const e = newKeypadEntry('4071');
    pressKey(e, '4');
    pressKey(e, '0');
    const r = pressKey(e, '5');
    expect(r).toEqual({ kind: 'wrong', key: '5', wrongs: 1, alarm: false, had: '40' });
    expect(e.typed).toBe('');
    // After the reset the code starts again from its first digit: the 7 that would have been next is wrong now.
    expect(pressKey(e, '7').kind).toBe('wrong');
    expect(pressKey(e, '4').kind).toBe('digit');
    // * and # are never digits of a code.
    expect(pressKey(e, '#').kind).toBe('wrong');
  });

  it('three wrongs in a row ring the alarm once, and a right digit breaks the row', () => {
    const e = newKeypadEntry('4071');
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 1, alarm: false });
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 2, alarm: false });
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 3, alarm: true });
    // The row starts again after the alarm.
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 1, alarm: false });
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 2, alarm: false });
    expect(pressKey(e, '4').kind).toBe('digit');
    expect(pressKey(e, '9')).toMatchObject({ kind: 'wrong', wrongs: 1, alarm: false });
    // The code still opens after an alarm.
    for (const k of ['4', '0', '7']) pressKey(e, k);
    expect(pressKey(e, '1').kind).toBe('ok');
  });

  it('a dark pad (no valid code) ignores every press', () => {
    for (const code of [null, '12', 'abcd', '12345']) {
      const e = newKeypadEntry(code);
      expect(e.code).toBeNull();
      expect(pressKey(e, '1').kind).toBe('ignored');
    }
  });

  it('a plate presses only after the feet stand still on it for the dwell, once until the feet leave it', () => {
    const pr = new PlatePresser(PAD);
    const p5 = plateWorld(PAD, plateOf('5'));
    let pressedAt = -1;
    for (let i = 0; i < 60; i++) {
      if (pr.step(DT, p5) === plateOf('5')) {
        pressedAt = i;
        break;
      }
    }
    // The first step only measures the speed; then `dwell` s of standing.
    expect(pressedAt).toBeGreaterThan(0);
    expect((pressedAt) * DT).toBeGreaterThanOrEqual(KEYPAD.dwell - 1e-9);
    expect((pressedAt) * DT).toBeLessThan(KEYPAD.dwell + 2 * DT);
    // Standing on: no second press.
    for (let i = 0; i < 120; i++) expect(pr.step(DT, p5)).toBe(-1);
    // Off and back on: it presses again.
    const off: Vec3Tuple = [p5[0], p5[1], p5[2] + 0.4];
    for (let i = 0; i < 10; i++) pr.step(DT, off);
    let again = false;
    for (let i = 0; i < 40 && !again; i++) again = pr.step(DT, p5) === plateOf('5');
    expect(again).toBe(true);
  });

  it('walking across the pad at a walk presses nothing', () => {
    const pr = new PlatePresser(PAD);
    const from = plateWorld(PAD, plateOf('*'));
    const to = plateWorld(PAD, plateOf('3'));
    const len = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const speed = 0.5;
    const n = Math.ceil(len / speed / DT);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      expect(pr.step(DT, [from[0] + (to[0] - from[0]) * u, from[1], from[2] + (to[2] - from[2]) * u])).toBe(-1);
    }
  });
});

describe('heist drawer (P5-015)', () => {
  it('opens exactly DRAWER.open s after the pull and slides out its travel', () => {
    const d = newDrawer();
    expect(DRAWER.open).toBe(1);
    expect(pullDrawer(d)).toBe(true);
    expect(pullDrawer(d)).toBe(false);
    let t = 0;
    let opened = -1;
    let last = 0;
    for (let i = 0; i < 120 && opened < 0; i++) {
      const s = drawerSlide(d);
      expect(s).toBeGreaterThanOrEqual(last - 1e-12);
      last = s;
      if (stepDrawer(d, DT)) opened = t + DT;
      t += DT;
    }
    expect(opened).toBeCloseTo(DRAWER.open, 6);
    expect(d.open).toBe(true);
    expect(drawerSlide(d)).toBe(DRAWER.travel);
    expect(stepDrawer(d, DT)).toBe(false);
    expect(pullDrawer(d)).toBe(false);
  });

  it('is half out at half time (eased), still closed before the pull', () => {
    const d = newDrawer();
    expect(drawerSlide(d)).toBe(0);
    expect(stepDrawer(d, 0.5)).toBe(false);
    pullDrawer(d);
    stepDrawer(d, 0.5);
    expect(drawerSlide(d)).toBeCloseTo(DRAWER.travel / 2, 6);
    expect(d.open).toBe(false);
  });
});

describe('heist entry choice (P5-015)', () => {
  it('commits to the first entrance walked into and carries its id, once', () => {
    const c = new EntryChoice([
      { id: 'vent_a', min: [-1.7, -0.1, -1.2], max: [-1.3, 0.3, -0.8] },
      { id: 'vent_b', min: [1.3, -0.1, -1.2], max: [1.7, 0.3, -0.8] },
    ]);
    expect(c.step([0, 0, -2])).toBeNull();
    expect(c.step([1.5, 0, -1.0])).toBe('vent_b');
    expect(c.chosen).toBe('vent_b');
    expect(c.step([-1.5, 0, -1.0])).toBeNull();
    expect(c.step([1.5, 0, -1.0])).toBeNull();
    c.reset();
    expect(c.step([-1.5, 0, -1.0])).toBe('vent_a');
  });
});

describe('heist alarm responder (P5-015)', () => {
  it('sends the nearest officer, never another kind of human', () => {
    const at: Vec3Tuple = [0, 0, 0];
    const gs = [
      { id: 'cook', archetype: 'night_cook', pos: [0.5, 0, 0] as Vec3Tuple },
      { id: 'far', archetype: 'officer', pos: [6, 0, 0] as Vec3Tuple },
      { id: 'near', archetype: 'officer', pos: [0, 0, -3] as Vec3Tuple },
    ];
    expect(nearestResponder(gs, at)).toBe('near');
    expect(nearestResponder(gs.slice(0, 1), at)).toBeNull();
  });
});

describe('P5-083 pad camera threat', () => {
  const feet: [number, number, number] = [0, 0, 0];
  const man = (id: string, state: string, x: number, z: number, y = 0) => ({ id, state, pos: [x, y, z] as [number, number, number] });
  it('picks the nearest human who is not calm within enter m, on the same floor', () => {
    expect(pickPadThreat([man('a', 'patrol', 1, 0), man('b', 'idle', 0.5, 0)], feet, null)).toBeNull();
    expect(pickPadThreat([man('a', 'search', 3.5, 0), man('b', 'alert', 2, 0)], feet, null)).toBe('b');
    expect(pickPadThreat([man('a', 'search', PAD_THREAT.enter + 0.05, 0)], feet, null)).toBeNull();
    expect(pickPadThreat([man('a', 'search', 1, 0, 2.5)], feet, null)).toBeNull();
  });
  it('keeps the framed one out to leave m (no flicker at the edge), drops him when calm', () => {
    const d = (PAD_THREAT.enter + PAD_THREAT.leave) / 2;
    expect(pickPadThreat([man('a', 'search', d, 0)], feet, null)).toBeNull();
    expect(pickPadThreat([man('a', 'search', d, 0)], feet, 'a')).toBe('a');
    expect(pickPadThreat([man('a', 'search', PAD_THREAT.leave + 0.05, 0)], feet, 'a')).toBeNull();
    expect(pickPadThreat([man('a', 'patrol', 1, 0)], feet, 'a')).toBeNull();
  });
  it('looks from the rat toward him, leaned at most lean rad toward the pad heading', () => {
    // Him due south (yaw PI), the pad heading west (-PI/2): leaned by lean toward west.
    const y = padThreatYaw(-Math.PI / 2, feet, [0, 0, -2]);
    expect(Math.abs(Math.atan2(Math.sin(y - (Math.PI + PAD_THREAT.lean)), Math.cos(y - (Math.PI + PAD_THREAT.lean))))).toBeLessThan(1e-9);
    // Him almost along the heading: the look is the heading.
    expect(padThreatYaw(0, feet, [0.1, 0, 2])).toBeCloseTo(0, 9);
  });
});
