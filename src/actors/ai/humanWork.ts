import type { Vec3Tuple } from '../../core/events';

/**
 * P3-012: the work a Chapter 2 human does at his route points (pure, on the guard's clock) and the exterminator's spray at a
 * rat he sees. GAME.md "Chapter 2 systems" (Gas clouds); STORY.md Chapter 2 (Kujo Pest Control, the arcade roof).
 *
 *  - `bait` (the exterminator, M16): at a route point marked `work: 'bait'` he kneels and lays a bait box on the floor under
 *    his left hand, gets up, sprays a gas puff over the box with his wand, then stands until his wait at the point ends.
 *  - `lamp` (the maintenance worker, M18): at a point marked `work: 'lamp'` he turns to the lamp and looks up at it for his
 *    wait (his headlamp goes up with his head, so the floor round him goes dark, and he sees only what is high).
 *  - the spray at a rat: an exterminator who is not calm and sees the rat within `SPRAY_AT_RAT.range` stops, turns to it and
 *    sprays a puff between himself and the rat (at most `SPRAY_AT_RAT.ahead` m out), then goes on; once every `cooldown` s.
 *
 *  - `sweep` (P4-014: the shrine priest on the gravel, the sento attendant on the tiles): at a point marked `work: 'sweep'` he turns
 *    to the point's facing and sweeps (or scrubs) with both hands on his tool for his whole wait (`SWEEP_WORK.seconds` at least).
 *
 * The guard turns the phases into his pose (`kneel`, `spray`, `lamp`, `sweep`, gait.ts) and the events into the bus (`ai:work`), the
 * box (`GuardSystem` lays it) and the cloud (`GuardEnv.spawnGas`).
 */
export type WorkKind = 'bait' | 'lamp' | 'sweep';

/** What a route point asks for: the kind, and for a lamp the point he looks up at (world). */
export interface WorkSpec {
  kind: WorkKind;
  at?: Vec3Tuple;
}

export const BAIT_WORK = {
  /** Kneeling from 0 to `rise` (s): down in the first `down` s, the box goes on the floor at `place`. */
  down: 0.6,
  place: 1.4,
  rise: 2.0,
  /** Spraying from `rise` to `sprayEnd`, the puff at `puff`. */
  puff: 2.55,
  sprayEnd: 3.5,
  /** The whole job: his wait at the point is at least this (s). */
  seconds: 3.8,
  /** The puff over the box: radius, life (s, the contract's least), its centre over the box (m). */
  radius: 0.65,
  life: 12,
  lift: 0.2,
  /**
   * P3-031: it drifts away from the wall the box stands at, out past where he knelt, at this speed (m/s, GAME.md's least):
   * about 1.2 m over its life, across a 3 m alley's lane (M16 "spray gas clouds that drift").
   */
  drift: 0.1,
  /** Where the box goes under his left hand in his frame (m, x to his left, z ahead): the kneel pose's reach. */
  hand: [0.24, 0.36] as const,
} as const;

export const LAMP_WORK = {
  /** He looks up for his whole wait, at least this long (s). */
  seconds: 3.5,
} as const;

/** P4-014: sweeping or scrubbing at a route point: for his whole wait, at least this long (s). */
export const SWEEP_WORK = {
  seconds: 4,
} as const;

export const SPRAY_AT_RAT = {
  /** He sprays a rat he sees within this distance (m, on the floor plane) while not calm. */
  range: 2.6,
  /** The spray takes `seconds`; the puff comes `puff` s in; not again for `cooldown` s after it started. */
  seconds: 1.3,
  puff: 0.45,
  cooldown: 7,
  /** The puff's centre: toward the rat, at most `ahead` m from him and never closer than `near`, `lift` m up. */
  ahead: 1.5,
  near: 0.6,
  lift: 0.2,
  radius: 0.75,
  /** It drifts on toward the rat at this speed (m/s), and lives `life` s. */
  drift: 0.12,
  life: 14,
} as const;

/** The least wait at a work point (s): the job must fit in it. */
export const workSeconds = (kind: WorkKind): number => (kind === 'bait' ? BAIT_WORK.seconds : kind === 'sweep' ? SWEEP_WORK.seconds : LAMP_WORK.seconds);

export type WorkPose = { state: 'kneel' | 'spray' | 'lamp' | 'sweep' | 'idle'; amount: number };

/** The pose of a job `t` s in (the animator eases the amount). */
export function workPose(kind: WorkKind, t: number): WorkPose {
  if (kind === 'lamp') return { state: 'lamp', amount: 1 };
  if (kind === 'sweep') return { state: 'sweep', amount: 1 };
  if (t < BAIT_WORK.rise) return { state: 'kneel', amount: 1 };
  if (t < BAIT_WORK.sprayEnd) return { state: 'spray', amount: 1 };
  return { state: 'idle', amount: 0 };
}

export type WorkEvent = { type: 'start' } | { type: 'place' } | { type: 'puff' } | { type: 'end' };

/**
 * One job at a route point, on the guard's clock. `step` returns what happened in the step (each event once, in order); `end`
 * ends it early (he was called away) and returns the `end` event if it had not ended yet.
 */
export class WorkClock {
  t = 0;
  private placed = false;
  private puffed = false;
  private ended = false;
  private started = false;

  constructor(readonly spec: WorkSpec) {}

  get kind(): WorkKind {
    return this.spec.kind;
  }

  get done(): boolean {
    return this.ended;
  }

  /** The box is in his hand (kneeling, not yet laid). */
  get holding(): boolean {
    return this.spec.kind === 'bait' && this.started && !this.placed && !this.ended;
  }

  pose(): WorkPose {
    return workPose(this.spec.kind, this.t);
  }

  step(dt: number): WorkEvent[] {
    const out: WorkEvent[] = [];
    if (this.ended) return out;
    if (!this.started) {
      this.started = true;
      out.push({ type: 'start' });
    }
    this.t += dt;
    if (this.spec.kind === 'bait') {
      if (!this.placed && this.t >= BAIT_WORK.place) {
        this.placed = true;
        out.push({ type: 'place' });
      }
      if (!this.puffed && this.t >= BAIT_WORK.puff) {
        this.puffed = true;
        out.push({ type: 'puff' });
      }
      if (this.t >= BAIT_WORK.seconds) {
        this.ended = true;
        out.push({ type: 'end' });
      }
    }
    return out;
  }

  end(): WorkEvent[] {
    if (this.ended || !this.started) {
      this.ended = true;
      return [];
    }
    this.ended = true;
    return [{ type: 'end' }];
  }
}

/** Whether an exterminator sprays at the rat now: not calm, he sees it, it is near enough, the cooldown is over, nothing else on. */
export function wantsSpray(o: { calm: boolean; sees: boolean; dist: number; sinceLast: number; busy: boolean }): boolean {
  return !o.calm && o.sees && !o.busy && o.dist <= SPRAY_AT_RAT.range && o.sinceLast >= SPRAY_AT_RAT.cooldown;
}

/** The centre of the puff at a rat: on the line to it, `near` to `ahead` m out, `lift` m up; and its drift toward the rat. */
export function sprayAtRatCloud(from: Vec3Tuple, rat: Vec3Tuple): { pos: Vec3Tuple; drift: Vec3Tuple } {
  const dx = rat[0] - from[0];
  const dz = rat[2] - from[2];
  const d = Math.hypot(dx, dz);
  const ux = d > 1e-6 ? dx / d : 0;
  const uz = d > 1e-6 ? dz / d : 1;
  const r = Math.min(SPRAY_AT_RAT.ahead, Math.max(SPRAY_AT_RAT.near, d));
  return {
    pos: [from[0] + ux * r, Math.min(from[1], rat[1]) + SPRAY_AT_RAT.lift, from[2] + uz * r],
    drift: [ux * SPRAY_AT_RAT.drift, 0, uz * SPRAY_AT_RAT.drift],
  };
}

/** Where the bait box goes for a man at `pos` facing `yaw` (his left hand in the kneel), on his floor. */
export function baitSpot(pos: Vec3Tuple, yaw: number): Vec3Tuple {
  const [lx, lz] = BAIT_WORK.hand;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // The model faces +z and +x is its left: rotate (lx, lz) by the yaw about y.
  return [pos[0] + lx * c + lz * s, pos[1], pos[2] - lx * s + lz * c];
}
