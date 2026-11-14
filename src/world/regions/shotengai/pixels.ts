import { createRng } from '../../../core/rng';

/**
 * Pure pixel pictures for the arcade (no DOM, so the region builds in Node tests): the lit drink rows behind a vending
 * machine's window and the night street seen past the arcade's two open ends. RGBA, rows bottom to top like a DataTexture.
 */

/** A vending machine's lit display: four shelves of coloured bottles and cans on a cool white backlight. 64 x 96. */
export function vendingPixels(seed: number, w = 64, h = 96): Uint8Array {
  const rng = createRng(seed);
  const out = new Uint8Array(w * h * 4);
  const put = (x: number, y: number, c: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = ((h - 1 - y) * w + x) * 4;
    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
    out[o + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, [228 - y * 0.25, 246 - y * 0.2, 255]);
  const cols: Array<[number, number, number]> = [
    [226, 56, 43],
    [46, 200, 190],
    [255, 158, 61],
    [255, 61, 139],
    [94, 122, 76],
    [244, 239, 226],
    [58, 98, 214],
    [255, 210, 61],
    [40, 40, 44],
  ];
  const shelfH = Math.floor(h / 4);
  for (let row = 0; row < 4; row++) {
    const top = row * shelfH + 4;
    // Shelf lip (a dark strip with price tags) under each row.
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) put(x, top + shelfH - 6 + k, [40, 52, 66]);
    for (let i = 0; i < 6; i++) {
      const x0 = 3 + i * 10;
      const c = cols[Math.floor(rng() * cols.length)] ?? [255, 255, 255];
      const can = rng() < 0.4;
      const bh = can ? 12 : 17;
      const y0 = top + shelfH - 7 - bh;
      for (let y = y0; y < y0 + bh; y++) {
        for (let x = x0; x < x0 + 7; x++) {
          const neck = !can && y < y0 + 5 && (x < x0 + 2 || x > x0 + 4);
          if (neck) continue;
          const shine = x === x0 + 1 ? 1.35 : x === x0 + 6 ? 0.7 : 1;
          const label = y > y0 + bh * 0.45 && y < y0 + bh * 0.75;
          put(x, y, label ? [240, 236, 226] : [Math.min(255, c[0] * shine), Math.min(255, c[1] * shine), Math.min(255, c[2] * shine)]);
        }
      }
      // A cap (bottles) and a tiny price tag on the lip.
      if (!can) for (let x = x0 + 2; x < x0 + 5; x++) put(x, y0, [30, 34, 40]);
      for (let x = x0 + 1; x < x0 + 6; x++) put(x, top + shelfH - 5, [236, 240, 244]);
    }
  }
  return out;
}

/**
 * P2-181: warm shoji paper lit from inside, for the ramen front's lattice windows (the lattice bars are geometry): a soft
 * glow from a lamp low in the middle that falls off to the frame, paper fibre, a little shade along every cell edge, a
 * patched cell or two, and (`figure`) the soft shadow of a seated customer. `cells` is the lattice (columns, rows). sRGB.
 */
export function shojiPixels(seed: number, figure: boolean, cells: readonly [number, number] = [5, 4], w = 80, h = 96): Uint8Array {
  const rng = createRng(seed);
  const out = new Uint8Array(w * h * 4);
  const [cx, cy] = cells;
  const tone: number[] = [];
  for (let i = 0; i < cx * cy; i++) tone.push(0.92 + rng() * 0.12);
  const patch = new Set<number>([Math.floor(rng() * cx * cy), Math.floor(rng() * cx * cy)]);
  const fx = 0.3 + rng() * 0.4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h; // 0 bottom .. 1 top
      const ci = Math.min(cx - 1, Math.floor(u * cx));
      const cj = Math.min(cy - 1, Math.floor(v * cy));
      const cell = cj * cx + ci;
      // Lamp glow low in the middle; darker toward the frame.
      const d = Math.hypot((u - 0.5) * 1.1, (v - 0.38) * 0.9);
      let k = 0.5 + 0.55 * Math.exp(-d * d * 4.5);
      k *= 1 - 0.25 * Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) ** 2 * 4;
      k *= tone[cell] ?? 1;
      // Paper fibre and the shade along each cell edge (the bars hold the paper off the light a little).
      k *= 0.95 + 0.05 * Math.sin(x * 2.7 + y * 0.9 + seed) * Math.sin(y * 1.7 - x * 0.3);
      const eu = Math.abs(u * cx - Math.round(u * cx));
      const ev = Math.abs(v * cy - Math.round(v * cy));
      const edge = Math.min(eu, ev);
      if (edge < 0.12) k *= 0.7 + 2.5 * edge;
      if (patch.has(cell)) k *= 1.08;
      // A seated figure's soft shadow: a head and shoulders on the lower cells.
      if (figure) {
        const head = Math.hypot((u - fx) / 0.09, (v - 0.5) / 0.1);
        const body = Math.hypot((u - fx) / 0.2, (v - 0.18) / 0.26);
        const sh = Math.min(head, body);
        if (sh < 1.3) k *= 0.62 + 0.38 * Math.min(1, Math.max(0, (sh - 0.7) / 0.6));
      }
      const o = (y * w + x) * 4;
      const warm = patch.has(cell) ? [255, 200, 140] : [255, 172, 96];
      out[o] = Math.min(255, (warm[0] ?? 255) * k);
      out[o + 1] = Math.min(255, (warm[1] ?? 190) * k);
      out[o + 2] = Math.min(255, (warm[2] ?? 122) * k);
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * P2-181: the dining room seen through the ramen doorway, on the alcove's back wall: warm plaster lit by a pendant lamp
 * high in the middle, a row of paper menu tags on a dark rail (blank strokes, no lettering), a shelf of bowls, the wall
 * darker low down behind the counter. Drawn in fractions of the picture with soft edges (it is seen close in the CH1
 * intro). sRGB, 128 x 224, the picture's bottom is the floor.
 */
export function diningPixels(seed: number, w = 128, h = 224): Uint8Array {
  const rng = createRng(seed);
  const img = new Float32Array(w * h * 3);
  const at = (x: number, y: number): number => (y * w + x) * 3;
  /** Blends colour c over the box (fractions of the picture) with a soft edge of `soft` pixels. */
  const box = (u0: number, v0: number, u1: number, v1: number, c: readonly [number, number, number], a = 1, soft = 1): void => {
    for (let y = Math.max(0, Math.floor(v0 * h) - 2); y < Math.min(h, Math.ceil(v1 * h) + 2); y++) {
      for (let x = Math.max(0, Math.floor(u0 * w) - 2); x < Math.min(w, Math.ceil(u1 * w) + 2); x++) {
        const dx = Math.min(x + 0.5 - u0 * w, u1 * w - x - 0.5);
        const dy = Math.min(y + 0.5 - v0 * h, v1 * h - y - 0.5);
        const k = a * Math.max(0, Math.min(1, (Math.min(dx, dy) + 0.5) / soft));
        if (k <= 0) continue;
        const o = at(x, y);
        for (let c3 = 0; c3 < 3; c3++) img[o + c3] = (img[o + c3] ?? 0) * (1 - k) + (c[c3] ?? 0) * k;
      }
    }
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      const d = Math.hypot((u - 0.5) * 1.2, v - 0.8);
      let k = 0.26 + 0.6 * Math.exp(-d * d * 5);
      if (v < 0.42) k *= 0.55; // behind the counter
      k *= 0.97 + 0.03 * Math.sin(x * 0.7 + y * 1.1);
      const o = at(x, y);
      img[o] = 196 * k;
      img[o + 1] = 124 * k;
      img[o + 2] = 68 * k;
    }
  }
  // The menu rail and its paper tags, lit a little less than the lamp spot (short strokes stand for brush lines).
  const railV = 0.66;
  box(0.03, railV, 0.97, railV + 0.012, [48, 28, 16]);
  for (let i = 0; i < 9; i++) {
    const u0 = 0.05 + i * 0.1 + (rng() - 0.5) * 0.01;
    box(u0, railV - 0.075, u0 + 0.06, railV, [188, 160, 116], 1, 1.5);
    for (let s = 0; s < 3; s++) {
      const sv = railV - 0.018 - s * 0.018 - rng() * 0.006;
      box(u0 + 0.015, sv, u0 + 0.045 - rng() * 0.012, sv + 0.005, [92, 62, 40], 0.85, 1);
    }
  }
  // A shelf with bowls at about half height.
  const shelfV = 0.48;
  box(0.05, shelfV, 0.95, shelfV + 0.01, [56, 34, 20]);
  for (let i = 0; i < 5; i++) {
    const u = 0.14 + i * 0.18;
    const c: [number, number, number] = i % 2 ? [150, 136, 112] : [120, 52, 34];
    box(u - 0.05, shelfV + 0.01, u + 0.05, shelfV + 0.025, c, 1, 1.5);
    box(u - 0.035, shelfV + 0.025, u + 0.035, shelfV + 0.032, c, 1, 1.5);
  }
  // The pendant lamp: a cord and a paper shade high in the middle.
  box(0.495, 0.9, 0.505, 1, [40, 24, 14]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = ((x + 0.5) / w - 0.5) ** 2 / 0.0064 + ((y + 0.5) / h - 0.86) ** 2 / 0.0016;
      if (e < 1.3) {
        const k = Math.min(1, (1.3 - e) / 0.3);
        const o = at(x, y);
        img[o] = (img[o] ?? 0) * (1 - k) + 250 * k;
        img[o + 1] = (img[o + 1] ?? 0) * (1 - k) + 214 * k;
        img[o + 2] = (img[o + 2] ?? 0) * (1 - k) + 160 * k;
      }
    }
  }
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = Math.min(255, img[i * 3] ?? 0);
    out[i * 4 + 1] = Math.min(255, img[i * 3 + 1] ?? 0);
    out[i * 4 + 2] = Math.min(255, img[i * 3 + 2] ?? 0);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * P3-023: the Golden Dragon's hall seen through its glass (the vestibule's inner doors and the two display windows): rows of
 * lit pachinko machines (a chrome frame, a bright playfield of pins and a coloured screen, the ball tray under it), a red
 * carpet, a mirrored ceiling with light strips. Bright, busy and warm. 128 x 96, sRGB.
 */
export function pachinkoHallPixels(seed: number, w = 128, h = 96): Uint8Array {
  const rng = createRng(seed);
  const out = new Uint8Array(w * h * 4);
  const put = (x: number, y: number, c: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = ((h - 1 - y) * w + x) * 4;
    out[o] = Math.max(0, Math.min(255, c[0]));
    out[o + 1] = Math.max(0, Math.min(255, c[1]));
    out[o + 2] = Math.max(0, Math.min(255, c[2]));
    out[o + 3] = 255;
  };
  // y counts from the top here: ceiling (0 to 14), machines (14 to 78), carpet (78 to 96).
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < 14) {
        const strip = y % 7 === 3;
        put(x, y, strip ? [255, 246, 220] : [70 + y * 2, 52 + y, 40]);
      } else if (y >= 78) {
        const v = (y - 78) / 18;
        const dot = (x * 13 + y * 7) % 11 === 0;
        put(x, y, dot ? [210, 160, 60] : [120 + v * 30, 22 + v * 8, 30]);
      } else put(x, y, [40, 30, 26]);
    }
  }
  const screens: Array<[number, number, number]> = [
    [255, 90, 60],
    [60, 200, 255],
    [255, 210, 60],
    [255, 70, 170],
    [120, 255, 140],
  ];
  // Two rows: the near row big, the far row smaller over it (perspective down the hall).
  for (const [top, mh, mw] of [
    [16, 26, 11],
    [42, 36, 15],
  ] as const) {
    for (let x0 = 1; x0 < w; x0 += mw + 1) {
      const sc = screens[Math.floor(rng() * screens.length)] ?? [255, 255, 255];
      for (let y = top; y < top + mh; y++) {
        for (let x = x0; x < Math.min(w, x0 + mw); x++) {
          const fx = (x - x0) / mw;
          const fy = (y - top) / mh;
          const frame = fx < 0.1 || fx > 0.9 || fy < 0.06;
          const screen = fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.55;
          const tray = fy > 0.82;
          const pin = !frame && !screen && !tray && (x * 5 + y * 3) % 4 === 0;
          if (frame) put(x, y, [200, 196, 188]);
          else if (screen) put(x, y, sc);
          else if (tray) put(x, y, fy > 0.9 ? [90, 80, 70] : [230, 220, 200]);
          else if (pin) put(x, y, [255, 236, 170]);
          else put(x, y, [Math.round(sc[0] * 0.55 + 80), Math.round(sc[1] * 0.45 + 60), Math.round(sc[2] * 0.4 + 50)]);
        }
      }
      // A data lamp on top of each machine.
      for (let x = x0 + Math.floor(mw / 2) - 1; x <= x0 + Math.floor(mw / 2) + 1; x++) put(x, top - 2, rng() < 0.5 ? [255, 60, 40] : [255, 220, 80]);
    }
  }
  return out;
}


/** P7-247: where each picture sits in the ramen front's glow atlas (pixels, bottom row first). */
export const RAMEN_GLOW_ATLAS = {
  w: 288,
  h: 224,
  shoji: [
    { x: 0, y: 0, w: 80, h: 96 },
    { x: 80, y: 0, w: 80, h: 96 },
  ],
  dining: { x: 160, y: 0, w: 128, h: 224 },
  /** The atlas's one emissive level (the dining room's); the shoji paper's pixels carry their own 0.34 under it. */
  level: 0.5,
  shojiLevel: 0.34,
} as const;

const toLin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/**
 * P7-247: the ramen front's two shoji pictures and the dining room in one sRGB atlas, so the three lit planes are one draw
 * with one material at the dining room's level. The shoji pixels are scaled in linear light by 0.34 / 0.5, so they light as
 * they did at their own 0.34. Pure (the two shoji seeds and the dining seed of the arcade's front).
 */
export function ramenGlowAtlas(pics: RamenGlowPictures = ramenGlowPictures()): Uint8Array {
  const A = RAMEN_GLOW_ATLAS;
  const out = new Uint8Array(A.w * A.h * 4);
  const blit = (px: Uint8Array, r: { x: number; y: number; w: number; h: number }, k: number): void => {
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const s = (y * r.w + x) * 4;
        const d = ((r.y + y) * A.w + r.x + x) * 4;
        for (let c = 0; c < 3; c++) out[d + c] = k === 1 ? (px[s + c] ?? 0) : Math.round(255 * toSrgb(toLin((px[s + c] ?? 0) / 255) * k));
        out[d + 3] = px[s + 3] ?? 255;
      }
    }
  };
  const k = A.shojiLevel / A.level;
  const [s0, s1] = A.shoji;
  blit(pics.shoji[0], s0, k);
  blit(pics.shoji[1], s1, k);
  blit(pics.dining, A.dining, 1);
  return out;
}

/** The three pictures the ramen front's glow atlas holds (sRGB RGBA, bottom row first). */
export interface RamenGlowPictures {
  shoji: [Uint8Array, Uint8Array];
  dining: Uint8Array;
}

export function ramenGlowPictures(): RamenGlowPictures {
  return { shoji: [shojiPixels(31, true), shojiPixels(57, false)], dining: diningPixels(11) };
}

/** Linear average colour of sRGB RGBA pixels (what a reflection card takes from an emissive map). */
export function linearAverage(px: Uint8Array): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = Math.floor(px.length / 4);
  for (let i = 0; i < n; i++) {
    r += toLin((px[i * 4] ?? 0) / 255);
    g += toLin((px[i * 4 + 1] ?? 0) / 255);
    b += toLin((px[i * 4 + 2] ?? 0) / 255);
  }
  return n > 0 ? [r / n, g / n, b / n] : [0, 0, 0];
}
