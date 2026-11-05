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
  attack: 'not rebindable since P3-013 (left mouse button, B, RT)',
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

  it('rebinds Block from its row', () => {
    const { stack, bindings } = bindingsPage('key:KeyZ');
    expect(primarySource(bindings(), 'block', 'keyboard')).toBe('key:KeyQ');
    expect(stack.focusId('bind_block')).toBe(true);
    stack.confirm();
    expect(primarySource(bindings(), 'block', 'keyboard')).toBe('key:KeyZ');
    expect(stack.page.footnote).toBe('Block set.');
  });
});
