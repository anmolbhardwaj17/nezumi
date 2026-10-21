/**
 * P3-035 the chase bot (VERIFY.md autopilot rules; moved here from the P3-015 `rival_chase.js` scenario for M20): follows a
 * Dobu-kai thief on his run with input only. Each frame it reads what a player sees (the thief ahead and the way he went: the
 * read only rivals snapshot, `run.points`), picks the next point of his way it has not passed yet, and steers there at a sprint,
 * easing to a run at a sharp corner so a Weighty rat does not swing wide. A hop point is jumped onto. It never touches the game.
 */

export interface ChasePoint {
  at: [number, number, number];
  move?: 'run' | 'hop' | 'drop';
}

export interface ChaseTick {
  /** The point steered at now (its index in the run's points). */
  i: number;
  target: [number, number];
  sprint: boolean;
  /** Stick length (1 full, under at a corner). */
  k: number;
  /** Jump now (a hop point right ahead, on the floor below it). */
  jump: boolean;
}

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The first point to steer at for a rat standing at `p`: the end of the route segment nearest him among those the thief has
 * already run (`upTo` m of his arc: a stretch further on may lie just behind a wall from him). Pure.
 */
export function chaseStart(points: readonly ChasePoint[], p: readonly number[], upTo = Infinity): number {
  let best = 1;
  let bd = Infinity;
  let arc = 0;
  for (let k = 0; k < points.length - 1; k++) {
    if (k > 0 && arc > upTo) break;
    arc += flat((points[k] as ChasePoint).at, (points[k + 1] as ChasePoint).at);
    const a = (points[k] as ChasePoint).at;
    const b = (points[k + 1] as ChasePoint).at;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dz * dz;
    const u = len2 > 1e-12 ? Math.max(0, Math.min(1, (((p[0] ?? 0) - a[0]) * dx + ((p[2] ?? 0) - a[2]) * dz) / len2)) : 0;
    const d = Math.hypot((p[0] ?? 0) - (a[0] + dx * u), (p[2] ?? 0) - (a[2] + dz * u));
    if (d < bd - 1e-9) {
      bd = d;
      best = k + 1;
    }
  }
  return best;
}

/** One decision (pure): the point to steer at from `i` on, and how. */
export function chaseTick(points: readonly ChasePoint[], p: readonly number[], i: number, grounded: boolean): ChaseTick {
  let j = Math.max(1, Math.min(i, points.length - 1));
  // Passed: within reach of it (a hop point only once up on it), and not the last point.
  while (j < points.length - 1) {
    const q = points[j] as ChasePoint;
    const reach = q.move === 'hop' ? 0.16 : 0.3;
    if (flat(p, q.at) >= reach || (q.move === 'hop' && (p[1] ?? 0) < q.at[1] - 0.05)) break;
    j++;
  }
  const q = points[j] as ChasePoint;
  const next = points[j + 1];
  const d = flat(p, q.at);
  let turn = 0;
  if (next) {
    const a = Math.atan2(q.at[0] - (p[0] ?? 0), q.at[2] - (p[2] ?? 0));
    const b = Math.atan2(next.at[0] - q.at[0], next.at[2] - q.at[2]);
    turn = Math.abs(wrap(b - a));
  }
  const corner = d < 0.9 && turn > 0.9;
  const jump = q.move === 'hop' && d < 0.42 && grounded && (p[1] ?? 0) < q.at[1] - 0.05;
  return { i: j, target: [q.at[0], q.at[2]], sprint: !corner && q.move !== 'hop' && d > 0.5, k: corner ? 0.7 : 1, jump };
}
