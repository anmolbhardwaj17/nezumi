import * as THREE from 'three';
import { BOARD_SCREEN, drawMachineBoard, MACHINE_ATLAS, MACHINE_FRAMES } from '../pachinko/machineAtlas';
import { pachinkoHallPixels } from './pixels';

/**
 * P7-256: the Golden Dragon's hall as the arcade sees it through the parlour's glass (the two display windows and the
 * vestibule's inner doors): the surfaces of the hall boxes east.ts builds behind them (`HALL_REGIONS`), with the hall's
 * own boards (`drawMachineBoard`), frame colours (`MACHINE_FRAMES`), chrome trays, data lamps, lit screens and stools.
 * In Node (vitest, the bake's layout) there is no canvas: the old pixel picture (`pachinkoHallPixels`) stands in.
 */
export const HALL_PIC = { w: 512, h: 384 } as const;

type RGB = readonly [number, number, number];
const css = (c: RGB, k = 1, a = 1): string => `rgba(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))},${a})`;
const rgbOf = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** The screens' colours (top, bottom), as the hall's reel reads from the aisle. */
const SCREENS: readonly (readonly [RGB, RGB])[] = [
  [[64, 216, 255], [24, 48, 160]],
  [[255, 90, 176], [90, 16, 96]],
  [[255, 208, 64], [208, 48, 16]],
  [[96, 255, 144], [16, 96, 64]],
  [[176, 112, 255], [48, 16, 128]],
];

/** One machine at (x, top), mw x mh px: frame, arched window with board `board`, screen, chrome tray, lower panel, lamp. */
function machine(g: CanvasRenderingContext2D, boards: HTMLCanvasElement, x: number, top: number, mw: number, mh: number, frame: RGB, board: number, screen: readonly [RGB, RGB], lamp: RGB): void {
  // The data lamp on the island top over the machine.
  g.fillStyle = css(lamp);
  g.fillRect(x + mw * 0.32, top - mh * 0.07, mw * 0.36, Math.max(2, mh * 0.04));
  // The frame, a lighter top edge and a darker lower panel.
  g.fillStyle = css(frame);
  g.fillRect(x, top, mw, mh);
  g.fillStyle = css(frame, 1.25);
  g.fillRect(x, top, mw, Math.max(1, mh * 0.025));
  g.fillStyle = css(frame, 0.78);
  g.fillRect(x, top + mh * 0.7, mw, mh * 0.3);
  // The arched window with its board (the board's slot is 256 x 320).
  const wx = x + mw * 0.11;
  const ww = mw * 0.78;
  const wy = top + mh * 0.05;
  const wh = mh * 0.6;
  const r = ww / 2;
  g.save();
  g.beginPath();
  g.moveTo(wx, wy + wh);
  g.lineTo(wx, wy + r);
  g.arc(wx + r, wy + r, r, Math.PI, 0);
  g.lineTo(wx + ww, wy + wh);
  g.closePath();
  g.clip();
  const B = MACHINE_ATLAS.boards[0];
  const bw = B ? B.w : 256;
  const bh = B ? B.h : 320;
  g.drawImage(boards, board * bw, 0, bw, bh, wx, wy, ww, wh);
  // The screen (the reel lit in the board's dark window).
  const sw = ww * BOARD_SCREEN.w;
  const sh = wh * BOARD_SCREEN.h;
  const sx = wx + ww * BOARD_SCREEN.cu - sw / 2;
  const sy = wy + wh * (1 - BOARD_SCREEN.cv) - sh / 2;
  const sg = g.createLinearGradient(0, sy, 0, sy + sh);
  sg.addColorStop(0, css(screen[0]));
  sg.addColorStop(1, css(screen[1]));
  g.fillStyle = sg;
  g.fillRect(sx, sy, sw, sh);
  // The glass's sheen: one soft diagonal streak.
  const gl = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
  gl.addColorStop(0.25, 'rgba(255,255,255,0)');
  gl.addColorStop(0.38, 'rgba(255,255,255,0.22)');
  gl.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.fillStyle = gl;
  g.fillRect(wx, wy, ww, wh);
  g.restore();
  // The chrome trim round the window.
  g.strokeStyle = 'rgba(236,238,242,0.9)';
  g.lineWidth = Math.max(1, mw * 0.035);
  g.beginPath();
  g.moveTo(wx, wy + wh);
  g.lineTo(wx, wy + r);
  g.arc(wx + r, wy + r, r, Math.PI, 0);
  g.lineTo(wx + ww, wy + wh);
  g.closePath();
  g.stroke();
  // The upper and the lower ball trays: chrome with a bright lip.
  for (const [ty, k] of [
    [0.7, 1],
    [0.84, 0.8],
  ] as const) {
    const tx = x + mw * (0.12 + (1 - k) * 0.1);
    const tw = mw * 0.7 * k;
    const th = Math.max(2, mh * 0.055);
    const tg = g.createLinearGradient(0, top + mh * ty, 0, top + mh * ty + th);
    tg.addColorStop(0, 'rgb(250,250,252)');
    tg.addColorStop(0.5, 'rgb(196,200,208)');
    tg.addColorStop(1, 'rgb(120,124,132)');
    g.fillStyle = tg;
    g.fillRect(tx, top + mh * ty, tw, th);
  }
  // The handle (a dark knob, lower right).
  g.fillStyle = 'rgb(28,28,32)';
  g.beginPath();
  g.arc(x + mw * 0.82, top + mh * 0.8, Math.max(1, mw * 0.06), 0, Math.PI * 2);
  g.fill();
  // The card unit beside it: a dark column with a lit slot.
  g.fillStyle = 'rgb(44,44,52)';
  g.fillRect(x + mw, top + mh * 0.05, Math.max(1, mw * 0.08), mh * 0.7);
  g.fillStyle = 'rgb(90,220,120)';
  g.fillRect(x + mw, top + mh * 0.3, Math.max(1, mw * 0.08), Math.max(1, mh * 0.03));
}

/**
 * P7-256 (Anmol: the view through the doors must look rich, with depth): the picture is an atlas of the hall's surfaces,
 * each drawn at its real size in metres, for the boxes the arcade builds behind the parlour's glass (east.ts `hallBox`): the
 * cross island at the back of an aisle (`back`, 2 m wide), an island's face down the aisle's side (`side`, 1.85 m deep),
 * the carpet (`floor`) and the mirrored ceiling with its light strips (`ceil`), each 2 m across by 1.85 m deep. Canvas px,
 * top left origin; all 2.4 m tall where they stand.
 */
export const HALL_REGIONS = {
  back: { x: 0, y: 0, w: 256, h: 256, mw: 2.0, mh: 2.4 },
  side: { x: 256, y: 0, w: 256, h: 256, mw: 1.85, mh: 2.4 },
  floor: { x: 0, y: 256, w: 256, h: 128, mw: 2.0, mh: 1.85 },
  ceil: { x: 256, y: 256, w: 256, h: 128, mw: 2.0, mh: 1.85 },
} as const;
export type HallRegion = keyof typeof HALL_REGIONS;

/** Machine pitch along an island (m) and the heights of its parts (the hall's numbers, rounded). */
const ISLAND = { pitch: 0.54, counter: 0.76, top: 1.5, lamp: 1.6 } as const;

/** One island face in `r` (its metres `r.mw` across, 2.4 m tall): counters, machines, lamps, the hall above it. */
function island(g: CanvasRenderingContext2D, boards: HTMLCanvasElement, r: { x: number; y: number; w: number; h: number; mw: number; mh: number }, first: number): void {
  const sx = r.w / r.mw;
  const sy = r.h / r.mh;
  const Y = (m: number): number => r.y + r.h - m * sy;
  g.save();
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();
  // Above the island: the far hall in the dark, its downlights' glow and the tops of rows further off.
  const up = g.createLinearGradient(0, r.y, 0, Y(ISLAND.lamp));
  up.addColorStop(0, 'rgb(70,52,42)');
  up.addColorStop(1, 'rgb(128,92,64)');
  g.fillStyle = up;
  g.fillRect(r.x, r.y, r.w, Y(ISLAND.lamp) - r.y);
  for (let x = r.x + sx * 0.3; x < r.x + r.w; x += sx * 0.6) {
    const gl = g.createRadialGradient(x, Y(2.25), 1, x, Y(2.25), sy * 0.35);
    gl.addColorStop(0, 'rgba(255,236,190,0.95)');
    gl.addColorStop(1, 'rgba(255,236,190,0)');
    g.fillStyle = gl;
    g.fillRect(x - sy * 0.35, Y(2.25) - sy * 0.35, sy * 0.7, sy * 0.7);
  }
  for (let x = r.x; x < r.x + r.w; x += sx * 0.27) {
    g.fillStyle = (Math.round(x) / 7) % 2 < 1 ? 'rgba(255,90,60,0.8)' : 'rgba(255,210,90,0.8)';
    g.fillRect(x, Y(1.78), sx * 0.12, Math.max(1, sy * 0.02));
  }
  // The island's steel top and its rail, the counter cabinet (lacquer, a gold trim, the steel ball ledge) under the machines.
  g.fillStyle = 'rgb(150,154,162)';
  g.fillRect(r.x, Y(ISLAND.lamp + 0.03), r.w, sy * 0.03);
  const cab = g.createLinearGradient(0, Y(ISLAND.counter), 0, Y(0));
  cab.addColorStop(0, 'rgb(70,22,34)');
  cab.addColorStop(1, 'rgb(34,12,20)');
  g.fillStyle = cab;
  g.fillRect(r.x, Y(ISLAND.counter), r.w, ISLAND.counter * sy);
  g.fillStyle = 'rgb(216,176,80)';
  g.fillRect(r.x, Y(ISLAND.counter - 0.04), r.w, Math.max(1, sy * 0.012));
  g.fillStyle = 'rgb(200,204,210)';
  g.fillRect(r.x, Y(ISLAND.counter), r.w, Math.max(2, sy * 0.025));
  g.fillStyle = 'rgb(20,18,22)';
  g.fillRect(r.x, Y(0.08), r.w, 0.08 * sy);
  g.fillStyle = 'rgb(212,216,222)';
  g.fillRect(r.x, Y(0.095), r.w, Math.max(1, sy * 0.012));
  // Stools at the counter (a chrome post, a red seat) and the machines.
  let n = first;
  for (let x = r.x + sx * 0.02; x < r.x + r.w; x += ISLAND.pitch * sx, n++) {
    const mw = (ISLAND.pitch - 0.07) * sx;
    const frame = rgbOf(MACHINE_FRAMES[(n * 5 + 2) % MACHINE_FRAMES.length] as number);
    const screen = SCREENS[(n * 3 + 1) % SCREENS.length] as readonly [RGB, RGB];
    const lamp: RGB = n % 2 ? [255, 60, 40] : [255, 210, 80];
    machine(g, boards, x, Y(ISLAND.top), mw, (ISLAND.top - ISLAND.counter) * sy, frame, (n * 3 + Math.floor(n / 4)) % 4, screen, lamp);
    const cx = x + mw * 0.45;
    g.fillStyle = 'rgb(180,184,190)';
    g.fillRect(cx - sx * 0.012, Y(0.62), sx * 0.024, 0.62 * sy);
    g.fillStyle = 'rgb(150,26,34)';
    g.fillRect(cx - sx * 0.17, Y(0.66), sx * 0.34, sy * 0.06);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(cx - sx * 0.15, Y(0.66), sx * 0.3, Math.max(1, sy * 0.012));
  }
  g.restore();
}

/** Paints the hall's surfaces (`HALL_REGIONS`) into a `w` x `h` canvas context (the four boards first, on their own canvas). */
export function drawHallPicture(g: CanvasRenderingContext2D, w: number, h: number): void {
  const B = MACHINE_ATLAS.boards[0];
  const bw = B ? B.w : 256;
  const bh = B ? B.h : 320;
  const boards = document.createElement('canvas');
  boards.width = bw * 4;
  boards.height = bh;
  const bg = boards.getContext('2d');
  if (bg) for (let i = 0; i < 4; i++) drawMachineBoard(bg, i, { x: i * bw, y: 0, w: bw, h: bh });
  g.fillStyle = 'rgb(40,30,26)';
  g.fillRect(0, 0, w, h);
  island(g, boards, HALL_REGIONS.back, 1);
  island(g, boards, HALL_REGIONS.side, 5);
  // The carpet: deep red, a gold lattice and the aisle's wear down the middle.
  const F = HALL_REGIONS.floor;
  const fg = g.createLinearGradient(F.x, 0, F.x + F.w, 0);
  fg.addColorStop(0, 'rgb(118,20,30)');
  fg.addColorStop(0.5, 'rgb(150,34,40)');
  fg.addColorStop(1, 'rgb(118,20,30)');
  g.fillStyle = fg;
  g.fillRect(F.x, F.y, F.w, F.h);
  g.fillStyle = 'rgba(214,166,64,0.8)';
  const fs = F.w / F.mw;
  for (let y = F.y + fs * 0.06; y < F.y + F.h; y += fs * 0.12)
    for (let x = F.x + (Math.round((y - F.y) / (fs * 0.12)) % 2) * fs * 0.06; x < F.x + F.w; x += fs * 0.12) {
      g.beginPath();
      g.moveTo(x, y - 2);
      g.lineTo(x + 2, y);
      g.lineTo(x, y + 2);
      g.lineTo(x - 2, y);
      g.closePath();
      g.fill();
    }
  // The mirrored ceiling: warm dark panels, two light strips running back (along v) and a row of downlights between them.
  const C = HALL_REGIONS.ceil;
  g.fillStyle = 'rgb(70,52,40)';
  g.fillRect(C.x, C.y, C.w, C.h);
  g.strokeStyle = 'rgba(30,22,18,0.8)';
  g.lineWidth = 1;
  for (let x = C.x; x <= C.x + C.w; x += C.w / 8) {
    g.beginPath();
    g.moveTo(x + 0.5, C.y);
    g.lineTo(x + 0.5, C.y + C.h);
    g.stroke();
  }
  for (const u of [0.28, 0.72]) {
    const x = C.x + C.w * u;
    const sg = g.createLinearGradient(x - 8, 0, x + 8, 0);
    sg.addColorStop(0, 'rgba(255,240,210,0)');
    sg.addColorStop(0.5, 'rgba(255,248,232,1)');
    sg.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = sg;
    g.fillRect(x - 8, C.y, 16, C.h);
  }
  for (let y = C.y + 10; y < C.y + C.h; y += 24) {
    const gl = g.createRadialGradient(C.x + C.w / 2, y, 1, C.x + C.w / 2, y, 7);
    gl.addColorStop(0, 'rgba(255,236,200,1)');
    gl.addColorStop(1, 'rgba(255,236,200,0)');
    g.fillStyle = gl;
    g.fillRect(C.x + C.w / 2 - 7, y - 7, 14, 14);
  }
}

/**
 * The uv crop of `region` for a plane `mw` x `mh` m (from the region's left and bottom edge): [u0, du, v0, v1] for
 * east.ts `cropUV` (v up), half a texel in from the region's edges.
 */
export function hallCrop(region: HallRegion, mw?: number, mh?: number): [number, number, number, number] {
  const R = HALL_REGIONS[region];
  const fw = Math.min(1, (mw ?? R.mw) / R.mw);
  const fh = Math.min(1, (mh ?? R.mh) / R.mh);
  const W = HALL_PIC.w;
  const H = HALL_PIC.h;
  const x0 = R.x + 0.5;
  const x1 = R.x + 0.5 + (R.w - 1) * fw;
  const yb = R.y + R.h - 0.5;
  const yt = R.y + R.h - 0.5 - (R.h - 1) * fh;
  return [x0 / W, (x1 - x0) / W, 1 - yb / H, 1 - yt / H];
}

/** The hall picture as a texture: a canvas in the browser (with mips), the old pixel picture without a DOM. */
export function makeHallPicture(): THREE.Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = canvas?.getContext('2d') ?? null;
  let tex: THREE.Texture;
  if (canvas && g) {
    canvas.width = HALL_PIC.w;
    canvas.height = HALL_PIC.h;
    drawHallPicture(g, HALL_PIC.w, HALL_PIC.h);
    tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
  } else {
    tex = new THREE.DataTexture(pachinkoHallPixels(41), 128, 96, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  tex.name = 'sg_pachinko_hall';
  return tex;
}

/**
 * P7-256: the parlour's glass: a soft grey ground with two diagonal bright streaks (the arcade's lamps caught in the pane),
 * used as the glass material's map and alpha map, so each pane is a little denser and brighter along its streaks.
 * 64 px; null without a DOM.
 */
export function glassStreakTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = 'rgb(150,150,150)';
  g.fillRect(0, 0, 64, 64);
  for (const [u, w, a] of [
    [0.3, 0.16, 0.9],
    [0.62, 0.05, 1],
  ] as const) {
    const gr = g.createLinearGradient(64 * (u - w), 64, 64 * (u + w) + 22, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, `rgba(255,255,255,${a})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(64 * (u - w), 64);
    g.lineTo(64 * (u + w), 64);
    g.lineTo(64 * (u + w) + 22, 0);
    g.lineTo(64 * (u - w) + 22, 0);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.name = 'sg_glass_streaks';
  return t;
}
