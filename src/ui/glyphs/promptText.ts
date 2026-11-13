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

export const hasActionTokens = (text: string): boolean => parsePromptText(text).some((p) => 'action' in p);

/** The text with each token replaced by its glyph label ("Hold C to sneak", "Hold RS to sneak"), for the debug state and aria. */
export function promptTextLabel(text: string, bindings: BindingMap, device: PromptDevice, padFamily: PadFamily = 'xbox'): string {
  return parsePromptText(text)
    .map((p) => ('action' in p ? actionGlyph(bindings, p.action, device, padFamily).label : p.text))
    .join('');
}
