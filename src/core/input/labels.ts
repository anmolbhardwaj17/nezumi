import type { ActionId } from './actions';
import { bindingSources, type BindingMap, type SourceId } from './bindings';

/** Which kind of device the player used last. Prompts show keys or pad glyphs accordingly. */
export type DeviceKind = 'keyboard' | 'gamepad';

const PAD_LABELS: Record<number, string> = {
  0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'Back', 9: 'Start', 10: 'LS', 11: 'RS',
  12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right', 16: 'Home',
};

const KEY_LABELS: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Backspace: 'Back', Tab: 'Tab',
  ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
};

/** Short human label for a source id: `key:KeyE` is "E", `pad:b0` is "A", `mouse:0` is "LMB". Unknown ids come back readable. */
export function sourceLabel(source: SourceId): string {
  const [kind, rest = ''] = source.split(/:(.*)/s);
  if (kind === 'key') {
    const known = KEY_LABELS[rest];
    if (known) return known;
    if (/^Key[A-Z]$/.test(rest)) return rest.slice(3);
    if (/^Digit\d$/.test(rest)) return rest.slice(5);
    if (/^Numpad\d$/.test(rest)) return `Num ${rest.slice(6)}`;
    if (/^F\d{1,2}$/.test(rest)) return rest;
    return rest;
  }
  if (kind === 'mouse') return ['LMB', 'MMB', 'RMB'][Number(rest)] ?? `Mouse ${rest}`;
  if (kind === 'pad') {
    const m = /^b(\d+)$/.exec(rest);
    if (m) return PAD_LABELS[Number(m[1])] ?? `Pad ${m[1]}`;
    return rest;
  }
  return source;
}

export const isPadSource = (s: SourceId): boolean => s.startsWith('pad:');
export const isKeyboardSource = (s: SourceId): boolean => s.startsWith('key:') || s.startsWith('mouse:');

/** First binding source of `action` that belongs to `device` (injected `act:` sources never count), or null. */
export function primarySource(bindings: BindingMap, action: ActionId, device: DeviceKind): SourceId | null {
  const list = bindings[action] as Parameters<typeof bindingSources>[0][];
  for (const b of list) {
    for (const s of bindingSources(b)) {
      if (device === 'gamepad' ? isPadSource(s) : isKeyboardSource(s)) return s;
    }
  }
  return null;
}

/** "E" or "A" for the prompt of an action on the given device; falls back to the other device, then to the action name. */
export function actionLabel(bindings: BindingMap, action: ActionId, device: DeviceKind): string {
  const own = primarySource(bindings, action, device);
  if (own) return sourceLabel(own);
  const other = primarySource(bindings, action, device === 'gamepad' ? 'keyboard' : 'gamepad');
  return other ? sourceLabel(other) : action;
}

/** Button actions the player can rebind in the settings (gameplay verbs; menus and pause stay fixed). */
export const REBINDABLE_ACTIONS = ['sprint', 'sneak', 'jump', 'rear', 'interact', 'gnaw', 'squeak', 'gadget', 'dodge'] as const satisfies readonly ActionId[];
export type RebindableAction = (typeof REBINDABLE_ACTIONS)[number];

/** Names that are not just the id with a capital (menus, prompts, rebind notices). */
const ACTION_NAMES: Partial<Record<ActionId, string>> = { rear: 'Rear up' };

/** Display name of an action ("gnaw" becomes "Gnaw", "rear" is "Rear up"). */
export const actionName = (a: ActionId): string => ACTION_NAMES[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Sources a rebind may capture: buttons and keys, never sticks or mouse movement. */
export function isCapturable(source: SourceId): boolean {
  if (source.startsWith('act:')) return false;
  if (source === 'mouse:dx' || source === 'mouse:dy') return false;
  if (source.startsWith('pad:ls') || source.startsWith('pad:rs')) return false;
  return true;
}
