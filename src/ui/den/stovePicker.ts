import type { StoveDish } from '../../meta/kitchen';
import { el } from '../menu/dom';
import type { MenuItem, MenuPage } from '../menu/model';
import { createMenuShell, type MenuInput, type MenuShell } from '../menu/shell';

/**
 * The dish picker at Obaa Miso's stove (P2-017): the dishes she has taught (and a dish a cook objective asks for), each
 * with what the pantry lacks; a dish with everything in the pantry starts the cooking minigame. Leave closes it. One
 * MenuShell (the briefing card's `brief` look), so it navigates like every other menu.
 */
export interface StovePickerOptions {
  input: MenuInput;
  portraitUrl(): string | null;
  dishes(): StoveDish[];
  /** Ingredient display name. */
  ingredientName(id: string): string;
  /** What the dish does for the next job, in a few words ("Bigger stamina bar"). */
  buffText(dishId: string): string;
  /** Obaa Miso's line over the list, or null. */
  line(): string | null;
  /** The pantry, for the footnote ("Pantry: Cheese rind, Menma strip"). */
  pantry(): string[];
  onCook(dishId: string): void;
  onLeave(): void;
}

export interface StovePicker {
  readonly shell: MenuShell;
  readonly visible: boolean;
  show(): void;
  hide(): void;
  /** Escape, B or Leave: closes the picker. */
  back(): void;
  describe(): Record<string, unknown>;
}

export function createStovePicker(parent: HTMLElement, opts: StovePickerOptions): StovePicker {
  const header = (count: number) => (): HTMLElement => {
    const wrap = el('div', 'brief-head');
    wrap.append(el('p', 'menu-kicker', "Obaa Miso's stove"), el('h2', 'menu-title', 'Cook a dish'));
    wrap.append(el('p', 'brief-summary', count > 0 ? 'A dish gives you one buff for your next job.' : 'Obaa Miso has not taught you a dish yet. Jobs teach new dishes.'));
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

  const shell = createMenuShell(parent, {
    variant: 'brief',
    input: opts.input,
    hidden: true,
    // The host handles Escape, P and Start together (they also open the pause menu): see `back()`.
    handleCancel: false,
    root: (): MenuPage => {
      const list = opts.dishes();
      const items: MenuItem[] = list.map((d) => ({
        kind: 'button',
        id: `dish_${d.id}`,
        label: d.name,
        tag: d.cookable ? 'Ready' : `Need ${d.missing.map(opts.ingredientName).join(', ')}`,
        help: `${opts.buffText(d.id)}. Uses ${d.ingredients.map(opts.ingredientName).join(', ')}.`,
        ...(d.cookable ? {} : { disabled: true }),
        run: () => opts.onCook(d.id),
      }));
      items.push({ kind: 'button', id: 'leave', label: 'Leave', run: opts.onLeave });
      const pantry = opts.pantry();
      const page: MenuPage = { id: 'stove', title: 'Cook a dish', header: header(list.length), items, footnote: pantry.length > 0 ? `Pantry: ${pantry.join(', ')}` : 'Pantry: empty. Jobs bring food home.' };
      const first = list.find((d) => d.cookable);
      if (first) page.focusId = `dish_${first.id}`;
      else page.focusId = 'leave';
      return page;
    },
  });
  shell.root.setAttribute('aria-label', "Obaa Miso's stove");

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
    back() {
      opts.onLeave();
    },
    describe() {
      const page = shell.stack.page;
      return {
        visible: shell.visible,
        page: page.id,
        focus: shell.stack.focused?.id ?? null,
        footnote: page.footnote ?? null,
        items: page.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, ...(it.tag ? { tag: it.tag } : {}), ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}) })),
        text: shell.root.querySelector('.menu-head')?.textContent ?? '',
      };
    },
  };
}
