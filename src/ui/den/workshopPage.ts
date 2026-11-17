import { defaultBindings, isPadSource, primarySource, sourceLabel } from '../../core/input';
import type { GadgetRow, UpgradeRow } from '../../meta/workshop';
import { el, iconImg } from '../menu/dom';
import type { MenuItem, MenuPage } from '../menu/model';
import { createMenuShell, type MenuInput, type MenuShell } from '../menu/shell';

/**
 * Denki's workshop in the den hub (P3-018): the cheese purse and the parts Haru holds, Denki's line with his portrait, the
 * gadgets Haru owns (icon, help), P4-007 the throwables under Pouch (the one the throw button lobs is In pouch) and Leave. A gadget's row opens its own page: what it does, its numbers now (the
 * Thread-Line's hook range), its upgrades (cheese plus parts; a row that cannot be built yet is disabled with the reason),
 * the gadget slot and Back. One MenuShell in the briefing card's `brief` look (keyboard, mouse and pad alike), like Obaa
 * Miso's shop (shopPage.ts).
 */
export interface WorkshopPageOptions {
  input: MenuInput;
  portraitUrl(): string | null;
  /** An image url for an asset id (gadget icons `icon_<id>`, part icons, the purse `icon_cheese`), or null. */
  imageUrl(id: string): string | null;
  cheese(): number;
  parts(): Array<{ id: string; name: string; icon: string; n: number }>;
  gadgets(): GadgetRow[];
  /** Denki's line over the list, or null. */
  line(): string | null;
  onUpgrade(id: string): void;
  onEquip(gadget: string): void;
  onLeave(): void;
}

export interface WorkshopPage {
  readonly shell: MenuShell;
  readonly visible: boolean;
  show(): void;
  hide(): void;
  /** Re-reads the rows, the purse and the parts (after an upgrade). */
  refresh(): void;
  /** Opens a gadget's page (debug and scripts; the row does the same). */
  openGadget(id: string): boolean;
  /** Escape or B: back from a gadget's page, or closes the workshop from its first page. */
  back(): void;
  describe(): Record<string, unknown>;
}

/**
 * P5-012: a gadget's controls on its page, from the live bindings ("Hold Q or RMB to raise it, LB on a pad."): every key and
 * mouse button bound, then the pad button in the pad's own family. Only gadgets listed here get the line.
 */
const GADGET_CONTROLS: Record<string, { action: 'block' | 'gadget'; text: string; touch: string }> = {
  bottlecap_shield: { action: 'block', text: 'Hold {k} to raise it', touch: 'In a fight, hold the Block button to raise it.' },
  // P5-016: the magnet is one press of the gadget button with small metal in front.
  magnet_charm: { action: 'gadget', text: 'Press {k} with small metal in front to pull it', touch: 'Face small metal and tap the Pull button.' },
};

/** "a spring, an LED bead and a wire coil" from part names ("Spring", "LED bead", "Wire coil"). */
const listWords = (names: readonly string[]): string => {
  const a = names.map((n) => {
    const w = /^LED/.test(n) ? n : n.toLowerCase();
    return `${/^[aeiou]/i.test(w) || /^LED/.test(w) ? 'an' : 'a'} ${w}`;
  });
  return a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

export function createWorkshopPage(parent: HTMLElement, opts: WorkshopPageOptions): WorkshopPage {
  const controlsLine = (id: string): string | null => {
    const c = GADGET_CONTROLS[id];
    if (!c) return null;
    // P7-342: on a touch screen the line names the on screen button, never keys or a pad.
    if (opts.input.promptDevice === 'touch') return c.touch;
    const b = opts.input.getBindings?.() ?? defaultBindings();
    const keys = b[c.action].map((x) => x.source).filter((src) => !isPadSource(src) && !src.startsWith('act:'));
    const pad = primarySource(b, c.action, 'gamepad');
    const fam = opts.input.padFamily === 'playstation' || opts.input.padFamily === 'generic' ? opts.input.padFamily : 'xbox';
    const k = keys.map((src) => sourceLabel(src, fam)).join(' or ');
    // P5-016: a D-pad button reads "D-pad right" in a sentence (its glyph label is the bare direction).
    const pl = pad ? sourceLabel(pad, fam) : '';
    const padText = /^(Up|Down|Left|Right)$/.test(pl) ? `D-pad ${pl.toLowerCase()}` : pl;
    return `${c.text.replace('{k}', k || '?')}${pad ? `, ${padText} on a pad` : ''}.`;
  };

  const header = (title: string, quote: boolean) => (): HTMLElement => {
    const wrap = el('div', 'brief-head');
    const top = el('div', 'shop-top');
    const titles = el('div', 'shop-titles');
    titles.append(el('p', 'menu-kicker', "Denki's bench"), el('h2', 'menu-title', title));
    const purse = el('p', 'shop-purse');
    purse.setAttribute('aria-label', `${opts.cheese()} cheese`);
    const icon = iconImg(opts.imageUrl('icon_cheese'), 30, '');
    if (icon) purse.append(icon);
    purse.append(el('span', 'shop-purse-value', String(opts.cheese())), el('span', 'shop-purse-label', 'cheese'));
    top.append(titles, purse);
    wrap.append(top);
    // The parts Haru holds, as chips under the title (icon and count), or a plain line when there are none.
    const held = opts.parts();
    const strip = el('div', 'workshop-parts');
    strip.append(el('span', 'workshop-parts-label', 'Parts'));
    if (held.length === 0) strip.append(el('span', 'workshop-parts-none', 'None yet. Jobs turn them up.'));
    for (const p of held) {
      const chip = el('span', 'workshop-part');
      chip.dataset['id'] = p.id;
      chip.setAttribute('aria-label', `${p.name} x${p.n}`);
      const img = iconImg(opts.imageUrl(p.icon), 30, '');
      if (img) chip.append(img);
      chip.append(el('span', 'workshop-part-name', p.name));
      if (p.n > 1) chip.append(el('span', 'workshop-part-n', `x${p.n}`));
      strip.append(chip);
    }
    wrap.append(strip);
    const text = quote ? opts.line() : null;
    if (text) {
      const fig = el('figure', 'brief-quote');
      const url = opts.portraitUrl();
      if (url) {
        const img = el('img', 'brief-portrait');
        img.src = url;
        img.alt = '';
        img.width = 56;
        img.height = 56;
        img.decoding = 'async';
        fig.append(img);
      }
      const body = el('figcaption', 'brief-quote-body');
      body.append(el('span', 'brief-speaker', 'Denki'), el('q', 'brief-line', text));
      fig.append(body);
      wrap.append(fig);
    }
    return wrap;
  };

  const gadgetRow = (g: GadgetRow): MenuItem => {
    const built = g.upgrades.filter((u) => u.state === 'built').length;
    const ready = g.upgrades.some((u) => u.state === 'build');
    const tag = g.equipped ? (g.slot === 'pouch' ? 'In pouch' : 'Equipped') : ready ? 'Upgrade ready' : built > 0 ? `${built} upgrade${built > 1 ? 's' : ''}` : '';
    return {
      kind: 'button',
      id: `gadget_${g.id}`,
      label: g.name,
      icon: opts.imageUrl(g.icon),
      ...(tag ? { tag } : {}),
      help: `${g.desc}${g.stats.length ? ` ${g.stats.join('. ')}.` : ''}`,
      run: () => void shell.stack.push(() => gadgetPage(g.id)),
    };
  };

  const upgradeItems = (u: UpgradeRow, icon: string): MenuItem[] => {
    const built = u.state === 'built';
    const names = u.parts.map((p) => p.name);
    const missing = [...new Set(u.missing)].map((id) => u.parts.find((p) => p.id === id)?.name ?? id);
    const note = built ? `Built. ${u.desc}` : u.state === 'parts' ? `Needs ${listWords(names)}. Missing: ${missing.join(', ')}.` : `Uses ${listWords(names)}. ${u.desc}`;
    return [
      {
        kind: 'button',
        id: `upgrade_${u.id}`,
        label: u.name,
        icon: opts.imageUrl(icon),
        tag: built ? 'Built' : String(u.cost),
        ...(built ? {} : { tagIcon: opts.imageUrl('icon_cheese') }),
        // The note row under it says what it does and uses; the help (shown while focused) says what Enter does.
        help: built ? 'Denki already built this one.' : u.state === 'build' ? `Enter builds it: ${u.cost} cheese and the parts.` : u.state === 'poor' ? `Not enough cheese: ${u.cost} needed.` : `Missing: ${missing.join(', ')}. Jobs turn parts up.`,
        ...(u.state === 'build' ? {} : { disabled: true }),
        run: () => opts.onUpgrade(u.id),
      },
      { kind: 'note', id: `upgrade_${u.id}_note`, label: note },
    ];
  };

  /** One gadget: what it does, its numbers, its upgrades, the slot and Back. */
  function gadgetPage(id: string): MenuPage {
    const g = opts.gadgets().find((x) => x.id === id);
    if (!g) return { id: `gadget_${id}`, title: 'Gadget', header: header('Gadget', false), items: [{ kind: 'button', id: 'gadget_back', label: 'Back', run: () => void shell.stack.cancel() }] };
    const items: MenuItem[] = [{ kind: 'note', id: 'gadget_desc', label: g.desc }];
    for (const [i, s] of g.stats.entries()) items.push({ kind: 'note', id: `gadget_stat_${i}`, label: s });
    // P5-012: how to use it, with the buttons bound now.
    const how = controlsLine(g.id);
    if (how) items.push({ kind: 'note', id: 'gadget_controls', label: how });
    items.push({ kind: 'heading', id: 'h_upgrades', label: 'Upgrades' });
    if (g.upgrades.length === 0) items.push({ kind: 'note', id: 'no_upgrades', label: 'Denki has no upgrade for this one yet.' });
    for (const u of g.upgrades) items.push(...upgradeItems(u, g.icon));
    // P4-007: a throwable goes in the pouch (the throw button), apart from the gadget slot (the gadget button).
    const pouch = g.slot === 'pouch';
    items.push({
      kind: 'button',
      id: 'equip',
      label: pouch ? (g.equipped ? 'In your pouch' : 'Put in the pouch') : g.equipped ? 'In your gadget slot' : 'Put in the gadget slot',
      ...(g.equipped ? { tag: pouch ? 'In pouch' : 'Equipped', disabled: true } : {}),
      help: pouch ? 'The pouch holds the throwable the throw button lobs. The gadget slot keeps its own gadget.' : 'The gadget slot holds the gadget the gadget button uses.',
      run: () => opts.onEquip(g.id),
    });
    items.push({ kind: 'button', id: 'gadget_back', label: 'Back', run: () => void shell.stack.cancel() });
    const poor = g.upgrades.some((u) => u.state === 'poor');
    return { id: `gadget_${g.id}`, title: g.name, header: header(g.name, false), items, ...(poor ? { footnote: 'Greyed out: not enough cheese.' } : {}) };
  }

  const shell = createMenuShell(parent, {
    variant: 'brief',
    input: opts.input,
    hidden: true,
    // The host handles Escape, P and Start together (they also open the pause menu): see `back()`.
    handleCancel: false,
    root: (): MenuPage => {
      const all = opts.gadgets();
      const gadgets = all.filter((g) => g.slot !== 'pouch');
      // P4-007: the throwables have their own slot, the pouch: listed under their own heading once Haru has one.
      const pouch = all.filter((g) => g.slot === 'pouch');
      const items: MenuItem[] = [{ kind: 'heading', id: 'h_gadgets', label: 'Gadgets' }];
      if (gadgets.length === 0) items.push({ kind: 'note', id: 'none_gadgets', label: 'Nothing on the bench yet. Denki builds gadgets as the story goes.' });
      items.push(...gadgets.map(gadgetRow));
      if (pouch.length > 0) {
        items.push({ kind: 'heading', id: 'h_pouch', label: 'Pouch' });
        items.push(...pouch.map(gadgetRow));
      }
      items.push({ kind: 'button', id: 'leave', label: 'Leave', run: opts.onLeave });
      return { id: 'workshop', title: 'Workshop', header: header('Workshop', true), items, footnote: 'Upgrades cost cheese and parts found on jobs.' };
    },
  });
  shell.root.classList.add('den-shop', 'den-workshop');
  shell.root.setAttribute('aria-label', "Denki's workshop");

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
    openGadget(id) {
      if (!shell.visible || !opts.gadgets().some((g) => g.id === id)) return false;
      if (shell.stack.page.id === `gadget_${id}`) return true;
      shell.stack.push(() => gadgetPage(id));
      return true;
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
        parts: opts.parts().map((p) => ({ id: p.id, n: p.n })),
        items: page.items.map((it) => ({ id: it.id, label: it.label, kind: it.kind, ...(it.tag ? { tag: it.tag } : {}), ...(it.kind === 'button' && it.disabled ? { disabled: true } : {}), ...(it.icon !== undefined ? { icon: it.icon !== null } : {}) })),
        text: shell.root.querySelector('.menu-head')?.textContent ?? '',
      };
    },
  };
}
