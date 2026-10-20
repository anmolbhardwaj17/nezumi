import type { Vec3Tuple } from '../../core/events';
import type { Trail, TrailRules, TrailSegment } from '../ai/follower';
import { DOBU } from './tuning';

/**
 * P3-015 the Dobu-kai's tail, lose and thief chase rules (pure; GAME.md "Chapter 2 systems", Tail and lose). The actor
 * (`rival.ts`) moves the body; these decide where to and how fast.
 *
 * - Tail: a tailing rat walks Haru's own trail (`Trail` from the escort follower, recorded by the rival system) and keeps
 *   its gap along it (`tailPick`, `tailSpeed`). It cannot follow a segment a Dobu-kai rat cannot do (a squeeze: too big;
 *   a balance line, a climb, a jump too high: `segmentBlock`), so it waits at the last sample before one.
 * - Lose (`shouldLose`): not seen for 5 s and no path to where it saw him last.
 * - Thief run (`ThiefRun`): a scripted route of points (runs, authored hops and drops), a lead kept on Haru that slows
 *   when he falls far behind (`leadSpeed`), `lost` when he is more than 8 m behind for 6 s, `goal` at the route's end.
 */

/** What a Dobu-kai rat can follow of Haru's trail: no climb, no balance line, a hop up to 0.25 m, a drop up to 1 m. */
export const DOBU_TRAIL_RULES: TrailRules = { climb: false, balance: false, minLineRadius: 1, hopUp: DOBU.move.hopUp, hopDown: DOBU.move.drop, hopFar: null };

/** Tail speed (m/s): Haru's speed plus a pull toward the rat's own gap, never backwards, at most a run. */
export function tailSpeed(gap: number, keep: number, foeSpeed: number): number {
  const v = Math.max(0, foeSpeed) + DOBU.tail.gain * (gap - keep);
  return Math.max(0, Math.min(DOBU.move.run, v));
}

/** The lose rule: unseen for `lose.unseen` s and no path to the last seen spot. */
export function shouldLose(unseen: number, pathToLastSeen: boolean): boolean {
  return unseen >= DOBU.lose.unseen - 1e-9 && !pathToLastSeen;
}

/** Why a Dobu-kai rat cannot follow a trail segment (the `rival:blocked` and `rival:lost` why), or null when it can. */
export function segmentBlock(seg: TrailSegment): string | null {
  if (seg.verb === 'squeeze') return 'too_big';
  if (seg.followable) return null;
  switch (seg.why) {
    case 'no balance':
    case 'thin line':
      return 'balance_line';
    case 'no climb':
      return 'climb';
    case 'too high':
    case 'double jump':
      return 'too_high';
    case 'too far down':
      return 'too_deep';
    default:
      return 'no_path';
  }
}

export interface TailPick {
  /** The trail sample to walk to (absolute index) and where it is. */
  index: number;
  pos: Vec3Tuple;
  /** The rat's gap to Haru along the trail (m): head arc minus the station's arc, plus its distance off the station. */
  gap: number;
  /** The trail goes on through something it cannot do: why, and the last sample before it (where it waits). */
  block: { why: string; index: number } | null;
  /** Absolute index of Haru's newest sample. */
  head: number;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * Moves a rat's station (the trail sample it stands at) on: the nearest sample within `tail.join` m among the next
 * `tail.ahead` samples (a station never goes back). Returns the station and whether the rat is on the trail.
 */
export function advanceStation(trail: Trail, station: number, at: Vec3Tuple): { station: number; on: boolean } {
  if (trail.length === 0) return { station, on: false };
  const from = Math.max(trail.first, Math.min(station, trail.end - 1));
  const to = Math.min(trail.end - 1, from + DOBU.tail.ahead);
  let best = -1;
  let bd = Infinity;
  for (let i = from; i <= to; i++) {
    const p = trail.at(i).pos;
    const d = flat(p, at) + Math.abs(p[1] - at[1]) * 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  if (best >= 0 && bd <= DOBU.tail.join) return { station: best, on: true };
  return { station: from, on: false };
}

/** The first sample at or after `from` whose segment a Dobu-kai rat cannot do, with the reason (or null). */
export function firstBlock(trail: Trail, from: number): { why: string; first: number } | null {
  const segs = trail.segments;
  for (let k = 0; k < segs.length; k++) {
    const seg = segs[k] as TrailSegment;
    if (seg.last < from) continue;
    let why = segmentBlock(seg);
    if (!why) continue;
    // A jump that landed on something it cannot do (a line): the reason is the next segment's.
    if (seg.verb === 'jump' && seg.why === 'no landing') why = (segs[k + 1] && segmentBlock(segs[k + 1] as TrailSegment)) || 'no_path';
    return { why, first: Math.max(seg.first, trail.first) };
  }
  return null;
}

/**
 * Where a tailing rat should walk this step: the sample `keep` m behind Haru's newest along the trail, but never past the
 * last sample before a segment it cannot do (then `block` says why). Null with no trail.
 */
export function tailPick(trail: Trail, station: number, keep: number, at: Vec3Tuple): TailPick | null {
  if (trail.length === 0) return null;
  const head = trail.end - 1;
  const st = Math.max(trail.first, Math.min(station, head));
  const headS = trail.at(head).s;
  const stS = trail.at(st).s;
  const gap = headS - stS + flat(at, trail.at(st).pos);
  const b = firstBlock(trail, st + 1);
  // It waits `tail.waitBack` m short of what it cannot do (its body stays off the pole or the gap's frame).
  let limit = b ? Math.max(st, b.first - 1) : head;
  if (b) {
    const stopS = trail.at(limit).s - DOBU.tail.waitBack;
    while (limit > st && trail.at(limit).s > stopS) limit--;
  }
  const want = headS - keep;
  // The last sample at or before `want` (arc lengths only grow), between the station and the limit.
  let lo = st;
  let hi = limit;
  if (trail.at(lo).s > want) hi = lo;
  else {
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (trail.at(mid).s <= want) lo = mid;
      else hi = mid - 1;
    }
  }
  const index = lo;
  const block = b && want > trail.at(limit).s ? { why: b.why, index: limit } : null;
  return { index, pos: [...trail.at(index).pos], gap, block, head };
}

// ---- Thief run

export type RouteMove = 'run' | 'hop' | 'drop';

export interface RoutePoint {
  at: Vec3Tuple;
  /** How the thief gets to this point from the one before (default run). */
  move?: RouteMove;
}

/** The thief's speed (m/s) for how far Haru is behind him: a full run within the lead, slowing to `slow` far behind. */
export function leadSpeed(behind: number, o: { lead: number; span: number; slow: number } = DOBU.thief): number {
  if (behind <= o.lead) return DOBU.move.run;
  if (behind >= o.lead + o.span) return o.slow;
  const u = (behind - o.lead) / o.span;
  return DOBU.move.run + (o.slow - DOBU.move.run) * u;
}

export interface RoutePose {
  pos: Vec3Tuple;
  yaw: number;
  /** In a hop or drop arc (not at its ends). */
  air: boolean;
  /** Segment index (from point i to i + 1) and its move. */
  seg: number;
  move: RouteMove;
}

export type ThiefEvent = 'lost' | 'goal';

/**
 * A thief's scripted run along authored points. `s` is his arc along the route (horizontal meters); each step he moves on
 * at `leadSpeed` (a hop or a drop at its own pace), Haru's place on the route is tracked (`foeS`, a window search so a
 * route that comes back near itself is not confused), `behind` is how far Haru is behind him (the arc between them, or
 * the straight distance if that is more). Haru more than `far` m behind for `farFor` s: `lost` (once); the end: `goal`.
 */
export class ThiefRun {
  readonly cum: number[] = [0];
  readonly length: number;
  s = 0;
  foeS = 0;
  behind = 0;
  speed = 0;
  farT = 0;
  lost = false;
  done = false;
  /** Seconds left of a pause (a bite staggered him). */
  hold = 0;
  private tracked = false;

  constructor(
    readonly points: readonly RoutePoint[],
    readonly o: { lead: number; span: number; slow: number; far: number; farFor: number; hopTime: number } = DOBU.thief,
  ) {
    if (points.length < 2) throw new Error('a thief route needs two points or more');
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      acc += flat((points[i - 1] as RoutePoint).at, (points[i] as RoutePoint).at);
      this.cum.push(acc);
    }
    this.length = acc;
  }

  moveOf(seg: number): RouteMove {
    return this.points[seg + 1]?.move ?? 'run';
  }

  private segAt(s: number): number {
    let i = 0;
    while (i < this.points.length - 2 && (this.cum[i + 1] as number) < s) i++;
    return i;
  }

  /** Where the route puts him at arc `s`: a run follows the straight line, a hop or drop an arc over it. */
  pose(s: number): RoutePose {
    const c = Math.max(0, Math.min(this.length, s));
    const i = this.segAt(c);
    const a = (this.points[i] as RoutePoint).at;
    const b = (this.points[i + 1] as RoutePoint).at;
    const len = (this.cum[i + 1] as number) - (this.cum[i] as number);
    const u = len > 1e-9 ? (c - (this.cum[i] as number)) / len : 1;
    const move = this.moveOf(i);
    let y = a[1] + (b[1] - a[1]) * u;
    // A hop arcs half its rise (plus 3 cm) over the straight line: it clears the edge it hops onto by a few cm.
    if (move !== 'run') y += 4 * (Math.max(0, b[1] - a[1]) * 0.5 + 0.03) * u * (1 - u);
    return { pos: [a[0] + (b[0] - a[0]) * u, y, a[2] + (b[2] - a[2]) * u], yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), air: move !== 'run' && u > 1e-6 && u < 1 - 1e-6, seg: i, move };
  }

  /** The arc of the route point nearest (x, z), searched over [lo, hi] (the whole route by default). */
  project(x: number, z: number, lo = 0, hi = this.length): number {
    let best = lo;
    let bd = Infinity;
    for (let i = 0; i < this.points.length - 1; i++) {
      const s0 = this.cum[i] as number;
      const s1 = this.cum[i + 1] as number;
      if (s1 < lo || s0 > hi) continue;
      const a = (this.points[i] as RoutePoint).at;
      const b = (this.points[i + 1] as RoutePoint).at;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const len2 = dx * dx + dz * dz;
      const span = s1 - s0;
      // The nearest point of the segment, kept inside the searched arc window.
      let u = len2 > 1e-12 ? ((x - a[0]) * dx + (z - a[2]) * dz) / len2 : 0;
      u = Math.max(0, Math.min(1, u));
      if (span > 1e-9) u = Math.max((Math.max(lo, s0) - s0) / span, Math.min((Math.min(hi, s1) - s0) / span, u));
      const d = Math.hypot(x - (a[0] + dx * u), z - (a[2] + dz * u));
      if (d < bd) {
        bd = d;
        best = s0 + span * u;
      }
    }
    return best;
  }

  /** One sim step: where Haru is (null without him). Returns the events of this step. */
  step(dt: number, foe: Vec3Tuple | null): ThiefEvent[] {
    const out: ThiefEvent[] = [];
    if (this.done) return out;
    const here = this.pose(this.s);
    if (foe) {
      this.foeS = this.tracked ? this.project(foe[0], foe[2], Math.max(0, this.foeS - 1.5), this.foeS + 5) : this.project(foe[0], foe[2]);
      this.tracked = true;
      this.behind = Math.max(this.s - this.foeS, flat(here.pos, foe));
    } else this.behind = this.o.lead;
    if (this.hold > 0) {
      this.hold = Math.max(0, this.hold - dt);
      this.speed = 0;
    } else {
      const move = this.moveOf(here.seg);
      const segLen = (this.cum[here.seg + 1] as number) - (this.cum[here.seg] as number);
      // A hop or a drop goes at its own pace (once started it is finished); a run keeps the lead (a full run once lost).
      this.speed = move !== 'run' ? segLen / this.o.hopTime : this.lost ? DOBU.move.run : leadSpeed(this.behind, this.o);
      this.s = Math.min(this.length, this.s + this.speed * dt);
    }
    if (!this.lost) {
      if (this.behind > this.o.far) {
        this.farT += dt;
        if (this.farT >= this.o.farFor - 1e-9) {
          this.lost = true;
          out.push('lost');
        }
      } else this.farT = 0;
    }
    if (this.s >= this.length - 1e-9) {
      this.done = true;
      out.push('goal');
    }
    return out;
  }
}
