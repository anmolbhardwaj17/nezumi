import { describe, expect, it } from 'vitest';
import { ACTION_DEFS, ACTION_IDS } from './actions';
import {
  defaultBindings,
  findConflicts,
  injectedBinding,
  parseBindings,
  rebindButton,
  resetAction,
  resolveAxis2,
  resolveButton,
  serializeBindings,
  type SourceFrame,
} from './bindings';
import type { InputDevice } from './device';
import { SourceLatch } from './device';
import { padToSources } from './gamepad';
import { InputManager } from './manager';

const frame = (o: Record<string, number>): SourceFrame => new Map(Object.entries(o));

describe('button resolution', () => {
  const b = defaultBindings();
  it('is down when any bound source is at threshold', () => {
    expect(resolveButton(b.jump, frame({ 'key:Space': 1 })).down).toBe(true);
    expect(resolveButton(b.jump, frame({ 'pad:b0': 1 })).down).toBe(true);
    expect(resolveButton(b.jump, frame({ 'key:KeyZ': 1 })).down).toBe(false);
  });
  it('respects analog thresholds (trigger attack at 0.4)', () => {
    expect(resolveButton(b.attack, frame({ 'pad:b7': 0.3 })).down).toBe(false);
    const r = resolveButton(b.attack, frame({ 'pad:b7': 0.6 }));
    expect(r.down).toBe(true);
    expect(r.value).toBeCloseTo(0.6);
  });
  it('every action has at least one binding', () => {
    for (const a of ACTION_IDS) expect(b[a].length).toBeGreaterThan(0);
  });
});

describe('axis combination', () => {
  const move = defaultBindings().move;
  it('wasd composite gives unit axes, opposite keys cancel', () => {
    expect(resolveAxis2(move, frame({ 'key:KeyW': 1 }), 0.016, true)).toEqual({ x: 0, y: 1 });
    expect(resolveAxis2(move, frame({ 'key:KeyA': 1, 'key:KeyD': 1 }), 0.016, true)).toEqual({ x: 0, y: 0 });
  });
  it('diagonal is normalised to length 1', () => {
    const v = resolveAxis2(move, frame({ 'key:KeyW': 1, 'key:KeyD': 1 }), 0.016, true);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    expect(v.x).toBeCloseTo(Math.SQRT1_2);
  });
  it('stick y is inverted (pad up = forward) and deadzone applies', () => {
    expect(resolveAxis2(move, frame({ 'pad:ls:x': 0.1, 'pad:ls:y': -0.1 }), 0.016, true)).toEqual({ x: 0, y: 0 });
    const v = resolveAxis2(move, frame({ 'pad:ls:x': 0, 'pad:ls:y': -1 }), 0.016, true);
    expect(v.y).toBeCloseTo(1);
  });
  it('keyboard plus stick combine and clamp to length 1', () => {
    const v = resolveAxis2(move, frame({ 'key:KeyW': 1, 'pad:ls:y': -1 }), 0.016, true);
    expect(v).toEqual({ x: 0, y: 1 });
  });
  it('look sums mouse delta and per-second stick without clamping', () => {
    const look = defaultBindings().look;
    const v = resolveAxis2(look, frame({ 'mouse:dx': 100, 'pad:rs:x': 1 }), 0.5, false);
    expect(v.x).toBeCloseTo(100 * 0.0022 + 2.8 * 0.5);
    expect(v.y).toBe(0);
  });
});

describe('rebinding model', () => {
  it('rebinds a slot and detects conflicts', () => {
    const m = rebindButton(defaultBindings(), 'interact', 0, 'key:KeyY');
    expect(m.interact[0]?.source).toBe('key:KeyY');
    expect(defaultBindings().interact[0]?.source).toBe('key:KeyE'); // original untouched
    expect(findConflicts(m, 'key:KeyY', 'interact')).toEqual([]);
    // P4-007: T is the throw.
    expect(findConflicts(m, 'key:KeyT', 'interact')).toEqual(['throw']);
    expect(findConflicts(m, 'key:KeyG', 'interact')).toEqual(['gadget']);
    expect(findConflicts(defaultBindings(), 'key:KeyW')).toEqual(['move']);
  });
  it('round-trips overrides through JSON and only stores changes', () => {
    const m = rebindButton(defaultBindings(), 'gnaw', 0, 'key:KeyZ');
    const json = serializeBindings(m);
    expect(Object.keys((JSON.parse(json) as { overrides: object }).overrides)).toEqual(['gnaw']);
    expect(parseBindings(json).gnaw[0]?.source).toBe('key:KeyZ');
    expect(resetAction(m, 'gnaw').gnaw).toEqual(defaultBindings().gnaw);
  });
  it('parse never throws and ignores bad data', () => {
    expect(parseBindings('not json')).toEqual(defaultBindings());
    expect(parseBindings(null)).toEqual(defaultBindings());
    const bad = JSON.stringify({ overrides: { nope: [], jump: [{ type: 'keys' }], sprint: [{ type: 'axes', x: 'a', y: 'b' }], dodge: [{ type: 'button', source: 'key:KeyV' }] } });
    const m = parseBindings(bad);
    expect(m.jump).toEqual(defaultBindings().jump);
    expect(m.sprint).toEqual(defaultBindings().sprint);
    expect(m.dodge[0]?.source).toBe('key:KeyV');
  });
});

describe('SourceLatch', () => {
  it('keeps a press that was released before the poll', () => {
    const l = new SourceLatch();
    l.set('key:KeyE', 1);
    l.set('key:KeyE', 0);
    const f1: SourceFrame = new Map();
    l.flush(f1);
    expect(f1.get('key:KeyE')).toBe(1);
    const f2: SourceFrame = new Map();
    l.flush(f2);
    expect(f2.has('key:KeyE')).toBe(false);
  });
  it('accumulates deltas and resets them', () => {
    const l = new SourceLatch();
    l.addDelta('mouse:dx', 3);
    l.addDelta('mouse:dx', 4);
    const f: SourceFrame = new Map();
    l.flush(f);
    expect(f.get('mouse:dx')).toBe(7);
    const f2: SourceFrame = new Map();
    l.flush(f2);
    expect(f2.get('mouse:dx')).toBeUndefined();
  });
});

describe('gamepad mapping', () => {
  it('maps buttons and sticks to sources', () => {
    const f: SourceFrame = new Map();
    padToSources(
      { buttons: [{ value: 0, pressed: true }, { value: 0.5, pressed: false }], axes: [0.5, -0.5, 0, 1] },
      f,
    );
    expect(f.get('pad:b0')).toBe(1);
    expect(f.get('pad:b1')).toBe(0.5);
    expect(f.get('pad:ls:x')).toBe(0.5);
    expect(f.get('pad:rs:y')).toBe(1);
  });
});

describe('InputManager', () => {
  class FakeDevice implements InputDevice {
    readonly id = 'fake';
    values: Record<string, number> = {};
    poll(f: SourceFrame): void {
      for (const [k, v] of Object.entries(this.values)) f.set(k, v);
    }
    dispose(): void {}
  }

  it('tracks pressed/released edges until endStep and fires onPress', () => {
    const m = new InputManager();
    const dev = new FakeDevice();
    m.addDevice(dev);
    let fired = 0;
    m.onPress('jump', () => fired++);
    dev.values = { 'key:Space': 1 };
    m.poll(0.016);
    expect(m.down('jump')).toBe(true);
    expect(m.pressed('jump')).toBe(true);
    expect(fired).toBe(1);
    m.poll(0.016);
    expect(fired).toBe(1); // held, no new press
    m.endStep();
    expect(m.pressed('jump')).toBe(false);
    dev.values = {};
    m.poll(0.016);
    expect(m.released('jump')).toBe(true);
    expect(m.down('jump')).toBe(false);
  });

  it('injected input resolves through the same bindings as a device (button and axis)', () => {
    const m = new InputManager();
    m.inject('interact', true);
    m.poll(0.016);
    expect(m.down('interact')).toBe(true);
    m.inject('interact', false);
    m.poll(0.016);
    expect(m.down('interact')).toBe(false);

    m.inject('move', [0, 1]);
    m.poll(0.016);
    expect(m.axis('move')).toEqual({ x: 0, y: 1 });
    // injected plus a real device combine and clamp, proving a shared path
    const dev = new FakeDevice();
    m.addDevice(dev);
    dev.values = { 'key:KeyD': 1 };
    m.poll(0.016);
    const v = m.axis('move');
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    expect(v.x).toBeGreaterThan(0);
    m.inject('move', null);
    dev.values = {};
    m.poll(0.016);
    expect(m.axis('move')).toEqual({ x: 0, y: 0 });
  });

  it('a cutscene mutes gameplay input but not ui actions, scripts the move, and a held key stays up after (P2-032)', () => {
    const m = new InputManager();
    const dev = new FakeDevice();
    m.addDevice(dev);
    m.setGameplayMuted(true);
    dev.values = { 'key:Space': 1, 'key:KeyW': 1 };
    m.poll(0.016);
    expect(m.down('jump')).toBe(false);
    expect(m.axis('move')).toEqual({ x: 0, y: 0 });
    expect(m.down('ui_confirm')).toBe(true); // Space is confirm too: the skip hold reads it
    m.script('move', { x: 0, y: 0.5 });
    m.script('sneak', 1);
    m.poll(0.016);
    expect(m.axis('move')).toEqual({ x: 0, y: 0.5 });
    expect(m.down('sneak')).toBe(true);
    m.endStep();
    // Unmute with Space still held: no jump until it is released and pressed again.
    m.setGameplayMuted(false);
    m.poll(0.016);
    expect(m.down('jump')).toBe(false);
    expect(m.pressed('jump')).toBe(false);
    expect(m.axis('move').y).toBeCloseTo(1); // axes come back at once
    dev.values = {};
    m.poll(0.016);
    m.endStep();
    dev.values = { 'key:Space': 1 };
    m.poll(0.016);
    expect(m.pressed('jump')).toBe(true);
  });

  it('an injected tap shorter than one frame is still seen as one press', () => {
    const m = new InputManager();
    m.inject('gnaw', true);
    m.inject('gnaw', false);
    m.poll(0.016);
    expect(m.pressed('gnaw')).toBe(true);
    m.endStep();
    m.poll(0.016);
    expect(m.down('gnaw')).toBe(false);
  });

  it('injected look is a rate, accumulates until endStep', () => {
    const m = new InputManager();
    m.inject('look', { x: 1, y: 0 });
    m.poll(0.5);
    m.poll(0.5);
    expect(m.axis('look').x).toBeCloseTo(1);
    m.endStep();
    expect(m.axis('look').x).toBe(0);
  });

  it('rejects unknown actions and wrong value kinds', () => {
    const m = new InputManager();
    expect(() => m.inject('fly', true)).toThrow(/unknown action/);
    expect(() => m.inject('jump', [1, 0])).toThrow(/button/);
    expect(() => m.inject('move', true)).toThrow(/axis/);
  });

  it('every action has an injected binding of the right kind', () => {
    for (const a of ACTION_IDS) {
      const kind = ACTION_DEFS[a].kind;
      const b = injectedBinding(a as never);
      expect(b.type).toBe(kind === 'button' ? 'button' : 'axes');
    }
  });

  it('user rebinding takes effect', () => {
    const m = new InputManager(rebindButton(defaultBindings(), 'squeak', 0, 'key:KeyM'));
    const dev = new FakeDevice();
    m.addDevice(dev);
    dev.values = { 'key:KeyQ': 1 };
    m.poll(0.016);
    expect(m.down('squeak')).toBe(false);
    dev.values = { 'key:KeyM': 1 };
    m.poll(0.016);
    expect(m.down('squeak')).toBe(true);
  });
});
