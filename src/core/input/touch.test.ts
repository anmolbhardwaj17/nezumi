import { describe, expect, it } from 'vitest';
import { InputManager, TOUCH_MOUSE_GRACE_MS, TouchDevice, TOUCH_LOOK_SCALE, type InputDevice, type SourceFrame } from './index';

/** A fake keyboard and mouse that publishes the sources it is told to. */
class FakeKeys implements InputDevice {
  readonly id = 'fake';
  held = new Map<string, number>();
  poll(frame: SourceFrame): void {
    for (const [k, v] of this.held) frame.set(k, v);
  }
  dispose(): void {}
}

function rig(): { input: InputManager; touch: TouchDevice; keys: FakeKeys; clock: { t: number } } {
  const clock = { t: 1000 };
  const input = new InputManager();
  const touch = new TouchDevice(() => clock.t);
  const keys = new FakeKeys();
  input.addDevice(keys);
  input.addDevice(touch);
  return { input, touch, keys, clock };
}

describe('touch device (P7-007)', () => {
  it('the stick is the move axis, the drag is look, a button is its action', () => {
    const { input, touch } = rig();
    touch.setFingers(1);
    touch.setStick(0.3, 0.8);
    touch.addLook(100, -20);
    touch.setButton('jump', true);
    input.poll(1 / 60);
    expect(input.axis('move').x).toBeCloseTo(0.3);
    expect(input.axis('move').y).toBeCloseTo(0.8);
    // P7-336: the drag eases out: part of it on this poll, the rest over the next ones, every pixel in the end.
    const first = input.axis('look').x;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(100 * TOUCH_LOOK_SCALE);
    expect(input.pressed('jump')).toBe(true);
    expect(input.promptDevice).toBe('touch');
    let sum = { x: first, y: input.axis('look').y };
    input.endStep();
    touch.setButton('jump', false);
    input.poll(1 / 60);
    expect(input.released('jump')).toBe(true);
    for (let i = 0; i < 60; i++) {
      sum = { x: sum.x + input.axis('look').x, y: sum.y + input.axis('look').y };
      input.endStep();
      input.poll(1 / 60);
    }
    expect(sum.x).toBeCloseTo(100 * TOUCH_LOOK_SCALE, 5);
    expect(sum.y).toBeCloseTo(-20 * TOUCH_LOOK_SCALE, 5);
    expect(input.axis('look').x).toBe(0);
  });

  it('a tap faster than a poll still presses once', () => {
    const { input, touch } = rig();
    touch.setButton('interact', true);
    touch.setButton('interact', false);
    input.poll(1 / 60);
    expect(input.pressed('interact')).toBe(true);
    input.endStep();
    input.poll(1 / 60);
    expect(input.down('interact')).toBe(false);
  });

  it('a touch on a menu marks touch as the device; a key takes it back', () => {
    const { input, touch, keys } = rig();
    expect(input.promptDevice).toBe('keyboard');
    touch.noteTouch();
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('touch');
    keys.held.set('key:KeyW', 1);
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('keyboard');
  });

  it('the compatibility mouse events after a tap do not take the prompts away from touch, a real mouse later does', () => {
    const { input, touch, keys, clock } = rig();
    touch.setFingers(1);
    touch.setButton('jump', true);
    input.poll(1 / 60);
    touch.setButton('jump', false);
    touch.setFingers(0);
    keys.held.set('mouse:0', 1);
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('touch');
    keys.held.delete('mouse:0');
    input.poll(1 / 60);
    clock.t += TOUCH_MOUSE_GRACE_MS + 50;
    keys.held.set('mouse:0', 1);
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('keyboard');
  });

  it('a pad press takes the prompts from touch', () => {
    const { input, touch, keys } = rig();
    touch.setStick(0, 1);
    input.poll(1 / 60);
    expect(input.lastDevice).toBe('touch');
    keys.held.set('pad:b0', 1);
    input.poll(1 / 60);
    expect(input.lastDevice).toBe('gamepad');
  });

  it('touch sources are never captured by a rebind', () => {
    const { input, touch } = rig();
    let got: string | null = null;
    input.captureNext((s) => (got = s));
    touch.setButton('jump', true);
    input.poll(1 / 60);
    expect(got).toBeNull();
  });
});

describe('a phone starts on touch prompts (P7-295)', () => {
  it('startOnTouch before any poll shows touch prompts; a key press takes them back', () => {
    const { input, keys } = rig();
    const k0 = input.promptKey;
    input.startOnTouch();
    expect(input.promptDevice).toBe('touch');
    expect(input.promptKey).not.toBe(k0);
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('touch');
    keys.held.set('key:KeyW', 1);
    input.poll(1 / 60);
    expect(input.promptDevice).toBe('keyboard');
  });
  it('does nothing once input has been read', () => {
    const { input } = rig();
    input.poll(1 / 60);
    input.startOnTouch();
    expect(input.promptDevice).toBe('keyboard');
  });
});
