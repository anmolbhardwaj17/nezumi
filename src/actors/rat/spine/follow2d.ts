import { makeChainResult, solveChain, Trail, wrapAngle, type ChainResult, type ClearFn } from './chain';
import type { LevelPath, PathPoint } from './path';

/**
 * The spine following one surface path (P2-081), pure 2D. The owner says where the lead (the snout end of the spine
 * line) should be on the path (`sTarget`, arc length); the lead moves there, no faster than the root may turn
 * (`rootMax` rad/s, 4 degrees per 60 Hz frame is 4.19 rad/s), drops breadcrumbs on its `trail`, and the chain of
 * stations (snout, skull, neck, spine bones, hips, tail base) follows the trail with exact segment lengths and a joint
 * limit. Angles are damped a little (`tau`) and the root's turn is clamped per step, so nothing snaps.
 *
 * Stations are given by their rest position along the body (`z`, m, the lead first, decreasing). The root is the chord
 * from station `root[0]` (back, the tail base) to `root[1]` (front, the first spine joint): the pelvis is one rigid bone.
 */
export interface SpineStations {
  /** Rest z of each station (m, forward), the lead first, strictly decreasing. */
  z: readonly number[];
  /** Station indices of the root chord: [back, front]. */
  root: readonly [number, number];
}

export interface Follow2DOpts {
  /** Joint limit (rad). */
  limit: number;
  /** Largest root turn rate (rad/s). */
  rootMax: number;
  /** Fastest lead speed along the path where nothing turns (m/s). */
  vFree: number;
  /** Damping time constant of the segment angles (s). */
  tau: number;
  /** Short rays to the surface (clearance per station, m). */
  clear?: ClearFn;
  clearance?: readonly number[];
}

/** Sub step of the lead along the path in one `step` (m): one trail crumb each. */
export const FOLLOW_SUB = 0.002;
/** P6-075: sub steps in one `step` before the sub step grows (8 m of lead at 2 mm). */
export const FOLLOW_SUBS_MAX = 4000;

export const FOLLOW_DEFAULTS: Follow2DOpts = { limit: (35 * Math.PI) / 180, rootMax: (3.8 * Math.PI) / 180 * 60, vFree: 3, tau: 0.02 };

export class SpineFollow2D {
  readonly trail = new Trail();
  readonly lengths: number[];
  /** Raw chain on the trail this step. */
  readonly raw: ChainResult;
  /** Damped segment angles (rad) the rig uses, and the damped root angle (the pelvis chord). */
  readonly angle: Float64Array;
  root = 0;
  /** Lead arc length on the path (visual), and the speed it moved at this step (m/s). */
  s = 0;
  speed = 0;
  /** Root turn of the last step (rad) and the most turned joint (rad), for probes. */
  rootStep = 0;
  maxBend = 0;
  private started = false;
  /** Lead speed limit per path sample (m/s), from how fast the root chord turns along the path. */
  /** Worked out on first use (`limitAt`) or ahead, a slice at a time (`prepareSteps`). */
  private vmaxArr: Float64Array | null = null;
  private readonly pt: PathPoint = { x: 0, y: 0, tx: 1, ty: 0, nx: 0, ny: 1 };

  constructor(
    readonly path: LevelPath,
    readonly stations: SpineStations,
    readonly opts: Follow2DOpts = FOLLOW_DEFAULTS,
  ) {
    const z = stations.z;
    this.lengths = [];
    for (let i = 1; i < z.length; i++) this.lengths.push((z[i - 1] as number) - (z[i] as number));
    this.raw = makeChainResult(z.length);
    this.angle = new Float64Array(z.length - 1);
  }

  private get vmax(): Float64Array {
    return (this.vmaxArr ??= this.speedTable());
  }

  /**
   * P7-098: the speed table worked out ahead, `every` chain solves per `next()` (a tall pole's table is about 40 ms in
   * one go). The same numbers as the table made on first use; nothing else changes.
   */
  *prepareSteps(every = 24): Generator<void, void> {
    if (this.vmaxArr) return;
    const n = this.path.count;
    const ang = new Float64Array(n);
    const r = makeChainResult(this.stations.z.length);
    for (let i = 0; i < n; i++) {
      ang[i] = this.rootOf(this.solveAt(i * this.path.step, r));
      if ((i + 1) % every === 0 && !this.vmaxArr) yield;
      if (this.vmaxArr) return;
    }
    this.vmaxArr = this.limitsFrom(ang);
  }

  /** Total chain length from the lead to the last station (m). */
  get span(): number {
    return (this.stations.z[0] as number) - (this.stations.z[this.stations.z.length - 1] as number);
  }

  /** The chain as it would lie with the lead at `s` on a trail that is the path itself (no limits on speed). */
  solveAt(s: number, out: ChainResult = makeChainResult(this.stations.z.length)): ChainResult {
    const t = new Trail(0);
    this.fillTrail(t, s);
    return solveChain(t, { lengths: this.lengths, limit: this.opts.limit, ...(this.opts.clear ? { clear: this.opts.clear, clearance: this.opts.clearance ?? [] } : {}) }, out);
  }

  /** Root chord angle of a solved chain. */
  rootOf(r: ChainResult): number {
    const [b, f] = this.stations.root;
    return Math.atan2((r.py[f] as number) - (r.py[b] as number), (r.px[f] as number) - (r.px[b] as number));
  }

  /** The trail as the path up to `s` (the way the lead came), oldest first, covering the chain plus a margin. */
  private fillTrail(t: Trail, s: number): void {
    t.clear();
    const back = this.span * 1.6 + 0.05;
    const st = this.path.step;
    const from = s - back;
    const n = Math.max(2, Math.ceil(back / st));
    for (let i = 0; i <= n; i++) {
      const p = this.path.at(from + (back * i) / n, this.pt);
      t.xs.push(p.x);
      t.ys.push(p.y);
    }
  }

  private speedTable(): Float64Array {
    const p = this.path;
    const n = p.count;
    const ang = new Float64Array(n);
    const r = makeChainResult(this.stations.z.length);
    for (let i = 0; i < n; i++) ang[i] = this.rootOf(this.solveAt(i * p.step, r));
    return this.limitsFrom(ang);
  }

  /** The lead speed limit per path sample from the root chord angle at each sample. */
  private limitsFrom(ang: Float64Array): Float64Array {
    const p = this.path;
    const n = p.count;
    const v = new Float64Array(n);
    // Turn per meter of lead travel, the worst within a few cm either side (the lead may cross it within a step).
    const rate = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = ang[Math.max(0, i - 1)] as number;
      const b = ang[Math.min(n - 1, i + 1)] as number;
      const ds = (Math.min(n - 1, i + 1) - Math.max(0, i - 1)) * p.step;
      rate[i] = ds > 0 ? Math.abs(wrapAngle(b - a)) / ds : 0;
    }
    const w = Math.max(1, Math.round(0.02 / p.step));
    for (let i = 0; i < n; i++) {
      let worst = 0;
      for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) worst = Math.max(worst, rate[j] as number);
      v[i] = worst > 1e-6 ? Math.min(this.opts.vFree, this.opts.rootMax / worst) : this.opts.vFree;
    }
    return v;
  }

  /** Lead speed limit at `s` (m/s). */
  limitAt(s: number): number {
    const i = Math.min(this.vmax.length - 1, Math.max(0, Math.round(s / this.path.step)));
    return this.vmax[i] as number;
  }

  /** Starts (or restarts) with the lead at `s`, the trail backfilled from the path behind it, no damping lag. */
  reset(s: number): void {
    this.s = s;
    this.speed = 0;
    this.fillTrail(this.trail, s);
    this.started = false;
    this.solve(0);
  }

  /** One step: the lead moves toward `sTarget` (no faster than the root may turn), the chain follows. */
  step(sTarget: number, dt: number): void {
    if (!this.started && this.trail.count === 0) this.reset(sTarget);
    const h = Math.max(0, dt);
    let s = this.s;
    // Sub steps of at most `FOLLOW_SUB` (2 mm), each limited by the speed allowed where the lead is. P6-075: no fixed count
    // (it was 24, so one call moved the lead at most 4.8 cm and the frame had to be posed in 4 cm slices): the lead covers
    // all it may in `h` (at most `vFree * h`) in one call. Past `FOLLOW_SUBS_MAX` sub steps (a jump of metres in one call)
    // the sub step grows, so even that is covered without an unbounded loop.
    let left = sTarget - s;
    let time = h;
    const reach = Math.min(Math.abs(left), this.opts.vFree * h);
    const sub = Math.max(FOLLOW_SUB, reach / FOLLOW_SUBS_MAX);
    for (let i = 0; i <= FOLLOW_SUBS_MAX + 1 && Math.abs(left) > 1e-7 && time > 1e-9; i++) {
      const v = this.limitAt(s);
      const dsMax = v * time;
      const ds = Math.sign(left) * Math.min(Math.abs(left), dsMax, sub);
      s += ds;
      left -= ds;
      time -= Math.abs(ds) / Math.max(1e-6, v);
      const p = this.path.at(s, this.pt);
      this.trail.lead(p.x, p.y);
    }
    this.speed = h > 0 ? Math.abs(s - this.s) / h : 0;
    this.s = s;
    const p = this.path.at(s, this.pt);
    this.trail.lead(p.x, p.y);
    this.trail.trim(this.span * 1.6 + 0.05);
    this.refill(s);
    this.solve(h);
  }

  /**
   * P2-117: backing down (climbing down a wall) eats the trail; once it is shorter than the chain needs, the way the
   * lead came is put back behind the oldest crumb from the path itself (every crumb is a path point, so the oldest one
   * lies about the trail's length behind the lead), so the body still lies on the surface (round the floor corner too)
   * and never folds back up over the head.
   */
  private refill(s: number): void {
    const need = this.span * 1.6 + 0.05;
    const have = this.trail.length();
    if (have >= need - 0.002) return;
    const miss = need - have;
    const s0 = s - have;
    const n = Math.max(1, Math.ceil(miss / Math.max(1e-4, this.path.step)));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = n; i >= 1; i--) {
      const p = this.path.at(s0 - (miss * i) / n, this.pt);
      xs.push(p.x);
      ys.push(p.y);
    }
    this.trail.prepend(xs, ys);
  }

  private solve(h: number): void {
    solveChain(this.trail, { lengths: this.lengths, limit: this.opts.limit, ...(this.opts.clear ? { clear: this.opts.clear, clearance: this.opts.clearance ?? [] } : {}) }, this.raw);
    const k = !this.started || h <= 0 ? 1 : 1 - Math.exp(-h / Math.max(1e-4, this.opts.tau));
    for (let i = 0; i < this.angle.length; i++) {
      const t = this.raw.angle[i] as number;
      const a = this.angle[i] as number;
      this.angle[i] = !this.started ? t : a + wrapAngle(t - a) * k;
    }
    const rt = this.rootOf(this.raw);
    const prev = this.root;
    if (!this.started) this.root = rt;
    else {
      const max = this.opts.rootMax * h;
      const d = wrapAngle(rt - prev);
      this.root = prev + Math.sign(d) * Math.min(Math.abs(d), max);
    }
    this.rootStep = this.started ? Math.abs(wrapAngle(this.root - prev)) : 0;
    let mb = 0;
    for (let i = 0; i + 1 < this.angle.length; i++) mb = Math.max(mb, Math.abs(wrapAngle((this.angle[i] as number) - (this.angle[i + 1] as number))));
    this.maxBend = mb;
    this.started = true;
  }
}
