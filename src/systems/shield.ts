import type { Vec3Tuple } from '../core/events';

/**
 * P5-012 the bottle-cap shield (GAME.md "Chapter 4 systems": Bottle-cap shield). Pure rules shared by Haru (`player.ts`)
 * and the Dobu-kai rats (`actors/dobu/rival.ts`, which ask Haru's guard before a strike's damage):
 *
 * - the guard (`stepShield`): `block` held with the shield in the gadget slot, on the floor, no combat act under way and
 *   not winded: the cap is up. Up, Haru walks at `walkMul` of his speed, cannot sprint or dodge, and his stamina does not
 *   refill (holding the guard is effort). At 0 stamina the guard drops and stays down until the bar is back over the
 *   sprint's resume share (the `exhausted` flag);
 * - a strike on the guard (`judgeBlock`): blocked only from inside the `arc` in front (a hit from the side or behind
 *   ignores the cap). A blocked bite costs `cost.bite` of the bar, a blocked lunge `cost.lunge` and shoves Haru `shove` m
 *   back. Raised within `perfect` s before the hit lands (`perfectUpgraded` with Denki's `shield_parry`) it is a perfect
 *   block: no cost, the attacker staggers `stagger` s (stunned: a hit then is a finisher) and recovers like a strike that
 *   missed, and the world slows to `slow.k` for `slow.sec` s with a clang. A raise less than `relock` s after the guard came
 *   down never counts as perfect (tapping the button over and over is not a parry).
 *
 * One button (hold), no combos (GAME.md input rule).
 */
export const SHIELD = {
  /** The gadget's id (items.json `gadgets`). */
  id: 'bottlecap_shield',
  /** The guarded arc in front (rad, full width: 120 degrees, 60 each side of the facing). */
  arc: (120 * Math.PI) / 180,
  /** Walk speed while the guard is up (share of the normal speed). */
  walkMul: 0.6,
  /** Stamina a blocked strike costs (share of the bar: 5 and 15 of 100). */
  cost: { bite: 0.05, lunge: 0.15 },
  /** A blocked lunge shoves Haru back this far (m) over `shoveTime` s. */
  shove: 0.4,
  shoveTime: 0.2,
  /** The perfect block window (s before the hit lands), and with the `shield_parry` upgrade. */
  perfect: 0.2,
  perfectUpgraded: 0.3,
  /** A raise this soon (s) after the guard came down is never perfect. */
  relock: 0.3,
  /** A perfect block staggers the attacker this long (s, stunned: the finisher window). */
  stagger: 0.8,
  /** The perfect block's slow motion: the world at `k` of its speed for `sec` s of game time. */
  slow: { k: 0.3, sec: 0.15 },
  /** The guard pose comes up and goes down over these (s, the drawn weight only; the rules use `up` at once). */
  raiseTime: 0.08,
  lowerTime: 0.14,
} as const;

/** The upgrade that widens the perfect window (items.json `gadget_upgrades`). */
export const SHIELD_PARRY_UPGRADE = 'shield_parry';

export interface ShieldState {
  /** The guard is up now. */
  up: boolean;
  /** Seconds since this raise (Infinity while down). */
  upT: number;
  /** Seconds since the guard last came down (Infinity: never raised). */
  downT: number;
  /** This raise may be a perfect block (it came `relock` s or more after the last one ended). */
  fresh: boolean;
  /** Strikes blocked and perfect blocks on this guard's life (debug and the probes). */
  blocks: number;
  perfects: number;
}

export const newShield = (): ShieldState => ({ up: false, upT: Infinity, downT: Infinity, fresh: false, blocks: 0, perfects: 0 });

export interface ShieldInput {
  /** `block` is held and the shield is the gadget in the slot. */
  want: boolean;
  /** On the floor in the ground mode, not stunned, no combat act under way, not hiding or swimming: the guard may be up. */
  can: boolean;
  /** Winded (the stamina bar ran dry and has not come back over the resume share): the guard is down. */
  exhausted: boolean;
}

export interface ShieldStep {
  raised: boolean;
  lowered: boolean;
  /** Lowered because the stamina ran out (the guard dropped). */
  dropped: boolean;
}

/** One fixed step: the guard goes up on a held `block` it may take, and down when let go, no longer possible or winded. */
export function stepShield(s: ShieldState, i: ShieldInput, dt: number): ShieldStep {
  const out: ShieldStep = { raised: false, lowered: false, dropped: false };
  if (s.up) s.upT += dt;
  else s.downT += dt;
  if (s.up && (!i.want || !i.can || i.exhausted)) {
    s.up = false;
    s.upT = Infinity;
    s.downT = 0;
    out.lowered = true;
    out.dropped = i.exhausted && i.want && i.can;
  } else if (!s.up && i.want && i.can && !i.exhausted) {
    s.up = true;
    s.upT = 0;
    s.fresh = s.downT >= SHIELD.relock - 1e-9;
    out.raised = true;
  }
  return out;
}

/** Drops the guard at once (stunned, knocked out, a teleport). */
export function lowerShield(s: ShieldState): void {
  if (!s.up) return;
  s.up = false;
  s.upT = Infinity;
  s.downT = 0;
}

/** The perfect block window (s) with or without the `shield_parry` upgrade. */
export const perfectWindow = (upgraded: boolean): number => (upgraded ? SHIELD.perfectUpgraded : SHIELD.perfect);

export type BlockResult = 'none' | 'block' | 'perfect';

export interface BlockJudge {
  result: BlockResult;
  /** Why a strike was not blocked: the guard was `down`, or it came from the `side` or from `behind`. */
  miss: 'down' | 'side' | 'behind' | null;
  /** Stamina (share of the bar) the block costs. */
  cost: number;
  /** The attacker's bearing off Haru's facing (rad, signed, +left). */
  off: number;
}

/** The bearing (rad, -PI..PI, + to the rat's left) of `from` off a body at `feet` facing `facing` (yaw 0 faces +z). */
export function bearing(feet: Vec3Tuple, facing: number, from: Vec3Tuple): number {
  const yaw = Math.atan2(from[0] - feet[0], from[2] - feet[2]);
  return Math.atan2(Math.sin(yaw - facing), Math.cos(yaw - facing));
}

/**
 * A strike of `kind` from a rat at `from` (its feet) on Haru at `feet` facing `facing` with the guard `s`: blocked when the
 * guard is up and the rat is inside the arc; perfect when this raise is fresh and came within `window` s before now.
 */
export function judgeBlock(s: ShieldState, o: { feet: Vec3Tuple; facing: number; from: Vec3Tuple; kind: 'bite' | 'lunge'; window: number }): BlockJudge {
  const off = bearing(o.feet, o.facing, o.from);
  if (!s.up) return { result: 'none', miss: 'down', cost: 0, off };
  const a = Math.abs(off);
  if (a > SHIELD.arc / 2 + 1e-9) return { result: 'none', miss: a > (Math.PI * 2) / 3 ? 'behind' : 'side', cost: 0, off };
  if (s.fresh && s.upT <= o.window + 1e-9) return { result: 'perfect', miss: null, cost: 0, off };
  return { result: 'block', miss: null, cost: SHIELD.cost[o.kind], off };
}

/** Books a judged block on the guard (counts; a perfect block uses the raise up: the next one needs a fresh raise). */
export function bookBlock(s: ShieldState, r: BlockResult): void {
  if (r === 'perfect') {
    s.perfects++;
    s.fresh = false;
  } else if (r === 'block') s.blocks++;
}

/** What the guard allows while up: no sprint, no dodge, walk speed times `walkMul`. */
export function guardLimits(up: boolean): { sprint: boolean; dodge: boolean; speedMul: number } {
  return up ? { sprint: false, dodge: false, speedMul: SHIELD.walkMul } : { sprint: true, dodge: true, speedMul: 1 };
}
