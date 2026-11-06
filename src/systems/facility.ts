import type { Vec3Tuple } from '../core/events';
import type { RegionMaskingZone } from './noiseWindows';

/**
 * P6-018 the Kujo facility's systems (GAME.md "Chapter 5 systems": Sprinklers and the master switch, Conveyor), pure:
 *   - the cable bundle: three wires, each a 2 s gnaw that keeps its progress; the third one cut opens every cage (`cages:open`)
 *   - the sprinkler valve: a 3 s held turn, the held time adds up over let goes
 *   - the sprinkler rooms: which cameras go blind, which rain zones mask noise, who leaves by the front door and who stays
 *   - the conveyor belt: the ride test, the carry move and the hum's masking
 *
 * Nothing here is tied to one room: a region lists its rooms, door route, dock posts and belts (`FacilitySet`, `BuiltRegion.belts`).
 */
export const FACILITY = {
  wires: {
    /** Wires in a bundle, and the seconds of teeth each one takes (it keeps its progress). */
    count: 3,
    seconds: 2,
    prompt: 'Bite the cables',
    /** How far from a bite the rat may stand (m). */
    reach: 0.2,
  },
  valve: {
    /** Seconds of held turn in all, the wheel's turns over them, a creak (noise, m) every second of turning. */
    hold: 3,
    turns: 1.5,
    creakEvery: 1,
    noise: 1.0,
    prompt: 'Hold to turn',
  },
  sprinklers: {
    /** What the rain does to a heard noise, in the room (a listener or a noise there). */
    mask: 0.5,
    /** Staff who stay, posted at the loading dock. */
    posted: 2,
    /** A man leaving this close (m, flat) to the door's last point is out. */
    doorReach: 0.5,
    /** The wet pools spread over this long (s). */
    wetSeconds: 5,
  },
  conveyor: {
    speed: 0.4,
    /** The hum: a step this close to the belt's line (m) is heard x`mask`. */
    mask: 0.5,
    maskRange: 1.5,
    /** Feet count as on the belt within this height over and under its top, and this far past its sides (m). */
    ride: { up: 0.035, down: 0.04, margin: 0.015 },
  },
} as const;

// ---- The cable bundle.

export interface WireCut {
  /** This cut was a new one (not a repeat). */
  fresh: boolean;
  /** Wires still whole. */
  left: number;
  /** This cut was the last: the master switch goes, the cages open. Once only. */
  open: boolean;
}

/** The bundle's state: which wires are through. The gnaw's progress and its resume are the gnaw system's (`stepGnaw`). */
export class CableBundle {
  private readonly cuts = new Set<string>();
  private opened = false;

  constructor(readonly wires: readonly string[]) {}

  get left(): number {
    return this.wires.length - this.cuts.size;
  }

  get open(): boolean {
    return this.opened;
  }

  isCut(id: string): boolean {
    return this.cuts.has(id);
  }

  cut(id: string): WireCut {
    if (!this.wires.includes(id) || this.cuts.has(id)) return { fresh: false, left: this.left, open: false };
    this.cuts.add(id);
    const open = this.left === 0 && !this.opened;
    if (open) this.opened = true;
    return { fresh: true, left: this.left, open };
  }

  reset(): void {
    this.cuts.clear();
    this.opened = false;
  }
}

// ---- The valve.

/** The wheel's turn: 0..1 of the whole hold. A let go keeps it; the next hold goes on from there (`InteractHold.resume`). */
export class ValveTurn {
  private k = 0;
  private done = false;
  private lets = 0;

  get turned(): number {
    return this.k;
  }

  get open(): boolean {
    return this.done;
  }

  /** Let goes so far. */
  get letGoes(): number {
    return this.lets;
  }

  /** Seconds of turn held so far. */
  heldSeconds(hold: number = FACILITY.valve.hold): number {
    return this.k * hold;
  }

  /** Where a new hold starts (`InteractHold.resume`). */
  resume(): number {
    return this.done ? 1 : this.k;
  }

  /** The hold moved on to `k`. */
  move(k: number): void {
    if (!this.done) this.k = Math.max(this.k, Math.min(1, k));
  }

  /** Let go at `k`: the wheel stays there. */
  letGo(k: number): void {
    if (this.done) return;
    this.move(k);
    this.lets++;
  }

  finish(): boolean {
    if (this.done) return false;
    this.done = true;
    this.k = 1;
    return true;
  }

  reset(): void {
    this.k = 0;
    this.done = false;
    this.lets = 0;
  }
}

// ---- The sprinkler rooms.

export interface FacilityRoom {
  id: string;
  min: Vec3Tuple;
  max: Vec3Tuple;
}

export const inRoom = (r: FacilityRoom, p: Vec3Tuple): boolean => p[0] >= r.min[0] && p[0] <= r.max[0] && p[1] >= r.min[1] && p[1] <= r.max[1] && p[2] >= r.min[2] && p[2] <= r.max[2];

export const roomOf = (rooms: readonly FacilityRoom[], p: Vec3Tuple): FacilityRoom | null => rooms.find((r) => inRoom(r, p)) ?? null;

/** The point of the rooms nearest to `p` (`p` itself inside one): where one rain sound stands for rain in several rooms (P6-020). */
export function nearestRoomPoint(rooms: readonly FacilityRoom[], p: Vec3Tuple): Vec3Tuple | null {
  let best: Vec3Tuple | null = null;
  let bestD = Infinity;
  for (const r of rooms) {
    const q: Vec3Tuple = [Math.min(r.max[0], Math.max(r.min[0], p[0])), Math.min(r.max[1], Math.max(r.min[1], p[1])), Math.min(r.max[2], Math.max(r.min[2], p[2]))];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/** The cameras a sprinkler rain blinds: those in its rooms, no others. */
export function camerasInRooms<T extends { id: string; pos: Vec3Tuple }>(cameras: readonly T[], rooms: readonly FacilityRoom[]): T[] {
  return cameras.filter((c) => roomOf(rooms, c.pos) !== null);
}

/** The rain's masking zones: a box per room, read at the listener and at the noise, live only while `on()` says so. */
export const rainZones = (rooms: readonly FacilityRoom[], on: () => boolean): RegionMaskingZone[] =>
  rooms.map((r) => ({
    id: `sprinklers_${r.id}`,
    center: [(r.min[0] + r.max[0]) / 2, (r.min[1] + r.max[1]) / 2, (r.min[2] + r.max[2]) / 2] as Vec3Tuple,
    radius: 0,
    box: { min: r.min, max: r.max },
    factor: FACILITY.sprinklers.mask,
    at: 'both' as const,
    live: on,
  }));

export interface DockPost {
  pos: Vec3Tuple;
  yaw: number;
}

export interface EvacPlan {
  /** The front door route, in order: the last point is the door. */
  route: readonly Vec3Tuple[];
  /** The loading dock's posts (GAME.md: two). */
  posts: readonly DockPost[];
}

export interface StaffOrders {
  leave: string[];
  post: Array<{ id: string; post: DockPost }>;
}

/**
 * Who does what when the sprinklers come on: the staff nearest the posts take them, one man a post (the nearest pairs first),
 * everyone else goes out by the front door. Ties go by the order given, so the same staff give the same orders.
 */
export function staffOrders(staff: ReadonlyArray<{ id: string; pos: Vec3Tuple }>, plan: EvacPlan): StaffOrders {
  const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const pairs: Array<{ id: string; post: DockPost; d: number; i: number }> = [];
  plan.posts.forEach((post, i) => {
    for (const s of staff) pairs.push({ id: s.id, post, d: flat(s.pos, post.pos), i });
  });
  pairs.sort((a, b) => a.d - b.d || a.i - b.i);
  const taken = new Set<string>();
  const filled = new Set<DockPost>();
  const post: StaffOrders['post'] = [];
  for (const p of pairs) {
    if (taken.has(p.id) || filled.has(p.post)) continue;
    taken.add(p.id);
    filled.add(p.post);
    post.push({ id: p.id, post: p.post });
  }
  return { leave: staff.filter((s) => !taken.has(s.id)).map((s) => s.id), post };
}

// ---- The conveyor.

/** A belt surface: it runs from `a` to `b` (x, z, world), `top` its height, `halfWidth` half its width. */
export interface BeltSpec {
  id: string;
  a: [number, number];
  b: [number, number];
  top: number;
  halfWidth: number;
  /** m/s along a to b (default `FACILITY.conveyor.speed`). */
  speed?: number;
}

export const beltLength = (b: BeltSpec): number => Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
export const beltSpeed = (b: BeltSpec): number => b.speed ?? FACILITY.conveyor.speed;

const beltDir = (b: BeltSpec): [number, number] => {
  const L = beltLength(b);
  return L > 1e-9 ? [(b.b[0] - b.a[0]) / L, (b.b[1] - b.a[1]) / L] : [1, 0];
};

/** How far along (m from `a`) and how far off the centre line (m) a point is. */
function beltLocal(b: BeltSpec, x: number, z: number): { s: number; off: number } {
  const [dx, dz] = beltDir(b);
  const px = x - b.a[0];
  const pz = z - b.a[1];
  return { s: px * dx + pz * dz, off: -px * dz + pz * dx };
}

/** True when feet stand on the belt (over its strip, at its top). */
export function onBelt(b: BeltSpec, feet: Vec3Tuple): boolean {
  const R = FACILITY.conveyor.ride;
  if (feet[1] > b.top + R.up || feet[1] < b.top - R.down) return false;
  const { s, off } = beltLocal(b, feet[0], feet[2]);
  return s >= 0 && s <= beltLength(b) && Math.abs(off) <= b.halfWidth + R.margin;
}

/** The belt's velocity (m/s, x and z). */
export function beltVelocity(b: BeltSpec): [number, number] {
  const [dx, dz] = beltDir(b);
  const v = beltSpeed(b);
  return [dx * v, dz * v];
}

/** The hum's masking zone: steps within `maskRange` of the belt's line, read at the noise. */
export const beltZone = (b: BeltSpec): RegionMaskingZone => ({
  id: `belt_${b.id}`,
  center: [b.a[0], b.top, b.a[1]],
  to: [b.b[0], b.top, b.b[1]],
  radius: FACILITY.conveyor.maskRange,
  factor: FACILITY.conveyor.mask,
  at: 'source',
  kinds: ['step'],
});

export interface BeltCarry {
  belt: BeltSpec;
  to: Vec3Tuple;
  move: Vec3Tuple;
}

export interface BeltStep {
  carried: BeltCarry | null;
  /** The rat came onto a belt this step, or left one. */
  boarded: BeltSpec | null;
  left: BeltSpec | null;
}

/** The belts of a region at run time: who is riding, and the carry. No meshes (the prefab draws a belt). */
export class BeltField {
  private riding: BeltSpec | null = null;

  constructor(readonly belts: readonly BeltSpec[]) {}

  get rider(): BeltSpec | null {
    return this.riding;
  }

  /** The belt under a point of this height, or null. */
  at(feet: Vec3Tuple): BeltSpec | null {
    return this.belts.find((b) => onBelt(b, feet)) ?? null;
  }

  /**
   * The belt's velocity under a loose thing whose middle is at (x, y, z), `half` its half height (a tipped can may rest lower or
   * higher: `half` is only the window), or null.
   */
  velocityAt(x: number, y: number, z: number, half: number): [number, number] | null {
    for (const b of this.belts) {
      const bottom = y - b.top;
      if (bottom < -0.02 || bottom > half * 1.6 + 0.04) continue;
      const { s, off } = beltLocal(b, x, z);
      if (s >= 0 && s <= beltLength(b) && Math.abs(off) <= b.halfWidth) return beltVelocity(b);
    }
    return null;
  }

  /** One step after the rat's own: `feet` null while he cannot ride (knocked out), `standing` while he is on his feet. */
  step(dt: number, feet: Vec3Tuple | null, standing: boolean): BeltStep {
    const now = feet && standing ? this.at(feet) : null;
    const was = this.riding;
    this.riding = now;
    const out: BeltStep = { carried: null, boarded: now && now !== was ? now : null, left: was && now !== was ? was : null };
    if (now && feet) {
      const [vx, vz] = beltVelocity(now);
      const move: Vec3Tuple = [vx * dt, 0, vz * dt];
      out.carried = { belt: now, to: [feet[0] + move[0], feet[1], feet[2] + move[2]], move };
    }
    return out;
  }
}
