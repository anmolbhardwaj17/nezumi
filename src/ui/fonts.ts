// Bundled fonts (no CDN). Rajdhani for UI Latin, Noto Sans JP for Japanese.
import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/noto-sans-jp/japanese-500.css';
import '@fontsource/noto-sans-jp/japanese-700.css';
import '@fontsource/noto-sans-jp/latin-700.css';

/** Resolves once the title fonts are loaded, or after a timeout so boot never hangs on fonts. */
export async function loadUiFonts(timeoutMs = 4000): Promise<void> {
  if (!('fonts' in document)) return;
  const wanted = [
    document.fonts.load('700 64px "Rajdhani"', 'NEZUMI'),
    document.fonts.load('600 20px "Rajdhani"', 'Start'),
    document.fonts.load('700 48px "Noto Sans JP"', 'ネズミ'),
  ];
  await Promise.race([Promise.allSettled(wanted), new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}
