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
export function markerRect(x: number, y: number, edge: boolean, themed = false, k = 1): Rect {
  // P7-214: a step's own icon is 52 px (the plain marker 36): 16 px more above the spot.
  // P7-251: the marker scales about the spot it points at (CSS `scale: var(--hud-k)`), so every offset grows by k.
  const r = { x0: x - 34 * k, y0: y - (themed ? 62 : 46) * k, x1: x + 34 * k, y1: y + 16 * k };
  if (edge) return { x0: r.x0 - 44 * k, y0: r.y0 - 44 * k, x1: r.x1 + 44 * k, y1: r.y1 + 44 * k };
  return r;
}

/** P7-335: the compact HUD scales (phone, tablet); see the P7-335 block at the end of styles.css. */
export const HUD_K_PHONE = 0.74;
export const HUD_K_TABLET = 0.86;

/** P7-335: a phone sized window (the `(max-width: 640px), (max-height: 500px)` query), any pointer. */
export function isPhoneHud(w: number, h: number): boolean {
  return w <= 640 || h <= 500;
}

/**
 * P7-251: the HUD scale for a screen (mirrors the `--hud-k` media queries at the end of styles.css): 1.25 from 1600 by 900,
 * 1.5 from 2200 by 1200, else 1. JS boxes of the world parts (prompt pill, markers, squeak) grow by this. P7-335: a phone
 * (640 wide or 500 tall or less) 0.74; a tablet (a coarse pointer under 1600 wide, or any window under 1024 wide) 0.86.
 */
export function hudScaleFor(w: number, h: number, coarse = false): number {
  return hudBaseScale(w, h, coarse) * textK;
}

/** The screen's own HUD scale, before the text size (`--hud-base` in styles.css). */
function hudBaseScale(w: number, h: number, coarse: boolean): number {
  if (isPhoneHud(w, h)) return HUD_K_PHONE;
  if ((coarse && w < 1600) || w < 1024) return HUD_K_TABLET;
  if (w >= 2200 && h >= 1200) return 1.5;
  if (w >= 1600 && h >= 900) return 1.25;
  return 1;
}

/** P7-196: the UI text size as a factor (1, 1.25, 1.5; `--ui-text-k`), set from the Text size setting by applySettings. */
let textK = 1;
export function setHudTextScale(k: number): void {
  textK = Number.isFinite(k) && k > 0 ? k : 1;
}
export function hudTextScale(): number {
  return textK;
}

/**
 * The checkpoint save mark's scale (drawn about its top left corner): the compact HUD's scale on a phone or tablet
 * (P7-335), else only the text size (P7-196; big screens never grew it, P7-013).
 */
export function saveMarkScale(w: number, h: number, coarse = false): number {
  const base = hudBaseScale(w, h, coarse);
  return base < 1 ? base * textK : textK;
}

/**
 * P7-347: how far left (px, zero or negative) a right-anchored box must move to clear the touch buttons under it. Each blocker
 * that overlaps the box (with `gap`) pushes it left of that blocker; a few passes catch a second button beyond the first.
 * Gives up (0) when the box would leave `minX`: the caller then keeps its own place and the verify scenarios flag it.
 */
export function clearLeftOf(box: Rect, blockers: readonly Rect[], gap = 8, minX = 0): number {
  let dx = 0;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const b of blockers) {
      const x0 = box.x0 + dx;
      const x1 = box.x1 + dx;
      if (x1 + gap <= b.x0 || x0 - gap >= b.x1 || box.y1 + gap <= b.y0 || box.y0 - gap >= b.y1) continue;
      dx = b.x0 - gap - box.x1;
      moved = true;
    }
    if (!moved) break;
  }
  return box.x0 + dx < minX ? 0 : dx;
}

/** P5-041: the objective marker steps aside within this distance of its target (3D, m): the prompt takes over there. */
export const MARKER_HOLD_M = 0.3;

/**
 * P5-041: the distance from the rat's feet to the marker's target in 3D (height included), so a rat on the floor or the range top
 * under a shelf still sees the marker on a scrap up on the shelf; it hides only when the rat is really at the target.
 */
export function markerDistance(feet: readonly number[], target: readonly number[]): number {
  return Math.hypot((target[0] ?? 0) - (feet[0] ?? 0), (target[1] ?? 0) - (feet[1] ?? 0), (target[2] ?? 0) - (feet[2] ?? 0));
}

/**
 * The 3D world marker must never draw over a HUD panel (objective panel, prompt, chips, subtitle box): it is faded out
 * (opacity 0) while its rectangle overlaps any of them and shown (1) otherwise. `pad` keeps it a few px clear.
 */
export function markerOpacity(marker: Rect, panels: readonly Rect[], pad = 6): number {
  return panels.some((p) => rectsOverlap(marker, p, pad)) ? 0 : 1;
}

// ---- HUD off the rat (P2-115) ----------------------------------------------------------------------------------------

/** A HUD element's screen rectangle, by name (`tracker`, `prompt`, `eye:cook` ...), for the rat overlap check. */
export interface HudItemRect {
  name: string;
  rect: Rect;
}

/** Rectangle of a box `bw` x `bh` px centred at (cx, cy). */
export const rectAt = (cx: number, cy: number, bw: number, bh: number): Rect => ({ x0: cx - bw / 2, y0: cy - bh / 2, x1: cx + bw / 2, y1: cy + bh / 2 });

/**
 * The rule of P2-115: no HUD element may cover the rat. Returns the names of the items whose rectangle overlaps the rat's
 * projected screen box (`rat`, from its skinned body, tail excluded) by more than `pad` px (pad 0: touching edges do not
 * count). An empty list means the rat is clear. Verify runs this on every shot and the hud_off_rat scenario on every frame.
 */
export function ratOverlaps(rat: Rect | null, items: readonly HudItemRect[], pad = 0): string[] {
  if (!rat) return [];
  return items.filter((it) => it.rect.x1 - it.rect.x0 > 0 && it.rect.y1 - it.rect.y0 > 0 && it.rect.x0 < rat.x1 - pad && it.rect.x1 > rat.x0 + pad && it.rect.y0 < rat.y1 - pad && it.rect.y1 > rat.y0 + pad).map((it) => it.name);
}

export type RatSide = 'left' | 'right';

/**
 * The side of the rat a widget goes on: the one away from the screen's vertical centre line (a rat left of the middle
 * gets it on its left, where there is more room to the edge of the view the camera leaves). `hyst` (fraction of the width)
 * keeps the previous side while the rat sits near the middle, so the widget does not jump from side to side.
 */
export function awaySide(rat: Rect, w: number, prev: RatSide, hyst = 0.06): RatSide {
  const off = ((rat.x0 + rat.x1) / 2 - w / 2) / Math.max(1, w);
  if (off < -hyst) return 'left';
  if (off > hyst) return 'right';
  return prev;
}

/**
 * Centre of a `bw` x `bh` widget placed beside the rat box on `side`, `gap` px off its edge, level with the upper part of
 * the body and clamped inside the screen (`margin`). When the clamp pushes it back onto the rat, the other side is tried,
 * then the space above the rat, then below. Returns the centre and the side it ended on (`above`/`below` for the fallbacks).
 */
export function besideRat(rat: Rect, bw: number, bh: number, w: number, h: number, side: RatSide, gap = 10, margin = 12): { x: number; y: number; side: RatSide | 'above' | 'below' } {
  const clampX = (x: number): number => Math.min(w - margin - bw / 2, Math.max(margin + bw / 2, x));
  const clampY = (y: number): number => Math.min(h - margin - bh / 2, Math.max(margin + bh / 2, y));
  const midY = clampY(rat.y0 + (rat.y1 - rat.y0) * 0.4);
  const at = (s: RatSide): { x: number; y: number } => ({ x: clampX(s === 'left' ? rat.x0 - gap - bw / 2 : rat.x1 + gap + bw / 2), y: midY });
  const clear = (p: { x: number; y: number }): boolean => ratOverlaps(rat, [{ name: 'w', rect: rectAt(p.x, p.y, bw, bh) }]).length === 0;
  for (const s of [side, side === 'left' ? 'right' : 'left'] as RatSide[]) {
    const p = at(s);
    if (clear(p)) return { ...p, side: s };
  }
  const cx = clampX((rat.x0 + rat.x1) / 2);
  const above = { x: cx, y: clampY(rat.y0 - gap - bh / 2) };
  if (clear(above)) return { ...above, side: 'above' };
  return { x: cx, y: clampY(rat.y1 + gap + bh / 2), side: 'below' };
}

/**
 * P3-006: centre of the health pips row (`pw` x `ph`) next to the stamina gauge's slot (`slot`, a `size` px square from
 * `besideRat`): under it with the edges toward the rat lined up, above it when the screen bottom or the rat is in the way,
 * else beside the rat on its own. The slot is used even while the gauge is hidden, so the pips never jump when it shows.
 */
export function pipsBeside(rat: Rect, slot: { x: number; y: number; side: RatSide | 'above' | 'below' }, size: number, pw: number, ph: number, w: number, h: number, gap = 4, margin = 12): { x: number; y: number } {
  let x = slot.x;
  if (slot.side === 'right') x = slot.x - size / 2 + pw / 2;
  else if (slot.side === 'left') x = slot.x + size / 2 - pw / 2;
  x = Math.min(w - margin - pw / 2, Math.max(margin + pw / 2, x));
  const fits = (y: number): boolean => y - ph / 2 >= margin && y + ph / 2 <= h - margin && ratOverlaps(rat, [{ name: 'p', rect: rectAt(x, y, pw, ph) }]).length === 0;
  const below = slot.y + size / 2 + gap + ph / 2;
  if (fits(below)) return { x, y: below };
  const above = slot.y - size / 2 - gap - ph / 2;
  if (fits(above)) return { x, y: above };
  const own = besideRat(rat, pw, ph, w, h, slot.side === 'left' ? 'left' : 'right', 10, margin);
  return { x: own.x, y: own.y };
}

/**
 * Moves a rectangle along `dir` (screen px, any length) in `step` px steps until it is clear of the rat box, at most `max`
 * px. Returns the offset to add (0, 0 when it was already clear; the last tried offset when it never clears).
 */
export function pushClear(rect: Rect, rat: Rect | null, dir: { x: number; y: number }, step = 6, max = 420): { dx: number; dy: number } {
  if (!rat) return { dx: 0, dy: 0 };
  const len = Math.hypot(dir.x, dir.y) || 1;
  const ux = dir.x / len;
  const uy = dir.y / len;
  for (let s = 0; s <= max; s += step) {
    const r = { x0: rect.x0 + ux * s, y0: rect.y0 + uy * s, x1: rect.x1 + ux * s, y1: rect.y1 + uy * s };
    if (ratOverlaps(rat, [{ name: 'r', rect: r }]).length === 0) return { dx: ux * s, dy: uy * s };
  }
  return { dx: ux * max, dy: uy * max };
}

/**
 * P4-080: a prompt pill (its bottom centre `gap` px above the point (x, y), `pw` by `ph` px) moved off the HUD panels it
 * touches (the objective card, the toast, the rat): to the nearest spot just right of, left of, below or above one of them
 * that is clear of all of them (with `pad`) and inside the screen (`margin`). Unchanged when already clear or when no such
 * spot exists. An edge prompt for a hook over the frame's top must never cover the tracker's text (gate_m18_cp_part1).
 */
export function pillClear(at: { x: number; y: number }, pw: number, ph: number, panels: readonly Rect[], w: number, h: number, o: { gap?: number; pad?: number; margin?: number } = {}): { x: number; y: number } {
  const gap = o.gap ?? 6;
  const pad = o.pad ?? 6;
  const margin = o.margin ?? 8;
  const rect = (x: number, y: number): Rect => ({ x0: x - pw / 2, y0: y - gap - ph, x1: x + pw / 2, y1: y - gap });
  const clear = (x: number, y: number): boolean => {
    const r = rect(x, y);
    if (r.x0 < margin || r.x1 > w - margin || r.y0 < margin || r.y1 > h - margin) return false;
    return !panels.some((p) => rectsOverlap(r, p, pad));
  };
  const hits = panels.filter((p) => rectsOverlap(rect(at.x, at.y), p, pad));
  if (hits.length === 0) return at;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const p of hits) {
    const cands = [
      { x: p.x1 + pad + 1 + pw / 2, y: at.y },
      { x: p.x0 - pad - 1 - pw / 2, y: at.y },
      { x: at.x, y: p.y1 + pad + 1 + gap + ph },
      { x: at.x, y: p.y0 - pad - 1 },
    ];
    for (const c of cands) {
      const d = Math.hypot(c.x - at.x, c.y - at.y);
      if (d < bestD && clear(c.x, c.y)) {
        best = c;
        bestD = d;
      }
    }
  }
  return best ?? at;
}

/**
 * Noise ring radius on the floor in meters for a noise that carries `meters` (P2-115: the ring is a depth tested decal under
 * the rat, so it never draws over the body). Not true to scale (a 1.4 m step would fill the view): it starts at the edge of
 * the rat's own footprint (0.1 m, the body is about 0.2 m long) and grows with the square root to 0.2 m for a squeak (5 m).
 */
export function noiseRingMeters(meters: number): number {
  const m = Math.min(5, Math.max(0, meters));
  return 0.1 + 0.1 * Math.sqrt(m / 5);
}

/** Stroke dash for a ring of `radius` px that shows `frac` (0..1) of its circumference. */
export function arcDash(radius: number, frac: number): { dasharray: string; circumference: number } {
  const c = 2 * Math.PI * radius;
  const f = Math.min(1, Math.max(0, frac));
  return { dasharray: `${(c * f).toFixed(2)} ${(c * (1 - f) + 0.01).toFixed(2)}`, circumference: c };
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
  { name: 'Dark', rgb: [26, 70, 120] },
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
  o: { step?: number; pad?: number; k?: number } = {},
): { x: number; y: number; moved: boolean } | null {
  const step = o.step ?? 8;
  const pad = o.pad ?? 6;
  const free = (p: { x: number; y: number }): boolean => markerOpacity(markerRect(p.x, p.y, true, false, o.k ?? 1), panels, pad) === 1;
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

/**
 * P7-196: where the toast goes when the step card (`card`) runs under it (a big text size, a narrow window): `null` when they are
 * apart; else moved right so it starts `gap` px right of the card (`dx`, px), when it then stays `edge` px inside the window and
 * clear of `keepOff` (the status chips); else under the card (`top`, px).
 */
export function toastPlace(toast: Rect, card: Rect, w: number, keepOff: readonly Rect[] = [], gap = 10, edge = 16): { dx: number } | { top: number } | null {
  if (!rectsOverlap(toast, card, gap - 2)) return null;
  const dx = card.x1 + gap - toast.x0;
  const moved = { x0: toast.x0 + dx, y0: toast.y0, x1: toast.x1 + dx, y1: toast.y1 };
  if (moved.x1 <= w - edge && !keepOff.some((k) => rectsOverlap(moved, k, 4))) return { dx };
  return { top: card.y1 + gap };
}
