/**
 * P4-013: the HUD tail meter (GAME.md "Chapter 3 systems", Tail a human): an eye with a green, amber and red band, under the
 * objective tracker while Haru tails someone. The band in play is lit and raised, the others dim; a word under it says why
 * (never colour alone: the three segments also differ in shape) and, while red, the seconds left before "Lost him".
 */
export interface TailHud {
  band: 'green' | 'amber' | 'red';
  why: string;
  dist: number;
  failIn: number | null;
  failed: 'lost' | 'seen' | null;
  paused: boolean;
}

/** The word under the bands. */
export function tailLabel(t: Pick<TailHud, 'why' | 'failed' | 'paused'>): string {
  if (t.failed === 'lost') return 'Lost him';
  if (t.failed === 'seen') return 'He saw you';
  if (t.paused) return 'He walks on';
  switch (t.why) {
    case 'ok':
      return 'Good distance';
    case 'far':
    case 'lost':
      return 'Too far';
    case 'close':
      return 'Too close';
    case 'unseen':
    case 'out_of_sight':
      return 'Lost sight';
    case 'in_view':
      return 'He sees you';
    default:
      return '';
  }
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

export interface TailMeterView {
  readonly el: HTMLElement;
  /** Draws `t` (null hides it) with its top at `top` px. */
  update(t: TailHud | null, top: number): void;
  describe(): { shown: boolean; band: string | null; label: string; count: string };
}

export function createTailMeter(iconUrl: string | null = null): TailMeterView {
  const el = div('hud-tail');
  el.hidden = true;
  el.setAttribute('role', 'img');
  // The eye: an almond lid, the iris in the band's colour, a dark pupil with a catchlight.
  const eye = svg('svg', { class: 'hud-tail-eye', viewBox: '0 0 64 40', width: '52', height: '33' });
  eye.append(
    svg('path', { class: 'lid', d: 'M3 20 Q32 -4 61 20 Q32 44 3 20 Z' }),
    svg('circle', { class: 'iris', cx: '32', cy: '20', r: '11' }),
    svg('circle', { class: 'pupil', cx: '32', cy: '20', r: '5' }),
    svg('circle', { class: 'glint', cx: '35.5', cy: '16.5', r: '1.8' }),
  );
  // P7-214: the delivered Tail icon (icon_tail_meter: paw prints toward a crosshair) takes the eye's place; the band's colour stays in the three segments.
  let badge: HTMLImageElement | null = null;
  if (iconUrl) {
    badge = document.createElement('img');
    badge.className = 'hud-tail-icon';
    badge.src = iconUrl;
    badge.alt = '';
    badge.width = 44;
    badge.height = 44;
    badge.draggable = false;
  }
  const body = div('hud-tail-body');
  const kicker = div('hud-tail-kicker', 'Tail');
  const bands = div('hud-tail-bands');
  const segs = (['green', 'amber', 'red'] as const).map((b) => {
    const s = div(`hud-tail-seg seg-${b}`);
    bands.append(s);
    return s;
  });
  const label = div('hud-tail-label');
  body.append(kicker, bands, label);
  const count = div('hud-tail-count');
  el.append(badge ?? eye, body, count);
  let shown: TailHud | null = null;
  let text = '';
  let countText = '';
  return {
    el,
    update(t, top) {
      shown = t;
      el.hidden = !t;
      if (!t) return;
      el.style.top = `${Math.round(top)}px`;
      const band = t.failed ? 'red' : t.band;
      el.dataset['band'] = band;
      el.classList.toggle('paused', t.paused);
      segs.forEach((s, i) => s.classList.toggle('on', ['green', 'amber', 'red'][i] === band));
      const l = tailLabel(t);
      if (l !== text) {
        text = l;
        label.textContent = l;
        el.setAttribute('aria-label', `Tail: ${l}`);
      }
      const c = t.failIn !== null && !t.failed ? String(Math.max(1, Math.ceil(t.failIn))) : '';
      if (c !== countText) {
        countText = c;
        count.textContent = c;
        count.hidden = c === '';
      }
    },
    describe() {
      return { shown: !!shown, band: shown ? (shown.failed ? 'red' : shown.band) : null, label: text, count: countText };
    },
  };
}
