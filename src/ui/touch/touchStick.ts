/**
 * P7-007: the floating move stick, as pure math. The stick appears where the thumb lands on the left half; the knob
 * follows the thumb up to the base's rim (radius R). Pushed past SPRINT_AT x R it also holds Sprint (one finger only, the
 * input rule: no chords). Past FOLLOW_AT x R the base slides after the thumb, so a long drag never runs away from it.
 */
export const STICK = {
  /** Base radius in CSS px at the reference unit (scaled with the button unit). */
  radius: 58,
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
