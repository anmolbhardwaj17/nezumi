import type { ActionId, BindingMap, PadFamily, PromptDevice } from '../../core/input';
import { el } from '../menu/dom';
import { parsePromptText, promptTextFor } from './promptText';
import { actionGlyph, type Glyph, type GlyphShape, type TouchIcon } from './spec';

/**
 * Draws button prompt glyphs in code (P2-075): inline SVG for pad buttons, sticks, the d-pad and the mouse, a CSS key cap
 * for keys. No image files. Colours come from the ink and neon palette (STYLE_BIBLE UI); Xbox letters and PlayStation
 * shapes keep their own colours so a player recognises them at a glance.
 */
const SVG = 'http://www.w3.org/2000/svg';
const INK = '#11151d';
const BONE = '#e8e0d0';
const CYAN = '#2ee6d6';
const MUTED = 'rgba(232, 224, 208, 0.55)';

type Attrs = Record<string, string | number>;
const node = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, text?: string): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Centered bold label (font size in viewBox units). */
const label = (x: number, y: number, size: number, fill: string, text: string): SVGTextElement =>
  node('text', { x, y, 'font-size': size, fill, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'glyph-text' }, text);

/** viewBox width for a shape (all glyphs are 32 units tall). */
function viewWidth(s: GlyphShape): number {
  switch (s.kind) {
    case 'shoulder':
    case 'trigger':
      return 44;
    case 'system':
      return 40;
    case 'mouse':
      return s.button === 'move' ? 38 : 24;
    default:
      return 32;
  }
}

/**
 * P7-007: the icon of a touch control in a 32 unit box: stroke paths (and a few filled dots). The touch glyphs in prompts
 * and the buttons on the glass draw the same icon, so a hint's glyph names the button to press.
 */
const TOUCH_PATHS: Record<TouchIcon, { d: string; dots?: [number, number, number][] }> = {
  stick: { d: 'M16 8.5 A7.5 7.5 0 1 1 15.99 8.5', dots: [[16, 16, 3]] },
  drag: { d: 'M6 16 H26 M9.5 12.5 L6 16 L9.5 19.5 M22.5 12.5 L26 16 L22.5 19.5', dots: [[16, 16, 2.2]] },
  jump: { d: 'M9 17 L16 10 L23 17 M9 23 L16 16 L23 23' },
  sprint: { d: 'M8 9.5 L14.5 16 L8 22.5 M16 9.5 L22.5 16 L16 22.5' },
  sneak: { d: 'M16 15 C20.5 15 22.5 19 22 22 C21.6 24.6 19 25 16 25 C13 25 10.4 24.6 10 22 C9.5 19 11.5 15 16 15 Z', dots: [[9, 12.5, 2], [13.2, 8.6, 2], [18.8, 8.6, 2], [23, 12.5, 2]] },
  rear: { d: 'M5 16 Q16 6 27 16 Q16 26 5 16 Z', dots: [[16, 16, 3.4]] },
  interact: { d: 'M16 6 V10.5 M8.2 9.2 L11.2 12.2 M23.8 9.2 L20.8 12.2 M6 17.5 H10 M22 17.5 H26', dots: [[16, 19.5, 4.6]] },
  gnaw: { d: 'M7 11.5 H25 M7 11.5 L10 20.5 L13 11.5 L16 20.5 L19 11.5 L22 20.5 L25 11.5' },
  squeak: { d: 'M15 11 Q19.5 16 15 21 M19.5 7.5 Q26.5 16 19.5 24.5', dots: [[9.5, 16, 3]] },
  gadget: { d: 'M16 9 V18.5 Q16 25 11.5 25 Q7.5 25 7.5 21 M12.5 21 L7.5 21', dots: [[16, 7, 2.2]] },
  throw: { d: 'M8 23 Q13 7 25 15 M20.5 14.5 L25 15 L23.5 10.5', dots: [[8, 23, 2.4]] },
  dodge: { d: 'M7 20 Q16 5 25 20 M20.5 20.5 L25 20 L25.5 15.5' },
  attack: { d: 'M7 9 H25 M9.5 9 L12.5 21 L15.5 9 M16.5 9 L19.5 21 L22.5 9' },
  block: { d: 'M16 6 L25 9 V15.5 Q25 22.5 16 26.5 Q7 22.5 7 15.5 V9 Z' },
  ally_hold: { d: 'M10 26 V7 L23.5 11 L10 15' },
  ally_distract: { d: 'M16 6 V11 M16 21 V26 M6 16 H11 M21 16 H26 M9 9 L12 12 M20 20 L23 23 M23 9 L20 12 M12 20 L9 23' },
  pause: { d: 'M12 9 V23 M20 9 V23' },
  confirm: { d: 'M8 16.5 L14 22.5 L24.5 10' },
  cancel: { d: 'M13 9 L6 16 L13 23 M6 16 H25.5' },
  arrow_up: { d: 'M9 19.5 L16 12.5 L23 19.5' },
  arrow_down: { d: 'M9 12.5 L16 19.5 L23 12.5' },
  arrow_left: { d: 'M19.5 9 L12.5 16 L19.5 23' },
  arrow_right: { d: 'M12.5 9 L19.5 16 L12.5 23' },
  fullscreen: { d: 'M7 12 V7 H12 M20 7 H25 V12 M25 20 V25 H20 M12 25 H7 V20' },
};

/** P7-007: appends a touch icon's strokes to `parent` (an svg or g in a 32 unit box). */
export function drawTouchIcon(parent: SVGElement, icon: TouchIcon, color = CYAN, width = 2.4): void {
  const p = TOUCH_PATHS[icon];
  parent.append(node('path', { d: p.d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  for (const [cx, cy, r] of p.dots ?? []) parent.append(node('circle', { cx, cy, r, fill: color }));
}

/** P7-007: a bare touch icon as an inline svg `size` px square (the on screen buttons put it inside their own ring). */
export function touchIconSvg(icon: TouchIcon, size: number, color = BONE): SVGSVGElement {
  const svg = node('svg', { viewBox: '0 0 32 32', width: size, height: size, 'aria-hidden': 'true', focusable: 'false' });
  drawTouchIcon(svg, icon, color, 2.3);
  return svg;
}

function drawShape(svg: SVGSVGElement, s: GlyphShape): void {
  const add = (...c: SVGElement[]): void => void svg.append(...c);
  switch (s.kind) {
    case 'touch': {
      // A round glass button: the same ring and icon as the control on screen.
      add(node('circle', { cx: 16, cy: 16, r: 14.6, fill: INK, stroke: BONE, 'stroke-width': 1.4, 'stroke-opacity': 0.75 }));
      const g = node('g', { transform: 'translate(16 16) scale(0.72) translate(-16 -16)' });
      drawTouchIcon(g, s.icon, CYAN, 2.8);
      add(g);
      return;
    }
    case 'face': {
      add(node('circle', { cx: 16, cy: 16, r: 14.4, fill: INK, stroke: s.family === 'xbox' ? s.color : MUTED, 'stroke-width': s.family === 'xbox' ? 2.2 : 1.6 }));
      if (s.family === 'xbox') {
        add(label(16, 16.8, 19, s.color, s.text));
        return;
      }
      const st = { fill: 'none', stroke: s.color, 'stroke-width': 2.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      if (s.symbol === 'cross') add(node('path', { d: 'M10.5 10.5 L21.5 21.5 M21.5 10.5 L10.5 21.5', ...st }));
      else if (s.symbol === 'circle') add(node('circle', { cx: 16, cy: 16, r: 6.4, ...st }));
      else if (s.symbol === 'square') add(node('rect', { x: 10.2, y: 10.2, width: 11.6, height: 11.6, ...st }));
      else add(node('path', { d: 'M16 8.8 L23.2 21.4 L8.8 21.4 Z', ...st }));
      return;
    }
    case 'shoulder': {
      // A bumper: long, low, the outer top corner rounder than the inner one.
      const d = s.side === 'left' ? 'M2.5 27.5 V14 Q2.5 5 12.5 5 H38.5 Q41.5 5 41.5 8 V27.5 Z' : 'M41.5 27.5 V14 Q41.5 5 31.5 5 H5.5 Q2.5 5 2.5 8 V27.5 Z';
      add(node('path', { d, fill: INK, stroke: CYAN, 'stroke-width': 1.7, 'stroke-linejoin': 'round' }));
      add(label(22, 16.8, 16.5, BONE, s.text));
      return;
    }
    case 'trigger': {
      // A trigger: taller, rounded top, flat bottom.
      add(node('path', { d: 'M4.5 30 V12.5 Q4.5 2 15 2 H29 Q39.5 2 39.5 12.5 V30 Z', fill: INK, stroke: CYAN, 'stroke-width': 1.7, 'stroke-linejoin': 'round' }));
      add(node('path', { d: 'M9 7.5 Q11 4.6 15 4.6 H29 Q33 4.6 35 7.5', fill: 'none', stroke: MUTED, 'stroke-width': 1 }));
      add(label(22, 18.2, 16.5, BONE, s.text));
      return;
    }
    case 'stick': {
      add(node('circle', { cx: 16, cy: 16, r: 14.4, fill: INK, stroke: CYAN, 'stroke-width': 1.6 }));
      add(node('circle', { cx: 16, cy: 16, r: s.press ? 12 : 10.6, fill: s.press ? '#252c38' : '#1a202b', stroke: BONE, 'stroke-width': 1.2 }));
      if (!s.press) {
        // Four small ticks: this stick is pushed, not pressed.
        for (const [x, y, r] of [[16, 3.6, 0], [28.4, 16, 90], [16, 28.4, 180], [3.6, 16, 270]] as const) {
          add(node('path', { d: 'M-2.2 1.3 L0 -1.2 L2.2 1.3', transform: `translate(${x} ${y}) rotate(${r})`, fill: 'none', stroke: CYAN, 'stroke-width': 1.3, 'stroke-linecap': 'round' }));
        }
      }
      // P7-013: the label was 13 units (8 px at a 20 px glyph); 16 reads at small sizes and fills the cap.
      add(label(16, 16.7, s.text.length > 1 ? 16 : 17, BONE, s.text));
      return;
    }
    case 'dpad': {
      const arm = (dir: 'up' | 'down' | 'left' | 'right'): SVGPathElement => {
        const on = s.dir === dir || s.dir === 'all';
        const d = { up: 'M11.6 2.5 H20.4 V11 L16 15.4 L11.6 11 Z', down: 'M11.6 29.5 H20.4 V21 L16 16.6 L11.6 21 Z', left: 'M2.5 11.6 V20.4 H11 L15.4 16 L11 11.6 Z', right: 'M29.5 11.6 V20.4 H21 L16.6 16 L21 11.6 Z' }[dir];
        return node('path', { d, fill: on ? CYAN : '#252c38', stroke: on ? CYAN : MUTED, 'stroke-width': 1.2, 'stroke-linejoin': 'round' });
      };
      add(node('circle', { cx: 16, cy: 16, r: 15.2, fill: INK, opacity: 0.9 }), arm('up'), arm('down'), arm('left'), arm('right'));
      return;
    }
    case 'mouse': {
      const x0 = s.button === 'move' ? 7 : 0;
      const g = node('g', { transform: `translate(${x0} 0)` });
      g.append(node('rect', { x: 3, y: 2, width: 18, height: 28, rx: 9, fill: INK, stroke: BONE, 'stroke-width': 1.5 }));
      if (s.button === 'left') g.append(node('path', { d: 'M12 2.8 V13 H3.8 V11 Q3.8 2.8 12 2.8 Z', fill: CYAN }));
      if (s.button === 'right') g.append(node('path', { d: 'M12 2.8 V13 H20.2 V11 Q20.2 2.8 12 2.8 Z', fill: CYAN }));
      g.append(node('path', { d: 'M12 2.5 V13 M3.5 13 H20.5', stroke: BONE, 'stroke-width': 1.2, fill: 'none' }));
      g.append(node('rect', { x: 10.6, y: 5.5, width: 2.8, height: 5, rx: 1.4, fill: s.button === 'middle' ? CYAN : MUTED }));
      // P3-013: a side button (Mouse 4, 5) lights a thumb bar on the left flank.
      if (s.button === 'other') g.append(node('rect', { x: 1.2, y: 15, width: 3.2, height: 8, rx: 1.4, fill: CYAN }));
      svg.append(g);
      if (s.button === 'move') {
        const st = { fill: 'none', stroke: CYAN, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
        add(node('path', { d: 'M5.5 12 L1.8 16 L5.5 20', ...st }), node('path', { d: 'M32.5 12 L36.2 16 L32.5 20', ...st }));
      }
      return;
    }
    case 'system': {
      add(node('rect', { x: 2, y: 5, width: 36, height: 22, rx: 11, fill: INK, stroke: CYAN, 'stroke-width': 1.5 }));
      const st = { fill: 'none', stroke: BONE, 'stroke-width': 1.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
      if (s.icon === 'view') add(node('rect', { x: 14, y: 11, width: 8, height: 7, rx: 1, ...st }), node('rect', { x: 18, y: 14, width: 8, height: 7, rx: 1, fill: INK, stroke: BONE, 'stroke-width': 1.5 }));
      else if (s.icon === 'menu') add(node('path', { d: 'M14 12 H26 M14 16 H26 M14 20 H26', ...st }));
      else if (s.icon === 'share') add(node('path', { d: 'M20 21 V11 M16.5 14.5 L20 11 L23.5 14.5', ...st }));
      else if (s.icon === 'touchpad') add(node('rect', { x: 11, y: 11, width: 18, height: 10, rx: 2, ...st }));
      else add(node('circle', { cx: 20, cy: 16, r: 5, ...st }));
      return;
    }
    case 'numbered': {
      add(node('circle', { cx: 16, cy: 16, r: 14.4, fill: INK, stroke: CYAN, 'stroke-width': 1.6 }));
      add(label(16, 16.8, s.text.length > 1 ? 14 : 17, BONE, s.text));
      return;
    }
    case 'key':
    case 'keys4':
      return;
  }
}

/**
 * One glyph as an element of the given height in CSS px. Keys are a `.keycap` (the text decides the width), the four
 * movement keys a small cluster; everything else is an inline SVG `size` px tall.
 */
export function glyphEl(g: Glyph, size = 28): HTMLElement {
  const s = g.shape;
  const wrap = el('span', `glyph glyph-${s.kind}`);
  wrap.dataset['glyph'] = g.label;
  wrap.dataset['device'] = g.device;
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', g.label);
  wrap.style.setProperty('--glyph-size', `${size}px`);
  if (s.kind === 'key') {
    const cap = el('span', 'keycap', s.text);
    if (s.text.length > 3) cap.classList.add('wide');
    wrap.append(cap);
    return wrap;
  }
  if (s.kind === 'keys4') {
    for (const [cls, t] of [['k-up', s.up], ['k-left', s.left], ['k-down', s.down], ['k-right', s.right]] as const) wrap.append(el('span', `keycap mini ${cls}`, t));
    return wrap;
  }
  const w = viewWidth(s);
  const svg = node('svg', { viewBox: `0 0 ${w} 32`, width: Math.round((size * w) / 32), height: size, 'aria-hidden': 'true', focusable: 'false' });
  drawShape(svg, s);
  wrap.append(svg);
  return wrap;
}

/** The glyph of an action on a device, drawn. */
export function actionGlyphEl(bindings: BindingMap, action: ActionId, device: PromptDevice, padFamily: PadFamily, size = 28): HTMLElement {
  return glyphEl(actionGlyph(bindings, action, device, padFamily), size);
}

/**
 * Fills `parent` with prompt text whose `{action}` tokens are glyphs ("Hold [C] to sneak"). Returns the glyphs drawn,
 * for the debug state.
 */
export function renderPromptText(parent: HTMLElement, text: string, bindings: BindingMap, device: PromptDevice, padFamily: PadFamily, size = 24): Glyph[] {
  const drawn: Glyph[] = [];
  parent.replaceChildren();
  // P7-207: a key cap never starts or ends a wrapped line alone ("...press" / "[X] just before it lands"): the word
  // before it and the word after it stay on its line in one no-wrap run.
  const parts = parsePromptText(promptTextFor(text, device));
  let keep: HTMLElement | null = null;
  let lead = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if ('text' in part) {
      let t = part.text;
      if (keep) {
        const m = /^\s?\S*/.exec(t);
        const head = m ? m[0] : '';
        keep.append(document.createTextNode(head));
        t = t.slice(head.length);
        keep = null;
      }
      const next = parts[i + 1];
      if (next && !('text' in next)) {
        const m = /(\S+\s?)$/.exec(t);
        lead = m && m[1] ? m[1] : '';
        t = t.slice(0, t.length - lead.length);
      }
      if (t) parent.append(document.createTextNode(t));
      continue;
    }
    const g = actionGlyph(bindings, part.action, device, padFamily);
    drawn.push(g);
    if (!keep) {
      keep = document.createElement('span');
      keep.className = 'prompt-keep';
      keep.style.whiteSpace = 'nowrap';
      if (lead) keep.append(document.createTextNode(lead));
      lead = '';
      parent.append(keep);
    }
    keep.append(glyphEl(g, size));
  }
  return drawn;
}
