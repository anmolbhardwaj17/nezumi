/**
 * P7-087: the "Turn your phone sideways" card. The game is landscape only on phones and tablets (decisions 2026-10-08): on a touch
 * device held upright the game stops and this card covers it, and turning the device back resumes where it was. Never on a
 * desktop (a fine pointer) and never in landscape. P7-296: a designed screen in the game's look: the title art cropped for
 * portrait and dimmed, the logo and tagline over its sky, and a drawn phone (SVG) that turns sideways over the two lines of text.
 */

import { createKeyartView } from './keyart';
import type { KeyartFrame } from './keyartFit';
import { createLogo } from './logo/logo';
import { TITLE_TAGLINE } from './title';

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
  /** P7-296: the keyart_title url (null or absent: the ink background, the phone screen a night gradient). */
  keyartUrl?: string | null;
}

export interface RotatePrompt {
  readonly visible: boolean;
  /** Reads the device and the window again (a resize or an orientation change calls it). */
  refresh(): void;
  readonly element: HTMLElement;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * P7-296: the title art cropped for an upright screen. The rat (ears to paws, the start of its tail) is the part that must stay
 * in view; `fitKeyart` keeps it whole at any portrait size.
 */
export const ROTATE_KEYART_FRAME: KeyartFrame = { focus: [0.73, 0.5], safe: [0.6, 0.28, 0.9, 0.77] };

/** The rotate icon's geometry in its 160 x 160 viewBox: the phone turns about the centre, the arrow arcs round it clockwise. */
export const ROTATE_ICON = {
  centre: [80, 80] as const,
  /** The phone body, upright (it turns to landscape in the animation). */
  body: { w: 52, h: 104, r: 10 },
  /** The screen inside the body. */
  screen: { w: 42, h: 86, r: 4 },
  /** The arrow arc: radius and start and end angles in degrees (0 is +x, clockwise on screen since y points down). */
  arc: { r: 68, from: -128, to: -28 },
};

/** The arrow's arc path and a notched arrowhead at its clockwise end (a plain triangle reads as pointing anywhere). */
export function rotateArrow(): { arc: string; head: string } {
  const [cx, cy] = ROTATE_ICON.centre;
  const { r, from, to } = ROTATE_ICON.arc;
  const at = (deg: number): [number, number] => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  const [x0, y0] = at(from);
  const [x1, y1] = at(to);
  const rad = (to * Math.PI) / 180;
  // Clockwise tangent and the outward normal at the end.
  const tx = -Math.sin(rad);
  const ty = Math.cos(rad);
  const nx = Math.cos(rad);
  const ny = Math.sin(rad);
  const f = (v: number): string => v.toFixed(2);
  const tip: [number, number] = [x1 + tx * 11, y1 + ty * 11];
  const back = (side: number): [number, number] => [x1 - tx * 4 + nx * 9 * side, y1 - ty * 4 + ny * 9 * side];
  const notch: [number, number] = [x1 + tx * 1, y1 + ty * 1];
  const pts = [tip, back(1), notch, back(-1)].map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
  const large = to - from > 180 ? 1 : 0;
  return { arc: `M${f(x0)} ${f(y0)} A${r} ${r} 0 ${large} 1 ${f(x1)} ${f(y1)}`, head: pts };
}

let iconSerial = 0;

/**
 * A drawn phone (body, screen, camera dot, side buttons) that turns sideways, a cyan arrow sweeping round it. The screen shows
 * the title art upright once the phone is sideways, so the turn ends on the game. Without art the screen is a night gradient.
 */
function rotateIcon(artUrl: string | null): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 160 160');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('rotate-icon');
  const mk = (tag: string, attrs: Record<string, string>): SVGElement => {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  iconSerial += 1;
  const clipId = `rotate-screen-${iconSerial}`;
  const gradId = `rotate-glass-${iconSerial}`;
  const [cx, cy] = ROTATE_ICON.centre;
  const { body, screen } = ROTATE_ICON;
  const bx = cx - body.w / 2;
  const by = cy - body.h / 2;
  const sx = cx - screen.w / 2;
  const sy = cy - screen.h / 2;
  const defs = mk('defs', {});
  const clip = mk('clipPath', { id: clipId });
  clip.append(mk('rect', { x: `${sx}`, y: `${sy}`, width: `${screen.w}`, height: `${screen.h}`, rx: `${screen.r}` }));
  const grad = mk('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '1', y2: '1' });
  grad.append(mk('stop', { offset: '0', 'stop-color': '#1f2533' }), mk('stop', { offset: '1', 'stop-color': '#0b0e14' }));
  defs.append(clip, grad);

  const phone = mk('g', {});
  phone.classList.add('rotate-phone');
  // Side buttons sit behind the body so only their outer edge shows.
  phone.append(
    mk('rect', { class: 'rotate-phone-key', x: `${bx - 2.5}`, y: `${by + 22}`, width: '5', height: '14', rx: '2' }),
    mk('rect', { class: 'rotate-phone-key', x: `${bx - 2.5}`, y: `${by + 40}`, width: '5', height: '14', rx: '2' }),
    mk('rect', { class: 'rotate-phone-key', x: `${bx + body.w - 2.5}`, y: `${by + 30}`, width: '5', height: '20', rx: '2' }),
    mk('rect', { class: 'rotate-phone-body', x: `${bx}`, y: `${by}`, width: `${body.w}`, height: `${body.h}`, rx: `${body.r}` }),
  );
  const glass = mk('g', { 'clip-path': `url(#${clipId})` });
  glass.append(mk('rect', { x: `${sx}`, y: `${sy}`, width: `${screen.w}`, height: `${screen.h}`, fill: `url(#${gradId})` }));
  if (artUrl) {
    // Drawn sideways inside the upright phone, so it stands upright when the phone has turned.
    const art = mk('image', {
      href: artUrl,
      x: `${cx - screen.h / 2}`,
      y: `${cy - screen.w / 2}`,
      width: `${screen.h}`,
      height: `${screen.w}`,
      preserveAspectRatio: 'xMidYMid slice',
      transform: `rotate(-90 ${cx} ${cy})`,
    });
    art.classList.add('rotate-phone-art');
    glass.append(art);
  }
  phone.append(
    glass,
    mk('rect', { class: 'rotate-phone-rim', x: `${sx}`, y: `${sy}`, width: `${screen.w}`, height: `${screen.h}`, rx: `${screen.r}` }),
    mk('circle', { class: 'rotate-phone-cam', cx: `${cx}`, cy: `${by + 5}`, r: '1.6' }),
  );
  const arrow = rotateArrow();
  const sweep = mk('g', {});
  sweep.classList.add('rotate-arrow');
  sweep.append(mk('path', { class: 'rotate-arrow-arc', d: arrow.arc, pathLength: '100' }), mk('polygon', { class: 'rotate-arrow-head', points: arrow.head }));
  svg.append(defs, phone, sweep);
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
  const artUrl = opts.keyartUrl ?? null;
  const art = createKeyartView({ url: artUrl, frame: ROTATE_KEYART_FRAME, layout: 'card', className: 'rotate-art' });
  const brand = document.createElement('div');
  brand.className = 'rotate-brand';
  const tagline = document.createElement('p');
  tagline.className = 'rotate-tagline';
  tagline.textContent = TITLE_TAGLINE;
  brand.append(createLogo({ className: 'rotate-logo', label: 'NEZUMI' }), tagline);
  const card = document.createElement('div');
  card.className = 'rotate-card';
  const title = document.createElement('div');
  title.className = 'rotate-title';
  title.textContent = 'Turn your phone sideways';
  const sub = document.createElement('div');
  sub.className = 'rotate-sub';
  sub.textContent = 'Nezumi plays in landscape';
  card.append(rotateIcon(artUrl), title, sub);
  el.append(art, brand, card);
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
