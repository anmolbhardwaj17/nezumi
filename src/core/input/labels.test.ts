import { describe, expect, it } from 'vitest';
import { defaultBindings, findConflicts } from './bindings';
import { BINDINGS_KEY, loadBindings, saveBindings } from './bindingStore';
import type { InputDevice } from './device';
import { actionLabel, actionName, isCapturable, REBINDABLE_ACTIONS, sourceLabel } from './labels';
import { InputManager } from './manager';
import { applyRebind } from './rebind';
import { sourceGlyph } from '../../ui/glyphs/spec';

const mem = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('labels', () => {
  it('names keys, pad buttons and mouse buttons', () => {
    expect(sourceLabel('key:KeyE')).toBe('E');
    expect(sourceLabel('key:ShiftLeft')).toBe('Shift');
    expect(sourceLabel('key:Digit3')).toBe('3');
    expect(sourceLabel('pad:b0')).toBe('A');
    expect(sourceLabel('pad:b9')).toBe('Menu');
    expect(sourceLabel('pad:b0', 'playstation')).toBe('Cross');
    expect(sourceLabel('pad:b9', 'playstation')).toBe('Options');
    expect(sourceLabel('pad:b2', 'generic')).toBe('3');
    expect(sourceLabel('mouse:2')).toBe('RMB');
  });
  it('prompt label follows the device with a fallback', () => {
    const b = defaultBindings();
    expect(actionLabel(b, 'interact', 'keyboard')).toBe('E');
    expect(actionLabel(b, 'interact', 'gamepad')).toBe('X');
    expect(actionLabel(b, 'attack', 'keyboard')).toBe('LMB');
  });
  it('rear up (P2-056): R and the left stick press, rebindable, named "Rear up"; sprint moved to the left trigger', () => {
    const b = defaultBindings();
    expect(actionLabel(b, 'rear', 'keyboard')).toBe('R');
    expect(actionLabel(b, 'rear', 'gamepad')).toBe('LS');
    expect(actionLabel(b, 'sprint', 'gamepad')).toBe('LT');
    expect(actionName('rear')).toBe('Rear up');
    expect(REBINDABLE_ACTIONS).toContain('rear');
    const r = applyRebind(b, 'rear', 'key:KeyT');
    expect(r.ok).toBe(true);
    expect(actionLabel(r.map, 'rear', 'keyboard')).toBe('T');
  });
  it('P5-072: no two gameplay actions share a default key, mouse button or pad button', () => {
    const b = defaultBindings();
    for (const device of ['key:', 'mouse:', 'pad:'] as const) {
      const used = new Map<string, string>();
      for (const a of [...REBINDABLE_ACTIONS, 'attack', 'pause'] as const) {
        for (const x of b[a]) {
          if (!x.source.startsWith(device)) continue;
          expect(used.get(x.source), `${a} and ${used.get(x.source)} share ${x.source}`).toBeUndefined();
          used.set(x.source, a);
        }
      }
      expect(used.size, device).toBeGreaterThan(0);
    }
  });
  it('gadget (P5-072): G, Mouse 5 and the D-pad right, apart from block', () => {
    const b = defaultBindings();
    expect(b.gadget.map((x) => x.source)).toEqual(['key:KeyG', 'mouse:4', 'pad:b15']);
    expect(actionLabel(b, 'gadget', 'keyboard')).toBe('G');
    expect(actionLabel(b, 'gadget', 'gamepad')).toBe('Right');
    expect(sourceLabel('mouse:4')).toBe('Mouse 5');
    expect(sourceGlyph('pad:b15', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'right' });
    expect(sourceGlyph('mouse:4', 'keyboard').shape).toEqual({ kind: 'mouse', button: 'other' });
    expect(findConflicts(b, 'mouse:2').filter((a) => !a.startsWith('ui_'))).toEqual(['block']);
    expect(findConflicts(b, 'pad:b4').filter((a) => !a.startsWith('ui_'))).toEqual(['block']);
  });
  it('Ginko\'s commands (P5-023): 1 and the D-pad left, 2 and the D-pad down, rebindable, no mouse button, shared with nothing', () => {
    const b = defaultBindings();
    expect(b.ally_hold.map((x) => x.source)).toEqual(['key:Digit1', 'pad:b14']);
    expect(b.ally_distract.map((x) => x.source)).toEqual(['key:Digit2', 'pad:b13']);
    expect(actionLabel(b, 'ally_hold', 'keyboard')).toBe('1');
    expect(actionLabel(b, 'ally_hold', 'gamepad')).toBe('Left');
    expect(actionLabel(b, 'ally_distract', 'keyboard')).toBe('2');
    expect(actionLabel(b, 'ally_distract', 'gamepad')).toBe('Down');
    expect(actionName('ally_hold')).toBe('Ginko wait');
    expect(actionName('ally_distract')).toBe('Ginko distract');
    expect(REBINDABLE_ACTIONS).toContain('ally_hold');
    expect(REBINDABLE_ACTIONS).toContain('ally_distract');
    for (const a of ['ally_hold', 'ally_distract'] as const) {
      expect(b[a].some((x) => x.source.startsWith('mouse:'))).toBe(false);
      for (const x of b[a]) expect(findConflicts(b, x.source, a).filter((o) => !o.startsWith('ui_'))).toEqual([]);
    }
    expect(sourceGlyph('pad:b14', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'left' });
    expect(sourceGlyph('pad:b13', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'down' });
  });
  it('combat verbs (P3-013): dodge and attack each have a key, a mouse button and a pad button, with glyphs, one button each', () => {
    const b = defaultBindings();
    for (const a of ['dodge', 'attack'] as const) {
      const src = b[a].map((x) => x.source);
      const key = src.find((s) => s.startsWith('key:'));
      const mouse = src.find((s) => s.startsWith('mouse:'));
      const pad = src.find((s) => s.startsWith('pad:'));
      expect(key, `${a} key`).toBeDefined();
      expect(mouse, `${a} mouse`).toBeDefined();
      expect(pad, `${a} pad`).toBeDefined();
      for (const s of [key, mouse, pad] as string[]) {
        expect(sourceLabel(s), `${a} ${s}`).not.toBe(s);
        for (const d of ['keyboard', 'xbox', 'playstation', 'generic'] as const) expect(sourceGlyph(s, d).label, `${a} ${s} ${d}`).not.toBe('');
      }
      // Not shared with any other gameplay action (each verb is its own single button).
      for (const other of [...REBINDABLE_ACTIONS, 'attack'] as const) {
        if (other === a) continue;
        for (const x of b[other]) expect(src.includes(x.source), `${a} and ${other} share ${x.source}`).toBe(false);
      }
    }
    expect(actionLabel(b, 'dodge', 'keyboard')).toBe('X');
    expect(actionLabel(b, 'attack', 'keyboard')).toBe('LMB');
    expect(sourceLabel('key:KeyB')).toBe('B');
    expect(sourceLabel('mouse:3')).toBe('Mouse 4');
    expect(sourceGlyph('mouse:3', 'keyboard').shape).toEqual({ kind: 'mouse', button: 'other' });
    expect(actionLabel(b, 'dodge', 'gamepad')).toBe('RB');
    expect(actionLabel(b, 'attack', 'gamepad')).toBe('RT');
  });
  it('block (P5-012): Q, the right mouse button and LB, a hold button, rebindable; squeak moved to V; shared with nothing (P5-072)', () => {
    const b = defaultBindings();
    expect(b.block.map((x) => x.source)).toEqual(['key:KeyQ', 'mouse:2', 'pad:b4']);
    expect(b.block.every((x) => x.type === 'button')).toBe(true);
    expect(actionLabel(b, 'block', 'keyboard')).toBe('Q');
    expect(actionLabel(b, 'block', 'gamepad')).toBe('LB');
    expect(sourceLabel('mouse:2')).toBe('RMB');
    expect(actionLabel(b, 'squeak', 'keyboard')).toBe('V');
    expect(actionName('block')).toBe('Block');
    expect(REBINDABLE_ACTIONS).toContain('block');
    for (const other of [...REBINDABLE_ACTIONS, 'attack', 'pause'] as const) {
      if (other === 'block') continue;
      for (const x of b[other]) expect(b.block.some((y) => y.source === x.source), `block and ${other} share ${x.source}`).toBe(false);
    }
    // Rebinding the key leaves the mouse and pad ones.
    const r = applyRebind(b, 'block', 'key:KeyH');
    expect(r.ok).toBe(true);
    expect(r.map.block.map((x) => x.source)).toEqual(['key:KeyH', 'mouse:2', 'pad:b4']);
  });
  it('throw (P4-007): a key, a mouse button and a pad button, with glyphs, shared with no other gameplay action', () => {
    const b = defaultBindings();
    const src = b.throw.map((x) => x.source);
    expect(src).toEqual(['key:KeyT', 'mouse:1', 'pad:b12']);
    for (const s of src) {
      expect(sourceLabel(s), s).not.toBe(s);
      for (const d of ['keyboard', 'xbox', 'playstation', 'generic'] as const) expect(sourceGlyph(s, d).label, `${s} ${d}`).not.toBe('');
    }
    expect(actionLabel(b, 'throw', 'keyboard')).toBe('T');
    expect(actionLabel(b, 'throw', 'gamepad')).toBe('Up');
    expect(sourceGlyph('pad:b12', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'up' });
    expect(sourceGlyph('mouse:1', 'keyboard').shape).toEqual({ kind: 'mouse', button: 'middle' });
    expect(actionName('throw')).toBe('Throw');
    expect(REBINDABLE_ACTIONS).toContain('throw');
    // No conflict with any gameplay action (the menus' D-pad up is ui_up, never read in play).
    for (const other of [...REBINDABLE_ACTIONS, 'attack', 'pause'] as const) {
      if (other === 'throw') continue;
      for (const x of b[other]) expect(src.includes(x.source), `throw and ${other} share ${x.source}`).toBe(false);
    }
    // One button: the action is a plain button (no hold, no axis).
    expect(b.throw.every((x) => x.type === 'button')).toBe(true);
  });
  it('sticks and injected sources cannot be captured', () => {
    expect(isCapturable('key:KeyH')).toBe(true);
    expect(isCapturable('pad:b3')).toBe(true);
    expect(isCapturable('pad:ls:x')).toBe(false);
    expect(isCapturable('act:jump')).toBe(false);
    expect(isCapturable('mouse:dx')).toBe(false);
  });
});

describe('rebinding', () => {
  it('replaces the keyboard binding and leaves the pad one', () => {
    const r = applyRebind(defaultBindings(), 'interact', 'key:KeyH');
    expect(r.ok).toBe(true);
    expect(actionLabel(r.map, 'interact', 'keyboard')).toBe('H');
    expect(actionLabel(r.map, 'interact', 'gamepad')).toBe('X');
  });
  it('replaces the pad binding when a pad button is captured', () => {
    const r = applyRebind(defaultBindings(), 'gnaw', 'pad:b6');
    expect(actionLabel(r.map, 'gnaw', 'gamepad')).toBe('LT');
    expect(actionLabel(r.map, 'gnaw', 'keyboard')).toBe('F');
  });
  it('swaps with another gameplay action that used the key', () => {
    const r = applyRebind(defaultBindings(), 'interact', 'key:KeyF');
    expect(r.swapped).toBe('gnaw');
    expect(actionLabel(r.map, 'interact', 'keyboard')).toBe('F');
    expect(actionLabel(r.map, 'gnaw', 'keyboard')).toBe('E');
  });
  it('refuses movement keys and keeps the map', () => {
    const b = defaultBindings();
    const r = applyRebind(b, 'jump', 'key:KeyW');
    expect(r.ok).toBe(false);
    expect(r.map).toBe(b);
    expect(r.reason).toMatch(/Move/);
  });
  it('shared menu sources (Space is jump and confirm) can be rebound', () => {
    const r = applyRebind(defaultBindings(), 'interact', 'key:Space');
    expect(r.ok).toBe(true);
    expect(r.swapped).toBe('jump');
  });
  it('persists only overrides and reloads them; bad storage gives defaults', () => {
    const s = mem();
    const r = applyRebind(defaultBindings(), 'squeak', 'key:KeyZ');
    saveBindings(r.map, s);
    expect(s.data.has(BINDINGS_KEY)).toBe(true);
    expect(actionLabel(loadBindings(s), 'squeak', 'keyboard')).toBe('Z');
    s.data.set(BINDINGS_KEY, '{nope');
    expect(actionLabel(loadBindings(s), 'squeak', 'keyboard')).toBe('V');
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(actionLabel(loadBindings(bad), 'jump', 'keyboard')).toBe('Space');
    expect(() => saveBindings(r.map, bad)).not.toThrow();
  });
  it('every rebindable action has a keyboard and a pad binding by default', () => {
    for (const a of REBINDABLE_ACTIONS) {
      expect(actionLabel(defaultBindings(), a, 'keyboard')).not.toBe(a);
      expect(actionLabel(defaultBindings(), a, 'gamepad')).not.toBe(a);
    }
  });
});

class FakeDevice implements InputDevice {
  readonly id = 'fake';
  src = new Map<string, number>();
  poll(frame: Map<string, number>): void {
    for (const [k, v] of this.src) frame.set(k, v);
  }
  dispose(): void {}
}

describe('InputManager device tracking and capture', () => {
  it('lastDevice follows physical input only', () => {
    const m = new InputManager();
    const d = new FakeDevice();
    m.addDevice(d);
    expect(m.lastDevice).toBe('keyboard');
    d.src.set('pad:b0', 1);
    m.poll(0.016);
    expect(m.lastDevice).toBe('gamepad');
    d.src.clear();
    m.inject('jump', true);
    m.poll(0.016);
    expect(m.lastDevice).toBe('gamepad');
    d.src.set('key:KeyW', 1);
    m.poll(0.016);
    expect(m.lastDevice).toBe('keyboard');
  });

  it('captureNext takes the next new key, swallows its action and ignores held keys and sticks', () => {
    const m = new InputManager();
    const d = new FakeDevice();
    m.addDevice(d);
    let pauses = 0;
    m.onPress('pause', () => pauses++);
    d.src.set('key:Enter', 1); // held when the capture starts
    m.poll(0.016);
    const got: string[] = [];
    m.captureNext((s) => got.push(s));
    m.poll(0.016);
    expect(got).toEqual([]);
    d.src.set('pad:ls:x', 1);
    m.poll(0.016);
    expect(got).toEqual([]);
    d.src.set('key:Escape', 1);
    m.poll(0.016);
    expect(got).toEqual(['key:Escape']);
    expect(pauses).toBe(0);
    d.src.set('key:Escape', 0);
    m.poll(0.016);
    d.src.set('key:Escape', 1);
    m.poll(0.016);
    expect(pauses).toBe(1); // capture is over, Escape pauses again
  });

  it('cancel stops a capture', () => {
    const m = new InputManager();
    const d = new FakeDevice();
    m.addDevice(d);
    const got: string[] = [];
    const cancel = m.captureNext((s) => got.push(s));
    cancel();
    d.src.set('key:KeyH', 1);
    m.poll(0.016);
    expect(got).toEqual([]);
  });
});
