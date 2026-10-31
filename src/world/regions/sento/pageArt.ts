/**
 * P4-030: Mori's notebook page as drawn on a canvas (the sento's delicate page, M26): faint ruled lines, a pencil sketch of the
 * evidence room (a box of shelves with a door gap), a big S circled twice, and the four digit evidence room code across the
 * bottom (the save's `codes.evidence_room`, written on by the mission through the region's staging). Digits and the S are
 * stroked from a small built in hand (no font: the same look in every browser, and no Japanese anywhere).
 *
 * Canvas space: x right, y down, `PAGE_PX` wide by `PAGE_PY` tall, the page's long side down (its top is the notebook's spine
 * side). The left half holds the first two digits and the right half the last two, so the torn halves still read.
 */
export const PAGE_PX = 300;
export const PAGE_PY = 400;

type Stroke = ReadonlyArray<readonly [number, number]>;
type Glyph = { strokes: Stroke[]; rings?: Array<readonly [number, number, number, number]> };

/** Digit and S strokes in a unit box (x 0 to 1 right, y 0 to 1 down); `rings` are ellipses (cx, cy, rx, ry). */
const GLYPHS: Record<string, Glyph> = {
  '0': { strokes: [], rings: [[0.5, 0.5, 0.36, 0.5]] },
  '1': { strokes: [[[0.28, 0.24], [0.56, 0.0], [0.56, 1.0]]] },
  '2': { strokes: [[[0.12, 0.24], [0.28, 0.05], [0.55, 0.0], [0.82, 0.14], [0.84, 0.38], [0.6, 0.62], [0.12, 1.0], [0.9, 1.0]]] },
  '3': { strokes: [[[0.14, 0.1], [0.48, 0.0], [0.8, 0.14], [0.78, 0.38], [0.44, 0.5], [0.84, 0.62], [0.86, 0.86], [0.52, 1.0], [0.12, 0.9]]] },
  '4': { strokes: [[[0.66, 1.0], [0.66, 0.0], [0.08, 0.68], [0.94, 0.68]]] },
  '5': { strokes: [[[0.86, 0.0], [0.22, 0.0], [0.16, 0.44], [0.54, 0.36], [0.86, 0.54], [0.86, 0.84], [0.52, 1.0], [0.12, 0.9]]] },
  '6': { strokes: [[[0.8, 0.06], [0.46, 0.0], [0.18, 0.3], [0.12, 0.7], [0.3, 0.98], [0.66, 0.98], [0.86, 0.75], [0.76, 0.5], [0.44, 0.44], [0.14, 0.62]]] },
  '7': { strokes: [[[0.08, 0.0], [0.92, 0.0], [0.38, 1.0]], [[0.3, 0.52], [0.76, 0.52]]] },
  '8': { strokes: [], rings: [[0.5, 0.25, 0.28, 0.25], [0.5, 0.73, 0.34, 0.27]] },
  // P5-018: the tail curls back left at the foot (a straight tail read as a 'p' on the keypad's plates at a grazing angle).
  '9': { strokes: [[[0.86, 0.38], [0.56, 0.52], [0.2, 0.42], [0.16, 0.14], [0.5, 0.0], [0.82, 0.14], [0.86, 0.38], [0.8, 0.8], [0.58, 0.99], [0.22, 0.93]]] },
  // P5-015: the keypad's two non digit plates.
  '*': { strokes: [[[0.5, 0.18], [0.5, 0.82]], [[0.2, 0.34], [0.8, 0.66]], [[0.2, 0.66], [0.8, 0.34]]] },
  '#': { strokes: [[[0.38, 0.06], [0.3, 0.94]], [[0.7, 0.06], [0.62, 0.94]], [[0.12, 0.34], [0.9, 0.34]], [[0.1, 0.66], [0.88, 0.66]]] },
  S: { strokes: [[[0.86, 0.14], [0.62, 0.0], [0.26, 0.04], [0.14, 0.24], [0.38, 0.44], [0.8, 0.58], [0.88, 0.84], [0.62, 1.0], [0.22, 0.96], [0.08, 0.84]]] },
};

/** A smooth pencil line through the points (quadratic curves through the midpoints). */
function strokeSmooth(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>): void {
  const first = pts[0];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  if (pts.length === 2) {
    const b = pts[1] as readonly [number, number];
    ctx.lineTo(b[0], b[1]);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i] as readonly [number, number];
      const q = pts[i + 1] as readonly [number, number];
      const last = i === pts.length - 2;
      ctx.quadraticCurveTo(p[0], p[1], last ? q[0] : (p[0] + q[0]) / 2, last ? q[1] : (p[1] + q[1]) / 2);
    }
  }
  ctx.stroke();
}

/** Draws one glyph into the box (x, y, w, h), its strokes leaning `slant` (a hand's forward lean). P5-015: the keypad's plates use it too. */
export function drawGlyph(ctx: CanvasRenderingContext2D, ch: string, x: number, y: number, w: number, h: number, slant = 0.12): void {
  const g = GLYPHS[ch];
  if (!g) return;
  const at = (u: number, v: number): [number, number] => [x + u * w + (1 - v) * slant * w, y + v * h];
  for (const s of g.strokes) strokeSmooth(ctx, s.map(([u, v]) => at(u, v)));
  for (const [cx, cy, rx, ry] of g.rings ?? []) {
    const [px, py] = at(cx, cy);
    ctx.beginPath();
    ctx.ellipse(px, py, rx * w, ry * h, -slant * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Valid codes are four digits; anything else draws the page without them (a region shown outside M26). */
export const pageCodeOk = (code: string | null | undefined): code is string => typeof code === 'string' && /^\d{4}$/.test(code);

/** Paints the whole page onto `ctx` (a `PAGE_PX` by `PAGE_PY` canvas). */
export function drawMoriPage(ctx: CanvasRenderingContext2D, code: string | null): void {
  const W = PAGE_PX;
  const H = PAGE_PY;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  // Paper: a warm off white, a little darker toward the spine (top) and the edges.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#d6ccb2');
  g.addColorStop(0.12, '#e6ddc4');
  g.addColorStop(1, '#e2d8bf');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Ruled lines and the margin.
  ctx.strokeStyle = 'rgba(80, 110, 150, 0.32)';
  ctx.lineWidth = 2;
  for (let yy = 40; yy < H - 8; yy += 26) {
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(W, yy);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(170, 70, 60, 0.35)';
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(22, H);
  ctx.stroke();
  // Pencil: the evidence room drawn small (walls, a door gap, two rows of shelves, a cross where it is).
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#3a342e';
  ctx.lineWidth = 4;
  strokeSmooth(ctx, [[36, 30], [36, 150], [128, 150]]);
  strokeSmooth(ctx, [[150, 150], [170, 150], [170, 30], [36, 30]]);
  ctx.lineWidth = 3;
  for (const yy of [62, 96]) strokeSmooth(ctx, [[52, yy], [150, yy]]);
  for (let xx = 60; xx < 150; xx += 18) strokeSmooth(ctx, [[xx, 64], [xx, 92]]);
  ctx.lineWidth = 4;
  strokeSmooth(ctx, [[96, 112], [122, 136]]);
  strokeSmooth(ctx, [[122, 112], [96, 136]]);
  // A big S, circled twice.
  ctx.lineWidth = 7;
  drawGlyph(ctx, 'S', 204, 46, 52, 92, 0.08);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(232, 92, 56, 66, 0.12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(234, 90, 62, 72, -0.1, 0.3, Math.PI * 2 + 0.1);
  ctx.stroke();
  // The code: four digits across the bottom, two in each half; a line under them.
  if (pageCodeOk(code)) {
    ctx.strokeStyle = '#26221f';
    ctx.lineWidth = 9;
    const xs = [30, 90, 166, 226];
    for (let i = 0; i < 4; i++) drawGlyph(ctx, code.charAt(i), xs[i] as number, 236, 48, 92);
    ctx.lineWidth = 4;
    strokeSmooth(ctx, [[28, 352], [150, 356], [276, 350]]);
  }
  ctx.restore();
}
