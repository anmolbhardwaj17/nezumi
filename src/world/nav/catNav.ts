import type { Vec3Tuple } from '../../core/events';

/**
 * P4-008 cat nav: a link graph over walk areas (decisions.md "Cat nav: a link graph"). A region lists where a cat's feet
 * may be (`CatSurface`: axis aligned rectangles at one height, each convex and free of obstacles: floors already inset
 * by the cat's body from walls and boxes, box tops and ledges at their real edges). The graph joins them with the cat's
 * moves (GAME.md "Chapter 3 systems", Shiro): walk (touching, within a step), jump up to `jumpUp`, leap a gap up to
 * `gap` (higher landings shorten it), drop up to `drop`. A link is only made when the flight is clear of the world
 * (`clear`, the region's ray test along the arc at the body's height). Never made, and listed in `refused` with the
 * reason: gaps over `gap`, jumps over `jumpUp`, drops over `drop`, surfaces narrower than `ledge`, anything through a
 * wall, and every barrier the region names (squeeze gaps, wires, cables, ropes, poles, cords, towels: a cat never
 * squeezes, climbs or walks them). Paths are Dijkstra over the link ends, then pulled tight along each link's span.
 * Pure (no three, no physics): the runtime passes the ray test.
 */
export interface CatSurface {
  id: string;
  /** x, z corners (m). */
  min: [number, number];
  max: [number, number];
  /** Height of the walking surface (m). */
  y: number;
  /** A ledge is walked along its middle with the paws in one line (fence tops, beams, shelf edges). */
  ledge?: boolean;
}

export type CatBarrierKind = 'squeeze' | 'wire' | 'cable' | 'rope' | 'pole' | 'cord' | 'towel';

/** Something a cat never uses, between two points (a line's ends, a squeeze gap's mouths). */
export interface CatBarrier {
  id: string;
  kind: CatBarrierKind;
  a: Vec3Tuple;
  b: Vec3Tuple;
  /** For the quote: the squeeze gap's height, a wire's radius. */
  size?: number;
}

export interface CatNavSpec {
  surfaces: CatSurface[];
  barriers?: CatBarrier[];
}

export type CatLinkKind = 'walk' | 'jump' | 'leap' | 'drop';

export interface CatLink {
  id: string;
  kind: CatLinkKind;
  from: string;
  to: string;
  /** Take off span on `from` and landing span on `to` (matching ends): a path picks one point along both. */
  a0: Vec3Tuple;
  a1: Vec3Tuple;
  b0: Vec3Tuple;
  b1: Vec3Tuple;
  /** Edge to edge gap between the surfaces (m) and the height change (m, + up). */
  gap: number;
  rise: number;
}

export interface CatRefusal {
  from: string;
  to: string;
  reason: string;
  gap: number;
  rise: number;
}

export interface CatPathStep {
  /** Where the cat is after this step (feet). */
  pos: Vec3Tuple;
  /** The surface it is on there. */
  surface: string;
  /** The move that brought it here from the previous step: a walk on a surface, or a link. */
  via: 'walk' | CatLinkKind;
  link?: string;
  /** For a link: the take off point (on the previous surface). */
  from?: Vec3Tuple;
  gap?: number;
  rise?: number;
}

export interface CatPath {
  found: boolean;
  steps: CatPathStep[];
  /** Planned time (s). */
  cost: number;
  /** No path: why (the start or goal is on no surface, or what a route would have needed: barrier ids and refusals). */
  reason?: string;
  needs?: string[];
}

export const CAT_MOVES = {
  /** A height change the feet just walk (m). */
  step: 0.12,
  jumpUp: 1.0,
  gap: 1.8,
  drop: 3.0,
  /** Narrowest walkable top (m). */
  ledge: 0.06,
  /** A jump up takes off within this of the face (m, horizontal); further is a leap. */
  upReach: 0.5,
  /** Leaps up: the reach drops from `gap` at this rise to nothing at `jumpUp` (an arc that has to climb travels less). */
  leapRiseFlat: 0.3,
  /** Take off and landing set back from the edges (m): a jump up starts back from the face, a landing lands on the top. */
  upBack: 0.2,
  landIn: 0.1,
  dropOut: 0.28,
  edgeIn: 0.05,
  /** Planning speeds (m/s) and the fixed time of each move (s). */
  walkSpeed: 1.0,
  moveTime: { walk: 0, jump: 0.9, leap: 0.6, drop: 0.75 },
} as const;

/** The highest a leap of horizontal `gap` may climb (m); negative means out of reach. */
export function leapRise(gap: number): number {
  const M = CAT_MOVES;
  if (gap <= M.upReach) return M.jumpUp;
  if (gap > M.gap) return -Infinity;
  const t = (gap - M.upReach) / (M.gap - M.upReach);
  return M.jumpUp + (M.leapRiseFlat - M.jumpUp) * t;
}

/**
 * The flight a cat makes between two feet points: apex over the higher one, gravity arcs. Shared with the mover so the
 * clear test checks the arc the cat flies.
 */
export function catArc(kind: CatLinkKind, from: Vec3Tuple, to: Vec3Tuple): { apex: number; tUp: number; tDown: number; time: number } {
  const g = 9.81;
  const d = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const top = Math.max(from[1], to[1]);
  const clearance = kind === 'jump' ? 0.12 : kind === 'leap' ? 0.08 + 0.07 * d : 0.04;
  const apex = top + clearance;
  const tUp = Math.sqrt((2 * Math.max(0.001, apex - from[1])) / g);
  const tDown = Math.sqrt((2 * Math.max(0.001, apex - to[1])) / g);
  return { apex, tUp, tDown, time: tUp + tDown };
}

/** Feet height on the arc at share s of its time. */
export function arcY(from: Vec3Tuple, arc: { apex: number; tUp: number; tDown: number; time: number }, s: number): number {
  const t = s * arc.time;
  const g = 9.81;
  if (t <= arc.tUp) {
    const v0 = g * arc.tUp;
    return from[1] + v0 * t - 0.5 * g * t * t;
  }
  const u = t - arc.tUp;
  return arc.apex - 0.5 * g * u * u;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const lerp3 = (a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dist3 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

type Dir = '+x' | '-x' | '+z' | '-z';

/** A clear test along a segment (true: the world blocks it). */
export type CatRayTest = (from: Vec3Tuple, to: Vec3Tuple) => boolean;

export class CatNav {
  readonly surfaces: CatSurface[];
  readonly links: CatLink[] = [];
  readonly refused: CatRefusal[] = [];
  readonly barriers: CatBarrier[];
  /** Surfaces too narrow for a cat (left out). */
  readonly narrow: Array<{ id: string; width: number }> = [];
  private readonly byId = new Map<string, CatSurface>();

  constructor(spec: CatNavSpec, private readonly blocked: CatRayTest = () => false) {
    this.surfaces = [];
    for (const s of spec.surfaces) {
      const w = Math.min(s.max[0] - s.min[0], s.max[1] - s.min[1]);
      if (w < CAT_MOVES.ledge - 1e-6) {
        this.narrow.push({ id: s.id, width: r3(w) });
        continue;
      }
      this.surfaces.push(s);
      this.byId.set(s.id, s);
    }
    this.barriers = [...(spec.barriers ?? [])];
    for (let i = 0; i < this.surfaces.length; i++) for (let j = 0; j < this.surfaces.length; j++) if (i !== j) this.pair(this.surfaces[i] as CatSurface, this.surfaces[j] as CatSurface);
  }

  surface(id: string): CatSurface | undefined {
    return this.byId.get(id);
  }

  /** Every way from A onto B (one per facing side whose spans overlap). */
  private pair(A: CatSurface, B: CatSurface): void {
    const M = CAT_MOVES;
    const rise = B.y - A.y;
    for (const dir of ['+x', '-x', '+z', '-z'] as Dir[]) {
      const ax = dir[1] === 'x';
      const sgn = dir[0] === '+' ? 1 : -1;
      // Along the facing edge: the span both share (the other axis).
      const o = ax ? 1 : 0;
      const lo = Math.max(A.min[o], B.min[o]);
      const hi = Math.min(A.max[o], B.max[o]);
      if (hi - lo < M.ledge - 1e-6) continue;
      const k = ax ? 0 : 1;
      const aEdge = sgn > 0 ? A.max[k] : A.min[k];
      const bEdge = sgn > 0 ? B.min[k] : B.max[k];
      let gap = (bEdge - aEdge) * sgn;
      // B reaching back under (or over) A's edge: only a real height change, with B going on past A's edge.
      let bLand = bEdge;
      if (gap < -0.02) {
        const bFar = sgn > 0 ? B.max[k] : B.min[k];
        if ((bFar - aEdge) * sgn < 0.15 || Math.abs(rise) <= M.step) continue;
        // Also not when A reaches past B on this side as well (B is under A's middle only).
        bLand = aEdge;
        gap = 0;
      }
      if (gap > 3.0) continue;
      gap = Math.max(0, gap);
      const span = (v: number, edge: number, inward: number, S: CatSurface): Vec3Tuple => {
        const c = edge + inward;
        const lo2 = S.min[k];
        const hi2 = S.max[k];
        // On a ledge crossed from the side the cat takes off and lands on its middle line.
        const cc = S.ledge && inward !== 0 ? (lo2 + hi2) / 2 : Math.min(hi2, Math.max(lo2, c));
        return ax ? [cc, S.y, v] : [v, S.y, cc];
      };
      let kind: CatLinkKind;
      let reason: string | null = null;
      if (gap <= 0.03 && Math.abs(rise) <= M.step) kind = 'walk';
      else if (rise > M.step) {
        kind = gap <= M.upReach ? 'jump' : 'leap';
        const maxRise = leapRise(gap);
        if (rise > M.jumpUp + 1e-6) reason = `jump up ${r3(rise)} m (over ${M.jumpUp})`;
        else if (gap > M.gap) reason = `gap ${r3(gap)} m (over ${M.gap})`;
        else if (rise > maxRise + 1e-6) reason = `leap ${r3(gap)} m climbing ${r3(rise)} m (at most ${r3(maxRise)})`;
      } else if (rise < -M.step) {
        kind = gap > 0.6 ? 'leap' : 'drop';
        if (-rise > M.drop + 1e-6) reason = `drop ${r3(-rise)} m (over ${M.drop})`;
        else if (gap > M.gap) reason = `gap ${r3(gap)} m (over ${M.gap})`;
      } else {
        kind = 'leap';
        if (gap > M.gap) reason = `gap ${r3(gap)} m (over ${M.gap})`;
        // Nothing to leap: the ground between is walkable at this height (two floor pieces round a corner).
        else if (this.floorBetween(A, aEdge, bEdge, k, (lo + hi) / 2, ax)) continue;
      }
      if (reason) {
        if (gap <= 2.6) this.refused.push({ from: A.id, to: B.id, reason, gap: r3(gap), rise: r3(rise) });
        continue;
      }
      // Take off and landing spans: a jump up starts back from the face, a drop lands out from it.
      const inset = Math.min(0.15, (hi - lo) * 0.25);
      const s0 = lo + inset;
      const s1 = hi - inset;
      let aIn: number;
      let bIn: number;
      if (kind === 'walk') {
        aIn = 0;
        bIn = 0;
      } else if (kind === 'jump') {
        aIn = -sgn * (M.upBack - gap);
        bIn = sgn * M.landIn;
      } else if (kind === 'drop') {
        aIn = -sgn * M.edgeIn;
        bIn = sgn * Math.max(0, M.dropOut - gap);
      } else {
        aIn = -sgn * M.edgeIn;
        bIn = sgn * M.landIn;
      }
      const a0 = span(s0, aEdge, aIn, A);
      const a1 = span(s1, aEdge, aIn, A);
      const b0 = span(s0, bLand, bIn, B);
      const b1 = span(s1, bLand, bIn, B);
      // The flight (or the step) must be clear of the world at three points along the span.
      let blockedAt: number | null = null;
      for (const t of [0.15, 0.5, 0.85]) {
        if (this.flightBlocked(kind, lerp3(a0, a1, t), lerp3(b0, b1, t))) {
          blockedAt = t;
          break;
        }
      }
      if (blockedAt !== null) {
        this.refused.push({ from: A.id, to: B.id, reason: `${kind} blocked by the world`, gap: r3(gap), rise: r3(rise) });
        continue;
      }
      this.links.push({ id: `${A.id}>${B.id}${dir}`, kind, from: A.id, to: B.id, a0, a1, b0, b1, gap: r3(gap), rise: r3(rise) });
    }
  }

  /** Some surface at A's height covers the gap between the two edges at the span's middle (sampled at 3 points). */
  private floorBetween(A: CatSurface, aEdge: number, bEdge: number, k: number, along: number, ax: boolean): boolean {
    for (const t of [0.25, 0.5, 0.75]) {
      const c = aEdge + (bEdge - aEdge) * t;
      const p: Vec3Tuple = ax ? [c, A.y, along] : [along, A.y, c];
      void k;
      const s = this.surfaceAt(p, 0.01);
      if (s && Math.abs(s.y - A.y) <= CAT_MOVES.step) return true;
    }
    return false;
  }

  /** The body along the move (0.06 and 0.2 m over the feet), segment by segment. */
  private flightBlocked(kind: CatLinkKind, a: Vec3Tuple, b: Vec3Tuple): boolean {
    if (kind === 'walk') return this.blocked([a[0], a[1] + 0.1, a[2]], [b[0], b[1] + 0.1, b[2]]);
    const arc = catArc(kind, a, b);
    const n = 8;
    let prev: Vec3Tuple | null = null;
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const p: Vec3Tuple = [a[0] + (b[0] - a[0]) * s, arcY(a, arc, s), a[2] + (b[2] - a[2]) * s];
      if (prev) for (const h of [0.06, 0.2]) if (this.blocked([prev[0], prev[1] + h, prev[2]], [p[0], p[1] + h, p[2]])) return true;
      prev = p;
    }
    return false;
  }

  /** The surface the feet at `p` stand on (inside its rectangle, within 0.15 m of its height), or null. */
  surfaceAt(p: Vec3Tuple, slack = 0.03): CatSurface | null {
    let best: CatSurface | null = null;
    let bd = Infinity;
    for (const s of this.surfaces) {
      if (p[0] < s.min[0] - slack || p[0] > s.max[0] + slack || p[2] < s.min[1] - slack || p[2] > s.max[1] + slack) continue;
      const d = Math.abs(p[1] - s.y);
      if (d < 0.15 && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  /**
   * P4-009: the nearest point on a surface at about the height of `p` (within 0.15 m), at most `max` m away horizontally
   * (a goal inside a box footprint or a hide spot snaps to the floor round it), or null.
   */
  nearest(p: Vec3Tuple, max = 0.8): Vec3Tuple | null {
    let best: Vec3Tuple | null = null;
    let bd = max;
    for (const s of this.surfaces) {
      if (Math.abs(p[1] - s.y) >= 0.15) continue;
      const q = this.clampTo(s, p);
      const d = Math.hypot(q[0] - p[0], q[2] - p[2]);
      if (d <= bd) {
        bd = d;
        best = q;
      }
    }
    return best;
  }

  /** Nearest point on a surface. */
  private clampTo(s: CatSurface, p: Vec3Tuple): Vec3Tuple {
    return [Math.min(s.max[0], Math.max(s.min[0], p[0])), s.y, Math.min(s.max[1], Math.max(s.min[1], p[2]))];
  }

  /**
   * The quickest way from `from` to `to` (feet points). Without one, `reason` says why and `needs` lists what a route
   * would have taken: the barriers (by id) a line or gap between the two places offers, and refused moves.
   */
  path(from: Vec3Tuple, to: Vec3Tuple): CatPath {
    const S = this.surfaceAt(from, 0.08);
    const T = this.surfaceAt(to, 0.08);
    if (!S) return { found: false, steps: [], cost: 0, reason: 'start is on no cat surface' };
    if (!T) return { found: false, steps: [], cost: 0, reason: 'goal is on no cat surface', needs: this.barrierNear(to) };
    const start = this.clampTo(S, from);
    const goal = this.clampTo(T, to);
    if (S.id === T.id) return { found: true, steps: [{ pos: goal, surface: T.id, via: 'walk' }], cost: dist3(start, goal) / CAT_MOVES.walkSpeed };
    // Nodes: the start, the goal, and each link's two ends. A link end sits at the point of its span nearest to where
    // the search came from (set when it is relaxed), so long spans (floor portals) do not pull the route to their middle.
    const n = this.links.length;
    // Index: 0 start, 1 goal, 2 + 2i link i's take off, 3 + 2i its landing.
    const N = 2 + 2 * n;
    const npos: Vec3Tuple[] = new Array(N);
    npos[0] = start;
    npos[1] = goal;
    const tOf = new Float64Array(N).fill(0.5);
    const surf = (k: number): string => (k === 0 ? S.id : k === 1 ? T.id : k % 2 === 0 ? (this.links[(k - 2) / 2] as CatLink).from : (this.links[(k - 3) / 2] as CatLink).to);
    const nearestT = (a: Vec3Tuple, b: Vec3Tuple, p: Vec3Tuple): number => {
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const l2 = dx * dx + dz * dz;
      return l2 < 1e-12 ? 0.5 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / l2));
    };
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    dist[0] = 0;
    for (;;) {
      let u = -1;
      let best = Infinity;
      for (let k = 0; k < N; k++) if (!done[k] && (dist[k] as number) < best) {
        best = dist[k] as number;
        u = k;
      }
      if (u < 0 || u === 1) break;
      done[u] = 1;
      const du = dist[u] as number;
      const pu = npos[u] as Vec3Tuple;
      // A link's take off leads over the link to its landing (at the matching point of the landing span).
      if (u >= 2 && u % 2 === 0) {
        const i = (u - 2) / 2;
        const l = this.links[i] as CatLink;
        const c = CAT_MOVES.moveTime[l.kind] + (l.kind === 'drop' ? Math.max(0, -l.rise - 1) * 0.3 : 0) + (l.kind === 'jump' ? l.gap * 0.6 : 0);
        if (du + c < (dist[u + 1] as number)) {
          dist[u + 1] = du + c;
          prev[u + 1] = u;
          npos[u + 1] = lerp3(l.b0, l.b1, tOf[u] as number);
        }
      }
      // From anywhere on a surface, walk to any node on the same surface: the goal, or a link taking off from it.
      const su = surf(u);
      if (T.id === su) {
        const c = du + dist3(pu, goal) / CAT_MOVES.walkSpeed;
        if (c < (dist[1] as number)) {
          dist[1] = c;
          prev[1] = u;
        }
      }
      for (let i = 0; i < n; i++) {
        const l = this.links[i] as CatLink;
        if (l.from !== su) continue;
        const v = 2 + 2 * i;
        if (done[v]) continue;
        const t = nearestT(l.a0, l.a1, pu);
        const p = lerp3(l.a0, l.a1, t);
        const c = du + dist3(pu, p) / CAT_MOVES.walkSpeed;
        if (c < (dist[v] as number)) {
          dist[v] = c;
          prev[v] = u;
          npos[v] = p;
          tOf[v] = t;
        }
      }
    }
    if (!Number.isFinite(dist[1] as number)) {
      const needs = this.needs(S, T, goal);
      return { found: false, steps: [], cost: 0, reason: needs.length ? `no cat route (a route needs ${needs.join(', ')})` : 'no cat route', needs };
    }
    // The chain of links taken.
    const chain: CatLink[] = [];
    for (let k = 1; k !== 0; k = prev[k] as number) {
      if (k >= 3 && k % 2 === 1 && (prev[k] as number) === k - 1) chain.unshift(this.links[(k - 3) / 2] as CatLink);
      if ((prev[k] as number) < 0) break;
    }
    // Pull tight: each link's point along its span, a few sweeps of the best point given its neighbours.
    const ts = chain.map((l) => tOf[2 + 2 * this.links.indexOf(l)] as number);
    const at = (i: number, side: 'a' | 'b'): Vec3Tuple => {
      const l = chain[i] as CatLink;
      return side === 'a' ? lerp3(l.a0, l.a1, ts[i] as number) : lerp3(l.b0, l.b1, ts[i] as number);
    };
    for (let sweep = 0; sweep < 6; sweep++) {
      for (let i = 0; i < chain.length; i++) {
        const before = i === 0 ? start : at(i - 1, 'b');
        const after = i === chain.length - 1 ? goal : at(i + 1, 'a');
        const l = chain[i] as CatLink;
        let bestT = ts[i] as number;
        let bestC = Infinity;
        for (let q = 0; q <= 20; q++) {
          const t = q / 20;
          const c = dist3(before, lerp3(l.a0, l.a1, t)) + dist3(lerp3(l.b0, l.b1, t), after) + (l.kind === 'walk' ? 0 : 0.0001 * Math.abs(t - 0.5));
          if (c < bestC) {
            bestC = c;
            bestT = t;
          }
        }
        ts[i] = bestT;
      }
    }
    const steps: CatPathStep[] = [];
    for (let i = 0; i < chain.length; i++) {
      const l = chain[i] as CatLink;
      const a = at(i, 'a');
      const b = at(i, 'b');
      if (l.kind === 'walk') {
        steps.push({ pos: a, surface: l.from, via: 'walk' });
        continue;
      }
      steps.push({ pos: a, surface: l.from, via: 'walk' });
      steps.push({ pos: b, surface: l.to, via: l.kind, link: l.id, from: a, gap: l.gap, rise: l.rise });
    }
    steps.push({ pos: goal, surface: T.id, via: 'walk' });
    // Drop zero length walks.
    const tidy = steps.filter((s, i) => s.via !== 'walk' || i === 0 || dist3(s.pos, (steps[i - 1] as CatPathStep).pos) > 0.005);
    return { found: true, steps: tidy, cost: +(dist[1] as number).toFixed(3) };
  }

  /** Surfaces reachable from `S` (by links). */
  reachable(S: CatSurface): Set<string> {
    const seen = new Set<string>([S.id]);
    const queue = [S.id];
    while (queue.length) {
      const id = queue.shift() as string;
      for (const l of this.links) if (l.from === id && !seen.has(l.to)) {
        seen.add(l.to);
        queue.push(l.to);
      }
    }
    return seen;
  }

  /** What a route from S to T would need: a barrier with one end on ground S reaches and the other at T, or refused moves into T. */
  private needs(S: CatSurface, T: CatSurface, goal: Vec3Tuple): string[] {
    const reach = this.reachable(S);
    const out: string[] = [];
    const onReach = (p: Vec3Tuple): boolean => {
      const s = this.surfaceAt(p, 0.3);
      return !!s && reach.has(s.id);
    };
    const nearT = (p: Vec3Tuple): boolean => {
      const s = this.surfaceAt(p, 0.3);
      return (!!s && s.id === T.id) || dist3(p, goal) < 0.6;
    };
    for (const b of this.barriers) {
      if ((onReach(b.a) && nearT(b.b)) || (onReach(b.b) && nearT(b.a))) out.push(`${b.kind} ${b.id}${b.size ? ` (${b.size} m)` : ''}`);
    }
    // P4-009: only the nearest refused moves into T (the shortest gaps, two at most, one per reason kind), not every floor
    // piece that would need the same jump up.
    const refused = this.refused.filter((r) => r.to === T.id && reach.has(r.from)).sort((a, b) => a.gap - b.gap || Math.abs(a.rise) - Math.abs(b.rise));
    const kinds = new Set<string>();
    for (const r of refused) {
      const kind = r.reason.replace(/[\d.]+/g, '#');
      if (kinds.has(kind)) continue;
      kinds.add(kind);
      out.push(`${r.from} to ${r.to}: ${r.reason}`);
      if (kinds.size >= 2) break;
    }
    return out;
  }

  /** Barriers ending near a point off the cat's surfaces (a perch only a wire reaches). */
  private barrierNear(p: Vec3Tuple): string[] {
    return this.barriers.filter((b) => dist3(b.a, p) < 0.6 || dist3(b.b, p) < 0.6).map((b) => `${b.kind} ${b.id}`);
  }

  /** A compact listing for the debug API. */
  describe(): { surfaces: Array<{ id: string; y: number; min: [number, number]; max: [number, number]; ledge: boolean }>; links: Array<{ id: string; kind: CatLinkKind; from: string; to: string; gap: number; rise: number }>; refused: CatRefusal[]; narrow: Array<{ id: string; width: number }>; barriers: Array<{ id: string; kind: CatBarrierKind }> } {
    return {
      surfaces: this.surfaces.map((s) => ({ id: s.id, y: s.y, min: s.min, max: s.max, ledge: !!s.ledge })),
      links: this.links.map((l) => ({ id: l.id, kind: l.kind, from: l.from, to: l.to, gap: l.gap, rise: l.rise })),
      refused: this.refused,
      narrow: this.narrow,
      barriers: this.barriers.map((b) => ({ id: b.id, kind: b.kind })),
    };
  }
}

/**
 * Floor rectangles for a cat: the area `outer` (x, z corners) minus `holes` (boxes, walls, posts), each hole grown by
 * `margin` (the cat's body) and the outer area shrunk by it, cut into convex rectangles (a grid of the cut lines,
 * merged into strips along x, then strips stacked along z). `y` the floor height, ids `<prefix>_<n>`.
 */
export function floorRects(prefix: string, outer: { min: readonly [number, number]; max: readonly [number, number] }, holes: ReadonlyArray<{ min: readonly [number, number]; max: readonly [number, number] }>, margin: number, y = 0): CatSurface[] {
  const x0 = outer.min[0] + margin;
  const x1 = outer.max[0] - margin;
  const z0 = outer.min[1] + margin;
  const z1 = outer.max[1] - margin;
  const H = holes.map((h) => ({ min: [h.min[0] - margin, h.min[1] - margin] as [number, number], max: [h.max[0] + margin, h.max[1] + margin] as [number, number] }));
  const xs = [...new Set([x0, x1, ...H.flatMap((h) => [h.min[0], h.max[0]])].filter((v) => v >= x0 && v <= x1).map((v) => r3(v)))].sort((a, b) => a - b);
  const zs = [...new Set([z0, z1, ...H.flatMap((h) => [h.min[1], h.max[1]])].filter((v) => v >= z0 && v <= z1).map((v) => r3(v)))].sort((a, b) => a - b);
  const free = (i: number, j: number): boolean => {
    const cx = ((xs[i] as number) + (xs[i + 1] as number)) / 2;
    const cz = ((zs[j] as number) + (zs[j + 1] as number)) / 2;
    return !H.some((h) => cx > (h.min[0] as number) && cx < (h.max[0] as number) && cz > (h.min[1] as number) && cz < (h.max[1] as number));
  };
  // Strips along x per z row, then stack equal strips of consecutive rows.
  type R = { x0: number; x1: number; z0: number; z1: number };
  const rows: R[][] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    const row: R[] = [];
    let i = 0;
    while (i < xs.length - 1) {
      if (!free(i, j)) {
        i++;
        continue;
      }
      let e = i;
      while (e + 1 < xs.length - 1 && free(e + 1, j)) e++;
      row.push({ x0: xs[i] as number, x1: xs[e + 1] as number, z0: zs[j] as number, z1: zs[j + 1] as number });
      i = e + 1;
    }
    rows.push(row);
  }
  const out: R[] = [];
  let open: R[] = [];
  for (const row of rows) {
    const next: R[] = [];
    for (const r of row) {
      const same = open.find((o) => o.x0 === r.x0 && o.x1 === r.x1 && Math.abs(o.z1 - r.z0) < 1e-9);
      if (same) {
        same.z1 = r.z1;
        next.push(same);
      } else next.push({ ...r });
    }
    for (const o of open) if (!next.includes(o)) out.push(o);
    open = next;
  }
  out.push(...open);
  return out
    .filter((r) => r.x1 - r.x0 > 0.02 && r.z1 - r.z0 > 0.02)
    .map((r, i) => ({ id: `${prefix}_${i}`, min: [r.x0, r.z0] as [number, number], max: [r.x1, r.z1] as [number, number], y }));
}
