import { el } from '../menu/dom';
import { createKeyartView } from '../keyart';
import { motionReduced } from '../../core/motion';

/**
 * The shared look of the full screen story screens (P2-111 chapter card, P2-112 loading screen): an ink screen over key
 * art framed like the title (src/ui/keyart.ts with the painting's `KEYART_FRAMES` safe box, so the crop matches the art
 * bench and the title), a caption in the ink panel language (sodium kicker, bone title, neon cyan rule, Japanese in Noto
 * Sans JP). When the art file is missing the backdrop is a dark painted placeholder (wet asphalt with a sodium glow and a
 * cyan sign spill), never a plain black screen.
 */
export function inkBackdrop(url: string | null, id: string, extraClass = ''): HTMLElement {
  if (url) return createKeyartView({ url, id, layout: 'card', className: `ink-art${extraClass ? ` ${extraClass}` : ''}` });
  const ph = el('div', `ink-art ink-placeholder${extraClass ? ` ${extraClass}` : ''}`);
  ph.setAttribute('aria-hidden', 'true');
  ph.dataset['missing'] = id;
  return ph;
}

/**
 * True when the player asked for reduced motion, in the system or (P7-196) with the Reduce motion setting: fades become
 * plain cuts. Same as `motionReduced` (src/core/motion.ts).
 */
export function prefersReducedMotion(): boolean {
  return motionReduced();
}

/** Resolves when the browser has painted the current DOM (two animation frames), or after `capMs` if frames stall. */
export function painted(capMs = 120): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame !== 'function') return finish();
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, capMs);
  });
}

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** Loads the Japanese glyphs a screen is about to draw (Noto Sans JP is split by unicode range), within `capMs`. */
export async function loadGlyphs(text: string, weight = 700, capMs = 1500): Promise<void> {
  if (!text || typeof document === 'undefined' || !('fonts' in document)) return;
  await Promise.race([document.fonts.load(`${weight} 64px "Noto Sans JP"`, text).catch(() => undefined), wait(capMs)]);
}
