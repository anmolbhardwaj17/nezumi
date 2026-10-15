import { describe, expect, it } from 'vitest';
import { EventBus, ScopedBus } from './events';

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

describe('ScopedBus (P2B-103)', () => {
  it('listens and emits on the game bus, and release takes only its own listeners off', () => {
    const bus = new EventBus();
    const scope = new ScopedBus(bus);
    const seen: string[] = [];
    bus.on('den:plank', (e) => seen.push(`game ${e.on}`));
    scope.on('den:plank', (e) => seen.push(`scope ${e.on}`));
    scope.once('den:plank', (e) => seen.push(`once ${e.on}`));
    bus.emit('den:plank', { on: true });
    scope.emit('den:plank', { on: false });
    expect(seen).toEqual(['game true', 'scope true', 'once true', 'game false', 'scope false']);
    expect(scope.listeners).toBe(1);
    scope.release();
    expect(scope.listeners).toBe(0);
    seen.length = 0;
    bus.emit('den:plank', { on: true });
    scope.emit('den:plank', { on: false });
    expect(seen).toEqual(['game true']);
  });

  it('an off returned before the release still works after it, and a released scope adds nothing', () => {
    const bus = new EventBus();
    const scope = new ScopedBus(bus);
    const n = { a: 0 };
    const off = scope.on('den:plank', () => n.a++);
    scope.release();
    off();
    scope.on('den:plank', () => n.a++);
    scope.onAny(() => n.a++);
    bus.emit('den:plank', { on: true });
    expect(n.a).toBe(0);
    expect(scope.isReleased).toBe(true);
  });
});
