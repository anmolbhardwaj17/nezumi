import type { Vec3Tuple } from '../../core/events';
import { RELEASE_BEAT } from '../../systems/gnawSets';

/**
 * P6-051: the release of a held rat (pure). It tears free where it is (`slip`), goes to Haru's side (`come`) and nuzzles her
 * until the beat ends: positions and headings by time, so the owner (`Escort`) only applies them.
 */
export interface RescuePath {
  from: Vec3Tuple;
  to: Vec3Tuple;
  /** Heading along the walk, and facing Haru at the end. */
  walkYaw: number;
  endYaw: number;
  beat: number;
}

/** How far from her feet point the rat ends, beside her, and how far along her body (m). */
export const NUZZLE_SPOT = { side: 0.082, along: 0.05 } as const;

/** Which side of Haru (feet `by`, facing `yaw`) the rat at `from` is on: +1 her left, -1 her right. */
export function rescueSide(from: Vec3Tuple, by: Vec3Tuple, yaw: number): 1 | -1 {
  return (from[0] - by[0]) * Math.cos(yaw) - (from[2] - by[2]) * Math.sin(yaw) >= 0 ? 1 : -1;
}

/**
 * P6-051: the camera of the release beat: on the rat's side of Haru, a little behind her shoulder, close in and low, so both
 * rats share the frame. Returns the guide's yaw (the view looks along it) for a rat on `side`.
 */
export function rescueCameraYaw(yaw: number, side: 1 | -1): number {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // The arm: `RELEASE_CAM.side` to the rat's side, `RELEASE_CAM.back` behind her; the view looks the other way along it.
  const ax = Math.cos(yaw) * side * RELEASE_CAM.side - fx * RELEASE_CAM.back;
  const az = -Math.sin(yaw) * side * RELEASE_CAM.side - fz * RELEASE_CAM.back;
  return Math.atan2(-ax, -az);
}
/** `rate`: rad/s of the swing round, slow enough to read as a move in, not a whip. */
export const RELEASE_CAM = { side: 0.94, back: 0.34, arm: 0.54, pitch: 0.2, rate: 1.7 } as const;

/** The spot beside Haru (feet `by`, facing `yaw`) on the side the rat comes from, facing her. */
export function rescuePath(from: Vec3Tuple, by: Vec3Tuple, yaw: number, beat: number, slipYaw: number): RescuePath {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // Her left is (cos, -sin) of the yaw.
  const lx = fz;
  const lz = -fx;
  const side = rescueSide(from, by, yaw);
  const to: Vec3Tuple = [by[0] + fx * NUZZLE_SPOT.along + lx * side * NUZZLE_SPOT.side, by[1], by[2] + fz * NUZZLE_SPOT.along + lz * side * NUZZLE_SPOT.side];
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const walkYaw = Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : slipYaw;
  // Facing her chest: back along the side offset, a little toward her head.
  const endYaw = Math.atan2(-lx * side + fx * 0.25, -lz * side + fz * 0.25);
  return { from: [...from], to, walkYaw, endYaw, beat };
}

/** Which part of the beat `t` (s) is in. */
export function rescuePhase(p: RescuePath, t: number): 'slip' | 'come' | 'nuzzle' | 'done' {
  if (t >= p.beat) return 'done';
  if (t < RELEASE_BEAT.slip) return 'slip';
  return t < RELEASE_BEAT.slip + RELEASE_BEAT.come ? 'come' : 'nuzzle';
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k: number): number => k * k * (3 - 2 * k);

/** Position and heading at `t`. */
export function rescueAt(p: RescuePath, t: number, startYaw: number): { pos: Vec3Tuple; yaw: number } {
  const k = ease(Math.min(1, Math.max(0, (t - RELEASE_BEAT.slip) / RELEASE_BEAT.come)));
  const pos: Vec3Tuple = [p.from[0] + (p.to[0] - p.from[0]) * k, p.from[1] + (p.to[1] - p.from[1]) * k, p.from[2] + (p.to[2] - p.from[2]) * k];
  // Turns to the walk during the slip, onto Haru over the last of the walk.
  const a = ease(Math.min(1, t / RELEASE_BEAT.slip));
  const b = ease(Math.min(1, Math.max(0, (t - RELEASE_BEAT.slip - RELEASE_BEAT.come * 0.6) / (RELEASE_BEAT.come * 0.6))));
  const yaw = startYaw + wrap(p.walkYaw - startYaw) * a;
  return { pos, yaw: yaw + wrap(p.endYaw - yaw) * b };
}
