import { describe, expect, it } from 'vitest';
import { InputManager } from './manager';
import { KeyboardMouseDevice } from './keyboardMouse';
import { loadBindings } from './bindingStore';

/** A fake document and window: handlers by type, a pointer lock element we set. */
function fakeDom(): { doc: Document; win: Window; fire: (type: string, e: Record<string, unknown>) => void; lock: (on: boolean) => void } {
  const handlers = new Map<string, Array<(e: unknown) => void>>();
  const target = {
    addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, [...(handlers.get(t) ?? []), f]),
    removeEventListener: () => undefined,
  };
  const state = { locked: null as unknown };
  const doc = Object.assign(Object.create(null), target) as Record<string, unknown>;
  Object.defineProperty(doc, 'pointerLockElement', { get: () => state.locked });
  return {
    doc: doc as unknown as Document,
    win: target as unknown as Window,
    fire: (type, e) => {
      for (const f of handlers.get(type) ?? []) f({ preventDefault: () => undefined, ...e });
    },
    lock: (on) => {
      state.locked = on ? {} : null;
    },
  };
}

const gameNode = { id: 'game' };
const menuNode = { id: 'menu' };
const root = { contains: (n: unknown) => n === gameNode };

/** One frame: poll, read attack, then the fixed step spends the presses (the game's late system). */
function frame(input: InputManager): boolean {
  input.poll(1 / 60);
  const down = input.pressed('attack');
  input.endStep();
  return down;
}

describe('P3-037 the pointer lock click', () => {
  it('the click that grabs the pointer lock never presses attack (left mouse); a click once locked does', () => {
    const dom = fakeDom();
    const kbm = new KeyboardMouseDevice(dom.doc, dom.win);
    kbm.lockClick = { target: root, canRequest: () => true };
    const input = new InputManager(loadBindings(null));
    input.addDevice(kbm);
    // Unlocked: the press and the release on the game are the lock click.
    dom.fire('mousedown', { button: 0, target: gameNode });
    expect(frame(input)).toBe(false);
    dom.fire('mouseup', { button: 0, target: gameNode });
    expect(frame(input)).toBe(false);
    // The lock is taken: the next click is an attack.
    dom.lock(true);
    dom.fire('mousedown', { button: 0, target: gameNode });
    expect(frame(input)).toBe(true);
    dom.fire('mouseup', { button: 0, target: gameNode });
    expect(frame(input)).toBe(false);
  });

  it('a click on a menu (outside the game root) or while the game may not lock still reaches the input (rebinding a mouse button)', () => {
    const dom = fakeDom();
    const kbm = new KeyboardMouseDevice(dom.doc, dom.win);
    let may = true;
    kbm.lockClick = { target: root, canRequest: () => may };
    const input = new InputManager(loadBindings(null));
    input.addDevice(kbm);
    dom.fire('mousedown', { button: 0, target: menuNode });
    expect(frame(input)).toBe(true);
    dom.fire('mouseup', { button: 0, target: menuNode });
    expect(frame(input)).toBe(false);
    may = false;
    dom.fire('mousedown', { button: 0, target: gameNode });
    expect(frame(input)).toBe(true);
  });
});
