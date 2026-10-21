import type { Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { SqueezeGap } from '../../systems/squeeze';
import type { BalanceLine } from '../../systems/balance';

/**
 * P3-014 rat nav grid: where a rat sized body can stand, as a height field of square cells, and paths over it with the
 * Dobu-kai move set (walk, hop up to `hopUp`, drop up to `drop`). Squeeze gaps are extra edges between their two mouths
 * that a rule set may forbid (a Dobu-kai rat is too big): a path that exists only through a gap tells the actor why it
 * is blocked (`too_big`). One layer: the highest surface under `top` m over the region floor (rats live on the floor and
 * on low things; tables and shelves above `top` are left out). Pure core (`fromSampler`, tests); `fromPhysics` samples the
 * region's colliders once (a ray down per cell and a sphere for the body's room).
 *
 * P3-015: a balance line is never a floor (a Dobu-kai rat never walks one): `fromPhysics` looks through a line's collider
 * to the floor under it (and the body has room there only when the line is high enough to walk under). Cells carry a
 * connected component label per rule set (`connected`), so a search between two parts of the grid no walk, hop or drop
 * joins (the far side of a squeeze gap, a pocket behind a wall) fails at once instead of sweeping the whole grid.
 */
export interface GridRules {
  /** A height change the feet just walk (m). */
  step: number;
  hopUp: number;
  drop: number;
  /** May use squeeze edges. */
  squeeze: boolean;
}

export interface GridSpec {
  /** Corners of the area on the floor plane (x, z), m. */
  min: [number, number];
  max: [number, number];
  cell: number;
}

export interface GridPath {
  found: boolean;
  /** Cell centres from the start (excluded) to the goal, at their floor heights. */
  points: Vec3Tuple[];
  /** The squeeze gap the path goes through (the first one), or null. */
  squeeze: string | null;
  /** The mouth of that gap on the start's side. */
  mouth: Vec3Tuple | null;
}

interface SqueezeEdge {
  id: string;
  a: number;
  b: number;
  cost: number;
}

/** A cell sample: the floor height and whether the body has room there. Null: no floor (or a wall). */
export type CellSampler = (x: number, z: number) => { h: number; room: boolean } | null;

/** The balance line whose collider has the point (x, y, z) on its top (within 1 cm), or null. */
function lineAt(lines: readonly BalanceLine[], x: number, y: number, z: number): BalanceLine | null {
  for (const l of lines) {
    for (let i = 1; i < l.points.length; i++) {
      const a = l.points[i - 1] as Vec3Tuple;
      const b = l.points[i] as Vec3Tuple;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len2 = dx * dx + dy * dy + dz * dz;
      const u = len2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / len2)) : 0;
      const cy = a[1] + dy * u;
      const d = Math.hypot(x - (a[0] + dx * u), y - cy, z - (a[2] + dz * u));
      // On the line's upper half (a ray from above meets its top; a crate top a pole rests on is not the pole).
      if (d <= l.radius + 0.01 && y >= cy + l.radius * 0.3) return l;
    }
  }
  return null;
}

/**
 * A balance line runs through the body standing at (x, h, z): within its radius plus the body's sideways and lower than
 * `body` m over the floor there (a pole resting on a crate top). Lines have no collider of their own in some regions, so
 * the room sphere alone would let a rival stand in the pole.
 */
function lowLine(lines: readonly BalanceLine[], x: number, h: number, z: number, radius: number, body: number): boolean {
  for (const l of lines) {
    for (let i = 1; i < l.points.length; i++) {
      const a = l.points[i - 1] as Vec3Tuple;
      const b = l.points[i] as Vec3Tuple;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const len2 = dx * dx + dz * dz;
      const u = len2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / len2)) : 0;
      const d = Math.hypot(x - (a[0] + dx * u), z - (a[2] + dz * u));
      const y = a[1] + (b[1] - a[1]) * u;
      // A margin of most of a cell: the body's centre may stand anywhere in a cell with room.
      if (d <= l.radius + radius + 0.035 && y - l.radius < h + body && y + l.radius > h - 0.02) return true;
    }
  }
  return false;
}

const SQRT2 = Math.SQRT2;
const NEIGH: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/** A binary min heap of cell indexes keyed by f. */
class Heap {
  private readonly ids: number[] = [];
  private readonly keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((keys[p] as number) <= key) break;
      ids[i] = ids[p] as number;
      keys[i] = keys[p] as number;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0] as number;
    const lastId = ids.pop() as number;
    const lastKey = keys.pop() as number;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && (keys[r] as number) < (keys[l] as number) ? r : l;
        if ((keys[c] as number) >= lastKey) break;
        ids[i] = ids[c] as number;
        keys[i] = keys[c] as number;
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

export class RatGrid {
  readonly nx: number;
  readonly nz: number;
  /** Floor height per cell (NaN: no floor). */
  readonly h: Float32Array;
  /** 1 where the body has room. */
  readonly ok: Uint8Array;
  private readonly squeezes: SqueezeEdge[] = [];
  /** Squeeze edges by cell, for the search, and a flag per cell that has one (no map lookup per expanded cell). */
  private readonly squeezeAt = new Map<number, SqueezeEdge[]>();
  private readonly squeezeCell: Uint8Array;
  /** P3-015: connected component labels per rule set (built on first use; the grid never changes). */
  private readonly labels = new Map<string, Int32Array>();

  private constructor(readonly spec: GridSpec) {
    this.nx = Math.max(1, Math.round((spec.max[0] - spec.min[0]) / spec.cell));
    this.nz = Math.max(1, Math.round((spec.max[1] - spec.min[1]) / spec.cell));
    this.h = new Float32Array(this.nx * this.nz).fill(Number.NaN);
    this.ok = new Uint8Array(this.nx * this.nz);
    this.squeezeCell = new Uint8Array(this.nx * this.nz);
  }

  /** A grid from a sampler (tests, and `fromPhysics`). */
  static fromSampler(spec: GridSpec, sample: CellSampler, gaps: readonly SqueezeGap[] = []): RatGrid {
    const g = new RatGrid(spec);
    for (let k = 0; k < g.nz; k++) {
      for (let i = 0; i < g.nx; i++) {
        const [x, z] = g.center(i, k);
        const s = sample(x, z);
        const c = k * g.nx + i;
        if (!s) continue;
        g.h[c] = s.h;
        g.ok[c] = s.room ? 1 : 0;
      }
    }
    for (const gap of gaps) g.addSqueeze(gap);
    return g;
  }

  /**
   * The grid of a physics world: a ray down from `top` over `floorY` per cell finds the floor, a sphere of `radius` from
   * `lift` over it checks the body has room (walls, crate sides, the lintel of a squeeze slot). Squeeze blockers and the
   * AI's bodies are not world colliders, so they never count. P3-015: with `stepRoom` a cell beside a step lower than
   * that keeps its room (the hop up starts there).
   */
  static fromPhysics(
    physics: PhysicsWorld,
    spec: GridSpec,
    o: { floorY: number; top: number; radius: number; lift: number; gaps: readonly SqueezeGap[]; lines?: readonly BalanceLine[]; stepRoom?: number; bodyHeight?: number },
  ): RatGrid {
    const down = { x: 0, y: -1, z: 0 };
    const from = o.floorY + o.top;
    const lines = o.lines ?? [];
    return RatGrid.fromSampler(
      spec,
      (x, z) => {
        let hit = physics.raycastWorld({ x, y: from, z }, down, o.top + 0.5, true);
        // A balance line is not a floor: look on down from just under it (P3-015).
        for (let n = 0; n < 3 && hit; n++) {
          const line = lineAt(lines, hit.point.x, hit.point.y, hit.point.z);
          if (!line) break;
          const y0 = hit.point.y - 2 * line.radius - 0.004;
          hit = y0 > o.floorY - 0.5 ? physics.raycastWorld({ x, y: y0, z }, down, y0 - (o.floorY - 0.5), true) : null;
        }
        if (!hit || hit.normal.y < 0.6) return null;
        const h = hit.point.y;
        // P3-015 `stepRoom`: beside a step no higher than that (a low crate it hops) the body still has room, so a hop
        // edge can start next to the step (the low sphere touches its side, one lifted over it does not).
        const free = (lift: number): boolean => !physics.sphereTouchesWorld({ x, y: h + lift + o.radius, z }, o.radius);
        const room = hit.toi > 1e-6 && (free(o.lift) || (o.stepRoom !== undefined && free(o.stepRoom + o.lift))) && !lowLine(lines, x, h, z, o.radius, o.bodyHeight ?? 0.15);
        return { h, room };
      },
      o.gaps,
    );
  }

  center(i: number, k: number): [number, number] {
    const c = this.spec.cell;
    return [this.spec.min[0] + (i + 0.5) * c, this.spec.min[1] + (k + 0.5) * c];
  }

  /** The cell under (x, z), or -1 outside the grid. */
  cellOf(x: number, z: number): number {
    const i = Math.floor((x - this.spec.min[0]) / this.spec.cell);
    const k = Math.floor((z - this.spec.min[1]) / this.spec.cell);
    if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) return -1;
    return k * this.nx + i;
  }

  /** The centre of cell `c` at its floor height. */
  pointOf(c: number): Vec3Tuple {
    const i = c % this.nx;
    const k = (c - i) / this.nx;
    const [x, z] = this.center(i, k);
    return [x, this.h[c] as number, z];
  }

  /** The body has room at (x, z), on a floor within `tol` m of `y` when given. */
  walkable(x: number, z: number, y?: number, tol = 0.06): boolean {
    const c = this.cellOf(x, z);
    if (c < 0 || this.ok[c] !== 1) return false;
    return y === undefined || Math.abs((this.h[c] as number) - y) <= tol;
  }

  heightAt(x: number, z: number): number | null {
    const c = this.cellOf(x, z);
    if (c < 0) return null;
    const h = this.h[c] as number;
    return Number.isNaN(h) ? null : h;
  }

  /** The walkable cell nearest (x, z) within `maxR` m (preferring heights near `y`), or -1. */
  nearest(x: number, z: number, maxR = 0.4, y?: number): number {
    const c0 = this.cellOf(x, z);
    if (c0 >= 0 && this.ok[c0] === 1 && (y === undefined || Math.abs((this.h[c0] as number) - y) < 0.3)) return c0;
    const r = Math.ceil(maxR / this.spec.cell);
    const ci = Math.floor((x - this.spec.min[0]) / this.spec.cell);
    const ck = Math.floor((z - this.spec.min[1]) / this.spec.cell);
    let best = -1;
    let bd = Infinity;
    for (let dk = -r; dk <= r; dk++) {
      for (let di = -r; di <= r; di++) {
        const i = ci + di;
        const k = ck + dk;
        if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) continue;
        const c = k * this.nx + i;
        if (this.ok[c] !== 1) continue;
        const [cx, cz] = this.center(i, k);
        const dy = y === undefined ? 0 : Math.abs((this.h[c] as number) - y) * 2;
        const d = Math.hypot(cx - x, cz - z) + dy;
        if (d < bd && Math.hypot(cx - x, cz - z) <= maxR + 1e-9) {
          bd = d;
          best = c;
        }
      }
    }
    return best;
  }

  /** A squeeze gap as an edge between the cells nearest its two mouths (a no-op when either has no room nearby). */
  addSqueeze(gap: SqueezeGap): void {
    const a = this.nearest(gap.a[0], gap.a[2], 0.25, gap.a[1]);
    const b = this.nearest(gap.b[0], gap.b[2], 0.25, gap.b[1]);
    if (a < 0 || b < 0 || a === b) return;
    const pa = this.pointOf(a);
    const pb = this.pointOf(b);
    const e: SqueezeEdge = { id: gap.id, a, b, cost: Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) + 0.2 };
    this.labels.clear();
    this.squeezes.push(e);
    for (const c of [a, b]) {
      const list = this.squeezeAt.get(c) ?? [];
      list.push(e);
      this.squeezeAt.set(c, list);
      this.squeezeCell[c] = 1;
    }
  }

  /** The move between two neighbouring cells: walk, hop (up), drop (down) or none. */
  private edge(a: number, b: number, r: GridRules): 'walk' | 'hop' | 'drop' | null {
    if (this.ok[b] !== 1) return null;
    const dh = (this.h[b] as number) - (this.h[a] as number);
    if (Math.abs(dh) <= r.step) return 'walk';
    if (dh > 0) return dh <= r.hopUp ? 'hop' : null;
    return -dh <= r.drop ? 'drop' : null;
  }

  /**
   * A* from `from` to `to` (both snapped to the nearest cell with room within 0.4 m). The path is cell centres; `squeeze`
   * names the first gap it crosses.
   */
  findPath(from: Vec3Tuple, to: Vec3Tuple, r: GridRules, maxNodes = 60000): GridPath {
    const none: GridPath = { found: false, points: [], squeeze: null, mouth: null };
    const s = this.nearest(from[0], from[2], 0.4, from[1]);
    const g = this.nearest(to[0], to[2], 0.4, to[1]);
    if (s < 0 || g < 0) return none;
    if (s === g) return { found: true, points: [this.pointOf(g)], squeeze: null, mouth: null };
    // P3-015: no walk, hop, drop (or allowed squeeze) joins the two cells: no search (a failed one sweeps the whole grid).
    const lab = this.labelsFor(r);
    if (lab[s] !== lab[g]) return none;
    const n = this.nx * this.nz;
    const cost = new Float32Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    // The squeeze edge (index in `squeezes`) a cell was reached through, or -1.
    const via = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new Heap();
    // The heuristic in cell units (no allocation in the loop): straight line distance to the goal cell.
    const nx = this.nx;
    const gi = g % nx;
    const gk = (g - gi) / nx;
    const cellM = this.spec.cell;
    const hEst = (c: number): number => {
      const ci = c % nx;
      return Math.hypot(ci - gi, (c - ci) / nx - gk) * cellM;
    };
    cost[s] = 0;
    heap.push(s, hEst(s));
    const cell = this.spec.cell;
    let seen = 0;
    while (heap.size > 0) {
      const c = heap.pop();
      if (closed[c] === 1) continue;
      closed[c] = 1;
      if (c === g) break;
      if (++seen > maxNodes) return none;
      const ci = c % this.nx;
      const ck = (c - ci) / this.nx;
      const base = cost[c] as number;
      for (const [di, dk, w] of NEIGH) {
        const i = ci + di;
        const k = ck + dk;
        if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) continue;
        const b = k * this.nx + i;
        if (closed[b] === 1) continue;
        const kind = this.edge(c, b, r);
        if (!kind) continue;
        // No corner cutting: a diagonal needs both sides walkable on the same level.
        if (di !== 0 && dk !== 0 && (this.edge(c, ck * this.nx + i, r) !== 'walk' || this.edge(c, k * this.nx + ci, r) !== 'walk')) continue;
        const nc = base + w * cell + (kind === 'walk' ? 0 : 0.25);
        if (nc < (cost[b] as number)) {
          cost[b] = nc;
          prev[b] = c;
          via[b] = -1;
          heap.push(b, nc + hEst(b));
        }
      }
      if (r.squeeze && this.squeezeCell[c] === 1) {
        for (const e of this.squeezeAt.get(c) ?? []) {
          const b = e.a === c ? e.b : e.a;
          if (closed[b] === 1) continue;
          const nc = base + e.cost;
          if (nc < (cost[b] as number)) {
            cost[b] = nc;
            prev[b] = c;
            via[b] = this.squeezes.indexOf(e);
            heap.push(b, nc + hEst(b));
          }
        }
      }
    }
    if (closed[g] !== 1) return none;
    const cells: number[] = [];
    let squeeze: string | null = null;
    let mouth: Vec3Tuple | null = null;
    for (let c = g; c !== s && c >= 0; c = prev[c] as number) {
      cells.push(c);
      const ei = via[c] as number;
      const e = ei >= 0 ? this.squeezes[ei] : undefined;
      if (e) {
        squeeze = e.id;
        const m = prev[c] as number;
        mouth = this.pointOf(m);
      }
    }
    cells.reverse();
    return { found: true, points: cells.map((c) => this.pointOf(c)), squeeze, mouth };
  }

  /**
   * P3-015: could a path join `a` and `b` (both snapped like `findPath`)? False means certainly not (they lie in parts of
   * the grid no move of the rule set joins in either direction); true is the cheap answer before a search (a drop is one
   * way, so a path may still fail). O(1) after the labels are built.
   */
  connected(a: Vec3Tuple, b: Vec3Tuple, r: GridRules): boolean {
    const s = this.nearest(a[0], a[2], 0.4, a[1]);
    const g = this.nearest(b[0], b[2], 0.4, b[1]);
    if (s < 0 || g < 0) return false;
    const lab = this.labelsFor(r);
    return lab[s] === lab[g];
  }

  /** May the search step from `c` to its neighbour `b` (offset di, dk)? The same rule as `findPath`: no corner cuts. */
  private canStep(c: number, b: number, di: number, dk: number, r: GridRules): boolean {
    if (this.ok[c] !== 1 || !this.edge(c, b, r)) return false;
    if (di === 0 || dk === 0) return true;
    const ci = c % this.nx;
    const ck = (c - ci) / this.nx;
    return this.edge(c, ck * this.nx + ci + di, r) === 'walk' && this.edge(c, (ck + dk) * this.nx + ci, r) === 'walk';
  }

  /** Component labels for a rule set: cells joined by a move either way (and by squeeze edges when allowed) share one. */
  private labelsFor(r: GridRules): Int32Array {
    const key = `${r.step}|${r.hopUp}|${r.drop}|${r.squeeze ? 1 : 0}`;
    const have = this.labels.get(key);
    if (have) return have;
    const n = this.nx * this.nz;
    const lab = new Int32Array(n).fill(-1);
    const stack: number[] = [];
    let next = 0;
    for (let c0 = 0; c0 < n; c0++) {
      if (lab[c0] !== -1 || this.ok[c0] !== 1) continue;
      const id = next++;
      lab[c0] = id;
      stack.push(c0);
      while (stack.length > 0) {
        const c = stack.pop() as number;
        const ci = c % this.nx;
        const ck = (c - ci) / this.nx;
        for (const [di, dk] of NEIGH) {
          const i = ci + di;
          const k = ck + dk;
          if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) continue;
          const b = k * this.nx + i;
          if (lab[b] !== -1 || this.ok[b] !== 1) continue;
          if (!this.canStep(c, b, di, dk, r) && !this.canStep(b, c, -di, -dk, r)) continue;
          lab[b] = id;
          stack.push(b);
        }
        if (r.squeeze && this.squeezeCell[c] === 1) {
          for (const e of this.squeezeAt.get(c) ?? []) {
            const b = e.a === c ? e.b : e.a;
            if (lab[b] !== -1) continue;
            lab[b] = id;
            stack.push(b);
          }
        }
      }
    }
    this.labels.set(key, lab);
    return lab;
  }

  /** A straight walk from `a` to `b` over cells with room and no height change past `step` (checked every half cell). */
  lineClear(a: Vec3Tuple, b: Vec3Tuple, step: number): boolean {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(len / (this.spec.cell * 0.5)));
    let y = this.heightAt(a[0], a[2]) ?? a[1];
    for (let j = 1; j <= n; j++) {
      const x = a[0] + (dx * j) / n;
      const z = a[2] + (dz * j) / n;
      const c = this.cellOf(x, z);
      if (c < 0 || this.ok[c] !== 1) return false;
      const h = this.h[c] as number;
      if (Math.abs(h - y) > step) return false;
      y = h;
    }
    return true;
  }

  /** The grid has squeeze edges (a search with squeezes allowed can find more than one without). */
  get hasSqueezes(): boolean {
    return this.squeezes.length > 0;
  }

  /** Debug: cells, how many have room, the squeeze edges. */
  info(): { nx: number; nz: number; cell: number; room: number; squeezes: string[] } {
    let room = 0;
    for (let c = 0; c < this.ok.length; c++) room += this.ok[c] as number;
    return { nx: this.nx, nz: this.nz, cell: this.spec.cell, room, squeezes: this.squeezes.map((e) => e.id) };
  }
}
