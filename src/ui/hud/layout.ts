import * as THREE from 'three';

/** Pure HUD math (no DOM), so it can be tested. */

export interface ScreenPoint {
  /** CSS pixels from the left edge. */
  x: number;
  /** CSS pixels from the top edge. */
  y: number;
  /** The point is behind the camera (x and y are mirrored then and should not be drawn as is). */
  behind: boolean;
  onScreen: boolean;
}

const tmp = new THREE.Vector3();

/** World point to CSS pixels for a camera whose matrices are current. */
export function projectToScreen(camera: THREE.Camera, world: readonly [number, number, number], width: number, height: number): ScreenPoint {
  tmp.set(world[0], world[1], world[2]);
  // Depth in camera space decides "behind"; project() alone returns a mirrored point there.
  const behind = tmp.clone().applyMatrix4(camera.matrixWorldInverse).z > 0;
  tmp.project(camera);
  const x = (tmp.x * 0.5 + 0.5) * width;
  const y = (-tmp.y * 0.5 + 0.5) * height;
  const onScreen = !behind && x >= 0 && x <= width && y >= 0 && y <= height;
  return { x, y, behind, onScreen };
}

export interface EdgeMarker {
  x: number;
  y: number;
  /** Direction the arrow points, radians (0 is right, positive turns clockwise on screen). */
  angle: number;
  /** True when the point was off screen and the marker sits on the border. */
  clamped: boolean;
}

/**
 * Keeps a marker inside the screen: a point already inside (with `margin`) stays; one outside moves along the ray from
 * the screen centre to the border, with an arrow angle pointing at it. A point behind the camera points away from the
 * mirrored position, so the player turns the right way.
 */
export function clampToEdge(p: ScreenPoint, width: number, height: number, margin: number): EdgeMarker {
  const cx = width / 2;
  const cy = height / 2;
  let dx = p.x - cx;
  let dy = p.y - cy;
  if (p.behind) {
    dx = -dx;
    dy = -dy;
    // Straight behind: pick a side so the arrow is never undefined.
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dx = 1;
  }
  const inside = !p.behind && p.x >= margin && p.x <= width - margin && p.y >= margin && p.y <= height - margin;
  if (inside) return { x: p.x, y: p.y, angle: Math.atan2(dy, dx), clamped: false };
  const hw = Math.max(1, cx - margin);
  const hh = Math.max(1, cy - margin);
  const k = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh, 1e-6);
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx), clamped: true };
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** True when the two rectangles overlap by more than `pad` px on both axes (pad grows `a`, so near misses count). */
export function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return a.x0 - pad < b.x1 && a.x1 + pad > b.x0 && a.y0 - pad < b.y1 && a.y1 + pad > b.y0;
}

/**
 * Screen rectangle of the world marker placed at (x, y): the 36 px icon sits 44 px above the point, the distance label
 * under it (up to about 64 px wide), and an edge marker also carries an arrow reaching 40 px out.
 */
export function markerRect(x: number, y: number, edge: boolean): Rect {
  const r = { x0: x - 34, y0: y - 46, x1: x + 34, y1: y - 4 + 20 };
  if (edge) return { x0: r.x0 - 44, y0: r.y0 - 44, x1: r.x1 + 44, y1: r.y1 + 44 };
  return r;
}

/**
 * The 3D world marker must never draw over a HUD panel (objective panel, prompt, chips, subtitle box): it is faded out
 * (opacity 0) while its rectangle overlaps any of them and shown (1) otherwise. `pad` keeps it a few px clear.
 */
export function markerOpacity(marker: Rect, panels: readonly Rect[], pad = 6): number {
  return panels.some((p) => rectsOverlap(marker, p, pad)) ? 0 : 1;
}

/** Stroke dash for a ring of `radius` px that shows `frac` (0..1) of its circumference. */
export function arcDash(radius: number, frac: number): { dasharray: string; circumference: number } {
  const c = 2 * Math.PI * radius;
  const f = Math.min(1, Math.max(0, frac));
  return { dasharray: `${(c * f).toFixed(2)} ${(c * (1 - f) + 0.01).toFixed(2)}`, circumference: c };
}

/**
 * On screen radius (px) of the noise ring for a noise that carries `meters`. Not true to scale (at a rat's camera
 * distance 1.4 m would fill the screen): a square root curve from the rat's own size (24 px) to a squeak (5 m, 154 px).
 */
export function noiseRingPx(meters: number): number {
  const m = Math.min(5, Math.max(0, meters));
  return 24 + 130 * Math.sqrt(m / 5);
}

/** Exponential decay of the standing noise level: it jumps up to a new step's radius and fades with this half life. */
export function decayNoise(level: number, emitted: number | null, dt: number, halfLifeSec = 0.55): number {
  const next = emitted !== null ? Math.max(level, emitted) : level;
  return next * Math.pow(0.5, dt / halfLifeSec);
}

/**
 * Light gem (STYLE_BIBLE Chapter 1 look sheet): four readable steps from dark navy (hidden in shadow) to bone white (fully lit).
 * `edges` are the light levels (0..1, `systems/light.ts`) where the next step starts.
 */
export const GEM_STEPS: ReadonlyArray<{ name: string; rgb: readonly [number, number, number] }> = [
  { name: 'Hidden', rgb: [26, 70, 120] },
  { name: 'Dim', rgb: [88, 128, 168] },
  { name: 'Lit', rgb: [214, 204, 176] },
  { name: 'Bright', rgb: [250, 246, 232] },
];
export const GEM_EDGES: readonly number[] = [0.25, 0.45, 0.7];

/** Step 0..3 for a light level. With `prev` the level must pass an edge by `margin` to change step (no flicker at an edge). */
export function gemStep(level: number, prev?: number, margin = 0.03): number {
  const raw = GEM_EDGES.filter((e) => level >= e).length;
  if (prev === undefined || prev === raw) return raw;
  if (raw > prev) return level >= (GEM_EDGES[prev] ?? 1) + margin ? raw : prev;
  return level < (GEM_EDGES[prev - 1] ?? 0) - margin ? raw : prev;
}

/** Light gem colour for a light level (the colour of its step). */
export function gemColor(level: number, step: number = gemStep(level)): string {
  const c = (GEM_STEPS[Math.min(GEM_STEPS.length - 1, Math.max(0, step))] ?? GEM_STEPS[0]!).rgb;
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

export const formatClock = (sec: number): string => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Perimeter of the border rectangle inset by `margin`, clockwise from the top left corner (px). */
export const borderLength = (w: number, h: number, margin: number): number => 2 * (Math.max(1, w - 2 * margin) + Math.max(1, h - 2 * margin));

/** Point at distance `s` along the border rectangle inset by `margin` (clockwise from the top left corner, wraps). */
export function borderPoint(s: number, w: number, h: number, margin: number): { x: number; y: number } {
  const iw = Math.max(1, w - 2 * margin);
  const ih = Math.max(1, h - 2 * margin);
  const per = 2 * (iw + ih);
  let t = ((s % per) + per) % per;
  if (t < iw) return { x: margin + t, y: margin };
  t -= iw;
  if (t < ih) return { x: margin + iw, y: margin + t };
  t -= ih;
  if (t < iw) return { x: margin + iw - t, y: margin + ih };
  t -= iw;
  return { x: margin, y: margin + ih - t };
}

/** Distance along the border of the point nearest to (x, y). */
export function borderParam(x: number, y: number, w: number, h: number, margin: number): number {
  const iw = Math.max(1, w - 2 * margin);
  const ih = Math.max(1, h - 2 * margin);
  const cx = Math.min(iw, Math.max(0, x - margin));
  const cy = Math.min(ih, Math.max(0, y - margin));
  const dTop = cy;
  const dBottom = ih - cy;
  const dLeft = cx;
  const dRight = iw - cx;
  const m = Math.min(dTop, dBottom, dLeft, dRight);
  if (m === dTop) return cx;
  if (m === dRight) return iw + cy;
  if (m === dBottom) return iw + ih + (iw - cx);
  return 2 * iw + ih + (ih - cy);
}

/**
 * An edge marker that overlaps a HUD panel slides along the screen border to the nearest spot where its rectangle is
 * clear of every panel, instead of vanishing (its arrow keeps pointing at the target). Searches both ways from the
 * marker's own position in `step` px steps. Returns the new position, `moved` false when it was already clear, or null
 * when the whole border is covered.
 */
export function slideAlongBorder(
  at: { x: number; y: number },
  panels: readonly Rect[],
  w: number,
  h: number,
  margin: number,
  o: { step?: number; pad?: number } = {},
): { x: number; y: number; moved: boolean } | null {
  const step = o.step ?? 8;
  const pad = o.pad ?? 6;
  const free = (p: { x: number; y: number }): boolean => markerOpacity(markerRect(p.x, p.y, true), panels, pad) === 1;
  if (free(at)) return { x: at.x, y: at.y, moved: false };
  const per = borderLength(w, h, margin);
  const s0 = borderParam(at.x, at.y, w, h, margin);
  for (let k = 1; k * step <= per / 2 + step; k++) {
    for (const dir of [1, -1]) {
      const p = borderPoint(s0 + dir * k * step, w, h, margin);
      if (free(p)) return { x: p.x, y: p.y, moved: true };
    }
  }
  return null;
}
