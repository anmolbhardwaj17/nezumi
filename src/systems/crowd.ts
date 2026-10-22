import type { Vec3Tuple } from '../core/events';
import { hashSeed } from '../core/rng';

/**
 * P4-013 pedestrian crowds (GAME.md "Chapter 3 systems", Crowds). Pure rules: the sidewalk lanes and who walks them (4 to 8
 * people both ways at 1.2 to 1.5 m/s, three looks), the kick (a rat standing in a walker's footpath is kicked aside 0.4 m:
 * a noise, never a catch, unless it moves out of the way) and the shriek's numbers. The walkers themselves are
 * `actors/crowd` (low attention: the `pedestrian` senses, notice only within 1.5 m).
 */
export const CROWD = {
  /** Walking speeds (m/s), seeded per walker. */
  speed: { min: 1.2, max: 1.5 },
  /** People on the lanes at once. */
  count: { min: 4, max: 8 },
  /** Smallest gap between two walkers on one lane at the start (m). */
  gap: 2.2,
  /** Seconds a walker who reached a lane's end waits out of sight before he comes back at its start (seeded). */
  away: { min: 0.6, max: 3.2 },
  /**
   * The kick: the next step lands `ahead` m in front of his feet at most, within `half` m of his line; a rat there whose feet are
   * within `rise` m of his is kicked `dist` m to the side away from his line over `time` s, unless it is moving out of the
   * path at `clearSpeed` m/s or more. A kick makes a `noise` m scuffle; the same walker kicks again after `cooldown` s.
   */
  kick: { ahead: 0.45, behind: 0.05, half: 0.2, rise: 0.15, dist: 0.4, time: 0.2, clearSpeed: 0.3, noise: 1.2, cooldown: 1.2 },
  /** The shriek: when his meter reaches `at` (he noticed the rat), a bark and a `radius` m noise at the rat; he stops `startle` s; not again for `cooldown` s. */
  shriek: { at: 0.3, radius: 4, startle: 1.4, cooldown: 10 },
} as const;

/** The three looks of the crowd (existing outfits): a man in a blouson, a shopkeeper with a cup, a waiter going home. */
export const CROWD_LOOKS = ['customer', 'shopkeeper', 'staff'] as const;
export type CrowdLook = (typeof CROWD_LOOKS)[number];

/** A sidewalk lane: a polyline walked from its first point to its last (feet height in y). Ends sit out of sight (a doorway, a corner). */
export interface CrowdLane {
  id: string;
  points: Vec3Tuple[];
}

/** One walker's plan: his lane, where on it he starts (m from its start), his speed and look. */
export interface WalkerPlan {
  id: string;
  lane: string;
  s: number;
  speed: number;
  look: CrowdLook;
  seed: number;
}

/** 0..1 from a seed string. */
export const unit01 = (key: string): number => (hashSeed(key) % 100000) / 100000;

export const laneLength = (lane: CrowdLane): number => {
  let len = 0;
  for (let i = 1; i < lane.points.length; i++) {
    const a = lane.points[i - 1];
    const b = lane.points[i];
    if (a && b) len += Math.hypot(b[0] - a[0], b[2] - a[2]);
  }
  return len;
};

/** The point `s` m along a lane and the heading there (yaw, forward = (sin, cos)). Clamped to the ends. */
export function lanePoint(lane: CrowdLane, s: number): { pos: Vec3Tuple; yaw: number } {
  const pts = lane.points;
  let left = Math.max(0, s);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (!a || !b) continue;
    const seg = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
    if (left <= seg || i === pts.length - 1) {
      const k = seg > 1e-9 ? Math.min(1, left / seg) : 0;
      return { pos: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], yaw };
    }
    left -= seg;
  }
  const p = pts[0] ?? [0, 0, 0];
  return { pos: [p[0], p[1], p[2]], yaw: 0 };
}

/**
 * Who walks which lane: `count` (clamped 4 to 8, or to what the lanes hold) walkers dealt round the lanes in turn (so both
 * directions get people), spread along each lane at least `CROWD.gap` apart from a seeded start, each with a seeded speed in
 * 1.2 to 1.5 m/s and the three looks in turn.
 */
export function planCrowd(lanes: readonly CrowdLane[], count: number, seed: string): WalkerPlan[] {
  if (lanes.length === 0) return [];
  const n = Math.max(CROWD.count.min, Math.min(CROWD.count.max, Math.round(count)));
  const perLane = new Map<string, number>();
  const out: WalkerPlan[] = [];
  for (let i = 0; i < n; i++) {
    const lane = lanes[i % lanes.length];
    if (!lane) continue;
    const k = perLane.get(lane.id) ?? 0;
    perLane.set(lane.id, k + 1);
    out.push({ id: `ped_${i + 1}`, lane: lane.id, s: 0, speed: CROWD.speed.min + (CROWD.speed.max - CROWD.speed.min) * unit01(`${seed}:speed:${i}`), look: CROWD_LOOKS[i % CROWD_LOOKS.length] ?? 'customer', seed: hashSeed(`${seed}:ped:${i}`) });
  }
  // Spread each lane's walkers: an even share of the lane from a seeded offset, never closer than the gap.
  for (const lane of lanes) {
    const mine = out.filter((w) => w.lane === lane.id);
    if (mine.length === 0) continue;
    const len = laneLength(lane);
    const step = Math.max(CROWD.gap, len / mine.length);
    const offset = unit01(`${seed}:offset:${lane.id}`) * Math.min(step, len);
    mine.forEach((w, j) => {
      w.s = (offset + j * step) % Math.max(len, 1e-6);
    });
  }
  return out;
}

/** The rat as the kick rule sees it: feet, flat velocity (m/s), and whether it is on the floor and out in the open. */
export interface KickRat {
  pos: Vec3Tuple;
  vel: [number, number];
  /** Grounded, not hidden, not in a squeeze, not knocked out. */
  open: boolean;
}

/**
 * The kick rule: a walker at `walker` heading `yaw` kicks the rat when it stands where his next step lands (up to
 * `CROWD.kick.ahead` m in front of his feet, within `half` of his line, its feet within `rise` of his), unless it is moving
 * out of his path (sideways away from his line at `clearSpeed` or more). Returns the flat direction the rat goes (to the
 * side away from his line; dead on the line, to his right), or null.
 */
export function kickRule(walker: { pos: Vec3Tuple; yaw: number }, rat: KickRat): [number, number] | null {
  if (!rat.open) return null;
  const k = CROWD.kick;
  if (Math.abs(rat.pos[1] - walker.pos[1]) > k.rise) return null;
  const fx = Math.sin(walker.yaw);
  const fz = Math.cos(walker.yaw);
  // His right is (-cos, sin) in this convention (the model faces +z, +x is his left).
  const rx = -fz;
  const rz = fx;
  const dx = rat.pos[0] - walker.pos[0];
  const dz = rat.pos[2] - walker.pos[2];
  const ahead = dx * fx + dz * fz;
  const side = dx * rx + dz * rz;
  if (ahead < -k.behind || ahead > k.ahead || Math.abs(side) > k.half) return null;
  const sign = Math.abs(side) < 1e-3 ? 1 : Math.sign(side);
  // Moving out of his path: its sideways speed away from his line.
  const away = (rat.vel[0] * rx + rat.vel[1] * rz) * sign;
  if (away >= k.clearSpeed) return null;
  // (+ 0 turns a -0 into 0.)
  return [rx * sign + 0, rz * sign + 0];
}
