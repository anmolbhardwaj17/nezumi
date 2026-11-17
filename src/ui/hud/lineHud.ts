import { el } from '../menu/dom';
import { renderPromptText } from '../glyphs/draw';
import type { GlyphSource } from '../glyphs/context';
import { promptTextLabel } from '../glyphs/promptText';
import { ratOverlaps, type HudItemRect, type Rect } from './layout';

/**
 * P7-172 (Anmol 2026-11-10 playtest: on the M18 roof hook he did not know how to go up or down the cord, or let go): the
 * line strip, bottom right where the fight strip sits (never both: a fight wins), while Haru hangs on a swing cord or a
 * Thread-Line hook (Pump, Up, Down, Let go) or rides a zip line (Drop off), each with the device's real glyph. It sits above
 * a subtitle box that reaches its corner, as the fight strip does, and keeps off the rat: a rat swinging into the bottom
 * right corner sends it up top on the right (under the status chips), then to the bottom left over the light gem; only a rat
 * in all three fades it out.
 */
export type LineHudMode = 'swing' | 'zip';

export interface LineRow {
  id: string;
  /** Prompt text with `{action}` glyph tokens. */
  text: string;
  sub: string;
}

/** The strip's rows for each mode (P2-063 swing: the stick pumps, sprint climbs, sneak goes down; jump lets go). */
export const LINE_ROWS: Readonly<Record<LineHudMode, readonly LineRow[]>> = {
  swing: [
    { id: 'pump', text: '{move} Pump', sub: 'push the way you swing' },
    { id: 'up', text: 'Hold {sprint} Up', sub: 'climb the line' },
    { id: 'down', text: 'Hold {sneak} Down', sub: 'at the bottom you drop' },
    { id: 'release', text: '{jump} Let go', sub: 'over where you want to land' },
  ],
  zip: [{ id: 'release', text: '{jump} Drop off', sub: 'or ride to the end' }],
};

export const LINE_KICKER: Readonly<Record<LineHudMode, string>> = { swing: 'On the line', zip: 'Zip line' };

/** The strip's mode for a player mode (`PlayerMode`), or null when it is off. */
export function lineHudMode(mode: string | null | undefined): LineHudMode | null {
  return mode === 'swing' || mode === 'zip' ? mode : null;
}

export interface LineHudFrame {
  w: number;
  h: number;
  ratRect: Rect | null;
  /** The player's mode now (`PlayerSnapshot.mode`). */
  mode: string | null;
  /** The fight strip is up (it owns the corner). */
  fight: boolean;
  /** Where the strip goes up top on the right (px from the top: under the status chips) when the rat is in its corner. */
  top: number;
  /** Where it goes on the left (px from the bottom: over the light gem) when the rat is in both spots on the right. */
  leftBottom: number;
  /** HUD panels a spot must also keep off (the objective card). The world marker slides past the strip on its own. */
  keepOff?: readonly Rect[];
}

/** The strip's spots, tried in this order. */
type LineSpot = 'corner' | 'top' | 'left';
const SPOTS: readonly LineSpot[] = ['corner', 'top', 'left'];
const LEFT_X = 18;

export interface LineHud {
  readonly root: HTMLElement;
  update(fr: LineHudFrame): void;
  hide(): void;
  rects(): HudItemRect[];
  describe(): Record<string, unknown> | null;
  destroy(): void;
}

export function createLineHud(parent: HTMLElement, glyphs: GlyphSource): LineHud {
  const root = el('div', 'hud-fight hud-line');
  root.hidden = true;
  const kicker = el('div', 'hud-fight-kicker');
  root.append(kicker);
  parent.append(root);
  let shownMode: LineHudMode | null = null;
  let drawn = '';
  let away = false;
  let spot: LineSpot = 'corner';
  let labels: Array<{ id: string; label: string; sub: string }> = [];

  const boxOf = (e: HTMLElement): Rect => {
    const r = e.getBoundingClientRect();
    return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
  };

  function draw(mode: LineHudMode): void {
    const key = `${mode}|${glyphs.promptKey}`;
    if (drawn === key) return;
    drawn = key;
    const b = glyphs.getBindings();
    for (const row of Array.from(root.querySelectorAll('.hud-fight-row'))) row.remove();
    kicker.textContent = LINE_KICKER[mode];
    labels = [];
    for (const r of LINE_ROWS[mode]) {
      const row = el('div', 'hud-fight-row');
      row.dataset['row'] = r.id;
      const keyEl = el('div', 'hud-fight-key');
      renderPromptText(keyEl, r.text, b, glyphs.promptDevice, glyphs.padFamily, 26);
      row.append(keyEl, el('div', 'hud-fight-sub', r.sub));
      root.append(row);
      labels.push({ id: r.id, label: promptTextLabel(r.text, b, glyphs.promptDevice, glyphs.padFamily), sub: r.sub });
    }
  }

  function update(fr: LineHudFrame): void {
    const mode = fr.fight ? null : lineHudMode(fr.mode);
    shownMode = mode;
    root.hidden = mode === null;
    if (!mode) {
      away = false;
      return;
    }
    draw(mode);
    // The spots in order: bottom right (the fight strip's corner), up top on the right under the status chips, bottom left
    // over the light gem. Each sits above a subtitle box that reaches it; the first one off the rat wins.
    const sub = document.querySelector('.subtitle-box') as HTMLElement | null;
    const subBox = sub && !sub.hidden && sub.offsetParent !== null ? sub.getBoundingClientRect() : null;
    const place = (s: LineSpot): void => {
      root.style.left = s === 'left' ? `${LEFT_X}px` : '';
      root.style.right = s === 'left' ? 'auto' : '';
      root.style.top = s === 'top' ? `${Math.round(fr.top)}px` : '';
      root.style.bottom = s === 'top' ? 'auto' : s === 'left' ? `${Math.round(fr.leftBottom)}px` : '';
      // P7-338: the strip is scaled (`--hud-k`) about the corner it is pinned to, so its edge stays where it is placed.
      root.style.transformOrigin = s === 'left' ? 'left bottom' : s === 'top' ? 'right top' : '';
      // The touch layout pins the corner to the top right (`body.touch-mode .hud-fight`, `bottom: auto`): the scale then grows down from the top.
      if (s === 'corner' && document.body.classList.contains('touch-mode')) root.style.transformOrigin = 'right top';
      if (s === 'top' || !subBox || subBox.width <= 0) return;
      const r = boxOf(root);
      if (r.x0 < subBox.right + 8 && r.x1 > subBox.left - 8 && r.y1 > subBox.top - 8) root.style.bottom = `${Math.round(Math.max(fr.h - subBox.top + 10, s === 'left' ? fr.leftBottom : 0))}px`;
    };
    const onRat = (): boolean => fr.ratRect !== null && ratOverlaps(fr.ratRect, [{ name: 'line', rect: boxOf(root) }]).length > 0;
    const hits = (q: Rect): boolean => {
      const r = boxOf(root);
      return r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0;
    };
    const items: Rect[] = [...(fr.keepOff ?? []), ...(subBox && subBox.width > 0 ? [{ x0: subBox.left, y0: subBox.top, x1: subBox.right, y1: subBox.bottom }] : [])];
    // Each spot as it is, then moved just past an item it would cover (above it, or under it up top).
    const cands: Array<{ s: LineSpot; at?: number }> = [];
    for (const s of SPOTS) {
      cands.push({ s });
      for (const q of fr.keepOff ?? []) cands.push({ s, at: s === 'top' ? q.y1 + 8 : fr.h - q.y0 + 8 });
    }
    const put = (c: { s: LineSpot; at?: number }): void => {
      place(c.s);
      if (c.at === undefined) return;
      if (c.s === 'top') root.style.top = `${Math.round(c.at)}px`;
      else {
        root.style.bottom = `${Math.round(c.at)}px`;
        root.style.top = 'auto';
      }
    };
    const inFrame = (): boolean => {
      const r = boxOf(root);
      return r.y0 >= 0 && r.y1 <= fr.h;
    };
    // The first place clear of the rat, the other items and in the frame; failing that the first spot clear of the rat.
    const clearAt = (c: { s: LineSpot; at?: number }, strict: boolean): boolean => {
      if (!strict && c.at !== undefined) return false;
      put(c);
      return !onRat() && (!strict || (inFrame() && !items.some(hits)));
    };
    const best = cands.find((c) => clearAt(c, true)) ?? cands.find((c) => clearAt(c, false));
    spot = best?.s ?? 'corner';
    put(best ?? { s: 'corner' });
    away = onRat();
    if (away) {
      spot = 'corner';
      place('corner');
    }
    root.classList.toggle('away', away);
  }

  return {
    root,
    update,
    hide() {
      root.hidden = true;
      shownMode = null;
      away = false;
    },
    rects() {
      return root.hidden || away ? [] : [{ name: 'line', rect: boxOf(root) }];
    },
    describe() {
      return shownMode ? { mode: shownMode, kicker: kicker.textContent, away, spot, rows: labels.map((l) => ({ ...l })) } : null;
    },
    destroy() {
      root.remove();
    },
  };
}
