import { el } from '../menu/dom';
import { bossSegments } from '../../actors/boss/gonzoHealth';
import { ratOverlaps, type HudItemRect, type Rect } from './layout';

/**
 * P5-025 the boss bar (GAME.md "Chapter 4 systems", Boss: Gonzo): a wide bar at the top middle, shown only in a boss fight
 * (`RegionRuntime.bossHud`): the boss's name in English and Japanese (the Japanese from the signage word list, or none),
 * and his health in segments (3 for Gonzo), emptied right to left. A hit leaves a pale trail that drains after it; a
 * stunned boss pulses the frame. In the HUD style: the dark panel, the cyan edge, the red corner tick.
 *
 * Placement: centred under the top edge between the objective card (left) and the status chips (right); narrower when they
 * leave less room, and below the objective card when even the narrow bar does not fit. Never over the rat: a rat under it
 * fades it (`away`).
 */
export interface BossHud {
  id: string;
  name: string;
  /** The Japanese name (a word list entry), or null. */
  ja: string | null;
  /** P6-028: what the bar measures, shown beside the name (Shiro's will); none: health, not shown. */
  label?: string;
  bars: number;
  perBar: number;
  ticks: number;
  stunned: boolean;
  /** P5-029: where he stands (feet, facing, body scale): his screen box, which the HUD never covers. */
  feet?: [number, number, number];
  yaw?: number;
  scale?: number;
}

export const BOSS_BAR = { maxW: 520, minW: 300, phoneMinW: 240, top: 16, gap: 14, trailHold: 0.35, trailDrain: 0.6 } as const;

/** Where the bar goes (CSS px): centred, between `left` (the objective card's right edge) and `right` (the status chips' left edge). */
export function bossBarBox(w: number, left: number, right: number, below: number, minW: number = BOSS_BAR.minW, sideSpan = false): { x: number; y: number; w: number; under: boolean } {
  const half = Math.min(w / 2 - left - BOSS_BAR.gap, right - w / 2 - BOSS_BAR.gap);
  const width = Math.min(BOSS_BAR.maxW, Math.floor(half * 2));
  if (width >= minW) return { x: Math.round((w - width) / 2), y: BOSS_BAR.top, w: width, under: false };
  // P7-347 (a phone): not enough room to centre it, but the gap between card and chips is wide enough: the bar fills that gap.
  const span = right - left - 2 * BOSS_BAR.gap;
  if (sideSpan && span >= minW) return { x: Math.round(left + BOSS_BAR.gap), y: BOSS_BAR.top, w: Math.floor(Math.min(BOSS_BAR.maxW, span)), under: false };
  // No room beside the card: under it, as wide as fits.
  const ww = Math.max(220, Math.min(BOSS_BAR.maxW, w - 32));
  return { x: Math.round((w - ww) / 2), y: Math.round(below + 10), w: ww, under: true };
}

export interface BossBarFrame {
  w: number;
  h: number;
  ratRect: Rect | null;
  /** P5-029: the boss's own screen box (the bar fades away off him too, as off the rat), or null. */
  bossRect?: Rect | null;
  /** The objective card's box and the status chips' box now (null when not shown). */
  card: Rect | null;
  status: Rect | null;
  /** P7-347: a phone: the bar may be as narrow as `BOSS_BAR.phoneMinW` before it drops under the objective card. */
  phone?: boolean;
  /** P7-347: a top edge for the bar (under the chips that sit left of the touch fight strip); only when it is not under the card. */
  topY?: number;
  /** Seconds of this frame (the trail drains on it). */
  dt: number;
}

export interface BossBarView {
  readonly root: HTMLElement;
  update(b: BossHud | null, f: BossBarFrame): void;
  rects(): HudItemRect[];
  describe(): Record<string, unknown> | null;
  destroy(): void;
}

export function createBossBar(parent: HTMLElement): BossBarView {
  const root = el('div', 'hud-boss');
  root.hidden = true;
  root.setAttribute('role', 'group');
  const head = el('div', 'hud-boss-head');
  const ja = el('span', 'hud-boss-ja');
  const name = el('span', 'hud-boss-name');
  const sub = el('span', 'hud-boss-sub');
  sub.hidden = true;
  const tag = el('span', 'hud-boss-tag', 'Stunned');
  tag.hidden = true;
  head.append(ja, name, sub, tag);
  const bar = el('div', 'hud-boss-bar');
  root.append(head, bar);
  parent.append(root);
  let segs: Array<{ box: HTMLElement; fill: HTMLElement; trail: HTMLElement; trailK: number; hold: number; last: number }> = [];
  let shown: { id: string; ticks: number; segments: number[]; trail: number[]; box: [number, number, number, number]; away: boolean; under: boolean; name: string; ja: string | null; stunned: boolean; label: string | null } | null = null;
  let lastId = '';

  function build(n: number): void {
    bar.replaceChildren();
    segs = [];
    for (let i = 0; i < n; i++) {
      const box = el('div', 'hud-boss-seg');
      const trail = el('i', 'hud-boss-trail');
      const fill = el('i', 'hud-boss-fill');
      box.append(trail, fill);
      bar.append(box);
      segs.push({ box, fill, trail, trailK: 1, hold: 0, last: 1 });
    }
  }

  function update(b: BossHud | null, f: BossBarFrame): void {
    if (!b) {
      root.hidden = true;
      shown = null;
      return;
    }
    if (b.id !== lastId || segs.length !== b.bars) {
      lastId = b.id;
      build(b.bars);
      name.textContent = b.name;
      ja.textContent = b.ja ?? '';
      ja.hidden = !b.ja;
      sub.textContent = b.label ?? '';
      sub.hidden = !b.label;
      root.setAttribute('aria-label', `${b.name} ${(b.label ?? 'health').toLowerCase()}`);
      for (const s of segs) {
        s.trailK = 1;
        s.last = 1;
      }
    }
    root.hidden = false;
    const fills = bossSegments(b.ticks, b.bars, b.perBar).map((s) => s.fill);
    segs.forEach((s, i) => {
      const k = fills[i] ?? 0;
      s.fill.style.transform = `scaleX(${k.toFixed(4)})`;
      s.box.classList.toggle('empty', k <= 0);
      // The pale trail holds a moment after a hit (a new loss restarts the hold), then drains to the fill.
      if (k > s.trailK) s.trailK = k;
      if (k < s.last - 1e-4) s.hold = BOSS_BAR.trailHold;
      else s.hold = Math.max(0, s.hold - f.dt);
      if (s.hold <= 0 && s.trailK > k) s.trailK = Math.max(k, s.trailK - f.dt / BOSS_BAR.trailDrain);
      s.last = k;
      s.trail.style.transform = `scaleX(${s.trailK.toFixed(4)})`;
    });
    tag.hidden = !b.stunned;
    root.classList.toggle('stunned', b.stunned);
    // Place it between the objective card and the status chips.
    const left = f.card ? f.card.x1 : 0;
    const right = f.status ? f.status.x0 : f.w;
    const box = bossBarBox(f.w, left, right, f.card ? f.card.y1 : 0, f.phone ? BOSS_BAR.phoneMinW : BOSS_BAR.minW, f.phone === true);
    root.style.left = `${box.x}px`;
    if (!box.under && f.topY !== undefined) box.y = Math.round(f.topY);
    root.style.top = `${box.y}px`;
    root.style.width = `${box.w}px`;
    const r = root.getBoundingClientRect();
    const rect: Rect = { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
    const away = [f.ratRect, f.bossRect ?? null].some((q) => q !== null && ratOverlaps(q, [{ name: 'boss', rect }]).length > 0);
    root.classList.toggle('away', away);
    shown = { id: b.id, ticks: b.ticks, segments: fills.map((x) => Number(x.toFixed(3))), trail: segs.map((s) => Number(s.trailK.toFixed(3))), box: [Math.round(rect.x0), Math.round(rect.y0), Math.round(rect.x1), Math.round(rect.y1)], away, under: box.under, name: b.name, ja: b.ja, stunned: b.stunned, label: b.label ?? null };
  }

  return {
    root,
    update,
    rects() {
      if (root.hidden || !shown || shown.away) return [];
      const r = root.getBoundingClientRect();
      return [{ name: 'boss', rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom } }];
    },
    describe() {
      return shown ? { ...shown, segments: [...shown.segments], trail: [...shown.trail] } : null;
    },
    destroy() {
      root.remove();
    },
  };
}
