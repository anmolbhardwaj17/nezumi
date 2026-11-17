import type * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { el } from '../menu/dom';
import { glyphEl } from '../glyphs/draw';
import { actionGlyph, type Glyph } from '../glyphs/spec';
import type { GlyphSource } from '../glyphs/context';
import type { TailHoldHud } from '../../actors/boss/tailHoldRun';
import { projectToScreen, rectsOverlap, type HudItemRect, type Rect } from './layout';

/** Panel size, the room at the screen's edge and the gap kept round what it must not cover (CSS px). */
export const TAIL_HOLD_HUD = { maxW: 440, shortW: 320, shortH: 480, margin: 16, gap: 8 } as const;

/** Round the bones of a body, what its fur takes up on screen at the hold's camera (CSS px). */
export const TAIL_KEEP_PAD = 34;

/** The screen box of world points, padded; null with none in front of the camera. */
export function pointsRect(camera: THREE.Camera, pts: readonly Vec3Tuple[], w: number, h: number, pad: number): Rect | null {
  let r: Rect | null = null;
  for (const p of pts) {
    const q = projectToScreen(camera, p, w, h);
    if (q.behind) continue;
    r = r ? { x0: Math.min(r.x0, q.x - pad), y0: Math.min(r.y0, q.y - pad), x1: Math.max(r.x1, q.x + pad), y1: Math.max(r.y1, q.y + pad) } : { x0: q.x - pad, y0: q.y - pad, x1: q.x + pad, y1: q.y + pad };
  }
  return r;
}

export interface TailHoldFrame {
  w: number;
  h: number;
  /** What the card keeps off, this frame: the rat and Shiro's body. */
  keepOff: readonly Rect[];
  /** Another panel across the bottom (the subtitles), or null. */
  bottom: Rect | null;
  /** P7-338: the HUD scale (`--hud-k`, `hudScaleFor`): the card is drawn at this scale about its top left corner. */
  k?: number;
}

export interface TailHoldHudView {
  readonly root: HTMLElement;
  update(h: TailHoldHud | null, f: TailHoldFrame): void;
  rects(): HudItemRect[];
  describe(): Record<string, unknown> | null;
  destroy(): void;
}

/**
 * Where the card goes: bottom middle, over the subtitles when they show. If that covers the rat or Shiro: the bottom's right corner, then its left, then up the screen's bottom half,
 * then the first of those again however it lies. Pure.
 */
export function tailHoldBox(w: number, h: number, cssHeight: number, keepOff: readonly Rect[], bottom: Rect | null, k = 1): { x: number; y: number; w: number } {
  const T = TAIL_HOLD_HUD;
  // P7-338: `w` is the card's CSS width and `cssHeight` its own height; on the screen it is k times each (CSS `scale`, origin top left),
  // so every position below works on the drawn size.
  const cssWidth = Math.min(h < T.shortH ? T.shortW : T.maxW, (w - T.margin * 2) / k);
  const width = cssWidth * k;
  const height = cssHeight * k;
  const mid = Math.round((w - width) / 2);
  const right = Math.round(w - width - T.margin);
  const left = T.margin;
  const low = Math.round((bottom ? bottom.y0 - T.gap : h - T.margin) - height);
  const clear = (x: number, y: number): boolean => !keepOff.some((r) => rectsOverlap({ x0: x, y0: y, x1: x + width, y1: y + height }, r, T.gap));
  for (let y = low; y >= h * 0.5 - height; y -= 8) for (const x of [mid, right, left]) if (clear(x, y)) return { x, y, w: cssWidth };
  return { x: mid, y: low, w: cssWidth };
}

/**
 * P6-030 the tail hold's card (GAME.md "Chapter 5 systems", Boss: Shiro, phase 3). In the window: the Thread-Line's icon, the press in the player's own glyph and a draining
 * bar. In the hold: the stamina (`icon_tail_hold_stamina`), the track with the needle and its band (the stir step's control), the 12 s bar with Tetsu's 8 s marked, and the
 * controls in the bindings' own glyphs for the device in use. Every glyph is read from the bindings each frame the prompt key moves, so a rebind shows at once.
 */
export function createTailHoldHud(parent: HTMLElement, glyphs: GlyphSource, iconUrl: (id: 'icon_tail_hold_stamina') => string | null): TailHoldHudView {
  const root = el('div', 'hud-tailhold');
  root.hidden = true;
  root.setAttribute('role', 'status');
  const head = el('div', 'hud-tailhold-head');
  const url = iconUrl('icon_tail_hold_stamina');
  const icon = el('span', 'hud-tailhold-icon');
  if (url) {
    const i = document.createElement('img');
    i.src = url;
    i.alt = '';
    icon.append(i);
  }
  const title = el('span', 'hud-tailhold-title', 'Thread-Line');
  const stamina = el('div', 'hud-tailhold-stamina');
  const staminaFill = el('div', 'hud-tailhold-stamina-fill');
  stamina.append(staminaFill);
  head.append(icon, title, stamina);
  const track = el('div', 'hud-tailhold-track');
  const band = el('div', 'hud-tailhold-band');
  const needle = el('div', 'hud-tailhold-needle');
  const gustMark = el('div', 'hud-tailhold-gust');
  track.append(band, needle, gustMark);
  const time = el('div', 'hud-tailhold-time');
  const timeFill = el('div', 'hud-tailhold-time-fill');
  const tetsuMark = el('div', 'hud-tailhold-tetsu');
  time.append(timeFill, tetsuMark);
  const keys = el('div', 'hud-tailhold-keys');
  root.append(head, track, time, keys);
  parent.append(root);

  let shown: Record<string, unknown> | null = null;
  let drawnKey = '';
  let lastPhase = '';
  const glyphOf = (a: 'gadget' | 'move' | 'look'): Glyph => actionGlyph(glyphs.getBindings(), a, glyphs.promptDevice, glyphs.padFamily);
  const row = (g: Glyph, word: string): HTMLElement => {
    const r = el('span', 'hud-tailhold-key');
    r.append(glyphEl(g, 26), el('span', 'hud-tailhold-word', word));
    return r;
  };

  /** The controls' row, only drawn again when something in it changed. */
  function drawKeys(h: TailHoldHud): { gadget: string; steer: string[] } {
    const gadget = glyphOf('gadget');
    // Either stick on a pad (D-pad right, gadget's default, is the left thumb's); keys or the mouse otherwise.
    const steer = [glyphOf('move'), glyphOf('look')];
    const grip = h.phase === 'window' ? 'Press: catch his tail' : h.toggle ? (h.gripped ? 'Press: ease off' : 'Press: grip') : h.gripped ? 'Hold' : 'Hold it!';
    const key = `${grip}|${gadget.device}|${gadget.label}|${steer.map((s) => `${s.device}:${s.label}`).join(',')}|${JSON.stringify(gadget.shape)}|${h.phase}`;
    if (key !== drawnKey) {
      drawnKey = key;
      keys.replaceChildren(row(gadget, grip));
      if (h.phase === 'hold') {
        const r = el('span', 'hud-tailhold-key');
        steer.forEach((s) => r.append(glyphEl(s, 26)));
        r.append(el('span', 'hud-tailhold-word', 'Steer'));
        keys.append(r);
      }
    }
    return { gadget: gadget.label, steer: steer.map((s) => s.label) };
  }

  function update(h: TailHoldHud | null, f: TailHoldFrame): void {
    if (!h) {
      root.hidden = true;
      shown = null;
      lastPhase = '';
      return;
    }
    root.hidden = false;
    if (h.phase !== lastPhase) {
      lastPhase = h.phase;
      root.dataset['phase'] = h.phase;
      track.hidden = h.phase === 'window';
      stamina.hidden = h.phase === 'window';
      tetsuMark.hidden = h.phase === 'window';
      title.hidden = h.phase === 'hold';
    }
    const g = drawKeys(h);
    if (h.phase === 'window') {
      timeFill.style.transform = `scaleX(${h.windowK.toFixed(4)})`;
    } else {
      band.style.left = `${(h.band[0] * 100).toFixed(2)}%`;
      band.style.width = `${((h.band[1] - h.band[0]) * 100).toFixed(2)}%`;
      band.classList.toggle('is-in', h.inside && h.gripped);
      needle.style.left = `${(h.needle * 100).toFixed(2)}%`;
      needle.classList.toggle('is-out', !h.inside);
      staminaFill.style.transform = `scaleX(${h.stamina.toFixed(4)})`;
      stamina.classList.toggle('low', h.low);
      timeFill.style.transform = `scaleX(${h.progress.toFixed(4)})`;
      tetsuMark.style.left = `${(h.tetsuK * 100).toFixed(2)}%`;
      tetsuMark.classList.toggle('on', h.tetsu);
      gustMark.style.opacity = h.gust.toFixed(2);
    }
    const height = root.offsetHeight;
    const k = f.k ?? 1;
    const box = tailHoldBox(f.w, f.h, height, f.keepOff, f.bottom, k);
    root.style.left = `${box.x}px`;
    root.style.top = `${box.y}px`;
    root.style.width = `${box.w}px`;
    shown = {
      phase: h.phase,
      needle: Number(h.needle.toFixed(3)),
      band: [Number(h.band[0].toFixed(3)), Number(h.band[1].toFixed(3))],
      keepOff: f.keepOff.map((r) => [Math.round(r.x0), Math.round(r.y0), Math.round(r.x1), Math.round(r.y1)]),
      stamina: Number(h.stamina.toFixed(3)),
      inside: h.inside,
      gripped: h.gripped,
      glyphs: g,
      device: glyphs.promptDevice,
      keys: keys.textContent,
      box: [box.x, box.y, Math.round(box.x + box.w * k), Math.round(box.y + height * k)],
      k,
    };
  }

  return {
    root,
    update,
    rects() {
      if (root.hidden) return [];
      const r = root.getBoundingClientRect();
      return [{ name: 'tailHold', rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } }];
    },
    describe: () => shown,
    destroy() {
      root.remove();
    },
  };
}
