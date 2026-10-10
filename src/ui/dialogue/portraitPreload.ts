import type { ImageId } from '../../assets/ids.generated';
import { BARK_STATES, barkId } from '../../narrative/barks';
import { defsFromFile, dialogueFileFor, loadDialogueFile } from '../../narrative/dialogueData';
import type { PortraitCache } from './portraitCache';
import { portraitIdFor } from './portraits';

/**
 * P2-134: the portraits a mission can show, preloaded under its loading screen so the first line of a session (the night
 * cook's first "Nezumi da!") never shows an empty portrait box. The speakers are everyone in the mission's dialogue file
 * (its dialogues and barks) plus the AI humans that can bark in it: their bark lines in the chapter file
 * (`CH1_bark_<archetype>_<state>`, see `barks.ts`) and the archetype itself (the built in fallback bark speaks as it).
 */

/** The chapter dialogue file the barks of these archetypes live in (`CH1`), from the bark id scheme. */
export const barkFileFor = (archetype: string): string => dialogueFileFor(barkId(archetype, 'alert'));

/**
 * Every speaker a mission may show, sorted and unique: the mission file's dialogue and bark speakers, and for each barking
 * archetype its own name and the speakers of its bark lines in `barkFiles` (the chapter files, by name).
 */
export function missionSpeakers(missionFile: unknown, barkFiles: Readonly<Record<string, unknown>>, archetypes: readonly string[]): string[] {
  const out = new Set<string>();
  for (const d of defsFromFile(missionFile)) for (const l of d.lines) out.add(l.speaker);
  for (const a of archetypes) {
    out.add(a);
    const file = barkFiles[barkFileFor(a)];
    if (!file) continue;
    const ids = new Set(BARK_STATES.map((s) => barkId(a, s)));
    for (const d of defsFromFile(file)) if (ids.has(d.id)) for (const l of d.lines) out.add(l.speaker);
  }
  return [...out].sort();
}

/** The portrait image ids of these speakers (unique, in speaker order); speakers with no portrait are left out. */
export function portraitIdsFor(speakers: readonly string[], idFor: (speaker: string) => ImageId | null = portraitIdFor): ImageId[] {
  const out: ImageId[] = [];
  for (const s of speakers) {
    const id = idFor(s);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** The AI human archetypes that can bark in a mission: its own actors plus the ones its script spawns (`barkers`). */
export function missionArchetypes(def: { actors?: ReadonlyArray<{ archetype: string }>; barkers?: readonly string[] }): string[] {
  const out = new Set<string>(def.barkers ?? []);
  for (const a of def.actors ?? []) out.add(a.archetype);
  return [...out].sort();
}

export interface PortraitPreload {
  mission: string;
  archetypes: string[];
  speakers: string[];
  ids: ImageId[];
  /** How many of them are decoded now. */
  ready: number;
}

/**
 * Loads the mission's dialogue file and the chapter files of its barking archetypes, then decodes every portrait they can
 * show into `cache`. Resolves when all are decoded or failed (a missing file never throws).
 */
export async function preloadMissionPortraits(o: {
  mission: string;
  archetypes: readonly string[];
  cache: PortraitCache;
  imageUrl: (id: ImageId) => string | null;
  loadFile?: (name: string) => Promise<unknown>;
}): Promise<PortraitPreload> {
  const load = o.loadFile ?? loadDialogueFile;
  const archetypes = [...new Set(o.archetypes)].sort();
  const names = [...new Set(archetypes.map(barkFileFor))];
  const [missionFile, ...files] = await Promise.all([load(o.mission), ...names.map((n) => load(n))]);
  const barkFiles: Record<string, unknown> = {};
  names.forEach((n, i) => (barkFiles[n] = files[i]));
  const speakers = missionSpeakers(missionFile, barkFiles, archetypes);
  const ids = portraitIdsFor(speakers);
  const urls = ids.map((id) => o.imageUrl(id)).filter((u): u is string => !!u);
  const ready = await o.cache.preload(urls);
  return { mission: o.mission, archetypes, speakers, ids, ready };
}
