import type { InputManager } from '../../core/input';
import { el } from '../menu/dom';
import { actionGlyph } from '../glyphs/spec';
import { glyphEl } from '../glyphs/draw';
import { inkBackdrop } from '../loading/inkScreen';

/**
 * The DOM half of a cutscene (P2-032): letterbox bars, a painted still (key art with a slow pan driven by the sequencer),
 * a black fade, and the "Hold to skip" prompt with a ring that fills while confirm is held. Lives in `#ui-root` under
 * the subtitle box (z 17 against 20), so subtitles show over the bars; menus and the chapter card stay above it.
 */
export interface CutsceneView {
  show(letterbox: boolean): void;
  hide(): void;
  /** 0 bars off, 1 bars fully in. */
  setBars(k: number): void;
  /** Black over the picture, 0..1. */
  setFade(a: number): void;
  /** A painted still by image id (url null: the painted placeholder) with a CSS transform, or null for the 3D view. */
  setStill(still: { id: string; url: string | null; transform: string } | null): void;
  /** The skip prompt: hold progress 0..1. */
  setSkip(progress: number): void;
  tick(): void;
  readonly visible: boolean;
  describe(): Record<string, unknown>;
}

export const LETTERBOX = 0.1; // each bar, fraction of the view height

export function createCutsceneView(parent: HTMLElement, deps: { input: InputManager }): CutsceneView {
  const root = el('div', 'cutscene');
  root.hidden = true;
  root.setAttribute('aria-hidden', 'true');
  const still = el('div', 'cut-still');
  still.hidden = true;
  const top = el('div', 'cut-bar top');
  const bottom = el('div', 'cut-bar bottom');
  const fade = el('div', 'cut-fade');
  const skip = el('div', 'cut-skip');
  const SVG = 'http://www.w3.org/2000/svg';
  const ring = document.createElementNS(SVG, 'svg');
  ring.setAttribute('class', 'cut-skip-ring');
  ring.setAttribute('viewBox', '0 0 36 36');
  const track = document.createElementNS(SVG, 'circle');
  const arc = document.createElementNS(SVG, 'circle');
  for (const c of [track, arc]) {
    c.setAttribute('cx', '18');
    c.setAttribute('cy', '18');
    c.setAttribute('r', '15');
  }
  track.setAttribute('class', 'track');
  arc.setAttribute('class', 'arc');
  arc.setAttribute('transform', 'rotate(-90 18 18)');
  ring.append(track, arc);
  const glyphSlot = el('span', 'cut-skip-glyph');
  const hold = el('span', 'cut-skip-text', 'Hold');
  const label = el('span', 'cut-skip-text', 'to skip');
  skip.append(ring, hold, glyphSlot, label);
  root.append(still, top, bottom, fade, skip);
  parent.append(root);

  let stillId: string | null = null;
  let stillImg: HTMLElement | null = null;
  let promptKey = '';
  let bars = 0;
  let fadeA = 0;
  let progress = 0;
  let letterbox = true;
  const CIRC = 2 * Math.PI * 15;

  const drawGlyph = (): void => {
    promptKey = deps.input.promptKey;
    const g = actionGlyph(deps.input.getBindings(), 'ui_confirm', deps.input.promptDevice, deps.input.padFamily);
    glyphSlot.replaceChildren(glyphEl(g, 22));
    skip.dataset['glyph'] = g.label;
  };

  return {
    get visible() {
      return !root.hidden;
    },
    show(lb) {
      letterbox = lb;
      root.hidden = false;
      root.classList.toggle('no-bars', !lb);
      drawGlyph();
      this.setBars(0);
      this.setFade(1);
      this.setSkip(0);
    },
    hide() {
      root.hidden = true;
      this.setStill(null);
    },
    setBars(k) {
      bars = letterbox ? Math.min(1, Math.max(0, k)) : 0;
      const h = `${(LETTERBOX * 100).toFixed(2)}vh`;
      top.style.height = h;
      bottom.style.height = h;
      top.style.transform = `translateY(${(-(1 - bars) * 100).toFixed(1)}%)`;
      bottom.style.transform = `translateY(${((1 - bars) * 100).toFixed(1)}%)`;
    },
    setFade(a) {
      fadeA = Math.min(1, Math.max(0, a));
      fade.style.opacity = fadeA.toFixed(3);
    },
    setStill(s) {
      if (!s) {
        still.hidden = true;
        still.replaceChildren();
        stillId = null;
        stillImg = null;
        return;
      }
      if (s.id !== stillId) {
        stillId = s.id;
        still.replaceChildren();
        if (s.url) {
          const img = el('img', 'cut-still-img');
          (img as HTMLImageElement).src = s.url;
          (img as HTMLImageElement).alt = '';
          (img as HTMLImageElement).draggable = false;
          (img as HTMLImageElement).decoding = 'async';
          still.append(img);
          stillImg = img;
        } else {
          stillImg = inkBackdrop(null, s.id, 'cut-still-img');
          still.append(stillImg);
        }
      }
      still.hidden = false;
      if (stillImg) stillImg.style.transform = s.transform;
    },
    setSkip(p) {
      progress = Math.min(1, Math.max(0, p));
      arc.setAttribute('stroke-dasharray', `${(CIRC * progress).toFixed(2)} ${(CIRC * (1 - progress) + 0.01).toFixed(2)}`);
      skip.classList.toggle('holding', progress > 0);
    },
    tick() {
      if (!root.hidden && deps.input.promptKey !== promptKey) drawGlyph();
    },
    describe() {
      const r = (e: HTMLElement): number[] | null => {
        if (e.hidden || root.hidden) return null;
        const b = e.getBoundingClientRect();
        return [b.left, b.top, b.right, b.bottom].map((v) => Math.round(v));
      };
      return {
        visible: !root.hidden,
        letterbox,
        bars: Number(bars.toFixed(3)),
        barRects: { top: r(top), bottom: r(bottom) },
        fade: Number(fadeA.toFixed(3)),
        still: still.hidden ? null : { id: stillId, art: stillImg?.classList.contains('ink-placeholder') ? 'placeholder' : 'image', transform: stillImg?.style.transform ?? null },
        skip: { progress: Number(progress.toFixed(3)), text: `${hold.textContent} ${skip.dataset['glyph'] ?? ''} ${label.textContent}`, glyph: skip.dataset['glyph'] ?? null, rect: r(skip) },
      };
    },
  };
}
