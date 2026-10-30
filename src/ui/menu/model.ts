/**
 * Menu model (pure, no DOM). A menu is a stack of pages; each page is a list of rows. Navigation uses the same six
 * actions the action layer exposes (up, down, left, right, confirm, cancel), so keyboard, gamepad and `debug.input` all
 * drive it the same way. Pages are built by factory functions so values (a slider, a key label) are re-read on refresh.
 */
export interface MenuItemBase {
  id: string;
  label: string;
  /** Short grey text on the right ("Soon", "No save"). */
  tag?: string;
  /** Help shown under the list only while this row has focus (in place of the page footnote), so a long page keeps its last row in view. */
  help?: string;
  /**
   * P2-027: an item icon left of the label (an image url; null draws an empty ink square, the art is still coming). Rows
   * without the field have no icon.
   */
  icon?: string | null;
  /** P2-027: a small icon before the tag (the cheese purse beside a price). */
  tagIcon?: string | null;
  /** P5-053: a drawn mark after the tag (`tick`: the mission select's optional goal done). */
  tagMark?: 'tick';
}

export interface ButtonItem extends MenuItemBase {
  kind: 'button';
  disabled?: boolean;
  /** Red accent (erase progress, quit). */
  danger?: boolean;
  run(): void;
}
export interface SliderItem extends MenuItemBase {
  kind: 'slider';
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
  format?(v: number): string;
}
export interface ToggleItem extends MenuItemBase {
  kind: 'toggle';
  get(): boolean;
  set(v: boolean): void;
}
export interface ChoiceItem extends MenuItemBase {
  kind: 'choice';
  options: ReadonlyArray<{ value: string; label: string }>;
  get(): string;
  set(v: string): void;
}
export interface RebindItem extends MenuItemBase {
  kind: 'rebind';
  keyLabel(): string;
  padLabel(): string;
  /** The bound key and pad button (the shell draws their glyphs; P2-075). */
  keySource?(): string | null;
  padSource?(): string | null;
  begin(): void;
}
export interface HeadingItem extends MenuItemBase {
  kind: 'heading';
}
export interface NoteItem extends MenuItemBase {
  kind: 'note';
}

export type MenuItem = ButtonItem | SliderItem | ToggleItem | ChoiceItem | RebindItem | HeadingItem | NoteItem;

export interface MenuPage {
  id: string;
  title: string;
  /** Small line above the title ("Settings"). */
  kicker?: string;
  items: MenuItem[];
  /** Row focused when the page opens (default: the first focusable row). */
  focusId?: string;
  /** Plain text under the list (a hint, a warning). */
  footnote?: string;
  /** Replaces the plain title block (the title screen logo, the results grade). Built fresh on every render. */
  header?: () => HTMLElement;
}

export type PageFactory = () => MenuPage;

export function initialFocus(page: MenuPage): number {
  const at = page.focusId ? page.items.findIndex((it) => it.id === page.focusId && isFocusable(it)) : -1;
  return at >= 0 ? at : Math.max(0, page.items.findIndex(isFocusable));
}

export const isFocusable = (it: MenuItem): boolean => it.kind !== 'heading' && it.kind !== 'note' && !(it.kind === 'button' && it.disabled === true);

/** Snaps `v` to the slider grid and range (floating point safe). */
export function snapSlider(it: Pick<SliderItem, 'min' | 'max' | 'step'>, v: number): number {
  const steps = Math.round((Math.min(it.max, Math.max(it.min, v)) - it.min) / it.step);
  const out = it.min + steps * it.step;
  return Math.min(it.max, Math.max(it.min, Math.round(out * 1e6) / 1e6));
}

interface Frame {
  make: PageFactory;
  page: MenuPage;
  focus: number;
}

/** What a cancel did: went back a page, or was pressed at the root (the host decides, for example resume the game). */
export type CancelResult = 'back' | 'root';

export class MenuStack {
  private frames: Frame[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(root: PageFactory) {
    this.push(root);
  }

  get page(): MenuPage {
    return this.top.page;
  }

  get depth(): number {
    return this.frames.length;
  }

  /** Index of the focused row in `page.items`. */
  get focusIndex(): number {
    return this.top.focus;
  }

  get focused(): MenuItem | undefined {
    return this.top.page.items[this.top.focus];
  }

  private get top(): Frame {
    const f = this.frames[this.frames.length - 1];
    if (!f) throw new Error('menu stack is empty');
    return f;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of [...this.listeners]) fn();
  }

  push(make: PageFactory): void {
    const page = make();
    this.frames.push({ make, page, focus: initialFocus(page) });
    this.changed();
  }

  /** Back to the root page (used when a menu is reopened). */
  reset(): void {
    while (this.frames.length > 1) this.frames.pop();
    this.refresh();
    const f = this.top;
    f.focus = initialFocus(f.page);
    this.changed();
  }

  /** Rebuilds the current page (values changed) and keeps the focused row by id when it still exists. */
  refresh(): void {
    const f = this.top;
    const id = f.page.items[f.focus]?.id;
    f.page = f.make();
    const at = f.page.items.findIndex((it) => it.id === id && isFocusable(it));
    if (at >= 0) f.focus = at;
    else if (!f.page.items[f.focus] || !isFocusable(f.page.items[f.focus] as MenuItem)) f.focus = Math.max(0, f.page.items.findIndex(isFocusable));
    this.changed();
  }

  /** Moves focus to a row by id (mouse hover, tests). */
  focusId(id: string): boolean {
    const f = this.top;
    const at = f.page.items.findIndex((it) => it.id === id && isFocusable(it));
    if (at < 0) return false;
    if (at !== f.focus) {
      f.focus = at;
      this.changed();
    }
    return true;
  }

  private move(dir: 1 | -1): void {
    const f = this.top;
    const items = f.page.items;
    const n = items.length;
    for (let k = 1; k <= n; k++) {
      const i = (f.focus + dir * k + n * k) % n;
      const it = items[i];
      if (it && isFocusable(it)) {
        f.focus = i;
        break;
      }
    }
    this.changed();
  }

  up(): void {
    this.move(-1);
  }
  down(): void {
    this.move(1);
  }

  /** Left or right on the focused row: a slider steps, a choice cycles, a toggle sets. */
  adjust(dir: 1 | -1): void {
    const it = this.focused;
    if (!it) return;
    if (it.kind === 'slider') {
      const next = snapSlider(it, it.get() + dir * it.step);
      if (next !== it.get()) it.set(next);
    } else if (it.kind === 'choice') {
      const i = it.options.findIndex((o) => o.value === it.get());
      const o = it.options[(i + dir + it.options.length) % it.options.length];
      if (o) it.set(o.value);
    } else if (it.kind === 'toggle') {
      it.set(dir > 0);
    } else {
      return;
    }
    this.refresh();
  }

  left(): void {
    this.adjust(-1);
  }
  right(): void {
    this.adjust(1);
  }

  /** Sets a slider row to `v` (mouse click on the track). */
  setSlider(id: string, v: number): void {
    const it = this.top.page.items.find((x) => x.id === id);
    if (!it || it.kind !== 'slider') return;
    const next = snapSlider(it, v);
    if (next !== it.get()) it.set(next);
    this.refresh();
  }

  confirm(): void {
    const it = this.focused;
    if (!it) return;
    switch (it.kind) {
      case 'button':
        if (!it.disabled) it.run();
        break;
      case 'toggle':
        it.set(!it.get());
        break;
      case 'choice': {
        const i = it.options.findIndex((o) => o.value === it.get());
        const o = it.options[(i + 1) % it.options.length];
        if (o) it.set(o.value);
        break;
      }
      case 'rebind':
        it.begin();
        return;
      default:
        return;
    }
    // A button may have pushed or popped a page; refresh only rebuilds the page that is on top now.
    this.refresh();
  }

  /** Back one page. At the root nothing changes and 'root' tells the host. */
  cancel(): CancelResult {
    if (this.frames.length <= 1) return 'root';
    this.frames.pop();
    this.refresh();
    return 'back';
  }
}
