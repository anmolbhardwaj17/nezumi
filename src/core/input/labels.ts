import type { ActionId } from './actions';
import { bindingSources, type BindingMap, type SourceId } from './bindings';
import type { PadFamily, PromptDevice } from './padFamily';

/** Which kind of device the player used last. Prompts show keys, pad glyphs or (P7-007) the on screen touch buttons. */
export type DeviceKind = 'keyboard' | 'gamepad' | 'touch';

/** Standard mapping button names per pad family (P2-075). Generic pads are numbered 1 up (index + 1), d-pad words kept. */
const PAD_LABELS: Record<PadFamily, Record<number, string>> = {
  xbox: {
    0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'View', 9: 'Menu', 10: 'LS', 11: 'RS',
    12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right', 16: 'Guide',
  },
  playstation: {
    0: 'Cross', 1: 'Circle', 2: 'Square', 3: 'Triangle', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Create', 9: 'Options', 10: 'L3', 11: 'R3',
    12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right', 16: 'PS', 17: 'Touchpad',
  },
  generic: { 12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right' },
};

/** Label of standard mapping button `n` on a pad family ("A", "Cross", "7"). */
export function padButtonLabel(n: number, family: PadFamily = 'xbox'): string {
  return PAD_LABELS[family][n] ?? (family === 'generic' ? String(n + 1) : `Pad ${n}`);
}

const KEY_LABELS: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Backspace: 'Back', Tab: 'Tab',
  ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
};

/**
 * Short human label for a source id: `key:KeyE` is "E", `pad:b0` is "A" (Xbox style unless `family` says otherwise:
 * "Cross" on a PlayStation pad, "1" on another pad), `mouse:0` is "LMB". Unknown ids come back readable.
 */
export function sourceLabel(source: SourceId, family: PadFamily = 'xbox'): string {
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
  if (kind === 'mouse') return ['LMB', 'MMB', 'RMB', 'Mouse 4', 'Mouse 5'][Number(rest)] ?? `Mouse ${rest}`;
  if (kind === 'pad') {
    const m = /^b(\d+)$/.exec(rest);
    if (m) return padButtonLabel(Number(m[1]), family);
    if (rest.startsWith('ls')) return 'L stick';
    if (rest.startsWith('rs')) return 'R stick';
    return rest;
  }
  return source;
}

export const isPadSource = (s: SourceId): boolean => s.startsWith('pad:');
export const isKeyboardSource = (s: SourceId): boolean => s.startsWith('key:') || s.startsWith('mouse:');
/** P7-007: a source of the on screen touch controls (`touch:*`). */
export const isTouchSource = (s: SourceId): boolean => s.startsWith('touch:');

/** First binding source of `action` that belongs to `device` (injected `act:` sources never count), or null. */
export function primarySource(bindings: BindingMap, action: ActionId, device: DeviceKind): SourceId | null {
  if (device === 'touch') return null;
  const list = bindings[action] as Parameters<typeof bindingSources>[0][];
  for (const b of list) {
    for (const s of bindingSources(b)) {
      if (device === 'gamepad' ? isPadSource(s) : isKeyboardSource(s)) return s;
    }
  }
  return null;
}

/**
 * P7-126: actions whose mouse button is a fixed default the player keeps while changing the key (Bite: left mouse button).
 * Their rebind works per slot (key, mouse button, pad button) and their key cap shows the key slot, never the mouse button.
 */
export const SLOTTED_ACTIONS: readonly ActionId[] = ['attack'];
export const isSlotted = (a: ActionId): boolean => SLOTTED_ACTIONS.includes(a);

/** What the Key bindings row shows in the key cap: the first key (a slotted action skips its mouse button), or null. */
export function keySlotSource(bindings: BindingMap, action: ActionId): SourceId | null {
  if (!isSlotted(action)) return primarySource(bindings, action, 'keyboard');
  const list = bindings[action] as Parameters<typeof bindingSources>[0][];
  for (const b of list) for (const s of bindingSources(b)) if (s.startsWith('key:')) return s;
  return null;
}

/** Keyboard or gamepad for a prompt device. */
export const deviceKindOf = (d: PromptDevice | DeviceKind): DeviceKind => (d === 'keyboard' || d === 'touch' ? d : 'gamepad');
const familyOf = (d: PromptDevice | DeviceKind): PadFamily => (d === 'keyboard' || d === 'gamepad' || d === 'touch' ? 'xbox' : d);

/**
 * "E" or "A" for the prompt of an action on the given device (`gamepad` means Xbox style; `playstation` gives "Square");
 * falls back to the other device, then to the action name.
 */
export function actionLabel(bindings: BindingMap, action: ActionId, device: DeviceKind | PromptDevice): string {
  const kind = deviceKindOf(device);
  // P7-007: touch has one on screen button per action, named by the action.
  if (kind === 'touch') return actionName(action);
  const own = primarySource(bindings, action, kind);
  if (own) return sourceLabel(own, familyOf(device));
  const other = primarySource(bindings, action, kind === 'gamepad' ? 'keyboard' : 'gamepad');
  return other ? sourceLabel(other, familyOf(device)) : action;
}

/** Button actions the player can rebind in the settings (gameplay verbs; menus and pause stay fixed). */
export const REBINDABLE_ACTIONS = ['sprint', 'sneak', 'jump', 'rear', 'interact', 'gnaw', 'squeak', 'gadget', 'throw', 'dodge', 'attack', 'block', 'ally_hold', 'ally_distract'] as const satisfies readonly ActionId[];
export type RebindableAction = (typeof REBINDABLE_ACTIONS)[number];

/** Names that are not just the id with a capital (menus, prompts, rebind notices). */
const ACTION_NAMES: Partial<Record<ActionId, string>> = { gnaw: 'Chew', attack: 'Bite', rear: 'Rear up', ally_hold: 'Ginko wait', ally_distract: 'Ginko distract' };

/** Display name of an action ("sneak" becomes "Sneak", "rear" is "Rear up"; P6-051: "gnaw" is "Chew", the word players know). */
export const actionName = (a: ActionId): string => ACTION_NAMES[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Sources a rebind may capture: buttons and keys, never sticks or mouse movement. */
export function isCapturable(source: SourceId): boolean {
  if (source.startsWith('act:') || source.startsWith('touch:')) return false;
  if (source === 'mouse:dx' || source === 'mouse:dy') return false;
  if (source.startsWith('pad:ls') || source.startsWith('pad:rs')) return false;
  return true;
}
