import { defsFromFile } from '../narrative/dialogueData';

/** P7-357: how many of a mission's first voice clips are waited for under its loading screen, and how far ahead the window runs. */
export const MISSION_VOICE_FIRST = 10;
export const MISSION_VOICE_AHEAD = 12;
/** The longest a loading screen waits for the clips (wall ms); the rest keep loading and a late line only holds its caption. */
export const MISSION_VOICE_WAIT_MS = 3500;

/** A mission file's voice ids in file order (story order), and the position of each line id in that order. */
export interface VoiceOrder {
  ids: string[];
  at: Map<string, number>;
}

export function voiceOrderOf(file: unknown): VoiceOrder {
  const ids: string[] = [];
  const at = new Map<string, number>();
  for (const d of defsFromFile(file)) {
    for (const l of d.lines) {
      if (!l.voice) continue;
      if (l.id) at.set(l.id, ids.length);
      ids.push(l.voice);
    }
  }
  return { ids, at };
}

/**
 * A rolling window over a mission's voice clips: each line said asks for the clips after it, so a long mission keeps a few
 * lines loaded ahead (the cache unloads the old ones) and no more.
 */
export class VoiceWindow {
  constructor(
    private readonly order: VoiceOrder,
    private readonly want: (ids: string[]) => void,
    private readonly ahead = MISSION_VOICE_AHEAD,
  ) {}

  /** The line with this id starts: the clips after it are asked for. Lines not in the file (barks, other files) are ignored. */
  advance(lineId: string | null | undefined): void {
    const i = lineId ? this.order.at.get(lineId) : undefined;
    if (i === undefined) return;
    this.want(this.order.ids.slice(i + 1, i + 1 + this.ahead));
  }
}

/**
 * Loads the mission's dialogue file and asks for its first clips under the loading screen. Resolves with the window to feed
 * (`advance`) once the first clips are ready or `waitMs` passed; never rejects.
 */
export async function preloadMissionVoices(o: {
  mission: string;
  loadFile: (name: string) => Promise<unknown>;
  preload: (ids: string[], opts: { urgent?: boolean; waitMs?: number }) => Promise<number>;
  waitMs?: number;
}): Promise<VoiceWindow> {
  const order = voiceOrderOf(await o.loadFile(o.mission).catch(() => null));
  await o.preload(order.ids.slice(0, MISSION_VOICE_FIRST), { urgent: true, waitMs: o.waitMs ?? MISSION_VOICE_WAIT_MS });
  return new VoiceWindow(order, (ids) => void o.preload(ids, {}));
}
