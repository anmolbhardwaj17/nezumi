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

/** A trailing planted foot lifts when, at the rate its reach is shrinking, it would have less than this share left next frame. */
const TRAIL_MARGIN = 0.01;
/** How long a step takes when the rat steps its feet back under itself standing still (s). */
export const IDLE_STEP = 0.13;
/** A planted foot this far (m at scale 1) from its home spot, or this far turned away (rad), steps when standing still. */
export const IDLE_STRAY = { dist: 0.014, yaw: 0.45 } as const;
/** Ground differences under a foot larger than this (m at scale 1) mean an edge: the foot looks for a flat patch. */
const EDGE = 0.003;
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
  /** Sim clock (s), for events. */
  t = 0;
  private ready = false;
  private gait: FootGait | null = null;
  private readonly prevMargin = [1, 1, 1, 1];
  private readonly fromNow = v3();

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
  }

  get initialised(): boolean {
    return this.ready;
  }

  invalidate(): void {
    this.ready = false;
  }

  /** Where foot i's home spot will be `tau` seconds from now (body moving on at its velocity and turn rate). */
  homeWorld(inp: PlanInput, i: number, tau: number, out: Vec3): Vec3 {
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
    return m - fall * 1.1 < TRAIL_MARGIN;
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
    f.dur = Math.max(0.03, dur);
    this.events.push({ kind: 'up', foot: i, t: this.t, cycle: inp.cycle, pos: { ...f.plant } });
  }

  private touchDown(inp: PlanInput, i: number, f: FootState): void {
    f.stance = true;
    f.s = 1;
    copy(f.plant, f.to);
    copy(f.plantNormal, f.toNormal);
    f.yaw = f.toYaw;
    this.events.push({ kind: 'down', foot: i, t: this.t, cycle: inp.cycle, pos: { ...f.plant } });
  }

  update(inp: PlanInput): void {
    this.t += inp.dt;
    this.gait = FOOT_GAITS[inp.state] ?? FOOT_GAITS.walk ?? null;
    if (!this.ready) this.reset(inp);
    const g = this.gait;
    const sc = inp.scale;
    const rate = Math.max(1e-3, inp.rate);
    // Standing still: one diagonal pair may step at a time.
    let stepping = this.feet.some((f) => !f.stance);
    for (let i = 0; i < 4; i++) {
      const f = this.feet[i] as FootState;
      const want = this.phaseOf(inp, i);
      const strain = inp.strain?.[i] ?? 0;
      if (f.stance) {
        if (want && !want.stance) {
          // Lift off: the swing takes the rest of this foot's cycle.
          this.liftOff(inp, i, f, want.u, (1 - want.duty) / rate);
        } else if (want && ((strain > 1.0 && want.u > 0.5) || (this.runningOut(inp, i) && this.trailing(inp, i, f)))) {
          // Out of reach late in stance, or trailing behind its girdle at the end of its reach (a step changed the body's
          // height): lift now rather than slide.
          this.liftOff(inp, i, f, 0, Math.min(IDLE_STEP, (1 - want.duty) / rate));
        } else if (!want) {
          const home = this.homeWorld(inp, i, 0, v3());
          const d = Math.hypot(home.x - f.plant.x, home.z - f.plant.z);
          const yawOff = Math.abs(wrapAngle(inp.yaw - f.yaw));
          const pair = i === 0 || i === 3 ? [0, 3] : [1, 2];
          if ((d > IDLE_STRAY.dist * sc || yawOff > IDLE_STRAY.yaw || strain > 1.0) && !stepping) {
            // Step back under the body; the diagonal partner joins on the same frame.
            this.liftOff(inp, i, f, 0, IDLE_STEP);
            stepping = true;
            for (const k of pair) {
              const pf = this.feet[k] as FootState;
              if (k !== i && pf.stance) this.liftOff(inp, k, pf, 0, IDLE_STEP);
            }
          }
        }
      }
      if (!f.stance) {
        if (want && !want.stance) f.s = Math.max(f.s, want.u);
        else f.s += inp.dt / f.dur;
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
      this.pose(inp, i, f, want);
    }
    if (this.events.length > 64) this.events.splice(0, this.events.length - 64);
    for (let i = 0; i < 4; i++) this.prevMargin[i] = inp.margin?.[i] ?? 1;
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
    const uh = smooth((f.s - 0.08) / 0.84);
    // The lift off point travels with the body (in its frame, not the world's): a foot that lifts at the end of its
    // reach never falls further behind before the swing carries it forward.
    const a = this.fromNow;
    a.x = f.from.x + (inp.pos.x - f.bodyAtLift.x);
    a.y = f.from.y;
    a.z = f.from.z + (inp.pos.z - f.bodyAtLift.z);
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
    // Early in the swing also look a little further ahead of the toes (a leg at the end of its reach is pulled forward).
    for (const d of [-ext[0], 0, ext[1], f.s < 0.5 ? ext[1] + 0.012 : ext[1]]) {
      const under = inp.ground(f.pos.x + hx * d * sc, f.pos.z + hz * d * sc, yRef);
      if (under) floor = Math.max(floor, under.y);
    }
    if (!Number.isFinite(floor)) floor = base;
    // The foot comes up quickly off the ground (a fast rise, a slower set down), so a toe never scrapes the step ahead.
    const sw = Math.min(1, f.s);
    const arc = sw < 0.4 ? Math.sin((Math.PI / 2) * (sw / 0.4)) : Math.cos((Math.PI / 2) * ((sw - 0.4) / 0.6));
    f.pos.y = Math.max(base, floor + 0.003 * sc * arc) + lift * arc;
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

/** Touch down events of two feet paired by time: the largest lag (cycle fractions) between foot a landing and foot b. */
export function pairLag(events: readonly FootEvent[], a: number, b: number): number {
  const da = events.filter((e) => e.kind === 'down' && e.foot === a);
  const db = events.filter((e) => e.kind === 'down' && e.foot === b);
  let worst = 0;
  for (const e of da) {
    let best = Infinity;
    for (const q of db) best = Math.min(best, Math.abs(frac(e.cycle - q.cycle + 0.5) - 0.5));
    if (Number.isFinite(best)) worst = Math.max(worst, best);
  }
  return worst;
}
