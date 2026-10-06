/**
 * Sprint stamina. Pure: a state object and a step function, so vitest covers the rules.
 * Sprinting drains it, it regenerates after a short delay, and running dry locks sprint until it has recovered a bit
 * (so the player cannot flicker sprint on and off at zero).
 */
export const STAMINA = {
  max: 1,
  /** Per second while sprinting. A full bar lasts about 4.5 s. */
  drain: 0.22,
  /** Per second while not sprinting, after `regenDelay`. */
  regen: 0.3,
  /** Seconds after the last sprint before regeneration starts. */
  regenDelay: 0.7,
  /** An exhausted rat may sprint again once the bar is back above this. */
  resumeAt: 0.3,
} as const;

export interface StaminaState {
  /** 0 to `max * maxMul`. */
  value: number;
  /** Seconds left before regeneration starts. */
  delay: number;
  exhausted: boolean;
}

export const newStamina = (max: number = STAMINA.max): StaminaState => ({ value: max, delay: 0, exhausted: false });

export interface StaminaInput {
  dt: number;
  /** The player holds sprint and is moving. */
  sprinting: boolean;
  /** Dish buffs raise the bar (cheese rind ramen: +0.25). */
  maxMul?: number;
}

/** True when sprint is allowed right now. */
export const canSprint = (s: StaminaState): boolean => !s.exhausted && s.value > 0;

/** Advances stamina in place and returns whether sprint was actually active this step. */
export function stepStamina(s: StaminaState, i: StaminaInput): boolean {
  const max = STAMINA.max * (i.maxMul ?? 1);
  const active = i.sprinting && canSprint(s);
  if (active) {
    s.value = Math.max(0, s.value - STAMINA.drain * i.dt);
    s.delay = STAMINA.regenDelay;
    if (s.value <= 0) s.exhausted = true;
  } else {
    if (i.sprinting && s.exhausted) s.delay = STAMINA.regenDelay; // holding sprint while winded keeps the delay going
    if (s.delay > 0) s.delay = Math.max(0, s.delay - i.dt);
    else s.value = Math.min(max, s.value + STAMINA.regen * i.dt);
    if (s.exhausted && s.value >= STAMINA.resumeAt * max) s.exhausted = false;
  }
  if (s.value > max) s.value = max;
  return active;
}
