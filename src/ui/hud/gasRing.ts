import { GAS_CYCLE, GAS_PERIOD, GAS_PHASES, GAS_PHASE_START, type GasPhase, type GasRingHud } from '../../systems/gasCycle';
import { iconImg } from '../menu/dom';

/**
 * P6-014: the HUD gas cycle ring (GAME.md "Chapter 5 systems": Gas cycle). While Haru is within 3 m of a gas chamber it shows
 * the chamber's whole cycle as a ring of five arcs (safe green, warning amber, fill and gas red, clear amber) with a marker
 * at where the cycle is now, the chamber icon (`icon_gas_cycle_timer`, a drawn cloud until the art arrives) in the middle,
 * words for what to do (never colour alone) and the seconds to the gas (safe, warning) or to the clear (fill, gas, clear).
 */

/** The band colour of a phase. */
export const gasBand = (p: GasPhase): 'green' | 'amber' | 'red' => (p === 'safe' ? 'green' : p === 'warning' || p === 'clear' ? 'amber' : 'red');

/** The words: what the chamber does, what to do, and what the count counts to. */
export function gasWords(p: GasPhase): { label: string; sub: string; unit: string } {
  if (p === 'safe') return { label: 'Clear', sub: 'Cross now', unit: 's to gas' };
  if (p === 'warning') return { label: 'Gas coming', sub: 'Get out', unit: 's to gas' };
  if (p === 'clear') return { label: 'Clearing', sub: 'Wait', unit: 's to clear' };
  return { label: 'Gas', sub: 'Hold back', unit: 's to clear' };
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

/** Ring size (CSS px) and radius in its 64 unit box. */
export const GAS_RING_PX = 58;
const R = 25;
const CIRC = 2 * Math.PI * R;
/** A small gap (units of the circle) between the arcs. */
const GAP = 1.6;

export interface GasRingView {
  readonly el: HTMLElement;
  /** Draws `g` (null hides it) with its top at `top` px. */
  update(g: GasRingHud | null, top: number): void;
  describe(): { shown: boolean; id: string | null; phase: string | null; band: string | null; label: string; sub: string; count: string; unit: string; marker: number; icon: boolean };
}

export function createGasRing(iconUrl: string | null): GasRingView {
  const el = div('hud-gas');
  el.hidden = true;
  el.setAttribute('role', 'img');
  const ringBox = div('hud-gas-ringbox');
  const ring = svg('svg', { class: 'hud-gas-ring', viewBox: '0 0 64 64', width: String(GAS_RING_PX), height: String(GAS_RING_PX) });
  ring.append(svg('circle', { class: 'track', cx: '32', cy: '32', r: String(R) }));
  // One arc per phase, starting at the top and running clockwise.
  const arcs = new Map<GasPhase, SVGCircleElement>();
  for (const p of GAS_PHASES) {
    const len = (GAS_CYCLE.dur[p] / GAS_PERIOD) * CIRC;
    const start = (GAS_PHASE_START[p] / GAS_PERIOD) * CIRC;
    const a = svg('circle', {
      class: `arc arc-${p}`,
      cx: '32',
      cy: '32',
      r: String(R),
      'stroke-dasharray': `${Math.max(0.5, len - GAP).toFixed(2)} ${(CIRC - Math.max(0.5, len - GAP)).toFixed(2)}`,
      'stroke-dashoffset': (-(start + GAP / 2)).toFixed(2),
      transform: 'rotate(-90 32 32)',
    });
    arcs.set(p, a);
    ring.append(a);
  }
  const marker = svg('circle', { class: 'marker', cx: '32', cy: String(32 - R), r: '4.2' });
  ring.append(marker);
  ringBox.append(ring);
  const icon = iconImg(iconUrl, 26, '');
  if (icon) {
    icon.className = 'hud-gas-icon';
    ringBox.append(icon);
  } else {
    // A drawn stand in: a gas cloud over a vent.
    const glyph = svg('svg', { class: 'hud-gas-glyph', viewBox: '0 0 32 32', width: '26', height: '26' });
    glyph.append(
      svg('path', { class: 'cloud', d: 'M8 19 Q4 19 4.5 15.5 Q5 12 8.5 12.5 Q9.5 8 14 8.5 Q17 6 20.5 8.5 Q25 8.5 25.5 12.5 Q28.5 13 28 16.5 Q27.5 19.5 24 19 Z' }),
      svg('path', { class: 'vent', d: 'M8 23.5 H24 M10 26.5 H22' }),
    );
    ringBox.append(glyph);
  }
  const body = div('hud-gas-body');
  const kicker = div('hud-gas-kicker', 'Gas chamber');
  const label = div('hud-gas-label');
  const sub = div('hud-gas-sub');
  body.append(kicker, label, sub);
  const countBox = div('hud-gas-countbox');
  const count = div('hud-gas-count');
  const unit = div('hud-gas-unit');
  countBox.append(count, unit);
  el.append(ringBox, body, countBox);
  let shown: GasRingHud | null = null;
  let key = '';
  let words = { label: '', sub: '', unit: '' };
  let countText = '';
  let mark = 0;
  return {
    el,
    update(g, top) {
      shown = g;
      el.hidden = !g;
      if (!g) {
        key = '';
        return;
      }
      el.style.top = `${Math.round(top)}px`;
      const k = `${g.id}:${g.phase}`;
      if (k !== key) {
        key = k;
        el.dataset['band'] = gasBand(g.phase);
        el.dataset['phase'] = g.phase;
        words = gasWords(g.phase);
        label.textContent = words.label;
        sub.textContent = words.sub;
        unit.textContent = words.unit;
        for (const [p, a] of arcs) a.classList.toggle('now', p === g.phase);
        el.setAttribute('aria-label', `Gas chamber: ${words.label}. ${words.sub}`);
      }
      mark = Math.min(1, Math.max(0, g.cycleT / Math.max(0.001, g.period)));
      const ang = mark * Math.PI * 2;
      marker.setAttribute('cx', (32 + Math.sin(ang) * R).toFixed(2));
      marker.setAttribute('cy', (32 - Math.cos(ang) * R).toFixed(2));
      const c = String(Math.max(0, Math.ceil(g.count - 0.05)));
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
        band: shown ? gasBand(shown.phase) : null,
        label: shown ? words.label : '',
        sub: shown ? words.sub : '',
        count: shown ? countText : '',
        unit: shown ? words.unit : '',
        marker: Number(mark.toFixed(3)),
        icon: !!icon,
      };
    },
  };
}
