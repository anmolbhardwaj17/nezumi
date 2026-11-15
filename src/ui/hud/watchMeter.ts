import type { Vec3Tuple } from '../../core/events';
import type { CountWhy } from '../../actors/ai/guard';

/**
 * P5-074: the HUD watch meter (M11's bagman, any man counting money on his seat, `GuardSeat.count`): while Haru is near him it
 * says where his eyes are. Head down counting (green, a shut eye, "Sneak in now") or up (amber for his own glance, red when a
 * noise or a sight of the rat stirred him), with a word for why (never colour alone: the eye is shut or open and the label
 * names it), a bar of the time left in that state and its seconds ("4" over "s left").
 * P7-294: the eye opens and shuts with his head (a slit as he stirs before a glance: amber "About to look up"), and a ring round
 * it drains to the next change, in place of the bar.
 */
export interface WatchHud {
  id: string;
  /** His eyes on the cash (`down`) or up. */
  phase: 'down' | 'up';
  /** Why he is up (null while he counts). */
  why: CountWhy;
  /** Seconds until he looks up (counting) or back down (up). */
  left: number;
  /**
   * P7-294: how open the eye icon is (0 shut .. 1 wide), the world's head lift: it starts to open as he stirs before a glance
   * (`stir`) and shuts as his head goes back down to the cash.
   */
  open: number;
  /** P7-294: the stir before his own glance (he stops counting, a breath, a cough): his head is still down but not for long. */
  stir: boolean;
}

/** The part of a guard snapshot the meter reads. */
export interface WatchSource {
  id: string;
  pos: Vec3Tuple;
  counting?: { eyesDown: boolean; why: CountWhy; left: number; lift?: number } | null;
  /** P7-294: his scan's phase and beat (`GuardInfo.scan`). */
  scan?: { phase: string; beat: number } | null;
  away?: boolean;
  ambient?: boolean;
}

/** P7-294: how far the eye icon opens as he stirs before a glance (a slit: his head is still down). */
export const STIR_OPEN = 0.3;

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
    const stir = down && g.scan?.phase === 'beat';
    const lift = Math.min(1, Math.max(0, c.lift ?? (down ? 0 : 1)));
    // Shut while he counts, a slit as he stirs, as wide as his head is lifted; never shut while his head is up.
    const open = down ? Math.max(lift, STIR_OPEN * Math.min(1, Math.max(0, g.scan?.beat ?? 0))) : Math.max(0.35, lift);
    best = { id: g.id, phase: down ? 'down' : 'up', why: down ? null : (c.why ?? 'glance'), left: Math.max(0, c.left), open: Number(open.toFixed(3)), stir };
  }
  return best;
}

/** The band colour: green while he counts, amber for his own glance, red when Haru stirred him. */
export const watchBand = (w: Pick<WatchHud, 'phase' | 'why'> & { stir?: boolean }): 'green' | 'amber' | 'red' => (w.phase === 'down' ? (w.stir ? 'amber' : 'green') : w.why === 'glance' ? 'amber' : 'red');

/** The words: what his eyes do, and what to do about it. */
export function watchLabel(w: Pick<WatchHud, 'phase' | 'why'> & { stir?: boolean }): { label: string; sub: string } {
  if (w.phase === 'down' && w.stir) return { label: 'About to look up', sub: 'Get still' };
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
  describe(): { shown: boolean; id: string | null; phase: string | null; why: string | null; band: string | null; label: string; sub: string; count: string; bar: number; open: number; ring: number; stir: boolean };
}

/** P7-294: the countdown ring round the eye (SVG units in a 64 square): its radius and circumference. */
const RING_R = 29;
const RING_C = 2 * Math.PI * RING_R;

export function createWatchMeter(eyeUrl: string | null = null): WatchMeterView {
  const el = div('hud-watch');
  el.hidden = true;
  el.setAttribute('role', 'img');
  // P7-294: the eye in a countdown ring. The eye opens as wide as his head is lifted (a slit as he stirs before a glance) and
  // shuts as he looks back down to the cash; the ring drains to the next change (his glance, or his head going down).
  const eye = svg('svg', { class: 'hud-watch-eye', viewBox: '0 0 64 64', width: '56', height: '56' });
  const track = svg('circle', { class: 'ring-track', cx: '32', cy: '32', r: String(RING_R) });
  const ring = svg('circle', { class: 'ring', cx: '32', cy: '32', r: String(RING_R), 'stroke-dasharray': RING_C.toFixed(2), 'stroke-dashoffset': '0', transform: 'rotate(-90 32 32)' });
  // The open eye, squashed toward its middle line as it shuts (the lids close on the iris).
  const openWrap = svg('g', { class: 'open-wrap' });
  const open = svg('g', { class: 'open' });
  if (eyeUrl) {
    // P7-214: the delivered watchful eye (icon_eye_detect) is the open eye; the shut eye stays drawn.
    open.append(svg('image', { href: eyeUrl, x: '9', y: '15', width: '46', height: '34', preserveAspectRatio: 'xMidYMid meet' }));
  } else {
    open.append(
      svg('path', { class: 'lid', d: 'M9 32 Q32 13 55 32 Q32 51 9 32 Z' }),
      svg('circle', { class: 'iris', cx: '32', cy: '32', r: '8.5' }),
      svg('circle', { class: 'pupil', cx: '32', cy: '32', r: '4' }),
      svg('circle', { class: 'glint', cx: '34.8', cy: '29.2', r: '1.5' }),
    );
  }
  openWrap.append(open);
  const shut = svg('g', { class: 'shut' });
  shut.append(svg('path', { class: 'lidline', d: 'M11 29 Q32 43 53 29' }), svg('path', { class: 'lash', d: 'M19.5 35 L16.5 41 M27 37.6 L25.5 44 M37 37.6 L38.5 44 M44.5 35 L47.5 41' }));
  eye.append(track, ring, openWrap, shut);
  const body = div('hud-watch-body');
  const kicker = div('hud-watch-kicker', 'His eyes');
  const label = div('hud-watch-label');
  const sub = div('hud-watch-sub');
  body.append(kicker, label, sub);
  // The seconds left in this state, with its unit under it (P5-075: a bare number read as a score).
  const countBox = div('hud-watch-countbox');
  const count = div('hud-watch-count');
  countBox.append(count, div('hud-watch-unit', 's left'));
  el.append(eye, body, countBox);
  let shown: WatchHud | null = null;
  let key = '';
  let span = 1;
  let bar = 0;
  // -1: nothing drawn yet (the first update always sets the eye).
  let openNow = -1;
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
      // The ring's full turn is the time left when this state began (it drains to the change); the stir before a glance is
      // part of the counting state, so the ring runs on through it.
      const k = `${w.id}:${w.phase}:${w.why ?? ''}`;
      if (k !== key) {
        key = k;
        span = Math.max(0.5, w.left);
      }
      const band = watchBand(w);
      if (el.dataset['band'] !== band) el.dataset['band'] = band;
      if (el.dataset['phase'] !== w.phase) el.dataset['phase'] = w.phase;
      const nw = watchLabel(w);
      if (nw.label !== words.label || nw.sub !== words.sub) {
        words = nw;
        label.textContent = words.label;
        sub.textContent = words.sub;
        el.setAttribute('aria-label', `${words.label}. ${words.sub}`);
      }
      span = Math.max(span, w.left);
      bar = Math.min(1, Math.max(0, w.left / span));
      ring.setAttribute('stroke-dashoffset', (RING_C * (1 - bar)).toFixed(2));
      const o = Math.min(1, Math.max(0, w.open));
      if (openNow < 0 || Math.abs(o - openNow) > 0.004 || (o === 0) !== (openNow === 0)) {
        openNow = o;
        // The lids close toward the eye's middle line (y 32): squashed, and gone under a slit.
        const sy = Math.max(0.06, o);
        openWrap.setAttribute('transform', `translate(0 ${(32 * (1 - sy)).toFixed(2)}) scale(1 ${sy.toFixed(3)})`);
        openWrap.setAttribute('opacity', (o < 0.04 ? 0 : Math.min(1, 0.35 + o)).toFixed(2));
        shut.setAttribute('opacity', Math.max(0, 1 - o / 0.45).toFixed(2));
      }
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
        open: Number(Math.max(0, openNow).toFixed(2)),
        ring: Number(bar.toFixed(2)),
        stir: shown?.stir ?? false,
      };
    },
  };
}
