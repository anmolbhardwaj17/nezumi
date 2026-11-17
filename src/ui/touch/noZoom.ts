/**
 * P7-336: the game page never zooms on a phone or tablet. A pinch or a double tap during a cutscene or a dialogue (when the
 * touch zones are not up), or the zoom some browsers keep after turning the phone, left the page magnified: the 3D view was
 * cropped and the stick drew away from the thumb. Three layers:
 *  - the viewport meta says maximum-scale=1 and user-scalable=no (index.html), and the page's CSS has touch-action: none
 *    on html, body and the canvas (styles.css), so the browser treats no gesture as a zoom;
 *  - Safari's own gesture events (gesturestart, gesturechange) are cancelled;
 *  - if the page is zoomed anyway (visualViewport.scale over 1), the viewport meta is written again, which makes the browser
 *    go back to scale 1 (`needsReset`).
 */
export function needsReset(scale: number | undefined): boolean {
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 1.01;
}

export function installNoZoom(win: Window = window): () => void {
  const doc = win.document;
  const cancel = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };
  doc.addEventListener('gesturestart', cancel, { passive: false });
  doc.addEventListener('gesturechange', cancel, { passive: false });
  const vv = win.visualViewport;
  const reset = (): void => {
    if (!needsReset(vv?.scale)) return;
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const content = meta.content;
    // Writing the same content again is a no-op in some browsers: a changed value and then the real one forces the reset.
    meta.content = `${content.replace(/,?\s*maximum-scale=[^,]*/g, '')}, maximum-scale=1.0001`;
    win.setTimeout(() => {
      meta.content = content;
    }, 50);
  };
  vv?.addEventListener('resize', reset);
  return () => {
    doc.removeEventListener('gesturestart', cancel);
    doc.removeEventListener('gesturechange', cancel);
    vv?.removeEventListener('resize', reset);
  };
}
