import type { WardrobeSlot, WardrobeSlotInfo } from '../../meta/shop';
import { el } from '../menu/dom';
import type { MenuItem, MenuPage } from '../menu/model';
import { createMenuShell, type MenuInput, type MenuShell } from '../menu/shell';

/**
 * The wardrobe in Haru's room (P2-027): one row per slot (eyes, neck, mouth, head, body) with what Haru owns for it. Left
 * and right (or a click on the arrows, or confirm) change the slot at once: the save keeps it and the rat in the preview
 * wears it. Done closes. One MenuShell (the `brief` look), so keyboard, mouse and pad work alike.
 */
export interface WardrobePageOptions {
  input: MenuInput;
  portraitUrl(): string | null;
  imageUrl(id: string): string | null;
  slots(): WardrobeSlotInfo[];
  /** Haru's line over the list, or null. */
  line(): string | null;
  onEquip(slot: WardrobeSlot, itemId: string | null): void;
  onDone(): void;
}

export interface WardrobePage {
  readonly shell: MenuShell;
  readonly visible: boolean;
  show(): void;
  hide(): void;
  refresh(): void;
  back(): void;
  describe(): Record<string, unknown>;
}

const NONE = 'none';

export function createWardrobePage(parent: HTMLElement, opts: WardrobePageOptions): WardrobePage {
  const header = (): HTMLElement => {
    const wrap = el('div', 'brief-head');
    wrap.append(el('p', 'menu-kicker', 'Wardrobe'), el('h2', 'menu-title', 'Dress up'));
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
      body.append(el('span', 'brief-speaker', 'Haru'), el('q', 'brief-line', text));
      quote.append(body);
      wrap.append(quote);
    }
    return wrap;
  };

  const shell = createMenuShell(parent, {
    variant: 'brief',
    input: opts.input,
    hidden: true,
    handleCancel: false,
    root: (): MenuPage => {
      const slots = opts.slots();
      const items: MenuItem[] = slots.map((s): MenuItem => {
        if (s.options.length <= 1) {
          return { kind: 'button', id: `slot_${s.slot}`, label: s.name, icon: null, tag: s.notReady.length > 0 ? 'Not ready yet' : 'Nothing yet', disabled: true, run: () => undefined };
        }
        return {
          kind: 'choice',
          id: `slot_${s.slot}`,
          label: s.name,
          icon: s.equipped ? opts.imageUrl(`icon_${s.equipped}`) : null,
          options: s.options.map((o) => ({ value: o.item ?? NONE, label: o.name })),
          get: () => s.equipped ?? NONE,
          set: (v) => opts.onEquip(s.slot, v === NONE ? null : v),
        };
      });
      items.push({ kind: 'button', id: 'done', label: 'Done', run: opts.onDone });
      const any = slots.some((s) => s.options.length > 1);
      const page: MenuPage = {
        id: 'wardrobe',
        title: 'Dress up',
        header,
        items,
        footnote: any ? 'Left and right change what you wear. It is saved at once and shows in every job.' : "Nothing to wear yet. Buy something at Obaa Miso's stall.",
      };
      return page;
    },
  });
  shell.root.classList.add('den-wardrobe');
  shell.root.setAttribute('aria-label', 'Wardrobe');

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
      opts.onDone();
    },
    describe() {
      const page = shell.stack.page;
      return {
        visible: shell.visible,
        page: page.id,
        focus: shell.stack.focused?.id ?? null,
        footnote: page.footnote ?? null,
        items: page.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, ...(it.tag ? { tag: it.tag } : {}), ...(it.kind === 'choice' ? { value: it.get(), options: it.options.map((o) => o.value) } : {}), ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}) })),
        text: shell.root.querySelector('.menu-head')?.textContent ?? '',
      };
    },
  };
}
