/**
 * P4-010: what the player rat carries and wears, by who the player is. Haru carries the save's loadout (or a gadget the
 * mission lends him); any other rat the player plays as (`MissionDef.playAs`: young Tetsu in the flashbacks, GAME.md
 * "Chapter 3 systems") has no gadget, no throwable and no cosmetics. Nothing here writes the save: the loadout Haru had
 * comes back on the first load after the flashback because the save never changed.
 */
export const PLAYER_RAT = 'haru';

export interface Loadout {
  /** True when the player is not Haru: every slot is empty and the HUD shows no gadget or throw chip. */
  locked: boolean;
  /** The gadget in the slot (a lent one wins over the save's), or null. */
  gadget: string | null;
  /** The ready throwable, or null. */
  throwable: string | null;
  /** Whether the save's equipped cosmetics are worn. */
  cosmetics: boolean;
}

/**
 * The loadout of the rat `ratId` (its variant id), with the gadget a mission lends (`lent`), the save's equipped gadget
 * (`saved`) and the save's or mission's ready throwable.
 */
export function loadoutFor(ratId: string, lent: string | null, saved: string | null, throwable: string | null = null): Loadout {
  if (ratId !== PLAYER_RAT) return { locked: true, gadget: null, throwable: null, cosmetics: false };
  return { locked: false, gadget: lent ?? saved, throwable, cosmetics: true };
}

/** The rat a mission plays as: its own `playAs`, else missions.json `play_as`, else Haru. */
export function playAsOf(def: { playAs?: string } | undefined, design: { playAs?: string } | undefined): string {
  return def?.playAs ?? design?.playAs ?? PLAYER_RAT;
}
