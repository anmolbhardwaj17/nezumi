import { describe, expect, it } from 'vitest';
import { EventBus } from './events';

describe('EventBus', () => {
  it('delivers typed payloads and supports unsubscribe', () => {
    const bus = new EventBus();
    const got: string[] = [];
    const off = bus.on('scene:change', (p) => got.push(`${p.from}>${p.scene}`));
    bus.emit('scene:change', { from: 'title', scene: 'test' });
    off();
    bus.emit('scene:change', { from: 'test', scene: 'title' });
    expect(got).toEqual(['title>test']);
  });
  it('once fires once and onAny sees everything', () => {
    const bus = new EventBus();
    let n = 0;
    const all: string[] = [];
    bus.once('pause:change', () => n++);
    bus.onAny((t) => all.push(t));
    bus.emit('pause:change', { paused: true });
    bus.emit('pause:change', { paused: false });
    expect(n).toBe(1);
    expect(all).toEqual(['pause:change', 'pause:change']);
  });
  it('handlers can unsubscribe during emit', () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('pause:change', () => {
      n++;
      off();
    });
    bus.emit('pause:change', { paused: true });
    bus.emit('pause:change', { paused: true });
    expect(n).toBe(1);
  });
});
