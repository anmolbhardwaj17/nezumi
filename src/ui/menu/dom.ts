/** Tiny DOM helpers shared by the menu, HUD and results code. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** An `<img>` for a delivered asset id, or null when the file does not exist (callers draw their own fallback). */
export function iconImg(url: string | null, size: number, alt = ''): HTMLImageElement | null {
  if (!url) return null;
  const i = document.createElement('img');
  i.src = url;
  i.alt = alt;
  i.width = size;
  i.height = size;
  i.draggable = false;
  i.decoding = 'async';
  return i;
}
