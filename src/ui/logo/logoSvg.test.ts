import { describe, expect, it } from 'vitest';
import { isKnownWord } from '../../world/signage/words';
import { CAP, LOGO_COLORS, SEAL, WORD_WIDTH, layoutWordmark, logoSvg, logoViewBox, sealOutline, tailCenterline, tailHalfWidth, tailOutline } from './logoSvg';

type Pt = readonly [number, number];

const inside = (p: Pt, poly: readonly Pt[]): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

const segDist = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

const polyDist = (p: Pt, poly: readonly Pt[]): number => {
  if (inside(p, poly)) return 0;
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i]!, poly[(i + 1) % poly.length]!));
  return d;
};

const rotateAbout = (p: Pt, c: Pt, deg: number): Pt => {
  const r = (deg * Math.PI) / 180;
  const x = p[0] - c[0], y = p[1] - c[1];
  return [c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)];
};

describe('logo wordmark', () => {
  it('spells NEZUMI on one baseline with no two letters touching', () => {
    const l = layoutWordmark();
    expect(l.map((g) => g.ch).join('')).toBe('NEZUMI');
    for (let i = 1; i < l.length; i++) expect(l[i]!.x - (l[i - 1]!.x + l[i - 1]!.width)).toBeGreaterThanOrEqual(6);
    for (const g of l) for (const poly of g.polys) for (const [x, y] of poly) {
      expect(x).toBeGreaterThanOrEqual(g.x);
      expect(x).toBeLessThanOrEqual(g.x + g.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(CAP);
    }
    expect(WORD_WIDTH).toBe(l[l.length - 1]!.x + l[l.length - 1]!.width);
  });

  it('is condensed: the word is between 2.8 and 3.6 cap heights wide', () => {
    expect(WORD_WIDTH / CAP).toBeGreaterThan(2.8);
    expect(WORD_WIDTH / CAP).toBeLessThan(3.6);
  });
});

describe('logo tail', () => {
  it('tapers from the Z bar weight to a flick that stays at least 3 units wide (P7-094)', () => {
    expect(tailHalfWidth(0) * 2).toBeCloseTo(17, 0);
    expect(tailHalfWidth(1) * 2).toBeGreaterThanOrEqual(3);
    expect(tailHalfWidth(1) * 2).toBeLessThan(4);
    for (let i = 0; i < 20; i++) expect(tailHalfWidth((i + 1) / 20)).toBeLessThan(tailHalfWidth(i / 20));
  });

  it('starts inside the Z and clears every other letter by at least 4 units', () => {
    const l = layoutWordmark();
    const z = l.find((g) => g.ch === 'Z')!;
    expect(z.polys.some((poly) => inside(tailCenterline()[0]!, poly))).toBe(true);
    const others = l.filter((g) => g.ch !== 'Z' && g.ch !== 'N' && g.ch !== 'E');
    let worst = Infinity;
    for (const p of tailOutline()) for (const g of others) for (const poly of g.polys) worst = Math.min(worst, polyDist(p, poly));
    expect(worst).toBeGreaterThanOrEqual(4);
  });

  it('stays clear of the seal', () => {
    const c: Pt = [SEAL.x + SEAL.w / 2, SEAL.y + SEAL.h / 2];
    const seal = sealOutline().map((p) => rotateAbout(p, c, SEAL.rotate));
    let worst = Infinity;
    for (const p of tailOutline()) worst = Math.min(worst, polyDist(p, seal));
    expect(worst).toBeGreaterThanOrEqual(3);
  });
});

describe('logo svg', () => {
  it('fits every shape inside its viewBox', () => {
    const vb = logoViewBox();
    const c: Pt = [SEAL.x + SEAL.w / 2, SEAL.y + SEAL.h / 2];
    const pts: Pt[] = [...tailOutline(), ...sealOutline().map((p) => rotateAbout(p, c, SEAL.rotate)), ...layoutWordmark().flatMap((g) => g.polys.flat())];
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(vb.x + 1.5);
      expect(x).toBeLessThanOrEqual(vb.x + vb.w - 1.5);
      expect(y).toBeGreaterThanOrEqual(vb.y + 1.5);
      expect(y).toBeLessThanOrEqual(vb.y + vb.h - 1.5);
    }
  });

  it('is flat: no gradients, filters, shadows or opacity tricks, only palette colours', () => {
    for (const svg of [logoSvg(), logoSvg({ keyline: true }), logoSvg({ variant: 'mono', monoColor: '#E8E0D0' })]) {
      expect(svg).not.toMatch(/Gradient|<filter|feGaussian|opacity|drop-shadow|<image/i);
      const colours = new Set((svg.match(/#[0-9a-fA-F]{3,6}\b/g) ?? []).map((c) => c.toUpperCase()));
      for (const c of colours) expect([LOGO_COLORS.word, LOGO_COLORS.seal, LOGO_COLORS.keyline, '#FFF', '#000'].map((x) => x.toUpperCase())).toContain(c);
    }
  });

  it('one colour mode uses a single ink and cuts the seal characters out', () => {
    const svg = logoSvg({ variant: 'mono', monoColor: '#E8E0D0', idPrefix: 't' });
    expect(svg).toContain('<mask id="t-seal"');
    expect(svg).toContain('mask="url(#t-seal)"');
    const fills = new Set([...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]).filter((f) => f !== 'none' && f !== '#fff' && f !== '#000'));
    expect([...fills]).toEqual(['#E8E0D0']);
  });

  it('draws the keyline as one layer under the fills only when asked', () => {
    expect(logoSvg()).not.toContain('logo-keyline');
    const k = logoSvg({ keyline: true });
    expect(k.indexOf('logo-keyline')).toBeGreaterThan(-1);
    expect(k.indexOf('logo-keyline')).toBeLessThan(k.indexOf('logo-word'));
  });

  it('writes only Japanese from the signage word list', () => {
    expect(SEAL.chars.join('')).toBe(SEAL.word);
    expect(isKnownWord(SEAL.word)).toBe(true);
    const jp = logoSvg({ label: 'NEZUMI' }).match(/[぀-ヿ一-鿿]/g) ?? [];
    expect(jp.join('')).toBe(SEAL.word);
  });

  it('leaves out the seal and the tail on request', () => {
    const bare = logoSvg({ seal: false, tail: false });
    expect(bare).not.toContain('logo-seal');
    expect(bare).not.toContain('logo-tail');
    expect(logoViewBox({ seal: false, tail: false }).w).toBeLessThan(logoViewBox().w);
  });
});
