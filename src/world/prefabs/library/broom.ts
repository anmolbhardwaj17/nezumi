import type { PartBuilder } from '../parts';

/**
 * P7-287: the bamboo broom (houki) and the long handled dustpan, shared builders (first built for the arcade's piers in
 * P7-277b, `sg_pier_broom`; the ramen kitchen hangs a broom by its back door). Matte paint, cloth and plastic only.
 */

const HALF_PI = Math.PI / 2;
/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The houki standing upright, its twig fan's foot at the origin (fan across x, flat in z), the handle up to 1.1 m. */
export const HOUKI = { h: 1.105, fan: 0.13 } as const;
export function houki(b: PartBuilder): void {
  // The twig fan: a flat tapered bundle, loose twigs fanned out at its foot, two red cords round its neck.
  b.cyl('cloth', 0x9a8456, 0.026, 0.13, 0.34, { at: [0, 0.17, 0], scale: [1, 1, 0.3] }, 12);
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 0.62;
    b.group({ at: [0, 0.3, 0], rot: [0, 0, a] }, () => b.cyl('cloth', i % 2 ? 0x8a7244 : 0xa89062, 0.003, 0.004, 0.31, { at: [0, -0.155, (hash(i, 5) - 0.5) * 0.03] }, 4));
  }
  for (const y of [0.27, 0.31]) b.torus('cloth', 0xa82a24, 0.03, 0.004, { at: [0, y, 0], rot: [HALF_PI, 0, 0], scale: [1, 0.4, 1] }, 4, 12);
  // The bamboo handle with its nodes.
  b.cyl('paint', 0xc4aa6c, 0.012, 0.012, 0.8, { at: [0, 0.7, 0] }, 8);
  for (const y of [0.42, 0.68, 0.94]) b.cyl('paint', 0x9a8250, 0.0135, 0.0135, 0.008, { at: [0, y, 0] }, 8);
  b.cyl('paint', 0x6a5634, 0.013, 0.013, 0.01, { at: [0, 1.1, 0] }, 8);
}

/** The blue plastic dustpan (floor, back and sides, a lid over half of it), its back at local z -0.085, the handle up from it. */
export function dustpan(b: PartBuilder): void {
  const pw = 0.24;
  const pd = 0.17;
  b.box('plastic', 0x2c5a9e, [pw, 0.006, pd], { at: [0, 0.003, 0] });
  b.box('plastic', 0x264f8c, [pw, 0.1, 0.008], { at: [0, 0.05, -pd / 2] });
  for (const s of [-1, 1]) b.box('plastic', 0x2c5a9e, [0.008, 0.07, pd - 0.02], { at: [s * (pw / 2 - 0.004), 0.035, -0.01], rot: [-0.25, 0, 0] });
  b.box('plastic', 0x30629f, [pw, 0.008, pd * 0.5], { at: [0, 0.095, -pd / 2 + pd * 0.25], rot: [0.32, 0, 0] });
  b.group({ at: [0, 0.1, -pd / 2 + 0.004] }, () => {
    b.cyl('paint', 0x2a2c30, 0.011, 0.011, 0.74, { at: [0, 0.37, 0] }, 8);
    b.cyl('plastic', 0x264f8c, 0.014, 0.014, 0.1, { at: [0, 0.69, 0] }, 8);
  });
}
