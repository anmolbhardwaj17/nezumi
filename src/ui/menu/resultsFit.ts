/**
 * P7-422 / P7-411: how the results screen lays itself out for the window and the Text size. Pure: the screen measures, this
 * decides. Sizes are drawn pixels; `k` is the UI text scale (1, 1.25, 1.5; the menu panel and the cards zoom by it).
 *
 * - `stack`: an upright, narrow window with cards: the cards go under the panel (the shell scrolls to them) instead of
 *   squeezing the panel to a strip beside them.
 * - `compact`: the four buttons two to a line (each still 44 px drawn) and tighter padding, same type: when the full layout
 *   does not fit its panel (measured) or the window is short.
 * - `short`: compact plus smaller type and grade (the phone layout): on a short window (440 px of layout height or less once
 *   zoomed) or when compact still does not fit (measured).
 * - `tightCards`: the cards drop their second lines and shrink the turning Haru's stage when the column cannot hold them.
 */
export interface ResultsFitInput {
  w: number;
  h: number;
  k: number;
  cards: number;
}

/** Layout height (drawn px / k) at or under which the results take the short layout without measuring (a phone on its side). */
export const RESULTS_SHORT_H = 440;
/** Layout width (drawn px / k) under which an upright window stacks the cards under the panel. */
export const RESULTS_STACK_W = 700;

export function resultsStack(i: ResultsFitInput): boolean {
  const k = i.k > 0 ? i.k : 1;
  return i.cards > 0 && i.w < i.h && i.w / k < RESULTS_STACK_W;
}

/** The window alone asks for the short layout (no measuring needed). */
export function resultsShort(i: ResultsFitInput): boolean {
  const k = i.k > 0 ? i.k : 1;
  return i.h / k <= RESULTS_SHORT_H;
}

/**
 * The layout level from what was measured: 0 full, 1 compact, 2 short. `fullOverflows` / `compactOverflows`: that layout's
 * rows or buttons did not fit the panel (null: not measured).
 */
export function resultsLevel(i: ResultsFitInput, fullOverflows: boolean | null, compactOverflows: boolean | null): 0 | 1 | 2 {
  if (resultsShort(i)) return 2;
  if (!fullOverflows) return 0;
  return compactOverflows ? 2 : 1;
}

/** The UI text scale from the root's `data-ui-text` (P7-196; absent = 100). */
export function textScaleOf(root: { dataset: DOMStringMap }): number {
  const v = Number(root.dataset['uiText'] ?? 100);
  return Number.isFinite(v) && v > 0 ? v / 100 : 1;
}
