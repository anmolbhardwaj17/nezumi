import type { Vec3Tuple } from '../../core/events';

/**
 * The bicycle patrol (P2-020), pure: a lane (a polyline the officer rides, from off stage in, through the region and off
 * stage again) and the ride schedule. No three.js, no physics, no clock of its own: `BikeRide.step` is told the guard's
 * age (sim seconds since he spawned) every fixed step.
 *
 *   away         off stage, hidden. Lap k starts at `offset + k * period`; the bell rings `bellLead` s before it.
 *   riding       on the lane at cruise speed (accelerating after a stop)
 *   braking      the brain is no longer calm: he brakes to a stop on the lane
 *   dismounting  steps off beside the bike (the actor slides him to the side)
 *   onfoot       a normal human AI (investigate, search, return); the brain's home is the spot beside the bike
 *   mounting     back on the bike; then riding again from where he stopped
 *
 * A lap that ends late (an interrupted one) waits for the next free slot, so laps always start on the period grid.
 */
export type BikePhase = 'away' | 'riding' | 'braking' | 'dismounting' | 'onfoot' | 'mounting';

export interface BikeRideConfig {
  /** Seconds from one lap start to the next (M04: 60). */
  period: number;
  /** Start of lap 0, seconds after the spawn. */
  offset: number;
  /** Cruise speed (m/s). */
  speed: number;
  /** The bell rings this long before he enters (s). */
  bellLead: number;
  /** Braking deceleration (m/s^2) and acceleration back to cruise (m/s^2). */
  brake: number;
  accel: number;
  /** Seconds to step off and to get back on. */
  dismount: number;
  mount: number;
}

/** Defaults: a city bicycle at about 15 km/h; a firm stop from cruise in 1.3 s and 2.8 m. */
export const BIKE_RIDE: Omit<BikeRideConfig, 'period' | 'offset'> = {
  speed: 4.2,
  bellLead: 1.6,
  brake: 3.2,
  accel: 1.6,
  dismount: 0.9,
  mount: 0.8,
};

export type BikeEventType = 'bell' | 'enter' | 'brake' | 'stopped' | 'dismounted' | 'mount' | 'mounted' | 'exit';
export interface BikeEvent {
  type: BikeEventType;
  /** The lap slot being ridden (0 based). */
  lap: number;
}

/** A polyline lane with arc length lookups. Heights are kept (a lane may climb a ramp). */
export class LanePath {
  readonly points: readonly Vec3Tuple[];
  /** Arc length at each point. */
  readonly cum: readonly number[];
  readonly length: number;

  constructor(points: readonly Vec3Tuple[]) {
    if (points.length < 2) throw new Error('a bike lane needs at least two points');
    this.points = points.map((p) => [p[0], p[1], p[2]] as Vec3Tuple);
    const cum = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1] as Vec3Tuple;
      const b = points[i] as Vec3Tuple;
      cum.push((cum[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    this.cum = cum;
    this.length = cum[cum.length - 1] as number;
  }

  /** Point at arc length `s` (clamped to the lane). */
  pointAt(s: number, out: Vec3Tuple = [0, 0, 0]): Vec3Tuple {
    const t = Math.min(this.length, Math.max(0, s));
    let i = 1;
    while (i < this.cum.length - 1 && (this.cum[i] as number) < t) i++;
    const a = this.points[i - 1] as Vec3Tuple;
    const b = this.points[i] as Vec3Tuple;
    const s0 = this.cum[i - 1] as number;
    const seg = (this.cum[i] as number) - s0;
    const k = seg > 1e-9 ? (t - s0) / seg : 0;
    out[0] = a[0] + (b[0] - a[0]) * k;
    out[1] = a[1] + (b[1] - a[1]) * k;
    out[2] = a[2] + (b[2] - a[2]) * k;
    return out;
  }

  /**
   * Heading at `s` (yaw, 0 faces +z): toward the point `ahead` m further along, so the bike turns smoothly through a corner
   * instead of snapping at each vertex. At the end it keeps the last segment's heading.
   */
  yawAt(s: number, ahead = 0.9): number {
    const a = this.pointAt(Math.min(s, this.length - 0.05));
    const b = this.pointAt(Math.min(this.length, Math.max(s, 0) + ahead));
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    if (Math.hypot(dx, dz) < 1e-6) {
      const p = this.points[this.points.length - 2] as Vec3Tuple;
      const q = this.points[this.points.length - 1] as Vec3Tuple;
      return Math.atan2(q[0] - p[0], q[2] - p[2]);
    }
    return Math.atan2(dx, dz);
  }

  /** Arc length where the lane first crosses the plane x = `x` heading +x (`dir` 1) or -x (`dir` -1); null if it never does. */
  crossX(x: number, dir: 1 | -1 = 1): number | null {
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1] as Vec3Tuple;
      const b = this.points[i] as Vec3Tuple;
      if (Math.sign(b[0] - a[0]) !== dir) continue;
      if ((x - a[0]) * (x - b[0]) > 0) continue;
      const k = Math.abs(b[0] - a[0]) > 1e-9 ? (x - a[0]) / (b[0] - a[0]) : 0;
      return (this.cum[i - 1] as number) + k * ((this.cum[i] as number) - (this.cum[i - 1] as number));
    }
    return null;
  }
}

/** The ride schedule and the bike's state machine. */
export class BikeRide {
  phase: BikePhase = 'away';
  /** Arc length along the lane (m) and speed (m/s). */
  s = 0;
  speed = 0;
  /** Lap slot being ridden or waited for. */
  lap: number;
  /** Seconds in the current phase. */
  t = 0;
  /** Start time of the next lap (seconds after the spawn), while away. */
  nextStart: number;
  private rung = false;

  constructor(readonly lane: LanePath, readonly cfg: BikeRideConfig) {
    this.lap = 0;
    this.nextStart = cfg.offset;
  }

  /** On the bike and moving or able to move (the bike decides where he is). */
  get mounted(): boolean {
    return this.phase === 'riding' || this.phase === 'braking';
  }

  /** The bike, not the brain's path, places him this step (riding, braking, stepping off or on). */
  get controls(): boolean {
    return this.phase !== 'away' && this.phase !== 'onfoot';
  }

  get away(): boolean {
    return this.phase === 'away';
  }

  /** The first lap slot that starts at `now` or later. */
  slotAfter(now: number): { lap: number; start: number } {
    const k = Math.max(0, Math.ceil((now - this.cfg.offset) / this.cfg.period - 1e-9));
    return { lap: k, start: this.cfg.offset + k * this.cfg.period };
  }

  /**
   * Advances `dt` seconds; `now` is the sim time since the spawn. `ask.stop`: the brain is not calm (brake and get off);
   * `ask.mount`: he is back beside the bike and calm (get on). Returns what happened this step, in order.
   */
  step(dt: number, now: number, ask: { stop: boolean; mount: boolean }): BikeEvent[] {
    const out: BikeEvent[] = [];
    const ev = (type: BikeEventType): void => void out.push({ type, lap: this.lap });
    this.t += dt;
    const go = (p: BikePhase): void => {
      this.phase = p;
      this.t = 0;
    };
    const exit = (): void => {
      ev('exit');
      const next = this.slotAfter(now);
      this.lap = next.lap;
      this.nextStart = next.start;
      this.rung = false;
      this.speed = 0;
      go('away');
    };
    switch (this.phase) {
      case 'away':
        if (!this.rung && now >= this.nextStart - this.cfg.bellLead) {
          this.rung = true;
          ev('bell');
        }
        if (now >= this.nextStart) {
          this.s = 0;
          this.speed = this.cfg.speed;
          go('riding');
          ev('enter');
        }
        break;
      case 'riding':
        if (ask.stop) {
          go('braking');
          ev('brake');
          break;
        }
        this.speed = Math.min(this.cfg.speed, this.speed + this.cfg.accel * dt);
        this.s += this.speed * dt;
        if (this.s >= this.lane.length) exit();
        break;
      case 'braking':
        this.speed = Math.max(0, this.speed - this.cfg.brake * dt);
        this.s += this.speed * dt;
        if (this.s >= this.lane.length) exit();
        else if (this.speed <= 0) {
          go('dismounting');
          ev('stopped');
        }
        break;
      case 'dismounting':
        if (this.t >= this.cfg.dismount) {
          go('onfoot');
          ev('dismounted');
        }
        break;
      case 'onfoot':
        if (ask.mount) {
          go('mounting');
          ev('mount');
        }
        break;
      case 'mounting':
        if (this.t >= this.cfg.mount) {
          this.speed = 0;
          go('riding');
          ev('mounted');
        }
        break;
    }
    return out;
  }
}
