/**
 * P7-226: the head's glance at the objective, made subtle. Pure (vitest: lookGlance.test.ts).
 *
 * Anmol (2026-11-13): the head turned to the objective "sometimes okay, sometimes not". It was a constant pull from 2.5 m,
 * up to 130 degrees off the heading (over the shoulder), through walls and floors, and it snapped when the pick changed
 * between a sound, a guard, an interactable and the objective. Now:
 *  - `LookChooser` (lookTargets.ts) takes the objective and interactables only inside `GLANCE_LOOK.cone` of the heading
 *    and `GLANCE_LOOK.pitch` of level, and only with a clear line of sight (`sees`, a physics ray from the eyes);
 *  - `GlanceEnvelope` turns that into brief glances: ease in, hold, ease out, rest; never while running or jumping;
 *  - the head takes `GLANCE_LOOK.gain` of the angle, at most `GLANCE_LOOK.turnLimit` (the eyes do the rest);
 *  - `LookBlend` moves the look point from the old target to the new one over `LOOK_BLEND.time` (in direction space from
 *    the eyes), so a change of pick is a turn, not a snap.
 */

import type { LookPoint } from './lookTargets';

const DEG = Math.PI / 180;

export const GLANCE_LOOK = {
  /** The objective or an interactable is glanced at only within this angle of the heading (rad; was 2.3, about 130 deg). */
  cone: 70 * DEG,
  /** ... and within this angle above or below level from the eyes (rad): no craning at a goal straight overhead. */
  pitch: 50 * DEG,
  /** The head takes this share of the angle to the target; the eyes cover the rest. */
  gain: 0.7,
  /** The head turns at most this far for a glance (rad). The threat look keeps the full 75 deg (`LOOK.maxYaw`). */
  turnLimit: 38 * DEG,
  /** Seconds the target must be in sight before the first glance. */
  delay: 0.5,
  /** Ease in, hold and ease out (s). */
  easeIn: 0.55,
  hold: 1.1,
  easeOut: 0.65,
  /** Ease out when the target is lost (out of the cone or sight, running, jumping, another pick): quicker (s). */
  lose: 0.45,
  /** Rest between glances (s): `rest[0]` plus up to `rest[1]` more, spread by a hash of the glance count. */
  rest: [2.6, 1.8] as readonly [number, number],
  /** Line of sight: a hit this close to the target (m, at scale 1) still counts as seeing it (the goal's own collider). */
  losSlack: 0.08,
  /** Line of sight: the ray aims this far over the target point (m, at scale 1), so the floor under a goal does not block it. */
  losLift: 0.04,
} as const;

export const LOOK_BLEND = {
  /** A change of target turns the look point over this long (s, smoothstep). */
  time: 0.4,
  /** A target that moves more than this in one step (m, at scale 1) is a new target. */
  jump: 0.12,
} as const;

export type GlancePhase = 'rest' | 'in' | 'hold' | 'out';

/** Smoothstep 0..1. */
const smooth = (u: number): number => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
};

/** A stable 0..1 spread for the n-th rest (no Math.random in game code). */
const spread = (n: number): number => {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Brief glances while a target is eligible: after `delay` s in sight the weight eases in (`easeIn`), holds (`hold`), eases
 * out (`easeOut`), then rests. Losing the target (out of the cone, out of sight, running, jumping, another pick) eases
 * out from where it is. `w` is the look weight (0..1, smooth).
 */
export class GlanceEnvelope {
  phase: GlancePhase = 'rest';
  /** The linear level 0..1 under the smoothstep. */
  private level = 0;
  private holdT = 0;
  private restT = 0;
  private seen = 0;
  private count = 0;
  /** The current ease out started because the target was lost (`lose`), not at the end of the hold (`easeOut`). */
  private losing = false;

  get w(): number {
    return smooth(this.level);
  }

  /** True while a glance is on (the look target must be held until it eases out). */
  get active(): boolean {
    return this.phase !== 'rest';
  }

  step(dt: number, eligible: boolean): number {
    const G = GLANCE_LOOK;
    const h = Math.max(0, dt);
    this.seen = eligible ? this.seen + h : 0;
    if (this.phase === 'rest') {
      this.restT = Math.max(0, this.restT - h);
      if (eligible && this.restT <= 0 && this.seen >= G.delay) this.phase = 'in';
    } else if (this.phase !== 'out' && !eligible) {
      this.phase = 'out';
      this.losing = true;
    }
    if (this.phase === 'in') {
      this.level = Math.min(1, this.level + h / G.easeIn);
      if (this.level >= 1) {
        this.phase = 'hold';
        this.holdT = 0;
      }
    } else if (this.phase === 'hold') {
      this.holdT += h;
      if (this.holdT >= G.hold) {
        this.phase = 'out';
        this.losing = false;
      }
    } else if (this.phase === 'out') {
      this.level = Math.max(0, this.level - h / (this.losing ? G.lose : G.easeOut));
      if (this.level <= 0) {
        this.phase = 'rest';
        this.count++;
        this.restT = G.rest[0] + G.rest[1] * spread(this.count);
      }
    }
    return this.w;
  }

  reset(): void {
    this.phase = 'rest';
    this.level = 0;
    this.holdT = 0;
    this.restT = 0;
    this.seen = 0;
    this.count = 0;
    this.losing = false;
  }
}

/** Unit direction and distance of `p` from `o`, as yaw (atan2(x, z)), pitch (up +) and distance. */
function polar(o: LookPoint, p: LookPoint): { yaw: number; pitch: number; dist: number } {
  const dx = p.x - o.x;
  const dy = p.y - o.y;
  const dz = p.z - o.z;
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, flat), dist: Math.hypot(flat, dy) };
}

const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * Smooths the look point over a change of target. `step(dt, eyes, want, key)` returns the point to look at: `want`
 * itself while the target holds; after a change (another `key`, or a jump over `LOOK_BLEND.jump`) a point that turns
 * from where the look was to the new target over `LOOK_BLEND.time`, in yaw and pitch seen from the eyes (so it sweeps
 * round the rat, not through it). Null in, null out (the look layer eases the head back by itself); a target after null
 * starts straight on it (the look layer eases its strength in).
 */
export class LookBlend {
  private from: LookPoint | null = null;
  private last: LookPoint | null = null;
  private lastKey: string | null = null;
  private u = 1;
  private readonly out: LookPoint = { x: 0, y: 0, z: 0 };

  step(dt: number, eyes: LookPoint, want: LookPoint | null, key: string, scale = 1): LookPoint | null {
    if (!want) {
      this.last = null;
      this.lastKey = null;
      this.from = null;
      this.u = 1;
      return null;
    }
    const prev = this.last;
    const moved = prev ? Math.hypot(want.x - prev.x, want.y - prev.y, want.z - prev.z) : 0;
    if (prev && (key !== this.lastKey || moved > LOOK_BLEND.jump * scale)) {
      // Start from where the look is now (mid blend: the blended point).
      this.from = { ...this.current(eyes, prev) };
      this.u = 0;
    }
    this.last = { x: want.x, y: want.y, z: want.z };
    this.lastKey = key;
    this.u = Math.min(1, this.u + Math.max(0, dt) / LOOK_BLEND.time);
    return this.current(eyes, want);
  }

  /** True while a change of target is still turning. */
  get blending(): boolean {
    return this.u < 1 && this.from !== null;
  }

  reset(): void {
    this.from = null;
    this.last = null;
    this.lastKey = null;
    this.u = 1;
  }

  private current(eyes: LookPoint, to: LookPoint): LookPoint {
    if (!this.from || this.u >= 1) {
      this.out.x = to.x;
      this.out.y = to.y;
      this.out.z = to.z;
      return this.out;
    }
    const s = smooth(this.u);
    const a = polar(eyes, this.from);
    const b = polar(eyes, to);
    const yaw = a.yaw + wrap(b.yaw - a.yaw) * s;
    const pitch = a.pitch + (b.pitch - a.pitch) * s;
    const dist = a.dist + (b.dist - a.dist) * s;
    const c = Math.cos(pitch);
    this.out.x = eyes.x + Math.sin(yaw) * c * dist;
    this.out.y = eyes.y + Math.sin(pitch) * dist;
    this.out.z = eyes.z + Math.cos(yaw) * c * dist;
    return this.out;
  }
}

/** P7-226 negative control (`region('lookGlance', {old: true})`): the look rules before P7-226 (no cone, sight, glance or blend). */
export const glanceDebug = { old: false };
