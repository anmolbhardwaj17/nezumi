import { activeMove, LANDING, MOVE, type LandingKind } from './moveTuning';
import type { MovePreset } from './movePresets';

/**
 * Pure movement rules (P2-057, P2-058): horizontal momentum, the jump's gravity and release cut, and the landing classes.
 * The player system calls these every fixed step; vitest covers them without physics (motion.test.ts) and with the real
 * controller (player.movement.test.ts).
 */

export type V2 = [number, number];

/** Time constant for speeding up toward a target speed: the walk one up to walk speed, easing to the sprint one at a gallop. */
export function accelTau(targetSpeed: number, speedMul = 1, P: Readonly<MovePreset> = activeMove()): number {
  const walk = MOVE.speed.walk * speedMul;
  const sprint = MOVE.speed.sprint * speedMul;
  const k = Math.min(1, Math.max(0, (targetSpeed - walk) / Math.max(1e-6, sprint - walk)));
  return P.ground.tauWalk + (P.ground.tauSprint - P.ground.tauWalk) * k;
}

/**
 * One step of horizontal momentum. `target` is the stick velocity (m/s, world x and z). Speeding up within 90 degrees
 * of the current heading eases toward it (`accelTau`); slowing down, stopping or turning further moves the velocity
 * toward the target in a straight line at the brake rate (the skid). In the air the speed up is scaled by the preset's
 * `air.control`, the slow down is the preset's `air.brake`, and a released stick only slows the rat by the air drag (it
 * keeps its momentum). Snappy's ground rule
 * and every preset's air rule (`stepGround` is the facing driven ground rule of Weighty and Balanced).
 */
export function stepVelocity(v: V2, target: V2, dt: number, o: { air?: boolean; stick?: boolean; speedMul?: number } = {}, P: Readonly<MovePreset> = activeMove()): V2 {
  const air = o.air === true;
  const k = air ? P.air.control : 1;
  const tl = Math.hypot(target[0], target[1]);
  const vl = Math.hypot(v[0], v[1]);
  if (air && o.stick === false) {
    // No input in the air: momentum, a little drag.
    if (vl < 1e-9) return [0, 0];
    const nl = Math.max(0, vl - MOVE.air.drag * dt);
    return [(v[0] / vl) * nl, (v[1] / vl) * nl];
  }
  const dot = v[0] * target[0] + v[1] * target[1];
  if (tl >= vl - 1e-9 && dot >= 0) {
    const a = 1 - Math.exp((-dt * k) / accelTau(tl, o.speedMul ?? 1, P));
    return [v[0] + (target[0] - v[0]) * a, v[1] + (target[1] - v[1]) * a];
  }
  const dx = target[0] - v[0];
  const dz = target[1] - v[1];
  const d = Math.hypot(dx, dz);
  // The brake: Snappy's ground skid, or the preset's air brake (P2-104: Snappy's is its ground brake times `air.control`,
  // the same number as before; Weighty's is low, so a jump is committed).
  const step = (air ? P.air.brake : P.ground.brake) * dt;
  if (d <= step) return [target[0], target[1]];
  return [v[0] + (dx / d) * step, v[1] + (dz / d) * step];
}

// ---- Facing driven ground movement (P2-102, TECH.md "Movement presets": Momentum and stopping, Turning).

const DEG = Math.PI / 180;
/** Critically damped spring: the speed is at 90% of a step change after this many 1/omega. */
const SPRING_90 = 3.8897;
/** The velocity this close (rad) to the facing turns with the body (no slip in a normal turn). */
const SLIP = 25 * DEG;

/** Smallest signed angle from a to b (rad). */
export function wrapDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** How the body is turning: a normal arc, a skid-turn or a pivot (reversals), or a turn in place with small steps. */
export type TurnKind = 'none' | 'skid' | 'pivot' | 'place';

export interface GroundMotion {
  /** Horizontal velocity (m/s, world x and z). */
  vel: V2;
  /** Body yaw (rad, 0 faces +z). */
  facing: number;
  /** Speed up state of the S curve spring (m/s2). */
  acc: number;
  turn: TurnKind;
  /** The way a reversal swings round (+1 or -1, a positive yaw step). */
  side: number;
}

export interface GroundIntent {
  /** Unit stick direction (world x, z), or null with the stick let go. */
  dir: V2 | null;
  /** Wanted speed along it (m/s): the gait's top speed times the stick tilt. */
  speed: number;
  /** Sneaking: stops at the precise sneak brake. */
  sneak: boolean;
  /** The speed factor (carry, dish buffs) the walk and sprint speeds are scaled by. */
  speedMul: number;
}

export const restGround = (facing: number): GroundMotion => ({ vel: [0, 0], facing, acc: 0, turn: 'none', side: 1 });

/** Body yaw rate (deg/s) at a speed: standing to walk to sprint, linear between. */
export function turnRateAt(speed: number, speedMul = 1, P: Readonly<MovePreset> = activeMove()): number {
  const T = P.turn;
  const walk = MOVE.speed.walk * speedMul;
  const sprint = MOVE.speed.sprint * speedMul;
  if (speed <= walk) return T.stand + (T.walk - T.stand) * Math.max(0, speed / Math.max(1e-6, walk));
  return T.walk + (T.sprint - T.walk) * Math.min(1, (speed - walk) / Math.max(1e-6, sprint - walk));
}

/** Time to 90% for a target speed (s): the walk number up to walk speed, easing to the sprint one at a gallop. */
function t90For(target: number, speedMul: number, P: Readonly<MovePreset>): number {
  const walk = MOVE.speed.walk * speedMul;
  const sprint = MOVE.speed.sprint * speedMul;
  const k = Math.min(1, Math.max(0, (target - walk) / Math.max(1e-6, sprint - walk)));
  return P.ground.t90Walk + (P.ground.t90Sprint - P.ground.t90Walk) * k;
}

/**
 * One ground step of the facing driven rule (presets with `ground.facing` 1). The body turns toward the stick at a rate
 * that drops with speed (never more than `turn.maxStep` degrees a step) and the rat runs where it faces: the speed
 * along the facing eases up on an S curve (a critically damped spring, never zero on the first step) and slows at
 * `stopBrake + stopBrakeK x speed`; whatever velocity is left off the facing (a body swung round) slides on and dies at
 * the `grip` friction. A stick more than `turn.reverse` degrees off the heading at speed is a skid-turn (sprint) or a
 * pivot (walk): the body swings round one way while the rat slides on along the old line, and pushes off once it faces
 * close to the stick. Nearly still with the stick far off the facing, the rat turns in place and only moves off once it
 * faces within `turn.inPlaceGo` degrees.
 */
export function stepGround(m: GroundMotion, inp: GroundIntent, dt: number, P: Readonly<MovePreset> = activeMove()): GroundMotion {
  const G = P.ground;
  const T = P.turn;
  const mul = inp.speedMul;
  let [vx, vz] = m.vel;
  let facing = m.facing;
  let acc = m.acc;
  let turn: TurnKind = m.turn;
  let side = m.side;
  const v = Math.hypot(vx, vz);
  const stick = inp.dir !== null && inp.speed > 1e-6;
  if (!stick) turn = 'none';
  let off = 0;
  let yawStep = 0;
  if (stick && inp.dir) {
    const want = Math.atan2(inp.dir[0], inp.dir[1]);
    const heading = v > 0.05 ? Math.atan2(vx, vz) : facing;
    const offHeading = Math.abs(wrapDelta(heading, want)) / DEG;
    const d0 = wrapDelta(facing, want);
    if (turn === 'none') {
      if (offHeading > T.reverse && v >= T.skidSpeed * mul) turn = 'skid';
      else if (offHeading > T.reverse && v >= T.pivotSpeed * mul) turn = 'pivot';
      else if (v < T.inPlaceSpeed && Math.abs(d0) / DEG > T.inPlace) turn = 'place';
      if (turn === 'skid' || turn === 'pivot') side = d0 >= 0 ? 1 : -1;
    }
    const rate = turn === 'skid' ? T.skidRate : turn === 'pivot' ? T.pivotRate : turn === 'place' ? T.stand : turnRateAt(v, mul, P);
    const most = Math.min(rate * dt, T.maxStep) * DEG;
    // A reversal keeps swinging the way it started while the stick is more than a quarter turn away (no flip-flop at 180).
    const way = (turn === 'skid' || turn === 'pivot') && Math.abs(d0) > Math.PI / 2 ? side : Math.sign(d0);
    const dist = way === Math.sign(d0) || d0 === 0 ? Math.abs(d0) : Math.PI * 2 - Math.abs(d0);
    yawStep = way * Math.min(dist, most);
    facing += yawStep;
    off = Math.abs(wrapDelta(facing, want)) / DEG;
    if ((turn === 'skid' || turn === 'pivot') && off < 2) turn = 'none';
    if (turn === 'place' && off <= T.inPlaceGo) turn = 'none';
  }
  const push = turn === 'skid' ? off <= T.skidPush : turn === 'pivot' ? off <= T.pivotPush : turn !== 'place';
  const target = stick && push ? inp.speed : 0;
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  if ((turn === 'skid' || turn === 'pivot') && !push) {
    // The body swings round while the rat slides on along the old line (the skid), or plants and stops (the pivot).
    const a = turn === 'skid' ? G.grip : T.pivotBrake;
    const nl = Math.max(0, v - a * dt);
    if (v > 1e-9) {
      // A skid drags the slide a little round with the body (`skidDrag` of its swing): the path bends into a U.
      const h = Math.atan2(vx, vz) + (turn === 'skid' ? yawStep * T.skidDrag : 0);
      vx = Math.sin(h) * nl;
      vz = Math.cos(h) * nl;
    }
    acc = 0;
  } else {
    // Split the velocity into the speed along the facing and what is left off it (slip).
    let fp: number;
    let rx = 0;
    let rz = 0;
    const along = vx * fx + vz * fz;
    if (v > 1e-9 && along > 0 && Math.acos(Math.min(1, along / v)) < SLIP) fp = v;
    else {
      fp = Math.max(0, along);
      rx = vx - fx * fp;
      rz = vz - fz * fp;
    }
    if (target > fp + 1e-9) {
      const w = SPRING_90 / t90For(target, mul, P);
      acc += (w * w * (target - fp) - 2 * w * acc) * dt;
      const next = fp + Math.max(0, acc) * dt;
      if (next >= target) {
        fp = target;
        acc = 0;
      } else fp = next;
    } else {
      const brake = inp.sneak ? G.sneakBrake : G.stopBrake + G.stopBrakeK * fp;
      fp = Math.max(target, fp - brake * dt);
      acc = 0;
    }
    const rl = Math.hypot(rx, rz);
    if (rl > 1e-9) {
      const nl = Math.max(0, rl - G.grip * dt);
      rx = (rx / rl) * nl;
      rz = (rz / rl) * nl;
    }
    vx = fx * fp + rx;
    vz = fz * fp + rz;
  }
  return { vel: [vx, vz], facing, acc, turn, side };
}

/**
 * The body turn of the air (facing driven presets): toward the stick at `air.turn` of the speed's ground rate, at most
 * `turn.maxStep` a step.
 */
export function turnToward(facing: number, want: number, speed: number, dt: number, speedMul = 1, P: Readonly<MovePreset> = activeMove()): number {
  const d = wrapDelta(facing, want);
  const most = Math.min(turnRateAt(speed, speedMul, P) * P.air.turn * dt, P.turn.maxStep) * DEG;
  return facing + Math.sign(d) * Math.min(Math.abs(d), most);
}

/** What the rat is doing vertically, for the gravity it gets. */
export type JumpKind = 'none' | 'ground' | 'double' | 'other' | 'kick';

/** Gravity (m/s2, positive down) for this step. */
export function jumpGravity(kind: JumpKind, vy: number, cut: boolean): number {
  if (vy <= 0) return MOVE.jump.fall;
  if (kind === 'double') return MOVE.double.rise;
  if (kind === 'ground') return cut ? MOVE.jump.cut : MOVE.jump.rise;
  if (kind === 'kick') return MOVE.wallKick.rise;
  return MOVE.otherRise;
}

/** True when letting go after `held` s of a ground jump cuts it (before the full hold); later the jump is a full one. */
export const releaseCuts = (held: number): boolean => held < MOVE.jump.holdFull - 1e-6;

/**
 * The jump button let go while still rising, `held` s after take off and `risen` m above the take off height: the new
 * vertical speed. Never more than now, `cutKeep` of it, but enough to still reach `tapApex` (under cut gravity).
 * After `holdFull` the jump is full and the release changes nothing.
 */
export function releaseCut(vy: number, held: number, risen: number): number {
  if (vy <= 0 || !releaseCuts(held)) return vy;
  const floor = Math.sqrt(2 * MOVE.jump.cut * Math.max(0, MOVE.jump.tapApex - risen));
  return Math.min(vy, Math.max(MOVE.jump.cutKeep * vy, floor));
}

/** The landing class for a fall height (m) and the horizontal speed at touch down (m/s). */
export function classifyLanding(fall: number, speed: number): LandingKind {
  const e = LANDING.edgeTol;
  if (fall > LANDING.knockout + e) return 'knockout';
  if (fall > LANDING.hard + e) return 'hard';
  if (fall >= LANDING.roll - e) return speed >= LANDING.rollSpeed ? 'roll' : 'crouch';
  return 'normal';
}

/** Landing noise multiplier: the kind's, times the soft landing when sneak is held. */
export function landingNoiseMul(kind: LandingKind, sneak: boolean): number {
  return LANDING.noise[kind] * (sneak ? LANDING.soft : 1);
}

/** The horizontal part of `simulateJump` (P2-104): take off speed along +z and what the stick does in the air. */
export interface JumpRun {
  /** Horizontal speed at take off (m/s, along +z). */
  speed: number;
  /** 'hold': the stick held forward (+z); 'none': let go; 'reverse': held forward, then straight back from `reverseAt`. */
  stick?: 'hold' | 'none' | 'reverse';
  /** Seconds after take off the stick is pulled straight back ('reverse'). */
  reverseAt?: number;
  /** The preset whose air rule flies it (default the active one). */
  preset?: Readonly<MovePreset>;
}

/**
 * Flight of a jump on flat ground, the same integration as the controller (gravity, then move), one 60 Hz step at a
 * time: for the tests and the docs. `hold` is how long the button is held (s); `double` presses the double jump that many
 * seconds after take off; `run` adds the horizontal flight on the air rule of a preset (`stepVelocity`, the air top speed
 * the take off speed or a walk, whichever is more). Returns the apex above take off, the time to it, the whole air time,
 * and with `run` the distance flown (m along +z) and how long after the reverse the horizontal velocity changed sign
 * (null if it never did in the air).
 */
export function simulateJump(
  hold: number,
  o: { double?: number; dt?: number; run?: JumpRun } = {},
): { apex: number; timeToApex: number; air: number; doubleFrom: number | null; distance: number; flip: number | null } {
  const dt = o.dt ?? 1 / 60;
  let vy: number = MOVE.jump.v0;
  let y = 0;
  let kind: JumpKind = 'ground';
  let cut = false;
  let held = true;
  let apex = 0;
  let tApex = 0;
  let doubleFrom: number | null = null;
  const run = o.run;
  const P = run?.preset ?? activeMove();
  const top = run ? Math.max(MOVE.speed.walk, run.speed) : 0;
  let v: V2 = [0, run ? run.speed : 0];
  let z = 0;
  let flip: number | null = null;
  for (let k = 1; k < 600; k++) {
    const t = k * dt;
    if (o.double !== undefined && kind !== 'double' && t >= o.double - 1e-9) {
      doubleFrom = y;
      kind = 'double';
      vy = MOVE.double.v;
    }
    if (held && t > hold + 1e-9) {
      held = false;
      if (kind === 'ground' && releaseCuts(t - dt)) {
        vy = releaseCut(vy, t - dt, y);
        cut = true;
      }
    }
    vy = Math.max(-MOVE.jump.terminal, vy - jumpGravity(kind, vy, cut) * dt);
    y += vy * dt;
    if (run) {
      const back = run.stick === 'reverse' && t > (run.reverseAt ?? 0) + 1e-9;
      const stick = run.stick !== 'none';
      v = stepVelocity(v, [0, stick ? (back ? -top : top) : 0], dt, { air: true, stick }, P);
      z += v[1] * dt;
      if (back && flip === null && v[1] < 0) flip = t - (run.reverseAt ?? 0);
    }
    if (y > apex) {
      apex = y;
      tApex = t;
    }
    if (y < 0) return { apex, timeToApex: tApex, air: t, doubleFrom, distance: z, flip };
  }
  return { apex, timeToApex: tApex, air: 600 * dt, doubleFrom, distance: z, flip };
}
