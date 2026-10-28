/**
 * P4-072 gait probe: records what the drawn rat's legs do while the player holds sprint, so a scenario can prove the
 * sprint is always the bounding gallop (front pair, then hind pair, with a flight) and never a sped up trot.
 *
 * Pure: the player feeds it one animator frame at a time (gait state, speed, whether sprint is active, the four feet's
 * stance flags and the touch downs of that frame); `summary()` reads the result. Feet are FL, FR, HL, HR (0..3).
 */
import type { RatState } from './gait';

export interface GaitFrame {
  state: RatState;
  /** Horizontal ground speed of the drawn body (m/s). */
  speed: number;
  /** Sprint active this frame (held, footed, stamina left). */
  sprinting: boolean;
  /** A skid turn this frame (its own braced pose, not judged as a gait; counted in `skids`). */
  skid?: boolean;
  /** Stance flag of each foot (FL, FR, HL, HR); null when the foot IK is off (no planted feet). */
  stance: readonly boolean[] | null;
  /** Feet (0..3) that touched down this frame, with their sim times. */
  downs: readonly { foot: number; t: number }[];
  /** Frame length (s). */
  dt: number;
  /** The lowest point of what the rat carries over its feet (m), when it carries something. */
  carryLow?: number | null;
  /** Where the feet are and why the IK is down (for `noIkAt`), read only when the IK is off. */
  at?: () => { pos: number[]; why: string };
}

export interface GaitSummary {
  /** Frames judged (sprint active, moving at `GAIT_PROBE.minSpeed` or more). */
  frames: number;
  /** Seconds judged. */
  seconds: number;
  /** Gait state counts over the judged frames. */
  states: Partial<Record<RatState, number>>;
  /** Share of the judged frames in the gallop (state 'run'). */
  gallopShare: number;
  /** Touch downs while judged. */
  downs: number;
  /**
   * Share of touch downs whose nearest other touch down (in time) is the same girdle's partner (FL with FR, HL with HR):
   * a bound lands its pairs together (near 1), a trot lands diagonals together (near 0).
   */
  pairShare: number;
  /** Pair blocks in order of landing ('F' front pair, 'H' hind pair, 'x' a block that mixes front and hind). */
  blocks: string;
  /** Share of consecutive pair blocks that alternate front, hind, front ... (1 for a clean bound). */
  orderShare: number;
  /** Share of judged frames (with the IK on) with all four feet off the ground: the gallop's flight. */
  flightShare: number;
  /** Mean speed over the judged frames (m/s). */
  speed: number;
  /** Gait cycles a second (touch downs of one foot a second, mean over the four feet). */
  rate: number;
  /** Frames with the foot IK off while judged (no planted feet at all). */
  noIk: number;
  /** Sprint frames left out as skid turns. */
  skids: number;
  /** The first few judged frames with the IK off: where and why. */
  noIkAt: { pos: number[]; why: string }[];
  /** Lowest point of the carried thing over the feet over the judged frames (m), null when nothing was carried. */
  carryLow: number | null;
}

/** Thresholds of the probe. A pair that lands within `pairGap` seconds of each other is one block. */
export const GAIT_PROBE = { minSpeed: 0.25, pairGap: 0.045, maxDowns: 400 } as const;

/** The verdict a scenario quotes: gallop in every judged frame, the pairs landing together and in front, hind order. */
export const GAIT_PASS = { gallopShare: 1, pairShare: 0.85, orderShare: 0.85, minDowns: 8 } as const;

const partner = (f: number): number => (f < 2 ? 1 - f : 5 - f);

export class GaitRecorder {
  private frames = 0;
  private seconds = 0;
  private states: Partial<Record<RatState, number>> = {};
  private run = 0;
  private flight = 0;
  private ikFrames = 0;
  private noIk = 0;
  private skids = 0;
  private noIkAt: { pos: number[]; why: string }[] = [];
  private carryLow: number | null = null;
  private speedSum = 0;
  private downs: { foot: number; t: number }[] = [];

  frame(f: GaitFrame): void {
    if (!f.sprinting || f.speed < GAIT_PROBE.minSpeed) return;
    if (f.skid) {
      this.skids++;
      return;
    }
    this.frames++;
    this.seconds += f.dt;
    this.states[f.state] = (this.states[f.state] ?? 0) + 1;
    if (f.state === 'run') this.run++;
    if (typeof f.carryLow === 'number') this.carryLow = this.carryLow === null ? f.carryLow : Math.min(this.carryLow, f.carryLow);
    this.speedSum += f.speed;
    if (f.stance) {
      this.ikFrames++;
      if (!f.stance.some((s) => s)) this.flight++;
    } else {
      this.noIk++;
      if (f.at && this.noIkAt.length < 4) this.noIkAt.push(f.at());
    }
    for (const d of f.downs) if (this.downs.length < GAIT_PROBE.maxDowns) this.downs.push({ foot: d.foot, t: d.t });
  }

  summary(): GaitSummary {
    const d = [...this.downs].sort((a, b) => a.t - b.t);
    // Nearest other touch down for each one: is it the girdle's partner?
    let paired = 0;
    for (let i = 0; i < d.length; i++) {
      const me = d[i] as { foot: number; t: number };
      let best = Infinity;
      let who = -1;
      for (let j = Math.max(0, i - 4); j < Math.min(d.length, i + 5); j++) {
        if (j === i) continue;
        const o = d[j] as { foot: number; t: number };
        if (o.foot === me.foot) continue;
        const gap = Math.abs(o.t - me.t);
        if (gap < best) {
          best = gap;
          who = o.foot;
        }
      }
      if (who === partner(me.foot)) paired++;
    }
    // Blocks: touch downs within `pairGap` of the block's first one.
    const blocks: string[] = [];
    let i = 0;
    while (i < d.length) {
      const t0 = (d[i] as { t: number }).t;
      let front = 0;
      let hind = 0;
      while (i < d.length && (d[i] as { t: number }).t - t0 <= GAIT_PROBE.pairGap + 1e-9) {
        if ((d[i] as { foot: number }).foot < 2) front++;
        else hind++;
        i++;
      }
      blocks.push(front && hind ? 'x' : front ? 'F' : 'H');
    }
    let alt = 0;
    for (let k = 1; k < blocks.length; k++) {
      const a = blocks[k - 1];
      const b = blocks[k];
      if (a !== 'x' && b !== 'x' && a !== b) alt++;
    }
    const perFoot = [0, 0, 0, 0];
    for (const e of d) perFoot[e.foot] = (perFoot[e.foot] ?? 0) + 1;
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    return {
      frames: this.frames,
      seconds: r(this.seconds),
      states: { ...this.states },
      gallopShare: this.frames ? r(this.run / this.frames) : 0,
      downs: d.length,
      pairShare: d.length ? r(paired / d.length) : 0,
      blocks: blocks.join(''),
      orderShare: blocks.length > 1 ? r(alt / (blocks.length - 1)) : 0,
      flightShare: this.ikFrames ? r(this.flight / this.ikFrames) : 0,
      speed: this.frames ? r(this.speedSum / this.frames) : 0,
      rate: this.seconds > 0 ? r(perFoot.reduce((a, b) => a + b, 0) / 4 / this.seconds) : 0,
      noIk: this.noIk,
      skids: this.skids,
      noIkAt: [...this.noIkAt],
      carryLow: this.carryLow === null ? null : r(this.carryLow),
    };
  }
}

/** True when a summary is a clean bounding gallop (every judged frame 'run', pairs together, front then hind). */
export function isGallop(s: GaitSummary): boolean {
  return s.frames > 0 && s.gallopShare >= GAIT_PASS.gallopShare && s.downs >= GAIT_PASS.minDowns && s.pairShare >= GAIT_PASS.pairShare && s.orderShare >= GAIT_PASS.orderShare && s.noIk === 0;
}
