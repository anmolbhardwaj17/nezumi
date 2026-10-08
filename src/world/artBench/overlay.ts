import { createSubtitleBox } from '../../ui/dialogue/subtitles';
import { createTitleScreen } from '../../ui/title';
import { createKeyartView } from '../../ui/keyart';
import { hudChip, promptPill } from '../../ui/hud/parts';
import { settings } from '../../core/settings';
import type { InputManager } from '../../core/input';
import { UI_SIZES } from './plan';

/**
 * The 2D half of the art bench: mock HUD strip, inventory grid, wardrobe and portrait cards, the real subtitle box and
 * the real title panel, drawn over the 3D frame at the sizes the game uses (see UI_SIZES in plan.ts). Debug only; it is
 * created the first time a bench command needs it and removed with the region.
 */

export interface ImageRef {
  id: string;
  /** URL of the delivered file, or null when there is none (the card then says so). */
  url: string | null;
}

const CSS = `
#art-bench { position: fixed; inset: 0; pointer-events: none; z-index: 40; font-family: var(--font-ui); color: var(--bone); }
#art-bench .ab-label { position: absolute; top: 8px; right: 8px; padding: 3px 8px; font: 12px/1.3 ui-monospace, Menlo, monospace; background: rgba(11,14,20,0.88); border: 1px solid rgba(232,224,208,0.35); color: var(--bone); max-width: 46%; text-align: right; }
#art-bench .ab-note { position: absolute; bottom: 8px; left: 8px; padding: 3px 8px; font: 12px/1.3 ui-monospace, Menlo, monospace; background: rgba(11,14,20,0.88); border: 1px solid var(--sodium); color: var(--sodium); }
#art-bench .ab-hud { position: absolute; top: 16px; left: 16px; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
#art-bench .ab-hud .hud-prompt { transform: none; margin: 0; }
#art-bench .ab-hud .hud-chip.focus { border-color: var(--sodium); box-shadow: 0 0 0 1px rgba(255,158,61,0.4); }
#art-bench .ab-zoom { position: absolute; right: 16px; bottom: 16px; padding: 8px; background: rgba(11,14,20,0.82); border: 1px solid rgba(46,230,214,0.4); text-align: center; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(232,224,208,0.7); }
#art-bench .ab-zoom img { display: block; margin: 0 auto 4px; object-fit: contain; }
#art-bench .ab-panel { position: absolute; padding: 14px; background: rgba(11,14,20,0.86); border: 1px solid rgba(46,230,214,0.5); box-shadow: 0 0 18px rgba(46,230,214,0.14), inset 0 0 24px rgba(0,0,0,0.45); }
#art-bench .ab-panel h4 { margin: 0 0 8px; font-size: 14px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--sodium); font-weight: 600; }
#art-bench .ab-grid { display: grid; gap: 8px; }
#art-bench .ab-slot { display: flex; align-items: center; justify-content: center; background: rgba(20,26,38,0.9); border: 1px solid rgba(232,224,208,0.2); }
#art-bench .ab-slot.focus { border-color: var(--sodium); box-shadow: 0 0 0 1px rgba(255,158,61,0.5); background: rgba(255,158,61,0.1); }
#art-bench .ab-slot img { display: block; object-fit: contain; }
#art-bench .ab-card img { display: block; object-fit: contain; background: rgba(20,26,38,0.9); border: 1px solid rgba(232,224,208,0.2); }
#art-bench .ab-card p { margin: 8px 0 0; font-size: 15px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--bone); }
#art-bench .ab-keyart { position: absolute; inset: 0; }
#art-bench .ab-card-full { position: absolute; left: 0; right: 0; bottom: 0; padding: 22px 40px 26px; background: linear-gradient(0deg, rgba(11,14,20,0.92), rgba(11,14,20,0)); }
#art-bench .ab-card-full b { display: block; font-size: 52px; letter-spacing: 0.1em; text-transform: uppercase; font-weight: 700; }
#art-bench .ab-card-full i { display: block; font-style: normal; font-size: 20px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--sodium); }
#art-bench .menu-shell { animation: none; }
`;

const NO_FILE = 'no file delivered';

export class BenchOverlay {
  readonly root: HTMLElement;
  private readonly style: HTMLStyleElement;
  private readonly body: HTMLElement;
  private readonly labelEl: HTMLElement;
  private titleDestroy: (() => void) | null = null;
  private readonly inputOverlay: HTMLElement | null;

  constructor() {
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = document.createElement('div');
    this.root.id = 'art-bench';
    this.root.hidden = true;
    this.body = document.createElement('div');
    this.labelEl = document.createElement('div');
    this.labelEl.className = 'ab-label';
    this.root.append(this.body, this.labelEl);
    document.body.appendChild(this.root);
    // The debug input overlay sits bottom right and would be in every shot.
    this.inputOverlay = document.getElementById('debug-input-overlay');
    if (this.inputOverlay) this.inputOverlay.style.display = 'none';
  }

  /** Removes everything drawn so far. The label stays (set it with `label`). */
  reset(): void {
    this.titleDestroy?.();
    this.titleDestroy = null;
    this.body.replaceChildren();
    this.root.hidden = true;
  }

  /** A short text in the top right corner so a reviewer knows which asset, view and look this is. */
  label(text: string): void {
    this.labelEl.textContent = text;
    this.root.hidden = false;
  }

  note(text: string): void {
    const n = el('div', 'ab-note', text);
    this.body.appendChild(n);
    this.root.hidden = false;
  }

  /**
   * HUD strip at the top left: the icon drawn by the real HUD chip builder (src/ui/hud/parts.ts) among its neighbours,
   * the real interact prompt beside it, plus a 4x zoom bottom right.
   */
  hud(focus: ImageRef, neighbors: ImageRef[]): void {
    const strip = el('div', 'ab-hud');
    const chips = [focus, ...neighbors.slice(0, 5)];
    chips.forEach((ref, i) => {
      const chip = hudChip(ref.url, i === 0 ? 'x3' : '1', { cls: i === 0 ? 'focus' : '', alt: ref.id, size: UI_SIZES.hudIcon });
      if (!ref.url) chip.prepend(img(ref, UI_SIZES.hudIcon, UI_SIZES.hudIcon));
      strip.append(chip);
    });
    strip.append(promptPill('E', 'Gnaw'));
    this.body.append(strip);
    const zoom = el('div', 'ab-zoom');
    zoom.append(img(focus, UI_SIZES.hudZoom, UI_SIZES.hudZoom), el('div', '', `zoom ${Math.round(UI_SIZES.hudZoom / UI_SIZES.hudIcon)}x`));
    this.body.append(zoom);
    this.root.hidden = false;
  }

  /** An inventory grid (5 columns) with the focus item highlighted, at slot size. */
  grid(title: string, focus: ImageRef, others: ImageRef[]): void {
    const panel = el('div', 'ab-panel');
    panel.style.left = '40px';
    panel.style.top = '120px';
    panel.append(el('h4', '', title));
    const g = el('div', 'ab-grid');
    g.style.gridTemplateColumns = `repeat(5, ${UI_SIZES.gridSlot}px)`;
    const all = [focus, ...others.filter((o) => o.id !== focus.id)].slice(0, 10);
    // Keep the focus item in a fixed, easy to find slot: the second.
    const order = all.length > 1 ? [all[1], all[0], ...all.slice(2)] : all;
    for (const ref of order) {
      if (!ref) continue;
      const slot = el('div', `ab-slot${ref.id === focus.id ? ' focus' : ''}`);
      slot.style.width = slot.style.height = `${UI_SIZES.gridSlot}px`;
      slot.append(img(ref, UI_SIZES.gridIcon, UI_SIZES.gridIcon));
      g.append(slot);
    }
    panel.append(g);
    this.body.append(panel);
    this.root.hidden = false;
  }

  /** A card with the icon (or portrait) on the left of the frame, so the 3D rat beside it can be compared. */
  card(ref: ImageRef, caption: string, size: number = UI_SIZES.wardrobeCard, tall = false): void {
    const c = el('div', 'ab-panel ab-card');
    c.style.left = '40px';
    c.style.top = '90px';
    c.append(img(ref, size, tall ? Math.round(size * 1.5) : size), el('p', '', caption));
    this.body.append(c);
    this.root.hidden = false;
  }

  /** The real subtitle box (src/ui/dialogue/subtitles.ts) showing one line spoken by `speaker`. */
  subtitle(speaker: string, portraitUrl: string | null, text: string): void {
    const box = createSubtitleBox(this.body, () => portraitUrl);
    box.show({ speaker, text }, 0, 1);
    this.root.hidden = false;
  }

  /** The real title screen (key art on the right, menu panel on the left). */
  title(keyart: ImageRef): void {
    const noInput = { onPress: () => () => undefined, lastDevice: 'keyboard', captureNext: () => () => undefined } as unknown as InputManager;
    const screen = createTitleScreen(this.body, {
      version: 'art bench',
      input: noInput,
      settings: { settings, input: noInput, capture: () => undefined },
      keyartUrl: keyart.url,
      onNewGame: () => undefined,
    });
    this.titleDestroy = () => screen.destroy();
    this.root.hidden = false;
  }

  /** A chapter card: the key art full bleed with a caption bar. */
  chapterCard(keyart: ImageRef, title: string, sub: string): void {
    // The same presentation as the title (src/ui/keyart.ts): cover, drift, vignette, grain.
    const bg = createKeyartView({ url: keyart.url, id: keyart.id, layout: 'card', className: 'ab-keyart' });
    const cap = el('div', 'ab-card-full');
    cap.append(el('i', '', sub), el('b', '', title));
    this.body.append(bg, cap);
    this.root.hidden = false;
  }

  /** Resolves when every image in the overlay has loaded (or failed), so the shot is not taken half drawn. */
  async ready(timeoutMs = 4000): Promise<void> {
    const imgs = [...this.root.querySelectorAll('img')] as HTMLImageElement[];
    const bgs = [...this.root.querySelectorAll<HTMLElement>('.ab-keyart, .sub-portrait, .menu-art')]
      .map((e) => /url\("(.+)"\)/.exec(e.style.backgroundImage)?.[1])
      .filter((u): u is string => !!u);
    const waits = [
      ...imgs.map((i) => (i.complete ? Promise.resolve() : new Promise<void>((r) => { i.onload = i.onerror = () => r(); }))),
      ...bgs.map((u) => new Promise<void>((r) => { const i = new Image(); i.onload = i.onerror = () => r(); i.src = u; })),
    ];
    await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, timeoutMs))]);
  }

  destroy(): void {
    this.reset();
    this.root.remove();
    this.style.remove();
    if (this.inputOverlay) this.inputOverlay.style.display = '';
  }
}

function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function img(ref: ImageRef, w: number, h: number): HTMLElement {
  if (!ref.url) {
    const missing = el('div', '', NO_FILE);
    missing.style.cssText = `width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;font-size:11px;text-align:center;color:#ff9e3d;border:1px dashed #ff9e3d`;
    return missing;
  }
  const i = document.createElement('img');
  i.src = ref.url;
  i.alt = ref.id;
  i.width = w;
  i.height = h;
  i.draggable = false;
  return i;
}
