import { describe, expect, it } from 'vitest';
import { ACTION_IDS, applyRebind, defaultBindings, InputManager, PROMPT_DEVICES, type InputDevice } from '../../core/input';
import { parsePromptText, promptTextFor, promptTextLabel, setToggleSneak, touchPromptText } from './promptText';
import { actionGlyph, isPadGlyph, sourceGlyph } from './spec';

describe('glyph for every action on every device (P2-075)', () => {
  const b = defaultBindings();
  it.each(PROMPT_DEVICES)('%s: every action has its own glyph (no fallback to the other device)', (device) => {
    for (const a of ACTION_IDS) {
      const g = actionGlyph(b, a, device);
      expect(g.label, a).not.toBe(a);
      expect(g.device, `${a} on ${device}`).toBe(device);
      expect(isPadGlyph(g), a).toBe(device !== 'keyboard' && device !== 'touch');
    }
  });
  it('keyboard: key caps with the bound key text, the mouse for mouse buttons and look, a WASD cluster for move', () => {
    expect(actionGlyph(b, 'interact', 'keyboard').shape).toEqual({ kind: 'key', text: 'E' });
    expect(actionGlyph(b, 'jump', 'keyboard').shape).toEqual({ kind: 'key', text: 'Space' });
    expect(actionGlyph(b, 'attack', 'keyboard').shape).toEqual({ kind: 'mouse', button: 'left' });
    expect(actionGlyph(b, 'look', 'keyboard').shape).toEqual({ kind: 'mouse', button: 'move' });
    expect(actionGlyph(b, 'move', 'keyboard').shape).toEqual({ kind: 'keys4', up: 'W', left: 'A', down: 'S', right: 'D' });
    expect(actionGlyph(b, 'ui_fullscreen', 'keyboard').label).toBe('F');
  });
  it('Xbox: coloured A B X Y, LB RB LT RT, sticks and the d-pad', () => {
    expect(actionGlyph(b, 'jump', 'xbox').shape).toMatchObject({ kind: 'face', family: 'xbox', text: 'A', color: '#6cc644' });
    expect(actionGlyph(b, 'squeak', 'xbox').shape).toMatchObject({ kind: 'face', text: 'B', color: '#f0473b' });
    expect(actionGlyph(b, 'interact', 'xbox').shape).toMatchObject({ kind: 'face', text: 'X', color: '#3d9bff' });
    expect(actionGlyph(b, 'gnaw', 'xbox').shape).toMatchObject({ kind: 'face', text: 'Y', color: '#f5c518' });
    expect(actionGlyph(b, 'block', 'xbox').shape).toEqual({ kind: 'shoulder', text: 'LB', side: 'left' });
    expect(actionGlyph(b, 'gadget', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'right' });
    expect(actionGlyph(b, 'dodge', 'xbox').shape).toEqual({ kind: 'shoulder', text: 'RB', side: 'right' });
    expect(actionGlyph(b, 'sprint', 'xbox').shape).toEqual({ kind: 'trigger', text: 'LT', side: 'left' });
    expect(actionGlyph(b, 'attack', 'xbox').shape).toEqual({ kind: 'trigger', text: 'RT', side: 'right' });
    expect(actionGlyph(b, 'rear', 'xbox').shape).toEqual({ kind: 'stick', text: 'LS', side: 'left', press: true });
    expect(actionGlyph(b, 'sneak', 'xbox').shape).toEqual({ kind: 'stick', text: 'RS', side: 'right', press: true });
    expect(actionGlyph(b, 'move', 'xbox').shape).toEqual({ kind: 'stick', text: 'L', side: 'left', press: false });
    expect(actionGlyph(b, 'look', 'xbox').shape).toEqual({ kind: 'stick', text: 'R', side: 'right', press: false });
    expect(actionGlyph(b, 'ui_up', 'xbox').shape).toEqual({ kind: 'dpad', dir: 'up' });
    expect(actionGlyph(b, 'pause', 'xbox').shape).toMatchObject({ kind: 'system', icon: 'menu' });
  });
  it('PlayStation: cross circle square triangle shapes, L1 R1 L2 R2, L3 R3', () => {
    expect(actionGlyph(b, 'jump', 'playstation')).toMatchObject({ label: 'Cross', shape: { kind: 'face', family: 'playstation', symbol: 'cross' } });
    expect(actionGlyph(b, 'squeak', 'playstation')).toMatchObject({ label: 'Circle', shape: { symbol: 'circle' } });
    expect(actionGlyph(b, 'interact', 'playstation')).toMatchObject({ label: 'Square', shape: { symbol: 'square' } });
    expect(actionGlyph(b, 'gnaw', 'playstation')).toMatchObject({ label: 'Triangle', shape: { symbol: 'triangle' } });
    expect(actionGlyph(b, 'block', 'playstation').shape).toEqual({ kind: 'shoulder', text: 'L1', side: 'left' });
    expect(actionGlyph(b, 'sprint', 'playstation').shape).toEqual({ kind: 'trigger', text: 'L2', side: 'left' });
    expect(actionGlyph(b, 'attack', 'playstation').shape).toEqual({ kind: 'trigger', text: 'R2', side: 'right' });
    expect(actionGlyph(b, 'rear', 'playstation').shape).toEqual({ kind: 'stick', text: 'L3', side: 'left', press: true });
    expect(actionGlyph(b, 'pause', 'playstation').label).toBe('Options');
    expect(actionGlyph(b, 'ui_fullscreen', 'playstation').label).toBe('Create');
  });
  it('other pads: numbered buttons (index + 1), sticks and d-pad kept', () => {
    expect(actionGlyph(b, 'jump', 'generic').shape).toEqual({ kind: 'numbered', text: '1' });
    expect(actionGlyph(b, 'interact', 'generic').shape).toEqual({ kind: 'numbered', text: '3' });
    expect(actionGlyph(b, 'attack', 'generic').shape).toEqual({ kind: 'numbered', text: '8' });
    expect(actionGlyph(b, 'rear', 'generic').shape).toEqual({ kind: 'stick', text: 'L', side: 'left', press: true });
    expect(actionGlyph(b, 'ui_down', 'generic').shape).toEqual({ kind: 'dpad', dir: 'down' });
  });
  it('a rebound key shows the new key; a pad source on the keyboard page uses the last pad family', () => {
    const r = applyRebind(b, 'interact', 'key:KeyH');
    expect(actionGlyph(r.map, 'interact', 'keyboard').label).toBe('H');
    expect(sourceGlyph('pad:b2', 'keyboard', 'playstation').label).toBe('Square');
  });
});

describe('prompt text tokens', () => {
  it('splits {action} tokens and keeps unknown words', () => {
    expect(parsePromptText('Hold {sneak} to sneak {nope}')).toEqual([{ text: 'Hold ' }, { action: 'sneak' }, { text: ' to sneak {nope}' }]);
    const b = defaultBindings();
    expect(promptTextLabel('Hold {sneak} to sneak', b, 'keyboard')).toBe('Hold C to sneak');
    expect(promptTextLabel('Hold {sneak} to sneak', b, 'xbox')).toBe('Hold RS to sneak');
    // P7-013: {hold} is Hold, or Press while Toggle sneak is on.
    expect(promptTextLabel('{hold} {sneak} to sneak', b, 'keyboard')).toBe('Hold C to sneak');
    setToggleSneak(true);
    expect(promptTextLabel('Wait. {hold} {sneak} to sneak', b, 'keyboard')).toBe('Wait. Press C to sneak');
    expect(parsePromptText('{hold} {sneak}')).toEqual([{ text: 'Press' }, { text: ' ' }, { action: 'sneak' }]);
    setToggleSneak(false);
    expect(promptTextLabel('{jump} Jump', b, 'playstation')).toBe('Cross Jump');
  });
});

class FakeDevice implements InputDevice {
  readonly id = 'fake';
  src = new Map<string, number>();
  padId: string | null = null;
  poll(frame: Map<string, number>): void {
    for (const [k, v] of this.src) frame.set(k, v);
  }
  activePadIdString(): string | null {
    return this.padId;
  }
  dispose(): void {}
}

describe('prompt device switches on the poll the input arrives (P2-075)', () => {
  it('keyboard, Xbox, PlayStation, keyboard: promptDevice and promptKey change on that same poll', () => {
    const m = new InputManager();
    const d = new FakeDevice();
    m.addDevice(d);
    m.poll(0.016);
    expect(m.promptDevice).toBe('keyboard');
    const k0 = m.promptKey;
    d.padId = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
    d.src.set('pad:b4', 1);
    m.poll(0.016);
    expect(m.promptDevice).toBe('xbox');
    expect(m.promptChangedAt).toBe(m.pollSerial);
    expect(m.promptKey).not.toBe(k0);
    d.src.clear();
    d.padId = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
    d.src.set('pad:b5', 1);
    m.poll(0.016);
    expect(m.promptDevice).toBe('playstation');
    expect(m.promptChangedAt).toBe(m.pollSerial);
    d.src.clear();
    d.src.set('key:KeyW', 1);
    m.poll(0.016);
    expect(m.promptDevice).toBe('keyboard');
    expect(m.padFamily).toBe('playstation'); // the rebinding page keeps the pad's glyphs
    expect(m.promptChangedAt).toBe(m.pollSerial);
  });
});

describe('prompt text for thumbs (P7-295)', () => {
  it('rewrites the M01 look and walk hint for touch, one instruction per line', () => {
    expect(touchPromptText('{look} Look around  ·  {move} Walk')).toBe('{look} Drag the right side to look\n{move} Left thumb moves');
  });
  it('says sprint as the stick pushed to its edge and sneak as a tap', () => {
    expect(touchPromptText('Hold {sprint} and cross as it goes dark')).toBe('Push the stick to its edge {sprint} and cross as it goes dark');
    expect(touchPromptText('Hold {sprint} Up')).toBe('{sprint} Stick to its edge: up');
    expect(touchPromptText('{hold} {sneak} to sneak')).toBe('Tap {sneak} to sneak');
    // P7-342: the touch Sneak button is a toggle, so a plain "Hold {sneak}" reads Tap too.
    expect(touchPromptText('Hold {sneak} Down')).toBe('Tap {sneak} Down');
    expect(touchPromptText('Hold {sneak} to brace when the arrow shows')).toBe('Tap {sneak} to brace when the arrow shows');
  });
  it('keeps every other device on the text as written, and leaves thumb-ready text alone', () => {
    const t = '{look} Look around  ·  {move} Walk';
    for (const d of ['keyboard', 'xbox', 'playstation', 'generic'] as const) expect(promptTextFor(t, d)).toBe(t);
    expect(touchPromptText('{move} Walk into the light to climb out')).toBe('{move} Walk into the light to climb out');
  });
  it('labels the touch text with touch glyphs', () => {
    expect(promptTextLabel('{look} Look around  ·  {move} Walk', defaultBindings(), 'touch')).toBe('Drag Drag the right side to look\nStick Left thumb moves');
  });
});
