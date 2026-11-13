import * as THREE from 'three';
import { createRng, type Rng } from '../../../core/rng';
import { paintWords } from '../../signage/draw';
import { vendingPixels } from './pixels';

/**
 * P7-235: the arcade's shared vending display atlas. One 512 x 384 canvas (no mips, 0.75 MB: the west half had 0.8 MB
 * of its 256 MB left) holds two product pictures (machines 3 and 4 show them mirrored), four lit header strips, the 4 digit price displays, the tobacco machine's backlit window and its
 * eight pack designs, so every lit vending face in the arcade is one material. Invented brands only: colour shapes, no
 * letters (the header's 冷たい and 温かい tabs come from the signage word list). In Node (vitest) there is no canvas:
 * `vendingAtlasPixels` lays the same slots out at 1/8 size from `vendingPixels`, with the same UVs.
 *
 * Rects are canvas pixels, top left origin. `atlasUV` turns one into texture UVs (v up), for both textures.
 */
export const ATLAS_W = 512;
export const ATLAS_H = 384;

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const r = (x: number, y: number, w: number, h: number): AtlasRect => ({ x, y, w, h });

export const VENDING_ATLAS = {
  /** Two product pictures (192 x 288 each, the window's 0.66 x 0.98 m); the four machines show them plain and mirrored. */
  drinks: [r(0, 0, 192, 288), r(192, 0, 192, 288)],
  /** The four lit header strips over the windows (brand shapes, the cold and hot tabs). */
  header: [r(0, 288, 512, 24), r(0, 312, 512, 24), r(0, 336, 512, 24), r(0, 360, 512, 24)],
  /** The tobacco machine's backlit window (0.66 x 0.42 m). */
  tobacco: r(384, 0, 128, 82),
  /** Eight cigarette pack fronts (two rows of four). */
  packs: Array.from({ length: 8 }, (_, i) => r(384 + (i % 4) * 32, 82 + Math.floor(i / 4) * 48, 32, 48)),
  /** Two red LED price displays (4 digits). */
  price: [r(384, 178, 64, 16), r(448, 178, 64, 16)],
} as const;

/** UVs of a rect: [u0, v0, u1, v1] with v0 the rect's bottom. A pixel's half is trimmed so neighbours never bleed in. */
export function atlasUV(rect: AtlasRect): [number, number, number, number] {
  const e = 0.5;
  return [(rect.x + e) / ATLAS_W, 1 - (rect.y + rect.h - e) / ATLAS_H, (rect.x + rect.w - e) / ATLAS_W, 1 - (rect.y + e) / ATLAS_H];
}

/**
 * The product window's shelves, in window fractions (u 0 at the viewer's left, v 0 at the bottom): the picture draws
 * the products and the region's prefab puts a 3D shelf lip and a push button under each one at the same places.
 */
export const VENDING_SHELVES = { n: 4, per: 6, top: 0.975, band: 0.235, lip: 0.06, u0: 0.035, u1: 0.965 } as const;

/** The middle of shelf `row`'s lip (row 0 is the top shelf), as a window fraction from the bottom. */
export function shelfLipV(row: number): number {
  const S = VENDING_SHELVES;
  return S.top - (row + 1) * S.band + S.lip / 2;
}

/** The middle of product `i` on a shelf, as a window fraction from the left. */
export function productU(i: number): number {
  const S = VENDING_SHELVES;
  return S.u0 + ((S.u1 - S.u0) * (i + 0.5)) / S.per;
}

/** Hot drinks (red buttons and tags): the bottom shelf, as on a winter machine (the same either way round: pictures mirror). */
export function isHot(row: number, _i: number): boolean {
  return row === VENDING_SHELVES.n - 1;
}

/** A lit quad for the region's display mesh, in a prefab's frame, facing +z. `slot` names the atlas rect. */
export interface LitQuad {
  center: [number, number, number];
  size: [number, number];
  slot: { kind: 'drinks' | 'header' | 'price' | 'packs'; i: number } | { kind: 'tobacco' };
  /** Shows the rect mirrored left to right. */
  flip?: boolean;
}

/** The atlas rect a lit quad shows. */
export function slotRect(slot: LitQuad['slot']): AtlasRect {
  const A = VENDING_ATLAS;
  if (slot.kind === 'tobacco') return A.tobacco;
  const list: readonly AtlasRect[] = A[slot.kind];
  return list[slot.i % list.length] as AtlasRect;
}

/** A lit quad as geometry (its UVs on the atlas rect), moved by `m` (the prefab's placement). */
export function litQuadGeometry(q: LitQuad, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(q.size[0], q.size[1]);
  const [u0, v0, u1, v1] = atlasUV(slotRect(q.slot));
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) {
    const u = q.flip ? 1 - uv.getX(k) : uv.getX(k);
    uv.setXY(k, u0 + u * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
  }
  g.translate(q.center[0], q.center[1], q.center[2]);
  g.applyMatrix4(m);
  return g;
}

/** Node fallback: the same slot layout at 1/8 size, RGBA rows bottom to top like a DataTexture. */
export function vendingAtlasPixels(): { data: Uint8Array; w: number; h: number } {
  const k = 8;
  const w = ATLAS_W / k;
  const h = ATLAS_H / k;
  const out = new Uint8Array(w * h * 4);
  const put = (x: number, y: number, c: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = ((h - 1 - y) * w + x) * 4;
    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
    out[o + 3] = 255;
  };
  const fill = (rect: AtlasRect, c: readonly [number, number, number]): void => {
    for (let y = Math.floor(rect.y / k); y < Math.ceil((rect.y + rect.h) / k); y++) for (let x = Math.floor(rect.x / k); x < Math.ceil((rect.x + rect.w) / k); x++) put(x, y, c);
  };
  VENDING_ATLAS.drinks.forEach((d, i) => {
    const sw = d.w / k;
    const sh = d.h / k;
    const px = vendingPixels(7 + i, sw, sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const o = ((sh - 1 - y) * sw + x) * 4;
        put(d.x / k + x, d.y / k + y, [px[o] ?? 0, px[o + 1] ?? 0, px[o + 2] ?? 0]);
      }
    }
  });
  for (const hd of VENDING_ATLAS.header) fill(hd, [40, 70, 120]);
  fill(VENDING_ATLAS.tobacco, [214, 220, 222]);
  VENDING_ATLAS.packs.forEach((p, i) => fill(p, PACKS[i]?.ground ?? [230, 230, 230]));
  for (const p of VENDING_ATLAS.price) fill(p, [30, 6, 6]);
  return { data: out, w, h };
}

/** The atlas as a texture: a canvas in the browser, the Node fallback without a DOM. No mips (the plan's 2 MB). */
export function makeVendingAtlas(): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    drawVendingAtlas(g);
    tex = new THREE.CanvasTexture(canvas);
  } else {
    const px = vendingAtlasPixels();
    tex = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'vending_atlas';
  return tex;
}

// ---- Drawing -------------------------------------------------------------------------------------------------------

type RGB = readonly [number, number, number];
const css = (c: RGB, k = 1, a = 1): string => `rgba(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))},${a})`;

/** Invented drink brands: a body colour, an accent and the label's shape. */
interface Brand {
  body: RGB;
  accent: RGB;
  band: RGB;
  mark: 'circle' | 'wave' | 'leaf' | 'stripe' | 'star' | 'drop';
}
const BRANDS: readonly Brand[] = [
  { body: [200, 36, 32], accent: [250, 246, 238], band: [250, 246, 238], mark: 'wave' },
  { body: [28, 52, 120], accent: [230, 190, 80], band: [240, 238, 230], mark: 'star' },
  { body: [244, 240, 228], accent: [60, 150, 220], band: [60, 150, 220], mark: 'drop' },
  { body: [60, 120, 60], accent: [236, 230, 200], band: [200, 220, 150], mark: 'leaf' },
  { body: [240, 200, 40], accent: [210, 60, 40], band: [250, 250, 240], mark: 'circle' },
  { body: [90, 56, 36], accent: [230, 200, 150], band: [200, 150, 90], mark: 'stripe' },
  { body: [40, 170, 190], accent: [250, 250, 250], band: [250, 250, 250], mark: 'drop' },
  { body: [235, 110, 40], accent: [250, 240, 210], band: [120, 40, 20], mark: 'circle' },
  { body: [30, 30, 34], accent: [210, 170, 70], band: [210, 170, 70], mark: 'stripe' },
  { body: [230, 90, 140], accent: [250, 240, 245], band: [250, 240, 245], mark: 'star' },
  { body: [150, 196, 60], accent: [250, 250, 220], band: [40, 90, 40], mark: 'leaf' },
  { body: [176, 132, 70], accent: [80, 40, 20], band: [240, 220, 180], mark: 'wave' },
];
type Shape = 'can' | 'tall' | 'pet' | 'coffee' | 'bottle';

function mark(g: CanvasRenderingContext2D, kind: Brand['mark'], cx: number, cy: number, s: number, c: RGB): void {
  g.fillStyle = css(c);
  g.strokeStyle = css(c);
  g.beginPath();
  switch (kind) {
    case 'circle':
      g.arc(cx, cy, s * 0.42, 0, Math.PI * 2);
      g.fill();
      break;
    case 'wave':
      g.lineWidth = s * 0.22;
      g.moveTo(cx - s * 0.5, cy);
      g.bezierCurveTo(cx - s * 0.2, cy - s * 0.5, cx + s * 0.2, cy + s * 0.5, cx + s * 0.5, cy);
      g.stroke();
      break;
    case 'leaf':
      g.ellipse(cx, cy, s * 0.22, s * 0.45, 0.6, 0, Math.PI * 2);
      g.fill();
      break;
    case 'stripe':
      g.fillRect(cx - s * 0.5, cy - s * 0.12, s, s * 0.24);
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? s * 0.2 : s * 0.48;
        if (i === 0) g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        else g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
      break;
    case 'drop':
      g.moveTo(cx, cy - s * 0.5);
      g.quadraticCurveTo(cx + s * 0.4, cy + s * 0.1, cx, cy + s * 0.42);
      g.quadraticCurveTo(cx - s * 0.4, cy + s * 0.1, cx, cy - s * 0.5);
      g.fill();
      break;
  }
}

/** A cylinder's shading across its width: dark edges, a soft highlight left of centre (the backlight wraps it). */
function cylShade(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const gr = g.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.42)');
  gr.addColorStop(0.18, 'rgba(0,0,0,0.08)');
  gr.addColorStop(0.32, 'rgba(255,255,255,0.32)');
  gr.addColorStop(0.42, 'rgba(255,255,255,0.05)');
  gr.addColorStop(0.8, 'rgba(0,0,0,0.12)');
  gr.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
}

/** One product standing on a shelf, its foot at (cx, base). `s` is pixels per meter. */
function product(g: CanvasRenderingContext2D, shape: Shape, b: Brand, cx: number, base: number, s: number): void {
  const dims: Record<Shape, [number, number]> = { can: [0.066, 0.122], tall: [0.066, 0.166], pet: [0.07, 0.205], coffee: [0.053, 0.105], bottle: [0.066, 0.19] };
  const [dw, dh] = dims[shape];
  const w = dw * s;
  const h = dh * s;
  const x = cx - w / 2;
  const top = base - h;
  g.save();
  g.beginPath();
  if (shape === 'pet' || shape === 'bottle') {
    // Shoulders into a neck and a cap.
    const neck = w * (shape === 'pet' ? 0.36 : 0.3);
    const sh = top + h * (shape === 'pet' ? 0.3 : 0.38);
    g.moveTo(x, base - w * 0.08);
    g.lineTo(x, sh);
    g.quadraticCurveTo(x, sh - h * 0.12, cx - neck / 2, sh - h * 0.17);
    g.lineTo(cx - neck / 2, top + h * 0.06);
    g.lineTo(cx + neck / 2, top + h * 0.06);
    g.lineTo(cx + neck / 2, sh - h * 0.17);
    g.quadraticCurveTo(x + w, sh - h * 0.12, x + w, sh);
    g.lineTo(x + w, base - w * 0.08);
    g.quadraticCurveTo(x + w, base, cx, base);
    g.quadraticCurveTo(x, base, x, base - w * 0.08);
  } else {
    g.moveTo(x + w * 0.08, top);
    g.lineTo(x + w * 0.92, top);
    g.lineTo(x + w, top + w * 0.1);
    g.lineTo(x + w, base - w * 0.06);
    g.lineTo(x + w * 0.9, base);
    g.lineTo(x + w * 0.1, base);
    g.lineTo(x, base - w * 0.06);
    g.lineTo(x, top + w * 0.1);
  }
  g.closePath();
  g.clip();
  // Body: a PET shows its drink through clear plastic (lighter), cans are printed all over.
  g.fillStyle = shape === 'pet' ? css(b.body, 1.25, 1) : css(b.body);
  g.fillRect(x - 1, top - 1, w + 2, h + 2);
  if (shape === 'pet' || shape === 'bottle') {
    const ly = top + h * 0.5;
    g.fillStyle = css(b.band);
    g.fillRect(x, ly, w, h * 0.3);
    mark(g, b.mark, cx, ly + h * 0.15, w * 0.62, b.body);
    g.fillStyle = css(b.accent);
    g.fillRect(x, ly - h * 0.03, w, h * 0.03);
  } else {
    g.fillStyle = css(b.band);
    g.fillRect(x, top + h * 0.6, w, h * 0.16);
    mark(g, b.mark, cx, top + h * 0.38, w * 0.66, b.accent);
    // The rolled top rim and the base in can steel.
    g.fillStyle = 'rgba(205,210,214,1)';
    g.fillRect(x, top, w, h * 0.06);
    g.fillRect(x, base - h * 0.04, w, h * 0.04);
  }
  cylShade(g, x, top, w, h);
  g.restore();
  if (shape === 'pet' || shape === 'bottle') {
    // The cap.
    const cw = w * (shape === 'pet' ? 0.42 : 0.34);
    g.fillStyle = css(b.accent, 0.95);
    g.fillRect(cx - cw / 2, top, cw, h * 0.07);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(cx + cw * 0.15, top, cw * 0.35, h * 0.07);
  }
}

/** Red 7 segment digits (the price displays), drawn as bars (no font). */
const SEGS: Record<string, string> = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcfgd' };
function segDigits(g: CanvasRenderingContext2D, text: string, x: number, y: number, dw: number, dh: number, on: string, off: string): void {
  const t = Math.max(1.5, dw * 0.16);
  [...text].forEach((ch, i) => {
    const ox = x + i * dw * 1.3;
    const lit = SEGS[ch] ?? '';
    const bars: Record<string, [number, number, number, number]> = {
      a: [ox + t, y, dw - 2 * t, t],
      b: [ox + dw - t, y + t, t, dh / 2 - 1.5 * t],
      c: [ox + dw - t, y + dh / 2 + t / 2, t, dh / 2 - 1.5 * t],
      d: [ox + t, y + dh - t, dw - 2 * t, t],
      e: [ox, y + dh / 2 + t / 2, t, dh / 2 - 1.5 * t],
      f: [ox, y + t, t, dh / 2 - 1.5 * t],
      g: [ox + t, y + dh / 2 - t / 2, dw - 2 * t, t],
    };
    for (const [k, rr] of Object.entries(bars)) {
      g.fillStyle = lit.includes(k) ? on : off;
      g.fillRect(rr[0], rr[1], rr[2], rr[3]);
    }
  });
}

function drawDrinks(g: CanvasRenderingContext2D, rect: AtlasRect, variant: number, rng: Rng): void {
  const S = VENDING_SHELVES;
  const { x: X, y: Y, w: W, h: H } = rect;
  const ppm = W / 0.66;
  g.save();
  g.beginPath();
  g.rect(X, Y, W, H);
  g.clip();
  // The cool white backlight, brightest behind the products, falling off at the very top and bottom.
  const bg = g.createLinearGradient(0, Y, 0, Y + H);
  bg.addColorStop(0, '#c8d6e0');
  bg.addColorStop(0.08, '#eef4f8');
  bg.addColorStop(0.9, '#e4ecf2');
  bg.addColorStop(1, '#b8c6d0');
  g.fillStyle = bg;
  g.fillRect(X, Y, W, H);
  const vy = (v: number): number => Y + (1 - v) * H;
  const ux = (u: number): number => X + u * W;
  const shapes: readonly Shape[] = ['can', 'pet', 'tall', 'coffee', 'pet', 'bottle', 'can'];
  for (let row = 0; row < S.n; row++) {
    const bandTop = vy(S.top - row * S.band);
    const lipTop = vy(S.top - (row + 1) * S.band + S.lip);
    const lipBottom = vy(S.top - (row + 1) * S.band);
    // Each shelf's back: a soft light box (brighter middle), a thin divider line under the shelf above.
    const sb = g.createLinearGradient(0, bandTop, 0, lipTop);
    sb.addColorStop(0, 'rgba(150,170,186,0.55)');
    sb.addColorStop(0.25, 'rgba(255,255,255,0)');
    sb.addColorStop(1, 'rgba(210,224,234,0.3)');
    g.fillStyle = sb;
    g.fillRect(X, bandTop, W, lipTop - bandTop);
    for (let i = 0; i < S.per; i++) {
      const hot = isHot(row, i);
      const b = BRANDS[Math.floor(rng() * BRANDS.length) % BRANDS.length] ?? BRANDS[0]!;
      const shape: Shape = hot ? (rng() < 0.6 ? 'coffee' : 'bottle') : (shapes[(i + row * 2 + variant) % shapes.length] ?? 'can');
      const cx = ux(productU(i));
      // A soft shadow under the dummy, then the dummy itself.
      g.fillStyle = 'rgba(40,50,60,0.25)';
      g.beginPath();
      g.ellipse(cx, lipTop - 1, 0.03 * ppm, 2.2, 0, 0, Math.PI * 2);
      g.fill();
      product(g, shape, b, cx, lipTop - 1.5, ppm);
    }
    // The lip zone (the 3D lip sits in front of it): dark grey with a price tag per product, red for hot, blue for cold.
    g.fillStyle = '#2a323a';
    g.fillRect(X, lipTop, W, lipBottom - lipTop);
    for (let i = 0; i < S.per; i++) {
      const cx = ux(productU(i));
      const tw = 0.07 * ppm;
      // Under the 3D lip (it covers the zone's top quarter), above the 3D buttons.
      const ty = lipTop + (lipBottom - lipTop) * 0.34;
      const th = (lipBottom - lipTop) * 0.26;
      g.fillStyle = isHot(row, i) ? '#d8382c' : '#2a6ad0';
      g.fillRect(cx - tw / 2, ty, tw, th);
      g.fillStyle = '#f4f4f0';
      g.fillRect(cx - tw / 2 + 2, ty + 2, tw * 0.55, th - 4);
      // A dark price bar on the tag (no digits: the pictures are shown mirrored too).
      g.fillStyle = '#303438';
      g.fillRect(cx - tw / 2 + 3, ty + th * 0.4, tw * 0.4, Math.max(1, th * 0.25));
    }
  }
  // A faint film and a few greasy finger marks on the inner glass (it sits in front of the picture).
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(160,170,180,${0.05 + rng() * 0.05})`;
    g.beginPath();
    g.ellipse(X + rng() * W, Y + H * (0.55 + rng() * 0.4), 6 + rng() * 10, 4 + rng() * 6, rng() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawHeader(g: CanvasRenderingContext2D, rect: AtlasRect, variant: number): void {
  const { x, y, w, h } = rect;
  const grounds: readonly RGB[] = [[34, 48, 92], [110, 22, 22], [20, 60, 110], [52, 56, 60]];
  const ground = grounds[variant % grounds.length] ?? grounds[0]!;
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, css(ground, 0.75));
  gr.addColorStop(0.5, css(ground, 1));
  gr.addColorStop(1, css(ground, 0.6));
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  // The brand mark on the left: a disc, a swoosh and a bar in the brand's colours (no letters).
  const b = BRANDS[(variant * 5 + 1) % BRANDS.length] ?? BRANDS[0]!;
  g.fillStyle = css(b.accent, 0.8);
  g.beginPath();
  g.arc(x + 22, y + h / 2, h * 0.34, 0, Math.PI * 2);
  g.fill();
  mark(g, b.mark, x + 22, y + h / 2, h * 0.5, ground);
  g.strokeStyle = css([236, 236, 230], 0.75);
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x + 46, y + h * 0.66);
  g.bezierCurveTo(x + 90, y + h * 0.2, x + 140, y + h * 0.2, x + 190, y + h * 0.5);
  g.stroke();
  g.fillStyle = css(b.body, 0.85);
  g.fillRect(x + 196, y + h * 0.3, 70, h * 0.4);
  // The cold and hot tabs on the right (dimmer than the display: the header is a strip, not a light).
  const tab = (tx: number, word: string, fill: string): void => {
    g.fillStyle = fill;
    const pad = Math.round(h * 0.14);
    g.fillRect(tx, y + pad, 98, h - 2 * pad);
    paintWords(g, [word], tx + 4, y + pad, 90, h - 2 * pad, { fill: '#e8ecf0' }, 0.86);
  };
  tab(x + w - 214, '冷たい', '#1e5cb8');
  tab(x + w - 108, '温かい', '#b82a22');
}

/** Cigarette pack fronts: a ground, a band and a shape each (invented, no letters). */
const PACKS: ReadonlyArray<{ ground: RGB; band: RGB; shape: 'chevron' | 'disc' | 'bar' | 'crest' }> = [
  { ground: [240, 238, 232], band: [200, 30, 30], shape: 'chevron' },
  { ground: [24, 40, 90], band: [214, 176, 80], shape: 'bar' },
  { ground: [236, 236, 236], band: [40, 140, 90], shape: 'disc' },
  { ground: [26, 26, 28], band: [210, 172, 70], shape: 'crest' },
  { ground: [214, 200, 160], band: [120, 70, 30], shape: 'bar' },
  { ground: [40, 110, 170], band: [240, 240, 240], shape: 'chevron' },
  { ground: [180, 30, 36], band: [240, 236, 226], shape: 'disc' },
  { ground: [236, 240, 244], band: [70, 120, 200], shape: 'crest' },
];

function drawPack(g: CanvasRenderingContext2D, rect: AtlasRect, i: number): void {
  const p = PACKS[i % PACKS.length] ?? PACKS[0]!;
  const { x, y, w, h } = rect;
  g.fillStyle = css(p.ground);
  g.fillRect(x, y, w, h);
  g.fillStyle = css(p.band);
  if (p.shape === 'chevron') {
    g.beginPath();
    g.moveTo(x, y + h * 0.35);
    g.lineTo(x + w / 2, y + h * 0.55);
    g.lineTo(x + w, y + h * 0.35);
    g.lineTo(x + w, y + h * 0.5);
    g.lineTo(x + w / 2, y + h * 0.7);
    g.lineTo(x, y + h * 0.5);
    g.closePath();
    g.fill();
  } else if (p.shape === 'disc') {
    g.beginPath();
    g.arc(x + w / 2, y + h * 0.5, w * 0.3, 0, Math.PI * 2);
    g.fill();
  } else if (p.shape === 'bar') {
    g.fillRect(x, y + h * 0.42, w, h * 0.16);
  } else {
    g.beginPath();
    g.moveTo(x + w / 2, y + h * 0.3);
    g.lineTo(x + w * 0.78, y + h * 0.45);
    g.lineTo(x + w / 2, y + h * 0.72);
    g.lineTo(x + w * 0.22, y + h * 0.45);
    g.closePath();
    g.fill();
  }
  // The flip top's line and a darker foot.
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x, y + h * 0.2, w, 1);
  g.fillRect(x, y + h - 4, w, 4);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(x + 2, y, 2, h);
}

function drawTobacco(g: CanvasRenderingContext2D, rect: AtlasRect): void {
  const { x, y, w, h } = rect;
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, '#d8dee2');
  gr.addColorStop(0.5, '#f2f4f2');
  gr.addColorStop(1, '#ccd2d6');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  // Three shelf bands with a soft shadow under each rail.
  for (let row = 0; row < 3; row++) {
    const ry = y + h * (0.31 + row * 0.31);
    g.fillStyle = 'rgba(60,70,76,0.35)';
    g.fillRect(x, ry, w, 3);
    g.fillStyle = 'rgba(60,70,76,0.12)';
    g.fillRect(x, ry + 3, w, 5);
  }
}

function drawPrice(g: CanvasRenderingContext2D, rect: AtlasRect, text: string): void {
  g.fillStyle = '#140404';
  g.fillRect(rect.x, rect.y, rect.w, rect.h);
  segDigits(g, text, rect.x + 4, rect.y + 3, (rect.w - 8) / 5.2, rect.h - 6, '#ff3a2a', 'rgba(80,14,10,0.9)');
}

/** Draws the whole atlas (call `ensureSignageFonts()` first: the header tabs use the signage font). */
export function drawVendingAtlas(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#101214';
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  VENDING_ATLAS.drinks.forEach((d, i) => drawDrinks(g, d, i, createRng(301 + i * 17)));
  VENDING_ATLAS.header.forEach((hd, i) => drawHeader(g, hd, i));
  drawTobacco(g, VENDING_ATLAS.tobacco);
  VENDING_ATLAS.packs.forEach((p, i) => drawPack(g, p, i));
  drawPrice(g, VENDING_ATLAS.price[0], '0130');
  drawPrice(g, VENDING_ATLAS.price[1], '0000');
}
