import { LANDING, MOVE, type LandingKind } from './moveTuning';

/**
 * Pure movement rules (P2-057, P2-058): horizontal momentum, the jump's gravity and release cut, and the landing classes.
 * The player system calls these every fixed step; vitest covers them without physics (motion.test.ts) and with the real
 * controller (player.movement.test.ts).
 */

export type V2 = [number, number];

/** Time constant for speeding up toward a target speed: the walk one up to walk speed, easing to the sprint one at a gallop. */
export function accelTau(targetSpeed: number, speedMul = 1): number {
  const walk = MOVE.speed.walk * speedMul;
  const sprint = MOVE.speed.sprint * speedMul;
  const k = Math.min(1, Math.max(0, (targetSpeed - walk) / Math.max(1e-6, sprint - walk)));
  return MOVE.ground.tauWalk + (MOVE.ground.tauSprint - MOVE.ground.tauWalk) * k;
}

/**
 * One step of horizontal momentum. `target` is the stick velocity (m/s, world x and z). Speeding up within 90 degrees
 * of the current heading eases toward it (`accelTau`); slowing down, stopping or turning further moves the velocity
 * toward the target in a straight line at the brake rate (the skid). In the air both are scaled by `MOVE.air.control`
 * and a released stick only slows the rat by the air drag (it keeps its momentum).
 */
export function stepVelocity(v: V2, target: V2, dt: number, o: { air?: boolean; stick?: boolean; speedMul?: number } = {}): V2 {
  const air = o.air === true;
  const k = air ? MOVE.air.control : 1;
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
    const a = 1 - Math.exp((-dt * k) / accelTau(tl, o.speedMul ?? 1));
    return [v[0] + (target[0] - v[0]) * a, v[1] + (target[1] - v[1]) * a];
  }
  const dx = target[0] - v[0];
  const dz = target[1] - v[1];
  const d = Math.hypot(dx, dz);
  const step = MOVE.ground.brake * k * dt;
  if (d <= step) return [target[0], target[1]];
  return [v[0] + (dx / d) * step, v[1] + (dz / d) * step];
}

/** What the rat is doing vertically, for the gravity it gets. */
export type JumpKind = 'none' | 'ground' | 'double' | 'other';

/** Gravity (m/s2, positive down) for this step. */
export function jumpGravity(kind: JumpKind, vy: number, cut: boolean): number {
  if (vy <= 0) return MOVE.jump.fall;
  if (kind === 'double') return MOVE.double.rise;
  if (kind === 'ground') return cut ? MOVE.jump.cut : MOVE.jump.rise;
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

/**
 * Vertical flight of a jump on flat ground, the same integration as the controller (gravity, then move), one 60 Hz step
 * at a time: for the tests and the docs. `hold` is how long the button is held (s); `double` presses the double jump
 * that many seconds after take off. Returns the apex above take off, the time to it and the whole air time.
 */
export function simulateJump(hold: number, o: { double?: number; dt?: number } = {}): { apex: number; timeToApex: number; air: number; doubleFrom: number | null } {
  const dt = o.dt ?? 1 / 60;
  let vy: number = MOVE.jump.v0;
  let y = 0;
  let kind: JumpKind = 'ground';
  let cut = false;
  let held = true;
  let apex = 0;
  let tApex = 0;
  let doubleFrom: number | null = null;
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
    if (y > apex) {
      apex = y;
      tApex = t;
    }
    if (y < 0) return { apex, timeToApex: tApex, air: t, doubleFrom };
  }
  return { apex, timeToApex: tApex, air: 600 * dt, doubleFrom };
}
