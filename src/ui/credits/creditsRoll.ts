import type { InputManager } from '../../core/input';
import { el } from '../menu/dom';
import { actionGlyph } from '../glyphs/spec';
import { glyphEl } from '../glyphs/draw';
import { inkBackdrop, loadGlyphs, prefersReducedMotion, wait } from '../loading/inkScreen';
import { createLogo, LOGO_GLYPHS } from '../logo/logo';
import type { CreditsBlock } from './credits';

/**
 * P6-040: the ending credits roll (src/data/credits.json through `buildCredits`). Full screen over the game, in the ink look
 * of the chapter cards: the washed morning city (`backdrop_city_morning_washed`) behind the first half and the epilogue key
 * art (`keyart_credits_epilogue`, the clan on a rooftop tank at dawn) behind the second, cross faded; a dark column down the middle carries the text. It opens
 * on the title block held still (`titleHoldMs`: the first full view), then rolls up at a speed set by the screen height and
 * holds the last block (the thank you) before it fades. Confirm (or a click) skips: on the first roll of a save only once
 * the title's first full view is over, on a replay (seen before, or from the title's Extras) at once. Timing runs on drawn
 * frames (`tick`, each frame counts at most 100 ms, nothing while the tab is hidden), as the chapter card's hold.
 */
export const CREDITS = {
  fadeIn: 700,
  fadeOut: 700,
  skipFade: 220,
  /** The title block held still before the roll starts (the first full view; the first roll's skip waits for it). */
  titleHoldMs: 3000,
  /** Roll speed: this share of the screen height per second. */
  speedVh: 0.06,
  /** The last block held at the screen's middle before the fade. */
  endHoldMs: 3500,
  /** A replay's skip ignores the press that opened it. */
  ignoreConfirmMs: 300,
  /** The backdrop changes to the second image at this share of the roll, cross faded over `crossfadeMs`. */
  backdropSwap: 0.5,
  crossfadeMs: 2400,
} as const;

/** The two backdrops, in order (asset ids): the city waking, then the clan on the tank at dawn (the closing card's art too). */
export const CREDITS_BACKDROPS = ['backdrop_city_morning_washed', 'keyart_credits_epilogue'] as const;

export interface CreditsPlayOptions {
  /** A replay (seen before on this save, or from the title): skippable at once. */
  replay: boolean;
  /** Called as the roll starts to leave (the next screen goes up under it here). */
  onLeave?: () => void | Promise<void>;
}

export interface CreditsResult {
  skipped: boolean;
}

export interface CreditsRoll {
  readonly visible: boolean;
  /** Plays the roll; resolves when it is gone. */
  play(blocks: readonly CreditsBlock[], o: CreditsPlayOptions): Promise<CreditsResult>;
  /** Ends the roll now when it may be skipped (the confirm button does this). */
  skip(): void;
  tick(): void;
  describe(): Record<string, unknown>;
}

type Phase = 'hidden' | 'in' | 'title' | 'roll' | 'end' | 'out';

export function createCreditsRoll(parent: HTMLElement, deps: { input: InputManager; imageUrl: (id: string) => string | null }): CreditsRoll {
  const root = el('div', 'ink-screen credits-roll');
  root.id = 'credits-roll';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Credits');
  const artA = el('div', 'credits-art-layer');
  const artB = el('div', 'credits-art-layer');
  const column = el('div', 'credits-column');
  const scroll = el('div', 'credits-scroll');
  column.append(scroll);
  const skipHint = el('div', 'ink-skip credits-skip');
  root.append(artA, artB, column, skipHint);
  parent.appendChild(root);

  let phase: Phase = 'hidden';
  let replay = false;
  /** Wall ms the roll has run (drawn frames, at most 100 ms each). */
  let ranMs = 0;
  let shownAt = 0;
  let lastTick = 0;
  let y0 = 0;
  let y1 = 0;
  let speed = 1;
  let y = 0;
  let rollMs = 0;
  let endAt = 0;
  let skippedAt: number | null = null;
  let finishRequest: ((skipped: boolean) => void) | null = null;
  let backdrop: string = CREDITS_BACKDROPS[0];
  let promptKey = '';
  let blocksShown: string[] = [];
  const history: Array<{ replay: boolean; skipped: boolean; ms: number; skippableAtMs: number | null }> = [];
  let skippableAtMs: number | null = null;

  const drawSkip = (): void => {
    promptKey = deps.input.promptKey;
    const g = actionGlyph(deps.input.getBindings(), 'ui_confirm', deps.input.promptDevice, deps.input.padFamily);
    skipHint.replaceChildren(glyphEl(g, 24), el('span', 'ink-skip-text', 'Skip'));
  };

  const skippable = (): boolean => {
    if (phase === 'hidden' || phase === 'out') return false;
    if (replay) return ranMs >= CREDITS.ignoreConfirmMs;
    return phase === 'roll' || phase === 'end';
  };

  const skip = (): void => {
    if (!skippable()) return;
    skippedAt = performance.now();
    finishRequest?.(true);
  };
  deps.input.onPress('ui_confirm', skip);
  deps.input.onPress('ui_cancel', skip);
  root.addEventListener('click', skip);

  const blockEl = (b: CreditsBlock): HTMLElement => {
    const box = el('section', `credits-block${b.title ? ' credits-title' : ''}`);
    box.dataset['block'] = b.id;
    if (b.title) {
      box.append(createLogo({ className: 'credits-title-logo', keyline: true, label: b.heading }));
      box.setAttribute('aria-label', b.heading);
      if (b.ja) {
        const j = el('div', 'credits-ja', b.ja);
        j.lang = 'ja';
        box.append(j);
      }
    } else {
      box.append(el('h2', 'credits-heading', b.heading));
      if (b.ja) {
        const j = el('div', 'credits-ja small', b.ja);
        j.lang = 'ja';
        box.append(j);
      }
    }
    for (const r of b.rows) {
      if (r.text) {
        box.append(el('p', 'credits-text', r.text));
        continue;
      }
      const row = el('div', 'credits-row');
      const name = el('span', 'credits-name', r.name ?? '');
      if (r.ja) {
        const j = el('span', 'credits-name-ja', r.ja);
        j.lang = 'ja';
        name.append(j);
      }
      row.append(el('span', 'credits-role', r.role ?? ''), name);
      box.append(row);
    }
    return box;
  };

  const place = (): void => {
    scroll.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
  };

  const setBackdrop = (id: string): void => {
    if (id === backdrop) return;
    backdrop = id;
    // The back layer gets the new image under the front one, then the front fades out over the cross fade.
    const front = artA.style.opacity === '0' ? artB : artA;
    const back = front === artA ? artB : artA;
    back.replaceChildren(inkBackdrop(deps.imageUrl(id), id, 'credits-art'));
    back.style.transition = 'none';
    back.style.opacity = '1';
    front.style.transition = `opacity ${CREDITS.crossfadeMs}ms ease-in-out`;
    front.style.opacity = '0';
    back.style.zIndex = '0';
    front.style.zIndex = '1';
  };

  /** The middle block (its centre nearest the screen's middle), for describe. */
  const blockAtMiddle = (): string | null => {
    const mid = window.innerHeight / 2;
    let best: { id: string; d: number } | null = null;
    for (const node of scroll.children) {
      const r = (node as HTMLElement).getBoundingClientRect();
      const d = Math.abs(r.top + r.height / 2 - mid);
      if (!best || d < best.d) best = { id: (node as HTMLElement).dataset['block'] ?? '?', d };
    }
    return best?.id ?? null;
  };

  const roll: CreditsRoll = {
    get visible() {
      return phase !== 'hidden';
    },
    async play(blocks, o) {
      replay = o.replay;
      ranMs = 0;
      skippedAt = null;
      skippableAtMs = null;
      blocksShown = blocks.map((b) => b.id);
      scroll.replaceChildren(...blocks.map(blockEl));
      backdrop = CREDITS_BACKDROPS[0];
      artA.replaceChildren(inkBackdrop(deps.imageUrl(backdrop), backdrop, 'credits-art'));
      artB.replaceChildren();
      for (const [l, op, z] of [[artA, '1', '1'], [artB, '0', '0']] as const) {
        l.style.transition = 'none';
        l.style.opacity = op;
        l.style.zIndex = z;
      }
      drawSkip();
      skipHint.hidden = true;
      await loadGlyphs(`${blocks.map((b) => [b.ja ?? '', ...b.rows.map((r) => r.ja ?? '')].join('')).join('')}${LOGO_GLYPHS}`);
      const reduced = prefersReducedMotion();
      root.hidden = false;
      root.style.transition = 'none';
      root.style.opacity = reduced ? '1' : '0';
      // Lay out, then centre the title block and find where the last block sits at the middle.
      void root.offsetWidth;
      const vh = window.innerHeight;
      const first = scroll.firstElementChild as HTMLElement | null;
      const last = scroll.lastElementChild as HTMLElement | null;
      const mid = (n: HTMLElement | null): number => (n ? n.offsetTop + n.offsetHeight / 2 : 0);
      y0 = vh / 2 - mid(first);
      y1 = Math.min(y0, vh / 2 - mid(last));
      speed = Math.max(30, CREDITS.speedVh * vh);
      rollMs = ((y0 - y1) / speed) * 1000;
      y = y0;
      place();
      shownAt = performance.now();
      lastTick = shownAt;
      phase = reduced ? 'title' : 'in';
      const done = new Promise<boolean>((resolve) => {
        finishRequest = (skipped) => {
          finishRequest = null;
          resolve(skipped);
        };
      });
      if (!reduced) {
        root.style.transition = `opacity ${CREDITS.fadeIn}ms ease-out`;
        root.style.opacity = '1';
      }
      endAt = (reduced ? 0 : CREDITS.fadeIn) + CREDITS.titleHoldMs + rollMs + CREDITS.endHoldMs;
      const skipped = await done;
      phase = 'out';
      skipHint.hidden = true;
      const out = reduced ? 0 : skipped ? CREDITS.skipFade : CREDITS.fadeOut;
      const leaving = o.onLeave?.();
      root.style.transition = out > 0 ? `opacity ${out}ms ease-in` : 'none';
      root.style.opacity = '0';
      await Promise.all([wait(out), leaving]);
      root.hidden = true;
      scroll.replaceChildren();
      artA.replaceChildren();
      artB.replaceChildren();
      phase = 'hidden';
      history.push({ replay, skipped, ms: Math.round(performance.now() - shownAt), skippableAtMs });
      deps.input.endStep(); // a confirm press must not become a jump
      return { skipped };
    },
    skip,
    tick() {
      if (phase === 'hidden') return;
      const now = performance.now();
      const dt = Math.min(100, Math.max(0, now - lastTick));
      lastTick = now;
      if (deps.input.promptKey !== promptKey) drawSkip();
      if (phase === 'out' || (typeof document !== 'undefined' && document.hidden)) return;
      ranMs += dt;
      const inMs = prefersReducedMotion() ? 0 : CREDITS.fadeIn;
      if (phase === 'in' && ranMs >= inMs) phase = 'title';
      if (phase === 'title' && ranMs >= inMs + CREDITS.titleHoldMs) phase = 'roll';
      if (phase === 'roll') {
        const k = rollMs > 0 ? Math.min(1, (ranMs - inMs - CREDITS.titleHoldMs) / rollMs) : 1;
        y = y0 + (y1 - y0) * k;
        place();
        if (k >= CREDITS.backdropSwap) setBackdrop(CREDITS_BACKDROPS[1]);
        if (k >= 1) phase = 'end';
      }
      if (skippableAtMs === null && skippable()) skippableAtMs = Math.round(ranMs);
      skipHint.hidden = !skippable();
      if (phase === 'end' && ranMs >= endAt) finishRequest?.(false);
    },
    describe() {
      const inMs = CREDITS.fadeIn;
      const progress = phase === 'hidden' ? 0 : rollMs > 0 ? Math.max(0, Math.min(1, (ranMs - inMs - CREDITS.titleHoldMs) / rollMs)) : 1;
      const text = scroll.querySelector('.credits-row, .credits-text') as HTMLElement | null;
      return {
        visible: phase !== 'hidden',
        phase,
        replay,
        ranMs: Math.round(ranMs),
        rollMs: Math.round(rollMs),
        totalMs: Math.round(endAt),
        progress: Number(progress.toFixed(3)),
        skippable: skippable(),
        skippableAtMs,
        skippedAt: skippedAt === null ? null : Math.round(skippedAt),
        backdrop,
        art: [artA, artB].map((l) => (l.querySelector('.ink-placeholder') ? 'placeholder' : l.firstChild ? 'keyart' : null)),
        blocks: blocksShown,
        middle: phase === 'hidden' ? null : blockAtMiddle(),
        textPx: text ? Number(getComputedStyle(text).fontSize.replace('px', '')) : null,
        skipHint: skipHint.hidden ? null : skipHint.textContent,
        opacity: root.hidden ? 0 : Number(getComputedStyle(root).opacity),
        history: [...history],
      };
    },
  };
  return roll;
}
