import * as THREE from 'three';
import '../../ui/fonts';
import { createRng, type Rng } from '../../core/rng';
import { LONG_VOWEL, fitLines, fitText, glyphs, type Orientation } from './layout';
import { isKnownWord, wordListChars } from './words';
import { texAnisotropyAtLeast } from '../../render/textureQuality';

/**
 * Canvas texture generators for Japanese signage. All text is drawn with the bundled Noto Sans JP; call
 * `ensureSignageFonts()` first (it waits for the font file) or the canvas silently falls back to a system font.
 */

export type SignStyle = 'neon' | 'box' | 'plate' | 'wood' | 'poster' | 'sticker';

export interface SignSpec {
  style: SignStyle;
  /** One entry per line (horizontal) or a single entry (vertical). Every entry must be a word from words.json. */
  lines: string[];
  orientation: Orientation;
  /** Real size in meters. */
  width: number;
  height: number;
  /** Main colour (neon glow, box border, enamel ground, poster ink). */
  color: string;
  /** Ground colour for box/plate/poster; text colour for neon is derived from `color`. */
  ground?: string;
  /** Text colour for box/plate/poster (default near black). */
  ink?: string;
  /** Per line ground colours for stickers. */
  lineColors?: string[];
  /** Diagonal hazard stripes along the bottom of a plate. */
  hazard?: boolean;
  seed?: number;
  /**
   * P3-023: the canvas resolution cap in pixels per meter (default 900; the long side is at most 1024 px). A big sign read
   * from metres away needs far less: GPU memory at Medium is tight (each 1024 px canvas costs about 2 MB with mipmaps).
   */
  ppm?: number;
  /** P7-266: the long side's pixel cap (default 1024) for a sign the rat reads from close by (the rooftop beer billboard from its catwalk). */
  maxPx?: number;
}

export interface SignTextures {
  map: THREE.CanvasTexture;
  /** Present for glowing signs. Box signs share `map` as their emissive map. */
  emissiveMap?: THREE.CanvasTexture;
  /** True when emissiveMap is `map` (so dispose only once). */
  sharedEmissive: boolean;
}

const STACK = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif';

let fontsPromise: Promise<void> | null = null;

/** Resolves once Noto Sans JP 500 and 700 have loaded every glyph the word list uses (or after a timeout). */
export function ensureSignageFonts(timeoutMs = 6000): Promise<void> {
  if (fontsPromise) return fontsPromise;
  if (!('fonts' in document)) return Promise.resolve();
  const chars = wordListChars();
  const load = Promise.allSettled([document.fonts.load(`700 64px "Noto Sans JP"`, chars), document.fonts.load(`500 64px "Noto Sans JP"`, chars)]).then(() => undefined);
  fontsPromise = Promise.race([load, new Promise<void>((r) => setTimeout(r, timeoutMs))]);
  return fontsPromise;
}

function mix(a: string, b: string, t: number): string {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  return `#${ca.lerp(cb, t).getHexString()}`;
}

function newCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2d canvas unavailable');
  return { c, g };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

interface TextPaint {
  weight?: number;
  fill?: string;
  stroke?: string;
  strokeW?: number;
  glow?: string;
  glowBlur?: number;
}

function paintGlyph(g: CanvasRenderingContext2D, ch: string, cx: number, cy: number, size: number, vertical: boolean, p: TextPaint): void {
  g.save();
  if (p.glow) {
    g.shadowColor = p.glow;
    g.shadowBlur = p.glowBlur ?? size * 0.3;
  }
  if (vertical && ch === LONG_VOWEL) {
    // In vertical text the long vowel mark runs top to bottom.
    const bw = size * 0.12;
    const bh = size * 0.78;
    g.beginPath();
    g.rect(cx - bw / 2, cy - bh / 2, bw, bh);
    if (p.stroke) {
      g.lineWidth = p.strokeW ?? 2;
      g.strokeStyle = p.stroke;
      g.lineJoin = 'round';
      g.stroke();
    }
    if (p.fill) {
      g.shadowBlur = 0;
      g.fillStyle = p.fill;
      g.fill();
    }
  } else {
    g.font = `${p.weight ?? 700} ${size}px ${STACK}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    // The CJK ink box sits about 0.12 em above the baseline to 0.88 em above... so centre with a 0.38 em drop.
    const y = cy + size * 0.38;
    if (p.stroke) {
      g.lineWidth = p.strokeW ?? 2;
      g.strokeStyle = p.stroke;
      g.lineJoin = 'round';
      g.strokeText(ch, cx, y);
    }
    if (p.fill) {
      g.shadowBlur = 0;
      g.fillStyle = p.fill;
      g.fillText(ch, cx, y);
    }
  }
  g.restore();
}

/** Draws `lines` fitted inside the rect. `sizeScale` below 1 leaves margin. */
function paintBlock(g: CanvasRenderingContext2D, lines: readonly string[], orientation: Orientation, x: number, y: number, w: number, h: number, p: TextPaint, sizeScale = 0.9): void {
  if (orientation === 'v') {
    const text = lines.join('');
    const fit = fitText(text, w * sizeScale, h * sizeScale, 'v');
    const gl = glyphs(text);
    const top = y + (h - fit.advance * gl.length) / 2;
    gl.forEach((ch, i) => paintGlyph(g, ch, x + w / 2, top + fit.advance * (i + 0.5), fit.size, true, p));
    return;
  }
  // Horizontal: measure each line so mixed width is honoured, fit to the shared box.
  g.font = `${p.weight ?? 700} 100px ${STACK}`;
  const sizes = lines.map((l) => {
    const em = g.measureText(l).width / 100;
    return fitText(l, w * sizeScale, (h * sizeScale) / lines.length, 'h', em).size;
  });
  const fallback = fitLines(lines, w * sizeScale, h * sizeScale);
  const lineH = h / lines.length;
  lines.forEach((l, i) => {
    const size = Math.min(sizes[i] ?? fallback[i] ?? 10, lineH * sizeScale);
    const gl = glyphs(l);
    // Draw glyph by glyph so letter spacing is even and strokes behave the same as vertical text.
    g.font = `${p.weight ?? 700} ${size}px ${STACK}`;
    const widths = gl.map((ch) => g.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0);
    let cx = x + (w - total) / 2;
    const cy = y + lineH * (i + 0.5);
    gl.forEach((ch, k) => {
      const cw = widths[k] ?? size;
      paintGlyph(g, ch, cx + cw / 2, cy, size, false, p);
      cx += cw;
    });
  });
}

/** Scratches, stains and speckle so flat plates and paper do not look vector-clean. */
function grime(g: CanvasRenderingContext2D, w: number, h: number, rng: Rng, amount: number, tone = '20,18,16'): void {
  g.save();
  for (let i = 0; i < 90 * amount; i++) {
    g.fillStyle = `rgba(${tone},${0.04 + rng() * 0.1})`;
    const s = 1 + rng() * 3;
    g.fillRect(rng() * w, rng() * h, s, s);
  }
  for (let i = 0; i < 6 * amount; i++) {
    const x = rng() * w;
    const gr = g.createLinearGradient(x, 0, x, h);
    const y0 = rng() * h * 0.5;
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(Math.min(0.99, y0 / h), `rgba(${tone},0)`);
    gr.addColorStop(Math.min(0.995, y0 / h + 0.04), `rgba(${tone},${0.1 + rng() * 0.12})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 1.5 + rng() * 2, h);
  }
  g.restore();
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = texAnisotropyAtLeast(8);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function canvasSize(spec: SignSpec): { w: number; h: number } {
  const ppm = Math.min(spec.ppm ?? 900, (spec.maxPx ?? 1024) / Math.max(spec.width, spec.height));
  const w = Math.max(64, Math.round(spec.width * ppm));
  const h = Math.max(64, Math.round(spec.height * ppm));
  return { w, h };
}

function drawNeon(spec: SignSpec, w: number, h: number, rng: Rng): { map: HTMLCanvasElement; emissive: HTMLCanvasElement } {
  const unit = Math.min(w, h);
  const pad = unit * 0.07;
  const dull = mix(spec.color, '#5a5f66', 0.72);
  const text = { x: pad * 2, y: pad * 1.6, w: w - pad * 4, h: h - pad * 3.2 };

  // Day face: dark plate with unlit, greyed glass tubes.
  const { c: mapC, g: m } = newCanvas(w, h);
  m.fillStyle = '#090a0e';
  m.fillRect(0, 0, w, h);
  grime(m, w, h, rng, 1.2, '90,90,100');
  m.strokeStyle = dull;
  m.lineWidth = unit * 0.045;
  roundRect(m, pad, pad, w - pad * 2, h - pad * 2, unit * 0.12);
  m.stroke();
  paintBlock(m, spec.lines, spec.orientation, text.x, text.y, text.w, text.h, { weight: 700, fill: mix(dull, '#0a0b0e', 0.35), stroke: dull, strokeW: unit * 0.035 });

  // Night emission: coloured halo, saturated tube edge, hot near-white core.
  const { c: emC, g: e } = newCanvas(w, h);
  e.fillStyle = '#000';
  e.fillRect(0, 0, w, h);
  const hot = mix(spec.color, '#ffffff', 0.62);
  e.strokeStyle = spec.color;
  e.shadowColor = spec.color;
  e.shadowBlur = unit * 0.14;
  e.lineWidth = unit * 0.045;
  roundRect(e, pad, pad, w - pad * 2, h - pad * 2, unit * 0.12);
  e.stroke();
  e.shadowBlur = 0;
  e.strokeStyle = hot;
  e.lineWidth = unit * 0.014;
  roundRect(e, pad, pad, w - pad * 2, h - pad * 2, unit * 0.12);
  e.stroke();
  paintBlock(e, spec.lines, spec.orientation, text.x, text.y, text.w, text.h, { weight: 700, fill: hot, stroke: spec.color, strokeW: unit * 0.035, glow: spec.color, glowBlur: unit * 0.2 });
  return { map: mapC, emissive: emC };
}

function drawBox(spec: SignSpec, w: number, h: number, rng: Rng): HTMLCanvasElement {
  const unit = Math.min(w, h);
  const { c, g } = newCanvas(w, h);
  const ground = spec.ground ?? '#efe8d4';
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  const band = unit * 0.09;
  g.fillStyle = spec.color;
  g.fillRect(0, 0, w, band);
  g.fillRect(0, h - band, w, band);
  g.fillRect(0, 0, band, h);
  g.fillRect(w - band, 0, band, h);
  grime(g, w, h, rng, 1, '60,50,40');
  paintBlock(g, spec.lines, spec.orientation, band * 1.6, band * 1.6, w - band * 3.2, h - band * 3.2, { weight: 700, fill: spec.ink ?? spec.color }, 0.92);
  return c;
}

function drawPlate(spec: SignSpec, w: number, h: number, rng: Rng): HTMLCanvasElement {
  const unit = Math.min(w, h);
  const { c, g } = newCanvas(w, h);
  g.fillStyle = spec.ground ?? spec.color;
  g.fillRect(0, 0, w, h);
  const ink = spec.ink ?? '#14110d';
  let textH = h;
  if (spec.hazard) {
    const sh = h * 0.24;
    textH = h - sh;
    g.save();
    g.beginPath();
    g.rect(0, h - sh, w, sh);
    g.clip();
    g.fillStyle = ink;
    const step = sh * 0.9;
    for (let x = -sh; x < w + sh; x += step * 2) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + step, h);
      g.lineTo(x + step + sh, h - sh);
      g.lineTo(x + sh, h - sh);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
  g.strokeStyle = ink;
  g.lineWidth = unit * 0.045;
  roundRect(g, unit * 0.05, unit * 0.05, w - unit * 0.1, h - unit * 0.1, unit * 0.08);
  g.stroke();
  paintBlock(g, spec.lines, spec.orientation, unit * 0.12, unit * 0.1, w - unit * 0.24, textH - unit * 0.14, { weight: 700, fill: ink }, 0.92);
  // Chipped enamel at the corners and rivet dots.
  g.fillStyle = 'rgba(40,36,30,0.55)';
  for (const [x, y] of [[unit * 0.04, unit * 0.04], [w - unit * 0.04, unit * 0.04], [unit * 0.04, h - unit * 0.04], [w - unit * 0.04, h - unit * 0.04]] as const) {
    g.beginPath();
    g.arc(x, y, unit * 0.022, 0, Math.PI * 2);
    g.fill();
  }
  grime(g, w, h, rng, 1.6, '70,40,20');
  return c;
}

function drawWood(spec: SignSpec, w: number, h: number, rng: Rng): HTMLCanvasElement {
  const unit = Math.min(w, h);
  const { c, g } = newCanvas(w, h);
  const base = spec.ground ?? '#7a5a38';
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 38; i++) {
    g.strokeStyle = `rgba(${rng() > 0.5 ? '40,26,12' : '150,110,70'},${0.08 + rng() * 0.12})`;
    g.lineWidth = 1 + rng() * 2;
    const y = rng() * h;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(w * 0.3, y + (rng() - 0.5) * 8, w * 0.7, y + (rng() - 0.5) * 8, w, y + (rng() - 0.5) * 6);
    g.stroke();
  }
  g.strokeStyle = 'rgba(25,16,8,0.7)';
  g.lineWidth = unit * 0.04;
  roundRect(g, unit * 0.03, unit * 0.03, w - unit * 0.06, h - unit * 0.06, unit * 0.06);
  g.stroke();
  g.fillStyle = 'rgba(15,10,5,0.85)';
  for (const x of [w * 0.12, w * 0.88]) {
    g.beginPath();
    g.arc(x, unit * 0.16, unit * 0.045, 0, Math.PI * 2);
    g.fill();
  }
  paintBlock(g, spec.lines, spec.orientation, w * 0.1, unit * 0.2, w * 0.8, h - unit * 0.3, { weight: 700, fill: spec.ink ?? spec.color, stroke: 'rgba(20,12,6,0.45)', strokeW: unit * 0.02 }, 0.9);
  grime(g, w, h, rng, 1.4, '30,20,10');
  return c;
}

function drawPoster(spec: SignSpec, w: number, h: number, rng: Rng): HTMLCanvasElement {
  const unit = Math.min(w, h);
  const { c, g } = newCanvas(w, h);
  const paper = spec.ground ?? '#d8c9a2';
  g.fillStyle = paper;
  g.fillRect(0, 0, w, h);
  // Faded colour block and border like a cheap print.
  g.fillStyle = mix(spec.color, paper, 0.1);
  g.fillRect(unit * 0.06, unit * 0.06, w - unit * 0.12, h * 0.52);
  g.strokeStyle = spec.color;
  g.lineWidth = unit * 0.03;
  g.strokeRect(unit * 0.03, unit * 0.03, w - unit * 0.06, h - unit * 0.06);
  const ink = spec.ink ?? '#f2ead6';
  const first = spec.lines[0] ?? '';
  const rest = spec.lines.slice(1);
  paintBlock(g, [first], 'h', unit * 0.08, unit * 0.08, w - unit * 0.16, h * 0.48, { weight: 700, fill: ink }, 0.92);
  if (rest.length) paintBlock(g, rest, 'h', unit * 0.1, h * 0.6, w - unit * 0.2, h * 0.34, { weight: 700, fill: spec.color }, 0.88);
  grime(g, w, h, rng, 2.6, '60,45,30');
  // Torn bottom corner and tape.
  g.fillStyle = 'rgba(214,200,150,0.55)';
  g.fillRect(w * 0.4, -6, w * 0.2, unit * 0.08);
  g.fillRect(w * 0.4, h - unit * 0.06, w * 0.2, unit * 0.08);
  g.fillStyle = 'rgba(24,20,16,0.28)';
  g.beginPath();
  g.moveTo(w, h);
  g.lineTo(w - unit * 0.22, h);
  g.lineTo(w, h - unit * 0.3);
  g.closePath();
  g.fill();
  return c;
}

function drawSticker(spec: SignSpec, w: number, h: number): HTMLCanvasElement {
  const { c, g } = newCanvas(w, h);
  const lines = spec.lines;
  const cell = h / Math.max(1, lines.length);
  lines.forEach((l, i) => {
    g.fillStyle = spec.lineColors?.[i] ?? spec.color;
    g.fillRect(0, i * cell, w, cell - 2);
    paintBlock(g, [l], 'h', 0, i * cell, w, cell - 2, { weight: 700, fill: spec.ink ?? '#f6f0e0' }, 0.78);
  });
  return c;
}

/** Builds the texture set for a sign spec. Call `ensureSignageFonts()` before, and dispose the result when done. */
export function makeSignTextures(spec: SignSpec): SignTextures {
  const { w, h } = canvasSize(spec);
  const rng = createRng(spec.seed ?? 1);
  switch (spec.style) {
    case 'neon': {
      const { map, emissive } = drawNeon(spec, w, h, rng);
      return { map: toTexture(map), emissiveMap: toTexture(emissive), sharedEmissive: false };
    }
    case 'box': {
      const t = toTexture(drawBox(spec, w, h, rng));
      return { map: t, emissiveMap: t, sharedEmissive: true };
    }
    case 'plate':
      return { map: toTexture(drawPlate(spec, w, h, rng)), sharedEmissive: false };
    case 'wood':
      return { map: toTexture(drawWood(spec, w, h, rng)), sharedEmissive: false };
    case 'poster':
      return { map: toTexture(drawPoster(spec, w, h, rng)), sharedEmissive: false };
    case 'sticker':
      return { map: toTexture(drawSticker(spec, w, h)), sharedEmissive: false };
  }
}

/**
 * P7-235: paints word list text into a rect of a caller's canvas (a prop's display atlas), fitted like a sign's lines.
 * Every line must be a words.json entry (throws otherwise). Call `ensureSignageFonts()` first.
 */
export function paintWords(g: CanvasRenderingContext2D, lines: readonly string[], x: number, y: number, w: number, h: number, paint: { fill: string; weight?: number; glow?: string }, sizeScale = 0.86): void {
  for (const l of lines) if (!isKnownWord(l)) throw new Error(`paintWords: "${l}" is not in words.json`);
  paintBlock(g, lines, 'h', x, y, w, h, { fill: paint.fill, weight: paint.weight ?? 700, ...(paint.glow ? { glow: paint.glow, glowBlur: h * 0.25 } : {}) }, sizeScale);
}

export function disposeSignTextures(t: SignTextures): void {
  t.map.dispose();
  if (t.emissiveMap && !t.sharedEmissive) t.emissiveMap.dispose();
}
