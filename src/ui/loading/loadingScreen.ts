import type { Chapter } from '../../data/chapters';
import { el } from '../menu/dom';
import type { GlyphSource } from '../glyphs/context';
import { renderPromptText } from '../glyphs/draw';
import { promptTextLabel } from '../glyphs/promptText';
import { inkBackdrop } from './inkScreen';
import { loadingCoversPlay, type LoadingPhase } from './policy';
import { createLogo } from '../logo/logo';
import type { Tip } from './tips';

/** What a loading screen shows (P2-112). */
export interface LoadingInfo {
  /** Mission title, or the region's name for a walk between regions. */
  title: string;
  chapter: Chapter | null;
  tip: Tip | null;
}

export interface LoadingView {
  readonly root: HTMLElement;
  readonly visible: boolean;
  /** P3-042: fading in or up (a load runs); false while hidden and during the fade out over the started game. */
  readonly covering: boolean;
  /** performance.now() when it last became visible (null while hidden). */
  readonly shownAt: number | null;
  /** Shows it: with a fade of `fadeMs` (0 is a cut). Resolves at once; the fade runs on the compositor. */
  show(info: LoadingInfo, fadeMs: number): void;
  progress(fraction: number, stage: string): void;
  /** Fades it out (0 is a cut) and drops the art; resolves when gone. */
  hide(fadeMs: number): Promise<void>;
  /** Redraws the tip glyphs when the device in use changes (call once per frame). */
  tick(): void;
  describe(): Record<string, unknown>;
}

/**
 * The loading screen (P2-112): a dark ink screen over the chapter's key art, the mission title with the chapter above it,
 * one tip with device glyphs for its `{action}` tokens, and a thin progress bar fed by the region loader. Styles in
 * styles.css (`.loading-screen`, shared `.ink-*` rules with the chapter card).
 */
export function createLoadingView(parent: HTMLElement, deps: { imageUrl: (id: string) => string | null; glyphs: GlyphSource }): LoadingView {
  const root = el('div', 'ink-screen loading-screen');
  root.id = 'loading-screen';
  root.hidden = true;
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  const artSlot = el('div', 'ink-art-slot');
  const caption = el('div', 'ink-caption loading-caption');
  const kicker = el('div', 'ink-kicker');
  const title = el('div', 'ink-title');
  const rule = el('div', 'ink-rule');
  const tipBox = el('div', 'loading-tip');
  const tipLabel = el('span', 'loading-tip-label', 'Tip');
  const tipText = el('p', 'loading-tip-text prompt-text');
  tipBox.append(tipLabel, tipText);
  caption.append(kicker, title, rule, tipBox);
  const prog = el('div', 'loading-progress');
  const progLabel = el('span', 'loading-progress-label', 'Loading');
  const bar = el('div', 'loading-bar');
  const fill = el('i', 'loading-bar-fill');
  bar.append(fill);
  prog.append(progLabel, bar);
  // P2-165: the game logo top left (keyline on, it sits on any painting).
  root.append(artSlot, createLogo({ className: 'ink-logo', keyline: true }), caption, prog);
  parent.appendChild(root);

  let info: LoadingInfo | null = null;
  let shownAt: number | null = null;
  let frac = 0;
  let stage = '';
  let promptKey = '';
  let glyphLabels: string[] = [];
  let image: string | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let phase: LoadingPhase = 'hidden';

  const drawTip = (): void => {
    promptKey = deps.glyphs.promptKey;
    const tip = info?.tip ?? null;
    tipBox.hidden = !tip;
    glyphLabels = [];
    if (!tip) return;
    glyphLabels = renderPromptText(tipText, tip.text, deps.glyphs.getBindings(), deps.glyphs.promptDevice, deps.glyphs.padFamily, 26).map((g) => g.label);
  };

  const view: LoadingView = {
    root,
    get visible() {
      return phase !== 'hidden';
    },
    get covering() {
      return loadingCoversPlay(phase);
    },
    get shownAt() {
      return shownAt;
    },
    show(next, fadeMs) {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      info = next;
      const ch = next.chapter;
      kicker.replaceChildren();
      if (ch) {
        kicker.append(el('span', 'ink-kicker-en', `Chapter ${ch.n}`));
        if (ch.ja) {
          const ja = el('span', 'ink-kicker-ja', ch.ja);
          ja.lang = 'ja';
          kicker.append(ja);
        }
      }
      kicker.hidden = !ch;
      title.textContent = next.title;
      drawTip();
      const artId = ch?.keyart ?? 'keyart_chapter1';
      if (artId !== image || !artSlot.firstChild) {
        image = artId;
        artSlot.replaceChildren(inkBackdrop(deps.imageUrl(artId), artId, 'loading-art'));
      }
      frac = 0;
      stage = 'start';
      fill.style.width = '0%';
      const wasHidden = phase === 'hidden' || phase === 'out';
      root.hidden = false;
      if (wasHidden) shownAt = performance.now();
      root.style.transition = 'none';
      if (fadeMs > 0 && wasHidden) {
        root.style.opacity = '0';
        void root.offsetWidth; // start the transition from 0
        root.style.transition = `opacity ${fadeMs}ms ease-out`;
      }
      root.style.opacity = '1';
      phase = fadeMs > 0 && wasHidden ? 'in' : 'up';
      if (phase === 'in') hideTimer = setTimeout(() => (phase = 'up'), fadeMs);
    },
    progress(f, s) {
      frac = Math.max(frac, Math.min(1, f));
      stage = s;
      fill.style.width = `${Math.round(frac * 100)}%`;
    },
    hide(fadeMs) {
      if (phase === 'hidden') return Promise.resolve();
      if (hideTimer) clearTimeout(hideTimer);
      phase = 'out';
      root.style.transition = fadeMs > 0 ? `opacity ${fadeMs}ms ease-in` : 'none';
      root.style.opacity = '0';
      return new Promise<void>((resolve) => {
        hideTimer = setTimeout(() => {
          hideTimer = null;
          phase = 'hidden';
          root.hidden = true;
          shownAt = null;
          // The decoded 2560 px painting is a lot of memory: drop it until the next load.
          artSlot.replaceChildren();
          image = null;
          resolve();
        }, fadeMs);
      });
    },
    tick() {
      if (phase !== 'hidden' && info?.tip && deps.glyphs.promptKey !== promptKey) drawTip();
    },
    describe() {
      const tip = info?.tip ?? null;
      return {
        visible: phase !== 'hidden',
        phase,
        title: info?.title ?? null,
        chapter: info?.chapter?.n ?? null,
        kicker: kicker.hidden ? null : kicker.textContent,
        tipId: tip?.id ?? null,
        tip: tip?.text ?? null,
        tipLabel: tip ? promptTextLabel(tip.text, deps.glyphs.getBindings(), deps.glyphs.promptDevice, deps.glyphs.padFamily) : null,
        glyphs: glyphLabels,
        progress: Math.round(frac * 100) / 100,
        stage,
        image,
        art: artSlot.querySelector('.ink-placeholder') ? 'placeholder' : artSlot.firstChild ? 'keyart' : null,
      };
    },
  };
  return view;
}
