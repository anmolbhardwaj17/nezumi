import type { Vec3Tuple } from '../../core/events';
import type { AiState } from './brain';
import type { DetectionState } from './detection';

/**
 * P3-010 CCTV camera rules (GAME.md "Chapter 2 systems"), pure. The actor is `cctvCamera.ts`, the drawn camera `cctvModel.ts`.
 *
 * A fixed wall camera pans +-45 degrees about its base heading every 8 s (a full cycle: one end, the other, back), easing
 * in and out of each end and resting there for `dwell` s, so a player can count the sweep. It sees with a 30 degree cone
 * 4 m long under the human light and occlusion rules and its own gaze band (`GAZE_BAND.cctv`), and fills the shared
 * detection meter. Once the meter moves (suspicious or more) the servo stops sweeping and turns toward where it saw the rat
 * (`trackLimit` past the sweep ends at most); calm again it picks the sweep up where it left it. On alert it calls the
 * nearest human to the spot. Gnawing its cable (2.5 s) turns it off for good: LED dark, no cone, no eye.
 */
export const CCTV = {
  /** Sweep amplitude each side of the base heading (degrees) and the time of one full cycle (s). */
  sweepDeg: 45,
  period: 8,
  /** Rest at each end of the sweep (s). */
  dwell: 0.8,
  /** While it follows a rat it may turn this far past a sweep end (degrees). */
  trackLimitDeg: 55,
  /** Servo turn rate (degrees per second). The sweep itself peaks at about 42. */
  servoDegPerSec: 60,
  /** Default lens height over the floor (m), distance from the lens to the wall behind it (m) and downward tilt (degrees, drawn only). */
  mountHeight: 2.2,
  wallGap: 0.2,
  tiltDeg: 32,
  /** Seconds of gnawing through the cable (at normal speed) and how far from it the rat may stand (m). */
  gnawTime: 2.5,
  gnawReach: 0.2,
  /** While alert and still seeing the rat it calls again this often (s), each time with the newest spot. */
  callEvery: 4,
  /** `camera_seen_first`: the rat is this close (horizontal, m) with a clear line to the lens. */
  seenFirstRange: 6,
  /** Default radius of the `passed` zone (m). */
  passRadius: 0.4,
  /** LED blink rates (Hz) per state: always under 3 Hz (photosensitivity), steady under the no flashing setting. */
  ledHz: { unaware: 0.5, suspicious: 1.5, investigating: 1.5, alert: 2.5 },
  /** Fraction of each blink cycle the LED is lit. */
  ledDuty: 0.5,
} as const;

/** What the camera is doing: the meter's state, or off once its cable is cut. */
export type CctvState = DetectionState | 'off';

const DEG = Math.PI / 180;
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export interface SweepShape {
  /** Amplitude (radians). */
  amp: number;
  /** One full cycle (s). */
  period: number;
  /** Rest at each end (s). */
  dwell: number;
}

export const DEFAULT_SWEEP: SweepShape = { amp: CCTV.sweepDeg * DEG, period: CCTV.period, dwell: CCTV.dwell };

/**
 * Pan offset (radians, + turns left, i.e. counter clockwise seen from above) at sweep time `t` (s). t = 0 is the start of
 * the pan from -amp to +amp: it eases across in `period / 2 - dwell` s, rests at +amp for `dwell`, eases back and rests at -amp.
 */
export function sweepOffset(t: number, s: SweepShape = DEFAULT_SWEEP): number {
  const half = s.period / 2;
  const move = Math.max(1e-3, half - s.dwell);
  const u = ((t % s.period) + s.period) % s.period;
  if (u < move) return -s.amp + 2 * s.amp * smooth(u / move);
  if (u < half) return s.amp;
  if (u < half + move) return s.amp - 2 * s.amp * smooth((u - half) / move);
  return -s.amp;
}

/** True while the sweep rests at an end (the servo is still). The servo sound plays when a rest ends. */
export function sweepResting(t: number, s: SweepShape = DEFAULT_SWEEP): boolean {
  const half = s.period / 2;
  const move = Math.max(1e-3, half - s.dwell);
  const u = ((t % s.period) + s.period) % s.period;
  return (u >= move && u < half) || u >= half + move;
}

/** Moves `from` toward `to` by at most `maxStep` (radians, no wrap: pan offsets stay within a half turn). */
export function servoToward(from: number, to: number, maxStep: number): number {
  const d = to - from;
  if (Math.abs(d) <= maxStep) return to;
  return from + Math.sign(d) * maxStep;
}

/** World yaw from the camera's base heading to a point (yaw 0 faces +z, the rat convention), as a pan offset in (-PI, PI]. */
export function panToward(base: Vec3Tuple, baseYaw: number, p: Vec3Tuple): number {
  const yaw = Math.atan2(p[0] - base[0], p[2] - base[2]);
  let d = yaw - baseYaw;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** LED blink rate (Hz) now: 0 when off or steady (the no flashing setting, reduced motion). Always under 3 Hz. */
export function ledHz(state: CctvState, calm: boolean): number {
  if (state === 'off' || calm) return 0;
  return CCTV.ledHz[state];
}

/** LED brightness 0..1 at time `t` (s): blinking at `ledHz` with soft 40 ms edges, steady 1 under the calm setting, 0 when off. */
export function ledLevel(t: number, state: CctvState, calm: boolean): number {
  if (state === 'off') return 0;
  const hz = ledHz(state, calm);
  if (hz <= 0) return 1;
  const phase = (t * hz) % 1;
  const edge = Math.min(0.2, 0.04 * hz);
  const on = CCTV.ledDuty;
  // Up over the first `edge`, held, down over `edge` from the duty mark, dark to the end of the cycle. A dim floor keeps the lens readable.
  const lit = phase < edge ? phase / edge : phase < on ? 1 : phase < on + edge ? 1 - (phase - on) / edge : 0;
  return 0.12 + 0.88 * lit;
}

/** The brain state a camera's cone and HUD eye draw with (the guard colours: calm, wary, alert). */
export function cctvAiState(state: CctvState): AiState {
  switch (state) {
    case 'alert':
      return 'alert';
    case 'investigating':
      return 'investigate';
    case 'suspicious':
      return 'suspicious';
    default:
      return 'idle';
  }
}

/**
 * Where the cable runs (pure, world meters): from the wall plate behind the camera straight down the wall, onto the floor,
 * along the foot of the wall for `run` m to one `side` (+1 to the camera's left, -1 its right) and up into a junction box.
 * `bite` is where the rat chews it, on the floor run, a little out from the wall.
 */
export interface CableLayout {
  /** Path points (the drawn tube goes through them). */
  path: Vec3Tuple[];
  /** The gnaw point (feet height of a rat on the floor next to it). */
  bite: Vec3Tuple;
  /** Index of the path point at the bite (the floor run's middle) and the run's direction along the wall. */
  biteIndex: number;
  along: [number, number];
  /** The junction box at the end of the run (on the floor against the wall) and the wall's outward normal. */
  box: Vec3Tuple;
  normal: [number, number];
}

export function cableLayout(lens: Vec3Tuple, baseYaw: number, floorY: number, opts: { wallGap?: number; side?: 1 | -1; run?: number } = {}): CableLayout {
  const gap = opts.wallGap ?? CCTV.wallGap;
  const side = opts.side ?? 1;
  const run = opts.run ?? 0.5;
  const fx = Math.sin(baseYaw);
  const fz = Math.cos(baseYaw);
  // Left of the heading (seen from above, yaw 0 faces +z and +x is the left).
  const lx = fz * side;
  const lz = -fx * side;
  const off = 0.012;
  const wall: Vec3Tuple = [lens[0] - fx * (gap - off), 0, lens[2] - fz * (gap - off)];
  const top = lens[1] - 0.07;
  const r = 0.006;
  const floorRun = 0.035;
  const path: Vec3Tuple[] = [
    [wall[0], top, wall[2]],
    [wall[0], floorY + 0.09, wall[2]],
    [wall[0] + fx * 0.015, floorY + 0.03, wall[2] + fz * 0.015],
    [wall[0] + fx * floorRun + lx * 0.06, floorY + r, wall[2] + fz * floorRun + lz * 0.06],
    [wall[0] + fx * floorRun + lx * (run * 0.5), floorY + r, wall[2] + fz * floorRun + lz * (run * 0.5)],
    [wall[0] + fx * floorRun + lx * (run - 0.06), floorY + r, wall[2] + fz * floorRun + lz * (run - 0.06)],
    [wall[0] + fx * 0.02 + lx * run, floorY + 0.02, wall[2] + fz * 0.02 + lz * run],
  ];
  const mid = path[4] as Vec3Tuple;
  return {
    path,
    bite: [mid[0] + fx * 0.03, floorY, mid[2] + fz * 0.03],
    biteIndex: 4,
    along: [lx, lz],
    box: [wall[0] + lx * (run + 0.03), floorY, wall[2] + lz * (run + 0.03)],
    normal: [fx, fz],
  };
}
