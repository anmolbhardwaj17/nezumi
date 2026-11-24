import type { Chapter } from '../../data/chapters';
import { el } from '../menu/dom';
import type { GlyphSource } from '../glyphs/context';
import { renderPromptText } from '../glyphs/draw';
import { promptTextLabel } from '../glyphs/promptText';
import { inkBackdrop } from './inkScreen';
import { barStep, barTraceNote, barTraceStart, loadingCoversPlay, type BarTrace, type LoadingPhase } from './policy';
import { createLogo } from '../logo/logo';
import type { Tip } from './tips';

/** What a loading screen shows (P2-112). */
export interface LoadingInfo {
  /** Mission title, or the region's name for a walk between regions. */
  title: string;
  chapter: Chapter | null;
  tip: Tip | null;
}

/** P4-070: what the stuck panel says. */
export interface TroubleInfo {
  /** `stall`: a stage ran over 20 s; `error`: the load failed. */
  kind: 'stall' | 'error';
  title: string;
  /** Plain words for the stage (`stageLabel`). */
  stage: string;
  seconds: number;
}

export interface LoadingView {
  readonly root: HTMLElement;
  readonly visible: boolean;
  /** P3-042: fading in or up (a load runs); false while hidden and during the fade out over the started game. */
  readonly covering: boolean;
  /** performance.now() when it last became visible (null while hidden). */
  readonly shownAt: number | null;
  /**
   * Shows it: with a fade of `fadeMs` (0 is a cut). Resolves at once; the fade runs on the compositor. P4-071: `delayMs`
   * starts the fade that much later on the compositor (a quick walk's held frame: the screen still comes in while a load
   * that ran long blocks the main thread); until then it counts as hidden.
   */
  show(info: LoadingInfo, fadeMs: number, delayMs?: number): void;
  progress(fraction: number, stage: string): void;
  /** Fades it out (0 is a cut) and drops the art; resolves when gone. */
  hide(fadeMs: number): Promise<void>;
  /** Redraws the tip glyphs when the device in use changes (call once per frame). */
  tick(): void;
  /**
   * P4-070: the stuck panel over the screen: what is loading and where it stopped, and a Retry button (focused) that
   * calls `onRetry`. Shown until `clearTrouble` or the screen hides.
   */
  showTrouble(t: TroubleInfo, onRetry: () => void): void;
  clearTrouble(): void;
  /** P4-070: presses Retry when the stuck panel is up (the confirm button of any device); true when it did. */
  confirmTrouble(): boolean;
  describe(): Record<string, unknown>;
}

/**
 * The loading screen (P2-112): a dark ink screen over the chapter's key art, the mission title with the chapter's number and
 * name above it (P7-175: this is also the chapter's start, there is no separate start card),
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
  // P4-070: the stuck panel (hidden until a stage stalls or a load fails).
  const trouble = el('div', 'loading-trouble');
  trouble.hidden = true;
  trouble.setAttribute('role', 'alert');
  const troubleHead = el('p', 'loading-trouble-head');
  const troubleWhat = el('p', 'loading-trouble-what');
  const retry = el('button', 'loading-trouble-retry', 'Retry') as HTMLButtonElement;
  retry.type = 'button';
  const troubleNote = el('p', 'loading-trouble-note', 'Retry reloads the game and picks up from your save. Nothing you finished is lost.');
  trouble.append(troubleHead, troubleWhat, retry, troubleNote);
  let troubleInfo: TroubleInfo | null = null;
  let onRetry: (() => void) | null = null;
  const pressRetry = (): void => {
    const fn = onRetry;
    onRetry = null;
    retry.disabled = true;
    fn?.();
  };
  retry.addEventListener('click', pressRetry);
  // P2-165: the game logo top left (keyline on, it sits on any painting).
  root.append(artSlot, createLogo({ className: 'ink-logo', keyline: true }), caption, prog, trouble);
  parent.appendChild(root);

  let info: LoadingInfo | null = null;
  let shownAt: number | null = null;
  let frac = 0;
  /** P7-194: the drawn bar (it eases to `frac` and creeps on between reports, `barStep`), its frame loop and record. */
  let drawn = 0;
  let barRaf = 0;
  let barLast = 0;
  let trace: BarTrace | null = null;
  const drawBar = (): void => {
    fill.style.width = `${(drawn * 100).toFixed(2)}%`;
  };
  const barFrame = (now: number): void => {
    barRaf = 0;
    if (phase === 'hidden') return;
    const next = barStep(drawn, frac, now - barLast);
    barLast = now;
    if (next !== drawn) {
      drawn = next;
      drawBar();
      if (trace) barTraceNote(trace, now, drawn >= 1);
    }
    barRaf = requestAnimationFrame(barFrame);
  };
  const startBar = (): void => {
    barLast = performance.now();
    if (!barRaf && typeof requestAnimationFrame === 'function') barRaf = requestAnimationFrame(barFrame);
  };
  let stage = '';
  let promptKey = '';
  let glyphLabels: string[] = [];
  let image: string | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let phase: LoadingPhase = 'hidden';
  /** P4-071: performance.now() at which a delayed show starts to fade in (null: none pending). */
  let pendingUntil: number | null = null;
  const pending = (): boolean => pendingUntil !== null && performance.now() < pendingUntil;
  /** The phase as the game sees it: a show still waiting for its delay is hidden. */
  const seen = (): LoadingPhase => (pending() ? 'hidden' : phase);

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
      return seen() !== 'hidden';
    },
    get covering() {
      return loadingCoversPlay(seen());
    },
    get shownAt() {
      return shownAt;
    },
    show(next, fadeMs, delayMs) {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = null;
      info = next;
      const ch = next.chapter;
      kicker.replaceChildren();
      if (ch) {
        // P7-175: the chapter's number and name over the mission title (the chapter start card is merged into this screen).
        kicker.append(el('span', 'ink-kicker-en', `Chapter ${ch.n}`), el('span', 'ink-kicker-name', ch.en));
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
      drawn = 0;
      stage = 'start';
      drawBar();
      trace = barTraceStart(performance.now());
      startBar();
      const wasHidden = phase === 'hidden' || phase === 'out' || pending();
      const delay = wasHidden && fadeMs > 0 ? Math.max(0, delayMs ?? 0) : 0;
      root.hidden = false;
      if (wasHidden) shownAt = performance.now() + delay;
      pendingUntil = delay > 0 ? performance.now() + delay : null;
      root.style.transition = 'none';
      if (fadeMs > 0 && wasHidden) {
        root.style.opacity = '0';
        void root.offsetWidth; // start the transition from 0
        root.style.transition = `opacity ${fadeMs}ms ease-out${delay > 0 ? ` ${delay}ms` : ''}`;
      }
      root.style.opacity = '1';
      phase = fadeMs > 0 && wasHidden ? 'in' : 'up';
      if (phase === 'in') hideTimer = setTimeout(() => (phase = 'up'), fadeMs + delay);
    },
    progress(f, s) {
      frac = Math.max(frac, Math.min(1, f));
      stage = s;
    },
    hide(fadeMs) {
      if (phase === 'hidden') return Promise.resolve();
      if (hideTimer) clearTimeout(hideTimer);
      // P4-071: a delayed show that never came in goes at once (it was never on screen, never counts as visible).
      const never = pending();
      pendingUntil = null;
      if (never) {
        hideTimer = null;
        phase = 'hidden';
        root.style.transition = 'none';
        root.style.opacity = '0';
        root.hidden = true;
        shownAt = null;
        artSlot.replaceChildren();
        image = null;
        return Promise.resolve();
      }
      phase = 'out';
      root.style.transition = fadeMs > 0 ? `opacity ${fadeMs}ms ease-in` : 'none';
      root.style.opacity = '0';
      return new Promise<void>((resolve) => {
        hideTimer = setTimeout(() => {
          hideTimer = null;
          phase = 'hidden';
          view.clearTrouble();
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
    showTrouble(t, fn) {
      troubleInfo = t;
      onRetry = fn;
      troubleHead.textContent = t.kind === 'error' ? 'Something went wrong while loading.' : 'This is taking too long.';
      troubleWhat.textContent = `${t.title}: stuck ${t.stage}${t.kind === 'stall' ? ` for ${t.seconds} s` : ''}.`;
      retry.disabled = false;
      trouble.hidden = false;
      progLabel.textContent = 'Stuck';
      retry.focus({ preventScroll: true });
    },
    confirmTrouble() {
      if (trouble.hidden || !onRetry) return false;
      pressRetry();
      return true;
    },
    clearTrouble() {
      troubleInfo = null;
      onRetry = null;
      trouble.hidden = true;
      progLabel.textContent = 'Loading';
    },
    describe() {
      const tip = info?.tip ?? null;
      return {
        visible: seen() !== 'hidden',
        phase: seen(),
        title: info?.title ?? null,
        chapter: info?.chapter?.n ?? null,
        kicker: kicker.hidden ? null : kicker.textContent,
        chapterName: kicker.hidden ? null : (kicker.querySelector('.ink-kicker-name')?.textContent ?? null),
        tipId: tip?.id ?? null,
        tip: tip?.text ?? null,
        tipLabel: tip ? promptTextLabel(tip.text, deps.glyphs.getBindings(), deps.glyphs.promptDevice, deps.glyphs.padFamily) : null,
        glyphs: glyphLabels,
        progress: Math.round(frac * 100) / 100,
        drawn: Math.round(drawn * 1000) / 1000,
        // P7-194: the drawn bar's record of the last show: updates and the longest wait between them until it was full.
        bar: trace
          ? { updates: trace.updates, maxGapMs: Math.round(trace.maxGapMs), over300: trace.over300, full: trace.fullAt !== null, spanMs: Math.round((trace.fullAt ?? trace.lastAt) - trace.shownAt) }
          : null,
        stage,
        image,
        art: artSlot.querySelector('.ink-placeholder') ? 'placeholder' : artSlot.firstChild ? 'keyart' : null,
        trouble: troubleInfo && !trouble.hidden ? { ...troubleInfo, head: troubleHead.textContent, what: troubleWhat.textContent, retryFocused: document.activeElement === retry, retryEnabled: !retry.disabled } : null,
      };
    },
  };
  return view;
}
