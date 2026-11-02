import type { Vec3Tuple } from '../core/events';

/**
 * Throwables (P4-007, GAME.md "Chapter 3 systems": Throwables), pure rules: no three, no physics. One `throw` press lobs the
 * ready throwable (the pouch slot, or the one a mission lends) along the camera forward to the floor under the screen centre,
 * 1 to 4 m from the rat. The pepper pellet bursts into a 0.6 m puff for 3 s: any human or cat in it, or walking into it,
 * sneezes and is blind 3 s (once per puff). The firecracker lies on its 2.5 s fuse, then bangs: an 8 m noise that ignores
 * masking; every human and cat that hears it goes to look at the spot and sleepers wake. The runtime (`world/throwables`)
 * moves the meshes, asks the guards and cats, and plays the sounds; this file holds the numbers and the timing.
 */
export const THROW = {
  /** Horizontal throw distance from the rat's feet (m): the aim is clamped into this. */
  minRange: 1,
  maxRange: 4,
  /** The camera ray looks this far for the floor under the screen centre (m). */
  aimRay: 30,
  /** The lob: flight time `flight.base + flight.perM` x the distance (s) and the arc's rise over the higher end (m). */
  flight: { base: 0.3, perM: 0.09 },
  arc: { base: 0.22, perM: 0.12 },
  /** The arc never rises closer than this under a ceiling over the rat or the landing (m). */
  headroom: 0.05,
  /** Where the throwable leaves the rat: over its feet and ahead of them (m, the mouth at a toss). */
  mouth: { up: 0.09, ahead: 0.06 },
  /** The toss's own noise (m, before the floor): a flick of the head. */
  tossNoise: 0.3,
  pellet: {
    /** The puff's radius on the floor plane (m): a human's or a cat's feet inside it breathe it. */
    radius: 0.6,
    /** Height the puff reaches over the floor it burst on (m): a cat on a shelf above it is out of it. */
    height: 1.8,
    /** Seconds the puff hangs. */
    life: 3,
    /** Seconds a sneezer is blind (perception off). */
    blind: 3,
    /** The burst's noise (m). */
    noise: 1.0,
  },
  firecracker: {
    /** Seconds from the landing to the bang. */
    fuse: 2.5,
    /** The bang's noise (m): heard through any masking. */
    bang: 8,
    /** Seconds a human stands and looks at the spot once there. */
    look: 4,
    /** How far short of the spot he stops (m). */
    standOff: 0.6,
  },
  /** A sneeze (the clip and the sound): the wind up, the snap and the recovery (s), then the eyes stay screwed up while blind. */
  sneeze: { windup: 0.42, snap: 0.1, recover: 0.38, again: 1.6 },
} as const;

/**
 * P4-039: what a peppered (blind) human still senses for his detection meter while the pepper lasts. Sight and the close
 * senses (a searching man finding a rat at his feet, an escort or a kitten in view) give nothing; hearing stays on, so a rat
 * that walks or runs past a sneezing cook still fills his meter and he goes after the sound once he can see. Sneak past.
 * `Guard` enforces it (`GuardInfo.pepperGain` splits a blind spell's meter rise into heard and seen; seen is always 0).
 */
export const PEPPER_SENSES = { sight: false, close: false, hearing: true } as const;
export type PepperSense = keyof typeof PEPPER_SENSES;
/** True when `sense` may raise the meter of a man who is `blind` (peppered) now. */
export const senseOpen = (sense: PepperSense, blind: boolean): boolean => !blind || PEPPER_SENSES[sense];

/** P5-022: `fish_scrap` (the food lure, `systems/foodLure.ts`) is granted by missions only. */
export type ThrowItem = 'pepper_pellet' | 'firecracker' | 'fish_scrap';
export const THROW_ITEMS: readonly ThrowItem[] = ['pepper_pellet', 'firecracker', 'fish_scrap'];
export const isThrowItem = (id: string | null | undefined): id is ThrowItem => id === 'pepper_pellet' || id === 'firecracker' || id === 'fish_scrap';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The aimed spot clamped to the throw range: the horizontal distance from the rat's feet to `aim` is held in 1 to 4 m along
 * the same bearing (an aim right on the rat goes `minRange` along `fallbackYaw`). P5-023: `range` is another clamp (Ginko's
 * distract marker: 1 to 5 m). Returns the floor plane point (x, z), the
 * distance and whether it was clamped.
 */
export function clampThrow(feet: Vec3Tuple, aim: Vec3Tuple, fallbackYaw: number, range: { min: number; max: number } = { min: THROW.minRange, max: THROW.maxRange }): { x: number; z: number; dist: number; clamped: boolean } {
  let dx = aim[0] - feet[0];
  let dz = aim[2] - feet[2];
  let d = Math.hypot(dx, dz);
  if (d < 1e-4) {
    dx = Math.sin(fallbackYaw);
    dz = Math.cos(fallbackYaw);
    d = 1;
    const k = range.min;
    return { x: feet[0] + dx * k, z: feet[2] + dz * k, dist: k, clamped: true };
  }
  const c = clamp(d, range.min, range.max);
  return { x: feet[0] + (dx / d) * c, z: feet[2] + (dz / d) * c, dist: c, clamped: Math.abs(c - d) > 1e-6 };
}

/** One lob: from the mouth to the landing point. `ceiling` (m, world y) caps the arc's top when something is overhead. */
export interface Lob {
  from: Vec3Tuple;
  to: Vec3Tuple;
  /** Flight seconds. */
  time: number;
  /** The rise of the arc's top over the straight line's middle (m). */
  rise: number;
}

/** The lob to a landing point: its time and its rise grow with the distance; a ceiling keeps the top under it. */
export function makeLob(from: Vec3Tuple, to: Vec3Tuple, ceiling: number | null = null): Lob {
  const d = Math.hypot(to[0] - from[0], to[2] - from[2]);
  let rise = THROW.arc.base + THROW.arc.perM * d;
  if (ceiling !== null) {
    const mid = (from[1] + to[1]) / 2;
    rise = clamp(ceiling - THROW.headroom - mid, 0.02, rise);
  }
  return { from: [...from], to: [...to], time: THROW.flight.base + THROW.flight.perM * d, rise };
}

/** Where a lob is `t` seconds after the toss (a parabola over the straight line; clamped to the landing). */
export function lobAt(l: Lob, t: number): Vec3Tuple {
  const u = clamp(t / l.time, 0, 1);
  const k = 4 * l.rise * u * (1 - u);
  return [l.from[0] + (l.to[0] - l.from[0]) * u, l.from[1] + (l.to[1] - l.from[1]) * u + k, l.from[2] + (l.to[2] - l.from[2]) * u];
}

/**
 * The throws left on a job: `uses` of each throwable (items.json `uses_per_mission`, or an upgrade's), counted per item so a
 * lent item that comes and goes with each region of a mission keeps its count. `refill` at a mission start and at every
 * checkpoint restart (and at every load outside a mission).
 */
export class ThrowPouch {
  private readonly used = new Map<string, number>();

  /** Throws of `item` left when it carries `max`. */
  left(item: string, max: number): number {
    return Math.max(0, max - (this.used.get(item) ?? 0));
  }

  /** Spends one throw of `item` (max `max`). False when none is left: the press does nothing (a third pellet). */
  use(item: string, max: number): boolean {
    if (this.left(item, max) <= 0) return false;
    this.used.set(item, (this.used.get(item) ?? 0) + 1);
    return true;
  }

  /** Every throwable is full again. */
  refill(): void {
    this.used.clear();
  }

  /** Debug staging: sets how many of `item` are left (of `max`). */
  setLeft(item: string, max: number, left: number): void {
    this.used.set(item, clamp(max - Math.floor(left), 0, max));
  }
}

/** A pepper puff on the floor: it lives `THROW.pellet.life` s; each actor it touches sneezes once. */
export class PepperPuff {
  age = 0;
  /** Actor ids it made sneeze. */
  readonly touched = new Set<string>();
  constructor(
    readonly id: string,
    readonly at: Vec3Tuple,
  ) {}

  get done(): boolean {
    return this.age >= THROW.pellet.life;
  }

  /** Advances `dt`; true while it still hangs. */
  step(dt: number): boolean {
    this.age += dt;
    return !this.done;
  }

  /** True when an actor whose feet are at `feet` stands in it (on the floor plane within the radius, not far above or below). */
  contains(feet: Vec3Tuple): boolean {
    if (this.done) return false;
    const dy = feet[1] - this.at[1];
    if (dy < -0.5 || dy > THROW.pellet.height) return false;
    return Math.hypot(feet[0] - this.at[0], feet[2] - this.at[2]) <= THROW.pellet.radius;
  }

  /** Marks `id` as touched; true the first time (it sneezes now). */
  touch(id: string): boolean {
    if (this.touched.has(id)) return false;
    this.touched.add(id);
    return true;
  }

  /** The drawn puff (0..1): a quick burst over 0.25 s, a slow rise, a fade over the last second. */
  look(): { scale: number; alpha: number; rise: number } {
    const t = this.age;
    const L = THROW.pellet.life;
    const burst = 1 - Math.pow(1 - clamp(t / 0.25, 0, 1), 3);
    const fade = clamp((L - t) / 1.0, 0, 1);
    return { scale: 0.35 + 0.65 * burst + 0.12 * clamp(t / L, 0, 1), alpha: Math.min(burst * 1.4, 1) * fade, rise: 0.12 * clamp(t / L, 0, 1) };
  }
}

/** A firecracker on its fuse: it bangs once `THROW.firecracker.fuse` s after it landed. */
export class Fuse {
  age = 0;
  banged = false;
  constructor(
    readonly id: string,
    readonly at: Vec3Tuple,
  ) {}

  /** The share of the fuse burnt (0..1). */
  get burnt(): number {
    return clamp(this.age / THROW.firecracker.fuse, 0, 1);
  }

  /** Advances `dt`; true on the step it bangs. */
  step(dt: number): boolean {
    if (this.banged) return false;
    this.age += dt;
    if (this.age < THROW.firecracker.fuse - 1e-9) return false;
    this.banged = true;
    return true;
  }
}

/** Whether a listener at `dist` m (with its hearing factor) hears the bang. Masking is never applied. */
export const hearsBang = (dist: number, hearing = 1): boolean => dist <= THROW.firecracker.bang * hearing;

/**
 * The sneeze on a human's or a cat's head and chest (rad, + nose down) `t` s after the sneeze started, with `blindLeft` s of
 * blindness to go: the head tips back on the in breath, snaps down on the sneeze, recovers; a second smaller sneeze follows
 * `again` s later; while blind the head hangs a little and the eyes are screwed shut (`eyes` 0 shut to 1 open).
 */
export function sneezePose(t: number, blindLeft: number): { head: number; chest: number; eyes: number } {
  const S = THROW.sneeze;
  const one = (u: number, k: number): { head: number; chest: number } => {
    if (u < 0) return { head: 0, chest: 0 };
    if (u < S.windup) {
      const a = Math.sin((u / S.windup) * (Math.PI / 2));
      return { head: -0.32 * a * k, chest: -0.1 * a * k };
    }
    if (u < S.windup + S.snap) {
      const a = (u - S.windup) / S.snap;
      return { head: (-0.32 + 0.8 * a) * k, chest: (-0.1 + 0.34 * a) * k };
    }
    const r = (u - S.windup - S.snap) / S.recover;
    if (r < 1) {
      const a = 1 - r * r * (3 - 2 * r);
      return { head: 0.48 * a * k, chest: 0.24 * a * k };
    }
    return { head: 0, chest: 0 };
  };
  const a = one(t, 1);
  const b = one(t - S.again, 0.6);
  const hang = blindLeft > 0 ? 0.14 * clamp(t / 0.6, 0, 1) * clamp(blindLeft / 0.4, 0, 1) : 0;
  const end = S.windup + S.snap;
  const eyes = blindLeft > 0 && t > S.windup * 0.7 ? 0.15 : t < end ? 1 - 0.85 * clamp((t - S.windup * 0.5) / (S.windup * 0.5), 0, 1) : 1;
  return { head: a.head + b.head + hang, chest: a.chest + b.chest, eyes };
}
