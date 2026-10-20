import { createRng, hashSeed } from '../../core/rng';
import { footprintHit, type Footprint } from '../creatures/creatures';

/**
 * P3-009 steel balls (GAME.md "Chapter 2 systems"): pachinko balls spilled from a knocked ball box. Pure logic, a seeded
 * one way sim like the loose clutter (`world/clutter/clutter.ts`): the rat and the humans' shoes push balls, nothing pushes
 * the rat, no ball is a collider (nothing can block a route). Balls fall to the floor under them (`BallWorld.floorAt`),
 * bounce a little, roll with little friction, click off each other and off the solid footprints of the region's colliders
 * (`BallWorld.blocksAt`), and never enter one. `ballSet.ts` draws them (one InstancedMesh) and watches the boxes.
 *
 * The slip rule: a rat running (not sneaking, `BALLS.slipSpeed` or faster) over `BALLS.slipCount` or more different balls
 * under its feet within `BALLS.slipWindow` slips (0.5 s, a 1.2 m noise). The feet are a rectangle along the heading
 * (`feetBack` to `feetFront`, `feetHalf` to each side); a ball counts the first step its middle lies in it.
 */

export type V3 = [number, number, number];
type XZ = readonly [number, number];

/** Tuning. Meters, seconds, m/s. */
export const BALLS = {
  /** A pachinko ball: 11 mm across. */
  radius: 0.0055,
  /** Balls in a full box (a spill pours them all). */
  spill: 40,
  /** The spill's noise (m, the "noise 3 m" of GAME.md). */
  spillNoise: 3,
  gravity: 9.8,
  /** Floor bounce: a landing faster than `bounceFrom` comes back up at this share. */
  bounce: 0.32,
  bounceFrom: 0.25,
  /** Off a wall footprint and off another ball. */
  wallBounce: 0.45,
  ballBounce: 0.8,
  /** Rolling friction (m/s^2): steel on a hard floor rolls far. */
  rollDecel: 0.8,
  maxSpeed: 2.5,
  /** A ball on the floor slower than this for `restHold` sleeps (it still blocks and is woken by a push). */
  restSpeed: 0.01,
  restHold: 0.3,
  /** Spill: speeds out of the box's mouth, the fan's half angle (rad), the upward pop, the spread over the mouth (m). */
  spillSpeed: [0.25, 0.9] as const,
  spillFan: 0.95,
  spillPop: [0.05, 0.4] as const,
  spillSpread: 0.035,
  /** A box spills when it tips past this from upright (rad) or lands after a fall of `fallDrop` (m). */
  tipAngle: 0.95,
  fallDrop: 0.05,
  /** Only balls on the rat's floor (vertical distance) and no higher than this over it react to the rat. */
  floorTol: 0.03,
  /** Share of the rat's speed a push hands a ball. */
  take: 0.7,
  /**
   * The feet: from `feetBack` behind the feet point (the hind paws) to `feetFront` ahead (the front paws reaching), `feetHalf`
   * to each side (the paws' spread). The belly clears a ball: only the paws meet them (they count and kick them aside).
   */
  feetBack: 0.065,
  feetFront: 0.075,
  feetHalf: 0.03,
  /** Slip: this many different balls under the feet within `slipWindow` s at `slipSpeed` or faster, not sneaking. */
  slipCount: 3,
  slipWindow: 0.5,
  slipSpeed: 0.6,
  slipTime: 0.5,
  slipNoise: 1.2,
  /** A human shoe pushes balls out of this circle round his feet point. */
  shoe: 0.14,
  /** A ball clicks again only after this long. */
  tickCool: 0.08,
  /** A rolling ball asks for its floor again after moving this far (m). */
  floorRequery: 0.015,
} as const;

/** What the sim needs from the region (pure in tests: a flat floor, footprints from collider descs). */
export interface BallWorld {
  /** The top of the floor under (x, z) at or below `y` (a ray down), or null over a void. */
  floorAt(x: number, z: number, y: number): number | null;
  /** Solid footprints over a floor height (`floorFootprint`); the sim caches them per cm of floor. */
  blocksAt(floorY: number): Footprint[];
}

/** The rat as the balls see it this step. */
export interface BallRat {
  /** Feet (world). */
  pos: readonly [number, number, number];
  /** Body heading (yaw 0 faces +z). */
  yaw: number;
  /** Horizontal velocity (m/s). */
  vel: readonly [number, number];
  /** On the floor (not in the air, climbing or hidden). */
  grounded: boolean;
}

/** A human's shoe: pushes balls out of `BALLS.shoe` round its feet point at its velocity. */
export interface BallKicker {
  pos: readonly [number, number, number];
  vel: readonly [number, number];
}

/** A click: one ball hit something (`why`) at `speed`. */
export interface BallHit {
  index: number;
  pos: V3;
  speed: number;
  why: 'push' | 'kick' | 'wall' | 'ball' | 'floor';
}

export interface Ball {
  index: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** The floor top under it (its centre rests `radius` over it). */
  floor: number;
  /** Where its floor was last asked for. */
  qx: number;
  qz: number;
  spilled: boolean;
  awake: boolean;
  rest: number;
  tickT: number;
}

export interface BallStep {
  hits: BallHit[];
  /** Balls whose middle came under the rat's feet this step (indices). */
  stepped: number[];
}

/** True when a ball's middle lies under the rat's feet (the rectangle along its heading, on its floor). */
export function underFeet(b: { x: number; y: number; z: number; floor: number }, rat: BallRat): boolean {
  if (Math.abs(b.floor - rat.pos[1]) > BALLS.floorTol || b.y - b.floor > BALLS.radius + 0.02) return false;
  const fx = Math.sin(rat.yaw);
  const fz = Math.cos(rat.yaw);
  const dx = b.x - rat.pos[0];
  const dz = b.z - rat.pos[2];
  const along = dx * fx + dz * fz;
  const side = dx * fz - dz * fx;
  return along >= -BALLS.feetBack && along <= BALLS.feetFront && Math.abs(side) <= BALLS.feetHalf + BALLS.radius;
}

/**
 * The slip rule (pure): `count` different balls under the feet within the window, the rat's speed and gait. Running
 * (`BALLS.slipSpeed` or faster, not sneaking) over `BALLS.slipCount` or more slips; sneaking never does.
 */
export function shouldSlip(o: { count: number; speed: number; sneaking: boolean; grounded: boolean; slipping: boolean }): boolean {
  return o.grounded && !o.slipping && !o.sneaking && o.speed >= BALLS.slipSpeed && o.count >= BALLS.slipCount;
}

/** The balls under the rat's feet over the last `BALLS.slipWindow` s: different balls, each counted once. */
export class SlipWatch {
  private readonly seen = new Map<number, number>();

  /** Adds this step's stepped balls at time `t` and forgets the old ones; returns how many are in the window. */
  add(stepped: readonly number[], t: number): number {
    for (const i of stepped) if (!this.seen.has(i)) this.seen.set(i, t);
    for (const [i, at] of this.seen) if (t - at > BALLS.slipWindow) this.seen.delete(i);
    return this.seen.size;
  }

  get count(): number {
    return this.seen.size;
  }

  clear(): void {
    this.seen.clear();
  }
}

/**
 * Whether a ball box spills now (pure), from its pose: tipped past `BALLS.tipAngle` (`upY` is its up axis's world y), or
 * landing (its vertical speed jumped up from a fall) `BALLS.fallDrop` or more below where it rested.
 */
export function boxSpills(s: { upY: number; y: number; restY: number; vy: number; prevVy: number }): 'tip' | 'fall' | null {
  if (s.upY < Math.cos(BALLS.tipAngle)) return 'tip';
  if (s.restY - s.y >= BALLS.fallDrop && s.prevVy < -0.5 && s.vy > s.prevVy + 0.4) return 'fall';
  return null;
}

export class BallSim {
  readonly balls: Ball[] = [];
  /** How many balls are out (they are balls 0 .. spilled - 1, in spill order). */
  spilled = 0;
  private readonly seed: number;
  private serial = 0;
  private readonly blockCache = new Map<number, Footprint[]>();
  private readonly grid = new Map<number, number[]>();
  readonly stats = { spills: 0, hits: 0, maxAwake: 0, inside: 0 };

  constructor(
    readonly capacity: number,
    private readonly world: BallWorld,
    seed: string,
  ) {
    this.seed = hashSeed(seed);
    for (let i = 0; i < capacity; i++) this.balls.push({ index: i, x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, floor: 0, qx: 0, qz: 0, spilled: false, awake: false, rest: 0, tickT: BALLS.tickCool });
  }

  private blocks(floorY: number): Footprint[] {
    const k = Math.round(floorY * 100);
    let b = this.blockCache.get(k);
    if (!b) {
      b = this.world.blocksAt(floorY);
      this.blockCache.set(k, b);
    }
    return b;
  }

  /** Free floor for a ball at (x, z) over `floorY`. */
  free(x: number, z: number, floorY: number): boolean {
    for (const f of this.blocks(floorY)) if (footprintHit(f, x, z, BALLS.radius)) return false;
    return true;
  }

  get awake(): number {
    let n = 0;
    for (let i = 0; i < this.spilled; i++) if ((this.balls[i] as Ball).awake) n++;
    return n;
  }

  /**
   * Pours up to `n` balls (the next unspilled ones) out of a box's mouth at `origin`, fanned round `dir` (xz, the way the
   * mouth points or the box was going). Seeded: the same spill on the same sim gives the same balls. Returns their indices.
   */
  spill(origin: readonly [number, number, number], dir: XZ, n: number = BALLS.spill): number[] {
    const rng = createRng((this.seed ^ Math.imul(++this.serial, 0x9e3779b1)) >>> 0);
    const dl = Math.hypot(dir[0], dir[1]);
    const heading = dl > 1e-6 ? Math.atan2(dir[0], dir[1]) : rng() * Math.PI * 2;
    const out: number[] = [];
    const floor0 = this.world.floorAt(origin[0], origin[2], origin[1] + 0.02) ?? origin[1];
    for (let k = 0; k < n && this.spilled < this.capacity; k++) {
      const b = this.balls[this.spilled] as Ball;
      // Over the mouth, a little spread; a spot inside a solid is walked back toward the mouth's middle.
      const a = rng() * Math.PI * 2;
      const r = BALLS.spillSpread * Math.sqrt(rng());
      let x = origin[0] + Math.cos(a) * r;
      let z = origin[2] + Math.sin(a) * r;
      const floor = this.world.floorAt(x, z, origin[1] + 0.02) ?? floor0;
      for (let tries = 0; tries < 8 && !this.free(x, z, floor); tries++) {
        x = origin[0] + (x - origin[0]) * 0.5 + Math.sin(heading) * 0.01;
        z = origin[2] + (z - origin[2]) * 0.5 + Math.cos(heading) * 0.01;
      }
      const u = (rng() * 2 - 1) * BALLS.spillFan;
      const h = heading + u * Math.abs(u);
      const sp = BALLS.spillSpeed[0] + (BALLS.spillSpeed[1] - BALLS.spillSpeed[0]) * rng() * (1 - 0.4 * Math.abs(u));
      b.x = x;
      b.z = z;
      b.y = Math.max(origin[1] + (rng() - 0.5) * 0.02, floor + BALLS.radius);
      b.vx = Math.sin(h) * sp;
      b.vz = Math.cos(h) * sp;
      b.vy = BALLS.spillPop[0] + (BALLS.spillPop[1] - BALLS.spillPop[0]) * rng();
      b.floor = floor;
      b.qx = x;
      b.qz = z;
      b.spilled = true;
      b.awake = true;
      b.rest = 0;
      b.tickT = rng() * BALLS.tickCool;
      out.push(b.index);
      this.spilled++;
    }
    if (out.length) this.stats.spills++;
    return out;
  }

  /** Puts every ball back in its box (unspilled). */
  reset(): void {
    for (const b of this.balls) {
      b.spilled = b.awake = false;
      b.y = -10;
    }
    this.spilled = 0;
  }

  private tick(b: Ball, speed: number, why: BallHit['why'], hits: BallHit[]): void {
    if (b.tickT < BALLS.tickCool || speed < 0.05) return;
    b.tickT = 0;
    this.stats.hits++;
    hits.push({ index: b.index, pos: [b.x, b.floor + 0.005, b.z], speed: Math.round(speed * 1000) / 1000, why });
  }

  private wake(b: Ball): void {
    b.awake = true;
    b.rest = 0;
  }

  /** Moves `b` out of a circle (cx, cz, reach) along the shortest way (or `nx, nz` from its middle) where the floor is free. */
  private pushOut(b: Ball, cx: number, cz: number, nx: number, nz: number, reach: number): void {
    const px = cx + nx * (reach + 0.001);
    const pz = cz + nz * (reach + 0.001);
    if (this.free(px, pz, b.floor)) {
      b.x = px;
      b.z = pz;
    }
  }

  /** The rat's pushes (and which balls came under its feet first), then the shoes. */
  private contacts(rat: BallRat | null, kickers: readonly BallKicker[], hits: BallHit[], stepped: number[]): void {
    if (rat && rat.grounded) {
      const [rx, , rz] = rat.pos;
      const fx = Math.sin(rat.yaw);
      const fz = Math.cos(rat.yaw);
      const speed = Math.hypot(rat.vel[0], rat.vel[1]);
      for (let i = 0; i < this.spilled; i++) {
        const b = this.balls[i] as Ball;
        if (Math.abs(b.x - rx) > 0.12 || Math.abs(b.z - rz) > 0.12) continue;
        // The belly clears an 11 mm ball: only the paws meet them. A ball under the feet is counted (the slip rule) and
        // kicked out to its side of the rat's line and on along the run.
        if (!underFeet(b, rat)) continue;
        stepped.push(b.index);
        const dx = b.x - rx;
        const dz = b.z - rz;
        const sideOf = dx * fz - dz * fx;
        const side = Math.abs(sideOf) > 1e-4 ? Math.sign(sideOf) : (this.seed + b.index) & 1 ? 1 : -1;
        // Its side of the rat's line, across the heading.
        const sx = fz * side;
        const sz = -fx * side;
        const out = Math.max(0.15, speed * 0.55);
        const vx = rat.vel[0] * 0.5 * BALLS.take + sx * out;
        const vz = rat.vel[1] * 0.5 * BALLS.take + sz * out;
        this.wake(b);
        if (Math.hypot(b.vx, b.vz) < Math.hypot(vx, vz) * 0.8) {
          b.vx = vx;
          b.vz = vz;
          this.tick(b, Math.hypot(vx, vz), 'push', hits);
        }
      }
    }
    for (const k of kickers) {
      const reach = BALLS.shoe + BALLS.radius;
      const ks = Math.hypot(k.vel[0], k.vel[1]);
      for (let i = 0; i < this.spilled; i++) {
        const b = this.balls[i] as Ball;
        if (Math.abs(b.floor - k.pos[1]) > 0.05) continue;
        const dx = b.x - k.pos[0];
        const dz = b.z - k.pos[2];
        const d = Math.hypot(dx, dz);
        if (d >= reach) continue;
        const nx = d > 1e-6 ? dx / d : 1;
        const nz = d > 1e-6 ? dz / d : 0;
        this.wake(b);
        this.pushOut(b, k.pos[0], k.pos[2], nx, nz, reach);
        const sp = Math.max(0.12, ks * 0.7);
        const vx = k.vel[0] * 0.5 + nx * sp;
        const vz = k.vel[1] * 0.5 + nz * sp;
        if (Math.hypot(b.vx, b.vz) < Math.hypot(vx, vz)) {
          b.vx = vx;
          b.vz = vz;
        }
        this.tick(b, Math.hypot(vx, vz), 'kick', hits);
      }
    }
  }

  /** Ball against ball: equal masses, `ballBounce`; overlaps are pushed apart (a sleeping one is woken by a real hit). */
  private collide(hits: BallHit[]): void {
    const cell = 2 * BALLS.radius;
    const key = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
    this.grid.clear();
    for (let i = 0; i < this.spilled; i++) {
      const b = this.balls[i] as Ball;
      const k = key(Math.floor(b.x / cell), Math.floor(b.z / cell));
      const l = this.grid.get(k);
      if (l) l.push(i);
      else this.grid.set(k, [i]);
    }
    const D = 2 * BALLS.radius;
    for (let i = 0; i < this.spilled; i++) {
      const a = this.balls[i] as Ball;
      if (!a.awake) continue;
      const cx = Math.floor(a.x / cell);
      const cz = Math.floor(a.z / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const l = this.grid.get(key(cx + ox, cz + oz));
          if (!l) continue;
          for (const j of l) {
            if (j === i) continue;
            const b = this.balls[j] as Ball;
            // Each awake pair once (the lower index handles it); a sleeping partner is handled here.
            if (b.awake && j < i) continue;
            if (Math.abs(a.y - b.y) > D) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const d = Math.hypot(dx, dz);
            if (d >= D || d < 1e-7) continue;
            const nx = dx / d;
            const nz = dz / d;
            const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
            // Apart: each half the overlap where the floor is free (a sleeping ball moves only when hit for real).
            const over = (D - d) / 2 + 1e-5;
            if (vn > 0.02 || b.awake) {
              if (this.free(b.x + nx * over, b.z + nz * over, b.floor)) {
                b.x += nx * over;
                b.z += nz * over;
              }
            }
            if (this.free(a.x - nx * over, a.z - nz * over, a.floor)) {
              a.x -= nx * over;
              a.z -= nz * over;
            }
            if (vn <= 0) continue;
            const jn = ((1 + BALLS.ballBounce) / 2) * vn;
            a.vx -= jn * nx;
            a.vz -= jn * nz;
            b.vx += jn * nx;
            b.vz += jn * nz;
            if (jn > 0.02) this.wake(b);
            this.tick(a, vn, 'ball', hits);
          }
        }
      }
    }
  }

  /** Moves one awake ball by dt: gravity to its floor, a bounce, rolling friction, the walls. */
  private move(b: Ball, dt: number, hits: BallHit[]): void {
    b.tickT += dt;
    let sp = Math.hypot(b.vx, b.vz);
    if (sp > BALLS.maxSpeed) {
      b.vx *= BALLS.maxSpeed / sp;
      b.vz *= BALLS.maxSpeed / sp;
      sp = BALLS.maxSpeed;
    }
    const rest = b.floor + BALLS.radius;
    const air = b.y > rest + 1e-4 || b.vy > 0;
    if (air) {
      b.vy -= BALLS.gravity * dt;
      b.y += b.vy * dt;
      if (b.y <= rest) {
        b.y = rest;
        if (b.vy < -BALLS.bounceFrom) {
          this.tick(b, -b.vy, 'floor', hits);
          b.vy = -b.vy * BALLS.bounce;
        } else b.vy = 0;
      }
    } else if (sp > 0) {
      const k = Math.max(0, sp - BALLS.rollDecel * dt) / sp;
      b.vx *= k;
      b.vz *= k;
    }
    if (b.vx !== 0 || b.vz !== 0) {
      let nx = b.x + b.vx * dt;
      let nz = b.z + b.vz * dt;
      if (!this.free(nx, nz, b.floor)) {
        const s0 = Math.hypot(b.vx, b.vz);
        if (!this.free(nx, b.z, b.floor)) {
          b.vx *= -BALLS.wallBounce;
          nx = b.x;
        }
        if (!this.free(nx, nz, b.floor)) {
          b.vz *= -BALLS.wallBounce;
          nz = b.z;
        }
        if (!this.free(nx, nz, b.floor)) {
          nx = b.x;
          nz = b.z;
        }
        this.tick(b, s0, 'wall', hits);
      }
      b.x = nx;
      b.z = nz;
    }
    // The floor under it: asked again once it rolled `floorRequery` (off a ledge it falls).
    if (Math.hypot(b.x - b.qx, b.z - b.qz) >= BALLS.floorRequery) {
      b.qx = b.x;
      b.qz = b.z;
      const f = this.world.floorAt(b.x, b.z, b.y);
      if (f !== null && f <= b.y) b.floor = f;
    }
    const still = Math.hypot(b.vx, b.vz) < BALLS.restSpeed && b.y <= b.floor + BALLS.radius + 1e-4 && b.vy === 0;
    b.rest = still ? b.rest + dt : 0;
    if (b.rest >= BALLS.restHold) {
      b.awake = false;
      b.vx = b.vz = 0;
    }
  }

  /** One fixed step: the rat's and the shoes' pushes, ball on ball, then every awake ball moves. */
  step(dt: number, rat: BallRat | null, kickers: readonly BallKicker[] = []): BallStep {
    const hits: BallHit[] = [];
    const stepped: number[] = [];
    if (dt <= 0 || this.spilled === 0) return { hits, stepped };
    this.contacts(rat, kickers, hits, stepped);
    this.collide(hits);
    let awake = 0;
    for (let i = 0; i < this.spilled; i++) {
      const b = this.balls[i] as Ball;
      if (!b.awake) {
        b.tickT += dt;
        continue;
      }
      this.move(b, dt, hits);
      awake++;
    }
    this.stats.maxAwake = Math.max(this.stats.maxAwake, awake);
    return { hits, stepped };
  }

  /** Writes the spilled balls' instance matrices (translation only: a sphere needs no turn) into a 16 float array. */
  writeMatrices(out: Float32Array): void {
    for (let i = 0; i < this.spilled; i++) {
      const b = this.balls[i] as Ball;
      const o = i * 16;
      out[o] = 1;
      out[o + 5] = 1;
      out[o + 10] = 1;
      out[o + 15] = 1;
      out[o + 12] = b.x;
      out[o + 13] = b.y;
      out[o + 14] = b.z;
    }
  }

  /** How many spilled balls lie inside a solid footprint of their floor now (must be 0; tests and probes). */
  insideCount(): number {
    let n = 0;
    for (let i = 0; i < this.spilled; i++) {
      const b = this.balls[i] as Ball;
      if (!this.free(b.x, b.z, b.floor)) n++;
    }
    this.stats.inside = n;
    return n;
  }
}
