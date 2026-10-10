import { MOVE } from './moveTuning';
import type { MovePreset } from './movePresets';
import type { V2 } from './motion';

/**
 * Body weight (P2-103, TECH.md "Movement presets", "Body weight"). Pure and stepped on the fixed sim step by the player
 * (`PlayerSystem.postStep`), so every number the movement probe reads is the same at any frame rate; the animator only
 * draws what this state says (`RatMotion.body`). Per preset numbers come from `MovePreset.body` (Snappy has none of it).
 *
 * - Bank: the body rolls into a turn from the sideways acceleration (speed x yaw rate), led by the shoulders; the hips
 *   follow `body.bankLag` s later (a second lag on the shoulders' bank), so the twist runs down the spine chain.
 * - Lean: the body pitches nose down while speeding up and sits back while braking (the speed change along the facing).
 * - Run gather: a start from standing dips the hips and the head for a moment while the root already moves.
 * - Jump gather: the player holds a ground jump `body.gatherSteps` steps (`gather`), the hips sink a little more on each,
 *   then let go fast at take off (`takeoff`).
 * - Landing: `recoverFor` (the speed cap after a 0.25 to 0.6 m landing) and `squashGain` (the squash depth by height).
 * - Follow-through: on a hard slow down the tail flicks up and the ears tip forward (damped springs), then settle.
 *
 * Signs: bank + rolls the left side down (into a left turn, a positive yaw rate); lean + tips the nose down; drop + lowers
 * the hips (m); tail + lifts the tail (rad); ear + tips the ears forward (rad, against their run sweep back).
 */

const DEG = Math.PI / 180;

export const BODY = {
  /** Shoulder bank time constant (s); the hips follow with the preset's `bankLag`. */
  bankTau: 0.04,
  /** The bank target grows to this share over the preset numbers before it is clamped (the arc of a real turn never holds the peak rate). */
  bankOver: 1.1,
  /** Share of the lean at a walk (speeding up or slowing down without sprint held). */
  walkLean: 0.5,
  /** Lean time constant and the filter on the speed change it reads (s). */
  leanTau: 0.06,
  accTau: 0.03,
  /**
   * Run gather: the hips dip reaches the preset's drop `runGatherPeak` s into the start (a quarter sine, so the first step
   * already shows more than half of it) and is back up at `runGatherTime` s; the head's dip at the full drop (rad).
   */
  runGatherPeak: 0.04,
  runGatherTime: 0.15,
  runHeadDip: 0.12,
  /** Jump gather: how fast the crouch lets go after take off (time constant, s), and the head's dip at the full crouch (rad). */
  gatherRelease: 0.03,
  jumpHeadDip: 0.08,
  /**
   * Landing recovery (normal landings): none under `from` m; from `from` to `to` m the speed is capped at `cap` of the
   * top speed for a time linear in the fall height, `min` to `max` s for a preset whose `landRecover` is `ref` (its time
   * at 0.4 m); other presets scale it.
   */
  recover: { cap: 0.6, from: 0.25, to: 0.6, min: 0.05, max: 0.11, ref: 0.0757 },
  /** Landing squash gain at `href` m is 1; it grows with the fall height as (h / href)^p, p from the preset's `squashRatio`, clamped. */
  squash: { href: 0.35, min: 0.45, max: 1.3, depthMm: 4.5 },
  /** Follow-through springs: natural frequency (rad/s), damping ratio, and the slow down (m/s2) that drives the full flick. */
  flick: { w: 15, zeta: 0.55, aFull: 10 },
} as const;

export interface BodyInput {
  /** Horizontal velocity of this step (m/s, world x and z): what the controller was asked to move. */
  vel: V2;
  /** Body yaw (rad, 0 faces +z) and its rate this step (rad/s, + turns to the rat's left). */
  facing: number;
  yawRate: number;
  /** On the ground and free (ground mode, supported): the weight acts there; elsewhere it eases back to rest. */
  ground: boolean;
  /** Move stick tilt 0..1. */
  stick: number;
  /** A reversal turn under way (skid-turn or pivot): the skid pose owns the body, no bank or lean from the swing. */
  turning: boolean;
  /** Sprinting: the full lean; a walk leans `BODY.walkLean` of it (a trot start is not a lunge). */
  sprint: boolean;
}

export interface BodyWeight {
  /** Shoulder and hips bank (rad, + left side down). */
  bankS: number;
  bankH: number;
  /** Lean (rad, + nose down). */
  lean: number;
  /** Hips drop (m, + down): run gather plus jump gather. */
  drop: number;
  /** Head dip with the gathers (rad, + nose down). */
  headDip: number;
  /** How far into the jump crouch (0..1): the back bunches with it (the animator's `GAIT_LIFE.gatherBunch`). */
  bunch: number;
  /** Tail flick (rad, + up) and ear flick (rad, + forward), with their spring speeds. */
  tail: number;
  tailV: number;
  ear: number;
  earV: number;
  /** Speed along the facing last step (m/s) and the filtered speed change (m/s2, + speeding up). */
  vFwd: number;
  acc: number;
  /** Seconds into a run gather (-1: none), the jump crouch (m) and the run dip (m). */
  runT: number;
  runDrop: number;
  jumpDrop: number;
  jumpOn: boolean;
  /** Last step's stick and speed (start from standing detection). */
  stickPrev: number;
  speedPrev: number;
}

export function newBodyWeight(): BodyWeight {
  return { bankS: 0, bankH: 0, lean: 0, drop: 0, headDip: 0, bunch: 0, tail: 0, tailV: 0, ear: 0, earV: 0, vFwd: 0, acc: 0, runT: -1, runDrop: 0, jumpDrop: 0, jumpOn: false, stickPrev: 0, speedPrev: 0 };
}

/** Back to rest (a teleport, a respawn, a restart). */
export function resetBodyWeight(b: BodyWeight): void {
  Object.assign(b, newBodyWeight());
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const ease = (x: number, target: number, tau: number, dt: number): number => (tau <= 1e-6 ? target : x + (target - x) * (1 - Math.exp(-dt / tau)));

/**
 * Bank into a turn (rad) at `speed` m/s turning at `yawRate` rad/s: the sideways acceleration times a gain picked so a
 * full stick turn at the preset's walk and sprint turn rates banks `bankWalk` and `bankSprint` degrees (the gain grows
 * from nothing at a standstill to the walk one at walk speed, then linearly to the sprint one).
 */
export function bankTarget(speed: number, yawRate: number, P: Readonly<MovePreset>): number {
  const B = P.body;
  if (B.bankSprint <= 0 && B.bankWalk <= 0) return 0;
  const walk = MOVE.speed.walk;
  const sprint = MOVE.speed.sprint;
  const gW = (B.bankWalk * DEG) / Math.max(1e-6, walk * P.turn.walk * DEG);
  const gS = (B.bankSprint * DEG) / Math.max(1e-6, sprint * P.turn.sprint * DEG);
  const g = speed <= walk ? (gW * speed) / walk : gW + (gS - gW) * Math.min(1, (speed - walk) / (sprint - walk));
  const max = Math.max(B.bankSprint, B.bankWalk) * DEG * BODY.bankOver;
  return clamp(g * speed * yawRate * BODY.bankOver, -max, max);
}

/** Lean (rad, + nose down) for a speed change of `acc` m/s2 along the facing. */
export function leanTarget(acc: number, P: Readonly<MovePreset>): number {
  const B = P.body;
  if (acc >= 0) {
    if (B.leanAccel <= 0) return 0;
    // The peak of the sprint start's S curve (a critically damped spring reaching 90% in t90Sprint).
    const w = 3.89 / Math.max(0.05, P.ground.t90Sprint);
    const ref = (MOVE.speed.sprint * w) / Math.E;
    return Math.min(B.leanAccel * 1.2, (B.leanAccel * acc) / ref) * DEG;
  }
  if (B.leanBrake <= 0) return 0;
  // A sprint skid's braking at its start, eased: the filtered speed change reaches about two thirds of it.
  const ref = (P.ground.stopBrake + P.ground.stopBrakeK * MOVE.speed.sprint) * 0.66;
  return -Math.min(B.leanBrake * 1.2, (B.leanBrake * -acc) / ref) * DEG;
}

/** Landing recovery (s) after a normal landing from `fall` m: none under 0.25 m, then linear in height. */
export function recoverFor(fall: number, P: Readonly<MovePreset>): number {
  const R = BODY.recover;
  if (P.body.landRecover <= 0 || fall < R.from) return 0;
  const k = Math.min(1, (fall - R.from) / (R.to - R.from));
  return ((R.min + (R.max - R.min) * k) * P.body.landRecover) / R.ref;
}

/** Landing squash gain for a fall of `fall` m (1 at 0.35 m); presets without a squash ratio keep 1. */
export function squashGain(fall: number, P: Readonly<MovePreset>): number {
  const r = P.body.squashRatio;
  if (r <= 1) return 1;
  const S = BODY.squash;
  // A little over the ratio, so 0.5 m over 0.2 m measures at least `squashRatio` (2.5 = 0.5 / 0.2).
  const p = Math.log(r) / Math.log(2.5) + 0.08;
  return clamp(Math.pow(Math.max(0.01, fall) / S.href, p), S.min, S.max);
}

/** The run gather's dip, 0..1 at `t` s into a start: a quick quarter sine down, a slower one back up. */
export function runEnvelope(t: number): number {
  const tp = BODY.runGatherPeak;
  if (t <= 0 || t >= BODY.runGatherTime) return 0;
  return t < tp ? Math.sin((Math.PI / 2) * (t / tp)) : Math.cos((Math.PI / 2) * ((t - tp) / (BODY.runGatherTime - tp)));
}

/** One spring step toward `u` (semi implicit Euler). */
function spring(x: number, v: number, u: number, dt: number): [number, number] {
  const { w, zeta } = BODY.flick;
  const a = w * w * (u - x) - 2 * zeta * w * v;
  const v1 = v + a * dt;
  return [x + v1 * dt, v1];
}

/** The jump gather's crouch on gather step `k` of `n` (1-based): the hips sink a little more each step. */
export function gatherStep(b: BodyWeight, k: number, n: number, P: Readonly<MovePreset>): void {
  b.jumpOn = true;
  b.jumpDrop = (P.body.jumpGatherMm / 1000) * Math.min(1, k / Math.max(1, n));
}

/** Take off: the crouch lets go (fast, over the next steps). */
export function gatherTakeoff(b: BodyWeight): void {
  b.jumpOn = false;
}

/** One fixed sim step of the body weight. */
export function stepBodyWeight(b: BodyWeight, inp: BodyInput, dt: number, P: Readonly<MovePreset>): BodyWeight {
  const B = P.body;
  const speed = Math.hypot(inp.vel[0], inp.vel[1]);
  const fx = Math.sin(inp.facing);
  const fz = Math.cos(inp.facing);
  const vFwd = inp.vel[0] * fx + inp.vel[1] * fz;
  const rawAcc = inp.ground ? (vFwd - b.vFwd) / dt : 0;
  b.vFwd = vFwd;
  b.acc = ease(b.acc, rawAcc, BODY.accTau, dt);

  // Bank (shoulders first, the hips after them) and lean.
  const bankWant = inp.ground && !inp.turning ? bankTarget(speed, inp.yawRate, P) : 0;
  b.bankS = ease(b.bankS, bankWant, BODY.bankTau, dt);
  b.bankH = ease(b.bankH, b.bankS, B.bankLag, dt);
  const leanWant = inp.ground && !inp.turning ? leanTarget(b.acc, P) * (inp.sprint || b.acc < 0 ? 1 : BODY.walkLean) : 0;
  b.lean = ease(b.lean, leanWant, BODY.leanTau, dt);

  // Run gather: a start from standing (the stick pushed while the rat stands) dips the hips over a half sine.
  if (inp.ground && B.runGatherMm > 0 && inp.stick > 0.3 && b.stickPrev <= 0.1 && b.speedPrev < 0.15) b.runT = 0;
  if (b.runT >= 0) {
    b.runT += dt;
    if (b.runT >= BODY.runGatherTime || !inp.ground) b.runT = -1;
  }
  b.runDrop = b.runT >= 0 ? (B.runGatherMm / 1000) * runEnvelope(b.runT) : 0;
  // The jump crouch holds while gathering and lets go fast after take off.
  if (!b.jumpOn) b.jumpDrop = ease(b.jumpDrop, 0, BODY.gatherRelease, dt);
  b.drop = b.runDrop + b.jumpDrop;
  const runK = B.runGatherMm > 0 ? b.runDrop / (B.runGatherMm / 1000) : 0;
  const jumpK = B.jumpGatherMm > 0 ? b.jumpDrop / (B.jumpGatherMm / 1000) : 0;
  b.headDip = BODY.runHeadDip * runK + BODY.jumpHeadDip * jumpK;
  b.bunch = jumpK;

  // Follow-through: a hard slow down flicks the tail up and the ears forward; both spring back past rest and settle.
  const slow = inp.ground && !inp.turning ? clamp(-b.acc / BODY.flick.aFull, 0, 1) : 0;
  [b.tail, b.tailV] = spring(b.tail, b.tailV, slow * B.tailFlick * DEG, dt);
  [b.ear, b.earV] = spring(b.ear, b.earV, slow * B.earFlick * DEG, dt);

  b.stickPrev = inp.stick;
  b.speedPrev = speed;
  return b;
}
