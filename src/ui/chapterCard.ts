import { chapterInfo, type Chapter } from '../data/chapters';
import type { InputManager } from '../core/input';
import { el } from './menu/dom';
import { actionGlyph } from './glyphs/spec';
import { glyphEl } from './glyphs/draw';
import { inkBackdrop, loadGlyphs, painted, prefersReducedMotion, wait } from './loading/inkScreen';
import { createLogo, LOGO_GLYPHS } from './logo/logo';
import { FrameHold } from './frameHold';

export type ChapterCardKind = 'start' | 'complete';

export interface ChapterCardOptions {
  kind: ChapterCardKind;
  /** Called once the card fully covers the screen (the title under it can go). */
  onShown?: () => void;
  /** Called when the card starts to leave (a story flow puts the loading screen up under it here). */
  onLeave?: () => void | Promise<void>;
}

/** Card timing (ms): fade in, total time on screen, fade out, and the quick fade of a skip. */
export const CARD = { fadeIn: 700, total: 3600, fadeOut: 600, skipFade: 140, ignoreConfirmMs: 300 } as const;

export interface ChapterCards {
  readonly visible: boolean;
  /** Full screen card for a chapter start or end; resolves when it is gone (or at once for an unknown chapter). */
  show(chapter: number, opts: ChapterCardOptions): Promise<void>;
  /** Ends the card now (the confirm button does this). */
  skip(): void;
  tick(): void;
  /** Debug (P2-184): while on, the card's hold does not run (a verify shot of the card takes seconds under load). */
  setDebugHold(on: boolean): void;
  describe(): Record<string, unknown>;
}

/**
 * The in game chapter card (P2-111): the chapter's key art full screen (framed by `KEYART_FRAMES`, the same crop as the
 * title and the art bench), "Chapter 1" or "Chapter 1 complete", the Japanese title large (from the signage word list)
 * and the English title under it. 3.6 s with a fade in and out; confirm (or a click) skips it; reduced motion gives plain
 * cuts. Shares the ink look of the loading screen (`.ink-*` rules in styles.css). P2-184: the hold between the fades runs
 * on drawn frames (`FrameHold`, each frame counts at most 100 ms), so a hidden tab or a stalled browser does not use up the
 * player's time to read the card.
 */
export function createChapterCards(parent: HTMLElement, deps: { input: InputManager; imageUrl: (id: string) => string | null }): ChapterCards {
  const root = el('div', 'ink-screen chapter-card');
  root.id = 'chapter-card';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  const artSlot = el('div', 'ink-art-slot');
  const caption = el('div', 'ink-caption chapter-caption');
  const kicker = el('div', 'ink-kicker');
  const ja = el('div', 'ink-ja');
  ja.lang = 'ja';
  const rule = el('div', 'ink-rule');
  const en = el('div', 'ink-en');
  caption.append(kicker, ja, rule, en);
  const skipHint = el('div', 'ink-skip');
  // P2-165: the game logo over the chapter's kanji title (top left, keyline on for any painting).
  root.append(artSlot, createLogo({ className: 'ink-logo', keyline: true }), caption, skipHint);
  parent.appendChild(root);

  let current: { chapter: Chapter; kind: ChapterCardKind; reduced: boolean } | null = null;
  let phase: 'hidden' | 'in' | 'hold' | 'out' = 'hidden';
  let shownAt = 0;
  let skipRequest: (() => void) | null = null;
  let skippedAt: number | null = null;
  let goneAt: number | null = null;
  let leftAt: number | null = null;
  let promptKey = '';
  const history: { chapter: number; kind: ChapterCardKind; skipped: boolean; ms: number }[] = [];
  const hold = new FrameHold();

  const drawSkip = (): void => {
    promptKey = deps.input.promptKey;
    const g = actionGlyph(deps.input.getBindings(), 'ui_confirm', deps.input.promptDevice, deps.input.padFamily);
    skipHint.replaceChildren(glyphEl(g, 24), el('span', 'ink-skip-text', 'Skip'));
  };

  const skip = (): void => {
    if (phase === 'hidden' || phase === 'out') return;
    if (performance.now() - shownAt < CARD.ignoreConfirmMs) return; // the press that started the game
    skipRequest?.();
  };
  deps.input.onPress('ui_confirm', skip);
  root.addEventListener('click', skip);

  const cards: ChapterCards = {
    get visible() {
      return phase !== 'hidden';
    },
    async show(n, opts) {
      const chapter = chapterInfo(n);
      if (!chapter) return;
      const reduced = prefersReducedMotion();
      current = { chapter, kind: opts.kind, reduced };
      root.classList.toggle('kind-complete', opts.kind === 'complete');
      kicker.textContent = opts.kind === 'complete' ? `Chapter ${chapter.n} complete` : `Chapter ${chapter.n}`;
      ja.textContent = chapter.ja ?? '';
      ja.hidden = !chapter.ja;
      en.textContent = chapter.en;
      artSlot.replaceChildren(inkBackdrop(deps.imageUrl(chapter.keyart), chapter.keyart, 'chapter-art'));
      drawSkip();
      skippedAt = null;
      goneAt = null;
      leftAt = null;
      await loadGlyphs(`${chapter.ja ?? ''}${LOGO_GLYPHS}`);
      // Fade in (or cut), hold, fade out; a skip jumps to a quick fade out from wherever it is.
      let skipped = false;
      const skipPromise = new Promise<void>((resolve) => {
        skipRequest = () => {
          skipped = true;
          skippedAt = performance.now();
          resolve();
        };
      });
      root.hidden = false;
      root.style.transition = 'none';
      root.style.opacity = reduced ? '1' : '0';
      void root.offsetWidth;
      shownAt = performance.now();
      phase = reduced ? 'hold' : 'in';
      if (!reduced) {
        root.style.transition = `opacity ${CARD.fadeIn}ms ease-out`;
        root.style.opacity = '1';
        await Promise.race([wait(CARD.fadeIn), skipPromise]);
        if (!skipped) phase = 'hold';
      }
      opts.onShown?.();
      const holdFor = CARD.total - (reduced ? 0 : CARD.fadeIn + CARD.fadeOut);
      if (!skipped) await Promise.race([hold.start(holdFor), skipPromise]);
      hold.cancel();
      skipRequest = null;
      phase = 'out';
      leftAt = performance.now();
      const out = reduced ? 0 : skipped ? CARD.skipFade : CARD.fadeOut;
      // Whatever comes next goes up under the card first (synchronously), then the card fades off it.
      const leaving = opts.onLeave?.();
      root.style.transition = out > 0 ? `opacity ${out}ms ease-in` : 'none';
      root.style.opacity = '0';
      await Promise.all([wait(out), leaving]);
      if (out === 0) await painted(40);
      root.hidden = true;
      artSlot.replaceChildren();
      phase = 'hidden';
      goneAt = performance.now();
      history.push({ chapter: chapter.n, kind: opts.kind, skipped, ms: Math.round(goneAt - shownAt) });
      deps.input.endStep(); // a confirm press must not become a jump
    },
    skip,
    tick() {
      hold.tick(performance.now(), typeof document !== 'undefined' && document.hidden);
      if (phase !== 'hidden' && deps.input.promptKey !== promptKey) drawSkip();
    },
    setDebugHold(on) {
      hold.paused = on;
    },
    describe() {
      return {
        visible: phase !== 'hidden',
        phase,
        chapter: current?.chapter.n ?? null,
        kind: current?.kind ?? null,
        kicker: kicker.textContent,
        ja: current?.chapter.ja ?? null,
        en: current?.chapter.en ?? null,
        image: current?.chapter.keyart ?? null,
        art: artSlot.querySelector('.ink-placeholder') ? 'placeholder' : artSlot.firstChild ? 'keyart' : null,
        reducedMotion: current?.reduced ?? null,
        opacity: root.hidden ? 0 : Number(getComputedStyle(root).opacity),
        transition: root.style.transition,
        shownAt: phase === 'hidden' && goneAt === null ? null : Math.round(shownAt),
        skippedAt: skippedAt === null ? null : Math.round(skippedAt),
        leftAt: leftAt === null ? null : Math.round(leftAt),
        goneAt: goneAt === null ? null : Math.round(goneAt),
        holdLeftMs: Math.round(hold.remainingMs),
        holdPaused: hold.paused,
        skipHint: skipHint.textContent,
        history: [...history],
      };
    },
  };
  return cards;
}
