import { logoSvg, logoViewBox, type LogoOptions } from './logoSvg';

let serial = 0;

/**
 * The NEZUMI logo as a DOM element (P2-165): a `<div class="nz-logo">` holding the inline SVG from `logoSvg`. Size it with
 * CSS width on the element (the SVG keeps its aspect). The seal's ネズミ is drawn with the bundled Noto Sans JP 700, which
 * the title loads at boot (src/ui/fonts.ts) and the story screens load with `loadGlyphs`.
 */
export function createLogo(opts: LogoOptions & { className?: string } = {}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `nz-logo${opts.className ? ` ${opts.className}` : ''}`;
  serial += 1;
  wrap.innerHTML = logoSvg({ ...opts, idPrefix: opts.idPrefix ?? `nzlogo${serial}` });
  const vb = logoViewBox(opts);
  wrap.style.aspectRatio = `${vb.w.toFixed(2)} / ${vb.h.toFixed(2)}`;
  return wrap;
}

/** Text the seal draws, for `loadGlyphs` before a screen with the logo shows. */
export const LOGO_GLYPHS = 'ネズミ';
