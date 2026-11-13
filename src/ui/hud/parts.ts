import { el, iconImg } from '../menu/dom';
import { glyphEl } from '../glyphs/draw';
import type { Glyph } from '../glyphs/spec';

/**
 * Small HUD building blocks. The art bench's HUD view draws these same functions, so reviewing an icon there checks
 * the real thing (size, frame, text) and not a mock.
 */
export const HUD_ICON_PX = 40;

/**
 * A `url(...)` for a CSS custom property set from script (P7-214). Chrome resolves a relative url inside a custom property
 * against the stylesheet that uses it (`assets/index-<hash>.css`), not the page, so the image url is made absolute first.
 */
export function cssUrl(url: string): string {
  let abs = url;
  try {
    abs = new URL(url, document.baseURI).href;
  } catch {
    /* keep the url as given */
  }
  return `url("${abs}")`;
}

/** A framed icon with a short label: carried item, buff, cheese count. `iconUrl` null draws the label only. */
export function hudChip(iconUrl: string | null, text: string, opts: { cls?: string; alt?: string; size?: number } = {}): HTMLElement {
  const chip = el('div', `hud-chip ${opts.cls ?? ''}`.trim());
  const img = iconImg(iconUrl, opts.size ?? HUD_ICON_PX, opts.alt ?? '');
  if (img) chip.append(img);
  if (text) chip.append(el('span', 'hud-chip-text', text));
  return chip;
}

/** Height of the button glyph in the interact prompt (CSS px). */
export const PROMPT_GLYPH_PX = 32;

/** The interact prompt: the button glyph of the device in use (a key cap, Xbox X, PlayStation square ...) and a verb ("E Gnaw"). */
export function promptPill(key: string | Glyph, verb: string, iconUrl: string | null = null): HTMLElement {
  const p = el('div', 'hud-prompt');
  const g: Glyph = typeof key === 'string' ? { shape: { kind: 'key', text: key }, label: key, device: 'keyboard' } : key;
  p.dataset['device'] = g.device;
  p.append(glyphEl(g, PROMPT_GLYPH_PX));
  // P7-214: a thing with a drawn icon (a hook, a valve wheel, cables) wears it between the key and the word.
  const art = iconImg(iconUrl, 30, '');
  if (art) {
    art.classList.add('hud-prompt-icon');
    p.append(art);
  }
  p.append(el('span', 'hud-prompt-verb', verb));
  return p;
}
