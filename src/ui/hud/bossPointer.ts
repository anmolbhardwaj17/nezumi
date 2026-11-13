/**
 * P5-098 the boss's off screen pointer: while Gonzo is out of the frame in his fight (the boss camera swings to him, but a
 * phase 2 summons or a charge from behind can leave him off screen for a moment) a small lantern red arrow on the screen
 * edge points toward him, so a first time player never loses him.
 *
 * Pure: the HUD projects his centre (the same point as the boss camera's probe) and asks this module where the pointer
 * goes. Shown once the centre leaves the screen (or is behind the lens); hidden again once it is back inside by
 * `BOSS_POINTER.hideIn` px (no flicker at the edge).
 */
import { clampToEdge, type EdgeMarker, type ScreenPoint } from './layout';

export const BOSS_POINTER = {
  /** Distance of the pointer's centre from the screen's border (CSS px): the name pill and the arrow 42 px out stay on screen. */
  margin: 62,
  /** Once shown, it hides only when his centre is this far inside the screen (CSS px). */
  hideIn: 16,
  /** His centre over his feet, m at scale 1 (the probe's `bossCamProbe` point). */
  centreY: 0.06,
} as const;

/** Off the screen now? `wasShown` keeps it up until the centre is `hideIn` px inside (hysteresis). */
export function bossOffScreen(p: ScreenPoint, w: number, h: number, wasShown: boolean): boolean {
  if (p.behind) return true;
  const m = wasShown ? BOSS_POINTER.hideIn : 0;
  return p.x < m || p.x > w - m || p.y < m || p.y > h - m;
}

/** Where the pointer goes (on the border, the arrow's angle toward him), or null while he is in frame. */
/** `k` is the HUD scale (P7-251): the pointer grows with it, so its margin does too. */
export function bossPointerAt(p: ScreenPoint, w: number, h: number, wasShown: boolean, k = 1): EdgeMarker | null {
  if (!bossOffScreen(p, w, h, wasShown)) return null;
  const e = clampToEdge(p, w, h, BOSS_POINTER.margin * k);
  // A centre just inside the margin but off screen by the hysteresis: still on the border, still pointing out.
  return { ...e, clamped: true };
}
