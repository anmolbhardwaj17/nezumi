import * as THREE from 'three';
import { paintWords } from '../../signage/draw';

/**
 * P7-235: the sento's drinks cooler, lit. One 256 x 512 canvas (no mips, 0.5 MB) on the cooler's lit material holds the
 * inside (a cool white back and sides, the lamp strip, the floor), the top sign (a milk bottle mark and 冷たい from the
 * signage word list) and six bottle wraps (milk, coffee milk, fruit milk, ramune, tea, yogurt drink: invented, no
 * letters). The bottles are lathes whose UVs run up a wrap column (v = height), the wrap shaded across u so the front
 * (u 0.75, facing -x) is lit and the sides fall off: they read round, not as flat cards. Rects are canvas pixels, top
 * left origin; in Node (vitest) a small DataTexture with the same layout stands in.
 */
export const COOLER_W = 256;
export const COOLER_H = 512;

export interface CoolerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const r = (x: number, y: number, w: number, h: number): CoolerRect => ({ x, y, w, h });

export const COOLER_ATLAS = {
  inside: r(0, 0, 128, 256),
  lamp: r(128, 0, 128, 32),
  floor: r(128, 32, 128, 64),
  sign: r(0, 256, 256, 48),
  wraps: Array.from({ length: 6 }, (_, i) => r(i * 32, 320, 32, 128)),
} as const;

export function coolerUV(rect: CoolerRect): [number, number, number, number] {
  const e = 0.5;
  return [(rect.x + e) / COOLER_W, 1 - (rect.y + rect.h - e) / COOLER_H, (rect.x + rect.w - e) / COOLER_W, 1 - (rect.y + e) / COOLER_H];
}

/** A bottle type: its lathe profile ([radius, y] bottom to top, meters) and its wrap column. */
export interface BottleType {
  name: string;
  profile: ReadonlyArray<readonly [number, number]>;
  wrap: number;
}
export const BOTTLES: readonly BottleType[] = [
  { name: 'milk', profile: [[0.001, 0], [0.025, 0.004], [0.026, 0.085], [0.017, 0.118], [0.017, 0.138], [0.001, 0.14]], wrap: 0 },
  { name: 'coffee milk', profile: [[0.001, 0], [0.025, 0.004], [0.026, 0.085], [0.017, 0.118], [0.017, 0.138], [0.001, 0.14]], wrap: 1 },
  { name: 'fruit milk', profile: [[0.001, 0], [0.025, 0.004], [0.026, 0.085], [0.017, 0.118], [0.017, 0.138], [0.001, 0.14]], wrap: 2 },
  { name: 'ramune', profile: [[0.001, 0], [0.028, 0.006], [0.029, 0.11], [0.014, 0.15], [0.013, 0.19], [0.001, 0.195]], wrap: 3 },
  { name: 'tea', profile: [[0.001, 0], [0.03, 0.006], [0.031, 0.15], [0.012, 0.19], [0.012, 0.205], [0.001, 0.207]], wrap: 4 },
  { name: 'yogurt drink', profile: [[0.001, 0], [0.021, 0.004], [0.022, 0.07], [0.014, 0.09], [0.014, 0.1], [0.001, 0.102]], wrap: 5 },
];

/** Segments round a bottle (7: the bottle budget is 24 x 70 triangles). */
export const BOTTLE_SEG = 7;

/** One bottle standing at `at` (its foot), UVs on its wrap column. */
export function bottleGeometry(t: BottleType, at: readonly [number, number, number], yaw = 0): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(t.profile.map(([rr, y]) => new THREE.Vector2(rr, y)), BOTTLE_SEG);
  const top = t.profile[t.profile.length - 1]?.[1] ?? 0.1;
  const [u0, v0, u1, v1] = coolerUV((COOLER_ATLAS.wraps[t.wrap] ?? COOLER_ATLAS.wraps[0]) as CoolerRect);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + (pos.getY(k) / top) * (v1 - v0));
  if (yaw) g.rotateY(yaw);
  g.translate(at[0], at[1], at[2]);
  return g;
}

/** A flat quad with UVs on `rect`: `w` by `h`, its normal along `facing`, centred at `at`. */
export function coolerQuad(rect: CoolerRect, w: number, h: number, at: readonly [number, number, number], facing: '-x' | '+z' | '-z' | '-y' | '+y'): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const [u0, v0, u1, v1] = coolerUV(rect);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
  if (facing === '-x') g.rotateY(-Math.PI / 2);
  else if (facing === '-z') g.rotateY(Math.PI);
  else if (facing === '-y') g.rotateX(Math.PI / 2);
  else if (facing === '+y') g.rotateX(-Math.PI / 2);
  g.translate(at[0], at[1], at[2]);
  return g;
}

/** Node fallback: the same layout at 1/8 size, rows bottom to top. */
export function coolerAtlasPixels(): { data: Uint8Array; w: number; h: number } {
  const k = 8;
  const w = COOLER_W / k;
  const h = COOLER_H / k;
  const out = new Uint8Array(w * h * 4);
  const fill = (rect: CoolerRect, c: readonly [number, number, number]): void => {
    for (let y = Math.floor(rect.y / k); y < Math.ceil((rect.y + rect.h) / k); y++) {
      for (let x = Math.floor(rect.x / k); x < Math.ceil((rect.x + rect.w) / k); x++) {
        const o = ((h - 1 - y) * w + x) * 4;
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = 255;
      }
    }
  };
  fill(COOLER_ATLAS.inside, [220, 232, 236]);
  fill(COOLER_ATLAS.lamp, [250, 252, 252]);
  fill(COOLER_ATLAS.floor, [150, 160, 166]);
  fill(COOLER_ATLAS.sign, [40, 90, 160]);
  WRAPS.forEach((wr, i) => fill((COOLER_ATLAS.wraps[i] ?? COOLER_ATLAS.wraps[0]) as CoolerRect, wr.body));
  return { data: out, w, h };
}

export function makeCoolerAtlas(): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = COOLER_W;
    canvas.height = COOLER_H;
    drawCoolerAtlas(g);
    tex = new THREE.CanvasTexture(canvas);
  } else {
    const px = coolerAtlasPixels();
    tex = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'cooler_atlas';
  return tex;
}

type RGB = readonly [number, number, number];
const css = (c: RGB, k = 1): string => `rgb(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))})`;

/**
 * Bottle wraps, top to bottom in canvas rows = the bottle's top to its foot. Each: the body (glass with the drink seen
 * through it), the cap, an optional label band (from, to as height fractions) and its mark colour.
 */
const WRAPS: ReadonlyArray<{ body: RGB; cap: RGB; label?: [number, number]; band: RGB; mark: RGB; clear?: boolean }> = [
  { body: [244, 242, 234], cap: [236, 230, 210], label: [0.3, 0.6], band: [60, 120, 200], mark: [250, 250, 250] },
  { body: [156, 104, 64], cap: [236, 220, 190], label: [0.32, 0.58], band: [236, 226, 206], mark: [120, 70, 40] },
  { body: [246, 206, 120], cap: [240, 236, 220], label: [0.3, 0.6], band: [226, 90, 60], mark: [250, 240, 200] },
  { body: [160, 214, 210], cap: [60, 120, 200], label: [0.22, 0.48], band: [70, 140, 210], mark: [250, 250, 250], clear: true },
  { body: [150, 110, 50], cap: [40, 110, 70], label: [0.25, 0.6], band: [60, 130, 70], mark: [236, 230, 200], clear: true },
  { body: [250, 246, 240], cap: [200, 40, 50], label: [0.15, 0.7], band: [230, 60, 70], mark: [250, 250, 250] },
];

function drawWrap(g: CanvasRenderingContext2D, rect: CoolerRect, i: number): void {
  const wr = WRAPS[i] ?? WRAPS[0]!;
  const { x, y, w, h } = rect;
  // Body, then the cap at the top 6%, the label band.
  g.fillStyle = css(wr.body);
  g.fillRect(x, y, w, h);
  if (wr.clear) {
    // Clear glass or PET: the drink fills to 85%, an air gap shows above it.
    g.fillStyle = css(wr.body, 1.18);
    g.fillRect(x, y + h * 0.06, w, h * 0.12);
  }
  g.fillStyle = css(wr.cap);
  g.fillRect(x, y, w, h * 0.06);
  if (wr.label) {
    const [a, b] = wr.label;
    const y0 = y + h * (1 - b);
    const y1 = y + h * (1 - a);
    g.fillStyle = css(wr.band);
    g.fillRect(x, y0, w, y1 - y0);
    // The mark repeats round the label (a disc and a bar), so any side shows some of it.
    g.fillStyle = css(wr.mark);
    for (const cx of [x + w * 0.25, x + w * 0.75]) {
      g.beginPath();
      g.arc(cx, (y0 + y1) / 2, Math.min(w * 0.16, (y1 - y0) * 0.3), 0, Math.PI * 2);
      g.fill();
    }
    g.fillRect(x, y0 + (y1 - y0) * 0.82, w, Math.max(1, (y1 - y0) * 0.06));
  }
  // Round shading across u: the front (u 0.75) lit with a glint, the back (u 0.25) in shade, the seam soft.
  const gr = g.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.3)');
  gr.addColorStop(0.25, 'rgba(0,0,0,0.5)');
  gr.addColorStop(0.5, 'rgba(0,0,0,0.25)');
  gr.addColorStop(0.68, 'rgba(255,255,255,0.12)');
  gr.addColorStop(0.72, 'rgba(255,255,255,0.45)');
  gr.addColorStop(0.76, 'rgba(255,255,255,0.05)');
  gr.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
}

export function drawCoolerAtlas(g: CanvasRenderingContext2D): void {
  const A = COOLER_ATLAS;
  g.fillStyle = '#101214';
  g.fillRect(0, 0, COOLER_W, COOLER_H);
  // Inside: cool white, brightest at the top under the lamp, a faint shadow line under each shelf position.
  const ins = g.createLinearGradient(0, A.inside.y, 0, A.inside.y + A.inside.h);
  ins.addColorStop(0, '#f4f8fa');
  ins.addColorStop(0.5, '#dce6ea');
  ins.addColorStop(1, '#b8c6cc');
  g.fillStyle = ins;
  g.fillRect(A.inside.x, A.inside.y, A.inside.w, A.inside.h);
  for (let i = 0; i < 18; i++) {
    g.fillStyle = 'rgba(120,140,150,0.18)';
    g.fillRect(A.inside.x, A.inside.y + 6 + i * 14, A.inside.w, 1);
  }
  g.fillStyle = '#fbfdfd';
  g.fillRect(A.lamp.x, A.lamp.y, A.lamp.w, A.lamp.h);
  const fl = g.createLinearGradient(0, A.floor.y, 0, A.floor.y + A.floor.h);
  fl.addColorStop(0, '#9aa8ae');
  fl.addColorStop(1, '#6a767c');
  g.fillStyle = fl;
  g.fillRect(A.floor.x, A.floor.y, A.floor.w, A.floor.h);
  // The sign: a deep blue panel, a milk bottle mark on the left, 冷たい on the right (dimmer than the inside).
  const S = A.sign;
  const sg = g.createLinearGradient(0, S.y, 0, S.y + S.h);
  sg.addColorStop(0, '#1c3a70');
  sg.addColorStop(0.5, '#2a5296');
  sg.addColorStop(1, '#16305c');
  g.fillStyle = sg;
  g.fillRect(S.x, S.y, S.w, S.h);
  g.fillStyle = '#e8ecee';
  g.beginPath();
  g.moveTo(S.x + 18, S.y + S.h - 8);
  g.lineTo(S.x + 18, S.y + 22);
  g.lineTo(S.x + 23, S.y + 14);
  g.lineTo(S.x + 23, S.y + 8);
  g.lineTo(S.x + 33, S.y + 8);
  g.lineTo(S.x + 33, S.y + 14);
  g.lineTo(S.x + 38, S.y + 22);
  g.lineTo(S.x + 38, S.y + S.h - 8);
  g.closePath();
  g.fill();
  g.fillStyle = '#2a62c8';
  g.fillRect(S.x + 18, S.y + 26, 20, 7);
  g.fillStyle = '#d8382c';
  g.beginPath();
  g.arc(S.x + 62, S.y + S.h / 2, 9, 0, Math.PI * 2);
  g.fill();
  paintWords(g, ['冷たい'], S.x + 90, S.y + 6, S.w - 104, S.h - 12, { fill: '#eef2f4' }, 0.86);
  A.wraps.forEach((rect, i) => drawWrap(g, rect, i));
}
