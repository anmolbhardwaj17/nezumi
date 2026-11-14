/**
 * The NEZUMI logo (P2-165), drawn in code: a bold condensed wordmark built from flat polygons (no webfont), a rat tail that
 * trails from the I back under the word, and a vermilion hanko seal with ネズミ reversed out of it. Flat and graphic so it
 * sits on any key art style: off-white plus vermilion, an optional thin ink keyline, no gradients, filters or glows.
 * Pure string building (no DOM), so it is unit tested and also usable as a data URL.
 */

/** Cap height of the wordmark in viewBox units; every other number is on this grid. */
export const CAP = 100;

export interface LogoColors {
  /** The letters and the tail. */
  word: string;
  /** The seal block. */
  seal: string;
  /** The characters in the seal (ignored in one colour mode: they are cut out). */
  sealText: string;
  /** The thin outer keyline. */
  keyline: string;
}

/** Palette tokens (STYLE_BIBLE): bone letters, lantern red (vermilion) seal, ink keyline. */
export const LOGO_COLORS: LogoColors = { word: '#E8E0D0', seal: '#E2382B', sealText: '#E8E0D0', keyline: '#0B0E14' };

export interface LogoOptions {
  /** 'full' is bone plus a vermilion seal; 'mono' draws everything in `monoColor` with the seal characters cut out. */
  variant?: 'full' | 'mono';
  monoColor?: string;
  /** Thin ink outline around letters, tail and seal (for busy or light art). */
  keyline?: boolean;
  /** Keyline width in viewBox units (default 3; it is drawn behind the fill, so half of it shows). */
  keylineWidth?: number;
  /** Draw the seal (default true). */
  seal?: boolean;
  /** Draw the tail (default true). */
  tail?: boolean;
  /** Unique prefix for the mask id (several logos on one page). */
  idPrefix?: string;
  /** Accessible name. */
  label?: string;
}

type Pt = readonly [number, number];

interface Glyph {
  ch: string;
  width: number;
  /** Outer polygon(s) in the glyph's own frame, x from 0, y down from the cap line (0) to the baseline (CAP). */
  polys: readonly (readonly Pt[])[];
}

// Stems are 20 units, bars 17, counters 12: a bold condensed face (about 0.5 wide per cap height).
const GLYPHS: readonly Glyph[] = [
  {
    ch: 'N',
    width: 52,
    polys: [[[0, 100], [0, 0], [20, 0], [32, 50], [32, 0], [52, 0], [52, 100], [32, 100], [20, 50], [20, 100]]],
  },
  {
    ch: 'E',
    width: 40,
    polys: [[[0, 0], [40, 0], [40, 17], [20, 17], [20, 41.5], [36, 41.5], [36, 58.5], [20, 58.5], [20, 83], [40, 83], [40, 100], [0, 100]]],
  },
  {
    ch: 'Z',
    width: 46,
    polys: [[[0, 0], [46, 0], [46, 17], [21, 83], [46, 83], [46, 100], [0, 100], [0, 83], [25, 17], [0, 17]]],
  },
  {
    ch: 'U',
    width: 52,
    polys: [[[0, 0], [20, 0], [20, 83], [32, 83], [32, 0], [52, 0], [52, 88], [40, 100], [12, 100], [0, 88]]],
  },
  {
    ch: 'M',
    width: 66,
    polys: [[[0, 100], [0, 0], [21, 0], [33, 44], [45, 0], [66, 0], [66, 100], [46, 100], [46, 46], [37, 74], [29, 74], [20, 46], [20, 100]]],
  },
  { ch: 'I', width: 20, polys: [[[0, 0], [20, 0], [20, 100], [0, 100]]] },
];

/** Space between letters. */
const TRACK = 8;
/**
 * P7-094: extra space after a letter. The Z's bottom bar, the U and the tail below them ran together into a ligature at
 * 200 px, so the Z gets 5 more units before the U (the gap reads as a gap at small sizes).
 */
const KERN_AFTER: Readonly<Record<string, number>> = { Z: 5 };

export interface PlacedGlyph {
  ch: string;
  x: number;
  width: number;
  polys: Pt[][];
}

/** The six letters placed on one line, left edge at x 0. */
export function layoutWordmark(): PlacedGlyph[] {
  let x = 0;
  return GLYPHS.map((g) => {
    const placed: PlacedGlyph = { ch: g.ch, x, width: g.width, polys: g.polys.map((p) => p.map(([px, py]) => [px + x, py] as Pt)) };
    x += g.width + TRACK + (KERN_AFTER[g.ch] ?? 0);
    return placed;
  });
}

export const WORD_WIDTH = (() => {
  const l = layoutWordmark();
  const last = l[l.length - 1]!;
  return last.x + last.width;
})();

const f = (n: number): string => (Math.round(n * 100) / 100).toString();

const polyPath = (p: readonly Pt[]): string => `M${p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;

type Bez = readonly [Pt, Pt, Pt, Pt];

const bez = (b: Bez, t: number): Pt => {
  const u = 1 - t;
  const a = u * u * u, c = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
  return [a * b[0][0] + c * b[1][0] + d * b[2][0] + e * b[3][0], a * b[0][1] + c * b[1][1] + d * b[2][1] + e * b[3][1]];
};

/** Left edge of the Z (the tail grows out of its bottom bar). */
const zX = (): number => layoutWordmark().find((g) => g.ch === 'Z')!.x;

/**
 * The tail's centre line: the bottom bar of the Z runs on past the letter, drops under the baseline, trails under U, M and
 * I and ends in a small up flick after the I (a swash, so no letter changes shape). Cubic segments that meet smoothly.
 */
export function tailCenterline(samples = 72): Pt[] {
  const z = zX();
  const zr = z + 46; // right end of the Z bar
  const end = WORD_WIDTH;
  const segs: Bez[] = [
    [[zr - 16, 92], [zr - 9, 104], [zr - 2, 114.5], [zr + 20, 116]],
    [[zr + 20, 116], [zr + 70, 119.5], [end - 50, 118], [end + 4, 112]],
    [[end + 4, 112], [end + 13, 110.5], [end + 16, 102], [end + 9, 95]],
  ];
  const pts: Pt[] = [];
  const share = [0.25, 0.55, 0.2];
  segs.forEach((s, i) => {
    const n = Math.max(4, Math.round(samples * share[i]!));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) pts.push(bez(s, k / n));
  });
  return pts;
}

/**
 * Half width of the tail along its length (0 at the root, 1 at the tip): the Z bar's own weight at the root, tapering to a
 * flick that is still 3.2 units wide at the end (P7-094: it was a 1 unit hairline, under 1 px on a 200 px logo).
 */
export const tailHalfWidth = (s: number): number => {
  const u = Math.min(1, Math.max(0, 1 - s));
  return 1.6 + 3.6 * Math.pow(u, 0.9) + 3.3 * Math.pow(u, 6);
};

/** The tapered tail as one closed outline (offset both ways from the centre line by `tailHalfWidth`). */
export function tailOutline(): Pt[] {
  const c = tailCenterline();
  const len: number[] = [0];
  for (let i = 1; i < c.length; i++) len.push(len[i - 1]! + Math.hypot(c[i]![0] - c[i - 1]![0], c[i]![1] - c[i - 1]![1]));
  const total = len[len.length - 1]!;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[Math.max(0, i - 1)]!;
    const b = c[Math.min(c.length - 1, i + 1)]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d;
    const w = tailHalfWidth(len[i]! / total);
    left.push([c[i]![0] + nx * w, c[i]![1] + ny * w]);
    right.push([c[i]![0] - nx * w, c[i]![1] - ny * w]);
  }
  return [...left, ...right.reverse()];
}

/** The seal: a tall block right of the word. P7-094: set dead straight (the old 3 degree tilt read as a mistake, not a stamp). */
export const SEAL = { x: WORD_WIDTH + 24, y: -6, w: 44, h: 120, rotate: 0, chars: ['ネ', 'ズ', 'ミ'], fontSize: 33, word: 'ネズミ' } as const;

/** The seal outline: a block with slightly softened corners and one chipped corner (a stamp, not a button). */
export function sealOutline(): Pt[] {
  const { x, y, w, h } = SEAL;
  const r = 2;
  return [[x + 5, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + 4]];
}

/** viewBox of the full lockup (word, tail, seal), with room for the keyline. */
export function logoViewBox(opts: Pick<LogoOptions, 'seal' | 'tail'> = {}): { x: number; y: number; w: number; h: number } {
  const pad = 4;
  const right = opts.seal === false ? WORD_WIDTH : SEAL.x + SEAL.w + 3;
  const top = opts.seal === false ? 0 : SEAL.y - 3;
  const bottom = Math.max(opts.tail === false ? CAP : 126, opts.seal === false ? 0 : SEAL.y + SEAL.h + 3);
  const left = opts.tail === false ? 0 : -6;
  return { x: left - pad, y: top - pad, w: right - left + pad * 2, h: bottom - top + pad * 2 };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The logo as an SVG string (inline it, or use as a data URL). */
export function logoSvg(opts: LogoOptions = {}): string {
  const mono = opts.variant === 'mono';
  const c: LogoColors = mono
    ? { word: opts.monoColor ?? LOGO_COLORS.word, seal: opts.monoColor ?? LOGO_COLORS.word, sealText: 'none', keyline: LOGO_COLORS.keyline }
    : LOGO_COLORS;
  const vb = logoViewBox(opts);
  const id = `${opts.idPrefix ?? 'nzlogo'}-seal`;
  const kw = opts.keylineWidth ?? 3;
  const word = layoutWordmark()
    .flatMap((g) => g.polys.map(polyPath))
    .join('');
  const tail = opts.tail === false ? '' : polyPath(tailOutline());
  const sealD = opts.seal === false ? '' : polyPath(sealOutline());
  const cx = SEAL.x + SEAL.w / 2;
  const cy = SEAL.y + SEAL.h / 2;
  const rot = `rotate(${SEAL.rotate} ${f(cx)} ${f(cy)})`;
  const parts: string[] = [];
  if (opts.keyline) {
    // The keyline is its own layer under every fill (a stroke twice the visible width), so where the tail leaves the I
    // no line crosses it: the fills on top join into one shape.
    const k = `fill="${c.keyline}" stroke="${c.keyline}" stroke-width="${f(kw * 2)}" stroke-linejoin="round"`;
    parts.push(
      `<g class="logo-keyline" ${k}><path d="${word}${tail}"/>${sealD ? `<path d="${sealD}" transform="${rot}"/>` : ''}</g>`,
    );
  }
  // Separate paths for the word and the tail: they overlap at the foot of the I, and one path with opposite windings would punch a hole.
  parts.push(`<path class="logo-word" d="${word}" fill="${c.word}"/>`);
  if (tail) parts.push(`<path class="logo-tail" d="${tail}" fill="${c.word}"/>`);
  if (opts.seal !== false) {
    const step = (SEAL.h - 12) / SEAL.chars.length;
    // Japanese from the signage word list only (ネズミ: "nezumi", rat).
    const chars = SEAL.chars
      .map((ch, i) => `<text x="${f(cx)}" y="${f(SEAL.y + 6 + step * (i + 0.5))}" dy="0.36em" text-anchor="middle">${ch}</text>`)
      .join('');
    const font = `font-family="'Noto Sans JP', sans-serif" font-weight="700" font-size="${SEAL.fontSize}"`;
    const inner = SEAL.x + 4.5;
    const frame = `M${f(inner)} ${f(SEAL.y + 4.5)}h${f(SEAL.w - 9)}v${f(SEAL.h - 9)}h${f(-(SEAL.w - 9))}Z`;
    const outline = sealD;
    if (mono) {
      // One colour: the characters and the inner frame line are cut out of the block (the art shows through).
      parts.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="${f(vb.x)}" y="${f(vb.y)}" width="${f(vb.w)}" height="${f(vb.h)}">` +
          `<path d="${outline}" fill="#fff"/>` +
          `<path d="${frame}" fill="none" stroke="#000" stroke-width="1.6"/>` +
          `<g fill="#000" ${font}>${chars}</g></mask>`,
        `<g transform="${rot}"><path class="logo-seal" d="${outline}" fill="${c.seal}" mask="url(#${id})"/></g>`,
      );
    } else {
      parts.push(
        `<g transform="${rot}"><path class="logo-seal" d="${outline}" fill="${c.seal}"/>` +
          `<path d="${frame}" fill="none" stroke="${c.sealText}" stroke-width="1.6"/>` +
          `<g class="logo-seal-text" fill="${c.sealText}" ${font} lang="ja">${chars}</g></g>`,
      );
    }
  }
  const label = esc(opts.label ?? 'NEZUMI ネズミ');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}" role="img" aria-label="${label}" focusable="false">` +
    parts.join('') +
    `</svg>`
  );
}
