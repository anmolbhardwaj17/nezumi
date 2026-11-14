import { idleDebug } from './idleMotion';

/**
 * Procedural rat gait. Pure functions: a state, a gait phase and a clock go in, a flat numeric pose comes out. The
 * animator blends poses over time and the model applies them to bones. Angles are radians; positive leg angles swing
 * the foot backward, positive pitch tips the nose down, y offsets are meters before model scale.
 */
export type RatState = 'idle' | 'walk' | 'run' | 'sneak' | 'climb' | 'carry' | 'gnaw' | 'air';

export const RAT_STATES: readonly RatState[] = ['idle', 'walk', 'run', 'sneak', 'climb', 'carry', 'gnaw', 'air'];

export const POSE_KEYS = [
  'bob',
  'hipsPitch',
  'hipsRoll',
  'hipsYaw',
  'chestPitch',
  'chestYaw',
  /** P2-055: the whole back's bend, spread evenly over every spine bone: flex (+ arched, - extended) and yaw (+ to the left). */
  'spineFlex',
  'spineYaw',
  'headPitch',
  'headYaw',
  'headRoll',
  'earBack',
  'whisker',
  'tailLift',
  'tailYaw',
  'splay',
  'flUp',
  'flLow',
  'frUp',
  'frLow',
  'hlUp',
  'hlLow',
  'hrUp',
  'hrLow',
] as const;

export type PoseKey = (typeof POSE_KEYS)[number];
export type RatPose = Record<PoseKey, number>;

export function neutralPose(): RatPose {
  const p = {} as RatPose;
  for (const k of POSE_KEYS) p[k] = 0;
  return p;
}

/** Leg rest angles (upper swing, lower fold) when standing. */
export const LEG_REST = { frontUp: 0.3, frontLow: -0.55, hindUp: 0.5, hindLow: -0.95 } as const;

/** Meters of travel per full gait cycle. Used to turn ground speed into phase speed. */
export const STRIDE: Record<RatState, number> = {
  idle: 1,
  walk: 0.115,
  run: 0.3,
  sneak: 0.1,
  climb: 0.07,
  carry: 0.12,
  gnaw: 1,
  air: 1,
};

export function lerpPose(a: RatPose, b: RatPose, t: number, out: RatPose = a): RatPose {
  // P2-151: t 1 is exactly `b` (a + (b - a) kept the last bits of `a`, so a snapped pose still remembered the old one).
  if (t >= 1) for (const k of POSE_KEYS) out[k] = b[k];
  else for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

/**
 * Squeeze crawl and hide tuck (P2-071, VERIFY.md rubric 15): the rat gets low and long by POSE, never by scaling the mesh.
 * Hips drop, all four legs fold under the body and splay, the head levels out and leads (nose first), ears fold flat back
 * and the tail lies flat. `drop` is meters before model scale; leg numbers add to the gait angles (same signs as the
 * gait's crouch: upper swing back, lower fold).
 */
export const CRAWL = { drop: 0.004, legUp: 0.42, legLow: -0.72, splay: 0.32, head: 0.06, chest: 0.06, ears: 1.0, tail: -0.14, whisker: 0.35 } as const;

/** Blends the crawl pose over `p` by `k` (0 none, 1 full). Pure; returns `p`. */
export function applyCrawl(p: RatPose, k: number): RatPose {
  const t = Math.min(1, Math.max(0, k));
  if (t <= 0) return p;
  p.bob -= CRAWL.drop * t;
  for (const [up, low] of [['flUp', 'flLow'], ['frUp', 'frLow'], ['hlUp', 'hlLow'], ['hrUp', 'hrLow']] as const) {
    // Stride shrinks to a shuffle: the leg swing is damped toward its rest while it folds.
    const restUp = up === 'flUp' || up === 'frUp' ? LEG_REST.frontUp : LEG_REST.hindUp;
    p[up] = restUp + (p[up] - restUp) * (1 - 0.5 * t) + CRAWL.legUp * t;
    p[low] += CRAWL.legLow * t;
  }
  p.splay += (CRAWL.splay - p.splay) * t;
  p.hipsPitch *= 1 - t;
  p.chestPitch += (CRAWL.chest - p.chestPitch) * t;
  p.headPitch += (CRAWL.head - p.headPitch) * t;
  p.headYaw *= 1 - 0.6 * t;
  p.earBack += (CRAWL.ears - p.earBack) * t;
  p.tailLift += (CRAWL.tail - p.tailLift) * t;
  p.whisker += (CRAWL.whisker - p.whisker) * t;
  return p;
}

export interface LocomotionInput {
  /** Horizontal speed in m/s. */
  speed: number;
  sneak?: boolean;
  sprint?: boolean;
  airborne?: boolean;
  /** P4-072: the last frame was the gallop (it holds down to `RUN_HOLD`). */
  wasRun?: boolean;
}

/** Over this ground speed (m/s) the rat gallops even without sprint (a sprint that just ended, a slope run down). */
export const RUN_FROM = 1.35;
/**
 * P4-072: a gallop that slows without sprint (released, or the stamina ran out) keeps bounding down to this speed, just
 * over the walk's 1.1 m/s, so the trot starts at its own rate instead of a sped up trot between 1.35 and 1.1 m/s.
 */
export const RUN_HOLD = 1.15;

/** Picks idle, sneak, walk, run or air from player speed and intent. Sprint is always the gallop (P4-072). */
export function pickLocomotion(i: LocomotionInput, wasRun = i.wasRun ?? false): RatState {
  if (i.airborne) return 'air';
  if (i.speed < 0.06) return 'idle';
  if (i.sneak) return 'sneak';
  if (i.sprint || i.speed > (wasRun ? RUN_HOLD : RUN_FROM)) return 'run';
  return 'walk';
}

/**
 * P4-072: the gallop's stride (share of `FOOT_GAITS.run.stride`) by the sprint's top speed. A sprint capped low (a balance
 * line at 1.4 m/s, wading, a slow buff) is a short, slow bound: the stride shortens with the speed down to `min` and the
 * cycle rate (speed over stride) still falls, so it never turns into a quick shuffle. Full stride from `full` m/s (the
 * anatomy rows measure the gallop at 1.8 and 2.6 m/s on the full stride; the carry sprint's 2.08 m/s is full too).
 */
export const GALLOP_STRIDE = { min: 0.7, low: 0.6, full: 1.8 } as const;

export function gallopStride(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - GALLOP_STRIDE.low) / (GALLOP_STRIDE.full - GALLOP_STRIDE.low)));
  return GALLOP_STRIDE.min + (1 - GALLOP_STRIDE.min) * t * t * (3 - 2 * t);
}

/**
 * P4-072: the tired trot (stamina run out): head hung low, ears back, tail down, the body a little lower and the flanks
 * heaving (a pant). Added over the walk or carry pose by the tired weight (0..1). Radians and meters before model scale.
 */
export const TIRED = { head: 0.2, ears: 0.35, tail: -0.1, drop: 0.0012, pant: 0.035, panthz: 4.2, whisker: -0.12, fade: 0.35 } as const;

/** Adds the tired look to `p` by `k` (0 none, 1 full) at clock `t` (s). Pure; returns `p`. */
export function applyTired(p: RatPose, k: number, t: number): RatPose {
  const w = Math.min(1, Math.max(0, k));
  if (w <= 0) return p;
  const pant = Math.sin(t * Math.PI * 2 * TIRED.panthz);
  p.headPitch += TIRED.head * w;
  p.earBack += TIRED.ears * w;
  p.tailLift += TIRED.tail * w;
  p.bob -= TIRED.drop * w;
  p.chestPitch += TIRED.pant * w * pant;
  p.headPitch -= TIRED.pant * 0.6 * w * pant;
  p.whisker += TIRED.whisker * w;
  return p;
}

/**
 * Gallop back flex (P2-055, GAME.md "Rat anatomy": summed spine pitch 35 degrees or more arched to 10 or more extended):
 * spine flex = mid + amp cos(2 PI (cycle - at)), so +0.64 rad (37 deg) arched at cycle 0.45 (hind feet about to land)
 * and -0.22 rad (12.6 deg) extended half a cycle later (front paws about to land).
 */
export const GALLOP_FLEX = { mid: 0.21, amp: 0.43, at: 0.45 } as const;

interface GaitCfg {
  /** Leg phase offsets in radians: fl, fr, hl, hr. */
  offs: [number, number, number, number];
  ampF: number;
  ampH: number;
  lift: number;
  /** Body bounce amplitude (m) and its frequency in cycles per gait cycle. */
  bob: number;
  bobFreq: number;
  crouch: number;
  spineYaw: number;
  /** Spine flexion (chest pitch) amplitude for bounding. */
  flex: number;
  /** Phase of the spine flexion relative to the leg cycle (radians); PI / 2 arches the back when the front paws are back. */
  flexPhase: number;
  /** Steady forward lean of the whole body (positive tips the nose down). */
  lean: number;
  /** Extra straightening of the hind shin at the back of the swing (pushing off the ground). */
  kick?: number;
  headDown: number;
  tailLift: number;
  whisker: number;
  earBack: number;
}

const GAITS: Partial<Record<RatState, GaitCfg>> = {
  walk: { offs: [0, Math.PI, Math.PI, 0], ampF: 0.55, ampH: 0.5, lift: 0.85, bob: 0.0025, bobFreq: 2, crouch: 0.004, spineYaw: 0.1, flex: 0.02, flexPhase: 1.2, lean: 0, headDown: 0.1, tailLift: 0.05, whisker: 0.12, earBack: 0.05 },
  run: { offs: [0.38, 0, 3.52, 3.14], ampF: 1.25, ampH: 1.15, lift: 1.5, bob: 0, bobFreq: 1, crouch: 0.008, spineYaw: 0.04, flex: 0, flexPhase: 0, lean: 0.04, kick: 0.75, headDown: 0.0, tailLift: 0.2, whisker: 0.3, earBack: 0.5 },
  sneak: { offs: [Math.PI / 2, (3 * Math.PI) / 2, 0, Math.PI], ampF: 0.36, ampH: 0.36, lift: 0.6, bob: 0.001, bobFreq: 4, crouch: 0.009, spineYaw: 0.05, flex: 0, flexPhase: 1.2, lean: 0, headDown: 0.32, tailLift: -0.02, whisker: 0.1, earBack: 0.3 },
  carry: { offs: [0, Math.PI, Math.PI, 0], ampF: 0.5, ampH: 0.5, lift: 0.8, bob: 0.003, bobFreq: 2, crouch: 0.003, spineYaw: 0.04, flex: 0.02, flexPhase: 1.2, lean: 0, headDown: -0.25, tailLift: 0.12, whisker: 0.05, earBack: 0.15 },
};

/** Solves the pose for `state`. `phase` is the gait phase (radians), `t` a free running clock in seconds. */
export function solveGait(state: RatState, phase: number, t: number, out: RatPose = neutralPose()): RatPose {
  const p = out;
  for (const k of POSE_KEYS) p[k] = 0;
  p.flUp = LEG_REST.frontUp;
  p.frUp = LEG_REST.frontUp;
  p.flLow = LEG_REST.frontLow;
  p.frLow = LEG_REST.frontLow;
  p.hlUp = LEG_REST.hindUp;
  p.hrUp = LEG_REST.hindUp;
  p.hlLow = LEG_REST.hindLow;
  p.hrLow = LEG_REST.hindLow;
  p.splay = 0.08;

  const g = GAITS[state];
  if (g) {
    const leg = (i: number, amp: number, up: 'flUp' | 'frUp' | 'hlUp' | 'hrUp', low: 'flLow' | 'frLow' | 'hlLow' | 'hrLow', kick = 0): void => {
      const a = phase + g.offs[i]!;
      p[up] += amp * Math.cos(a) + g.crouch * 12;
      p[low] -= g.crouch * 20;
      p[low] += g.lift * Math.max(0, Math.sin(a));
      if (kick) p[low] += kick * Math.max(0, Math.cos(a));
    };
    leg(0, g.ampF, 'flUp', 'flLow');
    leg(1, g.ampF, 'frUp', 'frLow');
    leg(2, g.ampH, 'hlUp', 'hlLow', g.kick ?? 0);
    leg(3, g.ampH, 'hrUp', 'hrLow', g.kick ?? 0);
    p.bob = -g.crouch + g.bob * Math.abs(Math.sin(phase * (g.bobFreq / 2)));
    p.chestYaw = g.spineYaw * Math.sin(phase);
    p.hipsYaw = -g.spineYaw * 0.8 * Math.sin(phase);
    p.chestPitch = g.flex * Math.sin(phase + g.flexPhase);
    p.hipsPitch = g.lean - g.flex * 0.5 * Math.sin(phase + g.flexPhase);
    p.headPitch = g.headDown - p.chestPitch - p.hipsPitch * 0.5;
    p.headYaw = -p.chestYaw * 0.8;
    p.whisker = g.whisker * (0.5 + 0.5 * Math.sin(t * 30));
    p.earBack = g.earBack;
    p.tailLift = g.tailLift;
    p.tailYaw = (state === 'run' ? 0.15 : 0.12) * Math.sin(phase * 0.5);
    if (state === 'carry') p.headPitch -= 0.1 * Math.sin(phase * 2);
    if (state === 'run') {
      // The bounding gallop (P2-055): the whole back flexes and extends every stride, arched when the hind feet come
      // forward to land (gathered), extended when the front paws reach and the hind feet push off. The pelvis tips up by
      // half the arch so the bend is a bow (the middle of the back rises), and the head stays level. The body's rise
      // and fall with the feet and its surge come from the foot IK (`locomotion.ts`).
      const c = phase / (Math.PI * 2);
      const flex = GALLOP_FLEX.mid + GALLOP_FLEX.amp * Math.cos(Math.PI * 2 * (c - GALLOP_FLEX.at));
      p.spineFlex = flex;
      p.chestPitch = 0;
      p.hipsPitch = g.lean - flex * 0.35;
      p.headPitch = g.headDown - (p.hipsPitch + flex) * 0.85;
      p.bob = -g.crouch;
    }
    return p;
  }

  switch (state) {
    case 'idle': {
      // P7-254: the idle's base pose only (head a little down, whiskers and ears at rest, the slow tail sway). Its life (the
      // breath in the body, the head's settle, the beats on random gaps) is `IdleMotion`, layered on by the animator.
      if (!idleDebug.old) {
        // 0.03: the old idle's average head pitch (its 0.08 less the sniff rise's mean), so the head's rest and the look's
        // reach (rat_gait look_pitch_max, 37 to 41 deg) stay where they were.
        p.headPitch = 0.03;
        p.whisker = 0.22;
        p.earBack = 0.05;
        p.tailYaw = 0.35 * Math.sin(t * 1.1);
        p.tailLift = 0.03;
        break;
      }
      // Before P7-254 (the negative control): breathing, a nose that never stops, and a slow look around with the occasional rise to sniff the air.
      const rise = Math.pow(Math.max(0, Math.sin(t * 0.65)), 2);
      p.bob = 0.0006 * Math.sin(t * 5.5);
      p.chestPitch = 0.015 * Math.sin(t * 5.5);
      p.headPitch = 0.08 + 0.05 * Math.sin(t * 13) * (0.4 + 0.6 * Math.sin(t * 1.3) ** 2) - 0.3 * rise;
      p.headYaw = 0.35 * Math.sin(t * 0.55) * (1 - 0.5 * rise);
      p.headRoll = 0.06 * Math.sin(t * 0.55 + 1);
      p.whisker = 0.22 + 0.18 * Math.sin(t * 17);
      p.earBack = 0.05 + 0.05 * Math.sin(t * 0.8);
      p.tailYaw = 0.35 * Math.sin(t * 1.1);
      p.tailLift = 0.03;
      break;
    }
    case 'climb': {
      const a = phase;
      p.hipsPitch = -1.15;
      p.chestPitch = -0.12;
      p.bob = 0.004;
      p.headPitch = 0.55;
      p.headYaw = 0.08 * Math.sin(a);
      p.flUp = -2.3 + 0.55 * Math.sin(a);
      p.flLow = 0.5 + 0.4 * Math.max(0, Math.sin(a));
      p.frUp = -2.3 - 0.55 * Math.sin(a);
      p.frLow = 0.5 + 0.4 * Math.max(0, -Math.sin(a));
      p.hlUp = -0.15 + 0.5 * Math.sin(a + Math.PI);
      p.hlLow = -0.9;
      p.hrUp = -0.15 + 0.5 * Math.sin(a);
      p.hrLow = -0.9;
      p.splay = 0.3;
      p.hipsYaw = -0.1 * Math.sin(a);
      p.chestYaw = 0.1 * Math.sin(a);
      p.whisker = 0.2;
      p.earBack = 0.2;
      p.tailLift = -0.1;
      break;
    }
    case 'gnaw': {
      // Sat up on the haunches, forepaws holding the thing, head shuddering as the teeth work.
      p.hipsPitch = -0.55;
      p.bob = 0.004;
      p.chestPitch = -0.22;
      p.headPitch = 0.62 + 0.05 * Math.sin(t * 42);
      p.headYaw = 0.04 * Math.sin(t * 21);
      p.flUp = -1.9;
      p.frUp = -1.9;
      p.flLow = 1.75;
      p.frLow = 1.75;
      p.hlUp = 1.1;
      p.hrUp = 1.1;
      p.hlLow = -1.25;
      p.hrLow = -1.25;
      p.splay = 0.22;
      p.whisker = 0.3 + 0.25 * Math.sin(t * 40);
      p.earBack = 0.35;
      p.tailLift = 0.05;
      break;
    }
    case 'air': {
      p.hipsPitch = -0.12;
      p.bob = 0.004;
      p.headPitch = -0.1;
      p.flUp = -0.9;
      p.frUp = -0.9;
      p.flLow = 0.25;
      p.frLow = 0.25;
      p.hlUp = 1.15;
      p.hrUp = 1.15;
      p.hlLow = -0.4;
      p.hrLow = -0.4;
      p.splay = 0.35;
      p.earBack = 0.7;
      p.whisker = 0.4;
      p.tailLift = 0.2;
      break;
    }
    default:
      break;
  }
  return p;
}
