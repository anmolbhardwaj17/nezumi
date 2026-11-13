import type { Vec3Tuple } from '../../core/events';
import type { CountWhy } from '../../actors/ai/guard';

/**
 * P5-074: the HUD watch meter (M11's bagman, any man counting money on his seat, `GuardSeat.count`): while Haru is near him it
 * says where his eyes are. Head down counting (green, a shut eye, "Sneak in now") or up (amber for his own glance, red when a
 * noise or a sight of the rat stirred him), with a word for why (never colour alone: the eye is shut or open and the label
 * names it), a bar of the time left in that state and its seconds ("4" over "s left").
 */
export interface WatchHud {
  id: string;
  /** His eyes on the cash (`down`) or up. */
  phase: 'down' | 'up';
  /** Why he is up (null while he counts). */
  why: CountWhy;
  /** Seconds until he looks up (counting) or back down (up). */
  left: number;
}

/** The part of a guard snapshot the meter reads. */
export interface WatchSource {
  id: string;
  pos: Vec3Tuple;
  counting?: { eyesDown: boolean; why: CountWhy; left: number } | null;
  away?: boolean;
  ambient?: boolean;
}

/** How near (m, flat and up or down) a counting man must be for the meter to show. */
export const WATCH_RANGE = 3.6;

/** The meter for the nearest counting man within `range` of the rat's feet, or null. */
export function watchHud(ais: readonly WatchSource[], feet: Vec3Tuple | null, range = WATCH_RANGE): WatchHud | null {
  if (!feet) return null;
  let best: WatchHud | null = null;
  let bestD = Infinity;
  for (const g of ais) {
    const c = g.counting;
    if (!c || g.away || g.ambient) continue;
    const d = Math.hypot(g.pos[0] - feet[0], g.pos[2] - feet[2]);
    if (d > range || Math.abs(g.pos[1] - feet[1]) > range || d >= bestD) continue;
    bestD = d;
    const down = c.eyesDown && c.why === null;
    best = { id: g.id, phase: down ? 'down' : 'up', why: down ? null : (c.why ?? 'glance'), left: Math.max(0, c.left) };
  }
  return best;
}

/** The band colour: green while he counts, amber for his own glance, red when Haru stirred him. */
export const watchBand = (w: Pick<WatchHud, 'phase' | 'why'>): 'green' | 'amber' | 'red' => (w.phase === 'down' ? 'green' : w.why === 'glance' ? 'amber' : 'red');

/** The words: what his eyes do, and what to do about it. */
export function watchLabel(w: Pick<WatchHud, 'phase' | 'why'>): { label: string; sub: string } {
  if (w.phase === 'down') return { label: 'Head down, counting', sub: 'Sneak in now' };
  if (w.why === 'heard') return { label: 'He heard you', sub: 'Too loud. Sneak' };
  if (w.why === 'seen') return { label: 'He saw you', sub: 'Get out of his sight' };
  return { label: 'Looking up', sub: 'Stay still. Wait' };
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const div = (cls: string, text = ''): HTMLDivElement => {
  const e = document.createElement('div');
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export interface WatchMeterView {
  readonly el: HTMLElement;
  /** Draws `w` (null hides it) with its top at `top` px. */
  update(w: WatchHud | null, top: number): void;
  describe(): { shown: boolean; id: string | null; phase: string | null; why: string | null; band: string | null; label: string; sub: string; count: string; bar: number };
}

export function createWatchMeter(eyeUrl: string | null = null): WatchMeterView {
  const el = div('hud-watch');
  el.hidden = true;
  el.setAttribute('role', 'img');
  // The eye: open (an almond, the iris in the band's colour) when he looks up; shut (a lowered lid, lashes down) while he counts.
  const eye = svg('svg', { class: 'hud-watch-eye', viewBox: '0 0 64 40', width: '52', height: '33' });
  const open = svg('g', { class: 'open' });
  if (eyeUrl) {
    // P7-214: the delivered watchful eye (icon_eye_detect) is the open eye; the shut eye stays drawn.
    const img = svg('image', { href: eyeUrl, x: '4', y: '-2', width: '56', height: '44', preserveAspectRatio: 'xMidYMid meet' });
    open.append(img);
  } else {
    open.append(
      svg('path', { class: 'lid', d: 'M3 20 Q32 -4 61 20 Q32 44 3 20 Z' }),
      svg('circle', { class: 'iris', cx: '32', cy: '20', r: '11' }),
      svg('circle', { class: 'pupil', cx: '32', cy: '20', r: '5' }),
      svg('circle', { class: 'glint', cx: '35.5', cy: '16.5', r: '1.8' }),
    );
  }
  const shut = svg('g', { class: 'shut' });
  shut.append(
    svg('path', { class: 'lidline', d: 'M5 16 Q32 34 59 16' }),
    svg('path', { class: 'lash', d: 'M16 24 L12 32 M25 27.5 L23 36 M39 27.5 L41 36 M48 24 L52 32' }),
  );
  eye.append(open, shut);
  const body = div('hud-watch-body');
  const kicker = div('hud-watch-kicker', 'His eyes');
  const label = div('hud-watch-label');
  const sub = div('hud-watch-sub');
  const track = div('hud-watch-track');
  const fill = div('hud-watch-fill');
  track.append(fill);
  body.append(kicker, label, track, sub);
  // The seconds left in this state, with its unit under it (P5-075: a bare number read as a score).
  const countBox = div('hud-watch-countbox');
  const count = div('hud-watch-count');
  countBox.append(count, div('hud-watch-unit', 's left'));
  el.append(eye, body, countBox);
  let shown: WatchHud | null = null;
  let key = '';
  let span = 1;
  let bar = 0;
  let words = { label: '', sub: '' };
  let countText = '';
  return {
    el,
    update(w, top) {
      shown = w;
      el.hidden = !w;
      if (!w) {
        key = '';
        return;
      }
      el.style.top = `${Math.round(top)}px`;
      // The bar's full length is the time left when this state began (it drains to the change).
      const k = `${w.id}:${w.phase}:${w.why ?? ''}`;
      if (k !== key) {
        key = k;
        span = Math.max(0.5, w.left);
        const band = watchBand(w);
        el.dataset['band'] = band;
        el.dataset['phase'] = w.phase;
        words = watchLabel(w);
        label.textContent = words.label;
        sub.textContent = words.sub;
        el.setAttribute('aria-label', `${words.label}. ${words.sub}`);
      }
      span = Math.max(span, w.left);
      bar = Math.min(1, Math.max(0, w.left / span));
      fill.style.transform = `scaleX(${bar.toFixed(3)})`;
      const c = String(Math.max(0, Math.ceil(w.left - 0.05)));
      if (c !== countText) {
        countText = c;
        count.textContent = c;
      }
    },
    describe() {
      return {
        shown: !!shown,
        id: shown?.id ?? null,
        phase: shown?.phase ?? null,
        why: shown?.why ?? null,
        band: shown ? watchBand(shown) : null,
        label: shown ? words.label : '',
        sub: shown ? words.sub : '',
        count: shown ? countText : '',
        bar: Number(bar.toFixed(2)),
      };
    },
  };
}
