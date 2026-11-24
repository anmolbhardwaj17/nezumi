import { el } from '../menu/dom';
import type { Rect } from './layout';

/**
 * P4-083 (Anmol 2026-10-28): the checkpoint save indicator. Big games show a save as a small quiet mark in a corner, never a
 * box over the play area: here a paper lantern that lights up, the word "Checkpoint" and "n of m" under it, bottom right on
 * the HUD margin. It fades in 0.2 s, holds 2 s and fades out 0.4 s (wall clock, like every HUD message). The fade is opacity
 * only; the lantern's sway and flicker stop under reduced motion (styles.css).
 */

/** Fade in, hold and fade out (wall ms). */
export const SAVE_FADE_IN_MS = 200;
export const SAVE_HOLD_MS = 2000;
export const SAVE_FADE_OUT_MS = 400;
export const SAVE_TOTAL_MS = SAVE_FADE_IN_MS + SAVE_HOLD_MS + SAVE_FADE_OUT_MS;
/** P4-082: a checkpoint's mark that waits for a dialogue's end (`CheckpointDef.markAfter`) shows after this long at the latest (wall ms). P4-090: 40 s (was 30): M17's lesson with the guard lines is about 26 s plus gaps. */
export const SAVE_WAIT_MS = 40000;

/**
 * P4-082: a checkpoint's save mark held back until a dialogue ends (`CheckpointDef.markAfter`: M17's fight checkpoint waits
 * for Ginko's lesson), or `SAVE_WAIT_MS` at the latest. Pure: the HUD feeds it the checkpoint, every dialogue end and the
 * wall clock, and shows what it hands back.
 */
export class SaveMarkQueue {
  private pending: { n: number | null; total: number | null; after: string; until: number } | null = null;

  /** A checkpoint reached: shown now (returned) unless it waits for `after`. */
  checkpoint(n: number | null, total: number | null, after: string | null | undefined, now: number): { n: number | null; total: number | null } | null {
    if (!after) return { n, total };
    this.pending = { n, total, after, until: now + SAVE_WAIT_MS };
    return null;
  }

  /** A dialogue ended: the held mark, when it waited for that one. */
  dialogueEnd(id: string): { n: number | null; total: number | null } | null {
    return this.pending && this.pending.after === id ? this.flush() : null;
  }

  /** Each frame: the held mark once its wait ran out. */
  tick(now: number): { n: number | null; total: number | null } | null {
    return this.pending && now >= this.pending.until ? this.flush() : null;
  }

  /** A fail, restart, start or complete: the held mark is old news. */
  drop(): void {
    this.pending = null;
  }

  /** The dialogue a held mark waits for, or null. */
  get waitingFor(): string | null {
    return this.pending?.after ?? null;
  }

  private flush(): { n: number | null; total: number | null } | null {
    const p = this.pending;
    this.pending = null;
    return p ? { n: p.n, total: p.total } : null;
  }
}
/** The HUD margin from the screen edge (the light gem's, bottom left). */
export const SAVE_MARGIN = 18;
/** Gap kept to anything the mark moves up out of the way of (px). */
export const SAVE_GAP = 10;

/** Opacity of the mark `ageMs` after it was shown: 0 before and after, linear in and out. */
export function saveFade(ageMs: number): number {
  if (!(ageMs >= 0) || ageMs >= SAVE_TOTAL_MS) return 0;
  if (ageMs < SAVE_FADE_IN_MS) return ageMs / SAVE_FADE_IN_MS;
  const outAt = SAVE_FADE_IN_MS + SAVE_HOLD_MS;
  if (ageMs <= outAt) return 1;
  return 1 - (ageMs - outAt) / SAVE_FADE_OUT_MS;
}

const hits = (a: Rect, b: Rect, gap: number): boolean => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

/**
 * Where the mark goes: the bottom right corner on the margin; when that box touches something it must keep clear of (the
 * subtitle box on a narrow screen, the fight strip, the interact prompt, the rat), it moves straight up above it, as often
 * as needed. Never above `minY` (the status chips' column ends there). Returns its top left corner.
 */
export function cornerSlot(size: { w: number; h: number }, view: { w: number; h: number }, avoid: readonly Rect[], o: { margin?: number; gap?: number; minY?: number } = {}): { x: number; y: number; lifted: boolean } {
  const margin = o.margin ?? SAVE_MARGIN;
  const gap = o.gap ?? SAVE_GAP;
  const x = view.w - margin - size.w;
  let y = view.h - margin - size.h;
  const minY = o.minY ?? margin;
  let lifted = false;
  for (let i = 0; i < 8; i++) {
    const box = { x0: x, y0: y, x1: x + size.w, y1: y + size.h };
    const under = avoid.filter((r) => r.x1 > r.x0 && r.y1 > r.y0 && hits(box, r, gap));
    if (under.length === 0) break;
    const top = Math.min(...under.map((r) => r.y0));
    y = top - gap - size.h;
    lifted = true;
    if (y <= minY) {
      y = minY;
      break;
    }
  }
  return { x, y, lifted };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** A small paper lantern (chochin) on its cord: caps, ribbed body with a warm glow inside, a tassel. Drawn in code. */
export function lanternSvg(): SVGSVGElement {
  const s = svg('svg', { viewBox: '0 0 24 30', class: 'hud-save-lantern', 'aria-hidden': 'true' });
  const swing = svg('g', { class: 'swing' });
  swing.append(
    svg('path', { class: 'cord', d: 'M12 0.5v3.2' }),
    svg('ellipse', { class: 'glow', cx: '12', cy: '15.5', rx: '9.5', ry: '9.5' }),
    svg('rect', { class: 'cap', x: '7.6', y: '3.6', width: '8.8', height: '2.6', rx: '0.8' }),
    svg('path', { class: 'body', d: 'M8.2 6.2C3.6 8.4 3.6 22.6 8.2 24.8H15.8C20.4 22.6 20.4 8.4 15.8 6.2Z' }),
    svg('ellipse', { class: 'core', cx: '12', cy: '15.5', rx: '3.4', ry: '6.4' }),
    svg('path', { class: 'rib', d: 'M6.2 10.4Q12 11.6 17.8 10.4M5.4 15.5Q12 16.7 18.6 15.5M6.2 20.6Q12 21.8 17.8 20.6' }),
    svg('rect', { class: 'cap', x: '8.4', y: '24.8', width: '7.2', height: '2.4', rx: '0.8' }),
    svg('path', { class: 'tassel', d: 'M12 27.2v2.3' }),
  );
  s.append(swing);
  return s;
}

export interface SaveMark {
  el: HTMLElement;
  /** Shows "Checkpoint" with "n of total" (wall clock from now). */
  show(n: number | null, total: number | null): void;
  /** Takes it off at once (a fail, a restart, a new mission: the save it told of is old news). */
  hide(): void;
  /** Per frame: the opacity on the wall clock, the place clear of `avoid`. `hold` keeps it at full (debug shots). */
  update(view: { w: number; h: number; k?: number }, avoid: readonly Rect[], hold: boolean): void;
  /** What it shows now, or null while hidden. */
  describe(): { text: string; sub: string | null; opacity: number; box: [number, number, number, number]; lifted: boolean } | null;
  /** Its box while drawn (for the HUD's overlap rule), or null. */
  rect(): Rect | null;
}

export function createSaveMark(): SaveMark {
  const root = el('div', 'hud-save');
  root.hidden = true;
  root.setAttribute('role', 'status');
  const icon = el('span', 'hud-save-icon');
  icon.append(lanternSvg());
  const body = el('span', 'hud-save-body');
  const text = el('span', 'hud-save-text', 'Checkpoint');
  const sub = el('span', 'hud-save-sub');
  body.append(text, sub);
  root.append(icon, body);
  let shownAt = -1e9;
  let subText: string | null = null;
  let opacity = 0;
  let lifted = false;
  let holding = false;
  return {
    el: root,
    show(n, total) {
      subText = n && total ? `${n} of ${total}` : null;
      sub.textContent = subText ?? '';
      sub.hidden = !subText;
      root.setAttribute('aria-label', subText ? `Checkpoint ${subText}` : 'Checkpoint');
      shownAt = performance.now();
      // Restart the lantern's light up for a new save.
      root.hidden = false;
      root.style.opacity = '0';
      root.classList.remove('lit');
      void root.offsetWidth;
      root.classList.add('lit');
    },
    hide() {
      shownAt = -1e9;
      opacity = 0;
      root.hidden = true;
    },
    update(view, avoid, hold) {
      let age = performance.now() - shownAt;
      // A hold freezes the mark at full once it is in (a shot never lands in the fade); off, the fade out runs from now.
      if (hold && age >= SAVE_FADE_IN_MS && age < SAVE_TOTAL_MS) {
        holding = true;
        shownAt = performance.now() - SAVE_FADE_IN_MS;
        age = SAVE_FADE_IN_MS;
      } else if (!hold && holding) holding = false;
      opacity = saveFade(age);
      if (opacity <= 0) {
        if (!root.hidden) root.hidden = true;
        return;
      }
      root.hidden = false;
      root.style.opacity = opacity >= 1 ? '' : opacity.toFixed(3);
      // P7-335: drawn at the HUD scale `k` about its top left corner (phones and tablets), so its box is the scaled size.
      const k = view.k ?? 1;
      // P7-196: the scale is set here (the text size grows the mark on any screen); 1 leaves the CSS alone.
      const ks = k === 1 ? '' : String(k);
      if (root.style.scale !== ks) root.style.scale = ks;
      const at = cornerSlot({ w: root.offsetWidth * k, h: root.offsetHeight * k }, view, avoid);
      lifted = at.lifted;
      root.style.left = `${Math.round(at.x)}px`;
      root.style.top = `${Math.round(at.y)}px`;
    },
    describe() {
      if (root.hidden) return null;
      const r = root.getBoundingClientRect();
      return { text: text.textContent ?? '', sub: subText, opacity: Number(opacity.toFixed(3)), box: [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v)) as [number, number, number, number], lifted };
    },
    rect() {
      if (root.hidden) return null;
      const r = root.getBoundingClientRect();
      return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    },
  };
}
