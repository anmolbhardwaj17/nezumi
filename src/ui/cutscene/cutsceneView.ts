import type { InputManager } from '../../core/input';
import { el } from '../menu/dom';
import { actionGlyph } from '../glyphs/spec';
import { glyphEl } from '../glyphs/draw';
import { inkBackdrop } from '../loading/inkScreen';
import type { CaptionFrame, LensFx, StillFx } from '../../narrative/cutscene';
import { drawStillFx } from './stillFx';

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
  /**
   * A painted still by image id (url null: the painted placeholder) with a CSS transform, or null for the 3D view. P7-222:
   * `fx` its motion (rain, lens drops, neon light) drawn at `time` s with the pan's view `pan` for the parallax.
   */
  setStill(still: { id: string; url: string | null; transform: string; fx?: StillFx; time?: number; pan?: [number, number, number] } | null): void;
  /** P7-222: the captions on screen now (typed on by the sequencer's clock). */
  setCaptions(caps: CaptionFrame[]): void;
  /**
   * P7-305: lens effects over a 3D shot (rain in front of the lens, out of focus drops, a corner vignette) at `time` s of
   * the shot, or null for none.
   */
  setLens?(lens: { fx: LensFx; time: number } | null): void;
  /**
   * P7-305 attempt 3: the captions soon to show, laid out and drawn once at a near zero opacity (under the loading screen
   * that covers a cutscene's start), with their fonts loaded, then taken out: a caption's first frame shapes nothing new.
   */
  prepareCaptions?(caps: CaptionFrame[]): void;
  /**
   * P7-435: the inset card of a speaker not in the shot (a framed painted picture in a top corner of the picture, over the 3D
   * shot, under the bars), or null. It fades in once its image is decoded and out when cleared.
   */
  setInset?(inset: { id: string; url: string | null; side: 'left' | 'right' } | null): void;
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
  // P7-222: the still's motion layer and the caption stack (over the picture, under the bars and the fade).
  const fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'cut-still-fx';
  const caps = el('div', 'cut-caps');
  // P7-305: the lens layer over a 3D shot (inline styles, so the shared stylesheet is not touched).
  const lensCanvas = document.createElement('canvas');
  lensCanvas.className = 'cut-lens-fx';
  lensCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none;';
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
  // P7-435: the inset card (an off screen speaker's picture while her line is up).
  const inset = el('div', 'cut-inset');
  const insetImg = document.createElement('img');
  insetImg.className = 'cut-inset-img';
  insetImg.alt = '';
  insetImg.draggable = false;
  insetImg.decoding = 'async';
  inset.append(insetImg);
  root.append(still, lensCanvas, caps, inset, top, bottom, fade, skip);
  parent.append(root);

  let stillId: string | null = null;
  let stillImg: HTMLElement | null = null;
  let promptKey = '';
  let bars = 0;
  let fadeA = 0;
  let progress = 0;
  let letterbox = true;
  const CIRC = 2 * Math.PI * 15;
  let fxOn = false;
  let fxTime = 0;
  const capEls: HTMLElement[] = [];
  // P7-305 attempt 3: a caption's rect is read only when asked for (describe), never in the frame (a forced layout each frame).
  let capLog: Array<{ kind: string; text: string; ja: string; kicker: string; alpha: number; el: HTMLElement }> = [];
  let prep: HTMLElement | null = null;
  const dropPrep = (): void => {
    prep?.remove();
    prep = null;
  };
  const capEl = (): HTMLElement => {
    const c = el('div', 'cut-cap');
    c.append(el('div', 'cut-cap-kicker'), el('div', 'cut-cap-ja'), el('div', 'cut-cap-text'), el('div', 'cut-cap-sub'));
    return c;
  };
  const fillCap = (c: HTMLElement, f: CaptionFrame): void => {
    c.className = `cut-cap ${f.kind}${f.typing ? ' typing' : ''}`;
    const [k, ja, tx, sub] = Array.from(c.children) as HTMLElement[];
    if (k && k.textContent !== f.kicker) k.textContent = f.kicker;
    if (ja && ja.textContent !== f.ja) ja.textContent = f.ja;
    if (tx && tx.textContent !== f.text) tx.textContent = f.text;
    if (sub && sub.textContent !== f.sub) sub.textContent = f.sub;
    if (k) k.hidden = !f.kicker;
    if (ja) ja.hidden = !f.ja;
    if (sub) sub.hidden = !f.sub;
  };
  let insetId: string | null = null;
  let insetUrl: string | null = null;
  const setInset = (v: { id: string; url: string | null; side: 'left' | 'right' } | null): void => {
    if (!v || !v.url) {
      if (insetId !== null) {
        insetId = null;
        inset.classList.remove('on');
      }
      return;
    }
    if (v.url !== insetUrl) {
      insetUrl = v.url;
      insetImg.src = v.url;
    }
    insetId = v.id;
    inset.classList.toggle('right', v.side === 'right');
    // Shown only once the picture is decoded (an image still loading would draw an empty frame).
    inset.classList.toggle('on', insetImg.complete && insetImg.naturalWidth > 0);
  };
  let lensOn = false;
  let lensLog: { time: number; w: number; h: number } | null = null;
  const setLens = (lens: { fx: LensFx; time: number } | null): void => {
    if (!lens) {
      if (lensOn) {
        lensOn = false;
        lensLog = null;
        lensCanvas.style.display = 'none';
      }
      return;
    }
    const w = Math.max(1, Math.round(root.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(root.clientHeight || window.innerHeight));
    if (!lensOn) {
      lensOn = true;
      lensCanvas.style.display = '';
    }
    if (lensCanvas.width !== w || lensCanvas.height !== h) {
      lensCanvas.width = w;
      lensCanvas.height = h;
    }
    const ctx = lensCanvas.getContext('2d');
    if (ctx) drawStillFx(ctx, w, h, lens.fx, lens.time);
    lensLog = { time: Number(lens.time.toFixed(3)), w, h };
  };
  const drawFx = (fx: StillFx | undefined, time: number, pan: [number, number, number] | undefined): void => {
    if (!fx) {
      if (fxOn) {
        fxCanvas.remove();
        fxOn = false;
      }
      return;
    }
    if (!fxOn) {
      still.append(fxCanvas);
      fxOn = true;
    }
    const w = Math.max(1, Math.round(still.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(still.clientHeight || window.innerHeight));
    if (fxCanvas.width !== w || fxCanvas.height !== h) {
      fxCanvas.width = w;
      fxCanvas.height = h;
    }
    const ctx = fxCanvas.getContext('2d');
    if (ctx) drawStillFx(ctx, w, h, fx, time, pan);
    fxTime = time;
  };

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
      dropPrep();
      this.setStill(null);
      this.setCaptions([]);
      setLens(null);
      setInset(null);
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
        fxOn = false;
        return;
      }
      if (s.id !== stillId) {
        stillId = s.id;
        still.replaceChildren();
        fxOn = false;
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
      drawFx(s.fx, s.time ?? 0, s.pan);
    },
    setLens(lens) {
      setLens(lens);
    },
    setInset(v) {
      setInset(v);
    },
    setCaptions(list) {
      if (list.length > 0) dropPrep();
      while (capEls.length < list.length) {
        const c = capEl();
        caps.append(c);
        capEls.push(c);
      }
      capLog = [];
      capEls.forEach((c, i) => {
        const f = list[i];
        c.hidden = !f;
        if (!f) return;
        fillCap(c, f);
        c.style.opacity = f.alpha.toFixed(3);
        c.style.transform = `translateX(${((1 - f.alpha) * -14).toFixed(1)}px)`;
        capLog.push({ kind: f.kind, text: f.text, ja: f.ja, kicker: f.kicker, alpha: Number(f.alpha.toFixed(3)), el: c });
      });
    },
    prepareCaptions(list) {
      dropPrep();
      if (list.length === 0) return;
      const box = el('div', 'cut-caps');
      box.setAttribute('aria-hidden', 'true');
      box.style.opacity = '0.01';
      box.style.pointerEvents = 'none';
      for (const f of list) {
        const c = capEl();
        fillCap(c, f);
        box.append(c);
      }
      root.append(box);
      prep = box;
      // The layout now (the fonts the text needs start loading), then out once they are in and two frames were drawn.
      box.getBoundingClientRect();
      const fonts = typeof document !== 'undefined' && 'fonts' in document ? document.fonts : null;
      const loads: Array<Promise<unknown>> = [];
      if (fonts) {
        for (const f of list) {
          const ja = f.ja;
          if (ja) loads.push(fonts.load('700 108px "Noto Sans JP"', ja).catch(() => null));
          const latin = `${f.kicker} ${f.text} ${f.sub}`.trim();
          if (latin) {
            loads.push(fonts.load('700 42px "Rajdhani"', latin).catch(() => null));
            loads.push(fonts.load('600 18px "Rajdhani"', latin).catch(() => null));
          }
        }
      }
      const timeout = new Promise<void>((r) => setTimeout(r, 3000));
      void Promise.race([Promise.allSettled(loads), timeout]).then(() => {
        if (prep !== box) return;
        box.getBoundingClientRect();
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (prep === box) dropPrep();
        }));
      });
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
        still: still.hidden ? null : { id: stillId, art: stillImg?.classList.contains('ink-placeholder') ? 'placeholder' : 'image', transform: stillImg?.style.transform ?? null, fx: fxOn ? { time: Number(fxTime.toFixed(3)), w: fxCanvas.width, h: fxCanvas.height } : null },
        captions: capLog.map(({ el: e, ...c }) => {
          const b = e.getBoundingClientRect();
          return { ...c, rect: [b.left, b.top, b.right, b.bottom].map((v) => Math.round(v)) };
        }),
        lens: lensOn && lensLog ? { ...lensLog } : null,
        inset: insetId !== null ? { line: insetId, shown: inset.classList.contains('on'), side: inset.classList.contains('right') ? 'right' : 'left', url: insetUrl, rect: r(inset) } : null,
        skip: { progress: Number(progress.toFixed(3)), text: `${hold.textContent} ${skip.dataset['glyph'] ?? ''} ${label.textContent}`, glyph: skip.dataset['glyph'] ?? null, rect: r(skip) },
      };
    },
  };
}
