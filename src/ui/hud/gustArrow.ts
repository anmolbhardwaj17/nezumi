/**
 * P6-023 the typhoon gust's edge arrow: in the warning and the push, `icon_wind_gust` sits on the screen edge the wind comes
 * from, with an arrow along the wind, so the player sees the warning and which way to brace (GAME.md "Chapter 5 systems").
 *
 * Pure: the HUD gives the wind and the camera's heading (world x z) and gets the spot on the border and the arrow's angle.
 */
export const GUST_ARROW = {
  /** Distance of the marker's centre from the screen's border (CSS px): the head 56 px out stays on screen. */
  margin: 64,
  /** The icon's size (CSS px). */
  icon: 48,
} as const;

export interface GustArrowSpot {
  x: number;
  y: number;
  /** The arrow's screen angle (rad, 0 along +x, y down): where the wind blows on screen. */
  angle: number;
}

/** The wind (world x z) on the screen: + x right, + y down. Away from the camera is up the screen. */
export function windOnScreen(dir: readonly [number, number], heading: readonly [number, number]): [number, number] {
  const l = Math.hypot(heading[0], heading[1]) || 1;
  const fx = heading[0] / l;
  const fz = heading[1] / l;
  const right: [number, number] = [-fz, fx];
  const sx = dir[0] * right[0] + dir[1] * right[1];
  const sy = -(dir[0] * fx + dir[1] * fz);
  const n = Math.hypot(sx, sy);
  // A wind straight up or down the view keeps its sign; none at all (never given) reads as from the left.
  return n > 1e-6 ? [sx / n, sy / n] : [1, 0];
}

/** Where the marker goes for a wind on a screen of w by h: on the inset border, upwind of the centre. */
export function gustArrowAt(dir: readonly [number, number], heading: readonly [number, number], w: number, h: number): GustArrowSpot {
  const [sx, sy] = windOnScreen(dir, heading);
  const cx = w / 2;
  const cy = h / 2;
  const hw = Math.max(1, cx - GUST_ARROW.margin);
  const hh = Math.max(1, cy - GUST_ARROW.margin);
  const k = 1 / Math.max(Math.abs(sx) / hw, Math.abs(sy) / hh);
  return { x: cx - sx * k, y: cy - sy * k, angle: Math.atan2(sy, sx) };
}
