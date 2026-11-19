import type { DialogueLine } from './dialogue';

/**
 * P7-354: the short intro scene before a core mission (`src/data/cutscenes/<Mxx>_intro.json`, written in P7-353, staged
 * here). It plays on the first story start of the mission only: never on a retry, a checkpoint restart, a Continue into a
 * mission already begun, or a replay of a finished one. Seen is kept in the save (`eventsSeen`, `intro_<Mxx>`), marked the
 * moment it starts, so a reload or a quit during it never plays it again. Pure (no DOM, no three) so the rules are tested.
 */

/** The cutscene id of a mission's intro. */
export const introIdOf = (mission: string): string => `${mission}_intro`;

/** The save's `eventsSeen` key of a mission's intro. */
export const introSeenKey = (mission: string): string => `intro_${mission}`;

/** What the intro check reads from the save. */
export interface IntroSave {
  eventsSeen: readonly string[];
  missions: Readonly<Record<string, unknown>>;
  lastMission: string | null;
}

/**
 * Whether the story start of `mission` plays its intro: there is an intro file, it was never seen on this save, the mission
 * was never started (no record, not the mission last begun) and the start is not at a checkpoint.
 */
export function missionIntroDue(mission: string, save: IntroSave, o: { hasFile: boolean; checkpoint?: number | undefined }): boolean {
  if (!o.hasFile) return false;
  if (o.checkpoint !== undefined) return false;
  if (save.eventsSeen.includes(introSeenKey(mission))) return false;
  if (save.missions[mission] !== undefined) return false;
  if (save.lastMission === mission) return false;
  return true;
}

/** A line written inline in an intro file (`lines` at its top: id `vo_<Mxx>_intro_<n>`, also its voice id). */
export interface InlineLine {
  id: string;
  speaker: string;
  text: string;
  direction?: string;
  emotion?: string;
  offscreen?: DialogueLine['offscreen'];
  /** P7-362: seconds the line is planned for (its voice file plus a short tail), so the shots are timed to the real voice. */
  duration?: number;
}

/**
 * The dialogue lines of a cutscene file's inline `lines` (the intro form): the id is the voice id, the writer's direction
 * a note. Malformed entries are left out.
 */
export function inlineLinesOf(raw: unknown): DialogueLine[] {
  const lines = (raw as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) return [];
  const out: DialogueLine[] = [];
  for (const l of lines as Partial<InlineLine>[]) {
    if (!l || typeof l.id !== 'string' || typeof l.speaker !== 'string' || typeof l.text !== 'string') continue;
    out.push({
      id: l.id,
      speaker: l.speaker,
      text: l.text,
      voice: l.id.startsWith('vo_') ? l.id : `vo_${l.id}`,
      ...(typeof l.direction === 'string' ? { note: l.direction } : {}),
      ...(typeof l.emotion === 'string' ? { emotion: l.emotion } : {}),
      ...(l.offscreen ? { offscreen: l.offscreen } : {}),
      ...(typeof l.duration === 'number' && l.duration > 0 ? { duration: l.duration } : {}),
    });
  }
  return out;
}
