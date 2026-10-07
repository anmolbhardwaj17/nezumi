import { el, iconImg } from '../menu/dom';

/**
 * Small HUD building blocks. The art bench's HUD view draws these same functions, so reviewing an icon there checks
 * the real thing (size, frame, text) and not a mock.
 */
export const HUD_ICON_PX = 40;

/** A framed icon with a short label: carried item, buff, cheese count. `iconUrl` null draws the label only. */
export function hudChip(iconUrl: string | null, text: string, opts: { cls?: string; alt?: string; size?: number } = {}): HTMLElement {
  const chip = el('div', `hud-chip ${opts.cls ?? ''}`.trim());
  const img = iconImg(iconUrl, opts.size ?? HUD_ICON_PX, opts.alt ?? '');
  if (img) chip.append(img);
  if (text) chip.append(el('span', 'hud-chip-text', text));
  return chip;
}

/** The interact prompt: a keycap and a verb ("E Gnaw"). */
export function promptPill(keyLabel: string, verb: string): HTMLElement {
  const p = el('div', 'hud-prompt');
  p.append(el('span', 'keycap', keyLabel), el('span', 'hud-prompt-verb', verb));
  return p;
}
