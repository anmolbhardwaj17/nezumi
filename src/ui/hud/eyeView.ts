import { el } from '../menu/dom';
import { eyeColor, eyeShape, type EyeKind, type EyeShape } from './eyes';

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Almond outline of an open eye in a 48 x 34 box (the burst shape adds room above it). */
const ALMOND = 'M3 17 Q24 -2 45 17 Q24 36 3 17 Z';
/** Lower half of the almond with a flat lid: the half open eye. */
const HALF = 'M3 17 L45 17 Q24 36 3 17 Z';

let uid = 0;

export interface EyeWidget {
  readonly root: HTMLElement;
  /** Places the eye and sets what it shows. `fill` 0..1 is the detection meter. */
  set(o: { x: number; y: number; angle: number; kind: EyeKind; fill: number; colorblind: boolean; shown: boolean; pulse?: number }): void;
  destroy(): void;
}

/**
 * One detection eye: an almond outline filled from the bottom by the meter, in the state colour, with a pointer that
 * leans toward the AI. Shape changes (half, bar, burst) apply in the colorblind set only.
 */
export function createEye(id: string, opts: { camera?: boolean; crow?: boolean; cameraIcon?: string | null } = {}): EyeWidget {
  const root = el('div', 'hud-eye');
  root.dataset['ai'] = id;
  if (opts.camera) root.dataset['source'] = 'camera';
  if (opts.crow) root.dataset['source'] = 'crow';
  const pointer = el('span', 'hud-eye-pointer');
  const key = `eye${++uid}`;
  const s = svg('svg', { class: 'hud-eye-svg', viewBox: '-2 -9 52 48', width: '66', height: '61' });
  const defs = svg('defs');
  const clip = svg('clipPath', { id: key });
  const clipPath = svg('path', { d: ALMOND });
  clip.append(clipPath);
  defs.append(clip);
  const back = svg('path', { class: 'eye-back', d: ALMOND });
  const fillRect = svg('rect', { class: 'eye-fill', x: '0', y: '34', width: '48', height: '0', 'clip-path': `url(#${key})` });
  const outline = svg('path', { class: 'eye-line', d: ALMOND });
  const iris = svg('circle', { class: 'eye-iris', cx: '24', cy: '17', r: '6.5' });
  const pupil = svg('circle', { class: 'eye-pupil', cx: '24', cy: '17', r: '2.8' });
  const lid = svg('path', { class: 'eye-lid', d: 'M3 17 L45 17' });
  const bar = svg('rect', { class: 'eye-bar', x: '7', y: '31', width: '34', height: '4', rx: '1' });
  // P4-040: the pulse ring (Shiro's pounce tell): it grows and fades as the beat falls off.
  const ring = svg('ellipse', { class: 'eye-pulse', cx: '24', cy: '17', rx: '0', ry: '0' });
  const burst = svg('g', { class: 'eye-burst' });
  for (const [x1, y1, x2, y2] of [[24, 0, 24, -8], [13, 3, 9, -4], [35, 3, 39, -4], [5, 9, -1, 4], [43, 9, 49, 4]] as const) burst.append(svg('line', { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) }));
  s.append(defs, ring, back, fillRect, outline, iris, pupil, lid, bar, burst);
  // P3-010: a CCTV camera's eye wears a small camera badge at its lower right (a body, a hood, the lens and the wall arm), so
  // a camera reads apart from a guard at a glance whatever the colour set.
  if (opts.camera && opts.cameraIcon) {
    // P7-214: the delivered dome camera (icon_cctv_eye) is the badge.
    const badge = svg('g', { class: 'eye-cam eye-cam-art' });
    badge.append(svg('image', { href: opts.cameraIcon, x: '30', y: '19', width: '20', height: '20', preserveAspectRatio: 'xMidYMid meet' }));
    s.append(badge);
  } else if (opts.camera) {
    const badge = svg('g', { class: 'eye-cam' });
    badge.append(
      svg('path', { class: 'eye-cam-arm', d: 'M47 30 L51 25 L51 21' }),
      svg('rect', { class: 'eye-cam-body', x: '31', y: '28', width: '17', height: '9', rx: '2' }),
      svg('path', { class: 'eye-cam-hood', d: 'M29.5 27 L49 27' }),
      svg('circle', { class: 'eye-cam-lens', cx: '31.5', cy: '32.5', r: '2.6' }),
    );
    s.append(badge);
  }
  // P4-006: a crow's eye wears a small crow in flight at its lower right (spread wings over a dark disc), so a crow overhead
  // reads apart from a guard or a camera in either colour set.
  if (opts.crow) {
    const badge = svg('g', { class: 'eye-crow' });
    badge.append(
      svg('circle', { class: 'eye-crow-disc', cx: '41', cy: '31', r: '9' }),
      svg('path', { class: 'eye-crow-bird', d: 'M33.5 30.5 Q36.5 26.5 39.5 29.2 L41 27.6 L42.5 29.2 Q45.5 26.5 48.5 30.5 Q45 29.6 43 31.4 L42.2 35 L41 33.8 L39.8 35 L39 31.4 Q37 29.6 33.5 30.5 Z' }),
    );
    s.append(badge);
  }
  root.append(pointer, s);

  let shape: EyeShape | null = null;
  const applyShape = (next: EyeShape): void => {
    if (next === shape) return;
    shape = next;
    const half = next === 'half';
    const d = half ? HALF : ALMOND;
    for (const p of [clipPath, back, outline]) p.setAttribute('d', d);
    lid.style.display = half ? '' : 'none';
    iris.style.display = half ? 'none' : '';
    pupil.style.display = half ? 'none' : '';
    bar.style.display = next === 'bar' ? '' : 'none';
    burst.style.display = next === 'burst' ? '' : 'none';
    root.dataset['shape'] = next;
  };
  applyShape('open');

  return {
    root,
    set(o) {
      root.style.opacity = o.shown ? '1' : '0';
      root.hidden = false;
      // P4-040: a beat swells the eye and throws a ring out from it (driven by the game clock, so stills show it).
      const beat = Math.min(1, Math.max(0, o.pulse ?? 0));
      root.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px)${beat > 0 ? ` scale(${(1 + 0.35 * beat).toFixed(3)})` : ''}`;
      root.dataset['pulse'] = beat > 0 ? beat.toFixed(2) : '';
      const grow = 1 - beat;
      ring.setAttribute('rx', beat > 0 ? (26 + 16 * grow).toFixed(1) : '0');
      ring.setAttribute('ry', beat > 0 ? (19 + 12 * grow).toFixed(1) : '0');
      ring.style.opacity = beat > 0 ? Math.min(1, beat * 1.4).toFixed(2) : '0';
      root.dataset['kind'] = o.kind;
      const color = eyeColor(o.kind, o.colorblind) ?? '#888';
      root.style.setProperty('--eye', color);
      applyShape(eyeShape(o.kind, o.colorblind));
      const fill = Math.min(1, Math.max(0, o.fill));
      // The fill rises over the almond (y 36 at the bottom, -2 at the top).
      const hgt = 38 * fill;
      fillRect.setAttribute('y', (36 - hgt).toFixed(1));
      fillRect.setAttribute('height', hgt.toFixed(1));
      pointer.style.transform = `rotate(${o.angle.toFixed(3)}rad) translateX(46px)`;
    },
    destroy() {
      root.remove();
    },
  };
}
