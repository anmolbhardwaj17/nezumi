import { describe, expect, it } from 'vitest';
import { BUTTON_ACTIONS, defaultBindings, primarySource, REBINDABLE_ACTIONS, type BindingMap } from '../../core/input';
import { SettingsStore } from '../../core/settings';
import { MenuStack } from './model';
import { settingsRoot } from './settingsPages';

/**
 * Button actions that are not on the Key bindings page, each on purpose. A new gameplay verb must go in
 * REBINDABLE_ACTIONS (and so get a row) or here with its reason (P5-071: Block shipped without a visible row).
 */
const FIXED: Record<string, string> = {
  pause: 'pause and the menus stay fixed (Escape, the pad Menu button)',
};

/** The settings stack opened on the Key bindings page, with a capture that answers `source` and the live bindings. */
function bindingsPage(source: string | null = null) {
  let map: BindingMap = defaultBindings();
  let stack!: MenuStack;
  const svc = {
    settings: new SettingsStore(null),
    input: { getBindings: () => map, setBindings: (m: BindingMap) => void (map = m) },
    capture: (_text: string, done: (s: string | null) => void) => done(source),
    bindingNotice: () => '',
  };
  stack = new MenuStack(settingsRoot(svc, () => stack));
  expect(stack.focusId('controls')).toBe(true);
  stack.confirm();
  expect(stack.focusId('bindings')).toBe(true);
  stack.confirm();
  expect(stack.page.id).toBe('settings_bindings');
  return { stack, bindings: () => map };
}

describe('Hints row (P6-002)', () => {
  it('offers Full, Smart and Off, starts on Smart and stores the pick', () => {
    const settings = new SettingsStore(null);
    let stack!: MenuStack;
    stack = new MenuStack(settingsRoot({ settings, input: { getBindings: defaultBindings, setBindings: () => undefined }, capture: () => undefined, bindingNotice: () => '' }, () => stack));
    expect(stack.focusId('access')).toBe(true);
    stack.confirm();
    expect(stack.page.id).toBe('settings_access');
    const row = stack.page.items.find((i) => i.id === 'hints');
    if (row?.kind !== 'choice') throw new Error('no Hints choice row');
    expect(row.label).toBe('Hints');
    expect(row.options.map((o) => o.label)).toEqual(['Full', 'Smart', 'Off']);
    expect(row.get()).toBe('smart');
    row.set('off');
    expect(settings.access.hints).toBe('off');
  });
});

describe('Text size and Reduce motion rows (P7-196)', () => {
  it('Text size offers 100%, 125% and 150% and stores the pick; Reduce motion says what it turns off', () => {
    const settings = new SettingsStore(null);
    let stack!: MenuStack;
    stack = new MenuStack(settingsRoot({ settings, input: { getBindings: defaultBindings, setBindings: () => undefined }, capture: () => undefined, bindingNotice: () => '' }, () => stack));
    expect(stack.focusId('access')).toBe(true);
    stack.confirm();
    const row = stack.page.items.find((i) => i.id === 'text_size');
    if (row?.kind !== 'choice') throw new Error('no Text size choice row');
    expect(row.label).toBe('Text size');
    expect(row.options.map((o) => o.label)).toEqual(['100%', '125%', '150%']);
    expect(row.get()).toBe('100');
    row.set('150');
    expect(settings.access.textScale).toBe(150);
    const rm = stack.page.items.find((i) => i.id === 'reduce_motion');
    expect(rm?.help).toMatch(/camera shake/);
    expect(rm?.help).toMatch(/flashes/);
    expect(rm?.help).not.toMatch(/\u2014/);
  });
});

describe('Key bindings page (P5-071)', () => {
  it('has one row per rebindable action, in order, then Reset and Back', () => {
    const { stack } = bindingsPage();
    const ids = stack.page.items.map((i) => i.id);
    expect(ids).toEqual([...REBINDABLE_ACTIONS.map((a) => `bind_${a}`), 'bind_reset', 'back']);
    expect(stack.page.items.find((i) => i.id === 'bind_block')?.label).toBe('Block');
  });

  it('every gameplay button action is rebindable or fixed on purpose', () => {
    const rebindable = new Set<string>(REBINDABLE_ACTIONS);
    const missing = BUTTON_ACTIONS.filter((a) => !a.startsWith('ui_') && !rebindable.has(a) && !(a in FIXED));
    expect(missing).toEqual([]);
    for (const a of Object.keys(FIXED)) expect(rebindable.has(a)).toBe(false);
  });

  it('has a Bite row after Dodge, 14 rows in all', () => {
    const { stack } = bindingsPage();
    const ids = stack.page.items.map((i) => i.id);
    expect(ids.filter((i) => i.startsWith('bind_') && i !== 'bind_reset')).toHaveLength(14);
    expect(ids.indexOf('bind_attack')).toBe(ids.indexOf('bind_dodge') + 1);
    const row = stack.page.items.find((i) => i.id === 'bind_attack');
    if (row?.kind !== 'rebind') throw new Error('no Bite rebind row');
    expect(row.label).toBe('Bite');
    expect(row.keyLabel()).toBe('B');
  });

  it('rebinds only the key slot of Bite and keeps the left mouse button', () => {
    const { stack, bindings } = bindingsPage('key:KeyZ');
    expect(stack.focusId('bind_attack')).toBe(true);
    stack.confirm();
    const list = bindings().attack.map((b) => b.source);
    expect(list).toEqual(['mouse:0', 'key:KeyZ', 'pad:b7']);
    expect(stack.page.footnote).toBe('Bite set.');
    const row = stack.page.items.find((i) => i.id === 'bind_attack');
    if (row?.kind !== 'rebind') throw new Error('no Bite rebind row');
    expect(row.keyLabel()).toBe('Z');
  });

  it('keeps Bite on the left mouse button: another mouse button is refused', () => {
    const { stack, bindings } = bindingsPage('mouse:3');
    expect(stack.focusId('bind_attack')).toBe(true);
    stack.confirm();
    expect(bindings().attack.map((b) => b.source)).toEqual(['mouse:0', 'key:KeyB', 'pad:b7']);
    expect(bindings().dodge.map((b) => b.source)).toContain('mouse:3');
    expect(stack.page.footnote).toBe('Bite stays on the left mouse button');
  });

  it('refuses the left mouse button for another verb', () => {
    const { stack, bindings } = bindingsPage('mouse:0');
    expect(stack.focusId('bind_interact')).toBe(true);
    stack.confirm();
    expect(primarySource(bindings(), 'interact', 'keyboard')).toBe('key:KeyE');
    expect(stack.page.footnote).toBe('Left mouse button is Bite');
  });

  it('rebinds Block from its row', () => {
    const { stack, bindings } = bindingsPage('key:KeyZ');
    expect(primarySource(bindings(), 'block', 'keyboard')).toBe('key:KeyQ');
    expect(stack.focusId('bind_block')).toBe(true);
    stack.confirm();
    expect(primarySource(bindings(), 'block', 'keyboard')).toBe('key:KeyZ');
    expect(stack.page.footnote).toBe('Block set.');
  });
});
