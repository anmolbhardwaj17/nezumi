import * as THREE from 'three';
import type { PartBuilder, Xf } from './parts';
import type { LabelRect } from './labelAtlas';
import { texAnisotropy } from '../../render/textureQuality';
import { markSharedTexture } from '../../render/sharedTextures';

/**
 * P7-289: the label atlas's prize page. The pachinko prize counter's goods (boxed toys, snack boxes, cigarette cartons,
 * appliance boxes, lighters, watch dials, bottle labels, price tags) need far more printed faces than the shared 256 x 256
 * label atlas has room for (it is full, and the can variety shader reads its layout), so they get a page of their own:
 * one 512 x 512 canvas with mips (1.4 MB), drawn once (about 3 ms), built only by the regions that place prizes. Same
 * rules as the label atlas: invented designs only (colour shapes, product pictures, no letters; the price tags carry
 * digits), tinted by vertex colour, every prize part on one material (one draw). Plain swatches (white, chrome, gold,
 * velvet) let the plush, the watch cases and the lighters' metal ride the same material.
 *
 * Rects are canvas pixels, top left origin, like `LabelRect`.
 */
export const PRIZE_W = 512;
export const PRIZE_H = 512;

type RGB = readonly [number, number, number];
const r = (x: number, y: number, w: number, h: number): LabelRect => ({ x, y, w, h });

export type PrizeKind = 'toy' | 'snack' | 'appliance' | 'carton';

/** One printed box: its front, its narrow side and its top. */
export interface BoxFaces {
  front: LabelRect;
  side: LabelRect;
  top: LabelRect;
}

interface Design {
  kind: PrizeKind;
  ground: RGB;
  band: RGB;
  accent: RGB;
  /** Which picture the front carries (per kind). */
  art: number;
}

/** Five boxed toys, five snack boxes, four appliance boxes, three cigarette cartons. */
export const PRIZE_DESIGNS: readonly Design[] = [
  { kind: 'toy', ground: [36, 88, 196], band: [250, 210, 40], accent: [220, 40, 40], art: 0 }, // robot
  { kind: 'toy', ground: [236, 120, 170], band: [250, 246, 236], accent: [220, 40, 50], art: 1 }, // lucky cat
  { kind: 'toy', ground: [210, 36, 36], band: [30, 30, 34], accent: [250, 210, 40], art: 2 }, // racing car
  { kind: 'toy', ground: [60, 150, 70], band: [246, 140, 30], accent: [250, 240, 200], art: 3 }, // dinosaur
  { kind: 'toy', ground: [120, 60, 170], band: [236, 196, 80], accent: [250, 220, 230], art: 4 }, // figure
  { kind: 'snack', ground: [96, 52, 30], band: [222, 180, 70], accent: [200, 40, 40], art: 0 }, // chocolate
  { kind: 'snack', ground: [240, 226, 196], band: [200, 40, 34], accent: [190, 130, 60], art: 1 }, // rice crackers
  { kind: 'snack', ground: [250, 206, 40], band: [210, 40, 30], accent: [240, 170, 60], art: 2 }, // chips
  { kind: 'snack', ground: [50, 110, 200], band: [246, 246, 246], accent: [170, 110, 60], art: 3 }, // cookies
  { kind: 'snack', ground: [246, 170, 190], band: [210, 30, 60], accent: [80, 160, 70], art: 4 }, // strawberry
  { kind: 'appliance', ground: [236, 238, 240], band: [40, 90, 170], accent: [70, 74, 80], art: 0 }, // rice cooker
  { kind: 'appliance', ground: [200, 230, 244], band: [30, 120, 190], accent: [250, 250, 250], art: 1 }, // fan
  { kind: 'appliance', ground: [30, 30, 36], band: [210, 40, 40], accent: [200, 200, 210], art: 2 }, // game console
  { kind: 'appliance', ground: [240, 140, 50], band: [250, 240, 220], accent: [60, 50, 46], art: 3 }, // kettle
  { kind: 'carton', ground: [244, 242, 236], band: [200, 30, 36], accent: [30, 30, 30], art: 0 },
  { kind: 'carton', ground: [30, 70, 150], band: [246, 246, 246], accent: [200, 170, 90], art: 1 },
  { kind: 'carton', ground: [236, 244, 236], band: [40, 140, 80], accent: [30, 80, 50], art: 2 },
];

/** The slots: each design a 128 x 64 block (front 64 x 64, side 32 x 64, top 32 x 64; a carton: top 128 x 40, front 128 x 24). */
function layout(): { boxes: BoxFaces[]; misc: { swatch: LabelRect; lighters: LabelRect; dials: LabelRect; bottles: LabelRect; tags: LabelRect } } {
  const boxes: BoxFaces[] = [];
  PRIZE_DESIGNS.forEach((d, i) => {
    const x = (i % 4) * 128;
    const y = Math.floor(i / 4) * 64;
    if (d.kind === 'carton') boxes.push({ top: r(x, y, 128, 40), front: r(x, y + 40, 128, 24), side: r(x, y + 40, 24, 24) });
    else boxes.push({ front: r(x, y, 64, 64), side: r(x + 64, y, 32, 64), top: r(x + 96, y, 32, 64) });
  });
  // The designs fill rows 0 to 4 (17 blocks: row 4 holds one); the misc cells follow in row 4.
  const y = 4 * 64;
  return { boxes, misc: { swatch: r(128, y, 64, 64), lighters: r(192, y, 64, 64), dials: r(256, y, 64, 64), bottles: r(320, y, 64, 64), tags: r(384, y, 64, 64) } };
}

const L = layout();

export const PRIZE_ATLAS = {
  boxes: L.boxes,
  /** Plain swatches (32 x 32 each): a white one for vertex coloured parts, brushed chrome, gold, dark velvet. */
  swatch: {
    white: r(L.misc.swatch.x, L.misc.swatch.y, 32, 32),
    chrome: r(L.misc.swatch.x + 32, L.misc.swatch.y, 32, 32),
    gold: r(L.misc.swatch.x, L.misc.swatch.y + 32, 32, 32),
    velvet: r(L.misc.swatch.x + 32, L.misc.swatch.y + 32, 32, 32),
  },
  /** Four lighter bodies (16 x 64 each). */
  lighters: Array.from({ length: 4 }, (_, i) => r(L.misc.lighters.x + i * 16, L.misc.lighters.y, 16, 64)),
  /** Four watch dials (32 x 32 each). */
  dials: Array.from({ length: 4 }, (_, i) => r(L.misc.dials.x + (i % 2) * 32, L.misc.dials.y + Math.floor(i / 2) * 32, 32, 32)),
  /** Two bottle labels (64 x 32): a whisky label, a sake label. */
  bottles: [r(L.misc.bottles.x, L.misc.bottles.y, 64, 32), r(L.misc.bottles.x, L.misc.bottles.y + 32, 64, 32)],
  /** Four price tags (32 x 32): a white card with a red edge and a ball count. */
  tags: Array.from({ length: 4 }, (_, i) => r(L.misc.tags.x + (i % 2) * 32, L.misc.tags.y + Math.floor(i / 2) * 32, 32, 32)),
} as const;

/** Index of the first design of a kind, and how many there are. */
export function designsOf(kind: PrizeKind): number[] {
  return PRIZE_DESIGNS.map((d, i) => (d.kind === kind ? i : -1)).filter((i) => i >= 0);
}

/** Every slot, for tests (no two overlap, except a carton's end, which is the start of its front; all inside the canvas). */
export function prizeRects(): LabelRect[] {
  const A = PRIZE_ATLAS;
  return [...A.boxes.flatMap((b, i) => (PRIZE_DESIGNS[i]?.kind === 'carton' ? [b.front, b.top] : [b.front, b.side, b.top])), ...Object.values(A.swatch), ...A.lighters, ...A.dials, ...A.bottles, ...A.tags];
}

/** UVs of a rect: [u0, v0, u1, v1] with v0 the rect's bottom, `inset` pixels trimmed so neighbours never bleed in. */
export function prizeUV(rect: LabelRect, inset = 0.5): [number, number, number, number] {
  return [(rect.x + inset) / PRIZE_W, 1 - (rect.y + rect.h - inset) / PRIZE_H, (rect.x + rect.w - inset) / PRIZE_W, 1 - (rect.y + inset) / PRIZE_H];
}

/** Maps a geometry's 0..1 UVs (or the given vertex range's) onto a rect of the prize page. */
export function fitPrizeUV(g: THREE.BufferGeometry, rect: LabelRect, from = 0, to = -1, inset = 0.5): void {
  const [u0, v0, u1, v1] = prizeUV(rect, inset);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const end = to < 0 ? uv.count : to;
  for (let i = from; i < end; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
}

/**
 * A printed prize box on the `label` surface: the +z face is the front, ±x the sides, +y the top. Faces get a fixed key
 * light shade in their vertex colours (top 1, front 0.92, sides 0.74, back and bottom 0.6), so a box reads as a solid
 * under the display's even light.
 */
export function prizeBox(b: PartBuilder, design: number, size: [number, number, number], xf?: Xf, color = 0xffffff): void {
  const f = PRIZE_ATLAS.boxes[design % PRIZE_ATLAS.boxes.length] as BoxFaces;
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
  const order = [f.side, f.side, f.top, f.side, f.front, f.front];
  order.forEach((rect, i) => fitPrizeUV(g, rect, i * 4, i * 4 + 4));
  faceShade(g, [0.74, 0.74, 1, 0.6, 0.92, 0.6]);
  b.add('label', color, g, xf);
}

/** Any geometry printed with one rect (a swatch, a dial, a label wrap), its own 0..1 UVs fitted into it. */
export function prizePrint(b: PartBuilder, rect: LabelRect, geo: THREE.BufferGeometry, color = 0xffffff, xf?: Xf): void {
  // Swatches are uniform: take their middle only (no edge bleed at any mip).
  const inset = Object.values(PRIZE_ATLAS.swatch).includes(rect) ? 6 : 0.5;
  fitPrizeUV(geo, rect, 0, -1, inset);
  b.add('label', color, geo, xf);
}

/** Per face brightness for a BoxGeometry (+x, -x, +y, -y, +z, -z; four vertices each), as the `shade` PartBuilder reads. */
function faceShade(g: THREE.BufferGeometry, k: readonly number[]): void {
  const n = g.getAttribute('position').count;
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = k[Math.floor(i / 4)] ?? 1;
  g.setAttribute('shade', new THREE.BufferAttribute(s, 1));
}

// ---- The texture ----------------------------------------------------------------------------------------------------

const css = (c: RGB, a = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Node fallback (vitest has no canvas): each box block's ground colour at 1/8 size, like `labelAtlasPixels`. */
export function prizeAtlasPixels(): { data: Uint8Array; w: number; h: number } {
  const k = 8;
  const w = PRIZE_W / k;
  const h = PRIZE_H / k;
  const out = new Uint8Array(w * h * 4).fill(255);
  PRIZE_ATLAS.boxes.forEach((b, i) => {
    const c = PRIZE_DESIGNS[i]?.ground ?? [220, 220, 220];
    for (const rect of [b.front, b.side, b.top])
      for (let y = Math.floor(rect.y / k); y < Math.ceil((rect.y + rect.h) / k); y++)
        for (let x = Math.floor(rect.x / k); x < Math.ceil((rect.x + rect.w) / k); x++) {
          const o = ((h - 1 - y) * w + x) * 4;
          out[o] = c[0];
          out[o + 1] = c[1];
          out[o + 2] = c[2];
        }
  });
  return { data: out, w, h };
}

let shared: { tex: THREE.Texture; users: number } | null = null;

/** The prize page (built on first use). Pair every call with `releasePrizeAtlas`. */
export function acquirePrizeAtlas(): THREE.Texture {
  if (shared) {
    shared.users++;
    return shared.tex;
  }
  // P3-044: owned here, not by the regions whose materials draw it (`deepDispose` skips it).
  shared = { tex: markSharedTexture(makePrizeAtlas()), users: 1 };
  return shared.tex;
}

export function releasePrizeAtlas(): void {
  if (!shared) return;
  shared.users--;
  if (shared.users > 0) return;
  shared.tex.dispose();
  shared = null;
}

export function makePrizeAtlas(): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = PRIZE_W;
    canvas.height = PRIZE_H;
    drawPrizeAtlas(g);
    tex = new THREE.CanvasTexture(canvas);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  } else {
    const px = prizeAtlasPixels();
    tex = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = texAnisotropy();
  tex.needsUpdate = true;
  tex.name = 'prize_atlas';
  return tex;
}

// ---- Drawing --------------------------------------------------------------------------------------------------------

function clip(g: CanvasRenderingContext2D, rect: LabelRect, fn: () => void): void {
  g.save();
  g.beginPath();
  g.rect(rect.x, rect.y, rect.w, rect.h);
  g.clip();
  fn();
  g.restore();
}

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number): void {
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, rad: number, c: string): void {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, rad, 0, Math.PI * 2);
  g.fill();
}

/** A starburst badge (a sale flash) with a pale centre dot. */
function burst(g: CanvasRenderingContext2D, x: number, y: number, rad: number, c: RGB): void {
  g.fillStyle = css(c);
  g.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10;
    const k = i % 2 ? rad * 0.62 : rad;
    g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  g.closePath();
  g.fill();
  disc(g, x, y, rad * 0.32, 'rgba(255,250,230,0.9)');
}

/** Light from the top left, a darker foot: printed cardboard under a shop light. */
function sheen(g: CanvasRenderingContext2D, rect: LabelRect): void {
  const gr = g.createLinearGradient(rect.x, rect.y, rect.x + rect.w * 0.6, rect.y + rect.h);
  gr.addColorStop(0, 'rgba(255,255,255,0.16)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.14)');
  g.fillStyle = gr;
  g.fillRect(rect.x, rect.y, rect.w, rect.h);
}

function drawToyArt(g: CanvasRenderingContext2D, d: Design, cx: number, cy: number): void {
  const a = css(d.accent);
  switch (d.art) {
    case 0: {
      // A tin robot: square head with two eyes and an antenna, a chest panel, arms.
      g.fillStyle = 'rgb(196,200,210)';
      g.fillRect(cx - 7, cy - 14, 14, 10);
      g.fillRect(cx - 9, cy - 3, 18, 14);
      g.fillRect(cx - 13, cy - 2, 3, 10);
      g.fillRect(cx + 10, cy - 2, 3, 10);
      g.fillRect(cx - 7, cy + 11, 5, 5);
      g.fillRect(cx + 2, cy + 11, 5, 5);
      g.fillStyle = 'rgb(250,220,60)';
      g.fillRect(cx - 5, cy - 11, 3, 3);
      g.fillRect(cx + 2, cy - 11, 3, 3);
      g.fillStyle = a;
      g.fillRect(cx - 5, cy + 1, 10, 6);
      g.fillRect(cx - 1, cy - 19, 2, 5);
      disc(g, cx, cy - 19, 2, a);
      break;
    }
    case 1: {
      // A beckoning lucky cat: white body, round head, ears, a red collar, a raised paw.
      disc(g, cx, cy + 6, 11, 'rgb(250,248,240)');
      disc(g, cx, cy - 7, 9, 'rgb(250,248,240)');
      g.fillStyle = 'rgb(250,248,240)';
      g.beginPath();
      g.moveTo(cx - 8, cy - 11);
      g.lineTo(cx - 6, cy - 19);
      g.lineTo(cx - 2, cy - 14);
      g.moveTo(cx + 8, cy - 11);
      g.lineTo(cx + 6, cy - 19);
      g.lineTo(cx + 2, cy - 14);
      g.fill();
      g.fillRect(cx + 8, cy - 12, 5, 12);
      g.fillStyle = a;
      g.fillRect(cx - 8, cy - 1, 16, 3);
      disc(g, cx, cy + 3, 2.2, 'rgb(240,200,60)');
      g.fillStyle = 'rgb(30,30,30)';
      g.fillRect(cx - 5, cy - 8, 3, 1.5);
      g.fillRect(cx + 2, cy - 8, 3, 1.5);
      break;
    }
    case 2: {
      // A racing car side on: body, cockpit, two wheels, a number disc (a plain ring, no digit).
      g.fillStyle = a;
      rrect(g, cx - 18, cy - 2, 36, 9, 3);
      g.fill();
      g.fillStyle = 'rgb(80,170,230)';
      rrect(g, cx - 6, cy - 8, 12, 7, 3);
      g.fill();
      disc(g, cx - 11, cy + 8, 5, 'rgb(24,24,26)');
      disc(g, cx + 11, cy + 8, 5, 'rgb(24,24,26)');
      disc(g, cx - 11, cy + 8, 2, 'rgb(200,200,206)');
      disc(g, cx + 11, cy + 8, 2, 'rgb(200,200,206)');
      disc(g, cx + 2, cy + 2.5, 3.2, 'rgb(250,250,250)');
      break;
    }
    case 3: {
      // A green dinosaur: body, neck and head, tail, spikes on the back, legs.
      g.fillStyle = 'rgb(110,200,90)';
      g.beginPath();
      g.ellipse(cx, cy + 4, 12, 8, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(cx + 6, cy - 12, 6, 14);
      g.beginPath();
      g.ellipse(cx + 12, cy - 13, 6, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(cx - 10, cy + 2);
      g.lineTo(cx - 22, cy + 10);
      g.lineTo(cx - 9, cy + 9);
      g.fill();
      g.fillRect(cx - 7, cy + 9, 4, 7);
      g.fillRect(cx + 3, cy + 9, 4, 7);
      g.fillStyle = a;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(cx - 8 + i * 5, cy - 3);
        g.lineTo(cx - 6 + i * 5, cy - 8);
        g.lineTo(cx - 4 + i * 5, cy - 3);
        g.fill();
      }
      disc(g, cx + 14, cy - 14, 1.2, 'rgb(20,20,20)');
      break;
    }
    default: {
      // A figure: hair, face, a coat with a gold sash, a little sword.
      disc(g, cx, cy - 9, 7, 'rgb(246,214,190)');
      g.fillStyle = 'rgb(40,30,60)';
      g.beginPath();
      g.arc(cx, cy - 11, 8, Math.PI, 0);
      g.fill();
      g.fillStyle = a;
      g.beginPath();
      g.moveTo(cx - 9, cy + 18);
      g.lineTo(cx - 6, cy - 2);
      g.lineTo(cx + 6, cy - 2);
      g.lineTo(cx + 9, cy + 18);
      g.fill();
      g.fillStyle = css(d.band);
      g.fillRect(cx - 7, cy + 4, 14, 3);
      g.fillStyle = 'rgb(210,214,220)';
      g.fillRect(cx + 10, cy - 6, 2, 20);
      break;
    }
  }
}

function drawSnackArt(g: CanvasRenderingContext2D, d: Design, cx: number, cy: number): void {
  const a = css(d.accent);
  switch (d.art) {
    case 0: {
      // A chocolate bar, half unwrapped: a gold foil end, a grid of squares.
      g.fillStyle = 'rgb(220,190,90)';
      g.fillRect(cx - 18, cy - 9, 12, 18);
      g.fillStyle = 'rgb(70,36,20)';
      g.fillRect(cx - 6, cy - 9, 24, 18);
      g.fillStyle = 'rgb(110,60,34)';
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) g.fillRect(cx - 5 + i * 6, cy - 8 + j * 6, 4.5, 4.5);
      break;
    }
    case 1: {
      // Rice crackers: three round brown crackers wrapped in nori strips.
      for (const [dx, dy] of [[-9, 2], [7, -4], [6, 9]] as const) {
        disc(g, cx + dx, cy + dy, 8, a);
        disc(g, cx + dx - 2, cy + dy - 2, 4, 'rgba(240,200,130,0.6)');
        g.fillStyle = 'rgb(30,40,30)';
        g.fillRect(cx + dx - 3, cy + dy - 8, 6, 16);
      }
      break;
    }
    case 2: {
      // Potato chips spilling from a bowl.
      g.fillStyle = 'rgb(200,40,30)';
      g.beginPath();
      g.ellipse(cx, cy + 8, 16, 6, 0, 0, Math.PI);
      g.fill();
      for (let i = 0; i < 7; i++) {
        g.fillStyle = i % 2 ? a : 'rgb(250,214,110)';
        g.beginPath();
        g.ellipse(cx - 12 + i * 4, cy + 2 - (i % 3) * 4, 6, 4, i * 0.6, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case 3: {
      // Cookies with chocolate chips, one bitten.
      for (const [dx, dy, k] of [[-8, -4, 9], [8, 4, 10], [-4, 10, 7]] as const) {
        disc(g, cx + dx, cy + dy, k, a);
        for (let i = 0; i < 4; i++) disc(g, cx + dx + Math.cos(i * 1.7) * k * 0.5, cy + dy + Math.sin(i * 1.7) * k * 0.5, 1.4, 'rgb(60,36,24)');
      }
      disc(g, cx + 16, cy - 2, 4, css(d.ground));
      break;
    }
    default: {
      // Strawberries: red hearts with green tops and pale seeds.
      for (const [dx, dy] of [[-8, 0], [8, -3], [1, 9]] as const) {
        g.fillStyle = 'rgb(220,30,50)';
        g.beginPath();
        g.moveTo(cx + dx - 8, cy + dy - 3);
        g.quadraticCurveTo(cx + dx, cy + dy - 9, cx + dx + 8, cy + dy - 3);
        g.lineTo(cx + dx, cy + dy + 9);
        g.closePath();
        g.fill();
        g.fillStyle = a;
        g.fillRect(cx + dx - 4, cy + dy - 7, 8, 3);
        for (let i = 0; i < 4; i++) disc(g, cx + dx - 3 + (i % 2) * 5, cy + dy - 1 + Math.floor(i / 2) * 4, 0.8, 'rgb(250,240,180)');
      }
      break;
    }
  }
}

function drawApplianceArt(g: CanvasRenderingContext2D, d: Design, cx: number, cy: number): void {
  const a = css(d.accent);
  switch (d.art) {
    case 0: {
      // A rice cooker: a rounded white body, a dark lid line, a control panel, a handle.
      g.fillStyle = 'rgb(250,250,250)';
      rrect(g, cx - 16, cy - 10, 32, 24, 8);
      g.fill();
      g.strokeStyle = a;
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = a;
      g.fillRect(cx - 16, cy - 3, 32, 2);
      g.fillRect(cx - 6, cy - 15, 12, 3);
      g.fillStyle = 'rgb(60,140,220)';
      g.fillRect(cx - 7, cy + 3, 14, 6);
      break;
    }
    case 1: {
      // An electric fan: a cage ring with blades, a stand.
      disc(g, cx, cy - 5, 15, 'rgb(250,250,250)');
      g.strokeStyle = 'rgb(140,150,160)';
      g.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(cx, cy - 5);
        g.lineTo(cx + Math.cos(i * 0.785) * 15, cy - 5 + Math.sin(i * 0.785) * 15);
        g.stroke();
      }
      g.fillStyle = 'rgb(60,150,220)';
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.ellipse(cx + Math.cos(i * 2.09) * 7, cy - 5 + Math.sin(i * 2.09) * 7, 6, 3, i * 2.09, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgb(120,130,140)';
      g.fillRect(cx - 1.5, cy + 10, 3, 8);
      g.fillRect(cx - 10, cy + 17, 20, 3);
      break;
    }
    case 2: {
      // A game console and its pad.
      g.fillStyle = 'rgb(232,232,236)';
      rrect(g, cx - 16, cy - 12, 32, 12, 2);
      g.fill();
      g.fillStyle = 'rgb(60,60,66)';
      g.fillRect(cx - 12, cy - 9, 12, 2);
      g.fillStyle = a;
      rrect(g, cx - 12, cy + 3, 24, 10, 5);
      g.fill();
      disc(g, cx + 6, cy + 7, 1.6, 'rgb(220,40,40)');
      disc(g, cx + 9, cy + 9, 1.6, 'rgb(60,140,230)');
      g.fillStyle = 'rgb(40,40,44)';
      g.fillRect(cx - 9, cy + 7, 6, 2);
      g.fillRect(cx - 7, cy + 5, 2, 6);
      break;
    }
    default: {
      // A kettle: a round body, a spout, a handle, a lid knob.
      disc(g, cx, cy + 3, 12, 'rgb(250,246,236)');
      g.strokeStyle = a;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy - 4, 9, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
      g.fillStyle = 'rgb(250,246,236)';
      g.beginPath();
      g.moveTo(cx + 9, cy + 2);
      g.lineTo(cx + 19, cy - 6);
      g.lineTo(cx + 19, cy - 3);
      g.lineTo(cx + 10, cy + 7);
      g.fill();
      disc(g, cx, cy - 9, 2.5, a);
      break;
    }
  }
}

function drawBoxDesign(g: CanvasRenderingContext2D, d: Design, f: BoxFaces): void {
  if (d.kind === 'carton') {
    drawCarton(g, d, f);
    return;
  }
  const { front, side, top } = f;
  // Front: the ground, a top band with a row of dots, a picture (a toy in a clear window, a snack, a product), a sale
  // burst, a foot band with stripes.
  clip(g, front, () => {
    const { x, y, w, h } = front;
    g.fillStyle = css(d.ground);
    g.fillRect(x, y, w, h);
    g.fillStyle = css(d.band);
    g.fillRect(x, y, w, 10);
    g.fillRect(x, y + h - 9, w, 9);
    g.fillStyle = css(d.accent, 0.85);
    for (let i = 0; i < 6; i++) disc(g, x + 6 + i * 10, y + 5, 2, css(d.accent, 0.85));
    for (let i = 0; i < 8; i++) g.fillRect(x + i * 8, y + h - 7, 4, 5);
    const cx = x + w / 2;
    const cy = y + h / 2 + 1;
    if (d.kind === 'toy') {
      // The clear window: dark inside, a pale rim, the toy, a glint across the film.
      g.fillStyle = 'rgb(250,246,236)';
      rrect(g, x + 7, y + 12, w - 14, h - 24, 6);
      g.fill();
      g.fillStyle = 'rgb(30,34,48)';
      rrect(g, x + 9, y + 14, w - 18, h - 28, 5);
      g.fill();
      drawToyArt(g, d, cx, cy);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath();
      g.moveTo(x + 14, y + 14);
      g.lineTo(x + 24, y + 14);
      g.lineTo(x + 14, y + h - 14);
      g.lineTo(x + 9, y + h - 14);
      g.fill();
    } else if (d.kind === 'snack') {
      g.fillStyle = css(d.band, 0.9);
      g.beginPath();
      g.moveTo(x, y + h * 0.62);
      g.lineTo(x + w, y + h * 0.36);
      g.lineTo(x + w, y + h * 0.5);
      g.lineTo(x, y + h * 0.76);
      g.fill();
      drawSnackArt(g, d, cx, cy + 2);
    } else {
      // An appliance box: the product on a pale panel, a colour stripe down the left.
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 8, y + 13, w - 14, h - 24);
      g.fillStyle = css(d.band);
      g.fillRect(x, y + 10, 5, h - 19);
      drawApplianceArt(g, d, cx + 2, cy);
    }
    burst(g, x + w - 11, y + 19, 8, d.kind === 'snack' ? [250, 220, 40] : d.accent);
    sheen(g, front);
  });
  // Side: the ground, the band, a small copy of the mark (a disc of the accent), a row of fine print bars.
  clip(g, side, () => {
    const { x, y, w, h } = side;
    g.fillStyle = css(d.ground);
    g.fillRect(x, y, w, h);
    g.fillStyle = css(d.band);
    g.fillRect(x, y, w, 10);
    g.fillRect(x, y + h - 9, w, 9);
    disc(g, x + w / 2, y + 24, 7, css(d.accent));
    g.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 4; i++) g.fillRect(x + 5, y + 36 + i * 4, w - 10 - (i % 2) * 6, 1.5);
    g.fillStyle = 'rgb(20,20,20)';
    for (let i = 0; i < 8; i++) g.fillRect(x + 6 + i * 2.4, y + h - 18, i % 3 ? 1 : 1.8, 7);
    sheen(g, side);
  });
  // Top: the ground with the band across and a handle cut or a tear strip.
  clip(g, top, () => {
    const { x, y, w, h } = top;
    g.fillStyle = css(d.ground);
    g.fillRect(x, y, w, h);
    g.fillStyle = css(d.band);
    g.fillRect(x, y + h / 2 - 5, w, 10);
    if (d.kind === 'appliance') {
      g.fillStyle = 'rgba(0,0,0,0.45)';
      rrect(g, x + w / 2 - 6, y + 12, 12, 5, 2.5);
      g.fill();
    }
    sheen(g, top);
  });
}

/** A carton of ten packs: the top shows the brand panel twice, the front a band with five pack ends. */
function drawCarton(g: CanvasRenderingContext2D, d: Design, f: BoxFaces): void {
  clip(g, f.top, () => {
    const { x, y, w, h } = f.top;
    g.fillStyle = css(d.ground);
    g.fillRect(x, y, w, h);
    for (let k = 0; k < 2; k++) {
      const px = x + 8 + k * 64;
      g.fillStyle = css(d.band);
      g.beginPath();
      g.moveTo(px, y + 6);
      g.lineTo(px + 48, y + 6);
      g.lineTo(px + 48, y + 18);
      g.lineTo(px + 24, y + 26);
      g.lineTo(px, y + 18);
      g.closePath();
      g.fill();
      disc(g, px + 24, y + 14, 5, css(d.accent));
      g.fillStyle = css(d.accent, 0.8);
      g.fillRect(px + 10, y + 31, 28, 2);
    }
    sheen(g, f.top);
  });
  clip(g, f.front, () => {
    const { x, y, w, h } = f.front;
    g.fillStyle = css(d.ground);
    g.fillRect(x, y, w, h);
    g.fillStyle = css(d.band);
    g.fillRect(x, y, w, 9);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 1; i < 5; i++) g.fillRect(x + (i * w) / 5, y, 1, h);
    for (let i = 0; i < 5; i++) disc(g, x + ((i + 0.5) * w) / 5, y + 15, 3, css(d.accent));
    sheen(g, f.front);
  });
}

function drawMisc(g: CanvasRenderingContext2D): void {
  const A = PRIZE_ATLAS;
  // Swatches.
  g.fillStyle = 'rgb(255,255,255)';
  g.fillRect(A.swatch.white.x, A.swatch.white.y, 32, 32);
  const chrome = g.createLinearGradient(A.swatch.chrome.x, A.swatch.chrome.y, A.swatch.chrome.x, A.swatch.chrome.y + 32);
  chrome.addColorStop(0, 'rgb(250,250,252)');
  chrome.addColorStop(0.45, 'rgb(170,174,182)');
  chrome.addColorStop(0.55, 'rgb(210,214,220)');
  chrome.addColorStop(1, 'rgb(120,124,132)');
  g.fillStyle = chrome;
  g.fillRect(A.swatch.chrome.x, A.swatch.chrome.y, 32, 32);
  const gold = g.createLinearGradient(A.swatch.gold.x, A.swatch.gold.y, A.swatch.gold.x, A.swatch.gold.y + 32);
  gold.addColorStop(0, 'rgb(255,236,160)');
  gold.addColorStop(0.5, 'rgb(212,166,70)');
  gold.addColorStop(1, 'rgb(150,108,40)');
  g.fillStyle = gold;
  g.fillRect(A.swatch.gold.x, A.swatch.gold.y, 32, 32);
  g.fillStyle = 'rgb(90,24,40)';
  g.fillRect(A.swatch.velvet.x, A.swatch.velvet.y, 32, 32);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = i % 2 ? 'rgba(130,40,60,0.5)' : 'rgba(60,14,28,0.5)';
    g.fillRect(A.swatch.velvet.x + ((i * 13) % 31), A.swatch.velvet.y + ((i * 7) % 31), 1, 1);
  }
  // Lighters: a coloured body with a sheen stripe and a small mark.
  const lc: RGB[] = [[210, 40, 40], [40, 90, 200], [220, 170, 60], [30, 30, 34]];
  A.lighters.forEach((rect, i) => {
    g.fillStyle = css(lc[i] as RGB);
    g.fillRect(rect.x, rect.y, rect.w, rect.h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(rect.x + 3, rect.y + 4, 2, rect.h - 8);
    disc(g, rect.x + 9, rect.y + 34, 3.5, 'rgba(255,250,230,0.85)');
  });
  // Watch dials: a face, hour ticks, two hands, a date window.
  const faces: Array<[RGB, RGB]> = [[[246, 244, 236], [30, 30, 34]], [[24, 26, 30], [236, 236, 240]], [[222, 186, 100], [60, 40, 20]], [[30, 60, 130], [236, 236, 240]]];
  A.dials.forEach((rect, i) => {
    const [bg, ink] = faces[i] as [RGB, RGB];
    const cx = rect.x + 16;
    const cy = rect.y + 16;
    g.fillStyle = css(bg);
    g.fillRect(rect.x, rect.y, rect.w, rect.h);
    g.fillStyle = css(ink);
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      const len = k % 3 ? 2 : 4;
      g.save();
      g.translate(cx, cy);
      g.rotate(a);
      g.fillRect(-0.6, -14, 1.2, len);
      g.restore();
    }
    g.strokeStyle = css(ink);
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + 6, cy - 5);
    g.moveTo(cx, cy);
    g.lineTo(cx - 2, cy - 11);
    g.stroke();
    g.fillStyle = 'rgb(250,250,250)';
    g.fillRect(cx + 7, cy - 1.5, 4, 3);
  });
  // Bottle labels: whisky (cream, a black band, a gold crest); sake (white, a red roundel, a wave).
  {
    const [w, s] = A.bottles as unknown as [LabelRect, LabelRect];
    g.fillStyle = 'rgb(236,222,186)';
    g.fillRect(w.x, w.y, w.w, w.h);
    g.fillStyle = 'rgb(30,26,22)';
    g.fillRect(w.x, w.y + 4, w.w, 6);
    disc(g, w.x + 32, w.y + 20, 6, 'rgb(190,150,70)');
    g.fillStyle = 'rgb(250,250,246)';
    g.fillRect(s.x, s.y, s.w, s.h);
    disc(g, s.x + 32, s.y + 14, 7, 'rgb(200,30,40)');
    g.strokeStyle = 'rgb(40,80,150)';
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= 16; i++) g.lineTo(s.x + i * 4, s.y + 26 + Math.sin(i) * 2);
    g.stroke();
  }
  // Price tags: a white card, a red edge, the ball count (digits only).
  const counts = ['500', '1200', '300', '2500'];
  A.tags.forEach((rect, i) => {
    g.fillStyle = 'rgb(250,248,240)';
    g.fillRect(rect.x, rect.y, rect.w, rect.h);
    g.fillStyle = 'rgb(200,30,36)';
    g.fillRect(rect.x, rect.y, rect.w, 6);
    g.fillStyle = 'rgb(200,30,36)';
    g.font = 'bold 13px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(counts[i] ?? '100', rect.x + 16, rect.y + 20, 30);
  });
}

/** Draws every slot. */
export function drawPrizeAtlas(g: CanvasRenderingContext2D): void {
  g.fillStyle = 'rgb(200,200,200)';
  g.fillRect(0, 0, PRIZE_W, PRIZE_H);
  PRIZE_DESIGNS.forEach((d, i) => drawBoxDesign(g, d, PRIZE_ATLAS.boxes[i] as BoxFaces));
  drawMisc(g);
}

/**
 * P7-289: a prize material's own albedo (map times vertex colour) added as emission times `k`: the display cases' LED
 * strips light the goods evenly, while the hall's lights still shade them (vertex face shade, the spot). Render only;
 * chains any earlier onBeforeCompile; idempotent per material.
 */
export function usePrizeSelfLit(mat: THREE.MeshStandardMaterial, k: number): void {
  if (mat.userData['prizeSelfLit']) return;
  const u = { prizeSelfLit: { value: k } };
  mat.userData['prizeSelfLit'] = u;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float prizeSelfLit;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * prizeSelfLit;');
  };
  mat.customProgramCacheKey = function () {
    return `${prevKey.call(this)}|prizeSelfLit`;
  };
  mat.needsUpdate = true;
}
