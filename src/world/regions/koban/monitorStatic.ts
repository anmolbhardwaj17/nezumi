/**
 * P5-019: the koban monitor bank's static once the feed cable is cut (`camera:blind`): grey snow with a darker rolling band and
 * a few bright scan lines, redrawn a few times a second. Deterministic: a hash of the frame number and the pixel, never
 * `Math.random`.
 */
export const STATIC = { fps: 20, rollPeriod: 1.6 } as const;

const hash = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

/** Writes frame `frame` of the static into `data` (RGBA, `w` by `h`). */
export function writeStatic(data: Uint8Array, w: number, h: number, frame: number): void {
  const roll = ((frame / STATIC.fps) % STATIC.rollPeriod) / STATIC.rollPeriod;
  const band = Math.floor(roll * h);
  for (let y = 0; y < h; y++) {
    // A darker band rolls down the picture; one line in nine of each frame flares.
    const dy = Math.min(Math.abs(y - band), h - Math.abs(y - band));
    const dim = dy < 5 ? 0.55 + dy * 0.09 : 1;
    const flare = hash(frame, y * 7919) > 0.9 ? 1.35 : 1;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.min(255, Math.round((40 + hash(frame * 4099 + x, y) * 190) * dim * flare));
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = Math.min(255, v + 6);
      data[i + 3] = 255;
    }
  }
}
