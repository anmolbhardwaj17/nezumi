import type { RatState } from './gait';

/**
 * Foot planting for the rat's procedural gait (P2-054, GAME.md "Rat anatomy": trot walk, foot IK). Pure: no three.js.
 *
 * Each of the four feet (FL, FR, HL, HR) runs its own stance and swing. While the rat moves, a foot's phase is the gait
 * cycle plus its offset (diagonal pairs share an offset in the trot, the pairs alternate in the bound); it is planted
 * while its phase is under the duty factor and swinging after. A planted foot is a fixed WORLD point found by a short ray
 * down at the moment it lands, and it stays there until it lifts (the IK in `footIk.ts` solves the leg to it, so it never
 * slides). A swinging foot flies from where it lifted to where it will land: under its home spot (where it stands at
 * rest, in the body's frame) at the middle of its next stance, predicted from the body's velocity and turn rate, on a
 * flat patch of ground (it steps off step edges). Standing still, swinging feet finish their step and planted feet stay
 * put unless the body has moved or turned away from them, then they step back under it one pair at a time.
 *
 * Units: world meters. Feet are indexed 0 FL, 1 FR, 2 HL, 3 HR (L is the rat's left, +x in the model).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GroundHit {
  /** Ground height (m, world). */
  y: number;
  /** Unit ground normal (world). */
  nx: number;
  ny: number;
  nz: number;
}

/** A short ray down at (x, z) from a little above `yRef`: the ground there, or null when there is none in reach. */
export type GroundFn = (x: number, z: number, yRef: number) => GroundHit | null;

/** P7-442: only the ground height of a `GroundFn` (NaN when there is none in reach): no hit record made per call. */
export type GroundYFn = (x: number, z: number, yRef: number) => number;
const yOnly = new WeakMap<object, GroundYFn>();
/** The height only form of a ground function: its own `groundY` when it has one (`makeRatGround`), else a wrapper. */
export function groundYOf(g: (x: number, z: number, yRef: number) => { y: number } | null): GroundYFn {
  const own = (g as { groundY?: GroundYFn }).groundY;
  if (own) return own;
  let f = yOnly.get(g);
  if (!f) {
    f = (x, z, yRef) => {
      const h = g(x, z, yRef);
      return h ? h.y : Number.NaN;
    };
    yOnly.set(g, f);
  }
  return f;
}

export const FOOT_NAMES = ['FL', 'FR', 'HL', 'HR'] as const;
export type FootName = (typeof FOOT_NAMES)[number];
export const isFront = (i: number): boolean => i < 2;

/** Foot timing of one gait. Lengths are meters at rat scale 1 (they scale with the rat). */
export interface FootGait {
  /** Ground travelled per gait cycle (m). The animator advances the gait phase by distance over this. */
  stride: number;
  /** Fraction of the cycle each foot is planted (front, hind). */
  duty: [number, number];
  /** Phase offset of each foot (cycle fractions): FL, FR, HL, HR. */
  offs: [number, number, number, number];
  /** Swing arc height (m): front, hind. */
  lift: [number, number];
  /** Home spots moved forward (+) or back (m) for this gait: front, hind. */
  reach: [number, number];
  /** Heel (hind) and palm (front) lift at the end of stance (rad), the toe off. */
  toeOff: [number, number];
  /** How far a swinging foot moves out sideways at mid swing (m): front, hind (the hind foot passes outside the haunch). */
  out: [number, number];
}

/**
 * Trot walk and sneak: diagonal pairs (FL with HR, FR with HL) share a phase, so they move together exactly. Sneak is the
 * same trot, lower and slower with longer stance. Run is the bound (P2-055): the front pair lands a little staggered,
 * the hind pair half a cycle later, with a flight in between.
 */
export const FOOT_GAITS: Partial<Record<RatState, FootGait>> = {
  walk: { stride: 0.115, duty: [0.5, 0.52], offs: [0, 0.5, 0.5, 0], lift: [0.009, 0.01], reach: [-0.005, 0], toeOff: [0.3, 0.3], out: [0.002, 0.008] },
  carry: { stride: 0.11, duty: [0.52, 0.54], offs: [0, 0.5, 0.5, 0], lift: [0.008, 0.009], reach: [-0.005, 0], toeOff: [0.3, 0.3], out: [0.002, 0.008] },
  sneak: { stride: 0.1, duty: [0.6, 0.62], offs: [0, 0.5, 0.5, 0], lift: [0.007, 0.008], reach: [-0.003, 0], toeOff: [0.25, 0.25], out: [0.002, 0.009] },
  run: { stride: 0.3, duty: [0.24, 0.3], offs: [0.06, 0, 0.56, 0.5], lift: [0.008, 0.014], reach: [-0.005, 0.0], toeOff: [0.3, 0.5], out: [0.008, 0.008] },
};

/**
 * P7-377: the planner's own step (s). The gait is made at 60 Hz: a planner call of 3 or 4 sim steps (a slow frame at 20 or
 * 15 fps, or a mission frame at time scale 4) jumps a third of the gallop's cycle and steps past whole stances, so the
 * front and hind pairs mix and two of three touch downs (and their claw foley) are lost. A longer call is walked through
 * in equal internal steps of at most this, the body and the cycle moving part way along the call on each.
 */
export const PLAN_STEP = 1 / 60;
/** Most internal steps in one planner call (a long hitch is not walked through further). */
export const PLAN_STEPS = 8;

/** A trailing planted foot lifts when, at the rate its reach is shrinking, it would have less than this share left next frame. */
const TRAIL_MARGIN = 0.01;
/** How long a step takes when the rat steps its feet back under itself standing still (s). */
export const IDLE_STEP = 0.13;
/**
 * Turning in place faster than this (rad/s, 330 deg/s: Weighty's standing turn; P2-102), a step back under the body is
 * quicker by the ratio (Balanced at 540 deg/s steps in 0.08 s) and starts at a smaller twist (by the
 * ratio), so the pair still planted while the other steps is never twisted out of reach (its foot would slide).
 */
export const IDLE_TURN_RATE = 5.8;
/** A planted foot this far (m at scale 1) from its home spot, or this far turned away (rad), steps when standing still. */
export const IDLE_STRAY = { dist: 0.014, yaw: 0.45 } as const;
/** Ground differences under a foot larger than this (m at scale 1) mean an edge: the foot looks for a flat patch. */
const EDGE = 0.003;
/** How high a swinging foot clears a step edge it passes over (m at scale 1, at the top of its arc). */
const EDGE_CLEAR = 0.006;
/**
 * A planted foot lifts once it is this far behind its girdle (m at scale 1, P2-054 attempt 2): a leg swung further back
 * folds the skin at the armpit or the hip (a fin, a teal lit crease) and the forearm vanishes into the chest. On flat
 * ground the reach lifts the feet before this; on steps and ramps this does.
 */
const TRAIL_MAX = { front: 0.012, hind: 0.016 } as const;
/** How far a landing spot may move to stay off an edge (m at scale 1), in this many tries each way. */
const EDGE_SEARCH = { step: 0.006, tries: 7 } as const;
/** Foot extent around the contact point along its heading (m at scale 1): heel side (hind longer) and toe side. */
const EXTENT = { front: [0.015, 0.008], hind: [0.031, 0.012] } as const;

export interface FootState {
  stance: boolean;
  /** The contact point the IK puts the foot on this frame (planted point in stance, the arc in swing). */
  pos: Vec3;
  /** Ground normal under the foot (planted) or the blend toward the landing spot's (swing). */
  normal: Vec3;
  /** Heading of the foot (world yaw, 0 faces +z). Locked while planted. */
  yaw: number;
  /** Least heel or palm lift this frame (rad): the toe off late in stance, the curl in swing. */
  lift: number;
  /** Swing progress 0..1 (1 while planted). */
  s: number;
  /** Swing duration (s). */
  dur: number;
  /** Height of this foot's support for the body (m): the planted point, or the blend toward the landing spot. */
  support: number;
  /** Planted point (valid in stance). */
  plant: Vec3;
  plantNormal: Vec3;
  /** Lift off point, landing target, and the heel lift at lift off (swing); where the body was at lift off. */
  from: Vec3;
  bodyAtLift: Vec3;
  fromYaw: number;
  fromLift: number;
  to: Vec3;
  toNormal: Vec3;
  toYaw: number;
  /**
   * Swing progress when the foot's phase entered its swing (the rest of the swing follows the phase from there), or -1
   * while a foot that lifted early is still inside its stance phase (P2-054 attempt 2: it lands with its diagonal
   * partner at the normal touch down, not again in the middle of its own stance).
   */
  s0: number;
}

export type FootEvent = { kind: 'down' | 'up'; foot: number; t: number; cycle: number; pos: Vec3 };

export interface PlanInput {
  dt: number;
  state: RatState;
  /** True while the gait cycle runs (walk, sneak, run, carry). */
  moving: boolean;
  /** Gait cycle position (cycles, any real number) and its rate (cycles per second). */
  cycle: number;
  rate: number;
  /** Body (the owner object) world position (feet frame) and yaw, world velocity and yaw rate. */
  pos: Vec3;
  yaw: number;
  vel: Vec3;
  yawRate: number;
  /** This frame's yaw rate, unsmoothed (rad/s; optional): in place turns size their steps on it from the first frame. */
  yawRateNow?: number;
  /** Home contact spots in the body's frame (x left, y up, z forward; m, already scaled). */
  homes: readonly Vec3[];
  /** Rat scale (lengths in the gait tables are at scale 1). */
  scale: number;
  ground: GroundFn;
  /** IK strain of each foot from the last frame (leg length needed over the leg's reach, above 1 cannot reach). */
  strain?: readonly number[];
  /** Reach each leg had left last frame (share of its length; negative is out of reach even with the heel up). */
  margin?: readonly number[];
  /** Girdle joints (upper arm, thigh heads; world) and how far ahead of its girdle each contact can land for a given drop
   *  below it (m, world): landings are kept inside the leg's reach. */
  girdles?: readonly Vec3[];
  reachFwd?: (i: number, drop: number) => number;
  /** Upper arm and thigh swing back from the last solve (rad) and the most each may reach (front, hind): past it a planted
   *  foot lifts. */
  back?: readonly number[];
  backMax?: readonly [number, number];
  /** Rest height of the front and hind girdle joints over the feet (m, scaled): moves the home spots up a slope. */
  girdleH?: readonly [number, number];
}

const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const copy = (a: Vec3, b: Vec3): Vec3 => {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
  return a;
};
const frac = (x: number): number => x - Math.floor(x);
const smooth = (u: number): number => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class FootPlanner {
  readonly feet: FootState[];
  readonly events: FootEvent[] = [];
  /** Every lift off since the planner was made (a counter for probes: `events` keeps only the last 64). */
  lifts = 0;
  /** Every touch down since the planner was made (P2B-015: each one is a foot plant the claw foley sounds). */
  downs = 0;
  /** Sim clock (s), for events. */
  t = 0;
  /**
   * Seconds left of an eager re-step (P2-103): set when the rat pushes off out of a pivot or skid-turn, whose feet were
   * left planted while the body swung round. Meanwhile a planted foot out of reach lifts at once (not only late in its
   * stance), so the girdle does not sit 1 cm down into it and the push off is not a flat stretch.
   */
  eager = 0;
  private ready = false;
  private gait: FootGait | null = null;
  private readonly prevMargin = [1, 1, 1, 1];
  private readonly prevBack = [0, 0, 0, 0];
  private readonly prevPlanted = [false, false, false, false];
  private readonly fromNow = v3();
  /** P7-377: the body and cycle of the last call (`update` walks a long call from there), valid after a whole update. */
  private readonly last = { cycle: 0, pos: v3(), yaw: 0, ok: false };
  private readonly subPos = v3();
  private readonly subGirdles: Vec3[] = [v3(), v3(), v3(), v3()];
  /**
   * P7-377: how far along its call the step being planned is (1 on a call's last step). The reach and swing back the last
   * solve measured change over a whole call: an internal step part way along extrapolates them only that far.
   */
  private along = 1;

  constructor() {
    this.feet = FOOT_NAMES.map(() => ({
      stance: true,
      pos: v3(),
      normal: v3(0, 1, 0),
      yaw: 0,
      lift: 0,
      s: 1,
      dur: IDLE_STEP,
      support: 0,
      plant: v3(),
      plantNormal: v3(0, 1, 0),
      from: v3(),
      bodyAtLift: v3(),
      fromYaw: 0,
      fromLift: 0,
      to: v3(),
      toNormal: v3(0, 1, 0),
      toYaw: 0,
      s0: 0,
    }));
  }

  /** Plants every foot on the ground under its home spot (first frame, a teleport, back on the ground after the air). */
  reset(inp: PlanInput, at?: readonly Vec3[]): void {
    this.feet.forEach((f, i) => {
      const home = at?.[i] ?? this.homeWorld(inp, i, 0, v3());
      const g = inp.ground(home.x, home.z, inp.pos.y + 0.05 * inp.scale);
      const y = g ? g.y : inp.pos.y;
      f.stance = true;
      f.s = 1;
      f.plant = v3(home.x, y, home.z);
      f.plantNormal = g ? v3(g.nx, g.ny, g.nz) : v3(0, 1, 0);
      copy(f.pos, f.plant);
      copy(f.normal, f.plantNormal);
      f.yaw = inp.yaw;
      f.lift = 0;
      f.support = y;
    });
    this.ready = true;
    this.last.ok = false;
  }

  get initialised(): boolean {
    return this.ready;
  }

  /**
   * P5-005: a moving platform (a floating raft) carried the body this step: every world point of the feet moves with it
   * (turned `dyaw` about `pivot` on the level, then moved by `d`), so the planted feet stay where they stand on the deck
   * instead of hanging at the old world points (legs stretched up or back as the deck sinks or drifts).
   */
  carry(pivot: { x: number; z: number }, dyaw: number, d: Vec3): void {
    const c = Math.cos(dyaw);
    const s = Math.sin(dyaw);
    const mv = (p: Vec3): void => {
      const x = p.x - pivot.x;
      const z = p.z - pivot.z;
      p.x = pivot.x + x * c + z * s + d.x;
      p.z = pivot.z - x * s + z * c + d.z;
      p.y += d.y;
    };
    for (const f of this.feet) {
      mv(f.pos);
      mv(f.plant);
      mv(f.from);
      mv(f.to);
      mv(f.bodyAtLift);
      f.yaw += dyaw;
      f.fromYaw += dyaw;
      f.toYaw += dyaw;
      f.support += d.y;
    }
    if (this.last.ok) {
      mv(this.last.pos);
      this.last.yaw += dyaw;
    }
  }

  invalidate(): void {
    this.ready = false;
    this.last.ok = false;
  }

  /**
   * A teleport or respawn (P2-151, with `invalidate`): nothing of the last steps survives, so the feet plant and step the
   * same way whatever the rat did before (move_feel repeated in one page reads the same tail rows).
   */
  forget(): void {
    for (const f of this.feet) {
      f.dur = IDLE_STEP;
      f.from = v3();
      f.bodyAtLift = v3();
      f.fromYaw = 0;
      f.fromLift = 0;
      f.to = v3();
      f.toNormal = v3(0, 1, 0);
      f.toYaw = 0;
      f.s0 = 0;
    }
    this.prevMargin.fill(1);
    this.prevBack.fill(0);
    this.prevPlanted.fill(false);
    this.eager = 0;
    // The plant after a teleport is placed with the idle gait's reach (the old gait's reach shifted the feet up to 5 mm).
    this.gait = FOOT_GAITS.idle ?? FOOT_GAITS.walk ?? null;
    this.invalidate();
  }

  /** Where foot i's home spot will be `tau` seconds from now (body moving on at its velocity and turn rate). */
  homeWorld(inp: PlanInput, i: number, tau: number, out: Vec3, slope = true): Vec3 {
    const h = inp.homes[i] as Vec3;
    const g = this.gait;
    const reach = g ? (isFront(i) ? g.reach[0] : g.reach[1]) * inp.scale : 0;
    const turn = inp.yawRate * tau;
    const yaw = inp.yaw + turn;
    // The body follows an arc: its average heading over the interval is half the turn.
    const c = Math.cos(turn / 2);
    const s = Math.sin(turn / 2);
    const vx = inp.vel.x * c + inp.vel.z * s;
    const vz = -inp.vel.x * s + inp.vel.z * c;
    const px = inp.pos.x + vx * tau;
    const pz = inp.pos.z + vz * tau;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const hz = h.z + reach;
    // Body frame (x left, z forward) to world with yaw (forward = (sin yaw, cos yaw), left = (cos yaw, -sin yaw)).
    out.x = px + h.x * cy + hz * sy;
    out.z = pz - h.x * sy + hz * cy;
    out.y = inp.pos.y + h.y;
    if (slope && inp.girdleH) {
      // On a slope the body stands square to the ground, so a leg's foot sits where the girdle's perpendicular meets
      // the ground: uphill of the point straight below it by the girdle height x sin(slope) (14 mm on 20 degrees).
      const g = inp.ground(out.x, out.z, inp.pos.y + 0.08 * inp.scale);
      if (g && g.ny < 0.9999) {
        const hg = (isFront(i) ? inp.girdleH[0] : inp.girdleH[1]) * g.ny;
        out.x -= g.nx * hg;
        out.z -= g.nz * hg;
      }
    }
    return out;
  }

  /** The landing spot for foot i: under its predicted home, moved off an edge if it would land on one. */
  private landing(inp: PlanInput, i: number, tau: number, f: FootState, left: number): void {
    const p = this.homeWorld(inp, i, tau, f.to);
    const yaw = inp.yaw + inp.yawRate * tau;
    f.toYaw = yaw;
    const sc = inp.scale;
    const yRef = inp.pos.y + 0.05 * sc;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const ext = isFront(i) ? EXTENT.front : EXTENT.hind;
    // Inside the leg's reach at touch down: no further ahead of the girdle (where it will be then) than the leg can stretch.
    let room = Infinity;
    const gj = inp.girdles?.[i];
    if (gj && inp.reachFwd) {
      const gx = gj.x + inp.vel.x * left;
      const gz = gj.z + inp.vel.z * left;
      const gy = inp.ground(p.x, p.z, yRef)?.y ?? inp.pos.y;
      const max = inp.reachFwd(i, gj.y - gy);
      const ahead = (p.x - gx) * fx + (p.z - gz) * fz;
      if (ahead > max) {
        p.x -= fx * (ahead - max);
        p.z -= fz * (ahead - max);
      }
      room = Math.max(0, max - Math.min(ahead, max));
    }
    // Ground functions may hand back one shared hit object (the lab's, a physics wrapper): copy what is needed at once.
    const probe = (shift: number): { g: GroundHit | null; flat: boolean } => {
      const x = p.x + fx * shift;
      const z = p.z + fz * shift;
      const h = inp.ground(x, z, yRef);
      if (!h) return { g: null, flat: false };
      const g: GroundHit = { y: h.y, nx: h.nx, ny: h.ny, nz: h.nz };
      const ay = inp.ground(x - fx * ext[0] * sc, z - fz * ext[0] * sc, yRef)?.y;
      const by = inp.ground(x + fx * ext[1] * sc, z + fz * ext[1] * sc, yRef)?.y;
      const flat = ay !== undefined && by !== undefined && Math.abs(ay - g.y) < EDGE * sc && Math.abs(by - g.y) < EDGE * sc;
      return { g, flat };
    };
    let best = probe(0);
    let shift = 0;
    if (best.g && !best.flat) {
      for (let k = 1; k <= EDGE_SEARCH.tries; k++) {
        let found = false;
        // Forward first while the leg can reach it (the stance then has its whole sweep back), else back toward the body.
        for (const sgn of [1, -1]) {
          const d = sgn * k * EDGE_SEARCH.step * sc;
          if (d > room) continue;
          const r = probe(d);
          if (r.g && r.flat) {
            best = r;
            shift = d;
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }
    p.x += fx * shift;
    p.z += fz * shift;
    const g = best.g;
    p.y = g ? g.y : inp.pos.y;
    f.toNormal.x = g ? g.nx : 0;
    f.toNormal.y = g ? g.ny : 1;
    f.toNormal.z = g ? g.nz : 0;
  }

  /** Will leg i run out of reach next frame at the rate its reach has been shrinking (the margin from the last solve)? */
  private runningOut(inp: PlanInput, i: number): boolean {
    const m = inp.margin?.[i];
    if (m === undefined) return false;
    const prev = this.prevMargin[i] as number;
    const fall = Math.max(0, prev - m);
    return m - fall * 1.1 * this.along < TRAIL_MARGIN;
  }

  /** How far planted foot i is behind its girdle along the heading (m, world; negative when it is ahead). */
  private behind(inp: PlanInput, i: number, f: FootState): number {
    const g = inp.girdles?.[i];
    if (!g) return -Infinity;
    const fx = Math.sin(inp.yaw);
    const fz = Math.cos(inp.yaw);
    // Measured square to the ground: down a slope the foot under the girdle stands behind it (and ahead of it uphill).
    const n = f.plantNormal;
    const hg = (inp.girdleH ? (isFront(i) ? inp.girdleH[0] : inp.girdleH[1]) : 0) * n.y;
    return -((f.plant.x - g.x) * fx + (f.plant.z - g.z) * fz) - (n.x * fx + n.z * fz) * hg;
  }

  /** Has leg i swung back past its limit (the upper arm or thigh, last frame)? */
  private swungBack(inp: PlanInput, i: number): boolean {
    const a = inp.back?.[i];
    const lim = inp.backMax?.[isFront(i) ? 0 : 1];
    if (a === undefined || lim === undefined) return false;
    // At the rate it has been swinging back, would it pass the limit next frame?
    const prev = this.prevBack[i] as number;
    return a + (this.prevPlanted[i] ? Math.max(0, a - prev) * this.along : 0) > lim;
  }

  /** Is planted foot i behind its girdle (the leg trailing)? */
  private trailing(inp: PlanInput, i: number, f: FootState): boolean {
    const g = inp.girdles?.[i];
    if (!g) return false;
    return (f.plant.x - g.x) * Math.sin(inp.yaw) + (f.plant.z - g.z) * Math.cos(inp.yaw) < 0;
  }

  /** Desired stance of foot i for the cycle (moving), or null when standing still. */
  private phaseOf(inp: PlanInput, i: number): { stance: boolean; u: number; duty: number } | null {
    const g = this.gait;
    if (!inp.moving || !g) return null;
    const duty = isFront(i) ? g.duty[0] : g.duty[1];
    const ph = frac(inp.cycle + g.offs[i]!);
    return ph < duty ? { stance: true, u: ph / duty, duty } : { stance: false, u: (ph - duty) / (1 - duty), duty };
  }

  private liftOff(inp: PlanInput, i: number, f: FootState, s0: number, dur: number): void {
    f.stance = false;
    copy(f.from, f.plant);
    copy(f.bodyAtLift, inp.pos);
    f.fromYaw = f.yaw;
    f.fromLift = f.lift;
    f.s = Math.max(0, Math.min(0.95, s0));
    f.s0 = 0;
    f.dur = Math.max(0.03, dur);
    this.lifts++;
    this.events.push({ kind: 'up', foot: i, t: this.t, cycle: inp.cycle, pos: { ...f.plant } });
  }

  private touchDown(inp: PlanInput, i: number, f: FootState): void {
    f.stance = true;
    f.s = 1;
    copy(f.plant, f.to);
    copy(f.plantNormal, f.toNormal);
    f.yaw = f.toYaw;
    this.downs++;
    this.events.push({ kind: 'down', foot: i, t: this.t, cycle: inp.cycle, pos: { ...f.plant } });
  }

  /**
   * Plans the feet for one call of `inp.dt` s. P7-377: a call longer than `PLAN_STEP` (a slow frame, a mission frame at time
   * scale 4) is walked through in equal internal steps from the last call's body and cycle to this one's, so every
   * touch down the 60 Hz gait would make lands (with its own time) and the pairs keep their order. What the last solve
   * measured (strain, reach margin, leg swing back) is the same on every internal step, and is taken as last call's once.
   */
  update(inp: PlanInput): void {
    const L = this.last;
    const n = L.ok && this.ready && inp.dt > PLAN_STEP * 1.25 ? Math.min(PLAN_STEPS, Math.ceil(inp.dt / PLAN_STEP - 0.25)) : 1;
    if (n > 1) {
      // The gait cycle wraps (the animator keeps its phase under 64 cycles): walk the short way.
      let dc = inp.cycle - L.cycle;
      dc -= 64 * Math.round(dc / 64);
      const dyaw = wrapAngle(inp.yaw - L.yaw);
      const sub: PlanInput = { ...inp, dt: inp.dt / n, pos: this.subPos };
      const gs = inp.girdles;
      if (gs) sub.girdles = this.subGirdles;
      for (let k = 1; k < n; k++) {
        const u = k / n;
        sub.cycle = L.cycle + dc * u;
        sub.yaw = L.yaw + dyaw * u;
        this.subPos.x = L.pos.x + (inp.pos.x - L.pos.x) * u;
        this.subPos.y = L.pos.y + (inp.pos.y - L.pos.y) * u;
        this.subPos.z = L.pos.z + (inp.pos.z - L.pos.z) * u;
        if (gs) {
          // The girdles were measured where the body is drawn at the call's end: carried back with the body.
          for (let i = 0; i < 4; i++) {
            const g = gs[i] as Vec3;
            const o = this.subGirdles[i] as Vec3;
            o.x = g.x + this.subPos.x - inp.pos.x;
            o.y = g.y + this.subPos.y - inp.pos.y;
            o.z = g.z + this.subPos.z - inp.pos.z;
          }
        }
        this.along = u;
        this.step(sub, false);
      }
      this.along = 1;
      this.step({ ...inp, dt: inp.dt / n }, true);
    } else this.step(inp, true);
    L.cycle = inp.cycle;
    copy(L.pos, inp.pos);
    L.yaw = inp.yaw;
    L.ok = this.ready;
  }

  /** One planner step. `last` false: an internal step of a long call (swing feet are posed only on the last). */
  private step(inp: PlanInput, last: boolean): void {
    this.t += inp.dt;
    this.gait = FOOT_GAITS[inp.state] ?? FOOT_GAITS.walk ?? null;
    if (!this.ready) this.reset(inp);
    const g = this.gait;
    const sc = inp.scale;
    const rate = Math.max(1e-3, inp.rate);
    // Standing still: one diagonal pair may step at a time.
    let stepping = this.feet.some((f) => !f.stance);
    const eager = this.eager > 0;
    this.eager = Math.max(0, this.eager - inp.dt);
    for (let i = 0; i < 4; i++) {
      const f = this.feet[i] as FootState;
      const want = this.phaseOf(inp, i);
      const strain = inp.strain?.[i] ?? 0;
      if (f.stance) {
        if (want && !want.stance) {
          // Lift off: the swing takes the rest of this foot's cycle.
          this.liftOff(inp, i, f, want.u, (1 - want.duty) / rate);
        } else if (want && ((strain > 1.0 && (want.u > 0.5 || eager)) || (this.runningOut(inp, i) && this.trailing(inp, i, f)) || this.behind(inp, i, f) > (isFront(i) ? TRAIL_MAX.front : TRAIL_MAX.hind) * sc || this.swungBack(inp, i))) {
          // Out of reach late in stance, or trailing behind its girdle at the end of its reach (a step changed the body's
          // height): lift now rather than slide. The swing lasts until the foot's own touch down in the cycle, so the
          // diagonal pair still lands together.
          this.liftOff(inp, i, f, 0, ((1 - want.u) * want.duty + (1 - want.duty)) / rate);
          f.s0 = -1;
        } else if (!want) {
          const home = this.homeWorld(inp, i, 0, v3());
          const d = Math.hypot(home.x - f.plant.x, home.z - f.plant.z);
          const yawOff = Math.abs(wrapAngle(inp.yaw - f.yaw));
          const pair = i === 0 || i === 3 ? [0, 3] : [1, 2];
          // A fast turn in place also steps sooner (the first planted pair waits a whole step twisted).
          const turn = Math.max(Math.abs(inp.yawRate), Math.abs(inp.yawRateNow ?? 0));
          const fast = Math.min(1, IDLE_TURN_RATE / Math.max(1e-6, turn));
          if ((d > IDLE_STRAY.dist * sc || yawOff > IDLE_STRAY.yaw * fast || strain > 1.0) && !stepping) {
            // Step back under the body; the diagonal partner joins on the same frame.
            const dur = IDLE_STEP * fast;
            this.liftOff(inp, i, f, 0, dur);
            stepping = true;
            for (const k of pair) {
              const pf = this.feet[k] as FootState;
              if (k !== i && pf.stance) this.liftOff(inp, k, pf, 0, dur);
            }
          }
        }
      }
      if (!f.stance) {
        if (want && !want.stance) {
          if (f.s0 < 0) f.s0 = Math.min(0.95, f.s);
          f.s = Math.max(f.s, f.s0 + (1 - f.s0) * want.u);
        } else if (want && f.s0 >= 0 && f.s >= 0.6) {
          // The phase is back in stance: land now, on the same frame as the diagonal partner (one frame is 0.17 of a
          // cycle at the cadence up a ramp). A step from standing still that the gait caught early finishes its swing.
          f.s = 1;
        } else f.s = Math.min(want ? 0.95 : 1, f.s + inp.dt / f.dur);
        const left = Math.max(0, 1 - f.s) * f.dur;
        // Land under the home spot as it will be at the middle of the next stance: from the foot's own phase, so a foot
        // that lands a frame late (the cycle steps past its touch down at high cadence) is still aimed at its mid stance.
        let tau = left;
        if (inp.moving && g) {
          const duty = isFront(i) ? g.duty[0] : g.duty[1];
          const ph = frac(inp.cycle + g.offs[i]!);
          tau = Math.max(0, ph < duty ? duty * 0.5 - ph : 1 - ph + duty * 0.5) / rate;
        }
        this.landing(inp, i, Math.min(0.4, tau), f, left);
        if (f.s >= 1) this.touchDown(inp, i, f);
      }
      // A stance foot's pose sets its toe off lift (read at its lift off); a swinging foot's arc only matters as drawn.
      if (last || f.stance) this.pose(inp, i, f, want);
    }
    if (this.events.length > 64) this.events.splice(0, this.events.length - 64);
    if (!last) return;
    for (let i = 0; i < 4; i++) {
      this.prevMargin[i] = inp.margin?.[i] ?? 1;
      this.prevBack[i] = inp.back?.[i] ?? 0;
      this.prevPlanted[i] = (this.feet[i] as FootState).stance;
    }
    void sc;
  }

  /** The contact point, heading, normal and least lift of foot i this frame. */
  private pose(inp: PlanInput, i: number, f: FootState, want: { stance: boolean; u: number } | null): void {
    const g = this.gait;
    const front = isFront(i);
    const sc = inp.scale;
    if (f.stance) {
      copy(f.pos, f.plant);
      copy(f.normal, f.plantNormal);
      const toeOff = g ? (front ? g.toeOff[0] : g.toeOff[1]) : 0;
      // Toe off: the heel (or palm) peels up over the last part of stance.
      f.lift = want && want.stance ? toeOff * smooth((want.u - 0.55) / 0.45) : 0;
      f.support = f.plant.y;
      return;
    }
    const u = smooth(f.s);
    // The foot rises before it moves forward and stops moving forward before it sets down (it clears step edges).
    // A front paw swings forward from the start (ease out): hanging behind the shoulder while it rises folds the elbow up
    // and back into the armpit (P2-054 attempt 2). A hind foot peels off first and then swings.
    const uh = front ? 1 - (1 - smooth(f.s / 0.85)) ** 1.6 : smooth((f.s - 0.08) / 0.84);
    // The lift off point travels with the body (in its frame, not the world's): a foot that lifts at the end of its
    // reach never falls further behind before the swing carries it forward.
    const a = this.fromNow;
    a.x = f.from.x + (inp.pos.x - f.bodyAtLift.x);
    a.z = f.from.z + (inp.pos.z - f.bodyAtLift.z);
    // A foot that lifted at the very end of its reach (or past it: the body went on a frame) is pulled in toward its
    // girdle by what the leg is short, so the leg is never stretched past its length and the toes never dip into the
    // ground behind the body.
    const st = inp.strain?.[i] ?? 0;
    const gj = inp.girdles?.[i];
    if (st > 0.95 && gj && f.s < 0.5) {
      const k = Math.min(0.4, (st - 0.95) * 4) * (1 - f.s / 0.5);
      a.x += (gj.x - a.x) * k;
      a.z += (gj.z - a.z) * k;
    }
    // ... and along the ground's slope where it lifted (down a ramp a foot held at its lift off height rises into the
    // body as the body goes down; flat tiles of the step field have no slope).
    {
      const pn = f.plantNormal;
      const ny = Math.max(0.5, pn.y);
      a.y = f.from.y - (pn.x / ny) * (a.x - f.from.x) - (pn.z / ny) * (a.z - f.from.z);
    }
    const b = f.to;
    // Out to the side at mid swing (the hind foot passes outside the haunch), back in to land.
    const side = (inp.homes[i] as Vec3).x >= 0 ? 1 : -1;
    const out = (g ? (front ? g.out[0] : g.out[1]) : 0.004) * sc * Math.sin(Math.PI * Math.min(1, f.s)) * side;
    f.pos.x = a.x + (b.x - a.x) * uh + Math.cos(inp.yaw) * out;
    f.pos.z = a.z + (b.z - a.z) * uh - Math.sin(inp.yaw) * out;
    const base = a.y + (b.y - a.y) * u;
    const lift = (g ? (front ? g.lift[0] : g.lift[1]) : 0.008) * sc * (inp.moving ? 1 : 0.7);
    // Clear any step between the lift off and the landing (rays under the heel, the contact and the toes), then the arc.
    const ext = front ? EXTENT.front : EXTENT.hind;
    const hx = Math.sin(f.yaw);
    const hz = Math.cos(f.yaw);
    const yRef = Math.max(a.y, b.y) + 0.05 * sc;
    let floor = -Infinity;
    let here = Number.NaN;
    for (const d of [-ext[0], 0, ext[1]]) {
      const under = inp.ground(f.pos.x + hx * d * sc, f.pos.z + hz * d * sc, yRef);
      // Carried back to under the contact along the ground's own slope: a ramp is no edge to clear, a step still is.
      if (!under) continue;
      const y = under.y + ((under.nx * hx + under.nz * hz) / Math.max(0.5, under.ny)) * d * sc;
      floor = Math.max(floor, y);
      if (d === 0) here = y;
    }
    if (!Number.isFinite(floor)) floor = base;
    // The arc rides on the ground under the foot, not on a straight line from the lift off height to the landing height:
    // stepping up a 2 cm step the paw stays low until it reaches the edge instead of rising under the shoulder and folding
    // the leg up into the chest (P2-054 attempt 2). Without ground under it, the straight line.
    const ride = Number.isNaN(here) ? base : Math.max(here, Math.min(a.y, b.y));
    const sw = Math.min(1, f.s);
    // A front paw's arc follows its forward progress (it rises as it swings under the shoulder, not while it still hangs
    // behind it); a hind foot comes up quickly off the ground (a fast rise, a slower set down).
    const arc = front ? Math.sin(Math.PI * Math.min(1, uh)) : sw < 0.4 ? Math.sin((Math.PI / 2) * (sw / 0.4)) : Math.cos((Math.PI / 2) * ((sw - 0.4) / 0.6));
    // Over a step edge the foot clears the edge by `EDGE_CLEAR`, not by the edge plus the whole arc: a paw lifted 3 cm
    // above the lower floor folds the leg up into the chest (P2-054 attempt 2).
    f.pos.y = Math.max(ride + lift * arc, floor + EDGE_CLEAR * sc * arc);
    f.yaw = f.fromYaw + wrapAngle(f.toYaw - f.fromYaw) * u;
    const n = f.normal;
    n.x = f.plantNormal.x + (f.toNormal.x - f.plantNormal.x) * u;
    n.y = f.plantNormal.y + (f.toNormal.y - f.plantNormal.y) * u;
    n.z = f.plantNormal.z + (f.toNormal.z - f.plantNormal.z) * u;
    const nl = Math.hypot(n.x, n.y, n.z) || 1;
    n.x /= nl;
    n.y /= nl;
    n.z /= nl;
    // The foot curls through the swing and lands flat.
    const curl = front ? 0.25 : 0.12;
    f.lift = f.fromLift * (1 - u) + curl * Math.sin(Math.PI * Math.min(1, f.s)) * (inp.moving ? 1 : 0.5);
    f.support = base;
  }
}

/**
 * Touch down events of two feet paired by time: the largest lag (cycle fractions) between a touch down of one foot and
 * the nearest touch down of the other, both ways (a foot that takes an extra step, or misses one, shows as a lag). Only
 * touch downs that pass `counted` are judged; their partners may be anywhere.
 */
export function pairLag(events: readonly FootEvent[], a: number, b: number, counted: (e: FootEvent) => boolean = () => true): number {
  const da = events.filter((e) => e.kind === 'down' && e.foot === a);
  const db = events.filter((e) => e.kind === 'down' && e.foot === b);
  const oneWay = (xs: FootEvent[], ys: FootEvent[]): number => {
    let worst = 0;
    for (const e of xs) {
      if (!counted(e)) continue;
      let best = Infinity;
      for (const q of ys) best = Math.min(best, Math.abs(e.cycle - q.cycle));
      if (Number.isFinite(best)) worst = Math.max(worst, Math.min(0.5, best));
    }
    return worst;
  };
  return Math.max(oneWay(da, db), oneWay(db, da));
}
