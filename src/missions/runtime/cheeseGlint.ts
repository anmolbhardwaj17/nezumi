import type { Vec3Tuple } from '../../core/events';

/**
 * P6-006 the hidden cheese glint's rule (pure, no three): a wedge twinkles while the rat is within `range` of it with a
 * clear line to it, and fades out otherwise. Render only: nothing here reaches the stealth model, the gem, the bake or the
 * objectives (the rule is about collectibles, Anmol's no Whisker Sense rule is about stealth reading: decisions.md
 * 2026-10-31). The sprite is `src/missions/cheeseVisual.ts`.
 */
export const GLINT = {
  /** Rat's feet to the wedge (m). */
  range: 3,
  /** Height of the line's ends over the feet and the wedge (m): the rat's eyes, just above the wedge. */
  eye: 0.09,
  aim: 0.05,
  /** The line is cast this often while the rat is in range (s of sim): at most 3 rays, 5 times a second. */
  checkEvery: 0.2,
  fadeIn: 0.3,
  fadeOut: 0.2,
} as const;

export interface GlintState {
  dist: number;
  /** The last line cast was clear (false out of range: no ray is cast there). */
  clear: boolean;
  on: boolean;
  /** 0 hidden to 1 full. */
  amount: number;
}

export const newGlint = (): GlintState => ({ dist: Infinity, clear: false, on: false, amount: 0 });

/** One step of a wedge's glint. `check`: cast the line on this step. `lineClear`: nothing solid between two points. */
export function stepGlint(s: GlintState, feet: Vec3Tuple, pos: Vec3Tuple, dt: number, check: boolean, lineClear: (a: Vec3Tuple, b: Vec3Tuple) => boolean): void {
  s.dist = Math.hypot(pos[0] - feet[0], pos[1] - feet[1], pos[2] - feet[2]);
  if (s.dist > GLINT.range) s.clear = false;
  else if (check) s.clear = lineClear([feet[0], feet[1] + GLINT.eye, feet[2]], [pos[0], pos[1] + GLINT.aim, pos[2]]);
  s.on = s.dist <= GLINT.range && s.clear;
  s.amount = s.on ? Math.min(1, s.amount + dt / GLINT.fadeIn) : Math.max(0, s.amount - dt / GLINT.fadeOut);
}
