/**
 * P7-087: the "Turn your phone sideways" card. The game is landscape only on phones and tablets (decisions 2026-10-08): on a touch
 * device held upright the game stops and this card covers it, and turning the device back resumes where it was. Never on a
 * desktop (a fine pointer) and never in landscape. The rotate icon is drawn in code (SVG), no image.
 */

/** Pure rule: a touch device (coarse primary pointer) in a window taller than it is wide. */
export function shouldShowRotate(touch: boolean, width: number, height: number): boolean {
  return touch && width > 0 && height > width;
}

export interface RotatePromptOptions {
  /** True on a phone or tablet (default: the `(pointer: coarse)` media query). */
  touch?: () => boolean;
  /** The window size in CSS px (default `innerWidth`, `innerHeight`). */
  size?: () => { width: number; height: number };
  /** Called with true when the card comes up and false when it goes away. The game holds its loop on this. */
  onChange?: (shown: boolean) => void;
}

export interface RotatePrompt {
  readonly visible: boolean;
  /** Reads the device and the window again (a resize or an orientation change calls it). */
  refresh(): void;
  readonly element: HTMLElement;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A phone outline with a curved arrow over it, drawn with strokes only. */
function rotateIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('width', '120');
  svg.setAttribute('height', '120');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('rotate-icon');
  const mk = (tag: string, attrs: Record<string, string>): SVGElement => {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const phone = document.createElementNS(SVG_NS, 'g');
  phone.classList.add('rotate-phone');
  phone.append(
    mk('rect', { x: '42', y: '36', width: '36', height: '62', rx: '6', fill: 'none', stroke: 'currentColor', 'stroke-width': '4' }),
    mk('line', { x1: '54', y1: '90', x2: '66', y2: '90', stroke: 'currentColor', 'stroke-width': '3', 'stroke-linecap': 'round' }),
  );
  svg.append(
    phone,
    mk('path', { d: 'M24 52 A42 42 0 0 1 60 14', fill: 'none', stroke: 'var(--neon-cyan)', 'stroke-width': '4', 'stroke-linecap': 'round' }),
    mk('path', { d: 'M60 4 L72 14 L58 24 Z', fill: 'var(--neon-cyan)' }),
  );
  return svg;
}

export function createRotatePrompt(root: HTMLElement, opts: RotatePromptOptions = {}): RotatePrompt {
  const touch = opts.touch ?? ((): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  const size = opts.size ?? ((): { width: number; height: number } => ({ width: window.innerWidth, height: window.innerHeight }));
  const el = document.createElement('div');
  el.className = 'rotate-prompt';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', 'Turn your phone sideways');
  el.hidden = true;
  const title = document.createElement('div');
  title.className = 'rotate-title';
  title.textContent = 'Turn your phone sideways';
  const sub = document.createElement('div');
  sub.className = 'rotate-sub';
  sub.textContent = 'Nezumi plays in landscape. The game waits for you.';
  el.append(rotateIcon(), title, sub);
  root.appendChild(el);
  let shown = false;
  const refresh = (): void => {
    const s = size();
    const want = shouldShowRotate(touch(), s.width, s.height);
    if (want === shown) return;
    shown = want;
    el.hidden = !want;
    opts.onChange?.(want);
  };
  window.addEventListener('resize', refresh);
  window.addEventListener('orientationchange', refresh);
  refresh();
  return {
    get visible() {
      return shown;
    },
    refresh,
    element: el,
    dispose() {
      window.removeEventListener('resize', refresh);
      window.removeEventListener('orientationchange', refresh);
      el.remove();
    },
  };
}
