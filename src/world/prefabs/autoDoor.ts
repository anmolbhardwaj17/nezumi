import type { Vec3Tuple } from '../../core/events';

/**
 * P3-023: an automatic sliding door (the Golden Dragon pachinko parlour's front, later a konbini's). Pure state, no three.js:
 * the region moves its panels by `open` (0 shut .. 1 open) and swaps the door's collider in and out on `changed`.
 *
 * Who opens it: the outside sensor looks for walkers (humans) in a zone in front of the door; the rat runs under its beam,
 * so a rat outside never opens it. The inside sensor (a mat switch in the windbreak vestibule) also takes the rat, so a rat
 * that slipped in behind a customer, or arrived from the hall, is let out. Once open it holds `hold` seconds after the last
 * detection, and the safety beam in the door line never closes it on anything standing in the opening (rat or human).
 */
export interface AutoDoorZone {
  /** x then z (world), min and max. */
  min: [number, number];
  max: [number, number];
}

export interface AutoDoorSpec {
  id: string;
  /** Walkers here open it (humans only). */
  outside: AutoDoorZone;
  /** Anything here opens it (humans and the rat). */
  inside: AutoDoorZone;
  /** The door line: nothing closes while something stands in it. */
  line: AutoDoorZone;
  /** Seconds from shut to fully open (and back). */
  travel: number;
  /** Seconds it stays open after the last detection. */
  hold: number;
  /** Below this opening share the door counts as shut for the collider (the gap is too small for a rat). */
  passable: number;
}

export interface AutoDoorStep {
  /** 0 shut .. 1 open. */
  open: number;
  /** `open` when the opening just got wide enough to pass (take the collider out), `shut` when it just got too narrow (put it back). */
  changed: 'open' | 'shut' | null;
  /** Who is holding it open now, or null. */
  by: 'human' | 'rat' | null;
}

const inZone = (z: AutoDoorZone, p: Vec3Tuple): boolean => p[0] >= z.min[0] && p[0] <= z.max[0] && p[2] >= z.min[1] && p[2] <= z.max[1];

/** Smooth ease of the panels' travel (slow start and stop, like the motor's ramp). */
export const doorEase = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export class AutoDoor {
  /** Linear travel share (0 shut .. 1 open); `open` is its ease. */
  private s = 0;
  private holdT = 0;
  /** Whether the door's collider is out (the opening is wide enough for a rat). */
  private passableNow = false;
  /** Who opened or holds it, for the event. */
  private lastBy: 'human' | 'rat' | null = null;
  /** Number of times it opened since the load (debug). */
  opens = 0;

  constructor(readonly spec: AutoDoorSpec) {}

  get open(): number {
    return doorEase(this.s);
  }

  /** Whether the collider is out now (an opening the rat can pass: `open` at least `spec.passable`). */
  get passable(): boolean {
    return this.passableNow;
  }

  get holder(): 'human' | 'rat' | null {
    return this.lastBy;
  }

  step(dt: number, humans: readonly Vec3Tuple[], rat: Vec3Tuple | null): AutoDoorStep {
    const S = this.spec;
    let by: 'human' | 'rat' | null = null;
    for (const h of humans) if (inZone(S.outside, h) || inZone(S.inside, h)) by = 'human';
    if (!by && rat && inZone(S.inside, rat)) by = 'rat';
    if (by) {
      this.holdT = S.hold;
      this.lastBy = by;
    } else this.holdT = Math.max(0, this.holdT - dt);
    // The safety beam: anything in the door line keeps an open (or opening) door from closing. It never opens a shut one.
    const blocked = this.s > 0 && (humans.some((h) => inZone(S.line, h)) || (rat !== null && inZone(S.line, rat)));
    const opening = this.holdT > 0 || blocked;
    const was = this.s;
    this.s = Math.min(1, Math.max(0, this.s + (opening ? dt : -dt) / Math.max(1e-3, S.travel)));
    if (was === 0 && this.s > 0) this.opens++;
    // The collider is out while the opening is wide enough for a rat (the safety beam keeps it from closing on one).
    const pass = this.open >= S.passable;
    let changed: AutoDoorStep['changed'] = null;
    if (pass !== this.passableNow) {
      this.passableNow = pass;
      changed = pass ? 'open' : 'shut';
    }
    if (this.s === 0) this.lastBy = null;
    return { open: this.open, changed, by: by ?? (this.s > 0 ? this.lastBy : null) };
  }

  /** Back to shut (a reload of the region). */
  reset(): void {
    this.s = 0;
    this.holdT = 0;
    this.passableNow = false;
    this.lastBy = null;
  }
}
