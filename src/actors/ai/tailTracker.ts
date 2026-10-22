import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { TAIL, TailMeter, type TailBand, type TailFail, type TailWhy } from '../../systems/tail';

/**
 * P4-013: the tail meter of the man Haru tails, fed each step by the region runtime (`systems/tail.ts` has the rules). It
 * measures the flat distance to him, whether Haru has a clear line to his chest (Haru "has seen him"), and whether Haru stands
 * in his view (inside his central cone, a clear line from his eyes, within `TAIL.view` m); his alert is the fail "Seen".
 * Events: bus `tail:band`, `tail:fail` and `mission:event` `tail_fail` (`why` lost or seen: a mission fails the run with
 * `tail_lost` or `tail_seen`).
 *
 * A hand over: when he reaches his last point with a `handover` (`tail:end`), the meter pauses; it survives the region change
 * and resumes when a tailed man with the same id is spawned again (M27: the back alley, then the rooftops street).
 */
export interface TailTargetView {
  id: string;
  pos: Vec3Tuple;
  /** Where his eyes point (world yaw). */
  yaw: number;
  state: string;
  cone: { half: number; range: number };
  eyeHeight: number;
}

export interface TailRatView {
  pos: Vec3Tuple;
  hidden: boolean;
}

export interface TailInfo {
  id: string;
  band: TailBand;
  why: TailWhy;
  dist: number;
  unseen: number;
  inView: boolean;
  redFor: number;
  /** Seconds before red fails (null unless red). */
  failIn: number | null;
  failed: TailFail | null;
  paused: boolean;
  /** He reached his last point with a hand over: the meter waits for him in the next region. */
  handover: { region: string; anchor: string } | null;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

export class TailTracker {
  readonly meter = new TailMeter();
  handover: { region: string; anchor: string } | null = null;

  constructor(
    readonly id: string,
    private readonly bus: EventBus<GameEvents>,
  ) {}

  /** One step. `target` null: he is not in this region (a hand over pauses the meter; otherwise nothing runs). */
  step(dt: number, rat: TailRatView | null, target: TailTargetView | null, occluded: (from: Vec3Tuple, to: Vec3Tuple) => boolean): void {
    if (!target || !rat) {
      if (this.handover) this.meter.paused = true;
      return;
    }
    if (this.meter.paused && !this.handover) this.meter.paused = false;
    if (this.meter.paused) return;
    const dist = flat(rat.pos, target.pos);
    const ratEye: Vec3Tuple = [rat.pos[0], rat.pos[1] + TAIL.ratEye, rat.pos[2]];
    const chest: Vec3Tuple = [target.pos[0], target.pos[1] + TAIL.aimHeight, target.pos[2]];
    const sees = !rat.hidden && dist <= TAIL.sightRange && !occluded(ratEye, chest);
    let inView = false;
    if (dist <= TAIL.view && dist <= target.cone.range) {
      const bearing = Math.atan2(rat.pos[0] - target.pos[0], rat.pos[2] - target.pos[2]);
      let d = bearing - target.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const eye: Vec3Tuple = [target.pos[0], target.pos[1] + target.eyeHeight, target.pos[2]];
      inView = !rat.hidden && (Math.abs(d) * 180) / Math.PI <= target.cone.half && !occluded(eye, [rat.pos[0], rat.pos[1] + 0.06, rat.pos[2]]);
    }
    for (const e of this.meter.step(dt, { dist, sees, inView, targetAlert: target.state === 'alert' })) {
      const unseen = Number(this.meter.unseen.toFixed(2));
      if (e.type === 'band') this.bus.emit('tail:band', { id: this.id, from: e.from, to: e.to, why: e.why, dist: Number(dist.toFixed(2)), unseen });
      else {
        this.bus.emit('tail:fail', { id: this.id, why: e.why, dist: Number(dist.toFixed(2)), unseen });
        this.bus.emit('mission:event', { type: 'tail_fail', data: { id: this.id, why: e.why } });
      }
    }
  }

  /** He reached his last point: with a hand over the meter waits for him in the next region. */
  ended(handover: { region: string; anchor: string } | null): void {
    this.handover = handover;
    if (handover) this.meter.paused = true;
  }

  /** He was spawned again (the next region): the meter runs on from where it paused. */
  resume(): void {
    this.handover = null;
    this.meter.paused = false;
  }

  info(): TailInfo {
    const m = this.meter;
    return {
      id: this.id,
      band: m.band,
      why: m.why,
      dist: Number(m.dist.toFixed(2)),
      unseen: Number(m.unseen.toFixed(2)),
      inView: m.inView,
      redFor: Number(m.redFor.toFixed(2)),
      failIn: m.failIn === null ? null : Number(m.failIn.toFixed(2)),
      failed: m.failed,
      paused: m.paused,
      handover: this.handover ? { ...this.handover } : null,
    };
  }
}
