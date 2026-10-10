import { parseCutscene, type CutsceneDef } from './cutscene';

/** Cutscene files are bundled lazily: `src/data/cutscenes/<id>.json` (CH1_intro, CH1_end, TEST_cut ...). */
const FILES = import.meta.glob<unknown>('../data/cutscenes/*.json', { import: 'default' });

const cache = new Map<string, CutsceneDef>();

/** Ids of every cutscene file. */
export const cutsceneIds = (): string[] => Object.keys(FILES).map((k) => k.replace(/^.*\/([^/]+)\.json$/, '$1'));

/** True when a cutscene file with this id exists (it may still fail to parse). */
export const hasCutscene = (id: string): boolean => `../data/cutscenes/${id}.json` in FILES;

/** Loads and parses a cutscene by id; null when there is no such file or it is not a cutscene. */
export async function loadCutscene(id: string): Promise<CutsceneDef | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  const loader = FILES[`../data/cutscenes/${id}.json`];
  if (!loader) return null;
  try {
    const def = parseCutscene(await loader());
    if (def) cache.set(id, def);
    return def;
  } catch {
    return null;
  }
}
