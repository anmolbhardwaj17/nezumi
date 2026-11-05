import { GNAW_STAGE_AT } from '../../systems/gnawSets';

/**
 * P6-051: the chew ring. A ring round the key cap of a chew prompt: it fills as the binding weakens, with a tick at each
 * step (`GNAW_STAGE_AT`), and keeps what was chewed after letting go. A small word over the pill names the binding's state
 * ("Fraying", "Nearly through"), so the state is never colour alone. Lives inside the prompt pill and is rebuilt with it.
 */
const SVG = 'http://www.w3.org/2000/svg';
const R = 21;
const CIRC = 2 * Math.PI * R;
/** Ring box (CSS px). */
export const CHEW_RING_PX = 46;

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

export interface ChewRingState {
  progress: number;
  stage: number;
  word: string;
  held: boolean;
}

/** Draws `m` on `pill` (null takes it off). Returns what it shows, for the HUD's describe. */
export function drawChewRing(pill: HTMLElement | null, m: ChewRingState | null): ChewRingState | null {
  const old = pill?.querySelector<SVGSVGElement>('.hud-chew-ring') ?? null;
  if (!pill || !m) {
    if (old) {
      old.remove();
      pill?.classList.remove('has-chew-ring');
      pill?.querySelector('.hud-chew-word')?.remove();
    }
    return null;
  }
  let ring = old;
  if (!ring) {
    ring = svg('svg', { class: 'hud-chew-ring', viewBox: '0 0 46 46', width: String(CHEW_RING_PX), height: String(CHEW_RING_PX) });
    ring.append(svg('circle', { class: 'track', cx: '23', cy: '23', r: String(R) }));
    ring.append(svg('circle', { class: 'fill', cx: '23', cy: '23', r: String(R), 'stroke-dasharray': `0 ${CIRC.toFixed(2)}`, transform: 'rotate(-90 23 23)' }));
    for (const k of GNAW_STAGE_AT) {
      const a = k * Math.PI * 2;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      ring.append(svg('line', { class: 'tick', x1: (23 + s * (R - 3)).toFixed(2), y1: (23 - c * (R - 3)).toFixed(2), x2: (23 + s * (R + 3)).toFixed(2), y2: (23 - c * (R + 3)).toFixed(2) }));
    }
    pill.classList.add('has-chew-ring');
    pill.prepend(ring);
    const w = document.createElement('div');
    w.className = 'hud-chew-word';
    pill.append(w);
  }
  const fill = ring.querySelector<SVGCircleElement>('.fill');
  const p = Math.min(1, Math.max(0, m.progress));
  if (fill) fill.setAttribute('stroke-dasharray', `${(p * CIRC).toFixed(2)} ${CIRC.toFixed(2)}`);
  ring.dataset['stage'] = String(m.stage);
  ring.classList.toggle('held', m.held);
  const word = pill.querySelector<HTMLElement>('.hud-chew-word');
  // Nothing to say about a whole binding nobody bit yet.
  const text = p > 0 ? m.word : '';
  if (word && word.textContent !== text) word.textContent = text;
  if (word) word.hidden = text === '';
  return { progress: Math.round(p * 1000) / 1000, stage: m.stage, word: text, held: m.held };
}
