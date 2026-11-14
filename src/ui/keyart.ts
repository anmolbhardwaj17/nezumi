import { el } from './menu/dom';
import { fitKeyart, KEYART_FRAMES, type KeyartFrame } from './keyartFit';

/**
 * Full screen key art presentation (P2-080), shared by the title screen and the chapter cards so both look the same:
 * - an `<img>` with object-fit cover, so the browser samples the 2560 px file at the screen's real device pixels for any
 *   aspect (16:9, 16:10, 21:9, 4:3) and nothing is stretched;
 * - a very slow drift (Ken Burns, a few percent over 50 s, compositor only), off under prefers-reduced-motion;
 * - a soft vignette and light film grain that tie the painting to the game's post look. No scanlines: a 1 px line pattern
 *   beats against the image pixels on scaled and Retina screens and made the art read as blocky (Anmol, 2026-10-09).
 * The styles live in styles.css (`.keyart-view`).
 */
export interface KeyartViewOptions {
  /** Image url (an asset id resolved by the caller), or null to draw the plain ink background. */
  url: string | null;
  /** CSS object-position of the part that must stay in view when the art is cropped (for the title, the rat). */
  focus?: string;
  /** 'title': darkens the left side for the menu panel. 'card': darkens the bottom for the caption bar. */
  layout: 'title' | 'card';
  /** Extra classes on the root (callers keep their own hooks, e.g. menu-art). */
  className?: string;
  /**
   * The key art id. When `KEYART_FRAMES` (keyartFit.ts) lists it, the image is placed by `fitKeyart` instead of plain cover:
   * the painting's own focus point and safe box (heads and tails stay in view), a blurred fill when it has to shrink.
   */
  id?: string;
  /** P7-296: an explicit frame (wins over the `KEYART_FRAMES` entry for `id`), e.g. the title art cropped for a portrait screen. */
  frame?: KeyartFrame;
}

/** Where the rat stands in keyart_title (style B: the rat on the right third, a dark quiet street on the left). */
export const TITLE_KEYART_FOCUS = '72% 45%';

export function createKeyartView(opts: KeyartViewOptions): HTMLElement {
  const root = el('div', `keyart-view layout-${opts.layout}${opts.className ? ` ${opts.className}` : ''}`);
  root.setAttribute('aria-hidden', 'true');
  if (opts.focus) root.style.setProperty('--keyart-pos', opts.focus);
  const frame = opts.frame ?? (opts.id ? KEYART_FRAMES[opts.id] : undefined);
  if (opts.url) {
    // P6-048: a mirrored frame puts the images in a flip layer (the placed image mirrored about the view's middle).
    const host: HTMLElement = frame?.mirror ? el('div', 'keyart-flip') : root;
    if (host !== root) root.append(host);
    if (frame) {
      // Behind the framed image: the same painting, cover, blurred and dimmed, seen only in the bars when it has to shrink.
      const fill = el('img', 'keyart-fill');
      fill.alt = '';
      fill.draggable = false;
      fill.src = opts.url;
      host.append(fill);
    }
    const img = el('img', 'keyart-img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = opts.url;
    host.append(img);
    if (frame) frameImage(root, img, frame);
  } else root.classList.add('no-art');
  root.append(el('div', 'keyart-shade'), el('div', 'keyart-grain'));
  return root;
}

/** Places the image by its frame once it has loaded and on every resize (no ResizeObserver in vitest: then only once). */
function frameImage(root: HTMLElement, img: HTMLImageElement, frame: KeyartFrame): void {
  root.classList.add('framed');
  const apply = (): void => {
    const bw = root.clientWidth;
    const bh = root.clientHeight;
    if (!img.naturalWidth || !bw || !bh) return;
    const f = fitKeyart(img.naturalWidth, img.naturalHeight, bw, bh, frame);
    const s = img.style;
    s.left = `${f.left}px`;
    s.top = `${f.top}px`;
    s.width = `${f.width}px`;
    s.height = `${f.height}px`;
    s.transformOrigin = `${f.originX}px ${f.originY}px`;
    root.classList.toggle('bars-x', f.bars && f.width < bw - 0.5);
    root.classList.toggle('bars-y', f.bars && f.height < bh - 0.5);
    root.classList.toggle('no-drift', !f.drift);
  };
  if (img.complete) apply();
  img.addEventListener('load', apply);
  // Callers just remove the view; a detached, unreferenced element and its observer are collected together.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(apply).observe(root);
}
