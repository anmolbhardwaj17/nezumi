import type { StillFx } from '../../narrative/cutscene';

/**
 * P7-222: motion on a painted still in a cutscene (the opening's harbour): rain in three depths, out of focus neon drops
 * near the lens and neon light that breathes, drawn on a canvas over the image. Every layer moves with the still's pan at
 * its own rate (the near rain and the lens drops most), so the flat painting reads with depth. All positions come from a
 * hash (no Math.random): the same frame at the same time on every run.
 */

/** One rain depth: count per unit of `rain`, streak length (of the height), fall speed (heights a second), width (px at 720), alpha, parallax. */
export const RAIN_LAYERS = [
  { n: 150, len: 0.028, speed: 1.15, width: 1, alpha: 0.2, parallax: 0.15 },
  { n: 70, len: 0.06, speed: 1.9, width: 1.5, alpha: 0.28, parallax: 0.45 },
  { n: 16, len: 0.17, speed: 3.1, width: 3, alpha: 0.16, parallax: 1.1 },
] as const;

/** 0..1 from an integer seed (a small integer hash). */
export function hash01(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** A streak's head at `time` s: x and y in 0..1 of the screen (y wraps), before the parallax shift. */
export function streakAt(layer: number, i: number, time: number, slant: number): { x: number; y: number } {
  const L = RAIN_LAYERS[layer] ?? RAIN_LAYERS[0];
  const seed = layer * 10007 + i * 31;
  const speed = L.speed * (0.8 + hash01(seed + 1) * 0.4);
  const fall = hash01(seed + 2) + time * speed;
  const y = fall - Math.floor(fall);
  // Each fall starts at a new x, so the same streak does not repeat its line.
  const lap = Math.floor(fall);
  const x0 = hash01(seed + 3 + lap * 7919);
  return { x: x0 + slant * y, y };
}

/** The parallax shift (fraction of the width and height) of a layer for the pan's view centre and zoom. */
export function parallaxShift(pan: [number, number, number] | undefined, k: number): [number, number] {
  if (!pan) return [0, 0];
  return [-(pan[0] - 0.5) * k * 0.18 * pan[2], -(pan[1] - 0.5) * k * 0.18 * pan[2]];
}

/** Draws one frame of the still's motion on `ctx` (w x h px). */
export function drawStillFx(ctx: CanvasRenderingContext2D, w: number, h: number, fx: StillFx, time: number, pan?: [number, number, number]): void {
  ctx.clearRect(0, 0, w, h);
  const px = h / 720;
  // Breathing neon light: screen blended glows (two slow sines and a rare flicker dip, from the clock).
  for (let g = 0; g < (fx.glow ?? []).length; g++) {
    const gl = (fx.glow ?? [])[g];
    if (!gl) continue;
    const [sx, sy] = parallaxShift(pan, 0.3);
    const flick = Math.sin(time * 23 + g * 5) > 0.97 ? 0.55 : 1;
    const k = (gl.k ?? 0.5) * (0.72 + 0.18 * Math.sin(time * 1.3 + g * 2.1) + 0.1 * Math.sin(time * 3.7 + g)) * flick;
    const cx = (gl.at[0] + sx) * w;
    const cy = (gl.at[1] + sy) * h;
    const r = gl.r * h;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, withAlpha(gl.color, Math.min(1, k)));
    grad.addColorStop(1, withAlpha(gl.color, 0));
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  // Rain: far to near, each layer shifted by the pan at its own rate.
  const rain = Math.max(0, Math.min(1, fx.rain ?? 0));
  const slant = fx.slant ?? 0.08;
  ctx.lineCap = 'round';
  RAIN_LAYERS.forEach((L, li) => {
    const n = Math.round(L.n * rain);
    if (!n) return;
    const [sx, sy] = parallaxShift(pan, L.parallax);
    ctx.strokeStyle = `rgba(214, 228, 240, ${(L.alpha * (0.6 + 0.4 * rain)).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, L.width * px);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const s = streakAt(li, i, time, slant);
      const x = wrap(s.x + sx) * w;
      const y = (s.y + sy) * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant * L.len * h, y - L.len * h);
    }
    ctx.stroke();
  });
  // Out of focus drops near the lens: soft neon discs that drift down slowly, moved most by the pan.
  const drops = Math.max(0, Math.round(fx.bokeh ?? 0));
  const colors = ['46, 230, 214', '255, 61, 139', '255, 158, 61'];
  const [bx, by] = parallaxShift(pan, 2.2);
  for (let i = 0; i < drops; i++) {
    const seed = 50021 + i * 17;
    const r = (0.025 + hash01(seed) * 0.05) * h;
    const fall = hash01(seed + 1) + time * (0.012 + hash01(seed + 2) * 0.02);
    const x = wrap(hash01(seed + 3) + bx) * w;
    const y = (fall - Math.floor(fall) + by) * h;
    const a = 0.1 + 0.08 * Math.sin(time * 0.9 + i * 1.7);
    const c = colors[i % colors.length] as string;
    const grad = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    grad.addColorStop(0, `rgba(${c}, ${a.toFixed(3)})`);
    grad.addColorStop(0.75, `rgba(${c}, ${(a * 0.7).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${c}, 0)`);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  // A soft vignette pulls the eye in (corners only).
  const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.6);
  v.addColorStop(0, 'rgba(5, 7, 11, 0)');
  v.addColorStop(1, 'rgba(5, 7, 11, 0.45)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

const wrap = (x: number): number => x - Math.floor(x);

/** `#rrggbb` with an alpha as an rgba() string. */
export function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0xffffff;
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
