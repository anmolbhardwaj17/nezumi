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

/** The street outside an open end of the arcade at night: a navy dusk over dark buildings, a few lit windows and signs. 128 x 64. */
export function streetBackdropPixels(seed: number, day: boolean, w = 128, h = 64): Uint8Array {
  const rng = createRng(seed);
  const out = new Uint8Array(w * h * 4);
  const roof: number[] = [];
  let level = 0.55;
  for (let x = 0; x < w; x++) {
    if (x % 14 === 0) level = 0.45 + rng() * 0.35;
    roof.push(level);
  }
  const lit = new Set<number>();
  for (let i = 0; i < 70; i++) lit.add(Math.floor(rng() * w) + Math.floor(rng() * h) * w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = y / h; // 0 bottom .. 1 top
      const building = v < (roof[x] ?? 0.5);
      let r: number;
      let g: number;
      let b: number;
      if (day) {
        r = building ? 92 : 168 + v * 30;
        g = building ? 96 : 176 + v * 30;
        b = building ? 104 : 186 + v * 26;
      } else {
        r = building ? 9 : 14 + v * 8;
        g = building ? 11 : 20 + v * 12;
        b = building ? 16 : 38 + v * 24;
        // Lit windows in pairs of pixels, and a warm street glow at the bottom.
        if (building && lit.has(Math.floor(x / 2) * 2 + Math.floor(y / 2) * 2 * w)) {
          const warm = (x * 7 + y * 3) % 5 !== 0;
          r = warm ? 190 : 110;
          g = warm ? 140 : 190;
          b = warm ? 80 : 210;
        }
        const glow = Math.max(0, 1 - v * 4);
        r += 70 * glow;
        g += 40 * glow;
        b += 14 * glow;
      }
      const o = (y * w + x) * 4;
      out[o] = Math.min(255, r);
      out[o + 1] = Math.min(255, g);
      out[o + 2] = Math.min(255, b);
      out[o + 3] = 255;
    }
  }
  return out;
}
