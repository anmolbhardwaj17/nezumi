import { isActionId, type ActionId, type BindingMap, type PadFamily, type PromptDevice } from '../../core/input';
import { actionGlyph } from './spec';

/**
 * Prompt text with action tokens (P2-075): "Hold {sneak} to sneak" draws the sneak glyph of the device in use between the
 * words. Used by tutorial hints, tips and subtitles. Unknown `{words}` stay as text. Pure.
 */
export type PromptPart = { text: string } | { action: ActionId };

/**
 * P7-013: `{hold}` is the word "Hold", or "Press" while Toggle sneak is on ("{hold} {sneak} to sneak"). Set by applySettings
 * (`setToggleSneak`); a drawn hint redraws when `holdVerb()` changes.
 */
let toggleSneak = false;
export function setToggleSneak(on: boolean): void {
  toggleSneak = on;
}
export const holdVerb = (): 'Hold' | 'Press' => (toggleSneak ? 'Press' : 'Hold');

export function parsePromptText(text: string): PromptPart[] {
  const out: PromptPart[] = [];
  const re = /\{([a-z_]+)\}/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const name = m[1] ?? '';
    if (name === 'hold') {
      out.push({ text: text.slice(at, m.index) + holdVerb() });
      at = m.index + m[0].length;
      continue;
    }
    if (!isActionId(name)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ action: name });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/**
 * P7-295: prompt text said for thumbs. On a touch device the stick, the drag and the toggle Sneak button replace keys, so the
 * few lines written for keys and pads read wrong ("Look around" with a drag icon, "Hold" for a button that toggles). Applied
 * by `renderPromptText` and `promptTextLabel` when the device is touch; every other device keeps the text as written.
 */
const TOUCH_REWRITES: readonly (readonly [RegExp, string])[] = [
  [/\{look\} Look around/g, '{look} Drag the right side to look'],
  [/\{move\} Walk(?=\s*(?:·|$))/g, '{move} Left thumb moves'],
  [/\{sprint\} Sprint\b/g, '{sprint} Push the stick to its edge to sprint'],
  [/Hold \{sprint\} Up\b/g, '{sprint} Stick to its edge: up'],
  [/Hold \{sprint\}/g, 'Push the stick to its edge {sprint}'],
  // The touch Sneak button is a toggle: a tap, never a hold.
  [/\{hold\} \{sneak\}/g, 'Tap {sneak}'],
  // P7-342: lines written as a plain "Hold" (the line's Down row, M49's brace, M18's way down) read the same on touch.
  [/\bHold \{sneak\}/g, 'Tap {sneak}'],
  // Two thumb instructions read as two lines (the tracker hint keeps line breaks), never one wrapped mid phrase.
  [/\s+·\s+/g, '\n'],
];

export function touchPromptText(text: string): string {
  let out = text;
  for (const [re, to] of TOUCH_REWRITES) out = out.replace(re, to);
  return out;
}

/** The prompt text as the device in use should say it (touch: `touchPromptText`). */
export const promptTextFor = (text: string, device: PromptDevice): string => (device === 'touch' ? touchPromptText(text) : text);

export const hasActionTokens = (text: string): boolean => parsePromptText(text).some((p) => 'action' in p);

/** The text with each token replaced by its glyph label ("Hold C to sneak", "Hold RS to sneak"), for the debug state and aria. */
export function promptTextLabel(text: string, bindings: BindingMap, device: PromptDevice, padFamily: PadFamily = 'xbox'): string {
  return parsePromptText(promptTextFor(text, device))
    .map((p) => ('action' in p ? actionGlyph(bindings, p.action, device, padFamily).label : p.text))
    .join('');
}
