import { defaultBindings, type InputManager } from '../../core/input';
import { glyphEl } from '../glyphs/draw';
import { actionGlyph, sourceGlyph, type Glyph } from '../glyphs/spec';
import { el } from './dom';
import { createKeyartView, TITLE_KEYART_FOCUS } from '../keyart';
import { MenuStack, type MenuItem, type MenuPage, type PageFactory, type SliderItem } from './model';

/** `brief`: Ginko's briefing card in the den hub (P2-026). */
export type MenuVariant = 'title' | 'pause' | 'results' | 'brief';

/** The part of InputManager a menu needs (the art bench passes a stub for the title panel). */
export type MenuInput = Pick<InputManager, 'onPress' | 'lastDevice' | 'captureNext'> & {
  readonly pollSerial?: number;
  /** P2-075 glyphs: what the hints and rebinding rows draw (the art bench stub leaves them out: keyboard, Xbox). */
  readonly promptDevice?: InputManager['promptDevice'];
  readonly padFamily?: InputManager['padFamily'];
  readonly promptKey?: string;
  getBindings?: InputManager['getBindings'];
};

export interface MenuShellOptions {
  variant: MenuVariant;
  root: PageFactory;
  input: MenuInput;
  /** Cancel pressed on the root page. */
  onRootCancel?(): void;
  /** Register `ui_cancel` (default true). The pause menu turns it off: its host handles Escape, P and Start together. */
  handleCancel?: boolean;
  /** Full bleed art behind the panel (title), drawn by createKeyartView (src/ui/keyart.ts). */
  keyartUrl?: string | null;
  /** object-position of the art's subject (default TITLE_KEYART_FOCUS). */
  keyartFocus?: string;
  /** Small text at the bottom of the panel, left. */
  footLeft?: string;
  footRight?: string;
  /** Start hidden (pause and results are created once and shown on demand). */
  hidden?: boolean;
  /** Add "F: fullscreen" to the key hints (title and pause). */
  fullscreenHint?: boolean;
  /** P2-165: a block drawn above the panel in one column (the title's logo and tagline). */
  brand?: HTMLElement;
  /** P6-004: runs first on a confirm or cancel press; true uses the press up (the results reveal skips on it). */
  interceptPress?(): boolean;
}

export interface MenuShell {
  readonly root: HTMLElement;
  readonly stack: MenuStack;
  readonly visible: boolean;
  /** True while a rebind is waiting for a key or button. */
  readonly capturing: boolean;
  show(): void;
  hide(): void;
  /** Re-reads the current page (values changed from outside). */
  refresh(): void;
  /** Waits for the next key or pad button. Escape cancels. `onSource(null)` means cancelled. */
  capture(text: string, onSource: (source: string | null) => void): void;
  /** Per frame: swaps the key hints and the rebinding glyphs the frame the player switches device. */
  tick(): void;
  /** The key hint line as text ("Enter Select · Esc Back", "A Select · B Back"), for the debug state. */
  readonly keyHint: string;
  destroy(): void;
}

/** Glyph size in the key hint line and on the rebinding rows (CSS px). */
/** P7-295: 16 (was 20) since the compact menus. */
const HINT_GLYPH_PX = 16;
const ROW_GLYPH_PX = 26;

/**
 * The DOM half of the menus: one MenuStack drawn as an ink panel with thin neon borders (STYLE_BIBLE UI). Used for the
 * title screen, the pause menu and the results screen, so all three navigate the same way (ui_up, ui_down, ui_left,
 * ui_right, ui_confirm, ui_cancel through the action layer) and the mouse works too.
 */
export function createMenuShell(parent: HTMLElement, opts: MenuShellOptions): MenuShell {
  const root = el('section', `menu-shell variant-${opts.variant}`);
  root.dataset['menu'] = opts.variant;
  if (opts.keyartUrl !== undefined) {
    root.append(createKeyartView({ url: opts.keyartUrl, focus: opts.keyartFocus ?? TITLE_KEYART_FOCUS, layout: 'title', className: 'menu-art' }));
  }
  const panel = el('div', 'menu-panel');
  const head = el('div', 'menu-head');
  const list = el('ul', 'menu-list');
  list.setAttribute('role', 'menu');
  const note = el('p', 'menu-note-line');
  const keys = el('div', 'menu-keys');
  const foot = el('div', 'menu-foot');
  const banner = el('div', 'menu-capture');
  banner.hidden = true;
  banner.setAttribute('role', 'alert');
  if (opts.footLeft || opts.footRight) foot.append(el('span', '', opts.footLeft ?? ''), el('span', '', opts.footRight ?? ''));
  panel.append(head, list, note, keys, foot, banner);
  if (opts.brand) {
    const column = el('div', 'menu-column');
    column.append(opts.brand, panel);
    root.append(column);
  } else root.append(panel);
  parent.append(root);

  const stack = new MenuStack(opts.root);
  let visible = !opts.hidden;
  let capturing = false;
  let cancelCapture: (() => void) | null = null;
  let renderedPage: MenuPage | null = null;
  let hintKey: string | null = null;
  let keyHint = '';
  root.hidden = !visible;
  const promptDevice = () => opts.input.promptDevice ?? (opts.input.lastDevice === 'gamepad' ? 'xbox' : 'keyboard');
  const padFamily = () => opts.input.padFamily ?? 'xbox';
  const bindings = () => opts.input.getBindings?.() ?? defaultBindings();
  const promptKey = () => opts.input.promptKey ?? `${opts.input.lastDevice}`;

  const rowFor = (it: MenuItem, index: number): HTMLElement => {
    const li = el('li', `menu-row kind-${it.kind}`);
    li.dataset['id'] = it.id;
    li.dataset['index'] = String(index);
    if (it.kind === 'heading') {
      li.className = 'menu-heading';
      li.textContent = it.label;
      return li;
    }
    if (it.kind === 'note') {
      li.className = 'menu-note-row';
      li.textContent = it.label;
      return li;
    }
    li.setAttribute('role', 'menuitem');
    if (it.kind === 'button' && it.disabled) li.setAttribute('aria-disabled', 'true');
    if (it.kind === 'button' && it.danger) li.classList.add('danger');
    li.append(el('span', 'pip'));
    if (it.icon !== undefined) {
      // P2-027: an item icon (shop, wardrobe). A missing file draws an empty ink square with the item's initial.
      const box = el('span', 'row-icon');
      if (it.icon) {
        const img = el('img');
        img.src = it.icon;
        img.alt = '';
        img.draggable = false;
        img.decoding = 'async';
        box.append(img);
      } else box.append(el('span', 'row-icon-empty', it.label.slice(0, 1)));
      li.append(box);
      li.classList.add('has-icon');
    }
    li.append(el('span', 'label', it.label));
    const tag = (text: string): HTMLElement => {
      const t = el('span', 'tag');
      if (it.tagIcon) {
        const img = el('img', 'tag-icon');
        img.src = it.tagIcon;
        img.alt = '';
        img.draggable = false;
        t.append(img);
      }
      t.append(document.createTextNode(text));
      if (it.tagMark === 'tick') {
        // P5-053: a green tick in a ring (the optional goal done), drawn so it never depends on a font's glyph.
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'tag-mark tick');
        svg.setAttribute('viewBox', '0 0 16 16');
        svg.setAttribute('aria-label', 'Extra goal done');
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', '8');
        c.setAttribute('cy', '8');
        c.setAttribute('r', '7');
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', 'M4.4 8.3l2.4 2.4 4.8-5');
        svg.append(c, path);
        t.append(svg);
      }
      return t;
    };
    switch (it.kind) {
      case 'button':
        if (it.tag) li.append(tag(it.tag));
        break;
      case 'slider': {
        const v = it.get();
        const frac = (v - it.min) / (it.max - it.min);
        const track = el('span', 'slider');
        track.dataset['id'] = it.id;
        const fill = el('span', 'slider-fill');
        fill.style.width = `${Math.round(frac * 100)}%`;
        const knob = el('span', 'slider-knob');
        knob.style.left = `${Math.round(frac * 100)}%`;
        track.append(fill, knob);
        li.append(track, el('span', 'value', it.format ? it.format(v) : String(v)));
        li.setAttribute('role', 'slider');
        li.setAttribute('aria-valuemin', String(it.min));
        li.setAttribute('aria-valuemax', String(it.max));
        li.setAttribute('aria-valuenow', String(v));
        break;
      }
      case 'toggle': {
        const on = it.get();
        li.append(el('span', `switch ${on ? 'on' : 'off'}`, on ? 'On' : 'Off'));
        li.setAttribute('role', 'menuitemcheckbox');
        li.setAttribute('aria-checked', String(on));
        break;
      }
      case 'choice': {
        const cur = it.options.find((o) => o.value === it.get());
        const c = el('span', 'choice');
        c.append(el('span', 'arrow', '<'), el('span', 'value', cur?.label ?? it.get()), el('span', 'arrow', '>'));
        li.append(c);
        break;
      }
      case 'rebind': {
        // The bound key as a key cap and the bound pad button as the glyph of the pad used last (Xbox until one is seen).
        const ks = it.keySource?.() ?? null;
        const ps = it.padSource?.() ?? null;
        const key: Glyph = ks ? sourceGlyph(ks, 'keyboard') : { shape: { kind: 'key', text: it.keyLabel() }, label: it.keyLabel(), device: 'keyboard' };
        li.append(glyphEl(key, ROW_GLYPH_PX));
        if (ps) li.append(glyphEl(sourceGlyph(ps, padFamily(), padFamily()), ROW_GLYPH_PX));
        else li.append(el('span', 'keycap pad', it.padLabel()));
        break;
      }
    }
    return li;
  };

  const sliderFromPointer = (it: SliderItem, track: HTMLElement, clientX: number): void => {
    const r = track.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
    stack.setSlider(it.id, it.min + frac * (it.max - it.min));
  };

  const updateFocus = (): void => {
    const idx = stack.focusIndex;
    // The focused row's help replaces the page footnote while it has focus (P2-106: the Controls page keeps BACK in view).
    const help = stack.page.items[idx]?.help ?? stack.page.footnote ?? '';
    if (note.textContent !== help) note.textContent = help;
    note.hidden = !help;
    for (const li of list.children) {
      const on = (li as HTMLElement).dataset['index'] === String(idx);
      li.classList.toggle('focus', on);
      if (on) (li as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    }
    scrollCue();
  };

  // P5-071: a list taller than its room fades out at the edge that hides rows (`more-below`, `more-above`), so a row
  // cut by the panel's foot reads as "scroll for more". Measured after layout (next frame), on scroll and on resize.
  let cueFrame = 0;
  const measureCue = (): void => {
    cueFrame = 0;
    const hidden = list.scrollHeight - list.clientHeight;
    list.classList.toggle('more-below', hidden > 2 && list.scrollTop < hidden - 2);
    list.classList.toggle('more-above', hidden > 2 && list.scrollTop > 2);
  };
  const scrollCue = (): void => {
    if (cueFrame || typeof requestAnimationFrame !== 'function') return;
    cueFrame = requestAnimationFrame(measureCue);
  };
  list.addEventListener('scroll', measureCue, { passive: true });
  window.addEventListener('resize', scrollCue);

  const render = (): void => {
    const page = stack.page;
    if (page === renderedPage) return updateFocus();
    renderedPage = page;
    const scroll = list.scrollTop;
    head.replaceChildren();
    if (page.header) head.append(page.header());
    else {
      if (page.kicker) head.append(el('p', 'menu-kicker', page.kicker));
      head.append(el('h2', 'menu-title', page.title));
    }
    list.replaceChildren(...page.items.map(rowFor));
    list.scrollTop = scroll;
    root.dataset['page'] = page.id;
    updateFocus();
  };

  const setKeys = (): void => {
    // P7-316: Change (left, right) only on a page with a slider or a choice (a toggle flips with Select too); Fullscreen only
    // on a page without (the compact 400 px panels keep the line to four hints, one line at 12 px).
    const adjustable = stack.page.items.some((it) => it.kind === 'slider' || it.kind === 'choice');
    const k = `${promptKey()}|${adjustable ? 'adj' : 'nav'}`;
    if (k === hintKey) return;
    const first = hintKey === null;
    const deviceChanged = first || hintKey?.split('|')[0] !== promptKey();
    hintKey = k;
    const dev = promptDevice();
    // P7-295: the styles hide the hint line on a short touch screen (a phone on its side needs the rows).
    root.dataset['device'] = dev;
    const fam = padFamily();
    const b = bindings();
    const g = (a: Parameters<typeof actionGlyph>[1]): Glyph => actionGlyph(b, a, dev, fam);
    const parts: Array<{ glyphs: Glyph[]; text: string }> =
      // P7-007: on touch a row is tapped; the menus have no keys to name.
      dev === 'touch'
        ? [{ glyphs: [g('ui_confirm')], text: 'Tap a row to choose' }]
        : dev === 'keyboard'
        ? [
            { glyphs: [g('ui_up'), g('ui_down')], text: 'Move' },
            ...(adjustable ? [{ glyphs: [g('ui_left'), g('ui_right')], text: 'Change' }] : []),
            { glyphs: [g('ui_confirm')], text: 'Select' },
            { glyphs: [g('ui_cancel')], text: 'Back' },
          ]
        : [
            { glyphs: [{ shape: { kind: 'dpad', dir: 'all' }, label: 'D-pad', device: dev }], text: 'Move' },
            { glyphs: [g('ui_confirm')], text: 'Select' },
            { glyphs: [g('ui_cancel')], text: 'Back' },
          ];
    if (opts.fullscreenHint && dev !== 'touch' && !adjustable) parts.push({ glyphs: [g('ui_fullscreen')], text: 'Fullscreen' });
    keys.replaceChildren(
      ...parts.map((p) => {
        const h = el('span', 'hint');
        h.append(...p.glyphs.map((x) => glyphEl(x, HINT_GLYPH_PX)), el('span', '', p.text));
        return h;
      }),
    );
    keyHint = parts.map((p) => `${p.glyphs.map((x) => x.label).join(' ')} ${p.text}`).join(' · ');
    // The rebinding rows draw the pad family's glyphs: redraw the page when it changes.
    if (!first && deviceChanged && stack.page.items.some((it) => it.kind === 'rebind')) {
      renderedPage = null;
      render();
    }
  };

  list.addEventListener('pointermove', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('.menu-row');
    if (li?.dataset['id'] && !capturing) stack.focusId(li.dataset['id']);
  });
  list.addEventListener('click', (e) => {
    if (capturing) return;
    const target = e.target as HTMLElement;
    const li = target.closest<HTMLElement>('.menu-row');
    const id = li?.dataset['id'];
    if (!li || !id) return;
    if (!stack.focusId(id)) return;
    const it = stack.focused;
    if (it?.kind === 'slider') {
      const track = li.querySelector<HTMLElement>('.slider');
      if (track) sliderFromPointer(it, track, e.clientX);
      return;
    }
    if (it?.kind === 'choice' && target.classList.contains('arrow')) {
      stack.adjust(target.textContent === '<' ? -1 : 1);
      return;
    }
    stack.confirm();
  });

  const offStack = stack.subscribe(render);
  // A press that opened this menu (confirm on "Quit to title") must not also act on it: ignore the poll that showed it.
  let shownSerial = -1;
  const guard = (fn: () => void) => (): void => {
    if (visible && !capturing && opts.input.pollSerial !== shownSerial) fn();
  };
  const offs = [
    opts.input.onPress('ui_up', guard(() => stack.up())),
    opts.input.onPress('ui_down', guard(() => stack.down())),
    opts.input.onPress('ui_left', guard(() => stack.left())),
    opts.input.onPress('ui_right', guard(() => stack.right())),
    opts.input.onPress(
      'ui_confirm',
      guard(() => {
        if (!opts.interceptPress?.()) stack.confirm();
      }),
    ),
    ...(opts.handleCancel === false
      ? []
      : [
          opts.input.onPress(
            'ui_cancel',
            guard(() => {
              if (opts.interceptPress?.()) return;
              if (stack.cancel() === 'root') opts.onRootCancel?.();
            }),
          ),
        ]),
  ];
  // Keys the menus use must not also scroll the page or click the focused browser element.
  const onKey = (e: KeyboardEvent): void => {
    if (!visible) return;
    if (e.code === 'Enter' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  window.addEventListener('keydown', onKey);

  render();
  setKeys();

  const shell: MenuShell = {
    root,
    stack,
    get visible() {
      return visible;
    },
    get capturing() {
      return capturing;
    },
    show() {
      shownSerial = opts.input.pollSerial ?? -1;
      visible = true;
      root.hidden = false;
      root.classList.remove('leaving');
      stack.reset();
      renderedPage = null;
      render();
    },
    hide() {
      cancelCapture?.();
      visible = false;
      root.hidden = true;
    },
    refresh() {
      stack.refresh();
    },
    capture(text, onSource) {
      capturing = true;
      banner.textContent = text;
      banner.hidden = false;
      const finish = (s: string | null): void => {
        capturing = false;
        cancelCapture = null;
        banner.hidden = true;
        onSource(s);
      };
      const off = opts.input.captureNext((s) => finish(s === 'key:Escape' ? null : s));
      cancelCapture = () => {
        off();
        finish(null);
      };
    },
    tick: setKeys,
    get keyHint() {
      return keyHint;
    },
    destroy() {
      cancelCapture?.();
      offStack();
      for (const off of offs) off();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', scrollCue);
      if (cueFrame) cancelAnimationFrame(cueFrame);
      root.remove();
    },
  };
  return shell;
}
