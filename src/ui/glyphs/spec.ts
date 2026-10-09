import {
  ACTION_DEFS,
  deviceKindOf,
  padButtonLabel,
  primarySource,
  sourceLabel,
  type ActionId,
  type BindingMap,
  type KeysAxisBinding,
  type PadFamily,
  type PromptDevice,
  type SourceId,
} from '../../core/input';

/**
 * What a button prompt glyph looks like (P2-075), as plain data so it is tested without a DOM. `draw.ts` turns a Glyph
 * into SVG or a key cap. Every glyph is drawn in code: no image files.
 */
export type Side = 'left' | 'right';
export type FaceSymbol = 'cross' | 'circle' | 'square' | 'triangle';
export type DpadDir = 'up' | 'down' | 'left' | 'right' | 'all';
export type SystemIcon = 'view' | 'menu' | 'home' | 'share' | 'touchpad';

export type GlyphShape =
  | { kind: 'key'; text: string }
  /** The four movement keys as a small cluster (W on top, A S D below). */
  | { kind: 'keys4'; up: string; left: string; down: string; right: string }
  | { kind: 'mouse'; button: 'left' | 'middle' | 'right' | 'move' | 'other' }
  /** Xbox letters in their colours, or PlayStation shapes. */
  | { kind: 'face'; family: 'xbox' | 'playstation'; text: string; color: string; symbol?: FaceSymbol }
  | { kind: 'shoulder'; text: string; side: Side }
  | { kind: 'trigger'; text: string; side: Side }
  | { kind: 'stick'; text: string; side: Side; press: boolean }
  | { kind: 'dpad'; dir: DpadDir }
  | { kind: 'system'; icon: SystemIcon; text: string }
  /** Other pads: a numbered button. */
  | { kind: 'numbered'; text: string };

export interface Glyph {
  shape: GlyphShape;
  /** Accessible name and the text the debug state reports ("E", "A", "Square", "3"). */
  label: string;
  /** keyboard or the pad family it was drawn for. */
  device: PromptDevice;
}

/** Xbox face button colours (A green, B red, X blue, Y yellow), tuned for ink panels. */
export const XBOX_FACE: Record<number, { text: string; color: string }> = {
  0: { text: 'A', color: '#6cc644' },
  1: { text: 'B', color: '#f0473b' },
  2: { text: 'X', color: '#3d9bff' },
  3: { text: 'Y', color: '#f5c518' },
};
/** PlayStation face shapes and their colours (cross blue, circle red, square pink, triangle green). */
export const PS_FACE: Record<number, { symbol: FaceSymbol; color: string }> = {
  0: { symbol: 'cross', color: '#8fb4ff' },
  1: { symbol: 'circle', color: '#ff6b78' },
  2: { symbol: 'square', color: '#f093d8' },
  3: { symbol: 'triangle', color: '#40d6a8' },
};

const DPAD: Record<number, DpadDir> = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

function padGlyph(n: number, family: PadFamily): GlyphShape {
  const label = padButtonLabel(n, family);
  const dpad = DPAD[n];
  if (dpad) return { kind: 'dpad', dir: dpad };
  if (n === 10 || n === 11) return { kind: 'stick', text: family === 'generic' ? (n === 10 ? 'L' : 'R') : label, side: n === 10 ? 'left' : 'right', press: true };
  if (family === 'generic') return { kind: 'numbered', text: label };
  if (n <= 3) {
    if (family === 'xbox') {
      const f = XBOX_FACE[n] as { text: string; color: string };
      return { kind: 'face', family, text: f.text, color: f.color };
    }
    const f = PS_FACE[n] as { symbol: FaceSymbol; color: string };
    return { kind: 'face', family, text: label, color: f.color, symbol: f.symbol };
  }
  if (n === 4 || n === 5) return { kind: 'shoulder', text: label, side: n === 4 ? 'left' : 'right' };
  if (n === 6 || n === 7) return { kind: 'trigger', text: label, side: n === 6 ? 'left' : 'right' };
  if (n === 8) return { kind: 'system', icon: family === 'xbox' ? 'view' : 'share', text: label };
  if (n === 9) return { kind: 'system', icon: 'menu', text: label };
  if (n === 16) return { kind: 'system', icon: 'home', text: label };
  if (n === 17) return { kind: 'system', icon: 'touchpad', text: label };
  return { kind: 'numbered', text: String(n + 1) };
}

const familyFor = (device: PromptDevice, padFamily: PadFamily): PadFamily => (device === 'keyboard' ? padFamily : device);

/**
 * Glyph of one binding source. Keys become a key cap with the key's text, mouse buttons a mouse, pad buttons the glyph of
 * `device`'s family (a pad source shown while the keyboard is in use, as on the rebinding page, uses `padFamily`).
 */
export function sourceGlyph(source: SourceId, device: PromptDevice, padFamily: PadFamily = 'xbox'): Glyph {
  const fam = familyFor(device, padFamily);
  const [kind, rest = ''] = source.split(/:(.*)/s);
  if (kind === 'pad') {
    const m = /^b(\d+)$/.exec(rest);
    if (m) {
      const n = Number(m[1]);
      return { shape: padGlyph(n, fam), label: padButtonLabel(n, fam), device: fam };
    }
    const side: Side = rest.startsWith('rs') ? 'right' : 'left';
    return { shape: { kind: 'stick', text: side === 'left' ? 'L' : 'R', side, press: false }, label: side === 'left' ? 'L stick' : 'R stick', device: fam };
  }
  if (kind === 'mouse') {
    const button = rest === '0' ? 'left' : rest === '1' ? 'middle' : rest === '2' ? 'right' : rest === 'dx' || rest === 'dy' ? 'move' : 'other';
    const label = button === 'move' ? 'Mouse' : sourceLabel(source);
    return { shape: { kind: 'mouse', button }, label, device: 'keyboard' };
  }
  const label = sourceLabel(source);
  // Arrow keys draw an arrow on the cap (the label stays "Up" for the debug state and screen readers).
  const text = ARROW_TEXT[rest] ?? label;
  return { shape: { kind: 'key', text }, label, device: 'keyboard' };
}

const ARROW_TEXT: Record<string, string> = { ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192' };

/** Sources of an action that belong to the device kind, in binding order (axes: the keys binding or the stick pair). */
function axisGlyph(bindings: BindingMap, action: ActionId, device: PromptDevice, padFamily: PadFamily): Glyph | null {
  const kind = deviceKindOf(device);
  const list = bindings[action] as ReadonlyArray<KeysAxisBinding | { type: 'axes'; x: string; y: string } | { type: 'button'; source: string }>;
  for (const b of list) {
    if (b.type === 'keys' && kind === 'keyboard') {
      const t = (s: string): string => sourceLabel(s);
      return { shape: { kind: 'keys4', up: t(b.up), left: t(b.left), down: t(b.down), right: t(b.right) }, label: `${t(b.up)}${t(b.left)}${t(b.down)}${t(b.right)}`, device: 'keyboard' };
    }
    if (b.type === 'axes') {
      const isPad = b.x.startsWith('pad:');
      if (isPad !== (kind === 'gamepad')) continue;
      return sourceGlyph(b.x, device, padFamily);
    }
  }
  return null;
}

/**
 * The glyph a prompt shows for `action` on `device`: its first binding on that device, else its first binding on the
 * other one (so a prompt never shows nothing), else a key cap with the action name.
 */
export function actionGlyph(bindings: BindingMap, action: ActionId, device: PromptDevice, padFamily: PadFamily = 'xbox'): Glyph {
  if (ACTION_DEFS[action].kind === 'axis2') {
    const own = axisGlyph(bindings, action, device, padFamily);
    if (own) return own;
    const other = axisGlyph(bindings, action, device === 'keyboard' ? padFamily : 'keyboard', padFamily);
    if (other) return other;
  } else {
    const kind = deviceKindOf(device);
    const own = primarySource(bindings, action, kind);
    if (own) return sourceGlyph(own, device, padFamily);
    const other = primarySource(bindings, action, kind === 'gamepad' ? 'keyboard' : 'gamepad');
    if (other) return sourceGlyph(other, kind === 'gamepad' ? 'keyboard' : padFamily, padFamily);
  }
  return { shape: { kind: 'key', text: action }, label: action, device: 'keyboard' };
}

/** True when the glyph is drawn for a pad (any family). */
export const isPadGlyph = (g: Glyph): boolean => g.device !== 'keyboard';
