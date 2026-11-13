import type { ActionId, BindingMap, PadFamily, PromptDevice } from '../../core/input';
import { el } from '../menu/dom';
import { parsePromptText } from './promptText';
import { actionGlyph, type Glyph, type GlyphShape } from './spec';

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

function drawShape(svg: SVGSVGElement, s: GlyphShape): void {
  const add = (...c: SVGElement[]): void => void svg.append(...c);
  switch (s.kind) {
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
  for (const part of parsePromptText(text)) {
    if ('text' in part) {
      parent.append(document.createTextNode(part.text));
      continue;
    }
    const g = actionGlyph(bindings, part.action, device, padFamily);
    drawn.push(g);
    parent.append(glyphEl(g, size));
  }
  return drawn;
}
