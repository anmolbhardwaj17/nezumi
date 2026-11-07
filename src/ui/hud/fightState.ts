import type { Vec3Tuple } from '../../core/events';

/**
 * P4-067: what the HUD's fight layer reads each frame (`RegionRuntime.fightHud`): whether a fight is on, the rat the soft
 * lock picked (the target ring), the rivals fighting Haru (their health pips, the stunned tag, a telegraph's warning mark),
 * the counter window after a perfect dodge, and whether a lunge has the stamina it costs. Pure data, no DOM.
 */
export interface FightFoe {
  id: string;
  /** Feet (world m). */
  pos: Vec3Tuple;
  health: number;
  max: number;
  stunned: boolean;
  /** The telegraph under way (a bite's rear back, a lunge's crouch), or null. */
  windup: 'bite' | 'lunge' | null;
  /** Locked by the soft lock now. */
  locked: boolean;
  /** P4-082: a bite just met its guard (the "Blocked" tag for `FIGHT_HUD.blocked` s). */
  blocked?: boolean;
}

export interface FightHud {
  /** A fight is on (a rival wound up) or a rival hunting Haru stands within `FIGHT_HUD.near` m: the control strip shows. */
  on: boolean;
  lock: { id: string; pos: Vec3Tuple } | null;
  foes: FightFoe[];
  /** The counter window after a perfect dodge is open. */
  counter: boolean;
  /** Stamina covers a lunge (the strip's lunge row dims without it). */
  lungeReady: boolean;
  /** Bites landed in a row (the combo: the next attack after `chain` 2 is the finisher). */
  chain: number;
  /** P5-012: the bottle-cap shield is the gadget in the slot (the strip's Block row shows), and its guard is up now. */
  shield?: boolean;
  guard?: boolean;
  /**
   * P5-095: a boss fight's own hint in place of the guard row (Gonzo has no guard: "Bait his charge into a wall"); `{action}`
   * glyph tokens as the rows. Null or left out: the guard row as it is.
   */
  hint?: { text: string; sub: string } | null;
  /** P6-060: a boss fight's own text for a row, or null to leave the row out (Shiro has no pips to combo). Rows not named stay as they are. */
  rows?: FightRowTexts | null;
}

/** P6-060: rows a fight words its own way (`FightHud.rows`). */
export type FightRowTexts = Partial<Record<FightRowId, { text: string; sub: string } | null>>;

/** Rivals within `show` m get pips; a hunting one within `near` m (or an open fight) puts the strip up. */
export const FIGHT_HUD = { show: 6, near: 3, blocked: 0.6 } as const;

/** The control strip's rows (prompt text with `{action}` glyph tokens), in the order the lesson teaches them. */
export const FIGHT_ROWS = [
  { id: 'dodge', text: '{dodge} Dodge', sub: 'when he flashes red' },
  { id: 'bite', text: '{attack} Bite', sub: 'tap three times to combo' },
  { id: 'lunge', text: 'Hold {attack} Lunge', sub: 'costs stamina' },
  // P4-090: a braced grunt blocks lone bites (P4-082); the combo's finisher or a counter breaks the guard.
  { id: 'guard', text: 'Break his guard', sub: 'finish the combo or counter' },
  // P5-012: only with the bottle-cap shield in the gadget slot (`FightHud.shield`).
  { id: 'block', text: 'Hold {block} Block', sub: 'raise it as he flashes red' },
] as const;

/** P5-012: strip rows shown only with the shield in the gadget slot. */
export const SHIELD_ROWS: readonly FightRowId[] = ['block'];

export type FightRowId = (typeof FIGHT_ROWS)[number]['id'];
