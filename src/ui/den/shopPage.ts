import type { PrizeRow } from '../../meta/cheeseSet';
import type { ShopRow } from '../../meta/shop';
import { el, iconImg } from '../menu/dom';
import type { MenuItem, MenuPage } from '../menu/model';
import { createMenuShell, type MenuInput, type MenuShell } from '../menu/shell';

/**
 * Obaa Miso's shop in the den hub (P2-027): the cheese purse, the cosmetics the shop sells (unlocked by jobs, each bought
 * once; reward only items are never here), the Pantry goods row and Leave. Pantry goods for the chapter are a page of
 * their own (P2-160: four Chapter 1 goods with 64 px icons did not fit 720 px tall under the cosmetics), with Back. A row
 * the purse cannot pay for is disabled with its price shown. P6-006: one row names the next hidden cheese goal ("Find all
 * cheese in Chapter 2"), never bought: it opens the prize page with every chapter's tally. One MenuShell (the briefing card's `brief` look), so
 * keyboard, mouse and pad work alike.
 */
export interface ShopPageOptions {
  input: MenuInput;
  portraitUrl(): string | null;
  /** An image url for an asset id (item icons `icon_<id>`, the purse `icon_cheese`), or null when not delivered. */
  imageUrl(id: string): string | null;
  cheese(): number;
  cosmetics(): { rows: ShopRow[]; lockedLeft: number };
  ingredients(): ShopRow[];
  /** P6-006: the hidden cheese prizes of the chapters reached. */
  prizes(): PrizeRow[];
  /** Obaa Miso's line over the list, or null. */
  line(): string | null;
  onBuy(id: string): void;
  onLeave(): void;
}

export interface ShopPage {
  readonly shell: MenuShell;
  readonly visible: boolean;
  show(): void;
  hide(): void;
  /** Re-reads the rows and the purse (after a purchase). */
  refresh(): void;
  /** Escape or B: back from the pantry page, or closes the shop from its first page. */
  back(): void;
  describe(): Record<string, unknown>;
}

const SLOT_WORDS: Record<string, string> = { eyes: 'eyes', neck: 'neck', mouth: 'mouth', head: 'head', body: 'body' };

export function createShopPage(parent: HTMLElement, opts: ShopPageOptions): ShopPage {
  const header = (): HTMLElement => {
    const wrap = el('div', 'brief-head');
    const top = el('div', 'shop-top');
    const titles = el('div', 'shop-titles');
    titles.append(el('p', 'menu-kicker', "Obaa Miso's stall"), el('h2', 'menu-title', 'Shop'));
    const purse = el('p', 'shop-purse');
    purse.setAttribute('aria-label', `${opts.cheese()} cheese`);
    const icon = iconImg(opts.imageUrl('icon_cheese'), 30, '');
    if (icon) purse.append(icon);
    purse.append(el('span', 'shop-purse-value', String(opts.cheese())), el('span', 'shop-purse-label', 'cheese'));
    top.append(titles, purse);
    wrap.append(top);
    const text = opts.line();
    if (text) {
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
      body.append(el('span', 'brief-speaker', 'Obaa Miso'), el('q', 'brief-line', text));
      quote.append(body);
      wrap.append(quote);
    }
    return wrap;
  };

  const row = (r: ShopRow): MenuItem => {
    const owned = r.state === 'owned';
    const help =
      r.kind === 'cosmetic'
        ? `Worn on the ${SLOT_WORDS[r.slot ?? ''] ?? r.slot}. Put it on at the wardrobe in your room.`
        : `For the stove.${r.note ? ` Comes ${r.note}.` : ''} In the pantry: ${r.have ?? 0}.`;
    return {
      kind: 'button',
      id: `buy_${r.id}`,
      label: r.name,
      icon: opts.imageUrl(`icon_${r.id}`),
      tag: owned ? 'Owned' : String(r.cost),
      ...(owned ? {} : { tagIcon: opts.imageUrl('icon_cheese') }),
      help,
      ...(r.state === 'buy' ? {} : { disabled: true }),
      run: () => opts.onBuy(r.id),
    };
  };

  /** P6-006: one chapter's hidden cheese goal: the tally until the prize is owned. Never bought: the row only informs. */
  const prizeRow = (p: PrizeRow): MenuItem => ({
    kind: 'button',
    id: `prize_${p.id}`,
    label: p.owned ? p.name : `Find all cheese in Chapter ${p.chapter}`,
    icon: opts.imageUrl(`icon_${p.id}`),
    tag: p.owned ? 'Owned' : `${p.found} of ${p.total}`,
    help: p.owned ? 'Earned. Put it on at the wardrobe in your room.' : `Prize: ${p.name}, worn on the head. Replay a job from Ginko's card to look for what you missed.`,
    disabled: true,
    run: () => undefined,
  });

  /** P6-006: the shop's one line about the prizes: the first goal not reached, or how many are owned when none is left. */
  const prizesItem = (prizes: PrizeRow[]): MenuItem => {
    const next = prizes.find((p) => !p.owned);
    return {
      kind: 'button',
      id: 'prizes',
      label: next ? `Find all cheese in Chapter ${next.chapter}` : 'Hidden cheese prizes',
      tag: next ? `${next.found} of ${next.total}` : `${prizes.length} owned`,
      help: next ? `Find every hidden cheese in the chapter's jobs for the ${next.name}.` : 'Every prize so far is yours. Put them on at the wardrobe in your room.',
      run: () => shell.stack.push(prizesPage),
    };
  };

  const shell = createMenuShell(parent, {
    variant: 'brief',
    input: opts.input,
    hidden: true,
    // The host handles Escape, P and Start together (they also open the pause menu): see `back()`.
    handleCancel: false,
    root: (): MenuPage => {
      const cos = opts.cosmetics();
      const ing = opts.ingredients();
      const items: MenuItem[] = [{ kind: 'heading', id: 'h_cosmetics', label: 'Style' }];
      if (cos.rows.length === 0) items.push({ kind: 'note', id: 'none_cosmetics', label: 'Nothing to wear yet. Finish jobs and Obaa Miso gets new things in.' });
      items.push(...cos.rows.map(row));
      const prizes = opts.prizes();
      if (prizes.length > 0) items.push(prizesItem(prizes));
      items.push({ kind: 'heading', id: 'h_pantry', label: 'For the stove' });
      items.push({ kind: 'button', id: 'pantry', label: 'Pantry goods', tag: `${ing.length} for sale`, help: 'Ingredients for the stove, one per purchase.', run: () => shell.stack.push(pantryPage) });
      items.push({ kind: 'button', id: 'leave', label: 'Leave', run: opts.onLeave });
      const poor = cos.rows.some((r) => r.state === 'poor');
      const notes: string[] = [];
      if (poor) notes.push('Greyed out: not enough cheese.');
      if (cos.rows.length > 0 && cos.lockedLeft > 0) notes.push('More after later jobs.');
      const page: MenuPage = { id: 'shop', title: 'Shop', header, items, ...(notes.length ? { footnote: notes.join(' ') } : {}) };
      return page;
    },
  });
  /** P2-160: the pantry goods of the chapter, then Back to the shop's first page. */
  function pantryPage(): MenuPage {
    const ing = opts.ingredients();
    const items: MenuItem[] = [{ kind: 'heading', id: 'h_pantry', label: 'Pantry goods' }, ...ing.map(row)];
    items.push({ kind: 'button', id: 'pantry_back', label: 'Back', run: () => void shell.stack.cancel() });
    const poor = ing.some((r) => r.state === 'poor');
    return { id: 'shop_pantry', title: 'Pantry goods', header, items, ...(poor ? { footnote: 'Greyed out: not enough cheese.' } : {}) };
  }
  /** P6-006: every chapter's hidden cheese goal so far, then Back to the shop's first page. */
  function prizesPage(): MenuPage {
    const items: MenuItem[] = [{ kind: 'heading', id: 'h_prizes', label: 'Hidden cheese prizes' }, ...opts.prizes().map(prizeRow)];
    items.push({ kind: 'button', id: 'prizes_back', label: 'Back', run: () => void shell.stack.cancel() });
    return { id: 'shop_prizes', title: 'Hidden cheese prizes', header, items, footnote: 'Hidden cheese is worth 10 each, once. Find a whole chapter for its hat.' };
  }
  shell.root.classList.add('den-shop');
  shell.root.setAttribute('aria-label', "Obaa Miso's shop");

  return {
    shell,
    get visible() {
      return shell.visible;
    },
    show() {
      shell.show();
    },
    hide() {
      shell.hide();
    },
    refresh() {
      shell.refresh();
    },
    back() {
      if (shell.stack.cancel() === 'root') opts.onLeave();
    },
    describe() {
      const page = shell.stack.page;
      return {
        visible: shell.visible,
        page: page.id,
        focus: shell.stack.focused?.id ?? null,
        footnote: page.footnote ?? null,
        cheese: opts.cheese(),
        items: page.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, ...(it.tag ? { tag: it.tag } : {}), ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}), ...(it.icon !== undefined ? { icon: it.icon !== null } : {}) })),
        text: shell.root.querySelector('.menu-head')?.textContent ?? '',
      };
    },
  };
}
