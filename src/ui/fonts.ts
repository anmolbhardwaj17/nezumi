// Bundled fonts (no CDN). Rajdhani for UI Latin, Noto Sans JP for Japanese.
import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
// P7-197: Noto Sans JP in its unicode-range slices (124 small files per weight), not the one 1 MB Japanese file per weight:
// the browser fetches only the slices of the glyphs on screen (the title seal, a sign's word). Canvas text waits for its own
// glyphs (`document.fonts.load(font, text)`: signage draw.ts, inkScreen.ts, cutsceneView.ts), so nothing draws in a fallback.
import '@fontsource/noto-sans-jp/500.css';
import '@fontsource/noto-sans-jp/700.css';

/** Resolves once the title fonts are loaded, or after a timeout so boot never hangs on fonts. */
export async function loadUiFonts(timeoutMs = 4000): Promise<void> {
  if (!('fonts' in document)) return;
  const wanted = [
    document.fonts.load('700 64px "Rajdhani"', 'NEZUMI'),
    document.fonts.load('600 20px "Rajdhani"', 'Start'),
    document.fonts.load('700 48px "Noto Sans JP"', 'ネズミ'),
    // P7-203: the hint line's Latin (`--font-read`), so the first hint never draws in a fallback face.
    document.fonts.load('500 16px "Noto Sans JP"', 'Wait Hide'),
  ];
  await Promise.race([Promise.allSettled(wanted), new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}
