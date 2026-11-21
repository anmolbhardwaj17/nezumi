import * as THREE from 'three';
import { createRng, type Rng } from '../../../core/rng';
import { texAnisotropy } from '../../../render/textureQuality';

/**
 * P7-236: the pachinko machines' shared atlas. One 1024 x 512 canvas (with mips, about 2.8 MB) holds four playfield boards
 * (dragon, koi, tiger, lucky cat: painted colour shapes, brass pins and rails, tulip pockets, the start pocket, a dark
 * window for the screen; no letters), the data lamps' 3 digit counts, the card units' faces, the lower panel badges and a
 * horizontally tiling screen reel the screens scroll along. The playfields, the data lamps, the card faces and the badges
 * are one material; the screens are a second material on a clone of the same texture (one upload) with its own offset.
 * In Node (vitest) there is no canvas: `machineAtlasPixels` lays the same slots out at 1/8 size, with the same UVs.
 *
 * When Anmol's `decal_pachinko_playfield` arrives it fills board slot `PLAYFIELD_ART_SLOT` (pass the image to
 * `drawMachineAtlas`): the window shape (0.36 x 0.45 m) is the slot's shape, the screen sits at `BOARD_SCREEN`.
 *
 * Rects are canvas pixels, top left origin. `atlasUV` turns one into texture UVs (v up).
 */
export const PK_ATLAS_W = 1024;
export const PK_ATLAS_H = 512;

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const r = (x: number, y: number, w: number, h: number): AtlasRect => ({ x, y, w, h });

export const MACHINE_ATLAS = {
  /** Four playfield boards, 256 x 320 (the window's 0.36 x 0.45 m). */
  boards: [r(0, 0, 256, 320), r(256, 0, 256, 320), r(512, 0, 256, 320), r(768, 0, 256, 320)],
  /** Eight red 3 digit counts for the data lamps (two rows of four). */
  digits: Array.from({ length: 8 }, (_, i) => r((i % 4) * 128, 320 + Math.floor(i / 4) * 32, 128, 32)),
  /** Two card unit faces (the lit card slot, the bill slot, a 3 digit balance), 32 x 64. */
  cards: [r(512, 320, 32, 64), r(544, 320, 32, 64)],
  /** Four lower panel badges (each board's emblem on a lacquer plate), 112 x 64 (the badge's 0.105 x 0.06 m). */
  badges: Array.from({ length: 4 }, (_, i) => r(576 + i * 112, 320, 112, 64)),
  /** The screen reel: eight 128 px scenes across the full width, tiling at its ends (the screens scroll it). */
  reel: r(0, 384, 1024, 128),
} as const;

/** P7-256: the machines' frame colours (the hall's rows; the arcade's display windows paint the same). */
export const MACHINE_FRAMES = [0xc9a24a, 0xb0283a, 0xe6e2da, 0x1c1a22, 0x2a58b8, 0xc9a24a, 0x7a2a8a] as const;

/** The board the delivered `decal_pachinko_playfield` art replaces. */
export const PLAYFIELD_ART_SLOT = 0;
/** P7-192: the share of the art's height cut off its top and its bottom to fit the slot. */
export const PLAYFIELD_ART_CROP = 0.0625;

/** A drawable's pixel size (an image's natural size, else its width and height). */
function artSize(art: CanvasImageSource): { w: number; h: number } {
  const a = art as { naturalWidth?: number; naturalHeight?: number; width?: number | SVGAnimatedLength; height?: number | SVGAnimatedLength };
  const n = (v: number | SVGAnimatedLength | undefined): number => (typeof v === 'number' ? v : (v?.baseVal.value ?? 0));
  return { w: a.naturalWidth || n(a.width), h: a.naturalHeight || n(a.height) };
}

/** Where the screen's window sits on a board, as board fractions (u from the left, v from the bottom). */
export const BOARD_SCREEN = { cu: 0.5, cv: 0.54, w: 0.44, h: 0.26 } as const;

/** UVs of a rect: [u0, v0, u1, v1] with v0 the rect's bottom. A pixel's half is trimmed so neighbours never bleed in. */
export function atlasUV(rect: AtlasRect): [number, number, number, number] {
  const e = 0.5;
  return [(rect.x + e) / PK_ATLAS_W, 1 - (rect.y + rect.h - e) / PK_ATLAS_H, (rect.x + rect.w - e) / PK_ATLAS_W, 1 - (rect.y + e) / PK_ATLAS_H];
}

/** The reel window a screen of `aspect` (w / h) shows at the reel's start for machine `n` (u0, v0, u1, v1, no trim in u). */
export function reelUV(n: number, aspect: number): [number, number, number, number] {
  const R = MACHINE_ATLAS.reel;
  const w = (R.h * aspect) / PK_ATLAS_W;
  const u0 = ((n * 0.37) % 1 + 1) % 1;
  return [u0, 1 - (R.y + R.h - 1) / PK_ATLAS_H, u0 + w, 1 - (R.y + 1) / PK_ATLAS_H];
}

/** Which board and which tint a machine shows: neighbours in a row never share a board. */
export function boardOf(row: number, i: number): number {
  return (i + row * 3) % MACHINE_ATLAS.boards.length;
}

// ---- Texture -----------------------------------------------------------------------------------------------------

type RGB = readonly [number, number, number];

interface Board {
  /** Background gradient (top, bottom). */
  sky: readonly [RGB, RGB];
  /** The motif's main colour and its second colour. */
  main: RGB;
  second: RGB;
  motif: 'dragon' | 'koi' | 'tiger' | 'cat';
}

const BOARDS: readonly Board[] = [
  { sky: [[250, 214, 120], [200, 40, 40]], main: [250, 196, 60], second: [40, 150, 90], motif: 'dragon' },
  { sky: [[150, 220, 250], [30, 70, 170]], main: [250, 120, 40], second: [250, 248, 240], motif: 'koi' },
  { sky: [[250, 240, 170], [240, 120, 30]], main: [250, 140, 30], second: [30, 24, 20], motif: 'tiger' },
  { sky: [[255, 210, 230], [190, 90, 200]], main: [252, 250, 245], second: [220, 40, 50], motif: 'cat' },
];

/** Node fallback: every slot as a flat colour at 1/8 size, RGBA rows bottom to top like a DataTexture. */
export function machineAtlasPixels(): { data: Uint8Array; w: number; h: number } {
  const k = 8;
  const w = PK_ATLAS_W / k;
  const h = PK_ATLAS_H / k;
  const out = new Uint8Array(w * h * 4);
  const fill = (rect: AtlasRect, c: RGB): void => {
    for (let y = Math.floor(rect.y / k); y < Math.ceil((rect.y + rect.h) / k); y++)
      for (let x = Math.floor(rect.x / k); x < Math.ceil((rect.x + rect.w) / k); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const o = ((h - 1 - y) * w + x) * 4;
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = 255;
      }
  };
  MACHINE_ATLAS.boards.forEach((b, i) => fill(b, (BOARDS[i] as Board).sky[1]));
  for (const d of MACHINE_ATLAS.digits) fill(d, [40, 6, 6]);
  for (const c of MACHINE_ATLAS.cards) fill(c, [30, 34, 44]);
  MACHINE_ATLAS.badges.forEach((b, i) => fill(b, (BOARDS[i] as Board).main));
  fill(MACHINE_ATLAS.reel, [60, 120, 220]);
  return { data: out, w, h };
}

/** The atlas as a texture: a canvas in the browser (with mips), the Node fallback without a DOM. */
export function makeMachineAtlas(art?: CanvasImageSource): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = PK_ATLAS_W;
    canvas.height = PK_ATLAS_H;
    drawMachineAtlas(g, art);
    tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = texAnisotropy();
  } else {
    const px = machineAtlasPixels();
    tex = new THREE.DataTexture(px.data, px.w, px.h, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  // The screens scroll along the reel band, which tiles across the full width.
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  tex.name = 'pachinko_atlas';
  return tex;
}

// ---- Drawing -------------------------------------------------------------------------------------------------------

const css = (c: RGB, k = 1, a = 1): string => `rgba(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))},${a})`;
const BRASS: RGB = [236, 196, 96];

/** Draws every slot. `art` (the delivered playfield) replaces board `PLAYFIELD_ART_SLOT` when given. */
export function drawMachineAtlas(g: CanvasRenderingContext2D, art?: CanvasImageSource): void {
  g.fillStyle = '#101014';
  g.fillRect(0, 0, PK_ATLAS_W, PK_ATLAS_H);
  MACHINE_ATLAS.boards.forEach((rect, i) => {
    if (art && i === PLAYFIELD_ART_SLOT) {
      // P7-192: the art is 2:3, the slot 4:5: a strip off its top and bottom (the frame's ends) keeps its dark screen hole
      // (rows 0.36 to 0.59 of the art) under the screen quad at `BOARD_SCREEN` with about 5% stretch across.
      const { w: iw, h: ih } = artSize(art);
      const cy = ih * PLAYFIELD_ART_CROP;
      g.drawImage(art, 0, cy, iw, ih - 2 * cy, rect.x, rect.y, rect.w, rect.h);
      return;
    }
    drawBoard(g, rect, BOARDS[i] as Board, createRng(4101 + i * 37));
  });
  MACHINE_ATLAS.digits.forEach((rect, i) => drawDigits(g, rect, [(i * 7 + 3) % 10, (i * 3 + 1) % 10, (i * 5 + 8) % 10], i % 2 === 0 ? [255, 60, 30] : [255, 150, 30]));
  MACHINE_ATLAS.cards.forEach((rect, i) => drawCard(g, rect, i));
  MACHINE_ATLAS.badges.forEach((rect, i) => drawBadge(g, rect, BOARDS[i] as Board));
  drawReel(g, MACHINE_ATLAS.reel);
}

/**
 * P7-256: board `i` alone into `rect` of any canvas (the same picture as its atlas slot: same seed). The arcade's display
 * windows paint the hall from these.
 */
export function drawMachineBoard(g: CanvasRenderingContext2D, i: number, rect: AtlasRect): void {
  const n = MACHINE_ATLAS.boards.length;
  const k = ((i % n) + n) % n;
  drawBoard(g, rect, BOARDS[k] as Board, createRng(4101 + k * 37));
}

function clipRect(g: CanvasRenderingContext2D, rect: AtlasRect): void {
  g.beginPath();
  g.rect(rect.x, rect.y, rect.w, rect.h);
  g.clip();
}

function drawBoard(g: CanvasRenderingContext2D, rect: AtlasRect, b: Board, rng: Rng): void {
  const { x, y, w, h } = rect;
  g.save();
  clipRect(g, rect);
  // The painted ground: the board's gradient and a soft glow behind the screen.
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, css(b.sky[0]));
  grad.addColorStop(1, css(b.sky[1]));
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  const sx = x + w * BOARD_SCREEN.cu;
  const sy = y + h * (1 - BOARD_SCREEN.cv);
  const glow = g.createRadialGradient(sx, sy, 10, sx, sy, w * 0.7);
  glow.addColorStop(0, 'rgba(255,255,240,0.55)');
  glow.addColorStop(1, 'rgba(255,255,240,0)');
  g.fillStyle = glow;
  g.fillRect(x, y, w, h);
  // Sun rays from behind the screen.
  g.fillStyle = 'rgba(255,255,255,0.12)';
  for (let k = 0; k < 12; k++) {
    const a0 = (k / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(sx, sy);
    g.arc(sx, sy, w, a0, a0 + 0.12);
    g.fill();
  }
  drawMotif(g, rect, b, rng);
  // The brass rail: a big ring round the field, open at the bottom (the out hole), with a highlight.
  const cx = x + w / 2;
  const cy = y + h * 0.5;
  const rx = w * 0.46;
  const ry = h * 0.46;
  g.lineWidth = 7;
  g.strokeStyle = css(BRASS, 0.75);
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, Math.PI * 0.62, Math.PI * 2.38);
  g.stroke();
  g.lineWidth = 2.5;
  g.strokeStyle = css(BRASS, 1.1);
  g.beginPath();
  g.ellipse(cx, cy, rx - 1.5, ry - 1.5, 0, Math.PI * 0.62, Math.PI * 2.38);
  g.stroke();
  // The inner guide rail on the left (the balls' launch lane).
  g.lineWidth = 3;
  g.strokeStyle = css(BRASS, 0.9);
  g.beginPath();
  g.ellipse(cx, cy, rx - 12, ry - 12, 0, Math.PI * 0.85, Math.PI * 1.45);
  g.stroke();
  // The screen's dark window with a gold bezel and a decorative crest over it.
  const sw = w * BOARD_SCREEN.w;
  const sh = h * BOARD_SCREEN.h;
  g.fillStyle = css(b.second, 0.9);
  roundRect(g, sx - sw / 2 - 9, sy - sh / 2 - 9, sw + 18, sh + 18, 10);
  g.fill();
  g.fillStyle = css(BRASS);
  roundRect(g, sx - sw / 2 - 5, sy - sh / 2 - 5, sw + 10, sh + 10, 7);
  g.fill();
  g.fillStyle = '#0c0c12';
  roundRect(g, sx - sw / 2, sy - sh / 2, sw, sh, 4);
  g.fill();
  g.fillStyle = css(b.main);
  g.beginPath();
  g.moveTo(sx - 26, sy - sh / 2 - 8);
  g.quadraticCurveTo(sx, sy - sh / 2 - 38, sx + 26, sy - sh / 2 - 8);
  g.closePath();
  g.fill();
  g.fillStyle = css(b.second);
  g.beginPath();
  g.arc(sx, sy - sh / 2 - 18, 6, 0, Math.PI * 2);
  g.fill();
  // The start pocket under the screen, the two tulips, two windmills, the out hole.
  const pocketY = sy + sh / 2 + 34;
  pocket(g, sx, pocketY, [250, 220, 60]);
  tulip(g, x + w * 0.24, y + h * 0.8, [240, 50, 60]);
  tulip(g, x + w * 0.76, y + h * 0.8, [240, 50, 60]);
  windmill(g, x + w * 0.18, y + h * 0.52, b.main);
  windmill(g, x + w * 0.82, y + h * 0.52, b.main);
  g.fillStyle = '#16121a';
  roundRect(g, cx - 16, y + h * 0.935, 32, 12, 5);
  g.fill();
  // Brass nail pins: arcs over the screen, fans down the sides, guides round the pockets. Each pin a bright head and a
  // dark shadow under it, kept off the screen window, the pockets and the rail.
  const pins: Array<[number, number]> = [];
  for (let row = 0; row < 3; row++) {
    const rr = sh / 2 + 22 + row * 9;
    for (let a = -2.75; a <= -0.39; a += 0.15 + row * 0.01) pins.push([sx + Math.cos(a) * (sw / 2 + 20 + row * 9), sy - sh / 2 + 6 + Math.sin(a) * rr * 0.62]);
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 9; k++) {
      for (let j = 0; j < 2; j++) pins.push([sx + side * (sw / 2 + 16 + j * 10 + k * 1.2), sy - sh / 2 + 8 + k * 11 + j * 5]);
    }
    for (let k = 0; k < 7; k++) pins.push([sx + side * (18 + k * 9), pocketY + 18 + k * 4.5]);
    for (let k = 0; k < 6; k++) pins.push([x + w * (0.5 + side * 0.26) + side * Math.cos(k) * 14, y + h * 0.8 - 18 + Math.sin(k * 1.3) * 4]);
  }
  for (let k = -3; k <= 3; k++) if (k !== 0) pins.push([sx + k * 7, pocketY - 12]);
  for (let k = 0; k < 40; k++) {
    const px = x + w * (0.12 + rng() * 0.76);
    const py = y + h * (0.68 + rng() * 0.22);
    if (Math.abs(px - sx) < 18 && Math.abs(py - pocketY) < 14) continue;
    pins.push([px, py]);
  }
  for (const [px, py] of pins) {
    const dx = (px - cx) / (rx - 8);
    const dy = (py - cy) / (ry - 8);
    if (dx * dx + dy * dy > 1) continue;
    g.fillStyle = 'rgba(30,20,30,0.55)';
    g.fillRect(px - 1, py + 1, 3, 2);
    g.fillStyle = css(BRASS, 1.05);
    g.beginPath();
    g.arc(px, py, 1.7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,240,0.9)';
    g.fillRect(px - 0.6, py - 0.9, 1, 1);
  }
  // Painted lamp dots round the rail (the decal's bulbs).
  for (let k = 0; k < 22; k++) {
    const a = Math.PI * 0.7 + (k / 21) * Math.PI * 1.6;
    g.fillStyle = k % 2 ? 'rgba(255,255,255,0.85)' : css(b.main, 1.1);
    g.beginPath();
    g.arc(cx + Math.cos(a) * (rx + 6), cy + Math.sin(a) * (ry + 6), 2.4, 0, Math.PI * 2);
    g.fill();
  }
  // A soft dark rim (the frame's shadow on the board).
  const rim = g.createRadialGradient(cx, cy, w * 0.35, cx, cy, w * 0.75);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(10,0,20,0.45)');
  g.fillStyle = rim;
  g.fillRect(x, y, w, h);
  g.restore();
}

function drawMotif(g: CanvasRenderingContext2D, rect: AtlasRect, b: Board, rng: Rng): void {
  const { x, y, w, h } = rect;
  switch (b.motif) {
    case 'dragon': {
      // A golden dragon coiling round the screen: a thick body stroke with a darker belly line, scales, a head and whiskers.
      g.lineCap = 'round';
      const path = (): void => {
        g.beginPath();
        g.moveTo(x + w * 0.12, y + h * 0.9);
        g.bezierCurveTo(x + w * 0.0, y + h * 0.55, x + w * 0.25, y + h * 0.22, x + w * 0.55, y + h * 0.16);
        g.bezierCurveTo(x + w * 0.9, y + h * 0.1, x + w * 1.0, y + h * 0.45, x + w * 0.82, y + h * 0.66);
      };
      g.lineWidth = 30;
      g.strokeStyle = css(b.second, 0.8);
      path();
      g.stroke();
      g.lineWidth = 22;
      g.strokeStyle = css(b.main);
      path();
      g.stroke();
      g.lineWidth = 6;
      g.strokeStyle = css([255, 240, 190]);
      path();
      g.stroke();
      g.fillStyle = css(b.main, 0.7);
      for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const px = x + w * (0.12 + 0.75 * t + 0.08 * Math.sin(t * 9));
        const py = y + h * (0.9 - 0.8 * Math.sin(t * Math.PI * 0.9));
        if (rng() < 0.6) {
          g.beginPath();
          g.arc(px, py, 3, 0, Math.PI);
          g.fill();
        }
      }
      // The head (top right), an eye, horns, whiskers, a red pearl.
      const hx = x + w * 0.82;
      const hy = y + h * 0.66;
      g.fillStyle = css(b.main);
      g.beginPath();
      g.ellipse(hx, hy, 24, 17, -0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = css(b.second, 0.7);
      g.beginPath();
      g.moveTo(hx - 6, hy - 14);
      g.lineTo(hx - 18, hy - 36);
      g.lineTo(hx + 2, hy - 16);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(hx - 6, hy - 3, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#c01818';
      g.beginPath();
      g.arc(hx - 5, hy - 3, 2.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css([255, 240, 190]);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(hx - 20, hy + 6);
      g.quadraticCurveTo(hx - 40, hy + 20, hx - 30, hy + 36);
      g.stroke();
      const pearl = g.createRadialGradient(x + w * 0.64, y + h * 0.8, 2, x + w * 0.64, y + h * 0.8, 12);
      pearl.addColorStop(0, '#fff0e0');
      pearl.addColorStop(1, '#d02020');
      g.fillStyle = pearl;
      g.beginPath();
      g.arc(x + w * 0.64, y + h * 0.8, 11, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'koi': {
      // Ripples on blue water, two koi circling the screen, lily pads.
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        g.beginPath();
        g.ellipse(x + w * rng(), y + h * rng(), 10 + rng() * 22, 4 + rng() * 6, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = 'rgba(60,170,90,0.9)';
      for (const [u, v] of [[0.16, 0.18], [0.86, 0.3], [0.2, 0.68]] as const) {
        g.beginPath();
        g.arc(x + w * u, y + h * v, 15, 0.4, Math.PI * 2);
        g.lineTo(x + w * u, y + h * v);
        g.fill();
      }
      const koi = (cx: number, cy: number, ang: number, spots: RGB): void => {
        g.save();
        g.translate(cx, cy);
        g.rotate(ang);
        g.fillStyle = css(b.second);
        g.beginPath();
        g.ellipse(0, 0, 34, 13, 0, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.moveTo(-28, 0);
        g.lineTo(-52, -16);
        g.quadraticCurveTo(-44, 0, -52, 16);
        g.closePath();
        g.fill();
        g.fillStyle = css(spots);
        g.beginPath();
        g.ellipse(8, -3, 12, 7, 0.3, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(-12, 4, 9, 5, -0.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#101010';
        g.beginPath();
        g.arc(26, -4, 2.2, 0, Math.PI * 2);
        g.fill();
        g.restore();
      };
      koi(x + w * 0.3, y + h * 0.14, 0.3, b.main);
      koi(x + w * 0.7, y + h * 0.86, Math.PI + 0.3, [220, 40, 40]);
      break;
    }
    case 'tiger': {
      // A tiger's face over the screen and stripes sweeping down the board, bamboo leaves at the sides.
      g.strokeStyle = css(b.second, 0.85);
      g.lineCap = 'round';
      for (let k = 0; k < 9; k++) {
        g.lineWidth = 6 + (k % 3) * 2;
        const u = 0.08 + k * 0.105;
        g.beginPath();
        g.moveTo(x + w * u, y + h * 0.62);
        g.quadraticCurveTo(x + w * (u + 0.06), y + h * 0.78, x + w * (u - 0.02), y + h * 0.98);
        g.stroke();
      }
      g.fillStyle = 'rgba(60,140,60,0.85)';
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          g.save();
          g.translate(x + w * (0.5 + side * 0.42), y + h * (0.3 + k * 0.1));
          g.rotate(side * (0.6 + k * 0.2));
          g.beginPath();
          g.ellipse(0, 0, 18, 5, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
      const fx = x + w * 0.5;
      const fy = y + h * 0.13;
      g.fillStyle = css(b.main);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.arc(fx + side * 24, fy - 16, 10, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.ellipse(fx, fy, 34, 26, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = css([255, 250, 235]);
      g.beginPath();
      g.ellipse(fx, fy + 10, 18, 12, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css(b.second);
      g.lineWidth = 3;
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(fx + side * 30, fy - 6);
        g.lineTo(fx + side * 16, fy - 2);
        g.stroke();
        g.fillStyle = css([90, 200, 90]);
        g.beginPath();
        g.ellipse(fx + side * 12, fy - 6, 5, 3.5, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = css([200, 60, 80]);
      g.beginPath();
      g.arc(fx, fy + 5, 3.5, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'cat': {
      // A lucky cat waving at the top, gold coins and cherry blossoms scattered round the board.
      for (let k = 0; k < 14; k++) {
        const px = x + w * (0.08 + rng() * 0.84);
        const py = y + h * (0.3 + rng() * 0.62);
        g.fillStyle = 'rgba(255,240,245,0.85)';
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          g.beginPath();
          g.arc(px + Math.cos(a) * 4, py + Math.sin(a) * 4, 3.2, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = 'rgba(240,120,160,0.9)';
        g.beginPath();
        g.arc(px, py, 2, 0, Math.PI * 2);
        g.fill();
      }
      for (let k = 0; k < 6; k++) {
        g.fillStyle = css(BRASS, 1.05);
        g.beginPath();
        g.ellipse(x + w * (0.15 + k * 0.14), y + h * (0.92 - (k % 2) * 0.05), 9, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = css(BRASS, 0.7);
        g.fillRect(x + w * (0.15 + k * 0.14) - 2, y + h * (0.92 - (k % 2) * 0.05) - 2, 4, 4);
      }
      const cx = x + w * 0.5;
      const cy = y + h * 0.12;
      g.fillStyle = css(b.main);
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + side * 30, cy - 10);
        g.lineTo(cx + side * 26, cy - 34);
        g.lineTo(cx + side * 10, cy - 20);
        g.fill();
      }
      g.beginPath();
      g.ellipse(cx, cy, 34, 26, 0, 0, Math.PI * 2);
      g.fill();
      // The raised paw.
      g.beginPath();
      g.ellipse(cx + 44, cy - 14, 9, 13, 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(240,140,170,0.9)';
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + side * 27, cy - 12);
        g.lineTo(cx + side * 25, cy - 27);
        g.lineTo(cx + side * 15, cy - 18);
        g.fill();
      }
      g.fillStyle = '#201818';
      for (const side of [-1, 1]) {
        g.beginPath();
        g.arc(cx + side * 12, cy - 2, 3.5, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = '#201818';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(cx - 4, cy + 7, 4, 0.2, Math.PI - 0.2);
      g.arc(cx + 4, cy + 7, 4, 0.2, Math.PI - 0.2);
      g.stroke();
      g.fillStyle = css(b.second);
      g.fillRect(cx - 26, cy + 18, 52, 6);
      g.fillStyle = css(BRASS, 1.1);
      g.beginPath();
      g.arc(cx, cy + 27, 6, 0, Math.PI * 2);
      g.fill();
      break;
    }
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number): void {
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

function pocket(g: CanvasRenderingContext2D, cx: number, cy: number, c: RGB): void {
  g.fillStyle = css(BRASS, 0.8);
  roundRect(g, cx - 13, cy - 8, 26, 16, 4);
  g.fill();
  g.fillStyle = css(c);
  roundRect(g, cx - 10, cy - 6, 20, 12, 3);
  g.fill();
  g.fillStyle = '#1a1018';
  g.beginPath();
  g.ellipse(cx, cy - 4, 6, 2.5, 0, 0, Math.PI * 2);
  g.fill();
}

function tulip(g: CanvasRenderingContext2D, cx: number, cy: number, c: RGB): void {
  g.fillStyle = css(c);
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(cx, cy + 8);
    g.quadraticCurveTo(cx + side * 16, cy, cx + side * 12, cy - 12);
    g.quadraticCurveTo(cx + side * 4, cy - 4, cx, cy - 2);
    g.closePath();
    g.fill();
  }
  g.fillStyle = css(c, 0.7);
  g.beginPath();
  g.ellipse(cx, cy + 2, 6, 7, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(BRASS);
  g.fillRect(cx - 6, cy + 8, 12, 3);
}

function windmill(g: CanvasRenderingContext2D, cx: number, cy: number, c: RGB): void {
  g.fillStyle = css(c);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + 0.3;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11);
    g.lineTo(cx + Math.cos(a + 0.6) * 9, cy + Math.sin(a + 0.6) * 9);
    g.closePath();
    g.fill();
  }
  g.fillStyle = css(BRASS);
  g.beginPath();
  g.arc(cx, cy, 2.5, 0, Math.PI * 2);
  g.fill();
}

/** Seven segment digits (a b c d e f g) lit for 0 to 9. */
const SEGS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'] as const;

function sevenSeg(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, d: number, on: RGB): void {
  const t = Math.max(2, w * 0.18);
  const seg: Record<string, [number, number, number, number]> = {
    a: [x + t, y, w - 2 * t, t],
    b: [x + w - t, y + t, t, h / 2 - t * 1.5],
    c: [x + w - t, y + h / 2 + t / 2, t, h / 2 - t * 1.5],
    d: [x + t, y + h - t, w - 2 * t, t],
    e: [x, y + h / 2 + t / 2, t, h / 2 - t * 1.5],
    f: [x, y + t, t, h / 2 - t * 1.5],
    g: [x + t, y + h / 2 - t / 2, w - 2 * t, t],
  };
  const lit = SEGS[d % 10] as string;
  for (const [k, s] of Object.entries(seg)) {
    g.fillStyle = lit.includes(k) ? css(on) : css(on, 0.18);
    g.fillRect(s[0], s[1], s[2], s[3]);
  }
}

function drawDigits(g: CanvasRenderingContext2D, rect: AtlasRect, digits: readonly number[], on: RGB): void {
  const { x, y, w, h } = rect;
  g.fillStyle = '#1c0606';
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,80,40,0.08)';
  g.fillRect(x + 2, y + 2, w - 4, h - 4);
  const dw = (w - 24) / digits.length;
  digits.forEach((d, i) => sevenSeg(g, x + 10 + i * dw + dw * 0.12, y + 5, dw * 0.72, h - 10, d, on));
}

function drawCard(g: CanvasRenderingContext2D, rect: AtlasRect, i: number): void {
  const { x, y, w, h } = rect;
  g.fillStyle = '#22252e';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#3a3e4a';
  g.fillRect(x + 1, y + 1, w - 2, 2);
  // The balance display (3 small green digits).
  g.fillStyle = '#081208';
  g.fillRect(x + 3, y + 6, w - 6, 10);
  for (let k = 0; k < 3; k++) sevenSeg(g, x + 5 + k * 8, y + 7.5, 6, 7, (i * 4 + k * 3 + 5) % 10, [90, 255, 120]);
  // The lit card slot.
  g.fillStyle = i === 0 ? '#5ab4ff' : '#ffb04a';
  g.fillRect(x + 4, y + 22, w - 8, 4);
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.fillRect(x + 6, y + 23, w - 12, 1.5);
  // Two buttons and the bill slot with its green guide light.
  g.fillStyle = '#d83a3a';
  g.beginPath();
  g.arc(x + 10, y + 34, 3.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8e4d8';
  g.beginPath();
  g.arc(x + 22, y + 34, 3.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0a0a0e';
  g.fillRect(x + 4, y + 46, w - 8, 5);
  g.fillStyle = '#50ff80';
  g.fillRect(x + 4, y + 53, w - 8, 2);
}

function drawBadge(g: CanvasRenderingContext2D, rect: AtlasRect, b: Board): void {
  const { x, y, w, h } = rect;
  const grad = g.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, css(b.sky[1], 0.55));
  grad.addColorStop(1, css(b.sky[1], 0.3));
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.strokeStyle = css(BRASS);
  g.lineWidth = 3;
  roundRect(g, x + 4, y + 4, w - 8, h - 8, 8);
  g.stroke();
  // The board's emblem: a gold disc with its motif colour and stripes like a crest.
  const cx = x + w / 2;
  const cy = y + h / 2;
  g.fillStyle = css(b.main);
  g.beginPath();
  g.ellipse(cx, cy, 30, 20, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(b.second);
  g.beginPath();
  g.ellipse(cx, cy, 18, 11, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = css(BRASS, 1.1);
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(cx + side * 34, cy);
    g.lineTo(cx + side * 48, cy - 8);
    g.lineTo(cx + side * 48, cy + 8);
    g.closePath();
    g.fill();
  }
}

/** The screen reel: eight scenes (a sky, a big symbol, sparkles), tiling at the reel's ends. */
function drawReel(g: CanvasRenderingContext2D, rect: AtlasRect): void {
  const n = 8;
  const sw = rect.w / n;
  const skies: ReadonlyArray<readonly [RGB, RGB]> = [
    [[40, 60, 200], [120, 220, 255]],
    [[200, 30, 120], [255, 170, 80]],
    [[20, 120, 70], [180, 255, 160]],
    [[100, 30, 180], [255, 140, 220]],
    [[200, 120, 10], [255, 240, 140]],
    [[10, 140, 170], [200, 255, 250]],
    [[160, 20, 30], [255, 200, 120]],
    [[30, 40, 120], [170, 150, 255]],
  ];
  const rng = createRng(733);
  for (let k = 0; k < n; k++) {
    const x = rect.x + k * sw;
    const [top, bot] = skies[k] as readonly [RGB, RGB];
    const grad = g.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
    grad.addColorStop(0, css(top));
    grad.addColorStop(1, css(bot));
    g.fillStyle = grad;
    g.fillRect(x, rect.y, sw, rect.h);
    const cx = x + sw / 2;
    const cy = rect.y + rect.h * 0.52;
    // A burst behind the symbol.
    g.fillStyle = 'rgba(255,255,255,0.22)';
    for (let a = 0; a < 10; a++) {
      const t = (a / 10) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, 70, t, t + 0.2);
      g.fill();
    }
    const c = BOARDS[k % BOARDS.length] as Board;
    g.fillStyle = css(c.main);
    switch (k % 4) {
      case 0: {
        // Three reel balls in a row.
        for (let j = -1; j <= 1; j++) {
          const bx = cx + j * 34;
          const ball = g.createRadialGradient(bx - 6, cy - 6, 2, bx, cy, 16);
          ball.addColorStop(0, '#ffffff');
          ball.addColorStop(1, css(c.second));
          g.fillStyle = ball;
          g.beginPath();
          g.arc(bx, cy, 15, 0, Math.PI * 2);
          g.fill();
        }
        break;
      }
      case 1: {
        // A big star.
        g.beginPath();
        for (let p = 0; p < 10; p++) {
          const a = -Math.PI / 2 + (p * Math.PI) / 5;
          const rr = p % 2 ? 16 : 38;
          g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        g.closePath();
        g.fill();
        break;
      }
      case 2: {
        // A heart of two circles and a point.
        g.beginPath();
        g.arc(cx - 14, cy - 8, 18, 0, Math.PI * 2);
        g.arc(cx + 14, cy - 8, 18, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.moveTo(cx - 31, cy - 2);
        g.lineTo(cx, cy + 34);
        g.lineTo(cx + 31, cy - 2);
        g.fill();
        break;
      }
      default: {
        // A crowned jewel.
        g.beginPath();
        g.moveTo(cx - 30, cy - 6);
        g.lineTo(cx - 18, cy - 26);
        g.lineTo(cx + 18, cy - 26);
        g.lineTo(cx + 30, cy - 6);
        g.lineTo(cx, cy + 32);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.beginPath();
        g.moveTo(cx - 18, cy - 26);
        g.lineTo(cx, cy - 6);
        g.lineTo(cx + 18, cy - 26);
        g.fill();
      }
    }
    // Sparkles.
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (let s = 0; s < 6; s++) {
      const px = x + 8 + rng() * (sw - 16);
      const py = rect.y + 8 + rng() * (rect.h - 16);
      g.fillRect(px - 3, py - 0.5, 6, 1);
      g.fillRect(px - 0.5, py - 3, 1, 6);
    }
    // A thin divider between scenes (also at the reel's wrap).
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x, rect.y, 2, rect.h);
  }
}
