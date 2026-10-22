import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { findBlackBlocks, measure, judge } from './lightcheck.mjs';

// P4-046: a pasted pure black rectangle fails the light check; natural darkness of the same size does not.
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'lightcheck');
const W = 1280, H = 720;

/** A lit, noisy test scene (values 50..130, a soft vertical gradient plus noise), seeded so runs repeat. */
function scene(w = W, h = H) {
  const d = new Uint8Array(w * h * 3);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = 50 + (y / h) * 60 + rnd() * 20;
    const i = (y * w + x) * 3;
    d[i] = v * 0.8; d[i + 1] = v * 0.9; d[i + 2] = v;
  }
  return d;
}
/** Paints a w x h box at (x0, y0) with f(u, v) (u, v in 0..1 across the box) as a grey value. */
function paint(d, x0, y0, bw, bh, f, w = W) {
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const v = Math.max(0, Math.min(255, Math.round(f(x / (bw - 1), y / (bh - 1)))));
    const i = ((y0 + y) * w + x0 + x) * 3;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}
const blocks = (d, w = W, h = H) => findBlackBlocks(d, w, h, 3).filter((b) => b.block);
// 3% of a 1280x720 frame: 192 x 144 = 27648 px.
const BW = 192, BH = 144;

describe('lightcheck black block (P4-046)', () => {
  it('a pasted black rectangle of 3% of the frame is a block', () => {
    const d = scene();
    paint(d, 540, 300, BW, BH, () => 0);
    const b = blocks(d);
    expect(b).toHaveLength(1);
    expect(b[0].area).toBeGreaterThan(0.028);
    expect(b[0]).toMatchObject({ sides: 4 });
  });
  it('finds it at DPR 2 and in a corner touching two frame edges', () => {
    const d2 = scene(2 * W, 2 * H);
    paint(d2, 1000, 500, 2 * BW, 2 * BH, () => 0, 2 * W);
    expect(blocks(d2, 2 * W, 2 * H)).toHaveLength(1);
    const d = scene();
    paint(d, W - BW - 300, 0, BW, BH, () => 2);
    expect(blocks(d)).toHaveLength(1);
  });
  it('a dark gradient of the same size passes', () => {
    const d = scene();
    paint(d, 540, 300, BW, BH, (u) => u * 40);
    expect(blocks(d)).toHaveLength(0);
    // a shallow ramp whose black part is still large: the edge into the rest of the ramp is soft
    const e = scene();
    paint(e, 300, 200, 2 * BW, 2 * BH, (u) => u * 12);
    expect(blocks(e)).toHaveLength(0);
  });
  it('a noisy deep shadow of the same size passes', () => {
    const d = scene();
    let s = 3;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    paint(d, 540, 300, BW, BH, () => rnd() * 10);
    expect(blocks(d)).toHaveLength(0);
  });
  it('a round black shadow, a letterbox bar and a thin black band pass', () => {
    const d = scene();
    const r = Math.sqrt((0.04 * W * H) / Math.PI);
    paint(d, 400, 200, Math.round(2 * r), Math.round(2 * r), (u, v) => ((u - 0.5) ** 2 + (v - 0.5) ** 2 < 0.25 ? 0 : 60 + 40 * u));
    expect(findBlackBlocks(d, W, H, 3).length).toBeGreaterThan(0);
    expect(blocks(d)).toHaveLength(0);
    const bar = scene();
    paint(bar, 0, 0, W, 90, () => 0);
    expect(blocks(bar)).toHaveLength(0);
    const band = scene();
    paint(band, 100, 400, 900, 40, () => 0);
    expect(blocks(band)).toHaveLength(0);
  });
  it('the P4-023 gate shots FAIL (look proof and shoot.mjs); natural dark shots do not', async () => {
    for (const f of ['p4023_gate_lookproof.png', 'p4023_gate_shoot.png']) {
      const r = await measure(path.join(FIX, f));
      expect(r.mean).toBeGreaterThan(0.09); // the mean alone never caught it
      expect(r.verdict).toBe('FAIL');
      expect(r.block).not.toBeNull();
      expect(judge(r, 'a dark beat')).toBe('FAIL'); // darkOk never excuses a block
    }
    for (const f of ['natural_dark_wall.png', 'natural_dark_band.png']) {
      const r = await measure(path.join(FIX, f));
      expect(r.block).toBeNull();
      expect(r.verdict).not.toBe('FAIL');
    }
  });
  it('the fixtures stay small', async () => {
    for (const f of ['p4023_gate_lookproof.png', 'p4023_gate_shoot.png', 'natural_dark_wall.png', 'natural_dark_band.png']) {
      const m = await sharp(path.join(FIX, f)).metadata();
      expect(m.size ?? 0).toBeLessThan(200_000);
    }
  });
});
