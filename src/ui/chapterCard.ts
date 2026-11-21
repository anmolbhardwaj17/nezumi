import { cardKeyart, chapterInfo, type Chapter } from '../data/chapters';
import type { InputManager } from '../core/input';
import { el } from './menu/dom';
import { actionGlyph } from './glyphs/spec';
import { glyphEl } from './glyphs/draw';
import { inkBackdrop, loadGlyphs, painted, prefersReducedMotion, wait } from './loading/inkScreen';
import { createLogo, LOGO_GLYPHS } from './logo/logo';
import { FrameHold } from './frameHold';

export type ChapterCardKind = 'start' | 'complete';

/**
 * P4-010: a card in the chapter card style that is not a chapter's ("Thirty years ago" at the start of a flashback): its own
 * kicker, Japanese line (from the signage word list), English line and key art (the ink placeholder until the art arrives).
 */
export interface TextCard {
  id: string;
  kicker: string;
  ja: string | null;
  en: string;
  keyart: string;
  /** Extra class on the card (`kind-flashback`: the sepia look). */
  cls?: string;
}

/** One card on screen: a chapter's or a text card's. */
interface CardShown {
  chapter: Chapter | null;
  card: TextCard | null;
  kind: ChapterCardKind | 'text';
  kicker: string;
  ja: string | null;
  en: string;
  keyart: string;
  cls: string;
}

export interface ChapterCardOptions {
  kind: ChapterCardKind;
  /** Called once the card fully covers the screen (the title under it can go). */
  onShown?: () => void;
  /** Called when the card starts to leave (a story flow puts the loading screen up under it here). */
  onLeave?: () => void | Promise<void>;
  /**
   * P7-397: asked right after `onLeave`: true keeps the card fully up until what `onLeave` returned resolves (at most
   * `CARD.leaveHoldMaxMs`), then it fades off onto it (the opening's card over M01_intro's start in the den).
   */
  holdForLeave?: () => boolean;
}

/** Card timing (ms): fade in, total time on screen, fade out, the quick fade of a skip, the longest hold for a leave. */
export const CARD = { fadeIn: 700, total: 3600, fadeOut: 600, skipFade: 140, ignoreConfirmMs: 300, leaveHoldMaxMs: 5000 } as const;

export interface ChapterCards {
  readonly visible: boolean;
  /** Full screen card for a chapter start or end; resolves when it is gone (or at once for an unknown chapter). */
  show(chapter: number, opts: ChapterCardOptions): Promise<void>;
  /** P4-010: a non chapter card in the same style (the flashback's "Thirty years ago"); resolves when it is gone. */
  showText(card: TextCard, opts?: Omit<ChapterCardOptions, 'kind'>): Promise<void>;
  /** Ends the card now (the confirm button does this). */
  skip(): void;
  tick(): void;
  /** Debug (P2-184): while on, the card's hold does not run (a verify shot of the card takes seconds under load). */
  setDebugHold(on: boolean): void;
  /** Debug (P5-050 negative control, `cardskipslow=<ms>`): a skip takes effect this many ms after the press. */
  setDebugSkipDelay(ms: number): void;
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

  let current: (CardShown & { reduced: boolean }) | null = null;
  let phase: 'hidden' | 'in' | 'hold' | 'out' = 'hidden';
  let shownAt = 0;
  let skipRequest: (() => void) | null = null;
  let skippedAt: number | null = null;
  let goneAt: number | null = null;
  let leftAt: number | null = null;
  /** P7-397: ms the last card stayed up after its leave began, for what came next (`holdForLeave`). */
  let heldForLeave: number | null = null;
  /**
   * P5-050: drawn frames (`tick` calls) since boot, and the frame the card started to leave on. A skip is judged by the
   * frames from the press to the leaving (the press is polled on the next frame), which a loaded machine does not stretch.
   */
  let frame = 0;
  let leftFrame: number | null = null;
  let skipDelayMs = 0;
  let promptKey = '';
  const history: { chapter: number; kind: ChapterCardKind | 'text'; card?: string; skipped: boolean; ms: number; leftAt: number; leftFrame: number }[] = [];
  const hold = new FrameHold();

  const drawSkip = (): void => {
    promptKey = deps.input.promptKey;
    const g = actionGlyph(deps.input.getBindings(), 'ui_confirm', deps.input.promptDevice, deps.input.padFamily);
    skipHint.replaceChildren(glyphEl(g, 24), el('span', 'ink-skip-text', 'Skip'));
  };

  const skip = (): void => {
    if (phase === 'hidden' || phase === 'out') return;
    if (performance.now() - shownAt < CARD.ignoreConfirmMs) return; // the press that started the game
    if (skipDelayMs > 0) {
      const request = skipRequest;
      setTimeout(() => request?.(), skipDelayMs);
      return;
    }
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
      const complete = opts.kind === 'complete';
      const kick = complete ? `Chapter ${chapter.n} complete` : `Chapter ${chapter.n}`;
      const keyart = cardKeyart(chapter, opts.kind, (id) => deps.imageUrl(id) !== null);
      await present({ chapter, card: null, kind: opts.kind, kicker: kick, ja: chapter.ja, en: chapter.en, keyart, cls: complete ? 'kind-complete' : '' }, opts);
    },
    async showText(card, opts = {}) {
      await present({ chapter: null, card, kind: 'text', kicker: card.kicker, ja: card.ja, en: card.en, keyart: card.keyart, cls: card.cls ?? '' }, opts);
    },
    skip,
    tick() {
      frame++;
      hold.tick(performance.now(), typeof document !== 'undefined' && document.hidden);
      if (phase !== 'hidden' && deps.input.promptKey !== promptKey) drawSkip();
    },
    setDebugHold(on) {
      hold.paused = on;
    },
    setDebugSkipDelay(ms) {
      skipDelayMs = Math.max(0, ms);
    },
    describe() {
      return {
        visible: phase !== 'hidden',
        phase,
        chapter: current?.chapter?.n ?? null,
        kind: current?.kind ?? null,
        card: current?.card?.id ?? null,
        kicker: kicker.textContent,
        ja: current?.ja ?? null,
        en: current?.en ?? null,
        image: current?.keyart ?? null,
        art: artSlot.querySelector('.ink-placeholder') ? 'placeholder' : artSlot.firstChild ? 'keyart' : null,
        reducedMotion: current?.reduced ?? null,
        opacity: root.hidden ? 0 : Number(getComputedStyle(root).opacity),
        transition: root.style.transition,
        shownAt: phase === 'hidden' && goneAt === null ? null : Math.round(shownAt),
        skippedAt: skippedAt === null ? null : Math.round(skippedAt),
        leftAt: leftAt === null ? null : Math.round(leftAt),
        heldForLeave,
        frame,
        leftFrame,
        goneAt: goneAt === null ? null : Math.round(goneAt),
        holdLeftMs: Math.round(hold.remainingMs),
        holdPaused: hold.paused,
        skipHint: skipHint.textContent,
        history: [...history],
      };
    },
  };

  /** One card: fade in (or cut), hold, fade out; a skip jumps to a quick fade out from wherever it is. */
  async function present(c: CardShown, opts: Omit<ChapterCardOptions, 'kind'>): Promise<void> {
    const reduced = prefersReducedMotion();
    current = { ...c, reduced };
    root.classList.remove('kind-complete', 'kind-flashback');
    if (c.cls) root.classList.add(c.cls);
    kicker.textContent = c.kicker;
    kicker.hidden = !c.kicker;
    ja.textContent = c.ja ?? '';
    ja.hidden = !c.ja;
    en.textContent = c.en;
    artSlot.replaceChildren(inkBackdrop(deps.imageUrl(c.keyart), c.keyart, 'chapter-art'));
    drawSkip();
    skippedAt = null;
    goneAt = null;
    leftAt = null;
    leftFrame = null;
    heldForLeave = null;
    await loadGlyphs(`${c.ja ?? ''}${LOGO_GLYPHS}`);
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
    leftFrame = frame;
    const out = reduced ? 0 : skipped ? CARD.skipFade : CARD.fadeOut;
    // Whatever comes next goes up under the card first (synchronously), then the card fades off it.
    const leaving = opts.onLeave?.();
    // P7-397: or the card stays up (a still picture) until what comes next has drawn its first frame under it.
    if (leaving && opts.holdForLeave?.()) {
      await Promise.race([leaving, wait(CARD.leaveHoldMaxMs)]);
      heldForLeave = Math.round(performance.now() - leftAt);
    }
    root.style.transition = out > 0 ? `opacity ${out}ms ease-in` : 'none';
    root.style.opacity = '0';
    await Promise.all([wait(out), leaving]);
    if (out === 0) await painted(40);
    root.hidden = true;
    artSlot.replaceChildren();
    phase = 'hidden';
    goneAt = performance.now();
    history.push({ chapter: c.chapter?.n ?? 0, kind: c.kind, ...(c.card ? { card: c.card.id } : {}), skipped, ms: Math.round(goneAt - shownAt), leftAt: Math.round(leftAt), leftFrame: leftFrame ?? frame });
    deps.input.endStep(); // a confirm press must not become a jump
  }
  return cards;
}
