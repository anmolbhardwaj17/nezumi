/**
 * P7-007: the floating move stick, as pure math. The stick appears where the thumb lands on the left half; the knob
 * follows the thumb up to the base's rim (radius R). Pushed past SPRINT_AT x R it also holds Sprint (one finger only, the
 * input rule: no chords). Past FOLLOW_AT x R the base slides after the thumb, so a long drag never runs away from it.
 */
export const STICK = {
  /** Base radius in CSS px at the reference unit (scaled with the button unit). */
  radius: 58,
  /** P7-336: the knob's travel is sized to a thumb, not the screen: never under or over these (CSS px). */
  travelMin: 50,
  travelMax: 60,
  /** Deflections under this (of R) read as 0, so a resting thumb does not creep. */
  deadzone: 0.12,
  /** The thumb this far out (of R) holds Sprint. */
  sprintAt: 1.25,
  /** The base follows a thumb beyond this (of R). */
  followAt: 1.6,
} as const;

export interface StickState {
  /** Where the base sits (CSS px). */
  ox: number;
  oy: number;
  /** The thumb (CSS px). */
  tx: number;
  ty: number;
}

export interface StickOut {
  /** Move axis, -1..1 each, y +1 forward (screen up). Length clamped to 1. */
  x: number;
  y: number;
  sprint: boolean;
  /** The knob's offset from the base in px (drawn), at most R. */
  kx: number;
  ky: number;
}

export function stickBegin(x: number, y: number): StickState {
  return { ox: x, oy: y, tx: x, ty: y };
}

/** Moves the thumb; returns the new state (the base may have followed). */
export function stickMove(s: StickState, x: number, y: number, r: number = STICK.radius): StickState {
  let { ox, oy } = s;
  const dx = x - ox;
  const dy = y - oy;
  const d = Math.hypot(dx, dy);
  const max = STICK.followAt * r;
  if (d > max) {
    const k = (d - max) / d;
    ox += dx * k;
    oy += dy * k;
  }
  return { ox, oy, tx: x, ty: y };
}

export function stickOutput(s: StickState, r: number = STICK.radius): StickOut {
  const dx = s.tx - s.ox;
  const dy = s.ty - s.oy;
  const d = Math.hypot(dx, dy);
  if (d === 0) return { x: 0, y: 0, sprint: false, kx: 0, ky: 0 };
  const k = Math.min(1, d / r);
  const ux = dx / d;
  const uy = dy / d;
  const kx = ux * k * r;
  const ky = uy * k * r;
  if (k <= STICK.deadzone) return { x: 0, y: 0, sprint: false, kx, ky };
  const m = (k - STICK.deadzone) / (1 - STICK.deadzone);
  // + 0 turns -0 into 0.
  return { x: ux * m + 0, y: -uy * m + 0, sprint: d >= STICK.sprintAt * r, kx, ky };
}

/** P7-336: the knob travel (px) for a button unit: 58 px at the 60 px reference unit, kept within a thumb's 50 to 60 px. */
export function stickTravel(unit: number): number {
  return Math.max(STICK.travelMin, Math.min(STICK.travelMax, (STICK.radius * unit) / 60));
}

/**
 * P7-336 (Anmol: the stick was too sensitive, every small push ran at full walk): the depth of the push (0 to 1 past the
 * 12% dead zone, `stickOutput`'s length) maps onto the keyboard's gaits. Under half depth the rat sneaks (the sneak gait at
 * half to full sneak speed; `creep` asks the overlay to hold Sneak), from half depth it walks, easing from sneak speed up to
 * the full walk at 0.9 depth; only a thumb past the rim (`sprintAt`) runs. `sneakFrac` is sneak over walk speed, so the walk
 * band starts at the sneak band's top speed. `canCreep` false (a climb, a fight, the Toggle sneak setting): the low band only
 * slows the walk to the same speeds. `sneakOn` (the Sneak button is on): every depth is the sneak gait, full speed from half.
 * Returns the move axis length (of the gait's top speed) and whether to creep.
 */
export const GAIT = { sneakBand: 0.5, walkFull: 0.9 } as const;
export function touchGait(depth: number, o: { sneakFrac: number; canCreep: boolean; sneakOn: boolean }): { mag: number; creep: boolean } {
  const d = Math.max(0, Math.min(1, depth));
  if (d <= 0) return { mag: 0, creep: false };
  const low = d < GAIT.sneakBand;
  // Half to full sneak speed across the low band.
  const sneakK = Math.min(1, 0.5 + d / (2 * GAIT.sneakBand));
  if (o.sneakOn) return { mag: sneakK, creep: false };
  if (low) return o.canCreep ? { mag: sneakK, creep: true } : { mag: sneakK * o.sneakFrac, creep: false };
  const t = Math.min(1, (d - GAIT.sneakBand) / (GAIT.walkFull - GAIT.sneakBand));
  const ease = t * t * (3 - 2 * t);
  return { mag: o.sneakFrac + (1 - o.sneakFrac) * ease, creep: false };
}
