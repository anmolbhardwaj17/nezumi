import { selectRecord, type Briefing, type SelectChapter } from '../../hub/denHubLogic';
import { el } from '../menu/dom';
import type { MenuItem, MenuPage } from '../menu/model';
import { createMenuShell, type MenuInput, type MenuShell } from '../menu/shell';

/**
 * Ginko's briefing card in the den hub (P2-026): the next job's title, its missions.json summary, the first objective and
 * Ginko's first line word for word (P2-116 rule), then Start (or "Coming soon" when the mission is not built), Mission
 * select (finished core missions to replay, under a heading per chapter with its core progress, P2-160) and Back. One MenuShell (variant `brief`), so it navigates like every other menu.
 */
export interface BriefingCardOptions {
  input: MenuInput;
  /** Ginko's portrait (null when not delivered: the quote shows without it). */
  portraitUrl(): string | null;
  briefing(): Briefing;
  /** Finished core missions by chapter (denHubLogic `missionSelectChapters`). */
  chapters(): SelectChapter[];
  onStart(id: string): void;
  onReplay(id: string): void;
  onClose(): void;
}

export interface BriefingCard {
  readonly shell: MenuShell;
  readonly visible: boolean;
  show(): void;
  /** P6-005: opens straight on Mission select (the keepsake shelf): Back closes it, Ginko's page never shows. */
  showSelect(): void;
  hide(): void;
  /** Escape, B or Back: one page back, or closes the card from its first page. */
  back(): void;
  describe(): Record<string, unknown>;
}

export function createBriefingCard(parent: HTMLElement, opts: BriefingCardOptions): BriefingCard {
  let shell: MenuShell;
  /** P6-005: opened at the shelf: the select page is the whole card. */
  let selectOnly = false;

  const header = (b: Briefing) => (): HTMLElement => {
    const wrap = el('div', 'brief-head');
    const kicker = b.chapter ? `Ginko's briefing · Chapter ${b.chapter}` : "Ginko's briefing";
    wrap.append(el('p', 'menu-kicker', kicker), el('h2', 'menu-title', b.title));
    if (b.summary) wrap.append(el('p', 'brief-summary', b.summary));
    if (b.firstObjective) {
      const first = el('p', 'brief-first');
      first.append(el('span', 'brief-label', 'First'), el('span', 'brief-text', b.firstObjective));
      wrap.append(first);
    }
    // P5-053: the optional goal, so an S grade is something to aim for on a first play.
    if (b.optional) {
      const extra = el('p', 'brief-first brief-extra');
      extra.append(el('span', 'brief-label', 'Extra'), el('span', 'brief-text', b.optional));
      wrap.append(extra);
    }
    if (b.ginko) {
      const quote = el('figure', 'brief-quote');
      const url = opts.portraitUrl();
      if (url) {
        const img = el('img', 'brief-portrait');
        img.src = url;
        img.alt = '';
        img.width = 56;
        img.height = 56;
        img.decoding = 'async';
        quote.append(img);
      }
      const body = el('figcaption', 'brief-quote-body');
      body.append(el('span', 'brief-speaker', 'Ginko'), el('q', 'brief-line', b.ginko));
      quote.append(body);
      wrap.append(quote);
    }
    return wrap;
  };

  const selectPage = (): MenuPage => {
    const items: MenuItem[] = [];
    for (const ch of opts.chapters()) {
      items.push({ kind: 'heading', id: `chapter_${ch.n}`, label: `Chapter ${ch.n} · ${ch.title} · ${ch.done} of ${ch.total} · Cheese ${ch.cheese.found} of ${ch.cheese.total}` });
      for (const m of ch.missions) {
        // P5-053: the record: best grade, best time, hidden cheese found, and a tick once the optional goal was done.
        const rec = selectRecord(m);
        items.push({
          kind: 'button',
          id: `replay_${m.id}`,
          label: m.title,
          tag: rec.tag,
          help: rec.help,
          ...(m.optionalDone ? { tagMark: 'tick' as const } : {}),
          ...(m.built ? {} : { disabled: true }),
          run: () => opts.onReplay(m.id),
        });
      }
    }
    if (items.length === 0) items.push({ kind: 'note', id: 'none', label: 'Finish a job and it shows up here to play again.' });
    items.push({ kind: 'button', id: 'select_back', label: 'Back', run: () => (selectOnly ? opts.onClose() : void shell.stack.cancel()) });
    return { id: 'mission_select', title: 'Mission select', kicker: 'Play again', items, footnote: 'Replays pay half the reward. Hidden cheese pays once.' };
  };

  shell = createMenuShell(parent, {
    variant: 'brief',
    input: opts.input,
    hidden: true,
    // The host handles Escape, P and Start together (they also open the pause menu): see `back()`.
    handleCancel: false,
    root: (): MenuPage => {
      const b = opts.briefing();
      const finished = opts.chapters().reduce((n, ch) => n + ch.missions.length, 0);
      const items: MenuItem[] = [];
      if (b.id && b.built) {
        const id = b.id;
        items.push({ kind: 'button', id: 'start', label: 'Start', run: () => opts.onStart(id) });
      } else if (b.id) items.push({ kind: 'button', id: 'start', label: 'Start', tag: 'Coming soon', disabled: true, run: () => undefined });
      items.push(
        finished > 0
          ? { kind: 'button', id: 'select', label: 'Mission select', tag: `${finished} done`, run: () => shell.stack.push(selectPage) }
          : { kind: 'button', id: 'select', label: 'Mission select', tag: 'None yet', disabled: true, run: () => undefined },
      );
      items.push({ kind: 'button', id: 'back', label: 'Back', run: opts.onClose });
      const page: MenuPage = { id: 'briefing', title: b.title, header: header(b), items };
      if (b.id && !b.built) page.footnote = 'This job is coming soon. Replay a finished job while you wait.';
      return page;
    },
  });
  shell.root.setAttribute('aria-label', "Ginko's briefing");
  // P7-295: the compact menu styles (styles.css) address the briefing card by this class (the shop and wardrobe share the variant).
  shell.root.classList.add('den-brief');

  return {
    shell,
    get visible() {
      return shell.visible;
    },
    show() {
      selectOnly = false;
      shell.show();
    },
    showSelect() {
      selectOnly = true;
      shell.show();
      shell.stack.push(selectPage);
    },
    hide() {
      shell.hide();
    },
    back() {
      if (selectOnly || shell.stack.cancel() === 'root') opts.onClose();
    },
    describe() {
      const page = shell.stack.page;
      return {
        visible: shell.visible,
        selectOnly,
        page: page.id,
        title: page.title,
        focus: shell.stack.focused?.id ?? null,
        footnote: page.footnote ?? null,
        items: page.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, ...(it.tag ? { tag: it.tag } : {}), ...(it.tagMark ? { tagMark: it.tagMark } : {}), ...(it.help ? { help: it.help } : {}), ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}) })),
        text: shell.root.querySelector('.menu-head')?.textContent ?? '',
      };
    },
  };
}
