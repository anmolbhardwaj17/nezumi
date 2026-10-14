import { describe, expect, it } from 'vitest';
import type { SourceFrame } from './bindings';
import type { InputDevice } from './device';
import { InputManager } from './manager';
import { onePerPoll } from './onePerPoll';

class FakeDevice implements InputDevice {
  readonly id = 'fake';
  values: Record<string, number> = {};
  poll(f: SourceFrame): void {
    for (const [k, v] of Object.entries(this.values)) f.set(k, v);
  }
  dispose(): void {}
}

/** The pause menu's back handler shape: Escape fires `pause` and `ui_cancel`, one back per poll. */
function rig(): { m: InputManager; dev: FakeDevice; backs: () => number } {
  const m = new InputManager();
  const dev = new FakeDevice();
  m.addDevice(dev);
  const guard = onePerPoll(() => m.pollSerial);
  let n = 0;
  const back = (): void => {
    if (guard.take()) n++;
  };
  m.onPress('pause', back);
  m.onPress('ui_cancel', back);
  return { m, dev, backs: () => n };
}

describe('onePerPoll (P2-183)', () => {
  it('drops the second action of one Escape press (pause and ui_cancel on the same poll)', () => {
    const { m, dev, backs } = rig();
    dev.values = { 'key:Escape': 1 };
    m.poll(0.016);
    expect(backs()).toBe(1);
    m.poll(0.016); // held: no new press
    expect(backs()).toBe(1);
  });

  it('never eats a real second press, however soon it comes (the next poll after a release)', () => {
    const { m, dev, backs } = rig();
    dev.values = { 'key:Escape': 1 };
    m.poll(0.001);
    dev.values = {};
    m.poll(0.001);
    dev.values = { 'key:Escape': 1 };
    m.poll(0.001);
    expect(backs()).toBe(2);
  });

  it('counts Escape and pad Start pressed on one poll as one back', () => {
    const { m, dev, backs } = rig();
    dev.values = { 'key:Escape': 1, 'pad:b9': 1 };
    m.poll(0.016);
    expect(backs()).toBe(1);
  });

  it('takenThisPoll reads without marking', () => {
    let serial = 1;
    const g = onePerPoll(() => serial);
    expect(g.takenThisPoll).toBe(false);
    expect(g.takenThisPoll).toBe(false);
    expect(g.take()).toBe(true);
    expect(g.takenThisPoll).toBe(true);
    expect(g.take()).toBe(false);
    serial = 2;
    expect(g.takenThisPoll).toBe(false);
    expect(g.take()).toBe(true);
  });
});
