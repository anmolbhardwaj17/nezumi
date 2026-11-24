import type { MissionResults } from '../../missions/runtime/results';
import { unlockCards } from '../../meta/unlockCards';
import { el, iconImg } from './dom';
import { haruPreviewStats, startHaruPreview, type HaruPreview, type HaruPreviewBuild } from './haruPreview';
import type { MenuItem, MenuPage } from './model';
import { countMs, countValue, forSLine, resultRows, resultsTimeline, type ResultRowSpec, type SeqEvent, type SeqStage } from './resultsSequence';
import { resultsLevel, resultsShort, resultsStack, textScaleOf } from './resultsFit';
import { createMenuShell, type MenuInput, type MenuShell } from './shell';

export interface ResultsOptions {
  input: MenuInput;
  imageUrl(id: string): string | null;
  /** The speaker's portrait (Tetsu on the rank card). */
  portraitUrl(speaker: string): string | null;
  sfx(id: string, gain?: number): void;
  /** The reveal is skipped under reduced motion: the final screen at once, Haru held still. */
  reducedMotion(): boolean;
  /** Verify runs: the final screen at once, with no sounds, unless `debug({play: true})`. */
  instant?(): boolean;
  onRetry(): void;
  onQuit(): void;
  /**
   * The core mission the story goes on with after `missionId` was completed (`nextStoryAfter`, P2-160); null hides Next.
   * `built: false` shows Next disabled with "Coming soon" (the same job Ginko's card names).
   */
  nextMission(missionId: string): { id: string; title: string; built: boolean } | null;
  onNext(id: string): void;
  /** P2-026: back to the den hub between missions. Left out: no Back to den row. */
  onDen?(): void;
}

export interface ResultsDebugArgs {
  play?: boolean;
  reduced?: boolean | null;
  holdAt?: SeqStage | null;
  skip?: boolean;
}

export interface ResultsScreen {
  readonly shell: MenuShell;
  /** P4-071: `fadeMs` fades the card in that long (the end beat's crossfade); 180 ms otherwise. */
  show(results: MissionResults, fadeMs?: number): void;
  hide(): void;
  readonly current: MissionResults | null;
  /** Per render frame (the sim is paused under the card): runs the reveal and the turning Haru. */
  tick(dtMs: number): void;
  debug(args?: ResultsDebugArgs): Record<string, unknown>;
}

/** A stalled frame must not swallow rows: the reveal's clock takes at most this per frame. */
const MAX_STEP_MS = 100;
const COUNT_TICK_MS = 70;

interface Built {
  head: HTMLElement;
  grade: HTMLElement;
  rows: HTMLElement[];
  count: { value: HTMLElement; target: number } | null;
  forS: HTMLElement | null;
  cards: Array<{ el: HTMLElement; title: string; kind: string; stage: HTMLElement | null; wear: ReturnType<typeof unlockCards>[number]['wear'] }>;
}

/** Mission results: the rows, the grade, the For S line and the cards, then Next mission, Back to den, Retry, Quit to title. */
export function createResultsScreen(parent: HTMLElement, opts: ResultsOptions): ResultsScreen {
  let results: MissionResults | null = null;
  let built: Built | null = null;
  let preview: HaruPreview | null = null;
  /** P7-407: the preview in the making (one step per tick from the card's show on), and the card that wants it shown. */
  let previewBuild: HaruPreviewBuild | null = null;
  let previewStepMs: readonly number[] = [];
  let previewWanted: Built['cards'][number] | null = null;
  /** The reveal's run: null when the screen came up final. */
  let seq: { events: SeqEvent[]; next: number; clock: number; countAt: number | null; lastTick: number; done: boolean; skipped: boolean; log: Array<{ kind: string; id: string; t: number }> } | null = null;
  let debugPlay = false;
  let debugReduced: boolean | null = null;
  let holdAt: SeqStage | null = null;
  let held = false;
  let countShown: number | null = null;

  const reduced = (): boolean => debugReduced ?? opts.reducedMotion();
  const instant = (): boolean => reduced() || (opts.instant?.() === true && !debugPlay);

  const rowEl = (s: ResultRowSpec): { row: HTMLElement; value: HTMLElement } => {
    const r = el('div', `results-row ${s.cls}`.trim());
    r.dataset['row'] = s.id;
    const dt = el('dt', '', s.term);
    const dd = el('dd');
    if (s.icon) {
      const icon = iconImg(opts.imageUrl(s.icon), 22, '');
      if (icon) dd.append(icon);
    }
    const value = el('span', '', s.value);
    dd.append(value);
    // P7-204: a space between the term and the value (and the New best tag), so the row reads as words in the DOM text
    // ("Skipped 1 part Grade up to B", never "partGrade"); a white space text node in the flex row is not drawn.
    r.append(dt, ' ', dd);
    if (s.best) r.append(' ', el('em', 'results-best', 'New best'));
    return { row: r, value };
  };

  const buildCards = (r: MissionResults, wait: boolean): Built['cards'] => {
    const cards: Built['cards'] = [];
    const add = (cls: string, kind: string, title: string, stage: HTMLElement | null, wear: Built['cards'][number]['wear'], parts: HTMLElement[]): void => {
      const card = el('div', `results-card ${cls}${wait ? ' seq-wait' : ''}`);
      if (stage) card.append(stage);
      const text = el('div', 'results-card-text');
      text.append(...parts);
      card.append(text);
      cards.push({ el: card, title, kind, stage, wear });
    };
    if (r.outcome !== 'complete') return cards;
    if (r.rankUp) {
      const stage = el('div', 'results-card-face');
      const url = opts.portraitUrl('tetsu');
      if (url) {
        const img = el('img', 'results-card-portrait');
        img.src = url;
        img.alt = '';
        img.decoding = 'async';
        stage.append(img);
      }
      const parts: HTMLElement[] = [el('p', 'results-card-kicker', 'New rank'), el('h3', 'results-card-title', r.rankUp)];
      if (r.rankLine) parts.push(el('q', 'results-card-line', r.rankLine), el('p', 'results-card-sub', 'Tetsu'));
      add('rank', 'rank', r.rankUp, url ? stage : null, [], parts);
    }
    for (const c of unlockCards(r.unlockedIds ?? [])) {
      const parts = [el('p', 'results-card-kicker', c.kind === 'dish' ? 'New dish' : 'Unlocked'), el('h3', 'results-card-title', c.title), el('p', 'results-card-sub', c.sub)];
      const icon = c.icon ? iconImg(opts.imageUrl(c.icon), c.kind === 'cosmetic' ? 96 : 56, '') : null;
      const stage = c.wear.length > 0 ? el('div', 'results-card-stage') : el('div', 'results-card-icon');
      if (icon) stage.append(icon);
      add(c.kind === 'cosmetic' ? 'cosmetic' : 'item', c.kind, c.title, stage, c.wear, parts);
    }
    return cards;
  };

  const build = (r: MissionResults, wait: boolean): Built => {
    const done = r.outcome === 'complete';
    const hide = wait ? ' seq-wait' : '';
    const head = el('div', 'results-head');
    head.append(el('p', `menu-kicker ${done ? '' : 'bad'}`, done ? 'Mission complete' : r.failReason === 'caught' ? 'Caught' : 'Mission failed'), el('h2', 'menu-title', r.title));
    const body = el('div', 'results-body');
    const grade = el('div', `results-grade g-${done ? r.grade : 'F'}${hide}`, done ? r.grade : 'X');
    grade.setAttribute('aria-label', done ? `Grade ${r.grade}` : 'Failed');
    const list = el('dl', 'results-list');
    const rows: HTMLElement[] = [];
    let count: Built['count'] = null;
    for (const s of resultRows(r)) {
      const { row, value } = rowEl(s);
      if (wait) row.classList.add('seq-wait');
      if (s.countTo) count = { value, target: s.countTo };
      rows.push(row);
      list.append(row);
    }
    body.append(grade, list);
    head.append(body);
    const line = forSLine(r);
    const forS = line ? el('p', `results-fors${hide}`, line) : null;
    if (forS) head.append(forS);
    return { head, grade, rows, count, forS, cards: buildCards(r, wait) };
  };

  const shell = createMenuShell(parent, {
    variant: 'results',
    input: opts.input,
    hidden: true,
    // P6-004: a confirm or cancel during the reveal jumps to its end; the next press acts. A click on a row acts at once.
    interceptPress: () => skip(),
    root: (): MenuPage => {
      const done = results?.outcome === 'complete';
      const next = done && results ? opts.nextMission(results.missionId) : null;
      const items: MenuItem[] = [];
      if (next?.built) items.push({ kind: 'button', id: 'next', label: `Next: ${next.title}`, run: () => opts.onNext(next.id) });
      else if (next) items.push({ kind: 'button', id: 'next', label: `Next: ${next.title}`, tag: 'Coming soon', disabled: true, run: () => undefined });
      // P2-026: the den hub is the way forward when no next mission is built (focused then), and always one row away.
      if (opts.onDen) items.push({ kind: 'button', id: 'den', label: 'Back to den', run: opts.onDen });
      items.push({ kind: 'button', id: 'retry', label: done ? 'Play again' : 'Retry', run: opts.onRetry });
      items.push({ kind: 'button', id: 'quit', label: 'Quit to title', run: opts.onQuit });
      const forward = opts.onDen ? 'den' : 'quit';
      return { id: 'results', title: results?.title ?? 'Results', header: () => built?.head ?? el('div', 'results-head'), items, ...(done && !next?.built ? { focusId: forward } : {}) };
    },
  });
  shell.root.setAttribute('aria-label', 'Mission results');
  const cardsEl = el('div', 'results-cards');
  shell.root.append(cardsEl);
  const panel = shell.root.querySelector<HTMLElement>('.menu-panel');
  shell.root.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('.menu-row')) skip();
  });

  // P7-422 / P7-411: the layout for this window and Text size (resultsFit.ts). Re-read when the window or the text size
  // changes (a cheap key per tick); the full layout is tried first and measured, the short one taken if it does not fit.
  const headEl = shell.root.querySelector<HTMLElement>('.menu-head');
  const listEl = shell.root.querySelector<HTMLElement>('.menu-list');
  let fitKey = '';
  const fitState = { stack: false, level: 0 as 0 | 1 | 2, tightCards: false };
  /** The head (the rows) gave up height, or the buttons end under the panel's bottom. */
  const overflowing = (): boolean =>
    !!panel && !!headEl && !!listEl && (headEl.scrollHeight > headEl.clientHeight + 1 || listEl.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom + 0.5);
  const setLevel = (level: 0 | 1 | 2): void => {
    shell.root.classList.toggle('fit-compact', level >= 1);
    shell.root.classList.toggle('fit-short', level >= 2);
  };
  const refit = (): void => {
    if (!panel || !headEl || !listEl) return;
    const root = shell.root;
    const k = textScaleOf(document.documentElement);
    const input = { w: window.innerWidth, h: window.innerHeight, k, cards: built?.cards.length ?? 0 };
    fitState.stack = resultsStack(input);
    root.classList.toggle('fit-stack', fitState.stack);
    root.classList.remove('fit-tight-cards');
    let full: boolean | null = null;
    let compact: boolean | null = null;
    if (!resultsShort(input)) {
      // Try the full layout, then the compact one; each read forces a layout, only when the window or text size changed.
      setLevel(0);
      full = overflowing();
      if (full) {
        setLevel(1);
        compact = overflowing();
      }
    }
    fitState.level = resultsLevel(input, full, compact);
    setLevel(fitState.level);
    fitState.tightCards = !fitState.stack && cardsEl.scrollHeight > cardsEl.clientHeight + 1;
    root.classList.toggle('fit-tight-cards', fitState.tightCards);
    // The turning Haru keeps its shape when its stage changes size (a turned phone, a lower tight stage).
    const stage = preview?.canvas.isConnected ? preview.canvas.parentElement : null;
    if (preview && stage) {
      const b = stage.getBoundingClientRect();
      preview.size(Math.round(b.width), Math.round(b.height));
    }
    scrollCue();
  };
  /** The rows scroll when even the short layout cannot hold them (the buttons never do): fade the hidden edge, as lists do. */
  const scrollCue = (): void => {
    if (!headEl) return;
    const hidden = headEl.scrollHeight - headEl.clientHeight;
    headEl.classList.toggle('more-below', hidden > 2 && headEl.scrollTop < hidden - 2);
    headEl.classList.toggle('more-above', hidden > 2 && headEl.scrollTop > 2);
  };
  headEl?.addEventListener('scroll', scrollCue, { passive: true });
  const fitTick = (): void => {
    const key = `${window.innerWidth}x${window.innerHeight}@${document.documentElement.dataset['uiText'] ?? ''}`;
    if (key !== fitKey) {
      fitKey = key;
      refit();
    }
  };

  const reveal = (node: HTMLElement | null | undefined, cls: string): void => {
    node?.classList.remove('seq-wait');
    node?.classList.add(cls);
  };

  /** A skip and reduced motion lose the shake, never the sound of the stamp landing. */
  const landStamp = (): void => {
    if (results?.outcome !== 'complete') return;
    opts.sfx('sfx_ui_results_stamp');
    if (results.grade === 'S' || results.grade === 'A') opts.sfx('sfx_grade_stinger', 0.7);
  };

  const apply = (e: SeqEvent, s: NonNullable<typeof seq>, quiet: boolean): void => {
    if (!built) return;
    s.log.push({ kind: e.kind, id: e.kind === 'row' ? e.id : e.kind === 'card' ? (built.cards[e.index]?.kind ?? '') : e.kind, t: Math.round(s.clock) });
    if (e.kind === 'row') {
      reveal(built.rows[e.index], quiet ? 'seq-shown' : 'seq-in');
      if (!quiet) opts.sfx('sfx_ui_results_tick');
      if (built.count && built.rows[e.index]?.contains(built.count.value)) {
        if (quiet) countShown = built.count.target;
        else {
          s.countAt = s.clock;
          s.lastTick = s.clock;
          countShown = 0;
          built.count.value.textContent = '+0';
        }
      }
    } else if (e.kind === 'stamp') {
      reveal(built.grade, quiet ? 'seq-shown' : 'seq-stamp');
      if (!quiet && panel) {
        panel.classList.remove('seq-shake');
        void panel.offsetWidth;
        panel.classList.add('seq-shake');
      }
      landStamp();
    } else if (e.kind === 'forS') reveal(built.forS, quiet ? 'seq-shown' : 'seq-in');
    else {
      const card = built.cards[e.index];
      reveal(card?.el, quiet ? 'seq-shown' : 'seq-card');
      if (card) showCard(card, quiet);
    }
  };

  const showCard = (card: Built['cards'][number], quiet: boolean): void => {
    if (!quiet) opts.sfx('sfx_ui_optional_done', 0.8);
    if (card.wear.length > 0 && !previewWanted) previewWanted = card;
  };

  /** Everything left lands at once. True when there was a reveal to cut (the press is used up). */
  function skip(): boolean {
    const s = seq;
    if (!s || s.done) return false;
    while (s.next < s.events.length) {
      const e = s.events[s.next++];
      if (e) apply(e, s, true);
    }
    if (built?.count) {
      built.count.value.textContent = `+${built.count.target}`;
      countShown = built.count.target;
    }
    s.countAt = null;
    s.done = true;
    s.skipped = true;
    held = false;
    return true;
  }

  const dropPreview = (): void => {
    previewBuild?.cancel();
    previewBuild = null;
    preview?.dispose();
    preview = null;
    previewWanted = null;
  };

  /** One step of the preview's build; once it is ready and its card is up, it goes on the card's stage. */
  const stepPreview = (): void => {
    if (previewBuild) {
      const p = previewBuild.advance();
      if (p) {
        preview = p;
        previewBuild = null;
      } else if (previewBuild.failed) previewBuild = null;
      // Shown from the next tick on: a step is enough for one frame.
      return;
    }
    const card = previewWanted;
    if (!card || !preview) return;
    previewWanted = null;
    if (!card.stage) return;
    const box = card.stage.getBoundingClientRect();
    card.stage.replaceChildren(preview.canvas);
    preview.size(Math.round(box.width), Math.round(box.height));
  };

  const stepCount = (s: NonNullable<typeof seq>): void => {
    if (s.countAt === null || !built?.count) return;
    const { target, value } = built.count;
    const t = s.clock - s.countAt;
    const v = countValue(target, t);
    if (v !== countShown) {
      countShown = v;
      value.textContent = `+${v}`;
      if (s.clock - s.lastTick >= COUNT_TICK_MS && v < target) {
        s.lastTick = s.clock;
        opts.sfx('sfx_ui_results_tick', 0.4);
      }
    }
    if (t >= countMs(target)) s.countAt = null;
  };

  return {
    shell,
    get current() {
      return results;
    },
    show(r, fadeMs) {
      dropPreview();
      results = r;
      held = false;
      countShown = null;
      const play = !instant();
      built = build(r, play);
      // P7-407: the turning Haru starts building now (a step a tick), so it is ready by the time its card reveals.
      const wearCard = built.cards.find((c) => c.wear.length > 0 && c.stage);
      if (wearCard) {
        previewBuild = startHaruPreview(wearCard.wear, { still: reduced() });
        previewStepMs = previewBuild.stepMs;
      }
      cardsEl.replaceChildren(...built.cards.map((c) => c.el));
      shell.root.classList.toggle('has-cards', built.cards.length > 0);
      panel?.classList.remove('seq-shake');
      if (fadeMs !== undefined) shell.root.style.setProperty('--shell-in', `${Math.max(0, Math.round(fadeMs))}ms`);
      else shell.root.style.removeProperty('--shell-in');
      if (play) {
        const line = resultRows(r);
        const { events } = resultsTimeline(line, { forS: built.forS !== null, cards: built.cards.length });
        seq = { events, next: 0, clock: 0, countAt: null, lastTick: 0, done: false, skipped: false, log: [] };
      } else {
        seq = null;
        countShown = built.count?.target ?? null;
        for (const c of built.cards) showCard(c, true);
        if (reduced()) landStamp();
      }
      shell.show();
      if (headEl) headEl.scrollTop = 0;
      fitKey = '';
      fitTick();
    },
    hide() {
      seq = null;
      dropPreview();
      shell.hide();
    },
    tick(dtMs) {
      if (!shell.visible) return;
      fitTick();
      const s = seq;
      if (s && !s.done && !held) {
        s.clock += Math.min(MAX_STEP_MS, dtMs);
        while (!held && s.next < s.events.length) {
          const e = s.events[s.next];
          if (!e || e.at > s.clock) break;
          s.next += 1;
          apply(e, s, false);
          if (holdAt === e.kind) {
            held = true;
            holdAt = null;
          }
        }
        stepCount(s);
        if (s.next >= s.events.length && s.countAt === null) s.done = true;
      }
      const shown = !!preview && preview.canvas.isConnected;
      stepPreview();
      if (shown) preview?.step(dtMs);
    },
    debug(a = {}) {
      if (a.play !== undefined) debugPlay = a.play;
      if (a.reduced !== undefined) debugReduced = a.reduced;
      if (a.holdAt !== undefined) {
        holdAt = a.holdAt;
        held = false;
      }
      if (a.skip) skip();
      return {
        visible: shell.visible,
        instant: instant(),
        reduced: reduced(),
        playing: !!seq && !seq.done,
        done: !seq || seq.done,
        skipped: seq?.skipped ?? false,
        held,
        log: seq?.log ?? [],
        rows: [...shell.root.querySelectorAll<HTMLElement>('.results-row')].map((r) => ({ id: r.dataset['row'], shown: !r.classList.contains('seq-wait') })),
        grade: built?.grade.textContent ?? null,
        stamped: !!built && !built.grade.classList.contains('seq-wait'),
        cheeseShown: built?.count?.value.textContent ?? null,
        forS: built?.forS?.textContent ?? null,
        forSShown: !!built?.forS && !built.forS.classList.contains('seq-wait'),
        cards: (built?.cards ?? []).map((c) => ({ kind: c.kind, title: c.title, shown: !c.el.classList.contains('seq-wait'), box: rectOf(c.el) })),
        panel: panel ? rectOf(panel) : null,
        fit: { ...fitState },
        preview: { ...haruPreviewStats(), current: preview?.describe() ?? null, stepMs: [...previewStepMs] },
      };
    },
  };
}

const rectOf = (n: HTMLElement): [number, number, number, number] => {
  const r = n.getBoundingClientRect();
  return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
};
